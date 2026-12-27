from __future__ import annotations

import asyncio
import importlib.util
import logging
import os
import tempfile
import shutil
import time
from pathlib import Path

import discord
from discord.ext import commands

log = logging.getLogger("ameer.voice_greeter")

BASE_DIR = Path(__file__).resolve().parent.parent
VOICE_DIR = BASE_DIR / "assets" / "voice"
# greeting.mp3 أولاً، وإلا waiting.mp3 حتى لا يبقى الترحيب بلا صوت.
GREETING_FILE = VOICE_DIR / "greeting.mp3"
if not GREETING_FILE.is_file():
    GREETING_FILE = VOICE_DIR / "waiting.mp3"
TRUTHY = {"1", "true", "yes", "on"}
ENABLED = os.getenv("VOICE_GREETER_ENABLED", "true").strip().lower() in TRUTHY
COOLDOWN_SECONDS = max(0, int(os.getenv("VOICE_GREETER_COOLDOWN", "45")))
PLAY_TIMEOUT = 60
FFMPEG_CONFIG = os.getenv("FFMPEG_PATH", "").strip()


class VoiceGreeter(commands.Cog):
    """يشغّل ملف الترحيب في الروم الذي يدخله العضو عندما لا تكون غرفة الانتظار مفعّلة."""

    def __init__(self, bot: commands.Bot) -> None:
        self.bot = bot
        self._last_greet: dict[tuple[int, int], float] = {}
        self._guild_locks: dict[int, asyncio.Lock] = {}
        self._tasks: set[asyncio.Task] = set()

    def _lock(self, guild_id: int) -> asyncio.Lock:
        return self._guild_locks.setdefault(guild_id, asyncio.Lock())

    def _ffmpeg_path(self) -> str | None:
        if FFMPEG_CONFIG:
            path = Path(FFMPEG_CONFIG)
            return str(path) if path.is_file() else shutil.which(FFMPEG_CONFIG)
        return shutil.which("ffmpeg")

    def _schedule(self, coro) -> None:
        task = asyncio.create_task(coro)
        self._tasks.add(task)
        def _done(done: asyncio.Task) -> None:
            self._tasks.discard(done)
            if done.cancelled():
                return
            error = done.exception()
            if error is not None:
                log.error("Voice greeting task failed", exc_info=(type(error), error, error.__traceback__))
        task.add_done_callback(_done)

    async def cog_load(self) -> None:
        log.info(
            "General voice greeting: enabled=%s, PyNaCl=%s, Opus=%s, FFmpeg=%s, file=%s",
            ENABLED, importlib.util.find_spec("nacl") is not None, discord.opus.is_loaded(),
            self._ffmpeg_path() or "MISSING", GREETING_FILE.is_file(),
        )

    async def cog_unload(self) -> None:
        for task in tuple(self._tasks):
            task.cancel()

    @commands.Cog.listener()
    async def on_voice_state_update(
        self,
        member: discord.Member,
        before: discord.VoiceState,
        after: discord.VoiceState,
    ) -> None:
        if not ENABLED or member.bot or after.channel is None or before.channel == after.channel:
            return
        # إذا كانت غرفة الانتظار الثابتة مفعّلة، يتولى WaitingRoom تشغيل الترحيب فيها.
        waiting = self.bot.get_cog("WaitingRoom")
        if waiting is not None and await waiting._target(member.guild) is not None:
            return
        if not GREETING_FILE.is_file() or GREETING_FILE.stat().st_size <= 2048:
            log.error("Voice greeting file is missing or empty: %s", GREETING_FILE)
            return
        key = (member.guild.id, member.id)
        now = time.monotonic()
        if now - self._last_greet.get(key, float("-inf")) < COOLDOWN_SECONDS:
            return
        self._last_greet[key] = now
        self._schedule(self._greet(after.channel, member))

    async def _greet(self, channel: discord.VoiceChannel | discord.StageChannel, member: discord.Member) -> None:
        guild = channel.guild
        async with self._lock(guild.id):
            voice = guild.voice_client
            joined_here = voice is None or not voice.is_connected()
            try:
                if importlib.util.find_spec("nacl") is None:
                    raise RuntimeError("PyNaCl is not installed")
                if not discord.opus.is_loaded():
                    raise RuntimeError("libopus is not loaded")
                ffmpeg = self._ffmpeg_path()
                if not ffmpeg:
                    raise FileNotFoundError("FFmpeg is not installed")
                if not joined_here:
                    if voice.channel.id != channel.id:
                        log.info(
                            "Skipped greeting in guild %s: bot is already connected to another voice channel",
                            guild.id,
                        )
                        return
                    if voice.is_playing() or voice.is_paused():
                        log.info("Skipped greeting in guild %s: another audio source is active", guild.id)
                        return
                else:
                    voice = await channel.connect(timeout=25, self_deaf=True, reconnect=True)

                loop = asyncio.get_running_loop()
                done: asyncio.Future = loop.create_future()
                def _finish(error: Exception | None) -> None:
                    if done.done():
                        return
                    if error is not None:
                        done.set_exception(error)
                    else:
                        done.set_result(None)
                def _after(error: Exception | None) -> None:
                    loop.call_soon_threadsafe(_finish, error)

                source = discord.FFmpegPCMAudio(
                    str(GREETING_FILE), executable=ffmpeg,
                    before_options="-nostdin", options="-vn",
                )
                text = await self.bot.db.get(guild.id, "voice_greet_text")
                speaker = self.bot.get_cog("VoiceSpeaker")
                temp = None
                if text and speaker:
                    try:
                        parts = await speaker.synthesize(guild.id, str(text).replace("{user}", member.display_name)[:200])
                        with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as handle:
                            handle.write(parts[0])
                        temp = handle.name
                        source = discord.FFmpegPCMAudio(temp, executable=ffmpeg, options="-vn")
                    except Exception:
                        log.warning("Spoken greeting failed; using the audio file", exc_info=True)
                try:
                    voice.play(source, after=_after)
                    await asyncio.wait_for(done, timeout=PLAY_TIMEOUT)
                finally:
                    if temp:
                        os.unlink(temp)
                log.info("Voice greeting played: guild=%s channel=%s", guild.id, channel.id)
            except asyncio.TimeoutError:
                if voice is not None and voice.is_playing():
                    voice.stop()
                log.exception("Voice greeting timed out in guild %s channel %s", guild.id, channel.id)
            except asyncio.CancelledError:
                raise
            except Exception:
                log.exception("Could not play voice greeting in guild %s channel %s", guild.id, channel.id)
            finally:
                if joined_here:
                    current = guild.voice_client
                    if (
                        current is not None
                        and current.is_connected()
                        and current.channel.id == channel.id
                        and not current.is_playing()
                        and not current.is_paused()
                    ):
                        await asyncio.sleep(1)
                        humans = [member for member in current.channel.members if not member.bot]
                        if not humans and current.is_connected() and not current.is_playing():
                            await current.disconnect(force=True)


async def setup(bot: commands.Bot) -> None:
    await bot.add_cog(VoiceGreeter(bot))
