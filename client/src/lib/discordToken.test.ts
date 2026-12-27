import { beforeEach, describe, expect, it, vi } from "vitest";
import { RELINK_COOLDOWN_MS, claimSilentRelink, clearDiscordToken, withDiscordToken } from "./discordToken";

function memory() {
  const data = new Map<string, string>();
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) };
}
const session = (token?: string, id = "u1") => ({ provider_token: token, user: { id } });

describe("Discord token persistence", () => {
  beforeEach(() => { vi.stubGlobal("localStorage", memory()); vi.stubGlobal("sessionStorage", memory()); });

  it("restores the token after Supabase refreshes the session without it", () => {
    withDiscordToken(session("abc"), 1000);
    expect(withDiscordToken(session(), 2000)?.provider_token).toBe("abc");
  });
  it("stores the provider token only for the current tab", () => {
    const persistent = memory();
    const transient = memory();
    vi.stubGlobal("localStorage", persistent);
    vi.stubGlobal("sessionStorage", transient);
    withDiscordToken(session("abc"), 1000);
    expect(persistent.getItem("atlas-discord-token:v1")).toBeNull();
    expect(transient.getItem("atlas-discord-token:v1")).toContain("abc");
  });
  it("never hands the token to another account, an expired session or after logout", () => {
    withDiscordToken(session("abc"), 1000);
    expect(withDiscordToken(session(undefined, "u2"), 2000)?.provider_token).toBeUndefined();
    expect(withDiscordToken(session(), 1000 + 7 * 86_400_000)?.provider_token).toBeUndefined();
    clearDiscordToken();
    expect(withDiscordToken(session(), 2000)?.provider_token).toBeUndefined();
  });
  it("allows only one silent relink per cooldown", () => {
    expect(claimSilentRelink(10_000)).toBe(true);
    expect(claimSilentRelink(11_000)).toBe(false);
    expect(claimSilentRelink(10_000 + RELINK_COOLDOWN_MS)).toBe(true);
  });
});
