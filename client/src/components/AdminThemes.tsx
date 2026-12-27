import { useEffect, useState } from "react";
import type { BotTheme } from "../../../shared/themes";

type Api = (path: string, method?: string, body?: unknown) => Promise<any>;
type Draft = { id: string; name: string; color: string; avatar?: string; banner?: string };

async function toJpeg(file: File, width: number, height: number) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.max(width / bitmap.width, height / bitmap.height);
  const canvas = Object.assign(document.createElement("canvas"), { width, height });
  canvas.getContext("2d")!.drawImage(bitmap, (width - bitmap.width * scale) / 2, (height - bitmap.height * scale) / 2, bitmap.width * scale, bitmap.height * scale);
  return canvas.toDataURL("image/jpeg", 0.85);
}

export default function AdminThemes({ api }: { api: Api }) {
  const [themes, setThemes] = useState<BotTheme[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const load = () => api("themes").then(setThemes).catch((e: Error) => setMessage(e.message));
  useEffect(() => { void load(); }, []);
  const run = async (task: () => Promise<unknown>, done: string) => {
    setBusy(true); setMessage("");
    try { await task(); await load(); setMessage(done); setDraft(null); }
    catch (e) { setMessage(e instanceof Error ? e.message : "تعذر التنفيذ"); }
    finally { setBusy(false); }
  };
  const pick = (kind: "avatar" | "banner", width: number, height: number, file?: File) => file && toJpeg(file, width, height)
    .then((data) => setDraft((d) => d && { ...d, [kind]: data })).catch(() => setMessage("تعذرت قراءة الصورة"));
  const remove = (t: BotTheme) => window.confirm(`حذف تصميم «${t.name}»؟`) && run(() => api(`themes/${t.id}${t.builtin ? "?mode=hide" : ""}`, "DELETE"), "تم الحذف");

  return <div className="admin-card admin-form">
    <p>تصاميم البوت التي تظهر للمستخدمين. يمكنك التعديل والإضافة والحذف.</p>
    {message && <p role="status">{message}</p>}
    <button type="button" onClick={() => setDraft({ id: `custom-${Date.now().toString(36)}`, name: "", color: "#c9a84c" })}>+ إضافة تصميم</button>
    {draft && <fieldset style={{ display: "grid", gap: 10 }}>
      <legend>{themes.some((t) => t.id === draft.id) ? "تعديل التصميم" : "تصميم جديد"}</legend>
      <label>الاسم<input value={draft.name} maxLength={40} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></label>
      <label>لون الرسائل<input type="color" value={draft.color} onChange={(e) => setDraft({ ...draft, color: e.target.value })} /></label>
      <label>صورة البوت (مربعة)<input type="file" accept="image/png,image/jpeg" onChange={(e) => void pick("avatar", 256, 256, e.target.files?.[0])} /></label>
      {draft.avatar && <img src={draft.avatar} alt="" width={96} height={96} />}
      <label>البانر (680×240)<input type="file" accept="image/png,image/jpeg" onChange={(e) => void pick("banner", 680, 240, e.target.files?.[0])} /></label>
      {draft.banner && <img src={draft.banner} alt="" style={{ maxWidth: "100%" }} />}
      <button type="button" disabled={busy || !draft.name.trim()} onClick={() => void run(() => api("themes", "POST", draft), "تم الحفظ")}>{busy ? "جارٍ الحفظ…" : "حفظ"}</button>
      <button type="button" onClick={() => setDraft(null)}>إلغاء</button>
    </fieldset>}
    <div className="admin-themes">{themes.map((t) => <article key={t.id} style={{ display: "grid", gap: 8, opacity: t.hidden ? 0.5 : 1 }}>
      <img src={t.banner} alt="" loading="lazy" style={{ width: "100%", maxWidth: 420, borderRadius: 10 }} />
      <b>{t.name}{t.hidden ? " (محذوف)" : ""}</b>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {t.hidden
          ? <button type="button" disabled={busy} onClick={() => void run(() => api(`themes/${t.id}`, "DELETE"), "تم الاسترجاع")}>استرجاع</button>
          : <><button type="button" onClick={() => { setDraft({ id: t.id, name: t.name, color: t.color }); window.scrollTo({ top: 0 }); }}>تعديل</button>
            <button type="button" disabled={busy} onClick={() => void remove(t)}>حذف</button></>}
      </div>
    </article>)}</div>
  </div>;
}
