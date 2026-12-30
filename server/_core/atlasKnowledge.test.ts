import express from "express";
import { afterEach, describe, expect, it, vi } from "vitest";
import { registerAtlasKnowledge } from "./atlasKnowledge";

const realFetch = globalThis.fetch.bind(globalThis);
const ARTICLE_ID = "123e4567-e89b-12d3-a456-426614174000";
const baseArticle = { id: ARTICLE_ID, category: "الدعم", question: "كيف أبدأ؟", answer: "افتح لوحة المساعدة ثم اختر القسم المناسب.", sort_order: 10, is_published: true };
type Options = { authenticated?: boolean; allowed?: boolean; sameOrigin?: boolean; actor?: { id: string } };
function start(db: (path: string, init?: RequestInit) => Promise<any>, options: Options = {}) {
  const app = express(); app.use(express.json());
  registerAtlasKnowledge(app, {
    db,
    auth: (req, res, next) => {
      if (options.authenticated === false) return res.status(401).json({ error: "login required" });
      (req as any).admin = options.actor || { id: "admin-1" };
      return next();
    },
    allow: (permission) => (_req, res, next) => permission === "features:write" && options.allowed !== false ? next() : res.status(403).json({ error: "permission denied" }),
    sameOrigin: () => options.sameOrigin !== false,
  });
  const server = app.listen(0);
  const url = `http://127.0.0.1:${(server.address() as any).port}`;
  return { server, url };
}
const stop = (server: any) => new Promise<void>((resolve, reject) => server.close((error: Error) => error ? reject(error) : resolve()));
const json = (_value: unknown) => ({ "content-type": "application/json" });
const validInput = { category: "الدعم", question: "كيف أبدأ؟", answer: "افتح صفحة المساعدة واقرأ الخطوات.", sort_order: 4, is_published: true };

afterEach(() => vi.restoreAllMocks());

describe("ATLAS editable knowledge API", () => {
  it("returns only published articles to the public endpoint", async () => {
    const db = vi.fn(async (path: string) => path.includes("is_published=eq.true") ? [baseArticle] : []);
    const { server, url } = start(db);
    try {
      const response = await realFetch(`${url}/api/atlas/public/help-articles`);
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(await response.json()).toEqual([baseArticle]);
      expect(db).toHaveBeenCalledWith(expect.stringContaining("is_published=eq.true"));
    } finally { await stop(server); }
  });

  it("protects administrative reads and writes with authentication and the knowledge page grant", async () => {
    const db = vi.fn(async () => [baseArticle]);
    const anonymous = start(db, { authenticated: false });
    const denied = start(db, { allowed: false });
    try {
      const unauthenticated = await realFetch(`${anonymous.url}/api/atlas/admin/knowledge`);
      const forbidden = await realFetch(`${denied.url}/api/atlas/admin/knowledge`);
      expect(unauthenticated.status).toBe(401);
      expect(forbidden.status).toBe(403);
      expect(db).not.toHaveBeenCalled();
    } finally { await Promise.all([stop(anonymous.server), stop(denied.server)]); }
  });

  it("requires same-origin on mutations and validates incoming article fields", async () => {
    const db = vi.fn(async () => []);
    const blockedOrigin = start(db, { sameOrigin: false });
    const allowed = start(db);
    try {
      const csrf = await realFetch(`${blockedOrigin.url}/api/atlas/admin/knowledge`, { method: "POST", headers: json(validInput), body: JSON.stringify(validInput) });
      const invalid = await realFetch(`${allowed.url}/api/atlas/admin/knowledge`, { method: "POST", headers: json({ ...validInput, answer: "x" }), body: JSON.stringify({ ...validInput, answer: "x" }) });
      const badId = await realFetch(`${allowed.url}/api/atlas/admin/knowledge/nope`, { method: "PATCH", headers: json({ is_published: false }), body: JSON.stringify({ is_published: false }) });
      expect(csrf.status).toBe(403);
      expect(invalid.status).toBe(400);
      expect(badId.status).toBe(400);
      expect(db).not.toHaveBeenCalled();
    } finally { await Promise.all([stop(blockedOrigin.server), stop(allowed.server)]); }
  });

  it("creates, updates, and deletes an article while auditing each confirmed mutation", async () => {
    const current = { ...baseArticle, is_published: false };
    const db = vi.fn(async (path: string, init?: RequestInit) => {
      if (path === "atlas_help_articles" && init?.method === "POST") return [{ ...baseArticle, ...JSON.parse(String(init.body)), id: ARTICLE_ID }];
      if (path.includes(`id=eq.${ARTICLE_ID}`) && init?.method === "PATCH") return [{ ...current, ...JSON.parse(String(init.body)) }];
      if (path.includes(`id=eq.${ARTICLE_ID}`) && init?.method === "DELETE") return [{ id: ARTICLE_ID }];
      if (path.includes(`id=eq.${ARTICLE_ID}`)) return [current];
      return [];
    });
    const audit = vi.fn(async () => undefined);
    const app = express(); app.use(express.json());
    registerAtlasKnowledge(app, {
      db, auth: (_req, _res, next) => { (_req as any).admin = { id: "admin-1" }; next(); },
      allow: () => (_req, _res, next) => next(), sameOrigin: () => true, audit,
    });
    const server = app.listen(0); const url = `http://127.0.0.1:${(server.address() as any).port}`;
    try {
      const created = await realFetch(`${url}/api/atlas/admin/knowledge`, { method: "POST", headers: json(validInput), body: JSON.stringify(validInput) });
      expect(created.status).toBe(201);
      expect(JSON.parse(String(db.mock.calls.find(([path, init]) => path === "atlas_help_articles" && init?.method === "POST")?.[1]?.body))).toMatchObject({ updated_by: "admin-1", is_published: true });
      const updated = await realFetch(`${url}/api/atlas/admin/knowledge/${ARTICLE_ID}`, { method: "PATCH", headers: json({ is_published: true }), body: JSON.stringify({ is_published: true }) });
      expect(updated.status).toBe(200);
      const deleted = await realFetch(`${url}/api/atlas/admin/knowledge/${ARTICLE_ID}`, { method: "DELETE" });
      expect(deleted.status).toBe(200);
      expect(await deleted.json()).toEqual({ ok: true });
      expect(audit.mock.calls.map(([actor, action]) => [actor.id, action])).toEqual([["admin-1", "help_article_create"], ["admin-1", "help_article_update"], ["admin-1", "help_article_delete"]]);
    } finally { await stop(server); }
  });

  it("returns an explicit not-ready response when the migration is absent", async () => {
    const missing = Object.assign(new Error("missing relation"), { code: "42P01" });
    const db = vi.fn(async () => { throw missing; });
    const { server, url } = start(db);
    try {
      const response = await realFetch(`${url}/api/atlas/public/help-articles`);
      expect(response.status).toBe(503);
      expect(await response.json()).toMatchObject({ code: "knowledge_schema_missing" });
    } finally { await stop(server); }
  });
});
