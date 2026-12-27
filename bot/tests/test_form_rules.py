import unittest
from form_rules import questions

class Forms(unittest.TestCase):
    def test_limits(self):
        self.assertEqual(len(questions("\n".join("abcdefg"))), 5)
        self.assertEqual(questions("a\n\na"), ["a"])
        self.assertEqual(questions("", ["x"]), ["x"])
