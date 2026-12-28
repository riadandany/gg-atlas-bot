import { useEffect, useMemo, useState } from "react";
import { Link } from "wouter";
import "@/styles/templates.css";

type Template = { id: string; code: string; title: string; description: string };
const TAGS = [["", "الكل"], ["gam|ألعاب|قيم", "ألعاب"], ["support|دعم", "دعم"], ["community|مجتمع", "مجتمع"], ["shop|store|متجر", "متاجر"]] as const;

export default function Gallery() {
  const [items, setItems] = useState<Template[] | null>(null);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [tag, setTag] = useState("");
  const [sort, setSort] = useState("new");
  const [copied, setCopied] = useState("");

  useEffect(() => {
    fetch("/api/atlas/public/templates")
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d) => setItems(d.templates))
      .catch(() => setError("تعذر تحميل القوالب."));
  }, []);

  const shown = useMemo(() => {
    const found = (items ?? []).filter((t) => {
      const text = `${t.title} ${t.description}`.toLowerCase();
      return text.includes(query.trim().toLowerCase()) && (!tag || new RegExp(tag).test(text));
    });
    return sort === "name" ? [...found].sort((a, b) => a.title.localeCompare(b.title, "ar")) : found;
  }, [items, query, tag, sort]);

  return <main className="tpl" dir="rtl">
    <Link href="/templates">← أضف قالبك</Link>
    <h1>معرض القوالب</h1>
    <div className="tpl-add">
      <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="ابحث" aria-label="ابحث" />
      {TAGS.map(([value, label]) => <button key={label} aria-pressed={tag === value} style={{ opacity: tag === value ? 1 : 0.55 }} onClick={() => setTag(value)}>{label}</button>)}
      <button onClick={() => setSort(sort === "new" ? "name" : "new")}>{sort === "new" ? "الأحدث" : "بالاسم"}</button>
    </div>
    <p role="status">{error || (items === null ? "جارٍ التحميل..." : shown.length ? "" : "لا توجد قوالب مطابقة.")}</p>
    <section>
      {shown.map((t) => <article key={t.id}>
        <h2>{t.title}</h2>
        <p>{t.description}</p>
        <div>
          <button onClick={() => navigator.clipboard.writeText(`@ATLAS template https://discord.new/${t.code}`).then(() => setCopied(t.id), () => setError("تعذر النسخ."))}>{copied === t.id ? "نُسخ ✓" : "انسخ الأمر"}</button>
          <a href={`https://discord.new/${t.code}`} target="_blank" rel="noreferrer">معاينة</a>
        </div>
      </article>)}
    </section>
  </main>;
}
