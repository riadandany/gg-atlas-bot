import { Plus, Trash2 } from "lucide-react";
import MessageEditor from "@/components/MessageEditor";
import Select from "@/components/Select";
import type { Resources } from "@/components/DiscordSelect";
import type { Field } from "../../../../shared/botSettings";

type Rule = { trigger: string; reply: string; exact: boolean };
export const asRules = (value: unknown): Rule[] => (Array.isArray(value) ? (value as Rule[]) : []);
const TYPES: Record<string, number[]> = { channel: [0, 5], voice: [2], category: [4] };
const MARKS: Record<string, string> = { channel: "# ", voice: "🔊 ", category: "📁 ", role: "@ " };

export function Switch({ checked, label, disabled, onChange }: { checked: boolean; label: string; disabled?: boolean; onChange: (v: boolean) => void }) {
  return <button type="button" role="switch" className="ax-switch" aria-checked={checked} aria-label={label} disabled={disabled} onClick={() => onChange(!checked)}><i /></button>;
}

function Replies({ rules, max, disabled, onChange }: { rules: Rule[]; max: number; disabled: boolean; onChange: (v: Rule[]) => void }) {
  const edit = (i: number, patch: Partial<Rule>) => onChange(rules.map((r, n) => (n === i ? { ...r, ...patch } : r)));
  return <div className="ax-rules">
    {!rules.length && <p className="ax-hint">لا توجد ردود بعد. أضف كلمة والرد الذي يرسله البوت عليها.</p>}
    {rules.map((rule, i) => <div className="ax-rule" key={i}>
      <input aria-label="الكلمة" placeholder="عندما يكتب العضو…" maxLength={100} value={rule.trigger} disabled={disabled} onChange={(e) => edit(i, { trigger: e.target.value })} />
      <button type="button" className="ax-icon" aria-label="حذف القاعدة" disabled={disabled} onClick={() => onChange(rules.filter((_, n) => n !== i))}><Trash2 size={16} /></button>
      <textarea aria-label="الرد" placeholder="يرد البوت بـ…" rows={2} maxLength={1800} value={rule.reply} disabled={disabled} onChange={(e) => edit(i, { reply: e.target.value })} />
      <label className="ax-check"><input type="checkbox" checked={rule.exact} disabled={disabled} onChange={(e) => edit(i, { exact: e.target.checked })} /> مطابقة كاملة فقط</label>
    </div>)}
    <button type="button" className="ax-ghost" disabled={disabled || rules.length >= max} onClick={() => onChange([...rules, { trigger: "", reply: "", exact: false }])}><Plus size={16} /> إضافة رد</button>
  </div>;
}

export function FieldControl({ field, value, resources, server, disabled, onChange }: { field: Field; value: unknown; resources: Resources | null; server: string; disabled: boolean; onChange: (v: unknown) => void }) {
  const hint = field.hint && <small className="ax-hint">{field.hint}</small>;
  if (field.type === "toggle") return <div className="ax-row"><span><b>{field.label}</b>{hint}</span><Switch label={field.label} checked={Boolean(value)} disabled={disabled} onChange={onChange} /></div>;
  if (field.type === "replies") return <Replies rules={asRules(value)} max={field.max!} disabled={disabled} onChange={onChange} />;
  if (field.type === "textarea") return <div className="ax-field"><MessageEditor label={field.label} value={String(value ?? "")} variables={field.vars} server={server} emojis={resources?.emojis} onChange={onChange} />{hint}</div>;
  if (field.type === "list") return <label className="ax-field"><span>{field.label}</span><textarea dir="ltr" rows={3} disabled={disabled} value={(Array.isArray(value) ? value : []).join("\n")} onChange={(e) => onChange(e.target.value.split("\n"))} />{hint}</label>;
  if (field.type === "number") return <label className="ax-field"><span>{field.label}</span><input type="number" inputMode="numeric" min={field.min} max={field.max} disabled={disabled} value={value === "" || value == null ? "" : Number(value)} onChange={(e) => onChange(e.target.value === "" ? "" : Number(e.target.value))} /><small className="ax-hint">من {field.min} إلى {field.max}</small></label>;
  const options: string[][] = field.type === "select" ? field.options!
    : field.type === "role" ? (resources?.roles || []).map((r) => [r.id, MARKS.role + r.name])
    : (resources?.channels || []).filter((c) => TYPES[field.type].includes(c.type)).map((c) => [c.id, MARKS[field.type] + c.name]);
  const current = String(value ?? "");
  const choices = [
    ...(field.type !== "select" ? [{ value: "", label: "بدون" }] : []),
    ...(current && !options.some(([id]) => id === current) ? [{ value: current, label: current }] : []),
    ...options.map(([value, label]) => ({ value, label })),
  ];
  return <div className="ax-field"><span>{field.label}</span>
    <Select label={field.label} disabled={disabled || (field.type !== "select" && !resources)} value={current} options={choices} placeholder={resources || field.type === "select" ? "بدون" : "جارٍ تحميل القائمة…"} onChange={(v) => onChange(v || null)} />
    {hint}</div>;
}
