import { useEffect, useState } from "react";
import { atlasDashboardMutation, atlasDashboardRequest, type DiscordSession } from "@/lib/atlasAuth";
import "@/styles/commandManager.css";

type Command = { name: string; desc: string; group: string };
const GROUPS: Record<string, string> = { moderation: "الإشراف", tickets: "التذاكر", welcome: "الترحيب", economy: "الاقتصاد", music: "الموسيقى", ai: "الذكاء الاصطناعي", community: "المجتمع", config: "الإعدادات", security: "الحماية", utility: "أدوات", verification: "التحقق", applications: "التقديم", automation: "التلقائيات", prison: "السجن", starboard: "لوحة النجوم", studio: "صانع الرسائل", extras: "إضافات", afk: "الغياب", emoji_manager: "الإيموجي" };

export default function CommandManager({ guildId, session }: { guildId: string; session: DiscordSession }) {
  const [commands, setCommands] = useState<Command[] | null>(null);
  const [off, setOff] = useState<string[]>([]);
  const [search, setSearch] = useState("");
  const [message, setMessage] = useState("");
  const url = `/api/atlas/dashboard/guilds/${guildId}/bot`;
  useEffect(() => {
    atlasDashboardRequest<{ commands?: Command[]; settings?: { disabled_commands?: string[] } }>(url, session)
      .then((d) => { setCommands(d.commands || []); setOff(d.settings?.disabled_commands || []); })
      .catch((e) => { setCommands([]); setMessage(e.message); });
  }, [url, session]);

  const save = async () => {
    try { await atlasDashboardMutation(url, { settings: { disabled_commands: off } }, session); setMessage("تم الحفظ، وسيطبقه البوت خلال ثوانٍ ✅"); }
    catch (e) { setMessage(e instanceof Error ? e.message : "تعذر الحفظ"); }
  };
  if (!commands) return <p>جارٍ تحميل الأوامر…</p>;
  if (!commands.length) return <p role="status">{message || "تظهر الأوامر بعد اتصال البوت بالموقع."}</p>;
  const shown = commands.filter((c) => `${c.name} ${c.desc}`.toLowerCase().includes(search.trim().toLowerCase()));
  const groups = Array.from(new Set(shown.map((c) => c.group)));

  return <div className="atlas-commands">
    <input type="search" aria-label="بحث في الأوامر" placeholder="ابحث عن أمر…" value={search} onChange={(e) => setSearch(e.target.value)} />
    <div className="atlas-commands-bar"><span>{commands.length - off.length} من {commands.length} مفعّل</span><button type="button" onClick={() => setOff([])}>تفعيل الكل</button><button type="button" onClick={() => setOff(commands.map((c) => c.name))}>تعطيل الكل</button></div>
    {groups.map((group) => <details key={group} open={Boolean(search) || groups.length === 1}>
      <summary>{GROUPS[group] || group} ({shown.filter((c) => c.group === group).length})</summary>
      {shown.filter((c) => c.group === group).map((c) => { const on = !off.includes(c.name); return <div className="atlas-command" key={c.name}>
        <div><bdi dir="ltr">/{c.name}</bdi><small dir="auto">{c.desc}</small></div>
        <button type="button" role="switch" aria-checked={on} aria-label={c.name} onClick={() => setOff(on ? [...off, c.name] : off.filter((n) => n !== c.name))}><i /></button>
      </div>; })}
    </details>)}
    <button type="button" className="atlas-commands-save" onClick={() => void save()}>حفظ وإرسال للبوت</button>
    {message && <p role="status">{message}</p>}
  </div>;
}
