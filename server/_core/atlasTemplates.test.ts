import express from "express";
import { expect, it, vi } from "vitest";
import { registerAtlasTemplates } from "./atlasTemplates";

const realFetch = globalThis.fetch.bind(globalThis);

function start(db: (path: string) => Promise<any>) {
  const app = express();
  registerAtlasTemplates(app, {
    db,
    auth: (_req, _res, next) => next(),
    allow: () => (_req, _res, next) => next(),
    sameOrigin: () => true,
    user: async () => null,
  });
  const server = app.listen(0);
  const url = `http://127.0.0.1:${(server.address() as any).port}`;
  return { server, url };
}

it("exposes details only for approved templates and maps Discord data safely", async () => {
  vi.stubEnv("ATLAS_DISCORD_BOT_TOKEN", "template-test-token");
  const db = vi.fn(async (path: string) => path.includes("status=eq.approved") ? [{ id: "template-row" }] : []);
  const discord = vi.fn<typeof fetch>().mockResolvedValue(Response.json({
    usage_count: 9,
    serialized_source_guild: {
      roles: [{ name: "@everyone" }, { name: "مشرف" }],
      channels: [
        { id: "1", name: "general", type: 0, position: 2 },
        { id: "2", name: "voice", type: 2, parent_id: "3", position: 1 },
      ],
    },
  }));
  vi.stubGlobal("fetch", discord);
  const { server, url } = start(db);

  try {
    const response = await realFetch(`${url}/api/atlas/public/templates/abc123`);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("public, max-age=300");
    expect(await response.json()).toEqual({
      uses: 9,
      roles: ["مشرف"],
      channels: [
        { id: "1", name: "general", type: 0, parent: null, position: 2 },
        { id: "2", name: "voice", type: 2, parent: "3", position: 1 },
      ],
    });
    expect(new Headers(discord.mock.calls[0][1]?.headers).get("authorization")).toBe("Bot template-test-token");
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  }
});

it("does not fetch a template from Discord unless it is approved", async () => {
  const db = vi.fn(async () => []);
  const discord = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", discord);
  const { server, url } = start(db);

  try {
    const response = await realFetch(`${url}/api/atlas/public/templates/abc123`);
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "القالب غير موجود." });
    expect(discord).not.toHaveBeenCalled();
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    vi.unstubAllGlobals();
  }
});

it("rejects malformed template codes before making upstream or database calls", async () => {
  const db = vi.fn(async () => []);
  const discord = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", discord);
  const { server, url } = start(db);

  try {
    const response = await realFetch(`${url}/api/atlas/public/templates/%2F..`);
    expect(response.status).toBe(404);
    expect(db).not.toHaveBeenCalled();
    expect(discord).not.toHaveBeenCalled();
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    vi.unstubAllGlobals();
  }
});
