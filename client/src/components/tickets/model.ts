export type Link = { label: string; url: string; emoji: string };
export type Block = { type: "text"; text: string } | { type: "separator" } | { type: "image"; url: string } | { type: "links"; links: Link[] };
export type TicketOption = { id: string; name: string; emoji: string; desc: string; color: string; welcome: string; questions?: string; roles: string[]; category: string | null; closed_category: string | null };
export type Panel = {
  id: string; name: string; kind: "embed" | "blocks"; content: string; color: string; title: string; description: string; author: string; footer: string;
  image: string; thumbnail: string; container: boolean; blocks: Block[]; links: Link[]; style: "buttons" | "menu"; placeholder: string;
  support_roles: string[]; category: string | null; closed_category: string | null; log_channel: string | null; welcome: string; options: TicketOption[];
};

export const COLORS: [string, string, string][] = [["primary", "أزرق", "#5865f2"], ["secondary", "رمادي", "#4e5058"], ["success", "أخضر", "#248046"], ["danger", "أحمر", "#da373c"]];
export const MAX_PANELS = 15;
export const uid = () => Math.random().toString(36).slice(2, 10);
export const newOption = (name = "دعم فني"): TicketOption => ({ id: uid(), name, emoji: "🎫", desc: "", color: "primary", welcome: "", roles: [], category: null, closed_category: null });
export const newPanel = (name: string, kind: Panel["kind"]): Panel => ({
  id: uid(), name, kind, content: "", color: "#c9a84c", title: kind === "embed" ? name : "", description: kind === "embed" ? "اضغط على زر بالأسفل لفتح تذكرة." : "",
  author: "", footer: "", image: "", thumbnail: "", container: true,
  blocks: kind === "blocks" ? [{ type: "text", text: `## ${name}` }, { type: "separator" }, { type: "text", text: "اضغط على زر بالأسفل لفتح تذكرة." }] : [],
  links: [], style: "buttons", placeholder: "اختر نوع التذكرة", support_roles: [], category: null, closed_category: null, log_channel: null, welcome: "", options: [newOption()],
});

const badUrl = (url: string) => url !== "" && !/^https:\/\/\S+$/.test(url);

/** First problem that would stop Discord from accepting the panel, or "". */
export function problem(p: Panel): string {
  if (!p.name.trim()) return "اكتب اسماً للوحة.";
  if (!p.options.length) return "أضف خيار فتح تذكرة واحداً على الأقل.";
  if (p.options.some((o) => !o.name.trim())) return "كل خيار يحتاج اسماً.";
  const links = p.kind === "embed" ? p.links : p.blocks.flatMap((b) => (b.type === "links" ? b.links : []));
  if (links.some((l) => !l.label.trim() || !/^https:\/\/\S+$/.test(l.url))) return "كل زر رابط يحتاج اسماً ورابطاً يبدأ بـ https://";
  if (p.kind === "embed") {
    if (badUrl(p.image) || badUrl(p.thumbnail)) return "روابط الصور يجب أن تبدأ بـ https://";
    if (p.style === "buttons" && p.options.length + p.links.length > 25) return "مجموع الأزرار والروابط أكثر من 25.";
    return "";
  }
  if (p.blocks.some((b) => b.type === "image" && !/^https:\/\/\S+$/.test(b.url))) return "كل كتلة صورة تحتاج رابطاً يبدأ بـ https://";
  if (p.blocks.some((b) => b.type === "text" && !b.text.trim())) return "يوجد نص فارغ، اكتبه أو احذفه.";
  const total = p.blocks.reduce((n, b) => n + (b.type === "text" ? b.text.length : 0), 0);
  if (total > 4000) return "مجموع النصوص أكثر من 4000 حرف.";
  const used = 1 + p.blocks.reduce((n, b) => n + 1 + (b.type === "links" ? b.links.length : 0), 0) + (p.style === "menu" ? 2 : p.options.length + Math.ceil(p.options.length / 5));
  return used > 40 ? "المكوّنات أكثر من الحد (40)." : "";
}
