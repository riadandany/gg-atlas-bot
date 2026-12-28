import { Plus } from "lucide-react";
import { BorderBeam } from "@/components/magicui/border-beam";
import type { GuildSummary } from "@/lib/atlasAuth";
import "@/styles/welcome.css";

const invite = "https://discord.com/oauth2/authorize?client_id=1584606026991403131&permissions=8&integration_type=0&scope=bot";

export default function DashboardWelcome({ name }: { name: string; guilds?: GuildSummary[] }) {
  const hour = new Date().getHours();
  return <>
    <section className="atlas-welcome">
      <h1>{hour >= 5 && hour < 12 ? "صباح الخير" : "مساء الخير"} يا <bdi>{name}</bdi></h1>
      <p>اختر سيرفرك وابدأ منه.</p>
      <div className="atlas-welcome-actions">
        <a className="atlas-welcome-add" href={invite} target="_blank" rel="noreferrer"><Plus size={17} /> ضيف البوت لسيرفر</a>
      </div>
      <BorderBeam size={110} duration={8} borderWidth={2} />
    </section>
    <div id="guilds" />
  </>;
}
