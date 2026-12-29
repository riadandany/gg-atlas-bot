"""لوحة تحكم الرومات الصوتية المؤقتة (أنشئ رومك).

اللوحة نفسها رسالة خاصة (ephemeral) ما يشوفها إلا صاحب الروم. تنفتح من زر في شات الروم أو بأمر /voice panel.
صلاحيات البوت المطلوبة: Manage Channels, Manage Roles, Move Members, Mute Members, Create Invite.
"""
from __future__ import annotations

import asyncio
import logging
import time

import discord
from discord.ext import commands

import emojis
from .common import BRAND, make_embed, send_error

log = logging.getLogger("ameer.voice_rooms")

STATE = "voice_rooms"   # {room_id: {"owner": id, "off": [صلاحيات مقفلة], "lecture": bool}}
MUTED = "voice_muted"   # {user_id: [room_id, هل الكتم من وضع المحاضرة]}
RENAME_TIMEOUT = 8
DM_COOLDOWN = 60
STAFF_PERMS = ("administrator", "manage_guild", "manage_channels", "manage_roles", "moderate_members",
               "mute_members", "move_members", "kick_members", "ban_members")
REGIONS = (("auto", "تلقائي"), ("rotterdam", "أوروبا"), ("india", "الهند"), ("singapore", "سنغافورة"),
           ("us-east", "أمريكا"))


class PanelError(Exception):
    """رسالة مفهومة تظهر لصاحب الروم."""


def is_staff(member: discord.Member) -> bool:
    # صاحب الروم عضو عادي: ما نخليه يستعمل صلاحيات البوت ضد الإدارة.
    return member.id == member.guild.owner_id or any(getattr(member.guild_permissions, p) for p in STAFF_PERMS)


class VoiceRooms(commands.Cog):
    def __init__(self, bot: commands.Bot) -> None:
        self.bot = bot
        self._lock = asyncio.Lock()
        self.dm_sent: dict[tuple[int, int], float] = {}

    # ------------------------------------------------------------------ التخزين

    async def state(self, guild_id: int, room_id: int) -> dict | None:
        return (await self.bot.db.get(guild_id, STATE) or {}).get(str(room_id))

    async def _put(self, guild_id: int, key: str, item: int, value) -> None:
        async with self._lock:
            data = dict(await self.bot.db.get(guild_id, key) or {})
            if value is None:
                if data.pop(str(item), None) is None:
                    return
            else:
                data[str(item)] = value
            await self.bot.db.set(guild_id, key, data)

    async def save(self, room: discord.VoiceChannel, data: dict | None) -> None:
        await self._put(room.guild.id, STATE, room.id, data)

    async def muted(self, member: discord.Member) -> list | None:
        return (await self.bot.db.get(member.guild.id, MUTED) or {}).get(str(member.id))

    # ------------------------------------------------------------------ إنشاء الروم والفتح

    async def setup_room(self, room: discord.VoiceChannel, owner: discord.Member) -> None:
        await self.save(room, {"owner": owner.id, "off": [], "lecture": False})
        embed = make_embed(
            "🎛️ رومك جاهز",
            "اضغط **لوحة التحكم** — بتنفتح إلك وحدك.\nإذا طلع صاحب الروم، أي واحد موجود يقدر يستلم الملكية.",
            BRAND,
        )
        try:
            await room.send(owner.mention, embed=embed, view=LauncherView(self))
        except discord.HTTPException:
            log.warning("Could not send the control button in room %s", room.id)

    async def open_panel(self, interaction: discord.Interaction, room_id: int) -> None:
        room = interaction.guild.get_channel(room_id)
        data = await self.state(interaction.guild.id, room_id)
        if room is None or data is None:
            return await send_error(interaction, "هذا مش روم مؤقت. ادخل روم «أنشئ رومك» أولاً.")
        if interaction.user.id != data["owner"]:
            return await send_error(interaction, "🔒 لوحة التحكم لصاحب الروم فقط.")
        view = Panel(self, room, data)
        await interaction.response.send_message(embed=view.embed(room), view=view, ephemeral=True)

    async def claim(self, interaction: discord.Interaction) -> None:
        user = interaction.user
        room = interaction.guild.get_channel(interaction.channel_id)
        data = await self.state(interaction.guild.id, interaction.channel_id)
        if room is None or data is None:
            return await send_error(interaction, "هذا الروم ما عاد تابع للوحة.")
        if user.voice is None or user.voice.channel != room:
            return await send_error(interaction, "ادخل الروم أولاً.")
        if any(m.id == data["owner"] for m in room.members):
            return await send_error(interaction, "صاحب الروم لسا موجود.")
        await interaction.response.defer(ephemeral=True, thinking=True)
        try:
            await self.give_ownership(room, data, user)
        except discord.HTTPException:
            return await interaction.followup.send("تعذر نقل الملكية. راجعوا صلاحيات البوت.", ephemeral=True)
        await interaction.followup.send("👑 صرت صاحب الروم. افتح لوحة التحكم.", ephemeral=True)

    async def give_ownership(self, room: discord.VoiceChannel, data: dict, new: discord.Member) -> None:
        old = room.guild.get_member(data["owner"])
        overwrite = discord.PermissionOverwrite(
            view_channel=True, connect=True, manage_channels=True, move_members=True,
            **{perm: True for perm in data["off"]},
        )
        await room.set_permissions(new, overwrite=overwrite, reason="ATLAS Voice Room owner")
        if old is not None and old.id != new.id:
            await room.set_permissions(old, overwrite=None, reason="ATLAS Voice Room owner")
        data["owner"] = new.id
        await self.save(room, data)
        await self.unmute(new)

    # ------------------------------------------------------------------ الصلاحيات

    async def set_flags(self, room: discord.VoiceChannel, data: dict, perms: tuple[str, ...], allow: bool) -> None:
        """allow=False يقفل الصلاحية، وallow=True يرجّعها مثل التصنيف (ما يفتح تصنيف خاص للكل)."""
        guild = room.guild
        owner = guild.get_member(data["owner"])
        if owner is not None and not allow:  # أولاً، حتى صاحب الروم ما ينقفل عليه.
            mine = room.overwrites_for(owner)
            mine.update(**{perm: True for perm in perms})
            await room.set_permissions(owner, overwrite=mine, reason="ATLAS Voice Room")
        prison = await self.bot.db.get(guild.id, "prison_role")
        roles = [guild.default_role] + [
            t for t in room.overwrites
            if isinstance(t, discord.Role) and t != guild.default_role and t.id != prison
        ]
        for role in roles:
            current = room.overwrites_for(role)
            base = room.category.overwrites_for(role) if room.category else discord.PermissionOverwrite()
            changed = False
            for perm in perms:
                value = getattr(current, perm)
                if allow:
                    new = getattr(base, perm)
                elif role == guild.default_role or value is True:
                    new = False
                else:
                    continue
                if new != value:
                    setattr(current, perm, new)
                    changed = True
            if changed:
                await room.set_permissions(role, overwrite=current, reason="ATLAS Voice Room")
        off = set(data["off"])
        data["off"] = sorted(off - set(perms) if allow else off | set(perms))
        await self.save(room, data)

    # ------------------------------------------------------------------ الكتم

    async def mute(self, member: discord.Member, room_id: int, lecture: bool) -> bool:
        if member.bot or is_staff(member) or member.voice is None or member.voice.mute:
            return False
        await member.edit(mute=True, reason="ATLAS Voice Room")
        await self._put(member.guild.id, MUTED, member.id, [room_id, lecture])
        return True

    async def unmute(self, member: discord.Member) -> bool:
        """يفك فقط الكتم اللي عملته اللوحة، ولا يلمس كتم الإدارة."""
        if member.voice is None or await self.muted(member) is None:
            return False
        await member.edit(mute=False, reason="ATLAS Voice Room")
        await self._put(member.guild.id, MUTED, member.id, None)
        return True

    @commands.Cog.listener()
    async def on_voice_state_update(
        self, member: discord.Member, before: discord.VoiceState, after: discord.VoiceState
    ) -> None:
        if member.bot or after.channel is None or before.channel == after.channel:
            return
        data = await self.state(member.guild.id, after.channel.id)
        record = await self.muted(member)
        lecture = bool(data and data["lecture"] and member.id != data["owner"])
        try:
            if lecture:
                if record is None:
                    await self.mute(member, after.channel.id, True)
                elif record[0] != after.channel.id:
                    await self._put(member.guild.id, MUTED, member.id, [after.channel.id, True])
            elif record and (record[0] != after.channel.id or record[1]):
                await self.unmute(member)  # كتم الروم ما يلحقه برا الروم.
        except discord.HTTPException:
            log.warning("Could not update server mute for %s in guild %s", member.id, member.guild.id)

    @commands.Cog.listener()
    async def on_guild_channel_delete(self, channel: discord.abc.GuildChannel) -> None:
        await self._put(channel.guild.id, STATE, channel.id, None)


class LauncherView(discord.ui.View):
    """الزر الدائم في شات الروم (يشتغل حتى بعد إعادة تشغيل البوت)."""

    def __init__(self, cog: VoiceRooms) -> None:
        super().__init__(timeout=None)
        self.cog = cog

    @discord.ui.button(label="لوحة التحكم", emoji="🎛️", style=discord.ButtonStyle.primary,
                       custom_id="atlas:vroom:panel")
    async def panel(self, interaction: discord.Interaction, button: discord.ui.Button) -> None:
        await self.cog.open_panel(interaction, interaction.channel_id)

    @discord.ui.button(label="استلام الملكية", emoji="👑", custom_id="atlas:vroom:claim")
    async def claim(self, interaction: discord.Interaction, button: discord.ui.Button) -> None:
        await self.cog.claim(interaction)


class AskModal(discord.ui.Modal):
    def __init__(self, panel: "Panel", title: str, label: str, action, max_length: int) -> None:
        super().__init__(title=title)
        self.panel, self.action = panel, action
        self.field = discord.ui.TextInput(label=label, max_length=max_length)
        self.add_item(self.field)

    async def on_submit(self, interaction: discord.Interaction) -> None:
        if await self.panel.interaction_check(interaction):
            await self.panel.run(interaction, lambda room: self.action(room, self.field.value.strip()))


class Panel(discord.ui.View):
    def __init__(self, cog: VoiceRooms, room: discord.VoiceChannel, data: dict) -> None:
        super().__init__(timeout=900)
        self.cog, self.room_id, self.data = cog, room.id, data
        self.target: int | None = None
        self.confirm_delete = False
        self.build(room)

    async def interaction_check(self, interaction: discord.Interaction) -> bool:
        data = await self.cog.state(interaction.guild.id, self.room_id)
        if data is None or interaction.guild.get_channel(self.room_id) is None:
            await send_error(interaction, "الروم انحذف.")
            return False
        if data["owner"] != interaction.user.id:
            await send_error(interaction, "ما عدت صاحب هذا الروم.")
            return False
        self.data = data
        return True

    # ------------------------------------------------------------------ الشكل

    def button(self, label: str, emoji: str, callback, row: int,
               style: discord.ButtonStyle = discord.ButtonStyle.secondary) -> None:
        item = discord.ui.Button(label=label, emoji=emoji, style=style, row=row)
        item.callback = callback
        self.add_item(item)

    def act(self, action):
        async def callback(interaction: discord.Interaction) -> None:
            await self.run(interaction, action)
        return callback

    def build(self, room: discord.VoiceChannel) -> None:
        self.clear_items()
        red, green = discord.ButtonStyle.danger, discord.ButtonStyle.success
        if self.target:
            self.button("طرد", "🚪", self.act(self.kick), 0)
            self.button("حظر", "⛔", self.act(self.ban), 0, red)
            self.button("سماح", "✅", self.act(self.permit), 0, green)
            self.button("مسح الحظر/السماح", "♻️", self.act(self.forget), 0)
            self.button("كتم", "🔇", self.act(self.mute), 1)
            self.button("فك الكتم", "🎙️", self.act(self.unmute), 1)
            self.button("نقل الملكية", "👑", self.act(self.transfer), 1)
            self.button("دعوة بالخاص", "📨", self.act(self.dm_invite), 1)
            self.button("رجوع", "⬅️", self.act(self.back), 2, discord.ButtonStyle.primary)
            return

        off = self.data["off"]
        for perm, off_label, on_label, emoji in (
            ("connect", "فتح", "قفل", "🔒"), ("view_channel", "إظهار", "إخفاء", "👻"),
        ):
            self.button(off_label if perm in off else on_label, emoji, self.act(self.toggle(perm)), 0,
                        green if perm in off else discord.ButtonStyle.secondary)
        self.button("إنهاء المحاضرة" if self.data["lecture"] else "محاضرة", "🎤", self.act(self.lecture), 0,
                    green if self.data["lecture"] else discord.ButtonStyle.secondary)
        self.button("فتح الشات" if "send_messages" in off else "قفل الشات", "💬",
                    self.act(self.toggle("send_messages")), 0)
        self.button("سماح البث" if "stream" in off else "منع البث", "📹", self.act(self.toggle("stream")), 0)

        async def rename_modal(interaction: discord.Interaction) -> None:
            await interaction.response.send_modal(AskModal(self, "اسم الروم", "الاسم الجديد", self.rename, 90))

        async def limit_modal(interaction: discord.Interaction) -> None:
            await interaction.response.send_modal(
                AskModal(self, "عدد الأعضاء", "من 0 إلى 99 (0 = بلا حد)", self.limit, 2))

        self.button("الاسم", "✏️", rename_modal, 1)
        self.button("العدد", "👥", limit_modal, 1)
        self.button("رابط", "🔗", self.act(self.invite), 1)
        self.button("طرد الكل", "🧹", self.act(self.kick_all), 1)
        self.button("تأكيد الحذف" if self.confirm_delete else "حذف", "🗑️", self.delete, 1, red)

        users = discord.ui.UserSelect(placeholder="👤 اختر عضو: طرد، حظر، سماح، كتم، ملكية…", row=2)

        async def pick_user(interaction: discord.Interaction) -> None:
            chosen = users.values[0]
            if chosen.bot or chosen.id == interaction.user.id:
                return await send_error(interaction, "اختر عضو غيرك، مش بوت.")
            self.target = chosen.id
            await self.run(interaction, self.nothing)

        users.callback = pick_user
        self.add_item(users)

        rates = [r for r in (32, 64, 96, 128, 256, 384) if r * 1000 <= room.guild.bitrate_limit]
        quality = discord.ui.Select(placeholder="🎚️ جودة الصوت", row=3, options=[
            discord.SelectOption(label=f"{r} kbps", value=str(r), default=room.bitrate == r * 1000) for r in rates])

        async def pick_quality(interaction: discord.Interaction) -> None:
            async def action(current):
                await current.edit(bitrate=int(quality.values[0]) * 1000)
                return f"🎚️ الجودة صارت {quality.values[0]} kbps."
            await self.run(interaction, action)

        quality.callback = pick_quality
        self.add_item(quality)

        more = discord.ui.Select(placeholder="⚙️ المزيد: وضع سري، ساوندبورد، أنشطة، المنطقة…", row=4, options=[
            discord.SelectOption(label="وضع سري (مخفي ومقفل)", value="secret", emoji="🕵️"),
            discord.SelectOption(label="رجوع للوضع العادي", value="reset", emoji="♻️"),
            discord.SelectOption(label="تشغيل/إيقاف الساوندبورد", value="use_soundboard", emoji="🔊"),
            discord.SelectOption(label="تشغيل/إيقاف الأنشطة", value="use_embedded_activities", emoji="🎮"),
            *[discord.SelectOption(label=f"المنطقة: {name}", value=f"region:{code}", emoji="🌐")
              for code, name in REGIONS],
        ])

        async def pick_more(interaction: discord.Interaction) -> None:
            value = more.values[0]

            async def action(current):
                if value == "secret":
                    await self.cog.set_flags(current, self.data, ("view_channel", "connect"), False)
                    return "🕵️ الروم صار سري. استعمل «سماح» لمن تبي يدخل."
                if value == "reset":
                    if self.data["off"]:
                        await self.cog.set_flags(current, self.data, tuple(self.data["off"]), True)
                    if self.data["lecture"]:
                        await self.lecture(current)
                    return "♻️ رجع الروم للوضع العادي."
                if value.startswith("region:"):
                    code = value.split(":", 1)[1]
                    await current.edit(rtc_region=None if code == "auto" else code)
                    return "🌐 تغيرت منطقة الصوت."
                return await self.toggle(value)(current)

            await self.run(interaction, action)

        more.callback = pick_more
        self.add_item(more)

    def embed(self, room: discord.VoiceChannel, note: str = "") -> discord.Embed:
        if self.target:
            body = f"العضو: <@{self.target}>\nاختر الإجراء:"
        else:
            off = self.data["off"]
            mark = lambda perm: "⛔" if perm in off else "✅"
            members = {t: o for t, o in room.overwrites.items() if isinstance(t, discord.Member)}
            banned = [m.mention for m, o in members.items() if o.connect is False]
            allowed = [m.mention for m, o in members.items()
                       if o.connect is True and m.id not in (self.data["owner"], room.guild.me.id)]
            body = (
                f"**{room.name}**\n"
                f"👥 {len(room.members)}/{room.user_limit or '∞'} · 🎚️ {room.bitrate // 1000} kbps · "
                f"🌐 {room.rtc_region or 'تلقائي'}\n\n"
                f"الدخول {mark('connect')} · الظهور {mark('view_channel')} · الشات {mark('send_messages')}\n"
                f"البث {mark('stream')} · الساوندبورد {mark('use_soundboard')} · "
                f"الأنشطة {mark('use_embedded_activities')}\n"
                f"المحاضرة: {'شغالة 🎤' if self.data['lecture'] else 'متوقفة'}"
            )
            if banned:
                body += f"\n⛔ المحظورين: {' '.join(banned[:15])}"
            if allowed:
                body += f"\n✅ المسموح لهم: {' '.join(allowed[:15])}"
        if note:
            body += f"\n\n{note}"
        return make_embed("🎛️ لوحة تحكم رومك", body, BRAND)

    async def run(self, interaction: discord.Interaction, action) -> None:
        await interaction.response.defer()
        self.confirm_delete = False
        guild = interaction.guild
        try:
            note = await action(guild.get_channel(self.room_id))
        except PanelError as exc:
            note = f"⚠️ {exc}"
        except discord.Forbidden:
            note = ("⚠️ البوت ناقصه صلاحية: Manage Channels, Manage Roles, Move Members, "
                    "Mute Members, Create Invite، والصلاحية اللي بتحاول تقفلها.")
        except discord.HTTPException as exc:
            log.warning("Voice panel action failed: %s", exc)
            note = f"⚠️ Discord رفض الطلب ({exc.status})."
        try:
            room = await guild.fetch_channel(self.room_id)  # نسخة حديثة بعد التعديل
        except discord.HTTPException:
            return
        if self.data["owner"] != interaction.user.id:  # بعد نقل الملكية
            return await interaction.edit_original_response(embed=make_embed("👑 تم", note, BRAND), view=None)
        self.build(room)
        emojis.style_view(self)
        await interaction.edit_original_response(embed=self.embed(room, note), view=self)

    # ------------------------------------------------------------------ إجراءات الروم

    async def nothing(self, room) -> str:
        return ""

    async def back(self, room) -> str:
        self.target = None
        return ""

    def toggle(self, perm: str):
        async def action(room) -> str:
            allow = perm in self.data["off"]
            await self.cog.set_flags(room, self.data, (perm,), allow)
            note = "✅ رجعت الصلاحية." if allow else "⛔ تم القفل."
            if perm == "stream":
                note += " (البث يطبّق على اللي يدخل من هلأ)"
            return note
        return action

    async def lecture(self, room) -> str:
        on = self.data["lecture"] = not self.data["lecture"]
        await self.cog.save(room, self.data)
        count = 0
        for member in list(room.members):
            if member.id != self.data["owner"]:
                count += await (self.cog.mute(member, room.id, True) if on else self.cog.unmute(member))
        return f"🎤 وضع المحاضرة: كتمت {count}." if on else f"🎙️ انتهت المحاضرة: فكيت الكتم عن {count}."

    async def rename(self, room, value: str) -> str:
        if not value:
            raise PanelError("الاسم فاضي.")
        try:
            await asyncio.wait_for(room.edit(name=value), RENAME_TIMEOUT)
        except asyncio.TimeoutError:
            raise PanelError("ديسكورد يسمح بتغيير الاسم مرتين كل 10 دقائق. جرّب بعدين.") from None
        return "✏️ تغير الاسم."

    async def limit(self, room, value: str) -> str:
        if not value.isdecimal() or int(value) > 99:
            raise PanelError("اكتب رقم من 0 إلى 99.")
        await room.edit(user_limit=int(value))
        return "👥 تغير الحد."

    async def invite(self, room) -> str:
        if await self.cog.bot.db.get(room.guild.id, "emergency_active"):
            raise PanelError("إنشاء الدعوات متوقف أثناء وضع الطوارئ.")
        invite = await room.create_invite(max_age=3600, max_uses=10, unique=True, reason="ATLAS Voice Room")
        return f"🔗 {invite.url}\nصالح ساعة و10 استخدامات. الرابط ما يتخطى القفل."

    async def kick_all(self, room) -> str:
        count = 0
        for member in list(room.members):
            if member.id != self.data["owner"] and not member.bot and not is_staff(member):
                await member.move_to(None, reason="ATLAS Voice Room")
                count += 1
        return f"🧹 طلعت {count}."

    async def delete(self, interaction: discord.Interaction) -> None:
        room = interaction.guild.get_channel(self.room_id)
        if not self.confirm_delete:
            self.confirm_delete = True
            self.build(room)
            return await interaction.response.edit_message(
                embed=self.embed(room, "⚠️ اضغط «تأكيد الحذف» مرة ثانية."), view=self)
        await interaction.response.defer()
        try:
            await room.delete(reason="ATLAS Voice Room deleted by owner")
        except discord.HTTPException:
            await interaction.followup.send("تعذر حذف الروم. راجع صلاحيات البوت.", ephemeral=True)

    # ------------------------------------------------------------------ إجراءات العضو

    def member(self, room, protect: bool = False) -> discord.Member:
        member = room.guild.get_member(self.target or 0)
        if member is None:
            raise PanelError("العضو مش موجود بالسيرفر.")
        if protect and is_staff(member):
            raise PanelError("هذا من الإدارة، ما تقدر تعمل عليه هذا الإجراء.")
        return member

    def present(self, room, protect: bool = False) -> discord.Member:
        member = self.member(room, protect)
        if member not in room.members:
            raise PanelError("العضو مش داخل رومك.")
        return member

    async def kick(self, room) -> str:
        member = self.present(room, protect=True)
        await member.move_to(None, reason="ATLAS Voice Room")
        return "🚪 تم الطرد."

    async def ban(self, room) -> str:
        member = self.member(room, protect=True)
        await room.set_permissions(member, connect=False, reason="ATLAS Voice Room ban")
        if member in room.members:
            await member.move_to(None, reason="ATLAS Voice Room ban")
        return "⛔ انحظر من رومك."

    async def permit(self, room) -> str:
        member = self.member(room)
        prison = await self.cog.bot.db.get(room.guild.id, "prison_role")
        # السماح ما يتخطى السجن ولا التصنيف الخاص.
        if any(r.id == prison for r in member.roles) or (
                room.category and not room.category.permissions_for(member).view_channel):
            raise PanelError("هذا العضو ممنوع من هذا القسم أصلاً.")
        await room.set_permissions(member, view_channel=True, connect=True, reason="ATLAS Voice Room permit")
        return "✅ يقدر يشوف الروم ويدخل حتى لو مقفل."

    async def forget(self, room) -> str:
        await room.set_permissions(self.member(room), overwrite=None, reason="ATLAS Voice Room")
        return "♻️ رجع عضو عادي بالنسبة للروم."

    async def mute(self, room) -> str:
        member = self.present(room, protect=True)
        if not await self.cog.mute(member, room.id, False):
            raise PanelError("هو مكتوم أصلاً.")
        return "🔇 تم الكتم (داخل رومك فقط)."

    async def unmute(self, room) -> str:
        if not await self.cog.unmute(self.present(room)):
            raise PanelError("مش مكتوم من اللوحة.")
        return "🎙️ انفك الكتم."

    async def transfer(self, room) -> str:
        member = self.present(room)
        await self.cog.give_ownership(room, self.data, member)
        return f"الملكية صارت لـ {member.mention}. يفتح اللوحة من زر الروم."

    async def dm_invite(self, room) -> str:
        member = self.member(room)
        key = (self.data["owner"], member.id)
        if time.monotonic() - self.cog.dm_sent.get(key, float("-inf")) < DM_COOLDOWN:
            raise PanelError("بعتت له دعوة قبل شوي.")
        if await self.cog.bot.db.get(room.guild.id, "emergency_active"):
            raise PanelError("إنشاء الدعوات متوقف أثناء وضع الطوارئ.")
        await self.permit(room)
        invite = await room.create_invite(max_age=3600, max_uses=1, unique=True, reason="ATLAS Voice Room")
        try:
            await member.send(f"📨 <@{self.data['owner']}> يدعوك لروم صوتي: {invite.url}")
        except discord.Forbidden:
            raise PanelError("الخاص عنده مقفل (انسمح له يدخل الروم).") from None
        self.cog.dm_sent[key] = time.monotonic()
        return "📨 وصلته الدعوة."


async def setup(bot: commands.Bot) -> None:
    cog = VoiceRooms(bot)
    await bot.add_cog(cog)
    bot.add_view(LauncherView(cog))
