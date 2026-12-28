"""Guild-scoped periodic azkar. No database migration is required."""
from __future__ import annotations

import logging
import time

import discord
from discord.ext import commands, tasks

from azkar_rules import azkar_at, interval_minutes

log = logging.getLogger("ameer.azkar")


class Azkar(commands.Cog):
    def __init__(self, bot: commands.Bot) -> None:
        self.bot = bot

    async def cog_load(self) -> None:
        self.send_azkar.start()

    async def cog_unload(self) -> None:
        self.send_azkar.cancel()

    @tasks.loop(seconds=60)
    async def send_azkar(self) -> None:
        now = time.time()
        for guild in self.bot.guilds:
            try:
                await self.send_for_guild(guild, now)
            except Exception:
                log.exception("Could not send scheduled azkar in guild %s", guild.id)

    async def send_for_guild(self, guild: discord.Guild, now: float | None = None) -> bool:
        settings = await self.bot.db.settings(guild.id)
        if not settings.get("azkar_enabled"):
            return False
        try:
            channel_id = int(settings.get("azkar_channel") or 0)
        except (TypeError, ValueError):
            return False
        channel = guild.get_channel(channel_id)
        if not isinstance(channel, discord.TextChannel):
            return False

        current = time.time() if now is None else now
        raw_last = settings.get("azkar_last_sent")
        try:
            last = float(raw_last)
        except (TypeError, ValueError):
            # Start the first interval on enable/first observation; don't post immediately.
            await self.bot.db.set(guild.id, "azkar_last_sent", current)
            return False
        interval = interval_minutes(settings.get("azkar_minutes")) * 60
        if current - last < interval:
            return False

        index = int(settings.get("azkar_index") or 0)
        text = f"📿 تذكير بالذكر\n{azkar_at(index)}"
        await channel.send(text, allowed_mentions=discord.AllowedMentions.none())
        await self.bot.db.set(guild.id, "azkar_last_sent", current)
        await self.bot.db.set(guild.id, "azkar_index", (index + 1) % 1000000)
        return True

    @send_azkar.before_loop
    async def before_send_azkar(self) -> None:
        await self.bot.wait_until_ready()


async def setup(bot: commands.Bot) -> None:
    await bot.add_cog(Azkar(bot))
