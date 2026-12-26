"""حسابات الوقت للجدولة والأعياد والمواسم: منطق نقي بدون ديسكورد، قابل للاختبار."""
from __future__ import annotations

import calendar
from datetime import datetime, timedelta


def parse_hhmm(raw: str) -> tuple[int, int] | None:
    """يحوّل '18:30' إلى (18, 30)، أو None إذا الصيغة غلط."""
    parts = raw.strip().split(":")
    if len(parts) != 2 or not all(p.isdigit() for p in parts):
        return None
    hour, minute = int(parts[0]), int(parts[1])
    if not (0 <= hour <= 23 and 0 <= minute <= 59):
        return None
    return hour, minute


def next_daily(now: datetime, hour: int, minute: int) -> datetime:
    """أقرب موعد يومي بعد الآن."""
    candidate = now.replace(hour=hour, minute=minute, second=0, microsecond=0)
    if candidate <= now:
        candidate += timedelta(days=1)
    return candidate


def next_weekly(now: datetime, hour: int, minute: int, weekday: int) -> datetime:
    """أقرب موعد أسبوعي في نفس يوم الأسبوع (0=الإثنين ... 6=الأحد)."""
    delta = (weekday - now.weekday()) % 7
    candidate = now.replace(hour=hour, minute=minute, second=0, microsecond=0) + timedelta(days=delta)
    if candidate <= now:
        candidate += timedelta(days=7)
    return candidate


def valid_birthday(day: int, month: int) -> bool:
    """يقبل 29 فبراير لأن السنة الكبيسة ممكنة."""
    if not 1 <= month <= 12:
        return False
    return 1 <= day <= calendar.monthrange(2000, month)[1]


def month_key(now: datetime) -> str:
    return now.strftime("%Y-%m")
