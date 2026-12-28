import { useCallback, useEffect, useState } from "react";
import { Link } from "wouter";
import { beginDiscordLogin, getAtlasAuthClient } from "@/lib/atlasAuth";
import "@/styles/templates.css";
import ReadyTemplates from "@/components/ReadyTemplates";

type Template = { id: string; code: string; title: string; description: string; status: string };

async function call(path: string, body?: unknown, token?: string) {
  const res = await fetch(`/api/atlas/${path}`, {
    method: body ? "POST" : "GET", credentials: "include",
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "تعذر تنفيذ الطلب.");
  return data;
}

export default function Templates() {
  const [items, setItems] = useState<Template[]>([]);
  const [admin, setAdmin] = useState(false);
  const [link, setLink] = useState("");
  const [note, setNote] = useState("");

  const load = useCallback(async () => {
    try {
      setItems((await call("admin/templates")).templates); setAdmin(true);
    } catch {
      try { setItems((await call("public/templates")).templates); }
      catch (e) { setNote((e as Error).message); }
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const run = async (work: () => Promise<void>) => {
    try { await work(); await load(); } catch (e) { setNote((e as Error).message); }
  };
  const add = () => run(async () => {
    if (admin) await call("admin/templates", { link });
    else {
      const session = (await (await getAtlasAuthClient()).auth.getSession()).data.session;
      if (!session) return void (await beginDiscordLogin("/templates"));
      await call("dashboard/templates", { link }, session.access_token);
    }
    setLink(""); setNote(admin ? "نُشر القالب." : "أُرسل للمراجعة.");
  });
  const copy = (code: string) => run(async () => {
    await navigator.clipboard.writeText(`@ATLAS template https://discord.new/${code}`);
    setNote("نُسخ الأمر. الصقه في سيرفرك (لمالك السيرفر فقط)، واختر منشن البوت إن لم يتحول تلقائيًا.");
  });

  return <main className="tpl" dir="rtl">
    <nav className="tpl-nav"><Link href="/">← الرئيسية</Link><Link href="/gallery">المعرض</Link><Link href="/status">حالة الخدمة</Link></nav>
    <h1>قوالب السيرفرات</h1>
    <ReadyTemplates />
    <div className="tpl-add">
      <input dir="ltr" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://discord.new/..." aria-label="رابط القالب" />
      <button onClick={add} disabled={!link}>أضف قالبك</button>
    </div>
    <p role="status">{note}</p>
    <section>
      {items.map((t) => <article key={t.id}>
        <h2>{t.title}</h2>
        <p>{t.description}</p>
        {t.status === "pending" && <small>بانتظار المراجعة</small>}
        <div>
          <button onClick={() => copy(t.code)}>انسخ أمر التطبيق</button>
          <a href={`https://discord.new/${t.code}`} target="_blank" rel="noreferrer">سيرفر جديد</a>
          {admin && t.status === "pending" && <button onClick={() => run(() => call(`admin/templates/${t.id}/approve`, {}))}>قبول</button>}
          {admin && <button onClick={() => run(() => call(`admin/templates/${t.id}/delete`, {}))}>حذف</button>}
        </div>
      </article>)}
    </section>
  </main>;
}
