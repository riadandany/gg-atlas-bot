import { Plus, RefreshCw } from "lucide-react";
import { BorderBeam } from "@/components/magicui/border-beam";
import { NumberTicker } from "@/components/magicui/number-ticker";
import type { GuildSummary } from "@/lib/atlasAuth";
import "@/styles/welcome.css";

const invite = "https://discord.com/oauth2/authorize?client_id=1584606026991403131&permissions=8&integration_type=0&scope=bot";

export default function DashboardWelcome({ name, guilds, plan, loading, onRefresh }: { name: string; guilds: GuildSummary[]; plan?: string; loading: boolean; onRefresh: () => void }) {
  const hour = new Date().getHours();
  const managed = guilds.filter((g) => g.can_manage);
  const withBot = managed.filter((g) => g.atlas_bot_presence === "present");
  const members = withBot.reduce((sum, g) => sum + (g.approximate_member_count || 0), 0);
  const stats: Array<[string, number | string]> = [["سيرفرات تديرها", managed.length], ["البوت مضاف فيها", withBot.length], ["أعضاء سيرفراتك", members || "—"], ["خطتك", plan || "—"]];
  return <>
    <section className="atlas-welcome">
      <h1>{hour >= 5 && hour < 12 ? "صباح الخير" : "مساء الخير"} يا <bdi>{name}</bdi></h1>
      <p>اختر سيرفرك وابدأ منه.</p>
      <div className="atlas-welcome-actions">
        <a className="atlas-welcome-add" href={invite} target="_blank" rel="noreferrer"><Plus size={17} /> ضيف البوت لسيرفر</a>
        <button type="button" disabled={loading} onClick={onRefresh}><RefreshCw size={15} /> تحديث</button>
      </div>
      <BorderBeam size={110} duration={8} borderWidth={2} />
    </section>
    <dl className="atlas-stats">{stats.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{typeof value === "number" && value > 0 ? <NumberTicker value={value} /> : value}</dd></div>)}</dl>
    <div id="guilds" />
  </>;
}
