import { useEffect, useState, type ReactNode } from "react";
import { useLocation } from "wouter";
import { CalendarClock, CheckCircle2, Clock3, Hammer, ShieldCheck } from "lucide-react";
import {
  isMaintenanceActive,
  nextMaintenanceTransition,
  publicSettingsToRecord,
  type MaintenanceSettings,
} from "@/lib/maintenance";
import "@/styles/maintenance.css";

const defaults = {
  maintenance_title: "نجهّز ATLAS لتجربة أفضل",
  maintenance_reason: "الموقع قيد الصيانة مؤقتًا",
  maintenance_description: "نعمل على تحسين الخدمات وتجهيز النسخة التجريبية. نشكركم على صبركم ومشاركتكم في اختبار ATLAS.",
  maintenance_announcement:
    "إعلان | إطلاق النسخة التجريبية للبوت\nنرحّب بالجميع لتجربة الخصائص والأوامر والإبلاغ عن أي مشكلة حقيقية مع خطوات حدوثها. مكافأة اكتشاف الأخطاء: 1,000,000 كريدت. شكرًا لمشاركتكم!",
};

type PublicSettings = MaintenanceSettings & Record<string, unknown>;

function text(settings: PublicSettings, key: keyof typeof defaults) {
  const value = settings[key];
  return typeof value === "string" && value.trim() ? value : defaults[key];
}

function readCache(): PublicSettings | null {
  try { return JSON.parse(sessionStorage.getItem("atlas-public-settings") || "null"); } catch { return null; }
}

function formatDate(value: unknown) {
  if (typeof value !== "string" || !value.trim()) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("ar-SY", {
    dateStyle: "full",
    timeStyle: "short",
    timeZone: "Asia/Damascus",
  }).format(date);
}

function MaintenancePage({ settings }: { settings: PublicSettings }) {
  const start = formatDate(settings.maintenance_start_at);
  const end = formatDate(settings.maintenance_end_at);
  return (
    <main className="atlas-maintenance" dir="rtl" lang="ar">
      <div className="maintenance-orbit maintenance-orbit--one" aria-hidden="true" />
      <div className="maintenance-orbit maintenance-orbit--two" aria-hidden="true" />
      <section className="maintenance-card" aria-labelledby="maintenance-title">
        <a className="maintenance-brand" href="/" aria-label="ATLAS">
          <img src="/media/atlas/atlas-orbit-hd.webp" alt="" />
          <span>ATLAS <small>BOT</small></span>
        </a>
        <div className="maintenance-icon" aria-hidden="true"><Hammer size={23} /></div>
        <p className="maintenance-eyebrow"><span /> صيانة مجدولة</p>
        <h1 id="maintenance-title">{text(settings, "maintenance_title")}</h1>
        <h2>{text(settings, "maintenance_reason")}</h2>
        <p className="maintenance-description">{text(settings, "maintenance_description")}</p>
        {(start || end) && (
          <div className="maintenance-schedule">
            {start && <p><CalendarClock size={17} /><span>البداية</span><time>{start}</time></p>}
            {end && <p><Clock3 size={17} /><span>الموعد المتوقع للانتهاء</span><time>{end}</time></p>}
          </div>
        )}
        <div className="maintenance-announcement">
          <div className="maintenance-announcement-heading"><CheckCircle2 size={17} /> من فريق ATLAS</div>
          <p>{text(settings, "maintenance_announcement")}</p>
        </div>
        <footer><ShieldCheck size={15} /> لوحة الإدارة المصرّح بها تبقى متاحة أثناء الصيانة.</footer>
      </section>
    </main>
  );
}

export default function MaintenanceGate({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  const [settings, setSettings] = useState<PublicSettings | null>(readCache);
  // Returning visitors open instantly; the check still runs in the background.
  const [loaded, setLoaded] = useState(() => readCache() !== null);
  const [now, setNow] = useState(() => Date.now());
  const adminRoute = location === "/admin" || location.startsWith("/admin/");

  useEffect(() => {
    if (adminRoute) return;

    let live = true;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 5000);
    fetch("/api/atlas/public", { headers: { Accept: "application/json" }, signal: controller.signal })
      .then((response) => response.ok ? response.json() : Promise.reject(new Error("settings unavailable")))
      .then((data: { settings?: unknown }) => {
        const next = publicSettingsToRecord(data.settings) as PublicSettings;
        try { sessionStorage.setItem("atlas-public-settings", JSON.stringify(next)); } catch { /* optional */ }
        if (live) setSettings(next);
      })
      .catch(() => {
        // Fail open: a temporary API outage must not lock visitors out of the site.
        if (live) setSettings((current) => current ?? {});
      })
      .finally(() => {
        window.clearTimeout(timeout);
        if (live) setLoaded(true);
      });
    return () => {
      live = false;
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [adminRoute]);

  useEffect(() => {
    if (adminRoute || !loaded || !settings) return;
    const transition = nextMaintenanceTransition(settings, now);
    if (transition === null) return;
    const delay = Math.max(0, Math.min(transition - now + 50, 2_147_000_000));
    const timer = window.setTimeout(() => setNow(Date.now()), delay);
    return () => window.clearTimeout(timer);
  }, [adminRoute, loaded, now, settings]);

  if (adminRoute) return children;
  if (!loaded) return <main className="maintenance-check" dir="rtl" aria-live="polite">جارٍ التحقق من حالة موقع ATLAS…</main>;
  if (settings && isMaintenanceActive(settings, now)) return <MaintenancePage settings={settings} />;
  return children;
}
