import { useCallback, useEffect, useState } from "react";
import { Link } from "wouter";
import "@/styles/templates.css";

const CHECKS = [["الموقع وواجهة API", "/api/atlas/health"], ["قاعدة البيانات والقوالب", "/api/atlas/public/templates"], ["الخطط", "/api/atlas/public/plans"]] as const;
type Result = { ok: boolean; ms: number };

async function probe(url: string): Promise<Result> {
  const start = performance.now();
  try {
    const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(10_000) });
    // A missing route can answer 200 with the app's HTML, so JSON is required.
    await res.json();
    return { ok: res.ok, ms: Math.round(performance.now() - start) };
  } catch {
    return { ok: false, ms: Math.round(performance.now() - start) };
  }
}

export default function Status() {
  const [results, setResults] = useState<Result[]>([]);
  const [at, setAt] = useState("");
  const check = useCallback(async () => {
    setResults(await Promise.all(CHECKS.map(([, url]) => probe(url))));
    setAt(new Date().toLocaleTimeString("ar"));
  }, []);
  useEffect(() => {
    void check();
    const timer = window.setInterval(() => void check(), 60_000);
    return () => window.clearInterval(timer);
  }, [check]);

  return <main className="tpl" dir="rtl">
    <Link href="/">← الرئيسية</Link>
    <h1>حالة ATLAS</h1>
    <p role="status">{!at ? "جارٍ الفحص..." : results.every((r) => r.ok) ? "🟢 الخدمات المفحوصة تعمل" : "🔴 توجد خدمة لا تستجيب"} {at && `(آخر فحص ${at})`}</p>
    <section>
      {CHECKS.map(([name], i) => <article key={name}>
        <h2>{name}</h2>
        <p>{results[i] ? `${results[i].ok ? "🟢 تعمل" : "🔴 متعطلة"} — ${results[i].ms} ms` : "…"}</p>
      </article>)}
    </section>
    <p>لا تشمل هذه الصفحة حالة بوت ديسكورد.</p>
  </main>;
}
