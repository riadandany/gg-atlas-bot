import asyncio
from datetime import datetime
from types import SimpleNamespace

import discord

from cogs.schedule import Schedule
from database import Database
from streak_rules import STREAK_TZ


def test_due_one_time_schedule_is_claimed_before_send_and_not_repeated(tmp_path, monkeypatch):
    class Channel:
        def __init__(self):
            self.sent = []

        async def send(self, content, **_kwargs):
            self.sent.append(content)

    async def scenario():
        db = Database(tmp_path / "schedule.sqlite3")
        await db.connect()
        try:
            await db.execute(
                "INSERT INTO scheduled_messages(guild_id,channel_id,message,hour,minute,repeat,weekday,next_run) "
                "VALUES(1,2,'hello',12,0,'once',0,?)",
                (datetime.now(STREAK_TZ).timestamp() - 5,),
            )
            channel = Channel()
            monkeypatch.setattr("cogs.schedule.discord.TextChannel", Channel)
            guild = SimpleNamespace(get_channel=lambda _channel_id: channel)
            cog = object.__new__(Schedule)
            cog.bot = SimpleNamespace(db=db, get_guild=lambda _guild_id: guild)
            row = await db.fetchone(
                "SELECT id,guild_id,channel_id,message,hour,minute,repeat,weekday FROM scheduled_messages LIMIT 1"
            )
            now = datetime.now(STREAK_TZ)

            # Simulate overlapping/replayed delivery of the same fetched due row.
            await asyncio.gather(cog._send(row, now), cog._send(row, now))
            await cog._send(row, now)

            assert channel.sent == ["hello"]
            assert await db.fetchone("SELECT id FROM scheduled_messages LIMIT 1") is None
        finally:
            await db.close()

    asyncio.run(scenario())


def test_site_giveaway_recovers_existing_marked_message_after_receipt_failure(monkeypatch):
    import cogs.site_sync as site_sync_module
    from cogs.site_sync import SiteSync

    class DB:
        def __init__(self):
            self.values = {}
            self.inserts = 0
            self.fail_insert_once = True

        async def get(self, guild_id, key):
            return self.values.get((guild_id, key))

        async def set(self, guild_id, key, value):
            self.values[(guild_id, key)] = value

        async def execute(self, _sql, _params):
            self.inserts += 1
            if self.fail_insert_once:
                self.fail_insert_once = False
                raise RuntimeError("simulated local receipt failure")
            return 1

    class Message:
        def __init__(self, ident, embed):
            self.id = ident
            self.embeds = [embed]

    class Channel:
        id = 223456789012345678

        def __init__(self):
            self.messages = []
            self.sent = 0

        async def send(self, *, embed, **_kwargs):
            self.sent += 1
            message = Message(987654321098765432, embed)
            self.messages.append(message)
            return message

        async def history(self, *, limit):
            assert limit == 100
            for message in self.messages:
                yield message

    async def scenario():
        db = DB()
        channel = Channel()
        monkeypatch.setattr(site_sync_module.discord, "TextChannel", Channel)
        cog = object.__new__(SiteSync)
        cog.bot = SimpleNamespace(db=db, user=SimpleNamespace(id=111))
        cog._giveaway_lock = asyncio.Lock()
        guild = SimpleNamespace(id=123, get_channel=lambda _channel_id: channel)
        payload = {
            "action_id": "stable-action-42",
            "channel": str(channel.id),
            "prize": "جائزة",
            "minutes": 15,
            "winners": 1,
        }

        try:
            await cog.start_giveaway(guild, payload)
        except RuntimeError as exc:
            assert "receipt failure" in str(exc)
        else:
            raise AssertionError("the simulated DB failure should be visible to the retrying sync")

        await cog.start_giveaway(guild, payload)
        assert channel.sent == 1
        assert db.inserts == 2
        assert db.values[(guild.id, "site_giveaway_action_ids")] == ["stable-action-42"]
        assert channel.messages[0].embeds[0].footer.text == "atlas-site-giveaway:stable-action-42"

    asyncio.run(scenario())
