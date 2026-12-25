from __future__ import annotations

import random
import time

import discord
from discord import app_commands
from discord.ext import commands

from emojis import e
from .common import SUCCESS, WARNING, DANGER, humanize, make_embed, send_error

JOBS = ("مصمم", "مطور", "مسوّق", "كاتب محتوى", "مدير مشاريع", "مساعد إداري")
# رمز الماكينة ومضاعف الفوز عند ثلاث رموز متشابهة. زوجان متشابهان يرجعان المبلغ كما هو.
REELS = (("💎", 25), ("7️⃣", 12), ("🔔", 8), ("🍒", 5), ("🍋", 3))
SLOT_COOLDOWN = 8.0


class Economy(commands.Cog):
    def __init__(self, bot: commands.Bot) -> None:
        self.bot = bot
        self._slot_last: dict[tuple[int, int], float] = {}

    async def ensure(self, guild_id: int, user_id: int) -> None:
        await self.bot.db.ensure_user("economy", guild_id, user_id)

    @app_commands.command(name="balance", description="عرض رصيدك أو رصيد عضو")
    @app_commands.guild_only()
    async def balance(self, interaction: discord.Interaction, member: discord.Member | None = None) -> None:
        target = member or interaction.user
        await self.ensure(interaction.guild.id, target.id)
        row = await self.bot.db.fetchone(
            "SELECT balance,bank FROM economy WHERE guild_id=? AND user_id=?",
            (interaction.guild.id, target.id),
        )
        embed = make_embed(f"{e('wallet')} محفظة {target.display_name}", "", SUCCESS)
        embed.add_field(name="المحفظة", value=f"{e('coins')} {row['balance']:,}", inline=True)
        embed.add_field(name="البنك", value=f"🏦 {row['bank']:,}", inline=True)
        embed.add_field(name="الإجمالي", value=f"**{row['balance'] + row['bank']:,}** عملة", inline=False)
        embed.set_thumbnail(url=target.display_avatar.url)
        await interaction.response.send_message(embed=embed)

    @app_commands.command(name="daily", description="استلام مكافأتك اليومية")
    @app_commands.guild_only()
    async def daily(self, interaction: discord.Interaction) -> None:
        guild_id, user_id = interaction.guild.id, interaction.user.id
        now = time.time()
        amount = random.randint(150, 300)
        await self.ensure(guild_id, user_id)
        async with self.bot.db.transaction() as conn:
            cur = await conn.execute("SELECT last_daily FROM economy WHERE guild_id=? AND user_id=?", (guild_id, user_id))
            row = await cur.fetchone()
            remaining = 86400 - (now - float(row["last_daily"]))
            if remaining <= 0:
                await conn.execute(
                    "UPDATE economy SET balance=balance+?,last_daily=? WHERE guild_id=? AND user_id=?",
                    (amount, now, guild_id, user_id),
                )
        if remaining > 0:
            await interaction.response.send_message(
                embed=make_embed("⏳ استلمت مكافأتك اليوم", f"عُد بعد **{humanize(remaining)}**.", WARNING),
                ephemeral=True,
            )
            return
        await interaction.response.send_message(
            embed=make_embed(f"{e('gift')} مكافأة يومية", f"حصلت على **{amount:,}** عملة!", SUCCESS)
        )

    @app_commands.command(name="work", description="اعمل لتحصل على عملات (كل 30 دقيقة)")
    @app_commands.guild_only()
    async def work(self, interaction: discord.Interaction) -> None:
        guild_id, user_id = interaction.guild.id, interaction.user.id
        now = time.time()
        amount = random.randint(40, 120)
        job = random.choice(JOBS)
        await self.ensure(guild_id, user_id)
        async with self.bot.db.transaction() as conn:
            cur = await conn.execute("SELECT last_work FROM economy WHERE guild_id=? AND user_id=?", (guild_id, user_id))
            row = await cur.fetchone()
            remaining = 1800 - (now - float(row["last_work"]))
            if remaining <= 0:
                await conn.execute(
                    "UPDATE economy SET balance=balance+?,last_work=? WHERE guild_id=? AND user_id=?",
                    (amount, now, guild_id, user_id),
                )
        if remaining > 0:
            await interaction.response.send_message(
                embed=make_embed("⏳ لقد عملت مؤخراً", f"حاول بعد **{humanize(remaining)}**.", WARNING),
                ephemeral=True,
            )
            return
        await interaction.response.send_message(
            embed=make_embed(f"{e('screwdriver_wrench')} يوم عمل", f"عملت كـ **{job}** وربحت **{amount:,}** عملة.", SUCCESS)
        )

    @app_commands.command(name="pay", description="تحويل عملات إلى عضو آخر")
    @app_commands.guild_only()
    async def pay(self, interaction: discord.Interaction, member: discord.Member, amount: app_commands.Range[int, 1, 1000000]) -> None:
        if member.bot or member.id == interaction.user.id:
            await send_error(interaction, "اختر عضواً آخر غير البوت.")
            return
        guild_id = interaction.guild.id
        await self.ensure(guild_id, interaction.user.id)
        await self.ensure(guild_id, member.id)
        error = None
        async with self.bot.db.transaction() as conn:
            cur = await conn.execute("SELECT balance FROM economy WHERE guild_id=? AND user_id=?", (guild_id, interaction.user.id))
            sender = await cur.fetchone()
            if sender is None or int(sender["balance"]) < amount:
                error = "رصيد محفظتك لا يكفي لهذا التحويل."
            else:
                await conn.execute("UPDATE economy SET balance=balance-? WHERE guild_id=? AND user_id=?", (amount, guild_id, interaction.user.id))
                await conn.execute("UPDATE economy SET balance=balance+? WHERE guild_id=? AND user_id=?", (amount, guild_id, member.id))
        if error:
            await send_error(interaction, error)
            return
        await interaction.response.send_message(
            embed=make_embed(f"{e('coins')} تحويل ناجح", f"حوّلت **{amount:,}** عملة إلى {member.mention}.", SUCCESS)
        )

    @app_commands.command(name="deposit", description="إيداع عملات من المحفظة إلى البنك")
    @app_commands.guild_only()
    async def deposit(self, interaction: discord.Interaction, amount: app_commands.Range[int, 1, 1000000]) -> None:
        guild_id, user_id = interaction.guild.id, interaction.user.id
        await self.ensure(guild_id, user_id)
        ok = False
        async with self.bot.db.transaction() as conn:
            cur = await conn.execute("SELECT balance FROM economy WHERE guild_id=? AND user_id=?", (guild_id, user_id))
            row = await cur.fetchone()
            if row is not None and int(row["balance"]) >= amount:
                ok = True
                await conn.execute(
                    "UPDATE economy SET balance=balance-?,bank=bank+? WHERE guild_id=? AND user_id=?",
                    (amount, amount, guild_id, user_id),
                )
        if not ok:
            await send_error(interaction, "لا تملك هذا المبلغ في المحفظة.")
            return
        await interaction.response.send_message(embed=make_embed("🏦 تم الإيداع", f"أودعت **{amount:,}** عملة في البنك.", SUCCESS))

    @app_commands.command(name="withdraw", description="سحب عملات من البنك إلى المحفظة")
    @app_commands.guild_only()
    async def withdraw(self, interaction: discord.Interaction, amount: app_commands.Range[int, 1, 1000000]) -> None:
        guild_id, user_id = interaction.guild.id, interaction.user.id
        await self.ensure(guild_id, user_id)
        ok = False
        async with self.bot.db.transaction() as conn:
            cur = await conn.execute("SELECT bank FROM economy WHERE guild_id=? AND user_id=?", (guild_id, user_id))
            row = await cur.fetchone()
            if row is not None and int(row["bank"]) >= amount:
                ok = True
                await conn.execute(
                    "UPDATE economy SET bank=bank-?,balance=balance+? WHERE guild_id=? AND user_id=?",
                    (amount, amount, guild_id, user_id),
                )
        if not ok:
            await send_error(interaction, "رصيد البنك لا يكفي.")
            return
        await interaction.response.send_message(embed=make_embed("💵 تم السحب", f"سحبت **{amount:,}** عملة من البنك.", SUCCESS))

    @app_commands.command(name="richest", description="عرض أغنى 10 أعضاء في السيرفر")
    @app_commands.guild_only()
    async def richest(self, interaction: discord.Interaction) -> None:
        rows = await self.bot.db.fetchall(
            "SELECT user_id,(balance+bank) AS total FROM economy WHERE guild_id=? ORDER BY total DESC LIMIT 10",
            (interaction.guild.id,),
        )
        if not rows:
            await send_error(interaction, "لا توجد بيانات اقتصاد بعد.")
            return
        medals = ("🥇", "🥈", "🥉")
        lines = [
            f"{medals[index - 1] if index <= 3 else f'`{index}.`'} <@{row['user_id']}> — {e('coins')} **{row['total']:,}**"
            for index, row in enumerate(rows, 1)
        ]
        await interaction.response.send_message(embed=make_embed(f"{e('crown')} أغنى أعضاء السيرفر", "\n".join(lines), SUCCESS))

    @app_commands.command(name="slots", description="ماكينة الحظ: راهن بعملاتك وجرّب حظك")
    @app_commands.guild_only()
    @app_commands.describe(bet="المبلغ الذي تراهن به من محفظتك")
    async def slots(self, interaction: discord.Interaction, bet: app_commands.Range[int, 10, 100000]) -> None:
        guild_id, user_id = interaction.guild.id, interaction.user.id
        now = time.monotonic()
        if now - self._slot_last.get((guild_id, user_id), -SLOT_COOLDOWN) < SLOT_COOLDOWN:
            await send_error(interaction, "تمهّل قليلاً قبل الدوران التالي.")
            return
        await self.ensure(guild_id, user_id)
        reels = [random.choice(REELS) for _ in range(3)]
        symbols = [symbol for symbol, _ in reels]
        if len(set(symbols)) == 1:
            outcome, net = "ثلاثية! 🎉", bet * (reels[0][1] - 1)
        elif len(set(symbols)) == 2:
            outcome, net = "زوج متشابه، استرجعت مبلغك", 0
        else:
            outcome, net = "لا حظ هذه المرة", -bet

        balance = None
        async with self.bot.db.transaction() as conn:
            cur = await conn.execute("SELECT balance FROM economy WHERE guild_id=? AND user_id=?", (guild_id, user_id))
            row = await cur.fetchone()
            current = int(row["balance"]) if row is not None else 0
            if current < bet:
                balance = -1
            else:
                if net:
                    await conn.execute(
                        "UPDATE economy SET balance=balance+? WHERE guild_id=? AND user_id=?", (net, guild_id, user_id)
                    )
                balance = current + net
        if balance == -1:
            await send_error(interaction, "رصيد محفظتك لا يكفي لهذه المراهنة.")
            return
        self._slot_last[(guild_id, user_id)] = now
        color = SUCCESS if net > 0 else (WARNING if net == 0 else DANGER)
        change = f"+{net:,}" if net > 0 else (f"{net:,}" if net < 0 else "0")
        embed = make_embed(
            "🎰 ماكينة الحظ",
            f"# {' | '.join(symbols)}\n\n**النتيجة:** {outcome}\n**التغيير:** {change} عملة\n**رصيدك الآن:** {e('coins')} {balance:,}",
            color,
        )
        await interaction.response.send_message(embed=embed)


async def setup(bot: commands.Bot) -> None:
    await bot.add_cog(Economy(bot))
