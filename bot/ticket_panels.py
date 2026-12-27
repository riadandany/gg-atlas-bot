"""لوحات التذاكر المتعددة المصممة من الموقع: التحقق منها، وشكل رسالتها، ومعرفة إعدادات كل خيار."""
from __future__ import annotations

import re

import discord

from emojis import style_view

MAX_PANELS = 15
BUTTON_STYLES = ("primary", "secondary", "success", "danger")
_ID = re.compile(r"[a-z0-9]{1,12}")
_CUSTOM_EMOJI = re.compile(r"<a?:[A-Za-z0-9_]{2,32}:\d{17,20}>")
_COLOR = re.compile(r"#[0-9a-fA-F]{6}")


def _text(value, limit: int) -> str:
    return str(value or "")[:limit].strip()


def _url(value) -> str:
    value = _text(value, 500)
    return value if value.startswith("https://") and " " not in value else ""


def _emoji(value) -> str:
    value = _text(value, 64)
    # Keep Unicode emoji; reject malformed Discord custom-emoji markup.
    if ("<" in value or ":" in value) and not _CUSTOM_EMOJI.fullmatch(value):
        return ""
    return value


def _channel(guild: discord.Guild, value, kind) -> str | None:
    if str(value or "").isdigit() and isinstance(guild.get_channel(int(value)), kind):
        return str(value)
    return None


def clean_roles(guild: discord.Guild, value) -> list[str]:
    found = []
    for item in value if isinstance(value, list) else []:
        if str(item).isdigit():
            role = guild.get_role(int(item))
            if role is not None and not role.is_default() and str(item) not in found:
                found.append(str(item))
    return found[:10]


def _links(value) -> list[dict]:
    found = []
    for link in value if isinstance(value, list) else []:
        if isinstance(link, dict) and _text(link.get("label"), 80) and _url(link.get("url")):
            found.append({"label": _text(link.get("label"), 80), "url": _url(link.get("url")), "emoji": _emoji(link.get("emoji"))})
    return found[:5]


def _blocks(value) -> list[dict]:
    found = []
    for block in value if isinstance(value, list) else []:
        kind = block.get("type") if isinstance(block, dict) else None
        if kind == "text" and _text(block.get("text"), 2000):
            found.append({"type": kind, "text": _text(block.get("text"), 2000)})
        elif kind == "separator":
            found.append({"type": kind})
        elif kind == "image" and _url(block.get("url")):
            found.append({"type": kind, "url": _url(block.get("url"))})
        elif kind == "links" and _links(block.get("links")):
            found.append({"type": kind, "links": _links(block.get("links"))})
    return found[:12]


def clean_panels(guild: discord.Guild, value) -> list[dict]:
    """Only well formed panels are stored; unknown channels and roles are dropped."""
    panels: list[dict] = []
    seen: set[str] = set()
    for raw in value if isinstance(value, list) else []:
        if not isinstance(raw, dict) or not _ID.fullmatch(str(raw.get("id") or "")) or raw["id"] in seen:
            continue
        options, option_ids = [], set()
        for item in raw.get("options") or []:
            if not isinstance(item, dict) or not _ID.fullmatch(str(item.get("id") or "")) or item["id"] in option_ids:
                continue
            option_ids.add(item["id"])
            options.append({
                "id": item["id"], "name": _text(item.get("name"), 80) or "تذكرة",
                "emoji": _emoji(item.get("emoji")), "desc": _text(item.get("desc"), 100),
                "color": item.get("color") if item.get("color") in BUTTON_STYLES else "secondary",
                "welcome": _text(item.get("welcome"), 1500), "questions": _text(item.get("questions"), 300), "roles": clean_roles(guild, item.get("roles")),
                "category": _channel(guild, item.get("category"), discord.CategoryChannel),
                "closed_category": _channel(guild, item.get("closed_category"), discord.CategoryChannel),
            })
        seen.add(raw["id"])
        color = str(raw.get("color") or "")
        panels.append({
            "id": raw["id"], "name": _text(raw.get("name"), 60) or "لوحة التذاكر",
            "kind": "blocks" if raw.get("kind") == "blocks" else "embed",
            "content": _text(raw.get("content"), 2000), "color": color if _COLOR.fullmatch(color) else "#C9A84C",
            "title": _text(raw.get("title"), 256), "description": _text(raw.get("description"), 3000),
            "author": _text(raw.get("author"), 256), "footer": _text(raw.get("footer"), 500),
            "image": _url(raw.get("image")), "thumbnail": _url(raw.get("thumbnail")),
            "container": bool(raw.get("container", True)), "blocks": _blocks(raw.get("blocks")), "links": _links(raw.get("links")),
            "style": "menu" if raw.get("style") == "menu" else "buttons",
            "placeholder": _text(raw.get("placeholder"), 150) or "اختر نوع التذكرة",
            "support_roles": clean_roles(guild, raw.get("support_roles")),
            "category": _channel(guild, raw.get("category"), discord.CategoryChannel),
            "closed_category": _channel(guild, raw.get("closed_category"), discord.CategoryChannel),
            "log_channel": _channel(guild, raw.get("log_channel"), discord.TextChannel),
            "welcome": _text(raw.get("welcome"), 1500),
            "options": options[:25],
        })
    return panels[:MAX_PANELS]


async def stored_panels(db, guild_id: int) -> list[dict] | None:
    value = await db.get(guild_id, "ticket_panels")
    return value if isinstance(value, list) else None


async def find(db, guild_id: int, panel_id: str | None, option_id: str | None = None) -> tuple[dict | None, dict | None]:
    panel = next((p for p in await stored_panels(db, guild_id) or [] if p["id"] == panel_id), None)
    option = next((o for o in panel["options"] if o["id"] == option_id), None) if panel else None
    return panel, option


async def staff_role_ids(db, guild_id: int, panel_id: str | None = None, option_id: str | None = None) -> set[int]:
    """Roles that may manage a ticket: the option's (or its panel's), plus the server-wide ones."""
    panel, option = await find(db, guild_id, panel_id, option_id)
    ids = {int(i) for i in await db.get(guild_id, "ticket_support_roles") or []}
    legacy = await db.get(guild_id, "ticket_support_role")
    if legacy:
        ids.add(int(legacy))
    if panel:
        ids |= {int(i) for i in ((option or {}).get("roles") or panel["support_roles"])}
    return ids


def emoji_of(code: str) -> discord.PartialEmoji | None:
    if not code:
        return None
    try:
        return discord.PartialEmoji.from_str(code)
    except (TypeError, ValueError):
        return None


def _link_button(link: dict) -> discord.ui.Button:
    return discord.ui.Button(style=discord.ButtonStyle.link, label=link["label"], url=link["url"], emoji=emoji_of(link["emoji"]))


def _openers(panel: dict) -> list[discord.ui.Item]:
    # المعرّف داخل custom_id يبقي الزر يعمل بعد إعادة تشغيل البوت (DynamicItem).
    if panel["style"] == "menu":
        return [discord.ui.Select(
            custom_id=f"atlas:ts:{panel['id']}", placeholder=panel["placeholder"],
            options=[discord.SelectOption(label=o["name"], value=o["id"], description=o["desc"] or None, emoji=emoji_of(o["emoji"]))
                     for o in panel["options"]],
        )]
    return [discord.ui.Button(
        custom_id=f"atlas:tb:{panel['id']}:{o['id']}", label=o["name"], emoji=emoji_of(o["emoji"]),
        style=getattr(discord.ButtonStyle, o["color"]),
    ) for o in panel["options"]]


def build_message(panel: dict) -> dict:
    """Keyword arguments for channel.send()."""
    openers = _openers(panel)
    colour = int(panel["color"].lstrip("#"), 16)
    if panel["kind"] == "blocks":
        parts: list[discord.ui.Item] = []
        for block in panel["blocks"]:
            if block["type"] == "text":
                parts.append(discord.ui.TextDisplay(block["text"]))
            elif block["type"] == "separator":
                parts.append(discord.ui.Separator())
            elif block["type"] == "image":
                parts.append(discord.ui.MediaGallery(discord.MediaGalleryItem(block["url"])))
            else:
                parts.append(discord.ui.ActionRow(*[_link_button(x) for x in block["links"]]))
        if panel["style"] == "menu":
            parts.append(discord.ui.ActionRow(openers[0]))
        else:
            parts += [discord.ui.ActionRow(*openers[i:i + 5]) for i in range(0, len(openers), 5)]
        view = discord.ui.LayoutView(timeout=None)
        if panel["container"]:
            view.add_item(discord.ui.Container(*parts, accent_colour=colour))
        else:
            for part in parts:
                view.add_item(part)
        kwargs: dict = {"view": view}
    else:
        view = discord.ui.View(timeout=None)
        for item in openers:
            view.add_item(item)
        for link in panel["links"][: max(0, 25 - len(openers))]:
            view.add_item(_link_button(link))
        embed = discord.Embed(title=panel["title"] or None, description=panel["description"] or None, color=colour)
        if panel["author"]:
            embed.set_author(name=panel["author"])
        if panel["footer"]:
            embed.set_footer(text=panel["footer"])
        if panel["image"]:
            embed.set_image(url=panel["image"])
        if panel["thumbnail"]:
            embed.set_thumbnail(url=panel["thumbnail"])
        has_embed = any(panel[k] for k in ("title", "description", "author", "footer", "image", "thumbnail"))
        kwargs = {"view": view, "content": panel["content"] or None}
        if has_embed or not panel["content"]:
            if not has_embed:
                embed.description = "اختر نوع التذكرة بالأسفل."
            kwargs["embed"] = embed
    style_view(view)
    # لا يُخزَّن العرض في الذاكرة: التفاعل يصل عبر DynamicItem المسجلة.
    view.stop()
    kwargs["allowed_mentions"] = discord.AllowedMentions.none()
    return kwargs


def from_legacy(types: dict, custom: dict, data: dict) -> list[dict]:
    """First run after the update: show the single old panel as an editable one."""
    style = custom.get("style")
    color = str(custom.get("color") or "C9A84C").lstrip("#")
    support = data.get("ticket_support_role")
    return [{
        "id": "main", "name": "اللوحة الرئيسية", "kind": "embed", "content": "", "color": f"#{color}",
        "title": custom.get("title") or "مركز الدعم الفني", "description": custom.get("text") or "اختر نوع التذكرة بالأسفل.",
        "author": "", "footer": "", "image": custom.get("image") or "", "thumbnail": "", "container": True, "blocks": [], "links": [],
        "style": "menu" if style in (None, "menu") else "buttons", "placeholder": "اختر نوع التذكرة",
        "support_roles": [str(support)] if support else [],
        "category": str(data["ticket_category"]) if data.get("ticket_category") else None,
        "closed_category": None,
        "log_channel": str(data["ticket_log_channel"]) if data.get("ticket_log_channel") else None,
        "welcome": data.get("ticket_welcome") or "",
        "options": [{"id": re.sub(r"[^a-z0-9]", "", str(key).lower())[:12] or f"o{i}", "name": v[0], "emoji": v[2], "desc": v[3],
                     "color": v[4] if len(v) > 4 else "secondary", "welcome": "", "roles": [], "category": None, "closed_category": None}
                    for i, (key, v) in enumerate(list(types.items())[:25])],
    }]
