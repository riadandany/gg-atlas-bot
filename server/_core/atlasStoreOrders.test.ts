import { describe, expect, it, vi } from "vitest";
import { registerAtlasStoreOrders, validateReview } from "./atlasStoreOrders";

const identity = { userId: "11111111-1111-4111-8111-111111111111", discordId: "123456789012345678" };
const product = "c5e5ec85-4444-4f81-a943-e143a252bc21";
function response() { const out: any = { statusCode: 200, headers: {}, status(n: number) { this.statusCode = n; return this; }, json(body: any) { this.body = body; return this; }, setHeader(k: string, v: string) { this.headers[k] = v; } }; return out; }
function request(body: any = {}) { return { body, params: { productId: product }, get: () => "Bearer token" } as any; }
function app() { const routes: Record<string, any> = {}; return { routes, get(path: string, handler: any) { routes[`GET ${path}`] = handler; }, post(path: string, handler: any) { routes[`POST ${path}`] = handler; } } as any; }

describe("Atlas order and review routes", () => {
  it("accepts bounded ratings/comments and rejects invalid payloads", () => {
    expect(validateReview({ product_id: product, rating: 5, comment: "  جميل  " })).toEqual({ product_id: product, rating: 5, comment: "جميل" });
    expect(validateReview({ product_id: product, rating: 6 })).toBeNull();
    expect(validateReview({ product_id: product, rating: 4, comment: "x".repeat(501) })).toBeNull();
    expect(validateReview({ product_id: "bad", rating: 4 })).toBeNull();
  });
  it("requires signed-in linked Discord identity for order history and asks for at most 100 rows", async () => {
    const db = vi.fn(async () => [{ product_name: "Hat" }]);
    const registry = app(); registerAtlasStoreOrders(registry, { db, dashboardUserAuth: vi.fn(async () => identity) });
    const res = response(); await registry.routes["GET /api/atlas/store/orders"](request(), res);
    expect(db).toHaveBeenCalledWith(expect.stringContaining("&limit=100"));
    expect(db).toHaveBeenCalledWith(expect.stringContaining(`discord_id=eq.${identity.discordId}`));
    expect(res.body).toEqual([{ product_name: "Hat" }]);
    expect(res.headers["Cache-Control"]).toContain("no-store");
  });
  it("keeps public reviews bounded and omits Discord identity", async () => {
    const db = vi.fn(async () => []); const registry = app();
    registerAtlasStoreOrders(registry, { db, dashboardUserAuth: vi.fn(async () => identity) });
    const res = response(); await registry.routes[`GET /api/atlas/store/products/:productId/reviews`](request(), res);
    expect(db).toHaveBeenCalledWith(expect.stringContaining("&limit=50"));
    expect(db).toHaveBeenCalledWith(expect.not.stringContaining("select=discord_id"));
    expect(res.body).toEqual([]);
  });
  it("does not call review RPC for invalid payload or missing identity", async () => {
    const db = vi.fn(); const registry = app();
    registerAtlasStoreOrders(registry, { db, dashboardUserAuth: vi.fn(async () => identity) });
    const bad = response(); await registry.routes["POST /api/atlas/store/reviews"](request({ product_id: product, rating: 0 }), bad);
    expect(bad.statusCode).toBe(400); expect(db).not.toHaveBeenCalled();
    const unauthRegistry = app(); registerAtlasStoreOrders(unauthRegistry, { db, dashboardUserAuth: vi.fn(async () => null) });
    const denied = response(); await unauthRegistry.routes["POST /api/atlas/store/reviews"](request({ product_id: product, rating: 4 }), denied);
    expect(db).not.toHaveBeenCalled();
  });
  it("sends server-derived identity to atomic verified review RPC", async () => {
    const db = vi.fn(async () => ({ rating: 4 })); const registry = app();
    registerAtlasStoreOrders(registry, { db, dashboardUserAuth: vi.fn(async () => identity) });
    const res = response(); await registry.routes["POST /api/atlas/store/reviews"](request({ product_id: product, rating: 4, comment: "works" }), res);
    expect(db).toHaveBeenCalledWith("rpc/atlas_store_submit_review", expect.objectContaining({
      method: "POST", body: JSON.stringify({ p_user_id: identity.userId, p_discord_id: identity.discordId, p_product_id: product, p_rating: 4, p_comment: "works" }),
    }));
    expect(res.body).toEqual({ rating: 4 });
  });
});
