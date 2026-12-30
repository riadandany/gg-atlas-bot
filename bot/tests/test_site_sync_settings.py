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
