"""مواعيد السيرفر: عناصر لمرة واحدة، مستقلة عن الرسائل المجدولة المتكررة."""
from __future__ import annotations

import logging
import time
from datetime import datetime, timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

import discord
from discord import app_commands
from discord.ext import commands, tasks

from appointment_rules import (
    DEFAULT_TIMEZONE,
    MIN_DURATION_MINUTES,
    MAX_DURATION_MINUTES,
    overlaps,
    parse_appointment_start,
    validate_description,
    validate_duration,
    validate_title,
)
from .common import SUCCESS, WARNING, make_embed, send_error

log = logging.getLogger("ameer.appointments")
MAX_PER_GUILD = 100
MAX_PER_CREATOR = 10
MAX_LIST = 15
REMINDER_MINUTES = 15
NO_MENTIONS = discord.AllowedMentions.none()


class Appointments(commands.Cog):
    appointment = app_commands.Group(
        name="appointment",
        description="مواعيد السيرفر والتنبيهات لمرة واحدة",
        guild_only=True,
    )

    def __init__(self, bot: commands.Bot) -> None:
        self.bot = bot

    async def cog_load(self) -> None:
        self.runner.start()

    async def cog_unload(self) -> None:
        self.runner.cancel()

    @appointment.command(name="create", description="إنشاء موعد لمرة واحدة مع تذكير قبل 15 دقيقة")
    @app_commands.describe(
        title="عنوان الموعد (3 إلى 100 حرف)",
        date="التاريخ المحلي بصيغة YYYY-MM-DD",
        time="الوقت المحلي بصيغة 24 ساعة HH:MM",
        timezone_name="منطقة IANA الزمنية مثل Asia/Amman",
        duration_minutes="مدة الموعد بالدقائق، من 15 إلى 480",
        channel="قناة إرسال التذكير",
        description="وصف اختياري، حتى 1000 حرف",
    )
    async def create(
        self,
        interaction: discord.Interaction,
        title: app_commands.Range[str, 3, 100],
        date: app_commands.Range[str, 10, 10],
        time: app_commands.Range[str, 5, 5],
        timezone_name: app_commands.Range[str, 1, 64] = DEFAULT_TIMEZONE,
        duration_minutes: app_commands.Range[int, MIN_DURATION_MINUTES, MAX_DURATION_MINUTES] = 60,
        channel: discord.TextChannel | None = None,
        description: app_commands.Range[str, 0, 1000] = "",
    ) -> None:
        guild = interaction.guild
        if guild is None:
            return await send_error(interaction, "هذا الأمر متاح داخل السيرفر فقط.")
        target = channel or interaction.channel
        if not isinstance(target, discord.TextChannel) or target.guild.id != guild.id:
            return await send_error(interaction, "اختر قناة نصية من السيرفر نفسه.")
        try:
            start = parse_appointment_start(date, time, timezone_name)
            validate_duration(duration_minutes)
            safe_title = validate_title(title)
            safe_description = validate_description(description)
            zone = ZoneInfo(timezone_name)
        except (ValueError, ZoneInfoNotFoundError) as exc:
            return await send_error(interaction, str(exc))

        start_epoch = start.timestamp()
        end_epoch = start_epoch + duration_minutes * 60
        reminder_epoch = start_epoch - REMINDER_MINUTES * 60
        now_epoch = time_module()
        db = self.bot.db
        try:
            async with db.transaction() as conn:
                cursor = await conn.execute(
                    "SELECT COUNT(*) AS total FROM appointments WHERE guild_id=? AND status='scheduled' AND ends_at>?",
                    (guild.id, now_epoch),
                )
                guild_count = (await cursor.fetchone())["total"]
                if guild_count >= MAX_PER_GUILD:
                    return await send_error(interaction, f"وصل السيرفر للحد الأقصى ({MAX_PER_GUILD}) من المواعيد القادمة.")
                cursor = await conn.execute(
                    "SELECT COUNT(*) AS total FROM appointments WHERE guild_id=? AND creator_id=? AND status='scheduled' AND ends_at>?",
                    (guild.id, interaction.user.id, now_epoch),
                )
                creator_count = (await cursor.fetchone())["total"]
                if creator_count >= MAX_PER_CREATOR:
                    return await send_error(interaction, f"لديك بالفعل {MAX_PER_CREATOR} مواعيد قادمة؛ ألغِ موعداً أو انتظر انتهاءه.")
                cursor = await conn.execute(
                    "SELECT starts_at,ends_at FROM appointments "
                    "WHERE guild_id=? AND creator_id=? AND status='scheduled' AND ends_at>?",
                    (guild.id, interaction.user.id, now_epoch),
                )
                existing = await cursor.fetchall()
                if overlaps(start_epoch, end_epoch, [(row["starts_at"], row["ends_at"]) for row in existing]):
                    return await send_error(interaction, "لديك موعد آخر يتداخل مع هذه الفترة. اختر وقتاً مختلفاً.")
                cursor = await conn.execute(
                    "INSERT INTO appointments(guild_id,channel_id,creator_id,title,description,starts_at,ends_at,timezone,reminder_at,created_at) "
                    "VALUES(?,?,?,?,?,?,?,?,?,?)",
                    (guild.id, target.id, interaction.user.id, safe_title, safe_description,
                     start_epoch, end_epoch, timezone_name, reminder_epoch, now_epoch),
                )
                appointment_id = cursor.lastrowid
        except Exception:
            log.exception("Could not save appointment")
            return await send_error(interaction, "تعذر حفظ الموعد محلياً؛ لم يتم تأكيد إنشائه.")

        local_start = start.astimezone(zone)
        await interaction.response.send_message(
            embed=make_embed(
                "تم إنشاء الموعد",
                f"**الرقم:** `{appointment_id}`\n**العنوان:** {safe_title}\n"
                f"**الوقت:** {local_start.strftime('%Y-%m-%d %H:%M')} ({timezone_name})\n"
                f"**المدة:** {duration_minutes} دقيقة\n**القناة:** {target.mention}\n"
                f"سيُرسل تذكير واحد قبل الموعد بـ {REMINDER_MINUTES} دقيقة. استخدم `/appointment cancel` للإلغاء.",
                SUCCESS,
            ),
            ephemeral=True,
            allowed_mentions=NO_MENTIONS,
        )

    @appointment.command(name="list", description="عرض المواعيد القادمة في هذا السيرفر")
    async def list_upcoming(self, interaction: discord.Interaction) -> None:
        guild = interaction.guild
        if guild is None:
            return await send_error(interaction, "هذا الأمر متاح داخل السيرفر فقط.")
        rows = await self.bot.db.fetchall(
            "SELECT id,channel_id,creator_id,title,starts_at,timezone FROM appointments "
            "WHERE guild_id=? AND status='scheduled' AND ends_at>? ORDER BY starts_at LIMIT ?",
            (guild.id, time_module(), MAX_LIST),
        )
        if not rows:
            text = "لا توجد مواعيد قادمة حالياً."
        else:
            lines = []
            for row in rows:
                try:
                    zone = ZoneInfo(row["timezone"])
                    when = datetime.fromtimestamp(row["starts_at"], timezone.utc).astimezone(zone)
                    formatted = when.strftime("%Y-%m-%d %H:%M")
                except (ZoneInfoNotFoundError, ValueError, OverflowError):
                    formatted = datetime.fromtimestamp(row["starts_at"], timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
                lines.append(f"`{row['id']}` · **{row['title']}** · {formatted} ({row['timezone']}) · <#{row['channel_id']}> · <@{row['creator_id']}>")
            text = "\n".join(lines)
            if len(rows) == MAX_LIST:
                text += f"\n\nيعرض الأمر أول {MAX_LIST} مواعيد فقط."
        await interaction.response.send_message(
            embed=make_embed("المواعيد القادمة", text, WARNING), ephemeral=True, allowed_mentions=NO_MENTIONS
        )

    @appointment.command(name="cancel", description="إلغاء موعد تملكه أو لديك صلاحية إدارة السيرفر لإلغائه")
    @app_commands.describe(appointment_id="رقم الموعد من /appointment list")
    async def cancel(self, interaction: discord.Interaction, appointment_id: app_commands.Range[int, 1, 2_147_483_647]) -> None:
        guild = interaction.guild
        if guild is None:
            return await send_error(interaction, "هذا الأمر متاح داخل السيرفر فقط.")
        manager = interaction.user.guild_permissions.manage_guild
        if manager:
            changed = await self.bot.db.execute(
                "UPDATE appointments SET status='cancelled' WHERE id=? AND guild_id=? AND status='scheduled'",
                (appointment_id, guild.id),
            )
        else:
            changed = await self.bot.db.execute(
                "UPDATE appointments SET status='cancelled' WHERE id=? AND guild_id=? AND creator_id=? AND status='scheduled'",
                (appointment_id, guild.id, interaction.user.id),
            )
        if not changed:
            return await send_error(interaction, "لم يُعثر على موعد قادم تملكه أو تملك صلاحية إدارته.")
        await interaction.response.send_message("تم إلغاء الموعد؛ لن يُرسل تذكيره.", ephemeral=True)

    @tasks.loop(seconds=30)
    async def runner(self) -> None:
        now = time_module()
        try:
            await self.bot.db.execute(
                "UPDATE appointments SET status='completed' WHERE status='scheduled' AND ends_at<=?",
                (now,),
            )
            rows = await self.bot.db.fetchall(
                "SELECT id,guild_id,channel_id,creator_id,title,description,starts_at,timezone FROM appointments "
                "WHERE status='scheduled' AND reminder_sent=0 AND reminder_at<=? AND ends_at>? "
                "ORDER BY reminder_at LIMIT 100",
                (now, now),
            )
        except Exception:
            log.exception("Could not read due appointment reminders")
            return
        for row in rows:
            try:
                # Claim before the network send: crash/restart can never repeat an already-claimed reminder.
                claimed = await self.bot.db.execute(
                    "UPDATE appointments SET reminder_sent=1 WHERE id=? AND status='scheduled' AND reminder_sent=0",
                    (row["id"],),
                )
                if not claimed:
                    continue
                channel = self.bot.get_channel(row["channel_id"])
                send = getattr(channel, "send", None)
                if not callable(send):
                    log.warning("Appointment %s reminder channel is unavailable; one-shot reminder was skipped", row["id"])
                    continue
                zone = ZoneInfo(row["timezone"])
                local_start = datetime.fromtimestamp(row["starts_at"], timezone.utc).astimezone(zone)
                body = f"<@{row['creator_id']}> تذكير بموعد **{row['title']}** بعد {REMINDER_MINUTES} دقيقة.\nالوقت: {local_start.strftime('%Y-%m-%d %H:%M')} ({row['timezone']})"
                if row["description"]:
                    body += f"\n{row['description']}"
                await send(body, allowed_mentions=NO_MENTIONS)
            except Exception:
                log.exception("Appointment %s one-shot reminder failed", row["id"])

    @runner.before_loop
    async def before_runner(self) -> None:
        await self.bot.wait_until_ready()


# Keep clock access patchable in tests without mutating system time.
def time_module() -> float:
    return time.time()


async def setup(bot: commands.Bot) -> None:
    await bot.add_cog(Appointments(bot))
