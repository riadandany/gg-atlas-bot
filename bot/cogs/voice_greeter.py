from __future__ import annotations

import asyncio
import logging
import os
import time
from pathlib import Path

import discord
from discord.ext import commands

log = logging.getLogger("ameer.voice_greeter")

BASE_DIR = Path(__file__).resolve().parent.parent
GREETING_FILE = BASE_DIR / "assets" / "voice" / "greeting.mp3"
TRUTHY = {"1", "true", "yes", "on"}
ENABLED = os.getenv("VOICE_GREETER_ENABLED", "true").strip().lower() in TRUTHY
# نفس الشخص لا يُستقبل أكثر من مرة خلال هذه المدة (بالثواني) حتى لا يتكرر الصوت مع كل دخول وخروج.
COOLDOWN_SECONDS = int(os.getenv("VOICE_GREETER_COOLDOWN", "45"))
PLAY_TIMEOUT = 60


class VoiceGreeter(commands.Cog):
    """يلحق البوت أي شخص يدخل روم صوتي ويشغّل له رسالة الترحيب ثم يخرج إذا فضي الروم."""

    def __init__(self, bot: commands.Bot) -> None:
        self.bot = bot
        self._last_greet: dict[int, float] = {}
        self._guild_locks: dict[int, asyncio.Lock] = {}
        self._tasks: set[asyncio.Task] = set()

    def cog_unload(self) -> None:
        for task in self._tasks:
            task.cancel()

    def _lock(self, guild_id: int) -> asyncio.Lock:
        return self._guild_locks.setdefault(guild_id, asyncio.Lock())

    @commands.Cog.listener()
    async def on_voice_state_update(
        self,
        member: discord.Member,
        before: discord.VoiceState,
        after: discord.VoiceState,
    ) -> None:
        if not ENABLED or member.bot:
            return
        # غرفة الانتظار تملك اتصال البوت الصوتي في هذا السيرفر؛ الترحيب العام يتعارض معها.
        if await self.bot.db.get(member.guild.id, "prison_channel") and await self.bot.db.get(member.guild.id, "waiting_room_enabled"):
            return
        # نتجاهل كتم/فك كتم وغيرها؛ نهتم فقط بالدخول لروم صوتي.
        if after.channel is None or before.channel == after.channel:
            return
        if not GREETING_FILE.exists():
            log.error("Greeting file missing: %s", GREETING_FILE)
            return

        now = time.monotonic()
        if now - self._last_greet.get(member.id, float("-inf")) < COOLDOWN_SECONDS:
            return
        self._last_greet[member.id] = now

        task = asyncio.create_task(self._greet(after.channel))
        self._tasks.add(task)
        task.add_done_callback(self._tasks.discard)

    async def _greet(self, channel: discord.VoiceChannel | discord.StageChannel) -> None:
        guild = channel.guild
        async with self._lock(guild.id):
            try:
                voice = guild.voice_client
                if voice is None or not voice.is_connected():
                    voice = await channel.connect(timeout=15, self_deaf=True)
                elif voice.channel.id != channel.id:
                    if voice.is_playing() or voice.is_paused():
                        voice.stop()
                    await voice.move_to(channel)

                await self._play_once(voice)
            except RuntimeError:
                log.error("PyNaCl is missing; voice greeter disabled until it is installed.")
            except (discord.ClientException, discord.HTTPException, asyncio.TimeoutError, OSError) as exc:
                log.warning("Voice greeter could not play in guild %s: %s", guild.id, type(exc).__name__)
            except asyncio.CancelledError:
                raise
            finally:
                await self._leave_if_empty(guild)

    async def _play_once(self, voice: discord.VoiceClient) -> None:
        loop = asyncio.get_running_loop()
        done: asyncio.Future = loop.create_future()

        def _after(error: Exception | None) -> None:
            if error:
                log.warning("Greeting playback error: %s", error)
            loop.call_soon_threadsafe(lambda: done.done() or done.set_result(None))

        source = discord.FFmpegPCMAudio(str(GREETING_FILE), options="-vn")
        voice.play(source, after=_after)
        await asyncio.wait_for(done, timeout=PLAY_TIMEOUT)

    async def _leave_if_empty(self, guild: discord.Guild) -> None:
        voice = guild.voice_client
        if voice is None or not voice.is_connected():
            return
        humans = [m for m in voice.channel.members if not m.bot]
        if not humans:
            await asyncio.sleep(1)
            if voice.is_connected() and not voice.is_playing():
                await voice.disconnect(force=True)


async def setup(bot: commands.Bot) -> None:
    await bot.add_cog(VoiceGreeter(bot))
