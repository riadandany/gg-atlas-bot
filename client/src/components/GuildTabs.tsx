import { createContext, useState, type ReactNode } from "react";
import "@/styles/guildTools.css";

/** Lets a panel jump to another tab, optionally to one section inside "كل الأنظمة". */
export const TabContext = createContext<{ open: (label: string, section?: string) => void; jump: { section: string; n: number } }>({ open: () => {}, jump: { section: "", n: 0 } });

export default function GuildTabs({ tabs }: { tabs: [string, ReactNode][] }) {
  const [active, setActive] = useState(0);
  const [seen, setSeen] = useState([0]); // a tab loads its data only once it is opened, then stays mounted
  const [jump, setJump] = useState({ section: "", n: 0 });
  const show = (i: number) => { setActive(i); setSeen((s) => (s.includes(i) ? s : [...s, i])); };
  const open = (label: string, section = "") => {
    show(Math.max(0, tabs.findIndex(([name]) => name === label)));
    setJump((j) => ({ section, n: j.n + 1 }));
    document.querySelector(".atlas-guild-tabs")?.scrollIntoView();
  };
  return <TabContext.Provider value={{ open, jump }}><div className="atlas-guild-tabs">
    <div role="tablist">{tabs.map(([label], i) => <button type="button" role="tab" key={label} aria-selected={i === active} onClick={() => show(i)}>{label}</button>)}</div>
    {tabs.map(([label, node], i) => <div role="tabpanel" key={label} hidden={i !== active}>{seen.includes(i) ? node : null}</div>)}
  </div></TabContext.Provider>;
}
