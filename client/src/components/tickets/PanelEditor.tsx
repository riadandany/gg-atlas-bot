import { useState } from "react";
import { ChevronDown, ChevronUp, Eye, Image as ImageIcon, Link2, Minus, Pencil, Plus, Type } from "lucide-react";
import MessageEditor from "@/components/MessageEditor";
import type { Resources } from "@/components/DiscordSelect";
import ImageUpload from "@/components/ImageUpload";
import { COLORS, newOption, type Block, type Panel, type TicketOption } from "./model";
import { Emoji, EmojiButton, Field, Links, One, Order, Roles, Swatches, move } from "./parts";

type Edit = (patch: Partial<Panel>) => void;
const BLOCK_NAMES = { text: "نص", separator: "فاصل", image: "صورة", links: "أزرار روابط" };

function Blocks({ panel, resources, edit }: { panel: Panel; resources: Resources | null; edit: Edit }) {
  const { blocks } = panel;
  const set = (i: number, block: Block) => edit({ blocks: blocks.map((b, n) => (n === i ? block : b)) });
  const add = (block: Block) => edit({ blocks: [...blocks, block] });
  const full = blocks.length >= 12;
  return <div className="tk-stack">
    <label className="ax-check"><input type="checkbox" checked={panel.container} onChange={(e) => edit({ container: e.target.checked })} /> إطار بشريط ملوّن حول الرسالة</label>
    {blocks.map((block, i) => <div className="tk-box" key={i}>
      <header><b>{BLOCK_NAMES[block.type]}</b><Order index={i} count={blocks.length} onMove={(to) => edit({ blocks: move(blocks, i, to) })} onRemove={() => edit({ blocks: blocks.filter((_, n) => n !== i) })} /></header>
      {block.type === "text" && <MessageEditor label="النص" max={2000} emojis={resources?.emojis} value={block.text} onChange={(text) => set(i, { type: "text", text })} />}
      {block.type === "image" && <ImageUpload label="صورة اللوحة" value={block.url} onChange={(url) => set(i, { type: "image", url })} auth={{ account: true }} />}
      {block.type === "links" && <Links links={block.links} emojis={resources?.emojis} onChange={(links) => set(i, { type: "links", links })} />}
    </div>)}
    <div className="tk-tools">
      <button type="button" className="ax-ghost" disabled={full} onClick={() => add({ type: "text", text: "" })}><Type size={15} /> نص</button>
      <button type="button" className="ax-ghost" disabled={full} onClick={() => add({ type: "image", url: "" })}><ImageIcon size={15} /> صورة</button>
      <button type="button" className="ax-ghost" disabled={full} onClick={() => add({ type: "separator" })}><Minus size={15} /> فاصل</button>
      <button type="button" className="ax-ghost" disabled={full} onClick={() => add({ type: "links", links: [{ label: "", url: "", emoji: "" }] })}><Link2 size={15} /> روابط</button>
    </div>
  </div>;
}

function EmbedFields({ panel, resources, edit }: { panel: Panel; resources: Resources | null; edit: Edit }) {
  const text = (key: "title" | "author" | "footer" | "image" | "thumbnail", label: string, max: number, url = false) =>
    url ? <ImageUpload label={label} value={panel[key]} onChange={(value) => edit({ [key]: value })} auth={{ account: true }} /> : <Field label={label}><input aria-label={label} dir="auto" maxLength={max} value={panel[key]} onChange={(e) => edit({ [key]: e.target.value })} /></Field>;
  return <div className="tk-stack">
    <MessageEditor label="رسالة نصية فوق الإمبد (اختياري)" max={2000} emojis={resources?.emojis} value={panel.content} onChange={(content) => edit({ content })} />
    {text("title", "العنوان", 256)}
    <MessageEditor label="الوصف" max={3000} emojis={resources?.emojis} value={panel.description} onChange={(description) => edit({ description })} />
    {text("author", "اسم الكاتب (اختياري)", 256)}
    {text("image", "صورة كبيرة (اختياري)", 500, true)}
    {text("thumbnail", "صورة مصغرة (اختياري)", 500, true)}
    {text("footer", "التذييل (اختياري)", 500)}
    <Field label="أزرار روابط (اختياري)"><Links links={panel.links} emojis={resources?.emojis} onChange={(links) => edit({ links })} /></Field>
  </div>;
}

function Options({ panel, resources, edit }: { panel: Panel; resources: Resources | null; edit: Edit }) {
  const [open, setOpen] = useState(panel.options[0]?.id || "");
  const list = panel.options;
  const change = (i: number, patch: Partial<TicketOption>) => edit({ options: list.map((o, n) => (n === i ? { ...o, ...patch } : o)) });
  const add = () => { const next = newOption("نوع جديد"); edit({ options: [...list, next] }); setOpen(next.id); };
  return <section className="ax-card">
    <header className="ax-card-head"><h3>خيارات فتح التذكرة ({list.length})</h3><button type="button" className="ax-primary" disabled={list.length >= 25} onClick={add}><Plus size={15} /> إضافة خيار</button></header>
    <div className="tk-choice" role="group" aria-label="نوع التفاعل">
      {([["buttons", "أزرار", "كل خيار زر مستقل"], ["menu", "قائمة اختيار", "الخيارات في قائمة منسدلة مع وصف"]] as const).map(([v, name, hint]) => <button type="button" key={v} aria-pressed={panel.style === v} onClick={() => edit({ style: v })}><b>{name}</b><small>{hint}</small></button>)}
    </div>
    {panel.style === "menu" && <Field label="النص الظاهر على القائمة"><input aria-label="النص الظاهر على القائمة" maxLength={150} value={panel.placeholder} onChange={(e) => edit({ placeholder: e.target.value })} /></Field>}
    {list.map((o, i) => <div className="tk-box" key={o.id}>
      <header>
        <button type="button" className="tk-title" aria-expanded={open === o.id} onClick={() => setOpen(open === o.id ? "" : o.id)}><Emoji value={o.emoji} /><b dir="auto">{o.name || "بدون اسم"}</b>{open === o.id ? <ChevronUp size={16} /> : <ChevronDown size={16} />}</button>
        <Order index={i} count={list.length} removable={list.length > 1} onMove={(to) => edit({ options: move(list, i, to) })} onRemove={() => edit({ options: list.filter((_, n) => n !== i) })} />
      </header>
      {open === o.id && <div className="tk-stack">
        <div className="tk-row two"><EmojiButton value={o.emoji} emojis={resources?.emojis} onChange={(emoji) => change(i, { emoji })} /><input aria-label="اسم الخيار" maxLength={80} value={o.name} onChange={(e) => change(i, { name: e.target.value })} /></div>
        {panel.style === "menu" ? <input aria-label="وصف الخيار" placeholder="وصف قصير" maxLength={100} value={o.desc} onChange={(e) => change(i, { desc: e.target.value })} />
          : <Swatches value={o.color} onChange={(color) => change(i, { color })} />}
        <label>أسئلة هذا الخيار (سؤال في كل سطر، حتى 5)<textarea rows={4} maxLength={300} value={o.questions ?? ""} onChange={(e) => change(i, { questions: e.target.value })} /></label>
        <MessageEditor label="رسالة الترحيب داخل تذكرة هذا الخيار (اختياري)" variables={[["{user}", "منشن العضو", ""], ["{type}", "نوع التذكرة", ""]]} emojis={resources?.emojis} value={o.welcome} onChange={(welcome) => change(i, { welcome })} />
        <Roles label="رتب دعم خاصة بهذا الخيار" placeholder="نفس رتب اللوحة" value={o.roles} resources={resources} onChange={(roles) => change(i, { roles })} />
        <One label="تصنيف التذاكر المفتوحة" kind="category" none="نفس اللوحة" value={o.category} resources={resources} onChange={(category) => change(i, { category })} />
        <One label="تصنيف التذاكر المغلقة" kind="category" none="نفس اللوحة" value={o.closed_category} resources={resources} onChange={(closed_category) => change(i, { closed_category })} />
      </div>}
    </div>)}
  </section>;
}

export function Preview({ panel }: { panel: Panel }) {
  const links = (list: Panel["links"]) => <div className="atlas-preview-buttons">{list.map((l, i) => <span key={i} style={{ background: "#4e5058" }}><Emoji value={l.emoji} />{l.label || "رابط"} ↗</span>)}</div>;
  const openers = panel.style === "menu" ? <div className="tk-fake-select">{panel.placeholder}<ChevronDown size={15} /></div>
    : <div className="atlas-preview-buttons">{panel.options.map((o) => <span key={o.id} style={{ background: COLORS.find(([v]) => v === o.color)?.[2] }}><Emoji value={o.emoji} />{o.name}</span>)}</div>;
  const rich = (text: string) => text.split(/(<a?:\w+:\d+>)/).map((part, i) => (/^<a?:/.test(part) ? <Emoji key={i} value={part} /> : part.split("\n").map((line, n) => {
    const head = line.match(/^(#{1,3}) (.*)$/);
    return <span key={`${i}-${n}`}>{n > 0 && !head && <br />}{head ? <strong className={`tk-h${head[1].length}`}>{head[2]}</strong> : line}</span>;
  })));
  const framed = panel.kind === "embed" || panel.container;
  return <div className="atlas-discord-preview tk-preview">
    <b>ATLAS <em>APP</em></b>
    {panel.kind === "embed" && panel.content && <p dir="auto">{rich(panel.content)}</p>}
    <div className="tk-embed" style={framed ? { borderInlineStart: `4px solid ${panel.color}` } : { background: "none", padding: 0 }}>
      {panel.kind === "embed" ? <>
        {panel.author && <small dir="auto">{panel.author}</small>}
        {panel.thumbnail && <img className="tk-thumb" src={panel.thumbnail} alt="" />}
        {panel.title && <strong dir="auto">{panel.title}</strong>}
        {panel.description && <p dir="auto">{rich(panel.description)}</p>}
        {panel.image && <img className="tk-image" src={panel.image} alt="" />}
        {panel.footer && <small dir="auto">{panel.footer}</small>}
      </> : <>
        {panel.blocks.map((b, i) => b.type === "text" ? <p key={i} dir="auto">{rich(b.text)}</p> : b.type === "separator" ? <hr key={i} /> : b.type === "image" ? b.url && <img key={i} className="tk-image" src={b.url} alt="" /> : <div key={i}>{links(b.links)}</div>)}
        {openers}
      </>}
    </div>
    {panel.kind === "embed" && <>{openers}{panel.links.length > 0 && links(panel.links)}</>}
  </div>;
}

export default function PanelEditor({ panel, resources, edit }: { panel: Panel; resources: Resources | null; edit: Edit }) {
  const [tab, setTab] = useState<"edit" | "preview">("edit");
  return <>
    <div className="tk-tabs" role="tablist">
      <button type="button" role="tab" aria-selected={tab === "edit"} onClick={() => setTab("edit")}><Pencil size={15} /> التحرير</button>
      <button type="button" role="tab" aria-selected={tab === "preview"} onClick={() => setTab("preview")}><Eye size={15} /> معاينة مباشرة</button>
    </div>
    {tab === "preview" ? <section className="ax-card"><Preview panel={panel} /></section> : <>
      <section className="ax-card">
        <header className="ax-card-head"><h3>{panel.kind === "embed" ? "مصمم الإمبد" : "منشئ المكوّنات"}</h3></header>
        <Field label="اسم اللوحة (يظهر لك فقط)"><input aria-label="اسم اللوحة" maxLength={60} value={panel.name} onChange={(e) => edit({ name: e.target.value })} /></Field>
        <Field label="اللون"><input aria-label="اللون" type="color" value={panel.color} onChange={(e) => edit({ color: e.target.value })} /></Field>
        {panel.kind === "embed" ? <EmbedFields panel={panel} resources={resources} edit={edit} /> : <Blocks panel={panel} resources={resources} edit={edit} />}
      </section>
      <Options panel={panel} resources={resources} edit={edit} />
      <section className="ax-card">
        <header className="ax-card-head"><h3>إعدادات اللوحة</h3></header>
        <Roles label="رتب الدعم" hint="تقدر تختار أكثر من رتبة." value={panel.support_roles} resources={resources} onChange={(support_roles) => edit({ support_roles })} />
        <One label="تصنيف التذاكر المفتوحة" kind="category" none="الافتراضي" value={panel.category} resources={resources} onChange={(category) => edit({ category })} />
        <One label="تصنيف التذاكر المغلقة" kind="category" none="الافتراضي" hint="عند إغلاق التذكرة تنتقل قناتها إلى هذا التصنيف." value={panel.closed_category} resources={resources} onChange={(closed_category) => edit({ closed_category })} />
        <One label="قناة سجل التذاكر" kind="text" none="الافتراضي" value={panel.log_channel} resources={resources} onChange={(log_channel) => edit({ log_channel })} />
        <MessageEditor label="رسالة الترحيب داخل التذكرة" variables={[["{user}", "منشن العضو", ""], ["{type}", "نوع التذكرة", ""]]} emojis={resources?.emojis} value={panel.welcome} onChange={(welcome) => edit({ welcome })} />
      </section>
    </>}
  </>;
}
