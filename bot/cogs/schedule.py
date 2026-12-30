"""رسائل مجدولة: إعلان أو تذكير في وقت محدد، مرة واحدة أو يومياً أو أسبوعياً."""
from __future__ import annotations

import asyncio
import logging
from datetime import datetime, timedelta

import discord
from discord import app_commands
from discord.ext import commands, tasks

from streak_rules import STREAK_TZ
from time_rules import next_daily, next_weekly, parse_hhmm
from .common import SUCCESS, WARNING, make_embed, send_error

log = logging.getLogger("ameer.schedule")
MAX_PER_GUILD = 20
MAX_DUE_PER_TICK = 10
NO_MENTIONS = discord.AllowedMentions.none()


def _now() -> datetime:
    return datetime.now(STREAK_TZ)


class Schedule(commands.Cog):
    schedule = app_commands.Group(
        name="schedule",
        description="رسائل مجدولة في أوقات محددة",
        guild_only=True,
        default_permissions=discord.Permissions(manage_guild=True),
    )

    def __init__(self, bot: commands.Bot) -> None:
        self.bot = bot

    async def cog_load(self) -> None:
        self.runner.start()

    async def cog_unload(self) -> None:
        self.runner.cancel()

    @schedule.command(name="add", description="جدولة رسالة في روم بوقت محدد (بتوقيت عمّان)")
    @app_commands.describe(
        channel="الروم",
        time="الوقت بصيغة 24 ساعة مثل 18:30",
        message="نص الرسالة",
        repeat="مرة واحدة، يومياً، أو أسبوعياً",
    )
    @app_commands.choices(repeat=[
        app_commands.Choice(name="مرة واحدة", value="once"),
        app_commands.Choice(name="يومياً", value="daily"),
        app_commands.Choice(name="أسبوعياً", value="weekly"),
    ])
    async def add(
        self,
        interaction: discord.Interaction,
        channel: discord.TextChannel,
        time: str,
        message: app_commands.Range[str, 1, 1500],
        repeat: app_commands.Choice[str] | None = None,
    ) -> None:
        parsed = parse_hhmm(time)
        if parsed is None:
            return await send_error(interaction, "الوقت لازم يكون بصيغة HH:MM مثل 18:30.")
        mode = repeat.value if repeat else "once"
        count = await self.bot.db.fetchone(
            "SELECT COUNT(*) AS c FROM scheduled_messages WHERE guild_id=?", (interaction.guild.id,)
        )
        if count["c"] >= MAX_PER_GUILD:
            return await send_error(interaction, f"وصلت الحد الأقصى ({MAX_PER_GUILD}) من الرسائل المجدولة.")

        hour, minute = parsed
        now = _now()
        if mode == "weekly":
            run = next_weekly(now, hour, minute, now.weekday())
        else:
            run = next_daily(now, hour, minute)
        await self.bot.db.execute(
            "INSERT INTO scheduled_messages(guild_id,channel_id,message,hour,minute,repeat,weekday,next_run) "
            "VALUES(?,?,?,?,?,?,?,?)",
            (interaction.guild.id, channel.id, message, hour, minute, mode, run.weekday(), run.timestamp()),
        )
        row = await self.bot.db.fetchone("SELECT last_insert_rowid() AS id")
        await interaction.response.send_message(
            embed=make_embed(
                "⏰ تمت الجدولة",
                f"**الرقم:** {row['id']}\n**الروم:** {channel.mention}\n"
                f"**أول إرسال:** {run.strftime('%Y-%m-%d %H:%M')}\n**التكرار:** {mode}",
                SUCCESS,
            ),
            ephemeral=True,
        )

    @schedule.command(name="list", description="عرض الرسائل المجدولة")
    async def list_all(self, interaction: discord.Interaction) -> None:
        rows = await self.bot.db.fetchall(
            "SELECT id,channel_id,hour,minute,repeat,message FROM scheduled_messages WHERE guild_id=? ORDER BY next_run",
            (interaction.guild.id,),
        )
        if not rows:
            text = "ما في رسائل مجدولة."
        else:
            text = "\n".join(
                f"**{r['id']}** · <#{r['channel_id']}> · {r['hour']:02d}:{r['minute']:02d} · {r['repeat']}\n"
                f"> {r['message'][:80]}"
                for r in rows
            )
        await interaction.response.send_message(
            embed=make_embed("📅 الرسائل المجدولة", text, WARNING), ephemeral=True
        )

    @schedule.command(name="remove", description="حذف رسالة مجدولة برقمها")
    @app_commands.describe(entry_id="رقم الرسالة من /schedule list")
    async def remove(self, interaction: discord.Interaction, entry_id: int) -> None:
        changed = await self.bot.db.execute(
            "DELETE FROM scheduled_messages WHERE guild_id=? AND id=?", (interaction.guild.id, entry_id)
        )
        if not changed:
            return await send_error(interaction, "ما لقيت رسالة بهالرقم.")
        await interaction.response.send_message("🗑️ تم حذف الرسالة المجدولة.", ephemeral=True)

    @tasks.loop(seconds=30)
    async def runner(self) -> None:
        now = _now()
        try:
            rows = await self.bot.db.fetchall(
                "SELECT id,guild_id,channel_id,message,hour,minute,repeat,weekday FROM scheduled_messages "
                "WHERE next_run<=? ORDER BY next_run,id LIMIT ?",
                (now.timestamp(), MAX_DUE_PER_TICK),
            )
        except Exception:
            log.exception("Could not read scheduled messages")
            return
        for row in rows:
            await self._send(row, now)

    async def _send(self, row, now: datetime) -> None:
        guild = self.bot.get_guild(row["guild_id"])
        channel = guild.get_channel(row["channel_id"]) if guild else None
        # Do not consume a schedule while its server/channel is unavailable.
        if not isinstance(channel, discord.TextChannel):
            return

        # Claim atomically before the Discord side effect. This is intentionally
        # at-most-once: a process crash after the claim can lose one delivery,
        # but cannot make a due announcement repeat after restart or overlap.
        async with self.bot.db.transaction() as conn:
            cur = await conn.execute(
                "SELECT next_run FROM scheduled_messages WHERE id=? AND next_run<=?",
                (row["id"], now.timestamp()),
            )
            current = await cur.fetchone()
            if current is None:
                return
            if row["repeat"] == "once":
                await conn.execute("DELETE FROM scheduled_messages WHERE id=?", (row["id"],))
            else:
                scheduled_at = datetime.fromtimestamp(current["next_run"], tz=STREAK_TZ)
                if row["repeat"] == "weekly":
                    nxt = next_weekly(scheduled_at, row["hour"], row["minute"], row["weekday"])
                else:
                    nxt = next_daily(scheduled_at, row["hour"], row["minute"])
                # Compare-and-set makes duplicate loop workers harmless.
                changed = await conn.execute(
                    "UPDATE scheduled_messages SET next_run=? WHERE id=? AND next_run<=?",
                    (nxt.timestamp(), row["id"], now.timestamp()),
                )
                if changed.rowcount != 1:
                    return

        try:
            await channel.send(row["message"], allowed_mentions=NO_MENTIONS)
        except discord.HTTPException:
            log.warning("Scheduled message %s was claimed but Discord rejected the send; it will not repeat", row["id"], exc_info=True)
        await asyncio.sleep(0.2)

    @runner.before_loop
    async def before_runner(self) -> None:
        await self.bot.wait_until_ready()


async def setup(bot: commands.Bot) -> None:
    await bot.add_cog(Schedule(bot))
