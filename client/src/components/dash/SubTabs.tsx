import { useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import "@/styles/subtabs.css";

export function TabBar({ items, active, onSelect }: { items: string[]; active: number; onSelect: (index: number) => void }) {
  return <div className="sub-tabs" role="tablist">{items.map((label, i) => <button type="button" role="tab" key={label} aria-selected={i === active} onClick={() => onSelect(i)}>{label}</button>)}</div>;
}

/** Collapsible list: one open section at a time instead of a wall of tabs. */
export default function SubTabs({ tabs }: { tabs: { label: string; node: ReactNode }[] }) {
  const [open, setOpen] = useState<string | null>(tabs[0]?.label ?? null);
  return <div className="lx-acc">
    {tabs.map((tab) => <div className={`lx-item${open === tab.label ? " is-open" : ""}`} key={tab.label}>
      <button type="button" className="lx-head" aria-expanded={open === tab.label} onClick={() => setOpen(open === tab.label ? null : tab.label)}>
        <span>{tab.label}</span><ChevronDown size={18} aria-hidden />
      </button>
      {open === tab.label && <div className="lx-body">{tab.node}</div>}
    </div>)}
  </div>;
}
