"""Pure helpers for ticket reports."""
import csv
import io
from collections import Counter


def normalize_days(days, default: int = 30) -> int:
    """Return a usable report window, clamped to the supported 1–365 days."""
    try:
        days = int(days)
    except (TypeError, ValueError, OverflowError):
        days = default
    return max(1, min(days, 365))


def report_summary(rows):
    """Summarize ticket states, first-response timing, and tickets still awaiting a reply."""
    rows = list(rows)
    states = Counter(str(row.get("status") or "غير محددة") for row in rows)
    return {
        "states": dict(sorted(states.items())),
        "first_reply_average": average(rows, "created", "first_reply"),
        "awaiting_first_reply": sum(1 for row in rows if not row.get("first_reply")),
    }

def duration(seconds) -> str:
    if seconds is None:
        return "—"
    minutes = int(seconds // 60)
    return f"{minutes // 60} س {minutes % 60} د" if minutes >= 60 else f"{minutes} د"

def average(rows, start: str, end: str):
    values = [r[end] - r[start] for r in rows if r[end] and r[start]]
    return sum(values) / len(values) if values else None

def clean_tag(tag: str) -> str:
    """Short, and safe to open in a spreadsheet."""
    return tag.replace(",", " ").strip().lstrip("=+-@")[:20]

def to_csv(rows) -> bytes:
    out = io.StringIO()
    writer = csv.writer(out)
    writer.writerow(["ticket", "user", "staff", "status", "priority", "tags", "created", "first_reply", "closed"])
    for r in rows:
        writer.writerow([r[k] for k in ("id", "user_id", "claimed_by", "status", "priority", "tags", "created", "first_reply", "closed")])
    return out.getvalue().encode("utf-8-sig")
