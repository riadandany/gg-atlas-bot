from __future__ import annotations

import random
import re

import discord
from discord import app_commands
from discord.ext import commands

from emojis import e
from .common import make_embed
from .tickets import get_types

ADMIN = app_commands.checks.has_permissions(manage_guild=True)


def parse_color(text: str) -> str:
    text = text.strip().lstrip("#")
    return text if re.fullmatch(r"[0-9a-fA-F]{6}", text) else "C9A84C"


def role_problem(role: discord.Role, actor: discord.Member | None = None) -> str | None:
    p = role.permissions
    if role.is_default() or role.managed or role >= role.guild.me.top_role:
        return "لا يمكن للبوت إعطاء هذه الرتبة."
    if actor and actor.id != role.guild.owner_id and role >= actor.top_role:
        return "لا يمكنك توزيع رتبة أعلى من رتبتك."
    if p.administrator or p.manage_guild or p.manage_roles or p.manage_channels or p.ban_members or p.kick_members or p.moderate_members or p.manage_messages or p.manage_webhooks or p.mention_everyone:
        return "لا يمكن توزيع رتبة فيها صلاحيات إدارية."
    return None


class DesignModal(discord.ui.Modal):
    """نافذة واحدة لتصميم رسالة Embed أو لوحة التذاكر."""

    head = discord.ui.TextInput(label="العنوان", max_length=200)
    body = discord.ui.TextInput(label="النص", style=discord.TextStyle.paragraph, max_length=2000)
    color = discord.ui.TextInput(label="اللون (مثال C9A84C)", default="C9A84C", required=False, max_length=7)
    image = discord.ui.TextInput(label="رابط صورة (اختياري)", required=False, max_length=400)

    def __init__(self, bot, channel: discord.TextChannel | None) -> None:
        super().__init__(title="تصميم رسالة" if channel else "تخصيص لوحة التذاكر")
        self.bot, self.channel = bot, channel

    async def on_submit(self, interaction: discord.Interaction) -> None:
        image = self.image.value.strip()
        if image and not image.startswith("https://"):
            return await interaction.response.send_message("رابط الصورة غير صالح، لازم يبدأ بـ https://", ephemeral=True)
        color = parse_color(self.color.value or "")
        embed = make_embed(self.head.value, self.body.value, int(color, 16))
        if image:
            embed.set_image(url=image)
        if self.channel is None:
            panel = dict(await self.bot.db.get(interaction.guild.id, "panel") or {})
            panel.update({"title": self.head.value, "text": self.body.value, "color": color, "image": image})
            await self.bot.db.set(interaction.guild.id, "panel", panel)
            return await interaction.response.send_message("✅ تم الحفظ. أرسل /ticketpanel لعرض اللوحة.", embed=embed, ephemeral=True)
        view = discord.ui.View(timeout=300)
        send = discord.ui.Button(label="إرسال", emoji="📨", style=discord.ButtonStyle.success)

        async def publish(press: discord.Interaction) -> None:
            perms = self.channel.permissions_for(press.user)
            if not (perms.view_channel and perms.send_messages):
                return await press.response.send_message("لا تملك صلاحية الإرسال هناك.", ephemeral=True)
            view.stop()
            await self.channel.send(embed=embed)
            await press.response.edit_message(view=None)

        send.callback = publish
        view.add_item(send)
        await interaction.response.send_message(embed=embed, view=view, ephemeral=True)


class RoleButton(discord.ui.DynamicItem[discord.ui.Button], template=r"ameer:role:(?P<id>\d+)"):
    def __init__(self, role_id: int, label: str = "رتبة") -> None:
        super().__init__(discord.ui.Button(label=label[:80], custom_id=f"ameer:role:{role_id}", style=discord.ButtonStyle.primary))
        self.role_id = role_id

    @classmethod
    async def from_custom_id(cls, interaction, item, match):
        return cls(int(match["id"]), item.label or "رتبة")

    async def callback(self, interaction: discord.Interaction) -> None:
        role = interaction.guild.get_role(self.role_id)
        if not role or role_problem(role):
            return await interaction.response.send_message("هذه الرتبة غير متاحة.", ephemeral=True)
        has = role in interaction.user.roles
        try:
            await (interaction.user.remove_roles if has else interaction.user.add_roles)(role)
        except discord.HTTPException:
            return await interaction.response.send_message("تعذر تعديل رتبتك؛ تحقق من رتبة البوت.", ephemeral=True)
        await interaction.response.send_message(f"✅ تم {'سحب' if has else 'إعطاؤك'} رتبة {role.mention}", ephemeral=True)


class RPSView(discord.ui.View):
    CHOICES = {"حجر": "🪨", "ورقة": "📄", "مقص": "✂️"}

    def __init__(self, player: int) -> None:
        super().__init__(timeout=60)
        self.player = player
        for name, icon in self.CHOICES.items():
            button = discord.ui.Button(label=name, emoji=icon)
            button.callback = self.play
            self.add_item(button)

    async def play(self, interaction: discord.Interaction) -> None:
        if interaction.user.id != self.player:
            return await interaction.response.send_message("هذه اللعبة ليست لك، استخدم /rps", ephemeral=True)
        pressed = next(c for c in self.children if c.custom_id == interaction.data["custom_id"])
        names = list(self.CHOICES)
        mine, bot = pressed.label, random.choice(names)
        diff = (names.index(mine) - names.index(bot)) % 3
        result = ("تعادل 🤝", f"فزت {e('trophy')}", "خسرت 😅")[diff]
        self.stop()
        await interaction.response.edit_message(embed=make_embed(result, f"أنت: {mine} | البوت: {bot}"), view=None)


class Studio(commands.Cog):
    def __init__(self, bot) -> None:
        self.bot = bot

    @app_commands.command(name="embed", description="صمّم رسالة Embed وأرسلها")
    @ADMIN
    async def embed(self, interaction: discord.Interaction, channel: discord.TextChannel) -> None:
        await interaction.response.send_modal(DesignModal(self.bot, channel))

    @app_commands.command(name="tickettype_add", description="إضافة أو تعديل نوع تذكرة")
    @ADMIN
    async def type_add(self, interaction: discord.Interaction, name: app_commands.Range[str, 1, 80], emoji: str, description: app_commands.Range[str, 1, 100]) -> None:
        types = await get_types(self.bot, interaction.guild.id)
        if name not in types and len(types) >= 25:
            return await interaction.response.send_message("لا يمكن إضافة أكثر من 25 نوعاً.", ephemeral=True)
        custom = re.fullmatch(r"<a?:\w+:\d+>", emoji.strip())
        if not custom and (emoji.isascii() or len(emoji) > 8 or not any(ord(ch) >= 0x2600 for ch in emoji)):
            return await interaction.response.send_message("إيموجي غير صالح.", ephemeral=True)
        types[name] = [name, "", emoji.strip(), description]
        await self.bot.db.set(interaction.guild.id, "ticket_types", types)
        await interaction.response.send_message("✅ تم الحفظ. أرسل /ticketpanel من جديد.", ephemeral=True)

    @app_commands.command(name="tickettype_remove", description="حذف نوع تذكرة")
    @ADMIN
    async def type_remove(self, interaction: discord.Interaction, name: str) -> None:
        types = await get_types(self.bot, interaction.guild.id)
        key = next((k for k, v in types.items() if name in (k, v[0])), None)
        if not key or len(types) == 1:
            return await interaction.response.send_message("لم أستطع حذف هذا النوع.", ephemeral=True)
        del types[key]
        await self.bot.db.set(interaction.guild.id, "ticket_types", types)
        await interaction.response.send_message("✅ تم الحذف. أرسل /ticketpanel من جديد.", ephemeral=True)

    @type_remove.autocomplete("name")
    async def type_names(self, interaction: discord.Interaction, current: str):
        types = await get_types(self.bot, interaction.guild.id)
        return [app_commands.Choice(name=v[0], value=k) for k, v in types.items() if current in v[0]][:25]

    @app_commands.command(name="rolepanel", description="لوحة أزرار لأخذ الرتب")
    @app_commands.checks.has_permissions(manage_roles=True)
    async def rolepanel(self, interaction: discord.Interaction, title: app_commands.Range[str, 1, 200], role1: discord.Role,
                        role2: discord.Role | None = None, role3: discord.Role | None = None, role4: discord.Role | None = None) -> None:
        roles = list(dict.fromkeys(r for r in (role1, role2, role3, role4) if r))
        for role in roles:
            if problem := role_problem(role, interaction.user):
                return await interaction.response.send_message(f"{role.name}: {problem}", ephemeral=True)
        view = discord.ui.View(timeout=None)
        for role in roles:
            view.add_item(RoleButton(role.id, role.name))
        await interaction.channel.send(embed=make_embed(title, "اضغط الزر لأخذ الرتبة أو إزالتها."), view=view)
        await interaction.response.send_message("✅ تم إرسال لوحة الرتب.", ephemeral=True)

    @app_commands.command(name="shopadd", description="إضافة رتبة للمتجر")
    @ADMIN
    async def shopadd(self, interaction: discord.Interaction, role: discord.Role, price: app_commands.Range[int, 1, 10_000_000]) -> None:
        if problem := role_problem(role, interaction.user):
            return await interaction.response.send_message(f"خطأ: {problem}", ephemeral=True)
        shop = await self.bot.db.get(interaction.guild.id, "shop") or {}
        if str(role.id) not in shop and len(shop) >= 25:
            return await interaction.response.send_message("المتجر ممتلئ.", ephemeral=True)
        shop[str(role.id)] = price
        await self.bot.db.set(interaction.guild.id, "shop", shop)
        await interaction.response.send_message("✅ تمت الإضافة للمتجر.", ephemeral=True)

    @app_commands.command(name="shopremove", description="إزالة رتبة من المتجر")
    @ADMIN
    async def shopremove(self, interaction: discord.Interaction, role: discord.Role) -> None:
        shop = await self.bot.db.get(interaction.guild.id, "shop") or {}
        shop.pop(str(role.id), None)
        await self.bot.db.set(interaction.guild.id, "shop", shop)
        await interaction.response.send_message("✅ تمت الإزالة.", ephemeral=True)

    @app_commands.command(name="shop", description="متجر الرتب")
    async def shop(self, interaction: discord.Interaction) -> None:
        guild = interaction.guild
        shop = await self.bot.db.get(guild.id, "shop") or {}
        items = [(role, price) for rid, price in shop.items() if (role := guild.get_role(int(rid)))]
        if not items:
            return await interaction.response.send_message("لا توجد رتب في المتجر بعد.", ephemeral=True)
        select = discord.ui.Select(placeholder="اختر رتبة للشراء", options=[discord.SelectOption(label=r.name, value=str(r.id), description=f"{p:,} عملة") for r, p in items])

        async def buy(press: discord.Interaction) -> None:
            role = guild.get_role(int(select.values[0]))
            price = (await self.bot.db.get(guild.id, "shop") or {}).get(select.values[0])
            if not role or price is None or role_problem(role):
                return await press.response.send_message("هذه الرتبة غير متاحة.", ephemeral=True)
            if role in press.user.roles:
                return await press.response.send_message("لا حاجة للشراء، الرتبة عندك.", ephemeral=True)
            key = (guild.id, press.user.id)
            await self.bot.db.ensure_user("economy", *key)
            paid = await self.bot.db.execute("UPDATE economy SET balance=balance-? WHERE guild_id=? AND user_id=? AND balance>=?", (price, *key, price))
            if not paid:
                return await press.response.send_message("رصيد محفظتك لا يكفي.", ephemeral=True)
            try:
                await press.user.add_roles(role, reason="Shop purchase")
            except discord.HTTPException:
                await self.bot.db.execute("UPDATE economy SET balance=balance+? WHERE guild_id=? AND user_id=?", (price, *key))
                return await press.response.send_message("تعذر إعطاء الرتبة وأعدت لك المبلغ.", ephemeral=True)
            await press.response.send_message(f"✅ اشتريت {role.mention} بـ {price:,} {e('coins')}", ephemeral=True)

        select.callback = buy
        view = discord.ui.View(timeout=180)
        view.add_item(select)
        listing = "\n".join(f"{r.mention} — **{p:,}** {e('coins')}" for r, p in items)
        await interaction.response.send_message(embed=make_embed(f"{e('coins')} متجر الرتب", listing), view=view)

    @app_commands.command(name="rps", description="حجر ورقة مقص ضد البوت")
    async def rps(self, interaction: discord.Interaction) -> None:
        await interaction.response.send_message(embed=make_embed("🎮 حجر ورقة مقص", "اختر حركتك"), view=RPSView(interaction.user.id))


async def setup(bot) -> None:
    await bot.add_cog(Studio(bot))
    bot.add_dynamic_items(RoleButton)
