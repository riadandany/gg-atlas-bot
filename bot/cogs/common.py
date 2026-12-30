from __future__ import annotations

import discord
from discord import app_commands

from emojis import e

# لوحة ألوان موحّدة: ذهبي فاخر للهوية، وألوان واضحة للحالات.
GOLD = 0xC9A84C
CHAMPAGNE = 0xF3E5B5
BRAND = GOLD
SUCCESS = 0x3DD68C
WARNING = 0xF5C542
DANGER = 0xF0524F
INFO = 0x5B8CFF
FOOTER = "ATLAS BOT ULTRA • ✦"


def admin() -> app_commands.check:
    return app_commands.checks.has_permissions(manage_guild=True)


def assignable_role(guild, role) -> bool:
    """Only permit ordinary roles below the bot for automated assignment."""
    me = getattr(guild, "me", None)
    return bool(
        me is not None
        and not role.is_default()
        and not role.managed
        and not role.permissions.administrator
        and role < me.top_role
    )


def complaint_channel_is_private(guild, channel) -> bool:
    """Require the complaint channel to be hidden from @everyone."""
    try:
        return channel.permissions_for(guild.default_role).view_channel is False
    except (AttributeError, TypeError):
        return False


def trim(text: object, limit: int) -> str:
    value = str(text)
    return value if len(value) <= limit else value[: max(0, limit - 1)] + "…"


def humanize(seconds: float) -> str:
    seconds = int(max(0, seconds))
    if seconds < 60:
        return "أقل من دقيقة"
    minutes = seconds // 60
    if minutes < 60:
        return f"{minutes} دقيقة"
    hours, minutes = divmod(minutes, 60)
    if hours < 24:
        return f"{hours} ساعة" + (f" و{minutes} دقيقة" if minutes else "")
    days, hours = divmod(hours, 24)
    return f"{days} يوم" + (f" و{hours} ساعة" if hours else "")


async def log_event(bot, guild: discord.Guild, message: str, *, embed: discord.Embed | None = None) -> None:
    channel_id = await bot.db.get(guild.id, "log_channel")
    if not channel_id:
        return
    channel = guild.get_channel(int(channel_id))
    if channel is None:
        return
    try:
        if message and embed is None:
            embed = make_embed(f"{e('bell')} سجل السيرفر", trim(message, 3900), BRAND)
            message = ""
        await channel.send(content=message[:1900] if message else None, embed=embed)
    except (discord.Forbidden, discord.HTTPException):
        return


async def send_error(interaction: discord.Interaction, message: str) -> None:
    if interaction.response.is_done():
        await interaction.followup.send(message, ephemeral=True)
    else:
        await interaction.response.send_message(message, ephemeral=True)


def can_moderate(interaction: discord.Interaction, member: discord.Member) -> tuple[bool, str]:
    guild = interaction.guild
    actor = interaction.user
    me = guild.me if guild else None
    if guild is None or not isinstance(actor, discord.Member):
        return False, "هذا الأمر متاح داخل السيرفر فقط."
    if member.id == guild.owner_id:
        return False, "لا يمكن تنفيذ هذا الإجراء على مالك السيرفر."
    if member.id == actor.id:
        return False, "لا يمكنك تنفيذ هذا الإجراء على نفسك."
    if actor.id != guild.owner_id and member.top_role >= actor.top_role:
        return False, "رتبة العضو مساوية لرتبتك أو أعلى منك."
    if me and member.top_role >= me.top_role:
        return False, "رتبة العضو أعلى من رتبة البوت؛ ارفع رتبة البوت فوقها."
    return True, ""


def member_is_staff(member: discord.Member, support_role_id: int | None = None) -> bool:
    # Administrators bypass private-channel overwrites; other staff need the configured support role.
    if member.guild_permissions.administrator:
        return True
    return bool(support_role_id and any(r.id == int(support_role_id) for r in member.roles))


def make_embed(title: str, description: str = "", color: int = BRAND) -> discord.Embed:
    embed = discord.Embed(
        title=trim(title, 256),
        description=trim(description, 4096) if description else None,
        color=color,
        timestamp=discord.utils.utcnow(),
    )
    embed.set_footer(text=FOOTER)
    return embed
