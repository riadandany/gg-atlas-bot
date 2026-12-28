"""Setup wizard with a completion score, ready themes and a searchable command guide."""
import io

import discord
from discord import app_commands
from discord.ext import commands

import emojis
from setup_rules import THEMES, guide, progress

CHANNELS = (("welcome_channel", "الترحيب", False), ("log_channel", "السجلات", True),
            ("application_review_channel", "التقديمات", True), ("notify_channel", "ملخص-atlas", True))


class Wizard(discord.ui.View):
    def __init__(self, cog: "SetupCenter", guild: discord.Guild) -> None:
        super().__init__(timeout=300)
        self.cog, self.guild = cog, guild

    async def interaction_check(self, interaction: discord.Interaction) -> bool:
        if interaction.user.id == self.guild.owner_id:
            return True
        await interaction.response.send_message("الأزرار لمالك السيرفر.", ephemeral=True)
        return False

    @discord.ui.button(label="أنشئ القنوات الناقصة", style=discord.ButtonStyle.success)
    async def create(self, interaction: discord.Interaction, _) -> None:
        await interaction.response.defer()
        db, guild = self.cog.bot.db, self.guild
        for key, name, private in CHANNELS:
            if await db.get(guild.id, key):
                continue
            hidden = {guild.default_role: discord.PermissionOverwrite(view_channel=False),
                      guild.me: discord.PermissionOverwrite(view_channel=True, send_messages=True)} if private else {}
            try:
                channel = discord.utils.get(guild.text_channels, name=name) or await guild.create_text_channel(name, overwrites=hidden)
            except discord.HTTPException:
                return await interaction.followup.send("يحتاج البوت صلاحية إدارة القنوات.", ephemeral=True)
            await db.set(guild.id, key, channel.id)
        await interaction.edit_original_response(embed=await self.cog.summary(guild))

    @discord.ui.button(label="فعّل الحماية الأساسية", style=discord.ButtonStyle.primary)
    async def protect(self, interaction: discord.Interaction, _) -> None:
        await interaction.response.defer()
        for key in ("anti_link", "anti_spam", "anti_raid"):
            await self.cog.bot.db.set(self.guild.id, key, True)
        await interaction.edit_original_response(embed=await self.cog.summary(self.guild))


class SetupCenter(commands.Cog):
    def __init__(self, bot: commands.Bot) -> None:
        self.bot = bot

    async def cog_check(self, ctx: commands.Context) -> bool:
        return ctx.guild is not None and ctx.author.guild_permissions.manage_guild

    async def summary(self, guild: discord.Guild) -> discord.Embed:
        score, missing = progress(await self.bot.db.settings(guild.id))
        bar = "▰" * (score // 10) + "▱" * (10 - score // 10)
        text = f"**{score}%** {bar}\n\n" + ("\n".join(f"▫️ {m}" for m in missing) or "✅ كل شيء مفعّل.")
        return discord.Embed(title="تجهيز السيرفر", description=text, colour=0xD8B566)

    @commands.command(name="wizard", aliases=["إعداد"])
    async def wizard(self, ctx: commands.Context) -> None:
        await ctx.reply(embed=await self.summary(ctx.guild), view=Wizard(self, ctx.guild))

    @commands.command(name="theme", aliases=["ثيم"])
    async def theme(self, ctx: commands.Context, key: str = "") -> None:
        if key not in THEMES:
            return await ctx.reply("الثيمات: " + " • ".join(f"`{k}` {v[0]}" for k, v in THEMES.items()))
        title, color, style = THEMES[key]
        card = await self.bot.db.get(ctx.guild.id, "welcome_card") or {}
        await self.bot.db.set(ctx.guild.id, "brand_color", color)
        await self.bot.db.set(ctx.guild.id, "welcome_card", {**card, "style": style, "color": color})
        emojis.set_guild_style(ctx.guild.id, color, await self.bot.db.get(ctx.guild.id, "emoji_map"))
        await ctx.reply(f"✅ طُبّق ثيم **{title}**.")

    @commands.command(name="commands", aliases=["دليل"])
    async def command_guide(self, ctx: commands.Context) -> None:
        rows = [(f"/{c.qualified_name}", c.description) for c in self.bot.tree.walk_commands() if isinstance(c, app_commands.Command)]
        rows += [(f"@ATLAS {c.name}", c.cog_name or "") for c in self.bot.commands]
        await ctx.reply("دليل الأوامر، نزّله وافتحه:", file=discord.File(io.BytesIO(guide(sorted(rows)).encode()), "atlas-commands.html"))


async def setup(bot: commands.Bot) -> None:
    await bot.add_cog(SetupCenter(bot))
