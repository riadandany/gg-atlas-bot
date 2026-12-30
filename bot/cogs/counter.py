"""عداد الأعضاء: روم صوتي يتحدث اسمه بعدد الأعضاء كل 15 دقيقة."""
from __future__ import annotations

import logging

import discord
from discord import app_commands
from discord.ext import commands, tasks

from .common import SUCCESS, make_embed, send_error

log = logging.getLogger("ameer.counter")


class MemberCounter(commands.Cog):
    counter = app_commands.Group(
        name="counter",
        description="عداد الأعضاء في اسم روم صوتي",
        guild_only=True,
        default_permissions=discord.Permissions(manage_guild=True),
    )

    def __init__(self, bot: commands.Bot) -> None:
        self.bot = bot

    async def cog_load(self) -> None:
        self.refresh.start()

    async def cog_unload(self) -> None:
        self.refresh.cancel()

    @counter.command(name="setup", description="تحديد الروم الصوتي اللي يعرض عدد الأعضاء")
    @app_commands.describe(channel="الروم الصوتي")
    async def setup_counter(self, interaction: discord.Interaction, channel: discord.VoiceChannel) -> None:
        await interaction.response.defer(ephemeral=True, thinking=True)
        await self.bot.db.set(interaction.guild.id, "member_counter_channel", channel.id)
        updated = await self._update(interaction.guild)
        await interaction.followup.send(
            embed=make_embed(
                "👥 تم ضبط العداد" if updated else "⚠️ تم حفظ الإعداد دون تحديث الاسم",
                f"الروم: {channel.mention}\n{'يتحدث كل 15 دقيقة.' if updated else 'تحقق من صلاحية Manage Channels للبوت ثم أعد المحاولة.'}",
                SUCCESS if updated else 0xF5C542,
            ),
            ephemeral=True,
        )

    @counter.command(name="off", description="إيقاف عداد الأعضاء")
    async def off_counter(self, interaction: discord.Interaction) -> None:
        await self.bot.db.set(interaction.guild.id, "member_counter_channel", None)
        await interaction.response.send_message("تم إيقاف العداد.", ephemeral=True)

    async def _update(self, guild: discord.Guild) -> bool:
        channel_id = await self.bot.db.get(guild.id, "member_counter_channel")
        channel = guild.get_channel(int(channel_id)) if channel_id else None
        if not isinstance(channel, discord.VoiceChannel):
            return False
        count = guild.member_count or len(guild.members)
        name = f"👥 الأعضاء: {count:,}"
        if channel.name == name:
            return True
        try:
            await channel.edit(name=name, reason="تحديث عداد الأعضاء")
            return True
        except discord.HTTPException:
            log.warning("Could not rename counter channel in guild %s", guild.id)
            return False

    @tasks.loop(minutes=15)
    async def refresh(self) -> None:
        for guild in list(self.bot.guilds):
            try:
                await self._update(guild)
            except Exception:
                log.exception("Could not refresh member counter in guild %s", guild.id)

    @refresh.before_loop
    async def before_refresh(self) -> None:
        await self.bot.wait_until_ready()


async def setup(bot: commands.Bot) -> None:
    await bot.add_cog(MemberCounter(bot))
