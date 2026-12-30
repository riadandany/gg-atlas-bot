import type { Express, Request, Response } from "express";
import {
  DEFAULT_GUILD_SITE_CONFIG,
  normalizeGuildSiteSlug,
  normalizeGuildSiteConfig,
  publicGuildSiteFields,
  validateGuildSiteConfig,
  type GuildSiteConfig,
} from "../../shared/guildSite.js";

type Deps = {
  db: (path: string, init?: RequestInit) => Promise<any>;
  guildAuth: (req: Request, res: Response) => Promise<any>;
  botInGuild: (id: string, res: Response) => Promise<boolean>;
  sameOrigin: (req: Request) => boolean;
  guildStats?: (guildId: string) => Promise<{ member_count?: number; online_count?: number }>;
};

const fail = (res: Response, status: number, error: string, code = "guild_site") => res.status(status).json({ error, code });
const noStore = (res: Response) => res.setHeader("Cache-Control", "no-store");
const snowflake = (value: unknown): value is string => typeof value === "string" && /^\d{17,20}$/.test(value);
const storageFailure = (res: Response, error: unknown) => {
  const value = error && typeof error === "object" ? error as { code?: unknown } : {};
  if (value.code === "23505") return fail(res, 409, "هذا الرابط مستخدم بالفعل؛ اختر رابطًا مختلفًا.", "slug_conflict");
  if (["42P01", "PGRST202", "PGRST205"].includes(String(value.code || ""))) return fail(res, 503, "جدول صفحات السيرفر غير موجود بعد؛ لم يتم حفظ أي تغيير.", "guild_site_schema_missing");
  return fail(res, 503, "تعذر الوصول إلى تخزين صفحة السيرفر؛ لم يتم تأكيد الحفظ.", "guild_site_storage_unavailable");
};

function cleanStoredConfig(raw: unknown): GuildSiteConfig | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  return normalizeGuildSiteConfig(raw);
}

export function registerAtlasGuildSites(app: Express, { db, guildAuth, botInGuild, sameOrigin, guildStats }: Deps) {
  const loadManager = async (req: Request, res: Response) => {
    noStore(res);
    const identity = await guildAuth(req, res);
    if (!identity) return null;
    const guild = Array.isArray(identity.guilds) ? identity.guilds.find((item: any) => item?.id === req.params.guildId) : null;
    if (!guild?.can_manage) {
      fail(res, 403, "تتطلب إدارة صفحة السيرفر صلاحية مالك السيرفر أو Administrator.", "guild_permission_required");
      return null;
    }
    if (!snowflake(guild.id) || !snowflake(identity.discordId)) {
      fail(res, 403, "تعذر التحقق من هوية Discord أو السيرفر.", "discord_identity_invalid");
      return null;
    }
    if (!await botInGuild(guild.id, res)) return null;
    return { identity, guild };
  };

  app.get("/api/atlas/dashboard/guilds/:guildId/site-page", async (req, res) => {
    try {
      const found = await loadManager(req, res);
      if (!found) return;
      const rows = await db(`atlas_guild_site_pages?guild_id=eq.${encodeURIComponent(found.guild.id)}&select=guild_id,slug,is_published,config,updated_at&limit=1`);
      const stored = rows?.[0];
      const config = cleanStoredConfig(stored?.config);
      return res.json({
        guild_id: found.guild.id,
        config: config ? { ...config, published: Boolean(stored.is_published) } : {
          ...DEFAULT_GUILD_SITE_CONFIG,
          title: typeof found.guild.name === "string" ? found.guild.name.slice(0, 80) : "سيرفر Discord",
        },
        updated_at: typeof stored?.updated_at === "string" ? stored.updated_at : null,
      });
    } catch (error) {
      return storageFailure(res, error);
    }
  });

  app.post("/api/atlas/dashboard/guilds/:guildId/site-page", async (req, res) => {
    noStore(res);
    if (!sameOrigin(req)) return fail(res, 403, "تم رفض الطلب لعدم تطابق مصدره.", "origin_mismatch");
    try {
      const found = await loadManager(req, res);
      if (!found) return;
      const body = req.body && typeof req.body === "object" && !Array.isArray(req.body) ? req.body : {};
      const config = body.config;
      if (!validateGuildSiteConfig(config) || normalizeGuildSiteSlug(config.slug) !== config.slug) {
        return fail(res, 400, "تحقق من الرابط والوصف والدعوة والبيانات والألوان قبل الحفظ.", "invalid_guild_site_config");
      }
      const rows = await db("atlas_guild_site_pages?on_conflict=guild_id", {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates,return=representation" },
        body: JSON.stringify([{
          guild_id: found.guild.id,
          slug: config.slug,
          is_published: config.published,
          config,
          updated_by: found.identity.discordId,
        }]),
      });
      const saved = rows?.[0];
      if (!saved) return fail(res, 503, "لم يؤكد مخزن البيانات حفظ إعدادات الصفحة.", "guild_site_storage_unavailable");
      return res.json({ ok: true, config: { ...config, published: Boolean(saved.is_published) }, updated_at: saved.updated_at || null });
    } catch (error) {
      return storageFailure(res, error);
    }
  });

  app.get("/api/atlas/public/guild-pages/:slug", async (req, res) => {
    noStore(res);
    const slug = normalizeGuildSiteSlug(req.params.slug);
    if (!slug) return fail(res, 404, "لم نعثر على صفحة عامة بهذا الرابط.", "guild_page_not_found");
    try {
      const rows = await db(`atlas_guild_site_pages?slug=eq.${encodeURIComponent(slug)}&is_published=is.true&select=guild_id,slug,config&limit=1`);
      const row = rows?.[0];
      const config = cleanStoredConfig(row?.config);
      if (!row || !config || !config.published) return fail(res, 404, "لم نعثر على صفحة عامة بهذا الرابط.", "guild_page_not_found");
      const fields = publicGuildSiteFields(config);
      const response: Record<string, unknown> = { page: fields };
      if ((config.showMembers || config.showOnline) && guildStats) {
        const stats: { member_count?: number; online_count?: number } = await guildStats(String(row.guild_id || "")).catch(() => ({}));
        if (config.showMembers && Number.isSafeInteger(stats.member_count) && Number(stats.member_count) >= 0) response.member_count = stats.member_count;
        if (config.showOnline && Number.isSafeInteger(stats.online_count) && Number(stats.online_count) >= 0) response.online_count = stats.online_count;
      }
      return res.json(response);
    } catch (error) {
      return storageFailure(res, error);
    }
  });
}
