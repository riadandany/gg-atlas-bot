import unittest
from guard_rules import risk, too_young

class Guard(unittest.TestCase):
    def test_rules(self):
        self.assertTrue(too_young(2, 7))
        self.assertFalse(too_young(2, 0))
        self.assertIn("مرتفع", risk(20, 0))
        self.assertIn("منخفض", risk(1, 0))
