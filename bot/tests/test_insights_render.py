import unittest
from insights_render import render

class Insights(unittest.TestCase):
    def test_escapes(self):
        page = render("<script>", [("a", "1")], [("t", [("<img>", 3)])], [("now", "<b>")])
        self.assertNotIn("<script>", page)
        self.assertNotIn("<img>", page)
