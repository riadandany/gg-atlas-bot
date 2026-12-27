from __future__ import annotations

import os
import shutil
from pathlib import Path
import logging
from urllib.parse import urlparse

import discord
from discord import app_commands
from discord.ext import commands, tasks

from tts_rules import stations

from .common import send_error

FFMPEG_CONFIG = os.getenv("FFMPEG_PATH", "").strip()


def ffmpeg_path() -> str | None:
    if FFMPEG_CONFIG:
        configured = Path(FFMPEG_CONFIG)
        return str(configured) if configured.is_file() else shutil.which(FFMPEG_CONFIG)
    return shutil.which("ffmpeg")


log = logging.getLogger("ameer.music")


class Music(commands.GroupCog, group_name="music", group_description="أوامر تشغيل الصوت وإدارته"):
    """Basic direct-stream player; it intentionally does not scrape streaming platforms."""

    def __init__(self, bot: commands.Bot) -> None:
        self.bot = bot
        self.keep_radio.start()

    async def cog_unload(self) -> None:
        self.keep_radio.cancel()

    @tasks.loop(seconds=60)
    async def keep_radio(self) -> None:
        """24/7 radio: rejoins and restarts the first station when idle."""
        for guild in self.bot.guilds:
            try:
                if not await self.bot.db.get(guild.id, "radio_247"):
                    continue
                channel = guild.get_channel(await self.bot.db.get(guild.id, "radio_channel") or 0)
                found = stations(await self.bot.db.get(guild.id, "radio_stations"))
                voice = guild.voice_client
                if not channel or not found or (voice and (voice.channel != channel or voice.is_playing() or voice.is_paused())):
                    continue
                if not voice or not voice.is_connected():
                    voice = await channel.connect(self_deaf=True)
                voice.play(self._stream(next(iter(found.values()))))
            except Exception:
                log.warning("Radio 24/7 failed in guild %s", guild.id, exc_info=True)

    @keep_radio.before_loop
    async def before_radio(self) -> None:
        await self.bot.wait_until_ready()

    def _stream(self, url: str) -> discord.FFmpegPCMAudio:
        return discord.FFmpegPCMAudio(
            url, executable=ffmpeg_path(), options="-vn",
            before_options="-protocol_whitelist http,https,tcp,tls,crypto -reconnect 1 -reconnect_streamed 1 -reconnect_delay_max 5")

    @app_commands.command(name="radio", description="تشغيل محطة من محطات السيرفر")
    @app_commands.guild_only()
    async def radio(self, interaction: discord.Interaction, station: str | None = None) -> None:
        found = stations(await self.bot.db.get(interaction.guild.id, "radio_stations"))
        if station not in found:
            return await send_error(interaction, "المحطات: " + (" • ".join(found) or "أضفها من لوحة التحكم."))
        await self.play.callback(self, interaction, found[station])

    async def _voice_check(self, interaction: discord.Interaction) -> discord.VoiceChannel | discord.StageChannel | None:
        if not isinstance(interaction.user, discord.Member) or not interaction.user.voice:
            await send_error(interaction, "ادخل روم صوتي أولاً.")
            return None
        return interaction.user.voice.channel

    @app_commands.command(name="join", description="إدخال البوت إلى الروم الصوتي الخاص بك")
    @app_commands.guild_only()
    async def join(self, interaction: discord.Interaction) -> None:
        channel = await self._voice_check(interaction)
        if channel is None:
            return
        await interaction.response.defer()
        try:
            voice = interaction.guild.voice_client
            if voice is not None and voice.is_connected():
                if voice.channel.id != channel.id:
                    await voice.move_to(channel)
            else:
                await channel.connect()
        except (RuntimeError, discord.opus.OpusNotLoaded) as exc:
            return await send_error(interaction, "مكتبات الصوت غير مثبتة على الاستضافة. أعد تثبيت متطلبات requirements.txt وتأكد من وجود libopus.")
        except (discord.Forbidden, discord.HTTPException) as exc:
            return await send_error(interaction, f"تعذر دخول الروم الصوتي: {type(exc).__name__}.")
        await interaction.followup.send(f"🔊 دخلت {channel.mention}.")

    @app_commands.command(name="leave", description="إخراج البوت من الروم الصوتي")
    @app_commands.guild_only()
    async def leave(self, interaction: discord.Interaction) -> None:
        voice = interaction.guild.voice_client
        if not voice:
            return await interaction.response.send_message("أنا لست في روم صوتي.", ephemeral=True)
        await voice.disconnect(force=True)
        await interaction.response.send_message("👋 خرجت من الروم الصوتي.")

    @app_commands.command(name="play", description="تشغيل رابط بث صوتي مباشر يدعمه FFmpeg")
    @app_commands.guild_only()
    async def play(self, interaction: discord.Interaction, url: str) -> None:
        channel = await self._voice_check(interaction)
        if channel is None:
            return
        parsed = urlparse(url)
        if parsed.scheme not in {"http", "https"} or not parsed.netloc:
            return await send_error(interaction, "أرسل رابط بث مباشر يبدأ بـ https:// أو http://.")
        ffmpeg = ffmpeg_path()
        if not ffmpeg:
            return await send_error(interaction, "FFmpeg غير مثبت على الاستضافة؛ يلزم تثبيته لتشغيل الروابط.")
        if not discord.opus.is_loaded():
            return await send_error(interaction, "مكتبات الصوت غير مكتملة على الاستضافة؛ تحقق من PyNaCl وlibopus.")
        await interaction.response.defer()
        try:
            voice = interaction.guild.voice_client
            if voice is None or not voice.is_connected():
                voice = await channel.connect()
            if voice.channel.id != channel.id:
                return await interaction.followup.send("يجب أن تكون في نفس الروم الصوتي الموجود فيه البوت.", ephemeral=True)
            if voice.is_playing() or voice.is_paused():
                voice.stop()
            source = discord.FFmpegPCMAudio(
                url,
                executable=ffmpeg,
                before_options="-protocol_whitelist http,https,tcp,tls,crypto -reconnect 1 -reconnect_streamed 1 -reconnect_delay_max 5",
                options="-vn",
            )
            voice.play(source)
            await interaction.followup.send("🎶 بدأ تشغيل رابط البث المباشر.")
        except (RuntimeError, discord.opus.OpusNotLoaded):
            await interaction.followup.send("مكتبات الصوت غير مثبتة على الاستضافة. ثبّت متطلبات الصوت وlibopus.", ephemeral=True)
        except (discord.ClientException, discord.Forbidden, discord.HTTPException, OSError) as exc:
            await interaction.followup.send(
                f"تعذر التشغيل ({type(exc).__name__}). تأكد من تثبيت FFmpeg وPyNaCl وأن الرابط بث صوتي مباشر.",
                ephemeral=True,
            )

    @app_commands.command(name="stop", description="إيقاف الصوت الحالي")
    @app_commands.guild_only()
    async def stop(self, interaction: discord.Interaction) -> None:
        voice = interaction.guild.voice_client
        if not voice or not voice.is_playing():
            return await interaction.response.send_message("لا يوجد صوت يعمل حالياً.", ephemeral=True)
        voice.stop()
        await interaction.response.send_message("⏹️ تم إيقاف التشغيل.")

    @app_commands.command(name="pause", description="إيقاف الصوت مؤقتاً")
    @app_commands.guild_only()
    async def pause(self, interaction: discord.Interaction) -> None:
        voice = interaction.guild.voice_client
        if not voice or not voice.is_playing():
            return await interaction.response.send_message("لا يوجد صوت يعمل حالياً.", ephemeral=True)
        voice.pause()
        await interaction.response.send_message("⏸️ تم الإيقاف المؤقت.")

    @app_commands.command(name="resume", description="استئناف الصوت")
    @app_commands.guild_only()
    async def resume(self, interaction: discord.Interaction) -> None:
        voice = interaction.guild.voice_client
        if not voice or not voice.is_paused():
            return await interaction.response.send_message("الصوت ليس متوقفاً مؤقتاً.", ephemeral=True)
        voice.resume()
        await interaction.response.send_message("▶️ تم استئناف التشغيل.")


async def setup(bot: commands.Bot) -> None:
    await bot.add_cog(Music(bot))
