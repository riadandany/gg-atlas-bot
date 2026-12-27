import asyncio

import discord

import emojis
import ticket_panels as panels

ROLE_A, ROLE_B, CHANNEL = "223456789012345678", "323456789012345678", "423456789012345678"


class Guild:
    def get_role(self, number):
        if str(number) not in (ROLE_A, ROLE_B):
            return None
        return type("Role", (), {"is_default": lambda self: False})()

    def get_channel(self, number):
        return None


def panel(**extra):
    return {"id": "p1", "name": "دعم", "title": "مركز الدعم", "support_roles": [ROLE_A, ROLE_B, "999999999999999999"],
            "closed_category": CHANNEL, "options": [{"id": "a", "name": "دعم", "emoji": "⚙️", "color": "primary"}, {"id": "a", "name": "مكرر"}],
            "links": [{"label": "الموقع", "url": "https://example.com"}, {"label": "سيئ", "url": "javascript:alert(1)"}], **extra}


def test_clean_keeps_several_roles_and_drops_unknown_values():
    cleaned = panels.clean_panels(Guild(), [panel(), panel(), {"id": "BAD ID"}])
    assert len(cleaned) == 1
    assert cleaned[0]["support_roles"] == [ROLE_A, ROLE_B]
    assert cleaned[0]["closed_category"] is None
    assert [o["id"] for o in cleaned[0]["options"]] == ["a"]
    assert [link["label"] for link in cleaned[0]["links"]] == ["الموقع"]


def test_invalid_custom_emoji_is_dropped_but_unicode_remains():
    value = panel(options=[{"id": "a", "name": "دعم", "emoji": "<:bad:123>", "color": "primary"}],
                  links=[{"label": "صحيح", "url": "https://example.com", "emoji": "⚙️"}])
    cleaned = panels.clean_panels(Guild(), [value])[0]
    assert cleaned["options"][0]["emoji"] == ""
    assert cleaned["links"][0]["emoji"] == "⚙️"


def test_every_panel_shape_builds_a_message():
    async def build():
        blocks = [{"type": "text", "text": "مرحبا"}, {"type": "separator"}, {"type": "image", "url": "https://example.com/a.png"}]
        for kind in ("embed", "blocks"):
            for style in ("buttons", "menu"):
                value = panels.clean_panels(Guild(), [panel(kind=kind, style=style, blocks=blocks)])[0]
                message = panels.build_message(value)
                assert message["view"].is_finished()
                assert f"atlas:t{'s' if style == 'menu' else 'b'}:p1" in str(message["view"].to_components())

    asyncio.run(build())


def test_server_emojis_and_colour_replace_the_defaults():
    custom = "<:mine:123456789012345678>"
    emojis.set_guild_style(5, "#5865F2", {"ticket": custom, "unknown": custom, "lock": "bad"})
    message = {"embed": discord.Embed(title="🎫 تذكرة 🔒", color=0xC9A84C)}
    emojis.apply_guild_style(5, message)
    assert message["embed"].title == f"{custom} تذكرة 🔒"
    assert message["embed"].color.value == 0x5865F2
    emojis.set_guild_style(5, "", {})
    untouched = {"content": "🎫"}
    emojis.apply_guild_style(5, untouched)
    assert untouched["content"] == "🎫"


def test_old_single_panel_becomes_editable():
    converted = panels.from_legacy({"support": ("دعم فني", "gear", "⚙️", "مساعدة")}, {"style": "buttons"}, {"ticket_support_role": int(ROLE_A)})
    assert converted[0]["support_roles"] == [ROLE_A]
    assert panels.clean_panels(Guild(), converted)[0]["options"][0]["name"] == "دعم فني"
