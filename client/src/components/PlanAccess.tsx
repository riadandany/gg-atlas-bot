import { useEffect, useState, type ReactNode } from "react";
import { Check, Lock } from "lucide-react";
import { publicSettingsToRecord } from "@/lib/maintenance";
import { ACCESS_PAGES, PLAN_LABELS, parseRules, type PlanNeed } from "../../../shared/planAccess";

const needs = Object.keys(PLAN_LABELS) as PlanNeed[];

export function PlanAccessPanel({ value, onChange, onSave, saving }: { value: string; onChange: (value: string) => void; onSave: () => void; saving: boolean }) {
  const rules = parseRules(value);
  const set = (key: string, need: string) => {
    const next = { ...rules, [key]: need as PlanNeed };
    if (need === "free") delete next[key];
    onChange(JSON.stringify(next));
  };
  const picker = (key: string, label: string) => <label key={key} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, padding: "8px 0" }}>
    <span>{label}</span>
    <select value={rules[key] || "free"} onChange={(e) => set(key, e.target.value)} style={{ minWidth: 130, minHeight: 40 }}>{needs.map((n) => <option key={n} value={n}>{PLAN_LABELS[n]}</option>)}</select>
  </label>;
  return <div className="admin-card">
    <p>حدد الاشتراك المطلوب لكل صفحة، أو لكل ميزة داخلها. الترتيب: Poster ثم Premium ثم Ultra Max، وكل اشتراك أعلى يفتح ما تحته تلقائياً.</p>
    {ACCESS_PAGES.map((page) => <details key={page.id} style={{ borderTop: "1px solid #8884", padding: "6px 0" }}>
      <summary style={{ cursor: "pointer", padding: "8px 0" }}><b>{page.label}</b> — {PLAN_LABELS[rules[page.id] || "free"]}</summary>
      {picker(page.id, "الصفحة كاملة")}
      {page.fields.map((f) => picker(f.key, f.label))}
    </details>)}
    <button type="button" onClick={onSave} disabled={saving}>حفظ إعدادات الاشتراكات</button>
  </div>;
}

const inert = (el: HTMLDivElement | null) => el?.setAttribute("inert", "");

function PlanActions({ discord }: { discord: string }) {
  return <p className="plan-actions">
    <a href="/subscriptions?redeem=1">تفعيل رمز</a>
    {/^https:\/\//.test(discord) && <a href={discord} target="_blank" rel="noreferrer">طلب الاشتراك</a>}
  </p>;
}

/** Shows the locked content (scrollable, not editable) with a lock on top. */
export function PlanLock({ need, discord, children }: { need?: PlanNeed; discord: string; children?: ReactNode }) {
  if (!need) return <>{children}</>;
  return <div className="plan-lock">
    <div className="plan-lock-preview" ref={inert}>{children}</div>
    <div className="plan-lock-cover"><div className="plan-lock-badge">
      <Lock size={28} aria-hidden="true" />
      <b>تفتح بعد الاشتراك في {PLAN_LABELS[need]}</b>
      <PlanActions discord={discord} />
    </div></div>
  </div>;
}

export function PlanPageGate({ need, discord, title, features, onBack, children }: { need: PlanNeed; discord: string; title: string; features: string[]; onBack: () => void; children: ReactNode }) {
  return <>
    <div className="plan-lock-preview" ref={inert}>{children}</div>
    <div className="plan-modal" role="dialog" aria-modal="true" aria-label={title}><div className="plan-modal-box">
      <Lock size={34} aria-hidden="true" />
      <h3>{title}</h3>
      <p>اشترك في {PLAN_LABELS[need]} أو أعلى لفتح هذه الصفحة المميزة.</p>
      {features.length > 0 && <ul>{features.map((f) => <li key={f}><Check size={16} aria-hidden="true" />{f}</li>)}</ul>}
      <PlanActions discord={discord} />
      <button type="button" onClick={onBack}>رجوع</button>
    </div></div>
  </>;
}

/** "Request a subscription" link, using the Discord server saved in the admin settings. */
export function RequestPlanLink() {
  const [url, setUrl] = useState("");
  useEffect(() => {
    void fetch("/api/atlas/public").then((r) => r.json())
      .then((d) => setUrl(String((publicSettingsToRecord(d.settings) as Record<string, unknown>).discord_server_url || "")))
      .catch(() => {});
  }, []);
  return /^https:\/\//.test(url) ? <a href={url} target="_blank" rel="noreferrer" style={{ display: "block", textAlign: "center", padding: 12 }}>طلب الاشتراك من سيرفر Discord ↗</a> : null;
}
