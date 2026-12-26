import { useState } from "react";
import { CalendarClock, Clock3, Megaphone, Save, Shield, Wrench } from "lucide-react";
import "@/styles/maintenance.css";

type Props = {
  settings: Record<string, string>;
  onChange: (key: string, value: string) => void;
  onSave: () => void;
  saving: boolean;
};

const defaultAnnouncement = `إعلان | إطلاق النسخة التجريبية للبوت

يسرّنا الإعلان عن إتاحة النسخة التجريبية للبوت خلال الفترة المحددة أعلاه، من الساعة 7:00 مساءً وحتى يوم غد الساعة 12:00 ظهراً بتوقيت سوريا.

خلال هذه الفترة، نرحّب بالجميع لاختبار الخصائص والأوامر والوظائف، ومساعدتنا في اكتشاف أي أخطاء أو مشاكل قد تظهر أثناء الاستخدام.

✦ مكافأة اكتشاف الأخطاء:
كل من يتمكن من اكتشاف خطأ حقيقي في البوت وإبلاغنا عنه مع توضيح طريقة حدوثه، سيكون مؤهلاً للحصول على مكافأة قدرها 1,000,000 كريدت (مليون كريدت).

✦ موعد الإطلاق الكامل:
عند انتهاء الفترة التجريبية، سيكون البوت جاهزاً للاستخدام الكامل بجميع خصائصه ووظائفه.

نأمل من الجميع استغلال فترة الاختبار بأفضل شكل ممكن. شكراً لثقتكم ومشاركتكم!`;

function toDamascusInput(value: string | undefined) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value) ? value : "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Damascus",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const fields = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${fields.year}-${fields.month}-${fields.day}T${fields.hour}:${fields.minute}`;
}

function fromDamascusInput(value: string) {
  if (!value) return "";
  // Syria's current civil time is UTC+03:00; store an absolute ISO instant.
  const date = new Date(`${value}:00+03:00`);
  return Number.isNaN(date.getTime()) ? "" : date.toISOString();
}

export default function MaintenanceSettingsPanel({ settings, onChange, onSave, saving }: Props) {
  const [announcementEdited, setAnnouncementEdited] = useState(false);
  const startInput = toDamascusInput(settings.maintenance_start_at);
  const endInput = toDamascusInput(settings.maintenance_end_at);
  const start = startInput ? fromDamascusInput(startInput) : "";
  const end = endInput ? fromDamascusInput(endInput) : "";
  const invalidWindow = Boolean(start && end && Date.parse(end) <= Date.parse(start));
  const enabled = settings.maintenance_enabled === "true" || settings.maintenance_enabled === "1";
  const announcement = settings.maintenance_announcement || defaultAnnouncement;

  return (
    <section className="admin-card admin-form admin-maintenance-form" aria-labelledby="maintenance-admin-title">
      <div className="maintenance-admin-intro">
        <div className="maintenance-admin-icon"><Wrench size={19} /></div>
        <div>
          <b id="maintenance-admin-title">الصيانة وإعلان النسخة التجريبية</b>
          <p>تحكّم برسالة الموقع وجدول الصيانة؛ يبقى /admin متاحاً لك لإيقافها أو تعديلها.</p>
        </div>
      </div>

      <label className="maintenance-toggle">
        <input type="checkbox" checked={enabled} onChange={(event) => {
          const checked = event.target.checked;
          onChange("maintenance_enabled", String(checked));
          if (checked && !settings.maintenance_announcement) onChange("maintenance_announcement", defaultAnnouncement);
        }} />
        <span>
          <b>{enabled ? "وضع الصيانة مفعّل" : "وضع الصيانة متوقف"}</b>
          <small>يمكن جدولة البداية والنهاية؛ إن لم تحدد بداية فسيبدأ فور حفظ الإعدادات.</small>
        </span>
      </label>

      <label>عنوان صفحة الصيانة
        <input value={settings.maintenance_title || "نجهّز ATLAS لتجربة أفضل"} maxLength={120} onChange={(event) => onChange("maintenance_title", event.target.value)} />
      </label>
      <label>سبب الصيانة
        <input value={settings.maintenance_reason || "الموقع قيد الصيانة مؤقتًا"} maxLength={180} onChange={(event) => onChange("maintenance_reason", event.target.value)} />
      </label>
      <label>وصف ما يجري
        <textarea rows={3} value={settings.maintenance_description || "نعمل على تحسين الخدمات وتجهيز النسخة التجريبية. نشكركم على صبركم ومشاركتكم في اختبار ATLAS."} maxLength={1200} onChange={(event) => onChange("maintenance_description", event.target.value)} />
      </label>

      <div className="maintenance-date-grid">
        <label><span><CalendarClock size={15} /> موعد بدء الصيانة (توقيت سوريا)</span>
          <input type="datetime-local" value={startInput} onChange={(event) => onChange("maintenance_start_at", fromDamascusInput(event.target.value))} />
        </label>
        <label><span><Clock3 size={15} /> موعد الانتهاء المتوقع (توقيت سوريا)</span>
          <input type="datetime-local" value={endInput} onChange={(event) => onChange("maintenance_end_at", fromDamascusInput(event.target.value))} />
        </label>
      </div>
      {invalidWindow && <p className="maintenance-admin-error" role="alert">يجب أن يكون موعد الانتهاء بعد موعد البداية.</p>}

      <label><span><Megaphone size={15} /> رسالة الإعلان / التحديث للعملاء</span>
        <textarea className="maintenance-announcement-input" rows={10} maxLength={3000} value={announcement} onChange={(event) => { setAnnouncementEdited(true); onChange("maintenance_announcement", event.target.value); }} />
        <small>{announcement.length}/3000 حرفاً</small>
      </label>
      {!announcementEdited && !settings.maintenance_announcement && <small className="maintenance-default-note">هذه رسالة افتراضية قابلة للتعديل بالكامل قبل الحفظ.</small>}

      <div className="maintenance-admin-note"><Shield size={15} /> تعرض الصيانة صفحة إرشادية للزوار فقط؛ لا تعتبرها حماية لمسارات API. عند تجاوز موعد الانتهاء تنتهي البوابة تلقائياً.</div>
      <button type="button" onClick={onSave} disabled={saving || invalidWindow}><Save size={16} /> {saving ? "جارٍ الحفظ…" : "حفظ إعدادات الصيانة"}</button>
    </section>
  );
}
