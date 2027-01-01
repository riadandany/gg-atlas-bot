"""Links the bot to the website: sends channels/roles/settings, applies changes saved in the dashboard."""
from __future__ import annotations

import base64
import asyncio
import logging
import os
import time
import uuid
from datetime import datetime, timezone

import aiohttp
import discord
from discord.ext import commands, tasks

import dashboard_settings as dash
import emojis
from card_rules import clean_card
import ticket_panels as panels
from cogs.command_gate import PROTECTED, command_list
from cogs.common import WARNING, make_embed
from cogs.community import GiveawayView
from cogs.welcome import BACKGROUNDS
from cogs.tickets import TICKET_TYPES, publish_panel
from streak_rules import today
from time_rules import month_key
from site_setup_rules import parse_setup_request

log = logging.getLogger("ameer.site_sync")
# Keys with their own editor on the website (not part of settings_schema.json).
EXTRA_KEYS = ("disabled_commands", "welcome_card", "welcome_bg", "brand_color", "emoji_map")


async def set_presence(bot: commands.Bot, fallback: str = "/help • ATLAS ULTRA") -> None:
    """Apply the status chosen in the website's admin panel."""
    config = await bot.db.get(0, "atlas_global") or {}
    kind = getattr(discord.ActivityType, config.get("presence_type") or "watching", discord.ActivityType.watching)
    status = getattr(discord.Status, config.get("status") or "online", discord.Status.online)
    await bot.change_presence(status=status, activity=discord.Activity(type=kind, name=config.get("presence_text") or fallback))
    log.info("Applied website presence settings (status=%s, activity=%s)", status.name, kind.name)


class SiteSync(commands.Cog):
    def __init__(self, bot: commands.Bot) -> None:
        self.bot = bot
        self.url = os.getenv("ATLAS_SITE_URL", "").strip().rstrip("/")
        self.secret = os.getenv("ATLAS_SYNC_SECRET", "").strip()
        self.applied: dict[str, int] = {}
        self.session: aiohttp.ClientSession | None = None
        self._giveaway_lock = asyncio.Lock()

    async def cog_load(self) -> None:
        if len(self.secret) < 32 or not self.url.startswith(("https://", "http://127.0.0.1", "http://localhost")):
            log.warning("Website sync is disabled: configure ATLAS_SITE_URL (HTTPS) and ATLAS_SYNC_SECRET (32+ characters).")
            return
        self.session = aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=25))
        self.sync.start()
        log.info("Website sync enabled for %s", self.url)

    @commands.Cog.listener()
    async def on_ready(self) -> None:
        # تخصيص الشكل محفوظ محلياً، فيعمل حتى لو كان الموقع متوقفاً.
        for guild in self.bot.guilds:
            await self.load_style(guild.id)

    async def load_style(self, guild_id: int) -> None:
        emojis.set_guild_style(guild_id, await self.bot.db.get(guild_id, "brand_color"), await self.bot.db.get(guild_id, "emoji_map"))

    async def cog_unload(self) -> None:
        self.sync.cancel()
        if self.session:
            await self.session.close()

    def roles(self, guild: discord.Guild) -> list[discord.Role]:
        """Roles that are safe to hand out automatically."""
        return [r for r in guild.roles if not r.is_default() and not r.managed
                and not r.permissions.administrator and r < guild.me.top_role]

    async def snapshot(self, guild: discord.Guild) -> dict:
        data = await self.bot.db.settings(guild.id)
        current = {key: dash.export(key, data.get(key)) for key in dash.FIELDS}
        current["schema"] = dash.SCHEMA["version"]
        panel = data.get("panel") or {}
        current["panel"] = {k: panel.get(k) or "" for k in ("title", "text", "image")}
        current["panel"]["style"] = panel.get("style") if panel.get("style") in ("buttons", "embed_buttons") else "menu"
        current["ticket_types"] = [{"key": k, "name": v[0], "emoji": v[2], "desc": v[3], "color": v[4] if len(v) > 4 else "secondary"}
                                   for k, v in list((data.get("ticket_types") or TICKET_TYPES).items())[:25]]
        current["ticket_welcome"] = data.get("ticket_welcome") or ""
        for key in ("ticket_category", "ticket_support_role", "ticket_log_channel"):
            current[key] = str(data[key]) if data.get(key) else None
        current["welcome_card"] = data.get("welcome_card") or {"x": 19, "y": 50, "size": 48, "text": True}
        current["welcome_bg_set"] = (BACKGROUNDS / f"{guild.id}.jpg").is_file()
        controls = data.get("ticket_controls") or {}
        current["ticket_controls"] = {
            "claim": {"label": "استلام التذكرة", "emoji": "🧑‍💻", "color": "secondary"},
            "close": {"label": "إغلاق التذكرة", "emoji": "🔒", "color": "danger"},
            **(controls if isinstance(controls, dict) else {}),
        }
        current["ticket_controls"].setdefault("allow_user_close", True)
        current["disabled_commands"] = data.get("disabled_commands") or []
        stored = data.get("ticket_panels")
        current["ticket_panels"] = stored if isinstance(stored, list) else panels.from_legacy(
            data.get("ticket_types") or TICKET_TYPES, panel, data)
        current["ticket_closed_category"] = str(data["ticket_closed_category"]) if data.get("ticket_closed_category") else None
        current["ticket_support_roles"] = [str(r) for r in data.get("ticket_support_roles") or []]
        current["ticket_counts"] = {row[0]: row[1] for row in await self.bot.db.fetchall(
            "SELECT panel_id, COUNT(*) FROM tickets WHERE guild_id=? AND panel_id IS NOT NULL GROUP BY panel_id", (guild.id,))}
        current["brand_color"] = data.get("brand_color") or ""
        current["emoji_map"] = data.get("emoji_map") or {}
        current["emergency_active"] = bool(await self.bot.db.get(guild.id, "emergency_active"))
        current["emergency_result"] = await self.bot.db.get(guild.id, "emergency_result")
        current["overview"] = await self.overview(guild, data)
        return {
            "guild_id": str(guild.id),
            "channels": [{"id": str(c.id), "name": c.name, "type": c.type.value} for c in guild.channels],
            "roles": [{"id": str(r.id), "name": r.name} for r in self.roles(guild)],
            "current": current,
        }

    async def overview(self, guild: discord.Guild, data: dict) -> dict:
        """Real numbers for the website's home page."""
        checks = {"welcome": ("welcome_channel",), "tickets": ("ticket_category", "ticket_support_role", "panel"),
                  "moderation": ("anti_spam", "anti_link", "anti_raid", "anti_nuke"), "chatFilter": ("anti_link",),
                  "logs": ("log_channel",), "levels": ("level_up_channel",), "suggestions": ("suggest_channel",),
                  "verification": ("verification_enabled",), "autoResponses": ("autoreplies",), "aiAssistant": ("ai_channel_id",),
                  "tempVoice": ("tempvoice_hub_id",), "birthdays": ("birthday_channel",), "starboard": ("starboard_channel",),
                  "reports": ("complaint_channel",), "counters": ("member_counter_channel",), "jail": ("prison_role",)}
        db = self.bot.db
        now = time.time()
        opened = await db.fetchall("SELECT created FROM tickets WHERE guild_id=? AND created>?", (guild.id, now - 14 * 86400))
        days = [0] * 14
        for row in opened:
            days[13 - min(13, max(0, int((now - row[0]) // 86400)))] += 1
        count = "SELECT COUNT(*) FROM {} WHERE guild_id=? AND status=?"
        return {
            "members": guild.member_count or 0, "boosts": guild.premium_subscription_count or 0,
            "openTickets": (await db.fetchone(count.format("tickets"), (guild.id, "open")))[0],
            "giveaways": (await db.fetchone(count.format("giveaways"), (guild.id, "active")))[0],
            "ticketDays": days,
            "systems": {name: any(data.get(key) for key in keys) for name, keys in checks.items()},
        }

    async def apply_tickets(self, guild: discord.Guild, settings: dict) -> bool:
        db = self.bot.db
        successful = True
        if "ticket_panels" in settings:
            await db.set(guild.id, "ticket_panels", panels.clean_panels(guild, settings["ticket_panels"]))
        if "ticket_support_roles" in settings:
            await db.set(guild.id, "ticket_support_roles", [int(r) for r in panels.clean_roles(guild, settings["ticket_support_roles"])])
        if "ticket_controls" in settings:
            controls = await db.get(guild.id, "ticket_controls") or {
                "claim": {"label": "استلام التذكرة", "emoji": "🧑‍💻", "color": "secondary"},
                "close": {"label": "إغلاق التذكرة", "emoji": "🔒", "color": "danger"},
            }
            controls.update(settings["ticket_controls"])
            controls.setdefault("allow_user_close", True)
            await db.set(guild.id, "ticket_controls", controls)
        if "panel" in settings:
            await db.set(guild.id, "panel", {**(await db.get(guild.id, "panel") or {}), **settings["panel"]})
        if settings.get("ticket_types"):
            old = await db.get(guild.id, "ticket_types") or TICKET_TYPES
            await db.set(guild.id, "ticket_types", {
                t["key"]: [t["name"], old[t["key"]][1] if t["key"] in old and old[t["key"]][2] == t["emoji"] else "",
                           t["emoji"] or "🎫", t["desc"], t["color"]] for t in settings["ticket_types"]})
        if "ticket_welcome" in settings:
            await db.set(guild.id, "ticket_welcome", str(settings["ticket_welcome"])[:1500])
        lookups = {"ticket_category": lambda i: isinstance(guild.get_channel(i), discord.CategoryChannel),
                   "ticket_closed_category": lambda i: isinstance(guild.get_channel(i), discord.CategoryChannel),
                   "ticket_log_channel": lambda i: isinstance(guild.get_channel(i), discord.TextChannel),
                   "ticket_support_role": lambda i: guild.get_role(i) is not None}
        for key, exists in lookups.items():
            if key in settings:
                value = int(settings[key]) if settings[key] else None
                if value is None or exists(value):
                    await db.set(guild.id, key, value)
        for item in (settings.get("ticket_publish") or [])[:10]:
            if not await self.publish(guild, item):
                successful = False
        if settings.get("panel_publish"):
            channel = guild.get_channel(int(settings["panel_publish"]))
            if isinstance(channel, discord.TextChannel):
                try:
                    await publish_panel(self.bot, channel)
                except discord.HTTPException:
                    log.exception("Could not publish the ticket panel")
                    successful = False
        return successful

    async def publish(self, guild: discord.Guild, data: dict) -> bool:
        action_id = str(data.get("action_id") or "")[:64]
        receipt_key = "ticket_publish_action_ids"
        saved = await self.bot.db.get(guild.id, receipt_key)
        receipts = saved if isinstance(saved, list) else []
        if action_id and action_id in receipts:
            return True
        panel, _ = await panels.find(self.bot.db, guild.id, data.get("panel"))
        try:
            channel = guild.get_channel(int(data["channel"]))
        except (KeyError, TypeError, ValueError):
            channel = None
        if not panel or not panel["options"] or not isinstance(channel, discord.TextChannel):
            log.warning("Ticket panel was not published: missing panel, options or channel (guild %s)", guild.id)
            return False
        try:
            await channel.send(**panels.build_message(panel))
        except (discord.HTTPException, ValueError):
            log.exception("Could not publish ticket panel %s", panel["id"])
            return False
        if action_id:
            recent = [str(item) for item in receipts if isinstance(item, str) and item != action_id]
            await self.bot.db.set(guild.id, receipt_key, (recent + [action_id])[-500:])
        return True

    async def apply(self, guild: discord.Guild, settings: dict) -> bool:
        """Apply one batch from the website and report whether every item was handled."""
        if "emergency_action" in settings:
            action = settings.get("emergency_action")
            ok = False
            message = "إجراء الطوارئ غير صالح."
            try:
                emergency = self.bot.get_cog("Emergency")
                if emergency is None:
                    message = "بوت الطوارئ غير محمّل؛ تحقق من تشغيل ملفات البوت."
                elif action == "on":
                    reason = str(settings.get("emergency_reason") or "طوارئ من لوحة ATLAS")[:200]
                    if await self.bot.db.get(guild.id, "emergency_active"):
                        message = "وضع الطوارئ مفعّل بالفعل أو يحتاج إلى الاستعادة."
                    else:
                        channels = emergency._channels(guild, None)
                        message = await emergency.activate(guild, channels, None, reason)
                        ok = message.startswith("تم تفعيل وضع الطوارئ بالكامل.")
                elif action == "off":
                    message, ok = await emergency.deactivate(guild, "لوحة ATLAS")
                await self.bot.db.set(guild.id, "emergency_result", {
                    "action": action if action in ("on", "off") else "unknown",
                    "ok": bool(ok), "message": str(message)[:1000], "at": datetime.now(timezone.utc).isoformat(),
                })
            except Exception as exc:
                log.exception("Emergency action failed in guild %s", guild.id)
                message = f"تعذر تنفيذ الإجراء: {str(exc)[:300]}"
                try:
                    await self.bot.db.set(guild.id, "emergency_result", {
                        "action": action if action in ("on", "off") else "unknown",
                        "ok": False, "message": message, "at": datetime.now(timezone.utc).isoformat(),
                    })
                except Exception:
                    return False
            # A handled failure must be acknowledged too, otherwise a non-idempotent
            # partial lockdown could be repeated on every 20-second sync tick.
            return True
        results: list[str] = []
        successful = True
        try:
            if not await self.apply_tickets(guild, settings):
                successful = False
        except Exception:
            successful = False
            log.exception("Could not apply ticket settings in guild %s", guild.id)
        for key, value in settings.items():
            try:
                if key in {"assistant_request", "assistant_reply"}:
                    if key == "assistant_request" and str(value or "").strip():
                        actions = parse_setup_request(str(value)[:300])
                        if not actions:
                            successful = False
                            results.append("⚠️ لم أتعرف على النظام المطلوب. اذكر الترحيب أو السجلات أو التذاكر أو الحماية أو الأذكار أو المستويات أو الاقتراحات.")
                        else:
                            for action in actions:
                                try:
                                    results.append("✅ " + await self.setup_feature(guild, action))
                                except Exception as exc:
                                    successful = False
                                    log.exception("Assistant setup action %s failed in guild %s", action, guild.id)
                                    results.append(f"❌ تعذر تجهيز {action.removeprefix('do_')}: {str(exc)[:180]}")
                        await self.bot.db.set(guild.id, "assistant_request", "")
                    continue
                if key.startswith("do_") and key in {"do_welcome", "do_logs", "do_tickets", "do_protection", "do_azkar", "do_levels", "do_suggest"}:
                    if value:
                        try:
                            results.append("✅ " + await self.setup_feature(guild, key))
                        except Exception as exc:
                            successful = False
                            log.exception("Website setup action %s failed in guild %s", key, guild.id)
                            results.append(f"❌ تعذر تنفيذ {key.removeprefix('do_')}: {str(exc)[:180]}")
                    continue
                if key in dash.FIELDS:
                    if not await self.apply_setting(guild, key, value):
                        successful = False
                elif key in EXTRA_KEYS:
                    await self.apply_extra(guild, key, value)
                elif key == "giveaway_start":
                    await self.start_giveaway(guild, value)
                elif key == "send_message":
                    await self.send_message(guild, value)
                else:
                    successful = False
                    log.warning("Unsupported website setting %s in guild %s", key, guild.id)
            except Exception:
                successful = False
                log.exception("Could not apply %s in guild %s", key, guild.id)
        if results:
            await self.bot.db.set(guild.id, "assistant_reply", "\n".join(results)[:1000])
        return successful

    async def ensure_text_channel(
        self, guild: discord.Guild, name: str, *, key: str, private: bool = False
    ) -> discord.TextChannel:
        """Reuse a configured or exact-name text channel; only create if none is suitable."""
        db = self.bot.db
        stored = await db.get(guild.id, key)
        channel = guild.get_channel(int(stored)) if stored else None
        if isinstance(channel, discord.TextChannel):
            return channel

        candidates = [c for c in guild.text_channels if c.name == name]
        if private:
            # Never turn an existing public channel into an administrative log channel.
            candidates = [c for c in candidates if c.permissions_for(guild.default_role).view_channel is False]
            if not candidates:
                fallbacks = ("سجلات-الإدارة", "سجلات-خاصة", "atlas-private-logs",
                             *(f"سجلات-خاصة-{index}" for index in range(2, 101)))
                for fallback in fallbacks:
                    matches = [c for c in guild.text_channels if c.name == fallback]
                    candidates = [c for c in matches
                                  if c.permissions_for(guild.default_role).view_channel is False]
                    if candidates:
                        name = fallback
                        break
                    if not matches:
                        name = fallback
                        break
        if candidates:
            channel = candidates[0]
        else:
            overwrites = None
            if private:
                overwrites = {guild.default_role: discord.PermissionOverwrite(view_channel=False)}
                if guild.me:
                    overwrites[guild.me] = discord.PermissionOverwrite(
                        view_channel=True, send_messages=True, read_message_history=True
                    )
            channel = await guild.create_text_channel(name, overwrites=overwrites, reason="ATLAS website setup")
        await db.set(guild.id, key, channel.id)
        return channel

    async def setup_feature(self, guild: discord.Guild, action: str) -> str:
        """Apply an idempotent baseline; preserve configured channels and avoid destructive changes."""
        db = self.bot.db
        if action == "do_welcome":
            channel = await self.ensure_text_channel(guild, "الترحيب", key="welcome_channel")
            return f"تم ضبط قناة الترحيب ({channel.mention})."

        if action == "do_logs":
            channel = await self.ensure_text_channel(guild, "السجلات", key="log_channel", private=True)
            for key, field in dash.FIELDS.items():
                if key.startswith("logx_") and field.get("type") == "toggle":
                    await db.set(guild.id, key, True)
            return f"تم ضبط قناة السجلات وتفعيل مفاتيح السجلات ({channel.mention})."

        if action == "do_tickets":
            stored = await db.get(guild.id, "ticket_category")
            category = guild.get_channel(int(stored)) if stored else None
            if not isinstance(category, discord.CategoryChannel):
                category = discord.utils.get(guild.categories, name="التذاكر")
                if category is None:
                    category = await guild.create_category("التذاكر", reason="ATLAS website setup")
                await db.set(guild.id, "ticket_category", category.id)
            ticket_channel = await db.get(guild.id, "site_ticket_channel")
            channel = guild.get_channel(int(ticket_channel)) if ticket_channel else None
            if not isinstance(channel, discord.TextChannel):
                channel = discord.utils.get(guild.text_channels, name="فتح-تذكرة")
                if channel is None:
                    channel = await guild.create_text_channel("فتح-تذكرة", category=category, reason="ATLAS website setup")
                await db.set(guild.id, "site_ticket_channel", channel.id)
            if not await db.get(guild.id, "site_ticket_panel_setup"):
                panel_exists = False
                try:
                    async for message in channel.history(limit=50):
                        if message.author == self.bot.user and any(
                            embed.title == "مركز الدعم الفني" for embed in message.embeds
                        ):
                            panel_exists = True
                            break
                except discord.HTTPException:
                    log.info("Could not inspect recent ticket panel messages in guild %s", guild.id)
                if not panel_exists:
                    await publish_panel(self.bot, channel)
                await db.set(guild.id, "site_ticket_panel_setup", True)
            return f"تم تجهيز تصنيف التذاكر ولوحة الفتح ({channel.mention}). عيّن رتبة فريق الدعم من اللوحة إذا لم تكن مضبوطة."

        if action == "do_protection":
            for key in ("anti_link", "anti_spam", "anti_raid"):
                await db.set(guild.id, key, True)
            return "فُعّلت الحماية الأساسية (الروابط والسبام والاندفاع) بإجراء Anti-Raid التنبيهي؛ لم أفعّل Anti-Nuke."

        if action == "do_azkar":
            channel = await self.ensure_text_channel(guild, "الأذكار", key="azkar_channel")
            await db.set(guild.id, "azkar_enabled", True)
            if await db.get(guild.id, "azkar_minutes") not in ("30", "60", "180", "720"):
                await db.set(guild.id, "azkar_minutes", "60")
            return f"فُعّلت الأذكار كل ساعة في ({channel.mention})."

        if action == "do_levels":
            channel = await self.ensure_text_channel(guild, "المستويات", key="level_up_channel")
            return f"تم ضبط قناة إعلانات المستويات ({channel.mention})."

        if action == "do_suggest":
            channel = await self.ensure_text_channel(guild, "الاقتراحات", key="suggest_channel")
            return f"تم ضبط قناة الاقتراحات ({channel.mention})."

        raise ValueError("unknown website setup action")

    async def apply_setting(self, guild: discord.Guild, key: str, value) -> bool:
        value = dash.clean(guild, key, value)
        if value is dash.SKIP:
            log.warning("Ignored an invalid website value for %s in guild %s", key, guild.id)
            return False
        db = self.bot.db
        # Changing the verified role during a lockdown would leave old channel overrides behind.
        if key == "verified_role_id" and await db.get(guild.id, "verification_enabled"):
            return False
        # Starting a season must not pay out immediately for the running month.
        if key == "season_enabled" and value and not await db.get(guild.id, "season_enabled"):
            await db.set(guild.id, "season_last_month", month_key(today()))
        await db.set(guild.id, key, value)
        return True

    async def apply_extra(self, guild: discord.Guild, key: str, value) -> None:
        if key == "welcome_bg":
            path = BACKGROUNDS / f"{guild.id}.jpg"
            if value:
                BACKGROUNDS.mkdir(parents=True, exist_ok=True)
                path.write_bytes(base64.b64decode(value.split(",", 1)[1]))
            else:
                path.unlink(missing_ok=True)
            return
        if key == "brand_color":
            value = value if isinstance(value, str) else ""
        elif key == "emoji_map":
            value = {str(k): str(v) for k, v in (value or {}).items() if emojis.EMOJI_CODE.fullmatch(str(v))}
        elif key == "welcome_card":
            value = clean_card(value)
        else:
            value = [str(n) for n in value or [] if n not in PROTECTED][:300]
        await self.bot.db.set(guild.id, key, value)
        if key in ("brand_color", "emoji_map"):
            await self.load_style(guild.id)

    async def start_giveaway(self, guild: discord.Guild, data: dict) -> None:
        # Site sync is periodic. Serialize this action locally and look for its
        # durable marker before posting, so a retry/restart can recover the row.
        lock = getattr(self, "_giveaway_lock", None)
        if lock is None:
            lock = self._giveaway_lock = asyncio.Lock()
        async with lock:
            await self._start_giveaway_once(guild, data)

    async def _start_giveaway_once(self, guild: discord.Guild, data: dict) -> None:
        action_id = str(data.get("action_id") or "")[:64]
        if not action_id:
            log.warning("Skipped site giveaway without an idempotency action_id (guild %s)", guild.id)
            return
        receipt_key = "site_giveaway_action_ids"
        saved_receipts = await self.bot.db.get(guild.id, receipt_key)
        receipts = saved_receipts if isinstance(saved_receipts, list) else []
        if action_id and action_id in receipts:
            log.info("Skipped already-posted site giveaway %s in guild %s", action_id, guild.id)
            return
        channel = guild.get_channel(int(data["channel"]))
        if not isinstance(channel, discord.TextChannel):
            return
        prize = str(data["prize"])[:150]
        description = str(data.get("description") or "").strip()[:1000]
        image = str(data.get("image") or "").strip()
        winners = min(20, max(1, int(data["winners"])))
        ends = time.time() + min(10080, max(1, int(data["minutes"]))) * 60
        details = [f"**الجائزة:** {prize}"]
        if description:
            details.append(description)
        details.append("اضغط زر المشاركة للدخول.")
        embed = make_embed("🎉 سحب جديد!", "\n\n".join(details), WARNING)
        if image.startswith("https://"):
            embed.set_image(url=image)
        embed.add_field(name="ينتهي", value=discord.utils.format_dt(datetime.fromtimestamp(ends, tz=timezone.utc), "R"))
        marker = f"atlas-site-giveaway:{action_id}"
        embed.set_footer(text=marker)

        message = None
        history = getattr(channel, "history", None)
        if callable(history):
            try:
                async for recent in history(limit=100):
                    if any(item.footer and item.footer.text == marker for item in recent.embeds):
                        message = recent
                        break
            except discord.HTTPException:
                # Without history access, avoid a potentially duplicate send.
                log.warning("Cannot verify site giveaway action %s in channel history; deferring", action_id)
                raise
        if message is None:
            message = await channel.send(embed=embed, view=GiveawayView(self.bot))
        # The unique message_id makes recovery safe if a prior attempt inserted
        # the giveaway but failed while recording the website receipt.
        await self.bot.db.execute(
            "INSERT OR IGNORE INTO giveaways(guild_id,channel_id,message_id,host_id,prize,ends,winners,status) "
            "VALUES(?,?,?,?,?,?,?,'active')",
            (guild.id, channel.id, message.id, self.bot.user.id, prize, ends, winners),
        )
        if action_id:
            recent = [str(item) for item in receipts if isinstance(item, str) and item != action_id]
            await self.bot.db.set(guild.id, receipt_key, (recent + [action_id])[-500:])

    async def send_message(self, guild: discord.Guild, data: dict) -> None:
        channel = guild.get_channel(int(data["channel"]))
        if not isinstance(channel, discord.TextChannel):
            return
        embed = discord.Embed(title=str(data.get("title") or "")[:256] or None,
                              description=str(data.get("text") or "")[:2000] or None,
                              color=int(str(data.get("color") or "#C9A84C").lstrip("#"), 16))
        if str(data.get("image") or "").startswith("https://"):
            embed.set_image(url=data["image"])
        await channel.send(embed=embed, allowed_mentions=discord.AllowedMentions.none())

    async def cache_shift_settings(self, items: object) -> None:
        """Cache the database-owned shift config locally only when its revision changes."""
        if not isinstance(items, list):
            return
        for item in items:
            if not isinstance(item, dict):
                continue
            guild_text = item.get("guild_id")
            settings = item.get("settings")
            revision = item.get("revision")
            if not isinstance(guild_text, str) or not guild_text.isdigit() or not 17 <= len(guild_text) <= 20:
                continue
            if not isinstance(settings, dict) or type(revision) is not int or revision < 0:
                continue
            guild_id = int(guild_text)
            record = {"revision": revision, "settings": settings}
            try:
                current = await self.bot.db.get(guild_id, "staff_shift_config")
                if isinstance(current, dict) and type(current.get("revision")) is int and current["revision"] > revision:
                    continue
                if current != record:
                    await self.bot.db.set(guild_id, "staff_shift_config", record)
            except Exception:
                log.exception("Could not cache staff-shift settings for guild %s", guild_text)

    async def shift_request(self, endpoint: str, body: dict) -> dict:
        """Call the site's private shift API using the already configured bot link."""
        if not self.session or not self.url or len(self.secret) < 32:
            raise RuntimeError("مزامنة ATLAS غير مهيأة؛ تحقق من ATLAS_SITE_URL وATLAS_SYNC_SECRET.")
        async with self.session.post(f"{self.url}/api/atlas/bot/shifts/{endpoint}", json=body,
                                     headers={"Authorization": f"Bearer {self.secret}"}) as response:
            if response.status != 200:
                message = " ".join((await response.text()).split())[:120]
                raise RuntimeError(f"تعذر الاتصال بنظام المناوبات (HTTP {response.status})" + (f": {message}" if message else "."))
            try:
                data = await response.json(content_type=None)
            except (aiohttp.ContentTypeError, ValueError) as exc:
                raise RuntimeError("استجابة غير صالحة من نظام المناوبات.") from exc
            if not isinstance(data, dict):
                raise RuntimeError("استجابة غير صالحة من نظام المناوبات.")
            return data

    async def shift_action(self, guild_id: int, user_id: int, action: str, *, actor_id: int | None = None,
                           role_owned: bool = False, role_id: str | None = None) -> dict:
        return await self.shift_request("action", {
            "guild_id": str(guild_id), "user_id": str(user_id), "actor_id": str(actor_id or user_id),
            "action": action, "event_key": uuid.uuid4().hex, "role_owned": role_owned, "role_id": role_id,
        })

    async def shift_runtime(self, guild_id: int) -> dict:
        return await self.shift_request("runtime", {"guild_id": str(guild_id)})

    async def shift_role_released(self, guild_id: int, shift_id: str) -> None:
        await self.shift_request("role-released", {"guild_id": str(guild_id), "shift_id": shift_id})

    @tasks.loop(seconds=300)
    async def sync(self) -> None:
        guilds = list(self.bot.guilds)
        try:
            for start in range(0, len(guilds), 5):
                batch = guilds[start:start + 5]
                ids = {str(g.id) for g in batch}
                applied = [{"guild_id": g, "version": v, "success": True} for g, v in self.applied.items() if g in ids]
                body = {"guilds": [await self.snapshot(g) for g in batch], "applied": applied}
                if start == 0:
                    body["commands"] = command_list(self.bot.tree)
                headers = {"Authorization": f"Bearer {self.secret}"}
                async with self.session.post(f"{self.url}/api/atlas/bot/sync", json=body, headers=headers) as response:
                    if response.status != 200:
                        log.warning("Website sync failed: HTTP %s", response.status)
                        return
                    data = await response.json()
                    pending = data.get("pending", [])
                await self.cache_shift_settings(data.get("shift_settings"))
                shared = data.get("global") or {}
                if shared != (await self.bot.db.get(0, "atlas_global") or {}):
                    await self.bot.db.set(0, "atlas_global", shared)
                    await set_presence(self.bot)
                for item in applied:
                    self.applied.pop(item["guild_id"], None)
                for item in pending:
                    guild = self.bot.get_guild(int(item["guild_id"]))
                    if guild:
                        if await self.apply(guild, item["settings"]):
                            self.applied[item["guild_id"]] = item["version"]
        except Exception:
            log.exception("Website sync failed")

    @sync.before_loop
    async def before_sync(self) -> None:
        await self.bot.wait_until_ready()


async def setup(bot: commands.Bot) -> None:
    await bot.add_cog(SiteSync(bot))
