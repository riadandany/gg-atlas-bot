"""Ticket helpdesk: state, assignment, tags, canned replies, response times and reports."""
import collections
import io

import discord
from discord.ext import commands

from helpdesk_rules import average, clean_tag, duration, normalize_days, report_summary, to_csv

STATES = {"مفتوحة": "🟢", "قيد-المعالجة": "🟡", "بانتظار-العضو": "🟠"}
QUERY = ("SELECT t.id, t.channel_id, t.user_id, t.claimed_by, t.status, t.priority, t.created, t.closed, "
         "h.tags, h.first_reply FROM tickets t LEFT JOIN helpdesk h ON h.channel_id=t.channel_id WHERE t.guild_id=? ")


def is_staff(member, channel) -> bool:
    return channel.permissions_for(member).manage_messages


class Helpdesk(commands.Cog):
    def __init__(self, bot: commands.Bot) -> None:
        self.bot = bot

    async def cog_load(self) -> None:
        await self.bot.db.execute("CREATE TABLE IF NOT EXISTS helpdesk (channel_id INTEGER PRIMARY KEY, "
                                  "state TEXT, tags TEXT NOT NULL DEFAULT '', first_reply REAL)")

    async def cog_check(self, ctx: commands.Context) -> bool:
        return ctx.guild is not None and is_staff(ctx.author, ctx.channel)

    async def ticket(self, channel):
        return await self.bot.db.fetchone("SELECT * FROM tickets WHERE channel_id=? AND guild_id=?",
                                          (channel.id, channel.guild.id))

    async def meta(self, ctx: commands.Context):
        if not await self.ticket(ctx.channel):
            await ctx.reply("هذا الأمر يعمل داخل التذكرة.")
            return None
        await self.bot.db.execute("INSERT OR IGNORE INTO helpdesk(channel_id) VALUES(?)", (ctx.channel.id,))
        return await self.bot.db.fetchone("SELECT * FROM helpdesk WHERE channel_id=?", (ctx.channel.id,))

    @commands.Cog.listener()
    async def on_message(self, message: discord.Message) -> None:
        """The first answer from staff (not the owner of the ticket) sets the response time."""
        if not message.guild or message.author.bot or not isinstance(message.author, discord.Member):
            return
        row = await self.ticket(message.channel)
        if not row or row["user_id"] == message.author.id or not is_staff(message.author, message.channel):
            return
        await self.bot.db.execute("INSERT OR IGNORE INTO helpdesk(channel_id) VALUES(?)", (message.channel.id,))
        await self.bot.db.execute("UPDATE helpdesk SET first_reply=? WHERE channel_id=? AND first_reply IS NULL",
                                  (message.created_at.timestamp(), message.channel.id))

    @commands.command(name="state", aliases=["حالة"])
    async def state(self, ctx: commands.Context, value: str = "") -> None:
        if value not in STATES:
            return await ctx.reply("الحالات: " + " • ".join(STATES))
        if await self.meta(ctx):
            await self.bot.db.execute("UPDATE helpdesk SET state=? WHERE channel_id=?", (value, ctx.channel.id))
            await ctx.send(f"{STATES[value]} حالة التذكرة: **{value}**")

    @commands.command(name="assign", aliases=["تعيين"])
    async def assign(self, ctx: commands.Context, member: discord.Member) -> None:
        if not await self.ticket(ctx.channel) or not is_staff(member, ctx.channel):
            return await ctx.reply("اختر موظفًا يرى هذه التذكرة، ونفّذ الأمر داخلها.")
        await self.bot.db.execute("UPDATE tickets SET claimed_by=? WHERE channel_id=?", (member.id, ctx.channel.id))
        await ctx.send(f"🧑‍💻 التذكرة الآن مع {member.mention}")

    @commands.command(name="tag", aliases=["وسم"])
    async def tag(self, ctx: commands.Context, *, value: str) -> None:
        meta = await self.meta(ctx)
        if not meta:
            return
        tags = list(dict.fromkeys([t for t in meta["tags"].split(",") if t] + [clean_tag(value)]))[-5:]
        await self.bot.db.execute("UPDATE helpdesk SET tags=? WHERE channel_id=?", (",".join(tags), ctx.channel.id))
        await ctx.reply("🏷️ " + " • ".join(tags), allowed_mentions=discord.AllowedMentions.none())

    @commands.command(name="reply_add", aliases=["إضافة_رد"])
    @commands.has_permissions(manage_guild=True)
    async def reply_add(self, ctx: commands.Context, name: str, *, text: str) -> None:
        replies = await self.bot.db.get(ctx.guild.id, "canned_replies") or {}
        if name not in replies and len(replies) >= 25:
            return await ctx.reply("الحد 25 ردًا.")
        replies[name[:30]] = text[:1500]
        await self.bot.db.set(ctx.guild.id, "canned_replies", replies)
        await ctx.reply("✅ حُفظ الرد.")

    @commands.command(name="reply", aliases=["رد"])
    async def reply(self, ctx: commands.Context, name: str = "") -> None:
        replies = await self.bot.db.get(ctx.guild.id, "canned_replies") or {}
        text = replies.get(name) or "الردود: " + (" • ".join(replies) or "لا يوجد")
        await ctx.send(text, allowed_mentions=discord.AllowedMentions.none())

    @commands.command(name="find", aliases=["بحث"])
    async def find(self, ctx: commands.Context, user: discord.User) -> None:
        if not ctx.author.guild_permissions.manage_guild:
            return
        rows = await self.bot.db.fetchall(QUERY + "AND t.user_id=? ORDER BY t.id DESC LIMIT 10", (ctx.guild.id, user.id))
        lines = [f"`#{r['id']}` <t:{int(r['created'])}:d> {r['status']} {r['tags'] or ''}" for r in rows]
        await ctx.reply("\n".join(lines) or "لا توجد تذاكر.", allowed_mentions=discord.AllowedMentions.none())

    @commands.command(name="report", aliases=["تقرير"])
    @commands.has_permissions(manage_guild=True)
    async def report(self, ctx: commands.Context, days: int = 30) -> None:
        days = normalize_days(days)
        since = discord.utils.utcnow().timestamp() - days * 86400
        rows = await self.bot.db.fetchall(QUERY + "AND t.created>=? ORDER BY t.id", (ctx.guild.id, since))
        top = collections.Counter(r["claimed_by"] for r in rows if r["claimed_by"]).most_common(5)
        summary = report_summary(rows)
        embed = discord.Embed(title=f"تقرير التذاكر — {days} يوم", colour=0xD8B566)
        embed.add_field(name="العدد", value=str(len(rows)))
        embed.add_field(name="حالات التذاكر", value="\n".join(
            f"{status}: {count}" for status, count in summary["states"].items()) or "لا توجد تذاكر", inline=False)
        embed.add_field(name="متوسط أول رد", value=duration(summary["first_reply_average"]))
        embed.add_field(name="بانتظار أول رد", value=str(summary["awaiting_first_reply"]))
        embed.add_field(name="متوسط الإغلاق", value=duration(average(rows, "created", "closed")))
        embed.add_field(name="الأكثر نشاطًا", value="\n".join(f"<@{i}>: {n}" for i, n in top) or "—", inline=False)
        await ctx.reply(embed=embed, file=discord.File(io.BytesIO(to_csv(rows)), "tickets.csv"))


async def setup(bot: commands.Bot) -> None:
    await bot.add_cog(Helpdesk(bot))
