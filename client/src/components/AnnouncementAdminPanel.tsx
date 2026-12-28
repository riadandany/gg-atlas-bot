import { Megaphone } from "lucide-react";

type Props = {
  settings: Record<string, string>;
  onChange: (key: string, value: string) => void;
  onSave: () => void;
  saving: boolean;
};
const MAX_TEXT_LENGTH = 280;

function validOptionalUrl(value: string): boolean {
  if (!value.trim()) return true;
  try {
    const url = new URL(value.trim());
    return (url.protocol === "https:" || url.protocol === "http:") && Boolean(url.hostname);
  } catch { return false; }
}

export default function AnnouncementAdminPanel({ settings, onChange, onSave, saving }: Props) {
  const enabled = settings.announcement_enabled === "true" || settings.announcement_enabled === "1";
  const text = settings.announcement_text || "";
  const url = settings.announcement_url || "";
  const textError = enabled && !text.trim() ? "اكتب نص الإعلان قبل تفعيله." : text.length > MAX_TEXT_LENGTH ? `الحد الأقصى ${MAX_TEXT_LENGTH} حرفًا.` : "";
  const urlError = !validOptionalUrl(url) ? "أدخل رابط HTTP أو HTTPS صالحًا، أو اترك الحقل فارغًا." : "";
  const hasContent = Boolean(text.trim());

  return <section className="announcement-admin" dir="rtl" aria-labelledby="announcement-admin-title">
    <div className="announcement-admin__heading"><span className="announcement-admin__icon"><Megaphone size={20}/></span><div><h2 id="announcement-admin-title">شريط الإعلان العام</h2><p>يظهر أعلى صفحات الموقع العامة، ويمكن للزائر إخفاؤه حتى نهاية جلسة التصفح.</p></div></div>
    <label className="announcement-admin__toggle"><input type="checkbox" checked={enabled} onChange={(event) => onChange("announcement_enabled", String(event.target.checked))}/><span>تفعيل الإعلان</span></label>
    <label className="announcement-admin__field">نص الإعلان<textarea value={text} maxLength={MAX_TEXT_LENGTH} rows={3} onChange={(event) => onChange("announcement_text", event.target.value)} placeholder="اكتب إعلانًا موجزًا وواضحًا…" aria-invalid={Boolean(textError)} aria-describedby="announcement-text-help announcement-text-error"/><small id="announcement-text-help">{text.length}/{MAX_TEXT_LENGTH} حرفًا</small>{textError&&<small className="announcement-admin__error" id="announcement-text-error" role="alert">{textError}</small>}</label>
    <label className="announcement-admin__field">رابط اختياري<input type="url" dir="ltr" value={url} onChange={(event) => onChange("announcement_url", event.target.value)} placeholder="https://example.com" aria-invalid={Boolean(urlError)} aria-describedby="announcement-url-help announcement-url-error"/><small id="announcement-url-help">يُقبل HTTP أو HTTPS فقط، ويُفتح الرابط في تبويب جديد.</small>{urlError&&<small className="announcement-admin__error" id="announcement-url-error" role="alert">{urlError}</small>}</label>
    <button type="button" className="announcement-admin__save" disabled={saving || Boolean(textError) || Boolean(urlError) || (enabled && !hasContent)} onClick={onSave}>{saving ? "جارٍ الحفظ…" : "حفظ الإعلان"}</button>
  </section>;
}
