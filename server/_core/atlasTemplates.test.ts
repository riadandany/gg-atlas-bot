import express from "express";
import { expect, it, vi } from "vitest";
import { registerAtlasTemplates } from "./atlasTemplates";

const realFetch = globalThis.fetch.bind(globalThis);
function start(db: (path: string, init?: RequestInit) => Promise<any>, options: { user?: () => Promise<{ userId: string } | null>; sameOrigin?: () => boolean } = {}) {
  const app = express(); app.use(express.json());
  registerAtlasTemplates(app, { db, auth: (_req, _res, next) => next(), allow: () => (_req, _res, next) => next(), sameOrigin: options.sameOrigin || (() => true), user: options.user || (async () => null) });
  const server = app.listen(0); const url = `http://127.0.0.1:${(server.address() as any).port}`; return { server, url };
}
const stop = (server: ReturnType<typeof express> extends never ? never : any) => new Promise<void>((resolve, reject) => server.close((error: Error) => error ? reject(error) : resolve()));

it("exposes details only for approved templates and maps Discord data safely", async () => {
  vi.stubEnv("ATLAS_DISCORD_BOT_TOKEN", "template-test-token");
  const db = vi.fn(async (path: string) => path.includes("status=eq.approved") ? [{ id: "template-row" }] : []);
  const discord = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ usage_count: 9, serialized_source_guild: { roles: [{ name: "@everyone" }, { name: "مشرف" }], channels: [{ id: "1", name: "general", type: 0, position: 2 }, { id: "2", name: "voice", type: 2, parent_id: "3", position: 1 }] } }));
  vi.stubGlobal("fetch", discord); const { server, url } = start(db);
  try { const response = await realFetch(`${url}/api/atlas/public/templates/abc123`); expect(response.status).toBe(200); expect(response.headers.get("cache-control")).toBe("public, max-age=300"); expect(await response.json()).toEqual({ uses: 9, roles: ["مشرف"], channels: [{ id: "1", name: "general", type: 0, parent: null, position: 2 }, { id: "2", name: "voice", type: 2, parent: "3", position: 1 }] }); expect(new Headers(discord.mock.calls[0][1]?.headers).get("authorization")).toBe("Bot template-test-token"); }
  finally { await stop(server); vi.unstubAllEnvs(); vi.unstubAllGlobals(); }
});
it("does not fetch a template from Discord unless it is approved", async () => {
  const db = vi.fn(async () => []); const discord = vi.fn<typeof fetch>(); vi.stubGlobal("fetch", discord); const { server, url } = start(db);
  try { const response = await realFetch(`${url}/api/atlas/public/templates/abc123`); expect(response.status).toBe(404); expect(await response.json()).toEqual({ error: "القالب غير موجود." }); expect(discord).not.toHaveBeenCalled(); }
  finally { await stop(server); vi.unstubAllGlobals(); }
});
it("rejects malformed template codes before making upstream or database calls", async () => {
  const db = vi.fn(async () => []); const discord = vi.fn<typeof fetch>(); vi.stubGlobal("fetch", discord); const { server, url } = start(db);
  try { const response = await realFetch(`${url}/api/atlas/public/templates/%2F..`); expect(response.status).toBe(404); expect(db).not.toHaveBeenCalled(); expect(discord).not.toHaveBeenCalled(); }
  finally { await stop(server); vi.unstubAllGlobals(); }
});
it("requires login, CSRF origin, and approved template before social writes", async () => {
  const validId = "123e4567-e89b-12d3-a456-426614174000";
  const db = vi.fn(async (path: string) => path.includes(`id=eq.${validId}`) && path.includes("status=eq.approved") ? [{ id: validId }] : []);
  const anonymous = start(db); const logged = start(db, { user: async () => ({ userId: "member-1" }) }); const blockedOrigin = start(db, { user: async () => ({ userId: "member-1" }), sameOrigin: () => false });
  try {
    const unauth = await realFetch(`${anonymous.url}/api/atlas/public/templates/${validId}/rating`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ rating: 5 }) }); expect(unauth.status).toBe(401);
    const csrf = await realFetch(`${blockedOrigin.url}/api/atlas/public/templates/${validId}/rating`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ rating: 5 }) }); expect(csrf.status).toBe(403);
    const invalid = await realFetch(`${logged.url}/api/atlas/public/templates/${validId}/rating`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ rating: 6 }) }); expect(invalid.status).toBe(400);
    const badComment = await realFetch(`${logged.url}/api/atlas/public/templates/${validId}/comments`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ body: "x".repeat(501) }) }); expect(badComment.status).toBe(400);
    const unapproved = await realFetch(`${logged.url}/api/atlas/public/templates/123e4567-e89b-12d3-a456-426614174001/like`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }); expect(unapproved.status).toBe(404);
  } finally { await Promise.all([stop(anonymous.server), stop(logged.server), stop(blockedOrigin.server)]); }
});

it("stores multiple comments from the same member instead of replacing earlier comments", async () => {
  const validId = "123e4567-e89b-12d3-a456-426614174000";
  const db = vi.fn(async (path: string) => path.includes(`id=eq.${validId}`) && path.includes("status=eq.approved") ? [{ id: validId }] : []);
  const { server, url } = start(db, { user: async () => ({ userId: "member-1" }) });
  try {
    for (const body of ["التعليق الأول", "التعليق الثاني"]) {
      const response = await realFetch(`${url}/api/atlas/public/templates/${validId}/comments`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ body }) });
      expect(response.status).toBe(200);
    }
    const inserts = db.mock.calls.filter(([path, init]) => path === "atlas_template_comments" && init?.method === "POST");
    expect(inserts).toHaveLength(2);
    expect(inserts.map(([, init]) => JSON.parse(String(init?.body)).body)).toEqual(["التعليق الأول", "التعليق الثاني"]);
  } finally { await stop(server); }
});

it("limits template edits and deletes to the authenticated owner", async () => {
  const id = "123e4567-e89b-12d3-a456-426614174000";
  let ownershipChecks = 0;
  const db = vi.fn(async (path: string) => {
    if (!path.includes(`id=eq.${id}`) || !path.includes("submitted_by=eq.owner-1")) return [];
    ownershipChecks += 1;
    return ownershipChecks === 1 ? [] : [{ id }];
  });
  const { server, url } = start(db, { user: async () => ({ userId: "owner-1" }) });
  try {
    const patch = (user: string) => realFetch(`${url}/api/atlas/dashboard/templates/${id}`, { method: "PATCH", headers: { "content-type": "application/json", "x-test-user": user }, body: JSON.stringify({ title: "Mine", description: "Details", tags: ["community"], is_visible: true }) });
    const denied = await patch("other"); expect(denied.status).toBe(404);
    const updated = await patch("owner-1"); expect(updated.status).toBe(200);
    expect(db.mock.calls.some(([path, init]) => path.includes(`id=eq.${id}&submitted_by=eq.owner-1`) && init?.method === "PATCH")).toBe(true);
  } finally { await stop(server); }
});

it("does not delete a template when the authenticated user is not its owner", async () => {
  const id = "123e4567-e89b-12d3-a456-426614174000";
  const db = vi.fn(async () => []);
  const { server, url } = start(db, { user: async () => ({ userId: "not-owner" }) });
  try {
    const response = await realFetch(`${url}/api/atlas/dashboard/templates/${id}`, { method: "DELETE" });
    expect(response.status).toBe(404);
    expect(db.mock.calls.some(([path, init]) => init?.method === "DELETE" && path.includes(`id=eq.${id}`))).toBe(false);
  } finally { await stop(server); }
});

it("requires a signed-in user and validates managed template metadata", async () => {
  const db = vi.fn(async () => []);
  const anonymous = start(db); const signed = start(db, { user: async () => ({ userId: "owner-1" }) });
  try {
    const body = { title: "A", description: "", tags: [], link: "not-discord" };
    const unauth = await realFetch(`${anonymous.url}/api/atlas/dashboard/templates/manage`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }); expect(unauth.status).toBe(401);
    const invalid = await realFetch(`${signed.url}/api/atlas/dashboard/templates/manage`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...body, title: "" }) }); expect(invalid.status).toBe(400);
  } finally { await Promise.all([stop(anonymous.server), stop(signed.server)]); }
});

it("stores a validated HTTPS banner and category when a member adds a template", async () => {
  vi.stubEnv("SUPABASE_URL", "https://kemytozgjptqzdetveun.supabase.co");
  const db = vi.fn(async (path: string) => path.startsWith("site_settings?") ? [{ value: "ألعاب\nمجتمع" }] : []);
  const discord = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ name: "Discord title", description: "Discord description" }));
  vi.stubGlobal("fetch", discord);
  const { server, url } = start(db, { user: async () => ({ userId: "member-1" }) });
  try {
    const response = await realFetch(`${url}/api/atlas/dashboard/templates/manage`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ link: "https://discord.new/abc123", title: "My template", description: "A description", tags: ["games"], category: "ألعاب", banner_url: "https://kemytozgjptqzdetveun.supabase.co/storage/v1/object/public/atlas-media/banner.webp", preview_image_url: "https://kemytozgjptqzdetveun.supabase.co/storage/v1/object/public/atlas-media/preview.webp" }),
    });
    expect(response.status).toBe(200);
    const insert = db.mock.calls.find(([path, init]) => path === "atlas_server_templates" && init?.method === "POST");
    expect(JSON.parse(String(insert?.[1]?.body))).toMatchObject({ title: "My template", category: "ألعاب", banner_url: "https://kemytozgjptqzdetveun.supabase.co/storage/v1/object/public/atlas-media/banner.webp", preview_image_url: "https://kemytozgjptqzdetveun.supabase.co/storage/v1/object/public/atlas-media/preview.webp", tags: ["games"], submitted_by: "member-1" });
  } finally { await stop(server); vi.unstubAllGlobals(); vi.unstubAllEnvs(); }
});

it("rejects categories not configured by the administrator", async () => {
  const db = vi.fn(async (path: string) => path.startsWith("site_settings?") ? [{ value: "ألعاب\nمجتمع" }] : []);
  const discord = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", discord);
  const { server, url } = start(db, { user: async () => ({ userId: "member-1" }) });
  try {
    const response = await realFetch(`${url}/api/atlas/dashboard/templates/manage`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ link: "https://discord.new/abc123", title: "My template", description: "", tags: [], category: "تصنيف عشوائي", banner_url: "" }),
    });
    expect(response.status).toBe(400);
    expect(discord).not.toHaveBeenCalled();
    expect(db.mock.calls.some(([path, init]) => path === "atlas_server_templates" && init?.method === "POST")).toBe(false);
  } finally { await stop(server); vi.unstubAllGlobals(); }
});

it("rejects non-HTTPS template banners before contacting Discord", async () => {
  const db = vi.fn(async () => []);
  const discord = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", discord);
  const { server, url } = start(db, { user: async () => ({ userId: "member-1" }) });
  try {
    const response = await realFetch(`${url}/api/atlas/dashboard/templates/manage`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ link: "https://discord.new/abc123", title: "My template", description: "", tags: [], category: "ألعاب", banner_url: "http://example.org/banner.png" }),
    });
    expect(response.status).toBe(400);
    expect(discord).not.toHaveBeenCalled();
    expect(db).not.toHaveBeenCalled();
  } finally { await stop(server); vi.unstubAllGlobals(); }
});

it("returns template category, banner, date, and author profile in the public library", async () => {
  const createdAt = "2026-12-01T12:00:00.000Z";
  const template = { id: "template-1", code: "abc123", title: "My template", description: "Details", status: "approved", tags: ["games"], category: "ألعاب", banner_url: "https://cdn.example.org/banner.png", is_visible: true, submitted_by: "member-1", created_at: createdAt };
  const db = vi.fn(async (path: string) => {
    if (path.startsWith("atlas_server_templates?status=eq.approved")) return [template];
    if (path.startsWith("atlas_discord_users?")) return [{ user_id: "member-1", username: "hamza", display_name: "Hamza", avatar_url: "https://cdn.example.org/avatar.png" }];
    return [];
  });
  const { server, url } = start(db);
  try {
    const response = await realFetch(`${url}/api/atlas/public/templates`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ templates: [{ ...template, author: { username: "hamza", display_name: "Hamza", avatar_url: "https://cdn.example.org/avatar.png" } }] });
  } finally { await stop(server); }
});
