"""Pure rules for the website's limited, deterministic setup assistant."""
from __future__ import annotations

import re
import unicodedata

ACTIONS = (
    ("do_welcome", ("الترحيب", "ترحيب", "welcome")),
    ("do_logs", ("السجلات", "سجل", "لوق", "logs", "log")),
    ("do_tickets", ("التذاكر", "تذكرة", "تكت", "tickets", "ticket")),
    ("do_protection", ("الحماية", "حمايه", "protect", "security")),
    ("do_azkar", ("الأذكار", "الاذكار", "اذكار", "azkar", "athkar")),
    ("do_levels", ("المستويات", "مستوى", "levels", "level")),
    ("do_suggest", ("الاقتراحات", "اقتراح", "suggestions", "suggestion")),
)

_DIACRITICS = re.compile(r"[\u064B-\u065F\u0670\u0640]")


def normalize_request(text: str) -> str:
    value = unicodedata.normalize("NFKC", str(text or "")).lower()
    value = _DIACRITICS.sub("", value)
    return value.translate(str.maketrans({"أ": "ا", "إ": "ا", "آ": "ا", "ى": "ي", "ة": "ه"}))


def _matches_alias(text: str, alias: str) -> bool:
    normalized = normalize_request(alias)
    if normalized.isascii():
        return re.search(r"(?<![a-z0-9])" + re.escape(normalized) + r"(?![a-z0-9])", text) is not None
    return normalized in text


def parse_setup_request(text: str) -> tuple[str, ...]:
    """Map supported Arabic/English feature mentions to one-shot setup keys."""
    normalized = normalize_request(text)
    if not normalized.strip():
        return ()
    if re.search(r"(?:^|\s)(?:لا|مش|ما|بدون|عدم|not|dont|don't)(?:\s|$)", normalized):
        return ()
    if any(token in normalized for token in ("الكل", "كل شيء", "كل شي", "كل الانظمه", "everything", "all systems")):
        return tuple(key for key, _ in ACTIONS)
    return tuple(
        key for key, aliases in ACTIONS
        if any(_matches_alias(normalized, alias) for alias in aliases)
    )
