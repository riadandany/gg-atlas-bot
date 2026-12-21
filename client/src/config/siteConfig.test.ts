import { describe, expect, it } from "vitest";
import { siteConfig } from "./siteConfig";

const ALLOWED_LATIN = /^(Kin|OS|pcd|GPGPU|WebGL|Three\.js|CSS|kin\.local|alex|you|domain|example|L|S|R|K|E|F4A|C8E2)$/;

function collectStrings(value: unknown, path = "siteConfig"): [string, string][] {
  if (typeof value === "string") return [[path, value]];
  if (Array.isArray(value)) return value.flatMap((v, i) => collectStrings(v, `${path}[${i}]`));
  if (value && typeof value === "object") {
    return Object.entries(value as Record<string, unknown>).flatMap(([k, v]) =>
      collectStrings(v, `${path}.${k}`)
    );
  }
  return [];
}

describe("Arabic edition locale config", () => {
  it("declares Arabic RTL locale", () => {
    expect(siteConfig.locale.lang).toBe("ar");
    expect(siteConfig.locale.dir).toBe("rtl");
    expect(siteConfig.meta.title).toBe("ATLAS — عالم أكثر تنظيمًا");
  });

  it("keeps visible copy free of untranslated English words", () => {
    const { locale: _locale, meta: _meta, ...visible } = siteConfig;
    const offenders = collectStrings(visible)
      .filter(([path]) => !path.includes("Placeholder") && !path.includes("enclaveMeta"))
      .filter(([, s]) => /\s/.test(s) || /[\u0600-\u06FF]/.test(s))
      .filter(([, s]) =>
        s
          // strip Arabic, punctuation and kept technical terms (Three.js, .pcd, GPGPU, Kin, OS, WebGL, CSS)
          .replace(/Three\.js|\.pcd|GPGPU|WebGL|CSS|Kin|OS|[\u0600-\u06FF·—…,،0-9+%.⌘↘↗:()/\u200e-]+/g, " ")
          .split(/\s+/)
          .some((w) => /[A-Za-z]/.test(w) && !ALLOWED_LATIN.test(w))
      )
      .map(([path, s]) => `${path}: ${s}`);
    expect(offenders).toEqual([]);
  });

  it("keeps stable dataset keys and marks 'now' with the localized label", () => {
    const { rememberedPanel } = siteConfig.memory;
    expect(rememberedPanel.ranges).toEqual(["Day", "Week", "Month"]);
    for (const key of rememberedPanel.ranges) {
      const set = rememberedPanel.datasets[key];
      expect(set.values.length).toBeGreaterThan(0);
      expect(set.now).toBeLessThan(set.values.length);
      expect(set.axis[set.axis.length - 1]).toBe(rememberedPanel.nowLabel);
      expect(rememberedPanel.rangeLabels[key]).toMatch(/[\u0600-\u06FF]/);
    }
    const { timeSavedPanel } = siteConfig.agents;
    expect(timeSavedPanel.axis[timeSavedPanel.axis.length - 1]).toBe(timeSavedPanel.nowLabel);
    expect(timeSavedPanel.now).toBe(timeSavedPanel.values.length - 1);
  });

  it("preserves navigation targets and modal dataset shape", () => {
    expect(siteConfig.header.navLinks.map((l) => l.href)).toEqual(["#status", "#agents", "#memory"]);
    expect(siteConfig.modals.status.subsystems).toHaveLength(3);
    expect(siteConfig.modals.status.jumpLinks.map((l) => l.href)).toEqual([
      "#top",
      "#os",
      "#memory",
      "#agents",
    ]);
  });
});
