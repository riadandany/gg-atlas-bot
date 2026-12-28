"""Channel lock and lockdown that restore the previous state, account-age gate, incidents and announcements."""
import asyncio
from datetime import timedelta

import discord
from discord.ext import commands

from cogs.templates import Confirm
from guard_rules import risk, too_young


class Guard(commands.Cog):
    def __init__(self, bot: commands.Bot) -> None:
        self.bot, self.locks = bot, {}

    async def cog_check(self, ctx: commands.Context) -> bool:
        return ctx.guild is not None and ctx.author.guild_permissions.manage_guild

    async def record(self, guild: discord.Guild, text: str) -> None:
        items = await self.bot.db.get(guild.id, "incidents") or []
        items.append([int(discord.utils.utcnow().timestamp()), text[:200]])
        await self.bot.db.set(guild.id, "incidents", items[-50:])

    async def set_locked(self, guild: discord.Guild, channels, locked: bool) -> tuple[int, int]:
        async with self.locks.setdefault(guild.id, asyncio.Lock()):
            state = await self.bot.db.get(guild.id, "lock_state") or {}
            done = failed = 0
            for channel in channels:
                key = str(channel.id)
                if locked == (key in state):
                    continue
                overwrite = channel.overwrites_for(guild.default_role)
                previous = overwrite.send_messages
                overwrite.send_messages = False if locked else state[key]
                try:
                    await channel.set_permissions(guild.default_role, overwrite=None if overwrite.is_empty() else overwrite)
                except discord.HTTPException:
                    failed += 1
                    continue
                if locked:
                    state[key] = previous
                else:
                    del state[key]
                done += 1
                # Saved after every channel so a restart never loses the original values.
                await self.bot.db.set(guild.id, "lock_state", state)
            return done, failed

    @commands.command(name="lock", aliases=["قفل"])
    async def lock(self, ctx: commands.Context, channel: discord.TextChannel | None = None) -> None:
        done, failed = await self.set_locked(ctx.guild, [channel or ctx.channel], True)
        await ctx.reply("🔒 أُقفلت." if done else "تعذر القفل." if failed else "مقفلة من قبل.")

    @commands.command(name="unlock", aliases=["فتح"])
    async def unlock(self, ctx: commands.Context, channel: discord.TextChannel | None = None) -> None:
        done, failed = await self.set_locked(ctx.guild, [channel or ctx.channel], False)
        await ctx.reply("🔓 فُتحت." if done else "تعذر الفتح." if failed else "لم أقفلها أنا.")

    @commands.command(name="lockdown", aliases=["إغلاق_السيرفر"])
    async def lockdown(self, ctx: commands.Context) -> None:
        if not ctx.author.guild_permissions.administrator:
            return
        view = Confirm(ctx.author.id)
        message = await ctx.reply("سيُمنع @everyone من الكتابة في كل القنوات النصية. تأكيد؟", view=view)
        await view.wait()
        if not view.ok:
            return await message.edit(content="أُلغي.", view=None)
        done, failed = await self.set_locked(ctx.guild, ctx.guild.text_channels, True)
        await self.record(ctx.guild, f"قفل السيرفر بواسطة {ctx.author} ({done} قناة)")
        await message.edit(content=f"🔒 أُقفلت {done}، وتعذر {failed}. للفتح: `lockdown_end`")

    @commands.command(name="lockdown_end", aliases=["فتح_السيرفر"])
    async def lockdown_end(self, ctx: commands.Context) -> None:
        if not ctx.author.guild_permissions.administrator:
            return
        done, failed = await self.set_locked(ctx.guild, ctx.guild.text_channels, False)
        await self.record(ctx.guild, f"فتح السيرفر بواسطة {ctx.author}")
        await ctx.reply(f"🔓 أُعيدت {done} قناة لحالتها السابقة، وتعذر {failed}.")

    @commands.command(name="minage", aliases=["عمر_الحساب"])
    async def minage(self, ctx: commands.Context, days: int) -> None:
        if not ctx.author.guild_permissions.administrator:
            return
        days = max(0, min(days, 90))
        await self.bot.db.set(ctx.guild.id, "min_account_days", days)
        await ctx.reply(f"✅ سأطرد الحسابات الأحدث من {days} يوم." if days else "أُوقف شرط عمر الحساب.")

    @commands.Cog.listener()
    async def on_member_join(self, member: discord.Member) -> None:
        if member.bot:
            return
        minimum = int(await self.bot.db.get(member.guild.id, "min_account_days") or 0)
        if not too_young((discord.utils.utcnow() - member.created_at).total_seconds() / 86400, minimum):
            return
        try:
            await member.send(f"لا يمكنك دخول {member.guild.name} بعد: يجب أن يكون عمر حسابك {minimum} يوم على الأقل.")
        except discord.HTTPException:
            pass
        try:
            await member.kick(reason="ATLAS: account too new")
            await self.record(member.guild, f"طُرد حساب جديد: {member} ({member.id})")
        except discord.HTTPException:
            await self.record(member.guild, f"تعذر طرد حساب جديد: {member} ({member.id})")

    @commands.command(name="risk", aliases=["الخطر"])
    async def risk_level(self, ctx: commands.Context) -> None:
        now = discord.utils.utcnow()
        recent = [m for m in ctx.guild.members if m.joined_at and now - m.joined_at < timedelta(minutes=10)]
        young = sum(1 for m in recent if now - m.created_at < timedelta(days=7))
        await ctx.reply(f"مستوى الخطر: **{risk(len(recent), young)}**\nدخل خلال 10 دقائق: {len(recent)}، منهم حسابات جديدة: {young}")

    @commands.command(name="incidents", aliases=["الحوادث"])
    async def incidents(self, ctx: commands.Context) -> None:
        items = await self.bot.db.get(ctx.guild.id, "incidents") or []
        text = "\n".join(f"<t:{ts}:f> {what}" for ts, what in items[-10:]) or "لا حوادث."
        await ctx.reply(text[:2000], allowed_mentions=discord.AllowedMentions.none())

    @commands.command(name="announce", aliases=["إعلان"])
    async def announce(self, ctx: commands.Context, channel: discord.TextChannel, *, text: str) -> None:
        # The author must be able to post there themselves; no mass mentions.
        if channel.guild != ctx.guild or not channel.permissions_for(ctx.author).send_messages:
            return await ctx.reply("لا تملك صلاحية الكتابة في هذه القناة.")
        title, _, body = text.partition("|")
        embed = discord.Embed(title=title.strip()[:256], description=body.strip()[:4000], colour=0xD8B566)
        await channel.send(embed=embed, allowed_mentions=discord.AllowedMentions.none())
        await ctx.reply("✅ أُرسل.")


async def setup(bot: commands.Bot) -> None:
    await bot.add_cog(Guard(bot))
