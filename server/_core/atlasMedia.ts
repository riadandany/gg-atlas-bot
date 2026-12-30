/** File uploads (direct to Supabase Storage) and the public team pages. */
import { randomBytes } from "node:crypto";
import type { Express, Request, Response, RequestHandler } from "express";

type Deps = {
  db: (path: string, init?: RequestInit) => Promise<any>;
  auth: RequestHandler;
  allow: (permission: any) => RequestHandler;
  sameOrigin: (req: Request) => boolean;
  base: () => string;
  service: () => string;
};

const BUCKETS = {
  image: { id: "atlas-media", limit: 3 * 1024 * 1024, types: { "image/webp": "webp", "image/jpeg": "jpg", "image/png": "png", "image/gif": "gif" } as Record<string, string> },
  audio: { id: "atlas-audio", limit: 10 * 1024 * 1024, types: { "audio/mpeg": "mp3", "audio/mp4": "m4a", "audio/ogg": "ogg" } as Record<string, string> },
};

export const TEAM_EFFECTS = ["none", "snow", "rain", "stars", "embers"];
export const TEAM_BADGES = ["crown", "code", "shield", "star", "gem", "flame", "heart", "pen", "link", "support"];
const MAX_MEMBERS = 40;

export function cleanTeam(input: unknown) {
  if (!Array.isArray(input) || input.length > MAX_MEMBERS) return null;
  const text = (value: unknown, max: number) => (typeof value === "string" ? value.trim().slice(0, max) : "");
  const url = (value: unknown) => { const v = text(value, 500); return /^https:\/\/[^\s"'<>()\\]+$/i.test(v) ? v : ""; };
  const seen = new Set<string>();
  const members = [];
  for (const raw of input) {
    const name = text(raw?.name, 60);
    const slug = text(raw?.slug, 32).toLowerCase();
    if (!name || !/^[a-z0-9._-]{2,32}$/.test(slug) || seen.has(slug)) return null;
    seen.add(slug);
    members.push({
      slug, name,
      role: text(raw.role, 80),
      bio: text(raw.bio, 300),
      location: text(raw.location, 40),
      avatar: url(raw.avatar),
      background: url(raw.background),
      discord: url(raw.discord),
      link: url(raw.link),
      music: url(raw.music),
      musicTitle: text(raw.musicTitle, 80),
      accent: /^#[0-9a-f]{6}$/i.test(raw.accent) ? raw.accent : "#d8b566",
      effect: TEAM_EFFECTS.includes(raw.effect) ? raw.effect : "none",
      badges: Array.isArray(raw.badges) ? TEAM_BADGES.filter((b) => raw.badges.includes(b)) : [],
      hidden: raw.hidden === true,
    });
  }
  return members;
}

export function registerAtlasMedia(app: Express, { db, auth, allow, sameOrigin, base, service }: Deps) {
  const ready = new Set<string>();
  const hits = new Map<string, { count: number; from: number }>();

  const storage = (path: string, body: unknown) => fetch(`${base()}/storage/v1/${path}`, {
    method: "POST",
    headers: { apikey: service(), Authorization: `Bearer ${service()}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  /** The browser uploads straight to Supabase, so no file ever passes through Vercel. */
  async function sign(req: Request, res: Response, owner: string, kinds: (keyof typeof BUCKETS)[]) {
    const type = String(req.body?.type || "");
    const size = Number(req.body?.size || 0);
    const kind = kinds.find((k) => BUCKETS[k].types[type]);
    if (!kind) return res.status(400).json({ error: "نوع الملف غير مدعوم." });
    const bucket = BUCKETS[kind];
    if (!(size > 0 && size <= bucket.limit)) return res.status(400).json({ error: `حجم الملف أكبر من ${bucket.limit / 1024 / 1024}MB.` });
    const now = Date.now();
    const seen = hits.get(owner);
    const window = seen && now - seen.from < 10 * 60_000 ? seen : { count: 0, from: now };
    if (window.count >= 40) return res.status(429).json({ error: "رفعت ملفات كثيرة، انتظر قليلاً." });
    hits.set(owner, { count: window.count + 1, from: window.from });
    try {
      if (!ready.has(bucket.id)) {
        const made = await storage("bucket", { id: bucket.id, name: bucket.id, public: true, file_size_limit: bucket.limit, allowed_mime_types: Object.keys(bucket.types) });
        if (!made.ok && !/exist|duplicate/i.test(await made.text())) throw new Error("bucket");
        ready.add(bucket.id);
      }
      const path = `${new Date().toISOString().slice(0, 7)}/${randomBytes(16).toString("hex")}.${bucket.types[type]}`;
      const signed = await storage(`object/upload/sign/${bucket.id}/${path}`, {});
      const data: any = signed.ok ? await signed.json() : null;
      if (!data?.url) throw new Error("sign");
      return res.json({ uploadUrl: `${base()}/storage/v1${data.url}`, publicUrl: `${base()}/storage/v1/object/public/${bucket.id}/${path}` });
    } catch {
      return res.status(503).json({ error: "تعذر تجهيز الرفع. تحقق من Supabase Storage ومفتاح الخدمة." });
    }
  }

  app.post("/api/atlas/admin/uploads", auth, allow("admins:write"), (req, res) => void sign(req, res, `a:${(req as any).admin.id}`, ["image", "audio"]));

  app.post("/api/atlas/dashboard/uploads", async (req, res) => {
    if (!sameOrigin(req)) return res.status(403).json({ error: "تم رفض الطلب لعدم تطابق مصدره." });
    const bearer = req.get("authorization") || "";
    if (!/^Bearer \S+$/.test(bearer)) return res.status(401).json({ error: "سجّل الدخول أولاً." });
    try {
      const who = await fetch(`${base()}/auth/v1/user`, { headers: { apikey: process.env.SUPABASE_ANON_KEY || "", Authorization: bearer } });
      const user: any = who.ok ? await who.json() : null;
      if (!user?.id) return res.status(401).json({ error: "انتهت الجلسة، سجّل الدخول مجدداً." });
      return void (await sign(req, res, `u:${user.id}`, ["image"]));
    } catch {
      return res.status(503).json({ error: "تعذر التحقق من الجلسة." });
    }
  });

  const readTeam = async () => cleanTeam((await db("site_settings?key=eq.team_members&select=value"))?.[0]?.value) || [];

  app.get("/api/atlas/public/team", async (_req, res) => {
    try {
      const members = await readTeam();
      res.set("Cache-Control", "public, max-age=0, s-maxage=30, stale-while-revalidate=300");
      return res.json(members.filter((m) => !m.hidden));
    } catch { return res.status(503).json({ error: "تعذر تحميل الفريق." }); }
  });

  app.get("/api/atlas/admin/team", auth, allow("settings:read"), async (_req, res) => {
    try { return res.json(await readTeam()); }
    catch { return res.status(503).json({ error: "تعذر تحميل الفريق." }); }
  });

  app.put("/api/atlas/admin/team", auth, allow("settings:write"), async (req, res) => {
    const members = cleanTeam(req.body?.members);
    if (!members) return res.status(400).json({ error: "لكل عضو اسم ومعرّف فريد بالإنجليزية (حرفان على الأقل)." });
    try {
      await db("site_settings?on_conflict=key", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify({ key: "team_members", value: members, is_public: false }) });
      return res.json(members);
    } catch { return res.status(503).json({ error: "تعذر حفظ الفريق." }); }
  });
}
