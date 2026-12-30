import type { Express, Request, RequestHandler } from "express";
import { normalizeTeamOperation, validateTeamOperationInput, validateTeamOperationPatch } from "../../shared/teamOperations.js";

type AdminActor = { id: string };
type Deps = {
  db: (path: string, init?: RequestInit) => Promise<any>;
  auth: RequestHandler;
  allow: (permission: string) => RequestHandler;
  sameOrigin: (req: Request) => boolean;
  audit?: (admin: AdminActor, action: string, targetType: string, targetId: string) => Promise<void>;
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const actorOf = (req: Request) => (req as Request & { admin?: AdminActor }).admin;
const storageError = (error: unknown) => {
  const code = error && typeof error === "object" ? String((error as { code?: unknown }).code || "") : "";
  return ["42P01", "PGRST202", "PGRST205", "PGRST204"].includes(code)
    ? { error: "سجلات تشغيل الفريق غير مهيأة بعد. يلزم تطبيق atlas_team_operations_migration.sql يدوياً عند النشر.", code: "team_operations_schema_missing" }
    : { error: "تعذر الوصول إلى سجلات تشغيل الفريق.", code: "team_operations_storage_unavailable" };
};

export function registerAtlasTeamOperations(app: Express, { db, auth, allow, sameOrigin, audit }: Deps) {
  const root = "/api/atlas/admin/team-operations";
  app.get(root, auth, allow("settings:read"), async (req, res) => {
    const limitRaw = req.query.limit === undefined ? "50" : String(req.query.limit);
    const offsetRaw = req.query.offset === undefined ? "0" : String(req.query.offset);
    if (!/^\d{1,3}$/.test(limitRaw) || !/^\d{1,6}$/.test(offsetRaw)) return res.status(400).json({ error: "حد القراءة أو الإزاحة غير صالح.", code: "invalid_pagination" });
    const limit = Number(limitRaw), offset = Number(offsetRaw);
    if (limit < 1 || limit > 100 || offset > 100000) return res.status(400).json({ error: "يسمح بحد أقصى 100 سجل وإزاحة حتى 100000.", code: "invalid_pagination" });
    try {
      const rows = await db(`atlas_team_operations?select=id,kind,title,description,owner,due_at,status,progress,created_at,updated_at&order=due_at.asc.nullslast,created_at.desc&limit=${limit}&offset=${offset}`);
      return res.json(Array.isArray(rows) ? rows : []);
    } catch (error) { return res.status(503).json(storageError(error)); }
  });

  app.post(root, auth, allow("settings:write"), async (req, res) => {
    if (!sameOrigin(req)) return res.status(403).json({ error: "تم رفض الطلب لعدم تطابق مصدره.", code: "origin_mismatch" });
    if (!validateTeamOperationInput(req.body)) return res.status(400).json({ error: "بيانات سجل تشغيل الفريق غير صالحة.", code: "invalid_team_operation" });
    try {
      const rows = await db("atlas_team_operations", { method: "POST", headers: { Prefer: "return=representation" }, body: JSON.stringify(normalizeTeamOperation(req.body)) });
      const saved = rows?.[0];
      if (!saved) return res.status(503).json({ error: "لم يؤكد المخزن إنشاء السجل.", code: "team_operations_storage_unavailable" });
      const actor = actorOf(req); if (actor) await audit?.(actor, "team_operation_create", "team_operation", String(saved.id));
      return res.status(201).json(saved);
    } catch (error) { return res.status(503).json(storageError(error)); }
  });

  app.patch(`${root}/:id`, auth, allow("settings:write"), async (req, res) => {
    if (!sameOrigin(req)) return res.status(403).json({ error: "تم رفض الطلب لعدم تطابق مصدره.", code: "origin_mismatch" });
    if (!UUID.test(req.params.id) || !validateTeamOperationPatch(req.body)) return res.status(400).json({ error: "معرّف السجل أو حقوله غير صالحة.", code: "invalid_team_operation" });
    try {
      const currentRows = await db(`atlas_team_operations?id=eq.${encodeURIComponent(req.params.id)}&select=id,kind,title,description,owner,due_at,status,progress&limit=1`);
      const current = currentRows?.[0];
      if (!current) return res.status(404).json({ error: "السجل غير موجود.", code: "team_operation_not_found" });
      const { id: _id, ...editableCurrent } = current;
      const next = { ...editableCurrent, ...req.body };
      if (!validateTeamOperationInput(next)) return res.status(400).json({ error: "بيانات سجل تشغيل الفريق غير صالحة.", code: "invalid_team_operation" });
      const rows = await db(`atlas_team_operations?id=eq.${encodeURIComponent(req.params.id)}`, { method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify(normalizeTeamOperation(next)) });
      const saved = rows?.[0];
      if (!saved) return res.status(404).json({ error: "السجل غير موجود أو لم يؤكد المخزن التحديث.", code: "team_operation_not_found" });
      const actor = actorOf(req); if (actor) await audit?.(actor, "team_operation_update", "team_operation", req.params.id);
      return res.json(saved);
    } catch (error) { return res.status(503).json(storageError(error)); }
  });

  app.delete(`${root}/:id`, auth, allow("settings:write"), async (req, res) => {
    if (!sameOrigin(req)) return res.status(403).json({ error: "تم رفض الطلب لعدم تطابق مصدره.", code: "origin_mismatch" });
    if (!UUID.test(req.params.id)) return res.status(400).json({ error: "معرّف السجل غير صالح.", code: "invalid_team_operation" });
    try {
      const rows = await db(`atlas_team_operations?id=eq.${encodeURIComponent(req.params.id)}&select=id`, { method: "DELETE", headers: { Prefer: "return=representation" } });
      if (!rows?.length) return res.status(404).json({ error: "السجل غير موجود.", code: "team_operation_not_found" });
      const actor = actorOf(req); if (actor) await audit?.(actor, "team_operation_delete", "team_operation", req.params.id);
      return res.json({ ok: true });
    } catch (error) { return res.status(503).json(storageError(error)); }
  });
}
