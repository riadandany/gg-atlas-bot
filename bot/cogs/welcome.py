from __future__ import annotations

import asyncio
from pathlib import Path
import logging
from io import BytesIO

import discord
from discord.ext import commands

from visuals import PIL_OK, render_welcome_card
from .common import SUCCESS, assignable_role, log_event, make_embed

log = logging.getLogger("ameer.welcome")


BACKGROUNDS = Path(__file__).resolve().parents[1] / "data" / "welcome_bg"


def render_goodbye_template(template: str, member: discord.Member) -> str:
    guild = member.guild
    count = str(guild.member_count or 0)
    for name, value in (
        ("user", member.mention), ("username", discord.utils.escape_markdown(member.display_name)),
        ("server", discord.utils.escape_markdown(guild.name)), ("date", f"{discord.utils.utcnow():%Y-%m-%d}"),
        ("created", f"{member.created_at:%Y-%m-%d}"), ("boosts", str(guild.premium_subscription_count or 0)),
        ("count", count), ("member_count", count),
    ):
        template = template.replace("{" + name + "}", value)
    return template


def background_of(guild_id: int) -> bytes | None:
    """The card background uploaded from the website, if any."""
    path = BACKGROUNDS / f"{guild_id}.jpg"
    return path.read_bytes() if path.is_file() else None


async def make_welcome_image(member: discord.Member, config: dict | None = None) -> discord.File | None:
    """Return the welcome card, or None when Pillow is missing or rendering fails (a text message is sent instead)."""
    if not PIL_OK:
        return None
    avatar_data: bytes | None = None
    try:
        avatar_data = await member.display_avatar.with_size(256).read()
    except (discord.HTTPException, OSError):
        avatar_data = None
    try:
        card = await asyncio.to_thread(
            render_welcome_card,
            member.display_name,
            member.guild.name,
            member.guild.member_count or 0,
            avatar_data,
            background_of(member.guild.id),
            (config or {}).get("welcome_card"),
        )
    except Exception:
        log.exception("Welcome card rendering failed")
        return None
    return discord.File(BytesIO(card), filename="atlas-welcome.png")


class WelcomeEvents(commands.Cog):
    def __init__(self, bot: commands.Bot) -> None:
        self.bot = bot

    async def render_text(self, member: discord.Member, key: str, default: str) -> str:
        guild = member.guild
        text = str(await self.bot.db.get(guild.id, key) or default)
        count = str(guild.member_count or 0)
        for name, value in (
            ("user", member.mention), ("username", discord.utils.escape_markdown(member.display_name)),
            ("server", discord.utils.escape_markdown(guild.name)), ("date", f"{discord.utils.utcnow():%Y-%m-%d}"),
            ("created", f"{member.created_at:%Y-%m-%d}"), ("boosts", str(guild.premium_subscription_count or 0)),
            ("count", count), ("member_count", count),
        ):
            text = text.replace("{" + name + "}", value)
        return text

    async def send_dm(self, member: discord.Member) -> bool:
        guild = member.guild
        settings = await self.bot.db.settings(guild.id)
        if not settings.get("dm_welcome"):
            return False
        embed = make_embed(f"👋 أهلاً بك في {guild.name}"[:256],
                           (await self.render_text(member, "dm_welcome_text", "سعداء بانضمامك إلى {server}!"))[:4000], SUCCESS)
        extra = {"embed": embed}
        if settings.get("dm_welcome_image"):
            file = await make_welcome_image(member, settings)
            if file:
                embed.set_image(url="attachment://atlas-welcome.png")
                extra["file"] = file
        link = str(settings.get("dm_welcome_link") or "").strip()
        if link.startswith("https://") and len(link) <= 512:
            view = discord.ui.View()
            view.add_item(discord.ui.Button(label=str(settings.get("dm_welcome_button") or "افتح الرابط")[:80], url=link))
            extra["view"] = view
        try:
            await member.send(**extra)
            return True
        except discord.HTTPException:
            return False  # closed DMs are normal

    @commands.command(name="welcome_test", aliases=["تجربة_الترحيب"])
    @commands.guild_only()
    @commands.has_permissions(manage_guild=True)
    async def welcome_test(self, ctx: commands.Context) -> None:
        sent = await self.send_dm(ctx.author)
        file = await make_welcome_image(ctx.author, await self.bot.db.settings(ctx.guild.id))
        note = "وصلتك رسالة الخاص." if sent else "لم تُرسل رسالة الخاص (الخيار مطفأ أو الخاص مغلق)."
        await ctx.reply(note, **({"file": file} if file else {}))

    @commands.Cog.listener()
    async def on_member_join(self, member: discord.Member) -> None:
        if member.bot:
            return
        guild = member.guild
        role_id = await self.bot.db.get(guild.id, "autorole_id")
        if role_id:
            role = guild.get_role(int(role_id))
            if role and assignable_role(guild, role):
                try:
                    await member.add_roles(role, reason="ATLAS Auto Role")
                except (discord.Forbidden, discord.HTTPException):
                    await log_event(self.bot, guild, f"⚠️ تعذر إعطاء الرتبة التلقائية {role.mention} لـ {member.mention}.")

        await self.send_dm(member)

        channel_id = await self.bot.db.get(guild.id, "welcome_channel")
        channel = guild.get_channel(int(channel_id)) if channel_id else None
        if isinstance(channel, discord.TextChannel):
            content = await self.render_text(member, "welcome_text", "أهلاً {user} في {server}!")
            try:
                file = await make_welcome_image(member, await self.bot.db.settings(guild.id)) if await self.bot.db.get(guild.id, "welcome_image") else None
                if file:
                    embed = make_embed("✨ عضو جديد انضم إلينا", content, SUCCESS)
                    embed.set_image(url="attachment://atlas-welcome.png")
                    embed.set_thumbnail(url=member.display_avatar.url)
                    await channel.send(
                        content=member.mention,
                        embed=embed,
                        file=file,
                        allowed_mentions=discord.AllowedMentions(users=[member]),
                    )
                else:
                    await channel.send(content, allowed_mentions=discord.AllowedMentions(users=[member]))
            except (discord.Forbidden, discord.HTTPException):
                await log_event(self.bot, guild, "⚠️ تعذر إرسال رسالة الترحيب؛ افحص صلاحيات القناة.")

        await log_event(self.bot, guild, f"📥 انضم {member.mention} (`{member.id}`). العدد الآن: {guild.member_count}.")

    @commands.Cog.listener()
    async def on_member_remove(self, member: discord.Member) -> None:
        guild = member.guild
        channel_id = await self.bot.db.get(guild.id, "goodbye_channel")
        channel = guild.get_channel(int(channel_id)) if channel_id else None
        if isinstance(channel, discord.TextChannel):
            template = str(await self.bot.db.get(guild.id, "goodbye_text") or "غادر {user} السيرفر.")
            content = render_goodbye_template(template, member)
            try:
                await channel.send(content, allowed_mentions=discord.AllowedMentions.none())
            except (discord.Forbidden, discord.HTTPException):
                pass
        await log_event(self.bot, guild, f"📤 غادر {member} (`{member.id}`).")


async def setup(bot: commands.Bot) -> None:
    await bot.add_cog(WelcomeEvents(bot))
