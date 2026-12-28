"""Activity counters (numbers only, never message text), an HTML dashboard and a daily summary."""
import collections
import io
from datetime import datetime, time, timezone

import discord
from discord.ext import commands, tasks

from insights_render import render

NEEDED = ("view_audit_log", "manage_roles", "manage_channels", "send_messages", "embed_links", "attach_files")


class Insights(commands.Cog):
    def __init__(self, bot: commands.Bot) -> None:
        self.bot, self.pending = bot, collections.Counter()

    async def cog_load(self) -> None:
        await self.bot.db.execute("CREATE TABLE IF NOT EXISTS activity (guild_id INTEGER, hour INTEGER, kind TEXT, "
                                  "key INTEGER, total INTEGER, PRIMARY KEY(guild_id, hour, kind, key))")
        await self.bot.db.execute("CREATE TABLE IF NOT EXISTS activity_events (guild_id INTEGER, ts INTEGER, text TEXT)")
        self.flush.start()
        self.daily.start()

    async def cog_unload(self) -> None:
        self.flush.cancel()
        self.daily.cancel()
        await self.save()

    async def cog_check(self, ctx: commands.Context) -> bool:
        return ctx.guild is not None and ctx.author.guild_permissions.manage_guild

    def count(self, guild_id: int, kind: str, key: int = 0) -> None:
        self.pending[(guild_id, int(discord.utils.utcnow().timestamp()) // 3600, kind, key)] += 1

    async def save(self) -> None:
        pending, self.pending = self.pending, collections.Counter()
        for key, total in pending.items():
            await self.bot.db.execute("INSERT INTO activity VALUES(?,?,?,?,?) ON CONFLICT(guild_id,hour,kind,key) "
                                      "DO UPDATE SET total=total+excluded.total", (*key, total))

    @tasks.loop(seconds=60)
    async def flush(self) -> None:
        await self.save()
        old = int(discord.utils.utcnow().timestamp()) - 90 * 86400
        await self.bot.db.execute("DELETE FROM activity WHERE hour<?", (old // 3600,))
        await self.bot.db.execute("DELETE FROM activity_events WHERE ts<?", (old,))

    async def event(self, guild: discord.Guild, text: str) -> None:
        await self.bot.db.execute("INSERT INTO activity_events VALUES(?,?,?)",
                                  (guild.id, int(discord.utils.utcnow().timestamp()), text[:150]))

    @commands.Cog.listener()
    async def on_message(self, message: discord.Message) -> None:
        if message.guild and not message.author.bot:
            self.count(message.guild.id, "channel", message.channel.id)
            self.count(message.guild.id, "user", message.author.id)

    @commands.Cog.listener()
    async def on_member_join(self, member) -> None:
        self.count(member.guild.id, "join")
        await self.event(member.guild, f"دخل {member.display_name}")

    @commands.Cog.listener()
    async def on_member_remove(self, member) -> None:
        self.count(member.guild.id, "leave")
        await self.event(member.guild, f"خرج {member.display_name}")

    @commands.Cog.listener()
    async def on_guild_channel_create(self, channel) -> None:
        await self.event(channel.guild, f"قناة جديدة: {channel.name}")

    @commands.Cog.listener()
    async def on_member_ban(self, guild, user) -> None:
        await self.event(guild, f"حُظر {user.display_name}")

    async def collect(self, guild: discord.Guild, days: int) -> str:
        await self.save()
        now = int(discord.utils.utcnow().timestamp())
        since = (now - days * 86400) // 3600

        async def rows(sql: str, *args):
            return [(r[0], r[1]) for r in await self.bot.db.fetchall(sql, (guild.id, since, *args))]

        base = "SELECT {0}, SUM(total) FROM activity WHERE guild_id=? AND hour>=? AND kind=? GROUP BY 1 "
        by_day = await rows(base.format("date(hour*3600,'unixepoch')") + "ORDER BY 1", "channel")
        by_hour = await rows(base.format("hour % 24") + "ORDER BY 1", "channel")
        channels = await rows(base.format("key") + "ORDER BY 2 DESC LIMIT 8", "channel")
        users = await rows(base.format("key") + "ORDER BY 2 DESC LIMIT 8", "user")
        moves = dict(await rows("SELECT kind, SUM(total) FROM activity WHERE guild_id=? AND hour>=? "
                                "AND kind IN ('join','leave') GROUP BY kind"))

        async def scalar(sql: str) -> int:
            return (await self.bot.db.fetchone(sql, (guild.id,)))[0]

        def channel_name(i):
            found = guild.get_channel(i)
            return found.name if found else str(i)

        def user_name(i):
            found = guild.get_member(i)
            return found.display_name if found else str(i)

        cards = [("الأعضاء", f"{guild.member_count or 0:,}"), ("الرسائل", f"{sum(n for _, n in by_day):,}"),
                 ("دخل / خرج", f"{moves.get('join', 0)} / {moves.get('leave', 0)}"),
                 ("تذاكر مفتوحة", str(await scalar("SELECT COUNT(*) FROM tickets WHERE guild_id=? AND status='open'"))),
                 ("التحذيرات", str(await scalar("SELECT COUNT(*) FROM warnings WHERE guild_id=?"))),
                 ("استجابة البوت", f"{self.bot.latency * 1000:.0f} ms")]
        charts = [("الرسائل يوميًا", by_day), ("حسب الساعة (UTC)", [(f"{h}:00", n) for h, n in by_hour]),
                  ("أكثر القنوات", [(channel_name(i), n) for i, n in channels]),
                  ("أكثر الأعضاء", [(user_name(i), n) for i, n in users])]
        found = await self.bot.db.fetchall("SELECT ts, text FROM activity_events WHERE guild_id=? ORDER BY ts DESC LIMIT 20", (guild.id,))
        events = [(f"{datetime.fromtimestamp(r[0], timezone.utc):%m-%d %H:%M}", r[1]) for r in found]
        return render(f"{guild.name} — آخر {days} يوم", cards, charts, events)

    @commands.command(name="stats", aliases=["إحصائيات"])
    async def stats(self, ctx: commands.Context, days: int = 7) -> None:
        page = await self.collect(ctx.guild, max(1, min(days, 90)))
        try:
            await ctx.author.send(file=discord.File(io.BytesIO(page.encode()), "atlas-dashboard.html"))
            await ctx.reply("أرسلت اللوحة في الخاص. نزّلها وافتحها في المتصفح.")
        except discord.HTTPException:
            await ctx.reply("افتح الخاص أولًا ثم أعد المحاولة.")

    @commands.command(name="notify", aliases=["إشعارات"])
    async def notify(self, ctx: commands.Context, channel: discord.TextChannel | None = None) -> None:
        if channel and channel.guild != ctx.guild:
            return
        await self.bot.db.set(ctx.guild.id, "notify_channel", channel.id if channel else 0)
        await ctx.reply(f"✅ الملخص اليومي في {channel.mention}" if channel else "أُوقفت الإشعارات.")

    @tasks.loop(time=time(6, 0, tzinfo=timezone.utc))
    async def daily(self) -> None:
        for guild in self.bot.guilds:
            channel = guild.get_channel(int(await self.bot.db.get(guild.id, "notify_channel") or 0))
            if not channel:
                continue
            missing = [p for p in NEEDED if not getattr(guild.me.guild_permissions, p)]
            row = await self.bot.db.fetchone("SELECT COALESCE(SUM(total),0) FROM activity WHERE guild_id=? AND hour>=? AND kind='channel'",
                                             (guild.id, int(discord.utils.utcnow().timestamp()) // 3600 - 24))
            text = f"📊 آخر 24 ساعة: **{row[0]:,}** رسالة، الأعضاء **{guild.member_count:,}**."
            if missing:
                text += "\n⚠️ صلاحيات ناقصة: " + ", ".join(missing)
            try:
                await channel.send(text)
            except discord.HTTPException:
                pass

    @flush.before_loop
    @daily.before_loop
    async def ready(self) -> None:
        await self.bot.wait_until_ready()


async def setup(bot: commands.Bot) -> None:
    await bot.add_cog(Insights(bot))
