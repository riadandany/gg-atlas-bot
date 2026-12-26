"""السجن: عضو مخالف تنشال رتبه وينعطى رتبة «سجين» ما تشوف غير روم «انتظار الدعم الفني».

- /prison setup يجهز رتبة السجين والروم الصوتي ويخفي باقي الرومات عن السجين.
- /prison rule يحدد العبارات المخالفة ومدة العقوبة، والبوت يطبقها تلقائياً.
- الرتب الأصلية تنحفظ بقاعدة البيانات وترجع لما يطلع العضو.
"""
from __future__ import annotations

import asyncio
import json
import logging
import time

import discord
from discord import app_commands
from discord.ext import commands, tasks

from emojis import e
from prison_rules import clean_phrase, find_hit
from .common import (
    BRAND,
    DANGER,
    SUCCESS,
    WARNING,
    can_moderate,
    humanize,
    log_event,
    make_embed,
    send_error,
)

log = logging.getLogger("ameer.prison")

JAIL_ROLE_NAME = "سجين"
WAIT_CHANNEL_NAME = "انتظار الدعم الفني"
MAX_MINUTES = 43200  # 30 يوم
MAX_RULES = 30
SWEEP_SECONDS = 30


APPEAL_COOLDOWN = 6 * 3600


class AppealModal(discord.ui.Modal, title="طلب فك السجن"):
    reason = discord.ui.TextInput(
        label="اشرح ليش تبي تنفك",
        style=discord.TextStyle.paragraph,
        min_length=10,
        max_length=500,
    )

    def __init__(self) -> None:
        super().__init__()

    async def on_submit(self, interaction: discord.Interaction) -> None:
        cog = interaction.client.get_cog("Prison")
        if cog is None:
            return await send_error(interaction, "نظام السجن غير متاح حالياً.")
        await cog.submit_appeal(interaction, str(self.reason.value))


class AppealButton(discord.ui.DynamicItem[discord.ui.Button], template=r"prison:appeal:(?P<gid>\d+)"):
    """زر طلب الفك في روم الانتظار. يعمل حتى بعد إعادة تشغيل البوت."""

    def __init__(self, guild_id: int) -> None:
        super().__init__(
            discord.ui.Button(
                label="طلب فك السجن",
                style=discord.ButtonStyle.primary,
                emoji="📨",
                custom_id=f"prison:appeal:{guild_id}",
            )
        )
        self.guild_id = guild_id

    @classmethod
    async def from_custom_id(cls, interaction, item, match):
        return cls(int(match["gid"]))

    async def callback(self, interaction: discord.Interaction) -> None:
        await interaction.response.send_modal(AppealModal())


class AppealDecision(discord.ui.DynamicItem[discord.ui.Button], template=r"prison:decide:(?P<action>approve|reject):(?P<gid>\d+):(?P<uid>\d+)"):
    """زر القبول أو الرفض داخل رسالة المراجعة."""

    def __init__(self, action: str, guild_id: int, user_id: int) -> None:
        approve = action == "approve"
        super().__init__(
            discord.ui.Button(
                label="قبول الفك" if approve else "رفض",
                style=discord.ButtonStyle.success if approve else discord.ButtonStyle.danger,
                custom_id=f"prison:decide:{action}:{guild_id}:{user_id}",
            )
        )
        self.action = action
        self.guild_id = guild_id
        self.user_id = user_id

    @classmethod
    async def from_custom_id(cls, interaction, item, match):
        return cls(match["action"], int(match["gid"]), int(match["uid"]))

    async def callback(self, interaction: discord.Interaction) -> None:
        if not interaction.user.guild_permissions.manage_guild:
            return await send_error(interaction, "هذا الزر للإدارة فقط.")
        cog = interaction.client.get_cog("Prison")
        guild = interaction.guild
        if self.action == "approve":
            ok = await cog.release(guild, self.user_id, f"قبول طلب الفك بقرار {interaction.user}")
            verdict = f"✅ تم قبول الطلب بواسطة {interaction.user.mention}" if ok else "العضو مو مسجون حالياً."
        else:
            verdict = f"❌ تم رفض الطلب بواسطة {interaction.user.mention}"
        await interaction.response.edit_message(
            embed=make_embed("📨 طلب فك سجن — تمت المراجعة", verdict, SUCCESS if self.action == "approve" else DANGER),
            view=None,
        )


class Prison(commands.Cog):
    """نظام السجن والعقوبات التلقائية."""

    prison = app_commands.Group(
        name="prison",
        description="نظام السجن والعقوبات",
        guild_only=True,
        default_permissions=discord.Permissions(manage_guild=True),
    )
    rule = app_commands.Group(
        name="rule",
        description="قواعد العقوبات التلقائية",
        guild_only=True,
    )
    prison.add_command(rule)

    def __init__(self, bot: commands.Bot) -> None:
        self.bot = bot
        self._lock = asyncio.Lock()
        self._rules: dict[int, list[tuple[str, int]]] = {}
        self._appeal_last: dict[tuple[int, int], float] = {}

    async def cog_load(self) -> None:
        self.sweep.start()

    async def cog_unload(self) -> None:
        self.sweep.cancel()

    # ------------------------------------------------------------------ مساعدات

    async def _jail_role(self, guild: discord.Guild) -> discord.Role | None:
        role_id = await self.bot.db.get(guild.id, "prison_role")
        return guild.get_role(int(role_id)) if role_id else None

    async def _wait_channel(self, guild: discord.Guild) -> discord.VoiceChannel | None:
        channel_id = await self.bot.db.get(guild.id, "prison_channel")
        channel = guild.get_channel(int(channel_id)) if channel_id else None
        return channel if isinstance(channel, discord.VoiceChannel) else None

    def _can_auto_punish(self, guild: discord.Guild, member: discord.Member) -> bool:
        """العقوبة التلقائية ما تنطبق على الإدارة، وتحتاج البوت يكون أعلى رتبة من العضو."""
        if member.id == guild.owner_id or member.guild_permissions.manage_guild:
            return False
        me = guild.me
        return me is not None and member.top_role < me.top_role

    @staticmethod
    def _saveable_roles(member: discord.Member, jail: discord.Role) -> list[int]:
        return [r.id for r in member.roles if not r.is_default() and not r.managed and r != jail]

    # ------------------------------------------------------------------ السجن والإفراج

    async def jail(
        self, guild: discord.Guild, member: discord.Member, minutes: int, reason: str
    ) -> str | None:
        """يسجن العضو. يرجّع رسالة خطأ إذا فشل، أو None إذا نجح."""
        role = await self._jail_role(guild)
        if role is None:
            return "السجن غير مجهز بعد. استخدم `/prison setup` أولاً."
        me = guild.me
        if me is None or member.top_role >= me.top_role:
            return "رتبة العضو أعلى من رتبة البوت؛ ارفع رتبة البوت فوقها."

        release_at = time.time() + minutes * 60 if minutes else None
        async with self._lock:
            row = await self.bot.db.fetchone(
                "SELECT user_id FROM prisoners WHERE guild_id=? AND user_id=?", (guild.id, member.id)
            )
            if row is None:
                saved = self._saveable_roles(member, role)
                try:
                    await member.add_roles(role, reason=f"سجن: {reason}"[:512])
                    removable = [guild.get_role(rid) for rid in saved]
                    removable = [r for r in removable if r is not None and not r.managed and r < me.top_role]
                    if removable:
                        await member.remove_roles(*removable, reason="سجن: حفظ الرتب")
                except discord.HTTPException:
                    try:
                        await member.remove_roles(role, reason="فشل السجن، تراجع")
                    except discord.HTTPException:
                        pass
                    return "فشل تطبيق السجن، تأكد من صلاحيات البوت."
                await self.bot.db.execute(
                    "INSERT INTO prisoners(guild_id,user_id,roles_json,reason,jailed_at,release_at) "
                    "VALUES(?,?,?,?,?,?)",
                    (guild.id, member.id, json.dumps(saved), reason, time.time(), release_at),
                )
                if member.voice and member.voice.channel:
                    await self._move_to_wait(guild, member)
            else:
                # العضو مسجون أصلاً: نحدّث المدة والسبب فقط، والرتب المحفوظة تبقى كما هي.
                await self.bot.db.execute(
                    "UPDATE prisoners SET release_at=?, reason=? WHERE guild_id=? AND user_id=?",
                    (release_at, reason, guild.id, member.id),
                )

        await self._notify(member, guild, minutes, reason)
        await log_event(
            self.bot,
            guild,
            f"🚔 تم سجن {member.mention} ({'حتى يفك الأدمن' if not minutes else humanize(minutes * 60)})\n"
            f"السبب: {reason}",
        )
        return None

    async def release(self, guild: discord.Guild, user_id: int, reason: str) -> bool:
        async with self._lock:
            row = await self.bot.db.fetchone(
                "SELECT roles_json FROM prisoners WHERE guild_id=? AND user_id=?", (guild.id, user_id)
            )
            if row is None:
                return False
            await self.bot.db.execute(
                "DELETE FROM prisoners WHERE guild_id=? AND user_id=?", (guild.id, user_id)
            )
        member = guild.get_member(user_id)
        role = await self._jail_role(guild)
        if member is not None:
            me = guild.me
            try:
                if role is not None and role in member.roles:
                    await member.remove_roles(role, reason=reason)
                restore = [guild.get_role(rid) for rid in json.loads(row["roles_json"])]
                restore = [r for r in restore if r is not None and not r.managed and me and r < me.top_role]
                if restore:
                    await member.add_roles(*restore, reason=reason)
            except discord.HTTPException:
                log.warning("Could not fully release member %s", user_id, exc_info=True)
        await log_event(self.bot, guild, f"🔓 تم فك سجن <@{user_id}>: {reason}")
        return True

    async def _move_to_wait(self, guild: discord.Guild, member: discord.Member) -> None:
        wait = await self._wait_channel(guild)
        if wait is None:
            return
        try:
            await member.move_to(wait, reason="سجن")
        except discord.HTTPException:
            pass

    async def _notify(self, member: discord.Member, guild: discord.Guild, minutes: int, reason: str) -> None:
        duration = "حتى يفك الأدمن" if not minutes else f"لمدة {humanize(minutes * 60)}"
        try:
            await member.send(f"🚔 تم سجنك في **{guild.name}** {duration}.\nالسبب: {reason}")
        except discord.HTTPException:
            pass

    # ------------------------------------------------------------------ الأوامر

    @prison.command(name="setup", description="تجهيز السجن: رتبة السجين والروم الصوتي وإخفاء الرومات")
    @app_commands.checks.has_permissions(manage_guild=True)
    async def setup_prison(self, interaction: discord.Interaction) -> None:
        await interaction.response.defer(ephemeral=True, thinking=True)
        guild = interaction.guild
        me = guild.me
        if not me.guild_permissions.manage_roles or not me.guild_permissions.manage_channels:
            await interaction.followup.send(
                embed=make_embed(f"{e('circle_exclamation')} صلاحيات ناقصة",
                                 "البوت يحتاج صلاحيات **Manage Roles** و**Manage Channels**.", DANGER),
                ephemeral=True,
            )
            return

        role = await self._jail_role(guild)
        if role is None:
            role = await guild.create_role(
                name=JAIL_ROLE_NAME, permissions=discord.Permissions.none(), reason="إعداد السجن"
            )
            await self.bot.db.set(guild.id, "prison_role", role.id)

        wait = await self._wait_channel(guild)
        overwrites = {
            guild.default_role: discord.PermissionOverwrite(view_channel=False),
            role: discord.PermissionOverwrite(view_channel=True, connect=True, speak=True),
            guild.me: discord.PermissionOverwrite(view_channel=True, connect=True, speak=True),
        }
        if wait is None:
            wait = await guild.create_voice_channel(
                WAIT_CHANNEL_NAME, overwrites=overwrites, reason="إعداد السجن"
            )
        else:
            await wait.edit(overwrites=overwrites, reason="إعداد السجن")
        await self.bot.db.set(guild.id, "prison_channel", wait.id)
        # إعداد السجن ينشئ غرفة الانتظار ويشغّل الترحيب الصوتي معها تلقائياً.
        await self.bot.db.set(guild.id, "waiting_room_enabled", True)

        hidden = 0
        for channel in guild.channels:
            if channel.id == wait.id:
                continue
            try:
                await channel.set_permissions(role, view_channel=False, reason="إعداد السجن")
                hidden += 1
            except discord.HTTPException:
                continue
            await asyncio.sleep(0.3)  # تفادي حدود ديسكورد على تعديل الرومات

        waiting_cog = self.bot.get_cog("WaitingRoom")
        voice_ready = False
        voice_problem = ""
        if waiting_cog is not None:
            try:
                voice_ready = await waiting_cog.ensure_connected(guild)
                if not voice_ready:
                    voice_problem = "\n⚠️ تم تجهيز الروم، لكن البوت لم يتصل. راجع /waitroom status."
            except Exception as exc:
                voice_problem = f"\n⚠️ تعذر اتصال الصوت: {type(exc).__name__}. راجع /waitroom status."
                log.exception("Could not connect waiting room after prison setup in guild %s", guild.id)
        else:
            voice_problem = "\n⚠️ نظام الصوت لم يُحمّل. راجع سجل تشغيل البوت."

        await interaction.followup.send(
            embed=make_embed(
                f"{e('lock')} تم تجهيز السجن",
                f"**الرتبة:** {role.mention}\n**الروم:** {wait.mention}\n"
                f"**رومات مخفية:** {hidden}\n"
                f"**الترحيب الصوتي:** {'متصل ✅' if voice_ready else 'بحاجة إلى فحص ⚠️'}"
                f"{voice_problem}\n\nالرومات الجديدة راح تنخفي تلقائياً عن السجناء.",
                SUCCESS if voice_ready else WARNING,
            ),
            ephemeral=True,
        )

    @prison.command(name="jail", description="سجن عضو يدوياً")
    @app_commands.checks.has_permissions(manage_guild=True)
    @app_commands.describe(
        member="العضو المراد سجنه",
        minutes="المدة بالدقائق (0 = حتى يفك الأدمن)",
        reason="سبب السجن",
    )
    async def jail_member(
        self,
        interaction: discord.Interaction,
        member: discord.Member,
        minutes: app_commands.Range[int, 0, MAX_MINUTES] = 60,
        reason: app_commands.Range[str, 1, 200] = "مخالفة بقرار الإدارة",
    ) -> None:
        allowed, why = can_moderate(interaction, member)
        if not allowed:
            await send_error(interaction, why)
            return
        # السجن فيه عمليات على ديسكورد ممكن تاخذ أكثر من 3 ثواني، فنرد أولاً.
        await interaction.response.defer(ephemeral=True, thinking=True)
        error = await self.jail(interaction.guild, member, minutes, reason)
        if error:
            await interaction.followup.send(error, ephemeral=True)
            return
        duration = "حتى يفك الأدمن" if not minutes else humanize(minutes * 60)
        await interaction.followup.send(
            embed=make_embed(f"{e('lock')} تم السجن", f"{member.mention} — {duration}\nالسبب: {reason}", WARNING),
            ephemeral=True,
        )

    @prison.command(name="release", description="فك سجن عضو")
    @app_commands.checks.has_permissions(manage_guild=True)
    @app_commands.describe(member="العضو")
    async def release_member(self, interaction: discord.Interaction, member: discord.Member) -> None:
        await interaction.response.defer(ephemeral=True, thinking=True)
        ok = await self.release(interaction.guild, member.id, f"فك السجن بقرار {interaction.user}")
        text = f"تم فك سجن {member.mention}." if ok else f"{member.mention} مو مسجون."
        await interaction.followup.send(
            embed=make_embed(f"{e('unlock')} فك السجن", text, SUCCESS if ok else WARNING), ephemeral=True
        )

    @prison.command(name="list", description="عرض السجناء الحاليين")
    @app_commands.checks.has_permissions(manage_guild=True)
    async def list_prisoners(self, interaction: discord.Interaction) -> None:
        rows = await self.bot.db.fetchall(
            "SELECT user_id,reason,release_at FROM prisoners WHERE guild_id=? ORDER BY jailed_at",
            (interaction.guild.id,),
        )
        if not rows:
            text = "ما في سجناء حالياً."
        else:
            now = time.time()
            lines = []
            for row in rows[:25]:
                if row["release_at"] is None:
                    left = "حتى يفك الأدمن"
                else:
                    left = f"باقي {humanize(max(0, row['release_at'] - now))}"
                lines.append(f"• <@{row['user_id']}> — {left}\n  السبب: {row['reason']}")
            text = "\n".join(lines)
        await interaction.response.send_message(
            embed=make_embed(f"{e('lock')} السجناء ({len(rows)})", text, WARNING), ephemeral=True
        )

    # ------------------------------------------------------------------ القواعد

    async def _load_rules(self, guild_id: int) -> list[tuple[str, int]]:
        if guild_id not in self._rules:
            rows = await self.bot.db.fetchall(
                "SELECT phrase,minutes FROM prison_rules WHERE guild_id=? ORDER BY id", (guild_id,)
            )
            self._rules[guild_id] = [(row["phrase"], row["minutes"]) for row in rows]
        return self._rules[guild_id]

    @rule.command(name="add", description="إضافة عبارة تسبب سجناً تلقائياً")
    @app_commands.checks.has_permissions(manage_guild=True)
    @app_commands.describe(
        phrase="العبارة المخالفة، مثلاً: discord.com/oauth2",
        minutes="مدة السجن بالدقائق (0 = حتى يفك الأدمن)",
    )
    async def rule_add(
        self,
        interaction: discord.Interaction,
        phrase: app_commands.Range[str, 2, 100],
        minutes: app_commands.Range[int, 0, MAX_MINUTES] = 60,
    ) -> None:
        cleaned = clean_phrase(phrase)
        if cleaned is None:
            await send_error(interaction, "العبارة غير صالحة.")
            return
        rules = await self._load_rules(interaction.guild.id)
        if any(p == cleaned for p, _ in rules):
            await send_error(interaction, "هذي العبارة موجودة من قبل.")
            return
        if len(rules) >= MAX_RULES:
            await send_error(interaction, f"وصلت الحد الأقصى ({MAX_RULES} قاعدة).")
            return
        await self.bot.db.execute(
            "INSERT INTO prison_rules(guild_id,phrase,minutes,created) VALUES(?,?,?,?)",
            (interaction.guild.id, cleaned, minutes, time.time()),
        )
        self._rules.pop(interaction.guild.id, None)
        duration = "حتى يفك الأدمن" if not minutes else humanize(minutes * 60)
        await interaction.response.send_message(
            embed=make_embed(
                f"{e('circle_check')} تمت إضافة القاعدة",
                f"**العبارة:** `{cleaned}`\n**العقوبة:** سجن {duration}",
                SUCCESS,
            ),
            ephemeral=True,
        )

    @rule.command(name="remove", description="حذف قاعدة عقوبة")
    @app_commands.checks.has_permissions(manage_guild=True)
    async def rule_remove(self, interaction: discord.Interaction, phrase: str) -> None:
        cleaned = clean_phrase(phrase) or phrase.strip().lower()
        changed = await self.bot.db.execute(
            "DELETE FROM prison_rules WHERE guild_id=? AND phrase=?", (interaction.guild.id, cleaned)
        )
        self._rules.pop(interaction.guild.id, None)
        if not changed:
            await send_error(interaction, "ما لقيت قاعدة بهذي العبارة.")
            return
        await interaction.response.send_message("تم حذف القاعدة.", ephemeral=True)

    @rule.command(name="list", description="عرض قواعد العقوبات")
    @app_commands.checks.has_permissions(manage_guild=True)
    async def rule_list(self, interaction: discord.Interaction) -> None:
        rules = await self._load_rules(interaction.guild.id)
        if not rules:
            text = "ما في قواعد. أضف واحدة بـ `/prison rule add`."
        else:
            text = "\n".join(
                f"• `{phrase}` — {'حتى يفك الأدمن' if not minutes else humanize(minutes * 60)}"
                for phrase, minutes in rules
            )
        await interaction.response.send_message(
            embed=make_embed(f"{e('shield')} قواعد السجن", text, WARNING),
            ephemeral=True,
        )

    @prison.command(name="appealchannel", description="تحديد روم مراجعة طلبات فك السجن")
    @app_commands.checks.has_permissions(manage_guild=True)
    @app_commands.describe(channel="الروم اللي تنرسل له الطلبات")
    async def appeal_channel(self, interaction: discord.Interaction, channel: discord.TextChannel) -> None:
        await self.bot.db.set(interaction.guild.id, "prison_appeal_channel", channel.id)
        await interaction.response.send_message(
            embed=make_embed(f"{e('circle_check')} تم الضبط", f"الطلبات راح تنرسل لـ {channel.mention}", SUCCESS),
            ephemeral=True,
        )

    @prison.command(name="appealpanel", description="نشر زر طلب فك السجن في روم الانتظار")
    @app_commands.checks.has_permissions(manage_guild=True)
    async def appeal_panel(self, interaction: discord.Interaction) -> None:
        wait = await self._wait_channel(interaction.guild)
        if wait is None:
            return await send_error(interaction, "شغّل `/prison setup` أولاً.")
        view = discord.ui.View(timeout=None)
        view.add_item(AppealButton(interaction.guild.id))
        await wait.send(
            embed=make_embed(
                "📨 طلب فك السجن",
                "إذا تحس إنك انسجنت بالغلط أو خلصت عقوبتك، اضغط الزر واشرح طلبك. الإدارة راح تراجعه.",
                BRAND,
            ),
            view=view,
        )
        await interaction.response.send_message("تم نشر اللوحة.", ephemeral=True)

    @prison.command(name="warnlimit", description="سجن تلقائي عند وصول عدد معين من التحذيرات (0 = إيقاف)")
    @app_commands.checks.has_permissions(manage_guild=True)
    @app_commands.describe(count="عدد التحذيرات", minutes="مدة السجن بالدقائق")
    async def warn_limit(
        self,
        interaction: discord.Interaction,
        count: app_commands.Range[int, 0, 50] = 3,
        minutes: app_commands.Range[int, 0, MAX_MINUTES] = 60,
    ) -> None:
        await self.bot.db.set(interaction.guild.id, "warn_jail_threshold", count)
        await self.bot.db.set(interaction.guild.id, "warn_jail_minutes", minutes)
        text = "تم إيقاف السجن التلقائي بالتحذيرات." if count == 0 else (
            f"العضو اللي يوصل **{count}** تحذيرات ينسجن {'حتى يفك الأدمن' if not minutes else 'لمدة ' + humanize(minutes * 60)}."
        )
        await interaction.response.send_message(
            embed=make_embed(f"{e('shield')} حد التحذيرات", text, WARNING), ephemeral=True
        )

    # ------------------------------------------------------------------ الاستئناف

    async def submit_appeal(self, interaction: discord.Interaction, text: str) -> None:
        guild, member = interaction.guild, interaction.user
        row = await self.bot.db.fetchone(
            "SELECT reason FROM prisoners WHERE guild_id=? AND user_id=?", (guild.id, member.id)
        )
        if row is None:
            return await send_error(interaction, "أنت مو مسجون حالياً.")
        last = self._appeal_last.get((guild.id, member.id), 0.0)
        if time.time() - last < APPEAL_COOLDOWN:
            return await send_error(interaction, "قدمت طلب قبل قليل. انتظر 6 ساعات قبل الطلب الجديد.")
        channel_id = await self.bot.db.get(guild.id, "prison_appeal_channel")
        channel = guild.get_channel(int(channel_id)) if channel_id else None
        if not isinstance(channel, discord.TextChannel):
            return await send_error(interaction, "روم مراجعة الطلبات غير مضبوط. الإدارة لازم تستخدم `/prison appealchannel`.")

        view = discord.ui.View(timeout=None)
        view.add_item(AppealDecision("approve", guild.id, member.id))
        view.add_item(AppealDecision("reject", guild.id, member.id))
        await channel.send(
            embed=make_embed(
                "📨 طلب فك سجن",
                f"**العضو:** {member.mention}\n**سبب السجن:** {row['reason']}\n\n**طلبه:**\n{text}",
                BRAND,
            ),
            view=view,
            allowed_mentions=discord.AllowedMentions.none(),
        )
        self._appeal_last[(guild.id, member.id)] = time.time()
        await interaction.response.send_message(
            embed=make_embed(f"{e('circle_check')} تم الإرسال", "طلبك وصل للإدارة. انتظر المراجعة.", SUCCESS),
            ephemeral=True,
        )

    # ------------------------------------------------------------------ المستمعات

    @commands.Cog.listener()
    async def on_message(self, message: discord.Message) -> None:
        if not message.guild or message.author.bot or not isinstance(message.author, discord.Member):
            return
        rules = await self._load_rules(message.guild.id)
        if not rules or not message.content:
            return
        hit = find_hit(message.content, rules)
        if hit is None:
            return
        phrase, minutes = hit
        member = message.author
        if not self._can_auto_punish(message.guild, member):
            return
        try:
            await message.delete()
        except discord.HTTPException:
            pass
        await self.jail(message.guild, member, minutes, f"مخالفة تلقائية: {phrase}")

    @commands.Cog.listener()
    async def on_member_join(self, member: discord.Member) -> None:
        # من يرجع للسيرفر وهو مسجون يرجع له السجن، لأن ديسكورد يشيل الرتب عند الخروج.
        row = await self.bot.db.fetchone(
            "SELECT release_at FROM prisoners WHERE guild_id=? AND user_id=?", (member.guild.id, member.id)
        )
        if row is None:
            return
        role = await self._jail_role(member.guild)
        if role is None:
            return
        try:
            await member.add_roles(role, reason="عودة عضو مسجون")
        except discord.HTTPException:
            return
        await self._move_to_wait(member.guild, member)

    @commands.Cog.listener()
    async def on_guild_channel_create(self, channel: discord.abc.GuildChannel) -> None:
        # الرومات الجديدة تنخفي عن السجناء تلقائياً.
        role = await self._jail_role(channel.guild)
        if role is None:
            return
        wait = await self._wait_channel(channel.guild)
        if wait is not None and wait.id == channel.id:
            return
        try:
            await channel.set_permissions(role, view_channel=False, reason="إخفاء عن السجناء")
        except discord.HTTPException:
            pass

    # ------------------------------------------------------------------ الإفراج التلقائي

    @tasks.loop(seconds=SWEEP_SECONDS)
    async def sweep(self) -> None:
        try:
            rows = await self.bot.db.fetchall(
                "SELECT guild_id,user_id FROM prisoners WHERE release_at IS NOT NULL AND release_at<=?",
                (time.time(),),
            )
        except Exception:
            log.exception("Could not read expired prisoners")
            return
        for row in rows:
            guild = self.bot.get_guild(row["guild_id"])
            if guild is None:
                continue
            try:
                await self.release(guild, row["user_id"], "انتهت مدة السجن")
            except Exception:
                log.exception("Could not release prisoner %s", row["user_id"])

    @sweep.before_loop
    async def before_sweep(self) -> None:
        await self.bot.wait_until_ready()


async def setup(bot: commands.Bot) -> None:
    await bot.add_cog(Prison(bot))
    bot.add_dynamic_items(AppealButton, AppealDecision)
