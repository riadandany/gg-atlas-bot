import { useEffect, useRef, useState } from "react";
import { ImagePlus, X } from "lucide-react";
import { atlasDashboardMutation, type DiscordSession } from "@/lib/atlasAuth";
import "@/styles/emojiQueue.css";

export const EMOJI_QUEUE_LIMIT = 250;
export type EmojiQueueItem = { id: string; file: File; kind: "emoji" | "sticker"; name: string; description: string; tags: string; status: "queued" | "uploading" | "success" | "fail"; error?: string };
export const isPreviewableEmojiFile = (file: File, kind: "emoji" | "sticker" = "emoji") => kind === "emoji"
  ? ["image/png", "image/jpeg", "image/gif", "image/webp", "image/avif"].includes(file.type)
  : ["image/png", "image/apng", "image/gif"].includes(file.type);
const cleanName = (value: string) => value.toLowerCase().replace(/[^a-z0-9_]/g, "_").replace(/^_+|_+$/g, "").slice(0, 32);

export default function EmojiQueuePreview({ guildId, session }: { guildId: string; session: DiscordSession }) {
  const input = useRef<HTMLInputElement>(null);
  const stopRequested = useRef(false);
  const [queue, setQueue] = useState<EmojiQueueItem[]>([]);
  const [message, setMessage] = useState("");
  const [kind, setKind] = useState<"emoji" | "sticker">("emoji");
  const [busy, setBusy] = useState(false);
  const [urls, setUrls] = useState<Record<string, string>>({});
  useEffect(() => {
    const fresh: Record<string, string> = {};
    queue.forEach((item) => { fresh[item.id] = URL.createObjectURL(item.file); });
    setUrls(fresh);
    return () => Object.values(fresh).forEach(URL.revokeObjectURL);
  }, [queue]);

  const selectFiles = (files: FileList | null) => {
    if (!files?.length) return;
    const selected = Array.from(files);
    const allowed = Math.max(0, EMOJI_QUEUE_LIMIT - queue.length);
    const valid = selected.filter((file) => isPreviewableEmojiFile(file, kind)).slice(0, allowed);
    setQueue((current) => [...current, ...valid.map((file) => ({ id: `${Date.now()}-${Math.random().toString(36).slice(2)}`, file, kind, name: cleanName(file.name.replace(/\.[^.]+$/, "")) || "expression", description: "تعبير جديد", tags: "expression", status: "queued" as const }))]);
    setMessage(selected.length > valid.length ? `أضيف ${valid.length}؛ استُبعدت ملفات بسبب النوع غير القابل للمعاينة أو سقف القائمة (${EMOJI_QUEUE_LIMIT}).` : `أضيف ${valid.length} ملفاً للمعاينة.`);
    if (input.current) input.current.value = "";
  };
  const update = (id: string, patch: Partial<EmojiQueueItem>) => setQueue((items) => items.map((item) => item.id === id ? { ...item, ...patch } : item));
  const run = async (onlyFailed = false) => {
    stopRequested.current = false;
    setBusy(true);
    const targets = queue.filter((item) => onlyFailed ? item.status === "fail" : item.status === "queued" || item.status === "fail");
    let haltedReason = "";
    let hadFailures = false;
    try {
      for (const item of targets) {
        if (stopRequested.current) break;
        const name = cleanName(item.name);
        const max = item.kind === "emoji" ? 256 * 1024 : 512 * 1024;
        if (name.length < 2 || (item.kind === "sticker" && name.length > 30) || item.file.size > max || !isPreviewableEmojiFile(item.file, item.kind) || (item.kind === "sticker" && (item.description.trim().length < 2 || !item.tags.trim()))) {
          hadFailures = true;
          update(item.id, { status: "fail", error: "تحقق من الاسم والبيانات وحجم الملف." }); continue;
        }
        update(item.id, { status: "uploading", error: undefined });
        try {
          const bytes = new Uint8Array(await item.file.arrayBuffer());
          let binary = ""; bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
          await atlasDashboardMutation(`/api/atlas/dashboard/guilds/${encodeURIComponent(guildId)}/expressions`, { kind: item.kind, name, mime: item.file.type, data: btoa(binary), ...(item.kind === "sticker" ? { description: item.description, tags: item.tags } : {}) }, session);
          update(item.id, { status: "success", name });
        } catch (error) {
          hadFailures = true;
          const reason = error instanceof Error ? error.message : "فشل الرفع";
          update(item.id, { status: "fail", error: reason });
          // Rate limits and permission/configuration failures must not trigger a burst of retries.
          if (/429|403|قيّد Discord|رفض Discord|مؤقتاً/.test(reason)) { haltedReason = reason; break; }
        }
      }
      if (haltedReason) setMessage(`توقف الصف: ${haltedReason}`);
      else if (stopRequested.current) setMessage("أُوقف الصف؛ يمكنك متابعة العناصر المتبقية لاحقاً.");
      else if (hadFailures) setMessage("انتهت المحاولة مع عناصر فاشلة؛ راجع سبب كل عنصر قبل إعادة المحاولة.");
      else setMessage("انتهت محاولة الإرسال بنجاح. راجع حالة كل عنصر.");
    } finally { setBusy(false); }
  };

  return <section className="ax-card emoji-queue" aria-labelledby="emoji-queue-title">
    <header className="ax-card-head"><h3 id="emoji-queue-title">رفع إيموجيات وملصقات السيرفر</h3><span>{queue.length}/{EMOJI_QUEUE_LIMIT}</span></header>
    <p className="ax-note">تُرسل الملفات فقط بعد ضغط زر الرفع، عن طريق الخادم. يتحقق الخادم من السعة الفعلية قبل كل عنصر.</p>
    <label>نوع التعبير<select value={kind} disabled={busy} onChange={(event) => setKind(event.target.value as "emoji" | "sticker")}><option value="emoji">إيموجي</option><option value="sticker">ملصق (Sticker)</option></select></label>
    <label className="emoji-queue-picker"><ImagePlus size={18}/><span>اختيار ملفات</span><input ref={input} type="file" accept={kind === "emoji" ? "image/png,image/jpeg,image/gif,image/webp,image/avif" : "image/png,image/apng,image/gif"} multiple disabled={busy || queue.length >= EMOJI_QUEUE_LIMIT} onChange={(event) => selectFiles(event.currentTarget.files)} /></label>
    {message && <p className="emoji-queue-message" role="status">{message}</p>}
    {queue.length > 0 && <div className="emoji-queue-grid">{queue.map((item) => <article className="emoji-queue-item" key={item.id}>
      <button type="button" className="emoji-queue-remove" aria-label={`إزالة ${item.name}`} disabled={busy} onClick={() => setQueue((items) => items.filter((entry) => entry.id !== item.id))}><X size={16}/></button>
      <img src={urls[item.id]} alt={`معاينة ${item.name}`} />
      <label>الاسم<input aria-label={`اسم التعبير ${item.id}`} maxLength={32} value={item.name} disabled={busy || item.status === "success"} onChange={(event) => update(item.id, { name: event.target.value })} /></label>
      {item.kind === "sticker" && <><label>الوصف<input aria-label={`وصف الملصق ${item.id}`} maxLength={100} value={item.description} disabled={busy || item.status === "success"} onChange={(event) => update(item.id, { description: event.target.value })} /></label><label>الوسوم<input aria-label={`وسوم الملصق ${item.id}`} maxLength={200} value={item.tags} disabled={busy || item.status === "success"} onChange={(event) => update(item.id, { tags: event.target.value })} /></label></>}
      <small>{(item.file.size / 1024).toFixed(1)} KB · {item.status === "queued" ? "بانتظار الرفع" : item.status === "uploading" ? "جارٍ الرفع" : item.status === "success" ? "نجح" : `فشل: ${item.error || "خطأ"}`}</small>
    </article>)}</div>}
    <div className="emoji-queue-actions"><button type="button" className="emoji-queue-submit" disabled={busy || !queue.some((item) => item.status === "queued" || item.status === "fail")} onClick={() => void run()}>رفع العناصر المحددة</button><button type="button" disabled={!busy} onClick={() => { stopRequested.current = true; }}>إيقاف</button><button type="button" disabled={busy || !queue.some((item) => item.status === "fail")} onClick={() => void run(true)}>إعادة محاولة الفاشل</button></div>
  </section>;
}
