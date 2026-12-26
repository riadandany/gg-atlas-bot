import sys, unittest
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from prison_rules import clean_phrase, find_hit

class PrisonRuleTests(unittest.TestCase):
    def test_clean_phrase_normalizes(self):
        self.assertEqual(clean_phrase("  Discord.COM/OAuth2  "), "discord.com/oauth2")
        self.assertIsNone(clean_phrase("a"))
        self.assertIsNone(clean_phrase("x" * 101))

    def test_match_plain_link(self):
        rules = [("discord.com/oauth2", 0)]
        self.assertEqual(find_hit("ادخل https://discord.com/oauth2/authorize?x", rules), ("discord.com/oauth2", 0))

    def test_match_case_insensitive(self):
        rules = [("discord.com/oauth2", 60)]
        self.assertEqual(find_hit("DISCORD.COM/OAUTH2", rules), ("discord.com/oauth2", 60))

    def test_match_survives_spacing_evasion(self):
        rules = [("discord.com/oauth2", 60)]
        self.assertIsNotNone(find_hit("discord . com /oauth2", rules))

    def test_no_match(self):
        self.assertIsNone(find_hit("مرحبا كيفك", [("discord.com/oauth2", 60)]))

    def test_first_rule_wins(self):
        rules = [("spam", 5), ("spam bot", 60)]
        self.assertEqual(find_hit("spam bot", rules), ("spam", 5))

if __name__ == "__main__":
    unittest.main(verbosity=1)
