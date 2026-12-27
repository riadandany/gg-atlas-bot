import { useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import EmojiPicker, { emojiUrl } from "@/components/EmojiPicker";
import Select, { type Option } from "@/components/Select";
import type { Resources } from "@/components/DiscordSelect";
import { COLORS, type Link } from "./model";

export function Emoji({ value }: { value: string }) {
  const m = value.match(/^<(a?):\w+:(\d+)>$/);
  return m ? <img src={emojiUrl(m[2], Boolean(m[1]))} alt="" width={20} height={20} /> : <span>{value}</span>;
}

export function EmojiButton({ value, emojis, onChange }: { value: string; emojis?: Resources["emojis"]; onChange: (v: string) => void }) {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" className="tk-emoji" aria-label="اختيار الإيموجي" aria-expanded={open} onClick={() => setOpen(!open)}>{value ? <Emoji value={value} /> : "🙂"}</button>
    {open && <div className="tk-wide">
      <EmojiPicker emojis={emojis || []} onPick={(code) => { onChange(code); setOpen(false); }} />
      {value && <button type="button" className="ax-ghost" onClick={() => { onChange(""); setOpen(false); }}>بدون إيموجي</button>}
    </div>}
  </>;
}

export function Swatches({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return <div className="tk-swatches" role="group" aria-label="لون الزر">{COLORS.map(([v, name, hex]) => <button type="button" key={v} aria-label={name} aria-pressed={value === v} style={{ background: hex }} onClick={() => onChange(v)} />)}</div>;
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return <div className="ax-field"><span>{label}</span>{children}{hint && <small className="ax-hint">{hint}</small>}</div>;
}

export const options = (resources: Resources | null, kind: "role" | "category" | "text"): Option[] =>
  kind === "role" ? (resources?.roles || []).map((r) => ({ value: r.id, label: `@ ${r.name}` }))
    : (resources?.channels || []).filter((c) => (kind === "category" ? c.type === 4 : c.type === 0 || c.type === 5)).map((c) => ({ value: c.id, label: `${kind === "category" ? "📁" : "#"} ${c.name}` }));

export function One({ label, value, resources, kind, none = "بدون", hint, onChange }: { label: string; value: string | null; resources: Resources | null; kind: "category" | "text"; none?: string; hint?: string; onChange: (v: string | null) => void }) {
  return <Field label={label} hint={hint}><Select label={label} value={value || ""} placeholder={none} options={[{ value: "", label: none }, ...options(resources, kind)]} onChange={(v) => onChange(v || null)} /></Field>;
}

export function Roles({ label, value, resources, hint, placeholder = "بدون", onChange }: { label: string; value: string[]; resources: Resources | null; hint?: string; placeholder?: string; onChange: (v: string[]) => void }) {
  return <Field label={label} hint={hint}><Select multiple max={10} label={label} value={value} placeholder={placeholder} options={options(resources, "role")} onChange={onChange} /></Field>;
}

export function Order({ index, count, onMove, onRemove, removable = true }: { index: number; count: number; onMove: (to: number) => void; onRemove: () => void; removable?: boolean }) {
  return <div className="tk-order">
    <button type="button" aria-label="لأعلى" disabled={index === 0} onClick={() => onMove(index - 1)}><ArrowUp size={15} /></button>
    <button type="button" aria-label="لأسفل" disabled={index === count - 1} onClick={() => onMove(index + 1)}><ArrowDown size={15} /></button>
    <button type="button" aria-label="حذف" className="danger" disabled={!removable} onClick={onRemove}><Trash2 size={15} /></button>
  </div>;
}

export function move<T>(list: T[], from: number, to: number) {
  const next = [...list];
  next.splice(to, 0, next.splice(from, 1)[0]);
  return next;
}

export function Links({ links, emojis, onChange }: { links: Link[]; emojis?: Resources["emojis"]; onChange: (v: Link[]) => void }) {
  const edit = (i: number, patch: Partial<Link>) => onChange(links.map((l, n) => (n === i ? { ...l, ...patch } : l)));
  return <div className="tk-stack">
    {links.map((link, i) => <div className="tk-row" key={i}>
      <EmojiButton value={link.emoji} emojis={emojis} onChange={(emoji) => edit(i, { emoji })} />
      <input aria-label="اسم زر الرابط" placeholder="اسم الزر" maxLength={80} value={link.label} onChange={(e) => edit(i, { label: e.target.value })} />
      <button type="button" className="ax-icon" aria-label="حذف الرابط" onClick={() => onChange(links.filter((_, n) => n !== i))}><Trash2 size={15} /></button>
      <input className="tk-wide" dir="ltr" aria-label="الرابط" placeholder="https://" maxLength={500} value={link.url} onChange={(e) => edit(i, { url: e.target.value })} />
    </div>)}
    <button type="button" className="ax-ghost" disabled={links.length >= 5} onClick={() => onChange([...links, { label: "", url: "", emoji: "" }])}><Plus size={15} /> إضافة رابط</button>
  </div>;
}
