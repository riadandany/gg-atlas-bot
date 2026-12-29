import { CircleHelp, Crown, LayoutDashboard, PanelsTopLeft, ShoppingBag } from "lucide-react";
import { Link } from "wouter";

export type AtlasNavKey = "servers" | "templates" | "subscriptions" | "store" | "help";

const items = [
  { id: "servers" as const, href: "/dashboard", label: "سيرفراتي", Icon: LayoutDashboard },
  { id: "templates" as const, href: "/templates", label: "القوالب", Icon: PanelsTopLeft },
  { id: "subscriptions" as const, href: "/subscriptions", label: "الاشتراكات", Icon: Crown },
  { id: "store" as const, href: "/store", label: "المتجر", Icon: ShoppingBag },
  { id: "help" as const, href: "/help", label: "المساعدة", Icon: CircleHelp },
];

export default function AtlasBottomNav({ active }: { active: AtlasNavKey }) {
  return <nav className="atlas-site-bottom-nav" aria-label="التنقل الرئيسي" dir="rtl">
    {items.map(({ id, href, label, Icon }) => <Link
      key={id}
      href={href}
      aria-current={active === id ? "page" : undefined}
    ><Icon size={19} aria-hidden="true"/><span>{label}</span></Link>)}
  </nav>;
}
