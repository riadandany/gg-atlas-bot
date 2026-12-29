import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import SubscriptionCodeAdmin from "./SubscriptionCodeAdmin";

vi.mock("@/components/Select", () => ({
  default: () => createElement("select"),
}));
vi.mock("lucide-react", () =>
  Object.fromEntries(
    ["Copy", "Pause", "Play", "Archive"].map((name) => [
      name,
      () => createElement("i"),
    ]),
  ),
);

const props = {
  codeEligiblePlans: [
    { plan_key: "pro", name: "Pro", scope: "user", is_active: true },
  ],
  codes: [
    {
      id: "code-1",
      code_hint: "••••ABCD",
      plan_key: "pro",
      duration_days: 30,
      valid_from: "2026-12-01T00:00:00Z",
      valid_until: "2027-01-01T00:00:00Z",
      max_uses: 2,
      redeemed_count: 0,
      is_active: true,
      created_at: "2026-12-01T00:00:00Z",
      can_copy_code: true,
    },
  ],
  codeForm: {
    plan_key: "pro",
    duration_days: "30",
    valid_from: "2026-12-01T00:00",
    valid_until: "2027-01-01T00:00",
    max_uses: "1",
  },
  setCodeForm: vi.fn(),
  generatedCode: "",
  loading: false,
  error: "",
  createSubscriptionCode: vi.fn(),
  copyStoredCode: vi.fn(),
  refresh: vi.fn(),
  notify: vi.fn(),
  setError: vi.fn(),
  setCodeActive: vi.fn(),
  archiveCode: vi.fn(),
};

describe("SubscriptionCodeAdmin", () => {
  it("renders the issuing section before a semantic code list with pause and safe-archive actions", () => {
    const html = renderToStaticMarkup(
      createElement(SubscriptionCodeAdmin, props),
    );
    expect(html.indexOf("إنشاء رمز اشتراك")).toBeLessThan(
      html.indexOf("رموز الاشتراك الصادرة"),
    );
    expect(html).toContain('role="list"');
    expect(html).toContain("إيقاف الرمز");
    expect(html).toContain("حذف (أرشفة) الرمز");
    expect(SubscriptionCodeAdmin.toString()).toContain("إيقاف هذا الرمز مؤقتاً؟");
    expect(SubscriptionCodeAdmin.toString()).toContain("استئناف هذا الرمز؟");
    expect(SubscriptionCodeAdmin.toString()).toContain(
      "سيبقى سجل الاستردادات محفوظاً",
    );
  });

  it("offers resume for paused codes instead of another pause action", () => {
    const html = renderToStaticMarkup(
      createElement(SubscriptionCodeAdmin, {
        ...props,
        codes: [{ ...props.codes[0], is_active: false }],
      }),
    );
    expect(html).toContain("استئناف الرمز");
    expect(html).not.toContain("إيقاف الرمز");
  });
});
