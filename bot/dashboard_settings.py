"""Settings the website dashboard can read and write. The list lives in settings_schema.json."""
from __future__ import annotations

import json
from pathlib import Path

import discord
from cogs.common import assignable_role, complaint_channel_is_private

SCHEMA = json.loads(Path(__file__).with_name("settings_schema.json").read_text(encoding="utf-8"))
FIELDS: dict[str, dict] = {
    field["key"]: field
    for section in SCHEMA["sections"]
    for card in section["cards"]
    for field in [*card["fields"], *([card["toggle"]] if "toggle" in card else [])]
}
ID_TYPES = {"channel": discord.TextChannel, "voice": discord.VoiceChannel, "category": discord.CategoryChannel, "role": None}
# Roles handed out automatically must never carry administrator power.
SAFE_ROLE_KEYS = {"autorole_id", "bot_autorole_id", "birthday_role", "verified_role_id", "prison_role"}
SKIP = object()


def assignable(guild: discord.Guild, role: discord.Role) -> bool:
    return assignable_role(guild, role)


def clean(guild: discord.Guild, key: str, value):
    """Return the value to store, or SKIP when it is not acceptable."""
    field = FIELDS[key]
    kind = field["type"]
    if kind in ID_TYPES:
        if value in (None, ""):
            return None
        if not str(value).isdigit():
            return SKIP
        number = int(value)
        if kind == "role":
            role = guild.get_role(number)
            if role is None or (key in SAFE_ROLE_KEYS and not assignable(guild, role)):
                return SKIP
            return number
        channel = guild.get_channel(number)
        if not isinstance(channel, ID_TYPES[kind]):
            return SKIP
        if key == "complaint_channel" and not complaint_channel_is_private(guild, channel):
            return SKIP
        return number
    if kind == "toggle":
        return bool(value)
    if kind == "number":
        try:
            return min(field["max"], max(field["min"], int(value)))
        except (TypeError, ValueError):
            return SKIP
    if kind == "select":
        return value if value in {option[0] for option in field["options"]} else SKIP
    if kind == "textarea":
        return str(value)[: field["max"]]
    if kind == "list":
        if not isinstance(value, list):
            return SKIP
        return [str(item).strip().lower()[:100] for item in value if str(item).strip()][: field["max"]]
    if kind == "replies":
        if not isinstance(value, list):
            return SKIP
        rules = []
        for rule in value[: field["max"]]:
            trigger = str(rule.get("trigger", "")).strip()[:100] if isinstance(rule, dict) else ""
            reply = str(rule.get("reply", "")).strip()[:1800] if isinstance(rule, dict) else ""
            if trigger and reply:
                rules.append({"trigger": trigger, "reply": reply, "exact": bool(rule.get("exact"))})
        return rules
    return SKIP


def export(key: str, value):
    """Stored value -> JSON for the website (Discord ids travel as text)."""
    field = FIELDS[key]
    if field["type"] in ID_TYPES:
        return str(value) if value else None
    if value is None:
        return field.get("default", [] if field["type"] in ("list", "replies") else "")
    return value
