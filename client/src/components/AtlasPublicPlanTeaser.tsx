import { useEffect, useState } from "react";
import { ArrowUpLeft } from "lucide-react";
import { Link } from "wouter";

type Plan = { plan_key: string; name: string; price_cents: number; currency: string; is_active: boolean };
function formatPrice(plan: Plan) { if (plan.price_cents === 0) return "مجانية"; try { return new Intl.NumberFormat("ar", { style: "currency", currency: plan.currency || "USD", maximumFractionDigits: 2 }).format(plan.price_cents / 100); } catch { return `${(plan.price_cents / 100).toFixed(2)} ${plan.currency || ""}`; } }
export default function AtlasPublicPlanTeaser() {
  const [plans, setPlans] = useState<Plan[]>([]);
  useEffect(() => { let alive = true; void fetch("/api/atlas/public/plans", { cache: "no-store" }).then((response) => response.ok ? response.json() : []).then((result: unknown) => { if (alive && Array.isArray(result)) setPlans((result as Plan[]).filter((plan) => plan?.is_active === true)); }).catch(() => { if (alive) setPlans([]); }); return () => { alive = false; }; }, []);
  const visible = plans.slice(0, 2);
  return <section className="atlas-plan-teaser" aria-labelledby="atlas-plan-teaser-title"><div><p>خطط ATLAS</p><h2 id="atlas-plan-teaser-title">ابدأ بما يلائم مجتمعك</h2><span>{visible.length ? visible.map((plan) => `${plan.name} · ${formatPrice(plan)}`).join("  —  ") : "استكشف الخطط المنشورة حالياً"}</span></div><Link href="/subscriptions">كل تفاصيل الخطط <ArrowUpLeft size={16}/></Link></section>;
}
