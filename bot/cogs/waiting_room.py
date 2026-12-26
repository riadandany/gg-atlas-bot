"""غرفة الانتظار الصوتية: يبقى البوت داخل الروم المحدد ويشغّل ملف الترحيب عند دخول عضو."""
from __future__ import annotations

import asyncio
import importlib.util
import logging
import os
import shutil
import time
from pathlib import Path

import discord
from discord import app_commands
from discord.ext import commands, tasks

from .common import DANGER, SUCCESS, WARNING, make_embed, send_error

log = logging.getLogger("ameer.waiting_room")

BASE_DIR = Path(__file__).resolve().parent.parent
VOICE_DIR = BASE_DIR / "assets" / "voice"
# الملفان مرفقان بالمشروع، ونستخدم ملف الترحيب بالاسم الصريح أولاً.
SOUND_FILE = VOICE_DIR / "greeting.mp3"
if not SOUND_FILE.is_file():
    SOUND_FILE = VOICE_DIR / "waiting.mp3"
FFMPEG_CONFIG = os.getenv("FFMPEG_PATH", "").strip()
FFMPEG_EXECUTABLE = FFMPEG_CONFIG or shutil.which("ffmpeg") or "ffmpeg"
WATCHDOG_SECONDS = 20
CONNECT_TIMEOUT = 25
PLAY_TIMEOUT = 60
QUEUE_TIMEOUT = 45
GREET_COOLDOWN = 20


class VoiceSetupError(RuntimeError):
    """A clear, actionable voice dependency or connection failure."""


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
        self._tasks: set[asyncio.Task] = set()

    async def cog_load(self) -> None:
        self._log_voice_environment()
        self.watchdog.start()

    async def cog_unload(self) -> None:
        self.watchdog.cancel()
        for task in tuple(self._tasks):
            task.cancel()

    def _log_voice_environment(self) -> None:
        pynacl_ok = importlib.util.find_spec("nacl") is not None
        ffmpeg_path = self._ffmpeg_path()
        opus_ok = discord.opus.is_loaded()
        sound_ok = SOUND_FILE.is_file() and SOUND_FILE.stat().st_size > 2048
        log.info(
            "Voice readiness: PyNaCl=%s, Opus=%s, FFmpeg=%s, greeting_file=%s (%s)",
            "OK" if pynacl_ok else "MISSING",
            "OK" if opus_ok else "MISSING",
            ffmpeg_path or "MISSING",
            "OK" if sound_ok else "MISSING",
            SOUND_FILE,
        )
        if not pynacl_ok or not opus_ok or not ffmpeg_path or not sound_ok:
            log.error(
                "Voice greeting is not ready. Install discord.py[voice]/PyNaCl, system libopus and FFmpeg; "
                "ensure assets/voice/greeting.mp3 is deployed."
            )

    def _ffmpeg_path(self) -> str | None:
        if FFMPEG_CONFIG:
            configured = Path(FFMPEG_CONFIG)
            if configured.is_file():
                return str(configured)
            return shutil.which(FFMPEG_CONFIG)
        return shutil.which("ffmpeg")

    def _lock(self, guild_id: int) -> asyncio.Lock:
        return self._locks.setdefault(guild_id, asyncio.Lock())

    def _schedule(self, coro) -> None:
        task = asyncio.create_task(coro)
        self._tasks.add(task)

        def _finished(done: asyncio.Task) -> None:
            self._tasks.discard(done)
            if done.cancelled():
                return
            error = done.exception()
            if error is not None:
                log.error("Background voice task failed", exc_info=(type(error), error, error.__traceback__))

        task.add_done_callback(_finished)

    async def _configured_channel(self, guild: discord.Guild) -> discord.VoiceChannel | None:
        channel_id = await self.bot.db.get(guild.id, "prison_channel")
        channel = guild.get_channel(int(channel_id)) if channel_id else None
        return channel if isinstance(channel, discord.VoiceChannel) else None

    async def _target(self, guild: discord.Guild) -> discord.VoiceChannel | None:
        if not await self.bot.db.get(guild.id, "waiting_room_enabled"):
            return None
        return await self._configured_channel(guild)

    async def _ensure_connected_locked(self, guild: discord.Guild, channel: discord.VoiceChannel) -> bool:
        me = guild.me
        if me is None:
            raise VoiceSetupError("تعذر تحديد عضو البوت داخل السيرفر. أعد المحاولة بعد جاهزية البوت.")

        perms = channel.permissions_for(me)
        if not (perms.view_channel and perms.connect and perms.speak):
            # يمكن منح صلاحيات الروم تلقائياً إذا كان للبوت Manage Channels.
            try:
                await channel.set_permissions(
                    me, view_channel=True, connect=True, speak=True, reason="ATLAS voice greeting"
                )
            except discord.HTTPException as exc:
                raise VoiceSetupError(
                    "البوت يحتاج View Channel وConnect وSpeak في روم الانتظار، ولا يستطيع تعديل صلاحيات الروم."
                ) from exc
            perms = channel.permissions_for(me)
            if not (perms.view_channel and perms.connect and perms.speak):
                raise VoiceSetupError("صلاحيات View Channel / Connect / Speak غير متاحة للبوت في روم الانتظار.")

        voice = guild.voice_client
        try:
            if voice is not None and not voice.is_connected():
                try:
                    await voice.disconnect(force=True)
                finally:
                    voice = None
            if voice is None:
                await channel.connect(timeout=CONNECT_TIMEOUT, self_deaf=True, reconnect=True)
                log.info("Voice room connected: guild=%s channel=%s", guild.id, channel.id)
            elif voice.channel.id != channel.id:
                if voice.is_playing() or voice.is_paused():
                    raise VoiceSetupError(
                        "البوت يشغّل صوتاً في روم آخر؛ لن أنقله أو أقطع التشغيل. أعد المحاولة بعد انتهائه."
                    )
                await voice.move_to(channel)
                log.info("Voice room moved: guild=%s channel=%s", guild.id, channel.id)
            return True
        except (RuntimeError, discord.opus.OpusNotLoaded) as exc:
            raise VoiceSetupError(
                "مكتبات الصوت غير مثبتة. ثبّت discord.py[voice] وPyNaCl وتأكد من وجود libopus على الاستضافة."
            ) from exc
        except asyncio.TimeoutError as exc:
            raise VoiceSetupError(
                "انتهت مهلة اتصال Discord الصوتي. تأكد أن الاستضافة تسمح باتصالات UDP وأن الروم متاح للبوت."
            ) from exc
        except discord.Forbidden as exc:
            raise VoiceSetupError("Discord رفض الاتصال. راجع صلاحيات View Channel وConnect وSpeak.") from exc
        except discord.ClientException as exc:
            raise VoiceSetupError(f"جلسة الصوت مشغولة أو عالقة ({type(exc).__name__}). جرّب /waitroom reconnect.") from exc
        except (discord.HTTPException, OSError) as exc:
            raise VoiceSetupError(f"فشل الاتصال الصوتي ({type(exc).__name__}). راجع سجل الاستضافة.") from exc

    async def ensure_connected(self, guild: discord.Guild) -> bool:
        channel = await self._target(guild)
        if channel is None:
            return False
        async with self._lock(guild.id):
            return await self._ensure_connected_locked(guild, channel)

    @tasks.loop(seconds=WATCHDOG_SECONDS)
    async def watchdog(self) -> None:
        for guild in list(self.bot.guilds):
            try:
                await self.ensure_connected(guild)
            except VoiceSetupError as exc:
                log.error("Waiting room connection failed in guild %s: %s", guild.id, exc)
            except Exception:
                log.exception("Waiting room watchdog failed in guild %s", guild.id)

    @watchdog.before_loop
    async def before_watchdog(self) -> None:
        await self.bot.wait_until_ready()

    async def _play_greeting(self, channel: discord.VoiceChannel) -> None:
        if not SOUND_FILE.is_file() or SOUND_FILE.stat().st_size <= 2048:
            raise VoiceSetupError(f"ملف الترحيب الصوتي مفقود أو فارغ: {SOUND_FILE.name}")
        ffmpeg_path = self._ffmpeg_path()
        if not ffmpeg_path:
            raise VoiceSetupError("FFmpeg غير مثبت على الاستضافة. ثبّت حزمة ffmpeg ثم أعد تشغيل البوت.")
        if importlib.util.find_spec("nacl") is None:
            raise VoiceSetupError("PyNaCl غير مثبت. أعد تثبيت requirements.txt بعد إضافة discord.py[voice].")
        if not discord.opus.is_loaded():
            raise VoiceSetupError("مكتبة libopus غير محمّلة. ثبّت libopus0 (أو libopus) على الاستضافة ثم أعد التشغيل.")

        guild = channel.guild
        # نفس القفل يحمي الاتصال والتشغيل من تداخل watchdog أو دخول عضوين معاً.
        async with self._lock(guild.id):
            if not await self._ensure_connected_locked(guild, channel):
                raise VoiceSetupError("تعذر إبقاء البوت متصلاً بروم الانتظار.")
            voice = guild.voice_client
            if voice is None or not voice.is_connected():
                raise VoiceSetupError("اتصال البوت الصوتي انقطع قبل بدء الترحيب.")

            # لا نقطع موسيقى/كلاماً جارياً؛ ننتظر انتهاءه ثم نشغّل الترحيب.
            waited = 0.0
            while voice.is_playing() or voice.is_paused():
                if waited >= QUEUE_TIMEOUT:
                    raise VoiceSetupError("هناك صوت آخر يعمل ولم ينتهِ خلال المهلة؛ لم تتم مقاطعته.")
                await asyncio.sleep(0.5)
                waited += 0.5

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

            try:
                source = discord.FFmpegPCMAudio(
                    str(SOUND_FILE), executable=ffmpeg_path,
                    before_options="-nostdin", options="-vn",
                )
                voice.play(source, after=_after)
                await asyncio.wait_for(done, timeout=PLAY_TIMEOUT)
                log.info("Voice greeting played successfully: guild=%s channel=%s", guild.id, channel.id)
            except asyncio.TimeoutError as exc:
                if voice.is_playing():
                    voice.stop()
                raise VoiceSetupError("تجاوز تشغيل ملف الترحيب المهلة؛ تحقق من FFmpeg وملف الصوت.") from exc
            except (discord.ClientException, discord.opus.OpusNotLoaded, OSError) as exc:
                raise VoiceSetupError(f"تعذر تشغيل الصوت ({type(exc).__name__}): {exc}") from exc
            except Exception as exc:
                raise VoiceSetupError(f"فشل تشغيل ملف الترحيب ({type(exc).__name__}): {exc}") from exc

    async def _play_from_member_join(self, channel: discord.VoiceChannel) -> None:
        try:
            await self._play_greeting(channel)
        except asyncio.CancelledError:
            raise
        except Exception:
            log.exception("Automatic voice greeting failed in guild %s", channel.guild.id)

    @commands.Cog.listener()
    async def on_voice_state_update(
        self, member: discord.Member, before: discord.VoiceState, after: discord.VoiceState
    ) -> None:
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
        self._schedule(self._play_from_member_join(target))

    async def _reconnect_soon(self, guild: discord.Guild) -> None:
        await asyncio.sleep(3)
        try:
            await self.ensure_connected(guild)
        except Exception:
            log.exception("Could not reconnect waiting room in guild %s", guild.id)

    @waitroom.command(name="status", description="حالة غرفة الانتظار ومتطلبات تشغيل الصوت")
    async def status(self, interaction: discord.Interaction) -> None:
        guild = interaction.guild
        configured = await self._configured_channel(guild)
        enabled = bool(await self.bot.db.get(guild.id, "waiting_room_enabled"))
        voice = guild.voice_client
        connected = bool(voice and voice.is_connected() and configured and voice.channel.id == configured.id)
        ffmpeg = self._ffmpeg_path()
        pynacl = importlib.util.find_spec("nacl") is not None
        opus = discord.opus.is_loaded()
        sound = SOUND_FILE.is_file() and SOUND_FILE.stat().st_size > 2048
        details = (
            f"**النظام:** {'مفعّل' if enabled else 'متوقف'}\n"
            f"**الروم:** {configured.mention if configured else 'غير مجهز — استخدم /prison setup'}\n"
            f"**البوت متصل:** {'نعم ✅' if connected else 'لا ❌'}\n"
            f"**PyNaCl:** {'موجود ✅' if pynacl else 'مفقود ❌'}\n"
            f"**libopus:** {'محمّلة ✅' if opus else 'غير محمّلة ❌'}\n"
            f"**FFmpeg:** {ffmpeg or 'مفقود ❌'}\n"
            f"**ملف الترحيب:** {'موجود ✅' if sound else 'مفقود/فارغ ❌'}"
        )
        await interaction.response.send_message(
            embed=make_embed("🔊 تشخيص الصوت", details, SUCCESS if enabled and connected and pynacl and opus and ffmpeg and sound else WARNING),
            ephemeral=True,
        )

    @waitroom.command(name="toggle", description="تشغيل أو إيقاف بقاء البوت في غرفة الانتظار")
    @app_commands.describe(enabled="true للتشغيل، false للإيقاف")
    @app_commands.checks.has_permissions(manage_guild=True)
    async def toggle(self, interaction: discord.Interaction, enabled: bool) -> None:
        await interaction.response.defer(ephemeral=True, thinking=True)
        await self.bot.db.set(interaction.guild.id, "waiting_room_enabled", enabled)
        if not enabled:
            configured = await self._configured_channel(interaction.guild)
            async with self._lock(interaction.guild.id):
                voice = interaction.guild.voice_client
                if (
                    voice is not None
                    and voice.is_connected()
                    and configured is not None
                    and voice.channel.id == configured.id
                ):
                    await voice.disconnect(force=True)
            await interaction.followup.send("تم إيقاف غرفة الانتظار؛ لم يتم فصل اتصال صوتي في روم آخر.", ephemeral=True)
            return
        try:
            ok = await self.ensure_connected(interaction.guild)
            if not ok:
                raise VoiceSetupError("روم الانتظار غير مجهز. استخدم /prison setup أولاً.")
            await interaction.followup.send("✅ تم تشغيل غرفة الانتظار واتصل البوت بالروم.", ephemeral=True)
        except Exception as exc:
            await interaction.followup.send(f"❌ لم يكتمل الاتصال: {exc}", ephemeral=True)

    @waitroom.command(name="reconnect", description="إعادة الاتصال بغرفة الانتظار الآن")
    @app_commands.checks.has_permissions(manage_guild=True)
    async def reconnect(self, interaction: discord.Interaction) -> None:
        await interaction.response.defer(ephemeral=True, thinking=True)
        try:
            ok = await self.ensure_connected(interaction.guild)
            if not ok:
                raise VoiceSetupError("النظام متوقف أو روم الانتظار غير مجهز. استخدم /prison setup أو /waitroom toggle.")
            await interaction.followup.send("✅ البوت متصل بروم الانتظار.", ephemeral=True)
        except Exception as exc:
            await interaction.followup.send(f"❌ فشل الاتصال: {exc}", ephemeral=True)

    @waitroom.command(name="test", description="اختبار تشغيل ملف الترحيب داخل روم الانتظار")
    @app_commands.checks.has_permissions(manage_guild=True)
    async def test(self, interaction: discord.Interaction) -> None:
        channel = await self._target(interaction.guild)
        if channel is None:
            return await send_error(interaction, "فعّل غرفة الانتظار أولاً عبر /waitroom toggle enabled:true أو أعد /prison setup.")
        await interaction.response.defer(ephemeral=True, thinking=True)
        try:
            await self._play_greeting(channel)
            await interaction.followup.send("✅ انتهى تشغيل ملف الترحيب بنجاح داخل الفويس.", ephemeral=True)
        except Exception as exc:
            log.exception("Manual voice greeting test failed in guild %s", interaction.guild.id)
            await interaction.followup.send(f"❌ فشل اختبار الصوت: {exc}", ephemeral=True)


async def setup(bot: commands.Bot) -> None:
    await bot.add_cog(WaitingRoom(bot))
