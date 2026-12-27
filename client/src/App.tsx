import { lazy, Suspense } from "react";
import { Route, Switch } from "wouter";
import NotFound from "@/pages/NotFound";
import { AtlasClickSoundService } from "@/components/AtlasClickSound";
import MaintenanceGate from "@/components/MaintenanceGate";
import "@/styles/publicPages.css";
import GlassDock from "@/components/GlassDock";
import { applySavedAtlasTheme } from "@/lib/atlasAuth";

applySavedAtlasTheme();

const Home = lazy(() => import("@/pages/Home"));
const Features = lazy(() => import("@/pages/Features"));
const Subscriptions = lazy(() => import("@/pages/Subscriptions"));
const AtlasAdmin = lazy(() => import("@/pages/AtlasAdmin"));
const Dashboard = lazy(() => import("@/pages/Dashboard").then((module) => ({ default: module.Dashboard })));
const GuildDashboard = lazy(() => import("@/pages/Dashboard").then((module) => ({ default: module.GuildDashboard })));
const Team = lazy(() => import("@/pages/Team"));
const TeamProfile = lazy(() => import("@/pages/Team").then((module) => ({ default: module.TeamProfile })));
const RedeemCode = lazy(() => import("@/pages/Dashboard").then((module) => ({ default: module.RedeemCode })));

function PageLoading() {
  return <main aria-live="polite" style={{ minHeight: "100vh", display: "grid", placeItems: "center", background: "#f8f7f3", color: "#514c40", fontFamily: "Cairo, sans-serif" }}>جارٍ فتح صفحة ATLAS…</main>;
}

export default function App() {
  return <><AtlasClickSoundService/><Suspense fallback={<PageLoading />}>
    <MaintenanceGate><Switch>
      <Route path="/" component={Home} />
      <Route path="/features" component={Features} />
      <Route path="/subscriptions" component={Subscriptions} />
      <Route path="/team" component={Team} />
      <Route path="/u/:slug" component={TeamProfile} />
      <Route path="/admin" component={AtlasAdmin} />
      <Route path="/dashboard/servers/:guildId" component={GuildDashboard} />
      <Route path="/dashboard" component={Dashboard} />
      <Route path="/redeem" component={RedeemCode} />
      <Route path="/404" component={NotFound} />
      <Route component={NotFound} />
    </Switch><GlassDock /></MaintenanceGate>
  </Suspense></>;
}
