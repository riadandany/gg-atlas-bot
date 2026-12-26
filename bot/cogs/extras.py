from __future__ import annotations

import logging
import random
import time

import discord
from discord import app_commands
from discord.ext import commands, tasks

from emojis import e
from .common import BRAND, INFO, SUCCESS, make_embed, send_error

log = logging.getLogger("ameer.extras")

EIGHT_BALL = [
    ("نعم، بالتأكيد ✅", SUCCESS),
    ("على الأغلب نعم 👍", SUCCESS),
    ("الإشارات تقول نعم ✨", SUCCESS),
    ("لا أستطيع التأكد الآن 🤔", BRAND),
    ("اسأل مرة ثانية لاحقاً ⏳", BRAND),
    ("لا أنصح بذلك الآن ⚠️", 0xFEE75C),
    ("على الأغلب لا 👎", 0xED4245),
    ("لا، بكل تأكيد ❌", 0xED4245),
]


class Extras(commands.GroupCog, group_name="fun", group_description="أوامر الترفيه والاختيار والتذكير"):
    def __init__(self, bot: commands.Bot) -> None:
        self.bot = bot

    async def cog_load(self) -> None:
        self.reminder_loop.start()

    async def cog_unload(self) -> None:
        self.reminder_loop.cancel()

    @app_commands.command(name="coinflip", description="ارمِ عملة: وجه أو ظهر")
    async def coinflip(self, interaction: discord.Interaction) -> None:
        side = random.choice(["وجه 🟡", "ظهر ⚪"])
        await interaction.response.send_message(embed=make_embed(f"{e('coins')} النتيجة", f"طلعت: **{side}**", SUCCESS))

    @app_commands.command(name="roll", description="ارمِ نرد أو أكثر")
    @app_commands.describe(sides="عدد أوجه النرد", count="كم نرداً تريد رميه")
    async def roll(
        self,
        interaction: discord.Interaction,
        sides: app_commands.Range[int, 2, 1000] = 6,
        count: app_commands.Range[int, 1, 10] = 1,
    ) -> None:
        results = [random.randint(1, sides) for _ in range(count)]
        total = sum(results)
        description = " + ".join(f"**{r}**" for r in results)
        if count > 1:
            description += f"\nالمجموع: **{total}**"
        await interaction.response.send_message(embed=make_embed(f"🎲 {count} نرد × {sides} أوجه", description))

    @app_commands.command(name="8ball", description="اسأل الكرة السحرية سؤالاً")
    async def eight_ball(self, interaction: discord.Interaction, question: app_commands.Range[str, 2, 200]) -> None:
        answer, color = random.choice(EIGHT_BALL)
        embed = make_embed("🎱 الكرة السحرية", f"**السؤال:** {question}\n**الجواب:** {answer}", color)
        await interaction.response.send_message(embed=embed)

    @app_commands.command(name="choose", description="اختر لي عشوائياً من قائمة مفصولة بفاصلة")
    @app_commands.describe(options="الخيارات مفصولة بفاصلة، مثال: pizza, burger, sushi")
    async def choose(self, interaction: discord.Interaction, options: app_commands.Range[str, 3, 300]) -> None:
        items = [item.strip() for item in options.split(",") if item.strip()]
        if len(items) < 2:
            return await send_error(interaction, "أدخل خيارين على الأقل مفصولين بفاصلة.")
        await interaction.response.send_message(embed=make_embed("🎯 اخترت لك", f"**{random.choice(items)}**", SUCCESS))

    @app_commands.command(name="membercount", description="عدد أعضاء السيرفر")
    @app_commands.guild_only()
    async def membercount(self, interaction: discord.Interaction) -> None:
        guild = interaction.guild
        total = guild.member_count or 0
        lines = [f"👥 الأعضاء الكلي: **{total:,}**"]
        if guild.chunked:
            humans = sum(1 for m in guild.members if not m.bot)
            lines.append(f"🧑 البشر: **{humans:,}** • 🤖 البوتات: **{total - humans:,}**")
        await interaction.response.send_message(embed=make_embed("📊 عدد الأعضاء", "\n".join(lines)))

    @app_commands.command(name="remind", description="ذكّرني بشيء بعد مدة (محفوظ حتى لو أُعيد تشغيل البوت)")
    @app_commands.guild_only()
    @app_commands.describe(minutes="بعد كم دقيقة", text="نص التذكير")
    async def remind(
        self,
        interaction: discord.Interaction,
        minutes: app_commands.Range[int, 1, 10080],
        text: app_commands.Range[str, 1, 300],
    ) -> None:
        due = time.time() + minutes * 60
        await self.bot.db.execute(
            "INSERT INTO reminders(guild_id,channel_id,user_id,text,due) VALUES(?,?,?,?,?)",
            (interaction.guild.id, interaction.channel.id, interaction.user.id, text, due),
        )
        await interaction.response.send_message(
            embed=make_embed("⏰ تم ضبط التذكير", f"سأذكّرك بعد **{minutes}** دقيقة: {text}", SUCCESS),
            ephemeral=True,
        )

    @tasks.loop(seconds=20)
    async def reminder_loop(self) -> None:
        try:
            rows = await self.bot.db.fetchall("SELECT id,channel_id,user_id,text FROM reminders WHERE due<=?", (time.time(),))
        except Exception:
            log.exception("Could not read due reminders")
            return
        for row in rows:
            delivered = False
            try:
                channel = self.bot.get_channel(int(row["channel_id"]))
                if channel is None:
                    channel = await self.bot.fetch_channel(int(row["channel_id"]))
                if not isinstance(channel, discord.abc.Messageable):
                    raise TypeError("Reminder destination is not messageable")
                await channel.send(
                    f"⏰ <@{row['user_id']}> تذكير: {discord.utils.escape_mentions(row['text'])}",
                    allowed_mentions=discord.AllowedMentions(users=True),
                )
                delivered = True
            except (discord.Forbidden, discord.NotFound, discord.HTTPException, TypeError):
                log.warning("Reminder %s could not be delivered; it will be retried", row["id"], exc_info=True)
            except Exception:
                log.exception("Reminder %s failed unexpectedly; it will be retried", row["id"])

            if delivered:
                await self.bot.db.execute("DELETE FROM reminders WHERE id=?", (row["id"],))
            else:
                # Keep the reminder instead of silently losing it; retry later without flooding logs.
                await self.bot.db.execute(
                    "UPDATE reminders SET due=? WHERE id=?",
                    (time.time() + 600, row["id"]),
                )

    @reminder_loop.before_loop
    async def before_reminders(self) -> None:
        await self.bot.wait_until_ready()


async def setup(bot: commands.Bot) -> None:
    await bot.add_cog(Extras(bot))
