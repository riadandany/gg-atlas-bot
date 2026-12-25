from __future__ import annotations

import logging
from pathlib import Path

import discord
from discord import app_commands
from discord.ext import commands

import emojis

log = logging.getLogger("ameer.emoji_manager")
ROOT = Path(__file__).resolve().parents[1]
PACKS = {
    "static": ("assets/emojis/static", ".png", "الإيموجيات الثابتة"),
    "animated": ("assets/emojis/animated", ".gif", "الإيموجيات المتحركة"),
}
# تُرفع رموز التذاكر أولاً حتى تعمل الواجهة حتى في السيرفرات ذات السعة المحدودة.
TICKET_EMOJI_PRIORITY = (
    "ticket", "gear", "shield", "coins", "gem", "crown", "handshake",
    "lock", "unlock", "user_tie", "tag", "hashtag", "inbox", "xmark",
    "code", "star", "circle_check", "circle_info", "circle_exclamation",
    "bell_concierge", "envelope_open",
)


class EmojiManager(commands.Cog):
    emojis = app_commands.Group(
        name="emojis",
        description="إدارة إيموجيات ATLAS",
        guild_only=True
    )
    def __init__(self, bot: commands.Bot) -> None:
        self.bot = bot

    @emojis.command(name="status", description="عرض حالة إيموجيات ATLAS وحزمة الإيموجيات")
    @app_commands.checks.has_permissions(manage_emojis_and_stickers=True)
    async def status(self, interaction: discord.Interaction) -> None:
        guild = interaction.guild
        if guild is None:
            return await interaction.response.send_message("هذا الأمر داخل السيرفر فقط.", ephemeral=True)
        static_count = sum(not item.animated for item in guild.emojis)
        animated_count = sum(item.animated for item in guild.emojis)
        embed = discord.Embed(
            title="✦ ATLAS EMOJI CENTER",
            description=(
                f"**الإيموجيات في السيرفر:** {len(guild.emojis)}\n"
                f"الثابتة: **{static_count}** · المتحركة: **{animated_count}**\n"
                f"حزمة البوت: **103 ثابتة + 103 متحركة**\n"
                "تختلف السعة حسب مستوى تعزيز السيرفر.\n"
                "يُفضّل استخدام الأسماء am_ للثابتة وama_ للمتحركة حتى لا تتعارض النسختان."
            ),
            color=0xC9A84C,
        )
        embed.set_footer(text="ATLAS BOT ULTRA • Emoji Manager")
        await interaction.response.send_message(embed=embed, ephemeral=True)

    @emojis.command(name="sync", description="رفع دفعة من إيموجيات ATLAS إلى السيرفر")
    @app_commands.checks.has_permissions(manage_emojis_and_stickers=True)
    @app_commands.choices(kind=[
        app_commands.Choice(name="ثابتة PNG", value="static"),
        app_commands.Choice(name="متحركة GIF", value="animated"),
    ])
    async def sync(
        self,
        interaction: discord.Interaction,
        kind: app_commands.Choice[str],
        limit: app_commands.Range[int, 1, 50] = 25,
    ) -> None:
        guild = interaction.guild
        if guild is None:
            return await interaction.response.send_message("هذا الأمر داخل السيرفر فقط.", ephemeral=True)
        folder, suffix, label = PACKS[kind.value]
        directory = ROOT / folder
        if not directory.is_dir():
            return await interaction.response.send_message(
                "ملفات الحزمة غير موجودة. تأكد من وجود مجلد assets/emojis داخل المشروع.",
                ephemeral=True,
            )

        await interaction.response.defer(ephemeral=True, thinking=True)
        existing = {item.name.lower() for item in guild.emojis}
        priority = {name: index for index, name in enumerate(TICKET_EMOJI_PRIORITY)}
        files = sorted(
            directory.glob(f"*{suffix}"),
            key=lambda path: (path.stem not in priority, priority.get(path.stem, 999), path.stem),
        )
        added = 0
        skipped = 0
        failed = 0
        stopped_for_capacity = False

        for path in files:
            if added >= limit:
                break
            emoji_prefix = "am" if kind.value == "static" else "ama"
            emoji_name = f"{emoji_prefix}_{path.stem}"[:32]
            if emoji_name.lower() in existing:
                skipped += 1
                continue
            try:
                image_data = path.read_bytes()
                await guild.create_custom_emoji(
                    name=emoji_name,
                    image=image_data,
                    reason=f"ATLAS BOT ULTRA emoji pack • {interaction.user}",
                )
                existing.add(emoji_name.lower())
                added += 1
            except discord.HTTPException as exc:
                failed += 1
                # Discord error 30008 means the server reached its emoji capacity.
                if getattr(exc, "code", None) == 30008:
                    stopped_for_capacity = True
                    break
                log.warning("Could not upload emoji %s: %s", emoji_name, exc)
            except OSError:
                failed += 1
                log.exception("Could not read emoji asset %s", path)

        await emojis.load(self.bot)
        remaining = max(0, len(files) - added - skipped)
        details = (
            f"**النوع:** {label}\n"
            f"**تم الرفع:** {added}\n"
            f"**موجود مسبقاً:** {skipped}\n"
            f"**تعذر رفعه:** {failed}\n"
            f"**المتبقي تقريباً:** {remaining}"
        )
        if stopped_for_capacity:
            details += "\n\n⚠️ وصل السيرفر إلى حد الإيموجيات المسموح به. ارفع مستوى تعزيز السيرفر أو احذف إيموجيات غير مستخدمة ثم أعد الأمر."
        elif remaining:
            details += "\n\nيمكنك تشغيل الأمر مرة أخرى لرفع الدفعة التالية."
        else:
            details += "\n\n✅ اكتملت هذه المجموعة."
        embed = discord.Embed(title="✦ مزامنة حزمة الإيموجيات", description=details, color=0xC9A84C)
        embed.set_footer(text="ATLAS BOT ULTRA • Emoji Manager")
        await interaction.followup.send(embed=embed, ephemeral=True)


async def setup(bot: commands.Bot) -> None:
    await bot.add_cog(EmojiManager(bot))
