import { timingSafeEqual } from "node:crypto";
import type { NextFunction, Request, Response } from "express";

export type AtlasRouteHandler = (req: Request, res: Response, next: NextFunction) => unknown;
export type AtlasRouteRegistrar = {
  use: (path: string, ...handlers: AtlasRouteHandler[]) => unknown;
  get: (path: string, ...handlers: AtlasRouteHandler[]) => unknown;
  post: (path: string, ...handlers: AtlasRouteHandler[]) => unknown;
  put: (path: string, ...handlers: AtlasRouteHandler[]) => unknown;
  patch: (path: string, ...handlers: AtlasRouteHandler[]) => unknown;
  delete: (path: string, ...handlers: AtlasRouteHandler[]) => unknown;
};

// Link between the website and the bot. The bot calls /api/atlas/bot/sync; the dashboard reads and writes /bot.
type Deps = {
  db: (path: string, init?: RequestInit) => Promise<any>;
  guildAuth: (req: Request, res: Response) => Promise<any>;
  botInGuild: (id: string, res: Response) => Promise<boolean>;
  sameOrigin: (req: Request) => boolean;
};
const CHANNEL_KEYS = ["welcome_channel", "goodbye_channel", "log_channel", "suggest_channel", "level_up_channel", "starboard_channel"];
const isId = (v: unknown): v is string => typeof v === "string" && /^\d{17,20}$/.test(v);

export function cleanSettings(input: unknown, channels: Set<string>, roles: Set<string>) {
  if (!input || typeof input !== "object") return null;
  for (const [key, v] of Object.entries(input)) {
    const ok = CHANNEL_KEYS.includes(key) ? v === null || channels.has(v as string)
      : key === "autorole_id" ? v === null || roles.has(v as string)
      : key === "welcome_text" || key === "goodbye_text" ? typeof v === "string" && v.length <= 1500
      : key === "welcome_image" ? typeof v === "boolean"
      : key === "starboard_threshold" ? Number.isInteger(v) && Number(v) >= 1 && Number(v) <= 50
      : false;
    if (!ok) return null;
  }
  return input as Record<string, unknown>;
}

export function registerBotSync(app: AtlasRouteRegistrar, { db, guildAuth, botInGuild, sameOrigin }: Deps) {
  const fail = (res: Response, status: number, error: string) => res.status(status).json({ error, code: "bot_link" });
  const table = "atlas_bot_guilds";

  app.post("/api/atlas/bot/sync", async (req, res) => {
    const secret = process.env.ATLAS_SYNC_SECRET || "";
    const given = Buffer.from(String(req.headers.authorization || ""));
    const wanted = Buffer.from(`Bearer ${secret}`);
    if (secret.length < 32 || given.length !== wanted.length || !timingSafeEqual(given, wanted)) return fail(res, 401, "unauthorized");
    try {
      for (const a of (req.body?.applied || []).slice(0, 10)) {
        if (isId(a.guild_id) && Number.isInteger(a.version)) await db(`${table}?guild_id=eq.${a.guild_id}&version=gte.${a.version}`, { method: "PATCH", body: JSON.stringify({ applied_version: a.version }) });
      }
      const seen_at = new Date().toISOString();
      const rows = (req.body?.guilds || []).slice(0, 10).filter((g: any) => isId(g.guild_id))
        .map((g: any) => ({ guild_id: g.guild_id, channels: g.channels, roles: g.roles, current: g.current, seen_at }));
      const saved = rows.length ? await db(`${table}?on_conflict=guild_id`, { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=representation" }, body: JSON.stringify(rows) }) : [];
      return res.json({ pending: saved.filter((r: any) => r.version > r.applied_version).map((r: any) => ({ guild_id: r.guild_id, version: r.version, settings: r.pending })) });
    } catch { return fail(res, 503, "sync unavailable"); }
  });

  const load = async (req: Request, res: Response) => {
    const identity = await guildAuth(req, res);
    if (!identity) return null;
    const guild = identity.guilds.find((g: any) => g.id === req.params.guildId);
    if (!guild?.can_manage) { fail(res, 403, "صلاحية Administrator مطلوبة"); return null; }
    if (!await botInGuild(guild.id, res)) return null;
    const row = (await db(`${table}?guild_id=eq.${encodeURIComponent(guild.id)}&select=*`))?.[0];
    return { guild, row, waiting: Boolean(row && row.version > row.applied_version) };
  };

  app.get("/api/atlas/dashboard/guilds/:guildId/bot", async (req, res) => {
    try {
      const found = await load(req, res);
      if (!found) return;
      const { row, waiting } = found;
      if (!row) return res.json({ linked: false });
      return res.json({ linked: true, online: Date.now() - Date.parse(row.seen_at) < 90_000, waiting, channels: row.channels, roles: row.roles, settings: { ...row.current, ...(waiting ? row.pending : {}) } });
    } catch { return fail(res, 503, "تعذر الوصول لبيانات البوت"); }
  });

  app.post("/api/atlas/dashboard/guilds/:guildId/bot", async (req, res) => {
    if (!sameOrigin(req)) return fail(res, 403, "طلب غير مسموح");
    try {
      const found = await load(req, res);
      if (!found) return;
      const { row, waiting, guild } = found;
      if (!row) return fail(res, 409, "البوت لم يتصل بالموقع بعد");
      const ids = (list: any[]) => new Set<string>((list || []).map((x) => x.id));
      const clean = cleanSettings(req.body?.settings, ids(row.channels), ids(row.roles));
      if (!clean) return fail(res, 400, "قيمة غير صالحة");
      await db(`${table}?guild_id=eq.${guild.id}`, { method: "PATCH", body: JSON.stringify({ pending: { ...(waiting ? row.pending : {}), ...clean }, version: row.version + 1 }) });
      return res.json({ ok: true });
    } catch { return fail(res, 503, "تعذر الحفظ"); }
  });
}
