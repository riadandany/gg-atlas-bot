import { discordFetch } from "./discordCache.js";
import { timingSafeEqual, createHash, randomUUID } from "node:crypto";
import type { Express, Request, Response } from "express";
import { BOT_SETTINGS, type Field } from "../../shared/botSettings.js";
import { DEFAULT_STAFF_SHIFT_SETTINGS } from "../../shared/staffShiftSettings.js";

// Link between the website and the bot. The bot calls /api/atlas/bot/sync; the dashboard reads and writes /bot.
import { THEME_HASHES } from "../../shared/themeHashes.js";
import { planDenial } from "./planAccess.js";

type Deps = {
  db: (path: string, init?: RequestInit) => Promise<any>;
  guildAuth: (req: Request, res: Response) => Promise<any>;
  botInGuild: (id: string, res: Response) => Promise<boolean>;
  sameOrigin: (req: Request) => boolean;
};
const isId = (v: unknown): v is string => typeof v === "string" && /^\d{17,20}$/.test(v);
const FIELDS = new Map<string, Field>(BOT_SETTINGS.sections.flatMap((s) => s.cards.flatMap((c) => [...c.fields, ...(c.toggle ? [c.toggle] : [])])).map((f) => [f.key, f]));
const COLORS = ["primary", "secondary", "success", "danger"];

const short = (v: unknown, max: number) => typeof v === "string" && v.length <= max;
const isPanel = (p: any) => Boolean(p) && short(p.title, 256) && short(p.text, 2000) && (p.image === "" || (short(p.image, 500) && p.image.startsWith("https://"))) && ["menu", "buttons", "embed_buttons"].includes(p.style);
const isTypes = (list: any) => Array.isArray(list) && list.length >= 1 && list.length <= 25 && new Set(list.map((t: any) => t?.key)).size === list.length
  && list.every((t: any) => /^[a-z0-9_]{1,30}$/.test(t?.key) && short(t.name, 80) && t.name.trim() && short(t.emoji, 64) && short(t.desc, 100) && ["primary", "secondary", "success", "danger"].includes(t.color));

const CUSTOM_EMOJI = /^<a?:\w{2,32}:\d{17,20}>$/;
const idOrNull = (v: unknown) => v === null || isId(v);
// The bot cleans panels again (unknown channels and roles are dropped), so this checks shape and size only.
const isPanels = (list: any) => Array.isArray(list) && list.length <= 15 && JSON.stringify(list).length <= 300_000
  && new Set(list.map((p: any) => p?.id)).size === list.length
  && list.every((p: any) => /^[a-z0-9]{1,12}$/.test(p?.id) && short(p.name, 60) && p.name.trim() && ["embed", "blocks"].includes(p.kind) && ["buttons", "menu"].includes(p.style)
    && Array.isArray(p.support_roles) && p.support_roles.length <= 10 && p.support_roles.every(isId)
    && [p.category, p.closed_category, p.log_channel].every(idOrNull)
    && Array.isArray(p.options) && p.options.length >= 1 && p.options.length <= 25 && new Set(p.options.map((o: any) => o?.id)).size === p.options.length
    && p.options.every((o: any) => /^[a-z0-9]{1,12}$/.test(o?.id) && short(o.name, 80) && o.name.trim()));
const isEmojiMap = (v: any) => Boolean(v) && typeof v === "object" && !Array.isArray(v) && Object.keys(v).length <= 40
  && Object.entries(v).every(([k, code]) => /^[a-z0-9_]{1,30}$/.test(k) && typeof code === "string" && CUSTOM_EMOJI.test(code));
/** Keys an older bot would silently drop. */
const NEEDS_NEW_BOT = ["ticket_panels", "ticket_publish", "ticket_support_roles", "ticket_closed_category", "brand_color", "emoji_map"];

type Ids = Set<string>;
export type Lists = { channels: Ids; roles: Ids; voice?: Ids; categories?: Ids };
const whole = (v: unknown, min: number, max: number) => Number.isInteger(v) && Number(v) >= min && Number(v) <= max;

function validField(field: Field, v: any, ids: Lists): boolean {
  if (["channel", "voice", "category", "role"].includes(field.type)) {
    if (v === null) return true;
    const list = field.type === "channel" ? ids.channels : field.type === "role" ? ids.roles : field.type === "voice" ? ids.voice : ids.categories;
    return list ? list.has(v) : false;
  }
  if (field.type === "toggle") return typeof v === "boolean";
  if (field.type === "number") return whole(v, field.min!, field.max!);
  if (field.type === "select") return field.options!.some(([value]) => value === v);
  if (field.type === "textarea") return short(v, field.max!);
  if (field.type === "list") return Array.isArray(v) && v.length <= field.max! && v.every((x) => short(x, 100));
  return Array.isArray(v) && v.length <= field.max! && v.every((r: any) => short(r?.trigger, 100) && r.trigger.trim() && short(r.reply, 1800) && r.reply.trim() && typeof r.exact === "boolean");
}

export function cleanSettings(input: unknown, channels: Ids, roles: Ids, extra: Pick<Lists, "voice" | "categories"> = {}) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const ids: Lists = { channels, roles, ...extra };
  for (const [key, v] of Object.entries(input) as [string, any][]) {
    const field = FIELDS.get(key);
    const ok = field ? validField(field, v, ids)
      : key === "panel" ? isPanel(v)
      : key === "ticket_types" ? isTypes(v)
      : key === "ticket_welcome" ? short(v, 1500)
      : key === "ticket_category" ? v === null || isId(v)
      : key === "ticket_support_role" ? v === null || roles.has(v)
      : key === "ticket_log_channel" || key === "panel_publish" ? v === null || channels.has(v)
      : key === "ticket_panels" ? isPanels(v)
      : key === "ticket_publish" ? Array.isArray(v) && v.length >= 1 && v.length <= 10 && v.every((x) => /^[a-z0-9]{1,12}$/.test(x?.panel) && channels.has(x?.channel)
        && (x.action_id === undefined || (short(x.action_id, 64) && /^[a-zA-Z0-9_-]{16,64}$/.test(x.action_id))))
      : key === "ticket_support_roles" ? Array.isArray(v) && v.length <= 10 && v.every((x) => roles.has(x))
      : key === "ticket_closed_category" ? idOrNull(v)
      : key === "brand_color" ? v === "" || (typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v))
      : key === "emoji_map" ? isEmojiMap(v)
      : key === "disabled_commands" ? Array.isArray(v) && v.length <= 300 && v.every((n) => short(n, 100))
      : key === "welcome_bg" ? v === "" || (short(v, 300_000) && v.startsWith("data:image/jpeg;base64,"))
      : key === "welcome_card" ? Boolean(v) && ["x", "y", "size"].every((k) => whole(v[k], 0, 100)) && typeof v.text === "boolean"
      : key === "ticket_controls" ? Boolean(v) && (v.allow_user_close === undefined || typeof v.allow_user_close === "boolean") && ["claim", "close"].every((k) => { const b = v[k]; return short(b?.label, 40) && b.label.trim() && short(b.emoji, 64) && COLORS.includes(b.color); })
      : key === "giveaway_start" ? Boolean(v) && channels.has(v.channel) && short(v.prize, 150) && v.prize.trim().length >= 2 && whole(v.minutes, 1, 10080) && whole(v.winners, 1, 20)
        && (v.action_id === undefined || (short(v.action_id, 64) && /^[a-zA-Z0-9_-]{16,64}$/.test(v.action_id)))
        && (v.description === undefined || short(v.description, 1000))
        && (v.image === undefined || v.image === "" || (short(v.image, 500) && v.image.startsWith("https://")))
      : key === "send_message" ? Boolean(v) && channels.has(v.channel) && short(v.title, 256) && short(v.text, 2000) && Boolean(v.title.trim() || v.text.trim()) && /^#[0-9a-fA-F]{6}$/.test(v.color) && (v.image === "" || (short(v.image, 500) && v.image.startsWith("https://")))
      : false;
    if (!ok) return null;
  }
  return input as Record<string, unknown>;
}

let appCache: { at: number; list: any[] } = { at: 0, list: [] };
/** The bot's own emojis (the ATLAS pack). A failure must not break the channel pickers. */
async function applicationEmojis(token: string | undefined) {
  if (appCache.list.length && Date.now() - appCache.at < 300_000) return appCache.list;
  try {
    const call = async (path: string) => {
      const r = await discordFetch(`https://discord.com/api/v10/${path}`, { headers: { Authorization: `Bot ${token}` } });
      if (!r.ok) throw new Error(`Discord ${r.status}`);
      return r.json() as Promise<any>;
    };
    const app = await call("applications/@me");
    appCache = { at: Date.now(), list: (await call(`applications/${app.id}/emojis`)).items || [] };
  } catch { /* keep the last good list */ }
  return appCache.list;
}

export function registerBotSync(app: Express, { db, guildAuth, botInGuild, sameOrigin }: Deps) {
  const fail = (res: Response, status: number, error: string) => res.status(status).json({ error, code: "bot_link" });
  const table = "atlas_bot_guilds";

  app.post("/api/atlas/bot/sync", async (req, res) => {
    const secret = process.env.ATLAS_SYNC_SECRET || "";
    const given = Buffer.from(String(req.headers.authorization || ""));
    const wanted = Buffer.from(`Bearer ${secret}`);
    if (secret.length < 32 || given.length !== wanted.length || !timingSafeEqual(given, wanted)) return fail(res, 401, "unauthorized");
    try {
      for (const a of (req.body?.applied || []).slice(0, 10)) {
        if (isId(a.guild_id) && Number.isInteger(a.version) && a.success === true) await db(`${table}?guild_id=eq.${a.guild_id}&version=eq.${a.version}`, { method: "PATCH", body: JSON.stringify({ applied_version: a.version, pending: {} }) });
      }
      const seen_at = new Date().toISOString();
      // The command list is the same for every server, so it lives once on the "global" row.
      if (Array.isArray(req.body?.commands) && req.body.commands.length) await db(`${table}?on_conflict=guild_id`, { method: "POST", headers: { Prefer: "resolution=merge-duplicates" }, body: JSON.stringify([{ guild_id: "global", channels: req.body.commands.slice(0, 300) }]) });
      const rows = (req.body?.guilds || []).slice(0, 10).filter((g: any) => isId(g.guild_id))
        .map((g: any) => ({ guild_id: g.guild_id, channels: g.channels, roles: g.roles, current: g.current, seen_at }));
      const saved = rows.length ? await db(`${table}?on_conflict=guild_id`, { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=representation" }, body: JSON.stringify(rows) }) : [];
      const shared = (await db(`${table}?guild_id=eq.global&select=current`))?.[0]?.current || {};
      let shift_settings: any[] = [];
      const guildIds = [...new Set(saved.map((row: any) => row.guild_id).filter(isId))];
      if (guildIds.length) {
        try {
          const settingsPath = `atlas_staff_shift_settings?guild_id=in.(${guildIds.join(",")})&select=guild_id,config,revision,updated_at`;
          let configured = await db(settingsPath);
          let byGuild = new Map((configured || []).map((row: any) => [row.guild_id, row]));
          const missing = guildIds.filter((guild_id) => !byGuild.has(guild_id));
          if (missing.length) {
            await db("atlas_staff_shift_settings?on_conflict=guild_id", {
              method: "POST",
              headers: { Prefer: "resolution=ignore-duplicates" },
              body: JSON.stringify(missing.map((guild_id) => ({ guild_id, config: DEFAULT_STAFF_SHIFT_SETTINGS }))),
            });
            configured = await db(settingsPath);
            byGuild = new Map((configured || []).map((row: any) => [row.guild_id, row]));
          }
          shift_settings = guildIds.map((guild_id) => {
            const row: any = byGuild.get(guild_id);
            return {
              guild_id,
              settings: row?.config && typeof row.config === "object" && !Array.isArray(row.config) ? row.config : DEFAULT_STAFF_SHIFT_SETTINGS,
              revision: Number.isSafeInteger(Number(row?.revision)) && Number(row?.revision) >= 0 ? Number(row.revision) : 0,
              updated_at: typeof row?.updated_at === "string" ? row.updated_at : null,
            };
          });
        } catch {
          // The additive shifts migration may be applied after this code; never break existing bot sync.
          shift_settings = [];
        }
      }
      return res.json({ global: shared, pending: saved.filter((r: any) => r.version > r.applied_version).map((r: any) => ({ guild_id: r.guild_id, version: r.version, settings: r.pending })), shift_settings });
    } catch { return fail(res, 503, "sync unavailable"); }
  });

  const botAuthorized = (req: Request) => {
    const secret = process.env.ATLAS_SYNC_SECRET || "";
    const given = Buffer.from(String(req.headers.authorization || ""));
    const wanted = Buffer.from(`Bearer ${secret}`);
    return secret.length >= 32 && given.length === wanted.length && timingSafeEqual(given, wanted);
  };
  const rpcError = (res: Response, error: any) => {
    const code = String(error?.code || "");
    const status = code === "P0002" ? 409 : code === "23505" || code === "P0001" ? 409
      : code === "42501" ? 403 : code === "22023" ? 400 : 503;
    return res.status(status).json({ error: status === 409 ? "تعارض في حالة المناوبة؛ حدّث الحالة وحاول مجدداً." : "تعذر تنفيذ عملية المناوبة.", code: code || "shift_storage_unavailable" });
  };

  // Only the bot, authenticated with the existing server-to-server secret, can mutate shift state.
  app.post("/api/atlas/bot/shifts/action", async (req, res) => {
    if (!botAuthorized(req)) return fail(res, 401, "unauthorized");
    const { guild_id, user_id, actor_id, action, event_key, role_owned, role_id } = req.body || {};
    if (![guild_id, user_id, actor_id].every(isId) || !["start", "end", "admin_end", "afk_start", "afk_end", "auto_end", "afk_timeout"].includes(action)
        || typeof event_key !== "string" || !/^[A-Za-z0-9_-]{8,100}$/.test(event_key) || (role_owned !== undefined && typeof role_owned !== "boolean")
        || (role_id !== undefined && role_id !== null && !isId(role_id))) {
      return fail(res, 400, "invalid shift action");
    }
    try {
      const result = await db("rpc/atlas_staff_shift_action", { method: "POST", body: JSON.stringify({
        p_guild_id: guild_id, p_user_id: user_id, p_actor_id: actor_id, p_action: action,
        p_event_key: event_key, p_role_owned: role_owned === true, p_role_id: role_id || null,
      }) });
      return res.json(result);
    } catch (error) { return rpcError(res, error); }
  });

  app.post("/api/atlas/bot/shifts/runtime", async (req, res) => {
    if (!botAuthorized(req)) return fail(res, 401, "unauthorized");
    const guildId = req.body?.guild_id;
    if (!isId(guildId)) return fail(res, 400, "invalid guild id");
    try { return res.json(await db("rpc/atlas_staff_shift_runtime", { method: "POST", body: JSON.stringify({ p_guild_id: guildId }) })); }
    catch (error) { return rpcError(res, error); }
  });

  app.post("/api/atlas/bot/shifts/role-released", async (req, res) => {
    if (!botAuthorized(req)) return fail(res, 401, "unauthorized");
    const { guild_id, shift_id } = req.body || {};
    if (!isId(guild_id) || typeof shift_id !== "string" || !/^[0-9a-f-]{36}$/i.test(shift_id)) return fail(res, 400, "invalid role receipt");
    try {
      const released = await db("rpc/atlas_staff_shift_role_released", { method: "POST", body: JSON.stringify({ p_guild_id: guild_id, p_shift_id: shift_id }) });
      return res.json({ ok: true, released: released === true });
    } catch (error) { return rpcError(res, error); }
  });

  const load = async (req: Request, res: Response) => {
    const identity = await guildAuth(req, res);
    if (!identity) return null;
    const guild = identity.guilds.find((g: any) => g.id === req.params.guildId);
    if (!guild?.can_manage) { fail(res, 403, "صلاحية Administrator مطلوبة"); return null; }
    if (!await botInGuild(guild.id, res)) return null;
    const row = (await db(`${table}?guild_id=eq.${encodeURIComponent(guild.id)}&select=*`))?.[0];
    return { identity, guild, row, waiting: Boolean(row && row.version > row.applied_version) };
  };

  // Channel and role lists come straight from Discord, so the pickers work even while the bot host is offline.
  app.get("/api/atlas/dashboard/guilds/:guildId/resources", async (req, res) => {
    try {
      const identity = await guildAuth(req, res);
      if (!identity) return;
      const guild = identity.guilds.find((g: any) => g.id === req.params.guildId);
      if (!guild?.can_manage) return fail(res, 403, "صلاحية Administrator مطلوبة");
      if (!await botInGuild(guild.id, res)) return;
      const token = process.env.ATLAS_DISCORD_BOT_TOKEN || process.env.DISCORD_BOT_TOKEN;
      const get = async (part: string) => {
        const r = await discordFetch(`https://discord.com/api/v10/guilds/${guild.id}/${part}`, { headers: { Authorization: `Bot ${token}` } });
        if (!r.ok) throw new Error(`Discord ${r.status}`);
        return r.json() as Promise<any[]>;
      };
      const [channels, roles, emojis, appEmojis] = await Promise.all([get("channels"), get("roles"), get("emojis"), applicationEmojis(token)]);
      res.setHeader("Cache-Control", "no-store");
      return res.json({
        channels: channels.filter((c) => [0, 2, 4, 5].includes(c.type)).sort((a, b) => a.position - b.position).map(({ id, name, type }) => ({ id, name, type })),
        roles: roles.filter((r) => r.id !== guild.id && !r.managed).sort((a, b) => b.position - a.position).map(({ id, name }) => ({ id, name })),
        emojis: [...appEmojis, ...emojis].map(({ id, name, animated }) => ({ id, name, animated: Boolean(animated) })),
      });
    } catch { return fail(res, 503, "تعذر جلب القنوات والرتب من Discord"); }
  });

  // The bot's name, avatar and bio inside one server only.
  app.post("/api/atlas/dashboard/guilds/:guildId/identity", async (req, res) => {
    if (!sameOrigin(req)) return fail(res, 403, "طلب غير مسموح");
    try {
      const identity = await guildAuth(req, res);
      if (!identity) return;
      const guild = identity.guilds.find((g: any) => g.id === req.params.guildId);
      if (!guild?.can_manage) return fail(res, 403, "صلاحية Administrator مطلوبة");
      if (!await botInGuild(guild.id, res)) return;
      const { nick, bio, avatar, banner } = req.body || {};
      // Untouched theme files count as themes; anything else is a manual change.
      const used = ["identity"];
      if (nick || bio) used.push("identity_manual");
      for (const image of [avatar, banner]) if (typeof image === "string") {
        const hash = createHash("sha256").update(Buffer.from(image.split(",")[1] || "", "base64")).digest("hex");
        const isTheme = THEME_HASHES.has(hash)
          || Boolean((await db(`atlas_bot_themes?or=(avatar_hash.eq.${hash},banner_hash.eq.${hash})&hidden=is.false&select=id&limit=1`).catch(() => []))?.length);
        used.push(isTheme ? "identity_themes" : "identity_manual");
      }
      const locked = await planDenial(db, identity, used);
      if (locked) return fail(res, 403, locked);
      const text = (v: unknown, max: number) => v === undefined || v === null || (typeof v === "string" && v.length <= max);
      const image = (v: unknown, max: number) => v === undefined || v === null || (typeof v === "string" && v.length < max && /^data:image\/(png|jpeg|gif);base64,/.test(v));
      if (!image(banner, 400_000)) return fail(res, 400, "صورة البانر غير صالحة أو كبيرة");
      if (!text(nick, 32) || !text(bio, 190) || !(avatar === undefined || avatar === null || (typeof avatar === "string" && avatar.length < 90_000 && /^data:image\/(png|jpeg|gif);base64,/.test(avatar)))) return fail(res, 400, "قيمة غير صالحة");
      const r = await discordFetch(`https://discord.com/api/v10/guilds/${guild.id}/members/@me`, {
        method: "PATCH", headers: { Authorization: `Bot ${process.env.ATLAS_DISCORD_BOT_TOKEN || process.env.DISCORD_BOT_TOKEN}`, "Content-Type": "application/json" },
        body: JSON.stringify({ nick, bio, avatar, banner }),
      });
      if (!r.ok) return fail(res, 502, r.status === 429 ? "محاولات كثيرة، انتظر قليلاً" : r.status === 400 ? "رفض Discord الصورة أو أنك غيرتها مرات كثيرة، جرّب بعد قليل" : r.status === 403 ? "البوت يحتاج صلاحية تغيير اللقب" : `رفض Discord الطلب (${r.status})`);
      return res.json({ ok: true });
    } catch { return fail(res, 503, "تعذر الوصول إلى Discord"); }
  });

  app.get("/api/atlas/dashboard/guilds/:guildId/emergency", async (req, res) => {
    try {
      const found = await load(req, res);
      if (!found) return;
      const { row } = found;
      res.setHeader("Cache-Control", "no-store");
      return res.json({
        active: Boolean(row?.current?.emergency_active),
        pending_action: row?.version > row?.applied_version ? (row?.pending?.emergency_action || null) : null,
        result: row?.current?.emergency_result || null,
      });
    } catch { return fail(res, 503, "تعذر تحميل حالة الطوارئ"); }
  });

  app.post("/api/atlas/dashboard/guilds/:guildId/emergency", async (req, res) => {
    if (!sameOrigin(req)) return fail(res, 403, "طلب غير مسموح");
    try {
      const found = await load(req, res);
      if (!found) return;
      const { row, waiting, guild } = found;
      if (!row) return fail(res, 409, "البوت لم يتصل بالموقع بعد");
      const action = req.body?.action;
      if (action !== "on" && action !== "off") return fail(res, 400, "إجراء الطوارئ غير صالح");
      if (waiting) return fail(res, 409, "توجد دفعة إعدادات قيد التطبيق؛ انتظر إقرار البوت قبل طلب الطوارئ");
      if (action === "on" && row.current?.emergency_active) return fail(res, 409, "وضع الطوارئ مفعّل بالفعل");
      if (action === "off" && !row.current?.emergency_active) return fail(res, 409, "وضع الطوارئ غير مفعّل");
      const pending = { ...(waiting ? row.pending : {}), emergency_action: action, emergency_reason: "طوارئ من لوحة ATLAS" };
      await db(`${table}?guild_id=eq.${guild.id}`, { method: "PATCH", body: JSON.stringify({ pending, version: row.version + 1 }) });
      res.setHeader("Cache-Control", "no-store");
      return res.json({ ok: true, pending_action: action });
    } catch { return fail(res, 503, "تعذر إرسال طلب الطوارئ"); }
  });

  app.get("/api/atlas/dashboard/guilds/:guildId/bot", async (req, res) => {
    try {
      const found = await load(req, res);
      if (!found) return;
      const { row, waiting } = found;
      if (!row) return res.json({ linked: false });
      const commands = (await db(`${table}?guild_id=eq.global&select=channels`))?.[0]?.channels || [];
      return res.json({ commands, linked: true, online: Date.now() - Date.parse(row.seen_at) < 90_000, waiting, channels: row.channels, roles: row.roles, settings: { ...row.current, ...(waiting ? row.pending : {}) } });
    } catch { return fail(res, 503, "تعذر الوصول لبيانات البوت"); }
  });

  app.post("/api/atlas/dashboard/guilds/:guildId/bot", async (req, res) => {
    if (!sameOrigin(req)) return fail(res, 403, "طلب غير مسموح");
    try {
      const found = await load(req, res);
      if (!found) return;
      const { identity, row, waiting, guild } = found;
      if (!row) return fail(res, 409, "البوت لم يتصل بالموقع بعد");
      // The dashboard hides locked features; this is what actually enforces it.
      const locked = await planDenial(db, identity, Object.keys(req.body?.settings || {}));
      if (locked) return fail(res, 403, locked);
      const ids = (list: any[]) => new Set<string>((list || []).map((x) => x.id));
      // Older bots send text channels only, without a type.
      const typed = (...types: number[]) => ids((row.channels || []).filter((c: any) => types.includes(c.type ?? 0)));
      // One-shot actions wait for a bot that knows them, instead of firing unexpectedly later.
      const wanted = req.body?.settings || {};
      if (NEEDS_NEW_BOT.some((key) => key in wanted) && !Array.isArray(row.current?.ticket_panels)) return fail(res, 409, "ملفات البوت المشغّلة قديمة. حدّثها وأعد تشغيل البوت، لم يُحفظ شيء");
      if (("giveaway_start" in wanted || "send_message" in wanted) && (Date.now() - Date.parse(row.seen_at) > 90_000 || (row.current?.schema || 0) < 2)) return fail(res, 409, "البوت غير متصل أو يحتاج تحديثاً، لم يُرسل شيء");
      const clean = cleanSettings(wanted, typed(0, 5), ids(row.roles), { voice: typed(2), categories: typed(4) });
      if (!clean) return fail(res, 400, "قيمة غير صالحة");
      const queued = { ...clean };
      if ("giveaway_start" in queued) {
        const giveaway = queued.giveaway_start as Record<string, unknown>;
        queued.giveaway_start = { ...giveaway, action_id: typeof giveaway.action_id === "string" ? giveaway.action_id : randomUUID() };
      }
      if (Array.isArray(queued.ticket_publish)) {
        queued.ticket_publish = (queued.ticket_publish as Record<string, unknown>[]).map((item) => ({
          ...item,
          action_id: typeof item.action_id === "string" ? item.action_id : randomUUID(),
        }));
      }
      const pending: Record<string, unknown> = { ...(waiting ? row.pending : {}), ...queued };
      // Two sends before the bot's next sync must both happen.
      if (queued.ticket_publish) pending.ticket_publish = [...((waiting && row.pending?.ticket_publish) || []), ...(queued.ticket_publish as unknown[])].slice(-10);
      await db(`${table}?guild_id=eq.${guild.id}`, { method: "PATCH", body: JSON.stringify({ pending, version: row.version + 1 }) });
      return res.json({ ok: true });
    } catch { return fail(res, 503, "تعذر الحفظ"); }
  });
}

const CONFIG: Record<string, (v: string) => boolean> = {
  presence_type: (v) => ["watching", "playing", "listening", "competing"].includes(v),
  status: (v) => ["online", "idle", "dnd", "invisible"].includes(v),
  presence_text: (v) => v.length <= 128,
  join_title: (v) => v.length <= 200,
  join_text: (v) => v.length <= 1500,
  join_image: (v) => v === "" || (v.length <= 500 && v.startsWith("https://")),
};

/** Owner tools: the bot's global profile, its status and the message sent to whoever adds it. */
export function registerBotAdmin(app: Express, { db, auth, allow, sameOrigin }: { db: Deps["db"]; auth: any; allow: (p: any) => any; sameOrigin: Deps["sameOrigin"] }) {
  const discord = (path: string, body?: object) => fetch(`https://discord.com/api/v10/${path}`, {
    method: body ? "PATCH" : "GET",
    headers: { Authorization: `Bot ${process.env.ATLAS_DISCORD_BOT_TOKEN || process.env.DISCORD_BOT_TOKEN}`, "Content-Type": "application/json" },
    body: body && JSON.stringify(body),
  });
  const saved = async () => (await db("atlas_bot_guilds?guild_id=eq.global&select=current"))?.[0]?.current || {};

  app.get("/api/atlas/admin/bot-profile", auth, allow("settings:read"), async (_req, res) => {
    try {
      const [user, application, config] = await Promise.all([discord("users/@me").then((r) => r.json()), discord("applications/@me").then((r) => r.json()), saved()]);
      return res.json({ username: user.username || "", avatarUrl: user.avatar ? `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.png?size=256` : "", bannerUrl: user.banner ? `https://cdn.discordapp.com/banners/${user.id}/${user.banner}.png?size=600` : "", description: application.description || "", config });
    } catch { return res.status(503).json({ error: "تعذر تحميل بيانات البوت" }); }
  });

  app.post("/api/atlas/admin/bot-profile", auth, allow("settings:write"), async (req, res) => {
    const bad = (status: number, error: string) => res.status(status).json({ error });
    if (!sameOrigin(req)) return bad(403, "طلب غير مسموح");
    const { username, avatar, banner, description, config } = req.body || {};
    if (username !== undefined && !(typeof username === "string" && username.length >= 2 && username.length <= 32)) return bad(400, "الاسم من 2 إلى 32 حرفاً");
    if (avatar !== undefined && !(typeof avatar === "string" && avatar.length < 90_000 && /^data:image\/(png|jpeg);base64,/.test(avatar))) return bad(400, "صورة غير صالحة");
    if (banner !== undefined && !(typeof banner === "string" && banner.length < 600_000 && /^data:image\/(png|jpeg);base64,/.test(banner))) return bad(400, "صورة البنر غير صالحة");
    if (description !== undefined && !(typeof description === "string" && description.length <= 400)) return bad(400, "الوصف حتى 400 حرف");
    if (config !== undefined && !Object.entries(config || {}).every(([k, v]) => typeof v === "string" && Object.hasOwn(CONFIG, k) && CONFIG[k](v))) return bad(400, "إعداد غير صالح");
    try {
      if (username !== undefined || avatar !== undefined || banner !== undefined) {
        const r = await discord("users/@me", { username, avatar, banner });
        if (!r.ok) return bad(502, "رفض Discord الاسم أو الصورة أو البنر (الاسم يتغير مرتين بالساعة فقط)");
      }
      if (description !== undefined && !(await discord("applications/@me", { description })).ok) return bad(502, "رفض Discord الوصف");
      if (config !== undefined) await db("atlas_bot_guilds?on_conflict=guild_id", { method: "POST", headers: { Prefer: "resolution=merge-duplicates" }, body: JSON.stringify([{ guild_id: "global", current: { ...(await saved()), ...config } }]) });
      return res.json({ ok: true });
    } catch { return bad(503, "تعذر الحفظ"); }
  });
}
