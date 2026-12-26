import WelcomeCardDesigner from "@/components/WelcomeCardDesigner";
import MessageEditor from "@/components/MessageEditor";
import type { Emoji } from "@/components/DiscordSelect";
import { useCallback, useEffect, useState } from "react";
import { atlasDashboardMutation, atlasDashboardRequest, type DiscordSession } from "@/lib/atlasAuth";
import "@/styles/botLink.css";

type Item = { id: string; name: string };
type Data = { linked: boolean; online?: boolean; waiting?: boolean; channels: Item[]; roles: Item[]; settings: Record<string, any> };
const CHANNELS = [["welcome_channel", "قناة الترحيب"], ["goodbye_channel", "قناة المغادرة"], ["log_channel", "قناة السجلات"], ["suggest_channel", "قناة الاقتراحات"], ["level_up_channel", "قناة المستويات"], ["starboard_channel", "لوحة النجوم"]];

export default function BotLinkPanel({ guildId, session, server }: { guildId: string; session: DiscordSession; server: string }) {
  const [data, setData] = useState<Data | null>(null);
  const [form, setForm] = useState<Record<string, any>>({});
  const [message, setMessage] = useState("");
  const [emojis, setEmojis] = useState<Emoji[]>([]);
  useEffect(() => { atlasDashboardRequest<{ emojis: Emoji[] }>(`/api/atlas/dashboard/guilds/${guildId}/resources`, session).then((r) => setEmojis(r.emojis || [])).catch(() => setEmojis([])); }, [guildId, session.access_token]);
  const url = `/api/atlas/dashboard/guilds/${guildId}/bot`;
  const load = useCallback(() => atlasDashboardRequest<Data>(url, session).then(setData).catch((e) => setMessage(e.message)), [url, session]);
  useEffect(() => { void load(); const timer = setInterval(() => { if (!document.hidden) void load(); }, 45000); return () => clearInterval(timer); }, [load]);

  if (!data?.linked) return <section className="atlas-bot-link"><h2>الربط المباشر بالبوت</h2><p>{message || (data ? "البوت لم يتصل بعد. على جهاز البوت شغّل: python setup_link.py ثم أضف المفتاح الظاهر في Vercel باسم ATLAS_SYNC_SECRET وأعد النشر، ثم شغّل البوت." : "جارٍ التحميل…")}</p></section>;

  const value = (key: string) => (key in form ? form[key] : data.settings[key]) ?? "";
  const set = (key: string, v: unknown) => setForm((f) => ({ ...f, [key]: v }));
  const select = ([key, label]: string[], items: Item[], mark: string) => <label key={key}>{label}
    <select value={value(key)} onChange={(e) => set(key, e.target.value || null)}><option value="">بدون</option>{items.map((i) => <option key={i.id} value={i.id}>{mark}{i.name}</option>)}</select></label>;
  const save = async () => {
    try { await atlasDashboardMutation(url, { settings: form }, session); setForm({}); setMessage("تم الإرسال، وسيطبقه البوت خلال ثوانٍ."); await load(); }
    catch (e) { setMessage(e instanceof Error ? e.message : "تعذر الحفظ"); }
  };

  return <section className="atlas-bot-link">
    <h2>الربط المباشر بالبوت <small>{data.online ? "🟢 متصل" : "🔴 غير متصل"}{data.waiting && " · بانتظار التطبيق"}</small></h2>
    <p>هذه الإعدادات تصل إلى البوت. الأقسام الأخرى بالأسفل ما زالت تُحفظ على جهازك فقط.</p>
    <div className="atlas-bot-grid">{CHANNELS.map((c) => select(c, data.channels, "# "))}{select(["autorole_id", "الرتبة التلقائية"], data.roles, "@ ")}
      {[["welcome_text", "رسالة الترحيب"], ["goodbye_text", "رسالة المغادرة"]].map(([key, label]) => <MessageEditor key={key} label={label} variables server={server} emojis={emojis} value={String(value(key))} onChange={(v) => set(key, v)} />)}
      <label>عدد النجوم المطلوب: {value("starboard_threshold") || 3}<input type="range" min={1} max={50} value={value("starboard_threshold") || 3} onChange={(e) => set("starboard_threshold", Number(e.target.value))} /></label>
      <label className="atlas-bot-check"><input type="checkbox" checked={Boolean(value("welcome_image"))} onChange={(e) => set("welcome_image", e.target.checked)} />بطاقة ترحيب بالصورة</label>
    </div>
    {data.settings.welcome_card && <WelcomeCardDesigner spot={(form.welcome_card ?? data.settings.welcome_card) as never} background={form.welcome_bg} saved={Boolean(data.settings.welcome_bg_set)} set={set} />}
    <button type="button" disabled={!Object.keys(form).length} onClick={() => void save()}>حفظ وإرسال للبوت</button>
    {message && <p role="status">{message}</p>}
  </section>;
}
