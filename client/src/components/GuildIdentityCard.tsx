import { useState } from "react";
import { atlasDashboardMutation, type DiscordSession } from "@/lib/atlasAuth";
import "@/styles/guildTools.css";

export async function square(file: File) {
  const bitmap = await createImageBitmap(file), side = Math.min(bitmap.width, bitmap.height);
  const canvas = Object.assign(document.createElement("canvas"), { width: 256, height: 256 });
  canvas.getContext("2d")!.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, 256, 256);
  return canvas.toDataURL("image/jpeg", 0.85);
}

export default function GuildIdentityCard({ guildId, session }: { guildId: string; session: DiscordSession }) {
  const [nick, setNick] = useState("");
  const [bio, setBio] = useState("");
  const [avatar, setAvatar] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const send = async (body: object) => {
    setBusy(true);
    try { await atlasDashboardMutation(`/api/atlas/dashboard/guilds/${guildId}/identity`, body, session); setMessage("تم تحديث البوت في هذا السيرفر ✅"); }
    catch (e) { setMessage(e instanceof Error ? e.message : "تعذر الحفظ"); }
    setBusy(false);
  };
  return <section className="atlas-tool-card">
    <h2>هوية البوت في هذا السيرفر</h2>
    <p>التغيير يظهر في سيرفرك فقط. اترك الحقل فارغاً ليبقى كما هو.</p>
    <div className="atlas-identity-preview">{avatar ? <img src={avatar} alt="معاينة الصورة" /> : <span>A</span>}<div><b dir="auto">{nick || "ATLAS"}</b><small dir="auto">{bio}</small></div></div>
    <label>اسم البوت<input maxLength={32} value={nick} onChange={(e) => setNick(e.target.value)} /></label>
    <label>الوصف<textarea rows={3} maxLength={190} value={bio} onChange={(e) => setBio(e.target.value)} /></label>
    <label>صورة البوت<input type="file" accept="image/*" onChange={(e) => { const f = e.target.files?.[0]; if (f) square(f).then(setAvatar).catch(() => setMessage("تعذرت قراءة الصورة")); }} /></label>
    <div className="atlas-tool-actions">
      <button type="button" disabled={busy || !(nick || bio || avatar)} onClick={() => void send({ nick: nick || undefined, bio: bio || undefined, avatar: avatar || undefined })}>حفظ الهوية</button>
      <button type="button" className="ghost" disabled={busy} onClick={() => void send({ nick: null, bio: null, avatar: null })}>إرجاع الأصلي</button>
    </div>
    {message && <p role="status">{message}</p>}
  </section>;
}
