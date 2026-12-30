from __future__ import annotations

import secrets

import discord
from discord import app_commands
from discord.ext import commands

from .common import SUCCESS, WARNING, assignable_role, make_embed, log_event, send_error


def managed_channels(guild: discord.Guild, excluded_ids: set[int] | None = None) -> list[discord.abc.GuildChannel]:
    """Use categories plus channels with independent (unsynced) overwrites."""
    excluded_ids = excluded_ids or set()
    result = []
    for channel in guild.channels:
        if channel.id in excluded_ids or getattr(channel, "category_id", None) in excluded_ids:
            continue
        if isinstance(channel, discord.CategoryChannel):
            result.append(channel)
            continue
        if getattr(channel, "category", None) is None or not getattr(channel, "permissions_synced", False):
            result.append(channel)
    return result


async def snapshot_and_set(bot, guild: discord.Guild, channel, target, subject_type: str, view_value: bool) -> None:
    row = await bot.db.fetchone(
        "SELECT 1 FROM verification_snapshots WHERE guild_id=? AND channel_id=? AND subject_type=? AND subject_id=?",
        (guild.id, channel.id, subject_type, target.id),
    )
    if row is None:
        had = target in channel.overwrites
        old = channel.overwrites_for(target)
        allow, deny = old.pair()
        await bot.db.execute(
            "INSERT OR IGNORE INTO verification_snapshots(guild_id,channel_id,subject_type,subject_id,had_overwrite,allow_bits,deny_bits) VALUES(?,?,?,?,?,?,?)",
            (guild.id, channel.id, subject_type, target.id, int(had), allow.value, deny.value),
        )
    overwrite = channel.overwrites_for(target)
    overwrite.view_channel = view_value
    await channel.set_permissions(target, overwrite=overwrite, reason="ATLAS verification lockdown")


async def restore_subject(bot, guild: discord.Guild, subject_type: str, subject_id: int) -> int:
    rows = await bot.db.fetchall(
        "SELECT * FROM verification_snapshots WHERE guild_id=? AND subject_type=? AND subject_id=?",
        (guild.id, subject_type, subject_id),
    )
    restored = 0
    for row in rows:
        channel = guild.get_channel(int(row["channel_id"]))
        if channel is None:
            await bot.db.execute(
                "DELETE FROM verification_snapshots WHERE guild_id=? AND channel_id=? AND subject_type=? AND subject_id=?",
                (guild.id, row["channel_id"], subject_type, subject_id),
            )
            continue
        if subject_type == "role":
            target = guild.get_role(subject_id)
            if target is None:
                continue
        else:
            target = guild.get_member(subject_id)
            if target is None:
                try:
                    target = await guild.fetch_member(subject_id)
                except (discord.NotFound, discord.Forbidden, discord.HTTPException):
                    # Keep the snapshot: if this member rejoins, the saved overwrite can still be restored.
                    continue
        try:
            if row["had_overwrite"]:
                allow = discord.Permissions(int(row["allow_bits"]))
                deny = discord.Permissions(int(row["deny_bits"]))
                overwrite = discord.PermissionOverwrite.from_pair(allow, deny)
                await channel.set_permissions(target, overwrite=overwrite, reason="Restore pre-verification permissions")
            else:
                await channel.set_permissions(target, overwrite=None, reason="Restore pre-verification permissions")
            restored += 1
            await bot.db.execute(
                "DELETE FROM verification_snapshots WHERE guild_id=? AND channel_id=? AND subject_type=? AND subject_id=?",
                (guild.id, row["channel_id"], subject_type, subject_id),
            )
        except (discord.Forbidden, discord.HTTPException):
            continue
    return restored


async def lock_member(bot, member: discord.Member) -> int:
    role_id = await bot.db.get(member.guild.id, "verified_role_id")
    verified_role = member.guild.get_role(int(role_id)) if role_id else None
    if verified_role and verified_role in member.roles:
        return 0
    changed = 0
    panel_id = await bot.db.get(member.guild.id, "verification_panel_channel")
    panel_channel = member.guild.get_channel(int(panel_id)) if panel_id else None
    excluded = {int(panel_id)} if panel_id else set()
    if panel_channel and getattr(panel_channel, "category_id", None):
        excluded.add(int(panel_channel.category_id))
    for channel in managed_channels(member.guild, excluded):
        try:
            await snapshot_and_set(bot, member.guild, channel, member, "member", False)
            changed += 1
        except (discord.Forbidden, discord.HTTPException):
            continue
    return changed


async def apply_lockdown(bot, guild: discord.Guild) -> tuple[int, int, int]:
    role_id = await bot.db.get(guild.id, "verified_role_id")
    role = guild.get_role(int(role_id)) if role_id else None
    if role is None or not assignable_role(guild, role):
        raise ValueError("رتبة التحقق غير صالحة أو خطرة؛ اختر رتبة عادية أدنى من رتبة البوت عبر /verifysetup.")
    await bot.db.set(guild.id, "verification_enabled", True)
    panel_id = await bot.db.get(guild.id, "verification_panel_channel")
    panel_channel = guild.get_channel(int(panel_id)) if panel_id else None
    excluded = {int(panel_id)} if panel_id else set()
    if panel_channel and getattr(panel_channel, "category_id", None):
        excluded.add(int(panel_channel.category_id))
    channels = managed_channels(guild, excluded)
    failures = 0
    for channel in channels:
        try:
            await snapshot_and_set(bot, guild, channel, role, "role", True)
        except (discord.Forbidden, discord.HTTPException):
            failures += 1
    members = [m for m in guild.members if not m.bot and role not in m.roles]
    for member in members:
        for channel in channels:
            try:
                await snapshot_and_set(bot, guild, channel, member, "member", False)
            except (discord.Forbidden, discord.HTTPException):
                failures += 1
    return len(channels), len(members), failures


async def restore_lockdown(bot, guild: discord.Guild) -> int:
    rows = await bot.db.fetchall(
        "SELECT DISTINCT subject_type,subject_id FROM verification_snapshots WHERE guild_id=?",
        (guild.id,),
    )
    restored = 0
    for row in rows:
        restored += await restore_subject(bot, guild, row["subject_type"], int(row["subject_id"]))
    await bot.db.set(guild.id, "verification_enabled", False)
    return restored


class VerificationControlView(discord.ui.View):
    def __init__(self, bot: commands.Bot):
        super().__init__(timeout=None)
        self.bot = bot

    async def _authorized(self, interaction: discord.Interaction) -> bool:
        if not isinstance(interaction.user, discord.Member) or not interaction.user.guild_permissions.administrator:
            await interaction.response.send_message("هذه الأزرار مخصصة لمدير السيرفر.", ephemeral=True)
            return False
        return True

    @discord.ui.button(label="تفعيل قفل التحقق", style=discord.ButtonStyle.danger, emoji="🔒", custom_id="ameer:verify:lock")
    async def lock(self, interaction: discord.Interaction, button: discord.ui.Button) -> None:
        if not await self._authorized(interaction):
            return
        if interaction.guild is None:
            return await interaction.response.send_message("هذا الزر يعمل داخل السيرفر فقط.", ephemeral=True)
        await interaction.response.defer(ephemeral=True, thinking=True)
        try:
            channels, members, failures = await apply_lockdown(self.bot, interaction.guild)
        except ValueError as exc:
            return await interaction.followup.send(str(exc), ephemeral=True)
        await interaction.followup.send(f"تم تفعيل القفل. القنوات: {channels}، الأعضاء غير المتحققين: {members}، الإخفاقات: {failures}.", ephemeral=True)

    @discord.ui.button(label="إيقاف قفل التحقق", style=discord.ButtonStyle.success, emoji="🔓", custom_id="ameer:verify:unlock")
    async def unlock(self, interaction: discord.Interaction, button: discord.ui.Button) -> None:
        if not await self._authorized(interaction):
            return
        if interaction.guild is None:
            return await interaction.response.send_message("هذا الزر يعمل داخل السيرفر فقط.", ephemeral=True)
        await interaction.response.defer(ephemeral=True, thinking=True)
        restored = await restore_lockdown(self.bot, interaction.guild)
        await interaction.followup.send(f"تم إيقاف القفل واسترجاع {restored} إعداد صلاحيات محفوظاً.", ephemeral=True)


class VerifyModal(discord.ui.Modal, title="التحقق من العضوية"):
    def __init__(self, bot: commands.Bot, code: str, question: str):
        super().__init__(timeout=180)
        self.bot = bot
        self.code = code
        self.answer = discord.ui.TextInput(label=question[:45], min_length=1, max_length=2, placeholder="اكتب الناتج هنا")
        self.add_item(self.answer)

    async def on_submit(self, interaction: discord.Interaction) -> None:
        if self.answer.value.strip() != self.code:
            return await interaction.response.send_message("رمز التحقق غير صحيح. اضغط زر التحقق وحاول مجدداً.", ephemeral=True)
        if not isinstance(interaction.user, discord.Member) or interaction.guild is None:
            return await interaction.response.send_message("هذا التحقق يعمل داخل السيرفر فقط.", ephemeral=True)
        role_id = await self.bot.db.get(interaction.guild.id, "verified_role_id")
        role = interaction.guild.get_role(int(role_id)) if role_id else None
        if role is None or not assignable_role(interaction.guild, role):
            return await interaction.response.send_message("رتبة التحقق غير صالحة؛ راجع /verifysetup مع رتبة آمنة.", ephemeral=True)
        if role not in interaction.user.roles:
            try:
                await interaction.user.add_roles(role, reason="ATLAS verification completed")
            except discord.Forbidden:
                return await interaction.response.send_message("لا أستطيع منح رتبة التحقق. ارفع رتبة البوت فوق رتبة التحقق.", ephemeral=True)
        await restore_subject(self.bot, interaction.guild, "member", interaction.user.id)
        await interaction.response.send_message(f"{SUCCESS} تم التحقق بنجاح! أصبحت رتبة {role.mention} مفعّلة لك.", ephemeral=True)
        await log_event(self.bot, interaction.guild, f"🛡️ اجتاز {interaction.user.mention} التحقق.")


class VerifyPanelView(discord.ui.View):
    def __init__(self, bot: commands.Bot):
        super().__init__(timeout=None)
        self.bot = bot

    @discord.ui.button(label="تحقق الآن", style=discord.ButtonStyle.success, emoji="🛡️", custom_id="ameer:verify:begin")
    async def verify(self, interaction: discord.Interaction, button: discord.ui.Button) -> None:
        if interaction.guild is None:
            return await interaction.response.send_message("هذا الزر يعمل داخل السيرفر فقط.", ephemeral=True)
        if not await self.bot.db.get(interaction.guild.id, "verification_enabled"):
            return await interaction.response.send_message("نظام التحقق غير مفعّل حالياً.", ephemeral=True)
        role_id = await self.bot.db.get(interaction.guild.id, "verified_role_id")
        role = interaction.guild.get_role(int(role_id)) if role_id else None
        if role is None or not assignable_role(interaction.guild, role):
            return await interaction.response.send_message("رتبة التحقق غير صالحة؛ راجع /verifysetup مع رتبة آمنة.", ephemeral=True)
        if role and isinstance(interaction.user, discord.Member) and role in interaction.user.roles:
            return await interaction.response.send_message("أنت متحقق بالفعل.", ephemeral=True)
        left = secrets.randbelow(9) + 2
        right = secrets.randbelow(9) + 2
        code = str(left + right)
        await interaction.response.send_modal(VerifyModal(self.bot, code, f"كم ناتج {left} + {right}؟"))


class Verification(commands.Cog):
    def __init__(self, bot: commands.Bot):
        self.bot = bot

    @app_commands.command(name="verifysetup", description="تحديد رتبة العضو الذي اجتاز التحقق")
    @app_commands.checks.has_permissions(manage_guild=True)
    async def verifysetup(self, interaction: discord.Interaction, verified_role: discord.Role) -> None:
        if not assignable_role(interaction.guild, verified_role):
            return await send_error(interaction, "اختر رتبة عادية بلا صلاحية Administrator وأدنى من رتبة البوت.")
        if await self.bot.db.get(interaction.guild.id, "verification_enabled"):
            return await send_error(interaction, "أوقف قفل التحقق أولاً قبل تغيير رتبة التحقق.")
        await self.bot.db.set(interaction.guild.id, "verified_role_id", verified_role.id)
        await interaction.response.send_message(
            f"تم ضبط رتبة التحقق: {verified_role.mention}. تأكد أن رتبة البوت أعلى منها، وأن الرتبة المحددة تملك View Channel في القنوات المطلوبة.",
            ephemeral=True,
        )

    @app_commands.command(name="verifypanel", description="نشر لوحة التحقق في قناة محددة")
    @app_commands.checks.has_permissions(manage_guild=True)
    async def verifypanel(self, interaction: discord.Interaction, channel: discord.TextChannel) -> None:
        role_id = await self.bot.db.get(interaction.guild.id, "verified_role_id")
        if not role_id or not interaction.guild.get_role(int(role_id)):
            return await send_error(interaction, "استخدم /verifysetup لتحديد رتبة التحقق أولاً.")
        if await self.bot.db.get(interaction.guild.id, "verification_enabled"):
            return await send_error(interaction, "انشر لوحة التحقق قبل تفعيل القفل، أو أوقف القفل مؤقتاً أولاً.")
        embed = make_embed("🛡️ بوابة التحقق", "اضغط **تحقق الآن** وأجب عن مسألة التحقق البسيطة. بعد النجاح ستظهر لك القنوات المسموح بها لرتبة التحقق.", SUCCESS)
        await interaction.response.defer(ephemeral=True, thinking=True)
        try:
            await channel.send(embed=embed, view=VerifyPanelView(self.bot))
        except discord.HTTPException:
            return await interaction.followup.send("تعذر نشر لوحة التحقق. تحقق من صلاحيات إرسال الرسائل والتضمينات في القناة.", ephemeral=True)
        await self.bot.db.set(interaction.guild.id, "verification_panel_channel", channel.id)
        await interaction.followup.send(f"تم نشر لوحة التحقق في {channel.mention}.", ephemeral=True)

    @app_commands.command(name="verifylockdown", description="تفعيل أو إيقاف قفل القنوات لحين التحقق")
    @app_commands.checks.has_permissions(administrator=True)
    async def verifylockdown(self, interaction: discord.Interaction, enabled: bool) -> None:
        guild = interaction.guild
        if guild is None:
            return await send_error(interaction, "هذا الأمر يعمل داخل السيرفر فقط.")
        if enabled and not await self.bot.db.get(guild.id, "verified_role_id"):
            return await send_error(interaction, "حدد رتبة التحقق أولاً باستخدام /verifysetup.")
        await interaction.response.defer(ephemeral=True, thinking=True)
        if enabled:
            try:
                channels, members, failures = await apply_lockdown(self.bot, guild)
            except ValueError as exc:
                return await interaction.followup.send(str(exc), ephemeral=True)
            await interaction.followup.send(
                f"تم تفعيل وضع التحقق. القنوات: {channels}، الأعضاء غير المتحققين: {members}، تعذّر تنفيذ بعض التعديلات: {failures}. لم يتم تغيير رتب الأعضاء أو صلاحيات الرتب الأخرى.",
                ephemeral=True,
            )
            await log_event(self.bot, guild, f"🔐 تم تفعيل قفل التحقق بواسطة {interaction.user.mention}.")
        else:
            restored = await restore_lockdown(self.bot, guild)
            await interaction.followup.send(f"تم إيقاف وضع التحقق واسترجاع {restored} إعداد صلاحيات محفوظاً.", ephemeral=True)
            await log_event(self.bot, guild, f"🔓 تم إيقاف قفل التحقق بواسطة {interaction.user.mention}.")

    @app_commands.command(name="verifyadminpanel", description="نشر أزرار الإدارة لتفعيل أو إيقاف قفل التحقق")
    @app_commands.checks.has_permissions(administrator=True)
    async def verifyadminpanel(self, interaction: discord.Interaction, channel: discord.TextChannel) -> None:
        embed = make_embed("⚙️ إدارة التحقق", "استخدم الأزرار التالية لتفعيل قفل القنوات أو إيقافه. التفعيل يطبق على القنوات التي يستطيع البوت إدارتها.", WARNING)
        await interaction.response.defer(ephemeral=True, thinking=True)
        try:
            await channel.send(embed=embed, view=VerificationControlView(self.bot))
        except discord.HTTPException:
            return await interaction.followup.send("تعذر نشر لوحة إدارة التحقق. تحقق من صلاحيات البوت في القناة.", ephemeral=True)
        await interaction.followup.send(f"تم نشر لوحة إدارة التحقق في {channel.mention}.", ephemeral=True)

    @commands.Cog.listener()
    async def on_member_join(self, member: discord.Member) -> None:
        if member.bot or not await self.bot.db.get(member.guild.id, "verification_enabled"):
            return
        await lock_member(self.bot, member)


async def setup(bot: commands.Bot) -> None:
    await bot.add_cog(Verification(bot))
    bot.add_view(VerifyPanelView(bot))
    bot.add_view(VerificationControlView(bot))
