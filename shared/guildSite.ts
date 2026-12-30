export type GuildSiteStaff = { name: string; role: string };

export type GuildSiteConfig = {
  slug: string; title: string; description: string; inviteUrl: string; published: boolean;
  showRules: boolean; rules: string[]; showStaff: boolean; staff: GuildSiteStaff[];
  showMembers: boolean; showOnline: boolean; primaryColor: string; accentColor: string;
  imageUrl: string; bannerUrl: string; theme: "light" | "dark";
};

export const DEFAULT_GUILD_SITE_CONFIG: GuildSiteConfig = {
  slug: "", title: "", description: "", inviteUrl: "", published: false,
  showRules: false, rules: [], showStaff: false, staff: [], showMembers: false, showOnline: false,
  primaryColor: "#14243D", accentColor: "#C49A47", imageUrl: "", bannerUrl: "", theme: "light",
};

const RESERVED_SLUGS = new Set(["admin", "api", "dashboard", "help", "login", "s", "store", "templates", "u", "www"]);
const slugPattern = /^[a-z0-9](?:[a-z0-9-]{1,30}[a-z0-9])?$/;
const colorPattern = /^#[0-9a-fA-F]{6}$/;
const discordInvitePattern = /^https:\/\/(?:discord\.gg\/[a-zA-Z0-9-]{2,64}|discord\.com\/invite\/[a-zA-Z0-9-]{2,64})\/?$/;
const imageUrlPattern = /^https:\/\/[a-zA-Z0-9.-]+\/storage\/v1\/object\/public\/atlas-media\/[a-zA-Z0-9/_-]+\.(?:png|jpe?g|webp|gif)(?:\?[^#]{0,500})?$/i;

export function normalizeGuildSiteSlug(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const value = input.trim().toLowerCase();
  return slugPattern.test(value) && !RESERVED_SLUGS.has(value) ? value : null;
}

/** Adds defaults for older JSONB rows that predate image and theme options. */
export function normalizeGuildSiteConfig(input: unknown): GuildSiteConfig | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const raw = input as Partial<GuildSiteConfig>;
  const merged = { ...DEFAULT_GUILD_SITE_CONFIG, ...raw };
  if (merged.theme !== "light" && merged.theme !== "dark") merged.theme = "light";
  if (typeof merged.imageUrl !== "string") merged.imageUrl = "";
  if (typeof merged.bannerUrl !== "string") merged.bannerUrl = "";
  return validateGuildSiteConfig(merged) ? merged : null;
}

export function validateGuildSiteConfig(input: unknown): input is GuildSiteConfig {
  if (!input || typeof input !== "object" || Array.isArray(input)) return false;
  const value = input as Partial<GuildSiteConfig>;
  if (normalizeGuildSiteSlug(value.slug) !== value.slug) return false;
  if (typeof value.title !== "string" || value.title.trim().length < 1 || value.title.length > 80) return false;
  if (typeof value.description !== "string" || value.description.length > 1000) return false;
  if (typeof value.inviteUrl !== "string" || value.inviteUrl.length > 200 || (value.inviteUrl !== "" && !discordInvitePattern.test(value.inviteUrl))) return false;
  if (typeof value.published !== "boolean" || typeof value.showRules !== "boolean" || typeof value.showStaff !== "boolean" || typeof value.showMembers !== "boolean" || typeof value.showOnline !== "boolean") return false;
  if (value.showRules && (!Array.isArray(value.rules) || value.rules.length < 1 || value.rules.length > 30 || value.rules.some((rule) => typeof rule !== "string" || !rule.trim() || rule.length > 300))) return false;
  if (!Array.isArray(value.rules) || value.rules.length > 30 || value.rules.some((rule) => typeof rule !== "string" || rule.length > 300)) return false;
  if (value.showStaff && (!Array.isArray(value.staff) || value.staff.length < 1 || value.staff.length > 40 || value.staff.some((member) => !member || typeof member.name !== "string" || !member.name.trim() || member.name.length > 80 || typeof member.role !== "string" || !member.role.trim() || member.role.length > 80))) return false;
  if (!Array.isArray(value.staff) || value.staff.length > 40 || value.staff.some((member) => !member || typeof member.name !== "string" || member.name.length > 80 || typeof member.role !== "string" || member.role.length > 80)) return false;
  if (typeof value.primaryColor !== "string" || !colorPattern.test(value.primaryColor) || typeof value.accentColor !== "string" || !colorPattern.test(value.accentColor)) return false;
  if (typeof value.imageUrl !== "string" || value.imageUrl.length > 600 || (value.imageUrl !== "" && !imageUrlPattern.test(value.imageUrl))) return false;
  if (typeof value.bannerUrl !== "string" || value.bannerUrl.length > 600 || (value.bannerUrl !== "" && !imageUrlPattern.test(value.bannerUrl))) return false;
  return value.theme === "light" || value.theme === "dark";
}

export function publicGuildSiteFields(config: GuildSiteConfig) {
  return {
    slug: config.slug, title: config.title, description: config.description, inviteUrl: config.inviteUrl,
    primaryColor: config.primaryColor, accentColor: config.accentColor,
    imageUrl: config.imageUrl, bannerUrl: config.bannerUrl, theme: config.theme,
    showRules: config.showRules, ...(config.showRules ? { rules: config.rules } : {}),
    showStaff: config.showStaff, ...(config.showStaff ? { staff: config.staff } : {}),
    showMembers: config.showMembers, showOnline: config.showOnline,
  };
}
