"""Links the bot to the website: sends channels/roles/settings, applies changes saved in the dashboard."""
from __future__ import annotations

import logging
import os

import aiohttp
import discord
from discord.ext import commands, tasks

log = logging.getLogger("ameer.site_sync")
CHANNEL_KEYS = ("welcome_channel", "goodbye_channel", "log_channel", "suggest_channel", "level_up_channel", "starboard_channel")
TEXT_KEYS = ("welcome_text", "goodbye_text")
KEYS = (*CHANNEL_KEYS, *TEXT_KEYS, "autorole_id", "welcome_image", "starboard_threshold")


class SiteSync(commands.Cog):
    def __init__(self, bot: commands.Bot) -> None:
        self.bot = bot
        self.url = os.getenv("ATLAS_SITE_URL", "").strip().rstrip("/")
        self.secret = os.getenv("ATLAS_SYNC_SECRET", "").strip()
        self.applied: dict[str, int] = {}
        self.session: aiohttp.ClientSession | None = None

    async def cog_load(self) -> None:
        if len(self.secret) < 32 or not self.url.startswith(("https://", "http://127.0.0.1", "http://localhost")):
            log.info("Website link is off (set ATLAS_SITE_URL and ATLAS_SYNC_SECRET).")
            return
        self.session = aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=25))
        self.sync.start()

    async def cog_unload(self) -> None:
        self.sync.cancel()
        if self.session:
            await self.session.close()

    def roles(self, guild: discord.Guild) -> list[discord.Role]:
        """Roles that are safe to hand out automatically."""
        return [r for r in guild.roles if not r.is_default() and not r.managed
                and not r.permissions.administrator and r < guild.me.top_role]

    async def snapshot(self, guild: discord.Guild) -> dict:
        data = await self.bot.db.settings(guild.id)
        current = {key: data.get(key) for key in KEYS}
        for key in (*CHANNEL_KEYS, "autorole_id"):
            current[key] = str(current[key]) if current[key] else None
        return {
            "guild_id": str(guild.id),
            "channels": [{"id": str(c.id), "name": c.name} for c in guild.text_channels],
            "roles": [{"id": str(r.id), "name": r.name} for r in self.roles(guild)],
            "current": current,
        }

    async def apply(self, guild: discord.Guild, settings: dict) -> None:
        for key, value in settings.items():
            if key not in KEYS:
                continue
            if key in CHANNEL_KEYS and value is not None:
                value = int(value)
                if not isinstance(guild.get_channel(value), discord.TextChannel):
                    continue
            elif key == "autorole_id" and value is not None:
                value = int(value)
                if value not in {r.id for r in self.roles(guild)}:
                    continue
            elif key in TEXT_KEYS:
                value = str(value)[:1500]
            elif key == "welcome_image":
                value = bool(value)
            elif key == "starboard_threshold":
                value = min(50, max(1, int(value)))
            await self.bot.db.set(guild.id, key, value)

    @tasks.loop(seconds=20)
    async def sync(self) -> None:
        guilds = list(self.bot.guilds)
        try:
            for start in range(0, len(guilds), 5):
                batch = guilds[start:start + 5]
                ids = {str(g.id) for g in batch}
                applied = [{"guild_id": g, "version": v} for g, v in self.applied.items() if g in ids]
                body = {"guilds": [await self.snapshot(g) for g in batch], "applied": applied}
                headers = {"Authorization": f"Bearer {self.secret}"}
                async with self.session.post(f"{self.url}/api/atlas/bot/sync", json=body, headers=headers) as response:
                    if response.status != 200:
                        log.warning("Website sync failed: HTTP %s", response.status)
                        return
                    pending = (await response.json()).get("pending", [])
                for item in applied:
                    self.applied.pop(item["guild_id"], None)
                for item in pending:
                    guild = self.bot.get_guild(int(item["guild_id"]))
                    if guild:
                        await self.apply(guild, item["settings"])
                        self.applied[item["guild_id"]] = item["version"]
        except Exception:
            log.exception("Website sync failed")

    @sync.before_loop
    async def before_sync(self) -> None:
        await self.bot.wait_until_ready()


async def setup(bot: commands.Bot) -> None:
    await bot.add_cog(SiteSync(bot))
