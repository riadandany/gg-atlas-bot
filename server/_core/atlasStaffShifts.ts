import { randomUUID } from "node:crypto";
import type { Express, Request, Response } from "express";
import {
  DEFAULT_STAFF_SHIFT_SETTINGS,
  validateStaffShiftSettings,
  type StaffShiftSettings,
} from "../../shared/staffShiftSettings.js";

type Deps = {
  db: (path: string, init?: RequestInit) => Promise<any>;
  guildAuth: (req: Request, res: Response) => Promise<any>;
  botInGuild: (id: string, res: Response) => Promise<boolean>;
  sameOrigin: (req: Request) => boolean;
};

const isSnowflake = (value: unknown): value is string => typeof value === "string" && /^\d{17,20}$/.test(value);
const fail = (res: Response, status: number, error: string, code = "staff_shifts") => res.status(status).json({ error, code });
const noStore = (res: Response) => res.setHeader("Cache-Control", "no-store");
const copyDefault = (): StaffShiftSettings => ({
  ...DEFAULT_STAFF_SHIFT_SETTINGS,
  permissions: {
    ...DEFAULT_STAFF_SHIFT_SETTINGS.permissions,
    use_role_ids: [],
    view_statistics_role_ids: [],
    view_logs_role_ids: [],
    modify_shifts_role_ids: [],
    end_other_shifts_role_ids: [],
    edit_statistics_role_ids: [],
    manage_settings_role_ids: [],
    export_reports_role_ids: [],
  },
});

function storageFailure(res: Response, error: unknown) {
  const value = error && typeof error === "object" ? error as { code?: unknown; status?: unknown } : {};
  if (value.code === "40001") return fail(res, 409, "تغيّرت الإعدادات في نافذة أخرى؛ أعد تحميلها ثم حاول مجدداً.", "revision_conflict");
  if (value.code === "22023" || value.code === "23514") return fail(res, 400, "قيمة إعدادات المناوبات غير صالحة.", "invalid_settings");
  if (["42P01", "PGRST202", "PGRST205"].includes(String(value.code || ""))) {
    return fail(res, 503, "مخطط المناوبات المحلي غير مطبق بعد؛ لم تُحفظ أي تغييرات.", "shift_schema_missing");
  }
  return fail(res, 503, "تعذر الوصول إلى تخزين المناوبات؛ لم تُحفظ أي تغييرات.", "shift_storage_unavailable");
}

export function registerAtlasStaffShifts(app: Express, { db, guildAuth, botInGuild, sameOrigin }: Deps) {
  const load = async (req: Request, res: Response) => {
    noStore(res);
    const identity = await guildAuth(req, res);
    if (!identity) return null;
    const guild = Array.isArray(identity.guilds)
      ? identity.guilds.find((item: any) => item?.id === req.params.guildId)
      : null;
    if (!guild?.can_manage) {
      fail(res, 403, "تتطلب إدارة إعدادات المناوبات صلاحية مالك السيرفر أو Administrator.", "guild_permission_required");
      return null;
    }
    if (!await botInGuild(guild.id, res)) return null;
    if (!isSnowflake(guild.id) || !isSnowflake(identity.discordId)) {
      fail(res, 403, "تعذر التحقق من هوية Discord أو السيرفر.", "discord_identity_invalid");
      return null;
    }
    const snapshots = await db(`atlas_bot_guilds?guild_id=eq.${encodeURIComponent(guild.id)}&select=channels,roles,seen_at`);
    if (!snapshots?.[0]) {
      fail(res, 409, "لم تصل لقطة رتب وقنوات البوت بعد؛ شغّل البوت وانتظر المزامنة ثم أعد المحاولة.", "bot_snapshot_missing");
      return null;
    }
    const snapshot = snapshots[0];
    const roleIds = new Set<string>((Array.isArray(snapshot.roles) ? snapshot.roles : [])
      .map((item: any) => item?.id).filter(isSnowflake));
    const textChannelIds = new Set<string>((Array.isArray(snapshot.channels) ? snapshot.channels : [])
      .filter((item: any) => [0, 5].includes(Number(item?.type ?? 0)))
      .map((item: any) => item?.id).filter(isSnowflake));
    return { identity, guild, roleIds, textChannelIds };
  };

  const settingsPath = (guildId: string) =>
    `atlas_staff_shift_settings?guild_id=eq.${encodeURIComponent(guildId)}&select=guild_id,config,revision,updated_at`;
  const responseEnvelope = (guildId: string, row?: any) => ({
    guild_id: guildId,
    settings: row?.config && typeof row.config === "object" && !Array.isArray(row.config)
      ? row.config as StaffShiftSettings
      : copyDefault(),
    revision: Number.isSafeInteger(Number(row?.revision)) && Number(row?.revision) >= 0 ? Number(row.revision) : 0,
    updated_at: typeof row?.updated_at === "string" ? row.updated_at : null,
  });

  app.get("/api/atlas/dashboard/guilds/:guildId/shifts/settings", async (req, res) => {
    try {
      const found = await load(req, res);
      if (!found) return;
      const row = (await db(settingsPath(found.guild.id)))?.[0];
      return res.json(responseEnvelope(found.guild.id, row));
    } catch (error) {
      return storageFailure(res, error);
    }
  });

  app.get("/api/atlas/dashboard/guilds/:guildId/shifts/dashboard", async (req, res) => {
    noStore(res);
    try {
      const found = await load(req, res);
      if (!found) return;
      const limitValue = Number(req.query.limit ?? 50);
      const offsetValue = Number(req.query.offset ?? 0);
      const search = typeof req.query.q === "string" ? req.query.q.trim() : "";
      if (!Number.isInteger(limitValue) || limitValue < 1 || limitValue > 100 ||
          !Number.isInteger(offsetValue) || offsetValue < 0 || offsetValue > 10000 || search.length > 80) {
        return fail(res, 400, "معاملات البحث أو الصفحة غير صالحة.", "invalid_dashboard_query");
      }
      const settingsRow = (await db(settingsPath(found.guild.id)))?.[0];
      const config = settingsRow?.config && typeof settingsRow.config === "object" ? settingsRow.config : copyDefault();
      if (!config.enabled) return res.json({ guild_id: found.guild.id, enabled: false, members: [], logs: [], total_members: 0 });
      const result = await db("rpc/atlas_staff_shift_dashboard", {
        method: "POST",
        body: JSON.stringify({
          p_guild_id: found.guild.id,
          p_timezone: typeof config.timezone === "string" ? config.timezone : "UTC",
          p_search: search,
          p_limit: limitValue,
          p_offset: offsetValue,
        }),
      });
      if (!result || typeof result !== "object" || !Array.isArray(result.members) || !Array.isArray(result.logs)) {
        return fail(res, 503, "لم يؤكد مخزن المناوبات قراءة لوحة الإحصاءات.", "shift_storage_unavailable");
      }
      return res.json({ guild_id: found.guild.id, enabled: true, ...result });
    } catch (error) {
      return storageFailure(res, error);
    }
  });

  app.put("/api/atlas/dashboard/guilds/:guildId/shifts/settings", async (req, res) => {
    noStore(res);
    if (!sameOrigin(req)) return fail(res, 403, "طلب غير مسموح.", "origin_rejected");
    try {
      const found = await load(req, res);
      if (!found) return;
      const expectedRevision = req.body?.expected_revision;
      if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0) {
        return fail(res, 400, "رقم إصدار الإعدادات مفقود أو غير صالح.", "invalid_revision");
      }
      const requestedEventKey = req.get("idempotency-key");
      if (requestedEventKey && !/^[A-Za-z0-9_-]{8,100}$/.test(requestedEventKey)) {
        return fail(res, 400, "مفتاح إعادة المحاولة غير صالح.", "invalid_idempotency_key");
      }
      const checked = validateStaffShiftSettings(req.body?.settings, {
        roleIds: found.roleIds,
        textChannelIds: found.textChannelIds,
      });
      if (!checked.settings) return fail(res, 400, checked.error || "إعدادات المناوبات غير صالحة.", "invalid_settings");
      const saved = await db("rpc/atlas_save_staff_shift_settings", {
        method: "POST",
        body: JSON.stringify({
          p_guild_id: found.guild.id,
          p_config: checked.settings,
          p_actor_discord_id: found.identity.discordId,
          p_expected_revision: expectedRevision,
          p_event_key: requestedEventKey || randomUUID(),
        }),
      });
      if (!saved || typeof saved !== "object" || typeof saved.revision !== "number" || !saved.config) {
        return fail(res, 503, "لم يؤكد مخزن المناوبات حفظ الإعدادات.", "shift_storage_unavailable");
      }
      return res.json(responseEnvelope(found.guild.id, {
        config: saved.config,
        revision: saved.revision,
        updated_at: saved.updated_at,
      }));
    } catch (error) {
      return storageFailure(res, error);
    }
  });
}
