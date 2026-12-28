import type { Express, Request, Response, RequestHandler } from "express";

type Deps = {
  db: (path: string, init?: RequestInit) => Promise<any>;
  auth: RequestHandler;
  allow: (permission: any) => RequestHandler;
  sameOrigin: (req: Request) => boolean;
  user: (req: Request, res: Response) => Promise<{ userId: string } | null>;
};
const TABLE = "atlas_server_templates";
const CODE = /^(?:https:\/\/)?(?:discord\.new\/|discord(?:app)?\.com\/template\/)([A-Za-z0-9]{2,32})\/?$/;
const isUuid = (v: string) => /^[0-9a-f-]{36}$/i.test(v);

export function registerAtlasTemplates(app: Express, { db, auth, allow, sameOrigin, user }: Deps) {
  const guard = (run: (req: Request, res: Response) => Promise<unknown>): RequestHandler => (req, res) => {
    run(req, res).catch((error) => { console.error("templates", error); if (!res.headersSent) res.status(500).json({ error: "تعذر تنفيذ الطلب." }); });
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
  // Channels and roles of one approved template, read from Discord.
  app.get("/api/atlas/public/templates/:code", guard(async (req, res) => {
    const code = String(req.params.code);
    if (!/^[A-Za-z0-9]{2,32}$/.test(code) || !(await db(`${TABLE}?code=eq.${code}&status=eq.approved&select=id`))?.length) return res.status(404).json({ error: "القالب غير موجود." });
    const token = process.env.ATLAS_DISCORD_BOT_TOKEN || process.env.DISCORD_BOT_TOKEN;
    const found = await fetch(`https://discord.com/api/v10/guilds/templates/${code}`, { headers: token ? { Authorization: `Bot ${token}` } : {} });
    if (!found.ok) return res.status(502).json({ error: "تعذر قراءة القالب من ديسكورد." });
    const info: any = await found.json();
    const guild = info.serialized_source_guild || {};
    res.setHeader("Cache-Control", "public, max-age=300");
    res.json({
      uses: Number(info.usage_count) || 0,
      roles: (guild.roles || []).map((r: any) => String(r.name)).filter((n: string) => n !== "@everyone"),
      channels: (guild.channels || []).map((c: any) => ({ id: String(c.id), name: String(c.name), type: Number(c.type), parent: c.parent_id == null ? null : String(c.parent_id), position: Number(c.position) || 0 })),
    });
  }));
  app.post("/api/atlas/dashboard/templates", guard(async (req, res) => {
    const me = await user(req, res);
    if (me) await add(req, res, me.userId, "pending");
  }));
  app.get("/api/atlas/admin/templates", auth, allow("settings:write"), guard(async (_req, res) => res.json({ templates: await list("") })));
  app.post("/api/atlas/admin/templates", auth, allow("settings:write"), guard(async (req, res) => {
    if (!sameOrigin(req)) return res.status(403).json({ error: "طلب مرفوض." });
    await add(req, res, "admin", "approved");
  }));
  app.post("/api/atlas/admin/templates/:id/:action", auth, allow("settings:write"), guard(async (req, res) => {
    const id = String(req.params.id), action = req.params.action;
    if (!sameOrigin(req) || !isUuid(id) || !["approve", "delete"].includes(String(action))) return res.status(400).json({ error: "طلب غير صالح." });
    await db(`${TABLE}?id=eq.${id}`, action === "delete" ? { method: "DELETE" } : { method: "PATCH", body: JSON.stringify({ status: "approved" }) });
    res.json({ ok: true });
  }));
}
