import { useEffect, useState, type FormEvent } from "react";
import { BookOpen, Check, Eye, EyeOff, LoaderCircle, Pencil, Plus, Save, Trash2, X } from "lucide-react";
import type { HelpArticle } from "../../../shared/knowledge.js";
import "@/styles/knowledge.css";

type Api = (path: string, method?: string, body?: unknown) => Promise<unknown>;
type Draft = { id: string; category: string; question: string; answer: string; sort_order: string; is_published: boolean };
const emptyDraft: Draft = { id: "", category: "", question: "", answer: "", sort_order: "0", is_published: false };

export default function AtlasKnowledgeAdmin({ api, notify }: { api: Api; notify: (message: string) => void }) {
  const [items, setItems] = useState<HelpArticle[]>([]);
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState("");

  const reload = async () => {
    setLoading(true);
    setError("");
    try { setItems(await api("knowledge") as HelpArticle[]); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "تعذر تحميل قاعدة المعرفة"); }
    finally { setLoading(false); }
  };
  useEffect(() => { void reload(); }, []);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    const payload = {
      category: draft.category.trim(), question: draft.question.trim(), answer: draft.answer.trim(),
      sort_order: Number(draft.sort_order), is_published: draft.is_published,
    };
    try {
      const saved = await api(draft.id ? `knowledge/${encodeURIComponent(draft.id)}` : "knowledge", draft.id ? "PATCH" : "POST", payload) as HelpArticle;
      setItems(current => draft.id ? current.map(item => item.id === saved.id ? saved : item) : [...current, saved].sort((a, b) => a.sort_order - b.sort_order));
      setDraft(emptyDraft);
      setEditing(false);
      notify(draft.id ? "تم تحديث سؤال المعرفة" : "أضيف سؤال المعرفة");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "تعذر حفظ المقال"); }
    finally { setSaving(false); }
  };

  const edit = (item: HelpArticle) => {
    setDraft({ id: item.id, category: item.category, question: item.question, answer: item.answer, sort_order: String(item.sort_order), is_published: item.is_published });
    setEditing(true);
    setError("");
  };

  const togglePublish = async (item: HelpArticle) => {
    try {
      const updated = await api(`knowledge/${encodeURIComponent(item.id)}`, "PATCH", { is_published: !item.is_published }) as HelpArticle;
      setItems(current => current.map(candidate => candidate.id === item.id ? updated : candidate));
      notify(updated.is_published ? "نُشر سؤال المعرفة" : "أُخفي سؤال المعرفة عن الزوار");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "تعذر تغيير حالة النشر"); }
  };

  const remove = async (item: HelpArticle) => {
    if (!window.confirm(`حذف السؤال «${item.question}» نهائيًا؟`)) return;
    try {
      await api(`knowledge/${encodeURIComponent(item.id)}`, "DELETE");
      setItems(current => current.filter(candidate => candidate.id !== item.id));
      notify("تم حذف سؤال المعرفة");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "تعذر حذف المقال"); }
  };

  return <section className="admin-card knowledge-admin" dir="rtl">
    <header className="admin-subhead"><div><small>مركز المساعدة</small><h2>قاعدة المعرفة والأسئلة الشائعة</h2><p>أدر الإجابات الظاهرة في صفحة المساعدة. العناصر غير المنشورة تبقى داخل لوحة الإدارة.</p></div><button type="button" onClick={() => { setDraft(emptyDraft); setEditing(!editing); setError(""); }}><Plus size={16}/>{editing ? "إغلاق النموذج" : "إضافة سؤال"}</button></header>
    {error && <div className="admin-error" role="alert">{error}</div>}
    {editing && <form className="knowledge-form" onSubmit={submit}>
      <label>القسم<input required minLength={1} maxLength={80} value={draft.category} onChange={event => setDraft(current => ({ ...current, category: event.target.value }))} placeholder="مثال: التذاكر والدعم"/></label>
      <label>السؤال<input required minLength={3} maxLength={200} value={draft.question} onChange={event => setDraft(current => ({ ...current, question: event.target.value }))} placeholder="اكتب سؤالًا واضحًا"/></label>
      <label>الإجابة<textarea required minLength={3} maxLength={6000} rows={5} value={draft.answer} onChange={event => setDraft(current => ({ ...current, answer: event.target.value }))} placeholder="اكتب إجابة دقيقة ومباشرة"/><small>{draft.answer.length}/6000</small></label>
      <div className="knowledge-form-options"><label>ترتيب العرض<input type="number" min="0" max="100000" value={draft.sort_order} onChange={event => setDraft(current => ({ ...current, sort_order: event.target.value }))}/></label><label className="knowledge-publish-toggle"><input type="checkbox" checked={draft.is_published} onChange={event => setDraft(current => ({ ...current, is_published: event.target.checked }))}/>نشر للزوار فور الحفظ</label></div>
      <div className="knowledge-actions"><button type="button" className="admin-editor-cancel" disabled={saving} onClick={() => { setDraft(emptyDraft); setEditing(false); }}><X size={15}/> إلغاء</button><button type="submit" disabled={saving || !draft.category.trim() || !draft.question.trim() || !draft.answer.trim()}>{saving ? <LoaderCircle size={15} className="spin"/> : <Save size={15}/>} {saving ? "جارٍ الحفظ…" : draft.id ? "حفظ التعديل" : "إضافة السؤال"}</button></div>
    </form>}
    {loading ? <p className="admin-empty" role="status">جارٍ تحميل قاعدة المعرفة…</p> : items.length ? <div className="knowledge-list">{items.map(item => <article className="knowledge-item" key={item.id}>
      <div className="knowledge-item-copy"><div className="knowledge-item-meta"><b>{item.category}</b><span>{item.is_published ? "منشور" : "مسودة"}</span></div><h3>{item.question}</h3><p>{item.answer}</p></div>
      <div className="knowledge-item-actions"><button type="button" onClick={() => void togglePublish(item)} aria-label={item.is_published ? "إخفاء السؤال" : "نشر السؤال"}>{item.is_published ? <EyeOff size={16}/> : <Eye size={16}/>} {item.is_published ? "إخفاء" : "نشر"}</button><button type="button" onClick={() => edit(item)}><Pencil size={15}/> تعديل</button><button type="button" className="knowledge-delete" onClick={() => void remove(item)}><Trash2 size={15}/> حذف</button></div>
    </article>)}</div> : <p className="admin-empty"><BookOpen size={18}/> لا توجد مقالات في قاعدة المعرفة بعد.</p>}
    <footer className="knowledge-footer"><Check size={15}/> تُعرض للزوار المقالات المنشورة فقط، ولا تُرسل أي بيانات خاصة أو إجابات داخلية.</footer>
  </section>;
}
