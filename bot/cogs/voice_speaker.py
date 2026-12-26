"""الكلام بالصوت: البوت يحكي في غرفة الانتظار بصوت ElevenLabs.

- /speak: البوت يقرأ النص اللي تكتبه.
- /askvoice: البوت يسأل الذكاء الاصطناعي (بنفس شخصيته وللهجته) ويرد بصوت.

المطلوب في .env:
  ELEVENLABS_API_KEY, ELEVENLABS_VOICE_ID   (ومعهم اختيارياً ELEVENLABS_MODEL)
  GROQ_API_KEY                              (لـ /askvoice فقط)
"""
from __future__ import annotations

import asyncio
import logging
import os
import tempfile
import time

import aiohttp
import discord
from discord import app_commands
from discord.ext import commands

from ai_core import AIError, DEFAULT_MODEL, reply
from .common import DANGER, SUCCESS, WARNING, make_embed, send_error

log = logging.getLogger("ameer.voice_speaker")

TTS_URL = "https://api.elevenlabs.io/v1/text-to-speech/{voice_id}"
DEFAULT_TTS_MODEL = "eleven_multilingual_v2"  # يدعم العربية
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

    async def cog_load(self) -> None:
        self._session = aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=60, connect=15))

    async def cog_unload(self) -> None:
        if self._session and not self._session.closed:
            await self._session.close()

    def _lock(self, guild_id: int) -> asyncio.Lock:
        return self._locks.setdefault(guild_id, asyncio.Lock())

    # ------------------------------------------------------------------ ElevenLabs

    async def _synthesize(self, text: str) -> bytes:
        api_key = os.getenv("ELEVENLABS_API_KEY", "").strip()
        voice_id = os.getenv("ELEVENLABS_VOICE_ID", "").strip()
        if not api_key or not voice_id:
            raise SpeakError("الصوت غير مضبوط. ضع ELEVENLABS_API_KEY و ELEVENLABS_VOICE_ID في ملف `.env`.")
        model = os.getenv("ELEVENLABS_MODEL", DEFAULT_TTS_MODEL).strip() or DEFAULT_TTS_MODEL
        payload = {
            "text": text,
            "model_id": model,
            "voice_settings": {"stability": 0.45, "similarity_boost": 0.8, "style": 0.3, "use_speaker_boost": True},
        }
        try:
            async with self._session.post(
                TTS_URL.format(voice_id=voice_id),
                headers={"xi-api-key": api_key, "Accept": "audio/mpeg", "Content-Type": "application/json"},
                json=payload,
            ) as response:
                if response.status == 401:
                    raise SpeakError("مفتاح ElevenLabs غير صحيح.")
                if response.status == 404:
                    raise SpeakError("معرّف الصوت ELEVENLABS_VOICE_ID غير موجود.")
                if response.status == 402 or response.status == 429:
                    raise SpeakError("رصيد ElevenLabs خلص أو وصلنا الحد. جرّب لاحقاً.")
                if response.status >= 400:
                    body = (await response.text())[:300]
                    log.error("ElevenLabs HTTP %s: %s", response.status, body)
                    raise SpeakError(f"ElevenLabs رجّع خطأ ({response.status}).")
                audio = await response.read()
        except asyncio.TimeoutError as exc:
            raise SpeakError("ElevenLabs تأخر في الرد. حاول مرة ثانية.") from exc
        except aiohttp.ClientError as exc:
            raise SpeakError("تعذر الاتصال بـ ElevenLabs.") from exc
        if not audio:
            raise SpeakError("ElevenLabs ما رجّع صوت.")
        return audio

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

    async def _play_in_waiting_room(self, guild: discord.Guild, audio: bytes) -> None:
        waiting = self.bot.get_cog("WaitingRoom")
        if waiting is None:
            raise SpeakError("نظام غرفة الانتظار غير محمّل.")
        if await waiting._target(guild) is None:
            raise SpeakError("غرفة الانتظار غير مجهزة. شغّل `/prison setup` أولاً.")
        if not await waiting.ensure_connected(guild):
            raise SpeakError("البوت ما قدر يتصل بغرفة الانتظار. جرّب `/waitroom status`.")

        async with self._lock(guild.id):
            # ننتظر أي صوت شغال قبل ما نبدأ، حتى ما نقاطع الترحيب.
            waited = 0.0
            while guild.voice_client and guild.voice_client.is_playing() and waited < QUEUE_WAIT:
                await asyncio.sleep(0.5)
                waited += 0.5

            voice = guild.voice_client
            if voice is None or not voice.is_connected():
                raise SpeakError("انقطع اتصال البوت بالروم. جرّب مرة ثانية.")

            fd, path = tempfile.mkstemp(suffix=".mp3")
            try:
                with os.fdopen(fd, "wb") as handle:
                    handle.write(audio)
                loop = asyncio.get_running_loop()
                done: asyncio.Future = loop.create_future()

                def _after(error: Exception | None) -> None:
                    if error:
                        log.warning("Speech playback error: %s", error)
                    loop.call_soon_threadsafe(lambda: done.done() or done.set_result(None))

                try:
                    voice.play(discord.FFmpegPCMAudio(path, options="-vn"), after=_after)
                except discord.ClientException as exc:
                    raise SpeakError("البوت مشغول بصوت ثاني. جرّب بعد لحظة.") from exc
                except RuntimeError as exc:
                    raise SpeakError("ميزة الصوت غير مثبتة على السيرفر (FFmpeg أو PyNaCl).") from exc
                try:
                    await asyncio.wait_for(done, timeout=PLAY_TIMEOUT)
                except asyncio.TimeoutError:
                    if voice.is_playing():
                        voice.stop()
            finally:
                try:
                    os.unlink(path)
                except OSError:
                    pass

    # ------------------------------------------------------------------ الأوامر

    @app_commands.command(name="speak", description="البوت يقرأ نصك بصوت في غرفة الانتظار")
    @app_commands.guild_only()
    @app_commands.checks.has_permissions(manage_guild=True)
    @app_commands.describe(text="النص اللي يقراه البوت")
    async def speak(self, interaction: discord.Interaction, text: app_commands.Range[str, 1, MAX_SPEAK_CHARS]) -> None:
        await interaction.response.defer(ephemeral=True, thinking=True)
        try:
            audio = await self._synthesize(text.strip())
            await self._play_in_waiting_room(interaction.guild, audio)
        except SpeakError as exc:
            await interaction.followup.send(embed=make_embed("🔇 ما قدرت أحكي", str(exc), DANGER), ephemeral=True)
            return
        except Exception:
            log.exception("Unexpected /speak failure")
            await interaction.followup.send(
                embed=make_embed("🔇 ما قدرت أحكي", "صار خطأ غير متوقع. راجع اللوق.", DANGER), ephemeral=True
            )
            return
        await interaction.followup.send(embed=make_embed("🔊 تم", "قريت النص بالصوت في غرفة الانتظار.", SUCCESS), ephemeral=True)

    @app_commands.command(name="askvoice", description="اسأل البوت وخليه يجاوبك بصوت")
    @app_commands.guild_only()
    @app_commands.checks.cooldown(1, 30.0, key=lambda i: (i.guild_id, i.user.id))
    @app_commands.describe(question="سؤالك")
    async def askvoice(self, interaction: discord.Interaction, question: app_commands.Range[str, 1, 500]) -> None:
        await interaction.response.defer(thinking=True)
        try:
            answer = await self._answer(question.strip())
            spoken = answer[:MAX_ANSWER_CHARS]
            audio = await self._synthesize(spoken)
            await self._play_in_waiting_room(interaction.guild, audio)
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
