from __future__ import annotations

import asyncio

import discord
from discord import app_commands
from discord.ext import commands

from emojis import e
from .common import FOOTER, SUCCESS, WARNING, make_embed

STAR = "⭐"


class Starboard(commands.Cog):
    def __init__(self, bot: commands.Bot) -> None:
        self.bot = bot
        # One lock serializes refreshes so two reactions at the same moment cannot post twice.
        self._lock = asyncio.Lock()

    @app_commands.command(name="starboard", description="ضبط لوحة النجوم: قناة النشر وعدد النجوم المطلوب")
    @app_commands.guild_only()
    @app_commands.checks.has_permissions(manage_guild=True)
    @app_commands.describe(
        channel="القناة التي تُنشر فيها الرسائل المميزة؛ اتركها فارغة للإيقاف",
        threshold="عدد النجوم المطلوب للنشر (من 1 إلى 20)",
    )
    async def starboard(
        self,
        interaction: discord.Interaction,
        channel: discord.TextChannel | None = None,
        threshold: app_commands.Range[int, 1, 20] = 3,
    ) -> None:
        guild_id = interaction.guild.id
        if channel is None:
            await self.bot.db.set(guild_id, "starboard_channel", None)
            await interaction.response.send_message(
                embed=make_embed(f"{e('moon')} لوحة النجوم متوقفة", "أُوقفت لوحة النجوم في هذا السيرفر.", WARNING),
                ephemeral=True,
            )
            return
        await self.bot.db.set(guild_id, "starboard_channel", channel.id)
        await self.bot.db.set(guild_id, "starboard_threshold", threshold)
        await interaction.response.send_message(
            embed=make_embed(
                f"{STAR} تم ضبط لوحة النجوم",
                f"**القناة:** {channel.mention}\n**الحد المطلوب:** {threshold} {STAR}",
                SUCCESS,
            ),
            ephemeral=True,
        )

    @commands.Cog.listener()
    async def on_raw_reaction_add(self, payload: discord.RawReactionActionEvent) -> None:
        if payload.guild_id and str(payload.emoji) == STAR:
            await self._refresh(payload.guild_id, payload.channel_id, payload.message_id)

    @commands.Cog.listener()
    async def on_raw_reaction_remove(self, payload: discord.RawReactionActionEvent) -> None:
        if payload.guild_id and str(payload.emoji) == STAR:
            await self._refresh(payload.guild_id, payload.channel_id, payload.message_id)

    async def _refresh(self, guild_id: int, channel_id: int, message_id: int) -> None:
        board_id = await self.bot.db.get(guild_id, "starboard_channel")
        if not board_id:
            return
        guild = self.bot.get_guild(guild_id)
        if guild is None or int(board_id) == channel_id:
            return
        source = guild.get_channel(channel_id) or guild.get_thread(channel_id)
        board = guild.get_channel(int(board_id))
        if not isinstance(source, (discord.TextChannel, discord.Thread)) or not isinstance(board, discord.TextChannel):
            return
        try:
            message = await source.fetch_message(message_id)
        except (discord.NotFound, discord.Forbidden, discord.HTTPException):
            return
        if message.author.bot:
            return
        stars = next((r.count for r in message.reactions if str(r.emoji) == STAR), 0)
        threshold = int(await self.bot.db.get(guild_id, "starboard_threshold") or 3)
        content = f"{STAR} **{stars}** • {source.mention}"

        async with self._lock:
            row = await self.bot.db.fetchone(
                "SELECT starboard_message_id FROM starboard_posts WHERE original_message_id=?", (message_id,)
            )
            if row is None:
                if stars < threshold:
                    return
                try:
                    posted = await board.send(
                        content=content, embed=self._embed(message, stars), allowed_mentions=discord.AllowedMentions.none()
                    )
                except (discord.Forbidden, discord.HTTPException):
                    return
                await self.bot.db.execute(
                    "INSERT INTO starboard_posts(original_message_id,guild_id,channel_id,starboard_message_id,stars) "
                    "VALUES(?,?,?,?,?)",
                    (message_id, guild_id, board.id, posted.id, stars),
                )
                return
            try:
                posted = await board.fetch_message(int(row["starboard_message_id"]))
                await posted.edit(content=content, embed=self._embed(message, stars))
            except (discord.NotFound, discord.Forbidden, discord.HTTPException):
                return
            await self.bot.db.execute("UPDATE starboard_posts SET stars=? WHERE original_message_id=?", (stars, message_id))

    @staticmethod
    def _embed(message: discord.Message, stars: int) -> discord.Embed:
        embed = discord.Embed(
            description=message.content[:1800] if message.content else None,
            color=WARNING,
            timestamp=message.created_at,
        )
        embed.set_author(name=message.author.display_name[:256], icon_url=message.author.display_avatar.url, url=message.jump_url)
        embed.add_field(name="المصدر", value=f"[الانتقال للرسالة]({message.jump_url})", inline=False)
        for attachment in message.attachments:
            if attachment.content_type and attachment.content_type.startswith("image/"):
                embed.set_image(url=attachment.url)
                break
        embed.set_footer(text=f"{STAR} {stars} • {FOOTER}")
        return embed


async def setup(bot: commands.Bot) -> None:
    await bot.add_cog(Starboard(bot))
