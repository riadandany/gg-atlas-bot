"""غرفة الانتظار الصوتية: البوت يبقى متصلاً في روم «انتظار الدعم الفني» طول الوقت،
ويشغّل صوت الترحيب كل ما يدخل أحد الروم.

الاستمرارية: مراقب (watchdog) يتأكد كل 20 ثانية إن البوت متصل بالروم الصحيح، وإذا انقطع أو انسحب
أو انسحب من الروم، يرجعه تلقائياً. وإذا انفصل البوت، يحاول يرجع بعد 3 ثواني من الحدث نفسه.
"""
from __future__ import annotations

import asyncio
import logging
import shutil
import time
from pathlib import Path

import discord
from discord import app_commands
from discord.ext import commands, tasks

from .common import DANGER, SUCCESS, WARNING, make_embed, send_error

log = logging.getLogger("ameer.waiting_room")

BASE_DIR = Path(__file__).resolve().parent.parent
SOUND_FILE = BASE_DIR / "assets" / "voice" / "waiting.mp3"
WATCHDOG_SECONDS = 20
CONNECT_TIMEOUT = 20
PLAY_TIMEOUT = 30
GREET_COOLDOWN = 20  # ثواني بين صوتين لنفس العضو حتى ما يتكرر مع كل دخول وخروج سريع


class WaitingRoom(commands.Cog):
    waitroom = app_commands.Group(
        name="waitroom",
        description="غرفة انتظار الدعم الصوتية",
        guild_only=True,
        default_permissions=discord.Permissions(manage_guild=True),
    )

    def __init__(self, bot: commands.Bot) -> None:
        self.bot = bot
        self._locks: dict[int, asyncio.Lock] = {}
        self._last_greet: dict[tuple[int, int], float] = {}
        self._warned: set[tuple[int, str]] = set()
        self._tasks: set[asyncio.Task] = set()

    async def cog_load(self) -> None:
        if shutil.which("ffmpeg") is None:
            log.error("FFmpeg is not installed; the waiting-room sound cannot play.")
        self.watchdog.start()

    async def cog_unload(self) -> None:
        self.watchdog.cancel()
        for task in self._tasks:
            task.cancel()

    # ------------------------------------------------------------------ مساعدات

    def _lock(self, guild_id: int) -> asyncio.Lock:
        return self._locks.setdefault(guild_id, asyncio.Lock())

    def _warn_once(self, guild_id: int, key: str, text: str, *args) -> None:
        if (guild_id, key) not in self._warned:
            self._warned.add((guild_id, key))
            log.warning(text, *args)

    async def _target(self, guild: discord.Guild) -> discord.VoiceChannel | None:
        """روم الانتظار اللي لازم البوت يكون فيه، أو None إذا النظام متوقف أو الروم غير موجود."""
        if not await self.bot.db.get(guild.id, "waiting_room_enabled"):
            return None
        channel_id = await self.bot.db.get(guild.id, "prison_channel")
        channel = guild.get_channel(int(channel_id)) if channel_id else None
        return channel if isinstance(channel, discord.VoiceChannel) else None

    def _schedule(self, coro) -> None:
        task = asyncio.create_task(coro)
        self._tasks.add(task)
        task.add_done_callback(self._tasks.discard)

    # ------------------------------------------------------------------ الاتصال

    async def ensure_connected(self, guild: discord.Guild) -> bool:
        """يضمن إن البوت متصل بروم الانتظار. يرجّع True إذا هو متصل الآن."""
        channel = await self._target(guild)
        if channel is None:
            return False

        async with self._lock(guild.id):
            me = guild.me
            perms = channel.permissions_for(me)
            if not (perms.view_channel and perms.connect and perms.speak):
                # نمنح البوت صلاحيات على هالروم بالذات، حتى لو الرتب العامة ما تكفي.
                try:
                    await channel.set_permissions(
                        me, view_channel=True, connect=True, speak=True, reason="غرفة الانتظار"
                    )
                except discord.HTTPException:
                    self._warn_once(guild.id, "perms", "Waiting room: cannot grant bot permissions in guild %s", guild.id)
                    return False

            if channel.user_limit:
                try:
                    await channel.edit(user_limit=None, reason="غرفة الانتظار: بدون حد للأعضاء")
                except discord.HTTPException:
                    pass

            voice = guild.voice_client
            try:
                if voice is not None and not voice.is_connected():
                    # جلسة قديمة ميتة: نفصلها ونبدأ جلسة جديدة.
                    await voice.disconnect(force=True)
                    voice = None
                if voice is None:
                    await channel.connect(timeout=CONNECT_TIMEOUT, self_deaf=True, reconnect=True)
                    log.info("Waiting room: connected to %s in guild %s", channel.name, guild.id)
                elif voice.channel.id != channel.id:
                    await voice.move_to(channel)
                    log.info("Waiting room: moved back to %s in guild %s", channel.name, guild.id)
                return True
            except RuntimeError:
                self._warn_once(guild.id, "nacl", "PyNaCl is missing; the waiting room cannot join voice.")
            except discord.ClientException:
                # "Already connected" أو حالة مشابهة: نفصل أي جلسة عالقة وننتظر الدورة الجاية.
                if guild.voice_client is not None:
                    try:
                        await guild.voice_client.disconnect(force=True)
                    except discord.HTTPException:
                        pass
            except (discord.HTTPException, asyncio.TimeoutError, OSError) as exc:
                log.warning("Waiting room connect failed in guild %s: %s", guild.id, type(exc).__name__)
            return False

    @tasks.loop(seconds=WATCHDOG_SECONDS)
    async def watchdog(self) -> None:
        for guild in list(self.bot.guilds):
            try:
                await self.ensure_connected(guild)
            except Exception:
                log.exception("Waiting room watchdog failed in guild %s", guild.id)

    @watchdog.before_loop
    async def before_watchdog(self) -> None:
        await self.bot.wait_until_ready()

    # ------------------------------------------------------------------ الصوت

    async def _play_greeting(self, channel: discord.VoiceChannel) -> None:
        if not SOUND_FILE.exists():
            log.error("Waiting room sound missing: %s", SOUND_FILE)
            return
        guild = channel.guild
        if not await self.ensure_connected(guild):
            return
        voice = guild.voice_client
        if voice is None or not voice.is_connected():
            return
        if voice.is_playing():
            return  # صوت شغال الحين؛ ما نقاطعه

        loop = asyncio.get_running_loop()
        done: asyncio.Future = loop.create_future()

        def _after(error: Exception | None) -> None:
            if error:
                log.warning("Waiting room playback error: %s", error)
            loop.call_soon_threadsafe(lambda: done.done() or done.set_result(None))

        try:
            voice.play(discord.FFmpegPCMAudio(str(SOUND_FILE), options="-vn"), after=_after)
            await asyncio.wait_for(done, timeout=PLAY_TIMEOUT)
        except asyncio.TimeoutError:
            if voice.is_playing():
                voice.stop()
        except (discord.ClientException, OSError) as exc:
            log.warning("Waiting room could not play sound: %s", type(exc).__name__)

    @commands.Cog.listener()
    async def on_voice_state_update(
        self, member: discord.Member, before: discord.VoiceState, after: discord.VoiceState
    ) -> None:
        # إذا انفصل البوت نفسه، نرجعه فوراً بدل ما ننتظر الدورة الجاية.
        if self.bot.user is not None and member.id == self.bot.user.id:
            if before.channel is not None and after.channel is None:
                self._schedule(self._reconnect_soon(member.guild))
            return

        if member.bot or after.channel is None or before.channel == after.channel:
            return
        target = await self._target(member.guild)
        if target is None or after.channel.id != target.id:
            return

        key = (member.guild.id, member.id)
        now = time.monotonic()
        if now - self._last_greet.get(key, float("-inf")) < GREET_COOLDOWN:
            return
        self._last_greet[key] = now
        self._schedule(self._play_greeting(target))

    async def _reconnect_soon(self, guild: discord.Guild) -> None:
        await asyncio.sleep(3)
        await self.ensure_connected(guild)

    # ------------------------------------------------------------------ الأوامر

    @waitroom.command(name="status", description="حالة البوت في غرفة الانتظار")
    async def status(self, interaction: discord.Interaction) -> None:
        guild = interaction.guild
        channel = await self._target(guild)
        enabled = await self.bot.db.get(guild.id, "waiting_room_enabled")
        voice = guild.voice_client
        connected = bool(voice and voice.is_connected() and channel and voice.channel.id == channel.id)
        ping = f"{voice.average_latency * 1000:.0f} ms" if connected else "—"
        text = (
            f"**الحالة:** {'مفعّل' if enabled else 'متوقف'}\n"
            f"**الروم:** {channel.mention if channel else 'غير مجهّز (شغّل /prison setup)'}\n"
            f"**متصل الآن:** {'✅ نعم' if connected else '❌ لا'}\n"
            f"**الاستجابة:** {ping}"
        )
        await interaction.response.send_message(
            embed=make_embed("🔊 غرفة الانتظار", text, SUCCESS if connected else WARNING), ephemeral=True
        )

    @waitroom.command(name="toggle", description="تشغيل أو إيقاف بقاء البوت في غرفة الانتظار")
    @app_commands.describe(enabled="true للتشغيل، false للإيقاف")
    @app_commands.checks.has_permissions(manage_guild=True)
    async def toggle(self, interaction: discord.Interaction, enabled: bool) -> None:
        await interaction.response.defer(ephemeral=True, thinking=True)
        await self.bot.db.set(interaction.guild.id, "waiting_room_enabled", enabled)
        if not enabled and interaction.guild.voice_client is not None:
            try:
                await interaction.guild.voice_client.disconnect(force=True)
            except discord.HTTPException:
                pass
        elif enabled:
            await self.ensure_connected(interaction.guild)
        await interaction.followup.send(
            embed=make_embed(
                "🔊 غرفة الانتظار",
                "تم التشغيل، والبوت راح يبقى متصل بالروم." if enabled else "تم الإيقاف، البوت خرج من الروم.",
                SUCCESS if enabled else WARNING,
            ),
            ephemeral=True,
        )

    @waitroom.command(name="reconnect", description="إعادة الاتصال بغرفة الانتظار الآن")
    @app_commands.checks.has_permissions(manage_guild=True)
    async def reconnect(self, interaction: discord.Interaction) -> None:
        await interaction.response.defer(ephemeral=True, thinking=True)
        ok = await self.ensure_connected(interaction.guild)
        if ok:
            await interaction.followup.send("✅ البوت متصل بغرفة الانتظار.", ephemeral=True)
        else:
            await interaction.followup.send(
                embed=make_embed(
                    "❌ ما قدرت أتصل",
                    "تأكد إن روم الانتظار مجهّز، وإن البوت عنده صلاحيات Connect وSpeak، وإن FFmpeg وPyNaCl مثبتين.",
                    DANGER,
                ),
                ephemeral=True,
            )

    @waitroom.command(name="test", description="تشغيل صوت الترحيب الآن للتجربة")
    @app_commands.checks.has_permissions(manage_guild=True)
    async def test(self, interaction: discord.Interaction) -> None:
        channel = await self._target(interaction.guild)
        if channel is None:
            return await send_error(interaction, "غرفة الانتظار غير مجهّزة. شغّل `/prison setup` أولاً.")
        self._schedule(self._play_greeting(channel))
        await interaction.response.send_message("🔊 يشغّل الصوت الحين في غرفة الانتظار.", ephemeral=True)


async def setup(bot: commands.Bot) -> None:
    await bot.add_cog(WaitingRoom(bot))
