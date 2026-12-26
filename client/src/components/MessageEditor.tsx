import { useRef, useState } from "react";
import { Braces, Smile } from "lucide-react";
import type { Emoji } from "@/components/DiscordSelect";
import "@/styles/guildTools.css";

const VARS = [["{user}", "منشن العضو", "@عضو_جديد"], ["{username}", "اسم العضو", "عضو جديد"], ["{server}", "اسم السيرفر", ""], ["{count}", "عدد الأعضاء", "128"], ["{date}", "تاريخ اليوم", new Date().toISOString().slice(0, 10)], ["{created}", "تاريخ إنشاء الحساب", "2024-01-01"], ["{boosts}", "عدد البوستات", "3"]];
const COMMON = "👋 🎉 ✨ 🔥 ❤️ 👑 🌟 ✅ 📌 🎁 🎫 🛡️".split(" ");
const emojiUrl = (id: string, animated: boolean) => `https://cdn.discordapp.com/emojis/${id}.${animated ? "gif" : "png"}?size=48`;

export default function MessageEditor({ label, value, onChange, emojis = [], variables, server }: { label: string; value: string; onChange: (v: string) => void; emojis?: Emoji[]; variables?: boolean | string[][]; server?: string }) {
  const area = useRef<HTMLTextAreaElement>(null);
  const touched = useRef(false);
  const [menu, setMenu] = useState<"" | "vars" | "emoji">("");
  const insert = (text: string) => {
    const at = touched.current ? area.current!.selectionStart : value.length, end = touched.current ? area.current!.selectionEnd : at;
    onChange(value.slice(0, at) + text + value.slice(end));
    setMenu("");
    requestAnimationFrame(() => { area.current?.focus(); area.current?.setSelectionRange(at + text.length, at + text.length); });
  };
  const preview = VARS.reduce((t, [key, , sample]) => t.split(key).join(key === "{server}" ? server || "سيرفرك" : sample), value);
  return <div className="atlas-draft-field wide atlas-editor">
    <span>{label}</span>
    <div className="atlas-editor-tools">
      {variables && <button type="button" aria-expanded={menu === "vars"} onClick={() => setMenu(menu === "vars" ? "" : "vars")}><Braces size={15} /> متغيرات</button>}
      <button type="button" aria-expanded={menu === "emoji"} onClick={() => setMenu(menu === "emoji" ? "" : "emoji")}><Smile size={15} /> إيموجي</button>
    </div>
    {menu === "vars" && <div className="atlas-editor-menu">{(Array.isArray(variables) ? variables : VARS).map(([key, name]) => <button type="button" key={key} onClick={() => insert(key)}>{name}</button>)}</div>}
    {menu === "emoji" && <div className="atlas-editor-menu">
      {emojis.map((e) => <button type="button" key={e.id} title={e.name} onClick={() => insert(`<${e.animated ? "a" : ""}:${e.name}:${e.id}>`)}><img src={emojiUrl(e.id, e.animated)} alt={e.name} width={24} height={24} loading="lazy" /></button>)}
      {COMMON.map((e) => <button type="button" key={e} onClick={() => insert(e)}>{e}</button>)}
    </div>}
    <textarea ref={area} onFocus={() => { touched.current = true; }} aria-label={label} rows={3} maxLength={1500} value={value} onChange={(e) => onChange(e.target.value)} />
    {variables === true && value && <div className="atlas-discord-preview"><b>ATLAS <em>APP</em></b>
      <p dir="auto">{preview.split(/(<a?:\w+:\d+>)/).map((part, i) => { const m = part.match(/^<(a?):(\w+):(\d+)>$/); return m ? <img key={i} src={emojiUrl(m[3], Boolean(m[1]))} alt={m[2]} width={20} height={20} /> : part; })}</p></div>}
  </div>;
}
