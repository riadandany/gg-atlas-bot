from __future__ import annotations

import asyncio
import logging
import time

import discord
from discord import app_commands
from discord.ext import commands, tasks

from .common import BRAND, SUCCESS, assignable_role, make_embed, send_error, trim

log = logging.getLogger("ameer.automation")

MAX_DM_RECIPIENTS = 200  # حماية من حظر ديسكورد على الرسائل الكثيرة
DM_DELAY_SECONDS = 1.5
MAX_TEMP_HOURS = 168  # أسبوع
MAX_AUTOREPLIES = 25
AUTOREPLY_COOLDOWN = 10  # ثواني بين الرد على نفس الكلمة في نفس الروم
SWEEP_INTERVAL = 60


def prune_reply_cooldowns(cooldowns: dict, now: float) -> dict:
    return {key: stamped for key, stamped in cooldowns.items() if 0 <= now - stamped < AUTOREPLY_COOLDOWN}


class Automation(commands.Cog):
    """أتمتة السيرفر: رتبة البوتات، فويسات وأرومات مؤقتة، رسائل خاصة، ورود تلقائية."""

    automation = app_commands.Group(
        name="automation",
        description="إعدادات وأدوات أتمتة السيرفر",
        guild_only=True
    )
    autoreply = app_commands.Group(
        name="autoreply",
        description="ردود تلقائية على كلمات معينة",
        guild_only=True
    )
    automation.add_command(autoreply)

    def __init__(self, bot: commands.Bot) -> None:
        self.bot = bot
        self._reply_cooldowns: dict[tuple[int, int, str], float] = {}

    async def cog_load(self) -> None:
        self.janitor.start()

    async def cog_unload(self) -> None:
        self.janitor.cancel()

    # ------------------------------------------------------------------ رتبة البوتات

    @commands.Cog.listener()
    async def on_member_join(self, member: discord.Member) -> None:
        # رتبة الأعضاء العاديين تُعطى من cogs/welcome.py عبر /setautorole، وهنا رتبة البوتات فقط.
        if not member.bot:
            return
        guild = member.guild
        role_id = await self.bot.db.get(guild.id, "bot_autorole_id")
        if not role_id:
            return
        role = guild.get_role(int(role_id))
        if role is None or not assignable_role(guild, role):
            return
        try:
            await member.add_roles(role, reason="ATLAS Bot Auto Role")
        except (discord.Forbidden, discord.HTTPException):
            log.warning("Could not give bot auto role in guild %s", guild.id)

    @automation.command(name="setbotrole", description="تحديد رتبة تلقائية للبوتات الجديدة؛ اتركها فارغة للإيقاف")
    @app_commands.guild_only()
    @app_commands.checks.has_permissions(manage_roles=True)
    async def setbotrole(self, interaction: discord.Interaction, role: discord.Role | None = None) -> None:
        if role and not assignable_role(interaction.guild, role):
            return await send_error(interaction, "اختر رتبة عادية بلا صلاحية Administrator وأدنى من رتبة البوت.")
        await self.bot.db.set(interaction.guild.id, "bot_autorole_id", role.id if role else None)
        await interaction.response.send_message(
            f"✅ رتبة البوتات التلقائية: {role.mention if role else 'متوقفة'}.", ephemeral=True
        )

    # ------------------------------------------------------------------ فويسات مؤقتة (أنشئ رومك)

    @automation.command(name="settempvoice", description="تحديد روم «أنشئ رومك» الذي يفتح فويس مؤقت لكل من يدخله")
    @app_commands.guild_only()
    @app_commands.checks.has_permissions(manage_channels=True)
    async def settempvoice(
        self,
        interaction: discord.Interaction,
        hub: discord.VoiceChannel | None = None,
        category: discord.CategoryChannel | None = None,
    ) -> None:
        guild_id = interaction.guild.id
        await self.bot.db.set(guild_id, "tempvoice_hub_id", hub.id if hub else None)
        await self.bot.db.set(guild_id, "tempvoice_category_id", category.id if category else None)
        if hub is None:
            return await interaction.response.send_message("⏹️ تم إيقاف الفويسات المؤقتة.", ephemeral=True)
        where = f" داخل **{category.name}**" if category else ""
        await interaction.response.send_message(
            f"✅ أي شخص يدخل {hub.mention} راح يُنشأ له روم صوتي مؤقت{where}.", ephemeral=True
        )

    async def _create_temp_voice(self, member: discord.Member, hub: discord.VoiceChannel) -> None:
        guild = member.guild
        category_id = await self.bot.db.get(guild.id, "tempvoice_category_id")
        category = guild.get_channel(int(category_id)) if category_id else hub.category
        if not isinstance(category, discord.CategoryChannel):
            category = hub.category

        # نبدأ من صلاحيات التصنيف (حتى ما يصير الروم مكشوف) ونضيف صاحب الروم والبوت.
        overwrites = dict(category.overwrites) if category else {}
        mine = overwrites.setdefault(member, discord.PermissionOverwrite())
        mine.update(manage_channels=True, move_members=True, connect=True, view_channel=True)
        me = overwrites.setdefault(guild.me, discord.PermissionOverwrite())
        me.update(view_channel=True, connect=True, send_messages=True, manage_channels=True, move_members=True)
        name = trim(f"🔊 روم {member.display_name}", 95)
        try:
            try:
                room = await guild.create_voice_channel(
                    name, category=category, overwrites=overwrites, reason="ATLAS Temp Voice"
                )
            except discord.Forbidden:
                # صلاحيات التصنيف أعلى من صلاحيات البوت: ننشئ الروم موروثاً منه كما هو.
                log.warning("Missing permissions for temp voice overwrites in guild %s", guild.id)
                room = await guild.create_voice_channel(name, category=category, reason="ATLAS Temp Voice")
        except (discord.Forbidden, discord.HTTPException):
            log.warning("Could not create temp voice in guild %s", guild.id)
            return

        try:
            await member.move_to(room, reason="ATLAS Temp Voice")
        except (discord.Forbidden, discord.HTTPException):
            await room.delete(reason="ATLAS Temp Voice: move failed")
            return

        rooms = list(await self.bot.db.get(guild.id, "temp_voice_ids") or [])
        rooms.append(room.id)
        await self.bot.db.set(guild.id, "temp_voice_ids", rooms)

        panel = self.bot.get_cog("VoiceRooms")
        if panel is not None:
            await panel.setup_room(room, member)

    # ------------------------------------------------------------------ أرومات نصية مؤقتة

    @automation.command(name="tempchannel", description="إنشاء روم نصي مؤقت يُحذف تلقائياً بعد عدد من الساعات")
    @app_commands.describe(name="اسم الروم", hours="كم ساعة يبقى الروم (1 إلى 168)")
    @app_commands.guild_only()
    @app_commands.checks.has_permissions(manage_channels=True)
    async def tempchannel(
        self,
        interaction: discord.Interaction,
        name: app_commands.Range[str, 1, 90],
        hours: app_commands.Range[int, 1, MAX_TEMP_HOURS],
    ) -> None:
        await interaction.response.defer(ephemeral=True)
        guild = interaction.guild
        category = interaction.channel.category if interaction.channel else None
        try:
            room = await guild.create_text_channel(name, category=category, reason="ATLAS Temp Channel")
        except (discord.Forbidden, discord.HTTPException):
            return await interaction.followup.send("تعذر إنشاء الروم. تأكد أن للبوت صلاحية إدارة الرومات.", ephemeral=True)

        rooms = list(await self.bot.db.get(guild.id, "temp_text_rooms") or [])
        rooms.append({"id": room.id, "expires": time.time() + hours * 3600})
        await self.bot.db.set(guild.id, "temp_text_rooms", rooms)
        await interaction.followup.send(f"✅ الروم {room.mention} راح ينحذف بعد {hours} ساعة.", ephemeral=True)

    # ------------------------------------------------------------------ الفويسات والأرومات المؤقتة: التنظيف

    @commands.Cog.listener()
    async def on_voice_state_update(
        self,
        member: discord.Member,
        before: discord.VoiceState,
        after: discord.VoiceState,
    ) -> None:
        guild = member.guild
        if after.channel is not None and before.channel != after.channel and not member.bot:
            hub_id = await self.bot.db.get(guild.id, "tempvoice_hub_id")
            if hub_id and after.channel.id == int(hub_id):
                await self._create_temp_voice(member, after.channel)

        # إذا فضي فويس مؤقت نحذفه فوراً.
        if before.channel is not None and before.channel != after.channel and not before.channel.members:
            temp_ids = list(await self.bot.db.get(guild.id, "temp_voice_ids") or [])
            if before.channel.id in temp_ids:
                await self._delete_channel(before.channel)
                temp_ids.remove(before.channel.id)
                await self.bot.db.set(guild.id, "temp_voice_ids", temp_ids)

    async def _delete_channel(self, channel: discord.abc.GuildChannel) -> None:
        try:
            await channel.delete(reason="ATLAS Temp Room expired or empty")
        except (discord.NotFound, discord.Forbidden, discord.HTTPException):
            pass

    @tasks.loop(seconds=SWEEP_INTERVAL)
    async def janitor(self) -> None:
        now = time.time()
        self._reply_cooldowns = prune_reply_cooldowns(self._reply_cooldowns, time.monotonic())
        for guild in list(self.bot.guilds):
            try:
                await self._sweep_guild(guild, now)
            except Exception:
                log.exception("Temp room sweep failed for guild %s", guild.id)

    @janitor.before_loop
    async def _before_janitor(self) -> None:
        await self.bot.wait_until_ready()

    async def _sweep_guild(self, guild: discord.Guild, now: float) -> None:
        # الأرومات النصية: حذف المنتهية.
        rooms = list(await self.bot.db.get(guild.id, "temp_text_rooms") or [])
        if rooms:
            kept = []
            for item in rooms:
                if item["expires"] <= now:
                    channel = guild.get_channel(int(item["id"]))
                    if channel is not None:
                        await self._delete_channel(channel)
                else:
                    kept.append(item)
            if len(kept) != len(rooms):
                await self.bot.db.set(guild.id, "temp_text_rooms", kept)

        # الفويسات المؤقتة: حذف الفاضية (تنظيف بعد أي إعادة تشغيل).
        voice_ids = list(await self.bot.db.get(guild.id, "temp_voice_ids") or [])
        if voice_ids:
            kept_voice = []
            for channel_id in voice_ids:
                channel = guild.get_channel(int(channel_id))
                if channel is None:
                    continue
                if not channel.members:
                    await self._delete_channel(channel)
                else:
                    kept_voice.append(channel_id)
            if len(kept_voice) != len(voice_ids):
                await self.bot.db.set(guild.id, "temp_voice_ids", kept_voice)

    # ------------------------------------------------------------------ رسائل خاصة

    @automation.command(name="dm", description="إرسال رسالة خاصة لعضو معين")
    @app_commands.describe(member="العضو", message="نص الرسالة")
    @app_commands.guild_only()
    @app_commands.checks.has_permissions(manage_guild=True)
    async def dm(self, interaction: discord.Interaction, member: discord.Member, message: app_commands.Range[str, 1, 1900]) -> None:
        await interaction.response.defer(ephemeral=True)
        if member.bot:
            return await interaction.followup.send("لا أستطيع إرسال رسالة خاصة لبوت.", ephemeral=True)
        try:
            await member.send(message)
        except discord.Forbidden:
            return await interaction.followup.send("المستخدم مقفل الرسائل الخاصة أو لا نتشارك سيرفر يسمح بها.", ephemeral=True)
        except discord.HTTPException:
            return await interaction.followup.send("تعذر إرسال الرسالة، حاول مرة ثانية.", ephemeral=True)
        await interaction.followup.send(f"✅ تم إرسال الرسالة إلى {member.mention}.", ephemeral=True)

    @automation.command(name="dmrole", description="إرسال رسالة خاصة لكل أعضاء رتبة معينة")
    @app_commands.describe(role="الرتبة", message="نص الرسالة")
    @app_commands.guild_only()
    @app_commands.checks.has_permissions(manage_guild=True)
    async def dmrole(self, interaction: discord.Interaction, role: discord.Role, message: app_commands.Range[str, 1, 1900]) -> None:
        await interaction.response.defer(ephemeral=True)
        targets = [m for m in role.members if not m.bot]
        if not targets:
            return await interaction.followup.send("ما فيه أعضاء بهالرتبة.", ephemeral=True)
        skipped = max(0, len(targets) - MAX_DM_RECIPIENTS)
        targets = targets[:MAX_DM_RECIPIENTS]

        sent = failed = 0
        for member in targets:
            try:
                await member.send(message)
                sent += 1
            except (discord.Forbidden, discord.HTTPException):
                failed += 1
            await asyncio.sleep(DM_DELAY_SECONDS)

        note = f"\nتم تجاهل {skipped} عضو لتجاوز الحد ({MAX_DM_RECIPIENTS})." if skipped else ""
        await interaction.followup.send(
            f"📨 انتهى الإرسال للرتبة {role.mention}: نجح **{sent}**، وفشل **{failed}**.{note}", ephemeral=True
        )

    # ------------------------------------------------------------------ الردود التلقائية

    @autoreply.command(name="add", description="إضافة رد تلقائي عندما تُكتب كلمة معينة")
    @app_commands.describe(trigger="الكلمة أو العبارة", reply="الرد الذي يكتبه البوت", exact="هل تطابق الرسالة كاملة؟")
    @app_commands.checks.has_permissions(manage_guild=True)
    async def autoreply_add(
        self,
        interaction: discord.Interaction,
        trigger: app_commands.Range[str, 1, 100],
        reply: app_commands.Range[str, 1, 1800],
        exact: bool = False,
    ) -> None:
        rules = list(await self.bot.db.get(interaction.guild.id, "autoreplies") or [])
        key = trigger.casefold().strip()
        if any(r["trigger"].casefold() == key for r in rules):
            return await send_error(interaction, "هذي الكلمة موجودة أصلاً. احذفها أولاً إذا تبي تغيرها.")
        if len(rules) >= MAX_AUTOREPLIES:
            return await send_error(interaction, f"وصلت للحد الأقصى ({MAX_AUTOREPLIES}) من الردود التلقائية.")
        rules.append({"trigger": trigger.strip(), "reply": reply, "exact": exact})
        await self.bot.db.set(interaction.guild.id, "autoreplies", rules)
        await interaction.response.send_message(f"✅ تمت إضافة الرد التلقائي على «{trigger.strip()}».", ephemeral=True)

    @autoreply.command(name="remove", description="حذف رد تلقائي")
    @app_commands.describe(trigger="الكلمة أو العبارة المضافة")
    @app_commands.checks.has_permissions(manage_guild=True)
    async def autoreply_remove(self, interaction: discord.Interaction, trigger: str) -> None:
        rules = list(await self.bot.db.get(interaction.guild.id, "autoreplies") or [])
        key = trigger.casefold().strip()
        kept = [r for r in rules if r["trigger"].casefold() != key]
        if len(kept) == len(rules):
            return await send_error(interaction, "ما لقيت رد تلقائي بهالكلمة.")
        await self.bot.db.set(interaction.guild.id, "autoreplies", kept)
        await interaction.response.send_message("🗑️ تم حذف الرد التلقائي.", ephemeral=True)

    @autoreply.command(name="list", description="عرض الردود التلقائية")
    @app_commands.checks.has_permissions(manage_guild=True)
    async def autoreply_list(self, interaction: discord.Interaction) -> None:
        rules = await self.bot.db.get(interaction.guild.id, "autoreplies") or []
        if not rules:
            return await interaction.response.send_message("ما فيه ردود تلقائية حالياً.", ephemeral=True)
        lines = []
        for index, rule in enumerate(rules, start=1):
            mode = "مطابقة كاملة" if rule.get("exact") else "تحتوي على"
            lines.append(f"**{index}.** {mode} «{rule['trigger']}» ← {trim(rule['reply'], 80)}")
        embed = make_embed("🤖 الردود التلقائية", "\n".join(lines), BRAND)
        await interaction.response.send_message(embed=embed, ephemeral=True)

    @commands.Cog.listener()
    async def on_message(self, message: discord.Message) -> None:
        if message.author.bot or message.guild is None or not message.content:
            return
        rules = await self.bot.db.get(message.guild.id, "autoreplies") or []
        if not rules:
            return
        content = message.content.casefold().strip()
        for rule in rules:
            trigger = rule["trigger"].casefold().strip()
            hit = content == trigger if rule.get("exact") else trigger in content
            if not hit:
                continue
            key = (message.channel.id, message.guild.id, trigger)
            now = time.monotonic()
            if now - self._reply_cooldowns.get(key, float("-inf")) < AUTOREPLY_COOLDOWN:
                return
            self._reply_cooldowns[key] = now
            try:
                await message.reply(rule["reply"], mention_author=False)
            except (discord.Forbidden, discord.HTTPException):
                log.warning("Auto-reply failed in channel %s", message.channel.id)
            return


async def setup(bot: commands.Bot) -> None:
    await bot.add_cog(Automation(bot))
