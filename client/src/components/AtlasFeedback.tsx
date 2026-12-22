import { useEffect } from "react";
import { AlertTriangle, Check, LoaderCircle, Save, X } from "lucide-react";
import "@/styles/feedback.css";

type ConfirmDialogProps = {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
};

export function AtlasConfirmDialog({ open, title, description, confirmLabel = "تأكيد", busy = false, onConfirm, onCancel }: ConfirmDialogProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape" && !busy) onCancel(); };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, busy, onCancel]);
  if (!open) return null;
  return <div className="atlas-confirm-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onCancel(); }}>
    <section className="atlas-confirm-dialog" role="alertdialog" aria-modal="true" aria-labelledby="atlas-confirm-title" aria-describedby="atlas-confirm-description">
      <span className="atlas-confirm-icon"><AlertTriangle size={21}/></span>
      <button className="atlas-confirm-close" type="button" aria-label="إغلاق" onClick={onCancel} disabled={busy}><X size={18}/></button>
      <h2 id="atlas-confirm-title">{title}</h2>
      <p id="atlas-confirm-description">{description}</p>
      <div className="atlas-confirm-actions"><button className="atlas-confirm-cancel" type="button" onClick={onCancel} disabled={busy}>إلغاء</button><button className="atlas-confirm-danger" type="button" onClick={onConfirm} disabled={busy}>{busy ? <><LoaderCircle size={16} className="atlas-spin"/> جارٍ التنفيذ…</> : confirmLabel}</button></div>
    </section>
  </div>;
}

type UnsavedChangesBarProps = { visible: boolean; saving: boolean; onSave: () => void; onReset?: () => void };
export function UnsavedChangesBar({ visible, saving, onSave, onReset }: UnsavedChangesBarProps) {
  return <div className={`atlas-unsaved-bar${visible ? " is-visible" : ""}`} aria-hidden={!visible} role="region" aria-label="التغييرات غير المحفوظة">
    <div className="atlas-unsaved-copy"><span className="atlas-unsaved-icon"><AlertTriangle size={17}/></span><div><b>لديك تغييرات غير محفوظة</b><small>احفظها قبل مغادرة الصفحة كي لا تفقدها.</small></div></div>
    {onReset && <button className="atlas-unsaved-reset" type="button" onClick={onReset} disabled={saving || !visible}>إعادة تعيين</button>}
    <button className="atlas-unsaved-save" type="button" onClick={onSave} disabled={saving || !visible}>{saving ? <><LoaderCircle size={16} className="atlas-spin"/> جارٍ الحفظ…</> : <><Save size={16}/> حفظ التغييرات</>}</button>
    {!saving && <Check className="atlas-unsaved-check" size={18} aria-hidden="true"/>}
  </div>;
}
