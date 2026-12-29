import React, { type FormEvent, type Dispatch, type SetStateAction } from "react";
import { Copy, Pause, Play, Archive } from "lucide-react";
import Select from "@/components/Select";

type Plan = { plan_key: string; name: string; scope: string; is_active: boolean };
type SubscriptionCode = { id: string; code_hint: string; plan_key: string; duration_days: number; valid_from: string; valid_until: string; max_uses: number; redeemed_count: number; is_active: boolean; created_at: string; can_copy_code: boolean };
type CodeForm = { plan_key: string; duration_days: string; valid_from: string; valid_until: string; max_uses: string };

type Props = {
  codeEligiblePlans: Plan[];
  codes: SubscriptionCode[];
  codeForm: CodeForm;
  setCodeForm: Dispatch<SetStateAction<CodeForm>>;
  generatedCode: string;
  loading: boolean;
  error: string;
  createSubscriptionCode: (event: FormEvent) => void;
  copyStoredCode: (id: string) => void;
  refresh: () => void;
  notify: (message: string) => void;
  setError: (message: string) => void;
  setCodeActive: (id: string, is_active: boolean) => void;
  archiveCode: (id: string) => void;
};

export default function SubscriptionCodeAdmin({ codeEligiblePlans, codes, codeForm, setCodeForm, generatedCode, loading, error, createSubscriptionCode, copyStoredCode, refresh, notify, setError, setCodeActive, archiveCode }: Props) {
  return <div className="admin-reward-subscription" data-testid="subscription-code-admin">
    <section className="admin-card">
      <header className="admin-subhead"><div><h2>إنشاء رمز اشتراك</h2><p>أصدر رمزاً لخطة حساب نشطة، أو انسخه لاحقاً من القائمة.</p></div></header>
      <form className="admin-code-form" onSubmit={createSubscriptionCode}>
        <div className="atlas-field"><span>الخطة (اشتراك حساب نشط)</span><Select label="الخطة" placeholder="اختر خطة" value={codeForm.plan_key} onChange={value => setCodeForm(current => ({ ...current, plan_key: value }))} options={codeEligiblePlans.map(plan => ({ value: plan.plan_key, label: plan.name }))}/></div>
        <label>المدة (أيام)<input type="number" min="1" required value={codeForm.duration_days} onChange={event => setCodeForm(current => ({ ...current, duration_days: event.target.value }))}/></label>
        <label>تاريخ البداية<input type="datetime-local" required value={codeForm.valid_from} onChange={event => setCodeForm(current => ({ ...current, valid_from: event.target.value }))}/></label>
        <label>تاريخ الانتهاء<input type="datetime-local" required value={codeForm.valid_until} onChange={event => setCodeForm(current => ({ ...current, valid_until: event.target.value }))}/></label>
        <label>الحد الأقصى<input type="number" min="1" required value={codeForm.max_uses} onChange={event => setCodeForm(current => ({ ...current, max_uses: event.target.value }))}/></label>
        <button type="submit" disabled={loading || !codeEligiblePlans.length || !codeForm.plan_key}>إنشاء الرمز</button>
      </form>
      {!codeEligiblePlans.length && <p className="admin-empty">لا توجد خطط حساب نشطة متاحة لرموز الاشتراك. فعّل خطة ذات نطاق user في إعدادات الخطط.</p>}
      {error && <div className="admin-error" role="alert">{error}</div>}
      {generatedCode && <div className="admin-generated-code" role="status"><div><b>رمز الاشتراك</b><p>تُحفظ نسخة مشفّرة على الخادم لتتمكن من إعادة نسخ الرمز من القائمة لاحقاً.</p><code dir="ltr">{generatedCode}</code></div><button type="button" onClick={async () => { try { await navigator.clipboard.writeText(generatedCode); notify("تم نسخ الرمز"); } catch { setError("تعذر النسخ تلقائياً؛ حدّد الرمز الظاهر وانسخه يدوياً."); } }}><Copy size={16}/> نسخ الرمز</button></div>}
    </section>
    <section className="admin-card">
      <header className="admin-subhead"><div><h2>رموز الاشتراك الصادرة</h2><p>لا يظهر الرمز الكامل في القائمة؛ استخدم زر النسخ بجانب الرمز عند الحاجة.</p></div><button type="button" onClick={refresh} disabled={loading}>تحديث القائمة</button></header>
      {loading ? <p className="admin-empty" role="status">جارٍ تحميل بيانات الاشتراكات…</p> : error ? <div className="admin-error" role="alert">{error}<button type="button" onClick={refresh}>إعادة المحاولة</button></div> : codes.length === 0 ? <p className="admin-empty">لا توجد رموز اشتراك حتى الآن. أنشئ رمزاً من النموذج أعلاه.</p> : <div className="admin-code-list" role="list">{codes.map(code => <article className="admin-code-row" key={code.id} role="listitem"><div><b dir="ltr">{code.code_hint}</b><span className={`admin-account-status ${!code.is_active || code.redeemed_count >= code.max_uses ? "inactive" : ""}`}>{!code.is_active ? "معطّل" : code.redeemed_count >= code.max_uses ? "مكتمل الاستخدام" : "نشط"}</span><p>الخطة: {code.plan_key} · المدة: {code.duration_days} يوم · الاستخدام: {code.redeemed_count}/{code.max_uses}</p></div><div><small>الصلاحية</small><p>{new Date(code.valid_from).toLocaleString("ar")} – {new Date(code.valid_until).toLocaleString("ar")}</p><small>أُنشئ: {new Date(code.created_at).toLocaleString("ar")}</small></div><div className="admin-code-actions">{code.is_active && code.redeemed_count < code.max_uses && <button type="button" onClick={() => { if (window.confirm("إيقاف هذا الرمز مؤقتاً؟ لن يمكن استرداده حتى تستأنفه.")) setCodeActive(code.id, false); }} disabled={loading} aria-label="إيقاف الرمز"><Pause size={15}/> إيقاف</button>}{!code.is_active && code.redeemed_count < code.max_uses && <button type="button" onClick={() => { if (window.confirm("استئناف هذا الرمز؟ سيصبح قابلاً للاسترداد مجدداً ضمن مدة صلاحيته.")) setCodeActive(code.id, true); }} disabled={loading} aria-label="استئناف الرمز"><Play size={15}/> استئناف</button>}{code.can_copy_code ? <button type="button" onClick={() => copyStoredCode(code.id)} disabled={loading}><Copy size={15}/> نسخ الرمز</button> : <small>رمز قديم؛ لا يمكن استرجاعه</small>}<button type="button" className="admin-code-archive" onClick={() => { if (window.confirm("أرشفة هذا الرمز؟ سيُمنع استرداده، وسيبقى سجل الاستردادات محفوظاً.")) archiveCode(code.id); }} disabled={loading} aria-label="حذف (أرشفة) الرمز"><Archive size={15}/> حذف</button></div></article>)}</div>}
    </section>
  </div>;
}
