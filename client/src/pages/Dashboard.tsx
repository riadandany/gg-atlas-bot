import { useEffect, useRef, useState, type ReactNode, type FormEvent } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ArrowRight, Bell, Bot, Check, ChevronLeft, CircleAlert, Crown, ExternalLink, KeyRound, LoaderCircle, LogOut, MessageCircle, RefreshCw, Shield, Users, X } from "lucide-react";
import { Link, Redirect, useParams } from "wouter";
import { applySavedAtlasTheme, AtlasApiError, atlasAccountMutation, atlasAccountRequest, atlasDashboardMutation, atlasDashboardRequest, atlasGuildInviteUrl, beginDiscordLogin, discordAvatarUrl, discordDisplayName, getAtlasAuthClient, type DiscordSession, type GuildSummary } from "@/lib/atlasAuth";
import { clearDiscordToken, clearRelinkGuard, withDiscordToken } from "@/lib/discordToken";
import { readAtlasGuildCache, writeAtlasGuildCache } from "@/lib/atlasGuildCache";
import "@/styles/dashboard.css";
import "@/styles/dashboard-atlas-glass.css";
import "@/styles/atlasNavigation.css";
import "@/styles/atlasPalette.css";
import ControlPanel from "@/components/dash/ControlPanel";
import { RequestPlanLink } from "@/components/PlanAccess";
import DashboardWelcome from "@/components/DashboardWelcome";

type AuthState = {
  client: SupabaseClient | null;
  session: DiscordSession | null;
  loading: boolean;
  error: string;
};

type EntitlementPlan={plan_key:string;name:string;page_entitlements:string[];feature_entitlements:string[]};type PosterSubscription={active:boolean;plan:EntitlementPlan|null;active_post_count:number;posts?:Array<{id?:string;title?:string;url?:string;created_at?:string}>};
type RedemptionResult = { type?: "credits" | "product" | "subscription"; plan_key?: string | null; starts_at?: string | null; ends_at?: string | null; credits_balance?: number | null; product_id?: string | null };
type AccountSubscription = EntitlementPlan & { status: string; starts_at: string | null; ends_at: string | null };

function clearRedeemQuery() {
  const url = new URL(window.location.href);
  url.searchParams.delete("redeem");
  window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
}

// Shared across pages so navigating never flashes the "checking session" screen again.
let sessionCache: { client: SupabaseClient; session: DiscordSession | null } | null = null;
/** Supabase re-emits the same session on every tab focus: keep the old object so nothing reloads. */
const keepSame = (prev: DiscordSession | null, next: DiscordSession | null) =>
  prev && next && prev.user.id === next.user.id && prev.access_token === next.access_token && prev.provider_token === next.provider_token ? prev : next;

export function useAtlasSession(): AuthState {
  const [client, setClient] = useState<SupabaseClient | null>(sessionCache?.client ?? null);
  const [session, setSession] = useState<DiscordSession | null>(sessionCache?.session ?? null);
  const [loading, setLoading] = useState(!sessionCache);
  const [error, setError] = useState("");

  useEffect(() => { applySavedAtlasTheme(); }, []);

  useEffect(() => {
    let alive = true;
    let unsubscribe: (() => void) | undefined;
    void (async () => {
      try {
        const authClient = await getAtlasAuthClient();
        const { data, error: sessionError } = await authClient.auth.getSession();
        if (sessionError) throw sessionError;
        if (!alive) return;
        setClient(authClient);
        const first = withDiscordToken(data.session as DiscordSession | null);
        sessionCache = { client: authClient, session: keepSame(sessionCache?.session ?? null, first) };
        setSession(sessionCache.session);
        const { data: listener } = authClient.auth.onAuthStateChange((event, nextSession) => {
          if (event === "SIGNED_OUT") { clearDiscordToken(); clearRelinkGuard(); }
          const next = keepSame(sessionCache?.session ?? null, withDiscordToken(nextSession as DiscordSession | null));
          sessionCache = { client: authClient, session: next };
          if (alive) setSession(next);
        });
        unsubscribe = () => listener.subscription.unsubscribe();
      } catch (cause) {
        if (alive) setError(cause instanceof Error ? cause.message : "تعذر التحقق من جلسة ATLAS.");
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; unsubscribe?.(); };
  }, []);

  return { client, session, loading, error };
}

function DashboardFrame({ session, client, active, onOpenRedeem, panel = false, children }: { session: DiscordSession; client: SupabaseClient | null; active: "servers" | "redeem"; onOpenRedeem: () => void; panel?: boolean; children: ReactNode }) {
  const [accountOpen, setAccountOpen] = useState(false);
  const [noticeOpen, setNoticeOpen] = useState(false);
  const accountRef = useRef<HTMLDivElement>(null);
  const noticeRef = useRef<HTMLDivElement>(null);
  const [notices, setNotices] = useState<Array<{id:string;title:string;body_html:string;created_at:string;read_at:string|null}>>([]);
  useEffect(() => { let alive=true; void atlasDashboardRequest<typeof notices>("/api/atlas/dashboard/notifications",session).then((items)=>{if(alive)setNotices(items)}).catch(()=>{}); return()=>{alive=false}; },[session.access_token,session.provider_token]);
  useEffect(() => {
    if (!accountOpen && !noticeOpen) return;
    const closeOutside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!accountRef.current?.contains(target)) setAccountOpen(false);
      if (!noticeRef.current?.contains(target)) setNoticeOpen(false);
    };
    const closeEscape = (event: KeyboardEvent) => { if (event.key === "Escape") { setAccountOpen(false); setNoticeOpen(false); } };
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("keydown", closeEscape);
    return () => { document.removeEventListener("pointerdown", closeOutside); document.removeEventListener("keydown", closeEscape); };
  }, [accountOpen, noticeOpen]);
  const markNoticeRead=async(id:string)=>{try{await atlasDashboardMutation(`/api/atlas/dashboard/notifications/${encodeURIComponent(id)}/read`,{},session);setNotices(items=>items.map(item=>item.id===id?{...item,read_at:new Date().toISOString()}:item))}catch{}}

  const user = session.user;
  const avatar = discordAvatarUrl(user);
  const name = discordDisplayName(user);
  const logout = async () => {
    const { error } = await client?.auth.signOut() || { error: null };
    if (error) { location.assign("/?logout=failed"); return; }
    try { sessionStorage.setItem("atlas-exit-notice", "تم تسجيل الخروج من حسابك بأمان."); } catch { /* Storage is optional. */ }
    location.assign("/");
  };
  const requestLogout = () => {
    const request = new CustomEvent<() => void>("atlas:before-exit", { detail: () => { void logout(); }, cancelable: true });
    if (window.dispatchEvent(request)) void logout();
  };
  return <main className={panel ? "atlas-dashboard is-panel" : "atlas-dashboard"} dir="rtl">
    <header className="dashboard-topbar">
      <Link href="/" className="dashboard-brand"><img src="/media/atlas/atlas-orbit-hd.webp" alt=""/><span>ATLAS</span><small>CONTROL</small></Link>
      <div className="dashboard-notification-area" ref={noticeRef}><button className="dashboard-notification-trigger" aria-label={`الإشعارات${notices.filter(item=>!item.read_at).length?`, ${notices.filter(item=>!item.read_at).length} غير مقروء`:""}`} aria-expanded={noticeOpen} onClick={()=>{setNoticeOpen(!noticeOpen);setAccountOpen(false)}}><Bell size={18}/>{notices.some(item=>!item.read_at)&&<i/>}</button>{noticeOpen&&<section className="dashboard-notification-popover" aria-label="إشعارات ATLAS"><h2>إشعاراتك</h2>{notices.length?notices.map(item=><article key={item.id} className={item.read_at?"":"unread"} onClick={()=>{if(!item.read_at)void markNoticeRead(item.id)}}><b>{item.title}</b><small>{new Date(item.created_at).toLocaleString("ar")}</small><div dangerouslySetInnerHTML={{__html:item.body_html}}/></article>):<p>لا توجد إشعارات حالياً.</p>}</section>}</div>
      <div className="dashboard-account" ref={accountRef}>
        <button className="dashboard-account-trigger" aria-haspopup="menu" aria-expanded={accountOpen} onClick={() => {setAccountOpen(!accountOpen);setNoticeOpen(false)}}>
          <span className="dashboard-avatar">{avatar ? <img src={avatar} alt=""/> : name.slice(0, 1)}</span><span>{name}</span><ChevronLeft size={15}/>
        </button>
        {accountOpen && <div className="dashboard-account-menu" role="menu"><strong>{name}</strong><small>{user.email || "حساب Discord متصل"}</small><button role="menuitem" onClick={requestLogout}><LogOut size={15}/> تسجيل الخروج من ATLAS</button></div>}
      </div>
    </header>
    <section className="dashboard-content">{children}</section>
    <footer className="dashboard-footer"><Shield size={14}/> يتم التحقق من عضوية السيرفر وملكيته من Discord عند كل طلب.</footer>
  </main>;
}

function AuthRequired({ loading, error, onLogin }: { loading: boolean; error: string; onLogin: () => void }) {
  if (loading) return <main className="dashboard-state"><LoaderCircle className="spin" size={28}/><p>جارٍ التحقق من جلسة Discord…</p></main>;
  return <main className="dashboard-state"><span className="dashboard-state-icon"><MessageCircle size={25}/></span><h1>سجّل الدخول إلى ATLAS</h1><p>{error || "اربط حساب Discord لعرض السيرفرات التي تنتمي إليها."}</p><button className="dashboard-button" onClick={onLogin}><MessageCircle size={17}/> تسجيل الدخول عبر Discord</button><a href="/">العودة إلى الصفحة الرئيسية</a></main>;
}

function ReconnectNotice({ onReconnect, error }: { onReconnect: () => void; error: string }) {
  return <div className="dashboard-alert" role="alert"><CircleAlert size={19}/><div><b>يلزم إعادة ربط Discord</b><p>{error || "انتهت صلاحية تفويض Discord. أعد الربط لقراءة قائمة السيرفرات."}</p><button onClick={onReconnect}><RefreshCw size={15}/> إعادة ربط الحساب</button></div></div>;
}

function GuildCard({ guild }: { guild: GuildSummary }) {
  const imageFormat = (hash: string) => hash.startsWith("a_") ? "gif" : "png";
  const icon = guild.icon ? `https://cdn.discordapp.com/icons/${guild.id}/${guild.icon}.${imageFormat(guild.icon)}?size=128` : "";
  const banner = guild.banner ? `https://cdn.discordapp.com/banners/${guild.id}/${guild.banner}.${imageFormat(guild.banner)}?size=900` : "";
  const roleLabel = guild.owner ? "مالك" : guild.is_administrator ? "إداري · Administrator" : "عضو";
  const presence = guild.atlas_bot_presence || "unavailable";
  const canOpen = guild.can_manage && presence === "present";
  const content = <>
    <span className="guild-card-banner" aria-hidden="true" style={{ backgroundImage: banner ? `linear-gradient(180deg,rgba(4,14,27,.06),rgba(4,14,27,.68)),url("${banner}")` : undefined }}/>
    <span className={guild.can_manage ? "guild-tag guild-tag-owner" : "guild-tag"}>{guild.owner ? <><Crown size={13}/> {roleLabel}</> : guild.is_administrator ? <><Shield size={13}/> {roleLabel}</> : roleLabel}</span>
    <span className="guild-avatar">{icon ? <img src={icon} alt="" loading="lazy"/> : <Bot size={25}/>}</span>
    <span className="guild-card-copy"><b>{guild.name}</b><small>{typeof guild.approximate_member_count === "number" ? <><Users size={13}/> {guild.approximate_member_count.toLocaleString("en-US")} عضو</> : "سيرفر Discord"}</small>{guild.can_manage && <small className={`guild-bot-presence guild-bot-presence-${presence}`}>{presence === "present" ? "ATLAS موجود · لوحة السيرفر متاحة" : presence === "absent" ? "ATLAS غير موجود في هذا السيرفر" : "تعذّر التحقق · لوحة السيرفر مقفلة"}</small>}</span>
    <span className="guild-card-footer">{canOpen ? <>إدارة <ChevronLeft size={16}/></> : guild.can_manage && presence === "absent" ? "أضف ATLAS للمتابعة" : guild.can_manage ? "التحقق غير متاح" : "عرض فقط"}</span>
  </>;
  if (canOpen) return <Link className="guild-card guild-card-owner" href={`/dashboard/servers/${encodeURIComponent(guild.id)}`} aria-label={`فتح لوحة ${guild.name}`}>{content}</Link>;
  if (guild.can_manage && presence === "absent") return <article className="guild-card guild-card-missing" aria-label={`${guild.name}، البوت غير موجود واللوحة مقفلة`}>{content}<a className="guild-invite" href={atlasGuildInviteUrl(guild.id)} target="_blank" rel="noopener noreferrer"><Bot size={15}/> إضافة ATLAS إلى هذا السيرفر <ExternalLink size={14}/></a></article>;
  return guild.can_manage
    ? <article className="guild-card guild-card-readonly" aria-label={`${guild.name}، تعذر التحقق من البوت، اللوحة مقفلة`}>{content}</article>
    : <article className="guild-card guild-card-readonly" aria-label={`${guild.name}، للعرض فقط`}>{content}</article>;
}

export function Dashboard() {
  const auth = useAtlasSession();
  const [guilds, setGuilds] = useState<GuildSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reconnectRequired, setReconnectRequired] = useState(false);
  const [filter, setFilter] = useState("all");
  const [reloadKey, setReloadKey] = useState(0);
  const [poster,setPoster]=useState<PosterSubscription|null>(null);const [posterError,setPosterError]=useState("");const [accountPlan,setAccountPlan]=useState<AccountSubscription|null>(null);const [planError,setPlanError]=useState("");const [banReason,setBanReason]=useState<string|null>(null);const [dashboardRedeemOpen,setDashboardRedeemOpen]=useState(false);
  const [guildsOwner, setGuildsOwner] = useState("");
  const [usingCachedList, setUsingCachedList] = useState(false);
  const [lastGuildSyncAt, setLastGuildSyncAt] = useState<number | null>(null);
  const latestGuildRequest = useRef(0);

  useEffect(() => { if (new URLSearchParams(window.location.search).get("redeem") === "1") setDashboardRedeemOpen(true); }, []);

  useEffect(() => {
    let lastAutomaticRefresh = Date.now();
    const refreshWhenAvailable = () => {
      if (document.visibilityState !== "visible") return;
      const now = Date.now();
      if (now - lastAutomaticRefresh < 30000) return;
      lastAutomaticRefresh = now;
      setReloadKey((value) => value + 1);
    };
    window.addEventListener("online", refreshWhenAvailable);
    return () => { window.removeEventListener("online", refreshWhenAvailable); window.removeEventListener("focus", refreshWhenAvailable); document.removeEventListener("visibilitychange", refreshWhenAvailable); };
  }, []);

  useEffect(() => {
    if (!auth.session) { setLoading(false); setGuilds([]); setGuildsOwner(""); setUsingCachedList(false); setLastGuildSyncAt(null); return; }
    let alive = true;
    const userId = auth.session.user.id;
    const requestId = ++latestGuildRequest.current;
    const cached = readAtlasGuildCache(userId);
    setGuildsOwner(userId);
    if (cached) {
      setGuilds(cached.guilds);
      setUsingCachedList(true);
      setLastGuildSyncAt(cached.savedAt);
    } else {
      setGuilds([]);
      setUsingCachedList(false);
      setLastGuildSyncAt(null);
    }
    const fresh = Boolean(cached && reloadKey === 0 && Date.now() - cached.savedAt < 5 * 60_000);
    if (fresh) setUsingCachedList(false);
    setLoading(!fresh);
    setError("");
    setReconnectRequired(false);
    setPosterError("");
    setPoster(null);
    void atlasAccountRequest("/api/atlas/dashboard/profile",auth.session).catch((cause:any)=>{if(alive&&(cause?.code==="account_banned"||/حظر|إيقاف هذا الحساب/.test(String(cause?.message||""))))setBanReason(String(cause?.message||"تم إيقاف هذا الحساب عن استخدام ATLAS."))});
    void atlasDashboardRequest<PosterSubscription>("/api/atlas/dashboard/poster",auth.session).then(x=>{if(alive)setPoster(x)}).catch(e=>{if(alive)setPosterError(e instanceof Error?e.message:"تعذر تحميل حالة Poster")});
    void atlasAccountRequest<AccountSubscription>("/api/atlas/dashboard/subscription",auth.session).then(x=>{if(alive)setAccountPlan(x)}).catch(e=>{if(alive)setPlanError(e instanceof Error?e.message:"تعذر تحميل خطة الحساب")});
    if (!fresh) void atlasDashboardRequest<GuildSummary[]>("/api/atlas/dashboard/guilds", auth.session)
      .then((result) => {
        if (!alive || requestId !== latestGuildRequest.current) return;
        setGuildsOwner(userId);
        setGuilds(result);
        setUsingCachedList(false);
        const syncedAt = Date.now();
        setLastGuildSyncAt(syncedAt);
        writeAtlasGuildCache(userId, result);
      })
      .catch((cause) => { if (alive && requestId === latestGuildRequest.current && !(cached && /429|rate_limit/.test(`${(cause as { code?: string })?.code} ${(cause as Error)?.message}`))) { setError(cause instanceof Error ? cause.message : "تعذر تحميل سيرفراتك."); setReconnectRequired((cause as { code?: string })?.code === "discord_reauth_required"); } })
      .finally(() => { if (alive && requestId === latestGuildRequest.current) setLoading(false); });
    return () => { alive = false; };
  }, [auth.session?.user.id, Boolean(auth.session?.provider_token), reloadKey]);

  const login = () => { void beginDiscordLogin("/dashboard").catch((cause) => setError(cause instanceof Error ? cause.message : "تعذر بدء تسجيل الدخول.")); };
  if (auth.loading || !auth.session) return <AuthRequired loading={auth.loading} error={auth.error} onLogin={login}/>;
  const reconnect = Boolean(error && (reconnectRequired || /إعادة ربط|انتهت صلاحية (?:تفويض|ربط) Discord/i.test(error)));
  const accountGuilds = guildsOwner === auth.session.user.id ? guilds : [];
  const visible = accountGuilds.filter((guild) => filter === "all" || (filter === "manage" ? guild.can_manage : !guild.can_manage));
  // Keep Discord's returned order, as in the reference, instead of inventing an alphabetical sort.
  const sorted = visible;

  if (banReason !== null) return <main className="dashboard-state" dir="rtl"><span className="dashboard-state-icon"><Shield size={25}/></span><h1>حسابك محظور</h1><p>{banReason}</p><button className="dashboard-button" onClick={()=>void auth.client?.auth.signOut().then(()=>location.assign("/"))}><LogOut size={17}/> تسجيل الخروج</button></main>;
  return <DashboardFrame session={auth.session} client={auth.client} active="servers" onOpenRedeem={() => setDashboardRedeemOpen(true)}>
    <DashboardWelcome name={discordDisplayName(auth.session.user)} guilds={accountGuilds} plan={accountPlan?.name} loading={loading} onRefresh={() => { setError(""); setReloadKey((value) => value + 1); }}/>
    {reconnect && <ReconnectNotice error={error} onReconnect={login}/>}
    {error && !reconnect && <div className="dashboard-alert" role="alert"><CircleAlert size={19}/><div><b>{accountGuilds.length ? "تعذر تحديث قائمة Discord" : "تعذر تحميل سيرفرات Discord"}</b><p>{error}{accountGuilds.length && lastGuildSyncAt ? ` — بقيت آخر قائمة ناجحة ظاهرة (آخر تحديث ${new Date(lastGuildSyncAt).toLocaleString("ar")}).` : ""}</p><button onClick={() => { setError(""); setReloadKey((value) => value + 1); }}><RefreshCw size={15}/> إعادة المحاولة</button></div></div>}
    {usingCachedList && !error && lastGuildSyncAt && <div className="dashboard-alert dashboard-cache-note" role="status"><Shield size={18}/><div><b>قائمة محفوظة لهذا الحساب</b><p>نعرض آخر قائمة ناجحة من {new Date(lastGuildSyncAt).toLocaleString("ar")}. يتم التحقق مجدداً من Discord قبل فتح لوحة أي سيرفر.</p></div></div>}
    <section className="guild-overview">
      <div className="guild-overview-item"><span><Bot size={17}/></span><div><b>{accountGuilds.length}</b><small>كل السيرفرات</small></div></div>
      <div className="guild-overview-item"><span><Crown size={17}/></span><div><b>{accountGuilds.filter((guild) => guild.can_manage).length}</b><small>لديك صلاحية إدارتها</small></div></div>
      <div className="guild-overview-item"><span><Users size={17}/></span><div><b>{accountGuilds.filter((guild) => !guild.can_manage).length}</b><small>عضو للعرض فقط</small></div></div>
    </section>
    <div className="guild-list-heading"><div><h2>سيرفراتك</h2><p>لوحة السيرفر لا تُفتح إلا بعد تأكيد Discord وجود ATLAS، وبصلاحية المالك أو Administrator.</p></div><div className="guild-filters" role="group" aria-label="تصفية السيرفرات"><button className={filter === "all" ? "active" : ""} onClick={() => setFilter("all")}>الكل</button><button className={filter === "manage" ? "active" : ""} onClick={() => setFilter("manage")}>صلاحية إدارة</button><button className={filter === "member" ? "active" : ""} onClick={() => setFilter("member")}>عضو فقط</button></div></div>
    {loading && sorted.length === 0 ? <div className="dashboard-loading"><LoaderCircle className="spin" size={22}/> جارٍ جلب السيرفرات والتحقق من ATLAS…</div> : sorted.length ? <div className="guild-grid">{sorted.map((guild) => <GuildCard key={guild.id} guild={guild}/>)}</div> : error ? <div className="dashboard-empty" role="status"><Bot size={28}/><b>تعذّر تأكيد قائمة السيرفرات الآن</b><p>لم نتمكن من الوصول إلى Discord. لن نعتبر القائمة فارغة؛ أعد المحاولة بعد قليل.</p><button className="dashboard-button" onClick={() => { setError(""); setReloadKey((value) => value + 1); }}><RefreshCw size={15}/> إعادة المحاولة</button></div> : <div className="dashboard-empty"><Bot size={28}/><b>لم نعثر على سيرفرات ضمن هذا الاختيار</b><p>تأكد من أنك منضم إلى سيرفرات Discord أو جرّب مرشحاً آخر.</p><a href="https://discord.com/oauth2/authorize?client_id=1584606026991403131&permissions=8&integration_type=0&scope=bot" target="_blank" rel="noreferrer">إضافة ATLAS إلى سيرفر <ExternalLink size={14}/></a></div>}
    <section className="poster-status-card"><div><small>اشتراك الحساب · يطبّق على جميع سيرفراتك</small><h2>{accountPlan?.name || "Free"}</h2><p>{accountPlan?.status === "active" && accountPlan.ends_at ? `نشط حتى ${new Date(accountPlan.ends_at).toLocaleDateString("ar")}` : "الخطة المجانية الافتراضية لحسابك."}</p>{planError&&<p role="status">تعذر التحقق من الخطة الآن: {planError}</p>}<Link href="/subscriptions">عرض الخطط</Link> · <button className="dashboard-inline-action" type="button" onClick={() => setDashboardRedeemOpen(true)}>استرداد كود</button></div></section>
    <RedeemCodeDialog open={dashboardRedeemOpen} onClose={() => { setDashboardRedeemOpen(false); clearRedeemQuery(); }}/>
    <section className="poster-status-card"><div><small>Poster · حساب Discord</small><h2>{poster?.active?"Active":"لا يوجد منشور نشط"}</h2><p>هذا الاستحقاق user-scoped (مرتبط بحساب Discord)، وليس بخطة سيرفر.</p>{poster?.plan&&<p>الخطة: {poster.plan.name} · المنشورات النشطة: {poster.active_post_count}</p>}</div>{posterError&&<p role="status">حالة Poster غير متاحة: {posterError}{/(ترحيل|هجرة|migration|schema)/i.test(posterError) && " — قد يلزم مراجعة ترحيل قاعدة البيانات إذا كان إعداد Poster غير موجود."}</p>}{poster?.posts?.map((post,i)=><p key={post.id||i}>{post.title||"منشور Poster"} {post.url&&<a href={post.url} target="_blank" rel="noreferrer">فتح المنشور</a>}</p>)}</section>
  </DashboardFrame>;
}

export function GuildDashboard() {
  const auth = useAtlasSession();
  const params = useParams<{ guildId: string }>();
  const guildId = params.guildId || "";
  const [guild, setGuild] = useState<GuildSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [errorCode, setErrorCode] = useState("");
  const [guildRedeemOpen,setGuildRedeemOpen]=useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => { if (new URLSearchParams(window.location.search).get("redeem") === "1") setGuildRedeemOpen(true); }, []);

  useEffect(() => {
    let lastAutomaticRefresh = Date.now();
    const refreshWhenAvailable = () => {
      if (document.visibilityState !== "visible") return;
      const now = Date.now();
      if (now - lastAutomaticRefresh < 30000) return;
      lastAutomaticRefresh = now;
      setReloadKey((value) => value + 1);
    };
    window.addEventListener("online", refreshWhenAvailable);
    return () => { window.removeEventListener("online", refreshWhenAvailable); window.removeEventListener("focus", refreshWhenAvailable); document.removeEventListener("visibilitychange", refreshWhenAvailable); };
  }, []);

  useEffect(() => {
    if (!auth.session || !guildId) { setLoading(false); return; }
    let alive = true;
    setLoading(true);
    setError("");
    setErrorCode("");
    void atlasDashboardRequest<{guild:GuildSummary}>(`/api/atlas/dashboard/guilds/${encodeURIComponent(guildId)}/overview`, auth.session)
      .then((result) => { if (alive) setGuild(result.guild); })
      .catch((cause) => { if (alive) { setError(cause instanceof Error ? cause.message : "تعذر التحقق من ملكية السيرفر."); setErrorCode(typeof (cause as { code?: unknown })?.code === "string" ? String((cause as { code: string }).code) : ""); } })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [guildId, auth.session?.user.id, Boolean(auth.session?.provider_token), reloadKey]);

  const login = () => { void beginDiscordLogin(`/dashboard/servers/${encodeURIComponent(guildId)}`).catch((cause) => setError(cause instanceof Error ? cause.message : "تعذر بدء تسجيل الدخول.")); };
  const retry = () => { setError(""); setErrorCode(""); setReloadKey((value) => value + 1); };
  if (auth.loading || !auth.session) return <AuthRequired loading={auth.loading} error={auth.error} onLogin={login}/>;
  const loaded = guild?.id === guildId;
  // A background re-check must not unmount the page: that would drop picked images and unsaved text.
  const keepPage = loaded && /rate_limited|network_error|unavailable/.test(errorCode);
  if (loading && !loaded) return <DashboardFrame session={auth.session} client={auth.client} active="servers" onOpenRedeem={() => setGuildRedeemOpen(true)}><div className="dashboard-loading page-loading"><LoaderCircle className="spin" size={24}/> جارٍ التحقق من صلاحية الوصول…</div></DashboardFrame>;

  return <DashboardFrame session={auth.session} client={auth.client} active="servers" onOpenRedeem={() => setGuildRedeemOpen(true)} panel>
    {error && !keepPage && <Link className="dashboard-back" href="/dashboard"><ArrowRight size={16}/> الرجوع إلى سيرفراتي</Link>}
    {error && !keepPage ? <section className="guild-access-denied"><span><Shield size={25}/></span><small>{errorCode.includes("rate_limited") || errorCode === "network_error" ? "تعذّر التحقق مؤقتًا" : "وصول محدود"}</small><h1>{errorCode.includes("rate_limited") || errorCode === "network_error" ? "تعذّر التحقق من السيرفر الآن" : "لا يمكن فتح لوحة هذا السيرفر"}</h1><p>{error}</p>{errorCode === "discord_reauth_required" || error.includes("إعادة ربط") ? <button className="dashboard-button" onClick={login}><RefreshCw size={16}/> إعادة ربط Discord</button> : <button className="dashboard-button" onClick={retry}><RefreshCw size={16}/> إعادة المحاولة</button>}<a className="dashboard-button secondary" href="/dashboard">العودة إلى القائمة</a></section> : guild && <>
      <ControlPanel key={`${auth.session.user.id}:${guild.id}`} guildId={guild.id} name={guild.name} avatar={guild.icon ? `https://cdn.discordapp.com/icons/${guild.id}/${guild.icon}.png?size=128` : ""} members={guild.approximate_member_count} session={auth.session}/>
      <RedeemCodeDialog open={guildRedeemOpen} onClose={() => { setGuildRedeemOpen(false); clearRedeemQuery(); }}/>
    </>}
  </DashboardFrame>;
}

export function RedeemCodeDialog({ open, onClose, onRedeemed }: { open: boolean; onClose: () => void; onRedeemed?: () => void }) {
  const auth = useAtlasSession();
  const dialogRef = useRef<HTMLElement | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [loginBusy, setLoginBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<RedemptionResult | null>(null);

  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    document.body.style.overflow = "hidden";
    const focusables = () => Array.from(dialogRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),a[href],[tabindex]:not([tabindex="-1"])') || []).filter((element) => element.offsetParent !== null);
    requestAnimationFrame(() => (focusables()[0] || dialogRef.current)?.focus());
    const handleKeydown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) { onClose(); return; }
      if (event.key !== "Tab") return;
      const items = focusables();
      if (!items.length) { event.preventDefault(); dialogRef.current?.focus(); return; }
      const first = items[0]; const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", handleKeydown);
    return () => { document.body.style.overflow = previousOverflow; document.removeEventListener("keydown", handleKeydown); previousFocus?.focus(); };
  }, [open, busy, onClose]);

  const redeem = async (event: FormEvent) => {
    event.preventDefault();
    if (!auth.session || !code.trim()) return;
    setBusy(true); setError("");
    try {
      let redeemed: RedemptionResult;
      try {
        redeemed = { ...await atlasAccountMutation<RedemptionResult>("/api/atlas/dashboard/codes/redeem", { code: code.trim() }, auth.session), type: "subscription" };
      } catch (cause) {
        if (!(cause instanceof AtlasApiError) || cause.code !== "invalid_code") throw cause;
        redeemed = await atlasAccountMutation<RedemptionResult>("/api/atlas/store/redeem", { code: code.trim() }, auth.session);
      }
      setResult(redeemed); setCode("");
      onRedeemed?.();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "تعذر استرداد الرمز."); }
    finally { setBusy(false); }
  };

  const startLogin = async () => {
    setLoginBusy(true); setError("");
    try {
      const target = new URL(window.location.href);
      target.searchParams.set("redeem", "1");
      await beginDiscordLogin(`${target.pathname}${target.search}${target.hash}`);
    }
    catch (cause) { setError(cause instanceof Error ? cause.message : "تعذر بدء تسجيل الدخول عبر Discord."); setLoginBusy(false); }
  };
  if (!open) return null;

  const rewardType = result?.type || "subscription";
  const planName = result?.plan_key === "pro_max" ? "Ultra Max" : result?.plan_key === "pro" ? "Premium" : result?.plan_key || "اشتراكك";
  const successDescription = rewardType === "credits"
    ? `تمت إضافة الكريدت إلى محفظتك${result?.credits_balance != null ? `؛ رصيدك الآن ${Number(result.credits_balance).toLocaleString("ar")} كريدت` : ""}.`
    : rewardType === "product"
      ? "أُضيف المنتج إلى مخزون حسابك. افتح المتجر لعرضه وتجهيزه."
      : `تم تفعيل ${planName} على حسابك، وأصبحت مزاياه متاحة عبر جميع سيرفراتك.`;
  return <div className="atlas-redeem-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
    <section ref={dialogRef} tabIndex={-1} className={`atlas-redeem-dialog${result ? " is-success" : ""}`} role="dialog" aria-modal="true" aria-labelledby="atlas-redeem-title" aria-describedby="atlas-redeem-description" dir="rtl">
      <button className="atlas-redeem-close" type="button" aria-label="إغلاق نافذة الاسترداد" onClick={onClose} disabled={busy}><X size={19}/></button>
      {!result ? <>
        <span className="atlas-redeem-mark"><KeyRound size={23}/></span>
        <p className="atlas-redeem-eyebrow">مكافآت ATLAS</p>
        <h2 id="atlas-redeem-title">استرداد مكافأة</h2>
        <p className="atlas-redeem-description" id="atlas-redeem-description">أدخل رمز المكافأة لاسترداد اشتراك أو كريدت أو منتج على حسابك.</p>
        {auth.loading ? <div className="atlas-redeem-auth-state" role="status"><LoaderCircle className="public-spinner" size={20}/> جارٍ التحقق من جلسة الدخول…</div> : !auth.session ? <div className="atlas-redeem-auth-state"><p>سجّل الدخول بحساب Discord المرتبط بالاشتراك قبل استرداد الرمز.</p><button className="atlas-redeem-primary" type="button" onClick={() => void startLogin()} disabled={loginBusy}>{loginBusy ? <><LoaderCircle className="public-spinner" size={17}/> جارٍ فتح Discord…</> : "تسجيل الدخول والمتابعة"}</button></div> : <form className="atlas-redeem-form" onSubmit={(event) => void redeem(event)}>
          <label htmlFor="atlas-redeem-code">رمز المكافأة</label>
          <input id="atlas-redeem-code" dir="ltr" autoCapitalize="characters" autoComplete="off" spellCheck={false} value={code} onChange={(event) => setCode(event.target.value.toUpperCase())} placeholder="ATLAS-XXXXXXXX-…" required maxLength={48}/>
          {error && <p className="atlas-redeem-error" role="alert">{error}</p>}
          <button className="atlas-redeem-primary" type="submit" disabled={busy || !code.trim()}>{busy ? <><LoaderCircle className="public-spinner" size={17}/> جارٍ التحقق من الرمز…</> : "استرداد المكافأة"}</button>
          <small>الرمز يخضع لتواريخ الصلاحية وعدد مرات الاستخدام المحدد.</small>
        </form>}
        {!auth.loading && !auth.session && error && <p className="atlas-redeem-error" role="alert">{error}</p>}
      </> : <div className="atlas-redeem-success">
        <span className="atlas-redeem-success-orbit" aria-hidden="true"><span><Check size={34} strokeWidth={2.6}/></span></span>
        <p className="atlas-redeem-eyebrow">اكتمل الاسترداد</p>
        <h2 id="atlas-redeem-title">{rewardType === "subscription" ? "تم تفعيل الاشتراك" : "تم استرداد المكافأة بنجاح"}</h2>
        <p className="atlas-redeem-description" id="atlas-redeem-description">{successDescription}</p>
        {result?.ends_at && <p className="atlas-redeem-expiry">صالح حتى <b>{new Date(result.ends_at).toLocaleString("ar")}</b></p>}
        <button className="atlas-redeem-primary atlas-redeem-done" type="button" onClick={onClose}>تم</button>
      </div>}
      {!result && <RequestPlanLink/>}
    </section>
  </div>;
}

export function RedeemCode() { return <Redirect to="/subscriptions?redeem=1"/>; }
