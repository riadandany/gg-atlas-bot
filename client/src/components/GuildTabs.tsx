import { useState, type ReactNode } from "react";
import "@/styles/guildTools.css";

export default function GuildTabs({ tabs }: { tabs: [string, ReactNode][] }) {
  const [active, setActive] = useState(0);
  const [seen, setSeen] = useState([0]); // a tab loads its data only once it is opened, then stays mounted
  return <div className="atlas-guild-tabs">
    <div role="tablist">{tabs.map(([label], i) => <button type="button" role="tab" key={label} aria-selected={i === active} onClick={() => { setActive(i); setSeen((s) => (s.includes(i) ? s : [...s, i])); }}>{label}</button>)}</div>
    {tabs.map(([label, node], i) => <div role="tabpanel" key={label} hidden={i !== active}>{seen.includes(i) ? node : null}</div>)}
  </div>;
}
