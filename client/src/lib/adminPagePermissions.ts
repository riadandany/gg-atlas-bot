export const PAGE_GRANT_MARKER = "page:enabled";

export const ADMIN_PAGE_OPTIONS = [
  ["overview", "نظرة عامة", "ملخص لوحة الإدارة."],
  ["settings", "إعدادات الموقع", "المحتوى والإعلانات والصيانة العامة."],
  ["features", "الميزات", "إدارة الميزات المنشورة."],
  ["knowledge", "قاعدة المعرفة", "إدارة أسئلة وأجوبة الدعم المنشورة."],
  ["admins", "المسؤولون", "عرض حسابات الإدارة؛ منح الصلاحيات والتعديل للمالك فقط."],
  ["subscriptions", "الاشتراكات", "إدارة الخطط وأكواد الاشتراك."],
  ["rewards", "المكافآت", "إنشاء وإدارة رموز المكافآت والاسترداد."],
  ["store", "المتجر", "إدارة فئات ومنتجات وأكواد المتجر."],
  ["users", "مستخدمو Discord", "إدارة الحظر والاشتراك للمستخدمين."],
  ["notifications", "الإشعارات", "إرسال إشعار لمستخدمين محددين."],
  ["bot", "تخصيص البوت", "إدارة إعدادات الملف الشخصي للبوت."],
  ["access", "إعدادات الاشتراكات", "ضبط قواعد الوصول للخطط."],
  ["themes", "تصاميم البوت", "إدارة تصاميم البوت."],
  ["team", "فريق الإدارة", "إدارة بيانات فريق الموقع."],
  ["templates", "القوالب", "مراجعة وإدارة قوالب المجتمع."],
  ["manage", "تخصيص السيرفرات", "إدارة قنوات ورتب السيرفرات التي يتصل بها البوت."],
  ["uploads", "رفع الصور والملفات", "منح توقيع رفع ملفات لوحة الإدارة."],
  ["audit", "سجل التدقيق", "الوصول إلى سجل الإجراءات الإدارية عبر API."],
] as const;

export type AdminPageId = (typeof ADMIN_PAGE_OPTIONS)[number][0];
export type AdminAccountLike = { role?: string; permissions?: string[] };

const LEGACY_PAGE_MAP: Record<string, AdminPageId[]> = {
  "settings:read": ["overview", "settings", "features", "bot", "themes", "team", "templates", "access"],
  "settings:write": ["settings", "bot", "themes", "team", "templates", "access"],
  "features:write": ["features"],
  "subscriptions:write": ["subscriptions", "users"],
  "admins:read": ["admins", "users"],
  "admins:write": ["admins", "users", "notifications", "uploads"],
  "audit:read": ["audit"],
  "store:write": ["store"],
};

export function adminPageGrants(account: AdminAccountLike): AdminPageId[] {
  if (account.role === "owner") return ADMIN_PAGE_OPTIONS.map(([id]) => id);
  const permissions = account.permissions || [];
  if (permissions.includes(PAGE_GRANT_MARKER)) {
    return ADMIN_PAGE_OPTIONS.map(([id]) => id).filter((id) => permissions.includes(`page:${id}`));
  }
  const inferred = new Set<AdminPageId>();
  for (const permission of permissions) for (const page of LEGACY_PAGE_MAP[permission] || []) inferred.add(page);
  return ADMIN_PAGE_OPTIONS.map(([id]) => id).filter((id) => inferred.has(id));
}

export function hasAdminPageAccess(account: AdminAccountLike, page: string): boolean {
  if (account.role === "owner") return true;
  return adminPageGrants(account).includes(page as AdminPageId);
}

export function pagePermissionsFor(pages: readonly string[]): string[] {
  const valid = new Set<string>(ADMIN_PAGE_OPTIONS.map(([id]) => id));
  return [PAGE_GRANT_MARKER, ...Array.from(new Set(pages)).filter((page) => valid.has(page)).map((page) => `page:${page}`)];
}
