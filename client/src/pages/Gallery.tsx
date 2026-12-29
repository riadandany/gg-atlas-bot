import { useEffect, useMemo, useState } from "react";
import { Link } from "wouter";
import "@/styles/templates.css";
import "@/styles/pages.css";

type Template = { id: string; code: string; title: string; description: string };
type Channel = { id: string; name: string; type: number; parent: string | null; position: number };
type Detail = { uses: number; roles: string[]; channels: Channel[] };
const TOPICS = [["", "الكل"], ["gam|ألعاب|قيم", "ألعاب"], ["community|مجتمع", "مجتمع"], ["support|دعم", "دعم"], ["shop|store|متجر", "متاجر"], ["role|رول", "رول بلاي"]] as const;

export default function Gallery() {
  const [items, setItems] = useState<Template[] | null>(null);
  const [query, setQuery] = useState("");
  const [topic, setTopic] = useState("");
  const [open, setOpen] = useState<Template | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [note, setNote] = useState("");

  useEffect(() => {
    fetch("/api/atlas/public/templates").then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d) => setItems(d.templates)).catch(() => { setItems([]); setNote("تعذر تحميل القوالب."); });
  }, []);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    setDetail(null); setNote("");
    fetch(`/api/atlas/public/templates/${open.code}`).then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d) => { if (alive) setDetail(d); }).catch(() => { if (alive) setNote("تعذر عرض محتوى القالب."); });
    return () => { alive = false; };
  }, [open]);

  const shown = useMemo(() => (items ?? []).filter((t) => {
    const text = `${t.title} ${t.description}`.toLowerCase();
    return text.includes(query.trim().toLowerCase()) && (!topic || new RegExp(topic).test(text));
  }), [items, query, topic]);

  const command = open ? `<@1584606026991403131> template https://discord.new/${open.code}` : "";
  const groups = useMemo(() => {
    const all = [...(detail?.channels ?? [])].sort((a, b) => a.position - b.position);
    const loose = { id: "", name: "", children: all.filter((c) => c.type !== 4 && !c.parent) };
    return [loose, ...all.filter((c) => c.type === 4).map((c) => ({ id: c.id, name: c.name, children: all.filter((x) => x.parent === c.id) }))];
  }, [detail]);

  return <main className="tpl" dir="rtl">
    <nav className="tpl-nav"><Link href="/">← الرئيسية</Link><Link href="/templates">أضف قالبك</Link></nav>
    <h1>قوالب سيرفرات ديسكورد</h1>
    <p>اختر قالبًا، شاهد روماته ورتبه، ثم طبّقه بأمر واحد.</p>
    <div className="tpl-add"><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="ابحث بالاسم أو الكلمة" aria-label="ابحث" /></div>
    <div className="pg-chips">{TOPICS.map(([value, label]) => <button type="button" key={label} aria-pressed={topic === value} onClick={() => setTopic(value)}>{label}</button>)}</div>
    <p role="status">{items === null ? "جارٍ التحميل..." : shown.length ? `${shown.length} قالب` : note || "لا توجد قوالب مطابقة."}</p>
    <section>{shown.map((t) => <article key={t.id}>
      <h2>{t.title}</h2><p>{t.description}</p>
      <button type="button" onClick={() => setOpen(t)}>عرض القالب</button>
    </article>)}</section>

    {open && <div className="pg-sheet" role="dialog" aria-modal="true" aria-label={open.title} onKeyDown={(e) => e.key === "Escape" && setOpen(null)} onClick={(e) => e.target === e.currentTarget && setOpen(null)}>
      <div>
        <button type="button" autoFocus className="pg-close" onClick={() => setOpen(null)}>✕ إغلاق</button>
        <h2>{open.title}</h2>
        {detail && <p>{detail.channels.filter((c) => c.type !== 4).length} روم • {detail.roles.length} رتبة • استُخدم {detail.uses.toLocaleString("en-US")} مرة</p>}
        <h3>على سيرفر جديد</h3>
        <a href={`https://discord.new/${open.code}`} target="_blank" rel="noreferrer">إنشاء سيرفر من القالب ↗</a>
        <h3>على سيرفرك الحالي</h3>
        <code dir="ltr">{command}</code>
        <button type="button" onClick={() => navigator.clipboard.writeText(command).then(() => setNote("نُسخ الأمر ✓"), () => setNote("تعذر النسخ."))}>نسخ الأمر</button>
        <p role="status">{note || (!detail ? "جارٍ قراءة القالب..." : "")}</p>
        {detail && <>
          <h3>الرومات</h3>
          {groups.map((g) => <ul key={g.id}>{g.name && <li><b>{g.name}</b></li>}{g.children.map((c) => <li key={c.id}>{c.type === 2 || c.type === 13 ? "🔊" : "#"} {c.name}</li>)}</ul>)}
          <h3>الرتب</h3>
          <div className="pg-chips">{detail.roles.map((r, i) => <span key={`${r}-${i}`}>{r}</span>)}</div>
        </>}
      </div>
    </div>}
  </main>;
}
