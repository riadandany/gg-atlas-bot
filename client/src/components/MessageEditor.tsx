import { useRef, useState } from "react";
import { Braces, Smile } from "lucide-react";
import type { Emoji } from "@/components/DiscordSelect";
import EmojiPicker, { emojiUrl } from "@/components/EmojiPicker";
import "@/styles/guildTools.css";

const VARS = [["{user}", "منشن العضو", "@عضو_جديد"], ["{username}", "اسم العضو", "عضو جديد"], ["{server}", "اسم السيرفر", ""], ["{count}", "عدد الأعضاء", "128"], ["{date}", "تاريخ اليوم", new Date().toISOString().slice(0, 10)], ["{created}", "تاريخ إنشاء الحساب", "2024-01-01"], ["{boosts}", "عدد البوستات", "3"]];

export default function MessageEditor({ label, value, onChange, emojis = [], variables, server, max = 1500 }: { max?: number; label: string; value: string; onChange: (v: string) => void; emojis?: Emoji[]; variables?: boolean | string[][]; server?: string }) {
  const area = useRef<HTMLTextAreaElement>(null);
  const touched = useRef(false);
  const [menu, setMenu] = useState<"" | "vars" | "emoji">("");
  const insert = (text: string) => {
    const field = area.current;
    const at = touched.current && field ? field.selectionStart : value.length, end = touched.current && field ? field.selectionEnd : at;
    onChange(value.slice(0, at) + text + value.slice(end));
    setMenu("");
    requestAnimationFrame(() => { area.current?.focus(); area.current?.setSelectionRange(at + text.length, at + text.length); });
  };
  const preview = VARS.reduce((t, [key, , sample]) => t.split(key).join(key === "{server}" ? server || "سيرفرك" : sample), value);
  return <div className="atlas-draft-field wide atlas-editor">
    <span>{label}</span>
    {menu === "vars" && <div className="atlas-editor-menu">{(Array.isArray(variables) ? variables : VARS).map(([key, name]) => <button type="button" key={key} onClick={() => insert(key)}>{name}</button>)}</div>}
    {menu === "emoji" && <EmojiPicker emojis={emojis} onPick={insert} />}
    <div className="atlas-editor-input">
      <textarea ref={area} onFocus={() => { touched.current = true; }} aria-label={label} rows={3} maxLength={max} value={value} onChange={(e) => onChange(e.target.value)} />
      <div className="atlas-editor-tools" aria-label="أدوات الكتابة">
        {variables && <button type="button" title="إدراج متغير" aria-label="إدراج متغير" aria-expanded={menu === "vars"} onMouseDown={(e) => e.preventDefault()} onClick={() => setMenu(menu === "vars" ? "" : "vars")}><Braces size={17}/></button>}
        <button type="button" title="إدراج إيموجي" aria-label="إدراج إيموجي" aria-expanded={menu === "emoji"} onMouseDown={(e) => e.preventDefault()} onClick={() => setMenu(menu === "emoji" ? "" : "emoji")}><Smile size={17}/></button>
      </div>
    </div>
    {variables === true && value && <div className="atlas-discord-preview"><b>ATLAS <em>APP</em></b>
      <p dir="auto">{preview.split(/(<a?:\w+:\d+>)/).map((part, i) => { const m = part.match(/^<(a?):(\w+):(\d+)>$/); return m ? <img key={i} src={emojiUrl(m[3], Boolean(m[1]))} alt={m[2]} width={20} height={20} /> : part; })}</p></div>}
  </div>;
}
