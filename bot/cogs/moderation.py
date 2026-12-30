from __future__ import annotations

from datetime import datetime, timedelta, timezone

import discord
from discord import app_commands
from discord.ext import commands

from .common import DANGER, SUCCESS, can_moderate, log_event, make_embed, send_error, trim


class Moderation(commands.Cog):
    def __init__(self, bot: commands.Bot) -> None:
        self.bot = bot

    @app_commands.command(name="ban", description="حظر عضو من السيرفر")
    @app_commands.checks.has_permissions(ban_members=True)
    @app_commands.describe(member="العضو المطلوب حظره", reason="سبب الحظر", delete_days="حذف رسائل آخر كم يوم (0 إلى 7)")
    async def ban(
        self,
        interaction: discord.Interaction,
        member: discord.Member,
        reason: str = "بدون سبب",
        delete_days: app_commands.Range[int, 0, 7] = 0,
    ) -> None:
        ok, error = can_moderate(interaction, member)
        if not ok:
            return await send_error(interaction, error)
        try:
            await member.ban(reason=f"{interaction.user}: {reason}", delete_message_seconds=delete_days * 86400)
        except discord.Forbidden:
            return await send_error(interaction, "لا أستطيع حظر هذا العضو. تحقق من صلاحية البوت وترتيب الرتب.")
        embed = make_embed("🔨 تم الحظر", f"**العضو:** {member.mention}\n**بواسطة:** {interaction.user.mention}\n**السبب:** {reason}", DANGER)
        await interaction.response.send_message(embed=embed, ephemeral=True)
        await log_event(self.bot, interaction.guild, f"🔨 حظر {member} (`{member.id}`) بواسطة {interaction.user}: {reason}")
        await self._case(interaction.guild.id, member.id, interaction.user.id, "ban", reason)

    @app_commands.command(name="kick", description="طرد عضو من السيرفر")
    @app_commands.checks.has_permissions(kick_members=True)
    async def kick(self, interaction: discord.Interaction, member: discord.Member, reason: str = "بدون سبب") -> None:
        ok, error = can_moderate(interaction, member)
        if not ok:
            return await send_error(interaction, error)
        try:
            await member.kick(reason=f"{interaction.user}: {reason}")
        except discord.Forbidden:
            return await send_error(interaction, "لا أستطيع طرد هذا العضو. تحقق من ترتيب الرتب.")
        await interaction.response.send_message(f"👢 تم طرد **{member}**. السبب: {reason}", ephemeral=True)
        await log_event(self.bot, interaction.guild, f"👢 طرد {member} (`{member.id}`) بواسطة {interaction.user}: {reason}")
        await self._case(interaction.guild.id, member.id, interaction.user.id, "kick", reason)

    @app_commands.command(name="timeout", description="إعطاء عضو مهلة/إسكات مؤقت")
    @app_commands.checks.has_permissions(moderate_members=True)
    async def timeout(
        self,
        interaction: discord.Interaction,
        member: discord.Member,
        minutes: app_commands.Range[int, 1, 40320],
        reason: str = "بدون سبب",
    ) -> None:
        ok, error = can_moderate(interaction, member)
        if not ok:
            return await send_error(interaction, error)
        try:
            await member.timeout(discord.utils.utcnow() + timedelta(minutes=minutes), reason=reason)
        except discord.Forbidden:
            return await send_error(interaction, "لا أستطيع إعطاء هذا العضو مهلة؛ تحقق من رتبة البوت.")
        await interaction.response.send_message(f"🔇 تم إسكات {member.mention} لمدة **{minutes} دقيقة**.", ephemeral=True)
        await log_event(self.bot, interaction.guild, f"🔇 Timeout على {member} لمدة {minutes} دقيقة بواسطة {interaction.user}: {reason}")
        await self._case(interaction.guild.id, member.id, interaction.user.id, "timeout", reason)

    @app_commands.command(name="untimeout", description="إزالة المهلة عن عضو")
    @app_commands.checks.has_permissions(moderate_members=True)
    async def untimeout(self, interaction: discord.Interaction, member: discord.Member, reason: str = "تمت إزالة المهلة") -> None:
        ok, error = can_moderate(interaction, member)
        if not ok:
            return await send_error(interaction, error)
        try:
            await member.timeout(None, reason=reason)
        except discord.Forbidden:
            return await send_error(interaction, "لا أستطيع إزالة المهلة عن هذا العضو.")
        await interaction.response.send_message(f"🔊 تمت إزالة المهلة عن {member.mention}.", ephemeral=True)
        await log_event(self.bot, interaction.guild, f"🔊 إزالة Timeout عن {member} بواسطة {interaction.user}: {reason}")
        await self._case(interaction.guild.id, member.id, interaction.user.id, "untimeout", reason)

    @app_commands.command(name="unban", description="إلغاء حظر مستخدم باستخدام Discord ID")
    @app_commands.checks.has_permissions(ban_members=True)
    async def unban(self, interaction: discord.Interaction, user_id: str, reason: str = "رفع الحظر") -> None:
        try:
            target_id = int(user_id.strip())
        except ValueError:
            return await send_error(interaction, "أدخل Discord ID رقمياً وصحيحاً.")
        try:
            entry = await interaction.guild.fetch_ban(discord.Object(id=target_id))
            await interaction.guild.unban(entry.user, reason=f"{interaction.user}: {reason}")
        except discord.NotFound:
            return await send_error(interaction, "هذا المستخدم غير موجود في قائمة المحظورين.")
        except discord.Forbidden:
            return await send_error(interaction, "لا أملك صلاحية إلغاء الحظر.")
        await interaction.response.send_message(f"✅ تم إلغاء حظر **{entry.user}**.", ephemeral=True)
        await log_event(self.bot, interaction.guild, f"♻️ إلغاء حظر {entry.user} بواسطة {interaction.user}: {reason}")
        await self._case(interaction.guild.id, target_id, interaction.user.id, "unban", reason)

    @app_commands.command(name="modhistory", description="عرض سجل إجراءات الإشراف على عضو")
    @app_commands.checks.has_permissions(moderate_members=True)
    async def modhistory(self, interaction: discord.Interaction, member: discord.Member) -> None:
        rows = await self.bot.db.fetchall(
            "SELECT action,reason,moderator_id,created FROM cases WHERE guild_id=? AND user_id=? ORDER BY id DESC LIMIT 10",
            (interaction.guild.id, member.id),
        )
        if not rows:
            return await interaction.response.send_message("لا توجد إجراءات مسجلة لهذا العضو.", ephemeral=True)
        embed = make_embed(f"📚 سجل إشراف {member}")
        for index, row in enumerate(rows, 1):
            stamp = discord.utils.format_dt(datetime.fromtimestamp(row["created"], tz=timezone.utc), "R")
            embed.add_field(
                name=f"#{index} • {row['action']} • {stamp}",
                value=f"{trim(row['reason'], 900)}\nبواسطة: <@{row['moderator_id']}>",
                inline=False,
            )
        await interaction.response.send_message(embed=embed, ephemeral=True)

    @app_commands.command(name="warn", description="تسجيل تحذير على عضو")
    @app_commands.checks.has_permissions(moderate_members=True)
    async def warn(self, interaction: discord.Interaction, member: discord.Member, reason: app_commands.Range[str, 1, 300]) -> None:
        if member.id in {interaction.user.id, interaction.guild.owner_id} or member.bot:
            return await send_error(interaction, "اختر عضواً صالحاً للتحذير.")
        await self.bot.db.execute(
            "INSERT INTO warnings(guild_id,user_id,moderator_id,reason,created) VALUES(?,?,?,?,?)",
            (interaction.guild.id, member.id, interaction.user.id, reason, discord.utils.utcnow().timestamp()),
        )
        total = await self.bot.db.fetchone(
            "SELECT COUNT(*) AS total FROM warnings WHERE guild_id=? AND user_id=?",
            (interaction.guild.id, member.id),
        )
        jailed_note = ""
        threshold = int(await self.bot.db.get(interaction.guild.id, "warn_jail_threshold") or 0)
        prison = self.bot.get_cog("Prison")
        if threshold and prison is not None and total["total"] >= threshold:
            if prison._can_auto_punish(interaction.guild, member):
                minutes = int(await self.bot.db.get(interaction.guild.id, "warn_jail_minutes") or 60)
                error = await prison.jail(interaction.guild, member, minutes, f"وصل {total['total']} تحذيرات")
                jailed_note = "\n🚔 تم سجنه تلقائياً بسبب عدد التحذيرات." if error is None else f"\n⚠️ ما قدرت أسجنه: {error}"
            else:
                jailed_note = "\nℹ️ لم تُطبق العقوبة التلقائية على الإدارة أو عضو أعلى من رتبة البوت."
        await interaction.response.send_message(
            f"⚠️ تم تسجيل تحذير على {member.mention}. إجمالي التحذيرات المسجلة: **{total['total']}**.{jailed_note}",
            ephemeral=True,
        )
        await log_event(self.bot, interaction.guild, f"⚠️ تحذير {member} بواسطة {interaction.user}: {reason}")
        await self._case(interaction.guild.id, member.id, interaction.user.id, "warn", reason)

    @app_commands.command(name="warnings", description="عرض آخر تحذيرات عضو")
    @app_commands.checks.has_permissions(moderate_members=True)
    async def warnings(self, interaction: discord.Interaction, member: discord.Member) -> None:
        rows = await self.bot.db.fetchall(
            "SELECT reason,moderator_id,created FROM warnings WHERE guild_id=? AND user_id=? ORDER BY id DESC LIMIT 10",
            (interaction.guild.id, member.id),
        )
        if not rows:
            return await interaction.response.send_message("لا توجد تحذيرات مسجلة لهذا العضو.", ephemeral=True)
        embed = make_embed(f"سجل تحذيرات {member}")
        for index, row in enumerate(rows, 1):
            timestamp = discord.utils.format_dt(datetime.fromtimestamp(row["created"], tz=timezone.utc), "R")
            embed.add_field(name=f"#{index} • {timestamp}", value=f"{trim(row['reason'], 900)}\nبواسطة: <@{row['moderator_id']}>", inline=False)
        await interaction.response.send_message(embed=embed, ephemeral=True)

    @app_commands.command(name="clearwarnings", description="مسح جميع تحذيرات عضو")
    @app_commands.checks.has_permissions(administrator=True)
    async def clearwarnings(self, interaction: discord.Interaction, member: discord.Member) -> None:
        await self.bot.db.execute("DELETE FROM warnings WHERE guild_id=? AND user_id=?", (interaction.guild.id, member.id))
        await interaction.response.send_message(f"تم مسح تحذيرات {member.mention}.", ephemeral=True)
        await log_event(self.bot, interaction.guild, f"🧹 مسح تحذيرات {member} بواسطة {interaction.user}")

    @app_commands.command(name="clear", description="حذف عدد من الرسائل في القناة")
    @app_commands.checks.has_permissions(manage_messages=True)
    async def clear(self, interaction: discord.Interaction, amount: app_commands.Range[int, 1, 100]) -> None:
        await interaction.response.defer(ephemeral=True)
        try:
            deleted = await interaction.channel.purge(limit=amount, reason=f"Clear by {interaction.user}")
        except discord.Forbidden:
            return await interaction.followup.send("لا أملك صلاحية إدارة الرسائل.", ephemeral=True)
        await interaction.followup.send(f"🧹 تم حذف **{len(deleted)}** رسالة.", ephemeral=True)
        await log_event(self.bot, interaction.guild, f"🧹 حذف {len(deleted)} رسالة في {interaction.channel.mention} بواسطة {interaction.user}")

    @app_commands.command(name="lock", description="قفل القناة أمام الأعضاء")
    @app_commands.checks.has_permissions(manage_channels=True)
    async def lock(self, interaction: discord.Interaction, reason: str = "قفل إداري") -> None:
        overwrite = interaction.channel.overwrites_for(interaction.guild.default_role)
        overwrite.send_messages = False
        try:
            await interaction.channel.set_permissions(interaction.guild.default_role, overwrite=overwrite, reason=reason)
        except discord.Forbidden:
            return await send_error(interaction, "لا أملك صلاحية تعديل القناة.")
        await interaction.response.send_message(f"🔒 تم قفل {interaction.channel.mention}.")
        await log_event(self.bot, interaction.guild, f"🔒 قفل {interaction.channel.mention} بواسطة {interaction.user}: {reason}")

    @app_commands.command(name="unlock", description="فتح القناة أمام الأعضاء")
    @app_commands.checks.has_permissions(manage_channels=True)
    async def unlock(self, interaction: discord.Interaction, reason: str = "فتح إداري") -> None:
        overwrite = interaction.channel.overwrites_for(interaction.guild.default_role)
        overwrite.send_messages = None
        try:
            await interaction.channel.set_permissions(interaction.guild.default_role, overwrite=overwrite, reason=reason)
        except discord.Forbidden:
            return await send_error(interaction, "لا أملك صلاحية تعديل القناة.")
        await interaction.response.send_message(f"🔓 تم فتح {interaction.channel.mention}.")
        await log_event(self.bot, interaction.guild, f"🔓 فتح {interaction.channel.mention} بواسطة {interaction.user}: {reason}")

    @app_commands.command(name="slowmode", description="تحديد مهلة بين رسائل الأعضاء")
    @app_commands.checks.has_permissions(manage_channels=True)
    async def slowmode(self, interaction: discord.Interaction, seconds: app_commands.Range[int, 0, 21600]) -> None:
        await interaction.channel.edit(slowmode_delay=seconds, reason=f"Slowmode set by {interaction.user}")
        await interaction.response.send_message(f"⏱️ تم ضبط Slowmode على **{seconds} ثانية**.")
        await log_event(self.bot, interaction.guild, f"⏱️ تغيير Slowmode إلى {seconds} ثانية في {interaction.channel.mention} بواسطة {interaction.user}")

    @app_commands.command(name="role", description="إضافة أو إزالة رتبة من عضو")
    @app_commands.choices(action=[
        app_commands.Choice(name="إضافة رتبة", value="add"),
        app_commands.Choice(name="إزالة رتبة", value="remove"),
    ])
    @app_commands.checks.has_permissions(manage_roles=True)
    async def role(
        self,
        interaction: discord.Interaction,
        action: app_commands.Choice[str],
        member: discord.Member,
        role: discord.Role,
        reason: str = "تعديل رتب",
    ) -> None:
        action_value = action.value
        if role.is_default() or role.managed or role >= interaction.guild.me.top_role:
            return await send_error(interaction, "لا يمكن للبوت إدارة هذه الرتبة بسبب ترتيبها أو كونها رتبة مُدارة.")
        if interaction.user.id != interaction.guild.owner_id and role >= interaction.user.top_role:
            return await send_error(interaction, "رتبة العضو أعلى من رتبتك أو مساوية لها.")
        ok, error = can_moderate(interaction, member)
        if not ok:
            return await send_error(interaction, error)
        try:
            if action_value == "add":
                await member.add_roles(role, reason=reason)
            else:
                await member.remove_roles(role, reason=reason)
        except discord.Forbidden:
            return await send_error(interaction, "لا أملك صلاحية إدارة هذه الرتبة.")
        verb = "إضافة" if action_value == "add" else "إزالة"
        await interaction.response.send_message(f"✅ تمت {verb} رتبة {role.mention} من {member.mention}.", ephemeral=True)
        await log_event(self.bot, interaction.guild, f"🏷️ {verb} رتبة {role.name} لـ {member} بواسطة {interaction.user}: {reason}")

    @app_commands.command(name="nick", description="تغيير لقب عضو")
    @app_commands.checks.has_permissions(manage_nicknames=True)
    async def nick(self, interaction: discord.Interaction, member: discord.Member, nickname: str | None = None) -> None:
        ok, error = can_moderate(interaction, member)
        if not ok:
            return await send_error(interaction, error)
        try:
            await member.edit(nick=nickname, reason=f"Nickname changed by {interaction.user}")
        except discord.Forbidden:
            return await send_error(interaction, "لا أستطيع تغيير لقب هذا العضو.")
        except discord.HTTPException:
            return await send_error(interaction, "تعذر تغيير اللقب؛ يجب أن يكون بين 1 و32 حرفاً.")
        await interaction.response.send_message(f"✅ تم تحديث لقب {member.mention}.", ephemeral=True)

    async def _case(self, guild_id: int, user_id: int, moderator_id: int, action: str, reason: str) -> None:
        await self.bot.db.execute(
            "INSERT INTO cases(guild_id,user_id,moderator_id,action,reason,created) VALUES(?,?,?,?,?,?)",
            (guild_id, user_id, moderator_id, action, reason, discord.utils.utcnow().timestamp()),
        )


async def setup(bot: commands.Bot) -> None:
    await bot.add_cog(Moderation(bot))
