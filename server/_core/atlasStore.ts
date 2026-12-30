import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { Express, Request, Response, NextFunction } from "express";

export type StoreIdentity = { userId: string; discordId: string | null };
export type StoreDb = (path: string, init?: RequestInit) => Promise<any>;
export type StoreDeps = {
  db: StoreDb;
  auth: (req: Request, res: Response, next: NextFunction) => unknown;
  allow: (permission: "store:write") => (req: Request, res: Response, next: NextFunction) => unknown;
  dashboardUserAuth: (req: Request, res: Response) => Promise<StoreIdentity | null>;
  sameOrigin: (req: Request) => boolean;
  secret?: () => string;
  codeGenerator?: () => string;
};
export type StoreError = Error & { code?: string; upstreamMessage?: string };

const object = (v: unknown): v is Record<string, any> => !!v && typeof v === "object" && !Array.isArray(v);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DISCORD_ID = /^[0-9]{5,30}$/;
const SHORT_KEY = /^[A-Za-z0-9._:-]{8,128}$/;
const SLUG = /^[a-z0-9][a-z0-9_-]{1,49}$/;

export function validatePurchase(body: unknown): { product_id: string; idempotency_key: string } | null {
  if (!object(body) || typeof body.product_id !== "string" || !UUID.test(body.product_id) || typeof body.idempotency_key !== "string" || !SHORT_KEY.test(body.idempotency_key)) return null;
  return { product_id: body.product_id, idempotency_key: body.idempotency_key };
}
export function validateEquip(body: unknown): { product_id: string | null; slot: string } | null {
  if (!object(body) || !(body.product_id === null || typeof body.product_id === "string" && UUID.test(body.product_id)) || typeof body.slot !== "string" || !/^[a-z][a-z0-9_-]{0,39}$/.test(body.slot)) return null;
  return { product_id: body.product_id as string | null, slot: body.slot };
}
export function validateBio(body: unknown): string | null {
  return object(body) && typeof body.bio === "string" && body.bio.length <= 240 ? body.bio.trim() : null;
}
export function normalizeStoreCode(value: unknown): string | null {
  if (typeof value !== "string" || value.length < 8 || value.length > 128) return null;
  const normalized = value.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return /^[A-Z0-9]{8,64}$/.test(normalized) ? normalized : null;
}
export const hashStoreCode = (normalizedCode: string) => createHash("sha256").update(normalizedCode, "utf8").digest("hex");
export function rpcPath(name: string) {
  const allowed = new Set(["atlas_store_purchase", "atlas_store_equip", "atlas_store_redeem", "atlas_store_earn"]);
  if (!allowed.has(name)) throw new Error("Unknown store RPC");
  return `rpc/${name}`;
}

function fail(res: Response, status: number, code: string, error: string) { return res.status(status).json({ error, code }); }
function noStore(res: Response) { res.setHeader("Cache-Control", "no-store, private"); }
function makeCode() { return `ATLAS-${randomBytes(16).toString("hex").toUpperCase().match(/.{1,8}/g)!.join("-")}`; }
function serviceRoleRpc(db: StoreDb, name: string, args: Record<string, unknown>) {
  return db(rpcPath(name), { method: "POST", headers: { Prefer: "return=representation" }, body: JSON.stringify(args) });
}
function rpcReason(e: unknown) { return String((e as StoreError)?.upstreamMessage || "").toLowerCase(); }
function rpcCode(e: unknown, fallback: string) {
  const code = (e as StoreError)?.code || "";
  const reason = rpcReason(e);
  if (reason.includes("insufficient_credits")) return "insufficient_credits";
  if (reason.includes("already_owned")) return "already_owned";
  if (reason.includes("code_invalid_or_used")) return "code_invalid_or_used";
  if (reason.includes("subscription_requires_website_account")) return "subscription_requires_website_account";
  if (reason.includes("subscription_plan_unavailable")) return "subscription_plan_unavailable";
  if (reason.includes("active_subscription_conflict")) return "active_subscription_conflict";
  return ({ "22023": "invalid_input", "P0001": "operation_rejected", "23505": "conflict", "42501": "forbidden" } as Record<string, string>)[code] || fallback;
}
function rpcStatus(e: unknown) { const c = (e as StoreError)?.code || ""; return c === "22023" ? 400 : c === "42501" ? 403 : c === "23505" || c === "P0001" ? 409 : 503; }
function safeRpcError(e: unknown, fallback: string) {
  const code = rpcCode(e, fallback);
  const messages: Record<string, string> = {
    insufficient_credits: "رصيدك لا يكفي لهذا المنتج.", already_owned: "هذا العنصر موجود في مخزونك بالفعل.",
    code_invalid_or_used: "الرمز غير صالح أو منتهي أو بلغ حد الاستخدام.", active_subscription_conflict: "لديك اشتراك نشط بخطة مختلفة؛ تواصل مع الدعم قبل استرداد هذا الرمز.",
    subscription_requires_website_account: "سجّل دخولك في موقع ATLAS لاسترداد رمز الاشتراك.", subscription_plan_unavailable: "خطة الاشتراك المرتبطة بهذا الرمز لم تعد متاحة.", invalid_input: "البيانات غير صالحة.", forbidden: "لا تملك صلاحية هذه العملية.",
  };
  return { code, error: messages[code] || fallback };
}
function validDiscordId(value: unknown): value is string { return typeof value === "string" && DISCORD_ID.test(value); }
function validDate(value: unknown): value is string { return typeof value === "string" && Number.isFinite(Date.parse(value)); }
function adminId(req: Request) { return String((req as Request & { admin?: { id?: string } }).admin?.id || "unknown"); }
async function adminAudit(db: StoreDb, req: Request, action: string, type: string, id: string) {
  try { await db("atlas_store_admin_audit", { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ admin_id: adminId(req), action, target_type: type, target_id: id || "unknown" }) }); }
  catch { /* the primary change is durable; audit transport failure must not reverse it */ }
}
function normalizeCategory(row: any) { return { ...row, is_active: row?.is_visible === true }; }
function botAuth(req: Request, res: Response, source?: () => string) {
  const expected = source?.() ?? process.env.ATLAS_SYNC_SECRET ?? "";
  const bearer = (req.get("authorization") || "").match(/^Bearer\s+(.+)$/i)?.[1] || "";
  const supplied = req.get("x-atlas-sync-secret") || bearer;
  const a = Buffer.from(expected), b = Buffer.from(supplied);
  if (expected.length < 32) { fail(res, 503, "bot_auth_unconfigured", "Bot authentication unavailable."); return false; }
  if (a.length !== b.length || !timingSafeEqual(a, b)) { fail(res, 401, "bot_auth_required", "Unauthorized."); return false; }
  return true;
}

export function createAtlasStore(deps: StoreDeps) {
  const { db } = deps;
  const user = async (req: Request, res: Response) => {
    noStore(res);
    const identity = await deps.dashboardUserAuth(req, res);
    if (!identity) return null;
    if (!validDiscordId(identity.discordId)) { fail(res, 403, "discord_identity_required", "اربط حساب Discord أولاً."); return null; }
    return identity as StoreIdentity & { discordId: string };
  };
  const adminAllowed = (req: Request, res: Response) => {
    if (!deps.sameOrigin(req)) { fail(res, 403, "origin_rejected", "مصدر الطلب غير مسموح."); return false; }
    return true;
  };
  const getCategory = (id: string) => db(`atlas_store_categories?id=eq.${encodeURIComponent(id)}&select=id,slug,name,description,sort_order,is_visible,created_at`);
  const routes = {
    catalog: async (_req: Request, res: Response) => {
      try {
        const [categories, products] = await Promise.all([
          db("atlas_store_categories?is_visible=eq.true&select=id,slug,name,description,sort_order&order=sort_order.asc&limit=100"),
          db("atlas_store_products?is_visible=eq.true&is_active=eq.true&select=id,category_id,slug,name,description,kind,slot,price_credits,metadata,sort_order&order=sort_order.asc&limit=300"),
        ]);
        const visibleCategories = Array.isArray(categories) ? categories : [];
        const visibleIds = new Set(visibleCategories.map((item: any) => item.id));
        const visibleProducts = (Array.isArray(products) ? products : []).filter(
          (item: any) => item.category_id == null || visibleIds.has(item.category_id),
        );
        return res.json({ categories: visibleCategories, products: visibleProducts });
      } catch { return fail(res, 503, "store_unavailable", "تعذر تحميل المتجر."); }
    },
    me: async (req: Request, res: Response) => {
      const identity = await user(req, res); if (!identity) return;
      try {
        const id = encodeURIComponent(identity.discordId);
        const [wallet, inventory, equipped, profile] = await Promise.all([
          db(`atlas_store_wallets?discord_id=eq.${id}&select=balance,updated_at`),
          db(`atlas_store_inventory?discord_id=eq.${id}&select=id,product_id,acquired_at,source,product:atlas_store_products(id,slug,name,slot,metadata)`),
          db(`atlas_store_equipped?discord_id=eq.${id}&select=slot,product_id,updated_at,product:atlas_store_products(id,slug,name,metadata)`),
          db(`atlas_store_profiles?discord_id=eq.${id}&select=bio,updated_at`),
        ]);
        const credits = wallet?.[0]?.balance ?? 0;
        return res.json({ discord_id: identity.discordId, credits, wallet: { balance: credits }, inventory: inventory || [], equipped: equipped || [], profile: profile?.[0] || { bio: "" } });
      } catch { return fail(res, 503, "store_unavailable", "تعذر تحميل بيانات المتجر."); }
    },
    purchase: async (req: Request, res: Response) => {
      const identity = await user(req, res); if (!identity) return;
      const input = validatePurchase(req.body); if (!input) return fail(res, 400, "invalid_input", "بيانات الشراء غير صالحة.");
      try { return res.json(await serviceRoleRpc(db, "atlas_store_purchase", { p_discord_id: identity.discordId, p_product_id: input.product_id, p_idempotency_key: input.idempotency_key, p_user_id: identity.userId })); }
      catch (e) { const err = safeRpcError(e, "purchase_failed"); return fail(res, rpcStatus(e), err.code, err.error === "purchase_failed" ? "تعذر إتمام الشراء." : err.error); }
    },
    equip: async (req: Request, res: Response) => {
      const identity = await user(req, res); if (!identity) return;
      const input = validateEquip(req.body); if (!input) return fail(res, 400, "invalid_input", "بيانات التجهيز غير صالحة.");
      try { return res.json(await serviceRoleRpc(db, "atlas_store_equip", { p_discord_id: identity.discordId, p_product_id: input.product_id, p_slot: input.slot })); }
      catch (e) { const err = safeRpcError(e, "equip_failed"); return fail(res, rpcStatus(e), err.code, err.error === "equip_failed" ? "تعذر تجهيز العنصر." : err.error); }
    },
    profile: async (req: Request, res: Response) => {
      const identity = await user(req, res); if (!identity) return;
      const bio = validateBio(req.body); if (bio === null) return fail(res, 400, "invalid_input", "نبذة الملف الشخصي غير صالحة.");
      try {
        const rows = await db("atlas_store_profiles?on_conflict=discord_id", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=representation" }, body: JSON.stringify({ discord_id: identity.discordId, bio, updated_at: new Date().toISOString() }) });
        return res.json(rows?.[0] || { discord_id: identity.discordId, bio });
      } catch { return fail(res, 503, "profile_unavailable", "تعذر حفظ الملف الشخصي."); }
    },
    redeem: async (req: Request, res: Response) => {
      const identity = await user(req, res); if (!identity) return;
      const normalized = normalizeStoreCode(req.body?.code); if (!normalized) return fail(res, 400, "invalid_code", "رمز الاسترداد غير صالح.");
      try { return res.json(await serviceRoleRpc(db, "atlas_store_redeem", { p_code_hash: hashStoreCode(normalized), p_user_id: identity.userId, p_discord_id: identity.discordId })); }
      catch (e) { const err = safeRpcError(e, "redemption_failed"); return fail(res, rpcStatus(e), err.code, err.error === "redemption_failed" ? "تعذر استرداد الرمز." : err.error); }
    },
    adminPlans: async (_req: Request, res: Response) => {
      try { return res.json(await db("atlas_subscription_plans?scope=eq.user&is_active=eq.true&select=plan_key,name,scope,is_active&order=price_cents.asc&limit=100") || []); }
      catch { return fail(res, 503, "store_unavailable", "تعذر تحميل خطط الاشتراك."); }
    },
    adminCategories: async (_req: Request, res: Response) => {
      try { const rows = await db("atlas_store_categories?select=id,slug,name,description,sort_order,is_visible,created_at&order=sort_order.asc&limit=200"); return res.json((rows || []).map(normalizeCategory)); }
      catch { return fail(res, 503, "store_unavailable", "تعذر تحميل فئات المتجر."); }
    },
    adminCategoryCreate: async (req: Request, res: Response) => {
      if (!adminAllowed(req, res)) return;
      const b = req.body;
      if (!object(b) || typeof b.name !== "string" || !b.name.trim() || b.name.length > 100) return fail(res, 400, "invalid_input", "اسم الفئة غير صالح.");
      const slug = typeof b.slug === "string" ? b.slug.trim() : `category-${randomBytes(4).toString("hex")}`;
      if (!SLUG.test(slug)) return fail(res, 400, "invalid_input", "معرّف الفئة غير صالح.");
      try {
        const r = await db("atlas_store_categories", { method: "POST", headers: { Prefer: "return=representation" }, body: JSON.stringify({ slug, name: b.name.trim(), description: typeof b.description === "string" ? b.description.slice(0, 1000) : "", sort_order: Number.isInteger(b.sort_order) ? b.sort_order : 0, is_visible: b.is_visible !== false }) });
        await adminAudit(db, req, "category.create", "category", r?.[0]?.id || "unknown");
        return res.status(201).json(normalizeCategory(r?.[0]));
      } catch { return fail(res, 503, "store_unavailable", "تعذر حفظ الفئة."); }
    },
    adminCategoryUpdate: async (req: Request, res: Response) => {
      if (!adminAllowed(req, res)) return;
      const id = String(req.params.id || ""); if (!UUID.test(id)) return fail(res, 400, "invalid_input", "معرّف الفئة غير صالح.");
      const b = req.body; if (!object(b)) return fail(res, 400, "invalid_input", "بيانات الفئة غير صالحة.");
      const patch: Record<string, unknown> = {};
      if (b.name !== undefined) { if (typeof b.name !== "string" || !b.name.trim() || b.name.length > 100) return fail(res, 400, "invalid_input", "اسم الفئة غير صالح."); patch.name = b.name.trim(); }
      if (b.slug !== undefined) { if (typeof b.slug !== "string" || !SLUG.test(b.slug)) return fail(res, 400, "invalid_input", "معرّف الفئة غير صالح."); patch.slug = b.slug; }
      if (b.description !== undefined) { if (typeof b.description !== "string" || b.description.length > 1000) return fail(res, 400, "invalid_input", "وصف الفئة غير صالح."); patch.description = b.description; }
      if (b.sort_order !== undefined) { if (!Number.isInteger(b.sort_order)) return fail(res, 400, "invalid_input", "ترتيب الفئة غير صالح."); patch.sort_order = b.sort_order; }
      if (b.is_active !== undefined || b.is_visible !== undefined) { const v = b.is_active ?? b.is_visible; if (typeof v !== "boolean") return fail(res, 400, "invalid_input", "حالة الفئة غير صالحة."); patch.is_visible = v; }
      if (!Object.keys(patch).length) return fail(res, 400, "invalid_input", "لم تُرسل تغييرات.");
      patch.updated_at = new Date().toISOString();
      try { const r = await db(`atlas_store_categories?id=eq.${encodeURIComponent(id)}`, { method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify(patch) }); if (!r?.[0]) return fail(res, 404, "not_found", "الفئة غير موجودة."); await adminAudit(db, req, "category.update", "category", id); return res.json(normalizeCategory(r[0])); }
      catch { return fail(res, 503, "store_unavailable", "تعذر تحديث الفئة."); }
    },
    adminCategoryDelete: async (req: Request, res: Response) => {
      if (!adminAllowed(req, res)) return;
      const id = String(req.params.id || ""); if (!UUID.test(id)) return fail(res, 400, "invalid_input", "معرّف الفئة غير صالح.");
      try { const r = await db(`atlas_store_categories?id=eq.${encodeURIComponent(id)}`, { method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify({ is_visible: false, updated_at: new Date().toISOString() }) }); if (!r?.[0]) return fail(res, 404, "not_found", "الفئة غير موجودة."); await adminAudit(db, req, "category.hide", "category", id); return res.json({ ok: true }); }
      catch { return fail(res, 503, "store_unavailable", "تعذر تعطيل الفئة."); }
    },
    adminProducts: async (_req: Request, res: Response) => {
      try { const rows = await db("atlas_store_products?select=id,category_id,slug,name,description,kind,slot,price_credits,metadata,is_visible,is_active,sort_order,created_at&order=sort_order.asc&limit=300"); return res.json(rows || []); }
      catch { return fail(res, 503, "store_unavailable", "تعذر تحميل منتجات المتجر."); }
    },
    adminProductCreate: async (req: Request, res: Response) => {
      if (!adminAllowed(req, res)) return;
      const b = req.body;
      if (object(b) && b.kind !== undefined && !["cosmetic", "subscription"].includes(String(b.kind))) return fail(res, 400, "invalid_input", "نوع المنتج غير صالح.");
      const kind = b?.kind === "subscription" ? "subscription" : "cosmetic";
      const valid = object(b) && typeof b.slug === "string" && SLUG.test(b.slug) && typeof b.name === "string" && b.name.trim().length > 0 && b.name.length <= 120 && Number.isSafeInteger(b.price_credits) && Number(b.price_credits) >= 0 && (b.category_id === null || b.category_id === undefined || typeof b.category_id === "string" && UUID.test(b.category_id)) && (b.slot === undefined || b.slot === null || typeof b.slot === "string" && /^[a-z][a-z0-9_-]{0,39}$/.test(b.slot));
      if (!valid) return fail(res, 400, "invalid_input", "بيانات المنتج غير صالحة.");
      if (b.metadata !== undefined && (!object(b.metadata) || JSON.stringify(b.metadata).length > 5000)) return fail(res, 400, "invalid_input", "بيانات معاينة المنتج غير صالحة.");
      let metadata: Record<string, unknown> = b.metadata ?? {};
      const slot = typeof b.slot === "string" ? b.slot : "profile";
      if (kind === "subscription") {
        const planKey = b.plan_key, duration = Number(b.duration_days);
        if (typeof planKey !== "string" || !/^[a-z][a-z0-9_]{0,63}$/.test(planKey) || !Number.isInteger(duration) || duration < 1 || duration > 3650) return fail(res, 400, "invalid_input", "بيانات الاشتراك غير صالحة.");
        try { const plans = await db(`atlas_subscription_plans?plan_key=eq.${encodeURIComponent(planKey)}&scope=eq.user&is_active=eq.true&select=plan_key&limit=1`); if (!plans?.length) return fail(res, 400, "invalid_input", "الخطة غير موجودة أو غير نشطة لحساب المستخدم."); } catch { return fail(res, 503, "store_unavailable", "تعذر التحقق من الخطة."); }
        metadata = { ...metadata, plan_key: planKey, duration_days: duration };
      }
      try {
        const row = { slug: b.slug, name: b.name.trim(), description: typeof b.description === "string" ? b.description.slice(0, 2000) : "", kind, category_id: b.category_id || null, slot: kind === "subscription" ? "subscription" : slot, price_credits: b.price_credits, metadata, is_visible: b.is_visible !== false, is_active: b.is_active !== false, sort_order: Number.isInteger(b.sort_order) ? b.sort_order : 0 };
        const r = await db("atlas_store_products", { method: "POST", headers: { Prefer: "return=representation" }, body: JSON.stringify(row) });
        await adminAudit(db, req, "product.create", "product", r?.[0]?.id || "unknown"); return res.status(201).json(r?.[0]);
      } catch { return fail(res, 503, "store_unavailable", "تعذر حفظ المنتج."); }
    },
    adminProductUpdate: async (req: Request, res: Response) => {
      if (!adminAllowed(req, res)) return;
      const id = String(req.params.id || ""); if (!UUID.test(id)) return fail(res, 400, "invalid_input", "معرّف المنتج غير صالح.");
      const b = req.body; if (!object(b)) return fail(res, 400, "invalid_input", "بيانات المنتج غير صالحة.");
      const patch: Record<string, unknown> = {};
      if (b.slug !== undefined) { if (typeof b.slug !== "string" || !SLUG.test(b.slug)) return fail(res, 400, "invalid_input", "معرّف المنتج غير صالح."); patch.slug = b.slug; }
      if (b.name !== undefined) { if (typeof b.name !== "string" || !b.name.trim() || b.name.length > 120) return fail(res, 400, "invalid_input", "اسم المنتج غير صالح."); patch.name = b.name.trim(); }
      if (b.description !== undefined) { if (typeof b.description !== "string" || b.description.length > 2000) return fail(res, 400, "invalid_input", "وصف المنتج غير صالح."); patch.description = b.description; }
      if (b.category_id !== undefined) { if (!(b.category_id === null || typeof b.category_id === "string" && UUID.test(b.category_id))) return fail(res, 400, "invalid_input", "فئة المنتج غير صالحة."); patch.category_id = b.category_id; }
      if (b.slot !== undefined) { if (typeof b.slot !== "string" || !/^[a-z][a-z0-9_-]{0,39}$/.test(b.slot)) return fail(res, 400, "invalid_input", "خانة العنصر غير صالحة."); patch.slot = b.slot; }
      if (b.price_credits !== undefined) { if (!Number.isSafeInteger(b.price_credits) || Number(b.price_credits) < 0) return fail(res, 400, "invalid_input", "سعر المنتج غير صالح."); patch.price_credits = b.price_credits; }
      if (b.metadata !== undefined) { if (!object(b.metadata) || JSON.stringify(b.metadata).length > 5000) return fail(res, 400, "invalid_input", "بيانات المعاينة غير صالحة."); patch.metadata = b.metadata; }
      for (const key of ["is_active", "is_visible"] as const) if (b[key] !== undefined) { if (typeof b[key] !== "boolean") return fail(res, 400, "invalid_input", "حالة المنتج غير صالحة."); patch[key] = b[key]; }
      if (b.is_active !== undefined && b.is_visible === undefined) patch.is_visible = b.is_active;
      if (b.sort_order !== undefined) { if (!Number.isInteger(b.sort_order)) return fail(res, 400, "invalid_input", "ترتيب المنتج غير صالح."); patch.sort_order = b.sort_order; }
      if (!Object.keys(patch).length) return fail(res, 400, "invalid_input", "لم تُرسل تغييرات.");
      patch.updated_at = new Date().toISOString();
      try {
        const current = (await db(`atlas_store_products?id=eq.${encodeURIComponent(id)}&select=id,kind,metadata&limit=1`))?.[0];
        if (!current) return fail(res, 404, "not_found", "المنتج غير موجود.");
        if (b.kind !== undefined && b.kind !== current.kind) return fail(res, 400, "invalid_input", "لا يمكن تغيير نوع المنتج بعد إنشائه.");
        if (current.kind === "subscription") {
          const metadata = b.metadata === undefined ? current.metadata : b.metadata;
          const planKey = metadata?.plan_key, duration = Number(metadata?.duration_days);
          if (!object(metadata) || typeof planKey !== "string" || !/^[a-z][a-z0-9_]{0,63}$/.test(planKey) || !Number.isInteger(duration) || duration < 1 || duration > 3650) return fail(res, 400, "invalid_input", "بيانات اشتراك المنتج غير صالحة.");
          if (b.slot !== undefined && b.slot !== "subscription") return fail(res, 400, "invalid_input", "خانة منتج الاشتراك غير قابلة للتغيير.");
          const plans = await db(`atlas_subscription_plans?plan_key=eq.${encodeURIComponent(planKey)}&scope=eq.user&is_active=eq.true&select=plan_key&limit=1`);
          if (!plans?.length) return fail(res, 400, "invalid_input", "الخطة غير موجودة أو غير نشطة لحساب المستخدم.");
          patch.metadata = { ...metadata, plan_key: planKey, duration_days: duration };
          patch.slot = "subscription";
        }
        const r = await db(`atlas_store_products?id=eq.${encodeURIComponent(id)}`, { method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify(patch) });
        if (!r?.[0]) return fail(res, 404, "not_found", "المنتج غير موجود.");
        await adminAudit(db, req, "product.update", "product", id); return res.json(r[0]);
      }
      catch { return fail(res, 503, "store_unavailable", "تعذر تحديث المنتج."); }
    },
    adminProductDelete: async (req: Request, res: Response) => {
      if (!adminAllowed(req, res)) return;
      const id = String(req.params.id || ""); if (!UUID.test(id)) return fail(res, 400, "invalid_input", "معرّف المنتج غير صالح.");
      try { const r = await db(`atlas_store_products?id=eq.${encodeURIComponent(id)}`, { method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify({ is_active: false, is_visible: false, updated_at: new Date().toISOString() }) }); if (!r?.[0]) return fail(res, 404, "not_found", "المنتج غير موجود."); await adminAudit(db, req, "product.disable", "product", id); return res.json({ ok: true }); }
      catch { return fail(res, 503, "store_unavailable", "تعذر تعطيل المنتج."); }
    },
    adminCodes: async (_req: Request, res: Response) => {
      try { const rows = await db("atlas_store_codes?select=id,code_hint,reward_type,credits,product_id,plan_key,duration_days,valid_from,valid_until,max_uses,redeemed_count,is_active,created_at&order=created_at.desc&limit=200"); return res.json(rows || []); }
      catch { return fail(res, 503, "store_unavailable", "تعذر تحميل سجل الأكواد."); }
    },
    adminCodeCreate: async (req: Request, res: Response) => {
      if (!adminAllowed(req, res)) return;
      const b = req.body; if (!object(b)) return fail(res, 400, "invalid_input", "بيانات الرمز غير صالحة.");
      const reward = String(b.reward_type || b.kind || "");
      if (!["credits", "product", "subscription"].includes(reward)) return fail(res, 400, "invalid_input", "نوع المكافأة غير صالح.");
      const maxUses = b.max_uses === undefined ? 1 : Number(b.max_uses);
      if (!Number.isInteger(maxUses) || maxUses < 1 || maxUses > 10000) return fail(res, 400, "invalid_input", "حد الاستخدام يجب أن يكون بين 1 و10000.");
      const validFrom = b.valid_from === undefined ? new Date().toISOString() : b.valid_from;
      const validUntil = b.valid_until === undefined || b.valid_until === null || b.valid_until === "" ? null : b.valid_until;
      if (!validDate(validFrom) || validUntil !== null && (!validDate(validUntil) || Date.parse(validUntil) <= Date.parse(validFrom))) return fail(res, 400, "invalid_input", "فترة صلاحية الرمز غير صالحة.");
      const payload: Record<string, unknown> = { reward_type: reward, max_uses: maxUses, valid_from: validFrom, valid_until: validUntil, code_hash: "", code_hint: "", created_by: adminId(req), is_active: true };
      if (reward === "credits") { const credits = b.credits ?? b.amount; if (!Number.isSafeInteger(credits) || Number(credits) <= 0 || Number(credits) > 1000000000) return fail(res, 400, "invalid_input", "مقدار الرصيد غير صالح."); payload.credits = credits; }
      if (reward === "product") { const id = b.product_id; if (typeof id !== "string" || !UUID.test(id)) return fail(res, 400, "invalid_input", "المنتج غير صالح."); try { const p = await db(`atlas_store_products?id=eq.${encodeURIComponent(id)}&select=id&limit=1`); if (!p?.length) return fail(res, 400, "invalid_input", "المنتج غير موجود."); } catch { return fail(res, 503, "store_unavailable", "تعذر التحقق من المنتج."); } payload.product_id = id; }
      if (reward === "subscription") {
        const planKey = b.plan_key ?? b.subscription_plan, duration = Number(b.duration_days);
        if (typeof planKey !== "string" || !/^[a-z][a-z0-9_]{0,63}$/.test(planKey) || !Number.isInteger(duration) || duration < 1 || duration > 3650) return fail(res, 400, "invalid_input", "بيانات الاشتراك غير صالحة.");
        try { const plans = await db(`atlas_subscription_plans?plan_key=eq.${encodeURIComponent(planKey)}&scope=eq.user&is_active=eq.true&select=plan_key&limit=1`); if (!plans?.length) return fail(res, 400, "invalid_input", "الخطة غير موجودة أو غير نشطة لحساب المستخدم."); } catch { return fail(res, 503, "store_unavailable", "تعذر التحقق من الخطة."); }
        payload.plan_key = planKey; payload.duration_days = duration;
      }
      const code = (deps.codeGenerator || makeCode)(); const normalized = normalizeStoreCode(code);
      if (!normalized) return fail(res, 500, "code_generation_failed", "تعذر إنشاء الرمز.");
      payload.code_hash = hashStoreCode(normalized); payload.code_hint = normalized.slice(-4);
      try {
        const r = await db("atlas_store_codes", { method: "POST", headers: { Prefer: "return=representation" }, body: JSON.stringify(payload) });
        await adminAudit(db, req, "code.create", "code", r?.[0]?.id || "unknown");
        return res.status(201).json({ id: r?.[0]?.id, code, reward_type: reward, code_hint: payload.code_hint });
      } catch { return fail(res, 503, "store_unavailable", "تعذر إنشاء الرمز."); }
    },
    adminCodeUpdate: async (req: Request, res: Response) => {
      if (!adminAllowed(req, res)) return;
      const id = String(req.params.id || ""); if (!UUID.test(id) || !object(req.body) || typeof req.body.is_active !== "boolean") return fail(res, 400, "invalid_input", "بيانات الرمز غير صالحة.");
      try { const r = await db(`atlas_store_codes?id=eq.${encodeURIComponent(id)}`, { method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify({ is_active: req.body.is_active }) }); if (!r?.[0]) return fail(res, 404, "not_found", "الرمز غير موجود."); await adminAudit(db, req, "code.update", "code", id); return res.json({ ok: true }); }
      catch { return fail(res, 503, "store_unavailable", "تعذر تحديث الرمز."); }
    },
    botProfile: async (req: Request, res: Response) => {
      if (!botAuth(req, res, deps.secret)) return;
      const discordId = (req.method === "GET" ? req.query.discord_id : req.body?.discord_id);
      if (!validDiscordId(discordId)) return fail(res, 400, "invalid_input", "Discord ID غير صالح.");
      try {
        const id = encodeURIComponent(discordId);
        const [wallet, items, equipped, profile, userRows] = await Promise.all([
          db(`atlas_store_wallets?discord_id=eq.${id}&select=balance&limit=1`),
          db(`atlas_store_inventory?discord_id=eq.${id}&select=product_id,acquired_at,product:atlas_store_products(id,slug,name,slot,metadata)&order=acquired_at.desc&limit=50`),
          db(`atlas_store_equipped?discord_id=eq.${id}&select=slot,product_id,product:atlas_store_products(id,slug,name,metadata)&order=slot.asc&limit=20`),
          db(`atlas_store_profiles?discord_id=eq.${id}&select=bio&limit=1`),
          db(`atlas_discord_users?discord_id=eq.${id}&select=display_name,username&limit=1`),
        ]);
        const balance = wallet?.[0]?.balance ?? 0;
        return res.json({ discord_id: discordId, credits: balance, wallet: { balance }, inventory: items || [], equipped: equipped || [], profile: { bio: profile?.[0]?.bio || "", display_name: userRows?.[0]?.display_name || userRows?.[0]?.username || "" } });
      } catch { return fail(res, 503, "store_unavailable", "تعذر تحميل ملف المتجر."); }
    },
    botEarn: async (req: Request, res: Response) => {
      if (!botAuth(req, res, deps.secret)) return;
      const { discord_id: discordId, kind, request_id: requestId } = req.body || {};
      if (!validDiscordId(discordId) || !["daily", "work"].includes(kind) || typeof requestId !== "string" || !/^\d{5,30}$/.test(requestId)) return fail(res, 400, "invalid_input", "بيانات المكافأة غير صالحة.");
      const idem = `bot:${discordId}:${kind}:${requestId}`;
      try { const result = await serviceRoleRpc(db, "atlas_store_earn", { p_discord_id: discordId, p_reason: kind, p_idempotency_key: idem }); if (result?.success === false) return res.status(409).json({ error: "المكافأة غير متاحة الآن.", code: "reward_cooldown", retry_after_seconds: Math.max(1, Number(result.remaining_seconds) || 1) }); return res.json(result); }
      catch (e) { const err = safeRpcError(e, "earn_failed"); return fail(res, rpcStatus(e), err.code, err.error === "earn_failed" ? "تعذر إضافة المكافأة." : err.error); }
    },
    botRedeem: async (req: Request, res: Response) => {
      if (!botAuth(req, res, deps.secret)) return;
      const normalized = normalizeStoreCode(req.body?.code), discordId = req.body?.discord_id;
      if (!normalized || !validDiscordId(discordId)) return fail(res, 400, "invalid_input", "بيانات الاسترداد غير صالحة.");
      try {
        const owners = await db(`atlas_discord_users?discord_id=eq.${encodeURIComponent(discordId)}&select=user_id&limit=1`);
        const userId = owners?.[0]?.user_id || null;
        return res.json(await serviceRoleRpc(db, "atlas_store_redeem", { p_code_hash: hashStoreCode(normalized), p_user_id: userId, p_discord_id: discordId }));
      } catch (e) { const err = safeRpcError(e, "redemption_failed"); return fail(res, rpcStatus(e), err.code, err.error === "redemption_failed" ? "تعذر استرداد الرمز." : err.error); }
    },
  };
  return routes;
}

/** Registers the public, signed-in, admin, and bot-to-server endpoint contract. */
export function registerAtlasStore(app: Express, deps: StoreDeps) {
  const r = createAtlasStore(deps), admin = [deps.auth, deps.allow("store:write")];
  app.get("/api/atlas/store/catalog", r.catalog);
  app.get("/api/atlas/store/me", r.me);
  app.post("/api/atlas/store/purchase", r.purchase);
  app.post("/api/atlas/store/equip", r.equip);
  app.patch("/api/atlas/store/profile", r.profile);
  app.post("/api/atlas/store/redeem", r.redeem);
  app.get("/api/atlas/admin/store/plans", ...admin, r.adminPlans);
  app.get("/api/atlas/admin/store/categories", ...admin, r.adminCategories);
  app.post("/api/atlas/admin/store/categories", ...admin, r.adminCategoryCreate);
  app.patch("/api/atlas/admin/store/categories/:id", ...admin, r.adminCategoryUpdate);
  app.delete("/api/atlas/admin/store/categories/:id", ...admin, r.adminCategoryDelete);
  app.get("/api/atlas/admin/store/products", ...admin, r.adminProducts);
  app.post("/api/atlas/admin/store/products", ...admin, r.adminProductCreate);
  app.patch("/api/atlas/admin/store/products/:id", ...admin, r.adminProductUpdate);
  app.delete("/api/atlas/admin/store/products/:id", ...admin, r.adminProductDelete);
  app.get("/api/atlas/admin/store/codes", ...admin, r.adminCodes);
  app.post("/api/atlas/admin/store/codes", ...admin, r.adminCodeCreate);
  app.patch("/api/atlas/admin/store/codes/:id", ...admin, r.adminCodeUpdate);
  app.get("/api/atlas/bot/store/profile", r.botProfile);
  app.post("/api/atlas/bot/store/profile", r.botProfile);
  app.post("/api/atlas/bot/store/redeem", r.botRedeem);
  app.post("/api/atlas/bot/store/earn", r.botEarn);
}
