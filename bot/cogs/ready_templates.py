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


def cleanup_plan(guild: discord.Guild) -> tuple[list, list]:
    """Return only channels/roles the bot can safely remove from this guild."""
    me = guild.me
    if me is None:
        return [], []
    perms = me.guild_permissions
    protected_channels = {
        getattr(guild, name, None) for name in
        ("system_channel", "rules_channel", "public_updates_channel", "safety_alerts_channel")
    }
    protected_ids = {channel.id for channel in protected_channels if channel is not None}
    channels = []
    if perms.manage_channels:
        ordinary = [c for c in guild.channels if c.id not in protected_ids]
        # Remove children before categories. A channel whose parent is protected is
        # still independently removable, but system channels themselves are not.
        channels = sorted((c for c in ordinary if not isinstance(c, discord.CategoryChannel)),
                          key=lambda c: (c.category_id or 0, c.position))
        channels += sorted((c for c in ordinary if isinstance(c, discord.CategoryChannel)),
                           key=lambda c: c.position)
    roles = []
    if perms.manage_roles:
        roles = [r for r in guild.roles
                 if not r.is_default() and not r.managed and r < me.top_role]
    return channels, roles


async def delete_cleanup_plan(channels: list, roles: list) -> tuple[int, int, str | None]:
    """Delete sequentially, stopping on first failure; never touches messages or members."""
    deleted_channels = deleted_roles = 0
    for target, kind in [(c, "channel") for c in channels] + [(r, "role") for r in roles]:
        try:
            await target.delete(reason="Owner-confirmed clone cleanup")
            if kind == "channel":
                deleted_channels += 1
            else:
                deleted_roles += 1
        except Exception as exc:
            return deleted_channels, deleted_roles, f"{kind}: {getattr(target, 'name', target.id)} ({type(exc).__name__})"
    return deleted_channels, deleted_roles, None


class ReadyTemplates(commands.Cog):
    def __init__(self, bot: commands.Bot) -> None:
        self.bot, self.busy = bot, set()

    async def cog_check(self, ctx: commands.Context) -> bool:
        return ctx.guild is not None and ctx.author.id == ctx.guild.owner_id

    async def apply(self, ctx: commands.Context, data: dict, title: str, *, preconfirmed: bool = False,
                    lock_held: bool = False) -> bool:
        builder = self.bot.get_cog("Templates")
        if builder is None or (not lock_held and (ctx.guild.id in self.busy or ctx.guild.id in builder.busy)):
            await ctx.reply("نظام القوالب غير جاهز أو يوجد تطبيق قيد التنفيذ.")
            return False
        if not lock_held:
            self.busy.add(ctx.guild.id)
            builder.busy.add(ctx.guild.id)
        try:
            message = None
            if not preconfirmed:
                view = Confirm(ctx.author.id)
                message = await ctx.reply(f"**{title}**: {len(data['roles']) - 1} رتبة و{len(data['channels'])} قناة. لن يُحذف شيء.", view=view)
                await view.wait()
                if not view.ok:
                    await message.edit(content="أُلغي.", view=None)
                    return False
            done, failed = await builder.build(ctx.guild, data)
            result = f"✅ أُنشئ {done}، وتعذر {failed}. للتراجع: `@{self.bot.user.name} template_undo`"
            if message is not None:
                await message.edit(content=result)
            else:
                await ctx.reply(result)
            return True
        finally:
            if not lock_held:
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
    async def clone(self, ctx: commands.Context, source_id: int, option: str = "") -> None:
        if ctx.guild is None or ctx.author.id != ctx.guild.owner_id:
            return await ctx.reply("يجب أن تكون مالك السيرفر الهدف لتنفيذ النسخ.")
        cleanup = option in ("--cleanup", "cleanup", "--مسح")
        if option and not cleanup:
            return await ctx.reply("الخيار غير معروف. استخدم `--cleanup` للمسح الاختياري.")
        source = self.bot.get_guild(source_id)
        if source is None or source.owner_id != ctx.author.id or source.id == ctx.guild.id:
            return await ctx.reply("يجب أن تملك السيرفر المصدر، وأن يكون البوت فيه.")
        if not cleanup:
            await self.apply(ctx, snapshot(source), f"نسخة من {source.name}")
            return
        builder = self.bot.get_cog("Templates")
        if builder is None or ctx.guild.id in self.busy or ctx.guild.id in builder.busy:
            return await ctx.reply("نظام القوالب غير جاهز أو يوجد تطبيق قيد التنفيذ.")
        self.busy.add(ctx.guild.id)
        builder.busy.add(ctx.guild.id)
        try:
            channels, roles = cleanup_plan(ctx.guild)
            if not channels and not roles:
                return await ctx.reply("لا توجد قنوات أو رتب قابلة للحذف، أو تنقص البوت صلاحيات الإدارة.")
            preview = await ctx.reply(
                f"معاينة مسح قبل النسخ: **{len(channels)} قناة** و**{len(roles)} رتبة** قابلة للحذف. "
                "لن تُمس القنوات/الرتب المحمية. اكتب `نعم امسح` خلال 60 ثانية، ثم `نعم انسخ` لتأكيد النسخ."
            )
            import asyncio
            check = lambda m: m.guild and m.guild.id == ctx.guild.id and m.author.id == ctx.guild.owner_id and m.channel.id == ctx.channel.id
            try:
                answer = await self.bot.wait_for("message", timeout=60, check=check)
                if answer.content.strip() != "نعم امسح":
                    return await preview.edit(content="لم يُكتب تأكيد المسح الحرفي؛ لم يُحذف شيء.")
                answer = await self.bot.wait_for("message", timeout=60, check=check)
                if answer.content.strip() != "نعم انسخ":
                    return await preview.edit(content="لم يُكتب تأكيد النسخ الحرفي؛ لم يُحذف شيء.")
            except asyncio.TimeoutError:
                return await preview.edit(content="انتهت مهلة التأكيد؛ لم يُحذف شيء.")
            deleted_c, deleted_r, failure = await delete_cleanup_plan(channels, roles)
            report = f"حُذف {deleted_c} قناة و{deleted_r} رتبة."
            if failure:
                return await preview.edit(content=f"توقف المسح عند الفشل ({failure}). {report} لم يبدأ النسخ.")
            await preview.edit(content=f"اكتمل المسح: {report} يجري تطبيق النسخة المؤكدة مسبقاً.")
            await self.apply(ctx, snapshot(source), f"نسخة من {source.name}", preconfirmed=True, lock_held=True)
        finally:
            self.busy.discard(ctx.guild.id)
            builder.busy.discard(ctx.guild.id)


async def setup(bot: commands.Bot) -> None:
    await bot.add_cog(ReadyTemplates(bot))
