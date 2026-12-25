from __future__ import annotations

import discord
import os
from discord import app_commands
from discord.ext import commands

from .common import BRAND, make_embed, send_error


class Utility(commands.Cog):
    def __init__(self, bot: commands.Bot) -> None:
        self.bot = bot

    @app_commands.command(name="ping", description="قياس سرعة استجابة البوت")
    async def ping(self, interaction: discord.Interaction) -> None:
        latency = round(self.bot.latency * 1000)
        await interaction.response.send_message(f"🏓 Pong! **{latency} ms**", ephemeral=True)

    @app_commands.command(name="serverinfo", description="عرض معلومات السيرفر")
    @app_commands.guild_only()
    async def serverinfo(self, interaction: discord.Interaction) -> None:
        guild = interaction.guild
        embed = make_embed(f"📊 {guild.name}")
        embed.add_field(name="الأعضاء", value=f"{guild.member_count or 0:,}", inline=True)
        embed.add_field(name="القنوات", value=f"{len(guild.channels)}", inline=True)
        embed.add_field(name="الرتب", value=f"{len(guild.roles)}", inline=True)
        embed.add_field(name="التعزيزات", value=f"{guild.premium_subscription_count or 0}", inline=True)
        embed.add_field(name="المالك", value=f"<@{guild.owner_id}>", inline=True)
        embed.add_field(name="المنطقة", value=str(guild.preferred_locale), inline=True)
        embed.add_field(name="تاريخ الإنشاء", value=discord.utils.format_dt(guild.created_at, "D"), inline=False)
        embed.add_field(name="معرف السيرفر", value=f"`{guild.id}`", inline=False)
        if guild.icon:
            embed.set_thumbnail(url=guild.icon.url)
        if guild.banner:
            embed.set_image(url=guild.banner.url)
        await interaction.response.send_message(embed=embed)

    @app_commands.command(name="userinfo", description="عرض معلومات عضو")
    @app_commands.guild_only()
    async def userinfo(self, interaction: discord.Interaction, member: discord.Member | None = None) -> None:
        member = member or interaction.user
        embed = make_embed(f"👤 {member}")
        embed.set_thumbnail(url=member.display_avatar.url)
        embed.add_field(name="الاسم", value=member.mention, inline=True)
        embed.add_field(name="المعرف", value=f"`{member.id}`", inline=True)
        embed.add_field(name="البوت؟", value="نعم" if member.bot else "لا", inline=True)
        embed.add_field(name="تاريخ إنشاء الحساب", value=discord.utils.format_dt(member.created_at, "D"), inline=False)
        if member.joined_at:
            embed.add_field(name="تاريخ الانضمام", value=discord.utils.format_dt(member.joined_at, "F"), inline=False)
        roles = [role.mention for role in reversed(member.roles) if not role.is_default()]
        embed.add_field(name=f"الرتب ({len(roles)})", value="، ".join(roles[:15]) or "لا توجد", inline=False)
        await interaction.response.send_message(embed=embed)

    @app_commands.command(name="avatar", description="عرض صورة حساب عضو بجودة عالية")
    async def avatar(self, interaction: discord.Interaction, member: discord.Member | None = None) -> None:
        member = member or interaction.user
        embed = make_embed(f"🖼️ صورة {member.display_name}")
        embed.set_image(url=member.display_avatar.with_size(1024).url)
        await interaction.response.send_message(embed=embed)

    @app_commands.command(name="stats", description="إحصائيات البوت وأنظمة السيرفر")
    @app_commands.guild_only()
    async def stats(self, interaction: discord.Interaction) -> None:
        guild_id = interaction.guild.id
        xp = await self.bot.db.fetchone("SELECT COUNT(*) AS n FROM xp WHERE guild_id=?", (guild_id,))
        economy = await self.bot.db.fetchone("SELECT COUNT(*) AS n FROM economy WHERE guild_id=?", (guild_id,))
        tickets = await self.bot.db.fetchone("SELECT COUNT(*) AS n FROM tickets WHERE guild_id=? AND status='open'", (guild_id,))
        giveaways = await self.bot.db.fetchone("SELECT COUNT(*) AS n FROM giveaways WHERE guild_id=? AND status='active'", (guild_id,))
        embed = make_embed("📈 إحصائيات ATLAS BOT ULTRA")
        embed.add_field(name="سيرفرات البوت", value=str(len(self.bot.guilds)), inline=True)
        embed.add_field(name="أعضاء السيرفر", value=str(interaction.guild.member_count or 0), inline=True)
        embed.add_field(name="Ping", value=f"{round(self.bot.latency * 1000)} ms", inline=True)
        embed.add_field(name="أعضاء XP", value=str(xp["n"]), inline=True)
        embed.add_field(name="حسابات الاقتصاد", value=str(economy["n"]), inline=True)
        embed.add_field(name="تذاكر مفتوحة", value=str(tickets["n"]), inline=True)
        embed.add_field(name="سحوبات فعالة", value=str(giveaways["n"]), inline=True)
        await interaction.response.send_message(embed=embed, ephemeral=True)

    @app_commands.command(name="botinfo", description="معلومات عن ATLAS BOT ULTRA")
    async def botinfo(self, interaction: discord.Interaction) -> None:
        user = self.bot.user
        embed = make_embed("✦ ATLAS BOT ULTRA", "بوت متعدد الأنظمة للإدارة والحماية والمجتمع.")
        if user:
            embed.set_thumbnail(url=user.display_avatar.url)
            embed.add_field(name="الحساب", value=f"{user.mention}\n`{user.id}`", inline=True)
        embed.add_field(name="إصدار discord.py", value=discord.__version__, inline=True)
        embed.add_field(name="عدد السيرفرات", value=str(len(self.bot.guilds)), inline=True)
        embed.add_field(name="مدة التشغيل", value=discord.utils.format_dt(self.bot.started_at, "R"), inline=False)
        await interaction.response.send_message(embed=embed)

    @app_commands.command(name="announce", description="إرسال إعلان بتنسيق مرتب إلى قناة")
    @app_commands.checks.has_permissions(manage_guild=True)
    @app_commands.guild_only()
    async def announce(
        self,
        interaction: discord.Interaction,
        title: app_commands.Range[str, 1, 180],
        message: app_commands.Range[str, 1, 3500],
        channel: discord.TextChannel | None = None,
        role: discord.Role | None = None,
    ) -> None:
        await interaction.response.defer(ephemeral=True)
        destination = channel or interaction.channel
        embed = make_embed(f"📢 {title}", message, BRAND)
        embed.set_author(name=interaction.guild.name, icon_url=interaction.guild.icon.url if interaction.guild.icon else None)
        embed.timestamp = discord.utils.utcnow()
        try:
            await destination.send(
                content=role.mention if role else None,
                embed=embed,
                allowed_mentions=discord.AllowedMentions(roles=[role] if role else [], everyone=False, users=False),
            )
        except discord.Forbidden:
            return await send_error(interaction, "لا أملك صلاحية الإرسال في القناة المحددة.")
        await interaction.followup.send(f"✅ تم إرسال الإعلان إلى {destination.mention}.", ephemeral=True)

    @app_commands.command(name="invite", description="إنشاء رابط دعوة البوت")
    async def invite(self, interaction: discord.Interaction) -> None:
        if not self.bot.user:
            return await send_error(interaction, "تعذر تحديد حساب البوت حالياً.")
        permissions = discord.Permissions(
            view_channel=True,
            send_messages=True,
            embed_links=True,
            attach_files=True,
            read_message_history=True,
            manage_messages=True,
            moderate_members=True,
            kick_members=True,
            ban_members=True,
            manage_channels=True,
            manage_roles=True,
            view_audit_log=True,
            connect=True,
            speak=True,
        )
        url = discord.utils.oauth_url(self.bot.user.id, permissions=permissions, scopes=("bot", "applications.commands"))
        await interaction.response.send_message(f"🔗 [اضغط هنا لإضافة ATLAS BOT ULTRA]({url})", ephemeral=True)

    @app_commands.command(name="dashboard", description="عرض رابط لوحة تحكم البوت")
    async def dashboard(self, interaction: discord.Interaction) -> None:
        url = os.getenv("DASHBOARD_PUBLIC_URL", "").strip().rstrip("/")
        enabled = os.getenv("DASHBOARD_ENABLED", "false").lower() in {"1", "true", "yes", "on"}
        if not enabled or not url:
            return await send_error(interaction, "لوحة التحكم غير مفعّلة. راجع إعدادات DASHBOARD في ملف .env.")
        await interaction.response.send_message(f"⚙️ [فتح لوحة تحكم ATLAS]({url})", ephemeral=True)


async def setup(bot: commands.Bot) -> None:
    await bot.add_cog(Utility(bot))
