import asyncio
import sys
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path

BOT_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BOT_DIR))

from appointment_rules import (
    MAX_AHEAD,
    MAX_DURATION_MINUTES,
    MIN_DURATION_MINUTES,
    overlaps,
    parse_appointment_start,
    validate_description,
    validate_duration,
    validate_title,
)
from database import Database


NOW = datetime(2026, 1, 1, 12, 0, tzinfo=timezone.utc)


class AppointmentRuleTests(unittest.TestCase):
    def test_parses_time_in_iana_zone_and_returns_utc(self):
        parsed = parse_appointment_start("2026-01-01", "16:00", "Asia/Amman", now=NOW)
        self.assertEqual(parsed, datetime(2026, 1, 1, 13, 0, tzinfo=timezone.utc))

    def test_rejects_invalid_date_time_and_timezone(self):
        for date_text, time_text, zone in [
            ("2026-02-30", "18:00", "Asia/Amman"),
            ("2026-01-02", "24:00", "Asia/Amman"),
            ("2026-01-02", "18:00", "Mars/Olympus"),
            ("01-02-2026", "18:00", "UTC"),
        ]:
            with self.subTest(date=date_text, time=time_text, zone=zone):
                with self.assertRaises(ValueError):
                    parse_appointment_start(date_text, time_text, zone, now=NOW)

    def test_rejects_nonexistent_and_ambiguous_dst_local_times(self):
        with self.assertRaisesRegex(ValueError, "غير موجود"):
            parse_appointment_start("2026-03-08", "02:30", "America/New_York", now=NOW)
        with self.assertRaisesRegex(ValueError, "ملتبس"):
            parse_appointment_start("2026-11-01", "01:30", "America/New_York", now=NOW)

    def test_enforces_minimum_lead_and_maximum_horizon(self):
        soon = (NOW + timedelta(minutes=14)).astimezone(timezone.utc)
        too_far = NOW + MAX_AHEAD + timedelta(minutes=1)
        for moment in (soon, too_far):
            local = moment.astimezone(__import__("zoneinfo").ZoneInfo("UTC"))
            with self.assertRaises(ValueError):
                parse_appointment_start(local.strftime("%Y-%m-%d"), local.strftime("%H:%M"), "UTC", now=NOW)

    def test_duration_title_description_and_overlap_bounds(self):
        validate_duration(MIN_DURATION_MINUTES)
        validate_duration(MAX_DURATION_MINUTES)
        for value in (MIN_DURATION_MINUTES - 1, MAX_DURATION_MINUTES + 1, True):
            with self.assertRaises(ValueError):
                validate_duration(value)
        self.assertEqual(validate_title("  Planning  "), "Planning")
        with self.assertRaises(ValueError):
            validate_title("x")
        self.assertEqual(validate_description("  notes  "), "notes")
        with self.assertRaises(ValueError):
            validate_description("x" * 1001)
        existing = [(100.0, 200.0)]
        self.assertTrue(overlaps(150.0, 250.0, existing))
        self.assertFalse(overlaps(200.0, 300.0, existing))
        self.assertFalse(overlaps(50.0, 100.0, existing))


class AppointmentStorageTests(unittest.TestCase):
    def test_schema_is_created_idempotently_and_records_are_guild_scoped(self):
        async def exercise():
            with tempfile.TemporaryDirectory() as folder:
                db = Database(Path(folder) / "appointments.sqlite3")
                await db.connect()
                try:
                    columns = await db.fetchall("PRAGMA table_info(appointments)")
                    self.assertIn("reminder_sent", {row["name"] for row in columns})
                    self.assertIn("timezone", {row["name"] for row in columns})
                    base = (17, 101, 9001, "Meeting", "", 2000.0, 5600.0, "Asia/Amman", 1100.0, 1000.0)
                    await db.execute(
                        "INSERT INTO appointments(guild_id,channel_id,creator_id,title,description,starts_at,ends_at,timezone,reminder_at,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)",
                        base,
                    )
                    await db.execute(
                        "INSERT INTO appointments(guild_id,channel_id,creator_id,title,description,starts_at,ends_at,timezone,reminder_at,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)",
                        (18, *base[1:]),
                    )
                    guild_17 = await db.fetchall("SELECT id FROM appointments WHERE guild_id=? AND creator_id=?", (17, 9001))
                    guild_18 = await db.fetchall("SELECT id FROM appointments WHERE guild_id=? AND creator_id=?", (18, 9001))
                    self.assertEqual(len(guild_17), 1)
                    self.assertEqual(len(guild_18), 1)
                    self.assertNotEqual(guild_17[0]["id"], guild_18[0]["id"])
                    # The one-shot claim is a conditional update: only the first worker can claim it.
                    self.assertEqual(await db.execute("UPDATE appointments SET reminder_sent=1 WHERE id=? AND reminder_sent=0", (guild_17[0]["id"],)), 1)
                    self.assertEqual(await db.execute("UPDATE appointments SET reminder_sent=1 WHERE id=? AND reminder_sent=0", (guild_17[0]["id"],)), 0)
                    await db.close()
                    # Startup schema is safe to apply again and existing appointments remain intact.
                    await db.connect()
                    rows = await db.fetchall("SELECT guild_id,reminder_sent FROM appointments ORDER BY guild_id")
                    self.assertEqual([(row["guild_id"], row["reminder_sent"]) for row in rows], [(17, 1), (18, 0)])
                finally:
                    await db.close()
        asyncio.run(exercise())

    def test_appointments_cancelled_in_one_guild_do_not_change_another(self):
        async def exercise():
            with tempfile.TemporaryDirectory() as folder:
                db = Database(Path(folder) / "appointments.sqlite3")
                await db.connect()
                try:
                    for guild_id in (31, 32):
                        await db.execute(
                            "INSERT INTO appointments(guild_id,channel_id,creator_id,title,starts_at,ends_at,timezone,reminder_at,created_at) VALUES(?,?,?,?,?,?,?,?,?)",
                            (guild_id, 501, 9001, "Event", 2000.0, 3000.0, "UTC", 1100.0, 1000.0),
                        )
                    await db.execute("UPDATE appointments SET status='cancelled' WHERE guild_id=? AND creator_id=?", (31, 9001))
                    statuses = await db.fetchall("SELECT guild_id,status FROM appointments ORDER BY guild_id")
                    self.assertEqual([(row["guild_id"], row["status"]) for row in statuses], [(31, "cancelled"), (32, "scheduled")])
                finally:
                    await db.close()
        asyncio.run(exercise())


if __name__ == "__main__":
    unittest.main(verbosity=1)
