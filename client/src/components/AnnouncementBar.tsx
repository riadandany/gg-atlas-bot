import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { useLocation } from "wouter";
import { publicSettingsToRecord } from "@/lib/maintenance";
import "@/styles/announcement.css";

type AnnouncementSettings = {
  announcement_enabled?: unknown;
  announcement_text?: unknown;
  announcement_url?: unknown;
};

const DISMISSED_KEY = "atlas-announcement-dismissed";
const MAX_TEXT_LENGTH = 280;

function safeHttpUrl(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  try {
    const url = new URL(value.trim());
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch {
    return null;
  }
}

export default function AnnouncementBar() {
  const [location] = useLocation();
  const [settings, setSettings] = useState<AnnouncementSettings | null>(null);
  const [dismissed, setDismissed] = useState(() => {
    try { return sessionStorage.getItem(DISMISSED_KEY) === "1"; } catch { return false; }
  });

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    fetch("/api/atlas/public", {
      headers: { Accept: "application/json" },
      cache: "no-store",
      signal: controller.signal,
    })
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error("public settings unavailable"))))
      .then((data: { settings?: unknown }) => {
        if (!active) return;
        const record = publicSettingsToRecord(data?.settings);
        setSettings({
          announcement_enabled: record.announcement_enabled,
          announcement_text: record.announcement_text,
          announcement_url: record.announcement_url,
        });
      })
      .catch(() => { if (active) setSettings({}); });
    return () => { active = false; controller.abort(); };
  }, []);

  if (location.startsWith("/admin") || location.startsWith("/dashboard") || location.startsWith("/redeem") || !settings || dismissed) return null;
  const enabled = settings.announcement_enabled === true || settings.announcement_enabled === "true" || settings.announcement_enabled === "1";
  const text = typeof settings.announcement_text === "string" ? settings.announcement_text.trim().slice(0, MAX_TEXT_LENGTH) : "";
  const url = safeHttpUrl(settings.announcement_url);
  if (!enabled || !text) return null;

  const message = url
    ? <a className="announcement-bar__message" href={url} target="_blank" rel="noopener noreferrer">{text}<span aria-hidden="true"> ↗</span></a>
    : <span className="announcement-bar__message">{text}</span>;

  return <aside className="announcement-bar" dir="rtl" aria-label="إعلان الموقع" role="region">
    <div className="announcement-bar__inner"><span className="announcement-bar__label">إعلان</span>{message}<button className="announcement-bar__close" type="button" aria-label="إغلاق الإعلان لهذه الجلسة" onClick={() => { setDismissed(true); try { sessionStorage.setItem(DISMISSED_KEY, "1"); } catch { /* session storage is optional */ } }}><X size={17} aria-hidden="true"/></button></div>
  </aside>;
}
