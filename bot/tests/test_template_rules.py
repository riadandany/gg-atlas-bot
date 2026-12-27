import unittest
from template_rules import parse_code, safe_bits

class TemplateRules(unittest.TestCase):
    def test_code(self):
        self.assertEqual(parse_code("https://discord.new/AbC123"), "AbC123")
        self.assertEqual(parse_code("discord.com/template/xy9"), "xy9")
        self.assertIsNone(parse_code("https://evil.com/x"))

    def test_bits(self):
        self.assertEqual(safe_bits(8 | 1024, 8 | 1024), 1024)
        self.assertEqual(safe_bits(2048, 1024), 0)
