export type OverviewData = { members: number; boosts: number; openTickets: number; giveaways: number; ticketDays: number[] };
export type System = { key: string; label: string; icon: string; section: string; on: boolean };
export const icon = (name: string) => `/emojis/${name}.png`;

type Values = Record<string, unknown>;
const has = (s: Values, ...keys: string[]) => keys.some((k) => Array.isArray(s[k]) ? s[k].length > 0 : Boolean(s[k]));

export function systemsOf(s: Values): System[] {
  const list: [string, string, string, string, boolean][] = [
    ["welcome", "الترحيب", "handshake", "welcome", has(s, "welcome_channel")],
    ["goodbye", "المغادرة", "envelope", "welcome", has(s, "goodbye_channel")],
    ["tickets", "التذاكر", "ticket", "tickets", has(s, "ticket_category", "ticket_support_role")],
    ["links", "منع الروابط", "link", "moderation", has(s, "anti_link")],
    ["spam", "منع السبام", "ban", "moderation", has(s, "anti_spam")],
    ["raid", "Anti-Raid", "shield", "moderation", has(s, "anti_raid")],
    ["nuke", "Anti-Nuke", "shield_halved", "moderation", has(s, "anti_nuke")],
    ["logs", "السجلات", "terminal", "logs", has(s, "log_channel")],
    ["levels", "إعلان المستويات", "trophy", "levels", has(s, "level_up_channel")],
    ["season", "الموسم الشهري", "medal", "levels", has(s, "season_enabled")],
    ["replies", "الردود التلقائية", "comments", "responses", has(s, "autoreplies")],
    ["suggest", "الاقتراحات", "circle_info", "responses", has(s, "suggest_channel")],
    ["birthdays", "أعياد الميلاد", "gift", "extras", has(s, "birthday_channel")],
    ["stars", "لوحة النجوم", "star", "extras", has(s, "starboard_channel")],
    ["voice", "الرومات المؤقتة", "headphones", "extras", has(s, "tempvoice_hub_id")],
    ["jail", "السجن", "lock", "jail", has(s, "prison_role")],
    ["ai", "المساعد الذكي", "robot", "assistant", has(s, "ai_channel_id")],
    ["apply", "تقديم الإدارة", "user_shield", "applications", has(s, "application_review_channel")],
  ];
  return list.map(([key, label, mark, section, on]) => ({ key, label, icon: mark, section, on }));
}

export default function Overview({ systems, info, members, go }: { systems: System[]; info?: OverviewData; members?: number; go: (section: string) => void }) {
  const on = systems.filter((s) => s.on).length;
  const next = systems.find((s) => !s.on);
  const days = info?.ticketDays || [];
  const peak = Math.max(1, ...days);
  const stats: [string, number | undefined, string][] = [["الأعضاء", info?.members ?? members, "users"], ["البوستات", info?.boosts, "gem"], ["تذاكر مفتوحة", info?.openTickets, "ticket"], ["سحوبات نشطة", info?.giveaways, "gift"]];
  return <>
    <section className="ax-card ax-orbit">
      <div className="ax-ring" style={{ ["--p" as string]: `${(on / systems.length) * 100}%` }} role="img" aria-label={`${on} من ${systems.length} نظاماً يعمل`}><b>{on}</b><small>من {systems.length}</small></div>
      <div><h2>مدار سيرفرك</h2><p>كل نظام تشغّله يكمل جزءاً من الحلقة.</p>
        {next && <button type="button" className="ax-primary" onClick={() => go(next.section)}>الخطوة التالية: {next.label}</button>}</div>
    </section>
    <div className="ax-systems">{systems.map((s) => <button type="button" key={s.key} className={s.on ? "on" : ""} onClick={() => go(s.section)}><img src={icon(s.icon)} alt="" width={30} height={30} /><b>{s.label}</b><small>{s.on ? "يعمل" : "متوقف"}</small></button>)}</div>
    <dl className="ax-stats">{stats.map(([label, value, mark]) => <div key={label}><img src={icon(mark)} alt="" width={26} height={26} /><dt>{label}</dt><dd>{value ?? "—"}</dd></div>)}</dl>
    {info && <section className="ax-card"><h3>التذاكر الجديدة <small>آخر 14 يوماً</small></h3>
      {days.some(Boolean) ? <div className="ax-chart" role="img" aria-label={`${days.reduce((a, b) => a + b, 0)} تذكرة خلال 14 يوماً`}>{days.map((v, i) => <span key={i} title={String(v)} style={{ height: `${Math.max(3, (v / peak) * 100)}%` }} />)}</div> : <p className="ax-hint">لا توجد تذاكر جديدة في هذه الفترة.</p>}</section>}
    <section className="ax-card"><h3>إجراءات سريعة</h3><div className="ax-quick">
      {[["giveaways", "سحب جديد", "gift"], ["message", "إرسال رسالة", "paper_plane"], ["tickets", "إعداد التذاكر", "ticket"], ["commands", "الأوامر", "terminal"]].map(([id, label, mark]) => <button type="button" key={id} onClick={() => go(id)}><img src={icon(mark)} alt="" width={22} height={22} />{label}</button>)}
    </div></section>
  </>;
}
