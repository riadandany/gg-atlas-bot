import { createHmac, randomBytes, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
import type { Express, Request, Response, NextFunction } from "express";
import { parse as parseCookie } from "cookie";

const COOKIE = "atlas_admin";
const MAX_AGE = 60 * 60 * 3;
const permissions = [
  "settings:read",
  "settings:write",
  "features:write",
  "admins:read",
  "admins:write",
  "audit:read",
] as const;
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

class SupabaseRestError extends Error {
  constructor(readonly status: number, readonly code: string) {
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
    try { code = String(JSON.parse(text)?.code || ""); } catch { /* response was not JSON */ }
    throw new SupabaseRestError(response.status, code);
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
    const granted = admin?.role === "owner" || admin?.role === "admin" || (admin?.permissions || []).includes(permission);
    return granted ? next() : res.status(403).json({ error: "لا تملك الصلاحية لهذه العملية" });
  };
}

async function audit(admin: Admin, action: string, targetType: string, targetId: string) {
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

export function registerAtlasApi(app: Express) {
  app.get("/api/atlas/health", (_req, res) => res.json({ ok: true }));
  app.get("/api/atlas/public-config", (_req, res) => cfg(res));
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

  app.use("/api/atlas/admin", (req, res, next) => {
    if (["POST", "PUT", "PATCH", "DELETE"].includes(req.method) && !sameOrigin(req)) {
      return res.status(403).json({ error: "تم رفض الطلب لعدم تطابق مصدره." });
    }
    return next();
  });

  app.post("/api/atlas/admin/login", async (req, res) => {
    const ip = req.ip || "unknown";
    const now = Date.now();
    const bucket = loginBuckets.get(ip);
    if (bucket && now - bucket.startedAt < 10 * 60_000 && bucket.count >= 8) {
      return res.status(429).json({ error: "محاولات كثيرة؛ انتظر عشر دقائق." });
    }
    const username = String(req.body?.username || "");
    const password = String(req.body?.password || "");
    if (username.length > 100 || password.length > 128) {
      loginBuckets.set(ip, { count: (bucket?.count || 0) + 1, startedAt: bucket?.startedAt || now });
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
        loginBuckets.set(ip, { count: (bucket?.count || 0) + 1, startedAt: bucket?.startedAt || now });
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

  app.get("/api/atlas/admin/settings", auth, allow("settings:read"), async (_req, res) => {
    try {
      return res.json(await db("site_settings?select=key,value,is_public&order=key"));
    } catch {
      return res.status(503).json({ error: "تعذر تحميل الإعدادات" });
    }
  });

  app.put("/api/atlas/admin/settings", auth, allow("settings:write"), async (req, res) => {
    const admin = (req as Request & { admin?: Admin }).admin!;
    const entries = req.body?.settings;
    const publicKeys = new Set(["brand_name", "brand_description", "bot_invite_url", "discord_server_url", "hero_title"]);
    if (!Array.isArray(entries) || entries.length > 60) return res.status(400).json({ error: "بيانات الإعدادات غير صحيحة" });
    try {
      for (const row of entries) {
        if (typeof row?.key !== "string" || !publicKeys.has(row.key)) continue;
        if (JSON.stringify(row.value ?? null).length > 3000) return res.status(400).json({ error: "إحدى قيم الإعدادات طويلة جداً." });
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

  app.post("/api/atlas/admin/admins", auth, allow("admins:write"), async (req, res) => {
    const admin = (req as Request & { admin?: Admin }).admin!;
    const { username, password, role = "editor", permissions: requested = [] } = req.body || {};
    if (typeof username !== "string" || username.length < 3 || username.length > 100 || typeof password !== "string" || password.length < 12 || password.length > 128) {
      return res.status(400).json({ error: "اسم المستخدم مطلوب وكلمة المرور يجب أن تكون من 12 حرفاً على الأقل." });
    }
    if (!["admin", "editor", "analyst"].includes(role)) return res.status(400).json({ error: "الدور المحدد غير صالح." });
    if (!Array.isArray(requested) || requested.some((item: unknown) => !permissions.includes(item as Permission))) {
      return res.status(400).json({ error: "قائمة الصلاحيات غير صالحة." });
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

  app.patch("/api/atlas/admin/admins/:id", auth, allow("admins:write"), async (req, res) => {
    const admin = (req as Request & { admin?: Admin }).admin!;
    if (req.params.id === admin.id && req.body?.is_active === false) return res.status(400).json({ error: "لا يمكن تعطيل حسابك الحالي." });
    const allowed: Record<string, unknown> = {};
    if ("role" in (req.body || {})) {
      if (!["admin", "editor", "analyst"].includes(req.body.role)) return res.status(400).json({ error: "الدور المحدد غير صالح." });
      allowed.role = req.body.role;
    }
    if ("permissions" in (req.body || {})) {
      if (!Array.isArray(req.body.permissions) || req.body.permissions.some((item: unknown) => !permissions.includes(item as Permission))) {
        return res.status(400).json({ error: "قائمة الصلاحيات غير صالحة." });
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
      if (targets[0].role === "owner") return res.status(403).json({ error: "حساب المالك الأساسي محمي من التعديل هنا." });
      const updated = await db(`admin_users?id=eq.${encodeURIComponent(req.params.id)}`, {
        method: "PATCH",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify(allowed),
      });
      await audit(admin, "admin.updated", "admin", req.params.id);
      return res.json(updated?.[0]);
    } catch {
      return res.status(503).json({ error: "تعذر تعديل الحساب" });
    }
  });

  app.get("/api/atlas/admin/audit", auth, allow("audit:read"), async (_req, res) => {
    try {
      return res.json(await db("audit_logs?select=id,actor_admin_id,action,target_type,target_id,created_at&order=created_at.desc&limit=100"));
    } catch {
      return res.status(503).json({ error: "تعذر تحميل سجل التدقيق" });
    }
  });
}
