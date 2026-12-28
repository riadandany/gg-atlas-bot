"""Events with sign-up and reminders, badges, and decisions on suggestions."""
import asyncio

import discord
from discord.ext import commands, tasks

from badge_rules import badges


class Join(discord.ui.DynamicItem[discord.ui.Button], template=r"atlas:event:(?P<id>\d+)"):
    def __init__(self, ident: int) -> None:
        super().__init__(discord.ui.Button(label="سجّلني / ألغِ تسجيلي", emoji="🎟️", custom_id=f"atlas:event:{ident}"))
        self.ident = ident

    @classmethod
    async def from_custom_id(cls, interaction, item, match):
        return cls(int(match["id"]))

    async def callback(self, interaction: discord.Interaction) -> None:
        cog = interaction.client.get_cog("CommunityPlus")
        async with cog.lock:
            events = await cog.events(interaction.guild.id)
            event = next((x for x in events if x["id"] == self.ident), None)
            if not event or event["done"]:
                return await interaction.response.send_message("انتهى التسجيل.", ephemeral=True)
            joined = interaction.user.id not in event["members"]
            if joined:
                event["members"].append(interaction.user.id)
            else:
                event["members"].remove(interaction.user.id)
            await cog.bot.db.set(interaction.guild.id, "events", events)
        await interaction.response.send_message(
            f"{'✅ سُجّلت' if joined else 'أُلغي تسجيلك'}. المشاركون: {len(event['members'])}", ephemeral=True)


class CommunityPlus(commands.Cog):
    def __init__(self, bot: commands.Bot) -> None:
        self.bot, self.lock = bot, asyncio.Lock()

    async def cog_load(self) -> None:
        self.bot.add_dynamic_items(Join)
        self.remind.start()

    async def cog_unload(self) -> None:
        self.remind.cancel()

    async def events(self, guild_id: int) -> list:
        return await self.bot.db.get(guild_id, "events") or []

    @commands.command(name="event", aliases=["فعالية"])
    @commands.guild_only()
    @commands.has_permissions(manage_guild=True)
    async def event(self, ctx: commands.Context, minutes: int, *, title: str) -> None:
        start = int(discord.utils.utcnow().timestamp()) + max(5, min(minutes, 43200)) * 60
        view = discord.ui.View(timeout=None)
        view.add_item(Join(ctx.message.id))
        async with self.lock:
            events = await self.events(ctx.guild.id)
            events.append({"id": ctx.message.id, "title": title[:100], "start": start,
                           "channel": ctx.channel.id, "members": [], "done": False})
            await self.bot.db.set(ctx.guild.id, "events", events[-50:])
        await ctx.send(f"🎉 **{title[:100]}**\nالموعد: <t:{start}:f> (<t:{start}:R>)", view=view,
                       allowed_mentions=discord.AllowedMentions.none())

    @tasks.loop(seconds=60)
    async def remind(self) -> None:
        now = discord.utils.utcnow().timestamp()
        for guild in self.bot.guilds:
            async with self.lock:
                events = await self.events(guild.id)
                due = [x for x in events if not x["done"] and x["start"] <= now]
                for x in due:
                    x["done"] = True
                if due:
                    await self.bot.db.set(guild.id, "events", events)
            for x in due:
                channel = guild.get_channel(x["channel"])
                if not channel:
                    continue
                mentions = " ".join(f"<@{i}>" for i in x["members"][:80])
                try:
                    await channel.send(f"⏰ بدأت **{x['title']}** {mentions}",
                                       allowed_mentions=discord.AllowedMentions(everyone=False, roles=False, users=True))
                except discord.HTTPException:
                    pass

    @remind.before_loop
    async def ready(self) -> None:
        await self.bot.wait_until_ready()

    @commands.command(name="badges", aliases=["بادجات"])
    @commands.guild_only()
    async def show_badges(self, ctx: commands.Context, member: discord.Member | None = None) -> None:
        member = member or ctx.author
        args = (ctx.guild.id, member.id)
        messages = await self.bot.db.fetchone(
            "SELECT COALESCE(SUM(total),0) FROM activity WHERE guild_id=? AND kind='user' AND key=?", args)
        tickets = await self.bot.db.fetchone("SELECT COUNT(*) FROM tickets WHERE guild_id=? AND claimed_by=?", args)
        joined = sum(1 for x in await self.events(ctx.guild.id) if x["done"] and member.id in x["members"])
        days = (discord.utils.utcnow() - member.joined_at).days if member.joined_at else 0
        extra = (await self.bot.db.get(ctx.guild.id, "manual_badges") or {}).get(str(member.id), [])
        earned = badges(messages[0], days, tickets[0], joined) + extra
        await ctx.reply(f"**{discord.utils.escape_markdown(member.display_name)}**\n" + ("\n".join(earned) or "لا بادجات بعد."),
                        allowed_mentions=discord.AllowedMentions.none())

    @commands.command(name="badge_give", aliases=["منح_بادج"])
    @commands.guild_only()
    @commands.has_permissions(manage_guild=True)
    async def badge_give(self, ctx: commands.Context, member: discord.Member, *, name: str) -> None:
        async with self.lock:
            data = await self.bot.db.get(ctx.guild.id, "manual_badges") or {}
            data[str(member.id)] = list(dict.fromkeys(data.get(str(member.id), []) + [name[:40]]))[-10:]
            await self.bot.db.set(ctx.guild.id, "manual_badges", data)
        await ctx.reply("🏅 مُنح البادج.")

    @commands.command(name="decide", aliases=["قرار"])
    @commands.guild_only()
    @commands.has_permissions(manage_guild=True)
    async def decide(self, ctx: commands.Context, status: str, *, reason: str = "") -> None:
        colors = {"مقبول": 0x57F287, "مرفوض": 0xED4245, "قيد-الدراسة": 0xFAA61A, "تم-التنفيذ": 0x5865F2}
        ref = ctx.message.reference
        if status not in colors or not ref:
            return await ctx.send("رُدّ على رسالة الاقتراح واكتب: " + " • ".join(colors))
        target = await ctx.channel.fetch_message(ref.message_id)
        embed = discord.Embed(title=f"قرار الاقتراح: {status}", description=reason[:2000], colour=colors[status])
        await target.reply(embed=embed, allowed_mentions=discord.AllowedMentions.none())


async def setup(bot: commands.Bot) -> None:
    await bot.add_cog(CommunityPlus(bot))
