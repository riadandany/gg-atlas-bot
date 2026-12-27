"""Ready templates (with ATLAS settings) and direct server cloning. Owner only, adds only."""
import discord
from discord.ext import commands

from cogs.templates import Confirm
from ready_data import READY, template_data

LOGS = ("member_join", "member_leave", "msg_delete", "ban", "kick", "channel_delete", "role_delete")


def snapshot(guild: discord.Guild) -> dict:
    """A live server in template shape. Bot-managed roles and member overwrites are skipped."""
    roles = [{"id": 0, "name": "@everyone"}] + [
        {"id": r.id, "name": r.name, "color": r.colour.value, "hoist": r.hoist,
         "mentionable": r.mentionable, "permissions": r.permissions.value}
        for r in guild.roles if not r.is_default() and not r.managed]
    channels = []
    for c in guild.channels:
        overwrites = []
        for target, value in c.overwrites.items():
            if isinstance(target, discord.Role):
                allow, deny = value.pair()
                overwrites.append({"id": 0 if target.is_default() else target.id, "allow": allow.value, "deny": deny.value})
        channels.append({"id": c.id, "type": c.type.value, "name": c.name, "parent_id": c.category_id,
                         "position": c.position, "topic": getattr(c, "topic", None), "permission_overwrites": overwrites})
    return {"roles": roles, "channels": channels}


class ReadyTemplates(commands.Cog):
    def __init__(self, bot: commands.Bot) -> None:
        self.bot, self.busy = bot, set()

    async def cog_check(self, ctx: commands.Context) -> bool:
        return ctx.guild is not None and ctx.author.id == ctx.guild.owner_id

    async def apply(self, ctx: commands.Context, data: dict, title: str) -> bool:
        builder = self.bot.get_cog("Templates")
        if builder is None or ctx.guild.id in self.busy or ctx.guild.id in builder.busy:
            await ctx.reply("نظام القوالب غير جاهز أو يوجد تطبيق قيد التنفيذ.")
            return False
        self.busy.add(ctx.guild.id)
        builder.busy.add(ctx.guild.id)
        try:
            view = Confirm(ctx.author.id)
            message = await ctx.reply(f"**{title}**: {len(data['roles']) - 1} رتبة و{len(data['channels'])} قناة. لن يُحذف شيء.", view=view)
            await view.wait()
            if not view.ok:
                await message.edit(content="أُلغي.", view=None)
                return False
            done, failed = await builder.build(ctx.guild, data)
            await message.edit(content=f"✅ أُنشئ {done}، وتعذر {failed}. للتراجع: `@{self.bot.user.name} template_undo`")
            return True
        finally:
            self.busy.discard(ctx.guild.id)
            builder.busy.discard(ctx.guild.id)

    @commands.command(name="ready", aliases=["جاهز"])
    async def ready(self, ctx: commands.Context, key: str = "") -> None:
        if key not in READY:
            return await ctx.reply("القوالب: " + " • ".join(f"`{k}` {v[0]}" for k, v in READY.items()))
        if not await self.apply(ctx, template_data(key), READY[key][0]):
            return
        # Wire ATLAS to the new channels without replacing anything already chosen.
        wanted = {"welcome_channel": "الترحيب", "log_channel": "السجلات", "application_review_channel": "التقديمات"}
        for setting, name in wanted.items():
            channel = discord.utils.get(ctx.guild.text_channels, name=name)
            if channel and not await self.bot.db.get(ctx.guild.id, setting):
                await self.bot.db.set(ctx.guild.id, setting, channel.id)
        for event in LOGS:
            if await self.bot.db.get(ctx.guild.id, f"logx_{event}") is None:
                await self.bot.db.set(ctx.guild.id, f"logx_{event}", True)

    @commands.command(name="clone", aliases=["نسخ"])
    async def clone(self, ctx: commands.Context, source_id: int) -> None:
        source = self.bot.get_guild(source_id)
        if source is None or source.owner_id != ctx.author.id or source.id == ctx.guild.id:
            return await ctx.reply("يجب أن تملك السيرفر المصدر، وأن يكون البوت فيه.")
        await self.apply(ctx, snapshot(source), f"نسخة من {source.name}")


async def setup(bot: commands.Bot) -> None:
    await bot.add_cog(ReadyTemplates(bot))
