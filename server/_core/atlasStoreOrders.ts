import type { Express, Request, Response } from "express";
import type { StoreDb, StoreIdentity } from "./atlasStore.js";

type Deps = { db: StoreDb; dashboardUserAuth: (req: Request, res: Response) => Promise<StoreIdentity | null> };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DISCORD = /^[0-9]{5,30}$/;
const fail = (res: Response, status: number, code: string, error: string) => res.status(status).json({ code, error });
const noStore = (res: Response) => res.setHeader("Cache-Control", "no-store, private");
export function validateReview(body: unknown): { product_id: string; rating: number; comment: string } | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const b = body as Record<string, unknown>;
  if (typeof b.product_id !== "string" || !UUID.test(b.product_id) || !Number.isInteger(b.rating) || Number(b.rating) < 1 || Number(b.rating) > 5) return null;
  if (b.comment !== undefined && (typeof b.comment !== "string" || b.comment.length > 500)) return null;
  return { product_id: b.product_id, rating: Number(b.rating), comment: typeof b.comment === "string" ? b.comment.trim() : "" };
}
export function registerAtlasStoreOrders(app: Express, deps: Deps) {
  app.get("/api/atlas/store/orders", async (req, res) => {
    noStore(res);
    const identity = await deps.dashboardUserAuth(req, res);
    if (!identity) return;
    if (!DISCORD.test(identity.discordId || "")) return fail(res, 403, "discord_identity_required", "اربط حساب Discord أولاً.");
    try {
      const orders = await deps.db(`atlas_store_orders?discord_id=eq.${encodeURIComponent(identity.discordId!)}&select=product_id,product_name,product_slug,product_kind,price_credits,reference,created_at&order=created_at.desc&limit=100`);
      return res.json(Array.isArray(orders) ? orders : []);
    } catch { return fail(res, 503, "orders_unavailable", "تعذر تحميل سجل الطلبات."); }
  });
  app.get("/api/atlas/store/products/:productId/reviews", async (req, res) => {
    const id = String(req.params.productId || "");
    if (!UUID.test(id)) return fail(res, 400, "invalid_input", "معرّف المنتج غير صالح.");
    try {
      const rows = await deps.db(`atlas_store_reviews?product_id=eq.${encodeURIComponent(id)}&select=rating,comment,created_at,updated_at&order=created_at.desc&limit=50`);
      return res.json(Array.isArray(rows) ? rows : []);
    } catch { return fail(res, 503, "reviews_unavailable", "تعذر تحميل التقييمات."); }
  });
  app.post("/api/atlas/store/reviews", async (req, res) => {
    noStore(res);
    const identity = await deps.dashboardUserAuth(req, res);
    if (!identity) return;
    if (!DISCORD.test(identity.discordId || "")) return fail(res, 403, "discord_identity_required", "اربط حساب Discord أولاً.");
    const input = validateReview(req.body);
    if (!input) return fail(res, 400, "invalid_input", "التقييم أو التعليق غير صالح.");
    try {
      const result = await deps.db("rpc/atlas_store_submit_review", { method: "POST", headers: { Prefer: "return=representation" }, body: JSON.stringify({ p_user_id: identity.userId, p_discord_id: identity.discordId, p_product_id: input.product_id, p_rating: input.rating, p_comment: input.comment }) });
      return res.json(result);
    } catch (error) {
      const code = String((error as { code?: string })?.code || "");
      const message = String((error as { upstreamMessage?: string })?.upstreamMessage || "").toLowerCase();
      if (code === "42501" || message.includes("purchase_required")) return fail(res, 403, "purchase_required", "يمكن تقييم المنتجات التي اشتريتها فقط.");
      if (code === "22023") return fail(res, 400, "invalid_input", "التقييم أو التعليق غير صالح.");
      return fail(res, 503, "review_unavailable", "تعذر حفظ التقييم.");
    }
  });
}
