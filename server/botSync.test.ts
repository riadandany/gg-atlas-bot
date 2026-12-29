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
    expect(row.pending.ticket_panels).toHaveLength(1);
  } finally { server.close(); }
});
