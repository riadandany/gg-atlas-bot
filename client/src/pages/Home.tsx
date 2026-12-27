import { clearDiscordToken, clearRelinkGuard, withDiscordToken } from "@/lib/discordToken";
import { useEffect, useState } from "react";
import { Link } from "wouter";
import { createClient, type User } from "@supabase/supabase-js";
import { atlasAccountRequest, type DiscordSession } from "@/lib/atlasAuth";
import { Bot, Command, LayoutDashboard, MessageCircle, ShieldCheck } from "lucide-react";
import AtlasPublicPlanTeaser from "@/components/AtlasPublicPlanTeaser";
import "@/styles/showcase.css";
import "@/styles/home.css";

const botInvite = "https://discord.com/oauth2/authorize?client_id=1584606026991403131&permissions=8&integration_type=0&scope=bot";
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

export default function Home() {
  const [notice, setNotice] = useState<Notice | null>(null);
  const [supabase, setSupabase] = useState<any>(null);
  const [supabaseUrl, setSupabaseUrl] = useState("");
  const [user, setUser] = useState<User | null>(null);
  const [discordSession, setDiscordSession] = useState<DiscordSession | null>(null);

  useEffect(() => {
    const stored = localStorage.getItem("atlas-theme");
    const preferred = stored === "dark" || stored === "light" ? stored : "light";
    document.documentElement.dataset.atlasTheme = preferred;
    try {
      const exitNotice = sessionStorage.getItem("atlas-exit-notice");
      if (exitNotice) { sessionStorage.removeItem("atlas-exit-notice"); setNotice({ kind: "success", text: exitNotice }); }
    } catch { /* Storage is optional. */ }
  }, []);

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
      const nextPath = /^\/(?![\/\\])[^\\\s]*$/.test(requestedNext) ? requestedNext : "/";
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
          history.replaceState(null, "", `${url.pathname}${url.hash.startsWith("#") && !hashParams.has("error") ? url.hash : ""}`);
          if (live) setNotice({ kind: "error", text: authMessage(callbackError, callbackUrl) });
        }
        const client = createClient(config.url, config.anonKey, { auth: { flowType: "pkce", persistSession: true, autoRefreshToken: true, detectSessionInUrl: false } });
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

  useEffect(() => { document.documentElement.lang = "ar"; document.documentElement.dir = "rtl"; document.title = "ATLAS — عالم أكثر تنظيمًا"; }, []);

  const login = async (returnTo = "/") => {
    if (!supabase) {
      setNotice({ kind: "error", text: "إعداد تسجيل الدخول غير متاح في هذا النشر. تحقق من SUPABASE_URL وSUPABASE_ANON_KEY في Vercel، ثم أعد النشر." });
      return;
    }
    const callbackUrl = `${supabaseUrl.replace(/\/$/, "")}/auth/v1/callback`;
    try {
      const target = returnTo.startsWith("/") && !returnTo.startsWith("//") ? returnTo : "/";
      const { error } = await supabase.auth.signInWithOAuth({ provider: "discord", options: { scopes: "identify guilds", queryParams: { prompt: "none" }, redirectTo: `${location.origin}/?next=${encodeURIComponent(target)}` } });
      if (error) setNotice({ kind: "error", text: authMessage(error, callbackUrl) });
    } catch (error) {
      setNotice({ kind: "error", text: authMessage(error, callbackUrl) });
    }
  };

  const dashboard = user
    ? <Link className="hm-button" href="/dashboard"><LayoutDashboard size={18} /> لوحة التحكم</Link>
    : <button type="button" className="hm-button" onClick={() => void login("/dashboard")}><MessageCircle size={18} /> تسجيل الدخول</button>;
  return <div className="hm" dir="rtl">
    <header className="hm-header">
      <Link href="/" className="hm-brand" aria-label="ATLAS — الصفحة الرئيسية"><img src="/media/atlas/atlas-orbit-hd.webp" alt="" /><span>ATLAS</span></Link>
      <nav aria-label="روابط الموقع"><Link href="/features">المزايا</Link><Link href="/subscriptions">الاشتراكات</Link></nav>
    </header>
    {notice && <div className={`hm-notice hm-notice--${notice.kind}`} role="status"><span>{notice.text}</span><button type="button" aria-label="إغلاق" onClick={() => setNotice(null)}>×</button></div>}
    <main>
      <section className="hm-hero">
        <img src="/media/atlas/atlas-orbit-hd.webp" alt="" width={132} height={132} />
        <h1>أدِر مجتمعك على Discord بسهولة</h1>
        <p>إشراف وحماية وتذاكر وترحيب ومستويات، من لوحة تحكم عربية واحدة.</p>
        <div className="hm-actions">
          <a className="hm-button hm-button--main" href={botInvite} target="_blank" rel="noreferrer"><Bot size={18} /> أضف البوت</a>
          {dashboard}
        </div>
      </section>
      <section className="hm-grid" id="features">
        <article><ShieldCheck size={24} /><h2>حماية وإشراف</h2><p>منع الروابط والسبام وأدوات حماية السيرفر.</p></article>
        <article><MessageCircle size={24} /><h2>تذاكر وترحيب</h2><p>لوحات دعم ورسائل دخول ومغادرة.</p></article>
        <article><Command size={24} /><h2>تحكم كامل</h2><p>فعّل الأوامر وخصّص شكل البوت في سيرفرك.</p></article>
      </section>
      <section className="hm-video" aria-labelledby="hm-video-title">
        <h2 id="hm-video-title">لمحة عن ATLAS</h2>
        <video controls playsInline preload="none" poster="/media/atlas/atlas-ad-poster.jpg" aria-label="فيديو تعريفي عن ATLAS"><source src="/media/atlas/atlas-ad.mp4" type="video/mp4" />متصفحك لا يدعم تشغيل الفيديو.</video>
      </section>
      <AtlasPublicPlanTeaser />
    </main>
    <footer className="hm-footer"><span>ATLAS Bot</span><Link href="/features">المزايا</Link><Link href="/subscriptions">الاشتراكات</Link><a href={botInvite} target="_blank" rel="noreferrer">إضافة البوت</a></footer>
  </div>;
}
