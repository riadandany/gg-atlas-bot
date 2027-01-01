"""ATLAS staff shifts. Durable state is owned by the website's Postgres RPCs; AFK here is shift-only."""
from __future__ import annotations

import logging
import time
from datetime import datetime, timezone
from typing import Any

import discord
from discord import app_commands
from discord.ext import commands, tasks

log = logging.getLogger("ameer.staff_shifts")


def _site(bot: commands.Bot):
    cog = bot.get_cog("SiteSync")
    if cog is None:
        raise RuntimeError("مزامنة الموقع غير محمّلة؛ لا يمكن حفظ المناوبة بأمان.")
    return cog


async def _config(bot: commands.Bot, guild_id: int) -> dict[str, Any]:
    record = await bot.db.get(guild_id, "staff_shift_config")
    if not isinstance(record, dict) or not isinstance(record.get("settings"), dict):
        raise RuntimeError("لم تصل إعدادات المناوبات من الموقع بعد؛ انتظر مزامنة البوت.")
    config = record["settings"]
    if not config.get("enabled"):
        raise RuntimeError("نظام المناوبات غير مفعّل من لوحة الموقع.")
    return config


def _has_role(member: discord.Member, role_ids: list[str]) -> bool:
    allowed = {int(value) for value in role_ids if isinstance(value, str) and value.isdigit()}
    return any(role.id in allowed for role in member.roles)


def _owner_or_admin(member: discord.Member) -> bool:
    return member.guild.owner_id == member.id or member.guild_permissions.administrator


async def _authorize(member: discord.Member, config: dict[str, Any], key: str) -> bool:
    if _owner_or_admin(member):
        return True
    permissions = config.get("permissions") or {}
    role_ids = permissions.get(key, [])
    if key == "use_role_ids" and not role_ids:
        return True
    return _has_role(member, role_ids)


def _embed(title: str, description: str, *, color: int = 0xC9A84C) -> discord.Embed:
    return discord.Embed(title=title, description=description, color=color, timestamp=discord.utils.utcnow())


def _duration(seconds: float) -> str:
    minutes = max(0, int(seconds // 60))
    return f"{minutes // 60} ساعة و{minutes % 60} دقيقة"


def _discord_time(value: Any) -> str:
    if not isinstance(value, str):
        return "—"
    parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    return discord.utils.format_dt(parsed, "F")


async def _notify(guild: discord.Guild, config: dict[str, Any], embed: discord.Embed) -> None:
    channel_ids = {str(config.get("log_channel_id") or "")}
    if config.get("shift_notifications_enabled", True):
        channel_ids.add(str(config.get("notification_channel_id") or ""))
    for channel_id in channel_ids - {""}:
        channel = guild.get_channel(int(channel_id))
        if not isinstance(channel, discord.TextChannel):
            continue
        try:
            await channel.send(embed=embed, allowed_mentions=discord.AllowedMentions(users=True, roles=False, everyone=False))
        except discord.HTTPException:
            log.warning("Could not post a staff-shift notification in guild %s", guild.id, exc_info=True)


async def _role(guild: discord.Guild, member: discord.Member, role_id: Any, *, add: bool) -> bool:
    try:
        role = guild.get_role(int(role_id)) if role_id else None
    except (TypeError, ValueError):
        role = None
    if role is None or role.is_default() or role.managed or guild.me is None or role >= guild.me.top_role:
        return False
    if add:
        if role not in member.roles:
            await member.add_roles(role, reason="ATLAS staff shift started")
        return True
    if role in member.roles:
        await member.remove_roles(role, reason="ATLAS staff shift ended")
    return True


class ShiftPanelView(discord.ui.View):
    """Persistent control panel; custom IDs remain stable across bot restarts."""
    def __init__(self, bot: commands.Bot):
        super().__init__(timeout=None)
        self.bot = bot

    async def _act(self, interaction: discord.Interaction, action: str) -> None:
        if not isinstance(interaction.user, discord.Member) or interaction.guild is None:
            return await interaction.response.send_message("تعمل أزرار المناوبات داخل السيرفر فقط.", ephemeral=True)
        await interaction.response.defer(ephemeral=True, thinking=True)
        try:
            config = await _config(self.bot, interaction.guild.id)
            if not await _authorize(interaction.user, config, "use_role_ids"):
                return await interaction.followup.send("لا تملك رتبة مخوّلة لاستخدام نظام المناوبات.", ephemeral=True)
            if action.startswith("afk_") and not config.get("afk_enabled", False):
                return await interaction.followup.send("نظام استراحة المناوبة متوقف حالياً.", ephemeral=True)
            site = _site(self.bot)
            role = interaction.guild.get_role(int(config["shift_role_id"])) if config.get("shift_role_id") else None
            role_owned = action == "start" and role is not None and role not in interaction.user.roles
            result = await site.shift_action(interaction.guild.id, interaction.user.id, action,
                                             role_owned=role_owned,
                                             role_id=str(role.id) if action == "start" and role else None)
            role_warning = None
            try:
                if action == "start" and result.get("role_owned"):
                    await _role(interaction.guild, interaction.user, result.get("role_id") or config.get("shift_role_id"), add=True)
                elif action in ("end", "auto_end") and result.get("role_owned"):
                    if await _role(interaction.guild, interaction.user, result.get("role_id"), add=False):
                        await site.shift_role_released(interaction.guild.id, str(result["shift_id"]))
            except discord.HTTPException:
                log.exception("Shift was committed but its Discord role needs reconciliation in guild %s", interaction.guild.id)
                role_warning = "\nتعذرت مزامنة رتبة المناوبة مؤقتاً؛ سيحاول البوت إصلاحها تلقائياً."
            labels = {
                "start": ("🟢 بدأت المناوبة", "تم تسجيل بداية مناوبتك وحفظها مركزياً."),
                "end": ("⚫ انتهت المناوبة", "تم تسجيل نهاية مناوبتك وحفظها مركزياً."),
                "afk_start": ("☕ بدأت استراحة المناوبة", "توقّف احتساب وقت العمل الفعلي خلال الاستراحة."),
                "afk_end": ("↩️ عُدت من الاستراحة", "استؤنف احتساب وقت العمل الفعلي."),
            }
            title, description = labels[action]
            embed = _embed(title, f"الإداري: {interaction.user.mention}\nالسيرفر: **{interaction.guild.name}**\n{description}{role_warning or ''}")
            if result.get("started_at"):
                embed.add_field(name="وقت البداية", value=_discord_time(result["started_at"]), inline=False)
            if result.get("ended_at"):
                embed.add_field(name="وقت النهاية", value=_discord_time(result["ended_at"]), inline=False)
                embed.add_field(name="وقت العمل الفعلي", value=_duration(float(result.get("work_seconds") or 0)), inline=True)
                embed.add_field(name="وقت AFK", value=_duration(float(result.get("afk_seconds") or 0)), inline=True)
            await _notify(interaction.guild, config, embed)
            await interaction.followup.send(embed=embed, ephemeral=True)
        except Exception as exc:
            await interaction.followup.send(str(exc)[:500] or "تعذّر تنفيذ العملية؛ لم تُحفظ.", ephemeral=True)

    @discord.ui.button(label="بدء المناوبة", emoji="🟢", style=discord.ButtonStyle.success, custom_id="atlas:shift:start")
    async def start(self, interaction: discord.Interaction, _button: discord.ui.Button):
        await self._act(interaction, "start")

    @discord.ui.button(label="إنهاء المناوبة", emoji="⏹️", style=discord.ButtonStyle.danger, custom_id="atlas:shift:end")
    async def end(self, interaction: discord.Interaction, _button: discord.ui.Button):
        await self._act(interaction, "end")

    @discord.ui.button(label="بدء AFK", emoji="☕", style=discord.ButtonStyle.secondary, custom_id="atlas:shift:afk-start")
    async def afk_start(self, interaction: discord.Interaction, _button: discord.ui.Button):
        await self._act(interaction, "afk_start")

    @discord.ui.button(label="إنهاء AFK", emoji="↩️", style=discord.ButtonStyle.primary, custom_id="atlas:shift:afk-end")
    async def afk_end(self, interaction: discord.Interaction, _button: discord.ui.Button):
        await self._act(interaction, "afk_end")


class StaffShifts(commands.Cog):
    def __init__(self, bot: commands.Bot):
        self.bot = bot

    async def cog_load(self) -> None:
        self.bot.add_view(ShiftPanelView(self.bot))
        self.reconcile.start()

    async def cog_unload(self) -> None:
        self.reconcile.cancel()

    @app_commands.command(name="shiftpanel", description="نشر لوحة أزرار المناوبات في هذه القناة")
    @app_commands.guild_only()
    @app_commands.checks.has_permissions(administrator=True)
    async def shiftpanel(self, interaction: discord.Interaction) -> None:
        if interaction.guild is None or not isinstance(interaction.channel, discord.TextChannel):
            return await interaction.response.send_message("اختر قناة نصية داخل السيرفر.", ephemeral=True)
        try:
            config = await _config(self.bot, interaction.guild.id)
            embed = _embed("إدارة مناوبات الطاقم", "استخدم الأزرار لتسجيل بدء المناوبة أو إنهائها، وإدارة استراحة AFK.\n\nتُحفظ الحالة مركزياً وتبقى بعد إعادة تشغيل البوت.")
            await interaction.channel.send(embed=embed, view=ShiftPanelView(self.bot))
            await interaction.response.send_message("تم نشر لوحة المناوبات في هذه القناة.", ephemeral=True)
        except Exception as exc:
            await interaction.response.send_message(str(exc)[:500], ephemeral=True)

    @app_commands.command(name="shiftstatus", description="عرض حالة مناوبتك الحالية")
    @app_commands.guild_only()
    async def shiftstatus(self, interaction: discord.Interaction) -> None:
        if interaction.guild is None:
            return await interaction.response.send_message("يعمل هذا الأمر داخل السيرفر فقط.", ephemeral=True)
        await interaction.response.defer(ephemeral=True)
        try:
            config = await _config(self.bot, interaction.guild.id)
            if not isinstance(interaction.user, discord.Member) or not await _authorize(interaction.user, config, "use_role_ids"):
                return await interaction.followup.send("لا تملك صلاحية الاطلاع على حالة المناوبة.", ephemeral=True)
            state = await _site(self.bot).shift_runtime(interaction.guild.id)
            row = next((s for s in state.get("sessions", []) if s.get("user_id") == str(interaction.user.id) and s.get("active")), None)
            if not row:
                return await interaction.followup.send("حالتك الحالية: **خارج المناوبة**.", ephemeral=True)
            started = datetime.fromisoformat(row["started_at"].replace("Z", "+00:00"))
            afk = row.get("afk_started_at")
            status = "في استراحة AFK" if afk else "على رأس المناوبة"
            elapsed = (datetime.now(timezone.utc) - started).total_seconds()
            if not config.get("afk_counts_as_work", False):
                elapsed -= float(row.get("completed_afk_seconds") or 0)
                if afk:
                    elapsed -= max(0, (datetime.now(timezone.utc) - datetime.fromisoformat(afk.replace("Z", "+00:00"))).total_seconds())
            await interaction.followup.send(embed=_embed("حالة المناوبة", f"الحالة: **{status}**\nبدأت: {discord.utils.format_dt(started, 'F')}\nوقت العمل الفعلي: **{_duration(elapsed)}**."), ephemeral=True)
        except Exception as exc:
            await interaction.followup.send(str(exc)[:500], ephemeral=True)

    @app_commands.command(name="shiftend", description="إنهاء مناوبة إداري آخر بصلاحية مخوّلة")
    @app_commands.guild_only()
    @app_commands.describe(member="الإداري الذي تريد إنهاء مناوبته")
    async def shiftend(self, interaction: discord.Interaction, member: discord.Member) -> None:
        if interaction.guild is None or not isinstance(interaction.user, discord.Member):
            return await interaction.response.send_message("يعمل هذا الأمر داخل السيرفر فقط.", ephemeral=True)
        await interaction.response.defer(ephemeral=True)
        try:
            config = await _config(self.bot, interaction.guild.id)
            if not await _authorize(interaction.user, config, "end_other_shifts_role_ids"):
                return await interaction.followup.send("لا تملك صلاحية إنهاء مناوبة إداري آخر.", ephemeral=True)
            result = await _site(self.bot).shift_action(interaction.guild.id, member.id, "admin_end", actor_id=interaction.user.id)
            role_warning = ""
            try:
                if result.get("role_owned") and await _role(interaction.guild, member, result.get("role_id"), add=False):
                    await _site(self.bot).shift_role_released(interaction.guild.id, str(result["shift_id"]))
            except discord.HTTPException:
                log.exception("Admin-ended shift committed but role cleanup needs retry in guild %s", interaction.guild.id)
                role_warning = "\nتعذرت إزالة رتبة المناوبة مؤقتاً؛ سيحاول البوت إصلاحها تلقائياً."
            embed = _embed("إنهاء مناوبة يدوي", f"تم إنهاء مناوبة {member.mention} بواسطة {interaction.user.mention}.{role_warning}")
            embed.add_field(name="وقت البداية", value=_discord_time(result.get("started_at")), inline=False)
            embed.add_field(name="وقت النهاية", value=_discord_time(result.get("ended_at")), inline=False)
            embed.add_field(name="وقت العمل الفعلي", value=_duration(float(result.get("work_seconds") or 0)), inline=True)
            embed.add_field(name="وقت AFK", value=_duration(float(result.get("afk_seconds") or 0)), inline=True)
            await _notify(interaction.guild, config, embed)
            await interaction.followup.send(embed=embed, ephemeral=True)
        except Exception as exc:
            await interaction.followup.send(str(exc)[:500], ephemeral=True)

    @tasks.loop(seconds=300)
    async def reconcile(self) -> None:
        site = self.bot.get_cog("SiteSync")
        if site is None or not getattr(site, "session", None):
            return
        now = time.time()
        for guild in list(self.bot.guilds):
            try:
                try:
                    state = await site.shift_runtime(guild.id)
                except RuntimeError as exc:
                    log.warning("Shift reconciliation skipped; website API unavailable for guild %s: %s", guild.id, exc)
                    break
                config = state.get("settings") or {}
                sessions = state.get("sessions") or []
                if not config.get("enabled"):
                    continue
                for row in sessions:
                    user_id = int(row["user_id"])
                    member = guild.get_member(user_id)
                    if member is None:
                        try:
                            member = await guild.fetch_member(user_id)
                        except (discord.NotFound, discord.Forbidden, discord.HTTPException):
                            continue
                    shift_id = str(row["id"])
                    owned = bool(row.get("role_owned"))
                    active = bool(row.get("active"))
                    if not active and owned:
                        if await _role(guild, member, row.get("role_id"), add=False):
                            await site.shift_role_released(guild.id, shift_id)
                        continue
                    if active and owned:
                        await _role(guild, member, row.get("role_id"), add=True)
                    started = datetime.fromisoformat(row["started_at"].replace("Z", "+00:00")).timestamp()
                    afk_started = datetime.fromisoformat(row["afk_started_at"].replace("Z", "+00:00")).timestamp() if row.get("afk_started_at") else None
                    max_afk = config.get("max_afk_minutes")
                    if afk_started and isinstance(max_afk, int) and max_afk > 0 and now-afk_started >= max_afk*60:
                        try:
                            end_shift = config.get("afk_limit_action") == "end_shift"
                            result = await site.shift_action(guild.id, user_id, "auto_end" if end_shift else "afk_timeout")
                            if end_shift and result.get("role_owned") and await _role(guild, member, result.get("role_id"), add=False):
                                await site.shift_role_released(guild.id, shift_id)
                            embed = _embed("انتهت المناوبة بسبب تجاوز حد AFK" if end_shift else "انتهت استراحة AFK تلقائياً",
                                f"{member.mention} تجاوز الحد الأقصى للاستراحة." if end_shift else f"{member.mention} تجاوز الحد الأقصى للاستراحة؛ استؤنف احتساب المناوبة.", color=0xE67E22)
                            await _notify(guild, config, embed)
                            try:
                                await member.send(embed=embed)
                            except discord.HTTPException:
                                pass
                        except Exception:
                            log.exception("AFK timeout failed for %s in guild %s", user_id, guild.id)
                        continue
                    max_shift = config.get("max_shift_minutes")
                    if active and config.get("auto_logout_enabled") and isinstance(max_shift, int) and max_shift > 0:
                        elapsed = now-started
                        if not config.get("afk_counts_as_work", False):
                            elapsed -= float(row.get("completed_afk_seconds") or 0)
                        if afk_started and not config.get("afk_counts_as_work", False):
                            elapsed -= max(0, now-afk_started)
                        elapsed_minutes = max(0, elapsed/60)
                        if elapsed_minutes >= max_shift:
                            try:
                                result = await site.shift_action(guild.id, user_id, "auto_end")
                                if result.get("role_owned") and await _role(guild, member, result.get("role_id"), add=False):
                                    await site.shift_role_released(guild.id, shift_id)
                                embed = _embed("انتهت المناوبة تلقائياً", f"تم إنهاء مناوبة {member.mention} بعد بلوغ الحد المحدد.", color=0xE67E22)
                                await _notify(guild, config, embed)
                                try:
                                    await member.send(embed=embed)
                                except discord.HTTPException:
                                    pass
                            except Exception:
                                log.exception("Automatic shift end failed for %s in guild %s", user_id, guild.id)
                        elif max_shift-elapsed_minutes <= int(config.get("warning_before_minutes") or 0):
                            marker = f"shift_warning:{shift_id}"
                            if not await self.bot.db.get(guild.id, marker):
                                await self.bot.db.set(guild.id, marker, True)
                                embed = _embed("تنبيه قرب انتهاء المناوبة", f"{member.mention} بقي نحو {max(1, int(max_shift-elapsed_minutes))} دقيقة على الإنهاء التلقائي.", color=0xE67E22)
                                await _notify(guild, config, embed)
                                try:
                                    await member.send(embed=embed)
                                except discord.HTTPException:
                                    pass
            except Exception:
                log.exception("Shift reconciliation failed in guild %s", guild.id)

    @reconcile.before_loop
    async def before_reconcile(self) -> None:
        await self.bot.wait_until_ready()


async def setup(bot: commands.Bot) -> None:
    await bot.add_cog(StaffShifts(bot))
