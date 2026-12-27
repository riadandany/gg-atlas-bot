"""نظام الستريك: يحسب الرسائل اليومية في روم محدد، ويعطي دروعاً ويسمح بالاسترجاع.

القواعد الكاملة (الكسر، الدروع، الاسترجاع) موجودة في streak_rules.py ومختبرة لحالها.
هذا الملف يربطها بقاعدة بيانات ATLAS والأوامر والتذكيرات.
"""
from __future__ import annotations

import asyncio
import logging
from datetime import date

import discord
from discord import app_commands
from discord.ext import commands, tasks

from emojis import e
from streak_rules import (
    MAX_SHIELDS,
    REMIND_AT,
    Outcome,
    StreakState,
    can_restore,
    days_to_next_shield,
    display_current,
    is_restore_phrase,
    register_message,
    reminder_kind,
    restore,
    shields_slots,
    today,
)
from .common import BRAND, SUCCESS, WARNING, make_embed

log = logging.getLogger("ameer.streaks")

FIRE = "🔥"
RESTORE_COMMAND_HINT = "**ارجاع الستريك**"


def _day(raw: str | None) -> date | None:
    return date.fromisoformat(raw) if raw else None


def _iso(value: date | None) -> str | None:
    return value.isoformat() if value else None


def _state_from_row(row) -> StreakState:
    return StreakState(
        current=row["current"],
        best=row["best"],
        last_day=_day(row["last_day"]),
        shields=row["shields"],
        lost=row["lost"],
        lost_day=_day(row["lost_day"]),
    )


def _rank_icon(current: int) -> str:
    if current >= 100:
        return "🥇"
    if current >= 50:
        return "🥈"
    return "🥉"


def _attachment_kind(message: discord.Message) -> tuple[str, str] | None:
    """يحدد نوع المرفق البارز بالرسالة (صورة/رسالة صوتية/ملف) حتى تنعرف أنه انحسب.

    الرسائل الصوتية من ديسكورد تنعلّم بعلم خاص (message.flags.voice)، والصور
    والملفات الصوتية العادية تنعرف من content_type الخاص بالمرفق. هذا للعرض فقط؛
    التسجيل بحد ذاته (register_message) يحسب أي رسالة بغض النظر عن نوعها.
    """
    if getattr(message.flags, "voice", False):
        return "🎙️", "رسالة صوتية"
    for att in message.attachments:
        ctype = (att.content_type or "").lower()
        if ctype.startswith("image/"):
            return "🖼️", "صورة"
        if ctype.startswith("audio/"):
            return "🎙️", "رسالة صوتية"
    if message.attachments:
        return "📎", "ملف"
    return None


class Streaks(commands.GroupCog, group_name="streak", group_description="إدارة الستريك ومتابعة السلاسل اليومية"):
    def __init__(self, bot: commands.Bot) -> None:
        self.bot = bot
        # قفل واحد يمنع حساب رسالتين لنفس العضو في نفس اللحظة (تكرار اليوم أو ضياع الدروع).
        self._lock = asyncio.Lock()

    async def cog_load(self) -> None:
        self.reminder_loop.start()

    async def cog_unload(self) -> None:
        self.reminder_loop.cancel()

    # ---------- قاعدة البيانات ----------

    async def _load(self, guild_id: int, user_id: int) -> StreakState:
        row = await self.bot.db.fetchone(
            "SELECT current,best,last_day,shields,lost,lost_day FROM streaks WHERE guild_id=? AND user_id=?",
            (guild_id, user_id),
        )
        return _state_from_row(row) if row else StreakState()

    async def _save(self, guild_id: int, user_id: int, state: StreakState) -> None:
        await self.bot.db.execute(
            "INSERT INTO streaks(guild_id,user_id,current,best,last_day,shields,lost,lost_day) "
            "VALUES(?,?,?,?,?,?,?,?) "
            "ON CONFLICT(guild_id,user_id) DO UPDATE SET current=excluded.current, best=excluded.best, "
            "last_day=excluded.last_day, shields=excluded.shields, lost=excluded.lost, lost_day=excluded.lost_day",
            (
                guild_id, user_id, state.current, state.best, _iso(state.last_day),
                state.shields, state.lost, _iso(state.lost_day),
            ),
        )

    # ---------- الرسائل ----------

    @commands.Cog.listener()
    async def on_message(self, message: discord.Message) -> None:
        if message.author.bot or message.guild is None:
            return
        room = await self.bot.db.get(message.guild.id, "streak_channel")
        if not room or message.channel.id != int(room):
            return

        wants_restore = is_restore_phrase(message.content)
        day = today()
        async with self._lock:
            state = await self._load(message.guild.id, message.author.id)
            outcome = restore(state, day) if wants_restore else register_message(state, day)
            if outcome.state != state:
                await self._save(message.guild.id, message.author.id, outcome.state)

        kind = _attachment_kind(message)
        try:
            if wants_restore:
                await self._reply_restore(message, outcome)
            elif outcome.counted:
                await self._reply_counted(message, outcome, kind)
        except discord.HTTPException:
            log.warning("Could not reply in streak room %s", message.channel.id, exc_info=True)

    async def _reply_restore(self, message: discord.Message, outcome: Outcome) -> None:
        if outcome.failed_reason == "nothing":
            await message.reply("ماكو ستريك ترجعه.", mention_author=False)
            return
        if outcome.failed_reason == "no_shields":
            await message.reply(
                "خلصت دروعك، ما تگدر ترجعه. تبدي من جديد.", mention_author=False
            )
            return
        embed = self._card(message.author, outcome, note="♻️ رجع الستريك! درع واحد انصرف.")
        await message.reply(embed=embed, mention_author=False)
        await self._react(message)

    async def _reply_counted(
        self, message: discord.Message, outcome: Outcome, kind: tuple[str, str] | None
    ) -> None:
        embed = self._card(message.author, outcome, kind=kind)
        await message.reply(embed=embed, mention_author=False)
        await self._react(message)

    async def _react(self, message: discord.Message) -> None:
        fire = discord.utils.get(message.guild.emojis, name="streakfire") or FIRE
        try:
            await message.add_reaction(fire)
        except discord.HTTPException:
            pass

    def _card(
        self,
        member: discord.Member,
        outcome: Outcome,
        *,
        note: str | None = None,
        kind: tuple[str, str] | None = None,
    ) -> discord.Embed:
        state = outcome.state
        rank = _rank_icon(state.current)

        embed = make_embed(f"{FIRE} تم تحديث الستريك", color=SUCCESS if not outcome.broke_today else WARNING)
        embed.set_author(name=member.display_name, icon_url=member.display_avatar.url)
        embed.set_thumbnail(url=member.display_avatar.url)

        embed.add_field(name=f"{FIRE} الستريك الحالي", value=f"**{state.current}** يوم {rank}", inline=True)
        embed.add_field(name="🛡️ الدروع", value=f"{shields_slots(state.shields)}", inline=True)
        if kind:
            embed.add_field(name="📩 نوع الرسالة", value=f"{kind[0]} {kind[1]}", inline=True)

        if note:
            embed.add_field(name="ℹ️ تنويه", value=note, inline=False)
        if outcome.milestone:
            embed.add_field(name="🎉 إنجاز جديد", value=f"وصلت **{outcome.milestone}** يوم متواصل!", inline=False)
        if outcome.shield_earned:
            embed.add_field(name="🛡️ درع جديد", value="كسبت درعاً جديداً من الاستمرار!", inline=False)
        if outcome.broke_today:
            embed.add_field(
                name="💔 انكسر الستريك",
                value=(
                    f"ستريكك السابق ({state.lost} {FIRE}) راح.\n"
                    f"عندك {state.shields} 🛡️، اكتب {RESTORE_COMMAND_HINT} اليوم حتى يرجع."
                ),
                inline=False,
            )
        return embed

    # ---------- الأوامر ----------

    @app_commands.command(name="setstreakroom", description="حدد روم الستريك؛ اتركه فارغاً لإيقاف النظام")
    @app_commands.guild_only()
    @app_commands.checks.has_permissions(manage_guild=True)
    @app_commands.describe(channel="الروم اللي تنحسب فيه رسائل الستريك")
    async def setstreakroom(
        self, interaction: discord.Interaction, channel: discord.TextChannel | None = None
    ) -> None:
        await self.bot.db.set(interaction.guild.id, "streak_channel", channel.id if channel else None)
        if channel is None:
            embed = make_embed("🌙 نظام الستريك متوقف", "أوقفت الحساب في هذا السيرفر.", WARNING)
        else:
            embed = make_embed(
                "✅ تم ضبط روم الستريك",
                f"**الروم:** {channel.mention}\n"
                "كل رسالة يومية فيه تحسب لصاحبها — نص، صورة، أو رسالة صوتية، كلها مقبولة.",
                SUCCESS,
            )
        await interaction.response.send_message(embed=embed, ephemeral=True)

    @app_commands.command(name="streak", description="شوف ستريكك أو ستريك عضو")
    @app_commands.guild_only()
    @app_commands.describe(member="العضو المطلوب")
    async def streak(self, interaction: discord.Interaction, member: discord.Member | None = None) -> None:
        target = member or interaction.user
        day = today()
        state = await self._load(interaction.guild.id, target.id)
        current = display_current(state, day)

        lines = [
            f"{FIRE} الستريك الحالي: **{current}** يوم",
            f"{e('trophy')} أعلى ستريك: **{state.best}** يوم",
            f"🛡️ الدروع: {shields_slots(state.shields)} ({state.shields}/{MAX_SHIELDS})",
        ]
        if current > 0:
            lines.append(f"🎯 الدرع الجاي بعد **{days_to_next_shield(current)}** يوم")
        if target.id == interaction.user.id and can_restore(state, day) and state.shields > 0:
            lines.append(f"♻️ تقدر ترجّع ستريكك اليوم: اكتب {RESTORE_COMMAND_HINT} في روم الستريك")

        embed = make_embed(f"{FIRE} ستريك {target.display_name}", "\n".join(lines), BRAND)
        embed.set_thumbnail(url=target.display_avatar.url)
        await interaction.response.send_message(embed=embed)

    @app_commands.command(name="streaktop", description="أعلى 10 ستريكات بالسيرفر")
    @app_commands.guild_only()
    async def streaktop(self, interaction: discord.Interaction) -> None:
        day = today()
        rows = await self.bot.db.fetchall(
            "SELECT user_id,current,last_day,shields,lost,lost_day,best FROM streaks "
            "WHERE guild_id=? AND current>0",
            (interaction.guild.id,),
        )
        ranked = []
        for row in rows:
            shown = display_current(_state_from_row(row), day)
            if shown > 0:
                ranked.append((row["user_id"], shown))
        ranked.sort(key=lambda item: item[1], reverse=True)
        top = ranked[:10]

        medals = ("🥇", "🥈", "🥉")
        text = "\n".join(
            f"{medals[i] if i < 3 else f'**{i + 1}.**'} <@{uid}> — {count} {FIRE}"
            for i, (uid, count) in enumerate(top)
        ) or "ماكو ستريكات نشطة بعد."
        await interaction.response.send_message(
            embed=make_embed(f"{e('trophy')} المتصدرين", text, WARNING)
        )

    @app_commands.command(name="streakreset", description="يصفّر ستريك عضو (أعلى ستريك يبقى محفوظ)")
    @app_commands.guild_only()
    @app_commands.checks.has_permissions(manage_guild=True)
    @app_commands.describe(member="العضو")
    async def streakreset(self, interaction: discord.Interaction, member: discord.Member) -> None:
        async with self._lock:
            changed = await self.bot.db.execute(
                "UPDATE streaks SET current=0, last_day=NULL, shields=0, lost=0, lost_day=NULL "
                "WHERE guild_id=? AND user_id=?",
                (interaction.guild.id, member.id),
            )
        if not changed:
            message = f"{member.mention} ما عنده ستريك أصلاً."
            color = WARNING
        else:
            message = f"تم تصفير ستريك {member.mention}. أعلى ستريك محفوظ."
            color = SUCCESS
        await interaction.response.send_message(
            embed=make_embed(f"{FIRE} إعادة ضبط الستريك", message, color), ephemeral=True
        )

    # ---------- التذكيرات ----------

    @tasks.loop(time=REMIND_AT)
    async def reminder_loop(self) -> None:
        day = today()
        try:
            rows = await self.bot.db.fetchall(
                "SELECT guild_id,user_id,current,best,last_day,shields,lost,lost_day FROM streaks "
                "WHERE current>0 AND last_day IS NOT NULL"
            )
        except Exception:
            log.exception("Could not read streaks for reminders")
            return

        for row in rows:
            try:
                await self._remind_one(row, day)
            except Exception:
                log.exception("Streak reminder failed for user %s", row["user_id"])
            await asyncio.sleep(0.5)  # تفادي ضغط الـ API مع عدد كبير من الأعضاء

    async def _remind_one(self, row, day: date) -> None:
        state = _state_from_row(row)
        kind = reminder_kind(state, day)
        if kind is None:
            return
        guild = self.bot.get_guild(row["guild_id"])
        if guild is None:
            return
        room = await self.bot.db.get(guild.id, "streak_channel")
        member = guild.get_member(row["user_id"])
        if not room or member is None:
            return  # الروم مو مضبوط، أو العضو طلع من السيرفر

        if kind == "final":
            text = (
                f"⚠️ ستريكك ({state.current} {FIRE}) في سيرفر **{guild.name}** راح يروح "
                f"إذا ما كتبت اليوم.\nاكتب في <#{room}>."
            )
        else:
            text = (
                f"💔 ستريكك ({state.current} {FIRE}) في سيرفر **{guild.name}** انكسر.\n"
                f"عندك {state.shields} 🛡️، اكتب {RESTORE_COMMAND_HINT} اليوم في <#{room}> حتى يرجع."
            )
        try:
            await member.send(text)
        except discord.HTTPException:
            pass  # الخاص مقفل

    @reminder_loop.before_loop
    async def before_reminders(self) -> None:
        await self.bot.wait_until_ready()


async def setup(bot: commands.Bot) -> None:
    await bot.add_cog(Streaks(bot))
