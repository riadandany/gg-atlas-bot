"""Pure validation and conflict rules for one-off guild appointments."""
from __future__ import annotations

import re
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
TIME_RE = re.compile(r"^(?:[01]\d|2[0-3]):[0-5]\d$")
MIN_LEAD = timedelta(minutes=15)
MAX_AHEAD = timedelta(days=90)
MIN_DURATION_MINUTES = 15
MAX_DURATION_MINUTES = 8 * 60
DEFAULT_TIMEZONE = "Asia/Amman"


def parse_appointment_start(date_text: str, time_text: str, timezone_name: str, *, now: datetime | None = None) -> datetime:
    """Return UTC start time; reject bad zones, DST gaps/folds and unsafe scheduling windows."""
    if not DATE_RE.fullmatch(date_text or "") or not TIME_RE.fullmatch(time_text or ""):
        raise ValueError("استخدم التاريخ YYYY-MM-DD والوقت HH:MM بصيغة 24 ساعة.")
    if not isinstance(timezone_name, str) or len(timezone_name) > 64:
        raise ValueError("اسم المنطقة الزمنية غير صالح؛ مثال: Asia/Amman.")
    try:
        zone = ZoneInfo(timezone_name)
    except (ZoneInfoNotFoundError, ValueError):
        raise ValueError("منطقة زمنية غير معروفة. استخدم اسم IANA مثل Asia/Amman.") from None
    try:
        naive = datetime.strptime(f"{date_text} {time_text}", "%Y-%m-%d %H:%M")
    except ValueError:
        raise ValueError("التاريخ غير صالح.") from None

    first = naive.replace(tzinfo=zone, fold=0)
    second = naive.replace(tzinfo=zone, fold=1)
    first_roundtrip = first.astimezone(timezone.utc).astimezone(zone).replace(tzinfo=None)
    second_roundtrip = second.astimezone(timezone.utc).astimezone(zone).replace(tzinfo=None)
    if first_roundtrip != naive or second_roundtrip != naive:
        raise ValueError("هذا الوقت المحلي غير موجود بسبب تغيير التوقيت الصيفي.")
    if first.utcoffset() != second.utcoffset():
        raise ValueError("هذا الوقت المحلي ملتبس بسبب تغيير التوقيت الصيفي؛ اختر وقتاً آخر.")

    current = now or datetime.now(timezone.utc)
    if current.tzinfo is None:
        raise ValueError("يجب أن يكون الوقت المرجعي محدداً بمنطقة زمنية.")
    current_utc = current.astimezone(timezone.utc)
    start_utc = first.astimezone(timezone.utc)
    if start_utc < current_utc + MIN_LEAD:
        raise ValueError("يجب أن يكون الموعد بعد 15 دقيقة على الأقل.")
    if start_utc > current_utc + MAX_AHEAD:
        raise ValueError("يمكن إنشاء المواعيد خلال 90 يوماً فقط.")
    return start_utc


def validate_duration(duration_minutes: int) -> None:
    if isinstance(duration_minutes, bool) or not isinstance(duration_minutes, int):
        raise ValueError("المدة يجب أن تكون رقماً صحيحاً بالدقائق.")
    if not MIN_DURATION_MINUTES <= duration_minutes <= MAX_DURATION_MINUTES:
        raise ValueError(f"المدة يجب أن تكون بين {MIN_DURATION_MINUTES} و{MAX_DURATION_MINUTES} دقيقة.")


def validate_title(title: str) -> str:
    if not isinstance(title, str):
        raise ValueError("عنوان الموعد مطلوب.")
    result = title.strip()
    if not 3 <= len(result) <= 100:
        raise ValueError("عنوان الموعد يجب أن يكون بين 3 و100 حرف.")
    return result


def validate_description(description: str) -> str:
    if not isinstance(description, str) or len(description) > 1000:
        raise ValueError("وصف الموعد لا يتجاوز 1000 حرف.")
    return description.strip()


def overlaps(start: float, end: float, existing: list[tuple[float, float]]) -> bool:
    """Appointments use half-open intervals, so adjacent appointments are allowed."""
    return any(start < other_end and end > other_start for other_start, other_end in existing)
