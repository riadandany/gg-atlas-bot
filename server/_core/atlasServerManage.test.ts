import { afterEach, describe, expect, it, vi } from "vitest";
import { registerServerManage } from "./atlasServerManage.js";

type Handler = (req: any, res: any, next: () => void) => unknown;
function fakeApp() {
  const routes: { method: string; path: string; handlers: Handler[] }[] = [];
  const add = (method: string) => (path: string, ...handlers: Handler[]) => routes.push({ method, path, handlers });
  return { routes, app: { get: add("GET"), post: add("POST"), delete: add("DELETE") } };
}
function response() {
  const value: { statusCode: number; body?: unknown } = { statusCode: 200 };
  return {
    value,
    status(code: number) { value.statusCode = code; return this; },
    json(body: unknown) { value.body = body; return this; },
  };
}
async function runHandlers(handlers: Handler[], req: any, res: any, index = 0): Promise<void> {
  if (index >= handlers.length) return;
  let next: Promise<void> | undefined;
  const output = handlers[index](req, res, () => { next = runHandlers(handlers, req, res, index + 1); });
  await output;
  await next;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("server management permanent Discord invite", () => {
  it("creates a non-expiring, unlimited-use invite on a usable text channel", async () => {
    vi.stubEnv("ATLAS_DISCORD_BOT_TOKEN", "test-token");
    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      if (url.endsWith("/guilds/12345678901234567/channels")) {
        return new Response(JSON.stringify([{ id: "22222222222222222", type: 0 }]), { status: 200 });
      }
      if (url.endsWith("/channels/22222222222222222/invites")) {
        expect(init?.method).toBe("POST");
        expect(JSON.parse(String(init?.body))).toEqual({ max_age: 0, max_uses: 0, temporary: false, unique: false });
        return new Response(JSON.stringify({ code: "permanentCode" }), { status: 201 });
      }
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    const { app, routes } = fakeApp();
    const db = vi.fn(async () => []);
    registerServerManage(app as any, { db, auth: (_req: any, _res: any, next: () => void) => next(), sameOrigin: () => true });
    const route = routes.find((item) => item.method === "POST" && item.path.endsWith("/:id/invite"))!;
    const req = { params: { id: "12345678901234567" }, query: {}, body: {}, headers: {}, admin: { id: "owner", role: "owner" } };
    const res = response();
    await runHandlers(route.handlers, req, res);
    expect(res.value.statusCode).toBe(201);
    expect(res.value.body).toEqual({ url: "https://discord.gg/permanentCode", max_age: 0, max_uses: 0 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("rejects a cross-origin request before calling Discord", async () => {
    vi.stubEnv("ATLAS_DISCORD_BOT_TOKEN", "test-token");
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchMock);
    const { app, routes } = fakeApp();
    registerServerManage(app as any, { db: vi.fn(async () => []), auth: (_req: any, _res: any, next: () => void) => next(), sameOrigin: () => false });
    const route = routes.find((item) => item.method === "POST" && item.path.endsWith("/:id/invite"))!;
    const req = { params: { id: "12345678901234567" }, query: {}, body: {}, headers: {}, admin: { id: "owner", role: "owner" } };
    const res = response();
    await runHandlers(route.handlers, req, res);
    expect(res.value.statusCode).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("per-guild bot identity", () => {
  it("updates only provided guild member fields and rejects cross-origin writes", async () => {
    vi.stubEnv("ATLAS_DISCORD_BOT_TOKEN", "test-token");
    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      expect(String(input)).toBe("https://discord.com/api/v10/guilds/12345678901234567/members/@me");
      expect(init?.method).toBe("PATCH");
      expect(JSON.parse(String(init?.body))).toEqual({ nick: "Atlas Test" });
      return new Response("{}", { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const { app, routes } = fakeApp();
    registerServerManage(app as any, { db: vi.fn(async () => []), auth: (_req: any, _res: any, next: () => void) => next(), sameOrigin: () => true });
    const route = routes.find((item) => item.method === "POST" && item.path.endsWith("/:id/identity"))!;
    const req = { params: { id: "12345678901234567" }, body: { nick: "Atlas Test", avatar: "", banner: "", bio: "" }, headers: {}, admin: { id: "owner", role: "owner" } };
    const res = response();
    await runHandlers(route.handlers, req, res);
    expect(res.value.statusCode).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const deniedApp = fakeApp();
    registerServerManage(deniedApp.app as any, { db: vi.fn(async () => []), auth: (_req: any, _res: any, next: () => void) => next(), sameOrigin: () => false });
    const deniedRoute = deniedApp.routes.find((item) => item.method === "POST" && item.path.endsWith("/:id/identity"))!;
    const denied = response();
    await runHandlers(deniedRoute.handlers, req, denied);
    expect(denied.value.statusCode).toBe(403);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
