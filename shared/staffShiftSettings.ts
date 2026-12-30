export type StaffShiftPermissions = {
  use_role_ids: string[];
  view_statistics_role_ids: string[];
  view_logs_role_ids: string[];
  modify_shifts_role_ids: string[];
  end_other_shifts_role_ids: string[];
  edit_statistics_role_ids: string[];
  manage_settings_role_ids: string[];
  export_reports_role_ids: string[];
  view_own_statistics: boolean;
};

export type StaffShiftSettings = {
  enabled: boolean;
  shift_role_id: string | null;
  log_channel_id: string | null;
  notification_channel_id: string | null;
  timezone: string;
  shift_notifications_enabled: boolean;
  max_shift_minutes: number | null;
  auto_logout_enabled: boolean;
  warning_before_minutes: number;
  allow_rejoin_after_logout: boolean;
  min_shift_minutes: number | null;
  afk_enabled: boolean;
  max_afk_minutes: number | null;
  max_afk_count: number | null;
  afk_limit_action: "end_afk" | "end_shift";
  afk_counts_as_work: boolean;
  permissions: StaffShiftPermissions;
};

export type StaffShiftSettingsEnvelope = {
  guild_id: string;
  settings: StaffShiftSettings;
  revision: number;
  updated_at: string | null;
};

const emptyPermissions = (): StaffShiftPermissions => ({
  use_role_ids: [],
  view_statistics_role_ids: [],
  view_logs_role_ids: [],
  modify_shifts_role_ids: [],
  end_other_shifts_role_ids: [],
  edit_statistics_role_ids: [],
  manage_settings_role_ids: [],
  export_reports_role_ids: [],
  view_own_statistics: true,
});

export const DEFAULT_STAFF_SHIFT_SETTINGS: StaffShiftSettings = {
  enabled: false,
  shift_role_id: null,
  log_channel_id: null,
  notification_channel_id: null,
  timezone: "UTC",
  shift_notifications_enabled: true,
  max_shift_minutes: null,
  auto_logout_enabled: true,
  warning_before_minutes: 10,
  allow_rejoin_after_logout: true,
  min_shift_minutes: null,
  afk_enabled: true,
  max_afk_minutes: null,
  max_afk_count: null,
  afk_limit_action: "end_afk",
  afk_counts_as_work: false,
  permissions: emptyPermissions(),
};

export type StaffShiftResources = {
  roleIds: ReadonlySet<string>;
  textChannelIds: ReadonlySet<string>;
};

const SNOWFLAKE = /^\d{17,20}$/;
const CONFIG_KEYS = [
  "enabled",
  "shift_role_id",
  "log_channel_id",
  "notification_channel_id",
  "timezone",
  "shift_notifications_enabled",
  "max_shift_minutes",
  "auto_logout_enabled",
  "warning_before_minutes",
  "allow_rejoin_after_logout",
  "min_shift_minutes",
  "afk_enabled",
  "max_afk_minutes",
  "max_afk_count",
  "afk_limit_action",
  "afk_counts_as_work",
  "permissions",
] as const;
const PERMISSION_ROLE_KEYS = [
  "use_role_ids",
  "view_statistics_role_ids",
  "view_logs_role_ids",
  "modify_shifts_role_ids",
  "end_other_shifts_role_ids",
  "edit_statistics_role_ids",
  "manage_settings_role_ids",
  "export_reports_role_ids",
] as const;

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

function cleanId(value: unknown, allowed: ReadonlySet<string>): string | null | undefined {
  if (value === null) return null;
  return typeof value === "string" && SNOWFLAKE.test(value) && allowed.has(value) ? value : undefined;
}

function cleanRoleList(value: unknown, roles: ReadonlySet<string>): string[] | undefined {
  if (!Array.isArray(value) || value.length > 25) return undefined;
  if (!value.every((id) => typeof id === "string" && SNOWFLAKE.test(id) && roles.has(id))) return undefined;
  if (new Set(value).size !== value.length) return undefined;
  return [...value];
}

function validTimezone(value: unknown): value is string {
  if (typeof value !== "string" || value.length < 1 || value.length > 64) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value }).format(0);
    return true;
  } catch {
    return false;
  }
}

/** Validate a complete replacement config and bind all Discord IDs to the latest bot snapshot. */
export function validateStaffShiftSettings(
  value: unknown,
  resources: StaffShiftResources,
): { settings: StaffShiftSettings | null; error?: string } {
  if (!isPlainObject(value)) return { settings: null, error: "إعدادات المناوبات يجب أن تكون كائناً صالحاً." };
  if (Object.keys(value).length !== CONFIG_KEYS.length || CONFIG_KEYS.some((key) => !Object.hasOwn(value, key))) {
    return { settings: null, error: "يجب إرسال جميع حقول إعدادات المناوبات المعتمدة فقط." };
  }
  if (!isPlainObject(value.permissions)
      || Object.keys(value.permissions).length !== PERMISSION_ROLE_KEYS.length + 1
      || PERMISSION_ROLE_KEYS.some((key) => !Object.hasOwn(value.permissions as object, key))
      || !Object.hasOwn(value.permissions, "view_own_statistics")) {
    return { settings: null, error: "إعدادات صلاحيات المناوبات غير مكتملة." };
  }
  if (typeof value.enabled !== "boolean"
      || typeof value.shift_notifications_enabled !== "boolean"
      || typeof value.auto_logout_enabled !== "boolean"
      || typeof value.allow_rejoin_after_logout !== "boolean"
      || typeof value.afk_enabled !== "boolean"
      || typeof value.afk_counts_as_work !== "boolean"
      || typeof value.permissions.view_own_statistics !== "boolean") {
    return { settings: null, error: "إحدى خيارات التفعيل غير صالحة." };
  }
  if (!validTimezone(value.timezone)) return { settings: null, error: "المنطقة الزمنية غير صالحة." };
  if (value.afk_limit_action !== "end_afk" && value.afk_limit_action !== "end_shift") {
    return { settings: null, error: "إجراء تجاوز حد AFK غير صالح." };
  }

  const shiftRole = cleanId(value.shift_role_id, resources.roleIds);
  const logChannel = cleanId(value.log_channel_id, resources.textChannelIds);
  const notificationChannel = cleanId(value.notification_channel_id, resources.textChannelIds);
  if (shiftRole === undefined || logChannel === undefined || notificationChannel === undefined) {
    return { settings: null, error: "اختر رتبة أو قناة نصية موجودة في السيرفر." };
  }

  const permissions: StaffShiftPermissions = { ...emptyPermissions(), view_own_statistics: value.permissions.view_own_statistics as boolean };
  for (const key of PERMISSION_ROLE_KEYS) {
    const roles = cleanRoleList(value.permissions[key], resources.roleIds);
    if (!roles) return { settings: null, error: "تحتوي صلاحيات الرتب على رتبة غير موجودة أو تكرار أو عدد غير صالح." };
    permissions[key] = roles;
  }

  const minuteLimit = (v: unknown, max = 1440): number | null | undefined => {
    if (v === null) return null;
    return Number.isSafeInteger(v) && Number(v) >= 1 && Number(v) <= max ? Number(v) : undefined;
  };
  const maxShift = minuteLimit(value.max_shift_minutes);
  const maxAfk = minuteLimit(value.max_afk_minutes);
  const minShift = minuteLimit(value.min_shift_minutes);
  const maxAfkCount = value.max_afk_count === null
    ? null
    : Number.isSafeInteger(value.max_afk_count) && Number(value.max_afk_count) >= 1 && Number(value.max_afk_count) <= 100
      ? Number(value.max_afk_count) : undefined;
  if (maxShift === undefined || maxAfk === undefined || minShift === undefined || maxAfkCount === undefined) {
    return { settings: null, error: "حدود الدقائق أو عدد استراحات AFK خارج النطاق المسموح." };
  }
  if (!Number.isSafeInteger(value.warning_before_minutes) || Number(value.warning_before_minutes) < 1 || Number(value.warning_before_minutes) > 120) {
    return { settings: null, error: "مدة التنبيه يجب أن تكون بين دقيقة و120 دقيقة." };
  }
  if (maxShift !== null && minShift !== null && minShift > maxShift) {
    return { settings: null, error: "الحد الأدنى للمناوبة لا يمكن أن يتجاوز الحد الأقصى." };
  }
  if (value.auto_logout_enabled && maxShift !== null && Number(value.warning_before_minutes) >= maxShift) {
    return { settings: null, error: "يجب أن يكون التنبيه قبل نهاية المناوبة بمدة أقل من الحد الأقصى للمناوبة." };
  }
  if (value.enabled && (!shiftRole || !logChannel || !permissions.use_role_ids.length
      || (value.auto_logout_enabled && maxShift === null)
      || (value.afk_enabled && maxAfk === null))) {
    return { settings: null, error: "قبل التفعيل حدّد رتبة المناوبة، قناة السجلات، رتب الاستخدام، وحدود الخروج التلقائي وAFK المفعّلة." };
  }

  return {
    settings: {
      enabled: value.enabled,
      shift_role_id: shiftRole,
      log_channel_id: logChannel,
      notification_channel_id: notificationChannel,
      timezone: value.timezone,
      shift_notifications_enabled: value.shift_notifications_enabled,
      max_shift_minutes: maxShift,
      auto_logout_enabled: value.auto_logout_enabled,
      warning_before_minutes: Number(value.warning_before_minutes),
      allow_rejoin_after_logout: value.allow_rejoin_after_logout,
      min_shift_minutes: minShift,
      afk_enabled: value.afk_enabled,
      max_afk_minutes: maxAfk,
      max_afk_count: maxAfkCount,
      afk_limit_action: value.afk_limit_action,
      afk_counts_as_work: value.afk_counts_as_work,
      permissions,
    },
  };
}
