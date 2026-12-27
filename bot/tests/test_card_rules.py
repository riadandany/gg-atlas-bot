import unittest
from card_rules import clean_card

class Card(unittest.TestCase):
    def test_defaults_and_bad_input(self):
        card = clean_card({"x": 500, "style": "nope", "color": "red"})
        self.assertEqual((card["x"], card["ty"], card["style"], card["color"]), (100, 27, "classic", ""))
