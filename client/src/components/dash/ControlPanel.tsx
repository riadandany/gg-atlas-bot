import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { Link } from "wouter";
import { ArrowRight, LayoutGrid, Menu, Moon, Search, Sun, X } from "lucide-react";
import { atlasDashboardMutation, atlasDashboardRequest, type DiscordSession } from "@/lib/atlasAuth";
import type { Resources } from "@/components/DiscordSelect";
import CommandManager, { type BotCommand } from "@/components/CommandManager";
import Customize from "@/components/dash/Customize";
import TicketStudio from "@/components/TicketStudio";
import WelcomeCardDesigner from "@/components/WelcomeCardDesigner";
import { FieldControl, Switch, asRules } from "@/components/dash/fields";
import { GiveawayForm, MessageForm } from "@/components/dash/Actions";
import Overview, { icon, systemsOf, type OverviewData } from "@/components/dash/Overview";
import { BOT_SETTINGS, type Field } from "../../../../shared/botSettings";
import "@/styles/panel.css";
import "@/styles/panelComfort.css";
import "@/styles/lux.css";
import EmojiQueuePreview from "@/components/dash/EmojiQueuePreview";
import "@/styles/pages.css";
import AssistantChat from "@/components/dash/AssistantChat";
import EmergencyControl from "@/components/EmergencyControl";
import StaffShiftDashboard from "@/components/StaffShiftDashboard";
import GuildSiteManager from "@/components/dash/GuildSiteManager";

type Values = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
type BotData = { linked: boolean; online?: boolean; waiting?: boolean; commands?: BotCommand[]; settings?: Values };
type Page = { id: string; label: string; group: string; icon: string; desc: string };

import SubTabs from "@/components/dash/SubTabs";
import { PlanLock, PlanPageGate } from "@/components/PlanAccess";
import { publicSettingsToRecord } from "@/lib/maintenance";
import { ACCESS_PAGES, parseRules, planAllows, PLAN_LABELS, type PlanRules } from "../../../../shared/planAccess";

const own = (id: string, label: string, group: string, mark: string, desc: string): Page => ({ id, label, group, icon: mark, desc });
const fromSchema = (id: string) => BOT_SETTINGS.sections.find((s) => s.id === id)!;
const PAGES: Page[] = [
  own("home", "الرئيسية", "الأساسيات", "server", "حالة البوت وأنظمة السيرفر."),
  own("site", "موقع المجتمع", "الموقع", "server", "أنشئ صفحة عامة للسيرفر وعاينها قبل النشر."),
  own("commands", "الأوامر", "الأساسيات", "terminal", "فعّل أو عطّل أي أمر في سيرفرك."),
  ...["welcome", "levels", "responses", "extras"].map(fromSchema),
  own("giveaways", "السحوبات", "المجتمع", "gift", "ابدأ سحباً ينزل في القناة التي تختارها."),
  ...["moderation", "verification"].map(fromSchema),
  own("tickets", "التذاكر", "الحراسة", "ticket", "أنشئ لوحات التذاكر وأرسلها إلى القنوات."),
  own("shifts", "المناوبات", "الحراسة", "terminal", "تابع حالة الإداريين وساعات العمل والاستراحات والسجلات."),
  own("emergency", "وضع الطوارئ", "الحراسة", "shield", "اقفل الكتابة مؤقتاً واستعد الصلاحيات بأمان."),
  ...["helper", "azkar", "jail", "assistant", "applications", "logs"].map(fromSchema),
  own("identity", "التخصيص", "البوت", "user_gear", "شكل البوت وإيموجياته داخل السيرفر."),
  own("message", "صانع الرسائل", "البوت", "paper_plane", "أرسل رسالة منسقة باسم البوت."),
];
const EXTRA_WORDS: Record<string, string> = { tickets: "لوحة لوحات رتب الدعم تصنيف التذاكر المغلقة", identity: "ثيم بانر صورة اسم نبذة إيموجي لون" };
const GROUPS = ["الأساسيات", "المجتمع", "الحراسة", "البوت", "الموقع"];
const FIELDS = BOT_SETTINGS.sections.flatMap((s) => s.cards.flatMap((c) => [...c.fields, ...(c.toggle ? [c.toggle] : [])]));
const BOTTOM = ["home", "tickets", "moderation", "welcome"];

const pageFromUrl = () => {
  // Each section has its own path; old ?s= links keep working.
  const id = window.location.pathname.match(/^\/dashboard\/servers\/[^/]+\/([^/]+)/)?.[1] ?? new URLSearchParams(window.location.search).get("s");
  return PAGES.some((p) => p.id === id) ? id! : "home";
};

export default function ControlPanel({ guildId, name, avatar, members, session }: { guildId: string; name: string; avatar: string; members?: number; session: DiscordSession }) {
  const base = `/api/atlas/dashboard/guilds/${encodeURIComponent(guildId)}`;
  const [page, setPage] = useState(pageFromUrl);
  const [seen, setSeen] = useState(() => [pageFromUrl()]);
  const [menu, setMenu] = useState(false);
  const [query, setQuery] = useState("");
  const [activeResult, setActiveResult] = useState(-1);
  const searchInput = useRef<HTMLInputElement>(null);
  const [data, setData] = useState<BotData | null>(null);
  const [resources, setResources] = useState<Resources | null>(null);
  const [draft, setDraft] = useState<Values>({});
  const [notice, setNotice] = useState<{ text: string; bad?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [leave, setLeave] = useState<(() => void) | null>(null);
  const [theme, setTheme] = useState(() => (document.documentElement.dataset.atlasTheme === "dark" ? "dark" : "light"));
  const dirty = Object.keys(draft).length > 0;
  const [access, setAccess] = useState<{ rules: PlanRules; plan: string; discord: string }>({ rules: {}, plan: "free", discord: "" });
  useEffect(() => {
    let alive = true;
    void Promise.all([
      fetch("/api/atlas/public").then((r) => r.json()).then((d) => publicSettingsToRecord(d.settings) as Record<string, unknown>).catch(() => ({} as Record<string, unknown>)),
      atlasDashboardRequest<{ plan_key: string; status: string }>("/api/atlas/dashboard/subscription", session).catch(() => null),
    ]).then(([pub, sub]) => { if (alive) setAccess({ rules: parseRules(pub.plan_access), plan: sub?.status === "active" && sub.plan_key !== "poster" ? sub.plan_key : "free", discord: String(pub.discord_server_url || "") }); });
    return () => { alive = false; };
  }, [session]);
  /** The plan still missing for a page or setting, if any. */
  const needed = (key: string) => (planAllows(access.rules[key], access.plan) ? undefined : access.rules[key]);

  const load = useCallback(() => atlasDashboardRequest<BotData>(`${base}/bot`, session).then(setData).catch((e) => setNotice({ text: e.message, bad: true })), [base, session]);
  useEffect(() => { void load(); const t = setInterval(() => { if (!document.hidden) void load(); }, 30000); return () => clearInterval(t); }, [load]);
  useEffect(() => { atlasDashboardRequest<Resources>(`${base}/resources`, session).then(setResources).catch((e) => setNotice({ text: e.message, bad: true })); }, [base, session]);
  useEffect(() => { if (!notice) return; const t = setTimeout(() => setNotice(null), 5000); return () => clearTimeout(t); }, [notice]);
  useEffect(() => {
    const onPop = () => { const id = pageFromUrl(); setPage(id); setSeen((s) => (s.includes(id) ? s : [...s, id])); };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  useEffect(() => {
    const onShortcut = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") { event.preventDefault(); searchInput.current?.focus(); }
    };
    window.addEventListener("keydown", onShortcut);
    return () => window.removeEventListener("keydown", onShortcut);
  }, []);

  // Unsaved changes: warn before closing the tab, following a link or logging out.
  useEffect(() => {
    if (!dirty) return;
    const unload = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    const click = (e: MouseEvent) => {
      const link = e.target instanceof Element ? e.target.closest<HTMLAnchorElement>("a[href]") : null;
      if (!link || link.target === "_blank") return;
      e.preventDefault(); e.stopImmediatePropagation();
      setLeave(() => () => window.location.assign(link.href));
    };
    const exit = (e: Event) => { e.preventDefault(); const next = (e as CustomEvent<() => void>).detail; setLeave(() => next); };
    window.addEventListener("beforeunload", unload);
    document.addEventListener("click", click, true);
    window.addEventListener("atlas:before-exit", exit);
    return () => { window.removeEventListener("beforeunload", unload); document.removeEventListener("click", click, true); window.removeEventListener("atlas:before-exit", exit); };
  }, [dirty]);

  const go = (id: string) => {
    setMenu(false); setQuery(""); setActiveResult(-1);
    if (id === page) return;
    const url = new URL(window.location.href);
    url.pathname = `/dashboard/servers/${encodeURIComponent(guildId)}${id === "home" ? "" : `/${id}`}`;
    url.searchParams.delete("s");
    window.history.pushState(window.history.state, "", url);
    setPage(id); setSeen((s) => (s.includes(id) ? s : [...s, id]));
    window.scrollTo({ top: 0 });
  };
  const toggleTheme = () => {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    document.documentElement.dataset.atlasTheme = next;
    try { localStorage.setItem("atlas-theme", next); } catch { /* Storage is optional. */ }
  };

  const linked = Boolean(data?.linked);
  const settings = useMemo<Values>(() => data?.settings || {}, [data]);
  const outdated = linked && (settings.schema || 0) < BOT_SETTINGS.version;
  const merged = useMemo(() => ({ ...settings, ...draft }), [settings, draft]);
  const valueOf = (field: Field) => merged[field.key] ?? field.default ?? "";
  // An older bot only reports the settings it understands; anything else stays locked.
  const locked = (key: string) => !linked || !(key in settings);
  const set = (key: string, value: unknown) => setDraft((d) => {
    const next = { ...d, [key]: value };
    if (JSON.stringify(value) === JSON.stringify(settings[key])) delete next[key];
    return next;
  });

  const post = async (body: object, done: string) => {
    setBusy(true);
    try { await atlasDashboardMutation(`${base}/bot`, { settings: body }, session); setNotice({ text: done }); return true; }
    catch (e) { setNotice({ text: e instanceof Error ? e.message : "تعذر الحفظ", bad: true }); return false; }
    finally { setBusy(false); }
  };
  const save = async () => {
    const body = { ...draft };
    for (const field of FIELDS) {
      if (!(field.key in body)) continue;
      if (field.type === "number") body[field.key] = Math.min(field.max!, Math.max(field.min!, Math.round(Number(body[field.key]) || 0)));
      if (field.type === "list") body[field.key] = (body[field.key] as string[]).map((x) => x.trim()).filter(Boolean);
      if (field.type === "replies" && asRules(body[field.key]).some((r) => !r.trigger.trim() || !r.reply.trim())) return setNotice({ text: "أكمل الكلمة والرد في كل قاعدة أو احذفها.", bad: true });
    }
    if (await post(body, "تم الحفظ. سيطبقه البوت خلال ثوانٍ.")) { setDraft({}); await load(); }
  };
  const send = (body: object) => post(body, "أُرسل الطلب إلى البوت وسينفذه خلال ثوانٍ.");

  const current = PAGES.find((p) => p.id === page)!;
  const normalizedQuery = query.trim().toLocaleLowerCase("ar");
  const results = normalizedQuery ? PAGES.filter((p) => {
    const schema = BOT_SETTINGS.sections.find((s) => s.id === p.id);
    const searchable = [p.label, p.group, p.desc, EXTRA_WORDS[p.id] || "", ...(schema?.cards.flatMap((card) => [card.title, card.note || "", ...[...card.fields, ...(card.toggle ? [card.toggle] : [])].flatMap((field) => [field.label, field.key])]) || [])];
    return searchable.some((text) => text.toLocaleLowerCase("ar").includes(normalizedQuery));
  }) : [];
  const searchKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape" && query) { event.preventDefault(); setQuery(""); setActiveResult(-1); return; }
    if (!results.length) return;
    if (event.key === "ArrowDown") { event.preventDefault(); setActiveResult((index) => index < 0 ? 0 : (index + 1) % results.length); }
    else if (event.key === "ArrowUp") { event.preventDefault(); setActiveResult((index) => index <= 0 ? results.length - 1 : index - 1); }
    else if (event.key === "Enter") { event.preventDefault(); go(results[activeResult < 0 ? 0 : activeResult].id); }
  };
  const status = !data ? ["", "جارٍ التحميل"] : !linked ? ["off", "البوت غير مربوط"] : data.online ? ["on", "البوت متصل"] : ["off", "البوت غير متصل"];
  const ready = linked && Boolean(data?.online) && !outdated && !busy;

  const section = (id: string) => {
    const schema = BOT_SETTINGS.sections.find((s) => s.id === id);
    if (!schema) return null;
    const tabs = [
      ...schema.cards.filter((card) => !card.fields.some((f) => f.key === "assistant_request")).map((card) => ({ label: card.title, node: <section className="ax-card">
        <header className="ax-card-head"><h3>{card.title}</h3>{card.toggle && <Switch label={`تفعيل ${card.title}`} checked={Boolean(valueOf(card.toggle))} disabled={locked(card.toggle.key) || Boolean(needed(card.toggle.key))} onChange={(v) => set(card.toggle!.key, v)} />}</header>
        {card.note && <p className="ax-note">{card.note}</p>}
        {card.fields.map((field) => <PlanLock key={field.key} need={needed(field.key)} discord={access.discord}><FieldControl key={field.key} field={field} value={valueOf(field)} resources={resources} server={name} disabled={locked(field.key)} onChange={(v) => set(field.key, v)} /></PlanLock>)}
      </section> })),
      ...(id === "welcome" && settings.welcome_card ? [{ label: "بطاقة الترحيب", node: <PlanLock need={needed("welcome_card")} discord={access.discord}><section className="ax-card"><WelcomeCardDesigner spot={(draft.welcome_card ?? settings.welcome_card) as never} background={draft.welcome_bg} saved={Boolean(settings.welcome_bg_set)} set={set} /></section></PlanLock> }] : []),
    ];
    return <SubTabs key={id} tabs={tabs} />;
  };

  const content = (id: string) => {
    if (id === "site") return <GuildSiteManager guildId={guildId} name={name} members={members} session={session} />;
    if (id === "helper") return <><AssistantChat request={String(merged.assistant_request || "")} reply={String(settings.assistant_reply || "")} onChange={(v) => set("assistant_request", v)} />{section(id)}</>;
    if (id === "home") return <><nav className="qk" aria-label="اختصارات">{([["welcome", "👋 الترحيب"], ["logs", "📖 السجلات"], ["tickets", "🎫 التذاكر"], ["identity", "🎨 شكل البوت"], ["helper", "✨ المساعد"]] as const).map(([key, label]) => <button type="button" key={key} onClick={() => go(key)}>{label}</button>)}</nav><Overview systems={systemsOf(merged)} info={settings.overview as OverviewData | undefined} members={members} go={go} /></>;
    if (id === "commands") return <CommandManager commands={data?.commands || []} off={merged.disabled_commands || []} disabled={!linked} onChange={(v) => set("disabled_commands", v)} />;
    if (id === "identity") return <><Customize needed={needed} discord={access.discord} guildId={guildId} session={session} resources={resources} supported={!locked("emoji_map")} color={merged.brand_color || ""} emojiMap={merged.emoji_map || {}} set={set} /><EmojiQueuePreview guildId={guildId} session={session} /></>;
    if (id === "tickets") return <TicketStudio guildId={guildId} session={session} />;
    if (id === "shifts") return <StaffShiftDashboard guildId={guildId} session={session} />;
    if (id === "emergency") return <EmergencyControl guildId={guildId} session={session} />;
    if (id === "giveaways") return <GiveawayForm resources={resources} ready={ready} send={send} />;
    if (id === "message") return <MessageForm resources={resources} ready={ready} send={send} server={name} />;
    return section(id);
  };
  const body = (id: string) => {
    const need = needed(id);
    if (!need) return content(id);
    const info = ACCESS_PAGES.find((p) => p.id === id);
    return <PlanPageGate key={id} need={need} discord={access.discord} title={info?.label || "ميزة مميزة"} features={(info?.fields || []).slice(0, 6).map((f) => f.label)} onBack={() => go("home")}>{content(id)}</PlanPageGate>;
  };

  return <div className="ax">
    <aside className={`ax-side${menu ? " open" : ""}`}>
      <div className="ax-server">{avatar ? <img src={avatar} alt="" /> : <span>{name.slice(0, 1)}</span>}<div><b dir="auto">{name}</b><small>{members ? `${members.toLocaleString("en-US")} عضو` : "سيرفر Discord"}</small></div><button type="button" className="ax-icon ax-close" aria-label="إغلاق القائمة" onClick={() => setMenu(false)}><X size={18} /></button></div>
      <Link href="/dashboard" className="ax-back"><ArrowRight size={15} /> العودة إلى جميع السيرفرات</Link>
      <nav aria-label="أقسام اللوحة">{GROUPS.map((group) => <div key={group}><small>{group}</small>{PAGES.filter((p) => p.group === group).map((p) => <button type="button" key={p.id} aria-current={p.id === page ? "page" : undefined} onClick={() => go(p.id)}><img src={icon(p.icon)} alt="" width={20} height={20} /><span className="ax-nav-label">{p.label}</span>{needed(p.id) && <small className="ax-lock">🔒 {PLAN_LABELS[needed(p.id)!]}</small>}</button>)}</div>)}</nav>
    </aside>
    {menu && <button type="button" className="ax-scrim" aria-label="إغلاق القائمة" onClick={() => setMenu(false)} />}

    <div className="ax-main">
      <div className="ax-bar">
        <button type="button" className="ax-icon ax-burger" aria-label="فتح القائمة" onClick={() => setMenu(true)}><Menu size={20} /></button>
        <div className={`ax-search${query ? " has-query" : ""}`}>
          <Search size={17} aria-hidden="true" />
          <input ref={searchInput} type="search" placeholder="ابحث عن قسم أو إعداد…" aria-label="ابحث عن قسم أو إعداد" role="combobox" aria-autocomplete="list" aria-haspopup="listbox" aria-expanded={Boolean(query.trim())} aria-controls="ax-search-results" aria-activedescendant={results.length ? `ax-search-result-${activeResult < 0 ? 0 : activeResult}` : undefined} value={query} onKeyDown={searchKeyDown} onChange={(e) => { setQuery(e.target.value); setActiveResult(-1); }} />
          {!query && <kbd className="ax-search-shortcut" aria-hidden="true">Ctrl K</kbd>}
          {query && <button type="button" className="ax-search-clear" aria-label="مسح البحث" onClick={() => { setQuery(""); setActiveResult(-1); searchInput.current?.focus(); }}><X size={16} /></button>}
          {query.trim() && <div className="ax-results" id="ax-search-results" role="listbox" aria-label="نتائج البحث">
            <div className="ax-results-head"><b>النتائج</b><small>{results.length} {results.length === 1 ? "نتيجة" : "نتائج"}</small></div>
            {results.length ? results.map((p, index) => <button type="button" role="option" id={`ax-search-result-${index}`} aria-selected={index === activeResult} className={index === activeResult ? "active" : ""} key={p.id} onMouseEnter={() => setActiveResult(index)} onClick={() => go(p.id)}><img src={icon(p.icon)} alt="" width={20} height={20} /><span className="ax-result-copy"><b>{p.label}</b><small>{p.desc}</small></span><span className="ax-result-group">{p.group}</span></button>) : <p className="ax-results-empty">ما لقينا نتيجة مطابقة. جرّب كلمة ثانية.</p>}
            {results.length > 0 && <div className="ax-results-foot"><span>↑ ↓ للتنقل</span><span>Enter للفتح</span><span>Esc للإغلاق</span></div>}
          </div>}
        </div>
        <span className={`ax-status ${status[0]}`}><i />{status[1]}{data?.waiting && " · بانتظار التطبيق"}</span>
        <button type="button" className="ax-icon" aria-label={theme === "dark" ? "الوضع النهاري" : "الوضع الليلي"} onClick={toggleTheme}>{theme === "dark" ? <Sun size={18} /> : <Moon size={18} />}</button>
      </div>

      {data && !linked && <p className="ax-banner">البوت لم يتصل بالموقع بعد. اضبط <code dir="ltr">ATLAS_SITE_URL</code> و<code dir="ltr">ATLAS_SYNC_SECRET</code> في استضافة البوت ثم أعد تشغيله. الإعدادات مقفلة حتى يتصل.</p>}
      {outdated && <p className="ax-banner">نسخة البوت المشغّلة قديمة. ارفع ملفات البوت الجديدة وأعد تشغيله حتى تُفتح الإعدادات المقفلة.</p>}
      {linked && !data?.online && <p className="ax-banner">البوت غير متصل الآن. ما تحفظه يُطبّق عند عودته.</p>}

      <header className="ax-title"><img src={icon(current.icon)} alt="" width={44} height={44} /><div><h1>{current.label}</h1><p>{current.desc}</p></div></header>
      {/* Visited pages stay mounted so half-finished forms survive switching sections. */}
      {seen.map((id) => <div className="ax-page" key={id} hidden={id !== page}>{body(id)}</div>)}
    </div>

    <nav className="ax-bottom" aria-label="التنقل السريع">{BOTTOM.map((id) => { const p = PAGES.find((x) => x.id === id)!; return <button type="button" key={id} aria-current={id === page ? "page" : undefined} onClick={() => go(id)}><img src={icon(p.icon)} alt="" width={22} height={22} />{id === "welcome" ? "الترحيب" : p.label}</button>; })}<button type="button" onClick={() => setMenu(true)}><LayoutGrid size={22} />المزيد</button></nav>

    {dirty && <div className="ax-save" role="region" aria-label="تغييرات غير محفوظة"><span>لديك تغييرات غير محفوظة</span><button type="button" className="ax-ghost" onClick={() => setDraft({})}>تراجع</button><button type="button" className="ax-primary" disabled={busy || !linked} onClick={() => void save()}>{busy ? "جارٍ الحفظ…" : "حفظ"}</button></div>}
    {notice && <div className={`ax-toast${notice.bad ? " bad" : ""}`} role="status">{notice.text}</div>}
    {leave && <div className="ax-modal"><section role="alertdialog" aria-modal="true" aria-labelledby="ax-leave"><h3 id="ax-leave">تغادر بدون حفظ؟</h3><p>ستفقد التغييرات التي لم تحفظها.</p><button type="button" className="ax-ghost" onClick={() => setLeave(null)}>البقاء هنا</button><button type="button" className="ax-primary" onClick={() => { const next = leave; setDraft({}); setLeave(null); setTimeout(next, 0); }}>غادر دون حفظ</button></section></div>}
  </div>;
}
