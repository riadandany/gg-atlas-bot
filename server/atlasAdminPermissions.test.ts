import { describe, expect, it } from "vitest";
import { ADMIN_PAGE_IDS, PAGE_PERMISSION_VALUES, PAGE_GRANT_MARKER, canManageServerPage, pageForAdminRequest } from "./_core/atlasAdminPermissions";

describe("ATLAS admin page grants", () => {
  it("includes the independently assignable requested pages", () => {
    for (const page of ["overview", "settings", "features", "knowledge", "admins", "subscriptions", "rewards", "store", "access", "templates", "manage", "themes", "team", "users", "notifications", "bot"]) {
      expect(ADMIN_PAGE_IDS).toContain(page);
      expect(PAGE_PERMISSION_VALUES).toContain(`page:${page}`);
    }
  });

  it("routes reward APIs separately and allows plan reads to either relevant page", () => {
    expect(pageForAdminRequest("/api/atlas/admin/knowledge/123", "PATCH")).toBe("knowledge");
    expect(pageForAdminRequest("/api/atlas/admin/subscription-codes", "GET")).toBe("rewards");
    expect(pageForAdminRequest("/api/atlas/admin/store/codes/abc", "DELETE")).toBe("rewards");
    expect(pageForAdminRequest("/api/atlas/admin/plans", "GET")).toEqual(["subscriptions", "rewards"]);
    expect(pageForAdminRequest("/api/atlas/admin/plans/standard", "PATCH")).toBe("subscriptions");
  });

  it("requires an explicit manage page grant unless the account is the owner", () => {
    expect(canManageServerPage({ role: "owner", permissions: [] })).toBe(true);
    expect(canManageServerPage({ role: "admin", permissions: [PAGE_GRANT_MARKER, "page:manage"] })).toBe(true);
    expect(canManageServerPage({ role: "admin", permissions: [PAGE_GRANT_MARKER, "page:settings"] })).toBe(false);
    expect(canManageServerPage({ role: "admin", permissions: ["settings:write"] })).toBe(false);
    expect(canManageServerPage({ role: "editor", permissions: [] })).toBe(false);
  });
});
