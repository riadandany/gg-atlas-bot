from __future__ import annotations

import asyncio
import html
import logging
import re
from datetime import datetime, timezone
from io import BytesIO

import discord
from discord import app_commands
from discord.ext import commands

import ticket_panels as panels
from form_rules import questions
from emojis import e, style_view
from .common import DANGER, SUCCESS, WARNING, log_event, make_embed, member_is_staff, send_error
from cogs.server_logs import send_log

log = logging.getLogger("ameer.tickets")

GENERIC_ERROR_TEXT = (
    "⚠️ صار خطأ غير متوقع أثناء تنفيذ هذا الإجراء. سُجّل التفصيل في لوق البوت لمراجعته، "
    "وتقدر تجرّب مرة ثانية؛ إذا استمر الخطأ تواصل مع مطوّر البوت."
)


async def _notify_interaction_error(interaction: discord.Interaction, label: str, error: Exception) -> None:
    """رسالة عربية واضحة بدل "فشل التفاعل"، مع تسجيل الاستثناء كاملاً."""
    log.error("Unexpected error in tickets (%s)", label, exc_info=error)
    try:
        if interaction.response.is_done():
            await interaction.followup.send(GENERIC_ERROR_TEXT, ephemeral=True)
        else:
            await interaction.response.send_message(GENERIC_ERROR_TEXT, ephemeral=True)
    except discord.HTTPException:
        log.warning("Could not notify user about ticket error (%s)", label, exc_info=True)


DEFAULT_WELCOME = (
    "أهلاً {user}! اكتب تفاصيل طلبك هنا وسيقوم فريق الدعم بمساعدتك.\n\n"
    "استخدم زر **إغلاق التذكرة** عند الانتهاء."
)
DEFAULT_PREFIX = "ticket"

# قفل لكل عضو داخل كل سيرفر حتى لا يفتح الزر تذكرتين في نفس اللحظة.
_open_locks: dict[tuple[int, int], asyncio.Lock] = {}


async def build_transcript_bytes(channel: discord.TextChannel) -> bytes:
    """Build a styled HTML transcript that opens in any browser."""
    messages = []
    history = [message async for message in channel.history(limit=1500)]
    history.reverse()  # Discord returns newest first; keep the latest 1500 messages, oldest first
    for message in history:
        stamp = message.created_at.astimezone(timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC")
        author = html.escape(f"{message.author} ({message.author.id})")
        avatar = html.escape(message.author.display_avatar.url, quote=True)
        content = html.escape(message.content or "[لا يوجد نص]").replace("\n", "<br>")
        attachments = "".join(
            f'<li><a href="{html.escape(a.url, quote=True)}">{html.escape(a.filename)}</a> <small>({a.size:,} bytes)</small></li>'
            for a in message.attachments
        )
        embeds = ""
        for item in message.embeds:
            parts = []
            if item.title:
                parts.append(f"<strong>{html.escape(item.title)}</strong>")
            if item.description:
                parts.append(html.escape(item.description).replace("\n", "<br>"))
            if parts:
                embeds += '<div class="embed">' + '<br>'.join(parts) + '</div>'
        attachment_html = f'<ul class="attachments">{attachments}</ul>' if attachments else ""
        messages.append(
            f'<article class="message"><img class="avatar" src="{avatar}" alt="">'
            f'<div class="body"><div class="meta"><b>{author}</b><time>{stamp}</time></div>'
            f'<div class="content">{content}</div>{embeds}{attachment_html}</div></article>'
        )
    title = html.escape(f"{channel.guild.name} / #{channel.name}")
    document = f'''<!doctype html>
<html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{title} — ATLAS BOT ULTRA</title><style>
:root{{--bg:#0b1020;--panel:#121a2d;--line:#26334d;--text:#edf2ff;--muted:#9eabc4;--gold:#d6ad55}}
*{{box-sizing:border-box}}body{{margin:0;background:radial-gradient(circle at top,#1a2742,var(--bg) 55%);color:var(--text);font:15px/1.7 system-ui,"Segoe UI",sans-serif;padding:28px}}
main{{max-width:1000px;margin:auto}}header{{background:linear-gradient(135deg,#202e4b,#121a2d);border:1px solid var(--line);border-radius:18px;padding:24px;margin-bottom:18px}}
h1{{margin:0 0 8px;color:var(--gold);font-size:24px}}.sub{{color:var(--muted);font-size:13px}}.message{{display:flex;gap:13px;background:var(--panel);border:1px solid var(--line);border-radius:14px;padding:15px;margin:10px 0}}
.avatar{{width:42px;height:42px;border-radius:50%;object-fit:cover}}.body{{min-width:0;flex:1}}.meta{{display:flex;gap:12px;align-items:center;flex-wrap:wrap}}time,small{{color:var(--muted);font-size:12px}}.content{{white-space:normal;overflow-wrap:anywhere;margin-top:5px}}.embed{{border-right:3px solid var(--gold);background:#0c1425;padding:10px 13px;margin-top:10px;border-radius:7px}}.attachments{{margin:9px 0 0;padding-right:20px}}a{{color:#8fc7ff}}footer{{text-align:center;color:var(--muted);padding:22px;font-size:12px}}
@media(max-width:600px){{body{{padding:12px}}header{{padding:17px}}.message{{padding:11px}}}}
</style></head><body><main><header><h1>ATLAS BOT ULTRA — سجل التذكرة</h1>
<div>{title}</div><div class="sub">معرّف السيرفر: {channel.guild.id} · معرّف القناة: {channel.id}</div>
<div class="sub">تاريخ التصدير: {datetime.now(timezone.utc).isoformat()} · عدد الرسائل: {len(messages)}</div></header>
{''.join(messages)}<footer>تم إنشاء هذا السجل بواسطة ATLAS BOT ULTRA</footer></main></body></html>'''
    return document.encode("utf-8", errors="replace")


def transcript_file(data: bytes, channel_id: int) -> discord.File:
    return discord.File(BytesIO(data), filename=f"ticket-{channel_id}.html", description="HTML ticket transcript")


TICKET_TYPES = {
    "support": ("دعم فني", "gear", "⚙️", "مشكلة تقنية أو مساعدة"),
    "report": ("شكوى أو بلاغ", "shield", "🛡️", "الإبلاغ عن عضو أو مخالفة"),
    "buy": ("شراء أو استفسار", "coins", "🪙", "المتجر والأسعار"),
    "vip": ("طلب VIP", "gem", "💎", "الاشتراكات والمميزات"),
    "apply": ("تقديم على الإدارة", "crown", "👑", "انضم إلى فريق السيرفر"),
    "partner": ("طلب شراكة", "handshake", "➡️", "إعلانات وشراكات"),
}

# لوحة متجر مستقلة مستوحاة من شكل لوحة المتجر المرفقة من المستخدم.
# لا نغيّر أنواع التذاكر العامة عند نشر لوحة المتجر؛ أزرار المتجر تحمل نوعها
# داخل custom_id حتى لا تتعطل اللوحات القديمة إذا نُشرت لوحة أخرى لاحقاً.
STORE_TICKET_TYPES = {
    "nitro": ("نيترو Nitro", "rocket", "🚀", "اشتراك نيترو شهري / 3 أشهر / سنوي"),
    "effect": ("إطارات Effect", "gift", "🎁", "إطارات وبنرات وأفتارات وبروفايل"),
    "account": ("حسابات قديمة Account", "circle_check", "✅", "حسابات ديسكورد قديمة ومواصفات الحساب"),
    "question": ("استفسار Question", "headset", "🎧", "سؤال عن طريقة دفع أو مشكلة أو أي استفسار"),
}

STORE_BUTTON_STYLES = (
    discord.ButtonStyle.primary,
    discord.ButtonStyle.danger,
    discord.ButtonStyle.secondary,
    discord.ButtonStyle.success,
)

STORE_MODAL_LABELS = {
    "nitro": "مدة الاشتراك المطلوبة",
    "effect": "ما نوع الإطار أو التأثير؟",
    "account": "ما نوع الحساب المطلوب؟",
    "question": "ما موضوع الاستفسار؟",
}


async def get_types(bot, guild_id: int) -> dict:
    return await bot.db.get(guild_id, "ticket_types") or dict(TICKET_TYPES)


def type_icon(v):
    return discord.PartialEmoji.from_str(e(v[1]) if v[1] else v[2])


def _safe_channel_part(text: str, fallback: str, limit: int) -> str:
    cleaned = "".join(ch.lower() if ch.isascii() and ch.isalnum() else "-" for ch in text)
    cleaned = "-".join(part for part in cleaned.split("-") if part)[:limit]
    return cleaned or fallback


async def deliver_ticket_transcript(
    bot: commands.Bot,
    guild: discord.Guild,
    source_channel: discord.TextChannel,
    owner_id: int,
    transcript: bytes,
    actor: discord.abc.User,
    context: str,
    panel_log_channel: str | None = None,
) -> tuple[bool, str]:
    """Persist a transcript to the configured log channel, then fall back to the owner DM.

    A channel that exists but rejects uploads must not prevent the DM fallback.
    The source ticket channel is never treated as an archive destination because it may be deleted.
    """
    log_channel_id = panel_log_channel or await bot.db.get(guild.id, "ticket_log_channel")
    if log_channel_id and int(log_channel_id) != source_channel.id:
        log_channel = guild.get_channel(int(log_channel_id))
        if isinstance(log_channel, discord.TextChannel):
            try:
                await log_channel.send(
                    embed=make_embed(
                        "📁 نسخة محادثة التذكرة HTML",
                        f"**القناة:** #{source_channel.name} (`{source_channel.id}`)\n"
                        f"**بواسطة:** {actor.mention}\n**الإجراء:** {context}",
                        WARNING,
                    ),
                    file=transcript_file(transcript, source_channel.id),
                    allowed_mentions=discord.AllowedMentions.none(),
                )
                return True, "تم حفظ النسخة في قناة السجلات."
            except discord.HTTPException:
                log.warning(
                    "Could not upload ticket transcript to log channel %s; trying owner DM",
                    log_channel.id,
                    exc_info=True,
                )
        else:
            log.warning("Configured ticket transcript channel %s is missing or invalid", log_channel_id)

    owner: discord.abc.User | None = guild.get_member(owner_id)
    if owner is None:
        try:
            owner = await bot.fetch_user(owner_id)
        except (discord.NotFound, discord.Forbidden, discord.HTTPException):
            owner = None
    if owner is not None:
        try:
            await owner.send(
                f"تم {context} لتذكرتك في **{guild.name}**. هذه نسخة HTML من المحادثة:",
                file=transcript_file(transcript, source_channel.id),
            )
            return True, "تم إرسال النسخة إلى صاحب التذكرة."
        except discord.HTTPException:
            log.info("Could not DM ticket transcript to owner %s", owner_id, exc_info=True)

    return False, "تعذر الحفظ في قناة السجلات وإرسال النسخة إلى صاحب التذكرة."


class TicketReasonModal(discord.ui.Modal):
    def __init__(self, panel: "TicketPanelView", kind: str, type_name: str | None = None) -> None:
        safe_title = f"طلب {type_name or kind}"[:45]
        super().__init__(title=safe_title)
        self.panel = panel
        self.kind = kind
        self.choice = discord.ui.TextInput(
            label=STORE_MODAL_LABELS.get(kind, "تفاصيل إضافية"),
            placeholder="اكتب اختيارك هنا (اختياري)"[:100],
            required=False,
            max_length=120,
        )
        self.reason = discord.ui.TextInput(
            label="اشرح طلبك بالتفصيل",
            style=discord.TextStyle.paragraph,
            placeholder="اكتب كل المعلومات التي تساعد فريق الدعم على خدمتك...",
            max_length=900,
        )
        self.add_item(self.choice)
        self.add_item(self.reason)

    async def on_submit(self, interaction: discord.Interaction) -> None:
        await interaction.response.defer(ephemeral=True, thinking=True)
        parts = []
        if self.choice.value.strip():
            parts.append(f"**الاختيار:** {self.choice.value.strip()}")
        parts.append(f"**التفاصيل:** {self.reason.value.strip()}")
        await self.panel.open_ticket(interaction, self.kind, "\n\n".join(parts))

    async def on_error(self, interaction: discord.Interaction, error: Exception) -> None:
        await _notify_interaction_error(interaction, "فتح تذكرة", error)


class CustomQuestionsModal(discord.ui.Modal):
    def __init__(self, panel, kind: str, name: str, asked: list[str]) -> None:
        super().__init__(title=f"طلب {name}"[:45])
        self.panel, self.kind = panel, kind
        self.fields = [discord.ui.TextInput(label=q, style=discord.TextStyle.paragraph, max_length=150) for q in asked]
        for field in self.fields:
            self.add_item(field)

    async def on_submit(self, interaction: discord.Interaction) -> None:
        await interaction.response.defer(ephemeral=True, thinking=True)
        await self.panel.open_ticket(interaction, self.kind, "\n".join(f"**{f.label}:** {f.value}" for f in self.fields))

    async def on_error(self, interaction: discord.Interaction, error: Exception) -> None:
        await _notify_interaction_error(interaction, "فتح تذكرة", error)


class TicketTypeButton(discord.ui.DynamicItem[discord.ui.Button], template=r"ameer:ticket:open:(?P<index>\d{1,2})"):
    """زر دائم يختار نوعاً حسب ترتيبه في إعدادات السيرفر."""

    def __init__(self, index: int, label: str = "فتح تذكرة", emoji=None, style=discord.ButtonStyle.secondary):
        super().__init__(discord.ui.Button(
            label=label[:80], emoji=emoji, style=style, custom_id=f"ameer:ticket:open:{index}"
        ))
        self.index = index

    @classmethod
    async def from_custom_id(cls, interaction, item, match):
        return cls(int(match["index"]), item.label or "فتح تذكرة", item.emoji, item.style)

    async def callback(self, interaction: discord.Interaction) -> None:
        if interaction.guild is None:
            return await interaction.response.send_message("هذا الزر يعمل داخل السيرفر فقط.", ephemeral=True)
        types = await get_types(interaction.client, interaction.guild.id)
        entries = list(types.items())
        if self.index >= len(entries):
            return await interaction.response.send_message(
                "هذا النوع لم يعد متاحاً. اطلب من الإدارة نشر لوحة جديدة.", ephemeral=True
            )
        kind = entries[self.index][0]
        await interaction.response.send_modal(
            TicketReasonModal(TicketPanelView(interaction.client, types, "buttons"), kind, entries[self.index][1][0])
        )


class StoreTicketButton(discord.ui.DynamicItem[discord.ui.Button], template=r"ameer:ticket:store:(?P<kind>nitro|effect|account|question)"):
    """زر دائم لأقسام المتجر؛ لا يعتمد على ترتيب الأنواع في قاعدة البيانات."""

    def __init__(self, kind: str, label: str = "Open", emoji=None, style=discord.ButtonStyle.secondary):
        super().__init__(discord.ui.Button(
            label=label[:80], emoji=emoji, style=style,
            custom_id=f"ameer:ticket:store:{kind}",
        ))
        self.kind = kind

    @classmethod
    async def from_custom_id(cls, interaction, item, match):
        return cls(match["kind"], item.label or "Open", item.emoji, item.style)

    async def callback(self, interaction: discord.Interaction) -> None:
        if interaction.guild is None:
            return await interaction.response.send_message("هذا الزر يعمل داخل السيرفر فقط.", ephemeral=True)
        info = STORE_TICKET_TYPES.get(self.kind)
        if info is None:
            return await interaction.response.send_message("هذا القسم لم يعد متاحاً.", ephemeral=True)
        panel = TicketPanelView(interaction.client, STORE_TICKET_TYPES, "store")
        await interaction.response.send_modal(TicketReasonModal(panel, self.kind, info[0]))


class _PanelChoice:
    """Opens a ticket for one option of a website panel."""

    def __init__(self, bot: commands.Bot, panel: dict, option: dict) -> None:
        self.bot, self.panel, self.option = bot, panel, option

    async def open_ticket(self, interaction: discord.Interaction, kind: str, reason: str) -> None:
        guild = interaction.guild
        if guild is None:
            return await interaction.followup.send("هذا الزر يعمل داخل السيرفر فقط.", ephemeral=True)
        lock = _open_locks.setdefault((guild.id, interaction.user.id), asyncio.Lock())
        async with lock:
            await create_ticket(self.bot, interaction, await panel_config(self.bot, guild.id, self.panel, self.option), reason)


async def _ask_reason(interaction: discord.Interaction, panel_id: str, option_id: str) -> None:
    if interaction.guild is None:
        return await interaction.response.send_message("يعمل داخل السيرفر فقط.", ephemeral=True)
    panel, option = await panels.find(interaction.client.db, interaction.guild.id, panel_id, option_id)
    if option is None:
        return await interaction.response.send_message("هذا الخيار لم يعد متاحاً؛ اطلب من الإدارة نشر اللوحة من جديد.", ephemeral=True)
    choice = _PanelChoice(interaction.client, panel, option)
    asked = questions(option.get("questions"))
    modal = CustomQuestionsModal(choice, option_id, option["name"], asked) if asked else TicketReasonModal(choice, option_id, option["name"])
    await interaction.response.send_modal(modal)


class PanelButton(discord.ui.DynamicItem[discord.ui.Button], template=r"atlas:tb:(?P<panel>[a-z0-9]{1,12}):(?P<option>[a-z0-9]{1,12})"):
    def __init__(self, button: discord.ui.Button, panel_id: str, option_id: str) -> None:
        super().__init__(button)
        self.panel_id, self.option_id = panel_id, option_id

    @classmethod
    async def from_custom_id(cls, interaction, item, match):
        return cls(item, match["panel"], match["option"])

    async def callback(self, interaction: discord.Interaction) -> None:
        try:
            await _ask_reason(interaction, self.panel_id, self.option_id)
        except Exception as error:
            await _notify_interaction_error(interaction, "زر لوحة التذاكر", error)


class PanelSelect(discord.ui.DynamicItem[discord.ui.Select], template=r"atlas:ts:(?P<panel>[a-z0-9]{1,12})"):
    def __init__(self, select: discord.ui.Select, panel_id: str) -> None:
        super().__init__(select)
        self.panel_id = panel_id

    @classmethod
    async def from_custom_id(cls, interaction, item, match):
        return cls(item, match["panel"])

    async def callback(self, interaction: discord.Interaction) -> None:
        try:
            await _ask_reason(interaction, self.panel_id, interaction.data["values"][0])
        except Exception as error:
            await _notify_interaction_error(interaction, "قائمة لوحة التذاكر", error)


async def panel_config(bot: commands.Bot, guild_id: int, panel: dict, option: dict) -> dict:
    db = bot.db
    roles = option["roles"] or panel["support_roles"] or await db.get(guild_id, "ticket_support_roles") or []
    if not roles and await db.get(guild_id, "ticket_support_role"):
        roles = [await db.get(guild_id, "ticket_support_role")]
    return {
        "category_id": option["category"] or panel["category"] or await db.get(guild_id, "ticket_category"),
        "role_ids": [int(r) for r in roles],
        "welcome": option["welcome"] or panel["welcome"] or await db.get(guild_id, "ticket_welcome") or DEFAULT_WELCOME,
        "label": option["name"],
        "icon": panels.emoji_of(option["emoji"]) or e("ticket"),
        "panel_id": panel["id"], "option_id": option["id"],
    }


class TicketPanelView(discord.ui.View):
    def __init__(self, bot: commands.Bot, types: dict | None = None, style: str = "menu") -> None:
        super().__init__(timeout=None)
        self.bot = bot
        self.types = types or TICKET_TYPES
        entries = list(self.types.items())[:25]
        if style == "menu":
            self.choose.options = [
                discord.SelectOption(label=v[0][:100], value=k, description=(v[3][:100] or None), emoji=type_icon(v))
                for k, v in entries
            ]
        elif style == "store":
            self.remove_item(self.choose)
            for index, (key, info) in enumerate(entries[:4]):
                self.add_item(StoreTicketButton(
                    key, "Open", type_icon(info), STORE_BUTTON_STYLES[index]
                ))
        else:
            self.remove_item(self.choose)
            button_style = discord.ButtonStyle.primary if style == "embed_buttons" else discord.ButtonStyle.secondary
            for index, (_key, info) in enumerate(entries):
                self.add_item(TicketTypeButton(index, info[0], type_icon(info), button_style))
        style_view(self)
        if style in ("buttons", "embed_buttons"):
            for child, (_key, info) in zip(self.children, entries):
                if len(info) > 4 and isinstance(child, TicketTypeButton):
                    child.item.style = getattr(discord.ButtonStyle, info[4], child.item.style)

    @discord.ui.select(
        custom_id="ameer:ticket:type",
        placeholder="اختر نوع التذكرة",
        options=[discord.SelectOption(label=v[0], value=k, description=v[3], emoji=v[2]) for k, v in TICKET_TYPES.items()],
    )
    async def choose(self, interaction: discord.Interaction, select: discord.ui.Select) -> None:
        if interaction.guild is None:
            return await interaction.response.send_message("هذا الخيار يعمل داخل السيرفر فقط.", ephemeral=True)
        types = await get_types(self.bot, interaction.guild.id)
        kind = select.values[0]
        info = types.get(kind)
        if not info:
            return await interaction.response.send_message("هذا النوع لم يعد متاحاً؛ اطلب من الإدارة نشر لوحة جديدة.", ephemeral=True)
        await interaction.response.send_modal(TicketReasonModal(TicketPanelView(self.bot, types), kind, info[0]))

    async def on_error(self, interaction: discord.Interaction, error: Exception, item: discord.ui.Item) -> None:
        await _notify_interaction_error(interaction, "لوحة التذاكر", error)

    async def open_ticket(self, interaction: discord.Interaction, kind: str, reason: str) -> None:
        guild = interaction.guild
        if guild is None:
            return await interaction.followup.send("هذا الزر يعمل داخل السيرفر فقط.", ephemeral=True)
        lock = _open_locks.setdefault((guild.id, interaction.user.id), asyncio.Lock())
        async with lock:
            info = self.types.get(kind) or (await get_types(self.bot, guild.id)).get(kind) or TICKET_TYPES["support"]
            support = await self.bot.db.get(guild.id, "ticket_support_roles") or []
            legacy = await self.bot.db.get(guild.id, "ticket_support_role")
            await create_ticket(self.bot, interaction, {
                "category_id": await self.bot.db.get(guild.id, "ticket_category"),
                "role_ids": [int(r) for r in ([legacy] if legacy else []) + support],
                "welcome": await self.bot.db.get(guild.id, "ticket_welcome") or DEFAULT_WELCOME,
                "label": info[0], "icon": type_icon(info), "panel_id": None, "option_id": None,
            }, reason)


async def create_ticket(bot: commands.Bot, interaction: discord.Interaction, config: dict, reason: str) -> None:
    guild = interaction.guild
    existing = await bot.db.fetchone(
        "SELECT channel_id FROM tickets WHERE guild_id=? AND user_id=? AND status='open' ORDER BY id DESC LIMIT 1",
        (guild.id, interaction.user.id),
    )
    if existing:
        channel = guild.get_channel(int(existing["channel_id"]))
        if channel:
            return await interaction.followup.send(f"لديك تذكرة مفتوحة بالفعل: {channel.mention}", ephemeral=True)
        # قناة محذوفة يدوياً: أصلح الحالة القديمة قبل السماح بإنشاء بديل.
        await bot.db.execute(
            "UPDATE tickets SET status='closed', closed=COALESCE(closed, ?) WHERE channel_id=? AND status='open'",
            (discord.utils.utcnow().timestamp(), int(existing["channel_id"])),
        )

    category_id = config["category_id"]
    category = guild.get_channel(int(category_id)) if category_id else None
    if category_id and not isinstance(category, discord.CategoryChannel):
        category = None
    support_roles = [role for role in map(guild.get_role, config["role_ids"]) if role and not role.is_default()]
    bot_member = guild.me
    if bot_member is None:
        return await interaction.followup.send("تعذر تحديد عضو البوت داخل السيرفر.", ephemeral=True)
    bot_perms = guild.me.guild_permissions
    if not (bot_perms.manage_channels and bot_perms.manage_roles and bot_perms.view_channel):
        return await interaction.followup.send("يحتاج البوت صلاحيات إدارة القنوات وإدارة الصلاحيات وعرض القنوات.", ephemeral=True)

    overwrites: dict[discord.abc.Snowflake, discord.PermissionOverwrite] = {
        guild.default_role: discord.PermissionOverwrite(view_channel=False),
        interaction.user: discord.PermissionOverwrite(
            view_channel=True, send_messages=True, read_message_history=True, attach_files=True, embed_links=True
        ),
        bot_member: discord.PermissionOverwrite(
            view_channel=True, send_messages=True, read_message_history=True, manage_channels=True, attach_files=True
        ),
    }
    for role in support_roles:
        overwrites[role] = discord.PermissionOverwrite(
            view_channel=True, send_messages=True, read_message_history=True, manage_messages=True
        )

    prefix = _safe_channel_part(str(await bot.db.get(guild.id, "ticket_prefix") or DEFAULT_PREFIX), DEFAULT_PREFIX, 14)
    member_part = _safe_channel_part(interaction.user.name, "member", 18)
    try:
        channel = await guild.create_text_channel(
            name=f"{prefix}-{member_part}"[:90],
            category=category,
            overwrites=overwrites,
            topic=f"ATLAS ticket owner:{interaction.user.id}",
            reason=f"Ticket opened by {interaction.user}",
        )
    except discord.Forbidden:
        return await interaction.followup.send("لا أملك صلاحية إنشاء القنوات أو إدارة الصلاحيات.", ephemeral=True)
    except discord.HTTPException:
        return await interaction.followup.send(
            "تعذر إنشاء القناة الآن. إذا كان تصنيف التذاكر ممتلئاً فاختر تصنيفاً آخر عبر /settickets.", ephemeral=True
        )

    try:
        await bot.db.execute(
            "INSERT INTO tickets(guild_id,channel_id,user_id,status,created,panel_id,option_id) VALUES(?,?,?,'open',?,?,?)",
            (guild.id, channel.id, interaction.user.id, discord.utils.utcnow().timestamp(), config["panel_id"], config["option_id"]),
        )
    except Exception:
        # لا تترك قناة خاصة يتيمة إذا تعذر تثبيت سجلها في SQLite.
        try:
            await channel.delete(reason="Ticket database insert failed; rollback")
        except discord.HTTPException:
            pass
        await interaction.followup.send("تعذر حفظ بيانات التذكرة؛ لم يتم إنشاء تذكرة. حاول لاحقاً.", ephemeral=True)
        raise
    welcome = str(config["welcome"]).replace("{user}", interaction.user.mention).replace("{type}", str(config["label"]))

    embed = make_embed(f"{e('ticket')} تذكرتك جاهزة", welcome, SUCCESS)
    embed.add_field(name=f"{e('crown')} صاحب التذكرة", value=interaction.user.mention)
    embed.add_field(name=f"{config['icon']} النوع", value=config["label"])
    embed.add_field(name=f"{e('info')} التفاصيل", value=reason[:1024], inline=False)
    embed.add_field(name="📌 الأولوية", value="عادية", inline=True)
    embed.add_field(name="🆔 رقم التذكرة", value=f"`{channel.id}`", inline=True)
    embed.set_thumbnail(url=interaction.user.display_avatar.url)
    try:
        view = await control_view(bot, guild.id)
        if support_roles:
            await channel.send(
                content=" ".join(role.mention for role in support_roles), embed=embed, view=view,
                allowed_mentions=discord.AllowedMentions(roles=support_roles),
            )
        else:
            await channel.send(
                content=interaction.user.mention, embed=embed, view=view,
                allowed_mentions=discord.AllowedMentions(users=[interaction.user]),
            )
    except discord.HTTPException:
        # سجل القناة محفوظ بالفعل؛ أبقها قابلة للاستخدام وأبلغ المستخدم بوضوح.
        try:
            await channel.send(f"تعذر إرسال بطاقة التذكرة. تواصل مع الإدارة معرّف التذكرة: {channel.id}")
        except discord.HTTPException:
            pass
        await interaction.followup.send(f"أُنشئت القناة لكن تعذر إرسال بطاقة التحكم: {channel.mention}", ephemeral=True)
        return
    await interaction.followup.send(f"✅ تم فتح تذكرتك: {channel.mention}", ephemeral=True)
    await send_log(bot, guild, "ticket_open", f"🎫 فتح {interaction.user.mention} تذكرة جديدة: {channel.mention}.", fallback=True)


async def publish_panel(bot: commands.Bot, channel: discord.TextChannel) -> None:
    """Posts the ticket panel designed in the website."""
    guild = channel.guild
    custom = await bot.db.get(guild.id, "panel") or {}
    style = custom.get("style") if custom.get("style") in ("menu", "buttons", "embed_buttons") else "menu"
    types = await get_types(bot, guild.id)
    try:
        color = int(str(custom.get("color") or "C9A84C").lstrip("#"), 16)
    except ValueError:
        color = 0xC9A84C
    embed = make_embed(custom.get("title") or "مركز الدعم الفني", custom.get("text") or "اختر نوع التذكرة بالأسفل.", color)
    if custom.get("image"):
        embed.set_image(url=custom["image"])
    if guild.icon:
        embed.set_thumbnail(url=guild.icon.url)
    await channel.send(embed=embed, view=TicketPanelView(bot, types, style))


async def control_view(bot: commands.Bot, guild_id: int) -> "TicketControlView":
    """Claim and close buttons with the labels chosen in the website."""
    view = TicketControlView(bot)
    chosen = await bot.db.get(guild_id, "ticket_controls") or {}
    for child in view.children:
        item = chosen.get(str(getattr(child, "custom_id", "")).rsplit(":", 1)[-1])
        if item:
            child.label = item["label"]
            child.emoji = item["emoji"] or child.emoji
            child.style = getattr(discord.ButtonStyle, item["color"], child.style)
    return view


async def is_ticket_staff(bot: commands.Bot, interaction: discord.Interaction) -> bool:
    if member_is_staff(interaction.user):
        return True
    row = await bot.db.fetchone("SELECT panel_id,option_id FROM tickets WHERE channel_id=?", (interaction.channel.id,))
    ids = await panels.staff_role_ids(bot.db, interaction.guild.id, row["panel_id"] if row else None, row["option_id"] if row else None)
    return any(role.id in ids for role in getattr(interaction.user, "roles", []))


async def move_ticket(bot: commands.Bot, channel: discord.TextChannel, row, closed: bool) -> str | None:
    """Move the channel to the closed (or back to the open) category. Returns a warning to show staff."""
    guild = channel.guild
    panel, option = await panels.find(bot.db, guild.id, row["panel_id"], row["option_id"])
    key = "closed_category" if closed else "category"
    target_id = (option or {}).get(key) or (panel or {}).get(key) or await bot.db.get(guild.id, f"ticket_{key}")
    target = guild.get_channel(int(target_id)) if target_id else None
    if not isinstance(target, discord.CategoryChannel) or channel.category_id == target.id:
        return None
    try:
        # بدون مزامنة صلاحيات التصنيف: تبقى خصوصية التذكرة كما هي.
        await channel.edit(category=target, sync_permissions=False, reason="Ticket closed" if closed else "Ticket reopened")
    except discord.HTTPException:
        log.warning("Could not move ticket channel %s to category %s", channel.id, target.id, exc_info=True)
        return "تعذر نقل القناة إلى التصنيف (ربما ممتلئ: 50 قناة كحد أقصى)."
    return None


class CloseModal(discord.ui.Modal, title="تأكيد إغلاق التذكرة"):
    reason = discord.ui.TextInput(label="سبب الإغلاق", default="تم الحل", max_length=300)

    def __init__(self, view: "TicketControlView") -> None:
        super().__init__()
        self.control = view

    async def on_submit(self, interaction: discord.Interaction) -> None:
        await self.control._close(interaction, self.reason.value)

    async def on_error(self, interaction: discord.Interaction, error: Exception) -> None:
        await _notify_interaction_error(interaction, "إغلاق التذكرة", error)


class RenameTicketModal(discord.ui.Modal, title="تغيير اسم التذكرة"):
    name = discord.ui.TextInput(label="الاسم الجديد", placeholder="مثال: support-atlas", max_length=90)

    def __init__(self, view: "TicketControlView") -> None:
        super().__init__()
        self.control = view

    async def on_submit(self, interaction: discord.Interaction) -> None:
        if not await self.control._staff_ticket(interaction):
            return
        channel = interaction.channel
        cleaned = _safe_channel_part(self.name.value, "ticket", 90)
        try:
            await channel.edit(name=cleaned, reason=f"Ticket renamed by {interaction.user}")
        except discord.Forbidden:
            return await self.control._reply(interaction, "لا أملك صلاحية تغيير اسم القناة.")
        await interaction.response.send_message(f"✅ تم تغيير اسم التذكرة إلى `{cleaned}`.", ephemeral=True)

    async def on_error(self, interaction: discord.Interaction, error: Exception) -> None:
        await _notify_interaction_error(interaction, "تغيير اسم التذكرة", error)


class TicketControlView(discord.ui.View):
    def __init__(self, bot: commands.Bot) -> None:
        super().__init__(timeout=None)
        self.bot = bot
        style_view(self)

    async def ticket_row(self, channel_id: int):
        return await self.bot.db.fetchone("SELECT * FROM tickets WHERE channel_id=? ORDER BY id DESC LIMIT 1", (channel_id,))

    async def on_error(self, interaction: discord.Interaction, error: Exception, item: discord.ui.Item) -> None:
        await _notify_interaction_error(interaction, "لوحة تحكم التذكرة", error)

    async def _is_staff(self, interaction: discord.Interaction) -> bool:
        return await is_ticket_staff(self.bot, interaction)

    @staticmethod
    async def _reply(interaction: discord.Interaction, text: str) -> None:
        # كل رد على تفاعل لازم يُرسل، وإلا يظهر لصاحب الزر "فشل التفاعل".
        if interaction.response.is_done():
            await interaction.followup.send(text, ephemeral=True)
        else:
            await interaction.response.send_message(text, ephemeral=True)

    async def _staff_ticket(self, interaction: discord.Interaction) -> bool:
        if not await self._is_staff(interaction):
            await self._reply(interaction, "هذا الخيار مخصص لفريق الدعم.")
            return False
        if await self.ticket_row(interaction.channel.id) is None:
            await self._reply(interaction, "هذا الخيار يعمل داخل قناة تذكرة فقط.")
            return False
        return True

    @discord.ui.button(label="استلام التذكرة", style=discord.ButtonStyle.secondary, emoji="🧑‍💻", custom_id="ameer:ticket:claim")
    async def claim(self, interaction: discord.Interaction, button: discord.ui.Button) -> None:
        if not interaction.guild or not isinstance(interaction.user, discord.Member):
            return await self._reply(interaction, "هذا الزر يعمل داخل السيرفر فقط.")
        row = await self.ticket_row(interaction.channel.id)
        if not row or row["status"] != "open":
            return await self._reply(interaction, "التذكرة ليست مفتوحة.")
        if not await self._is_staff(interaction):
            return await self._reply(interaction, "هذا الزر مخصص لفريق الدعم.")
        updated = await self.bot.db.execute(
            "UPDATE tickets SET claimed_by=? WHERE channel_id=? AND status='open' AND claimed_by IS NULL",
            (interaction.user.id, interaction.channel.id),
        )
        if not updated:
            latest = await self.ticket_row(interaction.channel.id)
            claimed_by = latest["claimed_by"] if latest else None
            return await self._reply(
                interaction,
                f"التذكرة مستلمة بالفعل بواسطة <@{claimed_by}>." if claimed_by else "التذكرة لم تعد متاحة للاستلام.",
            )
        await interaction.response.send_message(f"🧑‍💻 استلم {interaction.user.mention} هذه التذكرة.")
        await send_log(self.bot, interaction.guild, "ticket_claim", f"🧑‍💻 استلم {interaction.channel.mention} بواسطة {interaction.user}.", fallback=True)

    @discord.ui.button(label="إلغاء الاستلام", style=discord.ButtonStyle.secondary, emoji="↩️", custom_id="ameer:ticket:unclaim", row=0)
    async def unclaim(self, interaction: discord.Interaction, button: discord.ui.Button) -> None:
        if not interaction.guild or not isinstance(interaction.user, discord.Member):
            return await self._reply(interaction, "هذا الخيار يعمل داخل السيرفر فقط.")
        if not await self._is_staff(interaction):
            return await self._reply(interaction, "هذا الخيار مخصص لفريق الدعم.")
        updated = await self.bot.db.execute(
            "UPDATE tickets SET claimed_by=NULL WHERE channel_id=? AND status='open' AND claimed_by=?",
            (interaction.channel.id, interaction.user.id),
        )
        if not updated:
            return await self._reply(interaction, "يمكن فقط لمن استلم التذكرة إلغاء استلامه لها.")
        await interaction.response.send_message(f"↩️ ألغى {interaction.user.mention} استلام التذكرة.")
        await send_log(self.bot, interaction.guild, "ticket_claim", f"↩️ ألغى {interaction.user} استلام {interaction.channel.mention}.", fallback=True)

    @discord.ui.button(label="إغلاق التذكرة", style=discord.ButtonStyle.danger, emoji="🔒", custom_id="ameer:ticket:close")
    async def close(self, interaction: discord.Interaction, button: discord.ui.Button) -> None:
        await interaction.response.send_modal(CloseModal(self))

    async def _close(self, interaction: discord.Interaction, reason: str = "—") -> None:
        if not interaction.guild or not isinstance(interaction.channel, discord.TextChannel) or not isinstance(interaction.user, discord.Member):
            return await self._reply(interaction, "هذا الزر يعمل داخل قناة تذكرة.")
        row = await self.ticket_row(interaction.channel.id)
        if not row or row["status"] != "open":
            return await self._reply(interaction, "هذه التذكرة مغلقة بالفعل.")
        is_owner = int(row["user_id"]) == interaction.user.id
        is_staff = await self._is_staff(interaction)
        if not is_owner and not is_staff:
            return await self._reply(interaction, "فقط صاحب التذكرة أو فريق الدعم يستطيع إغلاقها.")
        if is_owner and not is_staff:
            controls = await self.bot.db.get(interaction.guild.id, "ticket_controls") or {}
            if controls.get("allow_user_close", True) is False:
                return await self._reply(interaction, "منعت إدارة السيرفر صاحب التذكرة من إغلاقها؛ تواصل مع فريق الدعم.")

        await interaction.response.defer(ephemeral=True, thinking=True)
        channel = interaction.channel
        try:
            transcript = await build_transcript_bytes(channel)
        except Exception:
            log.exception("Could not build ticket transcript before close (channel=%s)", channel.id)
            transcript = None
        changed = await self.bot.db.execute(
            "UPDATE tickets SET status='closed', closed=? WHERE channel_id=? AND status='open'",
            (discord.utils.utcnow().timestamp(), channel.id),
        )
        if not changed:
            return await interaction.followup.send("أُغلقت هذه التذكرة بالفعل بواسطة عملية أخرى.", ephemeral=True)
        owner_member = interaction.guild.get_member(int(row["user_id"]))
        if owner_member:
            overwrite = channel.overwrites_for(owner_member)
            overwrite.send_messages = False
            try:
                await channel.set_permissions(owner_member, overwrite=overwrite, reason=f"Ticket closed by {interaction.user}")
            except discord.HTTPException:
                log.warning("Could not revoke send permission for ticket owner %s", owner_member.id, exc_info=True)
        move_warning = await move_ticket(self.bot, channel, row, closed=True)
        try:
            await channel.edit(name=f"closed-{channel.name}"[:90], reason="Ticket closed")
        except discord.HTTPException:
            log.warning("Could not rename closed ticket channel %s", channel.id, exc_info=True)

        saved = False
        delivery_note = "لم يتم إنشاء نسخة المحادثة."
        if transcript is not None:
            try:
                panel, _ = await panels.find(self.bot.db, interaction.guild.id, row["panel_id"])
                saved, delivery_note = await deliver_ticket_transcript(
                    self.bot, interaction.guild, channel, int(row["user_id"]), transcript,
                    interaction.user, "إغلاق التذكرة", (panel or {}).get("log_channel"),
                )
            except Exception:
                log.exception("Could not deliver ticket transcript on close (channel=%s)", channel.id)
                saved, delivery_note = False, "صار خطأ غير متوقع أثناء حفظ النسخة."
        if saved:
            await self.bot.db.execute("UPDATE tickets SET transcript_saved=1 WHERE channel_id=?", (channel.id,))
        note = (
            "تم حفظ نسخة المحادثة بصيغة HTML؛ أصبح حذف القناة متاحاً لفريق الدعم."
            if saved
            else f"⚠️ {delivery_note} لن تُحذف القناة قبل حفظ نسخة دائمة."
        )
        card = make_embed("🔒 تم إغلاق التذكرة", color=DANGER)
        card.add_field(name="👤 بواسطة", value=interaction.user.mention)
        card.add_field(name="📁 النسخة", value="محفوظة ✅" if saved else "غير محفوظة ⚠️")
        card.add_field(name="📝 السبب", value=reason or "—", inline=False)
        card.add_field(name="ℹ️ ملاحظة", value=f"{note}\n⚠️ {move_warning}" if move_warning else note, inline=False)
        try:
            await channel.send(embed=card, view=await control_view(self.bot, interaction.guild.id))
        except discord.HTTPException:
            log.warning("Could not post ticket closure card in channel %s", channel.id, exc_info=True)
        try:
            await channel.send(
                content=f"<@{row['user_id']}>",
                embed=make_embed(f"{e('star')} قيّم الدعم", "كيف كانت تجربتك؟"),
                view=RateView(self.bot),
                allowed_mentions=discord.AllowedMentions(users=True),
            )
        except discord.HTTPException:
            log.warning("Could not post ticket rating prompt in channel %s", channel.id, exc_info=True)
        await interaction.followup.send("تم إغلاق التذكرة.", ephemeral=True)
        await send_log(self.bot, interaction.guild, "ticket_close", f"🔒 أغلقت التذكرة {channel.mention} بواسطة {interaction.user}.", fallback=True)

    @discord.ui.button(label="إعادة فتح", style=discord.ButtonStyle.success, emoji="🔓", custom_id="ameer:ticket:reopen")
    async def reopen(self, interaction: discord.Interaction, button: discord.ui.Button) -> None:
        if not interaction.guild or not isinstance(interaction.user, discord.Member) or not isinstance(interaction.channel, discord.TextChannel):
            return await self._reply(interaction, "هذا الزر يعمل داخل قناة تذكرة.")
        row = await self.ticket_row(interaction.channel.id)
        if not row or row["status"] != "closed":
            return await self._reply(interaction, "التذكرة ليست مغلقة.")
        if not await self._is_staff(interaction):
            return await self._reply(interaction, "إعادة فتح التذكرة متاحة لفريق الدعم فقط.")
        other = await self.bot.db.fetchone(
            "SELECT channel_id FROM tickets WHERE guild_id=? AND user_id=? AND status='open' AND channel_id<>? LIMIT 1",
            (interaction.guild.id, int(row["user_id"]), interaction.channel.id),
        )
        if other is not None:
            return await self._reply(
                interaction,
                f"صاحب التذكرة لديه تذكرة مفتوحة بالفعل: <#{other['channel_id']}>. أغلقها أولاً ثم أعد فتح هذه.",
            )
        await interaction.response.defer()
        owner = interaction.guild.get_member(int(row["user_id"]))
        if owner:
            overwrite = interaction.channel.overwrites_for(owner)
            overwrite.view_channel = True
            overwrite.send_messages = True
            try:
                await interaction.channel.set_permissions(owner, overwrite=overwrite, reason=f"Ticket reopened by {interaction.user}")
            except discord.HTTPException:
                return await self._reply(interaction, "تعذر إعادة صلاحيات العضو في هذه القناة.")
        # A reopened ticket has new messages, so the previous transcript is no longer sufficient.
        await self.bot.db.execute(
            "UPDATE tickets SET status='open', closed=NULL, claimed_by=NULL, transcript_saved=0 WHERE channel_id=?",
            (interaction.channel.id,),
        )
        await move_ticket(self.bot, interaction.channel, row, closed=False)
        try:
            await interaction.channel.edit(name=interaction.channel.name.replace("closed-", "", 1)[:90])
        except discord.HTTPException:
            log.warning("Could not rename reopened ticket channel %s", interaction.channel.id, exc_info=True)
        await interaction.followup.send(f"🔓 أعاد {interaction.user.mention} فتح التذكرة.")
        await send_log(self.bot, interaction.guild, "ticket_close", f"🔓 أعيد فتح {interaction.channel.mention} بواسطة {interaction.user}.", fallback=True)

    @discord.ui.select(
        custom_id="ameer:ticket:priority",
        placeholder="أولوية التذكرة",
        row=1,
        options=[discord.SelectOption(label=x, emoji=i) for x, i in (("عادية", "🟢"), ("مهمة", "🟡"), ("عاجلة", "🔴"))],
    )
    async def priority(self, interaction: discord.Interaction, select: discord.ui.Select) -> None:
        if await self._staff_ticket(interaction):
            priority = select.values[0]
            await self.bot.db.execute(
                "UPDATE tickets SET priority=? WHERE channel_id=?",
                (priority, interaction.channel.id),
            )
            await interaction.response.send_message(
                embed=make_embed("📌 تم تحديث الأولوية", f"أصبحت أولوية التذكرة **{priority}**."),
                ephemeral=True,
            )

    @discord.ui.select(cls=discord.ui.UserSelect, custom_id="ameer:ticket:adduser", placeholder="أضف عضواً للتذكرة", row=2)
    async def adduser(self, interaction: discord.Interaction, select: discord.ui.UserSelect) -> None:
        if await self._staff_ticket(interaction):
            member = select.values[0]
            try:
                await interaction.channel.set_permissions(member, view_channel=True, send_messages=True, read_message_history=True)
            except discord.HTTPException:
                return await self._reply(interaction, "تعذر إضافة العضو؛ تحقق من صلاحيات البوت في هذه القناة.")
            await interaction.response.send_message(f"✅ تمت إضافة {member.mention}.")

    @discord.ui.button(label="نسخة HTML", emoji="📁", custom_id="ameer:ticket:transcript", row=3)
    async def transcript(self, interaction: discord.Interaction, button: discord.ui.Button) -> None:
        if await self._staff_ticket(interaction):
            await interaction.response.defer(ephemeral=True, thinking=True)
            try:
                data = await build_transcript_bytes(interaction.channel)
                await interaction.followup.send(
                    "📁 نسخة المحادثة بصيغة HTML:",
                    file=transcript_file(data, interaction.channel.id),
                    ephemeral=True,
                )
            except Exception:
                log.exception("Could not build/send transcript for channel %s", interaction.channel.id)
                await interaction.followup.send(
                    "تعذر إنشاء نسخة المحادثة. تأكد من صلاحية Read Message History وحاول مجدداً.",
                    ephemeral=True,
                )

    @discord.ui.button(label="حذف القناة", emoji="🗑️", style=discord.ButtonStyle.danger, custom_id="ameer:ticket:delete", row=3)
    async def delete(self, interaction: discord.Interaction, button: discord.ui.Button) -> None:
        if not await self._is_staff(interaction):
            return await self._reply(interaction, "هذا الخيار مخصص لفريق الدعم.")
        if not isinstance(interaction.channel, discord.TextChannel) or interaction.guild is None:
            return await self._reply(interaction, "هذا الخيار يعمل داخل قناة تذكرة فقط.")
        row = await self.ticket_row(interaction.channel.id)
        if not row or row["status"] != "closed":
            return await self._reply(interaction, "لا يمكن الحذف قبل إغلاق التذكرة.")

        # Build a fresh archive on every deletion attempt. Staff may have added messages
        # after the first archive, or the previous channel deletion may have failed.
        await interaction.response.defer(ephemeral=True, thinking=True)
        data: bytes | None = None
        try:
            data = await build_transcript_bytes(interaction.channel)
            saved, delivery_note = await deliver_ticket_transcript(
                self.bot,
                interaction.guild,
                interaction.channel,
                int(row["user_id"]),
                data,
                interaction.user,
                "حذف التذكرة",
                ((await panels.find(self.bot.db, interaction.guild.id, row["panel_id"]))[0] or {}).get("log_channel"),
            )
        except Exception:
            log.exception("Ticket transcript generation/delivery failed for channel %s", interaction.channel.id)
            saved, delivery_note = False, "تعذر إنشاء أو إرسال نسخة المحادثة."

        if not saved:
            # Give staff a one-time download as a rescue path, but never delete without a durable archive.
            try:
                if data is None:
                    raise ValueError("transcript not available")
                await interaction.followup.send(
                    f"⚠️ {delivery_note} لم تُحذف القناة حفاظاً على السجل. أرفقنا النسخة لك لتنزيلها؛ "
                    "اضبط قناة نسخ بصلاحيات إرسال الملفات ثم أعد الضغط على حذف.",
                    file=transcript_file(data, interaction.channel.id),
                    ephemeral=True,
                )
            except (discord.HTTPException, ValueError):
                await interaction.followup.send(
                    f"⚠️ {delivery_note} لم تُحذف القناة حفاظاً على السجل. "
                    "تأكد من صلاحيات قناة النسخ أو تفعيل الرسائل الخاصة لصاحب التذكرة.",
                    ephemeral=True,
                )
            return

        await self.bot.db.execute(
            "UPDATE tickets SET transcript_saved=1 WHERE channel_id=?", (interaction.channel.id,)
        )
        await interaction.followup.send("✅ تم حفظ نسخة حديثة من المحادثة بشكل دائم. جارٍ حذف القناة…", ephemeral=True)
        try:
            await interaction.channel.delete(reason=f"Ticket deleted by {interaction.user}")
        except discord.Forbidden:
            await interaction.followup.send("تم حفظ النسخة، لكن لا أملك صلاحية حذف قناة التذكرة. امنح البوت Manage Channels.", ephemeral=True)
        except discord.NotFound:
            return
        except discord.HTTPException:
            log.exception("Could not delete ticket channel %s", interaction.channel.id)
            await interaction.followup.send("تم حفظ النسخة، لكن تعذر حذف القناة بسبب خطأ من Discord. يمكنك إعادة المحاولة لاحقاً.", ephemeral=True)


    @discord.ui.button(label="تغيير الاسم", emoji="✏️", style=discord.ButtonStyle.secondary, custom_id="ameer:ticket:rename", row=3)
    async def rename(self, interaction: discord.Interaction, button: discord.ui.Button) -> None:
        if not await self._staff_ticket(interaction):
            return
        await interaction.response.send_modal(RenameTicketModal(self))

    @discord.ui.select(
        cls=discord.ui.UserSelect,
        custom_id="ameer:ticket:removeuser",
        placeholder="إزالة عضو من التذكرة",
        row=4,
    )
    async def removeuser(self, interaction: discord.Interaction, select: discord.ui.UserSelect) -> None:
        if not await self._staff_ticket(interaction):
            return
        member = select.values[0]
        ticket = await self.ticket_row(interaction.channel.id)
        if member.id == int(ticket["user_id"]):
            return await self._reply(interaction, "لا يمكن إزالة صاحب التذكرة من تذكرته.")
        try:
            await interaction.channel.set_permissions(member, overwrite=None, reason=f"Removed by {interaction.user}")
        except discord.Forbidden:
            return await self._reply(interaction, "لا أملك صلاحية تعديل صلاحيات القناة.")
        await interaction.response.send_message(f"✅ تمت إزالة {member.mention} من التذكرة.", ephemeral=True)


class RateView(discord.ui.View):
    def __init__(self, bot) -> None:
        super().__init__(timeout=None)
        self.bot = bot
        for n in range(1, 6):
            button = discord.ui.Button(label=str(n), emoji="⭐", custom_id=f"ameer:rate:{n}")
            button.callback = self.rate
            self.add_item(button)
        style_view(self)

    async def rate(self, interaction: discord.Interaction) -> None:
        if interaction.guild is None:
            return await interaction.response.send_message("هذا التفاعل يعمل داخل السيرفر فقط.", ephemeral=True)
        row = await self.bot.db.fetchone("SELECT user_id,claimed_by FROM tickets WHERE channel_id=?", (interaction.channel.id,))
        if not row:
            return await interaction.response.send_message("هذه ليست تذكرة.", ephemeral=True)
        if int(row["user_id"]) != interaction.user.id:
            return await interaction.response.send_message("التقييم لصاحب التذكرة فقط.", ephemeral=True)
        stars = int(interaction.data["custom_id"].rsplit(":", 1)[-1])
        await self.bot.db.execute(
            "INSERT OR REPLACE INTO ratings(guild_id,channel_id,staff_id,stars) VALUES(?,?,?,?)",
            (interaction.guild.id, interaction.channel.id, row["claimed_by"], stars),
        )
        await interaction.response.send_message(f"✅ شكراً! تقييمك {stars}/5", ephemeral=True)

    async def on_error(self, interaction: discord.Interaction, error: Exception, item: discord.ui.Item) -> None:
        await _notify_interaction_error(interaction, "تقييم الدعم", error)


class Tickets(commands.Cog):
    def __init__(self, bot: commands.Bot) -> None:
        self.bot = bot

    async def _send_panel(self, interaction: discord.Interaction, selected_style: str) -> None:
        await interaction.response.defer(ephemeral=True)
        custom = await self.bot.db.get(interaction.guild.id, "panel") or {}
        if selected_style not in {"menu", "buttons", "embed_buttons", "store"}:
            selected_style = "store"
        try:
            color = int(str(custom.get("color") or "C9A84C").lstrip("#"), 16)
            if not 0 <= color <= 0xFFFFFF:
                raise ValueError
        except (TypeError, ValueError):
            color = 0xC9A84C

        if selected_style == "store":
            embed = make_embed(
                custom.get("title") or "🛍️ متجر ATLAS — لجميع المنتجات",
                custom.get("text") or (
                    "أهلاً بك في متجرنا! اختر القسم الذي يناسب طلبك واضغط **Open**، "
                    "ثم املأ النموذج حتى يفتح لك فريقنا تذكرة خاصة.\n\n"
                    "**طلباتنا وخدماتنا:**"
                ),
                color,
            )
            # كل قسم يظهر كسطر مستقل داخل الإيمبد، والأزرار الأربعة أسفل الرسالة.
            for key, info in STORE_TICKET_TYPES.items():
                embed.add_field(
                    name=f"{type_icon(info)}  {info[0]}",
                    value=info[3],
                    inline=False,
                )
            embed.add_field(
                name="📜 قوانين فتح التذكرة",
                value="يرجى اختيار القسم الصحيح، وكتابة معلومات دقيقة، وعدم فتح أكثر من تذكرة لنفس الطلب.",
                inline=False,
            )
            view = TicketPanelView(self.bot, STORE_TICKET_TYPES, "store")
        else:
            types = await get_types(self.bot, interaction.guild.id)
            embed = make_embed(
                custom.get("title") or f"{e('ticket')} مركز الدعم الفني",
                custom.get("text") or "تحتاج مساعدة؟ اختر نوع التذكرة من القائمة بالأسفل.",
                color,
            )
            if selected_style == "embed_buttons":
                embed.add_field(
                    name="✦ اختر القسم المناسب",
                    value="\n".join(
                        f"{type_icon(info)} **{str(info[0])[:70]}** — {str(info[3])[:100]}"
                        for info in list(types.values())[:4]
                    ),
                    inline=False,
                )
            view = TicketPanelView(self.bot, types, selected_style)

        if custom.get("image"):
            embed.set_image(url=custom["image"])
        if interaction.guild.icon:
            embed.set_thumbnail(url=interaction.guild.icon.url)
        embed.set_footer(text=f"{interaction.guild.name} • ATLAS BOT ULTRA", icon_url=(self.bot.user.display_avatar.url if self.bot.user else None))
        await interaction.channel.send(embed=embed, view=view)
        custom["style"] = selected_style
        await self.bot.db.set(interaction.guild.id, "panel", custom)
        style_name = {
            "menu": "قائمة منسدلة",
            "buttons": "أزرار الأنواع",
            "embed_buttons": "إيمبد وأزرار بارزة",
            "store": "لوحة المتجر الاحترافية",
        }[selected_style]
        await interaction.followup.send(
            f"✅ تم نشر **{style_name}**. جرّب الأزرار من الرسالة الجديدة.", ephemeral=True
        )

    @app_commands.command(name="ticketpanel", description="إرسال لوحة فتح التذاكر")
    @app_commands.checks.has_permissions(manage_guild=True)
    @app_commands.choices(style=[
        app_commands.Choice(name="قائمة منسدلة", value="menu"),
        app_commands.Choice(name="أزرار الأنواع", value="buttons"),
        app_commands.Choice(name="إيمبد مع أزرار بارزة", value="embed_buttons"),
        app_commands.Choice(name="لوحة متجر مثل الصورة", value="store"),
    ])
    async def panel(self, interaction: discord.Interaction, style: app_commands.Choice[str] | None = None) -> None:
        custom = await self.bot.db.get(interaction.guild.id, "panel") or {}
        selected_style = style.value if style else custom.get("style", "store")
        await self._send_panel(interaction, selected_style)

    @app_commands.command(name="storeticketpanel", description="نشر لوحة متجر التذاكر بأقسام Nitro وEffects والحسابات والاستفسارات")
    @app_commands.checks.has_permissions(manage_guild=True)
    async def store_ticket_panel(self, interaction: discord.Interaction) -> None:
        await self._send_panel(interaction, "store")

    @app_commands.command(name="panel_edit", description="تعديل عنوان ووصف ولون وصورة لوحة التذاكر")
    @app_commands.checks.has_permissions(manage_guild=True)
    @app_commands.describe(
        title="عنوان لوحة التذاكر",
        description="الوصف الذي يظهر أسفل العنوان",
        color="لون Hex مثل C9A84C أو 5865F2",
        image_url="رابط صورة البانر؛ اتركه فارغاً للاحتفاظ بالصورة الحالية",
        remove_image="فعّل هذا الخيار لإزالة صورة البانر الحالية",
    )
    async def panel_edit(
        self,
        interaction: discord.Interaction,
        title: str | None = None,
        description: str | None = None,
        color: str | None = None,
        image_url: str | None = None,
        remove_image: bool = False,
    ) -> None:
        custom = await self.bot.db.get(interaction.guild.id, "panel") or {}
        if title is not None:
            if not 1 <= len(title) <= 256:
                return await send_error(interaction, "العنوان يجب أن يكون بين 1 و256 حرفاً.")
            custom["title"] = title
        if description is not None:
            if not 1 <= len(description) <= 3500:
                return await send_error(interaction, "الوصف يجب أن يكون بين 1 و3500 حرف.")
            custom["text"] = description
        if color is not None:
            cleaned = color.strip().lstrip("#")
            if not re.fullmatch(r"[0-9a-fA-F]{6}", cleaned):
                return await send_error(interaction, "اكتب اللون بصيغة Hex من 6 خانات، مثال C9A84C.")
            custom["color"] = cleaned.upper()
        if image_url is not None:
            if not image_url.startswith(("https://", "http://")):
                return await send_error(interaction, "رابط الصورة يجب أن يبدأ بـ https:// أو http://.")
            custom["image"] = image_url
        if remove_image:
            custom.pop("image", None)
        if not any(v is not None for v in (title, description, color, image_url)) and not remove_image:
            await interaction.response.send_message(
                "**إعدادات اللوحة الحالية**\n"
                f"العنوان: {custom.get('title', 'متجر ATLAS — لجميع المنتجات')}\n"
                f"الوصف: {custom.get('text', 'الوصف الافتراضي')}\n"
                f"اللون: `#{custom.get('color', 'C9A84C')}`\n"
                f"صورة البانر: {'مضافة' if custom.get('image') else 'غير مضافة'}\n\n"
                "بعد التعديل شغّل `/storeticketpanel` لنشر لوحة جديدة بالإعدادات.",
                ephemeral=True,
            )
            return
        await self.bot.db.set(interaction.guild.id, "panel", custom)
        await interaction.response.send_message(
            "✅ تم حفظ تخصيصات اللوحة. انشر النسخة المحدّثة باستخدام `/storeticketpanel`.",
            ephemeral=True,
        )

    @app_commands.command(name="ticketstats", description="عرض إحصائيات التذاكر في السيرفر")
    @app_commands.checks.has_permissions(manage_guild=True)
    async def ticket_stats(self, interaction: discord.Interaction) -> None:
        row = await self.bot.db.fetchone(
            "SELECT COUNT(*) AS total, "
            "COALESCE(SUM(CASE WHEN status='open' THEN 1 ELSE 0 END),0) AS opened, "
            "COALESCE(SUM(CASE WHEN status='closed' THEN 1 ELSE 0 END),0) AS closed "
            "FROM tickets WHERE guild_id=?",
            (interaction.guild.id,),
        )
        rating = await self.bot.db.fetchone(
            "SELECT COUNT(*) AS count, AVG(stars) AS average FROM ratings WHERE guild_id=?",
            (interaction.guild.id,),
        )
        top = await self.bot.db.fetchall(
            "SELECT claimed_by, COUNT(*) AS n FROM tickets WHERE guild_id=? AND claimed_by IS NOT NULL GROUP BY claimed_by ORDER BY n DESC LIMIT 5",
            (interaction.guild.id,),
        )
        embed = make_embed(
            "📊 إحصائيات التذاكر",
            f"**إجمالي التذاكر:** {row['total']}\n"
            f"**المفتوحة:** {row['opened']}\n"
            f"**المغلقة:** {row['closed']}\n"
            f"**عدد التقييمات:** {rating['count']}\n"
            f"**متوسط التقييم:** {float(rating['average'] or 0):.2f}/5",
            SUCCESS,
        )
        if top:
            embed.add_field(name="أكثر مستلمي التذاكر", value="\n".join(f"<@{item['claimed_by']}> — {item['n']}" for item in top), inline=False)
        await interaction.response.send_message(embed=embed, ephemeral=True)

    @app_commands.command(name="ticketsettings", description="تخصيص نص داخل التذكرة وبادئة اسم القناة")
    @app_commands.checks.has_permissions(manage_guild=True)
    @app_commands.describe(
        welcome_text="الرسالة داخل كل تذكرة جديدة. يمكن استخدام {user} و {type}",
        prefix="بادئة اسم قناة التذكرة بالإنجليزي (مثال: support)",
        reset="أعد كل إعدادات التذاكر إلى الافتراضي",
    )
    async def ticketsettings(
        self,
        interaction: discord.Interaction,
        welcome_text: str | None = None,
        prefix: str | None = None,
        reset: bool = False,
    ) -> None:
        guild_id = interaction.guild.id
        if reset:
            await self.bot.db.set(guild_id, "ticket_welcome", None)
            await self.bot.db.set(guild_id, "ticket_prefix", None)
            return await interaction.response.send_message("✅ أُعيدت إعدادات التذاكر إلى الافتراضي.", ephemeral=True)
        if welcome_text is None and prefix is None:
            current_welcome = await self.bot.db.get(guild_id, "ticket_welcome") or DEFAULT_WELCOME
            current_prefix = await self.bot.db.get(guild_id, "ticket_prefix") or DEFAULT_PREFIX
            embed = make_embed("⚙️ إعدادات التذاكر", f"**البادئة:** `{current_prefix}`\n**الترحيب:**\n{current_welcome}")
            return await interaction.response.send_message(embed=embed, ephemeral=True)
        if welcome_text is not None and not 1 <= len(welcome_text) <= 1000:
            return await send_error(interaction, "نص الترحيب لازم يكون بين 1 و 1000 حرف.")
        if prefix is not None:
            cleaned = re.sub(r"[^a-z0-9-]", "-", prefix.lower()).strip("-")[:14]
            if not cleaned:
                return await send_error(interaction, "استخدم أحرفاً إنجليزية أو أرقاماً للبادئة.")
            await self.bot.db.set(guild_id, "ticket_prefix", cleaned)
        if welcome_text is not None:
            await self.bot.db.set(guild_id, "ticket_welcome", welcome_text)
        await interaction.response.send_message("✅ تم حفظ إعدادات التذاكر. ستُطبَّق على التذاكر الجديدة.", ephemeral=True)

    @app_commands.command(name="ticketadd", description="إضافة عضو إلى التذكرة الحالية")
    async def ticketadd(self, interaction: discord.Interaction, member: discord.Member) -> None:
        if not interaction.guild or not isinstance(interaction.user, discord.Member):
            return await send_error(interaction, "هذا الأمر يعمل داخل السيرفر فقط.")
        if not await is_ticket_staff(self.bot, interaction):
            return await send_error(interaction, "هذا الأمر مخصص لفريق الدعم أو الإدارة.")
        if not isinstance(interaction.channel, discord.TextChannel):
            return await send_error(interaction, "هذا الأمر يعمل داخل قناة نصية فقط.")
        row = await self.bot.db.fetchone("SELECT status,user_id FROM tickets WHERE channel_id=?", (interaction.channel.id,))
        if not row or row["status"] != "open":
            return await send_error(interaction, "هذا الأمر يعمل داخل تذكرة مفتوحة فقط.")
        if member.id == int(row["user_id"]):
            return await send_error(interaction, "صاحب التذكرة لديه صلاحية وصول مسبقاً.")
        try:
            await interaction.channel.set_permissions(member, view_channel=True, send_messages=True, read_message_history=True, reason=f"Ticket member added by {interaction.user}")
        except discord.Forbidden:
            return await send_error(interaction, "لا أملك صلاحية تعديل صلاحيات القناة.")
        await interaction.response.send_message(f"تمت إضافة {member.mention} إلى التذكرة.")

    @app_commands.command(name="ticketremove", description="إزالة عضو من التذكرة الحالية")
    async def ticketremove(self, interaction: discord.Interaction, member: discord.Member) -> None:
        if not interaction.guild or not isinstance(interaction.user, discord.Member):
            return await send_error(interaction, "هذا الأمر يعمل داخل السيرفر فقط.")
        if not await is_ticket_staff(self.bot, interaction):
            return await send_error(interaction, "هذا الأمر مخصص لفريق الدعم أو الإدارة.")
        if not isinstance(interaction.channel, discord.TextChannel):
            return await send_error(interaction, "هذا الأمر يعمل داخل قناة نصية فقط.")
        row = await self.bot.db.fetchone("SELECT status,user_id FROM tickets WHERE channel_id=?", (interaction.channel.id,))
        if not row or row["status"] != "open":
            return await send_error(interaction, "هذا الأمر يعمل داخل تذكرة مفتوحة فقط.")
        if member.id == int(row["user_id"]):
            return await send_error(interaction, "لا يمكن إزالة صاحب التذكرة من تذكرته.")
        try:
            await interaction.channel.set_permissions(member, overwrite=None, reason=f"Ticket member removed by {interaction.user}")
        except discord.Forbidden:
            return await send_error(interaction, "لا أملك صلاحية تعديل صلاحيات القناة.")
        await interaction.response.send_message(f"تمت إزالة {member.mention} من التذكرة.")


async def setup(bot: commands.Bot) -> None:
    await bot.add_cog(Tickets(bot))
    bot.add_view(RateView(bot))
    bot.add_view(TicketPanelView(bot))
    bot.add_view(TicketControlView(bot))
    bot.add_dynamic_items(TicketTypeButton, StoreTicketButton, PanelButton, PanelSelect)
