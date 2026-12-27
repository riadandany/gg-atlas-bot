from __future__ import annotations

import json
from datetime import datetime, timezone

import discord
from discord import app_commands
from discord.ext import commands

from form_rules import questions
from .common import SUCCESS, WARNING, DANGER, make_embed, log_event, send_error

FORM_TYPES = {
    "staff": "تقديم إدارة",
    "support": "تقديم فريق الدعم",
    "partner": "طلب شراكة",
    "creator": "تقديم صانع محتوى",
    "custom1": "تقديم مخصص 1",
    "custom2": "تقديم مخصص 2",
}
DEFAULT_QUESTIONS = ("اسمك / لقبك", "عمرك", "خبراتك السابقة", "لماذا تريد التقديم؟", "أوقات تواجدك")


class ApplicationModal(discord.ui.Modal):
    def __init__(self, bot: commands.Bot, form_type: str, title: str, asked: list[str]):
        super().__init__(title=title[:45], timeout=600)
        self.bot, self.form_type, self.form_title = bot, form_type, title
        self.fields = [discord.ui.TextInput(label=q, style=discord.TextStyle.paragraph, max_length=700) for q in asked]
        for field in self.fields:
            self.add_item(field)

    async def on_submit(self, interaction: discord.Interaction) -> None:
        guild = interaction.guild
        if guild is None:
            return await interaction.response.send_message("التقديم متاح من داخل السيرفر فقط.", ephemeral=True)
        review_id = await self.bot.db.get(guild.id, "application_review_channel")
        review_channel = guild.get_channel(int(review_id)) if review_id else None
        if not isinstance(review_channel, discord.TextChannel):
            return await interaction.response.send_message("لم تضبط الإدارة قناة مراجعة التقديمات بعد.", ephemeral=True)
        await interaction.response.defer(ephemeral=True)
        answers = {field.label: field.value for field in self.fields}
        async with self.bot.db.transaction() as conn:
            cursor = await conn.execute(
                "INSERT INTO applications(guild_id,user_id,form_type,answers_json,review_channel_id,created) VALUES(?,?,?,?,?,?)",
                (guild.id, interaction.user.id, self.form_type, json.dumps(answers, ensure_ascii=False), review_channel.id, discord.utils.utcnow().timestamp()),
            )
            application_id = int(cursor.lastrowid)
        embed = make_embed(f"📨 {self.form_title}", f"**المتقدم:** {interaction.user.mention}\n**المعرف:** `{interaction.user.id}`\n**رقم الطلب:** `{application_id}`", WARNING)
        for key, value in answers.items():
            embed.add_field(name=key, value=value[:1024], inline=False)
        embed.set_footer(text=f"ATLAS APPLICATION • {application_id} • {datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M UTC')}")
        try:
            message = await review_channel.send(embed=embed, view=ApplicationReviewView(self.bot))
            await self.bot.db.execute("UPDATE applications SET review_message_id=? WHERE id=?", (message.id, application_id))
        except discord.HTTPException:
            await interaction.followup.send("تم حفظ طلبك، لكن تعذر إرساله لقناة المراجعة. أبلغ الإدارة.", ephemeral=True)
            return
        await interaction.followup.send("تم استلام تقديمك وإرساله للإدارة للمراجعة. ستصلك النتيجة برسالة خاصة إذا كانت رسائلك الخاصة مفتوحة.", ephemeral=True)
        await log_event(self.bot, guild, f"📨 تقديم جديد من {interaction.user.mention} — رقم الطلب `{application_id}`.")


class ApplicationOpenButton(discord.ui.DynamicItem[discord.ui.Button], template=r"ameer:application:open:(?P<form>staff|support|partner|creator|custom1|custom2)"):
    def __init__(self, form_type: str):
        super().__init__(discord.ui.Button(label="تقديم الآن", style=discord.ButtonStyle.primary, emoji="📝", custom_id=f"ameer:application:open:{form_type}"))
        self.form_type = form_type

    @classmethod
    async def from_custom_id(cls, interaction, item, match):
        return cls(match["form"])

    async def callback(self, interaction: discord.Interaction) -> None:
        db, guild_id = interaction.client.db, interaction.guild.id
        title = str(await db.get(guild_id, f"app_title_{self.form_type}") or FORM_TYPES[self.form_type])
        asked = questions(await db.get(guild_id, f"app_q_{self.form_type}"), DEFAULT_QUESTIONS)
        await interaction.response.send_modal(ApplicationModal(interaction.client, self.form_type, title, asked))


class ApplicationPanelView(discord.ui.View):
    def __init__(self, form_type: str):
        super().__init__(timeout=None)
        self.add_item(ApplicationOpenButton(form_type))


class ApplicationReviewView(discord.ui.View):
    def __init__(self, bot: commands.Bot):
        super().__init__(timeout=None)
        self.bot = bot

    async def review(self, interaction: discord.Interaction, accepted: bool) -> None:
        if not isinstance(interaction.user, discord.Member) or not (interaction.user.guild_permissions.manage_guild or interaction.user.guild_permissions.administrator):
            return await interaction.response.send_message("هذه الأزرار مخصصة للإدارة.", ephemeral=True)
        if interaction.guild is None or interaction.message is None:
            return await interaction.response.send_message("هذا الزر يعمل داخل السيرفر فقط.", ephemeral=True)
        row = await self.bot.db.fetchone(
            "SELECT * FROM applications WHERE review_message_id=? AND guild_id=?",
            (interaction.message.id, interaction.guild.id),
        )
        if row is None:
            return await interaction.response.send_message("لم أجد سجل هذا الطلب في قاعدة البيانات.", ephemeral=True)
        if row["status"] != "pending":
            return await interaction.response.send_message("تمت مراجعة هذا الطلب مسبقاً.", ephemeral=True)
        status = "accepted" if accepted else "rejected"
        updated = await self.bot.db.execute(
            "UPDATE applications SET status=?,reviewer_id=? WHERE id=? AND status='pending'",
            (status, interaction.user.id, row["id"]),
        )
        if not updated:
            return await interaction.response.send_message("تمت مراجعة هذا الطلب للتو من مسؤول آخر.", ephemeral=True)
        applicant = interaction.guild.get_member(int(row["user_id"]))
        if applicant:
            try:
                await applicant.send(f"{'✅ تم قبول' if accepted else '❌ لم يتم قبول'} طلبك **{FORM_TYPES.get(row['form_type'], 'التقديم')}** في **{interaction.guild.name}**.")
            except discord.HTTPException:
                pass
        embed = interaction.message.embeds[0] if interaction.message.embeds else make_embed("مراجعة تقديم")
        embed.color = SUCCESS if accepted else DANGER
        embed.add_field(name="نتيجة المراجعة", value=f"{'مقبول' if accepted else 'مرفوض'} بواسطة {interaction.user.mention}", inline=False)
        await interaction.response.edit_message(embed=embed, view=None)
        await log_event(self.bot, interaction.guild, f"📋 تمت {'الموافقة على' if accepted else 'رفض'} الطلب رقم `{row['id']}` بواسطة {interaction.user.mention}.")

    @discord.ui.button(label="قبول", style=discord.ButtonStyle.success, emoji="✅", custom_id="ameer:application:accept")
    async def accept(self, interaction: discord.Interaction, button: discord.ui.Button) -> None:
        await self.review(interaction, True)

    @discord.ui.button(label="رفض", style=discord.ButtonStyle.danger, emoji="❌", custom_id="ameer:application:reject")
    async def reject(self, interaction: discord.Interaction, button: discord.ui.Button) -> None:
        await self.review(interaction, False)


class Applications(commands.Cog):
    def __init__(self, bot: commands.Bot):
        self.bot = bot

    @app_commands.command(name="applicationpanel", description="نشر لوحة تقديمات في قناة محددة")
    @app_commands.checks.has_permissions(manage_guild=True)
    @app_commands.choices(form_type=[
        app_commands.Choice(name="تقديم إدارة", value="staff"),
        app_commands.Choice(name="تقديم فريق الدعم", value="support"),
        app_commands.Choice(name="طلب شراكة", value="partner"),
        app_commands.Choice(name="تقديم صانع محتوى", value="creator"),
        app_commands.Choice(name="تقديم مخصص 1", value="custom1"),
        app_commands.Choice(name="تقديم مخصص 2", value="custom2"),
    ])
    async def applicationpanel(self, interaction: discord.Interaction, channel: discord.TextChannel, review_channel: discord.TextChannel, form_type: app_commands.Choice[str]) -> None:
        title = str(await self.bot.db.get(interaction.guild.id, f"app_title_{form_type.value}") or FORM_TYPES[form_type.value])
        embed = make_embed(f"📝 {title}", "يسعدنا اهتمامك بالانضمام إلينا. اضغط الزر أدناه واملأ النموذج بصدق ووضوح. سيتم إرسال طلبك إلى فريق الإدارة للمراجعة.", SUCCESS)
        embed.set_footer(text="ATLAS BOT ULTRA • APPLICATION CENTER")
        await interaction.response.defer(ephemeral=True, thinking=True)
        try:
            await channel.send(embed=embed, view=ApplicationPanelView(form_type.value))
        except discord.HTTPException:
            return await interaction.followup.send("تعذر نشر لوحة التقديم. تحقق من صلاحيات البوت في قناة اللوحة.", ephemeral=True)
        await self.bot.db.set(interaction.guild.id, "application_review_channel", review_channel.id)
        await interaction.followup.send(f"تم نشر لوحة **{title}** في {channel.mention}. وقناة المراجعة: {review_channel.mention}.", ephemeral=True)

    @app_commands.command(name="applicationstats", description="عرض إحصائيات التقديمات")
    @app_commands.checks.has_permissions(manage_guild=True)
    async def applicationstats(self, interaction: discord.Interaction) -> None:
        rows = await self.bot.db.fetchall("SELECT status,COUNT(*) AS total FROM applications WHERE guild_id=? GROUP BY status", (interaction.guild.id,))
        counts = {row["status"]: row["total"] for row in rows}
        embed = make_embed("📊 إحصائيات التقديمات", f"قيد المراجعة: **{counts.get('pending', 0)}**\nمقبولة: **{counts.get('accepted', 0)}**\nمرفوضة: **{counts.get('rejected', 0)}**", SUCCESS)
        await interaction.response.send_message(embed=embed, ephemeral=True)


async def setup(bot: commands.Bot) -> None:
    await bot.add_cog(Applications(bot))
    bot.add_view(ApplicationReviewView(bot))
    bot.add_dynamic_items(ApplicationOpenButton)
