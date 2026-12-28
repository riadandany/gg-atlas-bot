import { useCallback, useEffect, useState } from "react";
import { Link } from "wouter";
import { beginDiscordLogin, getAtlasAuthClient } from "@/lib/atlasAuth";
import "@/styles/templates.css";
import "@/styles/atlasPalette.css";
import "@/styles/atlasLayoutPolish.css";
import ReadyTemplates from "@/components/ReadyTemplates";

type Template = { id: string; code: string; title: string; description: string; status: string; tags?: string[]; is_visible?: boolean; submitted_by?: string };
type Social = { likes: number; liked: boolean; ratingCount: number; averageRating: number | null; myRating: number | null; comments: { id: string; body: string; created_at: string }[] };
async function call(path: string, body?: unknown, token?: string, method?: string) {
  const res = await fetch(`/api/atlas/${path}`, { method: method || (body ? "POST" : "GET"), credentials: "include", headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({})); if (!res.ok) throw new Error(data.error || "تعذر تنفيذ الطلب."); return data;
}
export default function Templates() {
  const [items, setItems] = useState<Template[]>([]); const [social, setSocial] = useState<Record<string, Social>>({});
  const [admin, setAdmin] = useState(false); const [loggedIn, setLoggedIn] = useState(false); const [userId, setUserId] = useState(""); const [link, setLink] = useState(""); const [note, setNote] = useState(""); const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [form, setForm] = useState({ title: "", description: "", tags: "" }); const [editing, setEditing] = useState<string | null>(null); const [formOpen, setFormOpen] = useState(false);
  const load = useCallback(async () => {
    let currentUserId = "";
    try { const session = (await (await getAtlasAuthClient()).auth.getSession()).data.session; currentUserId = session?.user.id || ""; } catch { /* Public listing can work without an auth client. */ }
    setUserId(currentUserId);
    try { const result = await call("admin/templates"); setItems(Array.isArray(result?.templates) ? result.templates : []); setAdmin(true); setLoggedIn(Boolean(currentUserId)); }
    catch { try {
      const mine = await call("dashboard/templates");
      const publicResult = await call("public/templates").catch(() => ({ templates: [] }));
      const merged = new Map<string, Template>();
      for (const item of Array.isArray(publicResult?.templates) ? publicResult.templates : []) if (item?.id) merged.set(item.id, item);
      for (const item of Array.isArray(mine?.templates) ? mine.templates : []) if (item?.id) merged.set(item.id, item);
      setItems([...merged.values()]); setLoggedIn(true); setAdmin(false);
    } catch { try { const result = await call("public/templates"); setItems(Array.isArray(result?.templates) ? result.templates : []); setLoggedIn(false); setAdmin(false); } catch (e) { setNote((e as Error).message); } } }
  }, []);
  useEffect(() => { const timer = window.setTimeout(() => { void load(); }, 0); return () => window.clearTimeout(timer); }, [load]);
  useEffect(() => { items.filter(t => t.status === "approved" && t.is_visible !== false).forEach(t => { void call(`public/templates/${t.id}/social`).then(data => setSocial(s => ({ ...s, [t.id]: { ...data, comments: Array.isArray(data?.comments) ? data.comments : [] } }))).catch(() => {}); }); }, [items]);
  const refreshSocial = async (id: string) => { const data = await call(`public/templates/${id}/social`); setSocial(s => ({ ...s, [id]: data })); };
  const run = async (work: () => Promise<void>) => { try { await work(); await load(); } catch (e) { setNote((e as Error).message); } };
  const authToken = async () => { const session = (await (await getAtlasAuthClient()).auth.getSession()).data.session; if (!session) { await beginDiscordLogin("/templates"); return null; } return session.access_token; };
  const authenticatedPost = async (path: string, body: unknown) => { const token = await authToken(); if (!token) return false; await call(path, body, token); return true; };
  const submitManaged = () => run(async () => { const token = await authToken(); if (!token) return; const tags = form.tags.split(",").map(t => t.trim()).filter(Boolean); if (editing) await call(`dashboard/templates/${editing}`, { ...form, tags, is_visible: items.find(t => t.id === editing)?.is_visible !== false }, token, "PATCH"); else await call("dashboard/templates/manage", { ...form, tags, link }, token); setForm({ title: "", description: "", tags: "" }); setLink(""); setEditing(null); setFormOpen(false); setNote(editing ? "تم تحديث القالب." : "أُضيف القالب إلى مكتبتك."); });
  const edit = (t: Template) => { setEditing(t.id); setForm({ title: t.title, description: t.description, tags: (t.tags || []).join(", ") }); setFormOpen(true); window.scrollTo({ top: 0, behavior: "smooth" }); };
  const copy = (code: string) => run(async () => { await navigator.clipboard.writeText(`@ATLAS template https://discord.new/${code}`); setNote("نُسخ الأمر. لا ينشئ الموقع سيرفراً؛ افتح Discord واستخدم الرابط بنفسك."); });
  const socialAction = (id: string, path: string, body: unknown) => run(async () => { if (await authenticatedPost(`public/templates/${id}/${path}`, body)) await refreshSocial(id); });
  const own = (t: Template) => loggedIn && Boolean(userId) && t.submitted_by === userId;
  return <main className="tpl" dir="rtl">
    <header className="tpl-heading"><span>مجتمع ATLAS</span><h1>قوالب السيرفرات</h1><p>اكتشف القوالب وأدر قوالبك وشارك رأيك مع المجتمع.</p></header>
    <ReadyTemplates />
    <section className="tpl-manager" aria-label="إدارة قوالبي"><header className="tpl-manager-heading"><div><h2>إدارة قوالبي</h2><p>أضف رابط قالب Discord موجوداً؛ لا ينشئ ATLAS قالب Discord أو سيرفراً نيابةً عنك.</p></div><button type="button" className="tpl-add-trigger" aria-expanded={formOpen} onClick={() => { if (formOpen && editing) { setEditing(null); setForm({ title: "", description: "", tags: "" }); setLink(""); } setFormOpen(!formOpen); }}>{formOpen ? "إغلاق" : "+ إضافة قالب"}</button></header>
      {formOpen && <div className="tpl-manager-form">{!editing && <label>رابط قالب Discord<input dir="ltr" value={link} onChange={e => setLink(e.target.value)} placeholder="https://discord.new/..." /></label>}
      <label>الاسم<input maxLength={100} value={form.title} onChange={e => setForm(f => ({ ...f, title: e.target.value }))} /></label><label>الوصف<textarea maxLength={1000} rows={3} value={form.description} onChange={e => setForm(f => ({ ...f, description: e.target.value }))} /></label><label>هاشتاقات (افصل بينها بفواصل)<input maxLength={330} value={form.tags} onChange={e => setForm(f => ({ ...f, tags: e.target.value }))} placeholder="ألعاب، مجتمع" /></label><div><button onClick={submitManaged} disabled={!form.title.trim() || (!editing && !link.trim())}>{editing ? "حفظ التعديلات" : "إضافة إلى قوالبي"}</button>{editing && <button className="tpl-secondary" onClick={() => { setEditing(null); setForm({ title: "", description: "", tags: "" }); }}>إلغاء</button>}</div></div>
      }
    </section>
    <p className="tpl-note" role="status" aria-live="polite">{note}</p>
    <section aria-label="قوالب السيرفرات">
      {items.map(t => { const s = social[t.id]; const manageable = own(t); return <article key={t.id}>
        <h2>{t.title}</h2><p className="tpl-description">{t.description}</p>{t.tags?.length ? <div className="tpl-tags">{t.tags.map(tag => <span key={tag}>#{tag}</span>)}</div> : null}{t.status === "pending" && <small>بانتظار المراجعة</small>}{t.is_visible === false && <small>مخفي</small>}
        {t.status === "approved" && t.is_visible !== false && <div className="tpl-stats" aria-label="إحصاءات القالب"><span>♥ {s?.likes ?? 0} إعجاب</span><span>★ {s?.averageRating == null ? "—" : s.averageRating.toFixed(1)} / 5 ({s?.ratingCount ?? 0})</span><span>{s?.comments.length ?? 0} تعليق</span></div>}
        <div className="tpl-actions"><button onClick={() => copy(t.code)}>انسخ أمر التطبيق</button><a className="tpl-external" href={`https://discord.new/${t.code}`} target="_blank" rel="noreferrer">فتح رابط القالب في Discord ↗</a>{manageable && t.status !== "pending" && <><button onClick={() => edit(t)}>تعديل</button><button className="tpl-secondary" onClick={() => run(async () => { const token = await authToken(); if (!token) return; await call(`dashboard/templates/${t.id}`, { title: t.title, description: t.description, tags: t.tags || [], is_visible: t.is_visible === false }, token, "PATCH"); setNote(t.is_visible === false ? "أُظهر القالب." : "أُخفي القالب."); })}>{t.is_visible === false ? "إظهار" : "إخفاء"}</button><button className="tpl-delete" onClick={() => run(async () => { if (!window.confirm("هل تريد حذف هذا القالب نهائياً؟")) return; const token = await authToken(); if (token) await call(`dashboard/templates/${t.id}`, undefined, token, "DELETE"); })}>حذف</button></>}{admin && t.status === "pending" && <button onClick={() => run(() => call(`admin/templates/${t.id}/approve`, {}))}>قبول</button>}</div>
        {t.status === "approved" && t.is_visible !== false && <div className="tpl-community"><div className="tpl-feedback"><button aria-pressed={!!s?.liked} onClick={() => socialAction(t.id, "like", {})}>♥ {s?.liked ? "أعجبك" : "أعجبني"}</button><label htmlFor={`rating-${t.id}`}>تقييمك</label><select id={`rating-${t.id}`} value={s?.myRating || ""} onChange={e => socialAction(t.id, "rating", { rating: Number(e.target.value) })}><option value="" disabled>اختر من 1 إلى 5</option>{[5,4,3,2,1].map(n => <option key={n} value={n}>{n} من 5</option>)}</select></div>
          <form className="tpl-comment-form" onSubmit={e => { e.preventDefault(); const body = drafts[t.id] || ""; if (body.trim()) run(async () => { if (await authenticatedPost(`public/templates/${t.id}/comments`, { body })) { setDrafts(d => ({ ...d, [t.id]: "" })); await refreshSocial(t.id); } }); }}><label htmlFor={`comment-${t.id}`}>اكتب تعليقاً (حتى 500 حرف)</label><textarea id={`comment-${t.id}`} maxLength={500} value={drafts[t.id] || ""} onChange={e => setDrafts(d => ({ ...d, [t.id]: e.target.value }))} rows={2} /><button type="submit" disabled={!(drafts[t.id] || "").trim()}>أرسل التعليق</button></form>
          {!!s?.comments?.length && <ul className="tpl-comments" aria-label="التعليقات">{s.comments.map(c => <li key={c.id}><p>{c.body}</p><time dateTime={c.created_at}>{new Date(c.created_at).toLocaleDateString("ar")}</time></li>)}</ul>}
        </div>}
      </article>; })}
    </section>
    <p className="tpl-disclaimer">روابط Discord تفتح خارج الموقع؛ الإنشاء الفعلي للسيرفر والقالب يتم داخل Discord وبصلاحيات Discord فقط.</p>
  </main>;
}
