"""التفاعل التلقائي: البوت يضيف الإيموجيات اللي تحددها على كل رسالة في الروم المحدد."""
from __future__ import annotations

import asyncio
import logging

import discord
from discord import app_commands
from discord.ext import commands

from emojis import e
from .common import SUCCESS, WARNING, make_embed, send_error

log = logging.getLogger("ameer.autoreact")

MAX_PER_CHANNEL = 5
REACTION_DELAY = 0.35  # ديسكورد يحد سرعة التفاعلات، فنفصلها بفاصل بسيط


class AutoReact(commands.Cog):
    """ردود فعل تلقائية على رسائل روم محدد."""

    autoreact = app_commands.Group(
        name="autoreact",
        description="ردود فعل تلقائية على كل رسالة في روم معين",
        guild_only=True,
        default_permissions=discord.Permissions(manage_guild=True),
    )

    def __init__(self, bot: commands.Bot) -> None:
        self.bot = bot

    @staticmethod
    def _validate(guild: discord.Guild, raw: str) -> tuple[str | None, str | None]:
        """يرجّع (الإيموجي الصالح, None) أو (None, رسالة الخطأ)."""
        value = raw.strip()
        if not value:
            return None, "ارسل إيموجي."
        parsed = discord.PartialEmoji.from_str(value)
        if parsed.is_custom_emoji():
            if guild.get_emoji(parsed.id) is None:
                return None, "الإيموجي المخصص لازم يكون من هذا السيرفر."
            return value, None
        # الإيموجي الحقيقي ما يكون نص ASCII عادي؛ هذا يمنع كتابة كلمة بالخطأ.
        if value.isascii():
            return None, "ارسل إيموجي حقيقي، مو نص."
        return value, None

    @autoreact.command(name="add", description="إضافة إيموجي يتفاعل به البوت على كل رسالة في الروم")
    @app_commands.describe(channel="الروم المستهدف", emoji="الإيموجي (يقبل إيموجي من السيرفر أو عادي)")
    async def add(self, interaction: discord.Interaction, channel: discord.TextChannel, emoji: str) -> None:
        value, error = self._validate(interaction.guild, emoji)
        if error:
            await send_error(interaction, error)
            return
        current = await self.bot.db.fetchall(
            "SELECT emoji FROM autoreact WHERE guild_id=? AND channel_id=?",
            (interaction.guild.id, channel.id),
        )
        if any(row["emoji"] == value for row in current):
            await send_error(interaction, "هذا الإيموجي مضاف لهذا الروم من قبل.")
            return
        if len(current) >= MAX_PER_CHANNEL:
            await send_error(interaction, f"الحد الأقصى {MAX_PER_CHANNEL} إيموجيات لكل روم.")
            return
        await self.bot.db.execute(
            "INSERT INTO autoreact(guild_id,channel_id,emoji) VALUES(?,?,?)",
            (interaction.guild.id, channel.id, value),
        )
        await interaction.response.send_message(
            embed=make_embed(
                f"{e('circle_check')} تمت الإضافة",
                f"**الروم:** {channel.mention}\n**الإيموجي:** {value}",
                SUCCESS,
            ),
            ephemeral=True,
        )

    @autoreact.command(name="remove", description="حذف إيموجي من التفاعل التلقائي لروم")
    @app_commands.describe(channel="الروم", emoji="الإيموجي المراد حذفه؛ اتركه فارغاً لحذف كل الإيموجيات")
    async def remove(
        self, interaction: discord.Interaction, channel: discord.TextChannel, emoji: str | None = None
    ) -> None:
        if emoji is None:
            removed = await self.bot.db.execute(
                "DELETE FROM autoreact WHERE guild_id=? AND channel_id=?",
                (interaction.guild.id, channel.id),
            )
        else:
            removed = await self.bot.db.execute(
                "DELETE FROM autoreact WHERE guild_id=? AND channel_id=? AND emoji=?",
                (interaction.guild.id, channel.id, emoji.strip()),
            )
        if not removed:
            await send_error(interaction, "ما لقيت شي مضاف لهذا الروم.")
            return
        await interaction.response.send_message(
            embed=make_embed(f"{e('xmark')} تم الحذف", f"تم حذف {removed} من {channel.mention}.", WARNING),
            ephemeral=True,
        )

    @autoreact.command(name="list", description="عرض الرومات والإيموجيات المضافة للتفاعل التلقائي")
    async def list_all(self, interaction: discord.Interaction) -> None:
        rows = await self.bot.db.fetchall(
            "SELECT channel_id, emoji FROM autoreact WHERE guild_id=? ORDER BY channel_id, rowid",
            (interaction.guild.id,),
        )
        grouped: dict[int, list[str]] = {}
        for row in rows:
            grouped.setdefault(row["channel_id"], []).append(row["emoji"])
        text = "\n".join(f"<#{cid}> — {' '.join(items)}" for cid, items in grouped.items()) or (
            "ما في شي مضاف بعد. استخدم `/autoreact add`."
        )
        await interaction.response.send_message(
            embed=make_embed(f"{e('star')} التفاعل التلقائي", text, SUCCESS), ephemeral=True
        )

    @commands.Cog.listener()
    async def on_message(self, message: discord.Message) -> None:
        if message.author.bot or message.guild is None:
            return
        rows = await self.bot.db.fetchall(
            "SELECT emoji FROM autoreact WHERE guild_id=? AND channel_id=? ORDER BY rowid",
            (message.guild.id, message.channel.id),
        )
        for row in rows:
            try:
                await message.add_reaction(row["emoji"])
            except discord.HTTPException:
                log.warning("Auto-reaction %s failed in channel %s", row["emoji"], message.channel.id)
                continue
            await asyncio.sleep(REACTION_DELAY)


async def setup(bot: commands.Bot) -> None:
    await bot.add_cog(AutoReact(bot))
