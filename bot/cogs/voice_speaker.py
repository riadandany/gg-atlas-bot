"""القراءة بالصوت عبر Groq (Orpheus العربي) مع بديل مجاني (edge-tts).

Groq يحتاج GROQ_API_KEY وقبول شروط نموذج canopylabs/orpheus-arabic-saudi.
إذا المفتاح ناقص أو Groq فشل، يشتغل الصوت المجاني بدون مفاتيح
(TTS_VOICE اختياري، الافتراضي ar-JO-TaimNeural).
"""
from __future__ import annotations

import asyncio
import logging
import os
import shutil
import tempfile
import time

import aiohttp
import discord
from discord import app_commands
from discord.ext import commands

from ai_core import AIError, DEFAULT_MODEL, reply
from tts_rules import audio_suffix, chunks, complete_audio_future
from .common import DANGER, SUCCESS, WARNING, make_embed, send_error

log = logging.getLogger("ameer.voice_speaker")

TTS_URL = "https://api.groq.com/openai/v1/audio/speech"
TTS_MODEL = "canopylabs/orpheus-arabic-saudi"
DEFAULT_FREE_VOICE = "ar-JO-TaimNeural"  # عربي أردني
MAX_SPEAK_CHARS = 500
MAX_ANSWER_CHARS = 600  # الرد الصوتي أقصر، حتى ما يطوّل الكلام
PLAY_TIMEOUT = 90
QUEUE_WAIT = 60


class SpeakError(Exception):
    """خطأ يُعرض للمستخدم بشكل مفهوم."""


class VoiceSpeaker(commands.GroupCog, group_name="voice", group_description="التحدث بالصوت والرد الصوتي"):
    def __init__(self, bot: commands.Bot) -> None:
        self.bot = bot
        self._session: aiohttp.ClientSession | None = None
        self._locks: dict[int, asyncio.Lock] = {}
        self._last: dict[tuple[int, int], float] = {}

    async def cog_load(self) -> None:
        self._session = aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=60, connect=15))

    async def cog_unload(self) -> None:
        if self._session and not self._session.closed:
            await self._session.close()

    def _lock(self, guild_id: int) -> asyncio.Lock:
        return self._locks.setdefault(guild_id, asyncio.Lock())

    # ------------------------------------------------------------------ Groq TTS

    async def synthesize(self, guild_id: int, text: str) -> list[bytes]:
        """Groq أولاً، وإذا المفتاح ناقص أو فشل نستخدم الصوت المجاني."""
        key = os.getenv("GROQ_API_KEY", "").strip()
        if not key or not self._session or self._session.closed:
            log.info("TTS generation started: provider=edge-tts")
            return [await self._free_tts(text)]
        voice = await self.bot.db.get(guild_id, "tts_voice") or "fahad"
        audio = []
        parts = chunks(text)
        log.info("TTS generation started: provider=groq parts=%s", len(parts))
        for index, part in enumerate(parts, start=1):
            try:
                async with self._session.post(
                    TTS_URL, headers={"Authorization": f"Bearer {key}"},
                    json={"model": TTS_MODEL, "voice": voice, "input": part, "response_format": "wav"},
                ) as response:
                    if response.status != 200:
                        log.error("Groq TTS download failed: provider=groq part=%s/%s status=%s", index, len(parts), response.status)
                        log.warning("Groq TTS failed; using the free voice instead.")
                        return [await self._free_tts(text)]
                    data = await response.read()
                    audio.append(data)
                    log.info("TTS download complete: provider=groq part=%s/%s bytes=%s", index, len(parts), len(data))
            except Exception as exc:
                log.warning("Groq TTS request/download failed: provider=groq part=%s/%s error=%s; using edge-tts", index, len(parts), type(exc).__name__, exc_info=True)
                return [await self._free_tts(text)]
        if not audio:
            return [await self._free_tts(text)]
        return audio

    async def _free_tts(self, text: str) -> bytes:
        try:
            import edge_tts
        except ImportError as exc:
            raise SpeakError(
                "مكتبة الصوت المجاني مش مثبتة، ومفتاح Groq غير مضبوط. راجع تعليمات التحديث."
            ) from exc
        voice = os.getenv("TTS_VOICE", "").strip() or DEFAULT_FREE_VOICE

        async def collect() -> bytes:
            data = bytearray()
            async for chunk in edge_tts.Communicate(text, voice).stream():
                if chunk["type"] == "audio":
                    data.extend(chunk["data"])
            return bytes(data)

        try:
            audio = await asyncio.wait_for(collect(), timeout=60)
        except Exception as exc:
            log.warning("edge-tts failed with voice %s", voice, exc_info=True)
            raise SpeakError("تعذر توليد الصوت. تأكد من اتصال الاستضافة أو حدّث edge-tts.") from exc
        if not audio:
            log.error("TTS generation failed: provider=edge-tts returned no audio")
            raise SpeakError("خدمة الصوت المجاني ما رجّعت صوت.")
        log.info("TTS generation/download complete: provider=edge-tts bytes=%s", len(audio))
        return audio

    def _ffmpeg(self) -> str | None:
        greeter = self.bot.get_cog("VoiceGreeter")
        if greeter is not None and hasattr(greeter, "_ffmpeg_path"):
            return greeter._ffmpeg_path()
        return shutil.which("ffmpeg")

    # ------------------------------------------------------------------ Groq (الذكاء الاصطناعي)

    async def _answer(self, question: str) -> str:
        api_key = os.getenv("GROQ_API_KEY", "").strip()
        if not api_key:
            raise SpeakError("الذكاء الاصطناعي غير مضبوط. ضع GROQ_API_KEY في `.env`.")
        model = os.getenv("GROQ_MODEL", DEFAULT_MODEL).strip() or DEFAULT_MODEL
        try:
            return await reply(self._session, api_key, model, [], question, max_tokens=300)
        except AIError as exc:
            raise SpeakError(str(exc)) from exc
        except asyncio.TimeoutError as exc:
            raise SpeakError("الذكاء الاصطناعي تأخر في الرد.") from exc

    # ------------------------------------------------------------------ التشغيل بالروم

    async def play(self, guild: discord.Guild, channel, parts: list[bytes]) -> None:
        if channel is None:
            raise SpeakError("ادخل روم صوتي أولاً.")
        async with self._lock(guild.id):
            waited = 0.0
            while guild.voice_client and guild.voice_client.is_playing() and waited < QUEUE_WAIT:
                await asyncio.sleep(0.5)
                waited += 0.5
            if not guild.voice_client or not guild.voice_client.is_connected():
                try:
                    log.info("Discord voice connect started: guild=%s channel=%s", guild.id, channel.id)
                    await channel.connect(timeout=25, self_deaf=True)
                    log.info("Discord voice connect complete: guild=%s channel=%s", guild.id, channel.id)
                except (discord.DiscordException, asyncio.TimeoutError, RuntimeError) as exc:
                    log.warning("Discord voice connect failed: guild=%s channel=%s error=%s", guild.id, channel.id, type(exc).__name__)
                    raise SpeakError("ما قدرت أدخل الروم الصوتي.") from exc
            elif guild.voice_client.channel.id != channel.id:
                raise SpeakError("البوت موجود في روم صوتي ثاني.")
            for audio in parts:
                await self._play_one(guild, audio)

    async def _play_one(self, guild: discord.Guild, audio: bytes) -> None:
        voice = guild.voice_client
        if voice is None or not voice.is_connected():
            raise SpeakError("انقطع اتصال البوت بالروم. جرّب مرة ثانية.")

        try:
            suffix = audio_suffix(audio)
        except ValueError as exc:
            raise SpeakError("صيغة الصوت المولّد غير مدعومة؛ أعد المحاولة أو تحقق من خدمة الصوت.") from exc
        ffmpeg = self._ffmpeg()
        if not ffmpeg or not shutil.which(ffmpeg):
            raise SpeakError("الصوت وُلّد لكن FFmpeg غير مثبت أو غير ظاهر في PATH على استضافة البوت.")
        log.info("FFmpeg playback preparation: guild=%s format=%s bytes=%s", guild.id, suffix[1:], len(audio))
        fd, path = tempfile.mkstemp(suffix=suffix)
        try:
            with os.fdopen(fd, "wb") as handle:
                handle.write(audio)
            loop = asyncio.get_running_loop()
            done: asyncio.Future = loop.create_future()

            def _after(error: Exception | None) -> None:
                loop.call_soon_threadsafe(complete_audio_future, done, error)

            try:
                log.info("FFmpeg playback started: guild=%s format=%s", guild.id, suffix[1:])
                voice.play(discord.FFmpegPCMAudio(
                    path, executable=ffmpeg, options="-vn"), after=_after)
            except discord.ClientException as exc:
                log.warning("Discord voice play rejected: guild=%s error=%s", guild.id, type(exc).__name__)
                raise SpeakError("البوت مشغول بصوت ثاني. جرّب بعد لحظة.") from exc
            except RuntimeError as exc:
                log.exception("FFmpeg/voice source initialization failed: guild=%s", guild.id)
                raise SpeakError("ميزة الصوت غير مثبتة على السيرفر (FFmpeg أو PyNaCl).") from exc
            try:
                await asyncio.wait_for(done, timeout=PLAY_TIMEOUT)
            except asyncio.TimeoutError as exc:
                if voice.is_playing():
                    voice.stop()
                raise SpeakError("انتهت مهلة تشغيل الصوت؛ تحقق من FFmpeg واتصال الروم الصوتي.") from exc
            except Exception as exc:
                log.warning("FFmpeg/voice playback callback failed: guild=%s error=%s", guild.id, type(exc).__name__, exc_info=True)
                raise SpeakError(f"فشل تشغيل الصوت عبر FFmpeg ({type(exc).__name__}). تحقق من تثبيت FFmpeg ثم أعد المحاولة.") from exc
            log.info("FFmpeg playback complete: guild=%s", guild.id)
        finally:
            try:
                os.unlink(path)
            except OSError:
                pass


    @commands.Cog.listener()
    async def on_message(self, message: discord.Message) -> None:
        """Reads the voice channel's own chat aloud while the bot is in it."""
        guild = message.guild
        if not guild or message.author.bot or not guild.voice_client or guild.voice_client.channel != message.channel:
            return
        text = message.clean_content.strip()
        key = (guild.id, message.author.id)
        if not text or message.mentions or time.monotonic() - self._last.get(key, 0) < 5:
            return
        if not await self.bot.db.get(guild.id, "tts_autoread"):
            return
        self._last[key] = time.monotonic()
        try:
            await self.play(guild, message.channel, await self.synthesize(guild.id, text[:300]))
        except SpeakError as exc:
            log.warning("Auto read skipped: %s", exc)

    # ------------------------------------------------------------------ الأوامر

    @app_commands.command(name="speak", description="البوت يقرأ نصك بصوت في رومك الصوتي")
    @app_commands.guild_only()
    @app_commands.checks.has_permissions(manage_guild=True)
    @app_commands.describe(text="النص اللي يقراه البوت")
    async def speak(self, interaction: discord.Interaction, text: app_commands.Range[str, 1, MAX_SPEAK_CHARS]) -> None:
        await interaction.response.defer(ephemeral=True, thinking=True)
        try:
            parts = await self.synthesize(interaction.guild.id, text.strip())
            await self.play(interaction.guild, getattr(interaction.user.voice, "channel", None), parts)
        except SpeakError as exc:
            await interaction.followup.send(embed=make_embed("🔇 ما قدرت أحكي", str(exc), DANGER), ephemeral=True)
            return
        except Exception:
            log.exception("Unexpected /speak failure")
            await interaction.followup.send(
                embed=make_embed("🔇 ما قدرت أحكي", "صار خطأ غير متوقع. راجع اللوق.", DANGER), ephemeral=True
            )
            return
        await interaction.followup.send(embed=make_embed("🔊 تم", "قريت النص في الروم الصوتي.", SUCCESS), ephemeral=True)

    @app_commands.command(name="askvoice", description="اسأل البوت وخليه يجاوبك بصوت")
    @app_commands.guild_only()
    @app_commands.checks.cooldown(1, 30.0, key=lambda i: (i.guild_id, i.user.id))
    @app_commands.describe(question="سؤالك")
    async def askvoice(self, interaction: discord.Interaction, question: app_commands.Range[str, 1, 500]) -> None:
        await interaction.response.defer(thinking=True)
        try:
            answer = await self._answer(question.strip())
            spoken = answer[:MAX_ANSWER_CHARS]
            parts = await self.synthesize(interaction.guild.id, spoken)
            await self.play(interaction.guild, getattr(interaction.user.voice, "channel", None), parts)
        except SpeakError as exc:
            await interaction.followup.send(embed=make_embed("🤖 ما قدرت أجاوب", str(exc), DANGER))
            return
        except Exception:
            log.exception("Unexpected /askvoice failure")
            await interaction.followup.send(
                embed=make_embed("🤖 ما قدرت أجاوب", "صار خطأ غير متوقع. راجع اللوق.", DANGER)
            )
            return
        await interaction.followup.send(
            embed=make_embed(f"🤖 سؤال: {question[:100]}", answer[:3900], SUCCESS)
        )

    @askvoice.error
    async def askvoice_error(self, interaction: discord.Interaction, error: app_commands.AppCommandError) -> None:
        if isinstance(error, app_commands.CommandOnCooldown):
            message = f"تمهّل قليلاً. جرّب بعد {error.retry_after:.0f} ثانية."
            if interaction.response.is_done():
                await interaction.followup.send(message, ephemeral=True)
            else:
                await interaction.response.send_message(message, ephemeral=True)
            return
        raise error


async def setup(bot: commands.Bot) -> None:
    await bot.add_cog(VoiceSpeaker(bot))
