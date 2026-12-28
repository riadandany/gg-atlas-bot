import { lazy, Suspense } from "react";
import { Route, Switch, useLocation } from "wouter";
import NotFound from "@/pages/NotFound";
import { AtlasClickSoundService } from "@/components/AtlasClickSound";
import AuthCallback, { isAuthReturn } from "@/components/AuthCallback";
import MaintenanceGate from "@/components/MaintenanceGate";
import "@/styles/publicPages.css";
import AtlasBottomNav, { type AtlasNavKey } from "@/components/AtlasBottomNav";
import "@/styles/atlasNavigation.css";
import "@/styles/atlasLayoutPolish.css";

const Home = lazy(() => import("@/pages/Home"));
const Features = lazy(() => import("@/pages/Features"));
const Subscriptions = lazy(() => import("@/pages/Subscriptions"));
const Templates = lazy(() => import("@/pages/Templates"));
const Status = lazy(() => import("@/pages/Status"));
const Gallery = lazy(() => import("@/pages/Gallery"));
const Team = lazy(() => import("@/pages/Team"));
const TeamProfile = lazy(() => import("@/pages/Team").then((module) => ({ default: module.TeamProfile })));
const AtlasAdmin = lazy(() => import("@/pages/AtlasAdmin"));
const Store = lazy(() => import("@/pages/Store"));
const AnnouncementBar = lazy(() => import("@/components/AnnouncementBar"));
const Dashboard = lazy(() => import("@/pages/Dashboard").then((module) => ({ default: module.Dashboard })));
const GuildDashboard = lazy(() => import("@/pages/Dashboard").then((module) => ({ default: module.GuildDashboard })));
const RedeemCode = lazy(() => import("@/pages/Dashboard").then((module) => ({ default: module.RedeemCode })));

function PageLoading() {
  return <main aria-live="polite" style={{ minHeight: "100vh", display: "grid", placeItems: "center", background: "#f8f7f3", color: "#514c40", fontFamily: "Cairo, sans-serif" }}>جارٍ فتح صفحة ATLAS…</main>;
}

function SiteNavigation() {
  const [location] = useLocation();
  if (location === "/" || location.startsWith("/admin") || location === "/404") return null;
  const active: AtlasNavKey = location.startsWith("/dashboard") ? "servers"
    : location.startsWith("/templates") ? "templates"
    : location.startsWith("/subscriptions") ? "subscriptions"
    : location.startsWith("/store") ? "store"
    : location.startsWith("/redeem") ? "redeem" : "features";
  return <AtlasBottomNav active={active}/>;
}

export default function App() {
  return <><AtlasClickSoundService/><Suspense fallback={<PageLoading />}>
    <MaintenanceGate><Suspense fallback={null}><AnnouncementBar /></Suspense><Switch>
      <Route path="/">{() => isAuthReturn() ? <AuthCallback/> : <Home/>}</Route>
      <Route path="/features" component={Features} />
      <Route path="/subscriptions" component={Subscriptions} />
      <Route path="/store" component={Store} />
      <Route path="/templates" component={Templates} />
      <Route path="/status" component={Status} />
      <Route path="/gallery" component={Gallery} />
      <Route path="/team" component={Team} />
      <Route path="/u/:slug" component={TeamProfile} />
      <Route path="/admin/:tab?" component={AtlasAdmin} />
      <Route path="/dashboard/servers/:guildId/:page?" component={GuildDashboard} />
      <Route path="/dashboard" component={Dashboard} />
      <Route path="/redeem" component={RedeemCode} />
      <Route path="/404" component={NotFound} />
      <Route component={NotFound} />
    </Switch><SiteNavigation/></MaintenanceGate>
  </Suspense></>;
}
