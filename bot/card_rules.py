"""Welcome card options. Missing keys keep the original classic design."""
import re

STYLES = ("classic", "center", "minimal", "neon", "glass")

def clean_card(value) -> dict:
    value = value if isinstance(value, dict) else {}
    def number(key, default, low=0, high=100):
        try:
            return min(high, max(low, int(value.get(key, default))))
        except (TypeError, ValueError):
            return default
    color = str(value.get("color") or "")
    return {"x": number("x", 19), "y": number("y", 50), "size": number("size", 48, 20, 80),
            "tx": number("tx", 36), "ty": number("ty", 27), "ts": number("ts", 100, 60, 150),
            "text": bool(value.get("text", True)),
            "style": value.get("style") if value.get("style") in STYLES else "classic",
            "color": color if re.fullmatch(r"#[0-9a-fA-F]{6}", color) else ""}
