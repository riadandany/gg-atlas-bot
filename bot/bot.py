from __future__ import annotations

import asyncio
import ctypes.util
import hashlib
import json
import logging
import os
from pathlib import Path

import discord
from discord import app_commands
from discord.ext import commands
from dotenv import load_dotenv

import emojis
from database import Database

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
DATA_DIR.mkdir(parents=True, exist_ok=True)
load_dotenv(BASE_DIR / ".env")

TOKEN = os.getenv("DISCORD_TOKEN", "").strip()
LOG_LEVEL = os.getenv("LOG_LEVEL", "INFO").upper()
TRUTHY = {"1", "true", "yes", "on"}

logging.basicConfig(
    level=getattr(logging, LOG_LEVEL, logging.INFO),
    format="%(asctime)s | %(levelname)s | %(name)s | %(message)s",
)
log = logging.getLogger("ameer")
emojis.install()


def _load_opus() -> None:
    """Load system libopus before voice cogs inspect readiness or start playback."""
    if discord.opus.is_loaded():
        return
    library = ctypes.util.find_library("opus")
    if not library:
        log.warning("libopus was not found; Discord voice playback will be unavailable.")
        return
    try:
        discord.opus.load_opus(library)
    except (OSError, discord.opus.OpusNotLoaded):
        log.exception("Could not load libopus from %s; Discord voice playback may fail.", library)
    else:
        log.info("Loaded libopus from %s.", library)


_load_opus()


def _owner_id() -> int:
    raw = os.getenv("BOT_OWNER_ID", "").strip()
    if not raw:
        return 0
    try:
        return int(raw)
    except ValueError:
        log.warning("BOT_OWNER_ID must be a number; the owner shortcut is disabled.")
        return 0


OWNER_ID = _owner_id()

INTENTS = discord.Intents.default()
INTENTS.guilds = True
INTENTS.members = True
INTENTS.message_content = True
INTENTS.moderation = True
INTENTS.voice_states = True

EXTENSIONS = (
    "cogs.help",
    "cogs.moderation",
    "cogs.security",
    "cogs.community",
    "cogs.economy",
    "cogs.credits_store",
    "cogs.tickets",
    "cogs.verification",
    "cogs.applications",
    "cogs.emoji_manager",
    "cogs.config",
    "cogs.utility",
    "cogs.welcome",
    "cogs.music",
    "cogs.studio",
    "cogs.extras",
    "cogs.afk",
    "cogs.starboard",
    "cogs.ai",
    "cogs.voice_greeter",
    "cogs.automation",
    "cogs.voice_rooms",
    "cogs.site_sync",
    "cogs.staff_shifts",
    "cogs.command_gate",
    "cogs.onboarding",
    "cogs.streaks",
    "cogs.prison",
    "cogs.autoreact",
    "cogs.counter",
    "cogs.schedule",
    "cogs.appointments",
    "cogs.birthdays",
    "cogs.season",
    "cogs.emergency",
    "cogs.waiting_room",
    "cogs.voice_speaker",
    "cogs.templates",
    "cogs.community_plus",
    "cogs.guard",
    "cogs.setup_center",
    "cogs.insights",
    "cogs.helpdesk",
    "cogs.backups",
    "cogs.ready_templates",
    "cogs.server_logs",
    "cogs.azkar",
)


def command_signature(tree: app_commands.CommandTree) -> str | None:
    """Hash of every command definition. Same hash means Discord already has these exact commands."""
    try:
        payload = [command.to_dict() for command in tree.get_commands()]
        blob = json.dumps(payload, sort_keys=True, ensure_ascii=False, default=str)
    except Exception:
        return None
    return hashlib.sha256(blob.encode("utf-8")).hexdigest()


class AtlasBot(commands.Bot):
    def __init__(self) -> None:
        super().__init__(
            command_prefix=commands.when_mentioned,
            intents=INTENTS,
            help_command=None,
            allowed_mentions=discord.AllowedMentions(everyone=False, roles=True, users=True),
        )
        self.db = Database(DATA_DIR / "ameer.sqlite3")
        self.owner_id = OWNER_ID
        self.started_at = discord.utils.utcnow()
        self.dashboard_server = None
        self.dashboard_task = None
        self._sync_marker = DATA_DIR / ".commands.sha256"
        self.extension_failures: list[str] = []

    async def setup_hook(self) -> None:
        await self.db.connect()
        await emojis.load(self)
        # In the background: the first upload is rate limited and must not delay startup.
        self.emoji_upload = asyncio.create_task(emojis.upload_pack(self))
        for extension in EXTENSIONS:
            try:
                await self.load_extension(extension)
                log.info("Loaded extension %s", extension)
            except Exception:
                self.extension_failures.append(extension)
                log.exception("Could not load extension %s", extension)

        if self.extension_failures:
            log.error(
                "BOT STARTED WITH MISSING FEATURES (%s/%s): %s",
                len(self.extension_failures),
                len(EXTENSIONS),
                ", ".join(self.extension_failures),
            )
        else:
            log.info("All %s feature modules loaded successfully.", len(EXTENSIONS))

        if self.extension_failures:
            log.error(
                "Skipping slash-command sync because one or more cogs failed to load; "
                "this avoids replacing the server command list with an incomplete set."
            )
        else:
            await self._sync_commands()

        if os.getenv("DASHBOARD_ENABLED", "false").lower() in TRUTHY:
            try:
                from dashboard import start_dashboard

                self.dashboard_server, self.dashboard_task = await start_dashboard(self)
                log.info(
                    "Dashboard server started on %s:%s",
                    os.getenv("DASHBOARD_HOST", "127.0.0.1"),
                    os.getenv("DASHBOARD_PORT", "8080"),
                )
            except Exception:
                log.exception("Dashboard could not start; check its OAuth environment variables and dependencies")

    async def _sync_commands(self) -> None:
        """Push slash commands to Discord only when their definitions changed (Discord caps global syncs per day)."""
        signature = command_signature(self.tree)
        forced = os.getenv("FORCE_COMMAND_SYNC", "").strip().lower() in TRUTHY
        try:
            previous = self._sync_marker.read_text(encoding="utf-8").strip() if self._sync_marker.exists() else ""
        except OSError:
            log.exception("Could not read the slash-command sync marker; continuing with a safe sync.")
            previous = ""
        # Version the marker so this release performs one safe sync even if an older
        # marker claims the remote command tree is current.
        marker_value = f"atlas-command-schema-v2:{signature}" if signature else ""
        if not forced and marker_value and marker_value == previous:
            log.info("Slash commands unchanged and already synced for this schema; skipping sync.")
            return
        try:
            synced = await self.tree.sync()
        except (discord.HTTPException, app_commands.CommandSyncFailure):
            log.exception("Slash command sync failed; commands may not reflect the current code")
            return
        log.info("Synced %s application commands", len(synced))
        if signature:
            try:
                self._sync_marker.write_text(marker_value or signature, encoding="utf-8")
            except OSError:
                log.exception("Commands synced, but the local sync marker could not be saved")

    async def close(self) -> None:
        if self.dashboard_server is not None:
            self.dashboard_server.should_exit = True
        if self.dashboard_task is not None:
            try:
                await asyncio.wait_for(self.dashboard_task, timeout=5)
            except (asyncio.TimeoutError, asyncio.CancelledError):
                self.dashboard_task.cancel()
            except Exception:
                log.exception("Dashboard task failed while shutting down")
        try:
            # Let discord.py unload cogs and stop their background loops before closing SQLite.
            await super().close()
        finally:
            try:
                await self.db.close()
            except Exception:
                log.exception("Database shutdown failed")


bot = AtlasBot()


from cogs.site_sync import set_presence  # noqa: E402


@bot.event
async def on_ready() -> None:
    await emojis.load(bot)
    if bot.user:
        log.info("Logged in as %s (%s)", bot.user, bot.user.id)
        presence_text = "⚠️ Check startup logs" if bot.extension_failures else "/help • ATLAS ULTRA"
        if bot.extension_failures:
            await bot.change_presence(activity=discord.Activity(type=discord.ActivityType.watching, name=presence_text))
        else:
            await set_presence(bot, presence_text)


@bot.tree.error
async def on_app_command_error(interaction: discord.Interaction, error: app_commands.AppCommandError) -> None:
    if isinstance(error, app_commands.MissingPermissions):
        message = "ليس لديك الصلاحيات المطلوبة لتنفيذ هذا الأمر."
    elif isinstance(error, app_commands.BotMissingPermissions):
        message = "البوت لا يملك الصلاحيات المطلوبة. افحص صلاحياته ورتبته."
    elif isinstance(error, app_commands.CommandOnCooldown):
        message = f"تمهّل قليلاً. حاول بعد {error.retry_after:.1f} ثانية."
    elif type(error).__name__ == "CommandDisabled":
        message = "هذا الأمر معطّل في هذا السيرفر من لوحة التحكم."
    elif isinstance(error, app_commands.CheckFailure):
        message = "لا يمكنك استخدام هذا الأمر في هذا المكان أو بهذه الصلاحيات."
    else:
        log.error("Unhandled application command error", exc_info=(type(error), error, error.__traceback__))
        message = "حدث خطأ غير متوقع. تم تسجيله، حاول مجدداً أو راجع سجل الاستضافة."

    try:
        if interaction.response.is_done():
            await interaction.followup.send(message, ephemeral=True)
        else:
            await interaction.response.send_message(message, ephemeral=True)
    except discord.HTTPException:
        pass


async def main() -> None:
    if not TOKEN or TOKEN.startswith("PUT_YOUR_"):
        raise RuntimeError("DISCORD_TOKEN is missing. Add your bot token to the .env file or hosting secrets.")
    async with bot:
        await bot.start(TOKEN)


if __name__ == "__main__":
    asyncio.run(main())
