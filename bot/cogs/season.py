"""المواسم الشهرية: أول كل شهر تُعلن نتائج أفضل 3 بالخبرة، ياخذون جوائز، وتتصفّر النقاط والستريكات."""
from __future__ import annotations

import logging
from datetime import time

import discord
from discord import app_commands
from discord.ext import commands, tasks

from streak_rules import STREAK_TZ, today
from time_rules import month_key
from .common import BRAND, SUCCESS, WARNING, make_embed

log = logging.getLogger("ameer.season")
RUN_AT = time(hour=0, minute=1, second=0, tzinfo=STREAK_TZ)
MEDALS = ("🥇", "🥈", "🥉")
PRIZE_SHARES = (1, 0.5, 0.25)  # الأول كامل الجائزة، الثاني نصفها، الثالث ربعها


class Season(commands.Cog):
    season = app_commands.Group(
        name="season",
        description="المواسم الشهرية للمتصدرين",
        guild_only=True,
        default_permissions=discord.Permissions(manage_guild=True),
    )

    def __init__(self, bot: commands.Bot) -> None:
        self.bot = bot

    async def cog_load(self) -> None:
        self.monthly.start()

    async def cog_unload(self) -> None:
        self.monthly.cancel()

    @season.command(name="enable", description="تفعيل المواسم الشهرية في روم معين")
    @app_commands.describe(channel="روم إعلان نتائج الموسم", prize="جائزة الأول بالعملات")
    @app_commands.checks.has_permissions(manage_guild=True)
    async def enable(
        self,
        interaction: discord.Interaction,
        channel: discord.TextChannel,
        prize: app_commands.Range[int, 0, 1000000] = 5000,
    ) -> None:
        guild_id = interaction.guild.id
        await self.bot.db.set(guild_id, "season_channel", channel.id)
        await self.bot.db.set(guild_id, "season_prize", prize)
        await self.bot.db.set(guild_id, "season_enabled", True)
        # نبدأ العد من الشهر الحالي، فما ينتهي موسم قبل ما يبدأ.
        await self.bot.db.set(guild_id, "season_last_month", month_key(today()))
        await interaction.response.send_message(
            embed=make_embed(
                "🏆 تم تفعيل المواسم",
                f"**الروم:** {channel.mention}\n**جائزة الأول:** {prize:,} عملة\n"
                "أول الشهر الجاي تنعلن النتائج وتتصفّر النقاط.",
                SUCCESS,
            ),
            ephemeral=True,
        )

    @season.command(name="disable", description="إيقاف المواسم الشهرية")
    @app_commands.checks.has_permissions(manage_guild=True)
    async def disable(self, interaction: discord.Interaction) -> None:
        await self.bot.db.set(interaction.guild.id, "season_enabled", False)
        await interaction.response.send_message("تم إيقاف المواسم.", ephemeral=True)

    @season.command(name="status", description="عرض حالة الموسم وآخر الفائزين")
    async def status(self, interaction: discord.Interaction) -> None:
        enabled = await self.bot.db.get(interaction.guild.id, "season_enabled")
        last = await self.bot.db.get(interaction.guild.id, "season_last_winners") or []
        winners = "\n".join(
            f"{MEDALS[i]} <@{w['user_id']}> — {w['xp']:,} خبرة" for i, w in enumerate(last[:3])
        ) or "ما في فائزين بعد."
        await interaction.response.send_message(
            embed=make_embed(
                "🏆 حالة الموسم",
                f"**الحالة:** {'مفعّل' if enabled else 'متوقف'}\n\n**آخر الفائزين:**\n{winners}",
                BRAND,
            ),
            ephemeral=True,
        )

    @tasks.loop(time=RUN_AT)
    async def monthly(self) -> None:
        now = today()
        current = month_key(now)
        for guild in list(self.bot.guilds):
            try:
                await self._maybe_run(guild, current)
            except Exception:
                log.exception("Season run failed for guild %s", guild.id)

    async def _maybe_run(self, guild: discord.Guild, current: str) -> None:
        if not await self.bot.db.get(guild.id, "season_enabled"):
            return
        if await self.bot.db.get(guild.id, "season_last_month") == current:
            return

        top = await self.bot.db.fetchall(
            "SELECT user_id, xp FROM xp WHERE guild_id=? AND xp>0 ORDER BY xp DESC LIMIT 3", (guild.id,)
        )
        winners = [{"user_id": row["user_id"], "xp": row["xp"]} for row in top]
        prize = int(await self.bot.db.get(guild.id, "season_prize") or 0)

        lines = []
        for index, winner in enumerate(winners):
            amount = int(prize * PRIZE_SHARES[index])
            if amount:
                await self.bot.db.ensure_user("economy", guild.id, winner["user_id"])
                await self.bot.db.execute(
                    "UPDATE economy SET balance=balance+? WHERE guild_id=? AND user_id=?",
                    (amount, guild.id, winner["user_id"]),
                )
            lines.append(f"{MEDALS[index]} <@{winner['user_id']}> — {winner['xp']:,} خبرة · جائزة {amount:,} عملة")

        # إعادة الضبط: الخبرة والمستوى، والستريك الحالي (أعلى ستريك يبقى محفوظ).
        await self.bot.db.execute("UPDATE xp SET xp=0, level=0, last_message=0 WHERE guild_id=?", (guild.id,))
        await self.bot.db.execute(
            "UPDATE streaks SET current=0, last_day=NULL, shields=0, lost=0, lost_day=NULL WHERE guild_id=?",
            (guild.id,),
        )
        await self.bot.db.set(guild.id, "season_last_winners", winners)
        await self.bot.db.set(guild.id, "season_last_month", current)

        channel_id = await self.bot.db.get(guild.id, "season_channel")
        channel = guild.get_channel(int(channel_id)) if channel_id else None
        if isinstance(channel, discord.TextChannel):
            body = "\n".join(lines) or "ما في أحد جمع خبرة هالشهر."
            await channel.send(
                embed=make_embed("🏆 نتائج الموسم الجديد", f"{body}\n\nبدأ موسم جديد، يلا نشوف مين الأول!", WARNING),
                allowed_mentions=discord.AllowedMentions(users=True, everyone=False, roles=False),
            )

    @monthly.before_loop
    async def before_monthly(self) -> None:
        await self.bot.wait_until_ready()


async def setup(bot: commands.Bot) -> None:
    await bot.add_cog(Season(bot))
