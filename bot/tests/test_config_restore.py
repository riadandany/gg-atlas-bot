import asyncio
import json
import sqlite3
from contextlib import asynccontextmanager
from types import SimpleNamespace

from cogs.config import Config


GUILD_ID = 123456789012345678


class Connection:
    def __init__(self, conn, fail_on_call=None):
        self.conn = conn
        self.calls = 0
        self.fail_on_call = fail_on_call

    async def execute(self, sql, params):
        self.calls += 1
        if self.calls == self.fail_on_call:
            raise RuntimeError("injected write failure")
        return self.conn.execute(sql, params)


class DB:
    def __init__(self, fail_on_call=None):
        self.conn = sqlite3.connect(":memory:")
        self.conn.execute("CREATE TABLE settings (guild_id INTEGER, key TEXT, value TEXT, PRIMARY KEY(guild_id,key))")
        self.conn.execute("INSERT INTO settings VALUES (?, ?, ?)", (GUILD_ID, "welcome_text", '"old"'))
        self.conn.commit()
        self._settings = {}
        self.fail_on_call = fail_on_call

    @asynccontextmanager
    async def transaction(self):
        self.conn.execute("BEGIN IMMEDIATE")
        try:
            yield Connection(self.conn, self.fail_on_call)
            self.conn.commit()
        except BaseException:
            self.conn.rollback()
            raise

    def invalidate(self, guild_id):
        self._settings.pop(guild_id, None)

    def rows(self):
        return dict(self.conn.execute("SELECT key, value FROM settings WHERE guild_id=?", (GUILD_ID,)).fetchall())


class Attachment:
    filename = "backup.json"

    def __init__(self, payload):
        self.payload = json.dumps(payload).encode()
        self.size = len(self.payload)

    async def read(self):
        return self.payload


class Interaction:
    def __init__(self):
        self.guild = SimpleNamespace(id=GUILD_ID)
        self.messages = []
        self.response = self
        self.sent = False

    def is_done(self):
        return self.sent

    async def send_message(self, content, **kwargs):
        self.messages.append(content)
        self.sent = True


async def invoke_restore(db, payload):
    cog = object.__new__(Config)
    cog.bot = SimpleNamespace(db=db)
    interaction = Interaction()
    await Config.restore.callback(cog, interaction, Attachment(payload))
    return interaction


def test_restore_flow_validates_all_settings_before_atomic_write():
    db = DB()
    interaction = asyncio.run(invoke_restore(db, {
        "_guild_id": GUILD_ID,
        "welcome_text": "new",
        "anti_spam": True,
        "unknown_option": "unsafe",
    }))

    assert db.rows() == {"welcome_text": '"old"'}
    assert any("غير صالح" in message for message in interaction.messages)


def test_restore_flow_commits_all_valid_settings_together():
    db = DB()
    interaction = asyncio.run(invoke_restore(db, {
        "_guild_id": GUILD_ID,
        "welcome_text": "new",
        "anti_spam": True,
    }))

    assert db.rows() == {"welcome_text": '"new"', "anti_spam": "true"}
    assert any("تمت استعادة **2**" in message for message in interaction.messages)


def test_restore_flow_rolls_back_all_settings_when_a_write_fails():
    db = DB(fail_on_call=2)
    interaction = asyncio.run(invoke_restore(db, {
        "_guild_id": GUILD_ID,
        "welcome_text": "new",
        "anti_spam": True,
    }))

    assert db.rows() == {"welcome_text": '"old"'}
    assert GUILD_ID not in db._settings
    assert any("تم التراجع" in message for message in interaction.messages)
