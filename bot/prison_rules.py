"""مطابقة قواعد السجن: منطق نقي بدون ديسكورد لكي نقدر نختبره.

القاعدة عبارة (مثلاً: discord.com/oauth2) ومدة بالدقائق (0 = حتى يفك الأدمن).
المطابقة لا تفرق بين الحروف الكبيرة والصغيرة، وتتجاهل المسافات داخل الرسالة
حتى لا يهرب المخالف بكتابة "discord . com".
"""
from __future__ import annotations

MIN_PHRASE = 2
MAX_PHRASE = 100


def clean_phrase(raw: str) -> str | None:
    """يرجّع العبارة منظفة، أو None إذا كانت غير صالحة."""
    phrase = " ".join(raw.lower().split())
    if not (MIN_PHRASE <= len(phrase) <= MAX_PHRASE):
        return None
    return phrase


def _compact(text: str) -> str:
    return "".join(text.split())


def find_hit(content: str, rules: list[tuple[str, int]]) -> tuple[str, int] | None:
    """أول قاعدة تنطبق على الرسالة، أو None."""
    lowered = content.lower()
    compact = _compact(lowered)
    for phrase, minutes in rules:
        if phrase in lowered or _compact(phrase) in compact:
            return phrase, minutes
    return None
