import express from "express";
import { createHmac } from "node:crypto";
import { request as httpRequest, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { registerAtlasApi } from "./atlasApi";

type Reply = { status: number; body: any; cookie?: string };
let listener: Server;
let origin = "";

function requestJson(path: string, method = "GET", body?: unknown, headers: Record<string, string> = {}): Promise<Reply> {
  const url = new URL(path, origin);
  return new Promise((resolve, reject) => {
    const req = httpRequest({
      hostname: url.hostname,
      port: Number(url.port),
      path: url.pathname + url.search,
      method,
      headers: { "content-type": "application/json", origin, ...headers },
    }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (chunk: Buffer) => chunks.push(chunk));
      res.on("end", () => resolve({
        status: res.statusCode || 0,
        body: Buffer.concat(chunks).length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {},
        cookie: Array.isArray(res.headers["set-cookie"]) ? res.headers["set-cookie"][0] : undefined,
      }));
    });
    req.on("error", reject);
    if (body !== undefined) req.write(JSON.stringify(body));
    req.end();
  });
}

function postLogin(): Promise<Reply> {
  return requestJson("/api/atlas/admin/login", "POST", { username: "owner", password: "test-password-only" });
}

beforeEach(async () => {
  vi.stubEnv("SUPABASE_URL", "https://atlas-test.supabase.co");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test-service-role-key-never-used-outside-this-test");
  vi.stubEnv("ADMIN_BOOTSTRAP_USERNAME", "owner");
  vi.stubEnv("ADMIN_BOOTSTRAP_PASSWORD", "test-bootstrap-password");
  const app = express();
  app.use(express.json({ limit: "1mb" }));
  registerAtlasApi(app);
  listener = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => listener.once("listening", resolve));
  origin = `http://127.0.0.1:${(listener.address() as AddressInfo).port}`;
});

afterEach(async () => {
  await new Promise<void>((resolve, reject) => listener.close((error) => error ? reject(error) : resolve()));
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("ATLAS admin login diagnostics", () => {
  it("identifies a missing service_role table grant and never leaks the key", async () => {
    const upstream = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ code: "42501", message: "permission denied for table admin_users" }), { status: 403 }));
    vi.stubGlobal("fetch", upstream);
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});

    const response = await postLogin();

    expect(response.status).toBe(503);
    expect(response.body).toMatchObject({ code: "database_permissions" });
    expect(response.body.error).toContain("atlas_api_grants_fix.sql");
    expect(upstream).toHaveBeenCalledTimes(1);
    expect(upstream.mock.calls[0][1]?.method).toBeUndefined();
    expect(JSON.stringify([response.body, logged.mock.calls])).not.toContain("test-service-role-key");
  });

  it("distinguishes a missing PostgREST table from an incorrect password", async () => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ code: "PGRST205", message: "table not found" }), { status: 404 })));

    const response = await postLogin();

    expect(response.status).toBe(503);
    expect(response.body).toMatchObject({ code: "database_schema_missing" });
    expect(response.body.error).toContain("supabase_schema.sql");
  });

  it("restricts page grants to their route and reserves account permission changes for the owner", async () => {
    const admins: any[] = [];
    const upstream = vi.fn<typeof fetch>().mockImplementation(async (input, init) => {
      const url = new URL(String(input));
      const method = init?.method || "GET";
      if (url.pathname.endsWith("/admin_users")) {
        if (method === "POST") {
          const body = JSON.parse(String(init?.body));
          const row = { id: body.role === "owner" ? "owner-id" : "staff-id", ...body, is_active: true, last_login_at: null };
          admins.push(row);
          return new Response(JSON.stringify([row]), { status: 201 });
        }
        const id = url.searchParams.get("id")?.replace(/^eq\./, "");
        if (method === "PATCH") {
          const row = admins.find((item) => item.id === id);
          if (row) Object.assign(row, JSON.parse(String(init?.body || "{}")));
          return new Response(JSON.stringify(row ? [row] : []), { status: 200 });
        }
        const rows = url.searchParams.has("id") ? admins.filter((item) => item.id === id) : admins;
        return new Response(JSON.stringify(rows), { status: 200 });
      }
      if (url.pathname.endsWith("/audit_logs")) return new Response(null, { status: 201 });
      if (url.pathname.endsWith("/atlas_subscription_plans")) return new Response("[]", { status: 200 });
      if (url.pathname.endsWith("/site_settings")) return new Response("[]", { status: 200 });
      throw new Error(`Unexpected upstream request: ${url}`);
    });
    vi.stubGlobal("fetch", upstream);

    const ownerLogin = await requestJson("/api/atlas/admin/login", "POST", { username: "owner", password: "test-bootstrap-password" });
    expect(ownerLogin.status).toBe(200);
    const ownerCookie = ownerLogin.cookie!.split(";")[0];
    const ownerPasswordUpdate = await requestJson("/api/atlas/admin/password", "POST", { password: "owner-permanent-password-123" }, { cookie: ownerCookie });
    expect(ownerPasswordUpdate.status).toBe(200);
    const created = await requestJson("/api/atlas/admin/admins", "POST", {
      username: "limited-admin", password: "temporary-password-123", role: "admin", permissions: ["page:enabled", "page:subscriptions"],
    }, { cookie: ownerCookie });
    expect(created.status).toBe(201);

    const staffLogin = await requestJson("/api/atlas/admin/login", "POST", { username: "limited-admin", password: "temporary-password-123" });
    expect(staffLogin.status).toBe(200);
    const staffCookie = staffLogin.cookie!.split(";")[0];
    await requestJson("/api/atlas/admin/password", "POST", { password: "permanent-password-123" }, { cookie: staffCookie });

    expect((await requestJson("/api/atlas/admin/plans", "GET", undefined, { cookie: staffCookie })).status).toBe(200);
    expect((await requestJson("/api/atlas/admin/settings", "GET", undefined, { cookie: staffCookie })).status).toBe(403);
    expect((await requestJson("/api/atlas/admin/admins", "POST", { username: "intruder", password: "another-temporary-password", permissions: ["page:enabled"] }, { cookie: staffCookie })).status).toBe(403);
    expect((await requestJson("/api/atlas/admin/admins/staff-id", "PATCH", { permissions: ["page:enabled"] }, { cookie: staffCookie })).status).toBe(403);

    const deniedOwnerEdit = await requestJson("/api/atlas/admin/admins/owner-id", "PATCH", { permissions: ["page:enabled"] }, { cookie: ownerCookie });
    expect(deniedOwnerEdit.status).toBe(403);
    const changed = await requestJson("/api/atlas/admin/admins/staff-id", "PATCH", { permissions: ["page:enabled", "page:settings"] }, { cookie: ownerCookie });
    expect(changed.status).toBe(200);
    expect((await requestJson("/api/atlas/admin/plans", "GET", undefined, { cookie: staffCookie })).status).toBe(403);
    expect((await requestJson("/api/atlas/admin/settings", "GET", undefined, { cookie: staffCookie })).status).toBe(200);
  });
});

type DashboardReply = { status: number; body: any; cacheControl?: string };
function dashboard(path: string, headers: Record<string, string> = {}): Promise<DashboardReply> {
  const url = new URL(path, origin);
  return new Promise((resolve, reject) => {
    const req = httpRequest({ hostname: url.hostname, port: Number(url.port), path: url.pathname, method: "GET", headers }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (chunk: Buffer) => chunks.push(chunk));
      res.on("end", () => resolve({ status: res.statusCode || 0, body: JSON.parse(Buffer.concat(chunks).toString("utf8")), cacheControl: res.headers["cache-control"] }));
    });
    req.on("error", reject);
    req.end();
  });
}

const dashboardHeaders = { authorization: "Bearer valid-jwt", "x-discord-provider-token": "discord-token-never-log" };
function canonicalJson(value: any): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(",")}}`;
  return JSON.stringify(value);
}
function webhookHeaders(body: unknown, timestamp = Math.floor(Date.now() / 1000)) {
  const stamp = String(timestamp);
  const signature = createHmac("sha256", "webhook-test-secret").update(`${stamp}.${canonicalJson(body)}`).digest("hex");
  return { "x-atlas-timestamp": stamp, "x-atlas-signature": signature };
}
const testGuilds = [
  { id: "owned", name: "Owned", icon: "abc", owner: true, permissions: "8" },
  { id: "role-admin", name: "Role Admin", icon: null, owner: false, permissions: "2147483656" },
  { id: "precision-edge", name: "Precision Edge", icon: null, owner: false, permissions: "9007199254740999" },
  { id: "member", name: "Member", icon: null, owner: false, permissions: "0" },
];
function dashboardFetch(options: { supabaseStatus?: number; discordId?: string; discordStatus?: number; isBanned?: boolean; botGuildStatus?: number; botIdentity?: string } = {}) {
  return vi.fn<typeof fetch>().mockImplementation(async (input, init) => {
    const url = String(input);
    if (url.endsWith("/auth/v1/user")) return new Response(JSON.stringify({ id: "supabase-user-1", identities: [{ provider: "discord", identity_data: { sub: options.discordId || "discord-1", username: "Discord user", global_name: "Discord user", avatar_url: "https://cdn.discordapp.com/avatars/discord-1/avatar.png" } }] }), { status: options.supabaseStatus || 200 });
    if (url.endsWith("/users/@me") && new Headers(init?.headers).get("authorization") === "Bot test-bot-token") return new Response(JSON.stringify({ id: options.botIdentity || "1584606026991403131" }), { status: 200 });
    if (url.endsWith("/users/@me")) return new Response(JSON.stringify({ id: "discord-1" }), { status: options.discordStatus || 200 });
    if (url.endsWith("/users/@me/guilds")) return new Response(JSON.stringify(testGuilds), { status: 200 });
    const botGuild = url.match(/discord\.com\/api\/v10\/guilds\/([^/?]+)$/);
    if (botGuild) return new Response(JSON.stringify({ id: decodeURIComponent(botGuild[1]) }), { status: options.botGuildStatus || 200 });
    if (url.includes("/rest/v1/atlas_discord_users?user_id=eq.")) return new Response(JSON.stringify(options.isBanned ? [{ is_banned: true, ban_reason: "تجريبي" }] : []), { status: 200 });
    if (url.includes("/rest/v1/atlas_discord_users?on_conflict=user_id")) return new Response(JSON.stringify([{ is_banned: options.isBanned || false, ban_reason: options.isBanned ? "تجريبي" : "" }]), { status: 201 });
    if (url.includes("/rest/v1/atlas_user_subscriptions?user_id=eq.")) return new Response("[]", { status: 200 });
    if (url.includes("/rest/v1/atlas_guild_subscriptions?guild_id=eq.")) return new Response("[]", { status: 200 });
    if (url.includes("/rest/v1/atlas_subscription_plans?plan_key=eq.free")) return new Response("[]", { status: 200 });
    if (url.includes("/rest/v1/atlas_subscription_codes?code_hash=")) return new Response(JSON.stringify([{ plan_key: "pro" }]), { status: 200 });
    if (url.includes("/rest/v1/atlas_subscription_plans?plan_key=eq.pro&select=scope")) return new Response(JSON.stringify([{ scope: "guild" }]), { status: 200 });
    throw new Error(`Unexpected upstream request: ${url}`);
  });
}

describe("ATLAS dashboard guild access", () => {
  beforeEach(() => { vi.stubEnv("SUPABASE_ANON_KEY", "test-anon-key"); vi.stubEnv("DISCORD_BOT_TOKEN", "test-bot-token"); });

  it("requires both bearer access and Discord provider tokens", async () => {
    vi.stubGlobal("fetch", dashboardFetch());
    const result = await dashboard("/api/atlas/dashboard/guilds");
    expect(result.status).toBe(401);
    expect(result.body.code).toBe("auth_required");
    expect(result.cacheControl).toContain("no-store");
  });

  it("rejects invalid Supabase JWTs", async () => {
    const upstream = dashboardFetch({ supabaseStatus: 401 });
    vi.stubGlobal("fetch", upstream);
    const result = await dashboard("/api/atlas/dashboard/guilds", dashboardHeaders);
    expect(result.status).toBe(401);
    expect(result.body.code).toBe("invalid_access_token");
    expect(upstream).toHaveBeenCalledTimes(1);
  });

  it("rejects a Discord identity that does not match Supabase", async () => {
    vi.stubGlobal("fetch", dashboardFetch({ discordId: "another-user" }));
    const result = await dashboard("/api/atlas/dashboard/guilds", dashboardHeaders);
    expect(result.status).toBe(403);
    expect(result.body.code).toBe("discord_identity_mismatch");
  });

  it("stores a Discord snapshot for a successfully authenticated account", async () => {
    const upstream = dashboardFetch();
    vi.stubGlobal("fetch", upstream);
    const result = await dashboard("/api/atlas/dashboard/profile", { authorization: "Bearer valid-jwt" });
    expect(result.status).toBe(200);
    const profileCall = upstream.mock.calls.find(([input]) => String(input).includes("/rest/v1/atlas_discord_users?on_conflict=user_id"));
    expect(JSON.parse(String(profileCall?.[1]?.body))).toMatchObject({ user_id: "supabase-user-1", discord_id: "discord-1", username: "Discord user", display_name: "Discord user", avatar_url: expect.stringContaining("cdn.discordapp.com") });
  });

  it("returns the default Free account plan without requiring Discord's separate access token", async () => {
    const upstream = dashboardFetch();
    vi.stubGlobal("fetch", upstream);
    const result = await requestJson("/api/atlas/dashboard/subscription", "GET", undefined, { authorization: "Bearer valid-jwt" });
    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({ plan_key: "free", name: "Free", status: "free", page_entitlements: [], feature_entitlements: [] });
    expect(upstream.mock.calls.some(([url]) => String(url).includes("discord.com/api/"))).toBe(false);
  });

  it("blocks Discord dashboard access when the saved profile is banned", async () => {
    vi.stubGlobal("fetch", dashboardFetch({ isBanned: true }));
    const result = await dashboard("/api/atlas/dashboard/guilds", dashboardHeaders);
    expect(result.status).toBe(403);
    expect(result.body.code).toBe("account_banned");
  });

  it("retries one transient Discord guild-list failure and returns the recovered list", async () => {
    const baseFetch = dashboardFetch();
    let guildCalls = 0;
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockImplementation(async (input, init) => {
      if (String(input).endsWith("/users/@me/guilds")) {
        guildCalls++;
        if (guildCalls === 1) return new Response("temporary", { status: 503 });
      }
      return baseFetch(input, init);
    }));

    const result = await dashboard("/api/atlas/dashboard/guilds", dashboardHeaders);

    expect(result.status).toBe(200);
    expect(result.body).toHaveLength(testGuilds.length);
    expect(guildCalls).toBe(2);
  });

  it("reports only safe upstream status on persistent Discord rate limits", async () => {
    const baseFetch = dashboardFetch();
    const logged = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockImplementation(async (input, init) => {
      if (String(input).endsWith("/users/@me/guilds")) {
        return new Response(JSON.stringify({ message: "raw upstream body must not escape" }), { status: 429, headers: { "retry-after": "2" } });
      }
      return baseFetch(input, init);
    }));

    const result = await dashboard("/api/atlas/dashboard/guilds", dashboardHeaders);

    expect(result.status).toBe(503);
    expect(result.body).toMatchObject({ code: "discord_rate_limited", upstream_status: 429, retry_after_seconds: 2, attempts: 1 });
    expect(result.body.error).toContain("مؤقتاً");
    expect(JSON.stringify([result.body, logged.mock.calls])).not.toContain("discord-token-never-log");
    expect(JSON.stringify([result.body, logged.mock.calls])).not.toContain("raw upstream body must not escape");
  });

  it("coalesces concurrent dashboard guild-list requests for the same provider token", async () => {
    const baseFetch = dashboardFetch();
    let guildCalls = 0;
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockImplementation(async (input, init) => {
      if (String(input).endsWith("/users/@me/guilds")) {
        guildCalls++;
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      return baseFetch(input, init);
    }));

    const [list, profile] = await Promise.all([
      dashboard("/api/atlas/dashboard/guilds", dashboardHeaders),
      dashboard("/api/atlas/dashboard/profile", dashboardHeaders),
    ]);

    expect(list.status).toBe(200);
    expect(profile.status).toBe(200);
    expect(guildCalls).toBe(1);
  });

  it("lists safe guild fields including both owner and non-owner guilds", async () => {
    vi.stubGlobal("fetch", dashboardFetch());
    const result = await dashboard("/api/atlas/dashboard/guilds", dashboardHeaders);
    expect(result.status).toBe(200);
    expect(result.body).toEqual([
      { id: "owned", name: "Owned", icon: "abc", owner: true, is_administrator: true, can_manage: true, atlas_bot_presence: "present" },
      { id: "role-admin", name: "Role Admin", icon: null, owner: false, is_administrator: true, can_manage: true, atlas_bot_presence: "present" },
      { id: "precision-edge", name: "Precision Edge", icon: null, owner: false, is_administrator: false, can_manage: false, atlas_bot_presence: "not_applicable" },
      { id: "member", name: "Member", icon: null, owner: false, is_administrator: false, can_manage: false, atlas_bot_presence: "not_applicable" },
    ]);
  });

  it("marks confirmed absences separately so the client can offer a server-scoped invite", async () => {
    vi.stubGlobal("fetch", dashboardFetch({ botGuildStatus: 404 }));
    const result = await dashboard("/api/atlas/dashboard/guilds", dashboardHeaders);
    expect(result.status).toBe(200);
    expect(result.body.filter((guild: any) => guild.can_manage).map((guild: any) => guild.atlas_bot_presence)).toEqual(["absent", "absent"]);
    expect(result.body.find((guild: any) => guild.id === "member").atlas_bot_presence).toBe("not_applicable");
  });

  it("fails closed as unavailable when the bot token is missing or Discord cannot verify presence", async () => {
    vi.stubEnv("ATLAS_DISCORD_BOT_TOKEN", "");
    vi.stubEnv("DISCORD_BOT_TOKEN", "");
    vi.stubGlobal("fetch", dashboardFetch());
    const unconfigured = await dashboard("/api/atlas/dashboard/guilds", dashboardHeaders);
    expect(unconfigured.status).toBe(200);
    expect(unconfigured.body.filter((guild: any) => guild.can_manage).every((guild: any) => guild.atlas_bot_presence === "unavailable")).toBe(true);

    vi.stubEnv("DISCORD_BOT_TOKEN", "test-bot-token");
    vi.stubGlobal("fetch", dashboardFetch({ botGuildStatus: 500 }));
    const unavailable = await dashboard("/api/atlas/dashboard/guilds", dashboardHeaders);
    expect(unavailable.status).toBe(200);
    expect(unavailable.body.filter((guild: any) => guild.can_manage).every((guild: any) => guild.atlas_bot_presence === "unavailable")).toBe(true);

    vi.stubGlobal("fetch", dashboardFetch({ botGuildStatus: 429 }));
    const rateLimited = await dashboard("/api/atlas/dashboard/guilds", dashboardHeaders);
    expect(rateLimited.status).toBe(200);
    expect(rateLimited.body.filter((guild: any) => guild.can_manage).every((guild: any) => guild.atlas_bot_presence === "unavailable")).toBe(true);
  });

  it("does not trust a configured token that belongs to a different Discord bot", async () => {
    vi.stubGlobal("fetch", dashboardFetch({ botIdentity: "999999999999999999" }));
    const result = await dashboard("/api/atlas/dashboard/guilds", dashboardHeaders);
    expect(result.body.filter((guild: any) => guild.can_manage).every((guild: any) => guild.atlas_bot_presence === "unavailable")).toBe(true);
  });

  it("allows owners and Discord Administrators to access details, but rejects ordinary members server-side", async () => {
    vi.stubGlobal("fetch", dashboardFetch());
    const member = await dashboard("/api/atlas/dashboard/guilds/member", dashboardHeaders);
    expect(member.status).toBe(403);
    expect(member.body.code).toBe("guild_manage_required");
    const owner = await dashboard("/api/atlas/dashboard/guilds/owned", dashboardHeaders);
    expect(owner.status).toBe(200);
    expect(owner.body).toMatchObject({ id: "owned", owner: true, can_manage: true });
    const administrator = await dashboard("/api/atlas/dashboard/guilds/role-admin", dashboardHeaders);
    expect(administrator.status).toBe(200);
    expect(administrator.body).toMatchObject({ id: "role-admin", owner: false, is_administrator: true, can_manage: true });
    const absent = await dashboard("/api/atlas/dashboard/guilds/not-a-member", dashboardHeaders);
    expect(absent.status).toBe(404);
  });

  it("returns guild details only after Discord confirms the bot is present", async () => {
    const upstream = dashboardFetch();
    vi.stubGlobal("fetch", upstream);
    const result = await dashboard("/api/atlas/dashboard/guilds/owned", dashboardHeaders);
    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({ id: "owned" });
    expect(upstream.mock.calls.some(([url]) => String(url).includes("/guilds/owned") && !String(url).includes("/users/@me/"))).toBe(true);
  });

  it("loads guild details and entitlements through one authenticated overview request", async () => {
    const upstream = dashboardFetch();
    vi.stubGlobal("fetch", upstream);
    const result = await dashboard("/api/atlas/dashboard/guilds/owned/overview", dashboardHeaders);
    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({ guild: { id: "owned", owner: true }, entitlement: { plan_key: "free" }, entitlementError: "" });
    const userChecks = upstream.mock.calls.filter(([url, init]) => String(url).endsWith("/users/@me") && new Headers(init?.headers).get("authorization") === "Bearer discord-token-never-log");
    expect(userChecks).toHaveLength(1);
    expect(upstream.mock.calls.filter(([url]) => String(url).includes("/guilds/owned") && !String(url).includes("/users/@me/")).length).toBe(1);
  });

  it("does not load entitlements or expose server data when the bot is absent", async () => {
    const upstream = dashboardFetch({ botGuildStatus: 404 });
    vi.stubGlobal("fetch", upstream);
    const result = await dashboard("/api/atlas/dashboard/guilds/owned/overview", dashboardHeaders);
    expect(result.status).toBe(403);
    expect(result.body.code).toBe("bot_not_in_guild");
    expect(upstream.mock.calls.some(([url]) => String(url).includes("atlas_guild_subscriptions"))).toBe(false);
  });

  it("denies guild details when Discord confirms the bot is absent", async () => {
    vi.stubGlobal("fetch", dashboardFetch({ botGuildStatus: 404 }));
    const result = await dashboard("/api/atlas/dashboard/guilds/owned", dashboardHeaders);
    expect(result.status).toBe(403);
    expect(result.body.code).toBe("bot_not_in_guild");
  });

  it("fails closed when the bot token is not configured", async () => {
    vi.stubEnv("DISCORD_BOT_TOKEN", "");
    vi.stubGlobal("fetch", dashboardFetch());
    const result = await dashboard("/api/atlas/dashboard/guilds/owned", dashboardHeaders);
    expect(result.status).toBe(503);
    expect(result.body.code).toBe("bot_presence_unconfigured");
  });

  it("fails closed and does not return guild data when Discord verification fails", async () => {
    vi.stubGlobal("fetch", dashboardFetch({ botGuildStatus: 500 }));
    const result = await dashboard("/api/atlas/dashboard/guilds/owned", dashboardHeaders);
    expect(result.status).toBe(503);
    expect(result.body.code).toBe("bot_presence_unavailable");
    expect(result.body).not.toHaveProperty("name");
  });

  it("logs only a safe verification stage and status without tokens or guild identifiers", async () => {
    const logged = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubGlobal("fetch", dashboardFetch({ botGuildStatus: 429 }));
    const result = await dashboard("/api/atlas/dashboard/guilds/owned", dashboardHeaders);
    expect(result.status).toBe(503);
    expect(result.body.code).toBe("bot_presence_rate_limited");
    expect(logged).toHaveBeenCalledWith("ATLAS bot presence verification failed", { stage: "guild_membership", discord_status: 429 });
    const serializedLogs = JSON.stringify(logged.mock.calls);
    expect(serializedLogs).not.toContain("test-bot-token");
    expect(serializedLogs).not.toContain("discord-token-never-log");
    expect(serializedLogs).not.toContain("owned");
  });
});

describe("guild expression upload route (Discord mocked)", () => {
  beforeEach(() => { vi.stubEnv("SUPABASE_ANON_KEY", "test-anon-key"); vi.stubEnv("DISCORD_BOT_TOKEN", "test-bot-token"); });
  const payload = { kind: "emoji", name: "test_icon", mime: "image/png", data: Buffer.from("fake-image-bytes").toString("base64") };
  it("requires the authenticated dashboard session", async () => {
    vi.stubGlobal("fetch", dashboardFetch());
    const result = await requestJson("/api/atlas/dashboard/guilds/owned/expressions", "POST", payload);
    expect(result.status).toBe(401);
  });
  it("rejects a guild where the signed-in user lacks manage permission", async () => {
    vi.stubGlobal("fetch", dashboardFetch());
    const result = await requestJson("/api/atlas/dashboard/guilds/member/expressions", "POST", payload, dashboardHeaders);
    expect(result.status).toBe(403);
    expect(result.body.code).toBe("guild_manage_required");
  });
  it("rejects malformed or oversized data before calling Discord", async () => {
    const upstream = dashboardFetch();
    vi.stubGlobal("fetch", upstream);
    const bad = await requestJson("/api/atlas/dashboard/guilds/owned/expressions", "POST", { ...payload, data: "not base64!" }, dashboardHeaders);
    expect(bad.status).toBe(400);
    expect(bad.body.code).toBe("invalid_expression");
    expect(upstream.mock.calls.some(([url]) => String(url).includes("/emojis"))).toBe(false);
  });
  it("rejects a base64 payload above the byte ceiling before any Discord guild request", async () => {
    const upstream = dashboardFetch();
    vi.stubGlobal("fetch", upstream);
    const oversized = { ...payload, data: "A".repeat(Math.ceil((256 * 1024 + 1) / 3) * 4) };
    const result = await requestJson("/api/atlas/dashboard/guilds/owned/expressions", "POST", oversized, dashboardHeaders);
    expect(result.status).toBe(400);
    expect(result.body.code).toBe("invalid_expression");
    expect(upstream.mock.calls.some(([url]) => String(url).includes("?with_counts=true"))).toBe(false);
  });
  it("checks live tier and slots, then sends Discord's documented emoji JSON", async () => {
    const baseFetch = dashboardFetch();
    let captured: { body?: string; headers?: Headers } = {};
    const upstream = vi.fn<typeof fetch>().mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes("/guilds/owned?with_counts=true")) return new Response(JSON.stringify({ id: "owned", premium_tier: 0 }), { status: 200 });
      if (url.endsWith("/guilds/owned/emojis") && init?.method === "POST") { captured = { body: String(init.body), headers: new Headers(init.headers) }; return new Response(JSON.stringify({ id: "emoji-id" }), { status: 201 }); }
      if (url.endsWith("/guilds/owned/emojis")) return new Response("[]", { status: 200 });
      return baseFetch(input, init);
    });
    vi.stubGlobal("fetch", upstream);
    const result = await requestJson("/api/atlas/dashboard/guilds/owned/expressions", "POST", payload, dashboardHeaders);
    expect(result.status).toBe(201);
    expect(result.body).toMatchObject({ ok: true, kind: "emoji", tier: 0, limit: 50 });
    const outgoing = JSON.parse(captured.body || "{}");
    expect(outgoing).toMatchObject({ name: "test_icon", image: "data:image/png;base64,ZmFrZS1pbWFnZS1ieXRlcw==" });
    expect(captured.headers?.get("authorization")).toBe("Bot test-bot-token");
    expect(JSON.stringify(result.body)).not.toContain("test-bot-token");
  });
  it("checks sticker capacity and sends the documented multipart fields", async () => {
    const baseFetch = dashboardFetch();
    let captured: { body?: BodyInit | null; headers?: Headers } = {};
    const upstream = vi.fn<typeof fetch>().mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes("/guilds/owned?with_counts=true")) return new Response(JSON.stringify({ id: "owned", premium_tier: 0 }), { status: 200 });
      if (url.endsWith("/guilds/owned/stickers") && init?.method === "POST") { captured = { body: init.body, headers: new Headers(init.headers) }; return new Response(JSON.stringify({ id: "sticker-id" }), { status: 201 }); }
      if (url.endsWith("/guilds/owned/stickers")) return new Response("[]", { status: 200 });
      return baseFetch(input, init);
    });
    vi.stubGlobal("fetch", upstream);
    const sticker = { kind: "sticker", name: "test_sticker", mime: "image/png", data: payload.data, description: "A test sticker", tags: "test" };
    const result = await requestJson("/api/atlas/dashboard/guilds/owned/expressions", "POST", sticker, dashboardHeaders);
    expect(result.status).toBe(201);
    expect(result.body).toMatchObject({ ok: true, kind: "sticker", limit: 5 });
    expect(captured.body).toBeInstanceOf(FormData);
    const form = captured.body as FormData;
    expect(form.get("name")).toBe("test_sticker");
    expect(form.get("description")).toBe("A test sticker");
    expect(form.get("tags")).toBe("test");
    expect(form.get("file")).toBeInstanceOf(Blob);
    expect(captured.headers?.has("content-type")).toBe(false);
  });
  it("does not upload when the live expression slot limit is full", async () => {
    const baseFetch = dashboardFetch();
    let uploadAttempted = false;
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes("/guilds/owned?with_counts=true")) return new Response(JSON.stringify({ id: "owned", premium_tier: 0 }), { status: 200 });
      if (url.endsWith("/guilds/owned/emojis") && init?.method === "POST") { uploadAttempted = true; return new Response("{}", { status: 201 }); }
      if (url.endsWith("/guilds/owned/emojis")) return new Response(JSON.stringify(Array.from({ length: 50 }, (_, id) => ({ id: String(id) }))), { status: 200 });
      return baseFetch(input, init);
    }));
    const result = await requestJson("/api/atlas/dashboard/guilds/owned/expressions", "POST", payload, dashboardHeaders);
    expect(result.status).toBe(409);
    expect(result.body).toMatchObject({ code: "expression_limit", count: 50, limit: 50 });
    expect(uploadAttempted).toBe(false);
  });
  it.each([{ discordStatus: 403, expectedStatus: 403, code: "discord_permission_denied" }, { discordStatus: 429, expectedStatus: 429, code: "discord_rate_limited" }])("returns a safe status when Discord refuses expression upload ($discordStatus)", async ({ discordStatus, expectedStatus, code }) => {
    const baseFetch = dashboardFetch();
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes("/guilds/owned?with_counts=true")) return new Response(JSON.stringify({ id: "owned", premium_tier: 0 }), { status: 200 });
      if (url.endsWith("/guilds/owned/emojis") && init?.method === "POST") return new Response("{}", { status: discordStatus });
      if (url.endsWith("/guilds/owned/emojis")) return new Response("[]", { status: 200 });
      return baseFetch(input, init);
    }));
    const result = await requestJson("/api/atlas/dashboard/guilds/owned/expressions", "POST", payload, dashboardHeaders);
    expect(result.status).toBe(expectedStatus);
    expect(result.body.code).toBe(code);
  });
});


describe("ATLAS subscription routes", () => {
  beforeEach(() => { vi.stubEnv("SUPABASE_ANON_KEY", "test-anon-key"); vi.stubEnv("DISCORD_BOT_TOKEN", "test-bot-token"); });
  it("returns active public plans from the database", async () => {
    const plans = [{ plan_key: "free", name: "Free", price_cents: 0, currency: "USD", billing_interval: "month", is_active: true }];
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify(plans), { status: 200 })));
    const result = await requestJson("/api/atlas/public/plans");
    expect(result.status).toBe(200);
    expect(result.body).toEqual(plans);
  });

  it("stores a hash and encrypted recovery copy, while allowing authorized re-copy", async () => {
    let ownerRow: any;
    let insertedCode: any;
    const upstream = vi.fn<typeof fetch>().mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes("/rest/v1/admin_users?id=eq.owner-id")) return init?.method === "PATCH" ? new Response(null, { status: 204 }) : new Response(JSON.stringify([ownerRow]), { status: 200 });
      if (url.includes("/rest/v1/admin_users?") && (init?.method || "GET") === "GET") return new Response("[]", { status: 200 });
      if (url.endsWith("/rest/v1/admin_users") && init?.method === "POST") {
        const body = JSON.parse(String(init.body));
        ownerRow = { id: "owner-id", username: body.username, password_hash: body.password_hash, role: "owner", permissions: [], is_active: true, must_change_password: false };
        return new Response(JSON.stringify([ownerRow]), { status: 201 });
      }
      if (url.includes("/rest/v1/audit_logs")) return new Response(null, { status: 201 });
      if (url.includes("/rest/v1/atlas_subscription_plans") && init?.method === "PATCH") { const update = JSON.parse(String(init.body)); return new Response(JSON.stringify([{ plan_key: "pro", name: "Pro", description: update.description || "", price_cents: update.price_cents, currency: "USD", billing_interval: "month", is_active: true }]), { status: 200 }); }
      if (url.includes("/rest/v1/atlas_subscription_plans?plan_key=eq.pro&is_active=eq.true")) return new Response(JSON.stringify([{ plan_key: "pro", scope: "user" }]), { status: 200 });
      if (url.includes("/rest/v1/atlas_subscription_plans")) return new Response(JSON.stringify([{ plan_key: "free", name: "Free", price_cents: 0, currency: "USD", billing_interval: "month", is_active: true }, { plan_key: "pro", name: "Pro", price_cents: 500, currency: "USD", billing_interval: "month", is_active: true }, { plan_key: "pro_max", name: "Pro Max", price_cents: 1000, currency: "USD", billing_interval: "month", is_active: true }]), { status: 200 });
      if (url.includes("/rest/v1/atlas_subscription_codes") && init?.method === "POST") {
        insertedCode = JSON.parse(String(init.body));
        const safeRow = { id: "11111111-1111-4111-8111-111111111111", code_hint: insertedCode.code_hint, plan_key: insertedCode.plan_key, duration_days: insertedCode.duration_days, valid_from: insertedCode.valid_from, valid_until: insertedCode.valid_until, max_uses: insertedCode.max_uses, redeemed_count: 0, is_active: true, created_by: "owner-id", created_at: new Date().toISOString() };
        return new Response(JSON.stringify([safeRow]), { status: 201 });
      }
      if (url.includes("/rest/v1/atlas_subscription_codes?id=eq.11111111-1111-4111-8111-111111111111") && init?.method !== "PATCH") return new Response(JSON.stringify([{ id: "11111111-1111-4111-8111-111111111111", code_ciphertext: insertedCode.code_ciphertext, deleted_at: null }]), { status: 200 });
      if (url.includes("/rest/v1/atlas_subscription_codes?id=eq.22222222-2222-4222-8222-222222222222") && init?.method !== "PATCH") return new Response(JSON.stringify([{ id: "22222222-2222-4222-8222-222222222222", code_ciphertext: null, deleted_at: null }]), { status: 200 });
      if (url.includes("/rest/v1/atlas_subscription_codes?deleted_at=is.null&select=") && (init?.method || "GET") === "GET") return new Response(JSON.stringify([
        { id: "11111111-1111-4111-8111-111111111111", code_hint: insertedCode.code_hint, plan_key: "pro", duration_days: 30, valid_from: "2026-12-25T00:00:00Z", valid_until: "2027-01-25T00:00:00Z", max_uses: 2, redeemed_count: 0, is_active: true, created_at: "2026-12-25T00:00:00Z", code_ciphertext: insertedCode.code_ciphertext },
        { id: "22222222-2222-4222-8222-222222222222", code_hint: "ABCD", plan_key: "pro", duration_days: 30, valid_from: "2026-12-25T00:00:00Z", valid_until: "2027-01-25T00:00:00Z", max_uses: 1, redeemed_count: 0, is_active: true, created_at: "2026-12-25T00:00:00Z", code_ciphertext: null },
      ]), { status: 200 });
      if (url.includes("/rest/v1/atlas_subscription_codes?id=eq.11111111-1111-4111-8111-111111111111&deleted_at=is.null") && init?.method === "PATCH") return new Response(JSON.stringify([{ id: "11111111-1111-4111-8111-111111111111", ...JSON.parse(String(init.body)) }]), { status: 200 });
      throw new Error(`Unexpected mocked request: ${url}`);
    });
    vi.stubGlobal("fetch", upstream);

    const login = await requestJson("/api/atlas/admin/login", "POST", { username: "owner", password: "test-bootstrap-password" });
    expect(login.status).toBe(200);
    expect(login.cookie).toBeTruthy();
    const cookie = login.cookie!.split(";")[0];
    const priceUpdate = await requestJson("/api/atlas/admin/plans/pro", "PATCH", { price_cents: 650, is_active: true, description: "خطة مطوّرة لحساب ATLAS" }, { cookie });
    expect(priceUpdate.status).toBe(200);
    expect(priceUpdate.body).toMatchObject({ plan_key: "pro", price_cents: 650, description: "خطة مطوّرة لحساب ATLAS" });
    const overlongDescription = await requestJson("/api/atlas/admin/plans/pro", "PATCH", { description: "x".repeat(501) }, { cookie });
    expect(overlongDescription.status).toBe(400);
    const now = Date.now();
    const result = await requestJson("/api/atlas/admin/subscription-codes", "POST", {
      plan_key: "pro", duration_days: 30, valid_from: new Date(now - 60_000).toISOString(), valid_until: new Date(now + 86_400_000).toISOString(), max_uses: 2,
    }, { cookie });

    expect(result.status).toBe(201);
    expect(result.body.code).toMatch(/^ATLAS-[A-F0-9]{8}(-[A-F0-9]{8}){3}$/);
    expect(result.body.code.replace(/[^A-Z0-9]/g, "")).toHaveLength(37);
    expect(insertedCode.code_hash).toMatch(/^[a-f0-9]{64}$/);
    expect(insertedCode.code_ciphertext).toMatch(/^v1\./);
    expect(insertedCode).not.toHaveProperty("code");
    expect(JSON.stringify(insertedCode)).not.toContain(result.body.code);
    const listed = await requestJson("/api/atlas/admin/subscription-codes", "GET", undefined, { cookie });
    expect(listed.status).toBe(200);
    expect(listed.body[0]).toMatchObject({ id: "11111111-1111-4111-8111-111111111111", can_copy_code: true });
    expect(listed.body[1]).toMatchObject({ id: "22222222-2222-4222-8222-222222222222", can_copy_code: false });
    expect(JSON.stringify(listed.body)).not.toContain(insertedCode.code_ciphertext);
    const copied = await requestJson("/api/atlas/admin/subscription-codes/11111111-1111-4111-8111-111111111111/reveal", "POST", undefined, { cookie });
    expect(copied.status).toBe(200);
    expect(copied.body).toEqual({ code: result.body.code });
    const legacy = await requestJson("/api/atlas/admin/subscription-codes/22222222-2222-4222-8222-222222222222/reveal", "POST", undefined, { cookie });
    expect(legacy.status).toBe(410);
    const paused = await requestJson("/api/atlas/admin/subscription-codes/11111111-1111-4111-8111-111111111111", "PATCH", { is_active: false }, { cookie });
    expect(paused.status).toBe(200);
    expect(paused.body).toMatchObject({ ok: true, is_active: false });
    const resumed = await requestJson("/api/atlas/admin/subscription-codes/11111111-1111-4111-8111-111111111111", "PATCH", { is_active: true }, { cookie });
    expect(resumed.status).toBe(200);
    const archived = await requestJson("/api/atlas/admin/subscription-codes/11111111-1111-4111-8111-111111111111", "DELETE", undefined, { cookie });
    expect(archived.status).toBe(200);
    const mutations = upstream.mock.calls.filter(([url]) => String(url).includes("atlas_subscription_codes?id=eq.11111111-1111-4111-8111-111111111111&deleted_at=is.null"));
    expect(mutations.map(([, init]) => [init?.method, JSON.parse(String(init?.body))])).toEqual([["PATCH", { is_active: false }], ["PATCH", { is_active: true }], ["PATCH", { is_active: false, deleted_at: expect.any(String) }]]);
    expect(mutations.every(([, init]) => init?.method !== "DELETE")).toBe(true);
    expect(upstream.mock.calls.some(([url, init]) => String(url).includes("audit_logs") && JSON.stringify(init?.body).includes("subscription_code.archived"))).toBe(true);
    expect(upstream).toHaveBeenCalled();
  });

  it("redeems an account-scoped plan without requiring Discord token, guild ownership, or bot presence", async () => {
    let rpcBody: any;
    let sawDiscordCall = false;
    const baseFetch = dashboardFetch();
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.endsWith("/rpc/atlas_redeem_user_subscription_code")) {
        rpcBody = JSON.parse(String(init?.body));
        return new Response(JSON.stringify({ plan_key: "pro", starts_at: "2026-12-22T00:00:00Z", ends_at: "2027-01-21T00:00:00Z" }), { status: 200 });
      }
      if (url.includes("atlas_subscription_codes?code_hash=")) return new Response(JSON.stringify([{ plan_key: "pro" }]), { status: 200 });
      if (url.includes("atlas_subscription_plans?plan_key=eq.pro&select=scope")) return new Response(JSON.stringify([{ scope: "user" }]), { status: 200 });
      if (url.includes("discord.com/api/")) sawDiscordCall = true;
      return baseFetch(input, init);
    }));
    const result = await requestJson("/api/atlas/dashboard/codes/redeem", "POST", { code: "ATLAS-AAAA-BBBB-CCCC-DDDD" }, { authorization: "Bearer valid-jwt" });
    expect(result.status).toBe(200);
    expect(rpcBody).toEqual({ p_code: "ATLASAAAABBBBCCCCDDDD", p_redeemed_by: "supabase-user-1" });
    expect(result.body).toMatchObject({ plan_key: "pro" });
    expect(result.body).not.toHaveProperty("guild_id");
    expect(sawDiscordCall).toBe(false);
  });

});

describe("ATLAS Discord Poster webhook", () => {
  beforeEach(() => vi.stubEnv("ATLAS_DISCORD_WEBHOOK_SECRET", "webhook-test-secret"));

  it("rejects bad signatures, stale timestamps, and nonconfigured guild/channel", async () => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>());
    const payload = { event_id: "ev-1", type: "create", guild_id: "1581042817529155594", channel_id: "1582027050678747239", message_id: "1234567890123456789", author_id: "2234567890123456789" };
    const bad = await requestJson("/api/atlas/webhooks/discord-post", "POST", payload, { ...webhookHeaders(payload), "x-atlas-signature": "0".repeat(64) });
    expect(bad.status).toBe(401);
    const stale = await requestJson("/api/atlas/webhooks/discord-post", "POST", payload, webhookHeaders(payload, Math.floor(Date.now() / 1000) - 301));
    expect(stale.status).toBe(401);
    const wrongGuild = { ...payload, event_id: "ev-2", guild_id: "1581042817529155595" };
    const rejected = await requestJson("/api/atlas/webhooks/discord-post", "POST", wrongGuild, webhookHeaders(wrongGuild));
    expect(rejected.status).toBe(403);
    expect((fetch as any).mock.calls).toHaveLength(0);
  });

  it("records create and delete events idempotently using the stored author ledger", async () => {
    const eventIds = new Set<string>();
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockImplementation(async (input, init) => {
      const url = String(input); calls.push(url);
      if (url.includes("atlas_discord_post_events")) {
        if ((init?.method || "GET") === "GET") {
          const eventId = new URL(url).searchParams.get("event_id")?.replace("eq.", "");
          return new Response(JSON.stringify(eventId && eventIds.has(eventId) ? [{ event_id: eventId }] : []), { status: 200 });
        }
        const id = JSON.parse(String(init?.body)).event_id;
        if (eventIds.has(id)) return new Response(JSON.stringify({ code: "23505" }), { status: 409 });
        eventIds.add(id); return new Response(null, { status: 201 });
      }
      if (url.includes("atlas_discord_users?discord_id=")) return new Response(JSON.stringify([{ user_id: "supabase-user-1" }]), { status: 200 });
      if (url.includes("atlas_discord_posts?message_id=eq.") && (init?.method || "GET") === "GET") return new Response(JSON.stringify([]), { status: 200 });
      if (url.includes("atlas_discord_posts?on_conflict=message_id")) return new Response(null, { status: 201 });
      if (url.includes("atlas_discord_posts?message_id=eq.") && init?.method === "PATCH") return new Response(null, { status: 204 });
      throw new Error(`Unexpected request: ${url}`);
    }));
    const create = { event_id: "create-1", type: "create", guild_id: "1581042817529155594", channel_id: "1582027050678747239", message_id: "1234567890123456789", author_id: "2234567890123456789" };
    expect((await requestJson("/api/atlas/webhooks/discord-post", "POST", create, webhookHeaders(create))).status).toBe(200);
    expect(calls.some((url) => url.includes("atlas_discord_posts?on_conflict=message_id"))).toBe(true);
    const deleted = { event_id: "delete-1", type: "delete", guild_id: create.guild_id, channel_id: create.channel_id, message_id: create.message_id };
    expect((await requestJson("/api/atlas/webhooks/discord-post", "POST", deleted, webhookHeaders(deleted))).status).toBe(200);
    expect((await requestJson("/api/atlas/webhooks/discord-post", "POST", deleted, webhookHeaders(deleted))).body).toMatchObject({ ok: true, duplicate: true });
    const mutationsBeforeOldRetry = calls.filter((url) => url.includes("atlas_discord_posts?on_conflict=message_id")).length;
    expect((await requestJson("/api/atlas/webhooks/discord-post", "POST", create, webhookHeaders(create))).body).toMatchObject({ ok: true, duplicate: true });
    expect(calls.filter((url) => url.includes("atlas_discord_posts?on_conflict=message_id"))).toHaveLength(mutationsBeforeOldRetry);
    expect(calls.some((url) => url.includes("deleted_at=is.null"))).toBe(true);
  });
});

describe("ATLAS Poster status", () => {
  beforeEach(() => vi.stubEnv("SUPABASE_ANON_KEY", "test-anon-key"));
  it("returns plan-derived state, active count, and entitlements", async () => {
    const baseFetch = dashboardFetch();
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes("atlas_user_subscriptions?")) return new Response(JSON.stringify([{ plan_key: "poster", status: "active", starts_at: "2026-12-01T00:00:00Z", ends_at: "2027-12-01T00:00:00Z" }]), { status: 200 });
      if (url.includes("atlas_subscription_plans?plan_key=eq.poster")) return new Response(JSON.stringify([{ plan_key: "poster", name: "Poster", is_active: true, scope: "user", page_entitlements: ["poster"], feature_entitlements: ["discord_poster"] }]), { status: 200 });
      if (url.includes("atlas_discord_posts?author_discord_id=eq.discord-1")) return new Response(JSON.stringify([{ message_id: "1234567890123456789", created_at: "2026-12-20T00:00:00Z" }]), { status: 200 });
      return baseFetch(input, init);
    }));
    const result = await dashboard("/api/atlas/dashboard/poster", dashboardHeaders);
    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({ active: true, active_post_count: 1, plan: { plan_key: "poster", name: "Poster", page_entitlements: ["poster"], feature_entitlements: ["discord_poster"] }, posts: [{ id: "1234567890123456789" }] });
  });
});
