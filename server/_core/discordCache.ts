import { createHash } from "node:crypto";

// Discord rate limits reads hard. Successful GETs are reused for a minute, and an older copy is served if Discord says 429.
const cache = new Map<string, { at: number; body: string }>();
const inflight = new Map<string, Promise<Response>>();
const FRESH = 60_000;
const STALE = 15 * 60_000;
const json = (body: string) => new Response(body, { status: 200, headers: { "content-type": "application/json" } });

export async function discordFetch(url: string, init: RequestInit = {}, enabled = !process.env.VITEST): Promise<Response> {
  if (!enabled || (init.method && init.method !== "GET")) return fetch(url, init);
  const token = String((init.headers as Record<string, string> | undefined)?.Authorization || "");
  const key = createHash("sha256").update(`${token}\n${url}`).digest("hex");
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < FRESH) return json(hit.body);
  let pending = inflight.get(key);
  if (!pending) {
    pending = fetch(url, init).finally(() => inflight.delete(key));
    inflight.set(key, pending);
  }
  const response = (await pending).clone();
  if (response.ok) {
    const body = await response.text();
    if (cache.size >= 500) cache.delete(cache.keys().next().value as string);
    cache.set(key, { at: Date.now(), body });
    return json(body);
  }
  if ((response.status === 429 || response.status >= 500) && hit && Date.now() - hit.at < STALE) return json(hit.body);
  if (response.status === 401 || response.status === 403) cache.delete(key);
  const wait = Number(response.headers.get("retry-after") || 0);
  if (response.status === 429 && wait > 0 && wait <= 3) {
    await new Promise((resolve) => setTimeout(resolve, wait * 1000));
    return fetch(url, init);
  }
  return response;
}
