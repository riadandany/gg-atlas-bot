import unittest
from helpdesk_rules import average, clean_tag, duration, normalize_days, report_summary

class Helpdesk(unittest.TestCase):
    def test_rules(self):
        self.assertEqual(duration(3720), "1 س 2 د")
        self.assertEqual(average([{"a": 10, "b": 70}, {"a": 10, "b": None}], "a", "b"), 60)
        self.assertEqual(clean_tag("=SUM(1)"), "SUM(1)")

    def test_empty_report_summary(self):
        self.assertEqual(report_summary([]), {
            "states": {}, "first_reply_average": None, "awaiting_first_reply": 0,
        })

    def test_report_summary_counts_states_and_unanswered_boundary(self):
        rows = [
            {"status": "open", "created": 100, "first_reply": 160},
            {"status": "open", "created": 200, "first_reply": None},
            {"status": "closed", "created": 300, "first_reply": 300},
            {"status": None, "created": 400, "first_reply": 0},
        ]
        self.assertEqual(report_summary(rows), {
            "states": {"closed": 1, "open": 2, "غير محددة": 1},
            "first_reply_average": 30,
            "awaiting_first_reply": 2,
        })

    def test_report_day_bounds_and_invalid_values(self):
        self.assertEqual(normalize_days(0), 1)
        self.assertEqual(normalize_days(-12), 1)
        self.assertEqual(normalize_days(365), 365)
        self.assertEqual(normalize_days(900), 365)
        self.assertEqual(normalize_days("not-a-number"), 30)
        self.assertEqual(normalize_days(None), 30)
