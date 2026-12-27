import unittest
from tts_rules import chunks, stations

class Tts(unittest.TestCase):
    def test_chunks(self):
        parts = chunks("كلمة " * 100 + "x" * 450)
        self.assertTrue(all(0 < len(p) <= 200 for p in parts))
        self.assertEqual(chunks("  "), [])

    def test_stations(self):
        self.assertEqual(stations("a | https://x/y\nbad | file:///etc"), {"a": "https://x/y"})
