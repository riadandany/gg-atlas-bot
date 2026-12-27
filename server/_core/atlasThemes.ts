import { createHash } from "node:crypto";
import type { Express } from "express";
import { isBuiltinTheme, mergeThemes } from "../../shared/themes.js";

type Db = (path: string, init?: RequestInit) => Promise<any>;
const TABLE = "atlas_bot_themes";
const LIST = `${TABLE}?select=id,name,color,hidden,avatar_hash,banner_hash&order=created_at`;

export function registerThemes(app: Express, { db, auth, allow, sameOrigin }: { db: Db; auth: any; allow: (p: any) => any; sameOrigin: (req: any) => boolean }) {
  app.get("/api/atlas/themes", async (_req, res) => {
    // Before the migration runs, the built-in themes still work.
    const rows = await db(LIST).catch(() => []);
    res.json(mergeThemes(rows || []).filter((t) => !t.hidden));
  });
  app.get("/api/atlas/themes/:id/:kind", async (req, res) => {
    const { id, kind } = req.params;
    if (!/^[a-z0-9-]{1,40}$/.test(id) || (kind !== "avatar" && kind !== "banner")) return res.status(404).end();
    try {
      const data = (await db(`${TABLE}?id=eq.${id}&select=${kind}`))?.[0]?.[kind];
      if (!data) return res.status(404).end();
      res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
      return res.type("image/jpeg").send(Buffer.from(data.split(",")[1], "base64"));
    } catch { return res.status(503).end(); }
  });
  app.get("/api/atlas/admin/themes", auth, allow("settings:read"), async (_req, res) => {
    try { return res.json(mergeThemes(await db(LIST))); }
    catch { return res.status(503).json({ error: "تعذر تحميل التصاميم. شغّل ملف atlas_bot_themes_migration.sql في Supabase." }); }
  });
  app.post("/api/atlas/admin/themes", auth, allow("settings:write"), async (req, res) => {
    const bad = (status: number, error: string) => res.status(status).json({ error });
    if (!sameOrigin(req)) return bad(403, "طلب غير مسموح");
    const { id, name, color, avatar, banner } = req.body || {};
    if (typeof id !== "string" || !/^[a-z0-9-]{1,40}$/.test(id)) return bad(400, "معرّف غير صالح");
    if (typeof name !== "string" || !name.trim() || name.length > 40) return bad(400, "اسم التصميم من 1 إلى 40 حرفاً");
    if (typeof color !== "string" || !/^#[0-9a-fA-F]{6}$/.test(color)) return bad(400, "لون غير صالح");
    const row: Record<string, unknown> = { id, name: name.trim(), color, hidden: false };
    for (const [kind, value, max] of [["avatar", avatar, 90_000], ["banner", banner, 400_000]] as const) {
      if (value === undefined) continue;
      if (typeof value !== "string" || value.length >= max || !/^data:image\/jpeg;base64,/.test(value)) return bad(400, "صورة غير صالحة أو كبيرة");
      row[kind] = value;
      row[`${kind}_hash`] = createHash("sha256").update(Buffer.from(value.split(",")[1], "base64")).digest("hex");
    }
    try {
      const exists = (await db(`${TABLE}?id=eq.${id}&select=id`))?.length;
      if (!exists && !isBuiltinTheme(id) && (!row.avatar || !row.banner)) return bad(400, "التصميم الجديد يحتاج صورة وبانر");
      await db(`${TABLE}?on_conflict=id`, { method: "POST", headers: { Prefer: "resolution=merge-duplicates" }, body: JSON.stringify([row]) });
      return res.json({ ok: true });
    } catch { return bad(503, "تعذر الحفظ"); }
  });
  // mode=hide removes a built-in theme; otherwise the saved row is deleted (a built-in returns to its original).
  app.delete("/api/atlas/admin/themes/:id", auth, allow("settings:write"), async (req, res) => {
    const id = req.params.id;
    if (!sameOrigin(req) || !/^[a-z0-9-]{1,40}$/.test(id)) return res.status(403).json({ error: "طلب غير مسموح" });
    try {
      if (req.query.mode === "hide" && isBuiltinTheme(id)) await db(`${TABLE}?on_conflict=id`, { method: "POST", headers: { Prefer: "resolution=merge-duplicates" }, body: JSON.stringify([{ id, hidden: true }]) });
      else await db(`${TABLE}?id=eq.${id}`, { method: "DELETE" });
      return res.json({ ok: true });
    } catch { return res.status(503).json({ error: "تعذر الحذف" }); }
  });
}
