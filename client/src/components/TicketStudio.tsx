import { useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import MessageEditor from "@/components/MessageEditor";
import type { Resources } from "@/components/DiscordSelect";
import { atlasDashboardMutation, atlasDashboardRequest, type DiscordSession } from "@/lib/atlasAuth";
import "@/styles/guildTools.css";

const COLORS = [["primary", "أزرق", "#5865f2"], ["secondary", "رمادي", "#4e5058"], ["success", "أخضر", "#248046"], ["danger", "أحمر", "#da373c"]];
const COMMON = "🎫 ⚙️ 🛡️ 🪙 💬 ❓ 📝 🎁 👑 🚨 🤝 💳".split(" ");
const START = { panel: { title: "مركز الدعم", text: "اختر نوع التذكرة بالأسفل.", image: "", style: "buttons" }, ticket_types: [{ key: "support", name: "دعم فني", emoji: "⚙️", desc: "مشكلة أو مساعدة", color: "primary" }, { key: "report", name: "شكوى أو بلاغ", emoji: "🛡️", desc: "الإبلاغ عن عضو", color: "danger" }], ticket_welcome: "أهلاً {user}! اكتب تفاصيل طلبك هنا.", ticket_category: "", ticket_support_role: "", ticket_log_channel: "", ticket_controls: { claim: { label: "استلام التذكرة", emoji: "🧑‍💻", color: "secondary" }, close: { label: "إغلاق التذكرة", emoji: "🔒", color: "danger" } } };

function Emoji({ value }: { value: string }) {
  const m = value.match(/^<(a?):\w+:(\d+)>$/);
  return m ? <img src={`https://cdn.discordapp.com/emojis/${m[2]}.${m[1] ? "gif" : "png"}?size=48`} alt="" width={20} height={20} /> : <span>{value}</span>;
}

export default function TicketStudio({ guildId, session }: { guildId: string; session: DiscordSession }) {
  const [state, setState] = useState(START);
  const [res, setRes] = useState<Resources | null>(null);
  const [linked, setLinked] = useState(false);
  const [open, setOpen] = useState("");
  const [target, setTarget] = useState("");
  const [message, setMessage] = useState("");
  const base = `/api/atlas/dashboard/guilds/${guildId}`;
  useEffect(() => {
    atlasDashboardRequest<Resources>(`${base}/resources`, session).then(setRes).catch((e) => setMessage(e.message));
    atlasDashboardRequest<{ linked: boolean; settings: any }>(`${base}/bot`, session).then((d) => {
      setLinked(d.linked);
      const s = d.settings;
      if (s?.ticket_types) setState((old) => Object.fromEntries(Object.entries(old).map(([k, v]) => [k, s[k] ?? v])) as typeof START);
    }).catch((e) => setMessage(e.message));
  }, [base, session.access_token]);

  const { panel, ticket_types: types } = state;
  const setPanel = (key: string, v: string) => setState((s) => ({ ...s, panel: { ...s.panel, [key]: v } }));
  const setType = (i: number, key: string, v: string) => setState((s) => ({ ...s, ticket_types: s.ticket_types.map((t, n) => (n === i ? { ...t, [key]: v } : t)) }));
  const emojis = [...(res?.emojis || []).map((e) => `<${e.animated ? "a" : ""}:${e.name}:${e.id}>`), ...COMMON];
  const pick = (label: string, key: "ticket_category" | "ticket_support_role" | "ticket_log_channel", items: { id: string; name: string }[]) => <label>{label}
    <select value={state[key] || ""} onChange={(e) => setState((s) => ({ ...s, [key]: e.target.value }))}><option value="">بدون</option>{items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</select></label>;
  const texts = res?.channels.filter((c) => c.type === 0 || c.type === 5) || [];
  const save = async (publish: boolean) => {
    const settings = { ...state, ticket_category: state.ticket_category || null, ticket_support_role: state.ticket_support_role || null, ticket_log_channel: state.ticket_log_channel || null, ...(publish ? { panel_publish: target } : {}) };
    try { await atlasDashboardMutation(`${base}/bot`, { settings }, session); setMessage(publish ? "سينشر البوت اللوحة خلال ثوانٍ ✅" : "تم الحفظ، وسيطبقه البوت خلال ثوانٍ ✅"); }
    catch (e) { setMessage(e instanceof Error ? e.message : "تعذر الحفظ"); }
  };

  return <div className="atlas-studio">
    <section className="atlas-tool-card">
      <h2>لوحة التذاكر</h2>
      <label>العنوان<input maxLength={256} value={panel.title} onChange={(e) => setPanel("title", e.target.value)} /></label>
      <MessageEditor label="نص اللوحة" emojis={res?.emojis} value={panel.text} onChange={(v) => setPanel("text", v)} />
      <label>رابط الصورة (اختياري)<input dir="ltr" placeholder="https://" value={panel.image} onChange={(e) => setPanel("image", e.target.value)} /></label>
      <label>شكل الخيارات<select value={panel.style} onChange={(e) => setPanel("style", e.target.value)}><option value="buttons">أزرار</option><option value="embed_buttons">أزرار مع شرح</option><option value="menu">قائمة منسدلة</option></select></label>
      <h2>الأزرار ({types.length})</h2>
      {types.map((t, i) => <div className="atlas-ticket-type" key={t.key}>
        <button type="button" className="atlas-emoji-button" aria-label="اختيار الإيموجي" onClick={() => setOpen(open === t.key ? "" : t.key)}><Emoji value={t.emoji} /></button>
        <input aria-label="اسم الزر" maxLength={80} value={t.name} onChange={(e) => setType(i, "name", e.target.value)} />
        <button type="button" aria-label="حذف" disabled={types.length === 1} onClick={() => setState((s) => ({ ...s, ticket_types: s.ticket_types.filter((_, n) => n !== i) }))}><Trash2 size={16} /></button>
        {open === t.key && <div className="atlas-emoji-grid">{emojis.map((e) => <button type="button" key={e} onClick={() => { setType(i, "emoji", e); setOpen(""); }}><Emoji value={e} /></button>)}</div>}
        <input className="wide" aria-label="وصف الزر" placeholder="وصف قصير" maxLength={100} value={t.desc} onChange={(e) => setType(i, "desc", e.target.value)} />
        <div className="atlas-swatches">{COLORS.map(([v, name, hex]) => <button type="button" key={v} aria-label={name} aria-pressed={t.color === v} style={{ background: hex }} onClick={() => setType(i, "color", v)} />)}</div>
      </div>)}
      <button type="button" className="atlas-add-type" disabled={types.length >= 25} onClick={() => setState((s) => ({ ...s, ticket_types: [...s.ticket_types, { key: `t${Date.now()}`, name: "نوع جديد", emoji: "🎫", desc: "", color: "secondary" }] }))}><Plus size={16} /> إضافة زر</button>
    </section>
    <section className="atlas-tool-card">
      <h2>المعاينة</h2>
      <div className="atlas-discord-preview"><b dir="auto">{panel.title}</b><p dir="auto">{panel.text}</p>
        {panel.style === "embed_buttons" && types.slice(0, 4).map((t) => <p key={t.key}><Emoji value={t.emoji} /> <b>{t.name}</b> — {t.desc}</p>)}
        {panel.image && <img src={panel.image} alt="" style={{ maxWidth: "100%" }} />}
        {panel.style === "menu" ? <select aria-label="معاينة القائمة"><option>اختر نوع التذكرة</option>{types.map((t) => <option key={t.key}>{t.name}</option>)}</select>
          : <div className="atlas-preview-buttons">{types.map((t) => <span key={t.key} style={{ background: COLORS.find(([v]) => v === t.color)?.[2] }}><Emoji value={t.emoji} />{t.name}</span>)}</div>}
      </div>
      <h2>داخل التذكرة</h2>
      <MessageEditor label="رسالة الترحيب داخل التذكرة" variables={[["{user}", "منشن العضو", ""], ["{type}", "نوع التذكرة", ""]]} emojis={res?.emojis} value={state.ticket_welcome} onChange={(v) => setState((s) => ({ ...s, ticket_welcome: v }))} />
      <h2>أزرار التحكم</h2>
      {(["claim", "close"] as const).map((key) => { const b = state.ticket_controls[key]; const change = (field: string, v: string) => setState((s) => ({ ...s, ticket_controls: { ...s.ticket_controls, [key]: { ...b, [field]: v } } })); return <div className="atlas-ticket-type" key={key}>
        <input aria-label={`إيموجي ${b.label}`} maxLength={64} value={b.emoji} onChange={(e) => change("emoji", e.target.value)} />
        <input aria-label={key === "claim" ? "زر الاستلام" : "زر الإغلاق"} maxLength={40} value={b.label} onChange={(e) => change("label", e.target.value)} />
        <span />
        <div className="atlas-swatches">{COLORS.map(([v, name, hex]) => <button type="button" key={v} aria-label={name} aria-pressed={b.color === v} style={{ background: hex }} onClick={() => change("color", v)} />)}</div>
      </div>; })}
      {pick("تصنيف التذاكر", "ticket_category", res?.channels.filter((c) => c.type === 4) || [])}
      {pick("رتبة فريق الدعم", "ticket_support_role", res?.roles || [])}
      {pick("قناة سجل التذاكر", "ticket_log_channel", texts)}
      <label>قناة نشر اللوحة<select value={target} onChange={(e) => setTarget(e.target.value)}><option value="">اختر قناة</option>{texts.map((c) => <option key={c.id} value={c.id}># {c.name}</option>)}</select></label>
      <div className="atlas-tool-actions"><button type="button" className="ghost" disabled={!linked} onClick={() => void save(false)}>حفظ</button><button type="button" disabled={!linked || !target} onClick={() => void save(true)}>حفظ ونشر اللوحة</button></div>
      {!linked && <p>الحفظ يتفعّل بعد اتصال البوت بالموقع. تقدر تصمم وتعاين الآن.</p>}
      {message && <p role="status">{message}</p>}
    </section>
  </div>;
}
