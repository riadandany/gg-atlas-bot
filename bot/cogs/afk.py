from __future__ import annotations

import time

import discord
from discord import app_commands
from discord.ext import commands

from emojis import e
from .common import INFO, SUCCESS, humanize, make_embed

NOTICE_COOLDOWN = 60.0


class Afk(commands.Cog):
    def __init__(self, bot: commands.Bot) -> None:
        self.bot = bot
        self._afk: set[tuple[int, int]] = set()
        self._notified: dict[tuple[int, int], float] = {}

    async def cog_load(self) -> None:
        rows = await self.bot.db.fetchall("SELECT guild_id,user_id FROM afk")
        self._afk = {(row["guild_id"], row["user_id"]) for row in rows}

    @app_commands.command(name="afk", description="ضبط حالة الغياب؛ يُعلم البوت من يذكرك")
    @app_commands.guild_only()
    @app_commands.describe(reason="سبب الغياب")
    async def afk(self, interaction: discord.Interaction, reason: app_commands.Range[str, 1, 120] = "مشغول الآن") -> None:
        key = (interaction.guild.id, interaction.user.id)
        await self.bot.db.execute(
            "INSERT INTO afk(guild_id,user_id,reason,since) VALUES(?,?,?,?) "
            "ON CONFLICT(guild_id,user_id) DO UPDATE SET reason=excluded.reason, since=excluded.since",
            (*key, reason, time.time()),
        )
        self._afk.add(key)
        await interaction.response.send_message(
            embed=make_embed(
                f"{e('moon')} أنت الآن في وضع الغياب",
                f"**السبب:** {reason}\nسيُعلم البوت من يذكرك، وسيزول الوضع تلقائياً عند كتابتك.",
                INFO,
            ),
            ephemeral=True,
        )

    @commands.Cog.listener()
    async def on_message(self, message: discord.Message) -> None:
        if not message.guild or message.author.bot or not isinstance(message.author, discord.Member):
            return
        guild_id = message.guild.id
        author_key = (guild_id, message.author.id)
        if author_key in self._afk:
            await self._return_from_afk(message, author_key)
        targets = [
            member for member in message.mentions
            if member.id != message.author.id and (guild_id, member.id) in self._afk
        ]
        if targets:
            await self._notify(message, targets)

    async def _return_from_afk(self, message: discord.Message, key: tuple[int, int]) -> None:
        row = await self.bot.db.fetchone("SELECT since FROM afk WHERE guild_id=? AND user_id=?", key)
        await self.bot.db.execute("DELETE FROM afk WHERE guild_id=? AND user_id=?", key)
        self._afk.discard(key)
        if row is None:
            return
        embed = make_embed(
            f"{e('circle_check')} عدت من الغياب",
            f"مرحباً {message.author.mention}! كنت غائباً منذ **{humanize(time.time() - row['since'])}**.",
            SUCCESS,
        )
        try:
            await message.channel.send(embed=embed, delete_after=15, allowed_mentions=discord.AllowedMentions.none())
        except (discord.Forbidden, discord.HTTPException):
            pass

    async def _notify(self, message: discord.Message, targets: list[discord.Member]) -> None:
        now = time.monotonic()
        if len(self._notified) > 5000:
            self._notified.clear()
        lines: list[str] = []
        for member in targets[:5]:
            key = (message.guild.id, member.id)
            if now - self._notified.get(key, -NOTICE_COOLDOWN) < NOTICE_COOLDOWN:
                continue
            self._notified[key] = now
            row = await self.bot.db.fetchone("SELECT reason,since FROM afk WHERE guild_id=? AND user_id=?", key)
            if row is None:
                continue
            lines.append(f"**{member.display_name}** في وضع الغياب: {row['reason']} • منذ {humanize(time.time() - row['since'])}")
        if not lines:
            return
        try:
            await message.channel.send(
                embed=make_embed(f"{e('moon')} تنبيه غياب", "\n".join(lines), INFO),
                delete_after=20,
                allowed_mentions=discord.AllowedMentions.none(),
            )
        except (discord.Forbidden, discord.HTTPException):
            pass


async def setup(bot: commands.Bot) -> None:
    await bot.add_cog(Afk(bot))
