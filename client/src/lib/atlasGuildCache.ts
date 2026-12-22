import type { GuildSummary } from "./atlasAuth";

const PREFIX = "atlas-dashboard-guilds:v1:";
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export type CachedGuildList = { guilds: GuildSummary[]; savedAt: number };

function validGuild(value: unknown): value is GuildSummary {
  if (!value || typeof value !== "object") return false;
  const guild = value as Partial<GuildSummary>;
  return typeof guild.id === "string" && /^\d{1,25}$/.test(guild.id)
    && typeof guild.name === "string" && guild.name.length <= 200
    && typeof guild.owner === "boolean" && typeof guild.is_administrator === "boolean"
    && typeof guild.can_manage === "boolean"
    && ["present", "absent", "unavailable", "not_applicable"].includes(String(guild.atlas_bot_presence));
}

export function readAtlasGuildCache(userId: string, storage?: Pick<Storage, "getItem" | "removeItem">, now = Date.now()): CachedGuildList | null {
  if (!userId) return null;
  try {
    const target = storage ?? (typeof window !== "undefined" ? window.sessionStorage : undefined);
    if (!target) return null;
    const raw = target.getItem(`${PREFIX}${userId}`);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<CachedGuildList>;
    if (!Number.isFinite(value.savedAt) || Number(value.savedAt) > now + 60_000 || now - Number(value.savedAt) > MAX_AGE_MS
      || !Array.isArray(value.guilds) || value.guilds.length > 500 || !value.guilds.every(validGuild)) {
      target.removeItem(`${PREFIX}${userId}`);
      return null;
    }
    return { guilds: value.guilds, savedAt: Number(value.savedAt) };
  } catch {
    return null;
  }
}

export function writeAtlasGuildCache(userId: string, guilds: GuildSummary[], storage?: Pick<Storage, "setItem">, now = Date.now()) {
  if (!userId || guilds.length > 500 || !guilds.every(validGuild)) return;
  try {
    const target = storage ?? (typeof window !== "undefined" ? window.sessionStorage : undefined);
    target?.setItem(`${PREFIX}${userId}`, JSON.stringify({ guilds, savedAt: now } satisfies CachedGuildList));
  } catch {
    // Private browsing, disabled storage, or quota exhaustion must not break the dashboard.
  }
}
