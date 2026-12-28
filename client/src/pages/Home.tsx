import { clearDiscordToken, clearRelinkGuard, withDiscordToken } from "@/lib/discordToken";
import { useEffect, useState } from "react";
import { createClient, type User } from "@supabase/supabase-js";
import { atlasAccountRequest, type DiscordSession } from "@/lib/atlasAuth";
import AtlasHomeLanding from "@/components/AtlasHomeLanding";
import "@/styles/atlas.css";
import "@/styles/showcase.css";
import "@/styles/home-glass.css";
import "@/styles/lux.css";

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
    const previousTheme = document.documentElement.dataset.atlasTheme;
    try {
      const stored = localStorage.getItem("atlas-theme");
      document.documentElement.dataset.atlasTheme = stored === "dark" || stored === "light" ? stored : "light";
    } catch { /* Theme storage is optional. */ }
    try {
      const exitNotice = sessionStorage.getItem("atlas-exit-notice");
      if (exitNotice) { sessionStorage.removeItem("atlas-exit-notice"); setNotice({ kind: "success", text: exitNotice }); }
    } catch { /* Storage is optional. */ }
    return () => {
      if (previousTheme) document.documentElement.dataset.atlasTheme = previousTheme;
      else delete document.documentElement.dataset.atlasTheme;
    };
  }, []);

  useEffect(() => {
    const previousTitle = document.title;
    const previousLang = document.documentElement.lang;
    const previousDir = document.documentElement.dir;
    document.title = "ATLAS BOT — مجتمعٌ أكثر تنظيمًا";
    document.documentElement.lang = "ar";
    document.documentElement.dir = "rtl";
    return () => {
      document.title = previousTitle;
      document.documentElement.lang = previousLang;
      document.documentElement.dir = previousDir;
    };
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
      const nextPath = /^\/(?![\\/\\\\])[^\\\\\s]*$/.test(requestedNext) ? requestedNext : "/";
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

  const logout = async () => {
    if (!supabase) return;
    try {
      const { error } = await supabase.auth.signOut();
      if (error) setNotice({ kind: "error", text: "تعذر إنهاء الجلسة الآن. أعد المحاولة بعد لحظات." });
      else { setUser(null); setDiscordSession(null); setNotice({ kind: "success", text: "تم تسجيل الخروج من ATLAS بأمان." }); }
    } catch {
      setNotice({ kind: "error", text: "تعذر الاتصال بخدمة تسجيل الخروج. تحقق من اتصالك وحاول مجدداً." });
    }
  };

  return <AtlasHomeLanding user={user} onLogin={login} onLogout={logout} notice={notice} onDismissNotice={() => setNotice(null)} />;
}
