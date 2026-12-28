import { BOT_SETTINGS } from "./botSettings.js";

export type PlanNeed = "free" | "pro" | "pro_max" | "poster";
export type PlanRules = Record<string, PlanNeed>;
// Database keys stay pro / pro_max so existing codes keep working; only the names changed.
export const PLAN_LABELS: Record<PlanNeed, string> = { free: "مجاني", pro: "Premium", pro_max: "Ultra Max", poster: "Premium" };

const OWN: [string, string, string[]][] = [
  ["commands", "الأوامر", ["disabled_commands"]],
  ["giveaways", "السحوبات", ["giveaway_start"]],
  ["tickets", "التذاكر", []],
  ["identity", "تخصيص البوت", ["emoji_map", "brand_color"]],
  ["message", "صانع الرسائل", ["send_message"]],
];
const schema = BOT_SETTINGS.sections.map((s) => ({ id: s.id, label: s.label, fields: s.cards.flatMap((c) => [...(c.toggle ? [c.toggle] : []), ...c.fields]).map((f) => ({ key: f.key, label: f.label })) }));
export const ACCESS_PAGES = [
  ...schema.map((p) => p.id === "welcome" ? { ...p, fields: [...p.fields, { key: "welcome_card", label: "مصمم بطاقة الترحيب" }, { key: "welcome_bg", label: "خلفية بطاقة الترحيب" }] } : p),
  ...OWN.map(([id, label]) => ({ id, label, fields: (id === "identity" ? [
    { key: "identity_themes", label: "تصاميم ATLAS الجاهزة" }, { key: "identity_manual", label: "التخصيص اليدوي" },
    { key: "brand_color", label: "لون الرسائل" }, { key: "emoji_map", label: "الإيموجيات" },
  ] : []) as { key: string; label: string }[] })),
];

export function pageOfKey(key: string) {
  return ACCESS_PAGES.find((p) => p.fields.some((f) => f.key === key))?.id
    ?? OWN.find(([, , keys]) => keys.includes(key))?.[0]
    ?? (key.startsWith("ticket") ? "tickets" : "");
}

export function parseRules(value: unknown): PlanRules {
  try {
    const raw = typeof value === "string" ? JSON.parse(value || "{}") : value;
    return Object.fromEntries(Object.entries(raw || {}).filter(([, v]) => typeof v === "string" && Object.hasOwn(PLAN_LABELS, v)).map(([key, value]) => [key, value === "poster" ? "pro" : value])) as PlanRules;
  } catch { return {}; }
}

export function planAllows(need: PlanNeed | undefined, plan: string, _legacyPosterEntitlement = false) {
  // Poster is no longer a supported website subscription tier.
  const planRank: Record<string, number> = { free: 0, poster: 0, pro: 1, pro_max: 2 };
  const needRank: Record<string, number> = { free: 0, poster: 1, pro: 1, pro_max: 2 };
  return (planRank[plan] ?? 0) >= needRank[need || "free"];
}
