import { describe, expect, it } from "vitest";
import { isMaintenanceActive, nextMaintenanceTransition, publicSettingsToRecord } from "./maintenance";

const now = Date.parse("2026-12-26T16:00:00Z");

describe("public maintenance window", () => {
  it("is disabled unless explicitly enabled", () => {
    expect(isMaintenanceActive({}, now)).toBe(false);
    expect(isMaintenanceActive({ maintenance_enabled: "false" }, now)).toBe(false);
  });

  it("starts at the configured time and ends automatically at the deadline", () => {
    const settings = {
      maintenance_enabled: true,
      maintenance_start_at: "2026-12-26T15:00:00Z",
      maintenance_end_at: "2026-12-26T17:00:00Z",
    };
    expect(isMaintenanceActive(settings, now)).toBe(true);
    expect(isMaintenanceActive(settings, Date.parse("2026-12-26T14:59:59Z"))).toBe(false);
    expect(isMaintenanceActive(settings, Date.parse("2026-12-26T17:00:00Z"))).toBe(false);
  });

  it("exposes the next scheduled start/end transition for automatic page updates", () => {
    const settings = {
      maintenance_enabled: "true",
      maintenance_start_at: "2026-12-26T17:00:00Z",
      maintenance_end_at: "2026-12-26T18:00:00Z",
    };
    expect(nextMaintenanceTransition(settings, now)).toBe(Date.parse("2026-12-26T17:00:00Z"));
    expect(nextMaintenanceTransition(settings, Date.parse("2026-12-26T17:10:00Z"))).toBe(Date.parse("2026-12-26T18:00:00Z"));
  });

  it("rejects malformed or reversed date windows instead of blocking the site", () => {
    expect(isMaintenanceActive({ maintenance_enabled: true, maintenance_start_at: "not-a-date" }, now)).toBe(false);
    expect(isMaintenanceActive({ maintenance_enabled: true, maintenance_start_at: "2026-12-26T18:00:00Z", maintenance_end_at: "2026-12-26T17:00:00Z" }, now)).toBe(false);
  });

  it("extracts only key/value rows from public settings", () => {
    expect(publicSettingsToRecord([{ key: "maintenance_enabled", value: true }, null, { key: 5, value: "bad" }]))
      .toEqual({ maintenance_enabled: true });
  });
});
