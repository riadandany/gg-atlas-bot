import unittest
from log_events import audit_key

class Logs(unittest.TestCase):
    def test_mapping(self):
        self.assertEqual(audit_key("member_update", {"timed_out_until"}), "timeout")
        self.assertEqual(audit_key("overwrite_create", set()), "channel_update")
        self.assertEqual(audit_key("role_delete", set()), "role_delete")
        self.assertIsNone(audit_key("member_move", set()))
