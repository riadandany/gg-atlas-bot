import asyncio
from datetime import datetime, timezone
from types import SimpleNamespace

import discord

import dashboard_settings as dash
from cogs.automation import AUTOREPLY_COOLDOWN, prune_reply_cooldowns
from cogs.common import assignable_role, complaint_channel_is_private
from cogs.prison import Prison
from cogs.security import URL_RE
from cogs.server_logs import message_content_summary
from cogs.welcome import render_goodbye_template


class FakeRole:
    def __init__(self, rank, *, administrator=False, managed=False, default=False):
        self.rank = rank
        self.permissions = SimpleNamespace(administrator=administrator)
        self.managed = managed
        self.default = default

    def is_default(self):
        return self.default

    def __lt__(self, other):
        return self.rank < other.rank


def test_automated_role_guard_rejects_admin_managed_default_and_roles_at_or_above_bot():
    bot_role = FakeRole(10)
    guild = SimpleNamespace(me=SimpleNamespace(top_role=bot_role))
    ordinary = FakeRole(2)
    assert assignable_role(guild, ordinary)
    assert not assignable_role(guild, FakeRole(2, administrator=True))
    assert not assignable_role(guild, FakeRole(2, managed=True))
    assert not assignable_role(guild, FakeRole(2, default=True))
    assert not assignable_role(guild, FakeRole(10))
    assert not assignable_role(SimpleNamespace(me=None), ordinary)


def test_complaint_channel_must_be_hidden_from_everyone_in_command_and_dashboard():
    class FakeTextChannel:
        def __init__(self, visible):
            self.visible = visible

        def permissions_for(self, _role):
            return SimpleNamespace(view_channel=self.visible)

    public = FakeTextChannel(True)
    private = FakeTextChannel(False)
    guild = SimpleNamespace(default_role=object(), get_channel=lambda _id: public)
    assert not complaint_channel_is_private(guild, public)
    assert complaint_channel_is_private(guild, private)

    dash_guild = SimpleNamespace(default_role=object(), get_channel=lambda _id: public)
    prior = dash.ID_TYPES["channel"]
    dash.ID_TYPES["channel"] = FakeTextChannel
    try:
        assert dash.clean(dash_guild, "complaint_channel", "123") is dash.SKIP
        dash_guild.get_channel = lambda _id: private
        assert dash.clean(dash_guild, "complaint_channel", "123") == 123
    finally:
        dash.ID_TYPES["channel"] = prior


def test_message_log_summary_never_contains_original_content():
    secret = "token=example-sensitive-value"
    summary = message_content_summary(secret)
    assert secret not in summary
    assert str(len(secret)) in summary
    assert "مخفي" in summary
    assert message_content_summary("") == "[لا يوجد نص]"


def test_anti_link_recognizes_new_generic_top_level_domains():
    assert URL_RE.search("example.email/path")
    assert URL_RE.search("https://discord.gg/invite")
    assert not URL_RE.search("plain text without a domain")


def test_reply_cooldowns_expire_and_future_timestamps_are_discarded():
    values = {("channel", "guild", "live"): 90.1, ("channel", "guild", "expired"): 1.0,
              ("channel", "guild", "future"): 120.0}
    cleaned = prune_reply_cooldowns(values, 100.0)
    assert cleaned == {("channel", "guild", "live"): 90.1}
    assert AUTOREPLY_COOLDOWN == 10


def test_automatic_jail_excludes_staff_owner_and_members_above_bot():
    cog = object.__new__(Prison)
    guild = SimpleNamespace(owner_id=1, me=SimpleNamespace(top_role=FakeRole(10)))
    ordinary = SimpleNamespace(id=2, guild_permissions=SimpleNamespace(manage_guild=False), top_role=FakeRole(2))
    manager = SimpleNamespace(id=3, guild_permissions=SimpleNamespace(manage_guild=True), top_role=FakeRole(2))
    owner = SimpleNamespace(id=1, guild_permissions=SimpleNamespace(manage_guild=False), top_role=FakeRole(2))
    senior = SimpleNamespace(id=4, guild_permissions=SimpleNamespace(manage_guild=False), top_role=FakeRole(11))
    assert cog._can_auto_punish(guild, ordinary)
    assert not cog._can_auto_punish(guild, manager)
    assert not cog._can_auto_punish(guild, owner)
    assert not cog._can_auto_punish(guild, senior)


def test_goodbye_user_placeholder_is_a_non_notifying_member_mention():
    guild = SimpleNamespace(name="سيرفر ATLAS", member_count=42, premium_subscription_count=3)
    member = SimpleNamespace(
        guild=guild,
        mention="<@123>",
        display_name="عضو",
        created_at=datetime(2020, 1, 2, tzinfo=timezone.utc),
    )
    rendered = render_goodbye_template("غادر {user} ({username}) في {server}; {count}", member)
    assert "<@123>" in rendered
    assert "عضو" in rendered
    assert "سيرفر ATLAS" in rendered
    assert "42" in rendered


def test_ticket_panel_publish_is_idempotent_for_the_same_action(monkeypatch):
    import cogs.site_sync as site_sync_module
    from cogs.site_sync import SiteSync

    class DB:
        def __init__(self):
            self.values = {}

        async def get(self, guild_id, key):
            return self.values.get((guild_id, key))

        async def set(self, guild_id, key, value):
            self.values[(guild_id, key)] = value

    class Channel:
        id = 223456789012345678

        def __init__(self):
            self.sent = []

        async def send(self, **kwargs):
            self.sent.append(kwargs)

    channel = Channel()
    monkeypatch.setattr(site_sync_module.discord, "TextChannel", Channel)

    async def find(_db, _guild_id, _panel_id):
        return {"id": "p1", "options": [{"id": "o1"}]}, None

    monkeypatch.setattr(site_sync_module.panels, "find", find)
    monkeypatch.setattr(site_sync_module.panels, "build_message", lambda _panel: {"content": "test panel"})
    sync = object.__new__(SiteSync)
    sync.bot = SimpleNamespace(db=DB())
    guild = SimpleNamespace(id=123, get_channel=lambda _channel_id: channel)
    action = {"panel": "p1", "channel": str(channel.id), "action_id": "action-id-1234567890"}

    assert asyncio.run(sync.publish(guild, action)) is True
    assert asyncio.run(sync.publish(guild, action)) is True
    assert len(channel.sent) == 1
    another_action = {**action, "action_id": "action-id-0987654321"}
    assert asyncio.run(sync.publish(guild, another_action)) is True
    assert len(channel.sent) == 2


def test_counter_reports_failure_when_discord_rejects_channel_rename(monkeypatch):
    import cogs.counter as counter_module
    from cogs.counter import MemberCounter

    class Response:
        status = 403
        reason = "Forbidden"
        headers = {}

    class Channel:
        name = "👥 الأعضاء: 1"

        async def edit(self, **_kwargs):
            raise discord.Forbidden(Response(), {"message": "Missing Permissions", "code": 50001})

    class DB:
        async def get(self, _guild_id, _key):
            return 223456789012345678

    channel = Channel()
    monkeypatch.setattr(counter_module.discord, "VoiceChannel", Channel)
    counter = object.__new__(MemberCounter)
    counter.bot = SimpleNamespace(db=DB())
    guild = SimpleNamespace(id=123, member_count=100, members=[], get_channel=lambda _id: channel)

    assert asyncio.run(counter._update(guild)) is False
