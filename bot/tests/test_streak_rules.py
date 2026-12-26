import sys, unittest
from datetime import date, timedelta
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from streak_rules import (StreakState, register_message, restore, reminder_kind,
                          display_current, can_restore, is_restore_phrase,
                          days_to_next_shield)

D0 = date(2026, 12, 1)
def d(n): return D0 + timedelta(days=n)


class RegisterTests(unittest.TestCase):
    def test_first_message_starts_streak(self):
        out = register_message(StreakState(), d(0))
        self.assertTrue(out.counted)
        self.assertEqual(out.state.current, 1)
        self.assertEqual(out.state.best, 1)

    def test_second_message_same_day_not_counted(self):
        s = register_message(StreakState(), d(0)).state
        out = register_message(s, d(0))
        self.assertFalse(out.counted)
        self.assertEqual(out.state.current, 1)

    def test_consecutive_days_increment(self):
        s = StreakState()
        for i in range(5):
            s = register_message(s, d(i)).state
        self.assertEqual(s.current, 5)
        self.assertEqual(s.best, 5)

    def test_shield_earned_every_seven_days(self):
        s = StreakState()
        earned = []
        for i in range(7):
            out = register_message(s, d(i))
            s = out.state
            earned.append(out.shield_earned)
        self.assertTrue(earned[-1])
        self.assertEqual(s.shields, 1)

    def test_shields_capped_at_max(self):
        s = StreakState(current=20, best=20, last_day=d(-1), shields=3)
        out = register_message(s, d(0))  # current 21 -> 21 % 7 == 0
        self.assertEqual(out.state.shields, 3)
        self.assertFalse(out.shield_earned)

    def test_milestone_reported(self):
        s = StreakState(current=29, best=29, last_day=d(-1))
        out = register_message(s, d(0))
        self.assertEqual(out.milestone, 30)

    def test_break_without_shield_resets(self):
        s = StreakState(current=10, best=10, last_day=d(0), shields=0)
        out = register_message(s, d(2))  # missed one day, no shield
        self.assertEqual(out.state.current, 1)
        self.assertEqual(out.state.lost, 0)
        self.assertFalse(out.broke_today)
        self.assertEqual(out.state.best, 10)

    def test_break_with_shield_marks_restorable_today(self):
        s = StreakState(current=10, best=10, last_day=d(0), shields=1)
        out = register_message(s, d(2))
        self.assertTrue(out.broke_today)
        self.assertEqual(out.state.lost, 10)
        self.assertEqual(out.state.lost_day, d(2))
        self.assertEqual(out.state.current, 1)

    def test_long_gap_is_not_restorable_even_with_shields(self):
        s = StreakState(current=10, best=10, last_day=d(0), shields=2)
        out = register_message(s, d(5))  # missed 4 days
        self.assertEqual(out.state.lost, 0)
        self.assertFalse(out.broke_today)

    def test_lost_from_yesterday_is_cleared_next_day(self):
        s = StreakState(current=1, best=10, last_day=d(3), shields=1, lost=10, lost_day=d(3))
        out = register_message(s, d(4))
        self.assertEqual(out.state.lost, 0)
        self.assertEqual(out.state.lost_day, None)
        self.assertEqual(out.state.current, 2)


class RestoreTests(unittest.TestCase):
    def test_restore_before_posting_today_bridges_gap(self):
        # آخر كتابة قبل يومين، أمس فات. اليوم يرجّع ويستمر الستريك.
        s = StreakState(current=10, best=10, last_day=d(0), shields=1)
        out = restore(s, d(2))
        self.assertTrue(out.restored)
        self.assertEqual(out.state.current, 11)
        self.assertEqual(out.state.shields, 0)
        self.assertEqual(out.state.last_day, d(2))

    def test_restore_after_break_today_adds_lost(self):
        s = StreakState(current=10, best=10, last_day=d(0), shields=1)
        s = register_message(s, d(2)).state   # current=1, lost=10
        out = restore(s, d(2))
        self.assertTrue(out.restored)
        self.assertEqual(out.state.current, 11)
        self.assertEqual(out.state.lost, 0)
        self.assertEqual(out.state.shields, 0)

    def test_restore_fails_without_shield(self):
        s = StreakState(current=10, best=10, last_day=d(0), shields=0)
        out = restore(s, d(2))
        self.assertFalse(out.restored)
        self.assertEqual(out.failed_reason, "no_shields")

    def test_restore_fails_when_nothing_to_restore(self):
        s = StreakState(current=10, best=10, last_day=d(1), shields=2)
        out = restore(s, d(1))  # already posted today, nothing broke
        self.assertFalse(out.restored)
        self.assertEqual(out.failed_reason, "nothing")

    def test_restore_refused_for_multi_day_gap(self):
        s = StreakState(current=10, best=10, last_day=d(0), shields=2)
        out = restore(s, d(3))  # missed 2 days
        self.assertFalse(out.restored)
        self.assertEqual(out.failed_reason, "nothing")

    def test_restore_does_not_bypass_shield_count(self):
        s = StreakState(current=10, best=10, last_day=d(0), shields=1)
        out = restore(s, d(2))
        self.assertGreaterEqual(out.state.shields, 0)


class ReminderTests(unittest.TestCase):
    def test_final_warning_when_wrote_yesterday(self):
        s = StreakState(current=5, last_day=d(1), shields=0)
        self.assertEqual(reminder_kind(s, d(2)), "final")

    def test_restore_warning_when_missed_yesterday_with_shield(self):
        s = StreakState(current=5, last_day=d(0), shields=1)
        self.assertEqual(reminder_kind(s, d(2)), "restore")

    def test_no_restore_warning_without_shield(self):
        s = StreakState(current=5, last_day=d(0), shields=0)
        self.assertIsNone(reminder_kind(s, d(2)))

    def test_no_reminder_if_already_posted_today(self):
        s = StreakState(current=5, last_day=d(2), shields=1)
        self.assertIsNone(reminder_kind(s, d(2)))


class HelperTests(unittest.TestCase):
    def test_display_current_hides_broken(self):
        s = StreakState(current=9, last_day=d(0))
        self.assertEqual(display_current(s, d(1)), 9)
        self.assertEqual(display_current(s, d(2)), 0)

    def test_restore_phrase_variants(self):
        self.assertTrue(is_restore_phrase("  ارجاع الستريك "))
        self.assertTrue(is_restore_phrase("إرجاع الستريك"))
        self.assertTrue(is_restore_phrase("ارجاع   ستريك"))
        self.assertFalse(is_restore_phrase("ارجاع الستريك بسرعة"))

    def test_days_to_next_shield(self):
        self.assertEqual(days_to_next_shield(1), 6)
        self.assertEqual(days_to_next_shield(6), 1)
        self.assertEqual(days_to_next_shield(7), 7)


if __name__ == "__main__":
    unittest.main(verbosity=2)
