import { useEffect, useState } from "react";
import { ArrowDown, ArrowUpLeft, Bot, Check, ChevronLeft, Command, Cpu, Gauge, LockKeyhole, MessageCircle, ShieldCheck, Sparkles } from "lucide-react";
import { createRoot } from "react-dom/client";
import { themeConfig } from "@/config/themeConfig";
import { initCloud, type CloudController } from "@/lib/kin/cloud";
import { initCursor, type CursorController } from "@/lib/kin/cursor";
import { initScroll } from "@/lib/kin/scroll";
import AtlasAdmin from "./AtlasAdmin";
import "@/styles/atlas.css";

const botInvite = "https://discord.com/oauth2/authorize?client_id=1584606026991403131&permissions=8&integration_type=0&scope=bot";
const chapters = [
  { id: "top", tag: "إدارة مجتمعك", title: "إشرافٌ أوضح\nومجتمعٌ أهدأ.", body: "أوامر للإشراف اليومي وإدارة القنوات؛ من الحظر والطرد والتحذير إلى تنظيف الرسائل وقفل القنوات وفتحها.", bg: "/media/atlas/scene-01-bg.webp", mid: "/media/atlas/scene-01-mid.webp", near: "/media/atlas/scene-01-near.webp", badge: "حظر · طرد · تحذير · تنظيم القنوات", button: "أضف ATLAS إلى سيرفرك", link: botInvite, screen: "os" },
  { id: "features", tag: "حماية قابلة للضبط", title: "تنبيهاتٌ أذكى\nوحمايةٌ عملية.", body: "فعّل منع الروابط والسبام، واستقبل تنبيهات عند موجات الانضمام أو الحذف غير المعتاد. تنبيهات Anti-Raid وAnti-Nuke تساعد فريقك على المراجعة؛ ولا تعاقب المشتبه بهم تلقائياً.", bg: "/media/atlas/scene-02-bg.webp", mid: "/media/atlas/scene-02-mid.webp", near: "/media/atlas/scene-02-near.webp", badge: "منع الروابط والسبام · تنبيهات أمنية", button: "استكشف الأوامر", link: botInvite, screen: "memory" },
  { id: "community", tag: "تفاعل ودعم", title: "مساحةٌ أدفأ\nلأعضاء مجتمعك.", body: "نظام تذاكر خاصة مع استلام فريق الدعم وحفظ سجل المحادثة، إلى جانب الاقتراحات والشكاوى والسحوبات ونظام المستويات والترتيب.", bg: "/media/atlas/scene-03-bg.webp", mid: "/media/atlas/scene-03-mid.webp", near: null, badge: "تذاكر · اقتراحات · سحوبات · مستويات", button: "ابدأ مع ATLAS", link: botInvite, screen: "agents" },
  { id: "invite", tag: "إعداد يناسب سيرفرك", title: "إعداداتك،\nبطريقتك.", body: "اضبط الترحيب وقنوات السجلات والاقتراحات، وفعّل الاقتصاد أو المستويات والسحوبات عند الحاجة. تتوفر أيضاً نسخ احتياطية لإعدادات السيرفر.", bg: "/media/atlas/scene-04-bg.webp", mid: "/media/atlas/scene-04-mid.webp", near: null, badge: "ترحيب وسجلات · اقتصاد اختياري · نسخ إعدادات", button: "أضف ATLAS الآن", link: botInvite, screen: "final" },
];

function AtlasLayers() {
  useEffect(() => {
    const scenes = [...document.querySelectorAll<HTMLElement>(".atlas-scene")];
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const coarse = matchMedia("(pointer: coarse)").matches;
    let raf = 0;
    const update = () => {
      raf = 0;
      const vh = innerHeight || 1;
      const max = Math.max(1, document.documentElement.scrollHeight - vh);
      const p = Math.min(1, Math.max(0, scrollY / max));
      scenes.forEach((scene, i) => {
        const start = i / scenes.length;
        const local = Math.min(1, Math.max(0, (p - start) * scenes.length));
        const prev = i ? Math.min(1, Math.max(0, (p - (i - 1) / scenes.length) * scenes.length)) : 0;
        const opacity = i === 0 ? 1 - Math.max(0, local - 0.82) * 5 : Math.max(0, Math.min(1, local * 4, (1 - prev) * 4));
        scene.style.opacity = String(Math.max(0, Math.min(1, opacity)));
        scene.style.visibility = opacity > 0.005 ? "visible" : "hidden";
        const scale = reduced ? 1.04 : 1.06 + local * 0.09;
        scene.querySelectorAll<HTMLElement>("[data-depth]").forEach((layer) => {
          const depth = Number(layer.dataset.depth || 1);
          const move = reduced ? 0 : (local - 0.5) * depth * -44;
          const pointer = (layer as HTMLElement).dataset.pointer === "near" && !coarse && !reduced ? (window.__atlasPointer ?? 0) * 14 : 0;
          layer.style.transform = `translate3d(0,${move + pointer}px,0) scale(${scale + depth * 0.035})`;
        });
      });
    };
    const schedule = () => { if (!raf) raf = requestAnimationFrame(update); };
    update();
    addEventListener("scroll", schedule, { passive: true });
    addEventListener("resize", schedule);
    let pointer = 0;
    const onPointer = (event: PointerEvent) => { if (!coarse && !reduced) { pointer = (event.clientY / innerHeight - 0.5); window.__atlasPointer = pointer; schedule(); } };
    addEventListener("pointermove", onPointer, { passive: true });
    return () => { cancelAnimationFrame(raf); removeEventListener("scroll", schedule); removeEventListener("resize", schedule); removeEventListener("pointermove", onPointer); };
  }, []);
  return <div className="atlas-world" aria-hidden="true">{chapters.map((s, i) => <div className="atlas-scene" key={s.id} data-scene={i}>
    <img className="atlas-plane atlas-plane--far" data-depth="0.2" src={s.bg} alt="" fetchPriority={i === 0 ? "high" : "auto"} />
    {s.mid && <img className="atlas-plane atlas-plane--mid" data-depth="1.15" src={s.mid} alt="" />}
    {s.near && <img className="atlas-plane atlas-plane--near" data-depth="1.8" data-pointer="near" src={s.near} alt="" />}
    <div className="atlas-vignette" />
  </div>)}</div>;
}

declare global { interface Window { __atlasPointer?: number; __site?: { cloud: CloudController }; } }

export default function Home() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [loginMessage, setLoginMessage] = useState("");
  const [webglFallback, setWebglFallback] = useState(false);
  const [supabase, setSupabase] = useState<any>(null);
  useEffect(() => { let live=true; (async()=>{try {const config=await fetch("/api/atlas/public-config").then(r=>r.ok?r.json():null); if(!config||!live)return; const {createClient}=await import("@supabase/supabase-js"); const client=createClient(config.url,config.anonKey); if(live)setSupabase(client); const url=new URL(location.href); if(url.searchParams.has("code")){await client.auth.exchangeCodeForSession(url.href); history.replaceState(null,"","/"); setLoginMessage("تم تسجيل الدخول عبر Discord بنجاح.");}}catch{if(live&&new URLSearchParams(location.search).has("code"))setLoginMessage("لم يكتمل تسجيل الدخول. تحقق من Redirect URLs وإعداد Discord OAuth.");}})();return()=>{live=false}},[]);
  useEffect(() => {
    document.documentElement.lang = "ar"; document.documentElement.dir = "rtl"; document.title = "ATLAS — عالم أكثر تنظيمًا";
    const stage = document.querySelector<HTMLElement>("[data-stage]");
    const sections = ["os", "memory", "agents"].map((key) => document.querySelector<HTMLElement>(`[data-screen=${key}]`)).filter(Boolean) as HTMLElement[];
    if (!stage || sections.length < 3) return;
    const scroll = initScroll({ os: sections[0], memory: sections[1], agents: sections[2] });
    const cloud = initCloud(stage, themeConfig.cloud, () => setWebglFallback(true));
    let cursor: CursorController | null = null; let mounted = true;
    cloud.ready.then((ready) => { if (!mounted || ready.fallback) { if (ready.fallback) setWebglFallback(true); return; } cursor = initCursor(ready, scroll); if (cursor) { ready.state = cursor.state; Object.defineProperty(ready, "liquid", { configurable: true, get: () => cursor?.liquid }); } });
    window.__site = { cloud };
    return () => { mounted = false; cursor?.destroy(); scroll.destroy(); cloud.dispose(); delete window.__site; };
  }, []);
  const login = async () => {
    setLoginMessage("جاري بدء تسجيل الدخول عبر Discord…");
    try {
      if (!supabase) throw new Error("إعداد Supabase غير مكتمل بعد.");
      const { error } = await supabase.auth.signInWithOAuth({ provider: "discord", options: { redirectTo: `${location.origin}/` } });
      if (error) throw error;
    } catch (error) { setLoginMessage(error instanceof Error ? error.message : "تعذر بدء تسجيل الدخول. تحقق من إعداد Discord OAuth في Supabase."); }
  };
  return <>
    <AtlasLayers />
    <header className="atlas-header" data-header>
      <a href="#top" className="atlas-brand" aria-label="ATLAS — الصفحة الرئيسية"><img src="/media/atlas/logo.png" alt="" /><span>ATLAS</span><small>BOT</small></a>
      <nav className={menuOpen ? "atlas-nav is-open" : "atlas-nav"} aria-label="التنقل الرئيسي">
        <a href="#features" onClick={() => setMenuOpen(false)}>المزايا</a><a href="#community" onClick={() => setMenuOpen(false)}>المجتمع</a><a href="#invite" onClick={() => setMenuOpen(false)}>ابدأ الآن</a>
      </nav>
      <div className="atlas-header-actions"><button className="atlas-login" onClick={login}><MessageCircle size={17} /> دخول Discord</button><button className="atlas-menu" onClick={() => setMenuOpen(!menuOpen)} aria-label={menuOpen ? "إغلاق القائمة" : "فتح القائمة"}>{menuOpen ? "×" : "☰"}</button></div>
    </header>
    {loginMessage && <div className="atlas-toast" role="status" onClick={() => setLoginMessage("")}>{loginMessage}<button aria-label="إغلاق">×</button></div>}
    <main className="atlas-main" id="top">
      {chapters.map((s, i) => <section className={`atlas-chapter atlas-chapter--${i + 1}`} key={s.id} id={s.id} data-screen={s.screen}>
        <div className="atlas-copy" data-reveal>
          <div className="atlas-kicker"><span />{s.tag}</div>
          <div className="atlas-wordmark" aria-hidden="true">ATLAS</div>
          <p className="atlas-badge"><Sparkles size={14} />{s.badge}</p>
          <h1>{s.title.split("\n").map((line) => <span key={line}>{line}</span>)}</h1>
          <p className="atlas-description">{s.body}</p>
          <div className="atlas-actions"><a className="atlas-primary" href={s.link} target="_blank" rel="noreferrer">{s.button}<ChevronLeft size={18} /></a><a className="atlas-secondary" href="#features">اكتشف ATLAS <ArrowUpLeft size={16} /></a></div>
          {i === 0 && <div className="atlas-mini-row"><span><ShieldCheck size={14} /> تجربة عربية</span><span><LockKeyhole size={14} /> مجتمعك أولاً</span></div>}
          {i === 3 && <p className="atlas-dev-label"><Cpu size={15} /> لوحة التحكم العامة <b>قيد التطوير</b></p>}
        </div>
        <div className="atlas-scroll-cue">اسحب للاستكشاف <ArrowDown size={15} /></div>
        <span className="atlas-index">0{i + 1}<i> / 04</i></span>
      </section>)}
      <section className="atlas-feature-band" id="features-band"><div><img className="atlas-banner-asset" src="/media/atlas/banner.png" alt="ATLAS Bot — شعار وهوية العلامة"/><span>01 — مجتمع ديسكورد</span><h2>أدوات يومية، من الإشراف إلى التفاعل.</h2><p>من الإشراف والتذاكر إلى المستويات والاقتصاد الاختياري؛ اختر ما يلائم سيرفرك.</p></div><div className="atlas-feature-icons"><div><Bot /><b>مصمم لـ Discord</b><small>إضافة مباشرة للسيرفر</small></div><div><Gauge /><b>حماية وإشراف</b><small>إعدادات وتنبيهات للسيرفر</small></div><div><Command /><b>تفاعل مستمر</b><small>اقتراحات وسحوبات ومستويات</small></div></div></section>
      <footer className="atlas-footer"><a href="#top" className="atlas-brand"><img src="/media/atlas/logo.png" alt="" /><span>ATLAS</span><small>BOT</small></a><span>صُمّم لمجتمعاتٍ تتقدّم.</span><a href={botInvite} target="_blank" rel="noreferrer">إضافة البوت <ChevronLeft size={16} /></a></footer>
    </main>
    <div className="stage" data-stage aria-hidden="true"><div className="stage__fallback" /></div>
    {webglFallback && <div className="atlas-webgl-note" aria-live="polite">المشهد التفاعلي غير متاح على هذا الجهاز؛ تبقى الصفحة كاملة قابلة للاستخدام.</div>}
  </>;
}
