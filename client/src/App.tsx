import { Route, Switch } from "wouter";
import Home from "@/pages/Home";
import AtlasAdmin from "@/pages/AtlasAdmin";
import { Dashboard, GuildDashboard, RedeemCode } from "@/pages/Dashboard";
import NotFound from "@/pages/NotFound";

export default function App() {
  return <Switch>
    <Route path="/" component={Home} />
    <Route path="/admin" component={AtlasAdmin} />
    <Route path="/dashboard/servers/:guildId" component={GuildDashboard} />
    <Route path="/dashboard" component={Dashboard} />
    <Route path="/redeem" component={RedeemCode} />
    <Route path="/404" component={NotFound} />
    <Route component={NotFound} />
  </Switch>;
}
