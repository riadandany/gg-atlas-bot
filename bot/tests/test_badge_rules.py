import unittest
from badge_rules import badges

class Badges(unittest.TestCase):
    def test_thresholds(self):
        self.assertEqual(badges(0, 0, 0, 0), [])
        self.assertEqual(len(badges(1000, 365, 10, 5)), 6)
