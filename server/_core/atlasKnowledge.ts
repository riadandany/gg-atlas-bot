import type { Express, Request, RequestHandler, Response } from "express";
import { validateHelpArticleInput, type HelpArticleInput } from "../../shared/knowledge.js";

type AdminActor = { id: string };
type Deps = {
  db: (path: string, init?: RequestInit) => Promise<any>;
  auth: RequestHandler;
  allow: (permission: string) => RequestHandler;
  sameOrigin: (req: Request) => boolean;
  audit?: (admin: AdminActor, action: string, targetType: string, targetId: string) => Promise<void>;
};

const articleId = (value: unknown): value is string => typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
const objectBody = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === "object" && !Array.isArray(value));
const adminOf = (req: Request) => (req as Request & { admin?: AdminActor }).admin;
const missingSchema = (error: unknown) => {
  const code = error && typeof error === "object" ? String((error as { code?: unknown }).code || "") : "";
  return ["42P01", "PGRST202", "PGRST205", "PGRST204"].includes(code);
};
const storageFailure = (res: Response, error: unknown) => {
  if (missingSchema(error)) return res.status(503).json({ error: "قاعدة المعرفة غير مُهيأة بعد. يلزم تطبيق ترحيل atlas_help_knowledge_migration.sql عند موعد النشر النهائي.", code: "knowledge_schema_missing" });
  return res.status(503).json({ error: "تعذر الوصول إلى قاعدة المعرفة؛ لم يتم تأكيد التغيير.", code: "knowledge_storage_unavailable" });
};
const sortValue = (value: unknown) => Number.isInteger(value) && Number(value) >= 0 && Number(value) <= 100000 ? Number(value) : 0;

export function registerAtlasKnowledge(app: Express, { db, auth, allow, sameOrigin, audit }: Deps) {
  app.get("/api/atlas/public/help-articles", async (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      const rows = await db("atlas_help_articles?is_published=eq.true&select=id,category,question,answer,sort_order,is_published,updated_at&order=sort_order.asc,category.asc&limit=500");
      return res.json(Array.isArray(rows) ? rows : []);
    } catch (error) { return storageFailure(res, error); }
  });

  app.get("/api/atlas/admin/knowledge", auth, allow("features:write"), async (_req, res) => {
    try {
      const rows = await db("atlas_help_articles?select=id,category,question,answer,sort_order,is_published,updated_at&order=sort_order.asc,category.asc&limit=500");
      return res.json(Array.isArray(rows) ? rows : []);
    } catch (error) { return storageFailure(res, error); }
  });

  app.post("/api/atlas/admin/knowledge", auth, allow("features:write"), async (req, res) => {
    if (!sameOrigin(req)) return res.status(403).json({ error: "تم رفض الطلب لعدم تطابق مصدره.", code: "origin_mismatch" });
    if (!validateHelpArticleInput(req.body)) return res.status(400).json({ error: "تحقق من التصنيف والسؤال والإجابة والترتيب.", code: "invalid_help_article" });
    const body = req.body as HelpArticleInput;
    try {
      const rows = await db("atlas_help_articles", {
        method: "POST", headers: { Prefer: "return=representation" },
        body: JSON.stringify({
          category: body.category.trim(), question: body.question.trim(), answer: body.answer.trim(),
          sort_order: sortValue(body.sort_order), is_published: body.is_published === true,
          updated_by: adminOf(req)?.id || null,
        }),
      });
      const saved = rows?.[0];
      if (!saved) return res.status(503).json({ error: "لم يؤكد مخزن البيانات حفظ المقال.", code: "knowledge_storage_unavailable" });
      if (adminOf(req)) await audit?.(adminOf(req)!, "help_article_create", "help_article", String(saved.id));
      return res.status(201).json(saved);
    } catch (error) { return storageFailure(res, error); }
  });

  app.patch("/api/atlas/admin/knowledge/:id", auth, allow("features:write"), async (req, res) => {
    if (!sameOrigin(req)) return res.status(403).json({ error: "تم رفض الطلب لعدم تطابق مصدره.", code: "origin_mismatch" });
    if (!articleId(req.params.id) || !objectBody(req.body)) return res.status(400).json({ error: "معرّف المقال أو بياناته غير صالحة.", code: "invalid_help_article" });
    const allowed = new Set(["category", "question", "answer", "sort_order", "is_published"]);
    if (!Object.keys(req.body).length || Object.keys(req.body).some((key) => !allowed.has(key))) return res.status(400).json({ error: "حقول المقال غير صالحة.", code: "invalid_help_article" });
    try {
      const currentRows = await db(`atlas_help_articles?id=eq.${encodeURIComponent(req.params.id)}&select=id,category,question,answer,sort_order,is_published&limit=1`);
      const current = currentRows?.[0];
      if (!current) return res.status(404).json({ error: "المقال غير موجود.", code: "help_article_not_found" });
      const next = { ...current, ...req.body };
      if (!validateHelpArticleInput(next)) return res.status(400).json({ error: "تحقق من التصنيف والسؤال والإجابة والترتيب.", code: "invalid_help_article" });
      const rows = await db(`atlas_help_articles?id=eq.${encodeURIComponent(req.params.id)}`, {
        method: "PATCH", headers: { Prefer: "return=representation" },
        body: JSON.stringify({
          category: next.category.trim(), question: next.question.trim(), answer: next.answer.trim(),
          sort_order: sortValue(next.sort_order), is_published: next.is_published === true,
          updated_by: adminOf(req)?.id || null,
        }),
      });
      const saved = rows?.[0];
      if (!saved) return res.status(404).json({ error: "المقال غير موجود أو لم يؤكد المخزن التحديث.", code: "help_article_not_found" });
      if (adminOf(req)) await audit?.(adminOf(req)!, "help_article_update", "help_article", req.params.id);
      return res.json(saved);
    } catch (error) { return storageFailure(res, error); }
  });

  app.delete("/api/atlas/admin/knowledge/:id", auth, allow("features:write"), async (req, res) => {
    if (!sameOrigin(req)) return res.status(403).json({ error: "تم رفض الطلب لعدم تطابق مصدره.", code: "origin_mismatch" });
    if (!articleId(req.params.id)) return res.status(400).json({ error: "معرّف المقال غير صالح.", code: "invalid_help_article" });
    try {
      const rows = await db(`atlas_help_articles?id=eq.${encodeURIComponent(req.params.id)}&select=id`, { method: "DELETE", headers: { Prefer: "return=representation" } });
      if (!rows?.length) return res.status(404).json({ error: "المقال غير موجود.", code: "help_article_not_found" });
      if (adminOf(req)) await audit?.(adminOf(req)!, "help_article_delete", "help_article", req.params.id);
      return res.json({ ok: true });
    } catch (error) { return storageFailure(res, error); }
  });
}
