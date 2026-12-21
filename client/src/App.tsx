import { Route, Switch } from "wouter";
import Home from "@/pages/Home";
import AtlasAdmin from "@/pages/AtlasAdmin";
import NotFound from "@/pages/NotFound";

export default function App() {
  return <Switch>
    <Route path="/" component={Home} />
    <Route path="/admin" component={AtlasAdmin} />
    <Route path="/404" component={NotFound} />
    <Route component={NotFound} />
  </Switch>;
}
