import { useCallback, useEffect, useState } from "react";
import { ArrowRight, Copy, LayoutTemplate, Pencil, Plus, Rows3, Save, Search, Send, Trash2, X } from "lucide-react";
import Select from "@/components/Select";
import type { Resources } from "@/components/DiscordSelect";
import { atlasDashboardMutation, atlasDashboardRequest, type DiscordSession } from "@/lib/atlasAuth";
import PanelEditor from "@/components/tickets/PanelEditor";
import { EmojiButton, Field, One, Roles, Swatches, options } from "@/components/tickets/parts";
import { MAX_PANELS, newPanel, problem, uid, type Panel } from "@/components/tickets/model";
import "@/styles/guildTools.css";
import "@/styles/tickets.css";

type Control = { label: string; emoji: string; color: string };
type General = { ticket_support_roles: string[]; ticket_category: string | null; ticket_closed_category: string | null; ticket_log_channel: string | null; ticket_controls: { claim: Control; close: Control; allow_user_close: boolean } };
type BotData = { linked: boolean; settings?: Record<string, any> }; // eslint-disable-line @typescript-eslint/no-explicit-any
const GENERAL: General = { ticket_support_roles: [], ticket_category: null, ticket_closed_category: null, ticket_log_channel: null, ticket_controls: { claim: { label: "استلام التذكرة", emoji: "🧑‍💻", color: "secondary" }, close: { label: "إغلاق التذكرة", emoji: "🔒", color: "danger" }, allow_user_close: true } };

export default function TicketStudio({ guildId, session }: { guildId: string; session: DiscordSession }) {
  const base = `/api/atlas/dashboard/guilds/${guildId}`;
  const [resources, setResources] = useState<Resources | null>(null);
  const [panels, setPanels] = useState<Panel[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [general, setGeneral] = useState<General>(GENERAL);
  const [generalDirty, setGeneralDirty] = useState(false);
  const [status, setStatus] = useState<"loading" | "offline" | "old" | "ready">("loading");
  const [editing, setEditing] = useState<{ panel: Panel; isNew: boolean; dirty: boolean } | null>(null);
  const [creating, setCreating] = useState<{ name: string; kind: Panel["kind"] } | null>(null);
  const [sending, setSending] = useState<{ panel: Panel; channel: string } | null>(null);
  const [removing, setRemoving] = useState<Panel | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [query, setQuery] = useState("");
  const [message, setMessage] = useState<{ text: string; bad?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const fail = useCallback((e: unknown) => setMessage({ text: e instanceof Error ? e.message : "تعذر الحفظ", bad: true }), []);

  useEffect(() => {
    atlasDashboardRequest<Resources>(`${base}/resources`, session).then(setResources).catch(fail);
    atlasDashboardRequest<BotData>(`${base}/bot`, session).then(({ linked, settings }) => {
      if (!linked || !settings) return setStatus("offline");
      if (!Array.isArray(settings.ticket_panels)) return setStatus("old");
      setPanels(settings.ticket_panels as Panel[]);
      setCounts(settings.ticket_counts || {});
      const loaded = Object.fromEntries(Object.entries(GENERAL).map(([k, v]) => [k, settings[k] ?? v])) as General;
      loaded.ticket_controls = { ...GENERAL.ticket_controls, ...(settings.ticket_controls || {}) };
      setGeneral(loaded);
      setStatus("ready");
    }).catch(fail);
  }, [base, session, fail]);
  useEffect(() => { if (!message) return; const t = setTimeout(() => setMessage(null), 6000); return () => clearTimeout(t); }, [message]);
  const unsaved = Boolean(editing?.dirty) || generalDirty;
  useEffect(() => {
    if (!unsaved) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved]);

  const ready = status === "ready" && !busy;
  const post = async (settings: object, done: string) => {
    setBusy(true);
    try { await atlasDashboardMutation(`${base}/bot`, { settings }, session); setMessage({ text: done }); return true; }
    catch (e) { fail(e); return false; }
    finally { setBusy(false); }
  };
  const savePanels = async (next: Panel[], done: string, extra: object = {}) => {
    const ok = await post({ ticket_panels: next, ...extra }, done);
    if (ok) setPanels(next);
    return ok;
  };
  const saveEditing = async () => {
    if (!editing) return;
    const { panel, isNew } = editing;
    const issue = problem(panel);
    if (issue) return setMessage({ text: issue, bad: true });
    const next = isNew ? [...panels, panel] : panels.map((p) => (p.id === panel.id ? panel : p));
    if (await savePanels(next, "تم حفظ اللوحة. لظهور التعديل في Discord أرسلها إلى القناة.")) setEditing({ panel, isNew: false, dirty: false });
  };
  const send = async () => {
    if (!sending?.channel) return;
    const issue = problem(sending.panel);
    if (issue) return setMessage({ text: issue, bad: true });
    if (await savePanels(panels, "سيرسل البوت اللوحة خلال ثوانٍ ✅", { ticket_publish: [{ panel: sending.panel.id, channel: sending.channel }] })) setSending(null);
  };
  const changeGeneral = (patch: Partial<General>) => { setGeneral((g) => ({ ...g, ...patch })); setGeneralDirty(true); };
  const saveGeneral = async () => {
    if ((["claim", "close"] as const).some((key) => !general.ticket_controls[key].label.trim())) return setMessage({ text: "اكتب اسم كل زر تحكم.", bad: true });
    if (await post(general, "تم الحفظ، وسيطبقه البوت خلال ثوانٍ ✅")) setGeneralDirty(false);
  };
  const back = () => { if (editing?.dirty) return setLeaving(true); setEditing(null); };

  const toast = message && <div className={`ax-toast${message.bad ? " bad" : ""}`} role="status">{message.text}</div>;
  const notice = status === "offline" ? "الحفظ يتفعّل بعد اتصال البوت بالموقع. تقدر تصمم وتعاين الآن."
    : status === "old" ? "ملفات البوت المشغّلة قديمة. ارفع ملفات البوت الجديدة وأعد تشغيله حتى تقدر تحفظ اللوحات." : "";
  const modal = (title: string, close: () => void, children: React.ReactNode) => <div className="ax-modal"><section role="dialog" aria-modal="true" aria-label={title} className="tk-modal">
    <header><h3>{title}</h3><button type="button" className="ax-icon" aria-label="إغلاق" onClick={close}><X size={16} /></button></header>{children}
  </section></div>;

  if (editing) return <div className="tk">
    <div className="tk-head">
      <button type="button" className="ax-icon" aria-label="رجوع إلى اللوحات" onClick={back}><ArrowRight size={18} /></button>
      <div><h2 dir="auto">{editing.isNew ? "إنشاء لوحة" : "تعديل اللوحة"}</h2><small dir="auto">{editing.panel.name}</small></div>
      <button type="button" className="ax-primary" disabled={!ready} onClick={() => void saveEditing()}><Save size={15} /> حفظ اللوحة</button>
    </div>
    {notice && <p className="ax-banner">{notice}</p>}
    <PanelEditor key={editing.panel.id} panel={editing.panel} resources={resources} edit={(patch) => setEditing((s) => s && { ...s, dirty: true, panel: { ...s.panel, ...patch } })} />
    <div className="tk-savebar"><span>{editing.dirty ? "تعديلات غير محفوظة" : "محفوظة"}</span>
      {!editing.dirty && !editing.isNew && <button type="button" className="ax-ghost" disabled={!ready} onClick={() => setSending({ panel: editing.panel, channel: "" })}><Send size={15} /> إرسال</button>}
      <button type="button" className="ax-primary" disabled={!ready || !editing.dirty} onClick={() => void saveEditing()}>حفظ اللوحة</button></div>
    {leaving && modal("تغادر بدون حفظ؟", () => setLeaving(false), <><p>ستفقد تعديلات هذه اللوحة.</p><div className="tk-tools"><button type="button" className="ax-ghost" onClick={() => setLeaving(false)}>البقاء</button><button type="button" className="ax-primary" onClick={() => { setLeaving(false); setEditing(null); }}>غادر دون حفظ</button></div></>)}
    {sending && sendModal()}
    {toast}
  </div>;

  if (creating) return <div className="tk">
    <div className="tk-head"><button type="button" className="ax-icon" aria-label="رجوع" onClick={() => setCreating(null)}><ArrowRight size={18} /></button><div><h2>إنشاء لوحة</h2><small>اختر اسماً وشكل العرض في Discord</small></div></div>
    <form className="ax-card" onSubmit={(e) => { e.preventDefault(); if (!creating.name.trim()) return; setEditing({ panel: newPanel(creating.name.trim(), creating.kind), isNew: true, dirty: true }); setCreating(null); }}>
      <Field label="اسم اللوحة"><input autoFocus aria-label="اسم اللوحة" placeholder="مثلاً: تذاكر الدعم" maxLength={60} value={creating.name} onChange={(e) => setCreating({ ...creating, name: e.target.value })} /></Field>
      <div className="tk-choice tall" role="group" aria-label="نوع اللوحة">
        <button type="button" aria-pressed={creating.kind === "embed"} onClick={() => setCreating({ ...creating, kind: "embed" })}><LayoutTemplate size={22} /><b>إمبد تقليدي</b><small>إطار ملوّن وعنوان ووصف وصور.</small></button>
        <button type="button" aria-pressed={creating.kind === "blocks"} onClick={() => setCreating({ ...creating, kind: "blocks" })}><Rows3 size={22} /><b>مكونات تفاعلية</b><small>رتّب نصوصاً وفواصل وصوراً وأزرار روابط كما تريد.</small></button>
      </div>
      <button type="submit" className="ax-primary" disabled={!creating.name.trim()}>المتابعة</button>
    </form>
  </div>;

  function sendModal() {
    return modal("إرسال اللوحة إلى قناة", () => setSending(null), <>
      <p>اختر القناة النصية التي تظهر فيها «{sending!.panel.name}».</p>
      <Select label="اختر القناة" placeholder="اختر قناة…" value={sending!.channel} options={options(resources, "text")} onChange={(channel) => setSending((s) => s && { ...s, channel })} />
      <div className="tk-tools"><button type="button" className="ax-ghost" onClick={() => setSending(null)}>إلغاء</button><button type="button" className="ax-primary" disabled={!ready || !sending!.channel} onClick={() => void send()}><Send size={15} /> إرسال</button></div>
    </>);
  }
  const shown = panels.filter((p) => p.name.toLocaleLowerCase("ar").includes(query.trim().toLocaleLowerCase("ar")));
  const control = (key: "claim" | "close") => {
    const item = general.ticket_controls[key];
    const change = (patch: Partial<Control>) => changeGeneral({ ticket_controls: { ...general.ticket_controls, [key]: { ...item, ...patch } } });
    return <Field label={key === "claim" ? "زر الاستلام" : "زر الإغلاق"}><div className="tk-row two"><EmojiButton value={item.emoji} emojis={resources?.emojis} onChange={(emoji) => change({ emoji })} /><input aria-label={key === "claim" ? "اسم زر الاستلام" : "اسم زر الإغلاق"} maxLength={40} value={item.label} onChange={(e) => change({ label: e.target.value })} /></div><Swatches value={item.color} onChange={(color) => change({ color })} /></Field>;
  };

  return <div className="tk">
    <div className="tk-head"><div><h2>لوحات التذاكر</h2><small>لكل لوحة اسم وتصميم وخيارات ورتب دعم خاصة بها.</small></div>
      <button type="button" className="ax-primary" disabled={panels.length >= MAX_PANELS} onClick={() => setCreating({ name: "", kind: "embed" })}><Plus size={16} /> إنشاء لوحة</button></div>
    {notice && <p className="ax-banner">{notice}</p>}
    {panels.length > 3 && <label className="tk-search"><Search size={15} aria-hidden="true" /><input type="search" placeholder="ابحث عن لوحة…" aria-label="ابحث عن لوحة" value={query} onChange={(e) => setQuery(e.target.value)} /></label>}
    {status === "loading" && <p className="ax-hint">جارٍ التحميل…</p>}
    {status !== "loading" && !shown.length && <section className="ax-card"><p className="ax-hint">{panels.length ? "لا توجد لوحة بهذا الاسم." : "لا توجد لوحات بعد. اضغط «إنشاء لوحة»."}</p></section>}
    <div className="tk-grid">{shown.map((p) => <article className="ax-card tk-panel" key={p.id}>
      <header><b dir="auto">{p.name}</b><span>{p.kind === "blocks" ? "مكونات" : "إمبد"}</span></header>
      <small>{p.options.length} خيارات · {counts[p.id] || 0} تذكرة فُتحت</small>
      <button type="button" className="ax-primary" disabled={!ready} onClick={() => setSending({ panel: p, channel: "" })}><Send size={15} /> إرسال إلى قناة</button>
      <div className="tk-tools">
        <button type="button" className="ax-ghost grow" onClick={() => setEditing({ panel: p, isNew: false, dirty: false })}><Pencil size={15} /> تعديل</button>
        <button type="button" className="ax-icon" aria-label={`نسخ ${p.name}`} disabled={panels.length >= MAX_PANELS} onClick={() => setEditing({ panel: { ...structuredClone(p), id: uid(), name: `${p.name} (نسخة)`.slice(0, 60) }, isNew: true, dirty: true })}><Copy size={15} /></button>
        <button type="button" className="ax-icon danger" aria-label={`حذف ${p.name}`} disabled={!ready} onClick={() => setRemoving(p)}><Trash2 size={15} /></button>
      </div>
    </article>)}</div>

    <section className="ax-card">
      <header className="ax-card-head"><h3>إعدادات عامة للتذاكر</h3></header>
      <p className="ax-note">تُستخدم عندما لا تحدد اللوحة قيمة خاصة بها.</p>
      <Roles label="رتب الدعم العامة" hint="ترى وتدير كل التذاكر." value={general.ticket_support_roles} resources={resources} onChange={(ticket_support_roles) => changeGeneral({ ticket_support_roles })} />
      <One label="تصنيف التذاكر المفتوحة" kind="category" value={general.ticket_category} resources={resources} onChange={(ticket_category) => changeGeneral({ ticket_category })} />
      <One label="تصنيف التذاكر المغلقة" kind="category" hint="عند إغلاق التذكرة تنتقل قناتها إلى هذا التصنيف." value={general.ticket_closed_category} resources={resources} onChange={(ticket_closed_category) => changeGeneral({ ticket_closed_category })} />
      <One label="قناة سجل التذاكر" kind="text" value={general.ticket_log_channel} resources={resources} onChange={(ticket_log_channel) => changeGeneral({ ticket_log_channel })} />
      {control("claim")}{control("close")}
      <label className="tk-member-close"><input type="checkbox" checked={general.ticket_controls.allow_user_close} onChange={(e) => changeGeneral({ ticket_controls: { ...general.ticket_controls, allow_user_close: e.target.checked } })} /><span><b>السماح لصاحب التذكرة بإغلاقها</b><small>أزل التحديد لمنع صاحب التذكرة من الإغلاق؛ يظل فريق الدعم قادراً على إغلاقها.</small></span></label>
      <button type="button" className="ax-primary" disabled={!ready || !generalDirty} onClick={() => void saveGeneral()}>حفظ الإعدادات العامة</button>
    </section>
    {sending && sendModal()}
    {removing && modal("حذف اللوحة؟", () => setRemoving(null), <><p>ستتوقف أزرار رسائل «{removing.name}» المرسلة عن فتح تذاكر. التذاكر المفتوحة لا تتأثر.</p><div className="tk-tools"><button type="button" className="ax-ghost" onClick={() => setRemoving(null)}>إلغاء</button><button type="button" className="ax-primary" disabled={!ready} onClick={() => void savePanels(panels.filter((p) => p.id !== removing.id), "حُذفت اللوحة.").then((ok) => ok && setRemoving(null))}>حذف</button></div></>)}
    {toast}
  </div>;
}
