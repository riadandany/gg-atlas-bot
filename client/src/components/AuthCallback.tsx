import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { getAtlasAuthClient } from "@/lib/atlasAuth";
import { withDiscordToken } from "@/lib/discordToken";

/** True when Discord sent the user back with a code and a page to return to. */
export function isAuthReturn() {
  const query = new URLSearchParams(window.location.search);
  return query.has("code") && /^\/(?![/\\])[^\\\s]+$/.test(query.get("next") || "");
}

/** Finishes sign-in without drawing the home page, then opens the requested page. */
export default function AuthCallback() {
  const [, navigate] = useLocation();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    const code = query.get("code")!;
    const next = query.get("next")!;
    // The code works once; StrictMode runs effects twice in development.
    exchange ??= getAtlasAuthClient().then(async (client) => {
      const { data, error } = await client.auth.exchangeCodeForSession(code);
      if (error) throw error;
      withDiscordToken(data.session);
    });
    exchange.then(() => navigate(next, { replace: true })).catch(() => setFailed(true)).finally(() => { exchange = null; });
  }, [navigate]);
  return <main dir="rtl" aria-live="polite" style={{ minHeight: "100dvh", display: "grid", placeItems: "center", fontFamily: "Cairo, sans-serif" }}>
    {failed ? <p>تعذر إكمال تسجيل الدخول. <a href="/">العودة للرئيسية</a></p> : <p>جارٍ تسجيل الدخول…</p>}
  </main>;
}

let exchange: Promise<void> | null = null;
