export const ADMIN_PAGE_IDS = [
  "overview",
  "settings",
  "features",
  "knowledge",
  "admins",
  "subscriptions",
  "rewards",
  "store",
  "users",
  "notifications",
  "bot",
  "access",
  "themes",
  "team",
  "templates",
  "manage",
  "uploads",
  "audit",
] as const;

export type AdminPageId = (typeof ADMIN_PAGE_IDS)[number];
export const PAGE_GRANT_MARKER = "page:enabled" as const;
export const PAGE_PERMISSION_VALUES = [PAGE_GRANT_MARKER, ...ADMIN_PAGE_IDS.map((id) => `page:${id}`)] as const;

export const LEGACY_ADMIN_PERMISSIONS = [
  "settings:read",
  "settings:write",
  "features:write",
  "subscriptions:write",
  "admins:read",
  "admins:write",
  "audit:read",
  "store:write",
] as const;

export const ADMIN_PERMISSION_VALUES = [...LEGACY_ADMIN_PERMISSIONS, ...PAGE_PERMISSION_VALUES] as const;

export function canManageServerPage(account: { role?: string; permissions?: readonly string[] }): boolean {
  return account.role === "owner" || Boolean(account.permissions?.includes(PAGE_GRANT_MARKER) && account.permissions.includes("page:manage"));
}

const LEGACY_PAGE_MAP: Record<(typeof LEGACY_ADMIN_PERMISSIONS)[number], AdminPageId[]> = {
  "settings:read": ["overview", "settings", "features", "bot", "themes", "team", "templates", "access"],
  "settings:write": ["settings", "bot", "themes", "team", "templates", "access"],
  "features:write": ["features"],
  "subscriptions:write": ["subscriptions", "users"],
  "admins:read": ["admins", "users"],
  "admins:write": ["admins", "users", "notifications", "uploads"],
  "audit:read": ["audit"],
  "store:write": ["store"],
};

export function inferLegacyAdminPages(permissions: readonly string[] = []): AdminPageId[] {
  const inferred = new Set<AdminPageId>();
  for (const permission of permissions) {
    for (const page of LEGACY_PAGE_MAP[permission as keyof typeof LEGACY_PAGE_MAP] || []) inferred.add(page);
  }
  return ADMIN_PAGE_IDS.filter((page) => inferred.has(page));
}

export function pageForAdminRequest(path: string, method = "GET"): AdminPageId | AdminPageId[] | undefined {
  const normalized = path.replace(/\/+$/, "") || "/";
  if (/^\/api\/atlas\/admin\/settings\/plan-access$/.test(normalized)) return "access";
  if (/^\/api\/atlas\/admin\/discord-users\/[^/]+\/subscription$/.test(normalized)) return "subscriptions";
  if (/^\/api\/atlas\/admin\/store\/codes(?:\/|$)/.test(normalized)) return "rewards";
  if (method.toUpperCase() === "GET" && /^\/api\/atlas\/admin\/plans(?:\/|$)/.test(normalized)) return ["subscriptions", "rewards"];
  const routes: [RegExp, AdminPageId][] = [
    [/^\/api\/atlas\/admin\/settings$/, "settings"],
    [/^\/api\/atlas\/admin\/features(?:\/|$)/, "features"],
    [/^\/api\/atlas\/admin\/knowledge(?:\/|$)/, "knowledge"],
    [/^\/api\/atlas\/admin\/plans(?:\/|$)/, "subscriptions"],
    [/^\/api\/atlas\/admin\/subscription-codes(?:\/|$)/, "rewards"],
    [/^\/api\/atlas\/admin\/rewards(?:\/|$)/, "rewards"],
    [/^\/api\/atlas\/admin\/manage(?:\/|$)/, "manage"],
    [/^\/api\/atlas\/admin\/store(?:\/|$)/, "store"],
    [/^\/api\/atlas\/admin\/admins(?:\/|$)/, "admins"],
    [/^\/api\/atlas\/admin\/discord-users(?:\/|$)/, "users"],
    [/^\/api\/atlas\/admin\/notifications(?:\/|$)/, "notifications"],
    [/^\/api\/atlas\/admin\/bot-profile(?:\/|$)/, "bot"],
    [/^\/api\/atlas\/admin\/themes(?:\/|$)/, "themes"],
    [/^\/api\/atlas\/admin\/team-operations(?:\/|$)/, "team"],
    [/^\/api\/atlas\/admin\/team(?:\/|$)/, "team"],
    [/^\/api\/atlas\/admin\/templates(?:\/|$)/, "templates"],
    [/^\/api\/atlas\/admin\/uploads(?:\/|$)/, "uploads"],
    [/^\/api\/atlas\/admin\/audit(?:\/|$)/, "audit"],
  ];
  return routes.find(([pattern]) => pattern.test(normalized))?.[1];
}
