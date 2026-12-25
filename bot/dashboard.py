from __future__ import annotations

import asyncio
import html
import os
import secrets
import time
from urllib.parse import urlencode

import aiohttp
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import HTMLResponse, RedirectResponse
from starlette.middleware.sessions import SessionMiddleware


DISCORD_API = "https://discord.com/api/v10"


def _page(title: str, body: str, *, message: str = "") -> str:
    notice = f'<div class="notice">{html.escape(message)}</div>' if message else ""
    return f"""<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>{html.escape(title)} • ATLAS ULTRA</title>
<style>
:root{{color-scheme:dark;--bg:#080b13;--panel:#111827;--panel2:#151f30;--line:#27344a;--text:#f3f6fc;--muted:#9aa9bf;--accent:#d9b45c;--accent2:#f0d58c;--good:#49d6a1;--danger:#f07878}}
*{{box-sizing:border-box}}body{{margin:0;background:radial-gradient(ellipse at 82% 0%,#26314a 0,transparent 36%),radial-gradient(ellipse at 10% 30%,#29200e 0,transparent 30%),var(--bg);color:var(--text);font:15px/1.65 system-ui,Tahoma,Arial,sans-serif;min-height:100vh}}
.wrap{{width:min(1040px,calc(100% - 32px));margin:34px auto}}.top{{display:flex;justify-content:space-between;align-items:center;gap:20px;margin-bottom:28px;padding:14px 18px;border:1px solid #27344a;background:#0d1421cc;border-radius:18px;box-shadow:0 14px 40px #0004}}
.brand{{font-weight:950;letter-spacing:2px;font-size:21px}}.brand span{{color:var(--accent)}}h1{{font-size:clamp(26px,4vw,40px);margin:18px 0 8px;letter-spacing:-.5px}}p{{color:var(--muted);line-height:1.9}}
.panel{{background:linear-gradient(145deg,#172235,#101725 72%);border:1px solid var(--line);border-radius:22px;padding:clamp(18px,3vw,28px);margin:18px 0;box-shadow:0 22px 60px #0005}}
.grid{{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,260px),1fr));gap:14px}}.guild{{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:18px;border-radius:16px;background:linear-gradient(145deg,#111b2c,#0c1421);border:1px solid #2a3850;transition:transform .18s,border-color .18s}}.guild:hover{{transform:translateY(-2px);border-color:#b8954b}}
button,.btn{{display:inline-flex;align-items:center;justify-content:center;gap:8px;border:1px solid #e2c477;border-radius:12px;background:linear-gradient(135deg,#f0d58c,#c99e43);color:#141a25;padding:11px 18px;font-weight:850;text-decoration:none;cursor:pointer;transition:filter .18s,transform .18s}}button:hover,.btn:hover{{filter:brightness(1.08);transform:translateY(-1px)}}.ghost{{background:#1c2a40;border-color:#344762;color:var(--text)}}
label{{display:block;color:var(--muted);margin:14px 0 7px}}select,input{{width:100%;padding:13px;border-radius:12px;border:1px solid #34425a;background:#0a1220;color:var(--text);outline:none}}select:focus,input:focus{{border-color:var(--accent);box-shadow:0 0 0 3px #d9b45c22}}
.field{{padding:15px;border-radius:14px;background:#0d1727;border:1px solid #293951;margin:12px 0}}.field label{{margin:0;color:var(--text);display:flex;align-items:center;justify-content:space-between;gap:12px}}
input[type=checkbox]{{width:20px;height:20px;accent-color:var(--accent)}}.notice{{padding:13px 16px;border:1px solid #286b58;background:#102b25;border-radius:12px;margin:14px 0;color:#a3f3d3}}
.muted{{color:var(--muted);font-size:13px}}.actions{{display:flex;gap:10px;flex-wrap:wrap;margin-top:22px}}a{{color:var(--accent2)}}footer{{text-align:center;color:#78869d;padding:30px;font-size:13px}}
@media(max-width:560px){{.wrap{{margin:14px auto}}.top{{padding:12px}}.guild{{align-items:flex-start;flex-direction:column}}.panel{{border-radius:17px}}}}
</style></head><body><main class="wrap"><div class="top"><div class="brand">ATLAS <span>ULTRA</span></div><a class="btn ghost" href="/logout">تسجيل الخروج</a></div>
{notice}<h1>{html.escape(title)}</h1>{body}<footer>ATLAS BOT ULTRA • لوحة تحكم مستقلة</footer></main></body></html>"""


def create_dashboard_app(bot) -> FastAPI:
    client_id = os.getenv("DASHBOARD_CLIENT_ID", "").strip()
    client_secret = os.getenv("DASHBOARD_CLIENT_SECRET", "").strip()
    redirect_uri = os.getenv("DASHBOARD_REDIRECT_URI", "").strip()
    session_secret = os.getenv("DASHBOARD_SESSION_SECRET", "").strip()
    public_url = os.getenv("DASHBOARD_PUBLIC_URL", "").strip()
    secure_cookie = public_url.startswith("https://")

    if not all((client_id, client_secret, redirect_uri, session_secret)):
        raise RuntimeError(
            "Dashboard requires DASHBOARD_CLIENT_ID, DASHBOARD_CLIENT_SECRET, "
            "DASHBOARD_REDIRECT_URI and DASHBOARD_SESSION_SECRET."
        )

    app = FastAPI(title="ATLAS BOT ULTRA Dashboard", docs_url=None, redoc_url=None)
    app.add_middleware(SessionMiddleware, secret_key=session_secret, https_only=secure_cookie, same_site="lax")
    # Session contents stay server-side; the browser cookie only carries a random session key.
    web_sessions: dict[str, dict] = {}

    def session_data(request: Request) -> dict:
        sid = request.session.get("sid")
        data = web_sessions.get(str(sid)) if sid else None
        if not data or time.time() - float(data.get("created", 0)) > 12 * 60 * 60:
            if sid:
                web_sessions.pop(str(sid), None)
            raise HTTPException(status_code=401, detail="انتهت جلسة الدخول. سجّل الدخول مجدداً عبر Discord.")
        return data

    def logged_user(request: Request) -> dict:
        return session_data(request)["user"]

    async def manageable_guild(request: Request, guild_id: int):
        user = logged_user(request)
        item = next((g for g in session_data(request)["guilds"] if int(g.get("id", 0)) == guild_id), None)
        if item is None:
            raise HTTPException(status_code=403, detail="لا تملك صلاحية إدارة هذا السيرفر.")
        permissions = int(item.get("permissions", "0"))
        if not (permissions & 0x8 or permissions & 0x20):
            raise HTTPException(status_code=403, detail="يلزم امتلاك Administrator أو Manage Server.")
        guild = bot.get_guild(guild_id)
        if guild is None:
            raise HTTPException(status_code=404, detail="البوت غير موجود في هذا السيرفر.")
        try:
            member = guild.get_member(int(user["id"])) or await guild.fetch_member(int(user["id"]))
        except Exception:
            raise HTTPException(status_code=403, detail="لم أتمكن من التحقق من عضويتك الحالية في السيرفر.")
        if not (member.guild_permissions.administrator or member.guild_permissions.manage_guild):
            raise HTTPException(status_code=403, detail="لم تعد تملك صلاحية إدارة هذا السيرفر.")
        return user, guild

    @app.get("/", response_class=HTMLResponse)
    async def home(request: Request):
        try:
            current_session = session_data(request)
            user = current_session["user"]
            guilds = current_session["guilds"]
        except HTTPException:
            body = """<section class="panel"><p>لوحة تحكم ATLAS BOT ULTRA لإدارة الإعدادات الأساسية لسيرفرك بدون الحاجة إلى أوامر داخل ديسكورد.</p><div class="actions"><a class="btn" href="/login">الدخول باستخدام Discord</a></div><p class="muted">يمكن فقط لمن لديه صلاحية Manage Server أو Administrator تعديل إعدادات السيرفر.</p></section>"""
            return HTMLResponse(_page("لوحة التحكم", body))
        cards = []
        for item in guilds:
            permissions = int(item.get("permissions", "0"))
            if not (permissions & 0x8 or permissions & 0x20):
                continue
            gid = int(item.get("id", 0))
            guild = bot.get_guild(gid)
            if guild is None:
                continue
            cards.append(
                f'<div class="guild"><div><strong>{html.escape(guild.name)}</strong><div class="muted">ID: {gid}</div></div>'
                f'<a class="btn" href="/guild/{gid}">إدارة السيرفر</a></div>'
            )
        body = '<section class="panel"><p>مرحباً ' + html.escape(user.get("username", "")) + '، اختر السيرفر الذي تريد إدارته.</p><div class="grid">'
        body += "".join(cards) if cards else '<p>لا يوجد سيرفر يملكه البوت وتملك فيه صلاحية الإدارة.</p>'
        body += "</div></section>"
        return HTMLResponse(_page("سيرفراتك", body))

    @app.get("/login")
    async def login(request: Request):
        state = secrets.token_urlsafe(24)
        request.session["oauth_state"] = state
        query = urlencode({
            "client_id": client_id,
            "redirect_uri": redirect_uri,
            "response_type": "code",
            "scope": "identify guilds",
            "state": state,
            "prompt": "consent",
        })
        from fastapi.responses import RedirectResponse
        return RedirectResponse(f"https://discord.com/oauth2/authorize?{query}", status_code=302)

    @app.get("/callback")
    async def callback(request: Request, code: str = "", state: str = "", error: str = ""):
        expected = request.session.pop("oauth_state", None)
        if error or not code or not expected or not secrets.compare_digest(str(expected), str(state)):
            raise HTTPException(status_code=400, detail="فشل تسجيل الدخول أو انتهت جلسة OAuth. حاول مجدداً.")
        timeout = aiohttp.ClientTimeout(total=15)
        async with aiohttp.ClientSession(timeout=timeout) as session:
            async with session.post(
                f"{DISCORD_API}/oauth2/token",
                data={
                    "client_id": client_id,
                    "client_secret": client_secret,
                    "grant_type": "authorization_code",
                    "code": code,
                    "redirect_uri": redirect_uri,
                },
                headers={"Content-Type": "application/x-www-form-urlencoded"},
            ) as response:
                if response.status != 200:
                    raise HTTPException(status_code=401, detail="تعذر تبادل رمز تسجيل الدخول مع Discord.")
                token_data = await response.json()
            access_token = token_data.get("access_token")
            if not access_token:
                raise HTTPException(status_code=401, detail="لم يصل رمز الدخول من Discord.")
            headers = {"Authorization": f"Bearer {access_token}"}
            async with session.get(f"{DISCORD_API}/users/@me", headers=headers) as response:
                if response.status != 200:
                    raise HTTPException(status_code=401, detail="تعذر قراءة حساب Discord.")
                user = await response.json()
            async with session.get(f"{DISCORD_API}/users/@me/guilds", headers=headers) as response:
                if response.status != 200:
                    raise HTTPException(status_code=401, detail="تعذر قراءة قائمة السيرفرات.")
                guilds = await response.json()
        request.session.clear()
        sid = secrets.token_urlsafe(32)
        manageable = []
        for item in guilds:
            try:
                permissions = int(item.get("permissions", "0"))
                guild_id = int(item.get("id", 0))
            except (TypeError, ValueError):
                continue
            if guild_id and (permissions & 0x8 or permissions & 0x20) and bot.get_guild(guild_id):
                manageable.append({"id": str(guild_id), "permissions": str(permissions)})
        web_sessions[sid] = {
            "user": {"id": user.get("id"), "username": user.get("global_name") or user.get("username")},
            "guilds": manageable,
            "csrf": secrets.token_urlsafe(32),
            "created": time.time(),
        }
        # Remove expired in-memory sessions to keep the optional dashboard lightweight.
        for old_sid, old_session in list(web_sessions.items()):
            if time.time() - float(old_session.get("created", 0)) > 12 * 60 * 60:
                web_sessions.pop(old_sid, None)
        request.session["sid"] = sid
        return RedirectResponse("/", status_code=303)

    @app.get("/guild/{guild_id}", response_class=HTMLResponse)
    async def guild_settings(request: Request, guild_id: int):
        _, guild = await manageable_guild(request, guild_id)
        settings = await bot.db.settings(guild_id)
        text_channels = [c for c in guild.text_channels]

        def select(name: str, label: str, selected: int | None):
            options = ['<option value="">غير محدد</option>']
            for channel in text_channels:
                chosen = " selected" if selected and channel.id == int(selected) else ""
                options.append(f'<option value="{channel.id}"{chosen}>#{html.escape(channel.name)}</option>')
            return f'<label>{label}</label><select name="{name}">' + "".join(options) + "</select>"

        def checkbox(name: str, label: str, checked: bool):
            mark = " checked" if checked else ""
            return f'<div class="field"><label>{label}<input type="checkbox" name="{name}" value="1"{mark}></label></div>'

        csrf = html.escape(session_data(request).get("csrf", ""))
        body = f'<section class="panel"><p>إعدادات <strong>{html.escape(guild.name)}</strong>. التغييرات تحفظ مباشرة في قاعدة بيانات البوت.</p>'
        body += f'<form method="post" action="/guild/{guild_id}/save"><input type="hidden" name="csrf" value="{csrf}">'
        body += select("log_channel", "قناة السجلات", settings.get("log_channel"))
        body += select("welcome_channel", "قناة الترحيب", settings.get("welcome_channel"))
        body += select("goodbye_channel", "قناة المغادرة", settings.get("goodbye_channel"))
        body += select("suggest_channel", "قناة الاقتراحات", settings.get("suggest_channel"))
        body += select("complaint_channel", "قناة الشكاوى", settings.get("complaint_channel"))
        body += select("ticket_log_channel", "قناة حفظ نسخ التذاكر", settings.get("ticket_log_channel"))
        body += select("ai_channel_id", "قناة ATLAS AI", settings.get("ai_channel_id"))
        body += '<p class="muted">قناة ATLAS AI تستقبل رسائل الأعضاء وترد تلقائياً. يلزم ضبط GROQ_API_KEY وتفعيل Message Content Intent من بوابة Discord.</p>'
        body += checkbox("welcome_image", "بطاقة ترحيب مصوّرة", bool(settings.get("welcome_image")))
        body += checkbox("anti_link", "منع الروابط", bool(settings.get("anti_link")))
        body += checkbox("anti_spam", "الحماية من السبام", bool(settings.get("anti_spam")))
        body += checkbox("anti_raid", "رصد هجمات الانضمام", bool(settings.get("anti_raid")))
        body += checkbox("anti_nuke", "حماية Anti-Nuke", bool(settings.get("anti_nuke")))
        body += '<div class="actions"><button type="submit">حفظ الإعدادات</button><a class="btn ghost" href="/">رجوع</a></div></form></section>'
        return HTMLResponse(_page("إعدادات السيرفر", body, request.query_params.get("saved", "") and "تم حفظ الإعدادات بنجاح."))

    @app.post("/guild/{guild_id}/save")
    async def save_settings(request: Request, guild_id: int):
        _, guild = await manageable_guild(request, guild_id)
        form = await request.form()
        submitted_csrf = str(form.get("csrf", ""))
        expected_csrf = str(session_data(request).get("csrf", ""))
        if not expected_csrf or not secrets.compare_digest(submitted_csrf, expected_csrf):
            raise HTTPException(status_code=403, detail="تعذر التحقق من الطلب. حدّث الصفحة وحاول مرة أخرى.")
        channel_keys = (
            "log_channel", "welcome_channel", "goodbye_channel", "suggest_channel",
            "complaint_channel", "ticket_log_channel", "ai_channel_id",
        )
        valid_channel_ids = {str(channel.id) for channel in guild.text_channels}
        bot_member = guild.me
        for key in channel_keys:
            value = str(form.get(key, "")).strip()
            if value and value not in valid_channel_ids:
                raise HTTPException(status_code=400, detail="تم إرسال قناة لا تتبع هذا السيرفر.")
            if value and key in {"ai_channel_id", "ticket_log_channel"}:
                channel = guild.get_channel(int(value))
                if channel is None or bot_member is None:
                    raise HTTPException(status_code=400, detail="تعذر التحقق من القناة أو عضو البوت.")
                permissions = channel.permissions_for(bot_member)
                required = permissions.view_channel and permissions.send_messages
                if key == "ai_channel_id":
                    required = required and permissions.read_message_history
                else:
                    required = required and permissions.attach_files
                if not required:
                    raise HTTPException(
                        status_code=400,
                        detail="البوت لا يملك صلاحيات كافية في القناة المحددة (عرض، إرسال، وسجل الرسائل أو إرفاق الملفات).",
                    )
            await bot.db.set(guild_id, key, int(value) if value else None)
        for key in ("welcome_image", "anti_link", "anti_spam", "anti_raid", "anti_nuke"):
            await bot.db.set(guild_id, key, str(form.get(key, "")) == "1")
        return RedirectResponse(f"/guild/{guild_id}?saved=1", status_code=303)

    @app.get("/logout")
    async def logout(request: Request):
        sid = request.session.get("sid")
        if sid:
            web_sessions.pop(str(sid), None)
        request.session.clear()
        return RedirectResponse("/", status_code=303)

    return app


async def start_dashboard(bot):
    import uvicorn

    app = create_dashboard_app(bot)
    host = os.getenv("DASHBOARD_HOST", "127.0.0.1")
    port = int(os.getenv("DASHBOARD_PORT", "8080"))
    config = uvicorn.Config(app, host=host, port=port, log_level="info", access_log=False)
    server = uvicorn.Server(config)
    task = asyncio.create_task(server.serve(), name="ameer-dashboard")
    return server, task
