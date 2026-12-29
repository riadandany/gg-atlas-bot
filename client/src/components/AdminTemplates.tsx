import { useEffect, useState } from "react";

type Row = { id: string; code: string; title: string; description: string; category?: string; tags?: string[]; status: string; is_visible?: boolean; banner_url?: string | null; preview_image_url?: string | null; author?: { display_name: string } | null };
type Api = (path: string, method?: string, body?: unknown) => Promise<any>;

export default function AdminTemplates({ api }: { api: Api }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const [edit, setEdit] = useState<Row | null>(null);
  const [note, setNote] = useState("جارٍ التحميل…");
  const load = () => api("templates").then(r => { setRows(r.templates || []); setNote(""); }).catch(e => setNote(e.message));
  useEffect(() => { void load(); }, []);
  const run = (work: Promise<unknown>, done: string) => work.then(async () => { setEdit(null); await load(); setNote(done); }).catch(e => setNote(e.message));
  const save = () => edit && run(api(`templates/${edit.id}`, "PATCH", {
    title: edit.title, description: edit.description, category: edit.category || "عام", tags: (edit.tags || []).map(t => t.trim()).filter(Boolean),
    banner_url: edit.banner_url || "", preview_image_url: edit.preview_image_url || "", is_visible: edit.is_visible !== false,
  }), "تم حفظ التعديل ✓");
  const statuses = Array.from(new Set(rows.map(r => r.status))).sort();
  const hiddenCount = rows.filter(r => r.is_visible === false).length;
  const shown = rows.filter(r => (filter === "all" ? true : filter === "hidden" ? r.is_visible === false : r.status === filter)
    && `${r.title} ${r.code} ${r.author?.display_name || ""}`.toLowerCase().includes(query.trim().toLowerCase()));
  const pending = rows.filter(r => r.status === "pending");

  return <div className="admin-card admin-form">
    <header className="admin-subhead"><div><h2>القوالب ({rows.length})</h2><p>مراجعة وتعديل وإخفاء وحذف كل القوالب.</p></div></header>
    <input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="ابحث بالاسم أو الرمز أو الناشر" />
    <select value={filter} onChange={e => setFilter(e.target.value)}><option value="all">الكل ({rows.length})</option>{statuses.map(status => <option key={status} value={status}>{status === "pending" ? "بانتظار المراجعة" : status === "approved" ? "معتمدة" : status === "rejected" ? "مرفوضة" : status} ({rows.filter(r => r.status === status).length})</option>)}<option value="hidden">المخفية ({hiddenCount})</option></select>
    {pending.length > 0 && <button type="button" onClick={() => { if (window.confirm(`قبول ${pending.length} قالب دون مراجعة فردية؟`)) void run(Promise.all(pending.map(r => api(`templates/${r.id}/approve`, "POST", {}))), "تم القبول ✓"); }}>قبول كل المعلّق</button>}
    {note && <p role="status">{note}</p>}
    {shown.map(r => <div className="admin-feature" key={r.id}>
      {edit?.id === r.id ? <div className="admin-form">
        <label>الاسم<input maxLength={100} value={edit.title} onChange={e => setEdit({ ...edit, title: e.target.value })} /></label>
        <label>الوصف<textarea maxLength={1000} rows={3} value={edit.description} onChange={e => setEdit({ ...edit, description: e.target.value })} /></label>
        <label>التصنيف<input value={edit.category || ""} onChange={e => setEdit({ ...edit, category: e.target.value })} /></label>
        <label>الوسوم (بفواصل)<input value={(edit.tags || []).join(",")} onChange={e => setEdit({ ...edit, tags: e.target.value.split(/[,،]/) })} /></label>
        <label><input type="checkbox" checked={edit.is_visible !== false} onChange={e => setEdit({ ...edit, is_visible: e.target.checked })} /> ظاهر للزوار</label>
        <button type="button" onClick={save}>حفظ</button> <button type="button" onClick={() => setEdit(null)}>إلغاء</button>
      </div> : <>
        <div><b>{r.title}</b><p>{r.author?.display_name || "ATLAS"} · {r.status === "pending" ? "بانتظار المراجعة" : r.is_visible === false ? "مخفي" : "منشور"} · <span dir="ltr">{r.code}</span></p></div>
        <div>
          {r.status === "pending" && <button type="button" onClick={() => run(api(`templates/${r.id}/approve`, "POST", {}), "تم القبول ✓")}>قبول</button>}{" "}
          <button type="button" onClick={() => setEdit(r)}>تعديل</button>{" "}
          <button type="button" onClick={() => { if (window.confirm(`حذف «${r.title}» نهائياً؟`)) void run(api(`templates/${r.id}/delete`, "POST", {}), "تم الحذف ✓"); }}>حذف</button>
        </div>
      </>}
    </div>)}
    {!note && !shown.length && <p>لا توجد قوالب.</p>}
  </div>;
}
