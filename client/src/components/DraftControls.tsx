import { useState } from "react";
import { ImagePlus, Trash2 } from "lucide-react";
import "@/styles/draftControls.css";

export const IMAGE_FIELDS = new Set(["background", "image", "wheelImage", "banner", "avatar"]);
export const RANGES: Record<string, [number, number]> = { avatarX: [0, 1024], avatarY: [0, 500], winners: [1, 20], duration: [1, 30], minInvites: [0, 100], stayHours: [0, 168], cooldown: [0, 3600], starThreshold: [1, 50], mentionLimit: [1, 30], openLimit: [1, 10] };

type Props = { label: string; hint?: string; value: string; onChange: (value: string) => void };

/** Shrinks the picture in the browser so it fits in local storage. */
async function toDataUrl(file: File) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1024 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/webp", 0.8);
}

export function ImageField({ label, hint, value, onChange }: Props) {
  const [error, setError] = useState("");
  const pick = async (file?: File) => {
    if (!file) return;
    setError("");
    try {
      const url = await toDataUrl(file);
      if (url.length > 400_000) return setError("الصورة كبيرة، اختر صورة أصغر.");
      onChange(url);
    } catch { setError("تعذرت قراءة الصورة."); }
  };
  return <div className="atlas-draft-field wide atlas-upload">
    <span>{label.replace(/^رابط /, "")}</span>
    <label onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); void pick(e.dataTransfer.files[0]); }}>
      {value ? <img src={value} alt="معاينة" /> : <><ImagePlus size={24} /><b>اضغط أو اسحب صورة هنا</b></>}
      <input type="file" accept="image/*" onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ""; }} />
    </label>
    {value && <button type="button" onClick={() => onChange("")}><Trash2 size={14} /> إزالة الصورة</button>}
    {(error || hint) && <small role={error ? "alert" : undefined}>{error || hint}</small>}
  </div>;
}

export function RangeField({ label, hint, value, onChange, range: [min, max] }: Props & { range: [number, number] }) {
  const top = Math.max(max, Number(value) || 0);
  return <label className="atlas-draft-field wide atlas-range">
    <span>{label}<output>{value || "غير محدد"}</output></span>
    <input type="range" dir="rtl" min={min} max={top} value={value || min} onChange={(e) => onChange(e.target.value)} />
    {hint && <small>{hint}</small>}
  </label>;
}
