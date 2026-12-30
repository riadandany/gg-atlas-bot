from __future__ import annotations

import asyncio
import copy
import json
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, AsyncIterator

import aiosqlite


DEFAULTS: dict[str, Any] = {
    "log_channel": None,
    "welcome_channel": None,
    "welcome_text": "أهلاً {user} نورت **{server}**! أنت العضو رقم **{count}** 🎉",
    "welcome_image": True,
    "goodbye_channel": None,
    "goodbye_text": "غادر {user} السيرفر. نتمنى له التوفيق.",
    "autorole_id": None,
    "suggest_channel": None,
    "complaint_channel": None,
    "ticket_category": None,
    "ticket_support_role": None,
    "ticket_log_channel": None,
    "anti_link": False,
    "allowed_domains": [],
    "anti_spam": False,
    "spam_threshold": 6,
    "spam_window": 7,
    "spam_timeout_seconds": 60,
    "anti_raid": False,
    "raid_threshold": 8,
    "raid_window": 15,
    "raid_mode": "notify",
    "new_account_days": 3,
    "anti_nuke": False,
    "nuke_threshold": 3,
    "nuke_window": 20,
    "nuke_mode": "timeout",
    "nuke_timeout_minutes": 60,
    "level_up_channel": None,
    "verification_enabled": False,
    "verified_role_id": None,
    "verification_panel_channel": None,
    "application_review_channel": None,
    "starboard_channel": None,
    "starboard_threshold": 3,
    "ai_channel_id": None,
    "streak_channel": None,
    "prison_role": None,
    "prison_channel": None,
    "prison_appeal_channel": None,
    "warn_jail_threshold": 3,
    "warn_jail_minutes": 60,
    "member_counter_channel": None,
    "birthday_channel": None,
    "birthday_role": None,
    "season_enabled": False,
    "season_channel": None,
    "season_prize": 5000,
    "season_last_month": None,
    "emergency_active": False,
    "waiting_room_enabled": True,
    # Local cache only; Supabase/Postgres remains the authoritative shift-config store.
    "staff_shift_config": None,
}

SCHEMA = """
CREATE TABLE IF NOT EXISTS settings (
    guild_id INTEGER NOT NULL,
    key TEXT NOT NULL,
    value TEXT NOT NULL,
    PRIMARY KEY (guild_id, key)
);
CREATE TABLE IF NOT EXISTS warnings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    moderator_id INTEGER NOT NULL,
    reason TEXT NOT NULL,
    created REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS economy (
    guild_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    balance INTEGER NOT NULL DEFAULT 0,
    bank INTEGER NOT NULL DEFAULT 0,
    last_daily REAL NOT NULL DEFAULT 0,
    last_work REAL NOT NULL DEFAULT 0,
    PRIMARY KEY (guild_id, user_id)
);
CREATE TABLE IF NOT EXISTS xp (
    guild_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    xp INTEGER NOT NULL DEFAULT 0,
    level INTEGER NOT NULL DEFAULT 0,
    last_message REAL NOT NULL DEFAULT 0,
    PRIMARY KEY (guild_id, user_id)
);
CREATE TABLE IF NOT EXISTS tickets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id INTEGER NOT NULL,
    channel_id INTEGER NOT NULL UNIQUE,
    user_id INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'open',
    claimed_by INTEGER,
    priority TEXT NOT NULL DEFAULT 'عادية',
    created REAL NOT NULL,
    closed REAL,
    transcript_saved INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_tickets_user_status ON tickets(guild_id,user_id,status);
CREATE TABLE IF NOT EXISTS giveaways (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id INTEGER NOT NULL,
    channel_id INTEGER NOT NULL,
    message_id INTEGER NOT NULL UNIQUE,
    host_id INTEGER NOT NULL,
    prize TEXT NOT NULL,
    ends REAL NOT NULL,
    winners INTEGER NOT NULL DEFAULT 1,
    status TEXT NOT NULL DEFAULT 'active'
);
CREATE TABLE IF NOT EXISTS giveaway_entries (
    giveaway_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    PRIMARY KEY (giveaway_id, user_id),
    FOREIGN KEY (giveaway_id) REFERENCES giveaways(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS suggestions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    kind TEXT NOT NULL DEFAULT 'suggestion',
    message_id INTEGER NOT NULL DEFAULT 0,
    content TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    created REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS cases (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    moderator_id INTEGER NOT NULL,
    action TEXT NOT NULL,
    reason TEXT NOT NULL,
    created REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS verification_snapshots (
    guild_id INTEGER NOT NULL,
    channel_id INTEGER NOT NULL,
    subject_type TEXT NOT NULL,
    subject_id INTEGER NOT NULL,
    had_overwrite INTEGER NOT NULL DEFAULT 0,
    allow_bits INTEGER NOT NULL DEFAULT 0,
    deny_bits INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY(guild_id, channel_id, subject_type, subject_id)
);
CREATE TABLE IF NOT EXISTS applications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    form_type TEXT NOT NULL,
    answers_json TEXT NOT NULL,
    review_channel_id INTEGER,
    review_message_id INTEGER,
    status TEXT NOT NULL DEFAULT 'pending',
    reviewer_id INTEGER,
    created REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS ratings (
    guild_id INTEGER,
    channel_id INTEGER PRIMARY KEY,
    staff_id INTEGER,
    stars INTEGER
);
CREATE TABLE IF NOT EXISTS reminders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id INTEGER NOT NULL,
    channel_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    text TEXT NOT NULL,
    due REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS afk (
    guild_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    reason TEXT NOT NULL,
    since REAL NOT NULL,
    PRIMARY KEY (guild_id, user_id)
);
CREATE TABLE IF NOT EXISTS starboard_posts (
    original_message_id INTEGER PRIMARY KEY,
    guild_id INTEGER NOT NULL,
    channel_id INTEGER NOT NULL,
    starboard_message_id INTEGER NOT NULL,
    stars INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS streaks (
    guild_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    current INTEGER NOT NULL DEFAULT 0,
    best INTEGER NOT NULL DEFAULT 0,
    last_day TEXT,
    shields INTEGER NOT NULL DEFAULT 0,
    lost INTEGER NOT NULL DEFAULT 0,
    lost_day TEXT,
    PRIMARY KEY (guild_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_streaks_rank ON streaks(guild_id, current DESC);
CREATE TABLE IF NOT EXISTS prison_rules (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id INTEGER NOT NULL,
    phrase TEXT NOT NULL,
    minutes INTEGER NOT NULL DEFAULT 0,
    created REAL NOT NULL,
    UNIQUE (guild_id, phrase)
);
CREATE TABLE IF NOT EXISTS prisoners (
    guild_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    roles_json TEXT NOT NULL,
    reason TEXT NOT NULL,
    jailed_at REAL NOT NULL,
    release_at REAL,
    PRIMARY KEY (guild_id, user_id)
);
CREATE TABLE IF NOT EXISTS autoreact (
    guild_id INTEGER NOT NULL,
    channel_id INTEGER NOT NULL,
    emoji TEXT NOT NULL,
    PRIMARY KEY (guild_id, channel_id, emoji)
);
CREATE TABLE IF NOT EXISTS scheduled_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id INTEGER NOT NULL,
    channel_id INTEGER NOT NULL,
    message TEXT NOT NULL,
    hour INTEGER NOT NULL,
    minute INTEGER NOT NULL,
    repeat TEXT NOT NULL DEFAULT 'once',
    weekday INTEGER NOT NULL DEFAULT 0,
    next_run REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_scheduled_due ON scheduled_messages(next_run);
CREATE TABLE IF NOT EXISTS appointments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id INTEGER NOT NULL,
    channel_id INTEGER NOT NULL,
    creator_id INTEGER NOT NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    starts_at REAL NOT NULL,
    ends_at REAL NOT NULL,
    timezone TEXT NOT NULL,
    reminder_at REAL NOT NULL,
    reminder_sent INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled','cancelled','completed')),
    created_at REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_appointments_due ON appointments(status, reminder_sent, reminder_at);
CREATE INDEX IF NOT EXISTS idx_appointments_creator_window ON appointments(guild_id, creator_id, status, starts_at, ends_at);
CREATE TABLE IF NOT EXISTS birthdays (
    guild_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    day INTEGER NOT NULL,
    month INTEGER NOT NULL,
    PRIMARY KEY (guild_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_birthdays_date ON birthdays(month, day);
CREATE INDEX IF NOT EXISTS idx_xp_rank ON xp(guild_id, xp DESC);
CREATE INDEX IF NOT EXISTS idx_economy_rank ON economy(guild_id, balance DESC);
CREATE INDEX IF NOT EXISTS idx_warnings_user ON warnings(guild_id, user_id);
CREATE INDEX IF NOT EXISTS idx_cases_user ON cases(guild_id, user_id);
CREATE INDEX IF NOT EXISTS idx_giveaways_due ON giveaways(status, ends);
CREATE INDEX IF NOT EXISTS idx_applications_review ON applications(review_message_id);
CREATE INDEX IF NOT EXISTS idx_suggestions_msg ON suggestions(message_id);
CREATE INDEX IF NOT EXISTS idx_reminders_due ON reminders(due);
CREATE INDEX IF NOT EXISTS idx_appointments_guild_window ON appointments(guild_id, status, starts_at);
"""


def _decode(raw: str) -> Any:
    try:
        return json.loads(raw)
    except (TypeError, json.JSONDecodeError):
        return raw


class Database:
    """Async SQLite layer: one connection, serialized writes and an in-memory settings cache.

    Settings are cached per guild as raw JSON text. A read is a dictionary lookup instead of a
    round trip to SQLite, and every write goes through set(), which keeps the cache in sync.
    Do not call get()/settings() while inside a transaction() block: the lock is not re-entrant.
    """

    def __init__(self, path: str | Path):
        self.path = Path(path)
        self.conn: aiosqlite.Connection | None = None
        self.lock = asyncio.Lock()
        self._settings: dict[int, dict[str, str]] = {}
        self._known_users: set[tuple[str, int, int]] = set()

    async def connect(self) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.conn = await aiosqlite.connect(self.path)
        self.conn.row_factory = aiosqlite.Row
        for pragma in (
            "PRAGMA journal_mode=WAL",
            "PRAGMA synchronous=NORMAL",
            "PRAGMA foreign_keys=ON",
            "PRAGMA busy_timeout=5000",
            "PRAGMA temp_store=MEMORY",
            "PRAGMA cache_size=-20000",
        ):
            await self.conn.execute(pragma)
        await self.conn.executescript(SCHEMA)
        # Migrate older databases without destroying existing user data.
        await self._ensure_column("economy", "last_work", "REAL NOT NULL DEFAULT 0")
        await self._ensure_column("tickets", "claimed_by", "INTEGER")
        await self._ensure_column("tickets", "closed", "REAL")
        await self._ensure_column("tickets", "priority", "TEXT NOT NULL DEFAULT 'عادية'")
        await self._ensure_column("tickets", "transcript_saved", "INTEGER NOT NULL DEFAULT 0")
        await self._ensure_column("tickets", "panel_id", "TEXT")
        await self._ensure_column("tickets", "option_id", "TEXT")
        # Keep only the newest open ticket per member, then enforce it with a partial unique index.
        await self.conn.execute(
            "UPDATE tickets SET status='closed', closed=COALESCE(closed, created) "
            "WHERE status='open' AND id NOT IN ("
            "SELECT MAX(id) FROM tickets WHERE status='open' GROUP BY guild_id, user_id)"
        )
        await self.conn.execute(
            "CREATE UNIQUE INDEX IF NOT EXISTS idx_tickets_one_open_per_user "
            "ON tickets(guild_id,user_id) WHERE status='open'"
        )
        await self._ensure_column("suggestions", "kind", "TEXT NOT NULL DEFAULT 'suggestion'")
        await self._ensure_column("suggestions", "message_id", "INTEGER NOT NULL DEFAULT 0")
        await self.conn.commit()

    async def _ensure_column(self, table: str, column: str, definition: str) -> None:
        assert self.conn is not None
        cur = await self.conn.execute(f"PRAGMA table_info({table})")
        present = {row["name"] for row in await cur.fetchall()}
        if column not in present:
            await self.conn.execute(f"ALTER TABLE {table} ADD COLUMN {column} {definition}")

    async def close(self) -> None:
        if self.conn is not None:
            await self.conn.close()
            self.conn = None
        self._settings.clear()

    @asynccontextmanager
    async def transaction(self) -> AsyncIterator[aiosqlite.Connection]:
        if self.conn is None:
            raise RuntimeError("Database is not connected")
        async with self.lock:
            await self.conn.execute("BEGIN IMMEDIATE")
            try:
                yield self.conn
                await self.conn.commit()
            except BaseException:
                # BaseException on purpose: a cancelled task must still roll back, or the
                # connection stays inside an open transaction and every later write fails.
                await self.conn.rollback()
                raise

    async def execute(self, sql: str, params: tuple[Any, ...] = ()) -> int:
        async with self.transaction() as conn:
            cur = await conn.execute(sql, params)
            return cur.rowcount

    async def fetchone(self, sql: str, params: tuple[Any, ...] = ()) -> aiosqlite.Row | None:
        if self.conn is None:
            raise RuntimeError("Database is not connected")
        async with self.lock:
            cur = await self.conn.execute(sql, params)
            return await cur.fetchone()

    async def fetchall(self, sql: str, params: tuple[Any, ...] = ()) -> list[aiosqlite.Row]:
        if self.conn is None:
            raise RuntimeError("Database is not connected")
        async with self.lock:
            cur = await self.conn.execute(sql, params)
            return await cur.fetchall()

    async def _guild_cache(self, guild_id: int) -> dict[str, str]:
        cache = self._settings.get(guild_id)
        if cache is not None:
            return cache
        if self.conn is None:
            raise RuntimeError("Database is not connected")
        async with self.lock:
            cache = self._settings.get(guild_id)
            if cache is None:
                cur = await self.conn.execute("SELECT key,value FROM settings WHERE guild_id=?", (guild_id,))
                rows = await cur.fetchall()
                cache = {row["key"]: row["value"] for row in rows}
                self._settings[guild_id] = cache
        return cache

    async def get(self, guild_id: int, key: str) -> Any:
        cache = await self._guild_cache(guild_id)
        if key not in cache:
            return copy.deepcopy(DEFAULTS.get(key))
        return _decode(cache[key])

    async def set(self, guild_id: int, key: str, value: Any) -> None:
        raw = json.dumps(value, ensure_ascii=False)
        try:
            async with self.transaction() as conn:
                await conn.execute(
                    "INSERT INTO settings(guild_id,key,value) VALUES(?,?,?) "
                    "ON CONFLICT(guild_id,key) DO UPDATE SET value=excluded.value",
                    (guild_id, key, raw),
                )
                cache = self._settings.get(guild_id)
                if cache is not None:
                    cache[key] = raw
        except BaseException:
            # Drop the cache for this guild so it is reloaded from the database next time.
            self._settings.pop(guild_id, None)
            raise

    async def settings(self, guild_id: int) -> dict[str, Any]:
        cache = await self._guild_cache(guild_id)
        data = copy.deepcopy(DEFAULTS)
        for key, raw in cache.items():
            data[key] = _decode(raw)
        return data

    def invalidate(self, guild_id: int | None = None) -> None:
        if guild_id is None:
            self._settings.clear()
        else:
            self._settings.pop(guild_id, None)

    async def ensure_user(self, table: str, guild_id: int, user_id: int) -> None:
        if table not in {"economy", "xp"}:
            raise ValueError("Unsupported user table")
        marker = (table, guild_id, user_id)
        if marker in self._known_users:
            return
        await self.execute(
            f"INSERT OR IGNORE INTO {table}(guild_id,user_id) VALUES(?,?)",
            (guild_id, user_id),
        )
        self._known_users.add(marker)
