import { useEffect, useState } from "react";
import Select from "@/components/Select";
import { bannerImage, square } from "@/lib/image";
import MessageEditor from "@/components/MessageEditor";
import ImageUpload from "@/components/ImageUpload";
import "@/styles/guildTools.css";

type Api = (path: string, method?: string, body?: unknown) => Promise<any>;
const DEFAULTS = { status: "online", presence_type: "watching", presence_text: "/help • ATLAS ULTRA", join_title: "ATLAS صار بـ {server}", join_text: "أهلاً فيك. اختار الأنظمة اللي بدك إياها، وكل واحد بيعمل رومه وبيشتغل لحاله.", join_image: "" };
const TYPES = [["watching", "Watching"], ["playing", "Playing"], ["listening", "Listening to"], ["competing", "Competing in"]];
const STATUSES = [["online", "🟢 متصل"], ["idle", "🌙 خامل"], ["dnd", "⛔ مشغول"], ["invisible", "⚫ مخفي"]];

export default function AdminBotProfile({ api }: { api: Api }) {
  const [profile, setProfile] = useState({ username: "", avatarUrl: "", bannerUrl: "", description: "" });
  const [original, setOriginal] = useState(profile);
  const [config, setConfig] = useState(DEFAULTS);
  const [avatar, setAvatar] = useState("");
  const [banner, setBanner] = useState("");
  const [message, setMessage] = useState("");
  const load = () => api("bot-profile").then((d) => { setProfile(d); setOriginal(d); setConfig({ ...DEFAULTS, ...d.config }); setAvatar(""); setBanner(""); }).catch((e) => setMessage(e.message));
  useEffect(() => { void load(); }, []);
  const save = async (body: object) => {
    try { await api("bot-profile", "POST", body); await load(); setMessage("تم الحفظ ✅"); }
    catch (e) { setMessage(e instanceof Error ? e.message : "تعذر الحفظ"); }
  };
  const set = (key: string, v: string) => setConfig((c) => ({ ...c, [key]: v }));
  const changed = { username: profile.username !== original.username ? profile.username : undefined, description: profile.description !== original.description ? profile.description : undefined, avatar: avatar || undefined, banner: banner || undefined };
  const options = (list: string[][]) => list.map(([value, label]) => ({ value, label }));

  return <div className="atlas-admin-bot">
    {message && <p role="status">{message}</p>}
    <section className="atlas-tool-card">
      <h2>هوية البوت (كل السيرفرات)</h2>
      <div className="atlas-identity-preview">{avatar || profile.avatarUrl ? <img src={avatar || profile.avatarUrl} alt="صورة البوت" /> : <span>A</span>}<div><b dir="auto">{profile.username}</b><small dir="auto">{profile.description}</small></div></div>
      <label>الاسم (يتغير مرتين بالساعة كحد أقصى)<input maxLength={32} value={profile.username} onChange={(e) => setProfile({ ...profile, username: e.target.value })} /></label>
      <label>الوصف (About me)<textarea rows={3} maxLength={400} value={profile.description} onChange={(e) => setProfile({ ...profile, description: e.target.value })} /></label>
      <label>الصورة<input type="file" accept="image/*" onChange={(e) => { const f = e.target.files?.[0]; if (f) square(f).then(setAvatar).catch(() => setMessage("تعذرت قراءة الصورة")); }} /></label>
      <label>البنر (يُقص إلى 680×240)<input type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => { const f = e.target.files?.[0]; if (f) bannerImage(f).then(setBanner).catch(() => setMessage("تعذرت قراءة الصورة")); }} /></label>
      {(banner || profile.bannerUrl) && <img src={banner || profile.bannerUrl} alt="بنر البوت" style={{ width: "100%", aspectRatio: "17 / 6", objectFit: "cover", borderRadius: 12 }} />}
      <div className="atlas-tool-actions"><button type="button" disabled={!Object.values(changed).some(Boolean) && changed.description === undefined} onClick={() => void save(changed)}>حفظ الهوية</button></div>
    </section>
    <section className="atlas-tool-card">
      <h2>حالة البوت</h2>
      <div className="atlas-field"><span>الوضع</span><Select label="الوضع" value={config.status} options={options(STATUSES)} onChange={(v) => set("status", v)} /></div>
      <div className="atlas-field"><span>نوع النشاط</span><Select label="نوع النشاط" value={config.presence_type} options={options(TYPES)} onChange={(v) => set("presence_type", v)} /></div>
      <label>نص النشاط<input maxLength={128} value={config.presence_text} onChange={(e) => set("presence_text", e.target.value)} /></label>
      <div className="atlas-discord-preview"><b>{TYPES.find(([v]) => v === config.presence_type)?.[1]}</b><p dir="auto">{config.presence_text}</p></div>
      <h2>رسالة من يضيف البوت</h2>
      <label>العنوان<input maxLength={200} value={config.join_title} onChange={(e) => set("join_title", e.target.value)} /></label>
      <MessageEditor label="نص الرسالة" variables={[["{server}", "اسم السيرفر", ""], ["{count}", "عدد الأعضاء", ""]]} value={config.join_text} onChange={(v) => set("join_text", v)} />
      <ImageUpload label="صورة رسالة الترحيب (اختياري)" value={config.join_image} onChange={(url) => set("join_image", url)} auth={{ admin: true }} />
      <div className="atlas-discord-preview"><b dir="auto">{config.join_title.replace("{server}", "سيرفرك")}</b><p dir="auto">{config.join_text.replace("{server}", "سيرفرك").replace("{count}", "128")}</p><p>• 👋 الترحيب<br />• 📖 السجلات<br />• 🏅 المستويات<br />• 💡 الاقتراحات</p>{config.join_image && <img src={config.join_image} alt="" style={{ maxWidth: "100%", borderRadius: 10 }} />}</div>
      <div className="atlas-tool-actions"><button type="button" onClick={() => void save({ config })}>حفظ الحالة والرسالة</button></div>
    </section>
  </div>;
}
