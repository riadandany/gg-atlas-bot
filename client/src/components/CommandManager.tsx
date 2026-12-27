import { useEffect, useState } from "react";
import { TabBar } from "@/components/dash/SubTabs";
import { Switch } from "@/components/dash/fields";
import { atlasDashboardMutation, atlasDashboardRequest, type DiscordSession } from "@/lib/atlasAuth";
import "@/styles/commandManager.css";

export type BotCommand = { name: string; desc: string; group: string };
type Props =
  | { commands: BotCommand[]; off: string[]; disabled: boolean; onChange: (off: string[]) => void; guildId?: never; session?: never }
  | { commands?: never; off?: never; disabled?: never; onChange?: never; guildId: string; session: DiscordSession };

const GROUPS: Record<string, string> = { moderation: "الإشراف", tickets: "التذاكر", welcome: "الترحيب", economy: "الاقتصاد", music: "الموسيقى", ai: "الذكاء الاصطناعي", config: "الإعدادات", security: "الحماية", utility: "أدوات", verification: "التحقق", applications: "التقديم", automation: "التلقائيات", prison: "السجن", starboard: "لوحة النجوم", studio: "صانع الرسائل", extras: "إضافات", community: "المجتمع", help: "المساعدة", streaks: "الستريك", season: "المواسم", birthdays: "أعياد الميلاد", counter: "العدّاد", schedule: "الجدولة", emergency: "الطوارئ", waiting_room: "غرفة الانتظار", voice_speaker: "الصوت", voice_greeter: "الترحيب الصوتي", autoreact: "التفاعل التلقائي", onboarding: "الإعداد الأولي", afk: "الغياب", emoji_manager: "الإيموجي" };

export default function CommandManager(props: Props) {
  const [search, setSearch] = useState("");
  const [legacyData, setLegacyData] = useState<{ commands: BotCommand[]; off: string[] } | null>(null);
  const [message, setMessage] = useState("");
  const [category, setCategory] = useState(0);
  const isLegacy = "guildId" in props;
  const legacyProps = isLegacy ? props : null;
  const url = isLegacy ? `/api/atlas/dashboard/guilds/${props.guildId}/bot` : "";

  useEffect(() => {
    if (!legacyProps) return;
    let live = true;
    atlasDashboardRequest<{ commands?: BotCommand[]; settings?: { disabled_commands?: string[] } }>(url, legacyProps.session as DiscordSession)
      .then((data) => { if (live) setLegacyData({ commands: data.commands || [], off: data.settings?.disabled_commands || [] }); })
      .catch((error) => { if (live) { setLegacyData({ commands: [], off: [] }); setMessage(error instanceof Error ? error.message : "تعذر تحميل الأوامر"); } });
    return () => { live = false; };
  }, [legacyProps, url]);

  const commands = isLegacy ? legacyData?.commands || [] : props.commands;
  const off = isLegacy ? legacyData?.off || [] : props.off;
  const disabled = isLegacy ? !legacyData : props.disabled;
  const update = (next: string[]) => {
    if (isLegacy) setLegacyData((current) => current ? { ...current, off: next } : current);
    else props.onChange(next);
  };
  const save = async () => {
    if (!legacyProps || !legacyData) return;
    try {
      await atlasDashboardMutation(url, { settings: { disabled_commands: legacyData.off } }, legacyProps.session as DiscordSession);
      setMessage("تم الحفظ، وسيطبقه البوت خلال ثوانٍ.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "تعذر الحفظ");
    }
  };

  if (isLegacy && !legacyData) return <p role="status">جارٍ تحميل الأوامر…</p>;
  if (!commands.length) return <p className="ax-card" role="status">{message || "تظهر الأوامر بعد اتصال البوت بالموقع."}</p>;
  const shown = commands.filter((c) => `${c.name} ${c.desc}`.toLowerCase().includes(search.trim().toLowerCase()));
  const groups = Array.from(new Set(commands.map((c) => c.group)));
  const selected = groups[Math.min(category, groups.length - 1)];
  // Searching looks in every category; otherwise show the chosen one only.
  const listed = search.trim() ? shown : commands.filter((c) => c.group === selected);
  return <div className="atlas-commands ax-card">
    <input type="search" aria-label="بحث في الأوامر" placeholder="ابحث عن أمر…" value={search} onChange={(e) => setSearch(e.target.value)} />
    <div className="atlas-commands-bar"><span>{commands.filter((c) => !off.includes(c.name)).length} من {commands.length} مفعّل</span><button type="button" disabled={disabled} onClick={() => update([])}>تفعيل الكل</button><button type="button" disabled={disabled} onClick={() => update(commands.map((c) => c.name))}>تعطيل الكل</button></div>
    {!search.trim() && <TabBar items={groups.map((g) => `${GROUPS[g] || g} (${commands.filter((c) => c.group === g).length})`)} active={groups.indexOf(selected)} onSelect={setCategory} />}
    {listed.map((c) => { const on = !off.includes(c.name); return <div className="atlas-command" key={c.name}>
      <div><bdi dir="ltr">/{c.name}</bdi><small dir="auto">{c.desc}</small></div>
      <Switch label={c.name} checked={on} disabled={disabled} onChange={() => update(on ? [...off, c.name] : off.filter((n) => n !== c.name))} />
    </div>; })}
    {!listed.length && <p role="status">لا يوجد أمر بهذا الاسم.</p>}
    {isLegacy && <button type="button" className="atlas-commands-save" disabled={disabled} onClick={() => void save()}>حفظ وإرسال للبوت</button>}
    {message && <p role="status">{message}</p>}
  </div>;
}
