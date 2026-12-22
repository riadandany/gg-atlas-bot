import { describe, expect, it } from "vitest";
import type { GuildSummary } from "./atlasAuth";
import { readAtlasGuildCache, writeAtlasGuildCache } from "./atlasGuildCache";

const guild: GuildSummary = {
  id: "1581042817529155594",
  name: "Example server",
  icon: null,
  owner: true,
  is_administrator: true,
  can_manage: true,
  atlas_bot_presence: "present",
};

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
    values,
  };
}

describe("ATLAS cached dashboard guild list", () => {
  it("persists only for the same signed-in account", () => {
    const storage = memoryStorage();
    writeAtlasGuildCache("user-a", [guild], storage, 1_000);
    expect(readAtlasGuildCache("user-a", storage, 2_000)).toEqual({ guilds: [guild], savedAt: 1_000 });
    expect(readAtlasGuildCache("user-b", storage, 2_000)).toBeNull();
  });

  it("removes malformed and expired cached data rather than trusting it", () => {
    const storage = memoryStorage();
    storage.setItem("atlas-dashboard-guilds:v1:user-a", JSON.stringify({ guilds: [{ id: "not-a-discord-id" }], savedAt: 1_000 }));
    expect(readAtlasGuildCache("user-a", storage, 2_000)).toBeNull();
    expect(storage.values.has("atlas-dashboard-guilds:v1:user-a")).toBe(false);
    writeAtlasGuildCache("user-a", [guild], storage, 1_000);
    expect(readAtlasGuildCache("user-a", storage, 1_000 + 7 * 24 * 60 * 60 * 1000 + 1)).toBeNull();
  });

  it("fails safely when browser storage is unavailable or full", () => {
    const broken = {
      getItem: () => { throw new Error("storage disabled"); },
      setItem: () => { throw new Error("quota exceeded"); },
      removeItem: () => { throw new Error("storage disabled"); },
    };
    expect(() => writeAtlasGuildCache("user-a", [guild], broken)).not.toThrow();
    expect(readAtlasGuildCache("user-a", broken)).toBeNull();
  });
});
