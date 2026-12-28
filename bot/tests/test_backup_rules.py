import unittest
from backup_rules import pick, remap

class Backup(unittest.TestCase):
    def test_parts_and_ids(self):
        data = {"welcome_channel": 1, "anti_raid": True, "atlas_backups": []}
        self.assertEqual(list(pick(data, "welcome")), ["welcome_channel"])
        self.assertNotIn("atlas_backups", pick(data, "all"))
        self.assertEqual(remap({"a": ["1", 1, True]}, {"1": 9}), {"a": ["9", 9, True]})
