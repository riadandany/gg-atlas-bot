import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, ExternalLink, Eye, EyeOff, Plus, Save, Trash2 } from "lucide-react";
import ImageUpload from "@/components/ImageUpload";
import Select from "@/components/Select";
import TeamOperations from "@/components/TeamOperations";
import { BADGES, type Member } from "@/pages/Team";
import "@/styles/team-admin.css";

type Api = (path: string, method?: string, body?: unknown) => Promise<any>;
const EFFECTS = [{ value: "none", label: "بدون" }, { value: "snow", label: "ثلج ❄️" }, { value: "rain", label: "مطر 🌧️" }, { value: "stars", label: "نجوم ✨" }, { value: "embers", label: "شرر 🔥" }];
const blank = (n: number): Member => ({ slug: `member-${n}`, name: "عضو جديد", role: "", bio: "", location: "", avatar: "", background: "", discord: "", link: "", music: "", musicTitle: "", accent: "#d8b566", effect: "snow", badges: [] });
const admin = { admin: true } as const;

export default function TeamAdmin({ api, notify }: { api: Api; notify: (text: string) => void }) {
  const [list, setList] = useState<Member[] | null>(null);
  const [saved, setSaved] = useState("[]");
  const [open, setOpen] = useState(-1);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const load = () => { setError(""); api("team").then((d) => { setList(d); setSaved(JSON.stringify(d)); }).catch((e) => setError(e.message)); };
  useEffect(load, []);
  const dirty = !!list && JSON.stringify(list) !== saved;
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  if (!list) return <div className="admin-card">{error ? <><p role="alert">{error}</p><button type="button" onClick={load}>إعادة المحاولة</button></> : <p>جارٍ تحميل الفريق…</p>}</div>;

  const set = (i: number, patch: Partial<Member>) => setList((l) => l!.map((m, x) => (x === i ? { ...m, ...patch } : m)));
  const move = (i: number, to: number) => { const next = [...list]; [next[i], next[to]] = [next[to], next[i]]; setList(next); setOpen(to); };
  const add = () => { let n = list.length + 1; while (list.some((m) => m.slug === `member-${n}`)) n++; setList([...list, blank(n)]); setOpen(list.length); };
  const save = async () => {
    setBusy(true); setError("");
    try { const next = await api("team", "PUT", { members: list }); setList(next); setSaved(JSON.stringify(next)); notify("تم حفظ الفريق ✅"); }
    catch (e) { setError(e instanceof Error ? e.message : "تعذر الحفظ"); }
    finally { setBusy(false); }
  };
  const field = (i: number, key: keyof Member, label: string, max: number, ltr = false) =>
    <label>{label}<input dir={ltr ? "ltr" : "auto"} maxLength={max} value={String(list[i][key] ?? "")} onChange={(e) => set(i, { [key]: e.target.value })} /></label>;

  return <div className="ad-stack">
    <div className="admin-card">
      <header className="admin-subhead"><div><h2>فريق ATLAS</h2><p>يظهر في صفحة <a href="/team" target="_blank" rel="noreferrer">/team <ExternalLink size={12} /></a></p></div><button type="button" onClick={add}><Plus size={15} /> إضافة عضو</button></header>
      {!list.length && <p className="admin-empty">لا يوجد أعضاء. اضغط «إضافة عضو».</p>}
    </div>
    {list.map((m, i) => <article className="admin-card ad-member" key={i}>
      <header className="ad-member-head">
        <button type="button" className="ad-member-name" aria-expanded={open === i} onClick={() => setOpen(open === i ? -1 : i)}>
          {m.avatar ? <img src={m.avatar} alt="" /> : <span>{m.name.slice(0, 1)}</span>}<b dir="auto">{m.name || "بلا اسم"}<small dir="auto">{m.hidden ? "مخفي · " : ""}{m.role}</small></b>
        </button>
        <button type="button" aria-label="لأعلى" disabled={i === 0} onClick={() => move(i, i - 1)}><ArrowUp size={15} /></button>
        <button type="button" aria-label="لأسفل" disabled={i === list.length - 1} onClick={() => move(i, i + 1)}><ArrowDown size={15} /></button>
        <button type="button" aria-label={m.hidden ? "إظهار" : "إخفاء"} onClick={() => set(i, { hidden: !m.hidden })}>{m.hidden ? <EyeOff size={15} /> : <Eye size={15} />}</button>
        <button type="button" aria-label="حذف" className="ad-danger" onClick={() => { if (window.confirm(`حذف «${m.name}»؟`)) { setList(list.filter((_, x) => x !== i)); setOpen(-1); } }}><Trash2 size={15} /></button>
      </header>
      {open === i && <div className="ad-fields">
        {field(i, "name", "الاسم", 60)}
        <label>المعرّف في الرابط (إنجليزي)<input dir="ltr" maxLength={32} value={m.slug} onChange={(e) => set(i, { slug: e.target.value.toLowerCase().replace(/[^a-z0-9._-]/g, "") })} /></label>
        {field(i, "role", "اللقب / الوظيفة", 80)}
        {field(i, "location", "البلد", 40)}
        <label className="wide">نبذة<textarea rows={3} maxLength={300} value={m.bio} onChange={(e) => set(i, { bio: e.target.value })} /></label>
        {field(i, "discord", "رابط الملف على Discord (https://discord.com/users/…)", 500, true)}
        {field(i, "link", "رابط إضافي (اختياري)", 500, true)}
        <ImageUpload label="الصورة الشخصية" value={m.avatar} auth={admin} onChange={(avatar) => set(i, { avatar })} />
        <ImageUpload label="خلفية الملف" value={m.background} auth={admin} onChange={(background) => set(i, { background })} />
        <ImageUpload label="مقطع صوتي (MP3، اختياري)" audio value={m.music} auth={admin} onChange={(music) => set(i, { music })} />
        {field(i, "musicTitle", "اسم المقطع", 80)}
        <div className="atlas-field"><span>التأثير</span><Select label="التأثير" value={m.effect} options={EFFECTS} onChange={(effect) => set(i, { effect })} /></div>
        <label>لون التوهج<input type="color" value={m.accent} onChange={(e) => set(i, { accent: e.target.value })} /></label>
        <div className="wide ad-badges"><span>الشعارات</span>{Object.entries(BADGES).map(([id, [Icon, name]]) => <button type="button" key={id} aria-pressed={m.badges.includes(id)} onClick={() => set(i, { badges: m.badges.includes(id) ? m.badges.filter((b) => b !== id) : [...m.badges, id] })}><Icon size={15} /> {name}</button>)}</div>
      </div>}
    </article>)}
    {error && <p className="ad-error" role="alert">{error}</p>}
    {dirty && <button type="button" className="ad-savebar" disabled={busy} onClick={() => void save()}><Save size={17} /> {busy ? "جارٍ الحفظ…" : "حفظ تغييرات الفريق"}</button>}
    <TeamOperations api={api} notify={notify} />
  </div>;
}
