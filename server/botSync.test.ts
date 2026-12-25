import express from "express";
import { expect, it } from "vitest";
import { registerBotSync } from "./_core/atlasBotSync";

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
    expect((await (await post("/bot/sync", { ...snapshot, applied: [{ guild_id: gid, version: 1 }] })).json()).pending).toEqual([]);
  } finally { server.close(); }
});
