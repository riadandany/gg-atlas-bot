import { useEffect, useRef, useState, type ReactNode, type FormEvent } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ArrowRight, BadgeCheck, Bell, Bot, ChevronLeft, CircleAlert, Crown, ExternalLink, LayoutDashboard, LoaderCircle, LogOut, MessageCircle, RefreshCw, Shield, Users } from "lucide-react";
import { Link, useParams } from "wouter";
import { applySavedAtlasTheme, atlasAccountMutation, atlasAccountRequest, atlasDashboardMutation, atlasDashboardRequest, atlasGuildInviteUrl, beginDiscordLogin, discordAvatarUrl, discordDisplayName, getAtlasAuthClient, type DiscordSession, type GuildSummary } from "@/lib/atlasAuth";
import { readAtlasGuildCache, writeAtlasGuildCache } from "@/lib/atlasGuildCache";
import "@/styles/dashboard.css";

type AuthState = {
  client: SupabaseClient | null;
  session: DiscordSession | null;
  loading: boolean;
  error: string;
};

type EntitlementPlan={plan_key:string;name:string;page_entitlements:string[];feature_entitlements:string[]};type PosterSubscription={active:boolean;plan:EntitlementPlan|null;active_post_count:number;posts?:Array<{id?:string;title?:string;url?:string;created_at?:string}>};
type RedemptionResult = { plan_key: string; starts_at: string; ends_at: string };
type AccountSubscription = EntitlementPlan & { status: string; starts_at: string | null; ends_at: string | null };

function useAtlasSession(): AuthState {
  const [client, setClient] = useState<SupabaseClient | null>(null);
  const [session, setSession] = useState<DiscordSession | null>(null);
  const [loading, setLoading] = useState(true);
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
        setSession((data.session as DiscordSession | null) || null);
        const { data: listener } = authClient.auth.onAuthStateChange((_event, nextSession) => {
          if (alive) setSession((nextSession as DiscordSession | null) || null);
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

function DashboardFrame({ session, client, active, children }: { session: DiscordSession; client: SupabaseClient | null; active: "servers" | "redeem"; children: ReactNode }) {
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
  return <main className="atlas-dashboard" dir="rtl">
    <header className="dashboard-topbar">
      <Link href="/" className="dashboard-brand"><img src="/media/atlas/atlas-orbit.webp" alt=""/><span>ATLAS</span><small>CONTROL</small></Link>
      <nav className="dashboard-nav" aria-label="قائمة لوحة المستخدم">
        <Link className={active === "servers" ? "active" : ""} href="/dashboard"><LayoutDashboard size={16}/> سيرفراتي</Link>
        <Link className={active === "redeem" ? "active" : ""} href="/redeem"><BadgeCheck size={16}/> استرداد كود</Link>
      </nav>
      <div className="dashboard-notification-area" ref={noticeRef}><button className="dashboard-notification-trigger" aria-label={`الإشعارات${notices.filter(item=>!item.read_at).length?`, ${notices.filter(item=>!item.read_at).length} غير مقروء`:""}`} aria-expanded={noticeOpen} onClick={()=>{setNoticeOpen(!noticeOpen);setAccountOpen(false)}}><Bell size={18}/>{notices.some(item=>!item.read_at)&&<i/>}</button>{noticeOpen&&<section className="dashboard-notification-popover" aria-label="إشعارات ATLAS"><h2>إشعاراتك</h2>{notices.length?notices.map(item=><article key={item.id} className={item.read_at?"":"unread"} onClick={()=>{if(!item.read_at)void markNoticeRead(item.id)}}><b>{item.title}</b><small>{new Date(item.created_at).toLocaleString("ar")}</small><div dangerouslySetInnerHTML={{__html:item.body_html}}/></article>):<p>لا توجد إشعارات حالياً.</p>}</section>}</div>
      <div className="dashboard-account" ref={accountRef}>
        <button className="dashboard-account-trigger" aria-haspopup="menu" aria-expanded={accountOpen} onClick={() => {setAccountOpen(!accountOpen);setNoticeOpen(false)}}>
          <span className="dashboard-avatar">{avatar ? <img src={avatar} alt=""/> : name.slice(0, 1)}</span><span>{name}</span><ChevronLeft size={15}/>
        </button>
        {accountOpen && <div className="dashboard-account-menu" role="menu"><strong>{name}</strong><small>{user.email || "حساب Discord متصل"}</small><button role="menuitem" onClick={() => void logout()}><LogOut size={15}/> تسجيل الخروج من ATLAS</button></div>}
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

function EntitlementList({values}:{values:string[]}){return values?.length?<ul>{values.map(value=><li key={value}><code dir="ltr">{value}</code></li>)}</ul>:<p>لا توجد صلاحيات مدرجة.</p>}

function GuildCard({ guild }: { guild: GuildSummary }) {
  const icon = guild.icon ? `https://cdn.discordapp.com/icons/${guild.id}/${guild.icon}.png?size=128` : "";
  const roleLabel = guild.owner ? "مالك" : guild.is_administrator ? "إداري · Administrator" : "عضو";
  const presence = guild.atlas_bot_presence || "unavailable";
  const canOpen = guild.can_manage && presence === "present";
  const content = <>
    <span className="guild-avatar">{icon ? <img src={icon} alt="" loading="lazy"/> : <Bot size={25}/>}</span>
    <span className="guild-card-copy"><b>{guild.name}</b><small>{typeof guild.approximate_member_count === "number" ? <><Users size={13}/> {guild.approximate_member_count.toLocaleString("en-US")} عضو</> : "سيرفر Discord"}</small>{guild.can_manage && <small className={`guild-bot-presence guild-bot-presence-${presence}`}>{presence === "present" ? "ATLAS موجود · لوحة السيرفر متاحة" : presence === "absent" ? "ATLAS غير موجود في هذا السيرفر" : "تعذّر التحقق · لوحة السيرفر مقفلة"}</small>}</span>
    <span className={guild.can_manage ? "guild-tag guild-tag-owner" : "guild-tag"}>{guild.owner ? <><Crown size={13}/> {roleLabel}</> : guild.is_administrator ? <><Shield size={13}/> {roleLabel}</> : roleLabel}</span>
    {canOpen && <ChevronLeft className="guild-arrow" size={18}/>}
  </>;
  if (canOpen) return <Link className="guild-card guild-card-owner" href={`/dashboard/servers/${encodeURIComponent(guild.id)}`} aria-label={`لوحة ${guild.name} — قيد التطوير`}>{content}</Link>;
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
  const [poster,setPoster]=useState<PosterSubscription|null>(null);const [posterError,setPosterError]=useState("");const [accountPlan,setAccountPlan]=useState<AccountSubscription|null>(null);const [planError,setPlanError]=useState("");const [banReason,setBanReason]=useState<string|null>(null);
  const [guildsOwner, setGuildsOwner] = useState("");
  const [usingCachedList, setUsingCachedList] = useState(false);
  const [lastGuildSyncAt, setLastGuildSyncAt] = useState<number | null>(null);
  const latestGuildRequest = useRef(0);

  useEffect(() => {
    let lastAutomaticRefresh = Date.now();
    const refreshWhenAvailable = () => {
      if (document.visibilityState !== "visible") return;
      const now = Date.now();
      if (now - lastAutomaticRefresh < 7000) return;
      lastAutomaticRefresh = now;
      setReloadKey((value) => value + 1);
    };
    window.addEventListener("online", refreshWhenAvailable);
    window.addEventListener("focus", refreshWhenAvailable);
    document.addEventListener("visibilitychange", refreshWhenAvailable);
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
    setLoading(true);
    setError("");
    setReconnectRequired(false);
    setPosterError("");
    setPoster(null);
    void atlasAccountRequest("/api/atlas/dashboard/profile",auth.session).catch((cause:any)=>{if(alive&&(cause?.code==="account_banned"||/حظر|إيقاف هذا الحساب/.test(String(cause?.message||""))))setBanReason(String(cause?.message||"تم إيقاف هذا الحساب عن استخدام ATLAS."))});
    void atlasDashboardRequest<PosterSubscription>("/api/atlas/dashboard/poster",auth.session).then(x=>{if(alive)setPoster(x)}).catch(e=>{if(alive)setPosterError(e instanceof Error?e.message:"تعذر تحميل حالة Poster")});
    void atlasAccountRequest<AccountSubscription>("/api/atlas/dashboard/subscription",auth.session).then(x=>{if(alive)setAccountPlan(x)}).catch(e=>{if(alive)setPlanError(e instanceof Error?e.message:"تعذر تحميل خطة الحساب")});
    void atlasDashboardRequest<GuildSummary[]>("/api/atlas/dashboard/guilds", auth.session)
      .then((result) => {
        if (!alive || requestId !== latestGuildRequest.current) return;
        setGuildsOwner(userId);
        setGuilds(result);
        setUsingCachedList(false);
        const syncedAt = Date.now();
        setLastGuildSyncAt(syncedAt);
        writeAtlasGuildCache(userId, result);
      })
      .catch((cause) => { if (alive && requestId === latestGuildRequest.current) { setError(cause instanceof Error ? cause.message : "تعذر تحميل سيرفراتك."); setReconnectRequired((cause as { code?: string })?.code === "discord_reauth_required"); } })
      .finally(() => { if (alive && requestId === latestGuildRequest.current) setLoading(false); });
    return () => { alive = false; };
  }, [auth.session?.access_token, auth.session?.provider_token, reloadKey]);

  const login = () => { void beginDiscordLogin("/dashboard").catch((cause) => setError(cause instanceof Error ? cause.message : "تعذر بدء تسجيل الدخول.")); };
  if (auth.loading || !auth.session) return <AuthRequired loading={auth.loading} error={auth.error} onLogin={login}/>;
  const reconnect = Boolean(error && (reconnectRequired || /إعادة ربط|انتهت صلاحية (?:تفويض|ربط) Discord/i.test(error)));
  const accountGuilds = guildsOwner === auth.session.user.id ? guilds : [];
  const visible = accountGuilds.filter((guild) => filter === "all" || (filter === "manage" ? guild.can_manage : !guild.can_manage));
  const sorted = [...visible].sort((a, b) => Number(b.can_manage) - Number(a.can_manage) || a.name.localeCompare(b.name));

  if (banReason !== null) return <main className="dashboard-state" dir="rtl"><span className="dashboard-state-icon"><Shield size={25}/></span><h1>حسابك محظور</h1><p>{banReason}</p><button className="dashboard-button" onClick={()=>void auth.client?.auth.signOut().then(()=>location.assign("/"))}><LogOut size={17}/> تسجيل الخروج</button></main>;
  return <DashboardFrame session={auth.session} client={auth.client} active="servers">
    <div className="dashboard-heading"><div><small>مساحة حسابك</small><h1>لوحة التحكم</h1><p>تظهر هنا السيرفرات التي تنتمي إليها. تفتح لوحة السيرفر للمالك أو لمن يملك صلاحية Discord Administrator، أيّاً كان اسم الرتبة.</p></div><button className="dashboard-refresh" disabled={loading} onClick={() => { setError(""); setReloadKey((value) => value + 1); }}><RefreshCw size={15}/> تحديث القائمة</button></div>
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
    <section className="poster-status-card"><div><small>اشتراك الحساب · يطبّق على جميع سيرفراتك</small><h2>{accountPlan?.name || "Free"}</h2><p>{accountPlan?.status === "active" && accountPlan.ends_at ? `نشط حتى ${new Date(accountPlan.ends_at).toLocaleDateString("ar")}` : "الخطة المجانية الافتراضية لحسابك."}</p>{planError&&<p role="status">تعذر التحقق من الخطة الآن: {planError}</p>}<Link href="/subscriptions">عرض الخطط</Link> · <Link href="/redeem">استرداد كود</Link></div></section>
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
  const [entitlement,setEntitlement]=useState<EntitlementPlan|null>(null);const [entitlementError,setEntitlementError]=useState("");
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const refreshWhenAvailable = () => { if (document.visibilityState === "visible") setReloadKey((value) => value + 1); };
    window.addEventListener("online", refreshWhenAvailable);
    window.addEventListener("focus", refreshWhenAvailable);
    document.addEventListener("visibilitychange", refreshWhenAvailable);
    return () => { window.removeEventListener("online", refreshWhenAvailable); window.removeEventListener("focus", refreshWhenAvailable); document.removeEventListener("visibilitychange", refreshWhenAvailable); };
  }, []);

  useEffect(() => {
    if (!auth.session || !guildId) { setLoading(false); return; }
    let alive = true;
    setLoading(true);
    setError("");
    void atlasDashboardRequest<{guild:GuildSummary;entitlement:EntitlementPlan|null;entitlementError?:string}>(`/api/atlas/dashboard/guilds/${encodeURIComponent(guildId)}/overview`, auth.session)
      .then((result) => { if (alive) { setGuild(result.guild); setEntitlement(result.entitlement); setEntitlementError(result.entitlementError||""); } })
      .catch((cause) => { if (alive) setError(cause instanceof Error ? cause.message : "تعذر التحقق من ملكية السيرفر."); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [guildId, auth.session?.access_token, auth.session?.provider_token, reloadKey]);

  const login = () => { void beginDiscordLogin(`/dashboard/servers/${encodeURIComponent(guildId)}`).catch((cause) => setError(cause instanceof Error ? cause.message : "تعذر بدء تسجيل الدخول.")); };
  if (auth.loading || !auth.session) return <AuthRequired loading={auth.loading} error={auth.error} onLogin={login}/>;
  if (loading) return <DashboardFrame session={auth.session} client={auth.client} active="servers"><div className="dashboard-loading page-loading"><LoaderCircle className="spin" size={24}/> جارٍ التحقق من صلاحية الوصول…</div></DashboardFrame>;

  return <DashboardFrame session={auth.session} client={auth.client} active="servers">
    <Link className="dashboard-back" href="/dashboard"><ArrowRight size={16}/> الرجوع إلى سيرفراتي</Link>
    {error ? <section className="guild-access-denied"><span><Shield size={25}/></span><small>وصول محدود</small><h1>لا يمكن فتح لوحة هذا السيرفر</h1><p>{error}</p>{error.includes("إعادة ربط") && <button className="dashboard-button" onClick={login}><RefreshCw size={16}/> إعادة ربط Discord</button>}<a className="dashboard-button secondary" href="/dashboard">العودة إلى القائمة</a></section> : guild && <>
      <div className="dashboard-heading"><div><small>مساحة السيرفر</small><h1>{guild.name}</h1><p>تم التحقق من صلاحيتك مباشرة من Discord.</p></div><span className="guild-tag guild-tag-owner">{guild.owner ? <><Crown size={13}/> مالك السيرفر</> : <><Shield size={13}/> Administrator</>}</span></div>
      <section className="guild-entitlements"><small>اشتراك حسابك · يطبّق على جميع سيرفراتك</small><h2>{entitlement?.name||"Free"}</h2>{entitlementError&&<p role="status">{entitlementError}</p>}{entitlement&&<><h3>صلاحيات الصفحات</h3><EntitlementList values={entitlement.page_entitlements}/><h3>الميزات المتاحة</h3><EntitlementList values={entitlement.feature_entitlements}/></>}<p>يُدار الاشتراك على مستوى حساب ATLAS، لذلك تظهر الخطة نفسها في كل سيرفرات الحساب.</p><Link href="/subscriptions">عرض الخطط <ChevronLeft size={15}/></Link> · <Link href="/redeem">استرداد كود هدية</Link></section><section className="guild-dev-card"><span className="guild-dev-icon"><Bot size={28}/></span><small>لوحة إعدادات ATLAS</small><h2>لوحة قيد التطوير</h2><p>تم تجهيز التحقق من صلاحية الوصول من Discord. إعدادات البوت وأدوات السيرفر ستظهر هنا عند اكتمال ربطها بالخلفية.</p><div><BadgeCheck size={16}/> الوصول للمالك أو لحامل صلاحية Administrator في Discord فقط.</div></section>
    </>}
  </DashboardFrame>;
}

export function RedeemCode() {
  const auth = useAtlasSession();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<RedemptionResult | null>(null);
  const redeem = async (event: FormEvent) => {
    event.preventDefault();
    if (!auth.session || !code.trim()) return;
    setBusy(true); setError(""); setResult(null);
    try {
      const redeemed = await atlasAccountMutation<RedemptionResult>("/api/atlas/dashboard/codes/redeem", { code: code.trim() }, auth.session);
      setResult(redeemed); setCode("");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "تعذر استرداد الرمز."); }
    finally { setBusy(false); }
  };

  if (auth.loading || !auth.session) return <AuthRequired loading={auth.loading} error={auth.error} onLogin={() => void beginDiscordLogin("/redeem")}/>;
  return <DashboardFrame session={auth.session} client={auth.client} active="redeem"><div className="dashboard-heading"><div><small>مزايا حسابك</small><h1>استرداد كود هدية</h1><p>يُفعّل الرمز الخطة على حسابك وتُطبّق مزاياها على جميع سيرفراتك. لا يلزم اختيار سيرفر.</p></div></div>
    {result ? <section className="redeem-success"><BadgeCheck size={25}/><h2>تم استرداد الرمز بنجاح</h2><p>الخطة <b>{result.plan_key === "pro_max" ? "Pro Max" : result.plan_key.toUpperCase()}</b> فُعّلت على حسابك وجميع سيرفراتك.</p><p>تنتهي في: <b>{new Date(result.ends_at).toLocaleString("ar")}</b></p><Link href="/dashboard">العودة إلى لوحة الحساب <ChevronLeft size={15}/></Link></section> : <form className="redeem-form" onSubmit={(event) => void redeem(event)}><div className="redeem-form-title"><span className="guild-dev-icon"><BadgeCheck size={25}/></span><div><h2>أدخل كود الهدية</h2><p>ستُطبق مدة الرمز على اشتراك حسابك.</p></div></div><label>كود الاشتراك<input dir="ltr" autoCapitalize="characters" autoComplete="off" spellCheck={false} value={code} onChange={(event) => setCode(event.target.value.toUpperCase())} placeholder="ATLAS-XXXXXXXX-XXXXXXXX-XXXXXXXX-XXXXXXXX" required maxLength={48}/></label>{error && <p className="redeem-inline-error" role="alert">{error}</p>}<button type="submit" disabled={busy || !code.trim()}>{busy ? <><LoaderCircle className="spin" size={17}/> جارٍ التحقق والاسترداد…</> : "استرداد الكود"}</button><small>الرمز صالح ضمن تواريخ الاستخدام التي حددتها الإدارة، وقد يكون محدوداً بعدد مرات.</small></form>}
  </DashboardFrame>;
}
