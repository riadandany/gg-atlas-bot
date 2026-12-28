"""Builds a self-contained dashboard page from plain data. Everything from Discord is escaped."""
from html import escape

def bars(title: str, rows: list[tuple[str, int]]) -> str:
    top = max((n for _, n in rows), default=0) or 1
    body = "".join(
        f'<div class=r><span>{escape(str(label))}</span><i><b style="width:{n * 100 // top}%"></b></i><em>{n:,}</em></div>'
        for label, n in rows) or "<p>لا توجد بيانات بعد.</p>"
    return f"<section><h2>{escape(title)}</h2>{body}</section>"

def render(name: str, cards: list[tuple[str, str]], charts: list[tuple[str, list]], events: list[tuple[str, str]]) -> str:
    head = "".join(f"<div class=c><small>{escape(a)}</small><strong>{escape(b)}</strong></div>" for a, b in cards)
    feed = "".join(f"<li><small>{escape(t)}</small> {escape(x)}</li>" for t, x in events) or "<li>لا أحداث بعد.</li>"
    return f"""<!doctype html><html lang=ar dir=rtl><meta charset=utf-8>
<meta name=viewport content="width=device-width,initial-scale=1"><title>{escape(name)}</title><style>
body{{margin:auto;max-width:900px;padding:20px;background:#101014;color:#f6f4ef;font-family:Cairo,system-ui,sans-serif}}h1{{color:#e9c678}}
.g{{display:grid;gap:10px;grid-template-columns:repeat(auto-fit,minmax(150px,1fr))}}.c,section{{background:#ffffff0d;border:1px solid #ffffff22;border-radius:18px;padding:14px}}
.c strong{{display:block;font-size:26px}}section{{margin-top:14px}}.r{{display:grid;grid-template-columns:110px 1fr 60px;gap:8px;align-items:center;margin:5px 0}}
.r span{{overflow:hidden;white-space:nowrap;text-overflow:ellipsis}}i{{background:#ffffff14;border-radius:9px}}b{{display:block;height:10px;border-radius:9px;background:#d8b566}}
</style><h1>{escape(name)}</h1><div class=g>{head}</div>{"".join(bars(*c) for c in charts)}<section><h2>آخر الأحداث</h2><ul>{feed}</ul></section>"""
