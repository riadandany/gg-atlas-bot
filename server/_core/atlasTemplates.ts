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
const CODE = /^(?:https:\/\/)?(?:discord\.new\/|discord(?:app)?\.com\/template\/)([A-Za-z0-9]{2,32})\/?$/;
const isUuid = (v: string) => /^[0-9a-f-]{36}$/i.test(v);

export function registerAtlasTemplates(app: Express, { db, auth, allow, sameOrigin, user }: Deps) {
  const guard = (run: (req: Request, res: Response) => Promise<unknown>): RequestHandler => (req, res) => {
    run(req, res).catch((error) => { console.error("templates", error); if (!res.headersSent) res.status(500).json({ error: "تعذر تنفيذ الطلب." }); });
  };
  const approved = async (id: string) => isUuid(id) && (await db(`${TABLE}?id=eq.${id}&status=eq.approved&select=id`))?.length > 0;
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
    await db(TABLE, { method: "POST", body: JSON.stringify({ code, title: String(info.name).slice(0, 100), description: String(info.description || "").slice(0, 200), status, submitted_by: owner }) });
    return res.json({ status });
  }

  const list = (filter: string) => db(`${TABLE}?${filter}select=id,code,title,description,status&order=created_at.desc&limit=100`);
  app.get("/api/atlas/public/templates", guard(async (_req, res) => res.json({ templates: await list("status=eq.approved&") })));
  app.get("/api/atlas/public/templates/:code", guard(async (req, res) => {
    const code = String(req.params.code);
    if (!/^[A-Za-z0-9]{2,32}$/.test(code) || !(await db(`${TABLE}?code=eq.${code}&status=eq.approved&select=id`))?.length) return res.status(404).json({ error: "القالب غير موجود." });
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

  app.post("/api/atlas/dashboard/templates", guard(async (req, res) => { if (!sameOrigin(req)) return res.status(403).json({ error: "طلب مرفوض." }); const me = await user(req, res); if (me) await add(req, res, me.userId, "pending"); }));
  app.get("/api/atlas/admin/templates", auth, allow("settings:write"), guard(async (_req, res) => res.json({ templates: await list("") })));
  app.post("/api/atlas/admin/templates", auth, allow("settings:write"), guard(async (req, res) => { if (!sameOrigin(req)) return res.status(403).json({ error: "طلب مرفوض." }); await add(req, res, "admin", "approved"); }));
  app.post("/api/atlas/admin/templates/:id/:action", auth, allow("settings:write"), guard(async (req, res) => {
    const id = String(req.params.id), action = req.params.action;
    if (!sameOrigin(req) || !isUuid(id) || !["approve", "delete"].includes(String(action))) return res.status(400).json({ error: "طلب غير صالح." });
    await db(`${TABLE}?id=eq.${id}`, action === "delete" ? { method: "DELETE" } : { method: "PATCH", body: JSON.stringify({ status: "approved" }) }); res.json({ ok: true });
  }));
}
