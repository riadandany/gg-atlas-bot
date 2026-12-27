import { useCallback, useEffect, useState } from "react";
import { Link } from "wouter";
import { ArrowUpLeft, BadgeCheck, Bot, CircleAlert, Gift, LoaderCircle, RefreshCw } from "lucide-react";
import { RedeemCodeDialog, useAtlasSession } from "@/pages/Dashboard";
import { applySavedAtlasTheme, atlasAccountRequest } from "@/lib/atlasAuth";
import "@/styles/publicPages.css";

type Plan = {
  plan_key: string;
  name: string;
  description?: string;
  price_cents: number;
  currency: string;
  billing_interval: string;
  is_active: boolean;
  scope?: string;
  page_entitlements?: string[];
  feature_entitlements?: string[];
  poster?: boolean;
};
type AccountSubscription = { plan_key: string; name: string; status: string; starts_at: string | null; ends_at: string | null };

function price(plan: Plan) {
  if (plan.price_cents === 0) return "مجانية";
  try {
    return new Intl.NumberFormat("ar", { style: "currency", currency: plan.currency || "USD", minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(plan.price_cents / 100);
  } catch {
    return `${(plan.price_cents / 100).toFixed(2)} ${plan.currency || ""}`;
  }
}
function interval(value: string) {
  const labels: Record<string, string> = { month: "شهرياً", monthly: "شهرياً", year: "سنوياً", yearly: "سنوياً", week: "أسبوعياً", one_time: "دفعة واحدة", lifetime: "دائمة" };
  return labels[value] || value || "دون دورة فوترة محددة";
}
function readable(value: string) { return value.replace(/[_-]+/g, " "); }

export default function Subscriptions() {
  const auth = useAtlasSession();
  const [plans, setPlans] = useState<Plan[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [redeemOpen, setRedeemOpen] = useState(false);
  const [accountPlan, setAccountPlan] = useState<AccountSubscription | null>(null);
  const [accountPlanLoading, setAccountPlanLoading] = useState(true);
  const [accountPlanError, setAccountPlanError] = useState("");

  const load = async () => {
    setLoading(true); setError("");
    try {
      const response = await fetch("/api/atlas/public/plans", { cache: "no-store" });
      if (!response.ok) throw new Error("تعذر تحميل الخطط المنشورة حالياً.");
      const contentType = response.headers.get("content-type") || "";
      if (!contentType.toLowerCase().includes("application/json")) throw new Error("تعذر قراءة بيانات الخطط المنشورة حالياً. حاول إعادة المحاولة لاحقاً.");
      const result: unknown = await response.json().catch(() => null);
      if (!Array.isArray(result)) throw new Error("وصلت استجابة خطط غير متوقعة.");
      setPlans((result as Plan[]).filter((plan) => plan && plan.is_active === true));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "تعذر تحميل الخطط.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    applySavedAtlasTheme();
    void load();
    if (new URLSearchParams(window.location.search).get("redeem") === "1") setRedeemOpen(true);
  }, []);

  const refreshAccountPlan = useCallback(async () => {
    if (auth.loading) return;
    if (!auth.session) {
      setAccountPlan(null);
      setAccountPlanError("");
      setAccountPlanLoading(false);
      return;
    }
    setAccountPlanLoading(true);
    setAccountPlanError("");
    try {
      const current = await atlasAccountRequest<AccountSubscription>("/api/atlas/dashboard/subscription", auth.session);
      setAccountPlan(current);
    } catch (cause) {
      setAccountPlan(null);
      setAccountPlanError(cause instanceof Error ? cause.message : "تعذر التحقق من اشتراك حسابك.");
    } finally {
      setAccountPlanLoading(false);
    }
  }, [auth.loading, auth.session]);

  useEffect(() => { void refreshAccountPlan(); }, [refreshAccountPlan]);

  const closeRedeem = useCallback(() => {
    setRedeemOpen(false);
    const query = new URLSearchParams(window.location.search);
    query.delete("redeem");
    const next = `${window.location.pathname}${query.toString() ? `?${query.toString()}` : ""}${window.location.hash}`;
    window.history.replaceState(window.history.state, "", next);
  }, []);

  return <main className="atlas-public-page" dir="rtl">
    <header className="public-topbar"><Link href="/" className="public-brand"><img src="/media/atlas/atlas-orbit.webp" alt=""/> ATLAS <span>BOT</span></Link><nav aria-label="التنقل الرئيسي"><Link href="/features">المزايا</Link><Link href="/subscriptions" aria-current="page">الاشتراكات</Link><Link href="/team">الفريق</Link><Link href="/">الرئيسية</Link></nav></header>
    <section className="public-hero public-subscription-hero">
      <div className="public-hero-copy">
        <p className="public-eyebrow">خطط ATLAS المنشورة</p>
        <h1>اختر ما يناسب<br/>احتياجك.</h1>
        <p>تفاصيل واضحة عن كل خطة ونطاق تطبيقها ومزاياها، كما هي محفوظة في بيانات ATLAS.</p>
        <p className="public-payment-warning"><CircleAlert size={17}/> كل مستخدم يبدأ بخطة Free. الترقية متاحة عبر أكواد الهدايا فقط حالياً؛ الدفع الإلكتروني غير مفعّل.</p>
        <button className="public-button public-start-button" type="button" onClick={() => setRedeemOpen(true)}>ابدأ الآن <ArrowUpLeft size={17}/></button>
      </div>
      <div className="public-orbit-scene" aria-hidden="true"><div className="public-orbit-ring public-orbit-ring--one"/><div className="public-orbit-ring public-orbit-ring--two"/><img src="/media/atlas/subscription-orbit.jpg" alt=""/></div>
    </section>
    <section className="public-section public-plans-section" aria-labelledby="plans-title">
      <div className="public-section-heading"><p className="public-eyebrow">الخطط المتاحة الآن</p><h2 id="plans-title">تفاصيل كل خطة</h2><p>تظهر الأسعار والاستحقاقات من بيانات الخطة. لا يوجد شراء إلكتروني في الوقت الحالي.</p></div>
      {loading ? <p className="public-state" role="status"><LoaderCircle className="public-spinner" size={19}/> جارٍ تحميل الخطط…</p>
        : error ? <div className="public-state public-state--error" role="alert"><p>{error}</p><button className="public-button public-button--quiet" onClick={() => void load()}><RefreshCw size={16}/> إعادة المحاولة</button></div>
        : plans.length === 0 ? <p className="public-state">لا توجد خطط نشطة منشورة حالياً.</p>
        : <div className="public-plan-grid">{plans.map((plan) => {
          const guild = plan.scope === "guild";
          const poster = plan.scope === "user" && (plan.poster || /poster/i.test(plan.plan_key));
          const isCurrentPlan = !!accountPlan && accountPlan.plan_key.trim().toLowerCase() === plan.plan_key.trim().toLowerCase();
          const pages = Array.isArray(plan.page_entitlements) ? plan.page_entitlements : [];
          const features = Array.isArray(plan.feature_entitlements) ? plan.feature_entitlements : [];
          return <article className="public-plan-card" key={plan.plan_key}>
            <div className="public-plan-top"><span className="public-scope"><Bot size={15}/>{guild ? "خطة سيرفر" : plan.scope === "user" ? "خطة حساب · جميع السيرفرات" : `النطاق: ${plan.scope || "غير محدد"}`}</span><BadgeCheck size={20} aria-label="خطة نشطة"/></div>
            <h3>{plan.name}</h3>
            <div className="public-price">{price(plan)}{plan.price_cents > 0 && <small> · {interval(plan.billing_interval)}</small>}</div>
            <p className="public-plan-key" dir="ltr">{plan.plan_key}</p>
            <p className="public-plan-description">{plan.description?.trim() || "لم يُضف وصف تفصيلي لهذه الخطة بعد."}</p>
            <div className="public-plan-meta"><span>{guild ? "مرتبطة بسيرفر Discord" : poster ? "مرتبطة بحساب Discord ومنشور Poster" : "مرتبطة بحساب المستخدم"}</span><span>{plan.price_cents === 0 ? "لا تتطلب دفعاً" : "السعر معلَن؛ الدفع غير متاح"}</span></div>
            {(pages.length > 0 || features.length > 0) ? <div className="public-entitlements">
              {pages.length > 0 && <div><b>استحقاقات الصفحات</b><ul>{pages.map((value) => <li key={`p-${value}`}>{readable(value)}</li>)}</ul></div>}
              {features.length > 0 && <div><b>مزايا الخطة</b><ul>{features.map((value) => <li key={`f-${value}`}>{readable(value)}</li>)}</ul></div>}
            </div> : <p className="public-no-entitlements">لم تُسجّل مزايا تفصيلية لهذه الخطة بعد.</p>}
            {isCurrentPlan ? <div className="public-plan-action public-plan-current" role="status"><p><BadgeCheck size={17}/>{accountPlan.status === "active" ? "هذا الاشتراك مفعّل لديك حاليًا" : "هذه خطتك الحالية"}</p>{accountPlan.ends_at && accountPlan.status === "active" && <small>نشط حتى {new Date(accountPlan.ends_at).toLocaleDateString("ar")}</small>}</div>
              : guild ? <p className="public-plan-note">هذه الخطة مرتبطة بسيرفر. أكواد الترقية الظاهرة حالياً مخصصة لاشتراكات الحساب فقط.</p>
              : poster ? <p className="public-plan-note">استحقاق Poster مرتبط بحساب المستخدم وحالة المنشور؛ لا يُسترد ككود شراء.</p>
              : auth.session && (accountPlanLoading || accountPlanError) ? <div className="public-plan-action public-plan-check"><p role={accountPlanError ? "alert" : "status"}>{accountPlanError || "جارٍ التحقق من اشتراك حسابك…"}</p>{accountPlanError && <button className="public-button public-button--quiet" type="button" onClick={() => void refreshAccountPlan()}>إعادة التحقق</button>}</div>
              : plan.scope === "user" && plan.price_cents > 0 ? <div className="public-plan-action"><p><Gift size={16}/> ابدأ الترقية بإدخال رمز صالح؛ تُطبّق المزايا على جميع سيرفرات حسابك.</p><button className="public-button" type="button" onClick={() => setRedeemOpen(true)}>ابدأ الآن <ArrowUpLeft size={16}/></button></div>
              : <div className="public-plan-action"><p>حساب ATLAS جديد يبدأ بهذه الخطة المجانية.</p><Link className="public-button public-button--quiet" href="/dashboard">ابدأ مجاناً <ArrowUpLeft size={16}/></Link></div>}
          </article>;
        })}</div>}
    </section>
    <section className="public-notice"><div><CircleAlert size={22}/><h2>ملاحظة حول الدفع</h2></div><p>الخطط Free وPro وPro Max على مستوى الحساب وتُطبق على جميع سيرفراته. الترقية حالياً عبر رمز هدية صالح فقط، ولا يوجد دفع إلكتروني.</p></section>
    <footer className="public-footer"><Link href="/">ATLAS</Link><span>الخطط والأسعار من واجهة ATLAS العامة</span><Link href="/features">المزايا</Link></footer>
    <RedeemCodeDialog open={redeemOpen} onClose={closeRedeem} onRedeemed={() => { void refreshAccountPlan(); }}/>
  </main>;
}
