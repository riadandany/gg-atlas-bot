import express from "express";
import { request as httpRequest, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { registerAtlasApi } from "./atlasApi";

type Reply = { status: number; body: Record<string, unknown> };
let listener: Server;
let origin = "";

function postLogin(): Promise<Reply> {
  const url = new URL("/api/atlas/admin/login", origin);
  return new Promise((resolve, reject) => {
    const req = httpRequest({
      hostname: url.hostname,
      port: Number(url.port),
      path: url.pathname,
      method: "POST",
      headers: { "content-type": "application/json", origin },
    }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (chunk: Buffer) => chunks.push(chunk));
      res.on("end", () => resolve({ status: res.statusCode || 0, body: JSON.parse(Buffer.concat(chunks).toString("utf8")) }));
    });
    req.on("error", reject);
    req.end(JSON.stringify({ username: "owner", password: "test-password-only" }));
  });
}

beforeEach(async () => {
  vi.stubEnv("SUPABASE_URL", "https://atlas-test.supabase.co");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test-service-role-key-never-used-outside-this-test");
  vi.stubEnv("ADMIN_BOOTSTRAP_USERNAME", "owner");
  vi.stubEnv("ADMIN_BOOTSTRAP_PASSWORD", "test-bootstrap-password");
  const app = express();
  app.use(express.json());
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
});
