"""أعياد الميلاد: كل عضو يسجل يومه وشهره، والبوت يهنّئه ويعطيه رتبة يوم عيده."""
from __future__ import annotations

import asyncio
import logging
from datetime import time

import discord
from discord import app_commands
from discord.ext import commands, tasks

from streak_rules import STREAK_TZ, today
from time_rules import valid_birthday
from .common import SUCCESS, WARNING, make_embed, send_error

log = logging.getLogger("ameer.birthdays")
CHECK_AT = time(hour=0, minute=0, second=20, tzinfo=STREAK_TZ)
NO_MENTIONS = discord.AllowedMentions(everyone=False, roles=False, users=True)


class Birthdays(commands.Cog):
    birthday = app_commands.Group(name="birthday", description="أعياد الميلاد", guild_only=True)

    def __init__(self, bot: commands.Bot) -> None:
        self.bot = bot

    async def cog_load(self) -> None:
        self.daily_check.start()

    async def cog_unload(self) -> None:
        self.daily_check.cancel()

    @birthday.command(name="set", description="سجّل يوم ميلادك")
    @app_commands.describe(day="اليوم (1-31)", month="الشهر (1-12)")
    async def set_birthday(
        self,
        interaction: discord.Interaction,
        day: app_commands.Range[int, 1, 31],
        month: app_commands.Range[int, 1, 12],
    ) -> None:
        if not valid_birthday(day, month):
            return await send_error(interaction, "هذا التاريخ ما هو موجود.")
        await self.bot.db.execute(
            "INSERT INTO birthdays(guild_id,user_id,day,month) VALUES(?,?,?,?) "
            "ON CONFLICT(guild_id,user_id) DO UPDATE SET day=excluded.day, month=excluded.month",
            (interaction.guild.id, interaction.user.id, day, month),
        )
        await interaction.response.send_message(
            embed=make_embed("🎂 تم التسجيل", f"يومك: **{day:02d}/{month:02d}**. راح نهنّيك في يومك!", SUCCESS),
            ephemeral=True,
        )

    @birthday.command(name="remove", description="احذف يوم ميلادك من السيرفر")
    async def remove_birthday(self, interaction: discord.Interaction) -> None:
        await self.bot.db.execute(
            "DELETE FROM birthdays WHERE guild_id=? AND user_id=?", (interaction.guild.id, interaction.user.id)
        )
        await interaction.response.send_message("تم حذف يوم ميلادك.", ephemeral=True)

    @birthday.command(name="setup", description="تحديد روم التهنئة ورتبة يوم العيد (اتركهما فارغين للإيقاف)")
    @app_commands.describe(channel="روم التهنئة", role="رتبة يوم العيد")
    @app_commands.checks.has_permissions(manage_guild=True)
    async def setup_birthdays(
        self,
        interaction: discord.Interaction,
        channel: discord.TextChannel | None = None,
        role: discord.Role | None = None,
    ) -> None:
        await self.bot.db.set(interaction.guild.id, "birthday_channel", channel.id if channel else None)
        await self.bot.db.set(interaction.guild.id, "birthday_role", role.id if role else None)
        await interaction.response.send_message(
            embed=make_embed(
                "🎉 إعداد الأعياد",
                f"**الروم:** {channel.mention if channel else 'بدون'}\n**الرتبة:** {role.mention if role else 'بدون'}",
                SUCCESS,
            ),
            ephemeral=True,
        )

    @tasks.loop(time=CHECK_AT)
    async def daily_check(self) -> None:
        now = today()
        for guild in list(self.bot.guilds):
            try:
                await self._process_guild(guild, now)
            except Exception:
                log.exception("Birthday check failed for guild %s", guild.id)

    async def _process_guild(self, guild: discord.Guild, now) -> None:
        channel_id = await self.bot.db.get(guild.id, "birthday_channel")
        role_id = await self.bot.db.get(guild.id, "birthday_role")
        rows = await self.bot.db.fetchall(
            "SELECT user_id FROM birthdays WHERE guild_id=? AND day=? AND month=?",
            (guild.id, now.day, now.month),
        )
        todays = {row["user_id"] for row in rows if guild.get_member(row["user_id"])}

        role = guild.get_role(int(role_id)) if role_id else None
        if role is not None and role < guild.me.top_role:
            for member in list(role.members):
                if member.id not in todays:
                    try:
                        await member.remove_roles(role, reason="انتهى يوم الميلاد")
                    except discord.HTTPException:
                        pass
            for user_id in todays:
                member = guild.get_member(user_id)
                try:
                    await member.add_roles(role, reason="يوم ميلاد")
                except discord.HTTPException:
                    pass

        channel = guild.get_channel(int(channel_id)) if channel_id else None
        if todays and isinstance(channel, discord.TextChannel):
            mentions = " ".join(f"<@{uid}>" for uid in todays)
            await channel.send(
                f"🎂 كل سنة وإنتو طيبين! اليوم عيد ميلاد: {mentions}\nالله يعطيكم العمر والصحة 🎉",
                allowed_mentions=NO_MENTIONS,
            )
        await asyncio.sleep(0.2)

    @daily_check.before_loop
    async def before_check(self) -> None:
        await self.bot.wait_until_ready()


async def setup(bot: commands.Bot) -> None:
    await bot.add_cog(Birthdays(bot))
