import asyncio
from copy import deepcopy
from types import SimpleNamespace

import pytest

from cogs.emergency import Emergency
from cogs.voice_rooms import Panel, PanelError


class DB:
    def __init__(self):
        self.values = {}

    async def get(self, guild_id, key):
        return self.values.get((guild_id, key), False if key == "emergency_active" else None)

    async def set(self, guild_id, key, value):
        self.values[(guild_id, key)] = deepcopy(value)


class Overwrite:
    def __init__(self, **values):
        for key in ("send_messages", "send_messages_in_threads", "create_public_threads", "create_private_threads", "create_instant_invite"):
            setattr(self, key, values.get(key))


class Role:
    def __init__(self, ident):
        self.id = ident


class Member:
    def __init__(self, ident):
        self.id = ident
        self.roles = []


class Channel:
    def __init__(self, ident, targets=None, fail_apply=0, fail_restore=0):
        self.id = ident
        self.overwrites = dict(targets or {})
        self.calls = 0
        self.fail_apply, self.fail_restore = fail_apply, fail_restore

    def overwrites_for(self, target):
        return deepcopy(self.overwrites.get(target, Overwrite()))

    def permissions_for(self, _):
        return SimpleNamespace(manage_channels=True)

    async def set_permissions(self, target, overwrite=None, reason=None, **kwargs):
        self.calls += 1
        # Fail exactly the selected leading calls; distinguish activation / restoration by values.
        setting_false = any(getattr(overwrite, k, None) is False for k in ("send_messages", "send_messages_in_threads", "create_public_threads", "create_private_threads", "create_instant_invite"))
        if setting_false and self.fail_apply:
            self.fail_apply -= 1
            raise fake_http_exception()
        if self.fail_restore:
            self.fail_restore -= 1
            raise fake_http_exception()
        self.overwrites[target] = deepcopy(overwrite)


class FakeHTTPException(Exception):
    pass


import discord


def fake_http_exception():
    response = SimpleNamespace(status=500, reason="mock")
    return discord.HTTPException(response, "mock HTTP failure")


class Guild:
    id = 81
    def __init__(self, channels):
        self.default_role = Role(1)
        self.channels = channels
        self.roles = {1: self.default_role}
        self.members = {}
        self.me = SimpleNamespace(guild_permissions=SimpleNamespace(manage_channels=True))

    def get_channel(self, ident):
        return next((ch for ch in self.channels if ch.id == ident), None)

    def get_role(self, ident):
        return self.roles.get(ident)

    def get_member(self, ident):
        return self.members.get(ident)


class Interaction:
    def __init__(self, guild):
        self.guild = guild
        self.user = SimpleNamespace(guild_permissions=SimpleNamespace(administrator=True), __str__=lambda _: "admin")
        self.response = SimpleNamespace(defer=self._defer, is_done=lambda: False)
        self.followup = SimpleNamespace(send=self._send)

    async def _defer(self, **kwargs):
        pass

    async def _send(self, **kwargs):
        self.sent = kwargs


def setup_cog(monkeypatch):
    db = DB()
    bot = SimpleNamespace(db=db)
    cog = Emergency(bot)
    async def no_log(*args, **kwargs):
        pass
    monkeypatch.setattr("cogs.emergency.log_event", no_log)
    monkeypatch.setattr("cogs.emergency.asyncio.sleep", no_log)
    return cog, db


def test_explicit_role_and_member_overwrites_include_command_channel(monkeypatch):
    async def run():
        cog, db = setup_cog(monkeypatch)
        role, member = Role(2), Member(3)
        room = Channel(10)
        excluded = Channel(11)
        guild = Guild([room, excluded]); everyone = guild.default_role
        room.overwrites.update({everyone: Overwrite(send_messages=True), role: Overwrite(send_messages_in_threads=True, create_public_threads=None), member: Overwrite(create_private_threads=True, create_instant_invite=None)})
        excluded.overwrites.update({everyone: Overwrite(send_messages=True), role: Overwrite(send_messages=True)})
        guild.roles[2] = role; guild.members[3] = member
        result = await cog.activate(guild, [room, excluded], None, "test")
        assert "بالكامل" in result
        assert room.overwrites[everyone].send_messages is False
        assert room.overwrites[role].send_messages_in_threads is False
        assert room.overwrites[role].create_public_threads is False
        assert room.overwrites[member].create_private_threads is False
        assert room.overwrites[member].create_instant_invite is False
        assert excluded.overwrites[everyone].send_messages is False
        assert excluded.overwrites[role].send_messages is False
        # Administrator changes one field after activation; off restores only still-owned fields.
        room.overwrites[role].send_messages_in_threads = True
        await Emergency.off.callback(cog, Interaction(guild))
        assert room.overwrites[role].send_messages_in_threads is True
        assert room.overwrites[role].create_public_threads is None
        assert room.overwrites[member].create_private_threads is True
        assert excluded.overwrites[everyone].send_messages is True
        assert excluded.overwrites[role].send_messages is True
        assert await db.get(guild.id, "emergency_active") is False
    asyncio.run(run())


def test_apply_failure_keeps_snapshot_and_never_reports_full_success(monkeypatch):
    async def run():
        cog, db = setup_cog(monkeypatch)
        room = Channel(10, fail_apply=1)
        guild = Guild([room]); role = guild.default_role
        room.overwrites[role] = Overwrite(send_messages=True)
        result = await cog.activate(guild, [room], None, "test")
        assert "تفعيل جزئي" in result and "بالكامل" not in result
        assert await db.get(guild.id, "emergency_active") is True
        snap = await db.get(guild.id, "emergency_snapshot")
        assert snap["channels"]["10:role:1"]["previous"]["send_messages"] is True
        assert snap["channels"]["10:role:1"]["set"]["send_messages"] is False
    asyncio.run(run())


def test_full_restore_snapshot_is_saved_before_first_discord_write(monkeypatch):
    async def run():
        cog, db = setup_cog(monkeypatch)
        role = Role(2)
        room = Channel(10, {role: Overwrite(send_messages=True)})
        guild = Guild([room])
        guild.roles[2] = role
        original = room.set_permissions

        async def verify_snapshot_first(target, overwrite=None, reason=None, **kwargs):
            snapshot = await db.get(guild.id, "emergency_snapshot")
            assert snapshot["channels"]["10:role:2"]["previous"]["send_messages"] is True
            assert "anti_raid" in snapshot["security"] and "anti_nuke" in snapshot["security"]
            await original(target, overwrite=overwrite, reason=reason, **kwargs)

        room.set_permissions = verify_snapshot_first
        result = await cog.activate(guild, [room], None, "test")
        assert "بالكامل" in result

    asyncio.run(run())


def test_restore_failure_retains_snapshot_and_can_be_retried(monkeypatch):
    async def run():
        cog, db = setup_cog(monkeypatch)
        room = Channel(10)
        guild = Guild([room]); role = guild.default_role
        room.overwrites[role] = Overwrite(send_messages=True)
        assert "بالكامل" in await cog.activate(guild, [room], None, "test")
        room.fail_restore = 1
        await Emergency.off.callback(cog, Interaction(guild))
        assert await db.get(guild.id, "emergency_active") is True
        assert await db.get(guild.id, "emergency_snapshot") is not None
        await Emergency.off.callback(cog, Interaction(guild))
        assert await db.get(guild.id, "emergency_active") is False
        assert await db.get(guild.id, "emergency_snapshot") is None
        assert room.overwrites[role].send_messages is True
    asyncio.run(run())


def test_voice_room_invites_are_blocked_during_emergency(monkeypatch):
    async def run():
        db = DB()
        db.values[(81, "emergency_active")] = True
        cog = SimpleNamespace(bot=SimpleNamespace(db=db), dm_sent={})
        panel = object.__new__(Panel)
        panel.cog = cog
        room = SimpleNamespace(guild=SimpleNamespace(id=81), create_invite=lambda **kw: pytest.fail("invite created"))
        with pytest.raises(PanelError, match="متوقف"):
            await panel.invite(room)
        panel.data = {"owner": 2}
        panel.member = lambda _room: SimpleNamespace(id=3)
        panel.permit = lambda _room: pytest.fail("permit should not run")
        with pytest.raises(PanelError, match="متوقف"):
            await panel.dm_invite(room)
    asyncio.run(run())
