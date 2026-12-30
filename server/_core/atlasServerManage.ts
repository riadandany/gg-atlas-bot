// لوحة "تخصيص السيرفرات": للمالك أو لمن منحه المالك صلاحية الصفحة صراحةً.
// (رومات، رسائل، رتب الأعضاء). لا حذف جماعي ولا منشن إيفرون ولا طرد/حظر جماعي، بتصميم متعمد.
import type { Express, Request, Response } from "express";
import { canManageServerPage } from "./atlasAdminPermissions.js";

type Deps = { db: (path: string, init?: RequestInit) => Promise<any>; auth: any; sameOrigin: (req: Request) => boolean };
const API = "https://discord.com/api/v10";
const token = () => process.env.ATLAS_DISCORD_BOT_TOKEN || process.env.DISCORD_BOT_TOKEN || "";
const ID = /^[0-9]{5,30}$/;

function managePageOnly(req: Request, res: Response, next: () => void) {
  const admin = (req as Request & { admin?: { role?: string; permissions?: string[] } }).admin;
  if (!admin || !canManageServerPage(admin)) return res.status(403).json({ error: "يلزم منح صلاحية صفحة تخصيص السيرفرات من المالك." });
  next();
}

async function bot(path: string, init: RequestInit = {}) {
  const r = await fetch(`${API}/${path}`, { ...init, headers: { Authorization: `Bot ${token()}`, "Content-Type": "application/json", ...(init.headers || {}) } });
  if (r.status === 204) return { ok: true, status: 204, data: null as any };
  let data: any = null; try { data = await r.json(); } catch { /* no body */ }
  return { ok: r.ok, status: r.status, data };
}
function fail(res: Response, status: number, error: string) { return res.status(status).json({ error }); }
function discordError(data: any, fallback: string) { return typeof data?.message === "string" ? data.message : fallback; }
async function channelBelongsToGuild(guildId: string, channelId: string, expectedType?: number) {
  const r = await bot(`channels/${channelId}`);
  return r.ok && r.data?.guild_id === guildId && (expectedType === undefined || r.data?.type === expectedType);
}

export function registerServerManage(app: Express, { db, auth, sameOrigin }: Deps) {
  const log = (req: Request, action: string, guildId: string, detail: Record<string, unknown> = {}) => {
    const admin = (req as Request & { admin?: { id?: string } }).admin;
    void db("audit_logs", { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ actor_admin_id: admin?.id || "unknown", action, target_type: "guild", target_id: guildId, details: detail }) }).catch(() => {});
  };

  // السيرفرات التي يعضوها البوت فعلياً (ليس بالضرورة مربوطة بحساب على الموقع).
  app.get("/api/atlas/admin/manage/guilds", auth, managePageOnly, async (_req, res) => {
    if (!token()) return fail(res, 503, "البوت غير معدّ (لا يوجد توكن).");
    const guilds: any[] = []; let after = "";
    for (let page = 0; page < 20; page += 1) {
      const r = await bot(`users/@me/guilds?limit=200&with_counts=true${after ? `&after=${after}` : ""}`);
      if (!r.ok) return fail(res, 502, discordError(r.data, "تعذر تحميل قائمة السيرفرات."));
      if (!Array.isArray(r.data) || !r.data.length) break;
      guilds.push(...r.data); after = r.data[r.data.length - 1].id;
      if (r.data.length < 200) break;
    }
    return res.json(guilds.map((g) => ({ id: g.id, name: g.name, icon: g.icon ? `https://cdn.discordapp.com/icons/${g.id}/${g.icon}.png?size=64` : null, member_count: g.approximate_member_count ?? null })));
  });

  app.get("/api/atlas/admin/manage/guilds/:id", auth, managePageOnly, async (req, res) => {
    const id = req.params.id; if (!ID.test(id)) return fail(res, 400, "معرّف غير صالح.");
    const [channels, roles] = await Promise.all([bot(`guilds/${id}/channels`), bot(`guilds/${id}/roles`)]);
    if (!channels.ok) return fail(res, 404, "السيرفر غير متاح (قد يكون البوت غادره).");
    const byParent = new Map<string, any[]>();
    for (const c of channels.data as any[]) if (c.type !== 4) byParent.set(c.parent_id || "", [...(byParent.get(c.parent_id || "") || []), c]);
    const categories = (channels.data as any[]).filter((c) => c.type === 4).sort((a, b) => a.position - b.position)
      .map((c) => ({ id: c.id, name: c.name, channels: (byParent.get(c.id) || []).sort((a, b) => a.position - b.position).map((x) => ({ id: x.id, name: x.name, type: x.type === 2 ? "voice" : "text" })) }));
    const uncategorized = (byParent.get("") || []).map((x) => ({ id: x.id, name: x.name, type: x.type === 2 ? "voice" : "text" }));
    const sortedRoles = (roles.ok ? (roles.data as any[]) : []).filter((r) => r.name !== "@everyone").sort((a, b) => b.position - a.position).map((r) => ({ id: r.id, name: r.name, color: r.color }));
    return res.json({ categories, uncategorized, roles: sortedRoles });
  });

  // Per-guild bot member identity. Only images in this project's public atlas-media bucket are accepted.
  app.post("/api/atlas/admin/manage/guilds/:id/identity", auth, managePageOnly, async (req, res) => {
    if (!sameOrigin(req)) return fail(res, 403, "طلب غير مسموح.");
    const id = req.params.id;
    if (!ID.test(id)) return fail(res, 400, "معرّف غير صالح.");
    if (!token()) return fail(res, 503, "البوت غير معدّ.");
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const nick = typeof body.nick === "string" ? body.nick.trim() : "";
    const bio = typeof body.bio === "string" ? body.bio.trim() : "";
    if (nick.length > 32 || bio.length > 190) return fail(res, 400, "اللقب أو النبذة أطول من المسموح.");
    const payload: Record<string, unknown> = {};
    if (nick) payload.nick = nick;
    if (bio) payload.bio = bio;
    const storageBase = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || "";
    const storageOrigin = (() => { try { return new URL(storageBase).origin; } catch { return ""; } })();
    const imageData = async (value: unknown, maxBytes: number): Promise<string | null> => {
      if (typeof value !== "string" || value.length > 700) return null;
      let url: URL;
      try { url = new URL(value); } catch { return null; }
      if (!storageOrigin || url.origin !== storageOrigin || !/^\/storage\/v1\/object\/public\/atlas-media\/[A-Za-z0-9/_-]+\.(?:png|jpe?g|gif)$/i.test(url.pathname)) return null;
      const response = await fetch(url.toString(), { redirect: "error", signal: AbortSignal.timeout(8000) });
      if (!response.ok) return null;
      const type = (response.headers.get("content-type") || "").split(";")[0].toLowerCase();
      if (!["image/png", "image/jpeg", "image/gif"].includes(type)) return null;
      const buffer = Buffer.from(await response.arrayBuffer());
      if (!buffer.length || buffer.length > maxBytes) return null;
      const signatureOk = type === "image/png" ? buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
        : type === "image/jpeg" ? buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff
        : buffer.length >= 6 && ["GIF87a", "GIF89a"].includes(buffer.subarray(0, 6).toString("ascii"));
      if (!signatureOk) return null;
      return `data:${type};base64,${buffer.toString("base64")}`;
    };
    for (const [field, max] of [["avatar", 256_000], ["banner", 380_000]] as const) {
      const value = body[field];
      if (typeof value === "string" && value) {
        const data = await imageData(value, max);
        if (!data) return fail(res, 400, `صورة ${field === "avatar" ? "الملف الشخصي" : "البانر"} غير صالحة؛ ارفع PNG/JPEG/GIF من التخزين المعتمد وبحجم أصغر.`);
        payload[field] = data;
      }
    }
    if (!Object.keys(payload).length) return fail(res, 400, "أدخل تعديلًا واحدًا على الأقل قبل الحفظ.");
    const result = await bot(`guilds/${id}/members/@me`, { method: "PATCH", body: JSON.stringify(payload) });
    if (!result.ok) return fail(res, result.status === 429 ? 429 : 502, result.status === 403 ? "البوت لا يملك صلاحية تعديل عضويته أو اللقب في هذا السيرفر." : discordError(result.data, "رفض Discord تعديل هوية البوت."));
    log(req, "manage.guild.identity.update", id, { fields: Object.keys(payload).filter((field) => field !== "avatar" && field !== "banner").concat([...(payload.avatar ? ["avatar"] : []), ...(payload.banner ? ["banner"] : [])]) });
    return res.json({ ok: true });
  });

  // دعوة لا تنتهي ولا تضع حداً لعدد الاستخدامات؛ Discord قد يعيد استخدام دعوة مشابهة.
  app.post("/api/atlas/admin/manage/guilds/:id/invite", auth, managePageOnly, async (req, res) => {
    if (!sameOrigin(req)) return fail(res, 403, "طلب غير مسموح.");
    const id = req.params.id;
    if (!ID.test(id)) return fail(res, 400, "معرّف غير صالح.");
    if (!token()) return fail(res, 503, "البوت غير معدّ (لا يوجد توكن). ");

    const channels = await bot(`guilds/${id}/channels`);
    if (!channels.ok) return fail(res, channels.status === 404 ? 404 : 502, discordError(channels.data, "السيرفر غير متاح للبوت."));
    if (!Array.isArray(channels.data)) return fail(res, 502, "تعذر جلب قنوات السيرفر من Discord.");
    const textChannels = channels.data.filter((c: any) => [0, 5].includes(c.type));
    const otherInviteChannels = channels.data.filter((c: any) => [2, 13].includes(c.type));
    const candidates = [...textChannels, ...otherInviteChannels];
    if (!candidates.length) return fail(res, 409, "لا توجد قناة صالحة لإنشاء رابط دعوة.");

    for (const channel of candidates) {
      const invite = await bot(`channels/${channel.id}/invites`, {
        method: "POST",
        body: JSON.stringify({ max_age: 0, max_uses: 0, temporary: false, unique: false }),
      });
      if (invite.ok && typeof invite.data?.code === "string" && /^[A-Za-z0-9-]{2,64}$/.test(invite.data.code)) {
        const url = `https://discord.gg/${invite.data.code}`;
        log(req, "manage.guild.invite.create", id, { channel: channel.id, max_age: 0, max_uses: 0 });
        return res.status(201).json({ url, max_age: 0, max_uses: 0 });
      }
      if (invite.status !== 403 && invite.data?.code !== 50013) {
        return fail(res, invite.status === 429 ? 429 : 502, discordError(invite.data, "تعذر إنشاء رابط الدعوة من Discord."));
      }
    }
    return fail(res, 403, "لا يملك البوت صلاحية إنشاء دعوة فورية في أي قناة؛ امنحه CREATE_INSTANT_INVITE في قناة مناسبة.");
  });

  app.post("/api/atlas/admin/manage/guilds/:id/channels", auth, managePageOnly, async (req, res) => {
    if (!sameOrigin(req)) return fail(res, 403, "طلب غير مسموح.");
    const id = req.params.id; if (!ID.test(id)) return fail(res, 400, "معرّف غير صالح.");
    const name = String(req.body?.name || "").trim(), type = req.body?.type === "voice" ? 2 : req.body?.type === "category" ? 4 : 0;
    const parentId = typeof req.body?.parent_id === "string" && ID.test(req.body.parent_id) ? req.body.parent_id : undefined;
    if (!name || name.length > 100) return fail(res, 400, "اسم الروم من حرف إلى 100 حرف.");
    if (parentId && !(await channelBelongsToGuild(id, parentId, 4))) return fail(res, 400, "التصنيف المحدد غير موجود في هذا السيرفر.");
    const r = await bot(`guilds/${id}/channels`, { method: "POST", body: JSON.stringify({ name, type, parent_id: parentId }) });
    if (!r.ok) return fail(res, 502, discordError(r.data, "تعذر إنشاء الروم."));
    log(req, "manage.channel.create", id, { channel: r.data.id, name });
    return res.status(201).json({ id: r.data.id, name: r.data.name });
  });

  app.delete("/api/atlas/admin/manage/guilds/:id/channels/:channelId", auth, managePageOnly, async (req, res) => {
    if (!sameOrigin(req)) return fail(res, 403, "طلب غير مسموح.");
    const { id, channelId } = req.params; if (!ID.test(id) || !ID.test(channelId)) return fail(res, 400, "معرّف غير صالح.");
    if (!(await channelBelongsToGuild(id, channelId))) return fail(res, 404, "الروم غير موجود في هذا السيرفر.");
    const r = await bot(`channels/${channelId}`, { method: "DELETE" });
    if (!r.ok) return fail(res, 502, discordError(r.data, "تعذر حذف الروم."));
    log(req, "manage.channel.delete", id, { channel: channelId });
    return res.json({ deleted: true });
  });

  app.post("/api/atlas/admin/manage/guilds/:id/channels/:channelId/message", auth, managePageOnly, async (req, res) => {
    if (!sameOrigin(req)) return fail(res, 403, "طلب غير مسموح.");
    const { id, channelId } = req.params; if (!ID.test(id) || !ID.test(channelId)) return fail(res, 400, "معرّف غير صالح.");
    const content = String(req.body?.content || "").trim();
    if (!content || content.length > 2000) return fail(res, 400, "الرسالة من حرف إلى 2000 حرف.");
    if (!(await channelBelongsToGuild(id, channelId))) return fail(res, 404, "الروم غير موجود في هذا السيرفر.");
    const r = await bot(`channels/${channelId}/messages`, { method: "POST", body: JSON.stringify({ content, allowed_mentions: { parse: [] } }) });
    if (!r.ok) return fail(res, 502, discordError(r.data, "تعذر إرسال الرسالة."));
    log(req, "manage.message.send", id, { channel: channelId });
    return res.status(201).json({ id: r.data.id });
  });

  app.post("/api/atlas/admin/manage/guilds/:id/members/:userId/roles/:roleId", auth, managePageOnly, async (req, res) => {
    if (!sameOrigin(req)) return fail(res, 403, "طلب غير مسموح.");
    const { id, userId, roleId } = req.params; if (![id, userId, roleId].every((x) => ID.test(x))) return fail(res, 400, "معرّف غير صالح.");
    const roleList = await bot(`guilds/${id}/roles`);
    if (!roleList.ok || !Array.isArray(roleList.data)) return fail(res, 502, "تعذر التحقق من رتب السيرفر.");
    if (!roleList.data.some((role: any) => role.id === roleId && role.name !== "@everyone")) return fail(res, 404, "الرتبة غير موجودة في هذا السيرفر.");
    const remove = req.query.remove === "1";
    const r = await bot(`guilds/${id}/members/${userId}/roles/${roleId}`, { method: remove ? "DELETE" : "PUT" });
    if (!r.ok) return fail(res, 502, discordError(r.data, "تعذر تعديل الرتبة. تأكد أن رتبة البوت أعلى منها."));
    log(req, remove ? "manage.role.remove" : "manage.role.add", id, { user: userId, role: roleId });
    return res.json({ ok: true });
  });

  // يُخرج البوت من السيرفر فقط، ولا يحذف أي محتوى داخله.
  app.post("/api/atlas/admin/manage/guilds/:id/leave", auth, managePageOnly, async (req, res) => {
    if (!sameOrigin(req)) return fail(res, 403, "طلب غير مسموح.");
    const id = req.params.id; if (!ID.test(id)) return fail(res, 400, "معرّف غير صالح.");
    const r = await bot(`users/@me/guilds/${id}`, { method: "DELETE" });
    if (!r.ok) return fail(res, 502, discordError(r.data, "تعذر إخراج البوت من السيرفر."));
    log(req, "manage.guild.leave", id, {});
    return res.json({ left: true });
  });
}
