from __future__ import annotations

import asyncio
import collections
import re
import time
from datetime import timedelta
from urllib.parse import urlparse

import discord
from discord import app_commands
from discord.ext import commands

from .common import DANGER, log_event, send_error

TLDS = (
    "com|net|org|gg|io|me|tv|ly|co|app|dev|xyz|info|ru|sa|ae|eg|ps|jo|us|uk|de|fr|es|it|nl|br|in|"
    "tk|ml|ga|cf|gq|to|cc|su|pw|link|click|top|site|online|store|shop"
)
# Catches explicit links (https://, www., discord.gg/) and bare domains such as example.com/path.
URL_RE = re.compile(rf"(?:https?://|www\.)\S+|(?:[a-z0-9-]+\.)+(?:{TLDS})\b(?:/\S*)?", re.IGNORECASE)


class Security(commands.Cog):
    def __init__(self, bot: commands.Bot) -> None:
        self.bot = bot
        self.messages: dict[tuple[int, int], collections.deque] = collections.defaultdict(collections.deque)
        self.joins: dict[int, collections.deque] = collections.defaultdict(collections.deque)
        self.actions: dict[tuple[int, int], collections.deque] = collections.defaultdict(collections.deque)

    @staticmethod
    def trusted(member: discord.Member) -> bool:
        perms = member.guild_permissions
        return member.id == member.guild.owner_id or perms.administrator or perms.manage_guild or perms.manage_messages

    @staticmethod
    def domain_allowed(url: str, allowed: list[str]) -> bool:
        normalized = url if url.startswith(("http://", "https://")) else f"https://{url}"
        host = (urlparse(normalized).hostname or "").lower().strip(".")
        for domain in allowed:
            domain = str(domain).lower().strip().lstrip(".")
            if domain and (host == domain or host.endswith("." + domain)):
                return True
        return False

    @commands.Cog.listener()
    async def on_message(self, message: discord.Message) -> None:
        if not message.guild or message.author.bot or not isinstance(message.author, discord.Member):
            return
        if self.trusted(message.author):
            return

        guild_id = message.guild.id
        now = time.monotonic()

        if len(self.messages) > 20000:  # keep per-member spam history bounded on very busy servers
            self.messages.clear()
        if await self.bot.db.get(guild_id, "anti_link") and URL_RE.search(message.content):
            allowed = await self.bot.db.get(guild_id, "allowed_domains") or []
            found_links = URL_RE.findall(message.content)
            blocked_links = [link for link in found_links if not self.domain_allowed(link, allowed)]
            if blocked_links:
                try:
                    await message.delete()
                    await message.channel.send(
                        f"{message.author.mention} الروابط غير مسموحة في هذه القناة.",
                        delete_after=5,
                        allowed_mentions=discord.AllowedMentions(users=True),
                    )
                except (discord.Forbidden, discord.HTTPException):
                    pass
                await log_event(self.bot, message.guild, f"🔗 حذف رابط من {message.author} في {message.channel.mention}")
                return

        if not await self.bot.db.get(guild_id, "anti_spam"):
            return

        threshold = int(await self.bot.db.get(guild_id, "spam_threshold") or 6)
        window = int(await self.bot.db.get(guild_id, "spam_window") or 7)
        key = (guild_id, message.author.id)
        queue = self.messages[key]
        queue.append((now, message.content[:500], len(message.mentions)))
        while queue and now - queue[0][0] > window:
            queue.popleft()

        repeated = sum(1 for _, content, _ in queue if content and content == message.content[:500]) >= 3
        mention_spam = len(message.mentions) >= 6
        if len(queue) < threshold and not repeated and not mention_spam:
            return

        timeout_seconds = int(await self.bot.db.get(guild_id, "spam_timeout_seconds") or 60)
        try:
            if isinstance(message.channel, (discord.TextChannel, discord.Thread)):
                await message.channel.purge(
                    limit=30,
                    check=lambda msg: msg.author.id == message.author.id,
                    reason="ATLAS Anti-Spam",
                )
            else:
                await message.delete()
        except (discord.Forbidden, discord.HTTPException):
            pass
        try:
            await message.author.timeout(
                discord.utils.utcnow() + timedelta(seconds=timeout_seconds),
                reason="ATLAS Anti-Spam: repeated messages or mass mentions",
            )
        except (discord.Forbidden, discord.HTTPException):
            pass
        queue.clear()
        await log_event(
            self.bot,
            message.guild,
            f"🚫 Anti-Spam: تم رصد إزعاج من {message.author} في {message.channel.mention}، المهلة المطلوبة {timeout_seconds} ثانية.",
        )

    @commands.Cog.listener()
    async def on_member_join(self, member: discord.Member) -> None:
        if member.bot:
            return
        guild = member.guild
        if not await self.bot.db.get(guild.id, "anti_raid"):
            return
        now = time.monotonic()
        queue = self.joins[guild.id]
        queue.append((now, member))
        window = int(await self.bot.db.get(guild.id, "raid_window") or 15)
        threshold = int(await self.bot.db.get(guild.id, "raid_threshold") or 8)
        while queue and now - queue[0][0] > window:
            queue.popleft()

        age_days = (discord.utils.utcnow() - member.created_at).total_seconds() / 86400
        age_setting = await self.bot.db.get(guild.id, "new_account_days")
        required_age = 3 if age_setting is None else int(age_setting)
        if age_days < required_age:
            await log_event(self.bot, guild, f"🆕 حساب حديث: {member.mention} — عمر الحساب {age_days:.1f} يوم.")

        if len(queue) >= threshold:
            mode = str(await self.bot.db.get(guild.id, "raid_mode") or "notify")
            await log_event(self.bot, guild, f"🚨 تم رصد اندفاع دخول: {len(queue)} أعضاء خلال {window} ثانية. الوضع: {mode}.")
            if mode == "kick_new" and guild.me and guild.me.guild_permissions.kick_members:
                recent_members = [joined for _, joined in queue]
                for joined in recent_members:
                    joined_age = (discord.utils.utcnow() - joined.created_at).total_seconds() / 86400
                    if joined_age >= required_age or joined.id == guild.owner_id:
                        continue
                    try:
                        await joined.kick(reason="ATLAS Anti-Raid: newly created account during join burst")
                        await log_event(self.bot, guild, f"🛡️ تم طرد الحساب الحديث {joined} بواسطة Anti-Raid.")
                    except (discord.Forbidden, discord.HTTPException):
                        continue
            queue.clear()

    @commands.Cog.listener()
    async def on_guild_channel_delete(self, channel: discord.abc.GuildChannel) -> None:
        await self._nuke_check(channel.guild, discord.AuditLogAction.channel_delete, channel.id, "حذف قناة")

    @commands.Cog.listener()
    async def on_guild_role_delete(self, role: discord.Role) -> None:
        await self._nuke_check(role.guild, discord.AuditLogAction.role_delete, role.id, "حذف رتبة")

    @commands.Cog.listener()
    async def on_member_ban(self, guild: discord.Guild, user: discord.User) -> None:
        await self._nuke_check(guild, discord.AuditLogAction.ban, user.id, "حظر عضو")

    async def _nuke_check(
        self,
        guild: discord.Guild,
        action: discord.AuditLogAction,
        target_id: int,
        label: str,
    ) -> None:
        if not await self.bot.db.get(guild.id, "anti_nuke"):
            return
        if not guild.me or not guild.me.guild_permissions.view_audit_log:
            await log_event(self.bot, guild, f"⚠️ Anti-Nuke: رُصد {label}، لكن البوت لا يملك View Audit Log لتحديد المنفّذ.")
            return

        actor: discord.User | discord.Member | None = None
        # سجل التدقيق قد لا يكون جاهزاً في أول لحظة بعد الحدث، لذلك نعيد المحاولة قليلاً.
        for attempt in range(3):
            try:
                async for entry in guild.audit_logs(limit=8, action=action):
                    if getattr(entry.target, "id", None) == target_id:
                        age = (discord.utils.utcnow() - entry.created_at).total_seconds()
                        if age <= 12:
                            actor = entry.user
                        break
            except (discord.Forbidden, discord.HTTPException):
                await log_event(self.bot, guild, f"⚠️ Anti-Nuke: تعذر قراءة Audit Log بعد {label}.")
                return
            if actor is not None:
                break
            await asyncio.sleep(1.5)

        if actor is None or actor.id in {guild.owner_id, self.bot.user.id if self.bot.user else 0}:
            return
        member = guild.get_member(actor.id)
        if member is None:
            try:
                member = await guild.fetch_member(actor.id)
            except (discord.NotFound, discord.Forbidden, discord.HTTPException):
                return

        key = (guild.id, actor.id)
        now = time.monotonic()
        queue = self.actions[key]
        queue.append(now)
        window = int(await self.bot.db.get(guild.id, "nuke_window") or 20)
        while queue and now - queue[0] > window:
            queue.popleft()
        threshold = int(await self.bot.db.get(guild.id, "nuke_threshold") or 3)
        if len(queue) < threshold:
            await log_event(self.bot, guild, f"🛡️ Anti-Nuke: {actor.mention} نفّذ {label} ({len(queue)}/{threshold}).")
            return

        mode = str(await self.bot.db.get(guild.id, "nuke_mode") or "timeout")
        reason = f"ATLAS Anti-Nuke: {len(queue)} destructive actions in {window}s"
        performed = False
        if member.id != guild.owner_id and guild.me and member.top_role < guild.me.top_role:
            try:
                if mode == "kick" and guild.me.guild_permissions.kick_members:
                    await member.kick(reason=reason)
                    performed = True
                elif mode == "timeout" and guild.me.guild_permissions.moderate_members:
                    minutes = int(await self.bot.db.get(guild.id, "nuke_timeout_minutes") or 60)
                    await member.timeout(discord.utils.utcnow() + timedelta(minutes=minutes), reason=reason)
                    performed = True
            except (discord.Forbidden, discord.HTTPException):
                performed = False
        queue.clear()
        result = "تم تنفيذ الإجراء" if performed else "لم يتمكن البوت من تنفيذ الإجراء؛ راجع الرتب والصلاحيات"
        await log_event(self.bot, guild, f"🚨 **Anti-Nuke Triggered**\nالمنفّذ: {actor.mention}\nالعمليات: {label}\nالإجراء المحدد: {mode}\n{result}.")

    @app_commands.command(name="antilink", description="تشغيل أو إيقاف منع الروابط")
    @app_commands.checks.has_permissions(manage_guild=True)
    async def antilink(self, interaction: discord.Interaction, enabled: bool) -> None:
        await self.bot.db.set(interaction.guild.id, "anti_link", enabled)
        await interaction.response.send_message(f"🔗 منع الروابط: **{'مفعّل' if enabled else 'متوقف'}**.", ephemeral=True)

    @app_commands.command(name="antispam", description="تشغيل أو إيقاف الحماية من السبام")
    @app_commands.checks.has_permissions(manage_guild=True)
    async def antispam(self, interaction: discord.Interaction, enabled: bool) -> None:
        await self.bot.db.set(interaction.guild.id, "anti_spam", enabled)
        await interaction.response.send_message(f"🚫 Anti-Spam: **{'مفعّل' if enabled else 'متوقف'}**.", ephemeral=True)

    @app_commands.command(name="antiraid", description="تشغيل أو إيقاف رصد هجمات الانضمام")
    @app_commands.checks.has_permissions(manage_guild=True)
    async def antiraid(self, interaction: discord.Interaction, enabled: bool) -> None:
        await self.bot.db.set(interaction.guild.id, "anti_raid", enabled)
        await interaction.response.send_message(f"🚨 Anti-Raid: **{'مفعّل' if enabled else 'متوقف'}**.", ephemeral=True)

    @app_commands.command(name="antinuke", description="تشغيل أو إيقاف حماية العمليات التخريبية")
    @app_commands.checks.has_permissions(administrator=True)
    async def antinuke(self, interaction: discord.Interaction, enabled: bool) -> None:
        await self.bot.db.set(interaction.guild.id, "anti_nuke", enabled)
        await interaction.response.send_message(
            f"🛡️ Anti-Nuke: **{'مفعّل' if enabled else 'متوقف'}**. تأكد من منح البوت View Audit Log ورتبة أعلى من الطاقم.",
            ephemeral=True,
        )

    @app_commands.command(name="raidmode", description="تحديد تصرف Anti-Raid عند رصد اندفاع")
    @app_commands.choices(mode=[
        app_commands.Choice(name="تنبيه فقط", value="notify"),
        app_commands.Choice(name="طرد الحسابات الحديثة", value="kick_new"),
    ])
    @app_commands.checks.has_permissions(administrator=True)
    async def raidmode(self, interaction: discord.Interaction, mode: app_commands.Choice[str]) -> None:
        mode_value = mode.value
        await self.bot.db.set(interaction.guild.id, "raid_mode", mode_value)
        explanation = "تنبيه فقط" if mode_value == "notify" else "طرد الحسابات الحديثة أثناء الاندفاع"
        await interaction.response.send_message(f"تم ضبط وضع Anti-Raid: **{explanation}**.", ephemeral=True)

    @app_commands.command(name="nukemode", description="تحديد عقوبة المنفذ عند تفعيل Anti-Nuke")
    @app_commands.choices(mode=[
        app_commands.Choice(name="إسكات مؤقت", value="timeout"),
        app_commands.Choice(name="طرد", value="kick"),
    ])
    @app_commands.checks.has_permissions(administrator=True)
    async def nukemode(self, interaction: discord.Interaction, mode: app_commands.Choice[str]) -> None:
        mode_value = mode.value
        await self.bot.db.set(interaction.guild.id, "nuke_mode", mode_value)
        label = "Timeout" if mode_value == "timeout" else "Kick"
        await interaction.response.send_message(f"تم ضبط Anti-Nuke على **{label}**. اختبره بحذر في سيرفر تجريبي.", ephemeral=True)

    @app_commands.command(name="allowdomain", description="إضافة أو إزالة دومين مسموح رغم تفعيل Anti-Link")
    @app_commands.choices(action=[
        app_commands.Choice(name="إضافة", value="add"),
        app_commands.Choice(name="إزالة", value="remove"),
    ])
    @app_commands.checks.has_permissions(manage_guild=True)
    async def allowdomain(self, interaction: discord.Interaction, action: app_commands.Choice[str], domain: str) -> None:
        action_value = action.value
        domain = domain.lower().strip().replace("https://", "").replace("http://", "").split("/")[0]
        if not re.fullmatch(r"[a-z0-9.-]{3,253}", domain) or "." not in domain:
            return await send_error(interaction, "أدخل دومين صحيحاً مثل `youtube.com`.")
        allowed = list(await self.bot.db.get(interaction.guild.id, "allowed_domains") or [])
        if action_value == "add":
            if domain not in allowed:
                allowed.append(domain)
        else:
            allowed = [item for item in allowed if item != domain]
        await self.bot.db.set(interaction.guild.id, "allowed_domains", allowed)
        await interaction.response.send_message(f"تم تحديث قائمة الدومينات المسموحة: `{domain}`.", ephemeral=True)


async def setup(bot: commands.Bot) -> None:
    await bot.add_cog(Security(bot))
