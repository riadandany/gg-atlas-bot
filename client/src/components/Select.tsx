import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Search, X } from "lucide-react";
import "@/styles/select.css";

export type Option = { value: string; label: string; hint?: string };
type Base = { options: Option[]; label: string; placeholder?: string; disabled?: boolean };
type Props = Base & ({ multiple?: false; value: string; onChange: (v: string) => void } | { multiple: true; value: string[]; max?: number; onChange: (v: string[]) => void });

/** The site's own picker: replaces the browser/phone select popup everywhere. */
export default function Select(props: Props) {
  const { options, label, placeholder = "اختر…", disabled } = props;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const trigger = useRef<HTMLButtonElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const chosen: string[] = props.multiple ? props.value : [props.value];
  const names = chosen.map((v) => options.find((o) => o.value === v)?.label ?? (v && props.multiple ? v : "")).filter(Boolean);
  const shown = options.filter((o) => o.label.toLocaleLowerCase("ar").includes(query.trim().toLocaleLowerCase("ar")));
  const close = () => { setOpen(false); setQuery(""); trigger.current?.focus(); };

  useEffect(() => {
    if (!open) return;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    (sheet.current?.querySelector<HTMLElement>("[aria-selected=true]") ?? sheet.current?.querySelector<HTMLElement>("[role=option]"))?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); setOpen(false); setQuery(""); trigger.current?.focus(); return; }
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      e.preventDefault();
      const items = Array.from(sheet.current?.querySelectorAll<HTMLElement>("[role=option]") ?? []);
      const at = items.indexOf(document.activeElement as HTMLElement);
      items[(at + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
    };
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("keydown", key); document.body.style.overflow = overflow; };
  }, [open]);

  const pick = (value: string) => {
    if (!props.multiple) { props.onChange(value); close(); return; }
    if (props.value.includes(value)) props.onChange(props.value.filter((v) => v !== value));
    else if (props.value.length < (props.max ?? 25)) props.onChange([...props.value, value]);
  };

  return <>
    <button ref={trigger} type="button" className="ax-select" disabled={disabled} aria-haspopup="listbox" aria-expanded={open} aria-label={`${label}: ${names.join("، ") || placeholder}`} onClick={() => setOpen(true)}>
      {props.multiple && names.length ? <span className="ax-chips">{names.map((n, i) => <i key={i}>{n}</i>)}</span> : <span className={names.length ? "" : "empty"}>{names[0] || placeholder}</span>}
      <ChevronDown size={16} aria-hidden="true" />
    </button>
    {open && createPortal(<div className="ax-sheet" dir="rtl">
      <button type="button" className="ax-sheet-scrim" aria-label="إغلاق" tabIndex={-1} onClick={close} />
      <div className="ax-sheet-box" role="dialog" aria-modal="true" aria-label={label} ref={sheet}>
        <header><b>{label}</b><button type="button" aria-label="إغلاق" onClick={close}><X size={18} /></button></header>
        {options.length > 7 && <label className="ax-sheet-search"><Search size={15} aria-hidden="true" /><input type="search" placeholder="ابحث…" aria-label="ابحث في القائمة" value={query} onChange={(e) => setQuery(e.target.value)} /></label>}
        <div role="listbox" aria-label={label} aria-multiselectable={props.multiple || undefined}>
          {shown.map((o) => { const on = chosen.includes(o.value); return <button type="button" role="option" aria-selected={on} key={o.value} onClick={() => pick(o.value)}><span><bdi>{o.label}</bdi>{o.hint && <small>{o.hint}</small>}</span>{on && <Check size={17} aria-hidden="true" />}</button>; })}
          {!shown.length && <p>لا توجد خيارات.</p>}
        </div>
        {props.multiple && <button type="button" className="ax-sheet-done" onClick={close}>تم ({props.value.length})</button>}
      </div>
    </div>, document.body)}
  </>;
}
