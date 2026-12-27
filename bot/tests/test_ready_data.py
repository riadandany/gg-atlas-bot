import unittest
from ready_data import READY, template_data

class Ready(unittest.TestCase):
    def test_shape(self):
        for key in READY:
            channels = template_data(key)["channels"]
            self.assertEqual(len({c["id"] for c in channels}), len(channels))
            self.assertIn("السجلات", [c["name"] for c in channels])
