import { useEffect, useState } from "react";
import { Plus, RefreshCw, Save, Trash2 } from "lucide-react";
import { TEAM_OPERATION_KINDS, TEAM_OPERATION_STATUSES, type TeamOperationInput, type TeamOperationKind, type TeamOperationStatus } from "@shared/teamOperations";

type Api = (path: string, method?: string, body?: unknown) => Promise<any>;
type Row = TeamOperationInput & { id: string; created_at: string; updated_at: string };
const empty = (): TeamOperationInput => ({ kind: "task", title: "", description: "", owner: null, due_at: null, status: "planned", progress: 0 });
const kindLabel: Record<TeamOperationKind, string> = { task: "مهمة", meeting: "اجتماع", goal: "هدف" };
const statusLabel: Record<TeamOperationStatus, string> = { planned: "مخطط", in_progress: "قيد التنفيذ", completed: "مكتمل", cancelled: "ملغي" };
const localDate = (date: string | null) => date ? new Date(date).toLocaleString("ar", { dateStyle: "medium", timeStyle: "short" }) : "بلا موعد";

export default function TeamOperations({ api, notify }: { api: Api; notify: (text: string) => void }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [draft, setDraft] = useState<TeamOperationInput>(empty());
  const [editing, setEditing] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const load = async () => { setLoading(true); setError(""); try { setRows(await api("team-operations?limit=100")); } catch (e) { setError(e instanceof Error ? e.message : "تعذر تحميل السجلات"); } finally { setLoading(false); } };
  useEffect(() => { void load(); }, []);
  const startEdit = (row: Row) => { setEditing(row.id); setDraft({ kind: row.kind, title: row.title, description: row.description, owner: row.owner, due_at: row.due_at, status: row.status, progress: row.progress }); };
  const reset = () => { setEditing(null); setDraft(empty()); };
  const update = <K extends keyof TeamOperationInput>(key: K, value: TeamOperationInput[K]) => setDraft((current) => ({ ...current, [key]: value }));
  const submit = async (event: React.FormEvent) => {
    event.preventDefault(); setSaving(true); setError("");
    const payload = { ...draft, owner: draft.owner?.trim() || null, due_at: draft.due_at || null, progress: Number(draft.progress) };
    try {
      const saved = await api(editing ? `team-operations/${encodeURIComponent(editing)}` : "team-operations", editing ? "PATCH" : "POST", payload);
      setRows((current) => editing ? current.map((row) => row.id === editing ? saved : row) : [saved, ...current]); reset(); notify(editing ? "تم تحديث سجل الفريق" : "تمت إضافة سجل الفريق");
    } catch (e) { setError(e instanceof Error ? e.message : "تعذر حفظ السجل"); } finally { setSaving(false); }
  };
  const remove = async (row: Row) => { if (!window.confirm(`حذف ${kindLabel[row.kind]} «${row.title}»؟`)) return; setError(""); try { await api(`team-operations/${encodeURIComponent(row.id)}`, "DELETE"); setRows((current) => current.filter((item) => item.id !== row.id)); if (editing === row.id) reset(); notify("تم حذف السجل"); } catch (e) { setError(e instanceof Error ? e.message : "تعذر حذف السجل"); } };
  return <section className="admin-card team-operations" aria-labelledby="team-operations-title">
    <header className="admin-subhead"><div><h2 id="team-operations-title">تشغيل الفريق ومتابعته</h2><p>مهام واجتماعات وأهداف، مستقلة تماماً عن بيانات أعضاء صفحة /team.</p></div><button type="button" onClick={() => void load()} disabled={loading}><RefreshCw size={15}/> تحديث</button></header>
    <form className="team-operations-form" onSubmit={submit}>
      <label>النوع<select value={draft.kind} onChange={(e) => update("kind", e.target.value as TeamOperationKind)}>{TEAM_OPERATION_KINDS.map((kind) => <option key={kind} value={kind}>{kindLabel[kind]}</option>)}</select></label>
      <label>العنوان<input required minLength={1} maxLength={120} value={draft.title} onChange={(e) => update("title", e.target.value)} /></label>
      <label>المسؤول / المالك<input maxLength={100} value={draft.owner || ""} onChange={(e) => update("owner", e.target.value || null)} placeholder="اختياري" /></label>
      <label>الموعد<input type="datetime-local" value={draft.due_at ? new Date(draft.due_at).toISOString().slice(0, 16) : ""} onChange={(e) => update("due_at", e.target.value ? new Date(e.target.value).toISOString() : null)} /></label>
      <label>الحالة<select value={draft.status} onChange={(e) => update("status", e.target.value as TeamOperationStatus)}>{TEAM_OPERATION_STATUSES.map((status) => <option key={status} value={status}>{statusLabel[status]}</option>)}</select></label>
      <label>التقدم: {draft.progress}%<input type="range" min="0" max="100" step="5" value={draft.progress} onChange={(e) => update("progress", Number(e.target.value))} /></label>
      <label className="team-operations-wide">الوصف<textarea rows={3} maxLength={2000} value={draft.description} onChange={(e) => update("description", e.target.value)} /></label>
      <div className="team-operations-actions"><button type="submit" disabled={saving || !draft.title.trim()}><Save size={15}/>{saving ? "جارٍ الحفظ…" : editing ? "حفظ التحديث" : <><Plus size={15}/>إضافة سجل</>}</button>{editing && <button type="button" className="team-operations-secondary" onClick={reset}>إلغاء التعديل</button>}</div>
    </form>
    {error && <p className="ad-error" role="alert">{error}</p>}
    {loading ? <p className="admin-empty">جارٍ تحميل السجلات…</p> : rows.length ? <div className="team-operations-list">{rows.map((row) => <article className="team-operation-row" key={row.id}><div className="team-operation-copy"><div className="team-operation-meta"><span>{kindLabel[row.kind]}</span><span>{statusLabel[row.status]}</span></div><h3>{row.title}</h3>{row.description && <p>{row.description}</p>}<small>{row.owner ? `المسؤول: ${row.owner} · ` : ""}{localDate(row.due_at)}</small><div className="team-operation-progress" role="progressbar" aria-label={`التقدم ${row.progress}%`} aria-valuenow={row.progress} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${row.progress}%` }}/></div></div><div className="team-operation-actions"><button type="button" onClick={() => startEdit(row)}>تعديل</button><button type="button" aria-label={`حذف ${row.title}`} className="ad-danger" onClick={() => void remove(row)}><Trash2 size={15}/></button></div></article>)}</div> : <p className="admin-empty">لا توجد سجلات بعد. أضف مهمة أو اجتماعاً أو هدفاً أعلاه.</p>}
  </section>;
}
