import asyncio
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import discord

from database import Database
from cogs.schedule import Schedule
from cogs.staff_shifts import StaffShifts
from streak_rules import STREAK_TZ


class ComparableRole:
    def __init__(self, role_id: int):
        self.id = role_id
        self.managed = False

    def is_default(self) -> bool:
        return False

    def __ge__(self, _other) -> bool:
        return False


class Phase10RecoveryTests(unittest.TestCase):
    def test_active_shift_role_is_reconciled_after_process_restart(self):
        async def exercise():
            role = ComparableRole(222)
            member = MagicMock(spec=discord.Member)
            member.id = 111
            member.roles = []
            member.add_roles = AsyncMock()
            member.remove_roles = AsyncMock()

            guild = MagicMock(spec=discord.Guild)
            guild.id = 333
            guild.me = SimpleNamespace(top_role=ComparableRole(999))
            guild.get_role.return_value = role
            guild.get_member.return_value = member
            guild.fetch_member = AsyncMock(return_value=member)

            site = MagicMock()
            site.session = object()
            site.shift_role_released = AsyncMock()
            site.shift_runtime = AsyncMock(return_value={
                "settings": {"enabled": True},
                "sessions": [{
                    "id": "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
                    "user_id": "111",
                    "started_at": datetime.now(timezone.utc).isoformat(),
                    "role_owned": True,
                    "role_id": "222",
                    "active": True,
                    "completed_afk_seconds": 0,
                    "afk_started_at": None,
                }],
            })
            bot = MagicMock()
            bot.guilds = [guild]
            bot.get_cog.return_value = site

            # A newly constructed cog represents the process after restart. Its
            # first reconciliation reads durable Postgres state and restores the role.
            restarted_cog = StaffShifts(bot)
            await StaffShifts.reconcile.coro(restarted_cog)

            site.shift_runtime.assert_awaited_once_with(guild.id)
            member.add_roles.assert_awaited_once_with(role, reason="ATLAS staff shift started")
            site.shift_role_released.assert_not_awaited()

        asyncio.run(exercise())

    def test_due_scheduled_message_is_not_resent_after_restart(self):
        async def exercise():
            with tempfile.TemporaryDirectory() as folder:
                path = Path(folder) / "schedule.sqlite3"
                db = Database(path)
                await db.connect()
                now = datetime.now(STREAK_TZ)
                await db.execute(
                    "INSERT INTO scheduled_messages(guild_id,channel_id,message,hour,minute,repeat,weekday,next_run) "
                    "VALUES(?,?,?,?,?,?,?,?)",
                    (333, 444, "one delivery", now.hour, now.minute, "once", now.weekday(), now.timestamp() - 1),
                )
                row = dict(await db.fetchone("SELECT id,guild_id,channel_id,message,hour,minute,repeat,weekday FROM scheduled_messages LIMIT 1"))

                channel = MagicMock(spec=discord.TextChannel)
                channel.send = AsyncMock()
                guild = MagicMock(spec=discord.Guild)
                guild.get_channel.return_value = channel
                bot = MagicMock()
                bot.db = db
                bot.get_guild.return_value = guild

                with patch("cogs.schedule.asyncio.sleep", new=AsyncMock()):
                    await Schedule(bot)._send(row, now)
                channel.send.assert_awaited_once()
                self.assertEqual(channel.send.await_args.args, ("one delivery",))
                self.assertFalse(channel.send.await_args.kwargs["allowed_mentions"].everyone)
                await db.close()

                # Reopen the same SQLite file and invoke a fresh cog with the stale
                # due row, as can happen when a worker was interrupted around restart.
                reopened = Database(path)
                await reopened.connect()
                bot_after_restart = MagicMock()
                bot_after_restart.db = reopened
                bot_after_restart.get_guild.return_value = guild
                with patch("cogs.schedule.asyncio.sleep", new=AsyncMock()):
                    await Schedule(bot_after_restart)._send(row, now)

                channel.send.assert_awaited_once()
                self.assertIsNone(await reopened.fetchone("SELECT id FROM scheduled_messages WHERE id=?", (row["id"],)))
                await reopened.close()

        asyncio.run(exercise())


if __name__ == "__main__":
    unittest.main(verbosity=1)
