import sys, types, unittest
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
if "aiohttp" not in sys.modules:  # aiohttp مو مطلوب لفحص اللهجة نفسه
    stub = types.ModuleType("aiohttp")
    class ClientError(Exception): pass
    stub.ClientError = ClientError
    stub.ClientSession = object
    sys.modules["aiohttp"] = stub
from ai_core import dialect_issues, SYSTEM_PROMPT, STYLE_EXAMPLES, DEFAULT_MODEL

class DialectTests(unittest.TestCase):
    def test_clean_bedouin_jordanian_passes(self):
        self.assertEqual(dialect_issues("والله منيح يا خوي، شو بدك أساعدك فيه؟"), [])
        self.assertEqual(dialect_issues("هسه بدي أفهم شو صار، هيك زي ما بتقول"), [])
        self.assertEqual(dialect_issues("گال لي إنه راح يجي، وكيفك إنت؟"), [])
        self.assertEqual(dialect_issues("هلأ عشان نشوف، كتير وايد"), [])  # مستعملة بالأردن، ما تنمنع

    def test_gulf_detected(self):
        self.assertIn("خليجي", dialect_issues("شلونك يا زلمة؟"))
        self.assertIn("خليجي", dialect_issues("ابغى اعرف شنو الخبر"))

    def test_egyptian_detected(self):
        self.assertIn("مصري", dialect_issues("إزاي أساعدك دلوقتي؟"))
        self.assertIn("مصري", dialect_issues("ده شي عايز أوي"))

    def test_levantine_syrian_detected(self):
        self.assertIn("سوري/لبناني", dialect_issues("عم بحكي معك هلق"))

    def test_msa_detected(self):
        self.assertIn("فصحى", dialect_issues("لماذا لا تستطيع ذلك؟"))
        self.assertIn("فصحى", dialect_issues("سوف أقوم بذلك لقد انتهيت"))

    def test_city_jordanian_detected(self):
        self.assertIn("لهجة مدن", dialect_issues("تشيفك بخير؟"))

    def test_diacritics_do_not_hide_violations(self):
        self.assertIn("خليجي", dialect_issues("شَلونَك"))

    def test_prompt_and_examples_present(self):
        self.assertIn("أردني", SYSTEM_PROMPT)
        self.assertGreaterEqual(len(STYLE_EXAMPLES), 10)
        self.assertEqual(DEFAULT_MODEL, "openai/gpt-oss-120b")
        # كل أمثلة الرد يجب تكون أردنية نظيفة
        for ex in STYLE_EXAMPLES:
            if ex["role"] == "assistant":
                self.assertEqual(dialect_issues(ex["content"]), [], ex["content"])

if __name__ == "__main__":
    unittest.main(verbosity=1)
