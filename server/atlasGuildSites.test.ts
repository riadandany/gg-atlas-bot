import express from "express";
import { expect, it, vi } from "vitest";
import { DEFAULT_GUILD_SITE_CONFIG, normalizeGuildSiteConfig, normalizeGuildSiteSlug, publicGuildSiteFields, validateGuildSiteConfig, type GuildSiteConfig } from "../shared/guildSite.js";
import { registerAtlasGuildSites } from "./_core/atlasGuildSites.js";

const guildId = "123456789012345678";
const actorId = "223456789012345678";
const baseConfig: GuildSiteConfig = {
  ...DEFAULT_GUILD_SITE_CONFIG,
  slug: "atlas-community",
  title: "مجتمع ATLAS",
  description: "مجتمع ألعاب وأصدقاء.",
  inviteUrl: "https://discord.gg/atlas123",
  published: true,
  showRules: true,
  rules: ["احترم الجميع"],
  showStaff: true,
  staff: [{ name: "مدير المجتمع", role: "إدارة" }],
};

function start(
  db: (path: string, init?: RequestInit) => Promise<any>,
  options: { canManage?: boolean; botPresent?: boolean; sameOrigin?: boolean; allowedGuildId?: string; guildStats?: (id: string) => Promise<{ member_count?: number; online_count?: number }> } = {},
) {
  const app = express();
  app.use(express.json());
  registerAtlasGuildSites(app, {
    db,
    guildAuth: async () => ({ discordId: actorId, guilds: [{ id: options.allowedGuildId ?? guildId, name: "مجتمع ATLAS", can_manage: options.canManage ?? true }] }),
    botInGuild: async () => options.botPresent ?? true,
    sameOrigin: () => options.sameOrigin ?? true,
    guildStats: options.guildStats,
  });
  const server = app.listen(0);
  const url = `http://127.0.0.1:${(server.address() as any).port}`;
  return { server, url };
}
const stop = (server: any) => new Promise<void>((resolve, reject) => server.close((error: Error) => error ? reject(error) : resolve()));
const realFetch = globalThis.fetch.bind(globalThis);

it("normalizes and reserves slugs and validates bounded public configuration", () => {
  expect(normalizeGuildSiteSlug("  Atlas-Community ")).toBe("atlas-community");
  expect(normalizeGuildSiteSlug("api")).toBeNull();
  expect(normalizeGuildSiteSlug("two words")).toBeNull();
  expect(normalizeGuildSiteSlug("-starts-wrong")).toBeNull();
  expect(validateGuildSiteConfig(baseConfig)).toBe(true);
  expect(validateGuildSiteConfig({ ...baseConfig, rules: [] })).toBe(false);
  expect(validateGuildSiteConfig({ ...baseConfig, staff: [] })).toBe(false);
  expect(validateGuildSiteConfig({ ...baseConfig, inviteUrl: "https://evil.example/discord.gg/abc" })).toBe(false);
  expect(validateGuildSiteConfig({ ...baseConfig, primaryColor: "navy" })).toBe(false);
  expect(validateGuildSiteConfig({ ...baseConfig, description: "x".repeat(1001) })).toBe(false);
  const legacy = { ...baseConfig } as Partial<GuildSiteConfig>;
  delete legacy.imageUrl; delete legacy.bannerUrl; delete legacy.theme;
  expect(normalizeGuildSiteConfig(legacy)).toMatchObject({ imageUrl: "", bannerUrl: "", theme: "light" });
  expect(validateGuildSiteConfig({ ...baseConfig, imageUrl: "https://evil.example/not-uploaded.png" })).toBe(false);
  expect(validateGuildSiteConfig({ ...baseConfig, imageUrl: "https://storage.example/storage/v1/object/public/atlas-media/guild/hero.webp" })).toBe(true);
  expect(validateGuildSiteConfig({ ...baseConfig, theme: "system" })).toBe(false);
  expect(validateGuildSiteConfig({ ...baseConfig, socialLinks: [{ label: "YouTube", url: "https://youtube.com/@atlas" }] })).toBe(true);
  expect(validateGuildSiteConfig({ ...baseConfig, customButtons: [{ label: "متجر المجتمع", url: "https://shop.example.com" }] })).toBe(true);
  expect(validateGuildSiteConfig({ ...baseConfig, socialLinks: [{ label: "رابط", url: "javascript:alert(1)" }] })).toBe(false);
  expect(validateGuildSiteConfig({ ...baseConfig, customButtons: [{ label: "رابط", url: "https://user:pass@example.com" }] })).toBe(false);
  expect(normalizeGuildSiteConfig({ ...legacy, imageUrl: "", bannerUrl: "", theme: "light" })).toMatchObject({ socialLinks: [], customButtons: [] });
  expect(publicGuildSiteFields({ ...baseConfig, showRules: false, showStaff: false })).not.toHaveProperty("rules");
});

it("saves only for an authorized manager of the matching guild and enforces same-origin writes", async () => {
  const db = vi.fn(async (path: string, init?: RequestInit) => init?.method === "POST" && path.includes("on_conflict=guild_id")
    ? [{ guild_id: guildId, is_published: true, updated_at: "2026-12-30T00:00:00Z" }]
    : []);
  const app = start(db);
  const nonManager = start(db, { canManage: false });
  const badOrigin = start(db, { sameOrigin: false });
  const otherGuildSession = start(db, { allowedGuildId: "323456789012345678" });
  try {
    const saved = await realFetch(`${app.url}/api/atlas/dashboard/guilds/${guildId}/site-page`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ config: baseConfig }) });
    expect(saved.status).toBe(200);
    expect(db.mock.calls.some(([path, init]) => path === "atlas_guild_site_pages?on_conflict=guild_id" && init?.method === "POST")).toBe(true);
    const denied = await realFetch(`${nonManager.url}/api/atlas/dashboard/guilds/${guildId}/site-page`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ config: baseConfig }) });
    expect(denied.status).toBe(403);
    const csrf = await realFetch(`${badOrigin.url}/api/atlas/dashboard/guilds/${guildId}/site-page`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ config: baseConfig }) });
    expect(csrf.status).toBe(403);
    const isolated = await realFetch(`${otherGuildSession.url}/api/atlas/dashboard/guilds/${guildId}/site-page`);
    expect(isolated.status).toBe(403);
    expect(db.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(1);
    expect(db.mock.calls.filter(([path]) => path.includes(`guild_id=eq.${guildId}`))).toHaveLength(0);
  } finally { await Promise.all([stop(app.server), stop(nonManager.server), stop(badOrigin.server), stop(otherGuildSession.server)]); }
});

it("rejects invalid settings and maps a unique-slug collision to HTTP 409", async () => {
  const invalidDb = vi.fn(async () => []);
  const app = start(invalidDb);
  const conflictDb = async () => { throw Object.assign(new Error("unique slug"), { code: "23505" }); };
  const conflict = start(conflictDb);
  try {
    const bad = await realFetch(`${app.url}/api/atlas/dashboard/guilds/${guildId}/site-page`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ config: { ...baseConfig, inviteUrl: "http://discord.gg/unsafe" } }) });
    expect(bad.status).toBe(400);
    expect(invalidDb).not.toHaveBeenCalled();
    const duplicate = await realFetch(`${conflict.url}/api/atlas/dashboard/guilds/${guildId}/site-page`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ config: baseConfig }) });
    expect(duplicate.status).toBe(409);
    expect((await duplicate.json()).code).toBe("slug_conflict");
  } finally { await Promise.all([stop(app.server), stop(conflict.server)]); }
});

it("keeps drafts private and returns a not-found response for unpublished slugs", async () => {
  const db = vi.fn(async (path: string) => path.includes("slug=eq.atlas-community") ? [{ guild_id: guildId, slug: baseConfig.slug, is_published: false, config: { ...baseConfig, published: false } }] : []);
  const app = start(db);
  try {
    const response = await realFetch(`${app.url}/api/atlas/public/guild-pages/atlas-community`);
    expect(response.status).toBe(404);
    expect((await response.json()).code).toBe("guild_page_not_found");
    expect(response.headers.get("cache-control")).toBe("no-store");
  } finally { await stop(app.server); }
});

it("filters hidden sections and counters from the public API response", async () => {
  const config = { ...baseConfig, showRules: false, showStaff: false, showMembers: false, showOnline: false };
  const db = vi.fn(async (path: string) => path.includes("slug=eq.atlas-community") ? [{ guild_id: guildId, slug: config.slug, is_published: true, config }] : []);
  const guildStats = vi.fn(async () => ({ member_count: 321, online_count: 42 }));
  const app = start(db, { guildStats });
  try {
    const response = await realFetch(`${app.url}/api/atlas/public/guild-pages/atlas-community`);
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.page).not.toHaveProperty("rules");
    expect(body.page).not.toHaveProperty("staff");
    expect(body).not.toHaveProperty("member_count");
    expect(body).not.toHaveProperty("online_count");
    expect(body).not.toHaveProperty("guild_id");
    expect(guildStats).not.toHaveBeenCalled();
  } finally { await stop(app.server); }
});

it("returns only opted-in approximate counters for a published page", async () => {
  const config = { ...baseConfig, showRules: false, showStaff: false, showMembers: true, showOnline: false };
  const db = vi.fn(async (path: string) => path.includes("slug=eq.atlas-community") ? [{ guild_id: guildId, slug: config.slug, is_published: true, config }] : []);
  const guildStats = vi.fn(async (id: string) => { expect(id).toBe(guildId); return { member_count: 321, online_count: 42 }; });
  const app = start(db, { guildStats });
  try {
    const response = await realFetch(`${app.url}/api/atlas/public/guild-pages/atlas-community`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ page: expect.objectContaining({ slug: config.slug, showRules: false, showStaff: false, showMembers: true, showOnline: false }), member_count: 321 });
    expect(guildStats).toHaveBeenCalledTimes(1);
  } finally { await stop(app.server); }
});
