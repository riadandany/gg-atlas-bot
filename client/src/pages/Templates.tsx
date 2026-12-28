import { useCallback, useEffect, useState } from "react";
import { Link } from "wouter";
import { beginDiscordLogin, getAtlasAuthClient } from "@/lib/atlasAuth";
import "@/styles/templates.css";
import ReadyTemplates from "@/components/ReadyTemplates";

type Template = { id: string; code: string; title: string; description: string; status: string };
type Social = { likes: number; liked: boolean; ratingCount: number; averageRating: number | null; myRating: number | null; comments: { id: string; body: string; created_at: string }[] };
async function call(path: string, body?: unknown, token?: string) {
  const res = await fetch(`/api/atlas/${path}`, { method: body ? "POST" : "GET", credentials: "include", headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({})); if (!res.ok) throw new Error(data.error || "تعذر تنفيذ الطلب."); return data;
}
export default function Templates() {
  const [items, setItems] = useState<Template[]>([]); const [social, setSocial] = useState<Record<string, Social>>({});
  const [admin, setAdmin] = useState(false); const [link, setLink] = useState(""); const [note, setNote] = useState(""); const [drafts, setDrafts] = useState<Record<string, string>>({});
  const load = useCallback(async () => {
    try { const result = await call("admin/templates"); setItems(Array.isArray(result?.templates) ? result.templates : []); setAdmin(true); }
    catch { try { const result = await call("public/templates"); setItems(Array.isArray(result?.templates) ? result.templates : []); setAdmin(false); } catch (e) { setNote((e as Error).message); } }
  }, []);
  useEffect(() => { const timer = window.setTimeout(() => { void load(); }, 0); return () => window.clearTimeout(timer); }, [load]);
  useEffect(() => { items.filter(t => t.status === "approved").forEach(t => { void call(`public/templates/${t.id}/social`).then(data => setSocial(s => ({ ...s, [t.id]: { ...data, comments: Array.isArray(data?.comments) ? data.comments : [] } }))).catch(() => {}); }); }, [items]);
  const refreshSocial = async (id: string) => { const data = await call(`public/templates/${id}/social`); setSocial(s => ({ ...s, [id]: data })); };
  const run = async (work: () => Promise<void>) => { try { await work(); await load(); } catch (e) { setNote((e as Error).message); } };
  const authenticatedPost = async (path: string, body: unknown) => {
    const session = (await (await getAtlasAuthClient()).auth.getSession()).data.session;
    if (!session) { await beginDiscordLogin("/templates"); return false; }
    await call(path, body, session.access_token); return true;
  };
  const add = () => run(async () => { if (admin) await call("admin/templates", { link }); else if (!(await authenticatedPost("dashboard/templates", { link }))) return; setLink(""); setNote(admin ? "نُشر القالب." : "أُرسل للمراجعة."); });
  const copy = (code: string) => run(async () => { await navigator.clipboard.writeText(`@ATLAS template https://discord.new/${code}`); setNote("نُسخ الأمر. الصقه في سيرفرك (لمالك السيرفر فقط)، واختر منشن البوت إن لم يتحول تلقائيًا."); });
  const socialAction = (id: string, path: string, body: unknown) => run(async () => { if (await authenticatedPost(`public/templates/${id}/${path}`, body)) await refreshSocial(id); });
  return <main className="tpl" dir="rtl">
    <nav className="tpl-nav"><Link href="/">← الرئيسية</Link><Link href="/gallery">المعرض</Link><Link href="/status">حالة الخدمة</Link></nav>
    <header className="tpl-heading"><span>مجتمع ATLAS</span><h1>قوالب السيرفرات</h1><p>اكتشف القوالب، قيّمها وشارك رأيك مع المجتمع.</p></header>
    <ReadyTemplates />
    <div className="tpl-add"><input dir="ltr" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://discord.new/..." aria-label="رابط القالب" /><button onClick={add} disabled={!link}>أضف قالبك</button></div>
    <p className="tpl-note" role="status" aria-live="polite">{note}</p>
    <section aria-label="قوالب السيرفرات">
      {items.map(t => { const s = social[t.id]; return <article key={t.id}>
        <h2>{t.title}</h2><p className="tpl-description">{t.description}</p>{t.status === "pending" && <small>بانتظار المراجعة</small>}
        {t.status === "approved" && <div className="tpl-stats" aria-label="إحصاءات القالب"><span>♥ {s?.likes ?? 0} إعجاب</span><span>★ {s?.averageRating == null ? "—" : s.averageRating.toFixed(1)} / 5 ({s?.ratingCount ?? 0})</span><span>{s?.comments.length ?? 0} تعليق</span></div>}
        <div className="tpl-actions"><button onClick={() => copy(t.code)}>انسخ أمر التطبيق</button><a className="tpl-external" href={`https://discord.new/${t.code}`} target="_blank" rel="noreferrer">إنشاء سيرفر جديد عبر Discord ↗</a>{admin && t.status === "pending" && <button onClick={() => run(() => call(`admin/templates/${t.id}/approve`, {}))}>قبول</button>}{admin && <button className="tpl-delete" onClick={() => run(() => call(`admin/templates/${t.id}/delete`, {}))}>حذف</button>}</div>
        {t.status === "approved" && <div className="tpl-community"><div className="tpl-feedback"><button aria-pressed={!!s?.liked} onClick={() => socialAction(t.id, "like", {})}>♥ {s?.liked ? "أعجبك" : "أعجبني"}</button><label htmlFor={`rating-${t.id}`}>تقييمك</label><select id={`rating-${t.id}`} value={s?.myRating || ""} onChange={e => socialAction(t.id, "rating", { rating: Number(e.target.value) })}><option value="" disabled>اختر من 1 إلى 5</option>{[5,4,3,2,1].map(n => <option key={n} value={n}>{n} من 5</option>)}</select></div>
          <form className="tpl-comment-form" onSubmit={e => { e.preventDefault(); const body = drafts[t.id] || ""; if (body.trim()) run(async () => { if (await authenticatedPost(`public/templates/${t.id}/comments`, { body })) { setDrafts(d => ({ ...d, [t.id]: "" })); await refreshSocial(t.id); } }); }}><label htmlFor={`comment-${t.id}`}>اكتب تعليقاً (حتى 500 حرف)</label><textarea id={`comment-${t.id}`} maxLength={500} value={drafts[t.id] || ""} onChange={e => setDrafts(d => ({ ...d, [t.id]: e.target.value }))} rows={2} /><button type="submit" disabled={!(drafts[t.id] || "").trim()}>أرسل التعليق</button></form>
          {!!s?.comments?.length && <ul className="tpl-comments" aria-label="التعليقات">{s.comments.map(c => <li key={c.id}><p>{c.body}</p><time dateTime={c.created_at}>{new Date(c.created_at).toLocaleDateString("ar")}</time></li>)}</ul>}
        </div>}
      </article>; })}
    </section>
    <p className="tpl-disclaimer">استخدام القالب يفتح Discord خارج الموقع لإنشاء سيرفر جديد؛ هذا الإجراء منفصل عن الإعجاب والتقييم والتعليقات.</p>
  </main>;
}
