import { useEffect, useState } from "react";
import { AlertTriangle, Copy, ExternalLink, LogOut, RefreshCw, Send, Trash2, Save } from "lucide-react";
import ImageUpload from "@/components/ImageUpload";

type Guild = { id: string; name: string; icon: string | null; member_count: number | null };
type Chan = { id: string; name: string; type: "text" | "voice" };
type Detail = { categories: { id: string; name: string; channels: Chan[] }[]; uncategorized: Chan[]; roles: { id: string; name: string; color: number }[] };
type Api = (path: string, method?: string, body?: unknown) => Promise<unknown>;

export default function AdminServerManage({ api, notify }: { api: Api; notify: (m: string) => void }) {
  const [guilds, setGuilds] = useState<Guild[]>([]);
  const [query, setQuery] = useState("");
  const [serverInvite, setServerInvite] = useState("");
  const [inviteBusy, setInviteBusy] = useState(false);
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
  const [nick, setNick] = useState("");
  const [bio, setBio] = useState("");
  const [avatar, setAvatar] = useState("");
  const [banner, setBanner] = useState("");
  const [identityBusy, setIdentityBusy] = useState(false);

  const loadGuilds = () => api("manage/guilds").then((r) => { const rows = Array.isArray(r) ? r as Guild[] : []; setGuilds(rows); setNote(rows.length ? "" : "لا يوجد البوت في أي سيرفر حالياً."); }).catch((e) => setNote(e instanceof Error ? e.message : "تعذر تحميل السيرفرات."));
  useEffect(() => { void loadGuilds(); }, []);
  const openGuild = (g: Guild) => { setOpen(g); setDetail(null); setServerInvite(""); setNick(""); setBio(""); setAvatar(""); setBanner(""); setNote("جارٍ تحميل تفاصيل السيرفر…"); api(`manage/guilds/${g.id}`).then((d) => { setDetail(d as Detail); setNote(""); }).catch((e) => setNote(e instanceof Error ? e.message : "تعذر تحميل تفاصيل السيرفر.")); };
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

  const saveIdentity = async () => {
    if (!open || identityBusy) return;
    setIdentityBusy(true);
    try {
      await api(`manage/guilds/${open.id}/identity`, "POST", { nick: nick.trim(), bio: bio.trim(), avatar, banner });
      notify("تم تحديث هوية البوت في هذا السيرفر ✓");
    } catch (e) { setNote(e instanceof Error ? e.message : "تعذر تحديث الهوية."); }
    finally { setIdentityBusy(false); }
  };

  const createServerInvite = async () => {
    if (!open || inviteBusy) return;
    setInviteBusy(true); setNote("");
    try {
      const result = await api(`manage/guilds/${open.id}/invite`, "POST") as { url?: unknown };
      if (typeof result?.url !== "string" || !/^https:\/\/discord\.gg\/[A-Za-z0-9-]+$/.test(result.url)) throw new Error("لم يُرجع Discord رابط دعوة صالحاً.");
      setServerInvite(result.url);
      notify("تم إنشاء رابط دخول دائم وغير محدود للسيرفر");
    } catch (e) { setNote(e instanceof Error ? e.message : "تعذر إنشاء رابط الدعوة."); }
    finally { setInviteBusy(false); }
  };

  const copyServerInvite = () => {
    if (!serverInvite) return;
    void navigator.clipboard.writeText(serverInvite).then(() => notify("تم نسخ رابط الدعوة")).catch(() => setNote("تعذر النسخ تلقائياً؛ اضغط مطولاً على الرابط لنسخه."));
  };

  if (open) return <div className="admin-card admin-form admin-server-manage">
    <header className="admin-subhead"><div><h2>{open.name}</h2><p>رومات ورتب هذا السيرفر فقط، عبر صلاحيات البوت فيه.</p></div>
      <div className="admin-server-head-actions"><a className="admin-server-open-link" href={serverInvite || `https://discord.com/channels/${open.id}`} target="_blank" rel="noreferrer"><ExternalLink size={14} /> دخول إلى سيرفر Discord</a><button type="button" disabled={inviteBusy} onClick={() => void createServerInvite()}>{inviteBusy ? "جارٍ إنشاء الرابط…" : serverInvite ? "تحديث رابط الدعوة" : "إنشاء رابط دعوة"}</button><button type="button" onClick={() => { setOpen(null); setDetail(null); setServerInvite(""); }}>رجوع للقائمة</button></div></header>
    {serverInvite && <div className="admin-server-invite-link"><b>رابط دخول دائم (بلا انتهاء أو حدّ استخدام)</b><a href={serverInvite} dir="ltr" target="_blank" rel="noreferrer">{serverInvite}</a><button type="button" onClick={copyServerInvite}><Copy size={14} /> نسخ الرابط</button><small>يمكن لمسؤولي السيرفر إلغاء الرابط يدوياً من Discord.</small></div>}
    {note && <p role="status">{note}</p>}
    {detail && <>
      <div className="admin-feature"><b>إنشاء روم / قسم</b>
        <input value={channelName} onChange={(e) => setChannelName(e.target.value)} placeholder="اسم الروم أو القسم" maxLength={100} />
        <select value={channelType} onChange={(e) => setChannelType(e.target.value as "text" | "voice" | "category")}><option value="text">نصي</option><option value="voice">صوتي</option><option value="category">قسم</option></select>
        {channelType !== "category" && <select value={parent} onChange={(e) => setParent(e.target.value)}><option value="">بدون قسم</option>{detail.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>}
        <button type="button" onClick={createChannel}>إنشاء</button>
      </div>
      <div className="admin-feature admin-guild-identity"><b>هوية البوت في هذا السيرفر</b><p>يغيّر اللقب والصورة والبانر والنبذة داخل هذا السيرفر فقط. Discord لا يتيح اسم مستخدم مختلفًا لكل سيرفر؛ هذا الحقل هو لقب السيرفر.</p>
        <label>لقب البوت<input maxLength={32} value={nick} onChange={(e) => setNick(e.target.value)} placeholder="اتركه فارغًا دون تغيير"/></label>
        <label>نبذة البوت<textarea maxLength={190} rows={2} value={bio} onChange={(e) => setBio(e.target.value)} placeholder="نبذة داخل السيرفر (اختياري)"/></label>
        <div className="admin-guild-identity-images"><ImageUpload label="صورة البوت داخل السيرفر" value={avatar} onChange={setAvatar} auth={{admin:true}}/><ImageUpload label="بانر البوت داخل السيرفر" value={banner} onChange={setBanner} auth={{admin:true}}/></div>
        <button type="button" disabled={identityBusy} onClick={() => void saveIdentity()}><Save size={14}/>{identityBusy ? "جارٍ الحفظ…" : "حفظ هوية هذا السيرفر"}</button>
      </div>
      <div className="admin-feature admin-server-channels"><b>الرومات والأقسام</b>
        <div className="admin-server-channel-groups">
          {detail.categories.map((c) => <section className="admin-server-channel-group" key={c.id}><h3>{c.name}</h3>
            <div className="admin-server-channel-list">{c.channels.map((ch) => <span className="admin-server-channel" key={ch.id}><bdi>{ch.name}</bdi><button type="button" onClick={() => deleteChannel(ch)} aria-label={`حذف ${ch.name}`}><Trash2 size={13} /></button></span>)}</div></section>)}
          {detail.uncategorized.length > 0 && <section className="admin-server-channel-group"><h3>بدون قسم</h3><div className="admin-server-channel-list">{detail.uncategorized.map((ch) => <span className="admin-server-channel" key={ch.id}><bdi>{ch.name}</bdi><button type="button" onClick={() => deleteChannel(ch)} aria-label={`حذف ${ch.name}`}><Trash2 size={13} /></button></span>)}</div></section>}
        </div>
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
    <header className="admin-subhead"><div><h2>تخصيص السيرفرات ({guilds.length})</h2><p>كل سيرفر دخل فيه بوت ATLAS فعلياً. ظهور هذه الصفحة يتطلب منحة تخصيص السيرفرات.</p></div>
      <button type="button" onClick={() => void loadGuilds()}><RefreshCw size={14} /> تحديث</button></header>
    <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="ابحث باسم السيرفر" />
    {note && <p role="status">{note}</p>}
    {shown.map((g) => <div className="admin-feature" key={g.id}>
      <div><b>{g.name}</b><p>{g.member_count ?? "—"} عضو · <span dir="ltr">{g.id}</span></p></div>
      <button type="button" onClick={() => openGuild(g)}>فتح وإدارة</button>
    </div>)}
  </div>;
}
