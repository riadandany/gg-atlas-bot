import express from "express";
import { afterEach, describe, expect, it, vi } from "vitest";
import { registerAtlasTeamOperations } from "./atlasTeamOperations";
import { validateTeamOperationInput, validateTeamOperationPatch } from "../../shared/teamOperations";

const fetch = globalThis.fetch.bind(globalThis);
const ID = "123e4567-e89b-12d3-a456-426614174000";
const record = { id: ID, kind: "task", title: "إعداد الخطة", description: "وصف", owner: "سارة", due_at: "2027-01-10T10:00:00Z", status: "planned", progress: 0 };
const input = { kind: "task", title: "إعداد الخطة", description: "وصف", owner: "سارة", due_at: "2027-01-10T10:00:00Z", status: "planned", progress: 0 };
type Options = { authenticated?: boolean; allowed?: boolean; sameOrigin?: boolean; actor?: { id: string } };
function start(db: (path: string, init?: RequestInit) => Promise<any>, options: Options = {}, audit?: (...args: any[]) => Promise<void>) {
  const app = express(); app.use(express.json());
  registerAtlasTeamOperations(app, {
    db,
    auth: (_req, res, next) => { if (options.authenticated === false) return res.status(401).end(); (_req as any).admin = options.actor || { id: "admin-1" }; return next(); },
    allow: (permission) => (_req, res, next) => permission === "settings:read" || permission === "settings:write" ? options.allowed === false ? res.status(403).end() : next() : res.status(403).end(),
    sameOrigin: () => options.sameOrigin !== false,
    audit,
  });
  const server = app.listen(0); const url = `http://127.0.0.1:${(server.address() as any).port}`;
  return { server, url };
}
const stop = (server: any) => new Promise<void>((resolve, reject) => server.close((e: Error) => e ? reject(e) : resolve()));
const headers = { "content-type": "application/json" };
afterEach(() => vi.restoreAllMocks());

describe("ATLAS team operations validation", () => {
  it("accepts complete valid records and partial updates; rejects extra, missing, and malformed values", () => {
    expect(validateTeamOperationInput(input)).toBe(true);
    expect(validateTeamOperationPatch({ status: "in_progress", progress: 45 })).toBe(true);
    expect(validateTeamOperationInput({ ...input, unknown: true })).toBe(false);
    expect(validateTeamOperationInput({ ...input, kind: "event" })).toBe(false);
    expect(validateTeamOperationInput({ ...input, title: "  " })).toBe(false);
    expect(validateTeamOperationInput({ ...input, due_at: "tomorrow" })).toBe(false);
    expect(validateTeamOperationInput({ ...input, progress: 101 })).toBe(false);
    expect(validateTeamOperationPatch({ id: ID })).toBe(false);
    expect(validateTeamOperationPatch({})).toBe(false);
  });

  it("protects reads and writes with authentication and the existing team grant", async () => {
    const db = vi.fn(async () => []);
    const anon = start(db, { authenticated: false }); const denied = start(db, { allowed: false });
    try {
      expect((await fetch(`${anon.url}/api/atlas/admin/team-operations`)).status).toBe(401);
      expect((await fetch(`${denied.url}/api/atlas/admin/team-operations`)).status).toBe(403);
      expect(db).not.toHaveBeenCalled();
    } finally { await Promise.all([stop(anon.server), stop(denied.server)]); }
  });

  it("requires same-origin and bounded list pagination before database access", async () => {
    const db = vi.fn(async () => []); const csrf = start(db, { sameOrigin: false }); const allowed = start(db);
    try {
      expect((await fetch(`${csrf.url}/api/atlas/admin/team-operations`, { method: "POST", headers, body: JSON.stringify(input) })).status).toBe(403);
      expect((await fetch(`${allowed.url}/api/atlas/admin/team-operations?limit=101`)).status).toBe(400);
      expect((await fetch(`${allowed.url}/api/atlas/admin/team-operations?limit=1&offset=-1`)).status).toBe(400);
      expect(db).not.toHaveBeenCalled();
    } finally { await Promise.all([stop(csrf.server), stop(allowed.server)]); }
  });

  it("creates, patches, and deletes only confirmed records and writes optional audit entries", async () => {
    const audit = vi.fn(async () => undefined);
    const db = vi.fn(async (path: string, init?: RequestInit) => {
      if (path === "atlas_team_operations" && init?.method === "POST") return [{ ...record, ...JSON.parse(String(init.body)) }];
      if (path.includes(`id=eq.${ID}`) && init?.method === "PATCH") return [{ ...record, ...JSON.parse(String(init.body)) }];
      if (path.includes(`id=eq.${ID}`) && init?.method === "DELETE") return [{ id: ID }];
      if (path.includes(`id=eq.${ID}`)) return [record];
      return [];
    });
    const { server, url } = start(db, {}, audit);
    try {
      const created = await fetch(`${url}/api/atlas/admin/team-operations`, { method: "POST", headers, body: JSON.stringify(input) });
      expect(created.status).toBe(201);
      const updated = await fetch(`${url}/api/atlas/admin/team-operations/${ID}`, { method: "PATCH", headers, body: JSON.stringify({ status: "in_progress", progress: 40 }) });
      expect(updated.status).toBe(200);
      expect((await updated.json()).progress).toBe(40);
      const deleted = await fetch(`${url}/api/atlas/admin/team-operations/${ID}`, { method: "DELETE" });
      expect(deleted.status).toBe(200);
      expect(audit.mock.calls.map(([, action]) => action)).toEqual(["team_operation_create", "team_operation_update", "team_operation_delete"]);
      const lookup = db.mock.calls.find(([path]) => path.includes(`id=eq.${ID}`) && path.includes("select=id,kind"));
      expect(lookup?.[0]).toContain("&limit=1");
    } finally { await stop(server); }
  });

  it("uses a bounded select projection and limit for reads", async () => {
    const db = vi.fn(async () => [record]); const { server, url } = start(db);
    try {
      expect((await fetch(`${url}/api/atlas/admin/team-operations?limit=25&offset=25`)).status).toBe(200);
      expect(db.mock.calls[0][0]).toContain("select=id,kind,title,description,owner,due_at,status,progress,created_at,updated_at");
      expect(db.mock.calls[0][0]).toContain("limit=25&offset=25");
    } finally { await stop(server); }
  });
});
