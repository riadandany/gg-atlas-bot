import express from "express";
import { expect, it, vi } from "vitest";
import { registerBotAdmin, registerBotSync } from "./_core/atlasBotSync";

it("links dashboard and bot end to end", async () => {
  const gid = "123456789012345678", channel = "223456789012345678", secret = "s".repeat(40);
  process.env.ATLAS_SYNC_SECRET = secret;
  let row: any;
  const app = express(); app.use(express.json());
  registerBotSync(app, {
    db: async (_p, init) => {
      const body = init?.body ? JSON.parse(String(init.body)) : null;
      if (init?.method === "POST") { row = { pending: {}, version: 0, applied_version: 0, ...row, ...body[0] }; return [row]; }
      if (init?.method === "PATCH") Object.assign(row, body);
      return row ? [row] : [];
    },
    guildAuth: async () => ({ guilds: [{ id: gid, can_manage: true }] }), botInGuild: async () => true, sameOrigin: () => true,
  });
  const server = app.listen(0);
  const base = `http://127.0.0.1:${(server.address() as any).port}/api/atlas`;
  const post = (path: string, body: unknown, auth = `Bearer ${secret}`) => fetch(base + path, { method: "POST", headers: { "Content-Type": "application/json", Authorization: auth }, body: JSON.stringify(body) });
  const snapshot = { guilds: [{ guild_id: gid, channels: [{ id: channel, name: "a" }], roles: [], current: {} }] };
  const bot = `/dashboard/guilds/${gid}/bot`;
  try {
    expect((await post("/bot/sync", snapshot, "Bearer wrong")).status).toBe(401);
    expect((await (await post("/bot/sync", snapshot)).json()).pending).toEqual([]);
    expect((await post(bot, { settings: { welcome_channel: "999999999999999999" } })).status).toBe(400);
    expect((await post(bot, { settings: { welcome_channel: channel } })).status).toBe(200);
    expect((await (await post("/bot/sync", snapshot)).json()).pending[0].settings.welcome_channel).toBe(channel);
    const unconfirmed = await post("/bot/sync", { ...snapshot, applied: [{ guild_id: gid, version: 1, success: false }] });
    expect((await unconfirmed.json()).pending[0].settings.welcome_channel).toBe(channel);
    expect((await (await post("/bot/sync", { ...snapshot, applied: [{ guild_id: gid, version: 1, success: true }] })).json()).pending).toEqual([]);
  } finally { server.close(); }
});

it("lists channels and roles for the pickers", async () => {
  const gid = "123456789012345678";
  const real = globalThis.fetch;
  vi.stubGlobal("fetch", (url: any, init: any) => String(url).startsWith("https://discord.com")
    ? Promise.resolve(Response.json(String(url).endsWith("emojis") ? [] : String(url).endsWith("channels") ? [{ id: "1", name: "a", type: 0, position: 0 }, { id: "2", name: "t", type: 15, position: 1 }] : [{ id: gid, name: "@everyone", position: 0 }, { id: "3", name: "mod", position: 1 }]))
    : real(url, init));
  const app = express();
  registerBotSync(app, { db: async () => [], guildAuth: async () => ({ guilds: [{ id: gid, can_manage: true }] }), botInGuild: async () => true, sameOrigin: () => true });
  const server = app.listen(0);
  try {
    const data = await (await real(`http://127.0.0.1:${(server.address() as any).port}/api/atlas/dashboard/guilds/${gid}/resources`)).json();
    expect(data).toEqual({ channels: [{ id: "1", name: "a", type: 0 }], roles: [{ id: "3", name: "mod" }], emojis: [] });
  } finally { server.close(); vi.unstubAllGlobals(); }
});

it("admin saves bot status and the bot receives it", async () => {
  process.env.ATLAS_SYNC_SECRET = "s".repeat(40);
  let row: any;
  const db = async (_p: string, init?: RequestInit) => { if (init?.method === "POST") row = JSON.parse(String(init.body))[0]; return row ? [row] : []; };
  const app = express(); app.use(express.json());
  const pass = (_q: any, _s: any, next: any) => next();
  registerBotAdmin(app, { db, auth: pass, allow: () => pass, sameOrigin: () => true });
  registerBotSync(app, { db, guildAuth: async () => null, botInGuild: async () => true, sameOrigin: () => true });
  const server = app.listen(0);
  const post = (path: string, body: unknown) => fetch(`http://127.0.0.1:${(server.address() as any).port}/api/atlas/${path}`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${"s".repeat(40)}` }, body: JSON.stringify(body) });
  try {
    expect((await post("admin/bot-profile", { config: { status: "nope" } })).status).toBe(400);
    expect((await post("admin/bot-profile", { config: { status: "idle" } })).status).toBe(200);
    expect((await (await post("bot/sync", { guilds: [] })).json()).global).toEqual({ status: "idle" });
  } finally { server.close(); }
});

it("validates and saves the global bot banner", async () => {
  const realFetch = globalThis.fetch;
  let sentBody: any;
  vi.stubGlobal("fetch", (input: any, init?: RequestInit) => {
    if (String(input).startsWith("https://discord.com/api/v10/users/@me")) {
      sentBody = JSON.parse(String(init?.body));
      return Promise.resolve(Response.json({ ok: true }));
    }
    return realFetch(input, init);
  });
  const app = express(); app.use(express.json());
  const pass = (_q: any, _s: any, next: any) => next();
  registerBotAdmin(app, { db: async () => [], auth: pass, allow: () => pass, sameOrigin: () => true });
  const server = app.listen(0);
  const post = (body: unknown) => realFetch(`http://127.0.0.1:${(server.address() as any).port}/api/atlas/admin/bot-profile`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  try {
    expect((await post({ banner: "data:image/gif;base64,Zm9v" })).status).toBe(400);
    expect(sentBody).toBeUndefined();
    const banner = `data:image/jpeg;base64,${"a".repeat(200)}`;
    expect((await post({ banner })).status).toBe(200);
    expect(sentBody.banner).toBe(banner);
  } finally { server.close(); vi.unstubAllGlobals(); }
});

it("saves ticket panels only for a bot that understands them, and keeps every send", async () => {
  const gid = "123456789012345678", channel = "223456789012345678", secret = "s".repeat(40);
  process.env.ATLAS_SYNC_SECRET = secret;
  let row: any;
  const app = express(); app.use(express.json());
  registerBotSync(app, {
    db: async (_p, init) => {
      const body = init?.body ? JSON.parse(String(init.body)) : null;
      if (init?.method === "POST") { row = { pending: {}, version: 0, applied_version: 0, ...row, ...body[0] }; return [row]; }
      if (init?.method === "PATCH") Object.assign(row, body);
      return row ? [row] : [];
    },
    guildAuth: async () => ({ guilds: [{ id: gid, can_manage: true }] }), botInGuild: async () => true, sameOrigin: () => true,
  });
  const server = app.listen(0);
  const base = `http://127.0.0.1:${(server.address() as any).port}/api/atlas`;
  const post = (path: string, body: unknown) => fetch(base + path, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${secret}` }, body: JSON.stringify(body) });
  const sync = (current: object) => post("/bot/sync", { guilds: [{ guild_id: gid, channels: [{ id: channel, name: "a" }], roles: [], current }] });
  const save = (settings: object) => post(`/dashboard/guilds/${gid}/bot`, { settings });
  const option = { id: "o1", name: "دعم" };
  const panel = { id: "p1", name: "لوحة", kind: "embed", style: "buttons", support_roles: ["323456789012345678", "423456789012345678"], category: null, closed_category: "523456789012345678", log_channel: null, options: [option] };
  try {
    await sync({});
    expect((await save({ ticket_panels: [panel] })).status).toBe(409);
    await sync({ ticket_panels: [] });
    expect((await save({ ticket_panels: [{ ...panel, options: [] }] })).status).toBe(400);
    expect((await save({ ticket_panels: [panel, panel] })).status).toBe(400);
    expect((await save({ emoji_map: { ticket: "not an emoji" } })).status).toBe(400);
    expect((await save({ ticket_panels: [panel], ticket_publish: [{ panel: "p1", channel }] })).status).toBe(200);
    expect((await save({ ticket_publish: [{ panel: "p2", channel }] })).status).toBe(200);
    expect(row.pending.ticket_publish.map((x: any) => x.panel)).toEqual(["p1", "p2"]);
    const actionIds = row.pending.ticket_publish.map((item: { action_id: string }) => item.action_id);
    expect(actionIds.every((id: string) => /^[a-zA-Z0-9_-]{16,64}$/.test(id))).toBe(true);
    expect(new Set(actionIds).size).toBe(2);
    expect((await save({ ticket_publish: [{ panel: "p1", channel, action_id: "invalid" }] })).status).toBe(400);
    expect(row.pending.ticket_panels).toHaveLength(1);
  } finally { server.close(); }
});

it("returns shift settings in one batch and tolerates an unapplied shift migration", async () => {
  const gid = "123456789012345678", secret = "s".repeat(40);
  process.env.ATLAS_SYNC_SECRET = secret;
  const config = { enabled: false, timezone: "Asia/Amman", permissions: { use_role_ids: [] } };
  let failShiftStorage = false;
  let shiftQueryCount = 0;
  const app = express(); app.use(express.json());
  registerBotSync(app, {
    db: async (path, init) => {
      if (path.startsWith("atlas_staff_shift_settings?")) {
        shiftQueryCount += 1;
        if (failShiftStorage) throw new Error("migration not applied");
        return [{ guild_id: gid, config, revision: 7, updated_at: "2026-12-30T00:00:00Z" }];
      }
      if (init?.method === "POST") {
        const body = JSON.parse(String(init.body));
        return body.map((item: any) => ({ pending: {}, version: 0, applied_version: 0, ...item }));
      }
      return [];
    },
    guildAuth: async () => null, botInGuild: async () => true, sameOrigin: () => true,
  });
  const server = app.listen(0);
  const post = (body: object) => fetch(`http://127.0.0.1:${(server.address() as any).port}/api/atlas/bot/sync`, {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${secret}` }, body: JSON.stringify(body),
  });
  try {
    const snapshot = { guilds: [{ guild_id: gid, channels: [], roles: [], current: {} }] };
    const first = await post(snapshot);
    const firstData = await first.json();
    expect(first.status).toBe(200);
    expect(firstData.shift_settings).toEqual([{ guild_id: gid, settings: config, revision: 7, updated_at: "2026-12-30T00:00:00Z" }]);
    expect(shiftQueryCount).toBe(1);

    failShiftStorage = true;
    const second = await post(snapshot);
    expect(second.status).toBe(200);
    expect((await second.json()).shift_settings).toEqual([]);
    expect(shiftQueryCount).toBe(2);
  } finally { server.close(); }
});

it("creates and returns a globally enabled shift config for a newly observed guild", async () => {
  const gid = "123456789012345678", secret = "s".repeat(40);
  process.env.ATLAS_SYNC_SECRET = secret;
  const settings = new Map<string, any>();
  const app = express(); app.use(express.json());
  registerBotSync(app, {
    db: async (path, init) => {
      if (path.startsWith("atlas_staff_shift_settings?guild_id=in.")) {
        return [...settings.values()].filter((row) => path.includes(row.guild_id));
      }
      if (path.startsWith("atlas_staff_shift_settings?on_conflict=") && init?.method === "POST") {
        for (const row of JSON.parse(String(init.body))) {
          if (!settings.has(row.guild_id)) settings.set(row.guild_id, { ...row, revision: 0, updated_at: null });
        }
        return [];
      }
      if (path.startsWith("atlas_bot_guilds?guild_id=eq.global")) return [];
      if (init?.method === "POST") return JSON.parse(String(init.body)).map((item: any) => ({ pending: {}, version: 0, applied_version: 0, ...item }));
      return [];
    },
    guildAuth: async () => null, botInGuild: async () => true, sameOrigin: () => true,
  });
  const server = app.listen(0);
  try {
    const response = await fetch(`http://127.0.0.1:${(server.address() as any).port}/api/atlas/bot/sync`, {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${secret}` },
      body: JSON.stringify({ guilds: [{ guild_id: gid, channels: [], roles: [], current: {} }] }),
    });
    const data = await response.json();
    expect(response.status).toBe(200);
    expect(settings.has(gid)).toBe(true);
    expect(data.shift_settings).toMatchObject([{ guild_id: gid, revision: 0, settings: {
      enabled: true, shift_role_id: null, log_channel_id: null, permissions: { use_role_ids: [] },
    } }]);
  } finally { server.close(); }
});

it("exposes shift mutation and recovery only to the authenticated bot and delegates state to Postgres RPCs", async () => {
  const secret = "shift-test-secret-012345678901234567890123456789";
  process.env.ATLAS_SYNC_SECRET = secret;
  const calls: string[] = [];
  const app = express(); app.use(express.json());
  registerBotSync(app, {
    db: async (path, _init) => {
      calls.push(path);
      if (path === "rpc/atlas_staff_shift_action") return { ok: true, duplicate: false, status: "active", role_owned: true, shift_id: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa" };
      if (path === "rpc/atlas_staff_shift_runtime") return { settings: { enabled: true }, sessions: [] };
      if (path === "rpc/atlas_staff_shift_role_released") return true;
      return [];
    },
    guildAuth: async () => null, botInGuild: async () => true, sameOrigin: () => true,
  });
  const server = app.listen(0);
  const base = `http://127.0.0.1:${(server.address() as any).port}/api/atlas/bot/shifts`;
  const post = (path: string, body: object, auth = `Bearer ${secret}`) => fetch(`${base}/${path}`, {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: auth }, body: JSON.stringify(body),
  });
  const ids = { guild_id: "123456789012345678", user_id: "223456789012345678", actor_id: "223456789012345678" };
  try {
    expect((await post("action", { ...ids, action: "start", event_key: "idempotent-event-001" }, "Bearer bad")).status).toBe(401);
    expect((await post("action", { ...ids, action: "start", event_key: "idempotent-event-001" })).status).toBe(200);
    expect(calls[0]).toBe("rpc/atlas_staff_shift_action");
    expect((await post("action", { ...ids, action: "unknown", event_key: "idempotent-event-002" })).status).toBe(400);
    expect(await (await post("runtime", { guild_id: ids.guild_id })).json()).toEqual({ settings: { enabled: true }, sessions: [] });
    expect(await (await post("role-released", { guild_id: ids.guild_id, shift_id: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa" })).json()).toEqual({ ok: true, released: true });
    expect(calls).toContain("rpc/atlas_staff_shift_runtime");
    expect(calls).toContain("rpc/atlas_staff_shift_role_released");
  } finally { server.close(); }
});
