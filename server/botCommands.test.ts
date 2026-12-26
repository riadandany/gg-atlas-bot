import express from "express";
import { expect, it } from "vitest";
import { registerBotSync } from "./_core/atlasBotSync";

it("passes the command list to the dashboard and saves disabled commands", async () => {
  const gid = "123456789012345678", secret = "s".repeat(40);
  process.env.ATLAS_SYNC_SECRET = secret;
  const rows: Record<string, any> = {};
  const app = express(); app.use(express.json());
  registerBotSync(app, {
    db: async (path, init) => {
      const body = init?.body ? JSON.parse(String(init.body)) : null;
      if (init?.method === "POST") return body.map((r: any) => (rows[r.guild_id] = { current: {}, pending: {}, channels: [], version: 0, applied_version: 0, ...rows[r.guild_id], ...r }));
      const id = path.match(/guild_id=eq\.(\w+)/)?.[1] || "";
      if (init?.method === "PATCH") Object.assign(rows[id], body);
      return rows[id] ? [rows[id]] : [];
    },
    guildAuth: async () => ({ guilds: [{ id: gid, can_manage: true }] }), botInGuild: async () => true, sameOrigin: () => true,
  });
  const server = app.listen(0);
  const base = `http://127.0.0.1:${(server.address() as any).port}/api/atlas`;
  const post = (path: string, body: unknown) => fetch(base + path, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${secret}` }, body: JSON.stringify(body) });
  try {
    const commands = [{ name: "ban", desc: "x", group: "moderation" }];
    await post("/bot/sync", { commands, guilds: [{ guild_id: gid, channels: [], roles: [], current: {} }] });
    expect((await (await fetch(`${base}/dashboard/guilds/${gid}/bot`)).json()).commands).toEqual(commands);
    expect((await post(`/dashboard/guilds/${gid}/bot`, { settings: { disabled_commands: ["ban"] } })).status).toBe(200);
    expect((await (await post("/bot/sync", { guilds: [{ guild_id: gid }] })).json()).pending[0].settings.disabled_commands).toEqual(["ban"]);
  } finally { server.close(); }
});
