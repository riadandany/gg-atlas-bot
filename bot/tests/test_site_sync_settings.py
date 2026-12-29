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
