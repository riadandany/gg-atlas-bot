import type { Express, Request, Response, RequestHandler } from "express";

type Deps = {
  db: (path: string, init?: RequestInit) => Promise<any>;
  auth: RequestHandler;
  allow: (permission: any) => RequestHandler;
  sameOrigin: (req: Request) => boolean;
  user: (req: Request, res: Response) => Promise<{ userId: string } | null>;
};
const TABLE = "atlas_server_templates";
const LIKES = "atlas_template_likes";
const RATINGS = "atlas_template_ratings";
const COMMENTS = "atlas_template_comments";
const FOLLOWS = "atlas_template_follows";
const CODE = /^(?:https:\/\/)?(?:discord\.new\/|discord(?:app)?\.com\/template\/)([A-Za-z0-9]{2,32})\/?$/;
const isUuid = (v: string) => /^[0-9a-f-]{36}$/i.test(v);

export function registerAtlasTemplates(app: Express, { db, auth, allow, sameOrigin, user }: Deps) {
  const guard = (run: (req: Request, res: Response) => Promise<unknown>): RequestHandler => (req, res) => {
    run(req, res).catch((error) => { console.error("templates", error); if (!res.headersSent) res.status(500).json({ error: "تعذر تنفيذ الطلب." }); });
  };
  const approved = async (id: string) => isUuid(id) && (await db(`${TABLE}?id=eq.${id}&status=eq.approved&is_visible=eq.true&select=id`))?.length > 0;
  const socialInput = (req: Request, res: Response) => {
    if (!sameOrigin(req)) { res.status(403).json({ error: "طلب مرفوض." }); return null; }
    const id = String(req.params.id || "");
    if (!isUuid(id)) { res.status(400).json({ error: "معرّف قالب غير صالح." }); return null; }
    return id;
  };
  const signedUser = async (req: Request, res: Response) => {
    const me = await user(req, res);
    if (!me) { if (!res.headersSent) res.status(401).json({ error: "سجّل الدخول للتفاعل مع القوالب." }); return null; }
    return me;
  };
  async function add(req: Request, res: Response, owner: string, status: "pending" | "approved") {
    const code = CODE.exec(String(req.body?.link || "").trim())?.[1];
    if (!code) return res.status(400).json({ error: "ضع رابط قالب مثل https://discord.new/xxxx" });
    const token = process.env.ATLAS_DISCORD_BOT_TOKEN || process.env.DISCORD_BOT_TOKEN;
    const found = await fetch(`https://discord.com/api/v10/guilds/templates/${code}`, { headers: token ? { Authorization: `Bot ${token}` } : {} });
    if (!found.ok) return res.status(400).json({ error: "تعذر التحقق من القالب لدى ديسكورد." });
    const info: any = await found.json();
    if ((await db(`${TABLE}?code=eq.${code}&select=id`))?.length) return res.status(409).json({ error: "هذا القالب مضاف من قبل." });
    if (status === "pending" && (await db(`${TABLE}?submitted_by=eq.${encodeURIComponent(owner)}&status=eq.pending&select=id`))?.length >= 3)
      return res.status(429).json({ error: "لديك 3 قوالب بانتظار المراجعة." });
    await db(TABLE, { method: "POST", body: JSON.stringify({ code, title: String(info.name).slice(0, 100), description: String(info.description || "").slice(0, 200), status, submitted_by: owner, tags: [], category: "عام", banner_url: null, preview_image_url: null, is_visible: true }) });
    return res.json({ status });
  }

  const list = (filter: string) => db(`${TABLE}?${filter}select=id,code,title,description,status,tags,category,banner_url,preview_image_url,is_visible,submitted_by,created_at&order=created_at.desc&limit=100`);
  const managedFields = (body: any) => {
    const title = typeof body?.title === "string" ? body.title.trim() : "";
    const description = typeof body?.description === "string" ? body.description.trim() : "";
    const tags = body?.tags;
    const category = typeof body?.category === "string" ? body.category.trim() : "عام";
    const bannerUrl = typeof body?.banner_url === "string" ? body.banner_url.trim() : "";
    const previewUrl = typeof body?.preview_image_url === "string" ? body.preview_image_url.trim() : "";
    const uploadedImage = (value: string) => {
      if (!value) return true;
      try {
        const url = new URL(value);
        const base = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || "";
        return url.protocol === "https:" && url.pathname.startsWith("/storage/v1/object/public/atlas-media/") && Boolean(base) && url.host === new URL(base).host;
      } catch { return false; }
    };
    if (!title || title.length > 100 || description.length > 1000 || !Array.isArray(tags) || tags.length > 10 || tags.some((tag: unknown) => typeof tag !== "string" || tag.trim().length < 1 || tag.trim().length > 32) || !category || category.length > 50 || !uploadedImage(bannerUrl) || !uploadedImage(previewUrl) || bannerUrl.length > 1000 || previewUrl.length > 1000) return null;
    return { title, description, category, banner_url: bannerUrl || null, preview_image_url: previewUrl || null, tags: [...new Set(tags.map((tag: string) => tag.trim().replace(/^#/, "")))] };
  };
  const withAuthors = async (templates: any[]) => {
    const userIds = [...new Set(templates.map((template) => template.submitted_by).filter((id): id is string => typeof id === "string" && id !== "admin"))];
    if (!userIds.length) return templates.map((template) => ({ ...template, author: null }));
    const profiles = await db(`atlas_discord_users?user_id=in.(${userIds.map(encodeURIComponent).join(",")})&select=user_id,username,display_name,avatar_url`);
    const profileMap = new Map<string, any>((Array.isArray(profiles) ? profiles : []).map((profile: any) => [String(profile.user_id), profile]));
    return templates.map((template) => {
      const profile = profileMap.get(template.submitted_by);
      return { ...template, author: profile ? { username: String(profile.username || "عضو"), display_name: String(profile.display_name || profile.username || "عضو"), avatar_url: typeof profile.avatar_url === "string" ? profile.avatar_url : null } : null };
    });
  };
  const categoryAllowed = async (category: string, existingCategory?: string) => {
    const rows = await db("site_settings?key=eq.template_categories&select=value");
    let value = rows?.[0]?.value;
    if (typeof value === "string" && value.trim().startsWith("[")) { try { value = JSON.parse(value); } catch { /* Read plain-text categories below. */ } }
    const configured = Array.isArray(value) ? value : typeof value === "string" ? value.split(/[\n,،]/) : [];
    const allowed = configured.filter((item: unknown): item is string => typeof item === "string").map((item: string) => item.trim()).filter(Boolean);
    return category === existingCategory || (allowed.length ? allowed : ["عام"]).includes(category);
  };
  const managedUser = async (req: Request, res: Response) => {
    if (!sameOrigin(req)) { res.status(403).json({ error: "طلب مرفوض." }); return null; }
    return signedUser(req, res);
  };
  app.get("/api/atlas/dashboard/templates", guard(async (req, res) => {
    const me = await user(req, res); if (!me) return;
    res.json({ templates: await withAuthors(await list(`submitted_by=eq.${encodeURIComponent(me.userId)}&`)) });
  }));
  app.post("/api/atlas/dashboard/templates/manage", guard(async (req, res) => {
    const me = await managedUser(req, res); if (!me) return;
    const fields = managedFields(req.body);
    if (!fields) return res.status(400).json({ error: "تحقق من الاسم (1–100)، الوصف (حتى 1000)، والهاشتاقات (حتى 10، وكل منها حتى 32 حرفاً)." });
    if (!await categoryAllowed(fields.category)) return res.status(400).json({ error: "اختر تصنيفاً متاحاً من القائمة التي يحددها الأدمن." });
    const code = CODE.exec(String(req.body?.link || "").trim())?.[1];
    if (!code) return res.status(400).json({ error: "أدخل رابط قالب Discord موجوداً وصالحاً؛ إنشاء قالب Discord مباشرة غير متاح هنا." });
    const token = process.env.ATLAS_DISCORD_BOT_TOKEN || process.env.DISCORD_BOT_TOKEN;
    const found = await fetch(`https://discord.com/api/v10/guilds/templates/${code}`, { headers: token ? { Authorization: `Bot ${token}` } : {} });
    if (!found.ok) return res.status(400).json({ error: "تعذر التحقق من القالب لدى Discord." });
    if ((await db(`${TABLE}?code=eq.${code}&select=id`))?.length) return res.status(409).json({ error: "هذا القالب مضاف من قبل." });
    await db(TABLE, { method: "POST", body: JSON.stringify({ ...fields, code, status: "approved", submitted_by: me.userId, is_visible: true }) });
    res.json({ ok: true });
  }));
  app.patch("/api/atlas/dashboard/templates/:id", guard(async (req, res) => {
    const me = await managedUser(req, res); if (!me) return;
    const id = String(req.params.id); if (!isUuid(id)) return res.status(400).json({ error: "معرّف قالب غير صالح." });
    const rows = await db(`${TABLE}?id=eq.${id}&submitted_by=eq.${encodeURIComponent(me.userId)}&select=id,category`);
    if (!rows?.length) return res.status(404).json({ error: "القالب غير موجود أو لا تملكه." });
    const fields = managedFields(req.body);
    if (!fields || typeof req.body?.is_visible !== "boolean") return res.status(400).json({ error: "بيانات القالب غير صالحة." });
    if (!await categoryAllowed(fields.category, rows[0]?.category)) return res.status(400).json({ error: "اختر تصنيفاً متاحاً من القائمة التي يحددها الأدمن." });
    await db(`${TABLE}?id=eq.${id}&submitted_by=eq.${encodeURIComponent(me.userId)}`, { method: "PATCH", body: JSON.stringify({ ...fields, is_visible: req.body.is_visible }) });
    res.json({ ok: true });
  }));
  app.delete("/api/atlas/dashboard/templates/:id", guard(async (req, res) => {
    const me = await managedUser(req, res); if (!me) return;
    const id = String(req.params.id); if (!isUuid(id)) return res.status(400).json({ error: "معرّف قالب غير صالح." });
    const rows = await db(`${TABLE}?id=eq.${id}&submitted_by=eq.${encodeURIComponent(me.userId)}&select=id`);
    if (!rows?.length) return res.status(404).json({ error: "القالب غير موجود أو لا تملكه." });
    await db(`${TABLE}?id=eq.${id}&submitted_by=eq.${encodeURIComponent(me.userId)}`, { method: "DELETE" });
    res.json({ ok: true });
  }));
  app.get("/api/atlas/public/templates", guard(async (_req, res) => {
    const templates = await db(`${TABLE}?status=eq.approved&is_visible=eq.true&select=id,code,title,description,status,tags,category,banner_url,preview_image_url,is_visible,submitted_by,created_at&order=created_at.desc&limit=100`);
    res.json({ templates: await withAuthors(Array.isArray(templates) ? templates : []) });
  }));
  app.get("/api/atlas/public/templates/:code", guard(async (req, res) => {
    const code = String(req.params.code);
    if (!/^[A-Za-z0-9]{2,32}$/.test(code) || !(await db(`${TABLE}?code=eq.${code}&status=eq.approved&is_visible=eq.true&select=id`))?.length) return res.status(404).json({ error: "القالب غير موجود." });
    const token = process.env.ATLAS_DISCORD_BOT_TOKEN || process.env.DISCORD_BOT_TOKEN;
    const found = await fetch(`https://discord.com/api/v10/guilds/templates/${code}`, { headers: token ? { Authorization: `Bot ${token}` } : {} });
    if (!found.ok) return res.status(502).json({ error: "تعذر قراءة القالب من ديسكورد." });
    const info: any = await found.json(); const guild = info.serialized_source_guild || {};
    res.setHeader("Cache-Control", "public, max-age=300");
    res.json({ uses: Number(info.usage_count) || 0, roles: (guild.roles || []).map((r: any) => String(r.name)).filter((n: string) => n !== "@everyone"), channels: (guild.channels || []).map((c: any) => ({ id: String(c.id), name: String(c.name), type: Number(c.type), parent: c.parent_id == null ? null : String(c.parent_id), position: Number(c.position) || 0 })) });
  }));

  app.get("/api/atlas/public/templates/:id/social", guard(async (req, res) => {
    const id = String(req.params.id);
    if (!(await approved(id))) return res.status(404).json({ error: "القالب غير موجود." });
    const [likes, ratings, comments] = await Promise.all([
      db(`${LIKES}?template_id=eq.${id}&select=user_id`), db(`${RATINGS}?template_id=eq.${id}&select=rating`),
      db(`${COMMENTS}?template_id=eq.${id}&select=id,body,created_at&order=created_at.desc&limit=50`),
    ]);
    const me = await user(req, res).catch(() => null);
    const mineLike = me ? await db(`${LIKES}?template_id=eq.${id}&user_id=eq.${encodeURIComponent(me.userId)}&select=user_id`) : [];
    const mineRating = me ? await db(`${RATINGS}?template_id=eq.${id}&user_id=eq.${encodeURIComponent(me.userId)}&select=rating`) : [];
    const values = Array.isArray(ratings) ? ratings.map((x: any) => Number(x.rating)).filter((x: number) => x >= 1 && x <= 5) : [];
    res.json({ likes: Array.isArray(likes) ? likes.length : 0, liked: !!mineLike?.length, ratingCount: values.length, averageRating: values.length ? values.reduce((a: number, b: number) => a + b, 0) / values.length : null, myRating: mineRating?.[0]?.rating || null, comments: Array.isArray(comments) ? comments : [] });
  }));
  const mutate = (table: string, kind: "like" | "rating" | "comment") => guard(async (req, res) => {
    const id = socialInput(req, res); if (!id) return;
    const me = await signedUser(req, res); if (!me) return;
    if (!(await approved(id))) return res.status(404).json({ error: "القالب غير موجود." });
    let row: any = { template_id: id, user_id: me.userId };
    if (kind === "rating") {
      const rating = req.body?.rating;
      if (!Number.isInteger(rating) || rating < 1 || rating > 5) return res.status(400).json({ error: "اختر تقييماً من 1 إلى 5." });
      row.rating = rating;
    }
    if (kind === "comment") {
      const body = typeof req.body?.body === "string" ? req.body.body.trim() : "";
      if (!body || [...body].length > 500) return res.status(400).json({ error: "اكتب تعليقاً من 1 إلى 500 حرف." });
      row.body = body;
    }
    if (kind === "like") {
      const existing = await db(`${table}?template_id=eq.${id}&user_id=eq.${encodeURIComponent(me.userId)}&select=user_id`);
      if (existing?.length) await db(`${table}?template_id=eq.${id}&user_id=eq.${encodeURIComponent(me.userId)}`, { method: "DELETE" });
      else await db(table, { method: "POST", body: JSON.stringify(row) });
    } else if (kind === "comment") {
      await db(table, { method: "POST", body: JSON.stringify(row) });
    } else {
      const existing = await db(`${table}?template_id=eq.${id}&user_id=eq.${encodeURIComponent(me.userId)}&select=user_id`);
      await db(existing?.length ? `${table}?template_id=eq.${id}&user_id=eq.${encodeURIComponent(me.userId)}` : table, { method: existing?.length ? "PATCH" : "POST", body: JSON.stringify(row) });
    }
    res.json({ ok: true });
  });
  app.post("/api/atlas/public/templates/:id/like", mutate(LIKES, "like"));
  app.post("/api/atlas/public/templates/:id/rating", mutate(RATINGS, "rating"));
  app.post("/api/atlas/public/templates/:id/comments", mutate(COMMENTS, "comment"));

  app.get("/api/atlas/dashboard/template-profile", guard(async (req, res) => {
    const me = await user(req, res); if (!me) return;
    const templates = await db(`${TABLE}?submitted_by=eq.${encodeURIComponent(me.userId)}&select=id,code,title,description,status,tags,category,banner_url,preview_image_url,is_visible,submitted_by,created_at&order=created_at.desc&limit=100`);
    const ids = (Array.isArray(templates) ? templates : []).map((item: any) => item.id).filter((id: string) => isUuid(id));
    const comments = ids.length ? await db(`${COMMENTS}?template_id=in.(${ids.join(",")})&select=id,template_id,body,created_at&order=created_at.desc&limit=100`) : [];
    const [followers, following] = await Promise.all([
      db(`${FOLLOWS}?followed_id=eq.${encodeURIComponent(me.userId)}&select=follower_id,created_at&order=created_at.desc&limit=100`),
      db(`${FOLLOWS}?follower_id=eq.${encodeURIComponent(me.userId)}&select=followed_id,created_at&order=created_at.desc&limit=100`),
    ]);
    const followerIds = (Array.isArray(followers) ? followers : []).map((row: any) => row.follower_id).filter((value: unknown): value is string => typeof value === "string");
    const profiles = followerIds.length ? await db(`atlas_discord_users?user_id=in.(${followerIds.map(encodeURIComponent).join(",")})&select=user_id,username,display_name,avatar_url`) : [];
    const profileMap = new Map<string, any>((Array.isArray(profiles) ? profiles : []).map((profile: any) => [String(profile.user_id), profile]));
    const namedFollowers = (Array.isArray(followers) ? followers : []).map((row: any) => { const profile = profileMap.get(String(row.follower_id)); return { follower_id: row.follower_id, display_name: profile?.display_name || profile?.username || "عضو", avatar_url: profile?.avatar_url || null }; });
    res.json({ templates: templates || [], comments: comments || [], followers: namedFollowers, following: following || [] });
  }));
  app.get("/api/atlas/public/template-users/:id", guard(async (req, res) => {
    const id = String(req.params.id); if (!id || id.length > 100) return res.status(400).json({ error: "معرّف المستخدم غير صالح." });
    const [followers, me] = await Promise.all([db(`${FOLLOWS}?followed_id=eq.${encodeURIComponent(id)}&select=follower_id&limit=1000`), user(req, res).catch(() => null)]);
    const following = me ? await db(`${FOLLOWS}?follower_id=eq.${encodeURIComponent(me.userId)}&followed_id=eq.${encodeURIComponent(id)}&select=follower_id`) : [];
    res.json({ followerCount: Array.isArray(followers) ? followers.length : 0, following: Boolean(following?.length) });
  }));
  app.post("/api/atlas/public/template-users/:id/follow", guard(async (req, res) => {
    if (!sameOrigin(req)) return res.status(403).json({ error: "طلب مرفوض." });
    const target = String(req.params.id), me = await signedUser(req, res); if (!me) return;
    if (!target || target === me.userId || target.length > 100) return res.status(400).json({ error: "لا يمكن متابعة هذا الحساب." });
    const exists = await db(`${FOLLOWS}?follower_id=eq.${encodeURIComponent(me.userId)}&followed_id=eq.${encodeURIComponent(target)}&select=follower_id`);
    if (exists?.length) await db(`${FOLLOWS}?follower_id=eq.${encodeURIComponent(me.userId)}&followed_id=eq.${encodeURIComponent(target)}`, { method: "DELETE" });
    else await db(FOLLOWS, { method: "POST", body: JSON.stringify({ follower_id: me.userId, followed_id: target }) });
    res.json({ following: !exists?.length });
  }));

  app.post("/api/atlas/dashboard/templates", guard(async (req, res) => { if (!sameOrigin(req)) return res.status(403).json({ error: "طلب مرفوض." }); const me = await user(req, res); if (me) await add(req, res, me.userId, "pending"); }));
  app.get("/api/atlas/admin/templates", auth, allow("settings:write"), guard(async (_req, res) => res.json({ templates: await withAuthors(await list("")) })));
  app.post("/api/atlas/admin/templates", auth, allow("settings:write"), guard(async (req, res) => { if (!sameOrigin(req)) return res.status(403).json({ error: "طلب مرفوض." }); await add(req, res, "admin", "approved"); }));
  app.post("/api/atlas/admin/templates/:id/:action", auth, allow("settings:write"), guard(async (req, res) => {
    const id = String(req.params.id), action = req.params.action;
    if (!sameOrigin(req) || !isUuid(id) || !["approve", "delete"].includes(String(action))) return res.status(400).json({ error: "طلب غير صالح." });
    await db(`${TABLE}?id=eq.${id}`, action === "delete" ? { method: "DELETE" } : { method: "PATCH", body: JSON.stringify({ status: "approved" }) }); res.json({ ok: true });
  }));
  app.patch("/api/atlas/admin/templates/:id", auth, allow("settings:write"), guard(async (req, res) => {
    const id = String(req.params.id); if (!sameOrigin(req) || !isUuid(id)) return res.status(400).json({ error: "طلب غير صالح." });
    const fields = managedFields(req.body);
    if (!fields || typeof req.body?.is_visible !== "boolean") return res.status(400).json({ error: "بيانات القالب غير صالحة." });
    await db(`${TABLE}?id=eq.${id}`, { method: "PATCH", body: JSON.stringify({ ...fields, is_visible: req.body.is_visible }) });
    res.json({ ok: true });
  }));
  app.delete("/api/atlas/admin/templates/:id/comments/:commentId", auth, allow("settings:write"), guard(async (req, res) => {
    const id = String(req.params.id), commentId = String(req.params.commentId);
    if (!sameOrigin(req) || !isUuid(id) || !isUuid(commentId)) return res.status(400).json({ error: "طلب غير صالح." });
    await db(`${COMMENTS}?id=eq.${commentId}&template_id=eq.${id}`, { method: "DELETE" });
    res.json({ ok: true });
  }));
}
