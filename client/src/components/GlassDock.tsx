import { Link, useLocation } from "wouter";
import { CreditCard, Home, LayoutDashboard, Sparkles, Users } from "lucide-react";
import "@/styles/glass.css";

const ITEMS = [["/", "الرئيسية", Home], ["/features", "المزايا", Sparkles], ["/subscriptions", "الاشتراكات", CreditCard], ["/team", "الفريق", Users], ["/dashboard", "لوحتي", LayoutDashboard]] as const;

/** Floating frosted-glass bottom bar on phones and public pages. */
export default function GlassDock() {
  const [path] = useLocation();
  // The admin and server panels bring their own navigation.
  if (path === "/admin" || path.startsWith("/dashboard/servers/")) return null;
  return <nav className="gd" aria-label="التنقل السفلي">
    {ITEMS.map(([href, label, Icon]) => { const active = href === "/team" ? path === "/team" || path.startsWith("/u/") : path === href; return <Link key={href} href={href} className={active ? "on" : ""} aria-current={active ? "page" : undefined} onClick={() => window.scrollTo(0, 0)}><Icon size={21} /><span>{label}</span></Link>; })}
  </nav>;
}
