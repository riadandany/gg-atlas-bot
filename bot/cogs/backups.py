"""Server backups: structure + ATLAS settings. Restore only adds missing items. Owner only."""
import discord
from discord.ext import commands

from backup_rules import PARTS, pick, remap
from cogs.ready_templates import snapshot
from cogs.templates import Confirm

KEEP = 5


class Backups(commands.Cog):
    def __init__(self, bot: commands.Bot) -> None:
        self.bot = bot

    async def cog_check(self, ctx: commands.Context) -> bool:
        return ctx.guild is not None and ctx.author.id == ctx.guild.owner_id

    async def saved(self, guild_id: int) -> list:
        return await self.bot.db.get(guild_id, "atlas_backups") or []

    async def store(self, guild: discord.Guild, name: str) -> None:
        entry = {
            "name": name[:40], "date": f"{discord.utils.utcnow():%Y-%m-%d %H:%M} UTC",
            "structure": snapshot(guild), "settings": pick(await self.bot.db.settings(guild.id), "all"),
            "names": {str(x.id): ["role" if isinstance(x, discord.Role) else "channel", x.name]
                      for x in [*guild.roles, *guild.channels]},
        }
        await self.bot.db.set(guild.id, "atlas_backups", [entry, *await self.saved(guild.id)][:KEEP])

    async def choose(self, ctx: commands.Context, number: int):
        items = await self.saved(ctx.guild.id)
        if not 1 <= number <= len(items):
            await ctx.reply("رقم غير موجود. اعرض النسخ بأمر `saves`.")
            return None
        return items[number - 1]

    @commands.command(name="save", aliases=["حفظ"])
    async def save(self, ctx: commands.Context, *, name: str = "نسخة") -> None:
        await self.store(ctx.guild, name)
        await ctx.reply(f"✅ حُفظت النسخة. أحتفظ بآخر {KEEP}.")

    @commands.command(name="saves", aliases=["النسخ"])
    async def saves(self, ctx: commands.Context) -> None:
        items = await self.saved(ctx.guild.id)
        await ctx.reply("\n".join(f"`{i}` {b['name']} — {b['date']}" for i, b in enumerate(items, 1)) or "لا توجد نسخ.",
                        allowed_mentions=discord.AllowedMentions.none())

    @commands.command(name="compare", aliases=["قارن"])
    async def compare(self, ctx: commands.Context, number: int) -> None:
        backup = await self.choose(ctx, number)
        if not backup:
            return
        channels = {c.name for c in ctx.guild.channels}
        roles = {r.name for r in ctx.guild.roles}
        missing = [f"#{c['name']}" for c in backup["structure"]["channels"] if c["name"] not in channels]
        missing += [f"@{r['name']}" for r in backup["structure"]["roles"] if r["name"] not in roles]
        await ctx.reply(("المفقود:\n" + "\n".join(missing))[:1900] if missing else "لا شيء مفقود بالاسم.",
                        allowed_mentions=discord.AllowedMentions.none())

    @commands.command(name="restore", aliases=["استعادة"])
    async def restore(self, ctx: commands.Context, number: int, part: str = "structure") -> None:
        backup = await self.choose(ctx, number)
        if not backup:
            return
        if part != "structure" and part not in PARTS:
            return await ctx.reply("الأقسام: structure, " + ", ".join(PARTS))
        if part == "structure":
            builder = self.bot.get_cog("ReadyTemplates")
            if builder:
                await builder.apply(ctx, backup["structure"], f"استعادة {backup['name']}")
            return
        view = Confirm(ctx.author.id)
        message = await ctx.reply(f"ستُستبدل إعدادات `{part}` بإعدادات {backup['date']}.", view=view)
        await view.wait()
        if not view.ok:
            return await message.edit(content="أُلغي.", view=None)
        await self.store(ctx.guild, "قبل الاستعادة")
        ids = {}
        for old, (kind, name) in backup["names"].items():
            pool = ctx.guild.roles if kind == "role" else ctx.guild.channels
            getter = ctx.guild.get_role if kind == "role" else ctx.guild.get_channel
            found = getter(int(old)) or discord.utils.get(pool, name=name)
            if found:
                ids[old] = found.id
        values = pick(backup["settings"], part)
        for key, value in values.items():
            await self.bot.db.set(ctx.guild.id, key, remap(value, ids))
        await message.edit(content=f"✅ استُعيد {len(values)} إعدادًا. حُفظت نسخة من الوضع السابق.")


async def setup(bot: commands.Bot) -> None:
    await bot.add_cog(Backups(bot))
