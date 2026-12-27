const builtin: [string, string, string][] = [["christmas","الكريسماس","#f4d27a"],["valentine","عيد الحب","#a8234f"],["hearts","قلوب","#ff5c93"],["management","الإدارة","#d8b35a"],["coding","البرمجة","#4ade80"],["royal","الملكي","#f5c542"],["ramadan","رمضان","#ffd978"],["winter","الشتاء","#8fc6e8"],["gaming","الألعاب","#22e6ff"],["music","الموسيقى","#ffc857"],["ocean","المحيط","#0a7c8c"],["stars","النجوم","#e9c46a"]];
export type BotTheme = { id: string; name: string; color: string; avatar: string; banner: string; builtin: boolean; hidden: boolean };
export type ThemeRow = { id: string; name: string; color: string; hidden: boolean; avatar_hash: string | null; banner_hash: string | null };

/** Built-in themes, overridden or extended by the rows the admin saved. */
export function mergeThemes(rows: ThemeRow[]): BotTheme[] {
  const image = (row: ThemeRow | undefined, id: string, kind: "avatar" | "banner") => {
    const hash = row?.[`${kind}_hash`];
    return hash ? `/api/atlas/themes/${id}/${kind}?v=${hash.slice(0, 12)}` : `/themes/${id}-${kind}.jpg`;
  };
  const make = (id: string, row: ThemeRow | undefined, name: string, color: string, isBuiltin: boolean): BotTheme =>
    ({ id, name: row?.name || name, color: row?.color || color, hidden: Boolean(row?.hidden), builtin: isBuiltin, avatar: image(row, id, "avatar"), banner: image(row, id, "banner") });
  return [
    ...builtin.map(([id, name, color]) => make(id, rows.find((r) => r.id === id), name, color, true)),
    ...rows.filter((r) => !builtin.some(([id]) => id === r.id)).map((r) => make(r.id, r, r.name, r.color, false)),
  ];
}
export const isBuiltinTheme = (id: string) => builtin.some(([key]) => key === id);
