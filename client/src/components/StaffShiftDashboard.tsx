import { useCallback, useEffect, useState } from "react";
import { Activity, CalendarDays, Clock3, LoaderCircle, Search, Users, RefreshCw, UserRound, FileClock, Download } from "lucide-react";
import { atlasDashboardRequest, type DiscordSession } from "@/lib/atlasAuth";

type StaffMember = {
  user_id: string; staff_since: string; is_active: boolean; status: "offline" | "on_shift" | "afk";
  completed_shifts: number; day_work_seconds: number; week_work_seconds: number; month_work_seconds: number;
  total_work_seconds: number; total_afk_seconds: number; afk_count: number; average_shift_seconds: number;
  last_started_at: string | null; last_ended_at: string | null;
};
type ShiftLog = { id: string; event_type: string; actor_user_id: string | null; subject_user_id: string | null; details: Record<string, unknown>; occurred_at: string };
type DashboardData = { enabled: boolean; generated_at?: string; total_members: number; members: StaffMember[]; logs: ShiftLog[]; team_totals?: { active_members: number; day_work_seconds: number; week_work_seconds: number; month_work_seconds: number }; periods?: { timezone: string; day_starts_at: string; week_starts_at: string; month_starts_at: string } };
const eventLabels: Record<string,string> = { shift_started:"بدء مناوبة", shift_ended:"إنهاء مناوبة", shift_auto_ended:"خروج تلقائي", shift_admin_ended:"إنهاء إداري", afk_started:"بدء استراحة", afk_ended:"إنهاء استراحة", afk_timeout:"تجاوز حد الاستراحة", member_updated:"تعديل عضو", settings_updated:"تعديل الإعدادات" };
const duration = (seconds: number) => { const value = Math.max(0, Math.floor(Number(seconds) || 0)); const days=Math.floor(value/86400), hours=Math.floor(value%86400/3600), minutes=Math.floor(value%3600/60); return days ? `${days}ي ${hours}س` : hours ? `${hours}س ${minutes}د` : `${minutes}د`; };
const dateTime = (value: string | null) => value ? new Date(value).toLocaleString("ar", { dateStyle:"medium", timeStyle:"short" }) : "—";

export default function StaffShiftDashboard({ guildId, session }: { guildId: string; session: DiscordSession }) {
  const base = `/api/atlas/dashboard/guilds/${encodeURIComponent(guildId)}/shifts/dashboard`;
  const [data,setData]=useState<DashboardData|null>(null), [query,setQuery]=useState(""), [page,setPage]=useState(0), [selected,setSelected]=useState<string|null>(null), [loading,setLoading]=useState(true), [error,setError]=useState("");
  const load=useCallback(async()=>{ setLoading(true);setError("");try{const params=new URLSearchParams({limit:"50",offset:String(page*50)});if(query.trim())params.set("q",query.trim());setData(await atlasDashboardRequest<DashboardData>(`${base}?${params}`,session));}catch(e){setError(e instanceof Error?e.message:"تعذر تحميل لوحة المناوبات");}finally{setLoading(false);}},[base,session,page,query]);
  useEffect(()=>{const timer=window.setTimeout(()=>void load(),250);return()=>window.clearTimeout(timer);},[load]);
  const team=data?.team_totals||{day_work_seconds:0,week_work_seconds:0,month_work_seconds:0,active_members:0};
  const exportVisible=()=>{
    const rows=[["Discord ID","Status","Today work seconds","Week work seconds","Month work seconds","Total work seconds","AFK seconds","Completed shifts","AFK count"],...(data?.members||[]).map(m=>[m.user_id,m.status,m.day_work_seconds,m.week_work_seconds,m.month_work_seconds,m.total_work_seconds,m.total_afk_seconds,m.completed_shifts,m.afk_count])];
    const csv="\uFEFF"+rows.map(row=>row.map(value=>`"${String(value).replaceAll('"','""')}"`).join(",")).join("\r\n");
    const url=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"}));const link=document.createElement("a");link.href=url;link.download=`atlas-shifts-${guildId}-page-${page+1}.csv`;link.click();URL.revokeObjectURL(url);
  };
  const current=data?.members.find(m=>m.user_id===selected)||null;
  if(loading&&!data)return <div className="ax-card ax-shift-loading"><LoaderCircle className="ax-shift-spin"/> جارٍ تحميل لوحة المناوبات…</div>;
  if(error&&!data)return <section className="ax-card ax-shift-error" role="alert"><p>{error}</p><button type="button" className="ax-primary" onClick={()=>void load()}>إعادة المحاولة</button></section>;
  if(!data?.enabled)return <section className="ax-card ax-shift-empty"><Users size={28}/><h3>نظام المناوبات غير مفعّل</h3><p>فعّل النظام واضبط قنواته وصلاحياته أولاً من إعدادات المناوبات، ثم ستظهر الحالات والإحصاءات هنا.</p></section>;
  return <div className="ax-shifts">
    <section className="ax-shift-stats" aria-label="إحصاءات فريق الإدارة">
      <article><span><Users/></span><small>{query?"النشطون ضمن النتائج":"الإداريون النشطون"}</small><b>{team.active_members}</b></article>
      <article><span><CalendarDays/></span><small>{query?"عمل اليوم ضمن النتائج":"ساعات العمل اليوم"}</small><b>{duration(team.day_work_seconds)}</b></article>
      <article><span><Activity/></span><small>{query?"عمل الأسبوع ضمن النتائج":"ساعات العمل هذا الأسبوع"}</small><b>{duration(team.week_work_seconds)}</b></article>
      <article><span><Clock3/></span><small>{query?"عمل الشهر ضمن النتائج":"ساعات العمل هذا الشهر"}</small><b>{duration(team.month_work_seconds)}</b></article>
    </section>
    <section className="ax-card ax-shift-card">
      <header className="ax-card-head"><div><h3>حالة الإداريين</h3><p className="ax-note">{data.total_members} عضوًا مسجلًا · الأوقات حسب {data.periods?.timezone||"UTC"}</p></div><div className="ax-shift-tools"><button type="button" className="ax-shift-refresh" onClick={exportVisible} disabled={!data.members.length}><Download size={16}/> CSV الصفحة</button><button type="button" className="ax-shift-refresh" onClick={()=>void load()} disabled={loading} aria-label="تحديث البيانات"><RefreshCw size={16}/></button></div></header>
      <label className="ax-shift-search"><Search size={17}/><input value={query} onChange={e=>{setPage(0);setQuery(e.target.value);}} placeholder="ابحث بمعرف Discord…" aria-label="ابحث عن إداري بمعرف Discord" /></label>
      {error&&<p className="ax-shift-error-text" role="alert">{error}</p>}
      <div className="ax-shift-table-wrap"><table className="ax-shift-table"><thead><tr><th>الإداري</th><th>الحالة</th><th>اليوم</th><th>الأسبوع</th><th>الشهر</th><th>الاستراحة</th><th></th></tr></thead><tbody>
        {data.members.map(m=><tr key={m.user_id}><td><button type="button" className="ax-shift-user" onClick={()=>setSelected(m.user_id)}><span className="ax-shift-avatar"><UserRound size={17}/></span><bdi dir="ltr">{m.user_id}</bdi></button></td><td><span className={`ax-shift-status ${m.status}`}>{m.status==="afk"?"استراحة":m.status==="on_shift"?"في مناوبة":"غير متصل"}</span></td><td>{duration(m.day_work_seconds)}</td><td>{duration(m.week_work_seconds)}</td><td>{duration(m.month_work_seconds)}</td><td>{duration(m.total_afk_seconds)}</td><td><button type="button" className="ax-shift-detail" onClick={()=>setSelected(m.user_id)}>الملف</button></td></tr>)}
        {!data.members.length&&<tr><td colSpan={7} className="ax-shift-no-results">لا توجد نتائج مطابقة.</td></tr>}
      </tbody></table></div>
      <footer className="ax-shift-pager"><button type="button" disabled={page===0||loading} onClick={()=>setPage(p=>p-1)}>السابق</button><span>صفحة {page+1}</span><button type="button" disabled={loading||data.members.length<50||(page+1)*50>=data.total_members} onClick={()=>setPage(p=>p+1)}>التالي</button></footer>
    </section>
    <section className="ax-card ax-shift-activity"><header className="ax-card-head"><div><h3>سجل النشاط الأخير</h3><p className="ax-note">آخر 100 حدث محفوظ، مرتبة زمنيًا.</p></div><FileClock size={19}/></header><ol className="ax-shift-logs">{data.logs.slice(0,20).map(log=><li key={log.id}><span className="ax-shift-log-dot"/><div><b>{eventLabels[log.event_type]||log.event_type} · <bdi dir="ltr">{log.subject_user_id||"—"}</bdi></b><small>{dateTime(log.occurred_at)}</small></div></li>)}{!data.logs.length&&<li className="ax-shift-no-results">لا توجد أحداث مسجلة بعد.</li>}</ol></section>
    {current&&<section className="ax-card ax-shift-profile" aria-labelledby="ax-shift-profile-title"><header className="ax-card-head"><div><h3 id="ax-shift-profile-title">ملف الإداري</h3><p className="ax-note"><bdi dir="ltr">{current.user_id}</bdi></p></div><button type="button" className="ax-shift-close" onClick={()=>setSelected(null)}>إغلاق</button></header>
      <div className="ax-shift-profile-grid"><div><small>الحالة الحالية</small><b>{current.status==="afk"?"استراحة":current.status==="on_shift"?"في مناوبة":"غير متصل"}</b></div><div><small>عضو في الفريق منذ</small><b>{dateTime(current.staff_since)}</b></div><div><small>مجموع العمل</small><b>{duration(current.total_work_seconds)}</b></div><div><small>متوسط المناوبة</small><b>{duration(current.average_shift_seconds)}</b></div><div><small>مناوبات مكتملة</small><b>{current.completed_shifts}</b></div><div><small>مرات الاستراحة</small><b>{current.afk_count} · {duration(current.total_afk_seconds)}</b></div><div><small>آخر تسجيل دخول</small><b>{dateTime(current.last_started_at)}</b></div><div><small>آخر تسجيل خروج</small><b>{dateTime(current.last_ended_at)}</b></div></div>
      <h4 className="ax-shift-logs-title"><FileClock size={17}/> أحدث السجلات</h4><ol className="ax-shift-logs">{data.logs.filter(log=>log.subject_user_id===current.user_id).slice(0,12).map(log=><li key={log.id}><span className="ax-shift-log-dot"/><div><b>{eventLabels[log.event_type]||log.event_type}</b><small>{dateTime(log.occurred_at)}</small></div></li>)}{!data.logs.some(log=>log.subject_user_id===current.user_id)&&<li className="ax-shift-no-results">لا توجد سجلات حديثة لهذا الإداري.</li>}</ol>
    </section>}
  </div>;
}
