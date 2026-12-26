from __future__ import annotations

import discord
from discord import app_commands
from discord.ext import commands

from .common import BRAND, make_embed

# يُبنى دليل المساعدة تلقائياً من الأوامر الفعلية، فلا يتأخر عنها أبداً.
CATEGORY_BY_COG = {
    "Moderation": ("🛡️", "الإدارة والإشراف"),
    "Security": ("🔐", "الحماية"),
    "Community": ("🌟", "المجتمع والتفاعل"),
    "Economy": ("🪙", "الاقتصاد والألعاب"),
    "Tickets": ("🎫", "التذاكر"),
    "Verification": ("✅", "التحقق والتقديمات"),
    "Applications": ("✅", "التحقق والتقديمات"),
    "EmojiManager": ("🎨", "الإيموجيات"),
    "Config": ("⚙️", "الإعدادات"),
    "Utility": ("🧰", "الأدوات"),
    "WelcomeEvents": ("👋", "الترحيب والمغادرة"),
    "Music": ("🎵", "الصوت"),
    "Studio": ("🏷️", "الرتب والمتجر والتصميم"),
    "Extras": ("🎲", "المرح والتذكيرات"),
    "Afk": ("💤", "الغياب والتواصل"),
    "Starboard": ("⭐", "لوحة النجوم"),
    "Streaks": ("🔥", "الستريك"),
    "Prison": ("🚔", "السجن والعقوبات"),
    "AutoReact": ("😀", "التفاعل التلقائي"),
    "MemberCounter": ("👥", "عداد الأعضاء"),
    "Schedule": ("📅", "الرسائل المجدولة"),
    "Birthdays": ("🎂", "أعياد الميلاد"),
    "Season": ("🏆", "المواسم الشهرية"),
    "Emergency": ("🚨", "وضع الطوارئ"),
    "WaitingRoom": ("🔊", "غرفة الانتظار الصوتية"),
    "VoiceSpeaker": ("🗣️", "الكلام بالصوت"),
    "AICog": ("🤖", "ATLAS AI"),
    "Help": ("📖", "المساعدة"),
}


def build_groups(command_list) -> dict[str, tuple[str, list[str]]]:
    groups: dict[str, tuple[str, list[str]]] = {}
    for command in sorted(command_list, key=lambda c: c.name):
        binding = getattr(command, "binding", None)
        emoji, label = CATEGORY_BY_COG.get(type(binding).__name__, ("🧩", "أخرى"))
        groups.setdefault(label, (emoji, []))[1].append(f"`/{command.name}` — {command.description}")
    return groups


def overview_embed(bot: commands.Bot, groups: dict, total: int) -> discord.Embed:
    embed = make_embed(
        "✦ ATLAS BOT ULTRA",
        "مركز ATLAS لإدارة السيرفر والحماية والتذاكر والمجتمع والذكاء الاصطناعي.\n"
        "اختر قسماً من القائمة لعرض الأوامر المتاحة وشرحها.",
        BRAND,
    )
    lines = [f"{emoji} **{label}** — {len(items)} أمر" for label, (emoji, items) in groups.items()]
    embed.add_field(name="الأقسام", value="\n".join(lines)[:1024], inline=False)
    embed.add_field(name="نظرة عامة", value=f"**{total}** أمر · **{len(bot.guilds)}** سيرفر", inline=False)
    if bot.user:
        embed.set_thumbnail(url=bot.user.display_avatar.url)
    return embed


def category_embed(label: str, emoji: str, lines: list[str]) -> discord.Embed:
    embed = make_embed(f"{emoji} {label}", f"{len(lines)} أمر في هذا القسم", BRAND)
    chunks: list[str] = []
    current: list[str] = []
    size = 0
    for line in lines:
        if current and size + len(line) + 1 > 1000:
            chunks.append("\n".join(current))
            current, size = [], 0
        current.append(line)
        size += len(line) + 1
    if current:
        chunks.append("\n".join(current))
    for index, text in enumerate(chunks, 1):
        embed.add_field(name="الأوامر" if index == 1 else "تابع الأوامر", value=text, inline=False)
    return embed


class HelpView(discord.ui.View):
    def __init__(self, bot: commands.Bot, groups: dict, total: int) -> None:
        super().__init__(timeout=180)
        self.bot = bot
        self.groups = groups
        self.total = total
        options = [discord.SelectOption(label="الرئيسية", value="__home__", emoji="✦", description="نظرة عامة على البوت")]
        for label, (emoji, items) in list(groups.items())[:24]:
            options.append(discord.SelectOption(label=label[:100], value=label, emoji=emoji, description=f"{len(items)} أمر"))
        select = discord.ui.Select(placeholder="اختر قسماً لعرض أوامره", options=options)

        async def on_select(interaction: discord.Interaction) -> None:
            value = select.values[0]
            if value == "__home__":
                embed = overview_embed(self.bot, self.groups, self.total)
            else:
                emoji, items = self.groups[value]
                embed = category_embed(value, emoji, items)
            await interaction.response.edit_message(embed=embed, view=self)

        select.callback = on_select
        self.add_item(select)


class Help(commands.Cog):
    def __init__(self, bot: commands.Bot) -> None:
        self.bot = bot

    @app_commands.command(name="help", description="عرض دليل أوامر ATLAS BOT ULTRA")
    async def help_command(self, interaction: discord.Interaction) -> None:
        commands_list = [c for c in self.bot.tree.get_commands() if isinstance(c, app_commands.Command)]
        groups = build_groups(commands_list)
        total = len(commands_list)
        view = HelpView(self.bot, groups, total)
        await interaction.response.send_message(embed=overview_embed(self.bot, groups, total), view=view, ephemeral=True)


async def setup(bot: commands.Bot) -> None:
    await bot.add_cog(Help(bot))
