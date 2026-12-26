import sys, unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from time_rules import parse_hhmm, next_daily, next_weekly, valid_birthday, month_key

TZ = timezone(timedelta(hours=3))
def at(y, mo, d, h=12, mi=0): return datetime(y, mo, d, h, mi, tzinfo=TZ)

class TimeTests(unittest.TestCase):
    def test_parse(self):
        self.assertEqual(parse_hhmm("18:30"), (18, 30))
        self.assertEqual(parse_hhmm("9:05"), (9, 5))
        self.assertIsNone(parse_hhmm("25:00"))
        self.assertIsNone(parse_hhmm("1830"))
        self.assertIsNone(parse_hhmm("ab:cd"))

    def test_next_daily_today_and_tomorrow(self):
        self.assertEqual(next_daily(at(2026,12,26,10), 18, 0), at(2026,12,26,18))
        self.assertEqual(next_daily(at(2026,12,26,19), 18, 0), at(2026,12,27,18))

    def test_next_weekly_same_weekday_future(self):
        now = at(2026,12,26,10)  # Saturday
        sat = now.weekday()
        self.assertEqual(next_weekly(now, 18, 0, sat), at(2026,12,26,18))
        self.assertEqual(next_weekly(at(2026,12,26,19), 18, 0, sat), at(2027,1,2,18))

    def test_next_weekly_other_day(self):
        now = at(2026,12,26,10)  # Saturday; Monday=0 -> +2 days
        self.assertEqual(next_weekly(now, 9, 0, 0), at(2026,12,28,9))

    def test_valid_birthday(self):
        self.assertTrue(valid_birthday(29, 2))
        self.assertFalse(valid_birthday(30, 2))
        self.assertFalse(valid_birthday(1, 13))

    def test_month_key(self):
        self.assertEqual(month_key(at(2026,1,1)), "2026-01")

if __name__ == "__main__":
    unittest.main(verbosity=1)
