import unittest
from setup_rules import STEPS, guide, progress

class Setup(unittest.TestCase):
    def test_progress_and_escape(self):
        self.assertEqual(progress({})[0], 0)
        self.assertEqual(progress({k: 1 for k, _ in STEPS}), (100, []))
        self.assertNotIn("<img>", guide([("/x", "<img>")]))
