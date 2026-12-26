"""قواعد الستريك: منطق نقي بدون ديسكورد، لذلك نقدر نختبره لحاله.

كل دالة تاخذ الحالة واليوم الحالي وترجع حالة جديدة. ما تكتب بقاعدة البيانات
ولا ترسل رسائل؛ هذا شغل cogs/streaks.py.
"""
from __future__ import annotations

from dataclasses import dataclass, replace
from datetime import date, datetime, time, timedelta, timezone

# توقيت بغداد وعمّان (UTC+3). الأردن ألغى التوقيت الصيفي سنة 2022، فالإزاحة ثابتة.
STREAK_TZ = timezone(timedelta(hours=3))
REMIND_AT = time(hour=0, minute=0, second=5, tzinfo=STREAK_TZ)

MAX_SHIELDS = 3          # أقصى عدد دروع يحملها العضو
SHIELD_EVERY = 7         # كل كم يوم متواصل يكسب درع
MILESTONES = (7, 14, 30, 50, 100, 200, 365)
RESTORE_PHRASES = frozenset({"ارجاع الستريك", "ارجاع ستريك"})


@dataclass(frozen=True)
class StreakState:
    current: int = 0
    best: int = 0
    last_day: date | None = None   # آخر يوم انحسبت فيه رسالة
    shields: int = 0
    lost: int = 0                  # ستريك انكسر اليوم ويقدر يرجع
    lost_day: date | None = None   # اليوم اللي انكسر فيه (للاسترجاع فقط)


@dataclass(frozen=True)
class Outcome:
    state: StreakState
    counted: bool = False          # انحسبت رسالة اليوم
    restored: bool = False         # نجح الاسترجاع
    failed_reason: str | None = None  # "nothing" | "no_shields" | None
    milestone: int | None = None
    shield_earned: bool = False
    broke_today: bool = False      # انكسر الستريك بهذي الرسالة (يقدر يرجع اليوم)


def today() -> date:
    return datetime.now(STREAK_TZ).date()


def normalize(text: str) -> str:
    """يوحّد الهمزات والمسافات حتى يتعرف على أمر الاسترجاع بكل الصيغ."""
    cleaned = text.strip().replace("أ", "ا").replace("إ", "ا").replace("آ", "ا")
    return " ".join(cleaned.split())


def is_restore_phrase(text: str) -> bool:
    return normalize(text) in RESTORE_PHRASES


def missed_days(last_day: date | None, day: date) -> int:
    """عدد الأيام الكاملة اللي فاتت بعد آخر يوم انحسب."""
    if last_day is None:
        return 0
    return max((day - last_day).days - 1, 0)


def display_current(state: StreakState, day: date) -> int:
    """الستريك اللي ينعرض للناس: صفر إذا انكسر ولم يتم استرجاعه."""
    return state.current if missed_days(state.last_day, day) == 0 else 0


def can_restore(state: StreakState, day: date) -> bool:
    """يقدر يرجع ستريك إذا: انكسر ليوم واحد بالضبط، أو انكسر اليوم وكان محفوظ."""
    if state.lost > 0 and state.lost_day == day:
        return True
    return state.last_day is not None and state.last_day != day and missed_days(state.last_day, day) == 1


def shields_slots(shields: int) -> str:
    return "🛡️" * shields + "▫️" * (MAX_SHIELDS - shields)


def days_to_next_shield(current: int) -> int:
    return SHIELD_EVERY - (current % SHIELD_EVERY) if current % SHIELD_EVERY else SHIELD_EVERY


def reminder_kind(state: StreakState, day: date) -> str | None:
    """يحدد نوع التذكير اللي ينرسل لصاحب الستريك عند بداية اليوم."""
    if state.current <= 0 or state.last_day is None or state.last_day == day:
        return None
    missed = missed_days(state.last_day, day)
    if missed == 0:
        return "final"      # الستريك يروح إذا ما كتب اليوم
    if missed == 1 and state.shields > 0:
        return "restore"    # فات يوم واحد وعنده درع
    return None


def register_message(state: StreakState, day: date) -> Outcome:
    """يحسب رسالة عضو في روم الستريك."""
    if state.last_day == day:
        return Outcome(state=state)  # رسالة ثانية بنفس اليوم ما تنحسب

    missed = missed_days(state.last_day, day)
    kept_lost = (state.lost, state.lost_day) if state.lost_day == day else (0, None)

    continuing = state.last_day is not None and missed == 0
    if continuing:
        new_current = state.current + 1
        lost, lost_day = kept_lost
        broke = False
    else:
        # انكسر الستريك. الدرع يغطي يوم واحد فقط، فلا يرجع أي فجوة أطول.
        broke = state.current > 0 and missed == 1 and state.shields > 0
        lost, lost_day = (state.current, day) if broke else (0, None)
        new_current = 1

    shields, earned, milestone = state.shields, False, None
    if continuing:
        if new_current % SHIELD_EVERY == 0 and shields < MAX_SHIELDS:
            shields += 1
            earned = True
        if new_current in MILESTONES:
            milestone = new_current

    new_state = StreakState(
        current=new_current,
        best=max(state.best, new_current),
        last_day=day,
        shields=shields,
        lost=lost,
        lost_day=lost_day,
    )
    return Outcome(
        state=new_state,
        counted=True,
        milestone=milestone,
        shield_earned=earned,
        broke_today=broke,
    )


def restore(state: StreakState, day: date) -> Outcome:
    """يحاول يرجّع الستريك المكسور باستهلاك درع واحد."""
    if not can_restore(state, day):
        return Outcome(state=state, failed_reason="nothing")
    if state.shields < 1:
        return Outcome(state=state, failed_reason="no_shields")

    # الحالة ١: انكسر وكتب اليوم بعدها، فنرجّع القيمة المحفوظة فوق الستريك الجديد.
    if state.lost > 0 and state.lost_day == day:
        restored_total = state.lost + state.current
        new_state = replace(
            state,
            current=restored_total,
            best=max(state.best, restored_total),
            shields=state.shields - 1,
            lost=0,
            lost_day=None,
        )
        return Outcome(
            state=new_state,
            counted=False,
            restored=True,
            milestone=restored_total if restored_total in MILESTONES else None,
        )

    # الحالة ٢: ما كتب اليوم بعد. نسد الفجوة بيوم أمس ثم نحسب رسالة اليوم كأي يوم متواصل.
    yesterday = day - timedelta(days=1)
    bridged = replace(state, last_day=yesterday, shields=state.shields - 1)
    counted = register_message(bridged, day)
    return replace(counted, restored=True)
