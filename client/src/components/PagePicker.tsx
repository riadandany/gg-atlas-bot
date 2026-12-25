import { Check } from "lucide-react";
import "@/styles/adminLux.css";

type Option = { id: string; label: string };

/** Pick pages with taps instead of typing their keys. Older typed values stay visible so nothing is lost. */
export default function PagePicker({ label, options, values, onChange }: { label: string; options: Option[]; values: string[]; onChange: (values: string[]) => void }) {
  const all = [...options, ...values.filter((v) => !options.some((o) => o.id === v)).map((v) => ({ id: v, label: v }))];
  const every = all.every((o) => values.includes(o.id));
  return <fieldset className="admin-page-picker">
    <legend>{label} ({values.length})</legend>
    <button type="button" className="admin-page-all" onClick={() => onChange(every ? [] : all.map((o) => o.id))}>{every ? "إلغاء تحديد الكل" : "تحديد الكل"}</button>
    <div>{all.map((o) => {
      const on = values.includes(o.id);
      return <button type="button" key={o.id} aria-pressed={on} onClick={() => onChange(on ? values.filter((v) => v !== o.id) : [...values, o.id])}>{on && <Check size={14} />}<span dir="auto">{o.label}</span></button>;
    })}</div>
  </fieldset>;
}
