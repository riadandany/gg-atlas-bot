import { clearDiscordToken, clearRelinkGuard, discordPrompt, needDiscordConsent, withDiscordToken } from "@/lib/discordToken";
import { useEffect, useRef, useState } from "react";
import { Link } from "wouter";
import type { User } from "@supabase/supabase-js";
import { atlasAccountRequest, getAtlasAuthClient, type DiscordSession } from "@/lib/atlasAuth";
import { ArrowDown, ArrowUpLeft, Bot, ChevronDown, ChevronLeft, Command, Gauge, LayoutDashboard, LockKeyhole, LogOut, MessageCircle, Moon, ShieldCheck, Sparkles, Sun, UserRound } from "lucide-react";
import { themeConfig } from "@/config/themeConfig";
import type { CloudController } from "@/lib/kin/cloud";
import type { CursorController } from "@/lib/kin/cursor";
import HomeHub from "@/components/HomeHub";
import AtlasPublicPlanTeaser from "@/components/AtlasPublicPlanTeaser";
import AtlasOrbitShowcase from "@/components/AtlasOrbitShowcase";
import { ShineBorder } from "@/components/magicui/shine-border";
import "@/styles/atlas.css";
import "@/styles/showcase.css";

const botInvite = "https://discord.com/oauth2/authorize?client_id=1584606026991403131&permissions=8&integration_type=0&scope=bot";
const chapters = [
  { id: "top", tag: "إدارة مجتمعك", title: "إشرافٌ أوضح\nومجتمعٌ أهدأ.", body: "أوامر للإشراف اليومي وإدارة القنوات؛ من الحظر والطرد والتحذير إلى تنظيف الرسائل وقفل القنوات وفتحها.", bg: "/media/atlas/scene-01-bg.webp", mid: "/media/atlas/scene-01-mid.webp", near: "/media/atlas/scene-01-near.webp", badge: "حظر · طرد · تحذير · تنظيم القنوات", button: "أضف ATLAS إلى سيرفرك", link: botInvite, screen: "os" },
  { id: "features", tag: "حماية قابلة للضبط", title: "تنبيهاتٌ أذكى\nوحمايةٌ عملية.", body: "فعّل منع الروابط والسبام، واستقبل تنبيهات عند موجات الانضمام أو الحذف غير المعتاد. تنبيهات Anti-Raid وAnti-Nuke تساعد فريقك على المراجعة؛ ولا تعاقب المشتبه بهم تلقائياً.", bg: "/media/atlas/scene-02-bg.webp", mid: "/media/atlas/scene-02-mid.webp", near: "/media/atlas/scene-02-near.webp", badge: "منع الروابط والسبام · تنبيهات أمنية", button: "استكشف الأوامر", link: botInvite, screen: "memory" },
  { id: "community", tag: "تفاعل ودعم", title: "مساحةٌ أدفأ\nلأعضاء مجتمعك.", body: "نظام تذاكر خاصة مع استلام فريق الدعم وحفظ سجل المحادثة، إلى جانب الاقتراحات والشكاوى والسحوبات ونظام المستويات والترتيب.", bg: "/media/atlas/scene-03-bg.webp", mid: "/media/atlas/scene-03-mid.webp", near: null, badge: "تذاكر · اقتراحات · سحوبات · مستويات", button: "ابدأ مع ATLAS", link: botInvite, screen: "agents" },
  { id: "invite", tag: "إعداد يناسب سيرفرك", title: "إعداداتك،\nبطريقتك.", body: "اضبط الترحيب وقنوات السجلات والاقتراحات، وفعّل الاقتصاد أو المستويات والسحوبات عند الحاجة. تتوفر أيضاً نسخ احتياطية لإعدادات السيرفر.", bg: "/media/atlas/scene-04-bg.webp", mid: "/media/atlas/scene-04-mid.webp", near: null, badge: "ترحيب وسجلات · اقتصاد اختياري · نسخ إعدادات", button: "أضف ATLAS الآن", link: botInvite, screen: "final" },
];

type Notice = { kind: "success" | "error"; text: string };

function authMessage(reason: unknown, callbackUrl?: string) {
  const text = reason instanceof Error ? reason.message : String(reason || "");
  const normalized = text.toLowerCase();
  const callback = callbackUrl || "رابط مشروع Supabase";
  if (/invalid oauth2 redirect_uri|redirect_uri/.test(normalized)) {
    return `رفض Discord عنوان العودة. في Discord Developer Portal ← OAuth2 ← General ← Redirects أضف عنوان Supabase هذا حرفياً: ${callback}`;
  }
  if (/redirect_to|redirect url|not allowed|allow.?list/.test(normalized)) {
    return "رفض Supabase عنوان موقع Vercel بعد التفويض. أضف رابط نطاق Vercel كاملاً إلى Authentication ← URL Configuration ← Redirect URLs، ثم أعد المحاولة.";
  }
  if (/unsupported provider|provider.*not enabled|provider.*disabled/.test(normalized)) {
    return "تسجيل Discord غير مفعّل في مشروع Supabase الذي يستخدمه هذا النشر. راجع Authentication ← Providers ← Discord، وتأكد من Client ID وClient Secret.";
  }
  if (/access_denied|user denied|cancelled|canceled/.test(normalized)) {
    return "أُلغيت عملية تسجيل الدخول قبل إكمال تفويض Discord. يمكنك المحاولة مجدداً متى رغبت.";
  }
  if (/invalid grant|code verifier|pkce|exchange.*code/.test(normalized)) {
    return "عاد التفويض من Discord لكن تعذّر استبدال رمز الدخول. أعد المحاولة من نفس نطاق Vercel، وتأكد من عدم فتح رابط العودة في متصفح أو نطاق مختلف.";
  }
  if (/failed to fetch|network|load failed|fetch failed/.test(normalized)) {
    return "تعذّر الوصول إلى خدمة تسجيل الدخول. تحقق من اتصال الإنترنت ومن متغيري SUPABASE_URL وSUPABASE_ANON_KEY في إعدادات Vercel، ثم أعد النشر.";
  }
  return "لم يكتمل تسجيل الدخول عبر Discord. تحقق من متغيري SUPABASE_URL وSUPABASE_ANON_KEY في Vercel، ومن عناوين Redirect URLs في Supabase، ثم أعد المحاولة.";
}

function AtlasLayers() {
  useEffect(() => {
    const scenes = [...document.querySelectorAll<HTMLElement>(".atlas-scene")];
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const coarse = matchMedia("(pointer: coarse)").matches;
    let raf = 0;
    const update = () => {
      raf = 0;
      const vh = innerHeight || 1;
      const chapterSections = chapters.map((chapter) => document.getElementById(chapter.id)).filter((el): el is HTMLElement => Boolean(el));
      scenes.forEach((scene, i) => {
        const section = chapterSections[i];
        const rect = section?.getBoundingClientRect();
        const progress = rect ? (vh - rect.top) / (vh + rect.height) : 0;
        const local = Math.min(1, Math.max(0, progress));
        const opacity = rect ? Math.max(0, Math.min(1, progress * 5, (1 - progress) * 5)) : (i === 0 ? 1 : 0);
        scene.style.opacity = String(Math.max(0, Math.min(1, opacity)));
        scene.style.visibility = opacity > 0.005 ? "visible" : "hidden";
        const scale = reduced ? 1.04 : 1.06 + local * 0.09;
        scene.querySelectorAll<HTMLElement>("[data-depth]").forEach((layer) => {
          const depth = Number(layer.dataset.depth || 1);
          const move = reduced ? 0 : (local - 0.5) * depth * -44;
          const pointer = layer.dataset.pointer === "near" && !coarse && !reduced ? (window.__atlasPointer ?? 0) * 14 : 0;
          layer.style.transform = `translate3d(0,${move + pointer}px,0) scale(${scale + depth * 0.035})`;
        });
        const mascot = document.querySelector<HTMLElement>(`.atlas-chapter--${i + 1} [data-mascot]`);
        if (mascot) {
          const move = reduced ? 0 : (local - 0.5) * -18;
          const pointer = !coarse && !reduced ? (window.__atlasPointer ?? 0) * 5 : 0;
          mascot.style.transform = `translate3d(0,calc(-50% + ${move + pointer}px),0)`;
        }
      });
    };
    const schedule = () => { if (!raf) raf = requestAnimationFrame(update); };
    update();
    addEventListener("scroll", schedule, { passive: true });
    addEventListener("resize", schedule);
    const onPointer = (event: PointerEvent) => { if (!coarse && !reduced) { window.__atlasPointer = event.clientY / innerHeight - 0.5; schedule(); } };
    addEventListener("pointermove", onPointer, { passive: true });
    return () => { cancelAnimationFrame(raf); removeEventListener("scroll", schedule); removeEventListener("resize", schedule); removeEventListener("pointermove", onPointer); };
  }, []);
  return <div className="atlas-world" aria-hidden="true">{chapters.map((s, i) => <div className="atlas-scene" key={s.id} data-scene={i}>
    <img className="atlas-plane atlas-plane--far" data-depth="0.2" src={s.bg} alt="" fetchPriority={i === 0 ? "high" : "auto"} loading={i === 0 ? "eager" : "lazy"} decoding="async" />
    {s.mid && <img className="atlas-plane atlas-plane--mid" data-depth="1.15" src={s.mid} alt="" loading={i === 0 ? "eager" : "lazy"} decoding="async" />}
    {s.near && <img className="atlas-plane atlas-plane--near" data-depth="1.8" data-pointer="near" src={s.near} alt="" loading={i === 0 ? "eager" : "lazy"} decoding="async" />}
    <div className="atlas-vignette" />
  </div>)}</div>;
}

declare global { interface Window { __atlasPointer?: number; __site?: { cloud: CloudController }; } }

export default function Home() {
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [menuOpen, setMenuOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [webglFallback, setWebglFallback] = useState(false);
  const [supabase, setSupabase] = useState<any>(null);
  const [supabaseUrl, setSupabaseUrl] = useState("");
  const [user, setUser] = useState<User | null>(null);
  const [discordSession, setDiscordSession] = useState<DiscordSession | null>(null);
  const accountRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const stored = localStorage.getItem("atlas-theme");
    const preferred = stored === "dark" || stored === "light" ? stored : "dark";
    setTheme(preferred);
    document.documentElement.dataset.atlasTheme = preferred;
    try {
      const exitNotice = sessionStorage.getItem("atlas-exit-notice");
      if (exitNotice) { sessionStorage.removeItem("atlas-exit-notice"); setNotice({ kind: "success", text: exitNotice }); }
    } catch { /* Storage is optional. */ }
  }, []);

  const toggleTheme = () => {
    const next = theme === "light" ? "dark" : "light";
    setTheme(next);
    document.documentElement.dataset.atlasTheme = next;
    localStorage.setItem("atlas-theme", next);
  };
  useEffect(() => {
    let live = true;
    let unsubscribe: (() => void) | undefined;
    (async () => {
      const url = new URL(location.href);
      const hashParams = new URLSearchParams(url.hash.replace(/^#/, ""));
      const callbackError = url.searchParams.get("error_description") || url.searchParams.get("error") || hashParams.get("error_description") || hashParams.get("error");
      const code = url.searchParams.get("code");
      const hasLegacyImplicitSession = hashParams.has("access_token") && hashParams.has("refresh_token");
      const requestedNext = url.searchParams.get("next") || "/";
      const nextPath = requestedNext.startsWith("/") && !requestedNext.startsWith("//") ? requestedNext : "/";
      const hadCallback = Boolean(callbackError || code || hasLegacyImplicitSession);
      let callbackUrl = "";
      try {
        const response = await fetch("/api/atlas/public-config", { cache: "no-store" });
        if (!response.ok) {
          if (response.status === 503) throw new Error("متغيرات Supabase العامة غير مهيأة");
          throw new Error(`إعداد Supabase غير متاح (HTTP ${response.status})`);
        }
        const config = await response.json();
        if (!config?.url || !config?.anonKey) throw new Error("إعدادات Supabase ناقصة");
        callbackUrl = `${String(config.url).replace(/\/$/, "")}/auth/v1/callback`;
        if (callbackError) {
          needDiscordConsent(true);
          history.replaceState(null, "", `${url.pathname}${url.hash.startsWith("#") && !hashParams.has("error") ? url.hash : ""}`);
          if (live) setNotice({ kind: "error", text: authMessage(callbackError, callbackUrl) });
        }
        // One shared client: two clients rotating the same refresh token end the session.
        const client = await getAtlasAuthClient();
        if (!live) return;
        setSupabase(client);
        setSupabaseUrl(String(config.url));
        const { data: authListener } = client.auth.onAuthStateChange((event, session) => {
          if (event === "SIGNED_OUT") { clearDiscordToken(); clearRelinkGuard(); }
          const next = withDiscordToken(session as DiscordSession | null);
          if (live) { setUser(session?.user ?? null); setDiscordSession(next); }
        });
        unsubscribe = () => authListener.subscription.unsubscribe();
        if (code) {
          const { data: exchanged, error } = await client.auth.exchangeCodeForSession(code);
          if (error) throw error;
          // Store the Discord token before leaving this page.
          withDiscordToken(exchanged.session as DiscordSession | null);
          if (exchanged.session?.provider_token) needDiscordConsent(false);
          history.replaceState(null, "", `${url.pathname}${url.hash}`);
          if (nextPath !== "/") {
            location.replace(nextPath);
            return;
          }
          if (live) setNotice({ kind: "success", text: "تم ربط حساب Discord بنجاح. يمكنك الآن استخدام قائمة حسابك." });
        } else if (hasLegacyImplicitSession) {
          history.replaceState(null, "", `${url.pathname}${url.search}`);
          if (live) setNotice({ kind: "error", text: "وصل رد Discord بصيغة جلسة قديمة غير متوافقة. حدّث الصفحة ثم أعد تسجيل الدخول بعد اكتمال تحديث الموقع." });
        }
        const { data, error } = await client.auth.getSession();
        if (error) throw error;
        if (live) { setUser(data.session?.user ?? null); setDiscordSession(withDiscordToken(data.session as DiscordSession | null)); }
      } catch (error) {
        if (live && hadCallback) setNotice({ kind: "error", text: authMessage(callbackError || error, callbackUrl) });
      }
    })();
    return () => { live = false; unsubscribe?.(); };
  }, []);

  useEffect(() => {
    if (!discordSession?.access_token || !discordSession.provider_token) return;
    void atlasAccountRequest("/api/atlas/dashboard/profile", discordSession).catch(() => {});
  }, [discordSession?.access_token, discordSession?.provider_token]);

  useEffect(() => {
    if (!accountOpen) return;
    const closeOutside = (event: PointerEvent) => { if (!accountRef.current?.contains(event.target as Node)) setAccountOpen(false); };
    const closeEscape = (event: KeyboardEvent) => { if (event.key === "Escape") setAccountOpen(false); };
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("keydown", closeEscape);
    return () => { document.removeEventListener("pointerdown", closeOutside); document.removeEventListener("keydown", closeEscape); };
  }, [accountOpen]);

  useEffect(() => {
    document.documentElement.lang = "ar"; document.documentElement.dir = "rtl"; document.title = "ATLAS — عالم أكثر تنظيمًا";
    const stage = document.querySelector<HTMLElement>("[data-stage]");
    const sections = ["os", "memory", "agents"].map((key) => document.querySelector<HTMLElement>(`[data-screen=${key}]`)).filter(Boolean) as HTMLElement[];
    if (!stage || sections.length < 3) return;
    let mounted = true;
    let disposeScene: (() => void) | undefined;
    void Promise.all([import("@/lib/kin/cloud"), import("@/lib/kin/cursor"), import("@/lib/kin/scroll")]).then(([cloudModule, cursorModule, scrollModule]) => {
      if (!mounted) return;
      const scroll = scrollModule.initScroll({ os: sections[0], memory: sections[1], agents: sections[2] });
      const cloud = cloudModule.initCloud(stage, themeConfig.cloud, () => setWebglFallback(true));
      let cursor: CursorController | null = null;
      cloud.ready.then((ready) => { if (!mounted || ready.fallback) { if (ready.fallback) setWebglFallback(true); return; } cursor = cursorModule.initCursor(ready, scroll); if (cursor) { ready.state = cursor.state; Object.defineProperty(ready, "liquid", { configurable: true, get: () => cursor?.liquid }); } });
      window.__site = { cloud };
      disposeScene = () => { cursor?.destroy(); scroll.destroy(); cloud.dispose(); delete window.__site; };
    }).catch(() => { if (mounted) setWebglFallback(true); });
    return () => { mounted = false; disposeScene?.(); };
  }, []);

  const login = async (returnTo = "/") => {
    if (!supabase) {
      setNotice({ kind: "error", text: "إعداد تسجيل الدخول غير متاح في هذا النشر. تحقق من SUPABASE_URL وSUPABASE_ANON_KEY في Vercel، ثم أعد النشر." });
      return;
    }
    const callbackUrl = `${supabaseUrl.replace(/\/$/, "")}/auth/v1/callback`;
    try {
      const target = returnTo.startsWith("/") && !returnTo.startsWith("//") ? returnTo : "/";
      const { error } = await supabase.auth.signInWithOAuth({ provider: "discord", options: { scopes: "identify guilds", queryParams: { prompt: discordPrompt() }, redirectTo: `${location.origin}/?next=${encodeURIComponent(target)}` } });
      if (error) setNotice({ kind: "error", text: authMessage(error, callbackUrl) });
    } catch (error) {
      setNotice({ kind: "error", text: authMessage(error, callbackUrl) });
    }
  };

  const logout = async () => {
    if (!supabase) return;
    const { error } = await supabase.auth.signOut();
    setAccountOpen(false);
    if (error) setNotice({ kind: "error", text: "تعذر إنهاء جلسة Discord من Supabase. أعد المحاولة، أو سجّل الخروج من إعدادات حساب Discord." });
    else { setUser(null); setDiscordSession(null); setNotice({ kind: "success", text: "تم تسجيل الخروج من جلسة ATLAS المرتبطة بحساب Discord على هذا المتصفح." }); }
  };

  const metadata = user?.user_metadata || {};
  const displayName = String(metadata.full_name || metadata.name || user?.email?.split("@")[0] || "عضو Discord");
  const avatarUrl = String(metadata.avatar_url || metadata.picture || "");

  return <>
    <AtlasLayers />
    <header className="atlas-header" data-header>
      <Link href="#top" className="atlas-brand" aria-label="ATLAS — الصفحة الرئيسية"><img src="/media/atlas/atlas-orbit.webp" alt="" /><span>ATLAS</span><small>BOT</small></Link>
      <nav className={menuOpen ? "atlas-nav is-open" : "atlas-nav"} aria-label="التنقل الرئيسي">
        <Link href="/features" onClick={() => setMenuOpen(false)}>المزايا</Link><Link href="#community" onClick={() => setMenuOpen(false)}>المجتمع</Link><Link href="/subscriptions" onClick={() => setMenuOpen(false)}>الاشتراكات</Link><Link href="/team" onClick={() => setMenuOpen(false)}>الفريق</Link><Link href="#invite" onClick={() => setMenuOpen(false)}>ابدأ الآن</Link>
      </nav>
      <div className="atlas-header-actions">
        <button className="atlas-theme-toggle" type="button" onClick={toggleTheme} aria-label={theme === "light" ? "تفعيل الوضع الليلي" : "تفعيل الوضع النهاري"} aria-pressed={theme === "dark"} title={theme === "light" ? "الوضع الليلي" : "الوضع النهاري"}>{theme === "light" ? <Moon size={17} /> : <Sun size={17} />}</button>
        <button className="atlas-menu" onClick={() => setMenuOpen(!menuOpen)} aria-label={menuOpen ? "إغلاق القائمة" : "فتح القائمة"}>{menuOpen ? "×" : "☰"}</button>
        {!user ? <button className="atlas-login" onClick={() => void login()}><MessageCircle size={17} /> دخول Discord</button> : <div className="atlas-account" ref={accountRef}>
          <button className="atlas-account-trigger" aria-haspopup="menu" aria-expanded={accountOpen} onClick={() => setAccountOpen(!accountOpen)}>
            <span className="atlas-avatar" aria-hidden="true"><UserRound size={18} />{avatarUrl && <img src={avatarUrl} alt="" onError={(event) => { event.currentTarget.style.display = "none"; }} />}</span>
            <span className="atlas-account-name">{displayName}</span><ChevronDown size={15} />
          </button>
          {accountOpen && <div className="atlas-account-menu" role="menu">
            <div className="atlas-account-summary"><b>{displayName}</b><small>{user.email || "حساب Discord متصل"}</small></div>
            <Link className="atlas-dashboard-link" role="menuitem" href="/dashboard" onClick={() => setAccountOpen(false)}><LayoutDashboard size={16} /><span>لوحة التحكم</span><ChevronLeft size={15} /></Link>
            <button className="atlas-account-logout" role="menuitem" onClick={() => void logout()}><LogOut size={16} />تسجيل الخروج من ATLAS</button>
          </div>}
        </div>}
      </div>
    </header>
    {notice && <div className={`atlas-toast atlas-toast--${notice.kind}`} role="status"><span>{notice.text}</span><button aria-label="إغلاق" onClick={() => setNotice(null)}>×</button></div>}
    <main className="atlas-main" id="top">
      {chapters.map((s, i) => <section className={`atlas-chapter atlas-chapter--${i + 1}`} key={s.id} id={s.id} data-screen={s.screen}>
        <img className="atlas-mascot" data-mascot src="/media/atlas/atlas-mascot.webp" alt="" aria-hidden="true" loading="lazy" decoding="async" />
        <div className="atlas-copy" data-reveal>
          <div className="atlas-kicker"><span />{s.tag}</div>
          <div className="atlas-wordmark" aria-hidden="true">ATLAS</div>
          <p className="atlas-badge"><Sparkles size={14} />{s.badge}</p>
          <h1>{s.title.split("\n").map((line) => <span key={line}>{line}</span>)}</h1>
          <p className="atlas-description">{s.body}</p>
          <div className="atlas-actions">
            <a className="atlas-primary" href={s.link} target="_blank" rel="noreferrer">{s.button}<ChevronLeft size={18} /></a>
            {i === 0 ? user ? <Link className="atlas-primary atlas-login-hero is-connected" href="/dashboard"><LayoutDashboard size={17} /> لوحة التحكم</Link> : <button className="atlas-primary atlas-login-hero" onClick={() => void login()}><MessageCircle size={17} /> تسجيل الدخول عبر Discord</button> : <Link className="atlas-secondary" href="#features">اكتشف ATLAS <ArrowUpLeft size={16} /></Link>}
          </div>
          {i === 0 && <div className="atlas-mini-row"><span><ShieldCheck size={14} /> تجربة عربية</span><span><LockKeyhole size={14} /> مجتمعك أولاً</span></div>}
        </div>
        <div className="atlas-scroll-cue">اسحب للاستكشاف <ArrowDown size={15} /></div>
        <span className="atlas-index">0{i + 1}<i> / 04</i></span>
      </section>)}
      <HomeHub />
      <section className="atlas-feature-band" id="features-band"><div><img className="atlas-banner-asset" src="/media/atlas/atlas-banner-ar.gif" alt="ATLAS Bot — الشعار والهوية العربية" loading="lazy" decoding="async"/><span>01 — مجتمع ديسكورد</span><h2>بوابة أوضح لإدارة مجتمعك.</h2><p>راجع خطط ATLAS واستحقاقاتها، وتعرّف على صلاحيات الوصول قبل فتح لوحة السيرفر. الإعداد الظاهر هنا لا يثبت وحده تنفيذ البوت للميزة.</p></div><div className="atlas-feature-icons"><div><ShineBorder /><Bot /><b>مصمم لـ Discord</b><small>إضافة مباشرة للسيرفر</small></div><div><ShineBorder /><Gauge /><b>صلاحيات مؤكدة</b><small>المالك أو Administrator</small></div><div><ShineBorder /><Command /><b>خطط واستحقاقات</b><small>وفق بيانات الخطط الحالية</small></div></div></section>
      <AtlasOrbitShowcase inviteUrl={botInvite} />
      <section className="atlas-video-section" aria-labelledby="atlas-video-title"><div><p className="atlas-kicker">داخل عالم ATLAS</p><h2 id="atlas-video-title">أدواتٌ عملية، ومجتمعٌ أكثر تنظيماً.</h2><p>شاهد لمحة عن الإشراف والتفاعل والحماية التي يقدمها ATLAS لمجتمعك.</p></div><video controls playsInline preload="metadata" poster="/media/atlas/atlas-ad-poster.jpg" aria-label="فيديو تعريفي عن ATLAS"><source src="/media/atlas/atlas-ad.mp4" type="video/mp4"/>متصفحك لا يدعم تشغيل الفيديو.</video></section>
      <AtlasPublicPlanTeaser />
      <footer className="atlas-footer"><Link href="#top" className="atlas-brand"><img src="/media/atlas/atlas-orbit.webp" alt=""/><span>ATLAS</span><small>BOT</small></Link><span>أدوات عملية لإدارة مجتمعات Discord.</span><nav aria-label="روابط الموقع"><Link href="/features">المزايا</Link><Link href="/subscriptions">الاشتراكات</Link></nav><a href={botInvite} target="_blank" rel="noreferrer">إضافة البوت <ChevronLeft size={16} /></a></footer>
    </main>
    <div className="stage" data-stage aria-hidden="true"><div className="stage__fallback" /></div>
    {webglFallback && <div className="atlas-webgl-note" aria-live="polite">المشهد التفاعلي غير متاح على هذا الجهاز؛ تبقى الصفحة كاملة قابلة للاستخدام.</div>}
  </>;
}
