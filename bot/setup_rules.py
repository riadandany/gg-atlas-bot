"""Setup checklist, ready themes and the command guide page. No discord import."""
from html import escape

STEPS = (("welcome_channel", "قناة الترحيب"), ("log_channel", "قناة السجلات"), ("autorole_id", "رتبة تلقائية"),
         ("application_review_channel", "مراجعة التقديمات"), ("ticket_panels", "لوحة تذاكر"),
         ("anti_link", "منع الروابط"), ("anti_spam", "منع السبام"), ("anti_raid", "حماية الانضمام"),
         ("notify_channel", "الملخص اليومي"), ("atlas_backups", "نسخة احتياطية"))

# name: (title, colour, welcome card style)
THEMES = {
    "gold": ("Royal Gold", "#d8b566", "classic"), "neon": ("Cyber Neon", "#22d3ee", "neon"),
    "desert": ("Desert Night", "#d9975b", "glass"), "ocean": ("Ocean Blue", "#3b82f6", "center"),
    "crimson": ("Crimson Guard", "#e0445a", "classic"), "black": ("Luxury Black", "#b8b8c0", "minimal"),
}

def progress(settings: dict) -> tuple[int, list[str]]:
    missing = [label for key, label in STEPS if not settings.get(key)]
    return round(100 * (len(STEPS) - len(missing)) / len(STEPS)), missing

def guide(rows: list[tuple[str, str]]) -> str:
    items = "".join(f"<li><code dir=ltr>{escape(n)}</code> — {escape(d)}</li>" for n, d in rows)
    return ('<!doctype html><html lang=ar dir=rtl><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1">'
            '<title>أوامر ATLAS</title><style>body{margin:auto;max-width:800px;padding:18px;background:#101014;color:#f6f4ef;font-family:system-ui}'
            'input{width:100%;box-sizing:border-box;padding:12px;border-radius:12px}li{margin:9px 0}code{color:#e9c678}</style>'
            f'<h1>أوامر ATLAS ({len(rows)})</h1><input placeholder="ابحث" oninput="for(const l of document.querySelectorAll(\'li\'))'
            f'l.hidden=!l.textContent.toLowerCase().includes(this.value.toLowerCase())"><ul>{items}</ul>')
