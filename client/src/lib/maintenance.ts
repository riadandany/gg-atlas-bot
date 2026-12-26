export type MaintenanceSettings = {
  maintenance_enabled?: unknown;
  maintenance_start_at?: unknown;
  maintenance_end_at?: unknown;
  maintenance_title?: unknown;
  maintenance_reason?: unknown;
  maintenance_description?: unknown;
  maintenance_announcement?: unknown;
};

function asText(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function isEnabled(settings: MaintenanceSettings): boolean {
  return settings.maintenance_enabled === true
    || settings.maintenance_enabled === "true"
    || settings.maintenance_enabled === 1
    || settings.maintenance_enabled === "1";
}

export function isMaintenanceActive(settings: MaintenanceSettings, now = Date.now()): boolean {
  if (!isEnabled(settings)) return false;

  const start = asText(settings.maintenance_start_at);
  const end = asText(settings.maintenance_end_at);
  const startMs = start ? Date.parse(start) : Number.NaN;
  const endMs = end ? Date.parse(end) : Number.NaN;

  // Invalid or reversed schedules fail open rather than locking visitors out.
  if (start && Number.isNaN(startMs)) return false;
  if (end && Number.isNaN(endMs)) return false;
  if (Number.isFinite(startMs) && Number.isFinite(endMs) && endMs <= startMs) return false;
  if (Number.isFinite(startMs) && now < startMs) return false;
  if (Number.isFinite(endMs) && now >= endMs) return false;
  return true;
}

export function nextMaintenanceTransition(settings: MaintenanceSettings, now = Date.now()): number | null {
  if (!isEnabled(settings)) return null;

  const boundaries = [settings.maintenance_start_at, settings.maintenance_end_at]
    .map(asText)
    .filter(Boolean)
    .map(Date.parse)
    .filter((value) => Number.isFinite(value) && value > now);
  return boundaries.length ? Math.min(...boundaries) : null;
}

export function publicSettingsToRecord(rows: unknown): Record<string, unknown> {
  if (!Array.isArray(rows)) return {};
  return Object.fromEntries(
    rows.flatMap((row) => {
      if (!row || typeof row !== "object" || typeof (row as { key?: unknown }).key !== "string") return [];
      const item = row as { key: string; value?: unknown };
      return [[item.key, item.value]];
    }),
  );
}
