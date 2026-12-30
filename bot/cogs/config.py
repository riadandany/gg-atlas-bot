from __future__ import annotations

import json
import logging
import time
from io import BytesIO

import discord
from discord import app_commands
from discord.ext import commands

from database import DEFAULTS
from .common import assignable_role, complaint_channel_is_private, make_embed, send_error


# الإعدادات التي يحفظها البوت لكل سيرفر، وتُستعاد من النسخة الاحتياطية بعد التحقق من نوعها.
EXTRA_TEXT_KEYS = {"ticket_welcome", "ticket_prefix"}
EXTRA_OBJECT_KEYS = {"ticket_types", "panel", "shop"}
logger = logging.getLogger(__name__)


def _valid_setting(key: str, value) -> bool:
    if key in EXTRA_TEXT_KEYS:
        return value is None or (isinstance(value, str) and len(value) <= 1000)
    if key in EXTRA_OBJECT_KEYS:
        return value is None or isinstance(value, (dict, list))
    if key not in DEFAULTS:
        return False
    default = DEFAULTS[key]
    if key == "raid_mode":
        return value in {"notify", "kick_new"}
    if key == "nuke_mode":
        return value in {"timeout", "kick"}
    if isinstance(default, bool):
        return type(value) is bool
    if isinstance(default, int):
        return type(value) is int and value >= 0
    if isinstance(default, list):
        return isinstance(value, list) and all(isinstance(item, str) for item in value)
    if isinstance(default, str):
        return isinstance(value, str)
    if default is None:
        # قنوات ورتب: معرفات Discord أرقام صحيحة موجبة، أو None.
        return value is None or (type(value) is int and value > 0)
    return False


class Config(commands.Cog):
    def __init__(self, bot: commands.Bot) -> None:
        self.bot = bot

    @app_commands.command(name="setlogs", description="تحديد قناة سجلات الإدارة والحماية")
    @app_commands.checks.has_permissions(manage_guild=True)
    async def setlogs(self, interaction: discord.Interaction, channel: discord.TextChannel) -> None:
        await self.bot.db.set(interaction.guild.id, "log_channel", channel.id)
        await interaction.response.send_message(f"✅ قناة السجلات أصبحت {channel.mention}.", ephemeral=True)

    @app_commands.command(name="setwelcome", description="إعداد قناة ورسالة الترحيب المصوّرة")
    @app_commands.checks.has_permissions(manage_guild=True)
    async def setwelcome(
        self,
        interaction: discord.Interaction,
        channel: discord.TextChannel,
        message: app_commands.Range[str, 1, 1000] = "أهلاً {user} نورت {server}! أنت العضو رقم {count} 🎉",
        image: bool = True,
    ) -> None:
        await self.bot.db.set(interaction.guild.id, "welcome_channel", channel.id)
        await self.bot.db.set(interaction.guild.id, "welcome_text", message)
        await self.bot.db.set(interaction.guild.id, "welcome_image", image)
        await interaction.response.send_message(
            f"✅ تم ضبط الترحيب في {channel.mention}. الصورة: **{'مفعّلة' if image else 'متوقفة'}**.\nالمتغيرات: `{{user}}` `{{username}}` `{{server}}` `{{count}}`.",
            ephemeral=True,
        )

    @app_commands.command(name="setgoodbye", description="تحديد قناة ورسالة مغادرة الأعضاء")
    @app_commands.checks.has_permissions(manage_guild=True)
    async def setgoodbye(
        self,
        interaction: discord.Interaction,
        channel: discord.TextChannel,
        message: app_commands.Range[str, 1, 1000] = "غادر {user} السيرفر. نتمنى له التوفيق.",
    ) -> None:
        await self.bot.db.set(interaction.guild.id, "goodbye_channel", channel.id)
        await self.bot.db.set(interaction.guild.id, "goodbye_text", message)
        await interaction.response.send_message(f"✅ تم ضبط رسالة المغادرة في {channel.mention}.", ephemeral=True)

    @app_commands.command(name="setautorole", description="تحديد رتبة تلقائية للأعضاء الجدد؛ اتركها فارغة للإيقاف")
    @app_commands.checks.has_permissions(manage_roles=True)
    async def setautorole(self, interaction: discord.Interaction, role: discord.Role | None = None) -> None:
        if role and not assignable_role(interaction.guild, role):
            return await send_error(interaction, "اختر رتبة عادية بلا صلاحية Administrator وأدنى من رتبة البوت.")
        await self.bot.db.set(interaction.guild.id, "autorole_id", role.id if role else None)
        await interaction.response.send_message(
            f"✅ الرتبة التلقائية: {role.mention if role else 'متوقفة'}.", ephemeral=True
        )

    @app_commands.command(name="setsuggest", description="تحديد قناة استقبال الاقتراحات")
    @app_commands.checks.has_permissions(manage_guild=True)
    async def setsuggest(self, interaction: discord.Interaction, channel: discord.TextChannel) -> None:
        await self.bot.db.set(interaction.guild.id, "suggest_channel", channel.id)
        await interaction.response.send_message(f"✅ قناة الاقتراحات: {channel.mention}.", ephemeral=True)

    @app_commands.command(name="setcomplaints", description="تحديد قناة الشكاوى الخاصة بالإدارة")
    @app_commands.checks.has_permissions(manage_guild=True)
    async def setcomplaints(self, interaction: discord.Interaction, channel: discord.TextChannel) -> None:
        if not complaint_channel_is_private(interaction.guild, channel):
            return await send_error(interaction, "قناة الشكاوى يجب أن تكون مخفية عن @everyone؛ اضبط صلاحياتها أولاً.")
        await self.bot.db.set(interaction.guild.id, "complaint_channel", channel.id)
        await interaction.response.send_message(f"✅ قناة الشكاوى: {channel.mention}. اجعلها خاصة بفريق الإدارة.", ephemeral=True)

    @app_commands.command(name="settickets", description="ضبط تصنيف التذاكر ورتبة الدعم وقناة النسخ")
    @app_commands.checks.has_permissions(manage_guild=True)
    async def settickets(
        self,
        interaction: discord.Interaction,
        category: discord.CategoryChannel,
        support_role: discord.Role | None = None,
        transcript_channel: discord.TextChannel | None = None,
    ) -> None:
        if transcript_channel is not None:
            bot_member = interaction.guild.me
            if bot_member is None:
                return await send_error(interaction, "تعذر التحقق من صلاحيات البوت داخل السيرفر.")
            permissions = transcript_channel.permissions_for(bot_member)
            if not (permissions.view_channel and permissions.send_messages and permissions.attach_files):
                return await send_error(
                    interaction,
                    "قناة النسخ تحتاج صلاحيات View Channel وSend Messages وAttach Files للبوت.",
                )
        await self.bot.db.set(interaction.guild.id, "ticket_category", category.id)
        await self.bot.db.set(interaction.guild.id, "ticket_support_role", support_role.id if support_role else None)
        await self.bot.db.set(interaction.guild.id, "ticket_log_channel", transcript_channel.id if transcript_channel else None)
        await interaction.response.send_message(
            "✅ تم ضبط نظام التذاكر.\n"
            f"**التصنيف:** {category.name}\n"
            f"**فريق الدعم:** {support_role.mention if support_role else 'صلاحيات الإدارة فقط'}\n"
            f"**نسخ المحادثات:** {transcript_channel.mention if transcript_channel else 'إرسالها لصاحب التذكرة عند الإمكان'}",
            ephemeral=True,
        )

    @app_commands.command(name="setlevelchannel", description="تحديد قناة رسائل ترقية المستوى")
    @app_commands.checks.has_permissions(manage_guild=True)
    async def setlevelchannel(self, interaction: discord.Interaction, channel: discord.TextChannel | None = None) -> None:
        await self.bot.db.set(interaction.guild.id, "level_up_channel", channel.id if channel else None)
        await interaction.response.send_message(
            f"✅ قناة إشعارات المستوى: {channel.mention if channel else 'القناة التي يكتب فيها العضو'}.", ephemeral=True
        )

    @app_commands.command(name="antispamlimit", description="تحديد عدد الرسائل والمدة قبل إجراء Anti-Spam")
    @app_commands.checks.has_permissions(manage_guild=True)
    async def antispamlimit(
        self,
        interaction: discord.Interaction,
        messages: app_commands.Range[int, 3, 15],
        seconds: app_commands.Range[int, 3, 30],
        timeout_seconds: app_commands.Range[int, 10, 3600] = 60,
    ) -> None:
        await self.bot.db.set(interaction.guild.id, "spam_threshold", messages)
        await self.bot.db.set(interaction.guild.id, "spam_window", seconds)
        await self.bot.db.set(interaction.guild.id, "spam_timeout_seconds", timeout_seconds)
        await interaction.response.send_message(
            f"✅ Anti-Spam: {messages} رسائل خلال {seconds} ثوانٍ، والمهلة {timeout_seconds} ثانية.", ephemeral=True
        )

    @app_commands.command(name="raidthreshold", description="ضبط حد رصد الاندفاع ومدة الحساب الحديث")
    @app_commands.checks.has_permissions(administrator=True)
    async def raidthreshold(
        self,
        interaction: discord.Interaction,
        joins: app_commands.Range[int, 3, 30],
        seconds: app_commands.Range[int, 5, 120],
        new_account_days: app_commands.Range[int, 0, 90] = 3,
    ) -> None:
        await self.bot.db.set(interaction.guild.id, "raid_threshold", joins)
        await self.bot.db.set(interaction.guild.id, "raid_window", seconds)
        await self.bot.db.set(interaction.guild.id, "new_account_days", new_account_days)
        await interaction.response.send_message(
            f"✅ Anti-Raid: {joins} انضمام خلال {seconds} ثانية؛ الحساب الحديث أقل من {new_account_days} يوم.",
            ephemeral=True,
        )

    @app_commands.command(name="nukethreshold", description="ضبط عدد العمليات التخريبية والمدة لرصد Anti-Nuke")
    @app_commands.checks.has_permissions(administrator=True)
    async def nukethreshold(
        self,
        interaction: discord.Interaction,
        actions: app_commands.Range[int, 2, 10],
        seconds: app_commands.Range[int, 5, 120],
        timeout_minutes: app_commands.Range[int, 1, 10080] = 60,
    ) -> None:
        await self.bot.db.set(interaction.guild.id, "nuke_threshold", actions)
        await self.bot.db.set(interaction.guild.id, "nuke_window", seconds)
        await self.bot.db.set(interaction.guild.id, "nuke_timeout_minutes", timeout_minutes)
        await interaction.response.send_message(
            f"✅ Anti-Nuke: {actions} عمليات خلال {seconds} ثانية؛ المهلة {timeout_minutes} دقيقة.", ephemeral=True
        )

    @app_commands.command(name="settings", description="عرض إعدادات ATLAS لهذا السيرفر")
    @app_commands.checks.has_permissions(manage_guild=True)
    async def settings(self, interaction: discord.Interaction) -> None:
        data = await self.bot.db.settings(interaction.guild.id)

        def channel(key: str) -> str:
            value = data.get(key)
            return f"<#{value}>" if value else "غير محدد"

        def state(key: str) -> str:
            return "🟢 يعمل" if data.get(key) else "🔴 متوقف"

        embed = make_embed("⚙️ إعدادات ATLAS BOT ULTRA")
        embed.add_field(name="القنوات", value=(
            f"السجلات: {channel('log_channel')}\nالترحيب: {channel('welcome_channel')}\nالمغادرة: {channel('goodbye_channel')}\n"
            f"الاقتراحات: {channel('suggest_channel')}\nالشكاوى: {channel('complaint_channel')}\nنسخ التذاكر: {channel('ticket_log_channel')}"
        ), inline=False)
        embed.add_field(name="الحماية", value=(
            f"Anti-Link: {state('anti_link')}\nAnti-Spam: {state('anti_spam')}\n"
            f"Anti-Raid: {state('anti_raid')} ({data.get('raid_mode')})\nAnti-Nuke: {state('anti_nuke')} ({data.get('nuke_mode')})"
        ), inline=True)
        auto_role = f"<@&{data['autorole_id']}>" if data.get("autorole_id") else "غير محددة"
        embed.add_field(name="أخرى", value=(
            f"صورة الترحيب: {'نعم' if data.get('welcome_image') else 'لا'}\n"
            f"الرتبة التلقائية: {auto_role}"
        ), inline=True)
        await interaction.response.send_message(embed=embed, ephemeral=True)

    @app_commands.command(name="testwelcome", description="معاينة بطاقة الترحيب في هذه القناة")
    @app_commands.checks.has_permissions(manage_guild=True)
    async def testwelcome(self, interaction: discord.Interaction) -> None:
        from .welcome import make_welcome_image

        member = interaction.user
        file = await make_welcome_image(member)
        if file is None:
            return await send_error(interaction, "تعذر إنشاء بطاقة الترحيب على هذا الجهاز؛ راجع تثبيت Pillow في السجل.")
        embed = make_embed("✨ معاينة بطاقة الترحيب", f"هذه معاينة للصورة التي ستظهر للأعضاء الجدد في **{interaction.guild.name}**.")
        embed.set_image(url="attachment://atlas-welcome.png")
        await interaction.response.send_message(embed=embed, file=file, ephemeral=True)

    @app_commands.command(name="backup", description="تنزيل نسخة احتياطية من إعدادات هذا السيرفر")
    @app_commands.checks.has_permissions(administrator=True)
    async def backup(self, interaction: discord.Interaction) -> None:
        data = await self.bot.db.settings(interaction.guild.id)
        data["_guild_id"] = interaction.guild.id
        data["_created_at"] = int(time.time())
        payload = json.dumps(data, ensure_ascii=False, indent=2).encode("utf-8")
        file = discord.File(BytesIO(payload), filename=f"ameer-backup-{interaction.guild.id}.json")
        await interaction.response.send_message("✅ هذه نسخة إعدادات السيرفر. احتفظ بها في مكان آمن.", file=file, ephemeral=True)

    @app_commands.command(name="restore", description="استعادة إعدادات السيرفر من نسخة JSON")
    @app_commands.checks.has_permissions(administrator=True)
    async def restore(self, interaction: discord.Interaction, file: discord.Attachment) -> None:
        if not file.filename.lower().endswith(".json") or file.size > 200_000:
            return await send_error(interaction, "ارفع ملف JSON صالحاً بحجم أقل من 200KB.")
        try:
            data = json.loads((await file.read()).decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            return await send_error(interaction, "تعذر قراءة ملف النسخة؛ تأكد أنه JSON صالح.")
        if not isinstance(data, dict):
            return await send_error(interaction, "محتوى النسخة غير صالح.")
        try:
            backup_guild_id = int(data.get("_guild_id", 0))
        except (TypeError, ValueError):
            backup_guild_id = 0
        if backup_guild_id != interaction.guild.id:
            return await send_error(interaction, "هذه النسخة لا تخص هذا السيرفر.")
        settings = {}
        for key, value in data.items():
            if key.startswith("_"):
                continue
            if not _valid_setting(key, value):
                return await send_error(interaction, f"الإعداد `{key}` غير صالح؛ لم يتم تغيير أي إعداد.")
            settings[key] = value
        db = self.bot.db
        try:
            async with db.transaction() as conn:
                for key, value in settings.items():
                    await conn.execute(
                        "INSERT INTO settings(guild_id,key,value) VALUES(?,?,?) "
                        "ON CONFLICT(guild_id,key) DO UPDATE SET value=excluded.value",
                        (interaction.guild.id, key, json.dumps(value, ensure_ascii=False)),
                    )
        except Exception:
            db.invalidate(interaction.guild.id)
            logger.exception("Failed to restore settings for guild %s", interaction.guild.id)
            return await send_error(interaction, "تعذر حفظ النسخة؛ تم التراجع عن التغييرات ولم يتم استبدال الإعدادات.")
        cache = db._settings.get(interaction.guild.id)
        if cache is not None:
            cache.update({key: json.dumps(value, ensure_ascii=False) for key, value in settings.items()})
        restored = len(settings)
        await interaction.response.send_message(f"✅ تمت استعادة **{restored}** إعداداً صالحاً. راجع القنوات والرتب إذا تغيرت.", ephemeral=True)


async def setup(bot: commands.Bot) -> None:
    await bot.add_cog(Config(bot))
