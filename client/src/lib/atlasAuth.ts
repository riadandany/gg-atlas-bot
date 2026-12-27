import { createClient, type Session, type SupabaseClient } from "@supabase/supabase-js";
import { claimSilentRelink, clearDiscordToken, discordPrompt, needDiscordConsent } from "./discordToken";

export type DiscordSession = Session & { provider_token?: string | null };
export type GuildSummary = {
  id: string;
  name: string;
  icon: string | null;
  owner: boolean;
  is_administrator: boolean;
  can_manage: boolean;
  atlas_bot_presence: "present" | "absent" | "unavailable" | "not_applicable";
  approximate_member_count?: number;
};

export function applySavedAtlasTheme() {
  if (typeof document === "undefined") return;
  try {
    const theme = localStorage.getItem("atlas-theme");
    document.documentElement.dataset.atlasTheme = theme === "light" ? "light" : "dark";
  } catch {
    document.documentElement.dataset.atlasTheme = "dark";
  }
}

export function atlasGuildInviteUrl(guildId: string) {
  const query = new URLSearchParams({
    client_id: "1584606026991403131",
    permissions: "8",
    integration_type: "0",
    scope: "bot",
    guild_id: guildId,
    disable_guild_select: "true",
  });
  return `https://discord.com/oauth2/authorize?${query.toString()}`;
}

export class AtlasApiError extends Error {
  constructor(message: string, readonly code: string, readonly status: number) {
    super(message);
    this.name = "AtlasApiError";
  }
}

let clientPromise: Promise<SupabaseClient> | null = null;

export async function getAtlasAuthClient() {
  if (!clientPromise) {
    clientPromise = (async () => {
      const response = await fetch("/api/atlas/public-config", { cache: "no-store" });
      if (!response.ok) throw new Error("تعذر تحميل إعدادات تسجيل الدخول. تحقق من SUPABASE_URL وSUPABASE_ANON_KEY في Vercel.");
      const config = await response.json();
      if (!config?.url || !config?.anonKey) throw new Error("إعدادات Supabase العامة غير مكتملة.");
      return createClient(config.url, config.anonKey, { auth: { flowType: "pkce", persistSession: true, autoRefreshToken: true, detectSessionInUrl: false } });
    })().catch((error) => {
      clientPromise = null;
      throw error;
    });
  }
  return clientPromise;
}

export async function beginDiscordLogin(returnTo: string, silent = false) {
  const client = await getAtlasAuthClient();
  const target = returnTo.startsWith("/") && !returnTo.startsWith("//") ? returnTo : "/dashboard";
  const { error } = await client.auth.signInWithOAuth({
    provider: "discord",
    options: {
      scopes: "identify guilds",
      // Already authorised members skip the Discord screen; after a failure we show it.
      queryParams: { prompt: silent ? "none" : discordPrompt() },
      redirectTo: `${location.origin}/?next=${encodeURIComponent(target)}`,
    },
  });
  if (error) throw error;
}

let relinking: Promise<boolean> | null = null;

/** Renews the Discord permission by itself. Resolves false when the user must act. */
export function relinkDiscordSilently(): Promise<boolean> {
  if (relinking) return relinking;
  if (typeof window === "undefined" || discordPrompt() === "consent") return Promise.resolve(false);
  // A second expiry inside the cooldown means silent renewal is not working.
  if (!claimSilentRelink()) { needDiscordConsent(true); return Promise.resolve(false); }
  clearDiscordToken();
  relinking = beginDiscordLogin(`${location.pathname}${location.search}${location.hash}`, true)
    .then(() => {
      // Returning with the Back button restores a frozen page: reload it.
      window.addEventListener("pageshow", (event) => { if (event.persisted) location.reload(); }, { once: true });
      return true;
    })
    .catch(() => { relinking = null; return false; });
  return relinking;
}

/** The page is leaving for Discord: keep the caller loading instead of flashing an error. */
const leavingPage = () => new Promise<never>(() => {});

export async function atlasAccountRequest<T>(path: string, session: DiscordSession): Promise<T> {
  if (!session.access_token) throw new AtlasApiError("انتهت جلسة دخول ATLAS؛ سجّل الدخول مجدداً.", "auth_required", 401);
  let response: Response;
  try { response = await fetch(path, { method: "GET", cache: "no-store", headers: { Authorization: `Bearer ${session.access_token}` } }); }
  catch { throw new AtlasApiError("تعذر الاتصال بخدمة ATLAS. تحقق من الإنترنت ثم أعد المحاولة.", "network_error", 0); }
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new AtlasApiError(typeof payload?.error === "string" ? payload.error : `تعذر تحميل بيانات الحساب (HTTP ${response.status}).`, typeof payload?.code === "string" ? payload.code : "request_failed", response.status);
  return payload as T;
}

export async function atlasAccountMutation<T>(path: string, body: unknown, session: DiscordSession): Promise<T> {
  if (!session.access_token) throw new AtlasApiError("انتهت جلسة دخول ATLAS؛ سجّل الدخول مجدداً.", "auth_required", 401);
  let response: Response;
  try { response = await fetch(path, { method: "POST", cache: "no-store", headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` }, body: JSON.stringify(body) }); }
  catch { throw new AtlasApiError("تعذر الاتصال بخدمة ATLAS. تحقق من الإنترنت ثم أعد المحاولة.", "network_error", 0); }
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new AtlasApiError(typeof payload?.error === "string" ? payload.error : `تعذر إكمال العملية (HTTP ${response.status}).`, typeof payload?.code === "string" ? payload.code : "request_failed", response.status);
  return payload as T;
}

export async function atlasDashboardRequest<T>(path: string, session: DiscordSession): Promise<T> {
  if (!session.access_token) throw new AtlasApiError("انتهت جلسة ATLAS. سجّل الدخول مجدداً.", "auth_required", 401);
  if (!session.provider_token && await relinkDiscordSilently()) return leavingPage();
  if (!session.provider_token) throw new AtlasApiError("انتهى أو لم يُحفظ تصريح Discord لهذه الجلسة. اضغط «إعادة ربط Discord» لمنح ATLAS تصريح قراءة السيرفرات مجدداً؛ ستبقى جلسة دخول الموقع محفوظة.", "discord_reauth_required", 401);
  let response: Response;
  try {
    response = await fetch(path, {
      method: "GET",
      cache: "no-store",
      headers: {
        Authorization: `Bearer ${session.access_token}`,
        "x-discord-provider-token": session.provider_token,
      },
    });
  } catch {
    throw new AtlasApiError("تعذر الاتصال بخدمة ATLAS. تحقق من الإنترنت ثم أعد المحاولة.", "network_error", 0);
  }
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const code = typeof payload?.code === "string" ? payload.code : "request_failed";
    if (code === "discord_reauth_required" && await relinkDiscordSilently()) return leavingPage();
    const upstreamStatus = Number(payload?.upstream_status || 0);
    const message = code === "discord_rate_limited"
      ? `قيّد Discord تحديث قائمة السيرفرات مؤقتاً${upstreamStatus ? ` (HTTP ${upstreamStatus})` : ""}. احتفظنا بآخر قائمة ناجحة؛ انتظر قليلاً ثم أعد المحاولة.`
      : code === "discord_unavailable" && upstreamStatus >= 500
        ? `خدمة السيرفرات في Discord لا تستجيب حالياً (HTTP ${upstreamStatus}). احتفظنا بآخر قائمة ناجحة؛ أعد المحاولة بعد قليل.`
      : code === "discord_reauth_required"
      ? "ما زالت جلسة دخول ATLAS محفوظة، لكن تصريح Discord انتهت صلاحيته. اضغط «إعادة ربط الحساب» لتجديد الوصول إلى قائمة السيرفرات؛ لن نسجّل خروجك من الموقع."
      : code === "guild_manage_required" || code === "guild_owner_required"
        ? "تتطلب إدارة السيرفر الملكية أو صلاحية Discord Administrator الفعلية؛ اسم الرتبة لا يؤثر في التحقق."
      : code === "guild_not_found"
          ? "لم يعد هذا السيرفر ضمن قائمة حسابك. حدّث القائمة وحاول مجدداً."
          : code === "bot_not_in_guild"
            ? "بوت ATLAS غير موجود في هذا السيرفر؛ أضفه أولاً قبل فتح لوحة التحكم."
            : code === "bot_presence_unconfigured"
              ? "التحقق من وجود البوت غير مهيأ على الخادم؛ لا يمكن فتح لوحة السيرفر حتى يضيف المالك DISCORD_BOT_TOKEN إلى Vercel ويعيد النشر."
              : code === "bot_presence_rate_limited"
                ? "قيّد Discord طلبات التحقق مؤقتاً. انتظر قليلاً ثم أعد المحاولة؛ لن تُفتح اللوحة قبل نجاح التحقق."
                : code === "bot_presence_unavailable"
                  ? "تعذر التحقق من وجود ATLAS في السيرفر. أُغلق الوصول احتياطياً؛ تحقق من إعدادات البوت وحاول لاحقاً."
          : typeof payload?.error === "string"
            ? payload.error
            : `تعذر تحميل البيانات (HTTP ${response.status}).`;
    throw new AtlasApiError(message, code, response.status);
  }
  return payload as T;
}

export async function atlasDashboardMutation<T>(path: string, body: unknown, session: DiscordSession): Promise<T> {
  if (!session.access_token) throw new AtlasApiError("انتهت جلسة ATLAS. سجّل الدخول مجدداً.", "auth_required", 401);
  if (!session.provider_token) throw new AtlasApiError("انتهى أو لم يُحفظ تصريح Discord لهذه الجلسة. أعد ربط Discord لمتابعة العملية.", "discord_reauth_required", 401);
  let response: Response;
  try {
    response = await fetch(path, {
      method: "POST",
      cache: "no-store",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${session.access_token}`,
        "x-discord-provider-token": session.provider_token,
      },
      body: JSON.stringify(body),
    });
  } catch {
    throw new AtlasApiError("تعذر الاتصال بخدمة ATLAS. تحقق من الإنترنت ثم أعد المحاولة.", "network_error", 0);
  }
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const code = typeof payload?.code === "string" ? payload.code : "request_failed";
    const message = code === "discord_reauth_required"
      ? "ما زالت جلسة دخول ATLAS محفوظة، لكن تصريح Discord انتهت صلاحيته. أعد ربط Discord لمتابعة هذه العملية؛ لن نسجّل خروجك من الموقع."
      : code === "guild_manage_required" || code === "guild_owner_required"
        ? "يتطلب الاسترداد ملكية السيرفر أو صلاحية Discord Administrator الفعلية."
        : code === "invalid_code"
          ? "هذا الرمز غير صحيح. راجع أحرفه وحاول مجدداً."
          : code === "code_unavailable"
            ? "انتهت صلاحية هذا الرمز أو لم يبدأ وقت استخدامه بعد."
      : code === "already_redeemed"
              ? "تم استخدام الرمز من قبل أو استُنفد الحد الأقصى للاستخدامات."
              : code === "bot_not_in_guild"
                ? "لا يمكن استرداد الرمز لهذا السيرفر لأن بوت ATLAS غير موجود فيه."
                : code === "bot_presence_unconfigured"
                  ? "التحقق من وجود البوت غير مهيأ؛ أُغلق استرداد الرمز احتياطياً حتى يضبط مالك الموقع DISCORD_BOT_TOKEN في Vercel."
              : typeof payload?.error === "string"
                ? payload.error
                : `تعذر إكمال العملية (HTTP ${response.status}).`;
    throw new AtlasApiError(message, code, response.status);
  }
  return payload as T;
}

export function discordAvatarUrl(user: DiscordSession["user"]) {
  const metadata = user.user_metadata || {};
  return String(metadata.avatar_url || metadata.picture || "");
}

export function discordDisplayName(user: DiscordSession["user"]) {
  const metadata = user.user_metadata || {};
  return String(metadata.full_name || metadata.name || user.email?.split("@")[0] || "عضو Discord");
}
