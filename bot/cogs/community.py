from __future__ import annotations

import asyncio
import logging
import random
import time
from datetime import datetime, timezone
from io import BytesIO

import aiosqlite
import discord
from discord import app_commands
from discord.ext import commands, tasks

from emojis import e
from visuals import PIL_OK, render_profile_card
from .common import BRAND, DANGER, SUCCESS, WARNING, complaint_channel_is_private, make_embed, send_error

log = logging.getLogger("ameer.community")
XP_COOLDOWN = 60.0


def level_for_xp(total: int) -> int:
    return int((max(0, total) / 100) ** 0.5)


def xp_for_level(level: int) -> int:
    return 100 * level * level


class GiveawayEndedView(discord.ui.View):
    def __init__(self) -> None:
        super().__init__(timeout=None)
        self.add_item(discord.ui.Button(label="انتهى السحب", style=discord.ButtonStyle.secondary, emoji="🏁", disabled=True))


class GiveawayView(discord.ui.View):
    def __init__(self, bot: commands.Bot) -> None:
        super().__init__(timeout=None)
        self.bot = bot

    @discord.ui.button(label="مشاركة", style=discord.ButtonStyle.success, emoji="🎉", custom_id="ameer:giveaway:join")
    async def join(self, interaction: discord.Interaction, button: discord.ui.Button) -> None:
        # Check the active state and insert the entry in one transaction. This closes
        # the race where a member joins while the scheduled task is ending the giveaway.
        active = False
        inserted = False
        async with self.bot.db.transaction() as conn:
            cur = await conn.execute(
                "SELECT id,status,ends FROM giveaways WHERE message_id=?", (interaction.message.id,)
            )
            row = await cur.fetchone()
            if row and row["status"] == "active" and row["ends"] > time.time():
                active = True
                cur = await conn.execute(
                    "INSERT OR IGNORE INTO giveaway_entries(giveaway_id,user_id) VALUES(?,?)",
                    (row["id"], interaction.user.id),
                )
                inserted = cur.rowcount > 0
        if not active:
            return await interaction.response.send_message("هذا السحب انتهى أو لم يعد متاحاً.", ephemeral=True)
        if not inserted:
            return await interaction.response.send_message("أنت مسجل مسبقاً في هذا السحب 🎉.", ephemeral=True)
        await interaction.response.send_message("تم تسجيل مشاركتك بنجاح! بالتوفيق 🎉", ephemeral=True)


class SuggestionView(discord.ui.View):
    def __init__(self, bot: commands.Bot) -> None:
        super().__init__(timeout=None)
        self.bot = bot

    async def decide(self, interaction: discord.Interaction, status: str) -> None:
        if not isinstance(interaction.user, discord.Member) or not (
            interaction.user.guild_permissions.manage_guild or interaction.user.guild_permissions.manage_messages
        ):
            return await interaction.response.send_message("هذا الزر مخصص للإدارة.", ephemeral=True)
        row = await self.bot.db.fetchone("SELECT id,status,user_id FROM suggestions WHERE message_id=?", (interaction.message.id,))
        if not row or row["status"] != "pending":
            return await interaction.response.send_message("تم اتخاذ قرار على هذا الاقتراح مسبقاً.", ephemeral=True)
        changed = await self.bot.db.execute(
            "UPDATE suggestions SET status=? WHERE id=? AND status='pending'", (status, row["id"])
        )
        if not changed:
            return await interaction.response.send_message("تم اتخاذ قرار على هذا الاقتراح للتو.", ephemeral=True)
        embed = interaction.message.embeds[0].copy() if interaction.message.embeds else make_embed("اقتراح")
        label = "مقبول ✅" if status == "approved" else "مرفوض ❌"
        embed.add_field(name="قرار الإدارة", value=f"**{label}** بواسطة {interaction.user.mention}", inline=False)
        embed.color = SUCCESS if status == "approved" else DANGER
        await interaction.response.edit_message(embed=embed, view=None)
        await self._notify_author(row["user_id"], interaction.guild, status)

    async def _notify_author(self, user_id: int, guild: discord.Guild, status: str) -> None:
        member = guild.get_member(int(user_id))
        if member is None:
            return
        text = "🎉 تم قبول اقتراحك" if status == "approved" else "ℹ️ تمت مراجعة اقتراحك ولم يُقبل هذه المرة"
        try:
            await member.send(f"{text} في **{guild.name}**. شكراً لمشاركتك!")
        except discord.HTTPException:
            pass

    @discord.ui.button(label="قبول", style=discord.ButtonStyle.success, emoji="✅", custom_id="ameer:suggest:approve")
    async def approve(self, interaction: discord.Interaction, button: discord.ui.Button) -> None:
        await self.decide(interaction, "approved")

    @discord.ui.button(label="رفض", style=discord.ButtonStyle.danger, emoji="❌", custom_id="ameer:suggest:reject")
    async def reject(self, interaction: discord.Interaction, button: discord.ui.Button) -> None:
        await self.decide(interaction, "rejected")


class Community(commands.Cog):
    def __init__(self, bot: commands.Bot) -> None:
        self.bot = bot
        self._xp_last: dict[tuple[int, int], float] = {}
        self._giveaway_retry_at: dict[int, float] = {}

    async def cog_load(self) -> None:
        self.finish_due_giveaways.start()

    async def cog_unload(self) -> None:
        self.finish_due_giveaways.cancel()

    @tasks.loop(seconds=15)
    async def finish_due_giveaways(self) -> None:
        try:
            rows = await self.bot.db.fetchall("SELECT * FROM giveaways WHERE status='active' AND ends<=?", (time.time(),))
        except Exception:
            log.exception("Could not read due giveaways")
            return
        now = time.time()
        for row in rows:
            giveaway_id = int(row["id"])
            if self._giveaway_retry_at.get(giveaway_id, 0) > now:
                continue
            try:
                await self.finish_giveaway(row, announce=True)
            except Exception:
                # One broken giveaway must not stop the loop for all the others.
                log.exception("Could not finish giveaway %s", row["id"])

    @finish_due_giveaways.before_loop
    async def before_giveaway_loop(self) -> None:
        await self.bot.wait_until_ready()

    async def finish_giveaway(self, giveaway, *, announce: bool) -> list[int]:
        async with self.bot.db.transaction() as conn:
            cur = await conn.execute("SELECT status FROM giveaways WHERE id=?", (giveaway["id"],))
            status = await cur.fetchone()
            if not status or status["status"] != "active":
                return []
            await conn.execute("UPDATE giveaways SET status='ended' WHERE id=?", (giveaway["id"],))
            cur = await conn.execute("SELECT user_id FROM giveaway_entries WHERE giveaway_id=?", (giveaway["id"],))
            entries = [row["user_id"] for row in await cur.fetchall()]
        winners = random.sample(entries, min(len(entries), int(giveaway["winners"]))) if entries else []
        guild = self.bot.get_guild(int(giveaway["guild_id"]))
        channel = guild.get_channel(int(giveaway["channel_id"])) if guild else None
        if channel:
            try:
                message = await channel.fetch_message(int(giveaway["message_id"]))
                embed = message.embeds[0].copy() if message.embeds else make_embed("🎉 انتهى السحب")
                embed.title = "🏁 انتهى السحب!"
                embed.color = WARNING
                for index in reversed(range(len(embed.fields))):
                    if embed.fields[index].name == "ينتهي":
                        embed.remove_field(index)
                embed.add_field(name="عدد المشاركين", value=str(len(entries)), inline=True)
                embed.add_field(
                    name="الفائزون",
                    value=(", ".join(f"<@{uid}>" for uid in winners) if winners else "لا يوجد مشاركون"),
                    inline=False,
                )
                await message.edit(embed=embed, view=GiveawayEndedView())
                if announce:
                    text = ("🎉 مبروك للفائزين: " + ", ".join(f"<@{uid}>" for uid in winners)) if winners else "انتهى السحب دون مشاركين."
                    try:
                        await channel.send(text, allowed_mentions=discord.AllowedMentions(users=True))
                    except discord.HTTPException:
                        log.exception("Giveaway %s ended, but winner announcement could not be sent", giveaway["id"])
            except discord.NotFound:
                log.warning("Giveaway message %s was deleted before it could be finalized", giveaway["message_id"])
            except (discord.Forbidden, discord.HTTPException):
                # Restore the active state so a later retry can complete the public result.
                await self.bot.db.execute(
                    "UPDATE giveaways SET status='active' WHERE id=? AND status='ended'", (giveaway["id"],)
                )
                self._giveaway_retry_at[int(giveaway["id"])] = time.time() + 300
                log.exception("Could not update giveaway message %s; retrying in five minutes", giveaway["message_id"])
                return []
        else:
            log.warning("Could not find channel for giveaway %s; it was finalized in the database", giveaway["id"])
        self._giveaway_retry_at.pop(int(giveaway["id"]), None)
        return winners

    @app_commands.command(name="suggest", description="إرسال اقتراح للإدارة")
    @app_commands.guild_only()
    async def suggest(self, interaction: discord.Interaction, content: app_commands.Range[str, 8, 1000]) -> None:
        channel_id = await self.bot.db.get(interaction.guild.id, "suggest_channel")
        channel = interaction.guild.get_channel(int(channel_id)) if channel_id else None
        if not isinstance(channel, discord.TextChannel):
            return await send_error(interaction, "لم يتم ضبط قناة الاقتراحات. استخدم `/setsuggest` أولاً.")
        await interaction.response.defer(ephemeral=True)
        embed = make_embed("💡 اقتراح جديد", content, SUCCESS)
        embed.add_field(name="صاحب الاقتراح", value=interaction.user.mention, inline=True)
        embed.add_field(name="الحالة", value="قيد المراجعة", inline=True)
        try:
            message = await channel.send(embed=embed, view=SuggestionView(self.bot))
        except discord.HTTPException:
            return await interaction.followup.send("تعذر إرسال الاقتراح إلى قناة الإدارة. تحقق من صلاحيات البوت.", ephemeral=True)
        try:
            await self.bot.db.execute(
                "INSERT INTO suggestions(guild_id,user_id,kind,message_id,content,status,created) VALUES(?,?, 'suggestion', ?,?,?,?)",
                (interaction.guild.id, interaction.user.id, message.id, content, "pending", time.time()),
            )
        except Exception:
            log.exception("Could not save suggestion %s after posting it", message.id)
            try:
                await message.delete()
            except discord.HTTPException:
                pass
            return await interaction.followup.send("تعذر حفظ الاقتراح في قاعدة البيانات. حاول مرة أخرى لاحقاً.", ephemeral=True)
        await interaction.followup.send("✅ وصل اقتراحك للإدارة، شكراً لمشاركتك.", ephemeral=True)

    @app_commands.command(name="complaint", description="إرسال شكوى إلى قناة الإدارة المخصصة")
    @app_commands.guild_only()
    async def complaint(self, interaction: discord.Interaction, content: app_commands.Range[str, 8, 1500]) -> None:
        channel_id = await self.bot.db.get(interaction.guild.id, "complaint_channel")
        channel = interaction.guild.get_channel(int(channel_id)) if channel_id else None
        if not isinstance(channel, discord.TextChannel):
            return await send_error(interaction, "لم يتم ضبط قناة الشكاوى. استخدم `/setcomplaints` أولاً.")
        if not complaint_channel_is_private(interaction.guild, channel):
            return await send_error(interaction, "قناة الشكاوى ظاهرة لـ @everyone؛ أوقف ظهورها قبل استقبال الشكاوى.")
        embed = make_embed("📨 شكوى جديدة", content, DANGER)
        embed.add_field(name="مقدم الشكوى", value=f"{interaction.user.mention}\n`{interaction.user.id}`", inline=False)
        await interaction.response.defer(ephemeral=True, thinking=True)
        try:
            await channel.send(embed=embed, allowed_mentions=discord.AllowedMentions.none())
        except discord.HTTPException:
            return await interaction.followup.send("تعذر إرسال الشكوى إلى قناة الإدارة. تحقق من صلاحيات البوت.", ephemeral=True)
        await interaction.followup.send("تم إرسال شكواك إلى الإدارة بشكل خاص عبر القناة المحددة.", ephemeral=True)

    @app_commands.command(name="giveaway", description="إنشاء سحب مع زر مشاركة وإنهاء تلقائي")
    @app_commands.guild_only()
    @app_commands.checks.has_permissions(manage_guild=True)
    async def giveaway(
        self,
        interaction: discord.Interaction,
        prize: app_commands.Range[str, 2, 150],
        minutes: app_commands.Range[int, 1, 10080],
        winners: app_commands.Range[int, 1, 20] = 1,
    ) -> None:
        ends = time.time() + minutes * 60
        embed = make_embed(
            "🎉 سحب جديد!",
            f"**الجائزة:** {prize}\n**المنظّم:** {interaction.user.mention}\nاضغط زر المشاركة للدخول.",
            WARNING,
        )
        embed.add_field(name="ينتهي", value=discord.utils.format_dt(datetime.fromtimestamp(ends, tz=timezone.utc), "R"))
        await interaction.response.defer(ephemeral=True)
        try:
            message = await interaction.channel.send(embed=embed, view=GiveawayView(self.bot))
        except discord.HTTPException:
            return await interaction.followup.send("تعذر نشر لوحة السحب. تحقق من صلاحية إرسال الرسائل والتضمينات.", ephemeral=True)
        try:
            await self.bot.db.execute(
                "INSERT INTO giveaways(guild_id,channel_id,message_id,host_id,prize,ends,winners,status) VALUES(?,?,?,?,?,?,?,'active')",
                (interaction.guild.id, interaction.channel.id, message.id, interaction.user.id, prize, ends, winners),
            )
        except Exception:
            log.exception("Could not save giveaway %s after posting it", message.id)
            try:
                await message.delete()
            except discord.HTTPException:
                pass
            return await interaction.followup.send("تعذر حفظ بيانات السحب؛ أزلت اللوحة إن أمكن. حاول مجدداً.", ephemeral=True)
        await interaction.followup.send(f"✅ تم إنشاء السحب. [الانتقال للرسالة]({message.jump_url})", ephemeral=True)

    @app_commands.command(name="reroll", description="إعادة اختيار فائزين من سحب منتهٍ")
    @app_commands.guild_only()
    @app_commands.checks.has_permissions(manage_guild=True)
    async def reroll(self, interaction: discord.Interaction, message_id: str) -> None:
        try:
            numeric_id = int(message_id)
        except ValueError:
            return await send_error(interaction, "أدخل Message ID صحيحاً.")
        row = await self.bot.db.fetchone(
            "SELECT * FROM giveaways WHERE message_id=? AND guild_id=? AND status='ended'",
            (numeric_id, interaction.guild.id),
        )
        if not row:
            return await send_error(interaction, "لم أجد سحباً منتهياً بهذا المعرف.")
        entries = await self.bot.db.fetchall("SELECT user_id FROM giveaway_entries WHERE giveaway_id=?", (row["id"],))
        entrants = [r["user_id"] for r in entries]
        winners = random.sample(entrants, min(len(entrants), int(row["winners"]))) if entrants else []
        channel = interaction.guild.get_channel(int(row["channel_id"]))
        if channel:
            await channel.send(
                "🔄 الفائزون الجدد: " + (", ".join(f"<@{uid}>" for uid in winners) if winners else "لا يوجد مشاركون."),
                allowed_mentions=discord.AllowedMentions(users=True),
            )
        await interaction.response.send_message("تمت إعادة السحب.", ephemeral=True)

    @commands.Cog.listener()
    async def on_message(self, message: discord.Message) -> None:
        if not message.guild or message.author.bot or not isinstance(message.author, discord.Member):
            return
        if message.author.guild_permissions.manage_messages:
            return
        key = (message.guild.id, message.author.id)
        now = time.time()
        last = self._xp_last.get(key)
        if last is not None and now - last < XP_COOLDOWN:
            return  # fast path: most messages cost no database work at all
        if len(self._xp_last) > 50_000:
            self._xp_last.clear()
        self._xp_last[key] = now

        await self.bot.db.ensure_user("xp", *key)
        gained = random.randint(15, 25)
        async with self.bot.db.transaction() as conn:
            cur = await conn.execute("SELECT xp,level FROM xp WHERE guild_id=? AND user_id=?", key)
            row = await cur.fetchone()
            if row is None:
                return
            old_level = int(row["level"])
            total = int(row["xp"]) + gained
            new_level = level_for_xp(total)
            await conn.execute(
                "UPDATE xp SET xp=?,level=?,last_message=? WHERE guild_id=? AND user_id=?",
                (total, new_level, now, *key),
            )
        if new_level > old_level:
            await self._announce_level(message, new_level)

    async def _announce_level(self, message: discord.Message, level: int) -> None:
        channel_id = await self.bot.db.get(message.guild.id, "level_up_channel")
        channel = message.guild.get_channel(int(channel_id)) if channel_id else message.channel
        if channel is None:
            return
        embed = make_embed(
            f"{e('trophy')} ترقية مستوى!",
            f"مبروك {message.author.mention}! وصلت إلى المستوى **{level}**.",
            SUCCESS,
        )
        try:
            await channel.send(embed=embed, allowed_mentions=discord.AllowedMentions(users=True))
        except (discord.Forbidden, discord.HTTPException):
            pass

    @app_commands.command(name="rank", description="عرض بطاقة المستوى والخبرة للعضو")
    @app_commands.guild_only()
    @app_commands.describe(member="العضو المطلوب؛ اتركه فارغاً لبطاقتك")
    async def rank(self, interaction: discord.Interaction, member: discord.Member | None = None) -> None:
        member = member or interaction.user
        await interaction.response.defer()
        guild_id = interaction.guild.id
        await self.bot.db.ensure_user("xp", guild_id, member.id)
        await self.bot.db.ensure_user("economy", guild_id, member.id)
        xp_row = await self.bot.db.fetchone("SELECT xp FROM xp WHERE guild_id=? AND user_id=?", (guild_id, member.id))
        eco = await self.bot.db.fetchone("SELECT balance,bank FROM economy WHERE guild_id=? AND user_id=?", (guild_id, member.id))
        total = int(xp_row["xp"]) if xp_row else 0
        position = await self.bot.db.fetchone("SELECT COUNT(*)+1 AS pos FROM xp WHERE guild_id=? AND xp>?", (guild_id, total))
        level = level_for_xp(total)
        start, end = xp_for_level(level), xp_for_level(level + 1)
        balance = int(eco["balance"]) if eco else 0
        bank = int(eco["bank"]) if eco else 0

        if not PIL_OK:
            embed = make_embed(f"{e('medal')} بطاقة {member.display_name}", "", BRAND)
            embed.add_field(name="المستوى", value=str(level), inline=True)
            embed.add_field(name="الخبرة", value=f"{total:,} XP", inline=True)
            embed.add_field(name="المركز", value=f"#{position['pos']}", inline=True)
            embed.add_field(name="التقدم", value=f"{total - start:,} / {end - start:,} XP", inline=False)
            return await interaction.followup.send(embed=embed)

        avatar = None
        try:
            avatar = await member.display_avatar.with_size(256).read()
        except discord.HTTPException:
            avatar = None
        png = await asyncio.to_thread(
            render_profile_card,
            name=member.display_name,
            rank=int(position["pos"]),
            level=level,
            total_xp=total,
            into_level=total - start,
            needed=end - start,
            balance=balance,
            bank=bank,
            avatar_bytes=avatar,
        )
        embed = make_embed(f"{e('medal')} بطاقة {member.display_name}", "", BRAND)
        embed.set_image(url="attachment://atlas-rank.png")
        await interaction.followup.send(embed=embed, file=discord.File(BytesIO(png), filename="atlas-rank.png"))

    @app_commands.command(name="leaderboard", description="أفضل 10 أعضاء حسب الخبرة")
    @app_commands.guild_only()
    async def leaderboard(self, interaction: discord.Interaction) -> None:
        rows = await self.bot.db.fetchall(
            "SELECT user_id,xp,level FROM xp WHERE guild_id=? AND xp>0 ORDER BY xp DESC LIMIT 10",
            (interaction.guild.id,),
        )
        if not rows:
            return await interaction.response.send_message("لا توجد بيانات خبرة بعد.", ephemeral=True)
        medals = ("🥇", "🥈", "🥉")
        lines = [
            f"{medals[index - 1] if index <= 3 else f'`{index}.`'} <@{row['user_id']}> — المستوى **{row['level']}** · {row['xp']:,} XP"
            for index, row in enumerate(rows, 1)
        ]
        await interaction.response.send_message(embed=make_embed(f"{e('trophy')} لوحة أفضل الأعضاء", "\n".join(lines)))

    @app_commands.command(name="poll", description="إنشاء تصويت سريع بتفاعلات")
    @app_commands.guild_only()
    @app_commands.checks.has_permissions(manage_messages=True)
    async def poll(self, interaction: discord.Interaction, question: app_commands.Range[str, 5, 250]) -> None:
        embed = make_embed("📊 تصويت جديد", question)
        embed.add_field(name="التصويت", value="👍 موافق\n👎 غير موافق", inline=False)
        await interaction.response.defer(ephemeral=True, thinking=True)
        message = None
        try:
            message = await interaction.channel.send(embed=embed)
            await message.add_reaction("👍")
            await message.add_reaction("👎")
        except discord.HTTPException:
            if message is not None:
                try:
                    await message.delete()
                except discord.HTTPException:
                    log.exception("Could not remove incomplete poll message %s", message.id)
            return await interaction.followup.send(
                "تعذر نشر التصويت أو إضافة التفاعلات. تحقق من صلاحيات إرسال الرسائل والتفاعلات.",
                ephemeral=True,
            )
        await interaction.followup.send(f"تم إنشاء التصويت: [اضغط هنا]({message.jump_url})", ephemeral=True)


async def setup(bot: commands.Bot) -> None:
    await bot.add_cog(Community(bot))
    bot.add_view(GiveawayView(bot))
    bot.add_view(SuggestionView(bot))
