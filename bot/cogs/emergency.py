"""وضع الطوارئ: قفل كل الرومات النصية ورفع الحماية بأمر واحد، والرجوع لحالتها السابقة بأمر ثاني."""
from __future__ import annotations

import asyncio
import logging

import discord
from discord import app_commands
from discord.ext import commands

from .common import DANGER, SUCCESS, log_event, make_embed, send_error

log = logging.getLogger("ameer.emergency")


class Emergency(commands.Cog):
    emergency = app_commands.Group(
        name="emergency",
        description="وضع الطوارئ: قفل السيرفر بأمر واحد",
        guild_only=True,
        default_permissions=discord.Permissions(administrator=True),
    )

    def __init__(self, bot: commands.Bot) -> None:
        self.bot = bot
        self._busy = asyncio.Lock()

    @emergency.command(name="on", description="تفعيل وضع الطوارئ: قفل كل الرومات ورفع الحماية")
    @app_commands.describe(reason="سبب الطوارئ")
    async def on(self, interaction: discord.Interaction, reason: app_commands.Range[str, 1, 200] = "طوارئ") -> None:
        if self._busy.locked():
            return await send_error(interaction, "عملية طوارئ قيد التنفيذ، انتظر لحظة.")
        if await self.bot.db.get(interaction.guild.id, "emergency_active"):
            return await send_error(interaction, "وضع الطوارئ مفعّل من قبل. استخدم `/emergency off` لإنهائه.")

        await interaction.response.defer(ephemeral=True, thinking=True)
        guild = interaction.guild
        async with self._busy:
            snapshot: dict[str, bool | None] = {}
            locked = 0
            for channel in guild.text_channels:
                ow = channel.overwrites_for(guild.default_role)
                snapshot[str(channel.id)] = ow.send_messages
                try:
                    await channel.set_permissions(
                        guild.default_role, send_messages=False, reason=f"طوارئ: {reason}"[:512]
                    )
                    locked += 1
                except discord.HTTPException:
                    continue
                await asyncio.sleep(0.3)

            await self.bot.db.set(guild.id, "emergency_snapshot", snapshot)
            await self.bot.db.set(guild.id, "emergency_prev_security", {
                "anti_raid": await self.bot.db.get(guild.id, "anti_raid"),
                "anti_nuke": await self.bot.db.get(guild.id, "anti_nuke"),
            })
            await self.bot.db.set(guild.id, "anti_raid", True)
            await self.bot.db.set(guild.id, "anti_nuke", True)
            await self.bot.db.set(guild.id, "emergency_active", True)

        await log_event(self.bot, guild, f"🚨 تم تفعيل وضع الطوارئ بواسطة {interaction.user}: {reason}")
        await interaction.followup.send(
            embed=make_embed(
                "🚨 وضع الطوارئ مفعّل",
                f"**رومات مقفلة:** {locked}\n**الحماية:** Anti-Raid و Anti-Nuke مفعّلة\n\n"
                "الأدمن والرتب اللي عندها صلاحية كتابة تقدر تكمل. لإنهائه: `/emergency off`.",
                DANGER,
            ),
            ephemeral=True,
        )

    @emergency.command(name="off", description="إنهاء وضع الطوارئ واسترجاع الإعدادات السابقة")
    async def off(self, interaction: discord.Interaction) -> None:
        if self._busy.locked():
            return await send_error(interaction, "عملية طوارئ قيد التنفيذ، انتظر لحظة.")
        if not await self.bot.db.get(interaction.guild.id, "emergency_active"):
            return await send_error(interaction, "وضع الطوارئ غير مفعّل.")

        await interaction.response.defer(ephemeral=True, thinking=True)
        guild = interaction.guild
        async with self._busy:
            snapshot = await self.bot.db.get(guild.id, "emergency_snapshot") or {}
            restored = 0
            for channel_id, previous in snapshot.items():
                channel = guild.get_channel(int(channel_id))
                if channel is None:
                    continue
                try:
                    await channel.set_permissions(guild.default_role, send_messages=previous, reason="إنهاء الطوارئ")
                    restored += 1
                except discord.HTTPException:
                    continue
                await asyncio.sleep(0.3)

            prev = await self.bot.db.get(guild.id, "emergency_prev_security") or {}
            await self.bot.db.set(guild.id, "anti_raid", prev.get("anti_raid", False))
            await self.bot.db.set(guild.id, "anti_nuke", prev.get("anti_nuke", False))
            await self.bot.db.set(guild.id, "emergency_active", False)
            await self.bot.db.set(guild.id, "emergency_snapshot", None)

        await log_event(self.bot, guild, f"✅ انتهى وضع الطوارئ بواسطة {interaction.user}")
        await interaction.followup.send(
            embed=make_embed("✅ انتهى وضع الطوارئ", f"تم استرجاع {restored} روم لحالتها السابقة.", SUCCESS),
            ephemeral=True,
        )


async def setup(bot: commands.Bot) -> None:
    await bot.add_cog(Emergency(bot))
