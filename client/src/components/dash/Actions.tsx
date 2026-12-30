import { useState, type FormEvent } from "react";
import MessageEditor from "@/components/MessageEditor";
import Select from "@/components/Select";
import type { Resources } from "@/components/DiscordSelect";

type Send = (settings: object) => Promise<boolean>;
type Props = { resources: Resources | null; ready: boolean; send: Send };

export const textChannels = (resources: Resources | null) => (resources?.channels || []).filter((c) => c.type === 0 || c.type === 5).map((c) => ({ value: c.id, label: `# ${c.name}` }));

function Channels({ value, resources, onChange }: { value: string; resources: Resources | null; onChange: (v: string) => void }) {
  return <div className="ax-field"><span>القناة</span><Select label="القناة" placeholder="اختر قناة" value={value} options={textChannels(resources)} onChange={onChange} /></div>;
}

export function GiveawayForm({ resources, ready, send }: Props) {
  const [form, setForm] = useState({ channel: "", prize: "", description: "", image: "", amount: 1, unit: 60, winners: 1 });
  const minutes = form.amount * form.unit;
  const image = form.image.trim();
  const valid = form.channel && form.prize.trim().length >= 2 && form.description.length <= 1000 && (!image || (image.length <= 500 && image.startsWith("https://"))) && minutes >= 1 && minutes <= 10080 && form.winners >= 1 && form.winners <= 20;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (await send({ giveaway_start: { action_id: crypto.randomUUID(), channel: form.channel, prize: form.prize.trim(), description: form.description.trim(), image, minutes, winners: form.winners } })) setForm((f) => ({ ...f, prize: "", description: "", image: "" }));
  };
  return <form className="ax-card" onSubmit={(e) => void submit(e)}>
    <h3>سحب جديد</h3>
    <label className="ax-field"><span>الجائزة</span><input required maxLength={150} placeholder="Nitro" value={form.prize} onChange={(e) => setForm({ ...form, prize: e.target.value })} /></label>
    <label className="ax-field"><span>وصف الجائزة (اختياري)</span><textarea maxLength={1000} rows={3} placeholder="أضف تفاصيل الجائزة أو شروطها" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></label>
    <label className="ax-field"><span>رابط صورة الجائزة (اختياري)</span><input dir="ltr" type="url" maxLength={500} placeholder="https://" value={form.image} onChange={(e) => setForm({ ...form, image: e.target.value })} /></label>
    <Channels value={form.channel} resources={resources} onChange={(channel) => setForm({ ...form, channel })} />
    <div className="ax-pair">
      <label className="ax-field"><span>المدة</span><input type="number" min={1} value={form.amount || ""} onChange={(e) => setForm({ ...form, amount: Number(e.target.value) })} /></label>
      <div className="ax-field"><span>الوحدة</span><Select label="الوحدة" value={String(form.unit)} options={[{ value: "1", label: "دقيقة" }, { value: "60", label: "ساعة" }, { value: "1440", label: "يوم" }]} onChange={(v) => setForm({ ...form, unit: Number(v) })} /></div>
      <label className="ax-field"><span>الفائزون</span><input type="number" min={1} max={20} value={form.winners || ""} onChange={(e) => setForm({ ...form, winners: Number(e.target.value) })} /></label>
    </div>
    {minutes > 10080 && <p className="ax-hint" role="alert">أقصى مدة 7 أيام.</p>}
    <button type="submit" className="ax-primary" disabled={!ready || !valid}>ابدأ السحب</button>
  </form>;
}

export function MessageForm({ resources, ready, send, server }: Props & { server: string }) {
  const [form, setForm] = useState({ channel: "", title: "", text: "", color: "#c9a84c", image: "" });
  const image = form.image.trim();
  const valid = form.channel && (form.title.trim() || form.text.trim()) && (!image || image.startsWith("https://"));
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (await send({ send_message: { ...form, image } })) setForm((f) => ({ ...f, title: "", text: "", image: "" }));
  };
  return <form className="ax-card" onSubmit={(e) => void submit(e)}>
    <h3>صانع الرسائل</h3>
    <Channels value={form.channel} resources={resources} onChange={(channel) => setForm({ ...form, channel })} />
    <label className="ax-field"><span>العنوان</span><input maxLength={256} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></label>
    <MessageEditor label="النص" server={server} emojis={resources?.emojis} value={form.text} onChange={(text) => setForm((f) => ({ ...f, text }))} />
    <div className="ax-pair">
      <label className="ax-field"><span>اللون</span><input type="color" value={form.color} onChange={(e) => setForm({ ...form, color: e.target.value })} /></label>
      <label className="ax-field"><span>رابط صورة (اختياري)</span><input dir="ltr" placeholder="https://" maxLength={500} value={form.image} onChange={(e) => setForm({ ...form, image: e.target.value })} /></label>
    </div>
    <div className="atlas-discord-preview" style={{ borderInlineStart: `4px solid ${form.color}` }}><b dir="auto">{form.title || "عنوان الرسالة"}</b><p dir="auto">{form.text}</p>{image.startsWith("https://") && <img src={image} alt="" style={{ maxWidth: "100%" }} />}</div>
    <button type="submit" className="ax-primary" disabled={!ready || !valid}>إرسال إلى Discord</button>
  </form>;
}
