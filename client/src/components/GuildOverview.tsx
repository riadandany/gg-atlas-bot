import { useContext, useEffect, useState } from "react";
import { TabContext } from "@/components/GuildTabs";
import { atlasDashboardRequest, type DiscordSession } from "@/lib/atlasAuth";
import "@/styles/guildOverview.css";

// key, name, icon, section in "كل الأنظمة" (empty: the linked settings in "البوت والرسائل", "tickets": the ticket tab)
const SYSTEMS = [["welcome", "الترحيب", "👋", ""], ["tickets", "التذاكر", "🎫", "tickets"], ["moderation", "الحماية", "🛡️", "moderation"], ["chatFilter", "فلتر الشات", "🧹", "moderation"], ["logs", "السجلات", "📖", ""], ["levels", "اللفلات", "🏅", ""], ["suggestions", "الاقتراحات", "💡", ""], ["verification", "التحقق", "✅", "moderation"], ["autoResponses", "الردود التلقائية", "💬", "responses"], ["aiAssistant", "المساعد الذكي", "🤖", "assistant"], ["tempVoice", "الرومات المؤقتة", "🔊", "extras"], ["birthdays", "أعياد الميلاد", "🎂", "community"], ["starboard", "لوحة النجوم", "⭐", ""], ["reports", "البلاغات", "🚨", "moderation"], ["counters", "العدادات", "🔢", "extras"], ["jail", "السجن", "⛓️", "moderation"]];
type Overview = { members: number; boosts: number; openTickets: number; giveaways: number; ticketDays: number[]; systems: Record<string, boolean> };

export default function GuildOverview({ guildId, name, icon, members, session }: { guildId: string; name: string; icon: string | null; members?: number; session: DiscordSession }) {
  const { open } = useContext(TabContext);
  const [data, setData] = useState<{ online?: boolean; linked: boolean; settings?: { overview?: Overview } } | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { atlasDashboardRequest<NonNullable<typeof data>>(`/api/atlas/dashboard/guilds/${guildId}/bot`, session).then(setData).catch((e) => setError(e.message)); }, [guildId, session]);
  const info = data?.settings?.overview;
  const on = info ? SYSTEMS.filter(([key]) => info.systems[key]).length : 0;
  const status = error || (!data ? "جارٍ التحميل…" : !data.linked ? "البوت لم يتصل بالموقع بعد" : data.online ? "🟢 البوت متصل" : "🔴 البوت غير متصل");
  const go = (section: string) => section === "tickets" ? open("التذاكر") : section ? open("كل الأنظمة", section) : open("البوت والرسائل");
  const peak = Math.max(1, ...(info?.ticketDays || []));
  const cards: [string, number | string | undefined][] = [["الأعضاء", info?.members ?? members], ["البوستات", info?.boosts], ["تذاكر مفتوحة", info?.openTickets], ["قيفاواي نشط", info?.giveaways]];

  return <div className="atlas-overview">
    <header>{icon ? <img src={icon} alt="" /> : <span>{name.slice(0, 1)}</span>}<div><h2 dir="auto">{name}</h2><p>{status}</p></div></header>
    <dl>{cards.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value ?? "—"}</dd></div>)}</dl>
    <section>
      <h3>الأنظمة <small>{info ? `${on} من ${SYSTEMS.length} شغّال` : "تظهر حالتها بعد اتصال البوت"}</small></h3>
      <div className="atlas-systems">{SYSTEMS.map(([key, label, mark, section]) => <button type="button" key={key} className={info?.systems[key] ? "on" : ""} onClick={() => go(section)}><i aria-hidden="true">{mark}</i><b>{label}</b><small>{info?.systems[key] ? "شغّال" : section && section !== "tickets" ? "من أوامر البوت" : "إعداد"}</small></button>)}</div>
    </section>
    {info && <section><h3>التذاكر الجديدة <small>آخر 14 يوماً</small></h3>
      <div className="atlas-chart" role="img" aria-label={`${info.ticketDays.reduce((a, b) => a + b, 0)} تذكرة خلال 14 يوماً`}>{info.ticketDays.map((v, i) => <span key={i} title={String(v)} style={{ height: `${(v / peak) * 100}%` }} />)}</div></section>}
    <section><h3>إجراءات سريعة</h3><div className="atlas-tool-actions">
      <button type="button" onClick={() => open("البوت والرسائل")}>محرر الترحيب</button><button type="button" onClick={() => open("التذاكر")}>إعداد التذاكر</button><button type="button" onClick={() => open("هوية البوت")}>هوية البوت</button><button type="button" onClick={() => open("كل الأنظمة", "commands")}>الأوامر</button></div></section>
  </div>;
}
