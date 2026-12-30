import { useEffect, useState, type ReactNode } from "react";
import { X } from "lucide-react";
import EmojiPicker from "@/components/EmojiPicker";
import { Emoji } from "@/components/tickets/parts";
import type { Resources } from "@/components/DiscordSelect";
import { atlasDashboardMutation, type DiscordSession } from "@/lib/atlasAuth";
import { PlanLock } from "@/components/PlanAccess";
import type { PlanNeed } from "../../../../shared/planAccess";
import { mergeThemes, type BotTheme } from "../../../../shared/themes";
import "@/styles/tickets.css";
import "@/styles/customize.css";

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
const themeImage = (url: string) => fetch(url).then((r) => { if (!r.ok) throw new Error("تعذر تحميل صورة الثيم"); return r.blob(); }).then((blob) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result));
  reader.onerror = () => reject(new Error("تعذر قراءة صورة الثيم"));
  reader.readAsDataURL(blob);
}));

type Props = {
  guildId: string; session: DiscordSession; resources: Resources | null; supported: boolean;
  color: string; emojiMap: Record<string, string>; set: (key: string, value: unknown) => void;
  needed: (key: string) => PlanNeed | undefined; discord: string;
};

const TABS = [["themes", "تصاميم ATLAS"], ["manual", "تخصيص يدوي"], ["style", "الألوان والإيموجي"]];

export default function Customize({ guildId, session, resources, supported, color, emojiMap, set, needed, discord }: Props) {
  const [tab, setTab] = useState("themes");
  const [theme, setTheme] = useState("");
  const [themes, setThemes] = useState<BotTheme[]>(() => mergeThemes([]));
  useEffect(() => { void fetch("/api/atlas/themes").then((r) => (r.ok ? r.json() : Promise.reject())).then(setThemes).catch(() => {}); }, []);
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
  const chosen = themes.find((t) => t.id === theme);
  const applyTheme = () => chosen && run(async () => {
    const [a, b] = await Promise.all([themeImage(chosen.avatar), themeImage(chosen.banner)]);
    await identity({ avatar: a, banner: b });
    if (supported && !needed("brand_color")) set("brand_color", chosen.color);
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
    <div className="tk-tools" role="tablist">{TABS.map(([id, label]) => <button type="button" role="tab" key={id} aria-selected={tab === id} className={tab === id ? "ax-primary" : "ax-ghost"} onClick={() => setTab(id)}>{label}</button>)}</div>
    {message && <p className={`cz-message${message.bad ? " bad" : ""}`} role="status">{message.text}</p>}
    {tab === "themes" && (<PlanLock need={needed("identity_themes")} discord={discord}><>
    <section className="ax-card">
      <header className="ax-card-head"><h3>ثيم البوت في السيرفر</h3></header>
      <p className="ax-note">صورة البوت والبانر ولون رسائله، في سيرفرك فقط.</p>
      <div className="cz-themes">{themes.map((t) => <button type="button" key={t.id} aria-pressed={theme === t.id} onClick={() => setTheme(t.id)}>
        <img src={t.banner} alt="" /><img className="cz-face" src={t.avatar} alt="" /><b>{t.name}</b><small>ATLAS · {t.name}</small></button>)}</div>
      <button type="button" className="ax-primary" disabled={busy || !chosen} onClick={() => void applyTheme()}>{busy ? "جارٍ التطبيق…" : chosen ? `تطبيق ثيم ${chosen.name}` : "اختر ثيماً"}</button>
    </section>
    </></PlanLock>)}

    {tab === "manual" && (<PlanLock need={needed("identity_manual")} discord={discord}><>
    <section className="ax-card">
      <header className="ax-card-head"><h3>شكل البوت في السيرفر</h3></header>
      <p className="ax-note">تخصيص هذا السيرفر فقط: لقب العضو (Nickname) والصورة والبانر والنبذة. اسم مستخدم حساب Discord العام لا يتغير لكل سيرفر.</p>
      <div className="cz-profile">
        <label className="cz-pick"><input type="file" accept="image/png,image/jpeg" disabled={!supported} onChange={(e) => { upload(e.target.files?.[0], 680, 240, setBanner); e.target.value = ""; }} /><div className="cz-banner">{banner ? <img src={banner} alt="معاينة البانر" /> : chosen ? <img src={chosen.banner} alt="" /> : null}</div></label>
        <label className="cz-pick"><input type="file" accept="image/png,image/jpeg" disabled={!supported} onChange={(e) => { upload(e.target.files?.[0], 256, 256, setAvatar); e.target.value = ""; }} /><div className="cz-avatar">{avatar ? <img src={avatar} alt="معاينة الصورة" /> : chosen ? <img src={chosen.avatar} alt="" /> : <span>A</span>}</div></label>
        <b dir="auto">{nick || "ATLAS"}</b>{bio && <p dir="auto">{bio}</p>}
      </div>
      <div className="ax-field"><span>لقب البوت داخل هذا السيرفر</span><input aria-label="لقب البوت داخل هذا السيرفر" maxLength={32} placeholder="اتركه فارغاً للاسم الأصلي" value={nick} onChange={(e) => setNick(e.target.value)} /></div>
      <div className="ax-field"><span>النبذة (Bio)</span><textarea aria-label="النبذة" rows={3} maxLength={190} placeholder="حتى 190 حرفاً" value={bio} onChange={(e) => setBio(e.target.value)} /></div>
      {picture("صورة البوت", avatar, setAvatar, 256, 256, "PNG أو JPG، مربعة.")}
      {picture("بانر البوت", banner, setBanner, 680, 240, "المقاس المقترح 680×240.")}
      <div className="tk-tools"><button type="button" className="ax-primary" disabled={busy || !Object.keys(changes).length} onClick={() => void saveLook()}>حفظ الشكل</button><button type="button" className="ax-ghost" disabled={busy} onClick={() => void reset()}>إرجاع الأصلي</button></div>
    </section>
    </></PlanLock>)}

    {tab === "style" && (<PlanLock need={needed("brand_color")} discord={discord}><>
    <section className="ax-card">
      <header className="ax-card-head"><h3>لون رسائل البوت</h3></header>
      <div className="tk-tools"><input aria-label="لون رسائل البوت" type="color" disabled={!supported} value={color || "#c9a84c"} onChange={(e) => set("brand_color", e.target.value)} />
        {color && <button type="button" className="ax-ghost" onClick={() => set("brand_color", "")}>اللون الافتراضي</button>}</div>
    </section>
    </></PlanLock>)}

    {tab === "style" && (<PlanLock need={needed("emoji_map")} discord={discord}><>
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
    </></PlanLock>)}

    {slot && <div className="ax-modal"><section role="dialog" aria-modal="true" aria-label={`إيموجي ${slotName}`} className="tk-modal">
      <header><h3>إيموجي {slotName}</h3><button type="button" className="ax-icon" aria-label="إغلاق" onClick={() => setSlot("")}><X size={16} /></button></header>
      <EmojiPicker emojis={resources?.emojis || []} onPick={(code) => { if (/^<a?:\w{2,32}:\d+>$/.test(code)) { set("emoji_map", { ...emojiMap, [slot]: code }); setSlot(""); } }} customOnly />
      {emojiMap[slot] && <button type="button" className="ax-ghost" onClick={() => { const next = { ...emojiMap }; delete next[slot]; set("emoji_map", next); setSlot(""); }}>إرجاع الافتراضي</button>}
    </section></div>}
  </div>;
}
