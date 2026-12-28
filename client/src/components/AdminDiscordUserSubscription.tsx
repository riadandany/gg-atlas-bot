import { useState } from "react";
import { BadgeCheck, CalendarClock, Crown, LoaderCircle, X } from "lucide-react";
import "@/styles/admin-user-subscription.css";

type Plan = { plan_key: string; name: string; scope: string; is_active: boolean };
type Subscription = { plan_key: string; status: string; starts_at: string; ends_at: string; source: string } | null;

async function request<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const response = await fetch(`/api/atlas/${path}`, {
    method,
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "تعذر تنفيذ الطلب.");
  return data as T;
}

export default function AdminDiscordUserSubscription({ userId, displayName, editable }: { userId: string; displayName: string; editable: boolean }) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [subscription, setSubscription] = useState<Subscription>(null);
  const [loaded, setLoaded] = useState(false);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [planKey, setPlanKey] = useState("");
  const [days, setDays] = useState("30");
  const [notice, setNotice] = useState("");

  const show = async () => {
    setOpen(true);
    setError("");
    setNotice("");
    if (loaded) return;
    setLoading(true);
    try {
      const [current, available] = await Promise.all([
        request<Subscription>(`admin/discord-users/${encodeURIComponent(userId)}/subscription`),
        request<Plan[]>("admin/plans").catch(() => []),
      ]);
      setSubscription(current);
      setPlans(available.filter((plan) => plan.is_active && plan.scope === "user"));
      setPlanKey(available.find((plan) => plan.is_active && plan.scope === "user")?.plan_key || "");
      setLoaded(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "تعذر تحميل الاشتراك.");
    } finally { setLoading(false); }
  };

  const save = async (payload: { action: "grant"; plan_key: string; duration_days: number } | { action: "revoke" }) => {
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const updated = await request<NonNullable<Subscription>>(`admin/discord-users/${encodeURIComponent(userId)}/subscription`, "PATCH", payload);
      setSubscription(updated);
      setNotice(payload.action === "grant" ? "تم تفعيل الاشتراك وتسجيل العملية." : "تم إلغاء الاشتراك وتسجيل العملية.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "تعذرت إدارة الاشتراك.");
    } finally { setSaving(false); }
  };

  return <>
    <button type="button" className="admin-user-sub-trigger" onClick={() => void show()}><Crown size={15} /> الاشتراك</button>
    {open && <div className="admin-user-sub-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) setOpen(false); }}>
      <section className="admin-user-sub-dialog" role="dialog" aria-modal="true" aria-labelledby={`user-sub-title-${userId}`}>
        <header><div><small>إدارة الحساب</small><h2 id={`user-sub-title-${userId}`}>{displayName}</h2></div><button type="button" aria-label="إغلاق" disabled={saving} onClick={() => setOpen(false)}><X size={19} /></button></header>
        {loading ? <p className="admin-user-sub-state"><LoaderCircle className="admin-user-sub-spin" size={19} /> جارٍ تحميل بيانات الاشتراك…</p> : <>
          {error && <p className="admin-user-sub-error" role="alert">{error}</p>}
          {notice && <p className="admin-user-sub-success" role="status">{notice}</p>}
          <article className="admin-user-sub-current"><span className="admin-user-sub-icon"><BadgeCheck size={19} /></span><div><small>الاشتراك الحالي</small>{subscription ? <><b>{plans.find((plan) => plan.plan_key === subscription.plan_key)?.name || subscription.plan_key}</b><span>{subscription.status === "active" ? "نشط" : subscription.status === "cancelled" ? "ملغى" : "غير نشط / منتهي"} · ينتهي {new Date(subscription.ends_at).toLocaleDateString("ar")}</span></> : <b>لا يوجد اشتراك حساب مسجل</b>}</div></article>
          {!editable && <p className="admin-user-sub-error" role="note">تحتاج إلى صلاحية «إدارة أسعار الخطط والأكواد» لتعديل الاشتراكات. يمكنك الاطلاع على حالته الحالية فقط.</p>}
          <div className="admin-user-sub-form">
            <label>الخطة<select value={planKey} onChange={(event) => setPlanKey(event.target.value)} disabled={!editable || !plans.length || saving}><option value="">اختر خطة حساب</option>{plans.map((plan) => <option key={plan.plan_key} value={plan.plan_key}>{plan.name}</option>)}</select></label>
            <label>المدة بالأيام<input type="number" min="1" max="3650" value={days} onChange={(event) => setDays(event.target.value)} disabled={!editable || saving} inputMode="numeric" /></label>
          </div>
          <div className="admin-user-sub-actions"><button type="button" disabled={!editable || saving || !planKey || !/^\d+$/.test(days) || Number(days) < 1 || Number(days) > 3650} onClick={() => void save({ action: "grant", plan_key: planKey, duration_days: Number(days) })}>{saving ? "جارٍ الحفظ…" : "تفعيل / تمديد الاشتراك"}</button>{editable && subscription && subscription.status === "active" && <button className="admin-user-sub-revoke" type="button" disabled={saving} onClick={() => { if (window.confirm(`إلغاء اشتراك ${displayName}؟ سيتم تسجيل العملية في سجل الإدارة.`)) void save({ action: "revoke" }); }}>إلغاء الاشتراك</button>}</div>
          <p className="admin-user-sub-foot"><CalendarClock size={14} /> المنح الإداري يفعّل اشتراك الحساب المحدد للمدة المختارة ويُسجّل في سجل التدقيق. لا يُجري أي خصم مالي.</p>
        </>}
      </section>
    </div>}
  </>;
}
