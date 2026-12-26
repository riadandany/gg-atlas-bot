import sys

# test_ai_core leaves a stand-in aiohttp behind; discord needs the real one.
if not hasattr(sys.modules.get("aiohttp"), "__file__"):
    sys.modules.pop("aiohttp", None)

import dashboard_settings as dash
from database import DEFAULTS


def test_defaults_match_bot_defaults():
    for key, field in dash.FIELDS.items():
        if key in DEFAULTS and "default" in field:
            assert field["default"] == DEFAULTS[key], key


def test_values_are_bounded():
    assert dash.clean(None, "spam_threshold", 999) == 15
    assert dash.clean(None, "raid_mode", "ban") is dash.SKIP
    assert dash.clean(None, "autoreplies", [{"trigger": " a ", "reply": "b"}, {"trigger": "", "reply": "x"}]) == [
        {"trigger": "a", "reply": "b", "exact": False}
    ]
