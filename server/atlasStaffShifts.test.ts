import express from "express";
import { expect, it } from "vitest";
import { DEFAULT_STAFF_SHIFT_SETTINGS } from "../shared/staffShiftSettings.js";
import { registerAtlasStaffShifts } from "./_core/atlasStaffShifts.js";

const guildId = "123456789012345678";
const actorId = "223456789012345678";
const shiftRoleId = "323456789012345678";
const useRoleId = "423456789012345678";
const logChannelId = "523456789012345678";
const snapshot = {
  roles: [{ id: shiftRoleId }, { id: useRoleId }],
  channels: [{ id: logChannelId, type: 0 }],
};
const enabledSettings = {
  ...DEFAULT_STAFF_SHIFT_SETTINGS,
  enabled: true,
  shift_role_id: shiftRoleId,
  log_channel_id: logChannelId,
  max_shift_minutes: 480,
  max_afk_minutes: 30,
  permissions: { ...DEFAULT_STAFF_SHIFT_SETTINGS.permissions, use_role_ids: [useRoleId] },
};

function createApp(db: (path: string, init?: RequestInit) => Promise<any>, opts: { canManage?: boolean; sameOrigin?: boolean } = {}) {
  const app = express();
  app.use(express.json());
  registerAtlasStaffShifts(app, {
    db,
    guildAuth: async () => ({ discordId: actorId, guilds: [{ id: guildId, can_manage: opts.canManage ?? true }] }),
    botInGuild: async () => true,
    sameOrigin: () => opts.sameOrigin ?? true,
  });
  return app;
}

it("returns globally enabled defaults when no per-guild shift config exists", async () => {
  const app = createApp(async (path) => path.startsWith("atlas_bot_guilds?") ? [snapshot] : []);
  const server = app.listen(0);
  try {
    const response = await fetch(`http://127.0.0.1:${(server.address() as any).port}/api/atlas/dashboard/guilds/${guildId}/shifts/settings`);
    const data = await response.json();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(data).toMatchObject({ guild_id: guildId, revision: 0, settings: {
      enabled: true, timezone: "UTC", shift_role_id: null, log_channel_id: null,
      permissions: { use_role_ids: [] },
    } });
  } finally { server.close(); }
});

it("serves bounded staff dashboard data through the privileged RPC only for guild managers", async () => {
  let rpcArgs: any;
  const app = createApp(async (path, init) => {
    if (path.startsWith("atlas_bot_guilds?")) return [snapshot];
    if (path.startsWith("atlas_staff_shift_settings?")) return [{ config: enabledSettings }];
    if (path === "rpc/atlas_staff_shift_dashboard") {
      rpcArgs = JSON.parse(String(init?.body));
      return { total_members: 1, members: [{ user_id: actorId, status: "on_shift" }], logs: [] };
    }
    return [];
  });
  const server = app.listen(0);
  try {
    const response = await fetch(`http://127.0.0.1:${(server.address() as any).port}/api/atlas/dashboard/guilds/${guildId}/shifts/dashboard?q=${actorId}&limit=20&offset=0`);
    const data = await response.json();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(data).toMatchObject({ enabled: true, total_members: 1, members: [{ user_id: actorId }] });
    expect(rpcArgs).toMatchObject({ p_guild_id: guildId, p_search: actorId, p_limit: 20, p_offset: 0, p_timezone: "UTC" });
  } finally { server.close(); }
});

it("rejects excessive dashboard query bounds and does not expose data to non-managers", async () => {
  let rpcCalls = 0;
  const db = async (path: string) => {
    if (path.startsWith("atlas_bot_guilds?")) return [snapshot];
    if (path.startsWith("atlas_staff_shift_settings?")) return [{ config: enabledSettings }];
    if (path === "rpc/atlas_staff_shift_dashboard") rpcCalls += 1;
    return [];
  };
  const app = createApp(db);
  const server = app.listen(0);
  try {
    const response = await fetch(`http://127.0.0.1:${(server.address() as any).port}/api/atlas/dashboard/guilds/${guildId}/shifts/dashboard?limit=500`);
    expect(response.status).toBe(400);
    expect((await response.json()).code).toBe("invalid_dashboard_query");
    expect(rpcCalls).toBe(0);
  } finally { server.close(); }

  const blocked = createApp(db, { canManage: false });
  const blockedServer = blocked.listen(0);
  try {
    const response = await fetch(`http://127.0.0.1:${(blockedServer.address() as any).port}/api/atlas/dashboard/guilds/${guildId}/shifts/dashboard`);
    expect(response.status).toBe(403);
    expect(rpcCalls).toBe(0);
  } finally { blockedServer.close(); }
});

it("validates guild roles/channels and writes a revisioned, auditable config", async () => {
  let rpcBody: any;
  const app = createApp(async (path, init) => {
    if (path.startsWith("atlas_bot_guilds?")) return [snapshot];
    if (path === "rpc/atlas_save_staff_shift_settings") {
      rpcBody = JSON.parse(String(init?.body));
      return { guild_id: guildId, config: rpcBody.p_config, revision: 1, updated_at: "2026-12-30T00:00:00Z" };
    }
    return [];
  });
  const server = app.listen(0);
  try {
    const response = await fetch(`http://127.0.0.1:${(server.address() as any).port}/api/atlas/dashboard/guilds/${guildId}/shifts/settings`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", "Idempotency-Key": "shift-config-save-0001" },
      body: JSON.stringify({ expected_revision: 0, settings: enabledSettings }),
    });
    const data = await response.json();
    expect(response.status).toBe(200);
    expect(data).toMatchObject({ guild_id: guildId, revision: 1, settings: enabledSettings });
    expect(rpcBody).toMatchObject({
      p_guild_id: guildId,
      p_actor_discord_id: actorId,
      p_expected_revision: 0,
      p_config: enabledSettings,
    });
    expect(rpcBody.p_event_key).toBe("shift-config-save-0001");
  } finally { server.close(); }
});

it("accepts the global-use setup without per-guild role or log-channel configuration", async () => {
  let savedConfig: any;
  const app = createApp(async (path, init) => {
    if (path.startsWith("atlas_bot_guilds?")) return [snapshot];
    if (path === "rpc/atlas_save_staff_shift_settings") {
      const body = JSON.parse(String(init?.body));
      savedConfig = body.p_config;
      return { guild_id: guildId, config: body.p_config, revision: 1, updated_at: "2026-12-31T00:00:00Z" };
    }
    return [];
  });
  const server = app.listen(0);
  try {
    const response = await fetch(`http://127.0.0.1:${(server.address() as any).port}/api/atlas/dashboard/guilds/${guildId}/shifts/settings`, {
      method: "PUT", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ expected_revision: 0, settings: DEFAULT_STAFF_SHIFT_SETTINGS }),
    });
    expect(response.status).toBe(200);
    expect(savedConfig).toMatchObject({ enabled: true, shift_role_id: null, log_channel_id: null, permissions: { use_role_ids: [] } });
  } finally { server.close(); }
});

it("rejects roles not present in the guild snapshot and non-manager users", async () => {
  let writes = 0;
  const db = async (path: string) => {
    if (path.startsWith("atlas_bot_guilds?")) return [snapshot];
    if (path === "rpc/atlas_save_staff_shift_settings") writes += 1;
    return [];
  };
  const app = createApp(db);
  const server = app.listen(0);
  try {
    const invalid = { ...enabledSettings, permissions: { ...enabledSettings.permissions, use_role_ids: ["623456789012345678"] } };
    const response = await fetch(`http://127.0.0.1:${(server.address() as any).port}/api/atlas/dashboard/guilds/${guildId}/shifts/settings`, {
      method: "PUT", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ expected_revision: 0, settings: invalid }),
    });
    expect(response.status).toBe(400);
    expect(writes).toBe(0);
  } finally { server.close(); }

  const blockedApp = createApp(db, { canManage: false });
  const blockedServer = blockedApp.listen(0);
  try {
    const response = await fetch(`http://127.0.0.1:${(blockedServer.address() as any).port}/api/atlas/dashboard/guilds/${guildId}/shifts/settings`);
    expect(response.status).toBe(403);
  } finally { blockedServer.close(); }
});

it("rejects cross-origin writes and reports optimistic revision conflicts", async () => {
  const blocked = createApp(async () => [snapshot], { sameOrigin: false });
  const blockedServer = blocked.listen(0);
  try {
    const response = await fetch(`http://127.0.0.1:${(blockedServer.address() as any).port}/api/atlas/dashboard/guilds/${guildId}/shifts/settings`, {
      method: "PUT", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ expected_revision: 0, settings: enabledSettings }),
    });
    expect(response.status).toBe(403);
  } finally { blockedServer.close(); }

  const conflict = createApp(async (path) => {
    if (path.startsWith("atlas_bot_guilds?")) return [snapshot];
    if (path === "rpc/atlas_save_staff_shift_settings") throw Object.assign(new Error("revision"), { code: "40001" });
    return [];
  });
  const conflictServer = conflict.listen(0);
  try {
    const response = await fetch(`http://127.0.0.1:${(conflictServer.address() as any).port}/api/atlas/dashboard/guilds/${guildId}/shifts/settings`, {
      method: "PUT", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ expected_revision: 4, settings: enabledSettings }),
    });
    expect(response.status).toBe(409);
    expect((await response.json()).code).toBe("revision_conflict");
  } finally { conflictServer.close(); }
});
