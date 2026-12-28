import { BadgeCheck, Bot, Crown, LayoutDashboard, PanelsTopLeft, ShoppingBag } from "lucide-react";
import { Link } from "wouter";

export type AtlasNavKey = "servers" | "templates" | "subscriptions" | "store" | "redeem" | "features";

const items = [
  { id: "servers" as const, href: "/dashboard", label: "سيرفراتي", Icon: LayoutDashboard },
  { id: "templates" as const, href: "/templates", label: "القوالب", Icon: PanelsTopLeft },
  { id: "subscriptions" as const, href: "/subscriptions", label: "الاشتراكات", Icon: Crown },
  { id: "store" as const, href: "/store", label: "المتجر", Icon: ShoppingBag },
  { id: "redeem" as const, href: "/redeem", label: "استرداد مكافأة", Icon: BadgeCheck },
  { id: "features" as const, href: "/features", label: "المزايا", Icon: Bot },
];

export default function AtlasBottomNav({ active, onRedeem }: { active: AtlasNavKey; onRedeem?: () => void }) {
  return <nav className="atlas-site-bottom-nav" aria-label="التنقل الرئيسي" dir="rtl">
    {items.map(({ id, href, label, Icon }) => <Link
      key={id}
      href={href}
      aria-current={active === id ? "page" : undefined}
      onClick={id === "redeem" && onRedeem ? (event) => { event.preventDefault(); onRedeem(); } : undefined}
    ><Icon size={19} aria-hidden="true"/><span>{label}</span></Link>)}
  </nav>;
}
