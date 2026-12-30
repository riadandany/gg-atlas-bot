"""وضع الطوارئ مع معاينة وتأكيد واستعادة حذرة للصلاحيات."""
from __future__ import annotations

import asyncio
import logging

import discord
from discord import app_commands
from discord.ext import commands

from .common import DANGER, SUCCESS, log_event, make_embed, send_error

log = logging.getLogger("ameer.emergency")
PERMISSIONS = ("send_messages", "send_messages_in_threads", "create_public_threads", "create_private_threads", "create_instant_invite")


def admin(member) -> bool:
    perms = getattr(member, "guild_permissions", None)
    return bool(perms and perms.administrator)


def _target_type(target, everyone) -> str:
    if target is everyone or isinstance(target, discord.Role) or getattr(target, "type", None) is discord.Role or target.__class__.__name__ == "Role":
        return "role"
    return "member"


class EmergencyConfirm(discord.ui.View):
    def __init__(self, cog: "Emergency", interaction: discord.Interaction, reason: str, channels: list):
        super().__init__(timeout=120)
        self.cog, self.owner_id, self.guild = cog, interaction.user.id, interaction.guild
        self.reason, self.channels, self.channel_id = reason, channels, None

    @discord.ui.button(label="تأكيد التفعيل", style=discord.ButtonStyle.danger)
    async def confirm(self, interaction: discord.Interaction, button: discord.ui.Button):
        if interaction.user.id != self.owner_id or not admin(interaction.user):
            return await send_error(interaction, "هذا التأكيد متاح فقط لمن بدأ العملية وبصلاحية Administrator.")
        await interaction.response.defer(ephemeral=True, thinking=True)
        result = await self.cog.activate(self.guild, self.channels, self.channel_id, self.reason)
        self.stop()
        await interaction.followup.send(result, ephemeral=True)

    @discord.ui.button(label="إلغاء", style=discord.ButtonStyle.secondary)
    async def cancel(self, interaction: discord.Interaction, button: discord.ui.Button):
        if interaction.user.id != self.owner_id:
            return await send_error(interaction, "هذا التأكيد ليس لك.")
        self.stop()
        await interaction.response.edit_message(content="تم إلغاء التفعيل؛ لم تتغير الصلاحيات.", embed=None, view=None)


class Emergency(commands.Cog):
    emergency = app_commands.Group(name="emergency", description="وضع الطوارئ: قفل الكتابة والدعوات", guild_only=True,
                                  default_permissions=discord.Permissions(administrator=True))

    def __init__(self, bot: commands.Bot) -> None:
        self.bot = bot
        self._busy = asyncio.Lock()

    def _channels(self, guild, excluded_id: int | None) -> list:
        # Administrators can still issue /off after the channel is locked; never
        # leave the invoking channel writable for everyone during an emergency.
        return [ch for ch in guild.channels if hasattr(ch, "overwrites_for")]

    def _targets(self, channel, guild):
        targets = {guild.default_role}
        for target in getattr(channel, "overwrites", {}):
            targets.add(target)
        return list(targets)

    def _can_manage_channel(self, guild, channel) -> bool:
        me = guild.me
        if me is None:
            return False
        permissions = getattr(channel, "permissions_for", lambda _: None)(me)
        return bool(permissions and permissions.manage_channels)

    @emergency.command(name="on", description="معاينة ثم تفعيل وضع الطوارئ")
    @app_commands.describe(reason="سبب الطوارئ")
    async def on(self, interaction: discord.Interaction, reason: app_commands.Range[str, 1, 200] = "طوارئ") -> None:
        if not admin(interaction.user):
            return await send_error(interaction, "يتطلب هذا الأمر صلاحية Administrator.")
        if self._busy.locked():
            return await send_error(interaction, "عملية طوارئ قيد التنفيذ، انتظر لحظة.")
        if await self.bot.db.get(interaction.guild.id, "emergency_active"):
            return await send_error(interaction, "وضع الطوارئ مفعّل من قبل. استخدم `/emergency off` لإنهائه.")
        guild = interaction.guild
        channels = self._channels(guild, interaction.channel_id)
        denied = [ch for ch in channels if not self._can_manage_channel(guild, ch)]
        if denied:
            return await send_error(interaction, f"تعذر بدء التفعيل: البوت لا يملك Manage Channels في {len(denied)} قناة؛ لم تُجرَ أي تغييرات.")
        await interaction.response.send_message(
            embed=make_embed("معاينة وضع الطوارئ", f"سيتم تقييد الرسائل والمواضيع والدعوات في **كل القنوات ({len(channels)})**، على @everyone وكل دور/عضو له overwrite صريح.\n"
                "يتطلب ذلك Manage Channels فقط، ولا يتطلب Manage Roles. Administrator يتجاوز القيود. لن تُبطل الدعوات الحالية ولا يمكن تعليقها أو إعادة استخدام أكوادها لاحقاً؛ لا يغيّر هذا الأمر الدعوات القائمة.", DANGER),
            view=EmergencyConfirm(self, interaction, reason, channels), ephemeral=True)

    async def activate(self, guild, channels: list, excluded_id: int | None, reason: str) -> str:
        async with self._busy:
            if await self.bot.db.get(guild.id, "emergency_active"):
                return "وضع الطوارئ مفعّل بالفعل أو يحتاج إلى الاستعادة."
            channels = list(channels)
            if any(not self._can_manage_channel(guild, ch) for ch in channels):
                return "أُلغي التفعيل قبل التغيير: Manage Channels غير متاح في قناة واحدة أو أكثر."
            snapshot = {"channels": {}, "security": {}}
            await self.bot.db.set(guild.id, "emergency_snapshot", snapshot)
            # Mark active before the first Discord write so a crash cannot leave
            # a partially locked guild looking inactive with no restore action.
            await self.bot.db.set(guild.id, "emergency_active", True)
            failures = 0
            for ch in channels:
                for target in self._targets(ch, guild):
                    overwrite = ch.overwrites_for(target)
                    previous, assigned = {}, {}
                    for key in PERMISSIONS:
                        prior = getattr(overwrite, key, None)
                        if prior is not False:
                            previous[key], assigned[key] = prior, False
                            setattr(overwrite, key, False)
                    if not assigned:
                        continue
                    typ = _target_type(target, guild.default_role)
                    record = {"channel_id": ch.id, "target_type": typ, "target_id": int(target.id), "previous": previous, "set": assigned}
                    snapshot["channels"][f"{ch.id}:{typ}:{target.id}"] = record
                    # Persist intention before the request: HTTP timeouts can occur after application.
                    await self.bot.db.set(guild.id, "emergency_snapshot", snapshot)
                    try:
                        await ch.set_permissions(target, overwrite=overwrite, reason=f"طوارئ: {reason}"[:512])
                    except (discord.HTTPException, AttributeError):
                        failures += 1
                    await asyncio.sleep(0.05)
            for key in ("anti_raid", "anti_nuke"):
                previous = await self.bot.db.get(guild.id, key)
                snapshot["security"][key] = {"previous": previous, "set": True}
                await self.bot.db.set(guild.id, "emergency_snapshot", snapshot)
                await self.bot.db.set(guild.id, key, True)
            await self.bot.db.set(guild.id, "emergency_active", True)
        if failures == 0:
            await log_event(self.bot, guild, f"🚨 تم تفعيل وضع الطوارئ: {reason}")
            return "تم تفعيل وضع الطوارئ بالكامل. Administrator يتجاوز القيود؛ الدعوات القائمة لم تُلغَ."
        return f"تفعيل جزئي: تعذر تطبيق {failures} overwrite. بقي سجل الاستعادة محفوظاً؛ استخدم `/emergency off` لإعادة المحاولة. لم يُعلن نجاح كامل."

    def _resolve_target(self, guild, record):
        ident = int(record["target_id"])
        if record["target_type"] == "role":
            getter = getattr(guild, "get_role", None)
            return guild.default_role if ident == getattr(guild.default_role, "id", None) else (getter(ident) if getter else None)
        getter = getattr(guild, "get_member", None)
        member = getter(ident) if getter else None
        # discord.py supports typed Object targets when the member is not cached.
        return member or discord.Object(id=ident, type=discord.User)

    async def deactivate(self, guild, actor: str = "لوحة ATLAS") -> tuple[str, bool]:
        if not await self.bot.db.get(guild.id, "emergency_active"):
            return "وضع الطوارئ غير مفعّل.", True
        async with self._busy:
            snapshot = await self.bot.db.get(guild.id, "emergency_snapshot") or {}
            restored = failures = 0
            for record in snapshot.get("channels", {}).values():
                channel = guild.get_channel(int(record.get("channel_id", 0))) if record.get("channel_id") else None
                if channel is None:
                    continue
                target = self._resolve_target(guild, record)
                if target is None:
                    continue
                overwrite = channel.overwrites_for(target)
                touched = False
                for key, assigned in record.get("set", {}).items():
                    if getattr(overwrite, key, None) == assigned:
                        setattr(overwrite, key, record.get("previous", {}).get(key))
                        touched = True
                if not touched:
                    continue
                try:
                    await channel.set_permissions(target, overwrite=overwrite, reason="إنهاء الطوارئ")
                    restored += 1
                except (discord.HTTPException, AttributeError):
                    failures += 1
            for key, record in snapshot.get("security", {}).items():
                if await self.bot.db.get(guild.id, key) == record.get("set"):
                    await self.bot.db.set(guild.id, key, record.get("previous"))
            if failures:
                await self.bot.db.set(guild.id, "emergency_active", True)
            else:
                await self.bot.db.set(guild.id, "emergency_active", False)
                await self.bot.db.set(guild.id, "emergency_snapshot", None)
        if not failures:
            await log_event(self.bot, guild, f"✅ انتهى وضع الطوارئ بواسطة {actor}")
        text = f"استُعيدت {restored} overwrite؛ إخفاقات الاستعادة: {failures}."
        if failures:
            text += " بقي وضع الطوارئ وسجل الاستعادة محفوظين؛ أعد المحاولة لاحقاً."
        else:
            text += " انتهى وضع الطوارئ."
        return text, failures == 0

    @emergency.command(name="off", description="إنهاء الطوارئ واستعادة القيم التي غيّرها البوت فقط")
    async def off(self, interaction: discord.Interaction) -> None:
        if not admin(interaction.user):
            return await send_error(interaction, "يتطلب هذا الأمر صلاحية Administrator.")
        if self._busy.locked():
            return await send_error(interaction, "عملية طوارئ قيد التنفيذ، انتظر لحظة.")
        await interaction.response.defer(ephemeral=True, thinking=True)
        text, success = await self.deactivate(interaction.guild, str(interaction.user))
        await interaction.followup.send(embed=make_embed("نتيجة إنهاء الطوارئ", text, SUCCESS if success else DANGER), ephemeral=True)


async def setup(bot: commands.Bot) -> None:
    await bot.add_cog(Emergency(bot))
