import { lazy, Suspense } from "react";
import { Redirect, Route, Switch, useLocation } from "wouter";
import NotFound from "@/pages/NotFound";
import { AtlasClickSoundService } from "@/components/AtlasClickSound";
import AuthCallback, { isAuthReturn } from "@/components/AuthCallback";
import MaintenanceGate from "@/components/MaintenanceGate";
import "@/styles/publicPages.css";
import AtlasBottomNav, { type AtlasNavKey } from "@/components/AtlasBottomNav";
import "@/styles/atlasNavigation.css";
import "@/styles/atlasLayoutPolish.css";

const Home = lazy(() => import("@/pages/Home"));
const Subscriptions = lazy(() => import("@/pages/Subscriptions"));
const Templates = lazy(() => import("@/pages/Templates"));
const Help = lazy(() => import("@/pages/Help"));
const Status = lazy(() => import("@/pages/Status"));
const Gallery = lazy(() => import("@/pages/Gallery"));
const Team = lazy(() => import("@/pages/Team"));
const TeamProfile = lazy(() => import("@/pages/Team").then((module) => ({ default: module.TeamProfile })));
const AtlasAdmin = lazy(() => import("@/pages/AtlasAdmin"));
const Store = lazy(() => import("@/pages/Store"));
const AnnouncementBar = lazy(() => import("@/components/AnnouncementBar"));
const Dashboard = lazy(() => import("@/pages/Dashboard").then((module) => ({ default: module.Dashboard })));
const GuildDashboard = lazy(() => import("@/pages/Dashboard").then((module) => ({ default: module.GuildDashboard })));
const GuildSitePage = lazy(() => import("@/pages/GuildSitePage"));

function PageLoading() {
  return <main aria-live="polite" style={{ minHeight: "100vh", display: "grid", placeItems: "center", background: "#f8f7f3", color: "#514c40", fontFamily: "Cairo, sans-serif" }}>جارٍ فتح صفحة ATLAS…</main>;
}

function SiteNavigation() {
  const [location] = useLocation();
  if (location === "/" || location.startsWith("/admin") || location === "/404" || /^\/dashboard\/servers(?:\/|$)/.test(location) || /^\/s(?:\/|$)/.test(location)) return null;
  const active: AtlasNavKey = location.startsWith("/dashboard") ? "servers"
    : location.startsWith("/templates") ? "templates"
    : location.startsWith("/subscriptions") ? "subscriptions"
    : location.startsWith("/help") ? "help"
    : "store";
  return <AtlasBottomNav active={active}/>;
}

export default function App() {
  return <><AtlasClickSoundService/><Suspense fallback={<PageLoading />}>
    <MaintenanceGate><Suspense fallback={null}><AnnouncementBar /></Suspense><Switch>
      <Route path="/">{() => isAuthReturn() ? <AuthCallback/> : <Home/>}</Route>
      <Route path="/features">{() => <Redirect to="/subscriptions"/>}</Route>
      <Route path="/subscriptions" component={Subscriptions} />
      <Route path="/store" component={Store} />
      <Route path="/templates" component={Templates} />
      <Route path="/help" component={Help} />
      <Route path="/status" component={Status} />
      <Route path="/gallery" component={Gallery} />
      <Route path="/team" component={Team} />
      <Route path="/u/:slug" component={TeamProfile} />
      <Route path="/s/:slug" component={GuildSitePage} />
      <Route path="/admin/:tab?" component={AtlasAdmin} />
      <Route path="/dashboard/servers/:guildId/:page?" component={GuildDashboard} />
      <Route path="/dashboard" component={Dashboard} />
      <Route path="/redeem">{() => <Redirect to="/store"/>}</Route>
      <Route path="/404" component={NotFound} />
      <Route component={NotFound} />
    </Switch><SiteNavigation/></MaintenanceGate>
  </Suspense></>;
}
