import { useState, type FormEvent } from "react";
import MessageEditor from "@/components/MessageEditor";
import type { Resources } from "@/components/DiscordSelect";

type Send = (settings: object) => Promise<boolean>;
type Props = { resources: Resources | null; ready: boolean; send: Send };

function Channels({ value, resources, onChange }: { value: string; resources: Resources | null; onChange: (v: string) => void }) {
  return <label className="ax-field"><span>القناة</span><select required value={value} onChange={(e) => onChange(e.target.value)}><option value="">اختر قناة</option>{resources?.channels.filter((c) => c.type === 0 || c.type === 5).map((c) => <option key={c.id} value={c.id}># {c.name}</option>)}</select></label>;
}

export function GiveawayForm({ resources, ready, send }: Props) {
  const [form, setForm] = useState({ channel: "", prize: "", amount: 1, unit: 60, winners: 1 });
  const minutes = form.amount * form.unit;
  const valid = form.channel && form.prize.trim().length >= 2 && minutes >= 1 && minutes <= 10080 && form.winners >= 1 && form.winners <= 20;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (await send({ giveaway_start: { channel: form.channel, prize: form.prize.trim(), minutes, winners: form.winners } })) setForm((f) => ({ ...f, prize: "" }));
  };
  return <form className="ax-card" onSubmit={(e) => void submit(e)}>
    <h3>سحب جديد</h3>
    <label className="ax-field"><span>الجائزة</span><input required maxLength={150} placeholder="Nitro" value={form.prize} onChange={(e) => setForm({ ...form, prize: e.target.value })} /></label>
    <Channels value={form.channel} resources={resources} onChange={(channel) => setForm({ ...form, channel })} />
    <div className="ax-pair">
      <label className="ax-field"><span>المدة</span><input type="number" min={1} value={form.amount || ""} onChange={(e) => setForm({ ...form, amount: Number(e.target.value) })} /></label>
      <label className="ax-field"><span>الوحدة</span><select value={form.unit} onChange={(e) => setForm({ ...form, unit: Number(e.target.value) })}><option value={1}>دقيقة</option><option value={60}>ساعة</option><option value={1440}>يوم</option></select></label>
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
