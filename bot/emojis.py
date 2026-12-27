"""إدارة إيموجيات ATLAS BOT ULTRA وحزمة Discord المرفقة."""
from __future__ import annotations

import functools
import logging
import os
import re
from pathlib import Path

import discord

log = logging.getLogger("ameer.emojis")

FALLBACK = {'arrow_right': '➡️', 'award': '🏆', 'ban': '🚫', 'bell': '🔔', 'bell_concierge': '🛎️', 'bolt': '⚡', 'bug': '🐛', 'calendar_days': '📅', 'camera': '📷', 'cart_shopping': '🛒', 'chart_line': '📈', 'check': '✔️', 'circle_arrow_right': '➡️', 'circle_check': '✅', 'circle_dollar_to_slot': '💰', 'circle_exclamation': '⚠️', 'circle_info': 'ℹ️', 'circle_minus': '➖', 'circle_plus': '➕', 'circle_question': '❓', 'clock': '🕒', 'code': '💻', 'coins': '🪙', 'comments': '💬', 'credit_card': '💳', 'crown': '👑', 'database': '🗄️', 'download': '⬇️', 'ellipsis': '🔹', 'envelope': '✉️', 'envelope_open': '📨', 'eye': '👁️', 'face_angry': '🔹', 'face_grin_stars': '🔹', 'face_grin_tears': '🔹', 'face_laugh': '🔹', 'face_laugh_beam': '🔹', 'face_laugh_squint': '🔹', 'face_rolling_eyes': '🔹', 'face_sad_tear': '🔹', 'face_smile_wink': '🔹', 'fire': '🔥', 'flag': '🚩', 'gear': '⚙️', 'gem': '💎', 'gift': '🎁', 'globe': '🌐', 'handshake': '🤝', 'hashtag': '#️⃣', 'headphones': '🎧', 'headset': '🎧', 'heart': '❤️', 'inbox': '📥', 'key': '🔑', 'life_ring': '🛟', 'link': '🔗', 'location_dot': '📍', 'lock': '🔒', 'medal': '🏅', 'microphone': '🎙️', 'moon': '🌙', 'music': '🎵', 'number_0': '🔹', 'number_1': '🔹', 'number_2': '🔹', 'number_3': '🔹', 'number_4': '🔹', 'number_5': '🔹', 'number_6': '🔹', 'number_7': '🔹', 'number_8': '🔹', 'number_9': '🔹', 'paper_plane': '📨', 'phone': '📱', 'question': '❔', 'robot': '🤖', 'rocket': '🚀', 'screwdriver_wrench': '🛠️', 'server': '🖥️', 'shield': '🛡️', 'shield_halved': '🛡️', 'shield_heart': '💟', 'star': '⭐', 'star_half_stroke': '🔹', 'store': '🏬', 'sun': '☀️', 'tag': '🏷️', 'tags': '🏷️', 'terminal': '⌨️', 'ticket': '🎫', 'ticket_simple': '🎟️', 'triangle_exclamation': '⚠️', 'trophy': '🏆', 'unlock': '🔓', 'upload': '⬆️', 'user': '👤', 'user_gear': '🔹', 'user_shield': '🔹', 'user_tie': '🔹', 'users': '👥', 'video': '🎬', 'wallet': '👛', 'xmark': '❌'}
# أسماء الأيقونات الفعلية داخل مجلدي الثابت والمتحرك قبل إضافة المرادفات.
PACK_NAMES = frozenset(FALLBACK)

# أسماء إضافية/مرادفات تستعملها الواجهة؛ تستخدم رموز Unicode الافتراضية ما لم يرفع السيرفر نسخة مخصصة لها.
FALLBACK.update({
    'info': 'ℹ️', 'settings': '⚙️', 'protection': '🛡️', 'vip': '💎',
    'share': '🤝', 'support': '🎧', 'staff': '👔', 'person': '👤',
    'folder': '📥', 'priority_normal': '🟢', 'priority_important': '🟡',
    'priority_urgent': '🔴', 'ticket_open': '🎫', 'ticket_closed': '🔒',
})

REPLACE = {'🎫': 'ticket', '🎟️': 'ticket_simple', '🔒': 'lock', '🔓': 'unlock', '🔐': 'shield', '🛡️': 'shield', '🏆': 'trophy', '🏅': 'medal', '💰': 'coins', '🪙': 'coins', '💸': 'coins', '💵': 'coins', '🏦': 'wallet', '✅': 'circle_check', '✔️': 'check', '❌': 'xmark', '⚠️': 'circle_exclamation', '🚨': 'circle_exclamation', '🚫': 'ban', '⚙️': 'gear', '📢': 'bell', '📨': 'envelope_open', '✦': 'star', '✨': 'star', '🔗': 'link', '👑': 'crown', '💡': 'circle_info', '📊': 'chart_line', '📈': 'chart_line', '💎': 'gem', '🔥': 'fire', '🚀': 'rocket', '🎁': 'gift', '🎧': 'headphones', '🛠️': 'screwdriver_wrench', '🛒': 'cart_shopping', '📅': 'calendar_days', '🕒': 'clock'}

REPLACE.update({
    '🧑‍💻': 'user_tie', '👨‍💻': 'user_tie', '🔒': 'lock', '🔓': 'unlock',
    '📌': 'tag', '🆔': 'hashtag', '📁': 'inbox', '🗑️': 'xmark', '✏️': 'code',
    '⭐': 'star', '🟢': 'circle_check', '🟡': 'circle_info', '🔴': 'circle_exclamation',
    '🎉': 'gift', '🏁': 'flag', '👔': 'user_tie', '🎧': 'headset',
    '🛎️': 'bell_concierge', '📄': 'envelope_open', '📝': 'code',
})

REPLACE.update({'⏰': 'clock', '⏱️': 'clock', '⏳': 'clock', '➡️': 'arrow_right', '⚡': 'bolt', '🌙': 'moon', '🌟': 'star', '🎂': 'gift', '🎵': 'music', '🎶': 'music', '🏷️': 'tag', '👋': 'handshake', '👢': 'ban', '👤': 'user', '👥': 'users', '💻': 'code', '📋': 'envelope_open', '📖': 'envelope_open', '📚': 'database', '📜': 'envelope_open', '📤': 'upload', '📥': 'inbox', '🔄': 'gear', '🔔': 'bell', '🔨': 'screwdriver_wrench', '🖼️': 'camera', '🚔': 'lock', '🛍️': 'store', '🤖': 'robot', '🤝': 'handshake', '🥇': 'trophy', '🥈': 'medal', '🥉': 'medal', '🧰': 'screwdriver_wrench', '😀': 'face_laugh', '😅': 'face_laugh_beam', '🎙️': 'microphone', '🗣️': 'microphone', '🔊': 'headphones'})

_found: dict[str, discord.Emoji] = {}
# تخصيص كل سيرفر من الموقع: لون الرسائل وإيموجيات بديلة.
_guild_styles: dict[int, tuple[int | None, dict[str, str]]] = {}
EMOJI_CODE = re.compile(r"<a?:\w{2,32}:\d{17,20}>")
_BRAND_COLORS = {0xC9A84C, 0x14213D}


def set_guild_style(guild_id: int, color: str | None, mapping: dict | None) -> None:
    value = int(color.lstrip("#"), 16) if color and re.fullmatch(r"#[0-9a-fA-F]{6}", color) else None
    chosen = {name: code for name, code in (mapping or {}).items() if name in FALLBACK and EMOJI_CODE.fullmatch(str(code))}
    if value is None and not chosen:
        _guild_styles.pop(guild_id, None)
    else:
        _guild_styles[guild_id] = (value, chosen)


def _sources(mapping: dict[str, str]) -> list[tuple[str, str]]:
    """Every way an icon can appear in a message -> the server's replacement."""
    pairs: dict[str, str] = {}
    for name, code in mapping.items():
        found = [str(_found[name])] if name in _found else []
        found += [char for char, target in REPLACE.items() if target == name]
        found.append(FALLBACK[name])
        for source in found:
            if source != "🔹":
                pairs.setdefault(source, code)
    return sorted(pairs.items(), key=lambda pair: -len(pair[0]))


def apply_guild_style(guild_id: int | None, kwargs: dict) -> None:
    style = _guild_styles.get(guild_id or 0)
    if not style:
        return
    color, mapping = style
    pairs = _sources(mapping)

    def text(value, limit):
        if not isinstance(value, str):
            return value
        result = value
        for source, code in pairs:
            result = result.replace(source, code)
        return result if len(result) <= limit else value

    def embed(item: discord.Embed) -> discord.Embed:
        item = item.copy()
        if color is not None and item.color is not None and item.color.value in _BRAND_COLORS:
            item.color = color
        if item.title:
            item.title = text(item.title, 256)
        if item.description:
            item.description = text(item.description, 4096)
        for i, f in enumerate(item.fields):
            item.set_field_at(i, name=text(f.name, 256), value=text(f.value, 1024), inline=f.inline)
        return item

    if kwargs.get("content") is not None:
        kwargs["content"] = text(kwargs["content"], 2000)
    if kwargs.get("embed") is not None:
        kwargs["embed"] = embed(kwargs["embed"])
    if kwargs.get("embeds"):
        kwargs["embeds"] = [embed(item) for item in kwargs["embeds"]]
    lookup = dict(pairs)
    for item in getattr(kwargs.get("view"), "children", []):
        for target in item.options if isinstance(item, discord.ui.Select) else [item]:
            current = getattr(target, "emoji", None)
            if current and str(current) in lookup:
                target.emoji = discord.PartialEmoji.from_str(lookup[str(current)])


async def load(bot) -> None:
    _found.clear()
    items = list(bot.emojis)
    try:
        items += await bot.fetch_application_emojis()
    except (discord.HTTPException, discord.MissingApplicationID):
        log.warning("Could not fetch application emojis")
    for emoji in items:
        name = emoji.name.lower().removeprefix("atlas_")
        name = name.removeprefix("ama_").removeprefix("am_")
        if name in FALLBACK and (name not in _found or not emoji.animated):
            _found[name] = emoji
    loaded_pack = sum(1 for name in PACK_NAMES if name in _found)
    log.info("Custom emojis loaded: %s/%s pack icons", loaded_pack, len(PACK_NAMES))


async def upload_pack(bot) -> int:
    """Upload the bundled static pack to the bot's own application emojis (once).

    Application emojis work in every server and use none of the server's emoji slots.
    """
    if os.getenv("ATLAS_UPLOAD_EMOJIS", "false").strip().lower() in {"0", "false", "no", "off"}:
        return 0
    try:
        existing = {item.name for item in await bot.fetch_application_emojis()}
    except (discord.HTTPException, discord.MissingApplicationID):
        log.warning("Could not list application emojis; the pack was not uploaded")
        return 0
    added = 0
    for path in sorted((Path(__file__).parent / "assets/emojis/static").glob("*.png")):
        name = f"am_{path.stem}"[:32]
        if name in existing:
            continue
        try:
            await bot.create_application_emoji(name=name, image=path.read_bytes())
            added += 1
        except (discord.HTTPException, OSError) as error:
            log.warning("Could not upload emoji %s: %s", name, error)
    if added:
        await load(bot)
    return added


def e(name: str) -> str:
    emoji = _found.get(name)
    return str(emoji) if emoji else FALLBACK.get(name, "🔹")


def swap(text, limit: int = 4096):
    if not isinstance(text, str):
        return text
    result = text
    for char, name in REPLACE.items():
        if name in _found:
            result = result.replace(char, str(_found[name]))
    return result if len(result) <= limit else text


def style_embed(embed: discord.Embed) -> discord.Embed:
    embed = embed.copy()
    if embed.title:
        embed.title = swap(embed.title, 256)
    if embed.description:
        embed.description = swap(embed.description)
    for i, f in enumerate(embed.fields):
        embed.set_field_at(i, name=swap(f.name, 256), value=swap(f.value, 1024), inline=f.inline)
    return embed


def style_view(view) -> None:
    for item in getattr(view, "children", []):
        targets = item.options if isinstance(item, discord.ui.Select) else [item]
        for target in targets:
            current = getattr(target, "emoji", None)
            name = REPLACE.get(str(current)) if current else None
            if name in _found:
                target.emoji = _found[name]


def text_embed(text: str) -> discord.Embed:
    bad = ("لا ", "ليس", "تعذر", "فقط", "خطأ", "غير ", "تمهّل", "لم ")
    if text.startswith(("❌", "🚫")) or any(word in text[:60] for word in bad):
        color, icon = 0xC0392B, "xmark"
    elif text.startswith(("✅", "تم", "وصل")):
        color, icon = 0xC9A84C, "circle_check"
    else:
        color, icon = 0x14213D, "circle_info"
    body = swap(text)
    if not text.startswith(tuple(REPLACE) + ("🎁", "💼", "🏓", "🎉")):
        body = f"{e(icon)} {body}"
    return discord.Embed(description=body[:4096], color=color)


def _prepare(args: tuple, kwargs: dict, to_embed: bool):
    args = list(args)
    content = args.pop(0) if args else kwargs.pop("content", None)
    if kwargs.get("embed") is not None:
        kwargs["embed"] = style_embed(kwargs["embed"])
    if kwargs.get("embeds"):
        kwargs["embeds"] = [style_embed(item) for item in kwargs["embeds"]]
    if kwargs.get("view") is not None:
        style_view(kwargs["view"])
    if isinstance(content, str):
        has_embed = kwargs.get("embed") is not None or bool(kwargs.get("embeds"))
        if to_embed and not has_embed and "http" not in content:
            kwargs["embed"] = text_embed(content)
            content = None
        else:
            content = swap(content, 2000)
    if content is not None:
        kwargs["content"] = content
    return kwargs


def _guild_of(target) -> int | None:
    if isinstance(target, discord.InteractionResponse):
        return target._parent.guild_id
    if isinstance(target, discord.Webhook):
        return target.guild_id
    return getattr(getattr(target, "guild", None), "id", None)


def _wrap(owner, method: str, to_embed: bool) -> None:
    original = getattr(owner, method)

    @functools.wraps(original)
    async def wrapper(self, *args, **kwargs):
        prepared = _prepare(args, kwargs, to_embed)
        apply_guild_style(_guild_of(self), prepared)
        return await original(self, **prepared)

    setattr(owner, method, wrapper)


def install() -> None:
    _wrap(discord.InteractionResponse, "send_message", True)
    _wrap(discord.Webhook, "send", True)
    _wrap(discord.abc.Messageable, "send", False)
    followup = discord.Interaction.__dict__["followup"]

    def tagged(self):
        hook = followup.__get__(self, type(self))
        hook.guild_id = self.guild_id
        return hook

    discord.Interaction.followup = property(tagged)
