import unittest
from helpdesk_rules import average, clean_tag, duration

class Helpdesk(unittest.TestCase):
    def test_rules(self):
        self.assertEqual(duration(3720), "1 س 2 د")
        self.assertEqual(average([{"a": 10, "b": 70}, {"a": 10, "b": None}], "a", "b"), 60)
        self.assertEqual(clean_tag("=SUM(1)"), "SUM(1)")
