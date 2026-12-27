import { pageOfKey, parseRules, planAllows, PLAN_LABELS } from "../../shared/planAccess.js";

/** Returns a message when the user's plan does not cover one of the keys (setting keys or page ids). */
export async function planDenial(db: (path: string) => Promise<any>, user: { userId: string; discordId: string }, keys: string[]) {
  const rules = parseRules((await db("site_settings?key=eq.plan_access&select=value"))?.[0]?.value);
  const needs = keys.flatMap((k) => [rules[k], rules[pageOfKey(k)]]).filter((n) => n && n !== "free");
  if (!needs.length) return null;
  const id = encodeURIComponent(user.userId);
  const sub = (await db(`atlas_user_subscriptions?user_id=eq.${id}&select=plan_key,status,starts_at,ends_at`))?.[0];
  const active = sub?.status === "active" && Date.parse(sub.starts_at) <= Date.now() && Date.parse(sub.ends_at) > Date.now();
  // Same rule as GET /api/atlas/dashboard/poster: a live post and an active Poster plan.
  const poster = needs.includes("poster")
    && (await db(`atlas_discord_posts?author_discord_id=eq.${encodeURIComponent(user.discordId)}&deleted_at=is.null&select=message_id&limit=1`))?.length > 0
    && (await db("atlas_subscription_plans?plan_key=eq.poster&select=is_active"))?.[0]?.is_active === true;
  const missing = needs.find((n) => !planAllows(n, active ? sub.plan_key : "free", poster));
  return missing ? `هذه الميزة تحتاج اشتراك ${PLAN_LABELS[missing]}` : null;
}
