"""Apply an official Discord server template. Adds only; never deletes what existed."""
import logging

import discord
from discord import app_commands
from discord.ext import commands

from template_rules import parse_code, safe_bits

log = logging.getLogger("ameer.templates")


class Confirm(discord.ui.View):
    def __init__(self, owner_id: int) -> None:
        super().__init__(timeout=90)
        self.owner_id, self.ok = owner_id, False

    async def interaction_check(self, interaction: discord.Interaction) -> bool:
        if interaction.user.id != self.owner_id:
            await interaction.response.send_message("هذا التأكيد لصاحب الطلب فقط.", ephemeral=True)
            return False
        return True

    @discord.ui.button(label="تأكيد التطبيق", style=discord.ButtonStyle.success)
    async def yes(self, interaction: discord.Interaction, _) -> None:
        self.ok = True
        await interaction.response.edit_message(content="⏳ جارٍ التطبيق...", view=None)
        self.stop()

    @discord.ui.button(label="إلغاء", style=discord.ButtonStyle.secondary)
    async def no(self, interaction: discord.Interaction, _) -> None:
        await interaction.response.edit_message(content="أُلغي تطبيق القالب.", view=None)
        self.stop()


class Templates(commands.Cog):
    def __init__(self, bot: commands.Bot) -> None:
        self.bot, self.busy = bot, set()

    async def cog_check(self, ctx: commands.Context) -> bool:
        return ctx.guild is not None and ctx.author.id == ctx.guild.owner_id

    @commands.command(name="template", aliases=["قالب"])
    async def template(self, ctx: commands.Context, link: str) -> None:
        code = parse_code(link)
        if not code:
            return await ctx.reply("الرابط غير صحيح. مثال: https://discord.new/xxxx")
        if ctx.guild.id in self.busy:
            return await ctx.reply("يوجد تطبيق قيد التنفيذ.")
        self.busy.add(ctx.guild.id)
        try:
            data = (await self.bot.http.get_template(code))["serialized_source_guild"]
            roles = [r for r in data.get("roles", []) if r["name"] != "@everyone"]
            channels = data.get("channels", [])
            view = Confirm(ctx.author.id)
            message = await ctx.reply(f"القالب: **{len(roles)}** رتبة و**{len(channels)}** قناة. الموجود بنفس الاسم لن يتكرر ولن يُحذف شيء.", view=view)
            await view.wait()
            if not view.ok:
                return await message.edit(content="أُلغي.", view=None)
            done, failed = await self.build(ctx.guild, data)
            await message.edit(content=f"✅ أُنشئ {done} عنصرًا، وتعذر {failed}.\nللتراجع: `@{self.bot.user.name} template_undo`")
        except discord.HTTPException:
            log.exception("Template failed in guild %s", ctx.guild.id)
            await ctx.reply("تعذر جلب القالب أو تطبيقه. تأكد من الرابط وصلاحيات البوت.")
        finally:
            self.busy.discard(ctx.guild.id)

    @app_commands.command(name="apply-template", description="معاينة رمز قالب Discord وتأكيد تطبيقه")
    @app_commands.guild_only()
    @app_commands.describe(code="رمز القالب مثل j5hkSAbmYbSr أو رابط discord.new")
    async def apply_template(self, interaction: discord.Interaction, code: app_commands.Range[str, 2, 100]) -> None:
        parsed = parse_code(code)
        if not parsed:
            return await interaction.response.send_message("الرمز غير صالح. أدخل رمزاً مثل `j5hkSAbmYbSr` أو رابط discord.new.", ephemeral=True)
        guild = interaction.guild
        if guild is None:
            return await interaction.response.send_message("هذا الأمر يعمل داخل السيرفر فقط.", ephemeral=True)
        if guild.owner_id != interaction.user.id:
            return await interaction.response.send_message("تطبيق القالب متاح لمالك السيرفر فقط.", ephemeral=True)
        if guild.id in self.busy:
            return await interaction.response.send_message("يوجد تطبيق قالب قيد التنفيذ حالياً.", ephemeral=True)
        self.busy.add(guild.id)
        try:
            data = (await self.bot.http.get_template(parsed))["serialized_source_guild"]
            roles = [r for r in data.get("roles", []) if r.get("name") != "@everyone"]
            channels = data.get("channels", [])
            view = Confirm(interaction.user.id)
            await interaction.response.send_message(
                f"القالب `{parsed}` يحتوي **{len(roles)}** رتبة و**{len(channels)}** قناة. "
                "لن يُحذف أي شيء موجود. هل تريد تفعيل هذا القالب؟", view=view, ephemeral=True)
            message = await interaction.original_response()
            timed_out = await view.wait()
            if not view.ok:
                if timed_out:
                    await message.edit(content="انتهت مهلة التأكيد؛ لم يتم تطبيق القالب.", view=None)
                return
            done, failed = await self.build(guild, data)
            await message.edit(content=f"✅ اكتمل تطبيق القالب: أُنشئ {done} عنصرًا، وتعذر {failed}. لم يُحذف محتوى موجود.", view=None)
        except (discord.HTTPException, KeyError, TypeError):
            log.exception("Slash template failed in guild %s", guild.id)
            if interaction.response.is_done():
                await interaction.followup.send("تعذر جلب القالب أو تطبيقه. تحقق من الرمز وصلاحيات البوت.", ephemeral=True)
            else:
                await interaction.response.send_message("تعذر جلب القالب أو تطبيقه. تحقق من الرمز وصلاحيات البوت.", ephemeral=True)
        finally:
            self.busy.discard(guild.id)

    async def build(self, guild: discord.Guild, data: dict) -> tuple[int, int]:
        allowed = guild.me.guild_permissions.value
        roles, categories, created, failed = {0: guild.default_role}, {}, [], 0

        async def save() -> None:
            await self.bot.db.set(guild.id, "template_last", created)

        # New roles are placed at the bottom, so create from highest to lowest.
        for raw in reversed(data.get("roles", [])):
            if raw["name"] == "@everyone":
                continue
            role = discord.utils.get(guild.roles, name=raw["name"])
            if role is None:
                try:
                    role = await guild.create_role(
                        name=raw["name"], hoist=raw.get("hoist", False), mentionable=raw.get("mentionable", False),
                        colour=discord.Colour(raw.get("color", 0)),
                        permissions=discord.Permissions(safe_bits(raw.get("permissions"), allowed)))
                    created.append(["role", role.id])
                    await save()
                except discord.HTTPException:
                    failed += 1
                    continue
            roles[raw["id"]] = role

        ordered = sorted(data.get("channels", []), key=lambda c: (c["type"] != 4, c.get("position", 0)))
        for raw in ordered:
            kind, name = raw["type"], raw["name"]
            parent = categories.get(raw.get("parent_id"))
            existing = discord.utils.find(
                lambda c: c.name == name and (isinstance(c, discord.CategoryChannel) if kind == 4 else c.category == parent),
                guild.channels)
            if existing:
                if kind == 4:
                    categories[raw["id"]] = existing
                continue
            overwrites = {
                roles[o["id"]]: discord.PermissionOverwrite.from_pair(
                    discord.Permissions(safe_bits(o.get("allow"), allowed)),
                    discord.Permissions(safe_bits(o.get("deny"), allowed)))
                for o in raw.get("permission_overwrites", []) if o.get("id") in roles}
            try:
                if kind == 4:
                    channel = categories[raw["id"]] = await guild.create_category(name, overwrites=overwrites)
                elif kind in (2, 13):
                    channel = await guild.create_voice_channel(name, category=parent, overwrites=overwrites)
                elif kind == 15:
                    channel = await guild.create_forum(name, category=parent, overwrites=overwrites)
                else:
                    channel = await guild.create_text_channel(name, category=parent, overwrites=overwrites, topic=raw.get("topic") or "")
                created.append(["channel", channel.id])
                await save()
            except discord.HTTPException:
                failed += 1
        return len(created), failed

    @commands.command(name="template_undo", aliases=["تراجع_القالب"])
    async def undo(self, ctx: commands.Context) -> None:
        items = await self.bot.db.get(ctx.guild.id, "template_last") or []
        if not items:
            return await ctx.reply("لا يوجد قالب للتراجع عنه.")
        view = Confirm(ctx.author.id)
        message = await ctx.reply(f"سيُحذف {len(items)} عنصرًا أنشأها آخر قالب، مع أي رسائل كُتبت فيها.", view=view)
        await view.wait()
        if not view.ok:
            return await message.edit(content="أُلغي.", view=None)
        left = []
        for kind, ident in reversed(items):
            target = ctx.guild.get_role(ident) if kind == "role" else ctx.guild.get_channel(ident)
            try:
                if target:
                    await target.delete()
            except discord.HTTPException:
                left.append([kind, ident])
        await self.bot.db.set(ctx.guild.id, "template_last", left[::-1])
        await message.edit(content=f"تم التراجع. تعذر حذف {len(left)}.")


async def setup(bot: commands.Bot) -> None:
    await bot.add_cog(Templates(bot))
