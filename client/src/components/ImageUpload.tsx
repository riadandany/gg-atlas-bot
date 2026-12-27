import { useRef, useState } from "react";
import { Music, Trash2, UploadCloud } from "lucide-react";
import { uploadFile, type UploadAuth } from "@/lib/upload";
import "@/styles/upload.css";

type Props = { label: string; value: string; onChange: (url: string) => void; auth: UploadAuth; audio?: boolean };

export default function ImageUpload({ label, value, onChange, auth, audio }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [over, setOver] = useState(false);
  const busy = progress !== null;
  const send = async (file?: File) => {
    if (!file || busy) return;
    setError(""); setProgress(0);
    try { onChange(await uploadFile(file, auth, setProgress)); }
    catch (e) { setError(e instanceof Error ? e.message : "تعذر رفع الملف."); }
    finally { setProgress(null); }
  };
  return <div className="up-field">
    <span className="up-label">{label}</span>
    <button type="button" className={`up-drop${over ? " over" : ""}`} disabled={busy} onClick={() => input.current?.click()}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); void send(e.dataTransfer.files[0]); }}>
      {value && !audio ? <img src={value} alt="" /> : value ? <Music size={22} /> : <UploadCloud size={22} />}
      <span>{busy ? `جارٍ الرفع… ${progress}%` : value ? "تغيير الملف" : audio ? "اختر ملفاً صوتياً" : "اختر صورة من جهازك"}</span>
      {busy && <i style={{ width: `${progress}%` }} />}
    </button>
    <input ref={input} type="file" hidden accept={audio ? "audio/mpeg,audio/mp4,audio/ogg" : "image/png,image/jpeg,image/webp,image/gif"} onChange={(e) => { void send(e.target.files?.[0]); e.target.value = ""; }} />
    {value && !busy && <button type="button" className="up-remove" onClick={() => onChange("")}><Trash2 size={14} /> إزالة</button>}
    {error && <small role="alert">{error}</small>}
  </div>;
}
