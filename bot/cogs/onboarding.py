"""Sends a setup message to whoever added the bot, with one-tap setup buttons."""
from __future__ import annotations

import asyncio
import logging
import os

import discord
from discord.ext import commands

log = logging.getLogger("ameer.onboarding")
SYSTEMS = {  # key: (name, emoji, setting, channel name, private)
    "welcome": ("الترحيب", "👋", "welcome_channel", "الترحيب", False),
    "logs": ("السجلات", "📖", "log_channel", "السجلات", True),
    "levels": ("المستويات", "🏅", "level_up_channel", "المستويات", False),
    "suggest": ("الاقتراحات", "💡", "suggest_channel", "الاقتراحات", False),
}


def site() -> str:
    return (os.getenv("ATLAS_SITE_URL") or "https://gg-atlas-bot.vercel.app").rstrip("/")


async def panel(bot: commands.Bot, guild: discord.Guild) -> tuple[discord.Embed, discord.ui.View]:
    data = await bot.db.settings(guild.id)
    done = {key for key, s in SYSTEMS.items() if data.get(s[2]) and guild.get_channel(int(data[s[2]]))}
    lines = [f"{'✅' if key in done else '•'} {s[1]} {s[0]}" for key, s in SYSTEMS.items()]
    config = await bot.db.get(0, "atlas_global") or {}

    def fill(text: str) -> str:
        return text.replace("{server}", guild.name).replace("{count}", str(guild.member_count or 0))

    intro = fill(config.get("join_text") or "أهلاً فيك. اختار الأنظمة اللي بدك إياها، وكل واحد بيعمل رومه وبيشتغل لحاله.")
    embed = discord.Embed(
        title=fill(config.get("join_title") or "ATLAS صار بـ {server}")[:256],
        description=intro + "\n\n"
        + "\n".join(lines) + f"\n\nشغّال {len(done)} من {len(SYSTEMS)} · أي إشي بتعدّله من لوحة التحكم",
        color=0xDFBD70,
    )
    embed.set_image(url=config.get("join_image") or os.getenv("ATLAS_BANNER_URL") or f"{site()}/media/atlas/atlas-mascot.webp")
    view = discord.ui.View(timeout=None)
    for key in SYSTEMS:
        view.add_item(SetupButton(guild.id, key, disabled=key in done))
    view.add_item(SetupButton(guild.id, "all", disabled=len(done) == len(SYSTEMS)))
    view.add_item(discord.ui.Button(label="لوحة التحكم", url=f"{site()}/dashboard/servers/{guild.id}"))
    return embed, view


async def send_setup_message(bot: commands.Bot, guild: discord.Guild, recipient: discord.abc.User | None) -> str:
    """Prefer a private setup message, then fall back to a visible server channel."""
    embed, view = await panel(bot, guild)
    if recipient is not None:
        try:
            await recipient.send(embed=embed, view=view)
            return "dm"
        except (discord.Forbidden, discord.HTTPException):
            log.info("Could not DM the bot adder in guild %s; trying a server channel", guild.id)

    # In a public fallback, be explicit: joining does not create/configure service
    # channels. An administrator must choose a setup button to do that.
    fallback = embed.copy()
    fallback.description = (
        f"وصل بوت ATLAS إلى سيرفر {guild.name} والخدمات جاهزة للإعداد.\n\n"
        "لم تُنشأ قنوات الخدمات تلقائياً. لبدء الإعداد، اضغط زر الخدمة المطلوبة "
        "أو «جهّز الكل»؛ يلزم أن يكون لديك Administrator، وأن يملك البوت إدارة القنوات.\n\n"
        f"{embed.description or ''}"
    )[:4096]

    channels = []
    if guild.system_channel is not None:
        channels.append(guild.system_channel)
    channels.extend(c for c in guild.text_channels if c not in channels)
    for channel in channels:
        perms = channel.permissions_for(guild.me) if guild.me else None
        if not perms or not (perms.view_channel and perms.send_messages):
            continue
        try:
            await channel.send(embed=fallback, view=view)
            return "channel"
        except (discord.Forbidden, discord.HTTPException):
            continue
    return "unavailable"


class SetupButton(discord.ui.DynamicItem[discord.ui.Button], template=r"atlas:setup:(?P<guild>\d+):(?P<key>\w+)"):
    def __init__(self, guild_id: int, key: str, disabled: bool = False) -> None:
        name, emoji = ("جهّز الكل", "⚡") if key == "all" else SYSTEMS[key][:2]
        style = discord.ButtonStyle.success if key == "all" else discord.ButtonStyle.primary
        super().__init__(discord.ui.Button(label=name, emoji=emoji, style=style, disabled=disabled,
                                           custom_id=f"atlas:setup:{guild_id}:{key}"))
        self.guild_id, self.key = guild_id, key

    @classmethod
    async def from_custom_id(cls, interaction, item, match):
        return cls(int(match["guild"]), match["key"])

    async def callback(self, interaction: discord.Interaction) -> None:
        await interaction.response.defer(ephemeral=True, thinking=True)
        bot = interaction.client
        guild = bot.get_guild(self.guild_id)
        try:
            member = guild and (guild.get_member(interaction.user.id) or await guild.fetch_member(interaction.user.id))
            if not member or not member.guild_permissions.administrator:
                await interaction.followup.send("هذا الزر لمديري السيرفر فقط.", ephemeral=True)
                return
            async with bot.get_cog("Onboarding").lock:
                for key in (SYSTEMS if self.key == "all" else [self.key]):
                    _, _, setting, channel_name, private = SYSTEMS[key]
                    current = await bot.db.get(guild.id, setting)
                    if current and guild.get_channel(int(current)):
                        continue
                    overwrites = {guild.default_role: discord.PermissionOverwrite(view_channel=False),
                                  guild.me: discord.PermissionOverwrite(view_channel=True)} if private else {}
                    channel = await guild.create_text_channel(channel_name, overwrites=overwrites)
                    await bot.db.set(guild.id, setting, channel.id)
            embed, view = await panel(bot, guild)
            await interaction.message.edit(embed=embed, view=view)
            await interaction.followup.send("تم التجهيز ✅", ephemeral=True)
        except discord.HTTPException:
            log.exception("Setup failed")
            await interaction.followup.send("تعذر التجهيز. تأكد أن البوت يملك صلاحية إدارة القنوات.", ephemeral=True)


class Onboarding(commands.Cog):
    def __init__(self, bot: commands.Bot) -> None:
        self.bot = bot
        self.lock = asyncio.Lock()

    @commands.Cog.listener()
    async def on_guild_join(self, guild: discord.Guild) -> None:
        adder = None
        try:
            await asyncio.sleep(3)  # the audit log entry can arrive a moment late
            async for entry in guild.audit_logs(limit=5, action=discord.AuditLogAction.bot_add):
                if entry.target and entry.target.id == self.bot.user.id:
                    adder = entry.user
                    break
        except discord.Forbidden:
            log.warning("Cannot inspect bot-add audit log for guild %s (View Audit Log permission unavailable)", guild.id)
        except discord.HTTPException as exc:
            log.warning("Audit-log lookup failed for guild %s (%s)", guild.id, type(exc).__name__)
        delivery = await send_setup_message(self.bot, guild, adder)
        if delivery == "unavailable":
            log.warning("Could not send a setup message by DM or in a server channel for guild %s", guild.id)
        else:
            log.info("Sent setup message via %s for guild %s", delivery, guild.id)


async def setup(bot: commands.Bot) -> None:
    bot.add_dynamic_items(SetupButton)
    await bot.add_cog(Onboarding(bot))
