import { discordFetch } from "./discordCache.js";
import { registerThemes } from "./atlasThemes.js";
import { registerBotAdmin, registerBotSync } from "./atlasBotSync.js";
import { registerAtlasMedia } from "./atlasMedia.js";
import { registerAtlasTemplates } from "./atlasTemplates.js";
import { registerAtlasStore } from "./atlasStore.js";
import { registerAtlasStoreOrders } from "./atlasStoreOrders.js";
import { registerServerManage } from "./atlasServerManage.js";
import { registerAtlasStaffShifts } from "./atlasStaffShifts.js";
import { registerAtlasGuildSites } from "./atlasGuildSites.js";
import { registerAtlasKnowledge } from "./atlasKnowledge.js";
import { registerAtlasTeamOperations } from "./atlasTeamOperations.js";
import { ADMIN_PERMISSION_VALUES, PAGE_GRANT_MARKER, PAGE_PERMISSION_VALUES, pageForAdminRequest } from "./atlasAdminPermissions.js";
import { createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync, randomBytes, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
import type { Express, Request, Response, NextFunction } from "express";
import { parse as parseCookie } from "cookie";

const COOKIE = "atlas_admin";
const MAX_AGE = 60 * 60 * 3;
const permissions = ADMIN_PERMISSION_VALUES;
type Permission = (typeof permissions)[number];
type Admin = {
  id: string;
  username: string;
  password_hash: string;
  role: "owner" | "admin" | "editor" | "analyst";
  permissions: Permission[];
  is_active: boolean;
  must_change_password: boolean;
  last_login_at?: string;
};

const base = () => (process.env.SUPABASE_URL || "").replace(/\/$/, "");
const service = () => process.env.SUPABASE_SERVICE_ROLE_KEY || "";

function codeRecoveryKey() {
  const masterKey = service();
  if (!masterKey) throw new Error("Server key unavailable for code recovery");
  return Buffer.from(hkdfSync("sha256", masterKey, "atlas-code-recovery-v1", "atlas-subscription-codes", 32));
}

function encryptRecoverableCode(code: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", codeRecoveryKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(code, "utf8"), cipher.final()]);
  return `v1.${iv.toString("base64url")}.${cipher.getAuthTag().toString("base64url")}.${ciphertext.toString("base64url")}`;
}

function decryptRecoverableCode(payload: string) {
  const [version, encodedIv, encodedTag, encodedCiphertext] = payload.split(".");
  if (version !== "v1" || !encodedIv || !encodedTag || !encodedCiphertext) throw new Error("Invalid encrypted code format");
  const decipher = createDecipheriv("aes-256-gcm", codeRecoveryKey(), Buffer.from(encodedIv, "base64url"));
  decipher.setAuthTag(Buffer.from(encodedTag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(encodedCiphertext, "base64url")), decipher.final()]).toString("utf8");
}

class SupabaseRestError extends Error {
  constructor(readonly status: number, readonly code: string, readonly upstreamMessage = "") {
    super(`Supabase REST request failed (${status}${code ? ` ${code}` : ""})`);
    this.name = "SupabaseRestError";
  }
}

function adminLoginFailure(error: unknown) {
  const dbError = error instanceof SupabaseRestError ? error : null;
  if (dbError?.code === "42501" || dbError?.status === 403) {
    return { status: 503, code: "database_permissions", error: "اتصل الخادم بـ Supabase، لكن صلاحيات جداول ATLAS غير ممنوحة. شغّل ملف supabase/atlas_api_grants_fix.sql في SQL Editor ثم أعد المحاولة." };
  }
  if (["42P01", "PGRST205", "PGRST204"].includes(dbError?.code || "")) {
    return { status: 503, code: "database_schema_missing", error: "تعذر العثور على جداول أو أعمدة ATLAS المطلوبة. شغّل مخطط supabase/supabase_schema.sql في مشروع Supabase المرتبط بهذا النشر." };
  }
  if (dbError?.code === "42703") {
    return { status: 503, code: "database_schema_outdated", error: "بنية جداول ATLAS قديمة أو ينقصها عمود مطلوب. أعد تشغيل مخطط supabase/supabase_schema.sql ثم أعد المحاولة." };
  }
  if (dbError?.status === 401 || dbError?.code === "PGRST301") {
    return { status: 503, code: "service_key_rejected", error: "رفض Supabase المفتاح الخادمي. تحقق من SUPABASE_URL وSUPABASE_SERVICE_ROLE_KEY في بيئة Vercel الحالية ثم أعد النشر." };
  }
  if (error instanceof TypeError) {
    return { status: 503, code: "supabase_unreachable", error: "تعذر الوصول إلى Supabase. تحقق من SUPABASE_URL واتصال مشروع Supabase، ثم أعد المحاولة." };
  }
  return { status: 503, code: "admin_login_unavailable", error: "تعذر إكمال تسجيل الدخول إلى لوحة الإدارة. راجع سجل Vercel Functions للطلب الأخير، وتأكد من إعداد متغيرات Supabase الخادمية." };
}

function scrypt(password: string, salt: Buffer, length: number, options: { N: number; r: number; p: number; maxmem?: number }) {
  return new Promise<Buffer>((resolve, reject) => {
    scryptCallback(password, salt, length, { ...options, maxmem: options.maxmem ?? 64 * 1024 * 1024 }, (error, key) => {
      if (error) reject(error);
      else resolve(key as Buffer);
    });
  });
}

function cfg(res: Response) {
  if (!base() || !process.env.SUPABASE_ANON_KEY) {
    res.status(503).json({ error: "إعداد Supabase غير مكتمل" });
    return;
  }
  res.json({ url: base(), anonKey: process.env.SUPABASE_ANON_KEY });
}

async function db(path: string, init: RequestInit = {}) {
  if (!base() || !service()) throw new Error("تعذر الاتصال بإعدادات Supabase الخادمية.");
  const headers = new Headers(init.headers);
  headers.set("apikey", service());
  headers.set("Authorization", `Bearer ${service()}`);
  headers.set("Content-Type", "application/json");
  const response = await fetch(`${base()}/rest/v1/${path}`, { ...init, headers });
  const text = await response.text();
  if (!response.ok) {
    let code = "";
    let message = "";
    try { const error = JSON.parse(text); code = String(error?.code || ""); message = String(error?.message || ""); } catch { /* response was not JSON */ }
    throw new SupabaseRestError(response.status, code, message);
  }
  return text ? JSON.parse(text) : null;
}

async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const hash = await scrypt(password, salt, 64, { N: 32768, r: 8, p: 1 });
  return `scrypt$32768$${salt.toString("hex")}$${hash.toString("hex")}`;
}

async function verifyPassword(password: string, stored: string) {
  try {
    const [algorithm, n, saltHex, hashHex] = stored.split("$");
    if (algorithm !== "scrypt" || n !== "32768" || !saltHex || !hashHex) return false;
    const hash = await scrypt(password, Buffer.from(saltHex, "hex"), 64, { N: 32768, r: 8, p: 1 });
    const expected = Buffer.from(hashHex, "hex");
    return hash.length === expected.length && timingSafeEqual(hash, expected);
  } catch {
    return false;
  }
}

function sign(payload: string) {
  return createHmac("sha256", service()).update(payload).digest("base64url");
}

function token(admin: Admin) {
  const data = Buffer.from(JSON.stringify({ id: admin.id, exp: Date.now() + MAX_AGE * 1000 })).toString("base64url");
  return `${data}.${sign(data)}`;
}

function current(req: Request): { id: string } | null {
  const raw = parseCookie(req.headers.cookie || "")[COOKIE];
  if (!raw) return null;
  const [data, signature] = raw.split(".");
  if (!data || !signature) return null;
  const expected = Buffer.from(sign(data));
  const actual = Buffer.from(signature);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;
  try {
    const payload = JSON.parse(Buffer.from(data, "base64url").toString()) as { id?: string; exp?: number };
    return typeof payload.id === "string" && Number(payload.exp) > Date.now() ? { id: payload.id } : null;
  } catch {
    return null;
  }
}

function sameOrigin(req: Request) {
  const origin = req.get("origin");
  const host = String(req.headers["x-forwarded-host"] || req.headers.host || "")
    .split(",")[0]
    .trim()
    .toLowerCase();
  if (!origin || !host) return false;
  try {
    return new URL(origin).host.toLowerCase() === host;
  } catch {
    return false;
  }
}

function secureCookie(req: Request) {
  const host = String(req.headers["x-forwarded-host"] || req.headers.host || "").split(",")[0].trim();
  const protocol = String(req.headers["x-forwarded-proto"] || "").split(",")[0].trim().toLowerCase();
  const localHttp = /^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(host) && protocol !== "https";
  const secure = !localHttp;
  return { httpOnly: true, secure, sameSite: (secure ? "none" : "lax") as "none" | "lax", path: "/", maxAge: MAX_AGE * 1000 };
}

const loginBuckets = new Map<string, { count: number; startedAt: number }>();

async function auth(req: Request, res: Response, next: NextFunction) {
  try {
    const session = current(req);
    if (!session) return res.status(401).json({ error: "يلزم تسجيل الدخول" });
    const users = await db(
      `admin_users?id=eq.${encodeURIComponent(session.id)}&select=id,username,role,permissions,is_active,must_change_password,last_login_at`
    );
    const admin = users?.[0] as Admin | undefined;
    if (!admin?.is_active) return res.status(403).json({ error: "الحساب غير نشط" });
    if (
      admin.must_change_password &&
      !req.path.endsWith("/admin/me") &&
      !req.path.endsWith("/admin/password")
    ) {
      return res.status(428).json({ error: "غيّر كلمة المرور المؤقتة أولاً.", code: "password_reset_required" });
    }
    (req as Request & { admin?: Admin }).admin = admin;
    return next();
  } catch {
    return res.status(503).json({ error: "تعذر التحقق من الجلسة" });
  }
}

function allow(permission: Permission) {
  return (req: Request, res: Response, next: NextFunction) => {
    const admin = (req as Request & { admin?: Admin }).admin;
    const grants = admin?.permissions || [];
    const pageMode = grants.includes(PAGE_GRANT_MARKER);
    const page = pageForAdminRequest(req.path, req.method);
    const granted = admin?.role === "owner" || (pageMode
      ? (Array.isArray(page) ? page.some((id) => grants.includes(`page:${id}` as Permission)) : Boolean(page && grants.includes(`page:${page}` as Permission)))
      : grants.includes(permission));
    return granted ? next() : res.status(403).json({ error: "لا تملك الصلاحية لهذه العملية" });
  };
}

function ownerOnly(req: Request, res: Response, next: NextFunction) {
  const admin = (req as Request & { admin?: Admin }).admin;
  return admin?.role === "owner" ? next() : res.status(403).json({ error: "إدارة الحسابات ومنح الصلاحيات متاحة لمالك الموقع فقط." });
}

async function audit(admin: Pick<Admin, "id">, action: string, targetType: string, targetId: string) {
  try {
    await db("audit_logs", {
      method: "POST",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({ actor_admin_id: admin.id, action, target_type: targetType, target_id: targetId }),
    });
  } catch {
    // Audit failure must not leak credentials or break the completed action.
  }
}

const ATLAS_GUILD_ID = "1581042817529155594";
const ATLAS_POST_CHANNEL_ID = "1582027050678747239";

function canonical(value: any): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(",")}}`;
  return JSON.stringify(value);
}
function validSnowflake(value: unknown): value is string { return typeof value === "string" && /^[0-9]{17,20}$/.test(value); }

type DiscordGuild = { id: string; name: string; icon: string | null; banner?: string | null; owner: boolean; is_administrator: boolean; can_manage: boolean; approximate_member_count?: number };
type AtlasBotPresence = "present" | "absent" | "unavailable" | "not_applicable";

function hasGuildAdministratorPermission(value: unknown): boolean {
  if (typeof value !== "string" && typeof value !== "number" && typeof value !== "bigint") return false;
  if (typeof value === "number" && (!Number.isSafeInteger(value) || value < 0)) return false;
  try { const bits = BigInt(String(value)); return bits >= 0n && (bits & 8n) === 8n; } catch { return false; }
}

function identityDiscordId(user: any): string | null {
  const identity = Array.isArray(user?.identities)
    ? user.identities.find((item: any) => item?.provider === "discord")
    : null;
  const candidates = [identity?.identity_data?.sub, identity?.identity_data?.provider_id, identity?.provider_id, user?.user_metadata?.provider_id];
  return candidates.find((value) => typeof value === "string" && value.length > 0) || null;
}

function sanitizeNotificationHtml(value: unknown): string {
  if (typeof value !== "string" || value.length > 12000) return "";
  // Rebuild every allowed tag from scratch: nothing the sender typed inside a tag is copied as is.
  return value
    .replace(/<(script|style|iframe|object|svg|math)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .split(/(<[^<>]*>)/)
    .map((part, index) => {
      if (index % 2 === 0) return part.replace(/</g, "&lt;").replace(/>/g, "&gt;");
      const match = part.match(/^<(\/?)(p|br|strong|b|em|i|u|ul|ol|li|a|span)(?![\w-])([\s\S]*)>$/i);
      if (!match) return "";
      const [, closing, name, attributes] = match;
      const tag = name.toLowerCase();
      if (closing) return `</${tag}>`;
      let safe = "";
      const href = tag === "a" && attributes.match(/\shref\s*=\s*"((?:https?:\/\/|\/(?![\/\\]))[^"\s\\<>]*)"/i)?.[1];
      if (href) safe += ` href="${href}" rel="noopener noreferrer" target="_blank"`;
      const style = (attributes.match(/\sstyle\s*=\s*"([^"]*)"/i)?.[1] || "").split(";").map((rule) => rule.trim())
        .filter((rule) => /^(font-family|font-size):\s*(Arial|Georgia|Tahoma|Verdana|Inter|Cairo|serif|sans-serif|(1\d|2[0-8])px)$/i.test(rule)).join(";");
      if (style) safe += ` style="${style}"`;
      return `<${tag}${safe}>`;
    })
    .join("");
}

function noStore(res: Response) {
  res.setHeader("Cache-Control", "no-store, private");
  res.setHeader("Pragma", "no-cache");
}

type DiscordGuildListResult = { status: number; attempts: number; guilds?: unknown; retryAfterSeconds?: number; networkError?: boolean };
const discordGuildInflight = new Map<string, Promise<DiscordGuildListResult>>();

async function fetchDiscordGuildList(providerToken: string): Promise<DiscordGuildListResult> {
  // Coalesce only concurrent guild-list calls for the same short-lived OAuth token.
  // The key is a one-way digest; neither the token nor user/guild data is logged.
  const key = createHash("sha256").update(providerToken).digest("hex");
  const existing = discordGuildInflight.get(key);
  if (existing) return existing;
  const request = (async (): Promise<DiscordGuildListResult> => {
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const response = await discordFetch("https://discord.com/api/v10/users/@me/guilds", {
          headers: { Authorization: `Bearer ${providerToken}` },
          signal: AbortSignal.timeout(6500),
        });
        if (response.ok) {
          const guilds = await response.json().catch(() => null);
          return { status: response.status, attempts: attempt, guilds };
        }
        const rawRetryAfter = Number(response.headers.get("retry-after") || 0);
        const retryAfterSeconds = Number.isFinite(rawRetryAfter) && rawRetryAfter > 0 ? rawRetryAfter : undefined;
        const transient = response.status === 429 || [502, 503, 504].includes(response.status);
        const waitMs = response.status === 429 ? Math.ceil((retryAfterSeconds ?? 0.35) * 1000) : 300;
        if (attempt === 1 && transient && waitMs <= 750) {
          await new Promise((resolve) => setTimeout(resolve, Math.max(150, waitMs)));
          continue;
        }
        return { status: response.status, attempts: attempt, retryAfterSeconds };
      } catch {
        if (attempt === 1) {
          await new Promise((resolve) => setTimeout(resolve, 250));
          continue;
        }
        return { status: 0, attempts: attempt, networkError: true };
      }
    }
    return { status: 0, attempts: 2, networkError: true };
  })();
  discordGuildInflight.set(key, request);
  try {
    return await request;
  } finally {
    if (discordGuildInflight.get(key) === request) discordGuildInflight.delete(key);
  }
}

async function dashboardUserAuth(req: Request, res: Response, recordLogin = false): Promise<{ userId: string; discordId: string | null } | null> {
  noStore(res);
  const match = (req.get("authorization") || "").match(/^Bearer\s+(\S+)$/i);
  if (!match) { res.status(401).json({ error: "Sign in to ATLAS to continue", code: "auth_required" }); return null; }
  if (!base() || !process.env.SUPABASE_ANON_KEY) { res.status(503).json({ error: "Authentication service unavailable", code: "auth_unavailable" }); return null; }
  try {
    const response = await fetch(`${base()}/auth/v1/user`, { headers: { apikey: process.env.SUPABASE_ANON_KEY, Authorization: `Bearer ${match[1]}` } });
    if (response.status === 401 || response.status === 403) { res.status(401).json({ error: "ATLAS session expired; sign in again", code: "invalid_access_token" }); return null; }
    if (!response.ok) { res.status(503).json({ error: "Authentication service unavailable", code: "auth_unavailable" }); return null; }
    const user = await response.json();
    if (typeof user?.id !== "string") { res.status(401).json({ error: "Invalid ATLAS session", code: "invalid_access_token" }); return null; }
    const discordId = identityDiscordId(user);
    const profiles = await db(`atlas_discord_users?user_id=eq.${encodeURIComponent(user.id)}&select=is_banned,ban_reason`);
    if (profiles?.[0]?.is_banned) { res.status(403).json({ error: profiles[0].ban_reason || "تم إيقاف هذا الحساب عن استخدام ATLAS.", code: "account_banned" }); return null; }
    if (recordLogin) {
      if (!discordId) { res.status(403).json({ error: "اربط حساب Discord لاستخدام ATLAS.", code: "discord_identity_missing" }); return null; }
      const identity = Array.isArray(user.identities) ? user.identities.find((item: any) => item?.provider === "discord") : null;
      const data = identity?.identity_data || {};
      const metadata = user.user_metadata || {};
      const username = String(data.user_name || data.username || metadata.user_name || metadata.username || metadata.name || "Discord user").slice(0, 100);
      const displayName = String(data.full_name || data.global_name || metadata.full_name || metadata.name || username).slice(0, 100);
      const avatarUrl = String(data.avatar_url || metadata.avatar_url || metadata.picture || "").slice(0, 500);
      await db("atlas_discord_users?on_conflict=user_id", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=representation" }, body: JSON.stringify({ user_id: user.id, discord_id: discordId, username, display_name: displayName, avatar_url: avatarUrl, last_login_at: new Date().toISOString() }) });
    }
    return { userId: user.id, discordId };
  } catch { res.status(503).json({ error: "Unable to reach authentication service", code: "upstream_unavailable" }); return null; }
}

async function dashboardGuildAuth(req: Request, res: Response): Promise<{ guilds: DiscordGuild[]; userId: string; discordId: string } | null> {
  noStore(res);
  const authorization = req.get("authorization") || "";
  const match = authorization.match(/^Bearer\s+(\S+)$/i);
  const providerToken = req.get("x-discord-provider-token");
  if (!match || !providerToken) {
    res.status(401).json({ error: "Authentication required", code: "auth_required" });
    return null;
  }
  if (!base() || !process.env.SUPABASE_ANON_KEY) {
    res.status(503).json({ error: "Authentication service unavailable", code: "auth_unavailable" });
    return null;
  }
  try {
    const userResponse = await fetch(`${base()}/auth/v1/user`, {
      headers: { apikey: process.env.SUPABASE_ANON_KEY, Authorization: `Bearer ${match[1]}` },
    });
    if (userResponse.status === 401 || userResponse.status === 403) {
      res.status(401).json({ error: "Invalid Supabase access token", code: "invalid_access_token" });
      return null;
    }
    if (!userResponse.ok) {
      res.status(503).json({ error: "Authentication service unavailable", code: "auth_unavailable" });
      return null;
    }
    const user = await userResponse.json();
    const discordResponse = await discordFetch("https://discord.com/api/v10/users/@me", {
      headers: { Authorization: `Bearer ${providerToken}` },
    });
    if (discordResponse.status === 401) {
      res.status(401).json({ error: "Reconnect your Discord account", code: "discord_reauth_required" });
      return null;
    }
    if (!discordResponse.ok) {
      res.status(503).json({ error: "Discord identity service unavailable", code: "discord_unavailable" });
      return null;
    }
    const discordUser = await discordResponse.json();
    const expectedId = identityDiscordId(user);
    if (!expectedId || discordUser?.id !== expectedId) {
      res.status(403).json({ error: "Discord account does not match the signed-in user", code: "discord_identity_mismatch" });
      return null;
    }
    if (typeof user?.id !== "string") {
      res.status(401).json({ error: "Invalid Supabase access token", code: "invalid_access_token" });
      return null;
    }
    const avatarUrl = typeof discordUser.avatar === "string"
      ? `https://cdn.discordapp.com/avatars/${encodeURIComponent(discordUser.id)}/${encodeURIComponent(discordUser.avatar)}.${discordUser.avatar.startsWith("a_") ? "gif" : "png"}?size=256`
      : `https://cdn.discordapp.com/embed/avatars/${/^\d+$/.test(discordUser.id) ? Number((BigInt(discordUser.id) >> 22n) % 6n) : 0}.png`;
    const username = String(discordUser.username || "Discord user").slice(0, 100);
    const displayName = String(discordUser.global_name || discordUser.username || "Discord user").slice(0, 100);
    try {
      const profile = await db("atlas_discord_users?on_conflict=user_id", {
        method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=representation" },
        body: JSON.stringify({ user_id: user.id, discord_id: discordUser.id, username, display_name: displayName, avatar_url: avatarUrl, last_login_at: new Date().toISOString() }),
      });
      if (profile?.[0]?.is_banned) {
        res.status(403).json({ error: profile[0].ban_reason || "تم إيقاف هذا الحساب عن استخدام ATLAS.", code: "account_banned" });
        return null;
      }
    } catch {
      res.status(503).json({ error: "تعذر حفظ لقطة حساب Discord. شغّل ترحيل مستخدمي ATLAS والإشعارات.", code: "profile_storage_unavailable" });
      return null;
    }
    const guildResult = await fetchDiscordGuildList(providerToken);
    if (guildResult.status === 401) {
      res.status(401).json({ error: "Reconnect your Discord account", code: "discord_reauth_required" });
      return null;
    }
    if (!Array.isArray(guildResult.guilds)) {
      const code = guildResult.status === 429 ? "discord_rate_limited" : "discord_unavailable";
      console.warn("ATLAS Discord guild list unavailable", { status: guildResult.status, attempts: guildResult.attempts, code });
      res.status(503).json({
        error: "تعذر تحديث قائمة السيرفرات من Discord مؤقتاً.",
        code,
        upstream_status: guildResult.status || null,
        attempts: guildResult.attempts,
        ...(guildResult.retryAfterSeconds ? { retry_after_seconds: Math.ceil(guildResult.retryAfterSeconds) } : {}),
      });
      return null;
    }
    const guilds = guildResult.guilds;
    const safeGuilds = guilds.filter((guild) => typeof guild?.id === "string" && typeof guild?.name === "string").map((guild) => {
      const owner = guild.owner === true;
      const isAdministrator = hasGuildAdministratorPermission(guild.permissions);
      return {
        id: guild.id, name: guild.name, icon: typeof guild.icon === "string" ? guild.icon : null,
        ...(typeof guild.banner === "string" ? { banner: guild.banner } : {}),
        owner, is_administrator: isAdministrator, can_manage: owner || isAdministrator,
        ...(Number.isFinite(guild.approximate_member_count) ? { approximate_member_count: guild.approximate_member_count } : {}),
      };
    });
    if (typeof user?.id !== "string") {
      res.status(401).json({ error: "Invalid Supabase access token", code: "invalid_access_token" });
      return null;
    }
    return { guilds: safeGuilds, userId: user.id, discordId: discordUser.id };
  } catch {
    res.status(503).json({ error: "Unable to reach authentication or Discord services", code: "upstream_unavailable" });
    return null;
  }
}

async function requireAtlasBotInGuild(guildId: string, res: Response): Promise<boolean> {
  const botToken = process.env.ATLAS_DISCORD_BOT_TOKEN || process.env.DISCORD_BOT_TOKEN;
  if (!botToken) {
    console.warn("ATLAS bot presence verification failed", { stage: "token_configuration", configured: false });
    res.status(503).json({ error: "تعذر التحقق من وجود بوت ATLAS؛ أضف DISCORD_BOT_TOKEN في إعدادات Vercel ثم أعد النشر. الوصول إلى لوحة السيرفر معطّل حتى ينجح التحقق.", code: "bot_presence_unconfigured" });
    return false;
  }
  try {
    const identityResponse = await discordFetch("https://discord.com/api/v10/users/@me", {
      headers: { Authorization: `Bot ${botToken}` },
    });
    if (!identityResponse.ok) {
      console.warn("ATLAS bot presence verification failed", { stage: "bot_identity", discord_status: identityResponse.status });
      res.status(503).json({ error: "تعذر التحقق من هوية بوت ATLAS. تحقّق من سر البوت في Vercel؛ أُغلق الوصول احتياطياً.", code: "bot_presence_unavailable" });
      return false;
    }
    const botIdentity = await identityResponse.json().catch(() => null);
    if (botIdentity?.id !== "1584606026991403131") {
      console.warn("ATLAS bot presence verification failed", { stage: "bot_identity_mismatch", discord_status: identityResponse.status });
      res.status(503).json({ error: "سر Discord المضبوط لا يعود إلى بوت ATLAS المتوقع؛ أُغلق الوصول احتياطياً.", code: "bot_presence_unavailable" });
      return false;
    }
    const response = await discordFetch(`https://discord.com/api/v10/guilds/${encodeURIComponent(guildId)}`, {
      headers: { Authorization: `Bot ${botToken}` },
    });
    if (response.status === 404) {
      res.status(403).json({ error: "بوت ATLAS غير موجود في هذا السيرفر. أضفه إلى السيرفر ثم أعد المحاولة.", code: "bot_not_in_guild" });
      return false;
    }
    if (!response.ok) {
      console.warn("ATLAS bot presence verification failed", { stage: "guild_membership", discord_status: response.status });
      res.status(503).json({ error: "تعذر التحقق من عضوية بوت ATLAS في Discord. تحقّق من صلاحية سر البوت ثم أعد المحاولة.", code: response.status === 429 ? "bot_presence_rate_limited" : "bot_presence_unavailable" });
      return false;
    }
    const guild = await response.json().catch(() => null);
    if (guild?.id !== guildId) {
      console.warn("ATLAS bot presence verification failed", { stage: "guild_identity_mismatch", discord_status: response.status });
      res.status(503).json({ error: "لم يُرجع Discord هوية السيرفر المتوقعة؛ أُغلق الوصول احتياطياً.", code: "bot_presence_unavailable" });
      return false;
    }
    return true;
  } catch (error) {
    console.warn("ATLAS bot presence verification failed", { stage: "network", error_name: error instanceof Error ? error.name : "unknown" });
    res.status(503).json({ error: "تعذر الاتصال بـ Discord للتحقق من وجود بوت ATLAS؛ أُغلق الوصول احتياطياً.", code: "bot_presence_unavailable" });
    return false;
  }
}

async function listGuildsWithBotPresence(guilds: DiscordGuild[]) {
  const manageable = guilds.filter((guild) => guild.can_manage);
  const presence = new Map<string, AtlasBotPresence>();
  for (const guild of guilds) if (!guild.can_manage) presence.set(guild.id, "not_applicable");
  if (!manageable.length) return guilds.map((guild) => ({ ...guild, atlas_bot_presence: presence.get(guild.id)! }));

  const botToken = process.env.ATLAS_DISCORD_BOT_TOKEN || process.env.DISCORD_BOT_TOKEN;
  if (!botToken) {
    console.warn("ATLAS bot presence list unavailable", { stage: "token_configuration", configured: false });
    for (const guild of manageable) presence.set(guild.id, "unavailable");
    return guilds.map((guild) => ({ ...guild, atlas_bot_presence: presence.get(guild.id)! }));
  }

  try {
    const identity = await discordFetch("https://discord.com/api/v10/users/@me", { headers: { Authorization: `Bot ${botToken}` } });
    const bot = identity.ok ? await identity.json().catch(() => null) : null;
    if (bot?.id !== "1584606026991403131") {
      console.warn("ATLAS bot presence list unavailable", { stage: identity.ok ? "bot_identity_mismatch" : "bot_identity", discord_status: identity.status });
      for (const guild of manageable) presence.set(guild.id, "unavailable");
    } else {
      let cursor = 0;
      const worker = async () => {
        while (cursor < manageable.length) {
          const guild = manageable[cursor++];
          try {
            const response = await discordFetch(`https://discord.com/api/v10/guilds/${encodeURIComponent(guild.id)}`, {
              headers: { Authorization: `Bot ${botToken}` },
            });
            if (response.status === 404) presence.set(guild.id, "absent");
            else if (!response.ok) {
              console.warn("ATLAS bot presence list unavailable", { stage: "guild_membership", discord_status: response.status });
              presence.set(guild.id, "unavailable");
            }
            else {
              const result = await response.json().catch(() => null);
              if (result?.id !== guild.id) console.warn("ATLAS bot presence list unavailable", { stage: "guild_identity_mismatch", discord_status: response.status });
              presence.set(guild.id, result?.id === guild.id ? "present" : "unavailable");
            }
          } catch (error) {
            console.warn("ATLAS bot presence list unavailable", { stage: "network", error_name: error instanceof Error ? error.name : "unknown" });
            presence.set(guild.id, "unavailable");
          }
        }
      };
      // Keep the per-user burst modest; Discord may rate-limit a batch of guild checks.
      await Promise.all(Array.from({ length: Math.min(2, manageable.length) }, () => worker()));
    }
  } catch (error) {
    console.warn("ATLAS bot presence list unavailable", { stage: "network", error_name: error instanceof Error ? error.name : "unknown" });
    for (const guild of manageable) presence.set(guild.id, "unavailable");
  }
  return guilds.map((guild) => ({ ...guild, atlas_bot_presence: presence.get(guild.id) || "unavailable" }));
}

export function registerAtlasApi(app: Express) {
  registerBotAdmin(app, { db, auth, allow, sameOrigin });
  registerThemes(app, { db, auth, allow, sameOrigin });
  registerBotSync(app, { db, guildAuth: dashboardGuildAuth, botInGuild: requireAtlasBotInGuild, sameOrigin });
  registerAtlasStore(app, { db, auth, allow, sameOrigin, dashboardUserAuth: (req, res) => dashboardUserAuth(req, res, true) });
  registerAtlasStoreOrders(app, { db, dashboardUserAuth: (req, res) => dashboardUserAuth(req, res, true) });
  registerServerManage(app, { db, auth, sameOrigin });
  registerAtlasGuildSites(app, {
    db,
    guildAuth: dashboardGuildAuth,
    botInGuild: requireAtlasBotInGuild,
    sameOrigin,
    guildStats: async (guildId) => {
      const token = process.env.ATLAS_DISCORD_BOT_TOKEN || process.env.DISCORD_BOT_TOKEN;
      if (!token) return {};
      const response = await discordFetch(`https://discord.com/api/v10/guilds/${encodeURIComponent(guildId)}?with_counts=true`, {
        headers: { Authorization: `Bot ${token}` },
      });
      if (!response.ok) return {};
      const guild = await response.json() as { approximate_member_count?: number; approximate_presence_count?: number };
      return {
        member_count: guild.approximate_member_count,
        online_count: guild.approximate_presence_count,
      };
    },
  });
  registerAtlasStaffShifts(app, { db, guildAuth: dashboardGuildAuth, botInGuild: requireAtlasBotInGuild, sameOrigin });
  registerAtlasKnowledge(app, { db, auth, allow, sameOrigin, audit });
  registerAtlasTeamOperations(app, { db, auth, allow, sameOrigin, audit });
  app.post("/api/atlas/webhooks/discord-post", async (req, res) => {
    const secret = process.env.ATLAS_DISCORD_WEBHOOK_SECRET || "";
    const stamp = req.get("x-atlas-timestamp") || "";
    const signature = req.get("x-atlas-signature") || "";
    const timestamp = /^\d{10}$/.test(stamp) ? Number(stamp) : NaN;
    const body = req.body;
    if (!secret) return res.status(503).json({ error: "Webhook is not configured" });
    if (!Number.isFinite(timestamp) || Math.abs(Date.now() / 1000 - timestamp) > 300) return res.status(401).json({ error: "Invalid or expired webhook timestamp", code: "invalid_timestamp" });
    if (!body || typeof body !== "object" || Array.isArray(body)) return res.status(400).json({ error: "Invalid event" });
    const expected = createHmac("sha256", secret).update(`${stamp}.${canonical(body)}`, "utf8").digest();
    const supplied = /^[a-f0-9]{64}$/.test(signature) ? Buffer.from(signature, "hex") : Buffer.alloc(0);
    if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) return res.status(401).json({ error: "Invalid webhook signature", code: "invalid_signature" });
    const { event_id: eventId, type, guild_id: guildId, channel_id: channelId } = body;
    if (typeof eventId !== "string" || eventId.length < 1 || eventId.length > 100 || !["create", "delete", "bulk_delete"].includes(type)) return res.status(400).json({ error: "Invalid event shape" });
    if (guildId !== ATLAS_GUILD_ID || channelId !== ATLAS_POST_CHANNEL_ID) return res.status(403).json({ error: "Guild or channel is not allowed", code: "guild_channel_mismatch" });
    const ids = type === "bulk_delete" ? body.message_ids : [body.message_id];
    if (!Array.isArray(ids) || ids.length < 1 || ids.length > 100 || ids.some((id: unknown) => !validSnowflake(id))) return res.status(400).json({ error: "Invalid Discord message ID(s)" });
    if (type === "create" && (!validSnowflake(body.author_id) || ids.length !== 1)) return res.status(400).json({ error: "Invalid create event" });
    try {
      const priorEvent = await db(`atlas_discord_post_events?event_id=eq.${encodeURIComponent(eventId)}&select=event_id`);
      if (priorEvent?.length) return res.json({ ok: true, duplicate: true });
      if (type === "create") {
        const existing = await db(`atlas_discord_posts?message_id=eq.${encodeURIComponent(ids[0])}&select=author_discord_id,deleted_at`);
        if (existing?.[0] && existing[0].author_discord_id !== body.author_id) return res.status(409).json({ error: "Message owner mismatch" });
        const owner = await db(`atlas_discord_users?discord_id=eq.${encodeURIComponent(body.author_id)}&select=user_id`);
        await db("atlas_discord_posts?on_conflict=message_id", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify({ message_id: ids[0], guild_id: guildId, channel_id: channelId, author_discord_id: body.author_id, author_user_id: owner?.[0]?.user_id || null, deleted_at: null }) });
      } else {
        for (const id of [...new Set(ids)]) {
          // DELETE event has no author. Only tombstone the stored ledger row; unknown ids are harmless.
          await db(`atlas_discord_posts?message_id=eq.${encodeURIComponent(id)}&deleted_at=is.null`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ deleted_at: new Date().toISOString() }) });
        }
      }
      // Record the durable replay key only after ledger mutations succeed; the preflight lookup
      // prevents sequential retries from replaying stale creates after a later delete.
      try {
        await db("atlas_discord_post_events", { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ event_id: eventId, event_type: type }) });
      } catch (error) {
        if (error instanceof SupabaseRestError && (error.status === 409 || error.code === "23505")) return res.json({ ok: true, duplicate: true });
        throw error;
      }
      return res.json({ ok: true, processed: [...new Set(ids)].length });
    } catch {
      return res.status(503).json({ error: "Unable to record Discord post event", code: "poster_storage_unavailable" });
    }
  });

  const posterStatus = async (req: Request, res: Response) => {
    const identity = await dashboardGuildAuth(req, res);
    if (!identity) return;
    try {
      const posts = await db(`atlas_discord_posts?author_discord_id=eq.${encodeURIComponent(identity.discordId)}&deleted_at=is.null&select=message_id,created_at&order=created_at.desc`);
      const plans = await db("atlas_subscription_plans?plan_key=eq.poster&select=plan_key,name,is_active,scope,page_entitlements,feature_entitlements");
      const candidate = plans?.[0];
      const active = (posts?.length || 0) > 0 && candidate?.is_active === true && candidate?.scope === "user";
      const plan = active ? { plan_key: "poster", name: candidate.name, page_entitlements: candidate.page_entitlements || [], feature_entitlements: candidate.feature_entitlements || [] } : null;
      return res.json({ active, plan, active_post_count: posts?.length || 0, posts: (posts || []).map((post: any) => ({ id: post.message_id, created_at: post.created_at })) });
    } catch { return res.status(503).json({ error: "Unable to load Poster status", code: "poster_status_unavailable" }); }
  };
  app.get("/api/atlas/dashboard/poster", posterStatus);
  app.get("/api/atlas/dashboard/subscription", async (req, res) => {
    const identity = await dashboardUserAuth(req, res);
    if (!identity) return;
    try {
      const rows = await db(`atlas_user_subscriptions?user_id=eq.${encodeURIComponent(identity.userId)}&select=plan_key,status,starts_at,ends_at`);
      const sub = rows?.[0];
      const active = !!sub && sub.status === "active" && Date.parse(sub.starts_at) <= Date.now() && Date.parse(sub.ends_at) > Date.now();
      const key = active ? sub.plan_key : "free";
      const plans = await db(`atlas_subscription_plans?plan_key=eq.${encodeURIComponent(key)}&select=plan_key,name,page_entitlements,feature_entitlements,scope`);
      const plan = plans?.[0];
      return res.json({ plan_key: key, name: plan?.name || (key === "free" ? "Free" : key), status: active ? "active" : "free", starts_at: active ? sub.starts_at : null, ends_at: active ? sub.ends_at : null, page_entitlements: plan?.page_entitlements || [], feature_entitlements: plan?.feature_entitlements || [] });
    } catch { return res.status(503).json({ error: "Unable to load account subscription", code: "account_subscription_unavailable" }); }
  });

  app.get("/api/atlas/dashboard/guilds/:guildId/entitlements", async (req, res) => {
    const identity = await dashboardGuildAuth(req, res);
    if (!identity) return;
    const guild = identity.guilds.find((item) => item.id === req.params.guildId);
    if (!guild) return res.status(404).json({ error: "Guild not found", code: "guild_not_found" });
    if (!guild.can_manage) return res.status(403).json({ error: "Guild owner or Discord Administrator permission required", code: "guild_manage_required" });
    if (!await requireAtlasBotInGuild(guild.id, res)) return;
    try {
      const subs = await db(`atlas_user_subscriptions?user_id=eq.${encodeURIComponent(identity.userId)}&select=plan_key,status,starts_at,ends_at`);
      const sub = subs?.[0];
      const active = !!sub && sub.status === "active" && Date.parse(sub.starts_at) <= Date.now() && Date.parse(sub.ends_at) > Date.now();
      const key = active ? sub.plan_key : "free";
      const plans = await db(`atlas_subscription_plans?plan_key=eq.${encodeURIComponent(key)}&select=plan_key,name,page_entitlements,feature_entitlements,scope`);
      const plan = plans?.[0];
      return res.json({ plan_key: key, name: plan?.name || key, status: active ? sub.status : "inactive", starts_at: active ? sub.starts_at : null, ends_at: active ? sub.ends_at : null, page_entitlements: plan?.page_entitlements || [], feature_entitlements: plan?.feature_entitlements || [] });
    } catch { return res.status(503).json({ error: "Unable to load guild entitlements", code: "guild_entitlements_unavailable" }); }
  });

  app.get("/api/atlas/dashboard/profile", async (req, res) => {
    const identity = await dashboardUserAuth(req, res, true);
    if (!identity) return;
    return res.json({ ok: true, user: { id: identity.userId } });
  });

  app.get("/api/atlas/dashboard/guilds", async (req, res) => {
    const guilds = await dashboardGuildAuth(req, res);
    if (!guilds) return;
    return res.json(await listGuildsWithBotPresence(guilds.guilds));
  });

  app.get("/api/atlas/dashboard/guilds/:guildId", async (req, res) => {
    const guilds = await dashboardGuildAuth(req, res);
    if (!guilds) return;
    const guild = guilds.guilds.find((item) => item.id === req.params.guildId);
    if (!guild) return res.status(404).json({ error: "Guild not found", code: "guild_not_found" });
    if (!guild.can_manage) return res.status(403).json({ error: "Guild owner or Discord Administrator permission required", code: "guild_manage_required" });
    if (!await requireAtlasBotInGuild(guild.id, res)) return;
    return res.json(guild);
  });

  app.get("/api/atlas/dashboard/guilds/:guildId/overview", async (req, res) => {
    const identity = await dashboardGuildAuth(req, res);
    if (!identity) return;
    const guild = identity.guilds.find((item) => item.id === req.params.guildId);
    if (!guild) return res.status(404).json({ error: "Guild not found", code: "guild_not_found" });
    if (!guild.can_manage) return res.status(403).json({ error: "Guild owner or Discord Administrator permission required", code: "guild_manage_required" });
    if (!await requireAtlasBotInGuild(guild.id, res)) return;

    let entitlement: { plan_key: string; name: string; page_entitlements: string[]; feature_entitlements: string[] } | null = null;
    let entitlementError = "";
    try {
      const subs = await db(`atlas_user_subscriptions?user_id=eq.${encodeURIComponent(identity.userId)}&select=plan_key,status,starts_at,ends_at`);
      const sub = subs?.[0];
      const active = !!sub && sub.status === "active" && Date.parse(sub.starts_at) <= Date.now() && Date.parse(sub.ends_at) > Date.now();
      const key = active ? sub.plan_key : "free";
      const plans = await db(`atlas_subscription_plans?plan_key=eq.${encodeURIComponent(key)}&select=plan_key,name,page_entitlements,feature_entitlements,scope`);
      const plan = plans?.[0];
      entitlement = {
        plan_key: key,
        name: plan?.name || key,
        page_entitlements: plan?.page_entitlements || [],
        feature_entitlements: plan?.feature_entitlements || [],
      };
    } catch {
      entitlementError = "تعذر تحميل استحقاقات السيرفر حالياً؛ بقي التحقق من الوصول صالحاً. أعد المحاولة بعد قليل.";
    }
    return res.json({ guild, entitlement, entitlementError });
  });

  // Upload one item per request so clients can sequence, stop and retry independently.
  app.post("/api/atlas/dashboard/guilds/:guildId/expressions", async (req, res) => {
    noStore(res);
    if (!sameOrigin(req)) return res.status(403).json({ error: "رفض الطلب غير صادر من نفس الموقع.", code: "same_origin_required" });
    const identity = await dashboardGuildAuth(req, res);
    if (!identity) return;
    const guildId = req.params.guildId;
    const guild = identity.guilds.find((item) => item.id === guildId);
    if (!guild) return res.status(404).json({ error: "السيرفر غير موجود ضمن حسابك.", code: "guild_not_found" });
    if (!guild.can_manage) return res.status(403).json({ error: "تتطلب العملية صلاحية إدارة السيرفر.", code: "guild_manage_required" });
    if (!await requireAtlasBotInGuild(guildId, res)) return;
    const body = req.body || {};
    const kind = body.kind;
    const name = typeof body.name === "string" ? body.name : "";
    const mime = typeof body.mime === "string" ? body.mime : "";
    const data = typeof body.data === "string" ? body.data : "";
    const maxBytes = kind === "emoji" ? 256 * 1024 : kind === "sticker" ? 512 * 1024 : 0;
    const maxEncodedLength = Math.ceil(maxBytes / 3) * 4;
    if (!maxBytes || !data || data.length > maxEncodedLength || data.length % 4 !== 0 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(data)) return res.status(400).json({ error: "الاسم أو نوع الملف أو حجمه غير صالح.", code: "invalid_expression" });
    const bytes = Buffer.from(data, "base64");
    const mimeOk = kind === "emoji" ? ["image/png", "image/jpeg", "image/gif", "image/webp", "image/avif"].includes(mime) : ["image/png", "image/apng", "image/gif", "application/json"].includes(mime);
    if (!maxBytes || !/^[\w-]{2,32}$/.test(name) || (kind === "sticker" && name.length > 30) || !mimeOk || !data || !bytes.length || bytes.length > maxBytes || bytes.toString("base64") !== data) return res.status(400).json({ error: "الاسم أو نوع الملف أو حجمه غير صالح.", code: "invalid_expression" });
    if (kind === "sticker" && (typeof body.description !== "string" || body.description.trim().length < 2 || body.description.length > 100 || typeof body.tags !== "string" || !body.tags.trim() || body.tags.length > 200)) return res.status(400).json({ error: "بيانات الملصق (الوصف والوسوم) مطلوبة وغير صالحة.", code: "invalid_sticker_metadata" });
    const botToken = process.env.ATLAS_DISCORD_BOT_TOKEN || process.env.DISCORD_BOT_TOKEN;
    if (!botToken) return res.status(503).json({ error: "خدمة رفع التعبيرات غير مهيأة.", code: "bot_presence_unconfigured" });
    try {
      const headers = { Authorization: `Bot ${botToken}` };
      const guildResponse = await discordFetch(`https://discord.com/api/v10/guilds/${encodeURIComponent(guildId)}?with_counts=true`, { headers });
      if (!guildResponse.ok) return res.status(guildResponse.status === 429 ? 503 : 502).json({ error: guildResponse.status === 429 ? "قيّد Discord الطلب مؤقتاً؛ أعد المحاولة لاحقاً." : "تعذر التحقق من إعدادات السيرفر.", code: guildResponse.status === 429 ? "discord_rate_limited" : "guild_unavailable" });
      const guildInfo = await guildResponse.json();
      if (guildInfo?.id !== guildId || !Number.isInteger(guildInfo?.premium_tier) || guildInfo.premium_tier < 0 || guildInfo.premium_tier > 3) return res.status(503).json({ error: "تعذر التحقق من مستوى السيرفر؛ لم تتم محاولة الرفع.", code: "guild_tier_unavailable" });
      const tier = guildInfo.premium_tier as number;
      const collection = kind === "emoji" ? "emojis" : "stickers";
      const list = await discordFetch(`https://discord.com/api/v10/guilds/${encodeURIComponent(guildId)}/${collection}`, { headers });
      if (!list.ok) return res.status(list.status === 429 ? 503 : 502).json({ error: list.status === 429 ? "قيّد Discord الطلب مؤقتاً؛ أعد المحاولة لاحقاً." : "تعذر قراءة عدد التعبيرات الحالي.", code: list.status === 429 ? "discord_rate_limited" : "expression_count_unavailable" });
      const currentItems = await list.json();
      if (!Array.isArray(currentItems)) return res.status(503).json({ error: "تعذر التحقق من العدد؛ لم تتم محاولة الرفع.", code: "expression_count_unavailable" });
      const limit = kind === "emoji" ? [50, 100, 150, 250][tier] : [5, 15, 30, 60][tier];
      if (currentItems.length >= limit) return res.status(409).json({ error: `اكتملت السعة الحالية (${limit}).`, code: "expression_limit", count: currentItems.length, limit, tier });
      let discordResponse: globalThis.Response;
      if (kind === "emoji") discordResponse = await discordFetch(`https://discord.com/api/v10/guilds/${encodeURIComponent(guildId)}/emojis`, { method: "POST", headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify({ name, image: `data:${mime};base64,${bytes.toString("base64")}` }) });
      else {
        const form = new FormData(); form.set("name", name); form.set("description", body.description.trim()); form.set("tags", body.tags.trim());
        const extension = mime === "image/apng" ? "png" : mime === "image/gif" ? "gif" : mime === "application/json" ? "json" : "png";
        form.set("file", new Blob([bytes], { type: mime }), `${name}.${extension}`);
        discordResponse = await discordFetch(`https://discord.com/api/v10/guilds/${encodeURIComponent(guildId)}/stickers`, { method: "POST", headers, body: form });
      }
      if (!discordResponse.ok) return res.status(discordResponse.status === 429 ? 429 : discordResponse.status === 403 ? 403 : 502).json({ error: discordResponse.status === 429 ? "قيّد Discord الرفع؛ أوقفنا المحاولة لتجنب التكرار." : discordResponse.status === 403 ? "رفض Discord الرفع بسبب صلاحية أو إعدادات السيرفر." : "تعذر رفع العنصر إلى Discord.", code: discordResponse.status === 429 ? "discord_rate_limited" : discordResponse.status === 403 ? "discord_permission_denied" : "discord_upload_failed" });
      return res.status(201).json({ ok: true, id: (await discordResponse.json().catch(() => ({})))?.id || null, name, kind, count: currentItems.length + 1, limit, tier });
    } catch { return res.status(503).json({ error: "تعذر الاتصال بـ Discord؛ لم نكرر الرفع تلقائياً.", code: "discord_unavailable" }); }
  });

  app.get("/api/atlas/health", (_req, res) => res.json({ ok: true }));
  app.get("/api/atlas/public-config", (_req, res) => cfg(res));
  app.get("/api/atlas/public/plans", async (_req, res) => {
    try {
      const plans = await db("atlas_subscription_plans?is_active=eq.true&select=plan_key,name,description,price_cents,currency,billing_interval,is_active,scope,page_entitlements,feature_entitlements&order=price_cents");
      return res.json(plans);
    } catch (error) {
      const schemaUnavailable = error instanceof SupabaseRestError && ["42P01", "PGRST205", "PGRST204", "42703"].includes(error.code);
      if (!schemaUnavailable) return res.status(503).json({ error: "Unable to load plans", code: "plans_unavailable" });
      return res.json([
        { plan_key: "free", name: "Free", description: "الخطة الأساسية للبدء باستخدام ATLAS.", price_cents: 0, currency: "USD", billing_interval: "month", is_active: true, scope: "user", page_entitlements: [], feature_entitlements: [] },
        { plan_key: "pro", name: "Premium", description: "خطة مطوّرة للحساب، وتُطبق مزاياها على جميع سيرفراتك.", price_cents: 500, currency: "USD", billing_interval: "month", is_active: true, scope: "user", page_entitlements: [], feature_entitlements: [] },
        { plan_key: "pro_max", name: "Ultra Max", description: "أعلى مستوى اشتراك لحسابك، ويُطبق على جميع سيرفراتك.", price_cents: 1000, currency: "USD", billing_interval: "month", is_active: true, scope: "user", page_entitlements: [], feature_entitlements: [] },
      ]);
    }
  });
  app.get("/api/atlas/public", async (_req, res) => {
    try {
      const settings = await db("site_settings?is_public=eq.true&select=key,value");
      const features = await db("features?is_active=eq.true&select=id,title,description,icon,sort_order&order=sort_order");
      res.json({ settings, features });
    } catch {
      res.json({
        settings: [
          {
            key: "bot_invite_url",
            value: "https://discord.com/oauth2/authorize?client_id=1584606026991403131&permissions=8&integration_type=0&scope=bot",
          },
        ],
        features: [],
      });
    }
  });

  app.post("/api/atlas/dashboard/codes/redeem", async (req, res) => {
    if (!sameOrigin(req)) return res.status(403).json({ error: "Request origin mismatch", code: "origin_mismatch" });
    const identity = await dashboardUserAuth(req, res);
    if (!identity) return;
    const code = typeof req.body?.code === "string" ? req.body.code : "";
    if (!code || code.length > 100) return res.status(400).json({ error: "Invalid redemption request", code: "invalid_request" });
    const normalized = code.toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (normalized.length < 16 || normalized.length > 64) return res.status(400).json({ error: "Invalid redemption code", code: "invalid_code" });
    try {
      const codeHash = createHash("sha256").update(normalized).digest("hex");
      const codeRows = await db(`atlas_subscription_codes?code_hash=eq.${codeHash}&select=plan_key,is_active,deleted_at`);
      if (codeRows?.[0]?.deleted_at || codeRows?.[0]?.is_active === false) return res.status(410).json({ error: "Code is expired or unavailable", code: "code_unavailable" });
      if (codeRows?.[0]?.plan_key) {
        const plans = await db(`atlas_subscription_plans?plan_key=eq.${encodeURIComponent(codeRows[0].plan_key)}&select=scope`);
        if (plans?.[0]?.scope !== "user") return res.status(422).json({ error: "Only account-scoped plans may be redeemed", code: "plan_scope_not_redeemable" });
      }
      return res.json(await db("rpc/atlas_redeem_user_subscription_code", { method: "POST", body: JSON.stringify({ p_code: normalized, p_redeemed_by: identity.userId }) }));
    } catch (error) {
      if (error instanceof SupabaseRestError) {
        const message = error.upstreamMessage.toLowerCase();
        if (error.status === 409 || error.code === "23505" || /already.*redeem|used|usage limit/.test(message)) return res.status(409).json({ error: "Code has already been redeemed", code: "already_redeemed" });
        if (error.status === 410 || error.code === "P0002" || /expired|inactive|not active|outside.*valid|no uses remaining/.test(message)) return res.status(410).json({ error: "Code is expired or unavailable", code: "code_unavailable" });
        if (error.status === 422 || error.code === "22023" || /scope|plan|not eligible/.test(message)) return res.status(422).json({ error: "Code cannot be redeemed for this account", code: "redemption_not_allowed" });
        if (error.status === 400 || /invalid.*code|code.*invalid|not found/.test(message)) return res.status(400).json({ error: "Invalid redemption code", code: "invalid_code" });
      }
      return res.status(503).json({ error: "Unable to redeem code", code: "redemption_unavailable" });
    }
  });

  app.use("/api/atlas/admin", (req, res, next) => {
    if (["POST", "PUT", "PATCH", "DELETE"].includes(req.method) && !sameOrigin(req)) {
      return res.status(403).json({ error: "تم رفض الطلب لعدم تطابق مصدره." });
    }
    return next();
  });
  registerAtlasTemplates(app, { db, auth, allow, sameOrigin, user: (req, res) => dashboardUserAuth(req, res) });
  registerAtlasMedia(app, { db, auth, allow, sameOrigin, base, service });

  app.post("/api/atlas/admin/login", async (req, res) => {
    const ip = req.ip || "unknown";
    const now = Date.now();
    const previousBucket = loginBuckets.get(ip);
    const bucket = previousBucket && now - previousBucket.startedAt < 10 * 60_000 ? previousBucket : undefined;
    if (bucket && bucket.count >= 8) {
      return res.status(429).json({ error: "محاولات كثيرة؛ انتظر عشر دقائق." });
    }
    const username = String(req.body?.username || "");
    const password = String(req.body?.password || "");
    if (username.length > 100 || password.length > 128) {
      loginBuckets.set(ip, { count: (bucket?.count || 0) + 1, startedAt: bucket?.startedAt ?? now });
      return res.status(401).json({ error: "اسم المستخدم أو كلمة المرور غير صحيحة" });
    }
    try {
      let users = await db("admin_users?select=*&order=created_at.asc");
      if (!users.length && (!process.env.ADMIN_BOOTSTRAP_USERNAME || !process.env.ADMIN_BOOTSTRAP_PASSWORD)) {
        return res.status(503).json({ code: "bootstrap_missing", error: "لم يُنشأ حساب المالك بعد. أضف ADMIN_BOOTSTRAP_USERNAME وADMIN_BOOTSTRAP_PASSWORD في Vercel، ثم أعد النشر." });
      }
      if (!users.length) {
        const passwordHash = await hashPassword(process.env.ADMIN_BOOTSTRAP_PASSWORD!);
        users = await db("admin_users", {
          method: "POST",
          headers: { Prefer: "return=representation" },
          body: JSON.stringify({
            username: process.env.ADMIN_BOOTSTRAP_USERNAME,
            password_hash: passwordHash,
            role: "owner",
            permissions,
            must_change_password: true,
            is_active: true,
          }),
        });
      }
      const admin = (users || []).find((user: Admin) => user.username === username) as Admin | undefined;
      if (!admin?.is_active || !await verifyPassword(password, admin.password_hash)) {
        loginBuckets.set(ip, { count: (bucket?.count || 0) + 1, startedAt: bucket?.startedAt ?? now });
        return res.status(401).json({ error: "اسم المستخدم أو كلمة المرور غير صحيحة. تنشئ متغيرات ADMIN_BOOTSTRAP_* أول حساب مالك فقط؛ تغييرها لا يغيّر كلمة مرور حساب موجود." });
      }
      loginBuckets.delete(ip);
      await db(`admin_users?id=eq.${encodeURIComponent(admin.id)}`, {
        method: "PATCH",
        body: JSON.stringify({ last_login_at: new Date().toISOString() }),
      });
      res.cookie(COOKIE, token(admin), secureCookie(req));
      await audit(admin, "login", "admin", admin.id);
      return res.json({
        admin: {
          id: admin.id,
          username: admin.username,
          role: admin.role,
          permissions: admin.permissions,
          mustChangePassword: admin.must_change_password,
        },
      });
    } catch (error) {
      const failure = adminLoginFailure(error);
      console.error("[ATLAS] admin login failed", { code: failure.code, status: error instanceof SupabaseRestError ? error.status : undefined, supabaseCode: error instanceof SupabaseRestError ? error.code : undefined });
      return res.status(failure.status).json({ error: failure.error, code: failure.code });
    }
  });

  app.post("/api/atlas/admin/logout", (_req, res) => {
    res.clearCookie(COOKIE, { ...secureCookie(_req), maxAge: undefined });
    return res.json({ ok: true });
  });

  app.get("/api/atlas/admin/me", auth, async (req, res) => {
    const admin = (req as Request & { admin?: Admin }).admin!;
    return res.json({ admin: { ...admin, mustChangePassword: admin.must_change_password } });
  });

  app.post("/api/atlas/admin/password", auth, async (req, res) => {
    const admin = (req as Request & { admin?: Admin }).admin!;
    const password = String(req.body?.password || "");
    if (password.length < 12 || password.length > 128) {
      return res.status(400).json({ error: "اختر كلمة مرور من 12 حرفاً على الأقل." });
    }
    try {
      const passwordHash = await hashPassword(password);
      await db(`admin_users?id=eq.${encodeURIComponent(admin.id)}`, {
        method: "PATCH",
        body: JSON.stringify({ password_hash: passwordHash, must_change_password: false }),
      });
      await audit(admin, "password.changed", "admin", admin.id);
      return res.json({ ok: true });
    } catch {
      return res.status(503).json({ error: "تعذر حفظ كلمة المرور" });
    }
  });

  app.get("/api/atlas/admin/plans", auth, allow("subscriptions:write"), async (_req, res) => {
    try { return res.json(await db("atlas_subscription_plans?select=plan_key,name,description,price_cents,currency,billing_interval,is_active,scope,page_entitlements,feature_entitlements&order=price_cents")); }
    catch { return res.status(503).json({ error: "Unable to load plans" }); }
  });

  app.patch("/api/atlas/admin/plans/:key", auth, allow("subscriptions:write"), async (req, res) => {
    const admin = (req as Request & { admin?: Admin }).admin!;
    const body = req.body || {};
    const allowedKeys = ["name", "description", "price_cents", "is_active", "scope", "page_entitlements", "feature_entitlements"];
    if (!/^[a-z][a-z0-9_]{0,63}$/.test(req.params.key) || !Object.keys(body).length || Object.keys(body).some((key) => !allowedKeys.includes(key))) return res.status(400).json({ error: "Invalid plan update" });
    if ("name" in body && (typeof body.name !== "string" || !body.name.trim() || body.name.length > 100)) return res.status(400).json({ error: "name must be 1-100 characters" });
    if ("description" in body && (typeof body.description !== "string" || body.description.length > 500)) return res.status(400).json({ error: "description must be at most 500 characters" });
    if ("price_cents" in body && (!Number.isInteger(body.price_cents) || body.price_cents < 0 || body.price_cents > 999999)) return res.status(400).json({ error: "price_cents must be an integer from 0 to 999999" });
    if ("is_active" in body && typeof body.is_active !== "boolean") return res.status(400).json({ error: "is_active must be boolean" });
    if ("scope" in body && !["guild", "user"].includes(body.scope)) return res.status(400).json({ error: "scope must be guild or user" });
    for (const key of ["page_entitlements", "feature_entitlements"]) if (key in body && (!Array.isArray(body[key]) || body[key].length > 100 || body[key].some((v: unknown) => typeof v !== "string" || v.length < 1 || v.length > 100))) return res.status(400).json({ error: `${key} must be an array of at most 100 strings (1-100 chars each)` });
    try {
      const updated = await db(`atlas_subscription_plans?plan_key=eq.${encodeURIComponent(req.params.key)}&select=plan_key,name,description,price_cents,currency,billing_interval,is_active,scope,page_entitlements,feature_entitlements`, { method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify(body) });
      if (!updated?.length) return res.status(404).json({ error: "Plan not found" });
      await audit(admin, "subscription_plan.updated", "subscription_plan", req.params.key);
      return res.json(updated[0]);
    } catch { return res.status(503).json({ error: "Unable to update plan" }); }
  });

  const safeCodes = "id,code_hint,plan_key,duration_days,valid_from,valid_until,max_uses,redeemed_count,is_active,deleted_at,created_by,created_at";
  const codeListFields = `${safeCodes},code_ciphertext`;
  app.get("/api/atlas/admin/subscription-codes", auth, allow("subscriptions:write"), async (_req, res) => {
    try {
      const rows = await db(`atlas_subscription_codes?deleted_at=is.null&select=${codeListFields}&order=created_at.desc&limit=500`);
      return res.json((rows || []).map((row: any) => {
        const { code_ciphertext, ...safeRow } = row;
        return { ...safeRow, can_copy_code: typeof code_ciphertext === "string" && code_ciphertext.length > 0 };
      }));
    }
    catch { return res.status(503).json({ error: "Unable to load subscription codes" }); }
  });

  app.post("/api/atlas/admin/subscription-codes/:id/reveal", auth, allow("subscriptions:write"), async (req, res) => {
    const admin = (req as Request & { admin?: Admin }).admin!;
    res.set("Cache-Control", "no-store");
    try {
      const rows = await db(`atlas_subscription_codes?id=eq.${encodeURIComponent(req.params.id)}&select=id,code_ciphertext,deleted_at`);
      if (!rows?.length) return res.status(404).json({ error: "رمز الاشتراك غير موجود." });
      if (rows[0].deleted_at) return res.status(410).json({ error: "تمت أرشفة هذا الرمز ولا يمكن استعادته." });
      if (typeof rows[0].code_ciphertext !== "string" || !rows[0].code_ciphertext) {
        return res.status(410).json({ error: "هذا الرمز أُنشئ قبل تفعيل الاسترجاع الآمن ولا يمكن استعادته. أنشئ رمزاً بديلاً." });
      }
      const code = decryptRecoverableCode(rows[0].code_ciphertext);
      await audit(admin, "subscription_code.revealed", "subscription_code", rows[0].id);
      return res.json({ code });
    } catch { return res.status(503).json({ error: "تعذر استرجاع الرمز بأمان." }); }
  });

  app.patch("/api/atlas/admin/subscription-codes/:id", auth, allow("subscriptions:write"), async (req, res) => {
    const admin = (req as Request & { admin?: Admin }).admin!;
    const id = String(req.params.id || "");
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id) || typeof req.body?.is_active !== "boolean") return res.status(400).json({ error: "بيانات الرمز غير صالحة." });
    try {
      const rows = await db(`atlas_subscription_codes?id=eq.${encodeURIComponent(id)}&deleted_at=is.null`, { method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify({ is_active: req.body.is_active }) });
      if (!rows?.length) return res.status(404).json({ error: "رمز الاشتراك غير موجود أو مؤرشف." });
      await audit(admin, req.body.is_active ? "subscription_code.resumed" : "subscription_code.paused", "subscription_code", id);
      return res.json({ ok: true, is_active: req.body.is_active });
    } catch { return res.status(503).json({ error: "تعذر تحديث حالة الرمز." }); }
  });

  app.delete("/api/atlas/admin/subscription-codes/:id", auth, allow("subscriptions:write"), async (req, res) => {
    const admin = (req as Request & { admin?: Admin }).admin!;
    const id = String(req.params.id || "");
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) return res.status(400).json({ error: "معرّف الرمز غير صالح." });
    try {
      const rows = await db(`atlas_subscription_codes?id=eq.${encodeURIComponent(id)}&deleted_at=is.null`, { method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify({ is_active: false, deleted_at: new Date().toISOString() }) });
      if (!rows?.length) return res.status(404).json({ error: "رمز الاشتراك غير موجود أو مؤرشف." });
      await audit(admin, "subscription_code.archived", "subscription_code", id);
      return res.json({ ok: true, archived: true });
    } catch { return res.status(503).json({ error: "تعذر أرشفة الرمز." }); }
  });

  app.post("/api/atlas/admin/subscription-codes", auth, allow("subscriptions:write"), async (req, res) => {
    const admin = (req as Request & { admin?: Admin }).admin!;
    const { plan_key, duration_days, valid_from, valid_until, max_uses } = req.body || {};
    const from = typeof valid_from === "string" ? Date.parse(valid_from) : Number.NaN;
    const until = typeof valid_until === "string" ? Date.parse(valid_until) : Number.NaN;
    if (typeof plan_key !== "string" || !/^[a-z][a-z0-9_]{0,63}$/.test(plan_key) || !Number.isInteger(duration_days) || duration_days < 1 || duration_days > 3650 || !Number.isFinite(from) || !Number.isFinite(until) || until <= from || !Number.isInteger(max_uses) || max_uses < 1 || max_uses > 100000) return res.status(400).json({ error: "Invalid subscription code parameters" });
    try {
      const eligiblePlan = await db(`atlas_subscription_plans?plan_key=eq.${encodeURIComponent(plan_key)}&is_active=eq.true&select=plan_key,scope`);
      if (!eligiblePlan?.length) return res.status(400).json({ error: "Subscription plan unavailable" });
      if (eligiblePlan[0].scope !== "user") return res.status(400).json({ error: "Subscription codes require an account-scoped plan", code: "plan_scope_not_redeemable" });
    } catch { return res.status(503).json({ error: "Unable to validate subscription plan" }); }
    const raw = randomBytes(16).toString("hex").toUpperCase();
    const plain = `ATLAS-${raw.match(/.{1,8}/g)!.join("-")}`;
    const normalized = plain.replace(/[^A-Z0-9]/g, "");
    const code_hash = createHash("sha256").update(normalized).digest("hex");
    const code_hint = plain.slice(-4);
    try {
      const code_ciphertext = encryptRecoverableCode(plain);
      const rows = await db("atlas_subscription_codes?select=" + safeCodes, { method: "POST", headers: { Prefer: "return=representation" }, body: JSON.stringify({ code_hash, code_hint, code_ciphertext, plan_key, duration_days, valid_from: new Date(from).toISOString(), valid_until: new Date(until).toISOString(), max_uses, redeemed_count: 0, is_active: true, created_by: admin.id }) });
      const row = rows?.[0];
      if (!row) return res.status(503).json({ error: "Unable to create subscription code" });
      await audit(admin, "subscription_code.created", "subscription_code", row.id || "");
      return res.status(201).json({ ...row, code: plain });
    } catch { return res.status(503).json({ error: "Unable to create subscription code" }); }
  });

  app.get("/api/atlas/admin/settings", auth, allow("settings:read"), async (_req, res) => {
    try {
      const admin = (_req as Request & { admin?: Admin }).admin!;
      const rows = await db("site_settings?select=key,value,is_public&order=key");
      return res.json(admin.role === "owner" || (admin.permissions || []).includes("page:access") ? rows : rows.filter((row: any) => row.key !== "plan_access"));
    } catch {
      return res.status(503).json({ error: "تعذر تحميل الإعدادات" });
    }
  });

  app.get("/api/atlas/admin/settings/plan-access", auth, allow("settings:read"), async (_req, res) => {
    try {
      const row = (await db("site_settings?key=eq.plan_access&select=value&limit=1"))?.[0];
      return res.json({ value: row?.value ?? "" });
    } catch {
      return res.status(503).json({ error: "تعذر تحميل إعدادات صلاحية الخطط" });
    }
  });

  app.put("/api/atlas/admin/settings/plan-access", auth, allow("settings:write"), async (req, res) => {
    const admin = (req as Request & { admin?: Admin }).admin!;
    const value = req.body?.value;
    if (typeof value !== "string" || value.length > 8000) return res.status(400).json({ error: "بيانات صلاحية الخطط غير صحيحة." });
    try {
      await db("site_settings?on_conflict=key", {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
        body: JSON.stringify({ key: "plan_access", value, is_public: true }),
      });
      await audit(admin, "plan_access.updated", "site", "plan_access");
      return res.json({ ok: true });
    } catch {
      return res.status(503).json({ error: "تعذر حفظ إعدادات صلاحية الخطط" });
    }
  });

  app.put("/api/atlas/admin/settings", auth, allow("settings:write"), async (req, res) => {
    const admin = (req as Request & { admin?: Admin }).admin!;
    const entries = req.body?.settings;
    if (Array.isArray(entries) && entries.some((row: any) => row?.key === "plan_access") && admin.role !== "owner" && !(admin.permissions || []).includes("page:access")) {
      return res.status(403).json({ error: "إعداد صلاحية الخطط يتطلب منح صفحة إعدادات الاشتراكات." });
    }
    const publicKeys = new Set([
      "brand_name",
      "brand_description",
      "bot_invite_url",
      "discord_server_url",
      "hero_title",
      "maintenance_enabled",
      "maintenance_title",
      "maintenance_reason",
      "maintenance_description",
      "maintenance_start_at",
      "maintenance_end_at",
      "maintenance_announcement",
      "announcement_enabled",
      "announcement_text",
      "announcement_url",
      "template_categories",
    ]);
    if (!Array.isArray(entries) || entries.length > 60) return res.status(400).json({ error: "بيانات الإعدادات غير صحيحة" });
    try {
      for (const row of entries) {
        if (typeof row?.key !== "string" || !publicKeys.has(row.key)) continue;
        if (JSON.stringify(row.value ?? null).length > (row.key === "plan_access" ? 8000 : 3000)) return res.status(400).json({ error: "إحدى قيم الإعدادات طويلة جداً." });
        if (row.key === "template_categories" && (typeof row.value !== "string" || row.value.length > 1500 || row.value.split(/[\n,،]/).map((value: string) => value.trim()).filter(Boolean).length > 30 || row.value.split(/[\n,،]/).some((value: string) => value.trim().length > 40))) return res.status(400).json({ error: "أدخل حتى 30 فئة، على ألا يتجاوز اسم الفئة 40 حرفاً." });
        if (row.key === "announcement_enabled" && row.value !== "true" && row.value !== "false") return res.status(400).json({ error: "قيمة تفعيل الإعلان غير صالحة." });
        if (row.key === "announcement_text" && (typeof row.value !== "string" || row.value.length > 280)) return res.status(400).json({ error: "نص الإعلان يجب ألا يتجاوز 280 حرفاً." });
        if (row.key === "announcement_url" && (typeof row.value !== "string" || (row.value.trim() && (() => { try { const url = new URL(row.value.trim()); return !["http:", "https:"].includes(url.protocol) || !url.hostname; } catch { return true; } })()))) return res.status(400).json({ error: "رابط الإعلان يجب أن يكون HTTP أو HTTPS صالحاً." });
        await db("site_settings?on_conflict=key", {
          method: "POST",
          headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
          body: JSON.stringify({ key: row.key, value: row.value, is_public: true }),
        });
      }
      await audit(admin, "settings.updated", "site", "all");
      return res.json({ ok: true });
    } catch {
      return res.status(503).json({ error: "تعذر حفظ الإعدادات" });
    }
  });

  app.get("/api/atlas/admin/features", auth, allow("settings:read"), async (_req, res) => {
    try {
      return res.json(await db("features?select=*&order=sort_order"));
    } catch {
      return res.status(503).json({ error: "تعذر تحميل الميزات" });
    }
  });

  app.post("/api/atlas/admin/features", auth, allow("features:write"), async (req, res) => {
    const admin = (req as Request & { admin?: Admin }).admin!;
    const { title, description, icon, sort_order, is_active } = req.body || {};
    if (typeof title !== "string" || !title.trim() || title.length > 100) return res.status(400).json({ error: "عنوان الميزة مطلوب" });
    try {
      const feature = await db("features", {
        method: "POST",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({
          title: title.trim(),
          description: String(description || "").slice(0, 500),
          icon: String(icon || "sparkles").slice(0, 30),
          sort_order: Number(sort_order) || 0,
          is_active: !!is_active,
        }),
      });
      await audit(admin, "feature.created", "feature", feature?.[0]?.id || "");
      return res.status(201).json(feature?.[0]);
    } catch {
      return res.status(503).json({ error: "تعذر إنشاء الميزة" });
    }
  });

  app.patch("/api/atlas/admin/features/:id", auth, allow("features:write"), async (req, res) => {
    const admin = (req as Request & { admin?: Admin }).admin!;
    const allowed: Record<string, unknown> = {};
    for (const key of ["title", "description", "icon", "sort_order", "is_active"]) {
      if (key in (req.body || {})) allowed[key] = req.body[key];
    }
    if (!Object.keys(allowed).length) return res.status(400).json({ error: "لا توجد قيم مسموح بتعديلها." });
    try {
      const feature = await db(`features?id=eq.${encodeURIComponent(req.params.id)}`, {
        method: "PATCH",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify(allowed),
      });
      await audit(admin, "feature.updated", "feature", req.params.id);
      return res.json(feature?.[0]);
    } catch {
      return res.status(503).json({ error: "تعذر تحديث الميزة" });
    }
  });

  app.delete("/api/atlas/admin/features/:id", auth, allow("features:write"), async (req, res) => {
    const admin = (req as Request & { admin?: Admin }).admin!;
    try {
      await db(`features?id=eq.${encodeURIComponent(req.params.id)}`, { method: "DELETE" });
      await audit(admin, "feature.deleted", "feature", req.params.id);
      return res.json({ ok: true });
    } catch {
      return res.status(503).json({ error: "تعذر حذف الميزة" });
    }
  });

  app.get("/api/atlas/admin/admins", auth, allow("admins:read"), async (_req, res) => {
    try {
      return res.json(await db("admin_users?select=id,username,role,permissions,is_active,must_change_password,last_login_at,created_at&order=created_at"));
    } catch {
      return res.status(503).json({ error: "تعذر تحميل المسؤولين" });
    }
  });

  app.post("/api/atlas/admin/admins", auth, ownerOnly, async (req, res) => {
    const admin = (req as Request & { admin?: Admin }).admin!;
    const { username, password, role = "editor", permissions: requested = [] } = req.body || {};
    if (typeof username !== "string" || username.length < 3 || username.length > 100 || typeof password !== "string" || password.length < 12 || password.length > 128) {
      return res.status(400).json({ error: "اسم المستخدم مطلوب وكلمة المرور يجب أن تكون من 12 حرفاً على الأقل." });
    }
    if (!["admin", "editor", "analyst"].includes(role)) return res.status(400).json({ error: "الدور المحدد غير صالح." });
    if (!Array.isArray(requested) || !requested.includes(PAGE_GRANT_MARKER) || requested.some((item: unknown) => !PAGE_PERMISSION_VALUES.includes(item as (typeof PAGE_PERMISSION_VALUES)[number]))) {
      return res.status(400).json({ error: "حدد وضع صلاحيات الصفحات وقائمة صفحات صالحة." });
    }
    try {
      const passwordHash = await hashPassword(password);
      const created = await db("admin_users", {
        method: "POST",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({ username, password_hash: passwordHash, role, permissions: requested, must_change_password: true, is_active: true }),
      });
      await audit(admin, "admin.created", "admin", created?.[0]?.id || "");
      return res.status(201).json(created?.[0]);
    } catch {
      return res.status(409).json({ error: "تعذر إنشاء الحساب؛ قد يكون الاسم مستخدماً." });
    }
  });

  app.patch("/api/atlas/admin/admins/:id", auth, ownerOnly, async (req, res) => {
    const admin = (req as Request & { admin?: Admin }).admin!;
    if (req.params.id === admin.id && req.body?.is_active === false) return res.status(400).json({ error: "لا يمكن تعطيل حسابك الحالي." });
    const allowed: Record<string, unknown> = {};
    if ("role" in (req.body || {})) {
      if (!["admin", "editor", "analyst"].includes(req.body.role)) return res.status(400).json({ error: "الدور المحدد غير صالح." });
      allowed.role = req.body.role;
    }
    if ("permissions" in (req.body || {})) {
      if (!Array.isArray(req.body.permissions) || !req.body.permissions.includes(PAGE_GRANT_MARKER) || req.body.permissions.some((item: unknown) => !PAGE_PERMISSION_VALUES.includes(item as (typeof PAGE_PERMISSION_VALUES)[number]))) {
        return res.status(400).json({ error: "حدد وضع صلاحيات الصفحات وقائمة صفحات صالحة." });
      }
      allowed.permissions = req.body.permissions;
    }
    if ("is_active" in (req.body || {})) {
      if (typeof req.body.is_active !== "boolean") return res.status(400).json({ error: "قيمة حالة الحساب غير صالحة." });
      allowed.is_active = req.body.is_active;
    }
    if (!Object.keys(allowed).length) return res.status(400).json({ error: "لا توجد قيم مسموح بتعديلها." });
    try {
      const targets = await db(`admin_users?id=eq.${encodeURIComponent(req.params.id)}&select=id,role`);
      if (!targets?.length) return res.status(404).json({ error: "الحساب غير موجود." });
      if (targets[0].role === "admin" && admin.role !== "owner") return res.status(403).json({ error: "تعديل المسؤولين للمالك فقط." });
      if (targets[0].role === "owner") return res.status(403).json({ error: "حساب المالك الأساسي محمي من التعديل هنا." });
      const updated = await db(`admin_users?id=eq.${encodeURIComponent(req.params.id)}`, {
        method: "PATCH",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify(allowed),
      });
      await audit(admin, "permissions" in (req.body || {}) ? "admin.page_permissions.updated" : "admin.updated", "admin", req.params.id);
      return res.json(updated?.[0]);
    } catch {
      return res.status(503).json({ error: "تعذر تعديل الحساب" });
    }
  });

  app.get("/api/atlas/admin/discord-users", auth, allow("admins:read"), async (_req, res) => {
    try { return res.json(await db("atlas_discord_users?select=user_id,discord_id,username,display_name,avatar_url,is_banned,ban_reason,created_at,last_login_at&order=last_login_at.desc&limit=500")); }
    catch { return res.status(503).json({ error: "تعذر تحميل مستخدمي Discord. تحقق من تشغيل ترحيل المستخدمين والإشعارات." }); }
  });

  app.patch("/api/atlas/admin/discord-users/:id", auth, allow("admins:write"), async (req, res) => {
    const admin = (req as Request & { admin?: Admin }).admin!;
    if (typeof req.body?.is_banned !== "boolean") return res.status(400).json({ error: "حدد حالة الحظر." });
    const ban_reason = typeof req.body?.ban_reason === "string" ? req.body.ban_reason.trim().slice(0, 500) : "";
    if (req.body.is_banned && !ban_reason) return res.status(400).json({ error: "اكتب سبب الحظر قبل المتابعة." });
    try {
      const updated = await db(`atlas_discord_users?user_id=eq.${encodeURIComponent(req.params.id)}&select=user_id,discord_id,username,display_name,avatar_url,is_banned,ban_reason,created_at,last_login_at`, {
        method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify({ is_banned: req.body.is_banned, ban_reason: req.body.is_banned ? ban_reason : "" }),
      });
      if (!updated?.length) return res.status(404).json({ error: "المستخدم غير موجود." });
      await audit(admin, req.body.is_banned ? "discord_user.banned" : "discord_user.unbanned", "discord_user", req.params.id);
      return res.json(updated[0]);
    } catch { return res.status(503).json({ error: "تعذر تحديث حظر المستخدم." }); }
  });

  app.get("/api/atlas/admin/discord-users/:id/subscription", auth, allow("admins:read"), async (req, res) => {
    if (!/^[0-9a-f-]{36}$/i.test(req.params.id)) return res.status(400).json({ error: "معرّف المستخدم غير صالح." });
    try {
      const rows = await db(`atlas_user_subscriptions?user_id=eq.${encodeURIComponent(req.params.id)}&select=user_id,plan_key,status,starts_at,ends_at,source,updated_at`);
      const sub = rows?.[0];
      if (!sub) return res.json(null);
      const active = sub.status === "active" && Date.parse(sub.starts_at) <= Date.now() && Date.parse(sub.ends_at) > Date.now();
      return res.json({ ...sub, status: active ? "active" : sub.status === "cancelled" ? "cancelled" : "inactive" });
    } catch { return res.status(503).json({ error: "تعذر تحميل اشتراك العضو. تحقق من ترحيل اشتراكات الحساب." }); }
  });

  app.patch("/api/atlas/admin/discord-users/:id/subscription", auth, allow("subscriptions:write"), async (req, res) => {
    const admin = (req as Request & { admin?: Admin }).admin!;
    const userId = req.params.id;
    if (!/^[0-9a-f-]{36}$/i.test(userId)) return res.status(400).json({ error: "معرّف المستخدم غير صالح." });
    const action = req.body?.action;
    try {
      const profile = await db(`atlas_discord_users?user_id=eq.${encodeURIComponent(userId)}&select=user_id`);
      if (!profile?.length) return res.status(404).json({ error: "عضو Discord غير موجود." });
      if (action === "revoke") {
        const rows = await db(`atlas_user_subscriptions?user_id=eq.${encodeURIComponent(userId)}&select=user_id`, {
          method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify({ status: "cancelled", source: "admin", updated_at: new Date().toISOString() }),
        });
        if (!rows?.length) return res.status(404).json({ error: "لا يوجد اشتراك حساب لإلغائه." });
        await audit(admin, "user_subscription.revoked", "discord_user", userId);
        const updated = await db(`atlas_user_subscriptions?user_id=eq.${encodeURIComponent(userId)}&select=user_id,plan_key,status,starts_at,ends_at,source,updated_at`);
        return res.json(updated?.[0]);
      }
      if (action !== "grant") return res.status(400).json({ error: "اختر منح الاشتراك أو إلغاءه." });
      const planKey = req.body?.plan_key;
      const durationDays = req.body?.duration_days;
      if (typeof planKey !== "string" || !/^[a-z][a-z0-9_]{0,63}$/.test(planKey) || !Number.isInteger(durationDays) || durationDays < 1 || durationDays > 3650) {
        return res.status(400).json({ error: "اختر خطة حساب صالحة وحدد مدة من يوم إلى 3650 يوماً." });
      }
      const plan = await db(`atlas_subscription_plans?plan_key=eq.${encodeURIComponent(planKey)}&is_active=eq.true&select=plan_key,scope`);
      if (!plan?.length || plan[0].scope !== "user") return res.status(400).json({ error: "الخطة غير نشطة أو ليست اشتراك حساب." });
      const startsAt = new Date();
      const endsAt = new Date(startsAt.getTime() + durationDays * 86400000);
      const rows = await db("atlas_user_subscriptions?on_conflict=user_id&select=user_id,plan_key,status,starts_at,ends_at,source,updated_at", {
        method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=representation" },
        body: JSON.stringify({ user_id: userId, plan_key: planKey, status: "active", starts_at: startsAt.toISOString(), ends_at: endsAt.toISOString(), source: "admin", updated_at: startsAt.toISOString() }),
      });
      if (!rows?.[0]) return res.status(503).json({ error: "لم يُرجع الخادم الاشتراك المحفوظ." });
      await audit(admin, "user_subscription.granted", "discord_user", userId);
      return res.json(rows[0]);
    } catch { return res.status(503).json({ error: "تعذرت إدارة اشتراك العضو." }); }
  });

  app.post("/api/atlas/admin/notifications", auth, allow("admins:write"), async (req, res) => {
    const admin = (req as Request & { admin?: Admin }).admin!;
    const title = typeof req.body?.title === "string" ? req.body.title.trim() : "";
    const userId = typeof req.body?.user_id === "string" ? req.body.user_id : "";
    const body_html = sanitizeNotificationHtml(req.body?.body_html);
    if (!userId || title.length < 1 || title.length > 160 || !body_html.replace(/<[^>]*>/g, "").trim()) return res.status(400).json({ error: "اختر مستخدماً واكتب عنواناً ومحتوى صالحين للإشعار." });
    try {
      const rows = await db("atlas_notifications?select=id,user_id,title,body_html,created_at", { method: "POST", headers: { Prefer: "return=representation" }, body: JSON.stringify({ user_id: userId, title, body_html, created_by: admin.id }) });
      await audit(admin, "notification.sent", "discord_user", userId);
      return res.status(201).json(rows?.[0]);
    } catch { return res.status(503).json({ error: "تعذر إرسال الإشعار. تحقق من تشغيل ترحيل المستخدمين والإشعارات." }); }
  });

  app.get("/api/atlas/dashboard/notifications", async (req, res) => {
    const identity = await dashboardGuildAuth(req, res);
    if (!identity) return;
    try {
      return res.json(await db(`atlas_notifications?user_id=eq.${encodeURIComponent(identity.userId)}&select=id,title,body_html,created_at,read_at&order=created_at.desc&limit=100`));
    } catch { return res.status(503).json({ error: "تعذر تحميل إشعاراتك." }); }
  });

  app.post("/api/atlas/dashboard/notifications/:id/read", async (req, res) => {
    if (!sameOrigin(req)) return res.status(403).json({ error: "Request origin mismatch" });
    const identity = await dashboardGuildAuth(req, res);
    if (!identity) return;
    try {
      const rows = await db(`atlas_notifications?id=eq.${encodeURIComponent(req.params.id)}&user_id=eq.${encodeURIComponent(identity.userId)}&select=id`, { method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify({ read_at: new Date().toISOString() }) });
      if (!rows?.length) return res.status(404).json({ error: "الإشعار غير موجود." });
      return res.json({ ok: true });
    } catch { return res.status(503).json({ error: "تعذر تحديث حالة الإشعار." }); }
  });

  app.get("/api/atlas/admin/audit", auth, allow("audit:read"), async (_req, res) => {
    try {
      return res.json(await db("audit_logs?select=id,actor_admin_id,action,target_type,target_id,created_at&order=created_at.desc&limit=100"));
    } catch {
      return res.status(503).json({ error: "تعذر تحميل سجل التدقيق" });
    }
  });
}
