from __future__ import annotations

from typing import Any

import discord
from discord import app_commands
from discord.ext import commands

from cogs.common import INFO, SUCCESS, WARNING, make_embed
from store_api import StoreAPI, StoreAPIError


def _safe(value: Any, limit: int = 180) -> str:
    text = discord.utils.escape_mentions(str(value or "")).replace("\x00", "")
    return text[:limit]


def _amount(data: dict[str, Any]) -> str | None:
    for key in ("amount", "earned", "reward"):
        value = data.get(key)
        if isinstance(value, (int, float)) and not isinstance(value, bool):
            return f"{int(value):,}"
    return None


def _clean_code(code: str) -> str | None:
    normalized = code.strip()
    return normalized if normalized and len(normalized) <= 128 else None


class CreditsStore(commands.Cog):
    """Discord commands backed exclusively by the website's central credits store."""
    def __init__(self, bot: commands.Bot) -> None:
        self.bot = bot
        self.api = StoreAPI()

    async def cog_unload(self) -> None:
        await self.api.close()

    async def _reply_error(self, interaction: discord.Interaction, message: str) -> None:
        if interaction.response.is_done():
            await interaction.followup.send(message, ephemeral=True)
        else:
            await interaction.response.send_message(message, ephemeral=True)

    @app_commands.command(name="globalbalance", description="عرض رصيد credits العالمي من المتجر المركزي")
    @app_commands.guild_only()
    async def global_balance(self, interaction: discord.Interaction, member: discord.Member | None = None) -> None:
        target = member or interaction.user
        if not isinstance(target, discord.Member) or target.guild.id != interaction.guild.id:
            await self._reply_error(interaction, "اختر عضواً من هذا السيرفر.")
            return
        try:
            data = await self.api.profile(target.id)
        except StoreAPIError as exc:
            await self._reply_error(interaction, str(exc))
            return
        wallet = data.get("wallet")
        if isinstance(wallet, dict):
            balance = wallet.get("balance", wallet.get("credits", wallet.get("amount")))
        else:
            balance = wallet
        if not isinstance(balance, (int, float)) or isinstance(balance, bool):
            balance = data.get("balance", 0)
        if not isinstance(balance, (int, float)) or isinstance(balance, bool):
            balance = 0
        embed = make_embed("🌐 رصيد credits العالمي", f"رصيد {target.display_name}: **{int(balance):,}** credits", INFO)
        embed.set_thumbnail(url=target.display_avatar.url)
        await interaction.response.send_message(embed=embed)

    async def _earn(self, interaction: discord.Interaction, kind: str) -> None:
        labels = {"daily": ("🎁 المكافأة اليومية العالمية", "daily"), "work": ("🧰 العمل مقابل credits", "work")}
        title, name = labels[kind]
        try:
            data = await self.api.earn(interaction.user.id, kind, str(interaction.id))
        except StoreAPIError as exc:
            await self._reply_error(interaction, str(exc))
            return
        reward = _amount(data)
        message = f"حصلت على **{reward}** credits." if reward else "تم تسجيل طلبك بنجاح لدى المتجر المركزي."
        remaining = data.get("remaining_seconds", data.get("retry_after"))
        if data.get("claimed") is False or data.get("success") is False:
            wait = f" حاول بعد **{int(remaining)}** ثانية." if isinstance(remaining, (int, float)) else ""
            await self._reply_error(interaction, "لا يمكنك استلام هذه المكافأة الآن." + wait)
            return
        embed = make_embed(title, message, SUCCESS)
        await interaction.response.send_message(embed=embed)

    @app_commands.command(name="creditsdaily", description="استلام المكافأة اليومية من credits العالمي")
    @app_commands.guild_only()
    async def credits_daily(self, interaction: discord.Interaction) -> None:
        await self._earn(interaction, "daily")

    @app_commands.command(name="creditswork", description="العمل لكسب credits من النظام المركزي")
    @app_commands.guild_only()
    async def credits_work(self, interaction: discord.Interaction) -> None:
        await self._earn(interaction, "work")

    @app_commands.command(name="redeem", description="استرداد كود في المتجر المركزي")
    @app_commands.guild_only()
    @app_commands.describe(code="كود الاسترداد")
    async def redeem(self, interaction: discord.Interaction, code: str) -> None:
        normalized = _clean_code(code)
        if normalized is None:
            await self._reply_error(interaction, "أدخل كوداً صالحاً (حتى 128 حرفاً).")
            return
        try:
            data = await self.api.redeem(interaction.user.id, normalized)
        except StoreAPIError as exc:
            await self._reply_error(interaction, str(exc))
            return
        reward = _amount(data)
        description = f"تم استرداد الكود بنجاح{f' وربحت **{reward}** credits' if reward else ''}."
        await interaction.response.send_message(embed=make_embed("✅ تم استرداد الكود", description, SUCCESS), ephemeral=True)

    @app_commands.command(name="profile", description="عرض ملفك أو ملف عضو في النظام المركزي")
    @app_commands.guild_only()
    async def profile(self, interaction: discord.Interaction, member: discord.Member | None = None) -> None:
        target = member or interaction.user
        if not isinstance(target, discord.Member) or target.guild.id != interaction.guild.id:
            await self._reply_error(interaction, "اختر عضواً من هذا السيرفر.")
            return
        try:
            data = await self.api.profile(target.id)
        except StoreAPIError as exc:
            await self._reply_error(interaction, str(exc))
            return
        profile = data.get("profile") if isinstance(data.get("profile"), dict) else {}
        wallet = data.get("wallet") if isinstance(data.get("wallet"), dict) else {}
        balance = wallet.get("balance", wallet.get("credits", data.get("wallet", data.get("balance", 0))))
        if not isinstance(balance, (int, float)) or isinstance(balance, bool):
            balance = 0
        embed = make_embed(f"👤 الملف الشخصي — {_safe(profile.get('display_name') or target.display_name, 100)}", "المعلومات العامة في النظام المركزي", INFO)
        embed.set_thumbnail(url=target.display_avatar.url)
        embed.add_field(name="الرصيد العالمي", value=f"**{int(balance):,}** credits", inline=True)
        for label, keys in (("المستوى", ("level",)), ("الخبرة", ("xp", "experience")), ("الرتبة", ("rank",)), ("النبذة", ("bio", "about"))):
            value = next((profile[k] for k in keys if profile.get(k) not in (None, "")), None)
            if isinstance(value, (str, int, float)):
                embed.add_field(name=label, value=_safe(value, 300), inline=label != "النبذة")
        equipped = data.get("equipped")
        if isinstance(equipped, list):
            items = []
            for item in equipped[:10]:
                if not isinstance(item, dict):
                    continue
                product = item.get("product")
                product_name = product.get("name") if isinstance(product, dict) else None
                slot = item.get("slot")
                if isinstance(product_name, str) and product_name.strip():
                    items.append(f"**{_safe(slot, 60)}:** {_safe(product_name, 100)}" if isinstance(slot, str) and slot.strip() else _safe(product_name, 140))
        elif isinstance(equipped, dict):
            items = [f"**{_safe(k, 60)}:** {_safe(v.get('name') if isinstance(v, dict) else v, 100)}" for k, v in list(equipped.items())[:10] if v]
        else:
            items = []
        embed.add_field(name="العناصر المجهزة", value="\n".join(items)[:1000] if items else "لا توجد عناصر مجهزة ظاهرة.", inline=False)
        await interaction.response.send_message(embed=embed)


async def setup(bot: commands.Bot) -> None:
    await bot.add_cog(CreditsStore(bot))
