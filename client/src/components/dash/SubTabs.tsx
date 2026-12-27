import { useState, type ReactNode } from "react";
import "@/styles/subtabs.css";

export function TabBar({ items, active, onSelect }: { items: string[]; active: number; onSelect: (index: number) => void }) {
  return <div className="sub-tabs" role="tablist">{items.map((label, i) => <button type="button" role="tab" key={label} aria-selected={i === active} onClick={() => onSelect(i)}>{label}</button>)}</div>;
}

/** One card at a time. Hidden panels stay mounted so unsaved work is not lost. */
export default function SubTabs({ tabs }: { tabs: { label: string; node: ReactNode }[] }) {
  const [active, setActive] = useState(0);
  const current = Math.min(active, tabs.length - 1);
  return <>
    {tabs.length > 1 && <TabBar items={tabs.map((t) => t.label)} active={current} onSelect={setActive} />}
    {tabs.map((tab, i) => <div key={tab.label} role="tabpanel" hidden={i !== current}>{tab.node}</div>)}
  </>;
}
