import { useCallback, useEffect, useMemo, useState } from "react";
import { beginDiscordLogin, getAtlasAuthClient } from "@/lib/atlasAuth";
import ImageUpload from "@/components/ImageUpload";
import "@/styles/templates.css";
import "@/styles/atlasPalette.css";
import "@/styles/atlasLayoutPolish.css";

type Template = {
  id: string; code: string; title: string; description: string; status: string;
  tags?: string[]; category?: string; banner_url?: string | null; preview_image_url?: string | null; is_visible?: boolean;
  submitted_by?: string; created_at?: string;
  author?: { username: string; display_name: string; avatar_url: string | null } | null;
};
type Channel = { id: string; name: string; type: number; parent: string | null; position: number };
type Details = { uses: number; roles: string[]; channels: Channel[] };
type Social = { likes: number; liked: boolean; ratingCount: number; averageRating: number | null; myRating: number | null; comments: { id: string; body: string; created_at: string }[] };
type Draft = { title: string; description: string; tags: string; category: string; banner_url: string; preview_image_url: string };
const emptyDraft: Draft = { title: "", description: "", tags: "", category: "عام", banner_url: "", preview_image_url: "" };
async function call(path: string, body?: unknown, token?: string, method?: string) {
  const res = await fetch(`/api/atlas/${path}`, { method: method || (body ? "POST" : "GET"), credentials: "include", headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "تعذر تنفيذ الطلب.");
  return data;
}
function categoriesFrom(value: unknown): string[] {
  let source = value;
  if (typeof source === "string" && source.trim().startsWith("[")) { try { source = JSON.parse(source); } catch { /* Plain text remains a line-separated list. */ } }
  const values = Array.isArray(source) ? source : typeof source === "string" ? source.split(/[\n,،]/) : [];
  const clean = values.filter((item): item is string => typeof item === "string").map(item => item.trim()).filter(Boolean);
  return [...new Set(clean)].slice(0, 30);
}
function channelKind(type: number) {
  if (type === 2 || type === 13) return "صوتية";
  if (type === 4) return "قسم";
  if (type === 15) return "منتدى";
  if (type === 5) return "إعلانات";
  if (type === announcementChannelType) return "إعلانات";
  return "نصية";
}
const announcementChannelType = 5;
const iconFallback = "https://cdn.discordapp.com/embed/avatars/0.png";
function dateLabel(value?: string) {
  if (!value) return "غير متاح";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "غير متاح" : date.toLocaleDateString("ar", { year: "numeric", month: "short", day: "numeric" });
}
export default function Templates() {
  const [items, setItems] = useState<Template[]>([]);
  const [social, setSocial] = useState<Record<string, Social>>({});
  const [categories, setCategories] = useState<string[]>([]);
  const [admin, setAdmin] = useState(false);
  const [loggedIn, setLoggedIn] = useState(false);
  const [userId, setUserId] = useState("");
  const [search, setSearch] = useState("");
  const [activeCategory, setActiveCategory] = useState("الكل");
  const [note, setNote] = useState("");
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [form, setForm] = useState<Draft>(emptyDraft);
  const [link, setLink] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [editingAdmin, setEditingAdmin] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [profileData, setProfileData] = useState<{ templates: Template[]; comments: { id: string; template_id: string; body: string; created_at: string }[]; followers: { follower_id: string; display_name?: string; avatar_url?: string | null }[]; following: { followed_id: string }[] }>({ templates: [], comments: [], followers: [], following: [] });
  const [followInfo, setFollowInfo] = useState<Record<string, { count: number; following: boolean }>>({});
  const [selected, setSelected] = useState<Template | null>(null);
  const [details, setDetails] = useState<Details | null>(null);
  const [detailsLoading, setDetailsLoading] = useState(false);

  const load = useCallback(async () => {
    let currentUserId = "";
    try { const session = (await (await getAtlasAuthClient()).auth.getSession()).data.session; currentUserId = session?.user.id || ""; } catch { /* Public library remains available. */ }
    setUserId(currentUserId);
    const publicData = await call("public").catch(() => null);
    const config = (publicData?.settings || []).find((row: any) => row?.key === "template_categories");
    const nextCategories = categoriesFrom(config?.value);
    setCategories(nextCategories);
    if (activeCategory !== "الكل" && !nextCategories.includes(activeCategory)) setActiveCategory("الكل");
    try {
      const result = await call("admin/templates");
      setItems(Array.isArray(result?.templates) ? result.templates : []); setAdmin(true); setLoggedIn(Boolean(currentUserId));
    } catch {
      try {
        const mine = await call("dashboard/templates");
        const publicResult = await call("public/templates").catch(() => ({ templates: [] }));
        const merged = new Map<string, Template>();
        for (const item of Array.isArray(publicResult?.templates) ? publicResult.templates : []) if (item?.id) merged.set(item.id, item);
        for (const item of Array.isArray(mine?.templates) ? mine.templates : []) if (item?.id) merged.set(item.id, item);
        setItems([...merged.values()]); setLoggedIn(true); setAdmin(false);
      } catch {
        try { const result = await call("public/templates"); setItems(Array.isArray(result?.templates) ? result.templates : []); setLoggedIn(false); setAdmin(false); }
        catch (error) { setNote((error as Error).message); }
      }
    }
  }, [activeCategory]);
  useEffect(() => { const timer = window.setTimeout(() => { void load(); }, 0); return () => window.clearTimeout(timer); }, [load]);
  useEffect(() => {
    items.filter(template => template.status === "approved" && template.is_visible !== false).forEach(template => {
      void call(`public/templates/${template.id}/social`).then(data => setSocial(current => ({ ...current, [template.id]: { ...data, comments: Array.isArray(data?.comments) ? data.comments : [] } }))).catch(() => {});
      if (template.submitted_by && template.submitted_by !== "admin") void call(`public/template-users/${encodeURIComponent(template.submitted_by)}`).then(data => setFollowInfo(current => ({ ...current, [template.submitted_by!]: { count: Number(data.followerCount) || 0, following: Boolean(data.following) } }))).catch(() => {});
    });
  }, [items]);
  useEffect(() => {
    if (!profileOpen || !loggedIn) return;
    let active = true;
    void call("dashboard/template-profile").then(data => { if (active) setProfileData({ templates: data.templates || [], comments: data.comments || [], followers: data.followers || [], following: data.following || [] }); }).catch(error => { if (active) setNote((error as Error).message); });
    return () => { active = false; };
  }, [profileOpen, loggedIn, items]);
  useEffect(() => {
    if (!selected) { setDetails(null); return; }
    setDetails(null); setDetailsLoading(selected.status === "approved");
    if (selected.status !== "approved") return;
    let active = true;
    void call(`public/templates/${encodeURIComponent(selected.code)}`).then(data => { if (active) setDetails({ uses: Number(data?.uses) || 0, roles: Array.isArray(data?.roles) ? data.roles : [], channels: Array.isArray(data?.channels) ? data.channels : [] }); })
      .catch(error => { if (active) setNote((error as Error).message); })
      .finally(() => { if (active) setDetailsLoading(false); });
    return () => { active = false; };
  }, [selected]);
  const visibleItems = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    return items.filter(template => {
      if (template.status !== "approved" && !(admin || (loggedIn && template.submitted_by === userId))) return false;
      if (template.status === "approved" && template.is_visible === false && !(admin || (loggedIn && template.submitted_by === userId))) return false;
      if (activeCategory !== "الكل" && (template.category || "عام") !== activeCategory) return false;
      const haystack = [template.title, template.description, template.category, ...(template.tags || [])].join(" ").toLocaleLowerCase();
      return !query || haystack.includes(query);
    }).sort((a, b) => Date.parse(b.created_at || "") - Date.parse(a.created_at || ""));
  }, [items, search, activeCategory, admin, loggedIn, userId]);
  const refreshSocial = async (id: string) => { const data = await call(`public/templates/${id}/social`); setSocial(current => ({ ...current, [id]: { ...data, comments: Array.isArray(data?.comments) ? data.comments : [] } })); };
  const run = async (work: () => Promise<void>) => { try { await work(); await load(); } catch (error) { setNote((error as Error).message); } };
  const authToken = async () => { const session = (await (await getAtlasAuthClient()).auth.getSession()).data.session; if (!session) { await beginDiscordLogin("/templates"); return null; } return session.access_token; };
  const authenticatedPost = async (path: string, body: unknown) => { const token = await authToken(); if (!token) return false; await call(path, body, token); return true; };
  const resetForm = () => { setForm(emptyDraft); setLink(""); setEditing(null); setEditingAdmin(false); };
  const submitManaged = () => run(async () => {
    const token = await authToken(); if (!token) return;
    const tags = form.tags.split(",").map(tag => tag.trim()).filter(Boolean);
    const payload = { ...form, banner_url: form.banner_url.trim(), preview_image_url: form.preview_image_url.trim(), tags };
    if (editing) await call(`${editingAdmin ? "admin" : "dashboard"}/templates/${editing}`, { ...payload, is_visible: items.find(template => template.id === editing)?.is_visible !== false }, editingAdmin ? undefined : token, "PATCH");
    else await call("dashboard/templates/manage", { ...payload, link }, token);
    resetForm(); setFormOpen(false); setNote(editing ? "تم تحديث القالب." : "أُضيف القالب إلى المكتبة.");
  });
  const edit = (template: Template, adminEdit = false) => {
    setSelected(null); setEditing(template.id);
    setEditingAdmin(adminEdit);
    setForm({ title: template.title, description: template.description, tags: (template.tags || []).join(", "), category: template.category || "عام", banner_url: template.banner_url || "", preview_image_url: template.preview_image_url || "" });
    setFormOpen(true); window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const copy = async (code: string) => {
    try { await navigator.clipboard.writeText(code); setNote("نُسخ الرمز. في Discord اكتب /apply-template، اختر الأمر من القائمة، ثم الصق الرمز في خانة code وأكّد التطبيق."); }
    catch { setNote("تعذر النسخ تلقائياً؛ استخدم رمز القالب الظاهر في المعاينة مع /apply-template."); }
  };
  const socialAction = (id: string, path: string, body: unknown) => run(async () => { if (await authenticatedPost(`public/templates/${id}/${path}`, body)) await refreshSocial(id); });
  const own = (template: Template) => loggedIn && Boolean(userId) && template.submitted_by === userId;
  const toggleFollow = (id: string) => run(async () => { if (await authenticatedPost(`public/template-users/${encodeURIComponent(id)}/follow`, {})) { const data = await call(`public/template-users/${encodeURIComponent(id)}`); setFollowInfo(current => ({ ...current, [id]: { count: Number(data.followerCount) || 0, following: Boolean(data.following) } })); } });
  const channelsByCategory = useMemo(() => {
    if (!details) return [] as [string, Channel[]][];
    const categories = details.channels.filter(channel => channel.type === 4).sort((a, b) => a.position - b.position);
    const result: [string, Channel[]][] = [];
    for (const category of categories) {
      const children = details.channels.filter(channel => channel.parent === category.id && channel.type !== 4).sort((a, b) => a.position - b.position);
      if (children.length) result.push([category.name, children]);
    }
    const loose = details.channels.filter(channel => channel.type !== 4 && !categories.some(category => category.id === channel.parent)).sort((a, b) => a.position - b.position);
    if (loose.length) result.unshift(["قنوات أخرى", loose]);
    return result;
  }, [details]);
  const selectedSocial: Social | undefined = selected ? social[selected.id] : undefined;

  return <main className="tpl" dir="rtl">
    <header className="tpl-heading"><span>مجتمع ATLAS</span><h1>قوالب السيرفرات</h1><p>استكشف القالب ومواصفاته قبل فتحه أو نسخ أمره.</p></header>
    <div className="tpl-toolbar" aria-label="البحث وملف المستخدم">
      <label className="tpl-search"><span aria-hidden="true">⌕</span><input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="ابحث عن قالب أو وصف أو وسم…" aria-label="ابحث عن قالب" /></label>
      <button type="button" className="tpl-add-trigger" aria-expanded={profileOpen} onClick={async () => { if (!loggedIn) { await authToken(); return; } setProfileOpen(true); }}>{loggedIn ? "ملفي الشخصي" : "تسجيل الدخول"}</button>
    </div>
    {formOpen && <div className="tpl-modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) { resetForm(); setFormOpen(false); } }}><section className="tpl-modal tpl-manager" role="dialog" aria-modal="true" aria-label={editing ? "تعديل القالب" : "إنشاء قالب"}>
      <header className="tpl-manager-heading"><div><h2>{editing ? "تعديل القالب" : "إضافة قالب إلى المكتبة"}</h2><p>أدخل رابط قالب Discord صالحاً؛ لا ينشئ ATLAS القالب أو السيرفر نيابةً عنك.</p></div></header>
      {!editing && <label className="tpl-field">رابط قالب Discord<input dir="ltr" value={link} onChange={event => setLink(event.target.value)} placeholder="https://discord.new/..." /></label>}
      <div className="tpl-form-grid">
        <label className="tpl-field">اسم القالب<input maxLength={100} value={form.title} onChange={event => setForm(current => ({ ...current, title: event.target.value }))} /></label>
        <label className="tpl-field">التصنيف<select value={form.category} onChange={event => setForm(current => ({ ...current, category: event.target.value }))}>{(categories.length ? categories : ["عام"]).map(category => <option key={category} value={category}>{category}</option>)}</select></label>
        <label className="tpl-field tpl-wide">الوصف<textarea maxLength={1000} rows={3} value={form.description} onChange={event => setForm(current => ({ ...current, description: event.target.value }))} /></label>
        <label className="tpl-field">هاشتاقات<input maxLength={330} value={form.tags} onChange={event => setForm(current => ({ ...current, tags: event.target.value }))} placeholder="ألعاب، مجتمع" /></label>
        <ImageUpload label="بانر القالب" value={form.banner_url} auth={{ account: true }} onChange={banner_url => setForm(current => ({ ...current, banner_url }))} />
        <ImageUpload label="الصورة الرئيسية للقالب" value={form.preview_image_url} auth={{ account: true }} onChange={preview_image_url => setForm(current => ({ ...current, preview_image_url }))} />
      </div>
      <div className="tpl-form-actions"><button type="button" onClick={submitManaged} disabled={!form.title.trim() || (!editing && !link.trim())}>{editing ? "حفظ التعديلات" : "إضافة إلى المكتبة"}</button><button type="button" className="tpl-secondary" onClick={() => { resetForm(); setFormOpen(false); }}>إلغاء</button></div>
    </section></div>}
    <nav className="tpl-categories" aria-label="تصنيفات القوالب">
      {["الكل", ...categories].map(category => <button type="button" key={category} className={activeCategory === category ? "is-active" : ""} aria-pressed={activeCategory === category} onClick={() => setActiveCategory(category)}>{category}</button>)}
    </nav>
    <p className="tpl-note" role="status" aria-live="polite">{note}</p>
    <section className="tpl-grid" aria-label="قوالب السيرفرات">
      {visibleItems.map(template => {
        const stats = social[template.id];
        return <article className="tpl-card" key={template.id}>
          <button type="button" className="tpl-card-open" onClick={() => setSelected(template)} aria-label={`معاينة ${template.title}`}>
            <div className="tpl-banner">{template.banner_url ? <img src={template.banner_url} alt={`بانر ${template.title}`} loading="lazy" onError={event => { event.currentTarget.style.display = "none"; }} /> : <div className="tpl-banner-placeholder"><span>ATLAS</span><b>{template.title.slice(0, 1)}</b></div>}{template.preview_image_url && <img className="tpl-preview-image" src={template.preview_image_url} alt={`الصورة الرئيسية ${template.title}`} loading="lazy" />}<span className="tpl-category-badge">{template.category || "عام"}</span></div>
            <div className="tpl-card-body"><div className="tpl-card-title"><h2>{template.title}</h2><span className="tpl-like-count">♥ {stats?.likes ?? 0}</span></div><p className="tpl-description">{template.description || "لا يوجد وصف مضاف لهذا القالب."}</p>
              {!!template.tags?.length && <div className="tpl-tags">{template.tags.map(tag => <span key={tag}>#{tag}</span>)}</div>}
              <div className="tpl-card-meta"><span>أُضيف {dateLabel(template.created_at)}</span><span className="tpl-author">{template.author?.avatar_url ? <img src={template.author.avatar_url} alt="" loading="lazy" onError={event => { event.currentTarget.src = iconFallback; }} /> : <span className="tpl-avatar-fallback">{(template.author?.display_name || "A").slice(0, 1)}</span>}<b>{template.author?.display_name || (template.submitted_by === "admin" ? "ATLAS" : "عضو")}</b></span></div>
            </div>
          </button>
          {template.status === "pending" && <small className="tpl-status">بانتظار المراجعة</small>}{template.is_visible === false && <small className="tpl-status">مخفي</small>}
          <div className="tpl-card-actions">
            {template.status === "approved" && template.is_visible !== false && <button type="button" className={`tpl-like-button ${stats?.liked ? "is-liked" : ""}`} aria-pressed={!!stats?.liked} onClick={() => socialAction(template.id, "like", {})}>♥ {stats?.liked ? "أعجبك" : "إعجاب"}</button>}
            {template.status === "approved" && template.is_visible !== false && <button type="button" className="tpl-secondary" onClick={() => setSelected(template)}>تعليق</button>}
            {template.submitted_by && template.submitted_by !== "admin" && !own(template) && <button type="button" className="tpl-secondary" onClick={() => toggleFollow(template.submitted_by!)}>{followInfo[template.submitted_by]?.following ? "إلغاء المتابعة" : "متابعة"} · {followInfo[template.submitted_by]?.count ?? 0}</button>}
            {admin && template.status === "pending" && <button type="button" onClick={() => run(() => call(`admin/templates/${template.id}/approve`, {}))}>قبول</button>}
            {admin && <><button type="button" className="tpl-secondary" onClick={() => edit(template, true)}>تعديل إداري</button><button type="button" className="tpl-delete" onClick={() => run(async () => { if (!window.confirm("حذف قالب هذا العضو نهائياً؟")) return; await call(`admin/templates/${template.id}/delete`, {}); })}>حذف إداري</button></>}
          </div>
        </article>;
      })}
    </section>
    {!visibleItems.length && <div className="tpl-empty"><strong>ما لقينا قوالب بهالبحث</strong><span>جرّب كلمة ثانية أو اختر تصنيفاً مختلفاً.</span></div>}
    <p className="tpl-disclaimer">روابط Discord تفتح خارج الموقع؛ إنشاء السيرفر أو تطبيق القالب يتم داخل Discord وبصلاحيات Discord فقط.</p>

    {profileOpen && <div className="tpl-modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) setProfileOpen(false); }}><section className="tpl-modal tpl-profile-modal" role="dialog" aria-modal="true" aria-labelledby="tpl-profile-title">
      <button type="button" className="tpl-modal-close" aria-label="إغلاق الملف الشخصي" onClick={() => setProfileOpen(false)}>×</button>
      <div className="tpl-modal-content"><h2 id="tpl-profile-title">ملفي الشخصي وإدارة قوالبي</h2>
        <div className="tpl-spec-summary"><span><b>{profileData.templates.length}</b> قالب</span><span><b>{profileData.followers.length}</b> متابع</span><span><b>{profileData.following.length}</b> أتابع</span></div>
        <button type="button" className="tpl-add-trigger" onClick={() => { setProfileOpen(false); resetForm(); setFormOpen(true); }}>+ إضافة قالب</button>
        <section className="tpl-spec-section"><h3>قوالبي</h3>{profileData.templates.length ? <ul className="tpl-comments">{profileData.templates.map(template => <li key={template.id}><p><b>{template.title}</b> · {template.status === "pending" ? "قيد المراجعة" : "منشور"}</p><div className="tpl-form-actions"><button type="button" className="tpl-secondary" onClick={() => edit(template)}>تعديل</button><button type="button" className="tpl-delete" onClick={() => run(async () => { if (!window.confirm("حذف هذا القالب نهائياً؟")) return; const token = await authToken(); if (token) { await call(`dashboard/templates/${template.id}`, undefined, token, "DELETE"); setProfileData(current => ({ ...current, templates: current.templates.filter(item => item.id !== template.id) })); } })}>حذف</button></div></li>)}</ul> : <p className="tpl-muted">ما أضفت قوالب بعد.</p>}</section>
        <section className="tpl-spec-section"><h3>تعليقات على قوالبي</h3>{profileData.comments.length ? <ul className="tpl-comments">{profileData.comments.map(comment => <li key={comment.id}><p>{comment.body}</p><time>{dateLabel(comment.created_at)}</time></li>)}</ul> : <p className="tpl-muted">ما في تعليقات جديدة على قوالبك.</p>}</section>
        <section className="tpl-spec-section"><h3>المتابعون</h3>{profileData.followers.length ? <ul className="tpl-comments">{profileData.followers.map(item => <li key={item.follower_id} className="tpl-author">{item.avatar_url ? <img src={item.avatar_url} alt="" /> : <span className="tpl-avatar-fallback">{(item.display_name || "ع").slice(0, 1)}</span>}<b>{item.display_name || "عضو"}</b></li>)}</ul> : <p className="tpl-muted">لسه ما عندك متابعين.</p>}</section>
      </div>
    </section></div>}

    {selected && <div className="tpl-modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) setSelected(null); }}>
      <section className="tpl-modal" role="dialog" aria-modal="true" aria-labelledby="tpl-modal-title">
        <button type="button" className="tpl-modal-close" aria-label="إغلاق المعاينة" onClick={() => setSelected(null)}>×</button>
        <div className="tpl-modal-banner">{selected.banner_url ? <img src={selected.banner_url} alt={`بانر ${selected.title}`} /> : <div className="tpl-banner-placeholder"><span>ATLAS</span><b>{selected.title.slice(0, 1)}</b></div>}{selected.preview_image_url && <img className="tpl-preview-image" src={selected.preview_image_url} alt={`الصورة الرئيسية ${selected.title}`} />}</div>
        <div className="tpl-modal-content"><div className="tpl-modal-title-row"><div><span className="tpl-category-badge">{selected.category || "عام"}</span><h2 id="tpl-modal-title">{selected.title}</h2></div><span className="tpl-modal-likes">♥ {selectedSocial?.likes ?? 0}</span></div>
          <p className="tpl-modal-description">{selected.description || "لا يوجد وصف مضاف لهذا القالب."}</p>
          <div className="tpl-card-meta"><span>أُضيف {dateLabel(selected.created_at)}</span><span className="tpl-author">{selected.author?.avatar_url ? <img src={selected.author.avatar_url} alt="" /> : <span className="tpl-avatar-fallback">A</span>}<b>{selected.author?.display_name || (selected.submitted_by === "admin" ? "ATLAS" : "عضو")}</b></span></div>
          {!!selected.tags?.length && <div className="tpl-tags">{selected.tags.map(tag => <span key={tag}>#{tag}</span>)}</div>}
          {selected.status !== "approved" ? <div className="tpl-preview-notice">هذا القالب بانتظار مراجعة الإدارة؛ لن يظهر رابط النسخ قبل اعتماده.</div> : <>
            {detailsLoading && <p className="tpl-loading">جارٍ تحميل أقسام القالب ورتبه…</p>}
            {details && <><div className="tpl-spec-summary"><span><b>{details.channels.length}</b> قناة وقسم</span><span><b>{details.roles.length}</b> رتبة</span><span><b>{details.uses}</b> استخدام</span></div>
              <section className="tpl-spec-section"><h3>الأقسام والقنوات</h3>{channelsByCategory.length ? <div className="tpl-channel-groups">{channelsByCategory.map(([group, channels]) => <div className="tpl-channel-group" key={group}><h4>{group}</h4><ul>{channels.map(channel => <li key={channel.id}><span aria-hidden="true">{channelKind(channel.type) === "صوتية" ? "◖" : "#"}</span><b>{channel.name}</b><small>{channelKind(channel.type)}</small></li>)}</ul></div>)}</div> : <p className="tpl-muted">ما في قنوات ظاهرة ضمن بيانات القالب.</p>}</section>
              <section className="tpl-spec-section"><h3>الرتب</h3>{details.roles.length ? <div className="tpl-role-list">{details.roles.map((role, index) => <span key={`${role}-${index}`}>♟ {role}</span>)}</div> : <p className="tpl-muted">ما في رتب إضافية ضمن بيانات القالب.</p>}</section></>}
            {!!selectedSocial && <div className="tpl-modal-social"><span>★ {selectedSocial.averageRating == null ? "لا يوجد تقييم" : `${selectedSocial.averageRating.toFixed(1)} من 5`} ({selectedSocial.ratingCount})</span><button type="button" aria-pressed={!!selectedSocial.liked} onClick={() => socialAction(selected.id, "like", {})}>♥ {selectedSocial.liked ? "أعجبك" : "أعجبني"}</button><label>قيّم القالب<select value={selectedSocial.myRating || ""} onChange={event => socialAction(selected.id, "rating", { rating: Number(event.target.value) })}><option value="" disabled>من 1 إلى 5</option>{[5, 4, 3, 2, 1].map(rating => <option key={rating} value={rating}>{rating} من 5</option>)}</select></label></div>}
            {!!selectedSocial?.comments.length && <section className="tpl-spec-section"><h3>تعليقات المجتمع</h3><ul className="tpl-comments">{selectedSocial.comments.map(comment => <li key={comment.id}><p>{comment.body}</p><time dateTime={comment.created_at}>{dateLabel(comment.created_at)}</time>{admin && <button type="button" className="tpl-delete" onClick={() => run(async () => { if (window.confirm("حذف هذا التعليق؟")) { await call(`admin/templates/${selected.id}/comments/${comment.id}`, undefined, undefined, "DELETE"); await refreshSocial(selected.id); } })}>حذف التعليق</button>}</li>)}</ul></section>}
            <form className="tpl-comment-form" onSubmit={event => { event.preventDefault(); const body = drafts[selected.id] || ""; if (body.trim()) run(async () => { if (await authenticatedPost(`public/templates/${selected.id}/comments`, { body })) { setDrafts(current => ({ ...current, [selected.id]: "" })); await refreshSocial(selected.id); } }); }}><label htmlFor={`comment-${selected.id}`}>أضف تعليقاً (حتى 500 حرف)</label><textarea id={`comment-${selected.id}`} maxLength={500} rows={2} value={drafts[selected.id] || ""} onChange={event => setDrafts(current => ({ ...current, [selected.id]: event.target.value }))} /><button type="submit" className="tpl-secondary" disabled={!(drafts[selected.id] || "").trim()}>إرسال التعليق</button></form>
            {!detailsLoading && !details && <p className="tpl-preview-notice" role="alert">تعذر تحميل تفاصيل القالب؛ أعد فتح المعاينة لاحقاً قبل النسخ.</p>}
            {details && <div className="tpl-modal-actions"><button type="button" onClick={() => void copy(selected.code)}>نسخ رمز أمر التطبيق</button><a className="tpl-external" href={`https://discord.new/${encodeURIComponent(selected.code)}`} target="_blank" rel="noreferrer">فتح المعاينة في Discord ↗</a></div>}
          </>}
        </div>
      </section>
    </div>}
  </main>;
}
