import asyncio
from types import SimpleNamespace

from cogs.site_sync import SiteSync


class DB:
    def __init__(self):
        self.values = {}

    async def get(self, guild_id, key):
        return self.values.get((guild_id, key))

    async def set(self, guild_id, key, value):
        self.values[(guild_id, key)] = value


def test_apply_setting_success_and_invalid_value_reports_failure():
    sync = object.__new__(SiteSync)
    sync.bot = SimpleNamespace(db=DB())
    guild = SimpleNamespace(id=123, get_channel=lambda _channel_id: None, get_role=lambda _role_id: None)

    assert asyncio.run(sync.apply_setting(guild, "logx_member_join", True)) is True
    assert sync.bot.db.values[(123, "logx_member_join")] is True
    assert asyncio.run(sync.apply_setting(guild, "welcome_channel", "999999999999999999")) is False
    assert asyncio.run(sync.apply(guild, {"unknown_dashboard_key": True})) is False


def test_site_giveaway_retry_posts_once_and_keeps_custom_content(monkeypatch):
    class Channel:
        id = 111111111111111111

        def __init__(self):
            self.messages = []

        async def send(self, **kwargs):
            self.messages.append(kwargs)
            class Message:
                id = 456

                async def delete(self):
                    return None

            return Message()

    class GiveawayDB(DB):
        async def execute(self, _sql, _params=()):
            return 1

    channel = Channel()
    monkeypatch.setattr("cogs.site_sync.discord.TextChannel", Channel)
    sync = object.__new__(SiteSync)
    sync.bot = SimpleNamespace(db=GiveawayDB(), user=SimpleNamespace(id=789))
    guild = SimpleNamespace(id=123, get_channel=lambda _channel_id: channel)
    data = {
        "action_id": "giveaway-action-1234567890",
        "channel": "111111111111111111",
        "prize": "Nitro",
        "description": "اشتراك شهر كامل",
        "image": "https://example.com/prize.png",
        "minutes": 1,
        "winners": 1,
    }

    asyncio.run(sync.start_giveaway(guild, data))
    asyncio.run(sync.start_giveaway(guild, data))

    assert len(channel.messages) == 1
    embed = channel.messages[0]["embed"]
    assert "اشتراك شهر كامل" in embed.description
    assert embed.image.url == "https://example.com/prize.png"
    assert "giveaway-action-1234567890" in sync.bot.db.values[(123, "site_giveaway_action_ids")]


def test_shift_settings_cache_advances_only_to_a_newer_valid_revision():
    sync = object.__new__(SiteSync)
    sync.bot = SimpleNamespace(db=DB())
    guild_id = 123456789012345678
    sync.bot.db.values[(guild_id, "staff_shift_config")] = {"revision": 5, "settings": {"enabled": False}}

    asyncio.run(sync.cache_shift_settings([
        {"guild_id": str(guild_id), "revision": 6, "settings": {"enabled": True, "timezone": "Asia/Amman"}},
        {"guild_id": str(guild_id), "revision": 4, "settings": {"enabled": False}},
        {"guild_id": "bad-id", "revision": 9, "settings": {"enabled": True}},
        {"guild_id": str(guild_id), "revision": 7, "settings": "invalid"},
    ]))

    assert sync.bot.db.values[(guild_id, "staff_shift_config")] == {
        "revision": 6, "settings": {"enabled": True, "timezone": "Asia/Amman"}
    }


def test_shift_controls_are_persistent_and_global_use_does_not_open_admin_actions():
    from cogs.staff_shifts import ShiftPanelView, _authorize

    class FakeBot:
        pass

    view = ShiftPanelView(FakeBot())
    assert view.timeout is None
    assert {item.custom_id for item in view.children} == {
        "atlas:shift:start", "atlas:shift:end", "atlas:shift:afk-start", "atlas:shift:afk-end"
    }

    guild = SimpleNamespace(owner_id=123)
    owner = SimpleNamespace(id=123, guild=guild, guild_permissions=SimpleNamespace(administrator=False), roles=[])
    ordinary = SimpleNamespace(id=456, guild=guild, guild_permissions=SimpleNamespace(administrator=False),
                               roles=[SimpleNamespace(id=789)])
    config = {"permissions": {"use_role_ids": ["789"]}}
    assert asyncio.run(_authorize(owner, config, "use_role_ids")) is True
    assert asyncio.run(_authorize(ordinary, config, "use_role_ids")) is True
    assert asyncio.run(_authorize(ordinary, {"permissions": {"use_role_ids": []}}, "use_role_ids")) is True
    assert asyncio.run(_authorize(ordinary, {"permissions": {"end_other_shifts_role_ids": []}}, "end_other_shifts_role_ids")) is False
