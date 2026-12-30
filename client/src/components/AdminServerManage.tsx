import { useEffect, useState } from "react";
import { AlertTriangle, LogOut, RefreshCw, Send, Trash2 } from "lucide-react";

type Guild = { id: string; name: string; icon: string | null; member_count: number | null };
type Chan = { id: string; name: string; type: "text" | "voice" };
type Detail = { categories: { id: string; name: string; channels: Chan[] }[]; uncategorized: Chan[]; roles: { id: string; name: string; color: number }[] };
type Api = (path: string, method?: string, body?: unknown) => Promise<unknown>;

export default function AdminServerManage({ api, notify }: { api: Api; notify: (m: string) => void }) {
  const [guilds, setGuilds] = useState<Guild[]>([]);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<Guild | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [note, setNote] = useState("جارٍ تحميل سيرفرات البوت…");
  const [channelName, setChannelName] = useState("");
  const [channelType, setChannelType] = useState<"text" | "voice" | "category">("text");
  const [parent, setParent] = useState("");
  const [msgChannel, setMsgChannel] = useState("");
  const [msgText, setMsgText] = useState("");
  const [roleUser, setRoleUser] = useState("");
  const [roleId, setRoleId] = useState("");

  const loadGuilds = () => api("manage/guilds").then((r) => { const rows = Array.isArray(r) ? r as Guild[] : []; setGuilds(rows); setNote(rows.length ? "" : "لا يوجد البوت في أي سيرفر حالياً."); }).catch((e) => setNote(e instanceof Error ? e.message : "تعذر تحميل السيرفرات."));
  useEffect(() => { void loadGuilds(); }, []);
  const openGuild = (g: Guild) => { setOpen(g); setDetail(null); setNote("جارٍ تحميل تفاصيل السيرفر…"); api(`manage/guilds/${g.id}`).then((d) => { setDetail(d as Detail); setNote(""); }).catch((e) => setNote(e instanceof Error ? e.message : "تعذر تحميل تفاصيل السيرفر.")); };
  const reopen = () => open && openGuild(open);
  const allChannels = detail ? [...detail.categories.flatMap((c) => c.channels), ...detail.uncategorized] : [];

  const createChannel = () => {
    if (!open || !channelName.trim()) return;
    void api(`manage/guilds/${open.id}/channels`, "POST", { name: channelName.trim(), type: channelType, parent_id: channelType === "category" ? undefined : parent || undefined })
      .then(() => { setChannelName(""); notify("أُنشئ الروم ✓"); reopen(); }).catch((e) => setNote(e.message));
  };
  const deleteChannel = (c: Chan) => { if (!open || !window.confirm(`حذف «${c.name}» نهائياً؟`)) return; void api(`manage/guilds/${open.id}/channels/${c.id}`, "DELETE").then(() => { notify("تم الحذف ✓"); reopen(); }).catch((e) => setNote(e.message)); };
  const sendMessage = () => { if (!open || !msgChannel || !msgText.trim()) return; void api(`manage/guilds/${open.id}/channels/${msgChannel}/message`, "POST", { content: msgText.trim() }).then(() => { setMsgText(""); notify("أُرسلت الرسالة ✓"); }).catch((e) => setNote(e.message)); };
  const toggleRole = (remove: boolean) => { if (!open || !/^\d{5,30}$/.test(roleUser) || !roleId) return; void api(`manage/guilds/${open.id}/members/${roleUser}/roles/${roleId}${remove ? "?remove=1" : ""}`, "POST", {}).then(() => notify(remove ? "أُزيلت الرتبة ✓" : "أُضيفت الرتبة ✓")).catch((e) => setNote(e.message)); };
  const leaveGuild = () => { if (!open || !window.confirm(`إخراج البوت من «${open.name}»؟ المحتوى يبقى كما هو ولا يُحذف شيء.`)) return; void api(`manage/guilds/${open.id}/leave`, "POST", {}).then(() => { notify("غادر البوت السيرفر ✓"); setOpen(null); setDetail(null); void loadGuilds(); }).catch((e) => setNote(e.message)); };

  const shown = guilds.filter((g) => g.name.toLowerCase().includes(query.trim().toLowerCase()));

  if (open) return <div className="admin-card admin-form">
    <header className="admin-subhead"><div><h2>{open.name}</h2><p>رومات ورتب هذا السيرفر فقط، عبر صلاحيات البوت فيه.</p></div>
      <button type="button" onClick={() => { setOpen(null); setDetail(null); }}>رجوع للقائمة</button></header>
    {note && <p role="status">{note}</p>}
    {detail && <>
      <div className="admin-feature"><b>إنشاء روم / قسم</b>
        <input value={channelName} onChange={(e) => setChannelName(e.target.value)} placeholder="اسم الروم أو القسم" maxLength={100} />
        <select value={channelType} onChange={(e) => setChannelType(e.target.value as "text" | "voice" | "category")}><option value="text">نصي</option><option value="voice">صوتي</option><option value="category">قسم</option></select>
        {channelType !== "category" && <select value={parent} onChange={(e) => setParent(e.target.value)}><option value="">بدون قسم</option>{detail.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>}
        <button type="button" onClick={createChannel}>إنشاء</button>
      </div>
      <div className="admin-feature"><b>الرومات والأقسام</b>
        {detail.categories.map((c) => <div key={c.id}><small>{c.name}</small>
          {c.channels.map((ch) => <span key={ch.id}>{ch.name} <button type="button" onClick={() => deleteChannel(ch)} aria-label="حذف"><Trash2 size={13} /></button></span>)}</div>)}
        {detail.uncategorized.map((ch) => <span key={ch.id}>{ch.name} <button type="button" onClick={() => deleteChannel(ch)} aria-label="حذف"><Trash2 size={13} /></button></span>)}
      </div>
      <div className="admin-feature"><b>إرسال رسالة لروم</b>
        <select value={msgChannel} onChange={(e) => setMsgChannel(e.target.value)}><option value="">اختر روم نصي</option>{allChannels.filter((c) => c.type === "text").map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        <textarea rows={2} maxLength={2000} value={msgText} onChange={(e) => setMsgText(e.target.value)} placeholder="نص الرسالة" />
        <button type="button" onClick={sendMessage}><Send size={14} /> إرسال</button>
      </div>
      <div className="admin-feature"><b>إعطاء / سحب رتبة من عضو</b>
        <input dir="ltr" value={roleUser} onChange={(e) => setRoleUser(e.target.value)} placeholder="معرّف العضو (Discord ID)" />
        <select value={roleId} onChange={(e) => setRoleId(e.target.value)}><option value="">اختر رتبة</option>{detail.roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select>
        <button type="button" onClick={() => toggleRole(false)}>إعطاء</button> <button type="button" onClick={() => toggleRole(true)}>سحب</button>
        <small>رتبة البوت يجب أن تكون أعلى من الرتبة المطلوب تعديلها.</small>
      </div>
      <div className="admin-feature"><b><AlertTriangle size={14} /> إخراج البوت</b><p>لا يحذف شيئاً من السيرفر، فقط يخرج البوت منه.</p><button type="button" onClick={leaveGuild}><LogOut size={14} /> إخراج البوت من هذا السيرفر</button></div>
    </>}
  </div>;

  return <div className="admin-card admin-form">
    <header className="admin-subhead"><div><h2>تخصيص السيرفرات ({guilds.length})</h2><p>كل سيرفر دخل فيه بوت ATLAS فعلياً. متاح للمالك فقط.</p></div>
      <button type="button" onClick={() => void loadGuilds()}><RefreshCw size={14} /> تحديث</button></header>
    <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="ابحث باسم السيرفر" />
    {note && <p role="status">{note}</p>}
    {shown.map((g) => <div className="admin-feature" key={g.id}>
      <div><b>{g.name}</b><p>{g.member_count ?? "—"} عضو · <span dir="ltr">{g.id}</span></p></div>
      <button type="button" onClick={() => openGuild(g)}>فتح وإدارة</button>
    </div>)}
  </div>;
}
