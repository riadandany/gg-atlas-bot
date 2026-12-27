import { useState, type ReactNode } from "react";
import { X } from "lucide-react";
import EmojiPicker from "@/components/EmojiPicker";
import { Emoji } from "@/components/tickets/parts";
import type { Resources } from "@/components/DiscordSelect";
import { atlasDashboardMutation, type DiscordSession } from "@/lib/atlasAuth";
import "@/styles/tickets.css";
import "@/styles/customize.css";

export const THEMES = [
  { id: "orbit", name: "ATLAS · الأساسي", desc: "مدارات ذهبية في سماء الليل", color: "#c9a84c" },
  { id: "castle", name: "القلعة", desc: "بنفسجي وقمر فوق قلعة", color: "#8e5bd6" },
  { id: "city", name: "المدينة", desc: "أبراج مضيئة وأزرق ليلي", color: "#2f9fc4" },
  { id: "emerald", name: "الزمرد", desc: "جبال خضراء هادئة", color: "#2fae78" },
  { id: "desert", name: "البادية", desc: "كثبان وغروب دافئ", color: "#d9783f" },
];
const art = (id: string, kind: "banner" | "avatar") => `/themes/${id}-${kind}.jpg`;

const EMOJI_GROUPS: [string, [string, string][]][] = [
  ["الواجهة", [["circle_check", "نجاح"], ["xmark", "خطأ"], ["triangle_exclamation", "تحذير"], ["circle_info", "معلومة"], ["star", "نجمة"], ["crown", "تاج"], ["heart", "قلب"], ["arrow_right", "سهم"]]],
  ["الأنظمة", [["ticket", "تذكرة"], ["lock", "قفل"], ["unlock", "فتح القفل"], ["shield", "حماية"], ["gift", "هدية"], ["clock", "وقت"], ["coins", "عملات"], ["trophy", "كأس"], ["bell", "تنبيه"]]],
  ["الأعضاء", [["user", "عضو"], ["users", "أعضاء"], ["fire", "ستريك"], ["gem", "جوهرة"], ["rocket", "صاروخ"], ["headset", "دعم"], ["music", "موسيقى"]]],
];

function read(src: Blob, width: number, height: number) {
  return createImageBitmap(src).then((bitmap) => {
    const scale = Math.max(width / bitmap.width, height / bitmap.height);
    const canvas = Object.assign(document.createElement("canvas"), { width, height });
    canvas.getContext("2d")!.drawImage(bitmap, (width - bitmap.width * scale) / 2, (height - bitmap.height * scale) / 2, bitmap.width * scale, bitmap.height * scale);
    return canvas.toDataURL("image/jpeg", 0.85);
  });
}
const themeImage = (url: string, width: number, height: number) => fetch(url).then((r) => { if (!r.ok) throw new Error("تعذر تحميل صورة الثيم"); return r.blob(); }).then((b) => read(b, width, height));

type Props = {
  guildId: string; session: DiscordSession; resources: Resources | null; supported: boolean;
  color: string; emojiMap: Record<string, string>; set: (key: string, value: unknown) => void;
};

export default function Customize({ guildId, session, resources, supported, color, emojiMap, set }: Props) {
  const [theme, setTheme] = useState("");
  const [nick, setNick] = useState("");
  const [bio, setBio] = useState("");
  const [avatar, setAvatar] = useState<string | null | undefined>();
  const [banner, setBanner] = useState<string | null | undefined>();
  const [slot, setSlot] = useState("");
  const [message, setMessage] = useState<{ text: string; bad?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const identity = (body: object) => atlasDashboardMutation(`/api/atlas/dashboard/guilds/${guildId}/identity`, body, session);
  const run = async (task: () => Promise<unknown>, done: string) => {
    setBusy(true); setMessage(null);
    try { await task(); setMessage({ text: done }); return true; }
    catch (e) { setMessage({ text: e instanceof Error ? e.message : "تعذر الحفظ", bad: true }); return false; }
    finally { setBusy(false); }
  };
  const chosen = THEMES.find((t) => t.id === theme);
  const applyTheme = () => chosen && run(async () => {
    const [a, b] = await Promise.all([themeImage(art(chosen.id, "avatar"), 256, 256), themeImage(art(chosen.id, "banner"), 680, 240)]);
    await identity({ avatar: a, banner: b });
    if (supported) set("brand_color", chosen.color);
    setAvatar(undefined); setBanner(undefined);
  }, supported ? "تغيرت صورة البوت والبانر ✅ اضغط «حفظ» بالأسفل لتغيير لون الرسائل أيضاً." : "تغيرت صورة البوت والبانر ✅");
  const upload = (file: File | undefined, width: number, height: number, done: (v: string) => void) => file && read(file, width, height).then(done).catch(() => setMessage({ text: "تعذرت قراءة الصورة", bad: true }));
  const changes = { ...(nick.trim() ? { nick: nick.trim() } : {}), ...(bio.trim() ? { bio: bio.trim() } : {}), ...(avatar !== undefined ? { avatar } : {}), ...(banner !== undefined ? { banner } : {}) };
  const saveLook = () => run(() => identity(changes), "تم تحديث شكل البوت في سيرفرك ✅");
  const reset = () => run(async () => { await identity({ nick: null, bio: null, avatar: null, banner: null }); setNick(""); setBio(""); setAvatar(undefined); setBanner(undefined); if (supported) set("brand_color", ""); }, "رجع شكل البوت الأصلي ✅");
  const picture = (label: string, value: string | null | undefined, change: (v: string | null | undefined) => void, width: number, height: number, hint: string): ReactNode => <div className="ax-field"><span>{label}</span>
    <div className="cz-upload">
      <label className="ax-ghost">رفع صورة<input type="file" accept="image/png,image/jpeg" onChange={(e) => { upload(e.target.files?.[0], width, height, change); e.target.value = ""; }} /></label>
      <button type="button" className="ax-ghost" onClick={() => change(value === undefined ? null : undefined)}>{value === undefined ? "إزالة" : "تراجع"}</button>
    </div>
    <small className="ax-hint">{value === null ? "ستُزال عند الحفظ." : hint}</small></div>;
  const slotName = EMOJI_GROUPS.flatMap((g) => g[1]).find(([k]) => k === slot)?.[1];

  return <div className="tk">
    <section className="ax-card">
      <header className="ax-card-head"><h3>ثيم البوت في السيرفر</h3></header>
      <p className="ax-note">صورة البوت والبانر ولون رسائله، في سيرفرك فقط.</p>
      <div className="cz-themes">{THEMES.map((t) => <button type="button" key={t.id} aria-pressed={theme === t.id} onClick={() => setTheme(t.id)}>
        <img src={art(t.id, "banner")} alt="" /><img className="cz-face" src={art(t.id, "avatar")} alt="" /><b>{t.name}</b><small>{t.desc}</small></button>)}</div>
      <button type="button" className="ax-primary" disabled={busy || !chosen} onClick={() => void applyTheme()}>{busy ? "جارٍ التطبيق…" : chosen ? `تطبيق ثيم ${chosen.name}` : "اختر ثيماً"}</button>
    </section>

    <section className="ax-card">
      <header className="ax-card-head"><h3>شكل البوت في السيرفر</h3></header>
      <p className="ax-note">اسم وصورة وبانر ونبذة للبوت بسيرفرك فقط. اترك الحقل فارغاً ليبقى كما هو.</p>
      <div className="cz-profile">
        <div className="cz-banner">{banner ? <img src={banner} alt="معاينة البانر" /> : chosen ? <img src={art(chosen.id, "banner")} alt="" /> : null}</div>
        <div className="cz-avatar">{avatar ? <img src={avatar} alt="معاينة الصورة" /> : chosen ? <img src={art(chosen.id, "avatar")} alt="" /> : <span>A</span>}</div>
        <b dir="auto">{nick || "ATLAS"}</b>{bio && <p dir="auto">{bio}</p>}
      </div>
      <div className="ax-field"><span>اسم البوت في السيرفر</span><input aria-label="اسم البوت في السيرفر" maxLength={32} placeholder="اتركه فارغاً للاسم الأصلي" value={nick} onChange={(e) => setNick(e.target.value)} /></div>
      <div className="ax-field"><span>النبذة (Bio)</span><textarea aria-label="النبذة" rows={3} maxLength={190} placeholder="حتى 190 حرفاً" value={bio} onChange={(e) => setBio(e.target.value)} /></div>
      {picture("صورة البوت", avatar, setAvatar, 256, 256, "PNG أو JPG، مربعة.")}
      {picture("بانر البوت", banner, setBanner, 680, 240, "المقاس المقترح 680×240.")}
      <div className="tk-tools"><button type="button" className="ax-primary" disabled={busy || !Object.keys(changes).length} onClick={() => void saveLook()}>حفظ الشكل</button><button type="button" className="ax-ghost" disabled={busy} onClick={() => void reset()}>إرجاع الأصلي</button></div>
      {message && <p className={`cz-message${message.bad ? " bad" : ""}`} role="status">{message.text}</p>}
    </section>

    <section className="ax-card">
      <header className="ax-card-head"><h3>لون رسائل البوت</h3></header>
      <div className="tk-tools"><input aria-label="لون رسائل البوت" type="color" disabled={!supported} value={color || "#c9a84c"} onChange={(e) => set("brand_color", e.target.value)} />
        {color && <button type="button" className="ax-ghost" onClick={() => set("brand_color", "")}>اللون الافتراضي</button>}</div>
    </section>

    <section className="ax-card">
      <header className="ax-card-head"><h3>إيموجيات البوت في السيرفر</h3></header>
      <p className="ax-note">اضغط على خانة ثم اختر إيموجي من حزمة ATLAS أو من سيرفرك، ليظهر بدل الافتراضي في رسائل البوت وأزراره. الخانة الفارغة تبقى على إيموجي البوت.</p>
      {!supported && <p className="ax-banner">حدّث ملفات البوت وأعد تشغيله حتى تُفتح هذه الخانات.</p>}
      {EMOJI_GROUPS.map(([group, slots]) => <div key={group} className="tk-stack"><b className="cz-group">{group}</b>
        <div className="cz-slots">{slots.map(([key, name]) => <button type="button" key={key} disabled={!supported} aria-label={`إيموجي ${name}`} onClick={() => setSlot(key)}>
          {emojiMap[key] ? <Emoji value={emojiMap[key]} /> : <img src={`/emojis/${key}.png`} alt="" width={26} height={26} />}<span>{name}</span>{emojiMap[key] && <i>مخصص</i>}</button>)}</div>
      </div>)}
      {Object.keys(emojiMap).length > 0 && <button type="button" className="ax-ghost" onClick={() => set("emoji_map", {})}>إرجاع كل الإيموجيات الافتراضية</button>}
    </section>

    {slot && <div className="ax-modal"><section role="dialog" aria-modal="true" aria-label={`إيموجي ${slotName}`} className="tk-modal">
      <header><h3>إيموجي {slotName}</h3><button type="button" className="ax-icon" aria-label="إغلاق" onClick={() => setSlot("")}><X size={16} /></button></header>
      <EmojiPicker emojis={resources?.emojis || []} onPick={(code) => { if (/^<a?:\w{2,32}:\d+>$/.test(code)) { set("emoji_map", { ...emojiMap, [slot]: code }); setSlot(""); } }} customOnly />
      {emojiMap[slot] && <button type="button" className="ax-ghost" onClick={() => { const next = { ...emojiMap }; delete next[slot]; set("emoji_map", next); setSlot(""); }}>إرجاع الافتراضي</button>}
    </section></div>}
  </div>;
}
