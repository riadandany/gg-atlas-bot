import { useState } from "react";
import type { Emoji } from "@/components/DiscordSelect";
import "@/styles/emojiPicker.css";

const COMMON = "👋 🎉 ✨ 🔥 ❤️ 👑 🌟 ✅ 📌 🎁 🎫 🛡️ ⚙️ 🪙 💬 ❓ 📝 🚨 🤝 💳".split(" ");
export const emojiUrl = (id: string, animated: boolean) => `https://cdn.discordapp.com/emojis/${id}.${animated ? "gif" : "png"}?size=48`;
export const emojiCode = (e: Emoji) => `<${e.animated ? "a" : ""}:${e.name}:${e.id}>`;

/** ATLAS pack first, then this server's emojis, then ordinary ones. */
export default function EmojiPicker({ emojis, onPick, customOnly }: { emojis: Emoji[]; onPick: (code: string) => void; customOnly?: boolean }) {
  const [tab, setTab] = useState<"atlas" | "server" | "common">("atlas");
  const [query, setQuery] = useState("");
  const atlas = emojis.filter((e) => e.name.startsWith("am_"));
  const server = emojis.filter((e) => !e.name.startsWith("am_"));
  const list = (tab === "atlas" ? atlas : server).filter((e) => e.name.toLowerCase().includes(query.trim().toLowerCase()));
  const tabs = [["atlas", `ATLAS (${atlas.length})`], ["server", `السيرفر (${server.length})`], ["common", "عامة"]] as const;
  const shownTabs = customOnly ? tabs.filter(([key]) => key !== "common") : tabs;
  return <div className="ax-emoji">
    <div className="ax-emoji-tabs">{shownTabs.map(([key, label]) => <button type="button" key={key} aria-pressed={tab === key} onClick={() => setTab(key)}>{label}</button>)}</div>
    {tab !== "common" && <input type="search" placeholder="ابحث بالاسم، مثل crown" aria-label="ابحث عن إيموجي" value={query} onChange={(e) => setQuery(e.target.value)} />}
    {tab === "atlas" && !atlas.length && <p>تظهر إيموجيات ATLAS هنا بعد تشغيل البوت المحدّث مرة واحدة (يرفعها تلقائياً).</p>}
    <div className="ax-emoji-grid">
      {tab === "common"
        ? COMMON.map((e) => <button type="button" key={e} onClick={() => onPick(e)}>{e}</button>)
        : list.map((e) => <button type="button" key={e.id} title={e.name.replace(/^am_/, "")} onClick={() => onPick(emojiCode(e))}><img src={emojiUrl(e.id, e.animated)} alt={e.name} width={28} height={28} loading="lazy" /></button>)}
    </div>
  </div>;
}
