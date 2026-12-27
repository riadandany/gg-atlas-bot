/** Discord lists shared by the dashboard pickers (see Select.tsx for the picker itself). */
export type Resources = { channels: { id: string; name: string; type: number }[]; roles: { id: string; name: string }[]; emojis?: Emoji[] };
export type Emoji = { id: string; name: string; animated: boolean };

// Backward-compatible picker used by the retained guild settings draft.
import { X } from "lucide-react";

export function discordKinds(id: string, label: string) {
  if (id === "items" || id === "counters") return null;
  if (id === "temporaryVoice") return ["voice"];
  if (id === "category") return ["category"];
  const kinds = [/قناة|قنوات|روم/.test(label) && "channel", /رتب/.test(label) && "role"].filter(Boolean) as string[];
  return kinds.length ? kinds : null;
}

function optionsFor(kinds: string[], data: Resources) {
  const pick = (types: number[], mark: string) => data.channels.filter((c) => types.includes(c.type)).map((c) => ({ id: c.id, name: mark + c.name }));
  return kinds.flatMap((kind) => kind === "role" ? data.roles.map((role) => ({ id: role.id, name: "@ " + role.name }))
    : kind === "voice" ? pick([2], "🔊 ") : kind === "category" ? pick([4], "📁 ") : pick([0, 5], "# "));
}

export function DiscordSelect({ label, value, multiple, kinds, data, error, onChange }: {
  label: string; value: string; multiple: boolean; kinds: string[]; data: Resources | null; error: string; onChange: (value: string) => void;
}) {
  const options = data ? optionsFor(kinds, data) : [];
  const selected = value.split("\n").filter(Boolean);
  const nameOf = (id: string) => options.find((option) => option.id === id)?.name ?? id;
  return <div className="atlas-draft-field wide atlas-pick">
    <span>{label}</span>
    <select aria-label={label} disabled={!data} value={multiple ? "" : value}
      onChange={(event) => onChange(multiple ? [...selected, event.target.value].join("\n") : event.target.value)}>
      <option value="">{data ? "اختر من القائمة" : error || "جارٍ التحميل…"}</option>
      {!multiple && value && !options.some((option) => option.id === value) && <option value={value}>{value}</option>}
      {options.filter((option) => !multiple || !selected.includes(option.id)).map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
    </select>
    {multiple && <div className="atlas-pick-chips">{selected.map((id) => <button type="button" key={id} onClick={() => onChange(selected.filter((item) => item !== id).join("\n"))}><bdi>{nameOf(id)}</bdi><X size={13}/></button>)}</div>}
  </div>;
}
