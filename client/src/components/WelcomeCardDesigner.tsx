import { useState, type PointerEvent } from "react";
import "@/styles/cardDesigner.css";

type Spot = { x: number; y: number; size: number; text: boolean };

/** Fits the picture to the card (1000×360) and keeps it small enough to send. */
async function toBackground(file: File) {
  const bitmap = await createImageBitmap(file);
  const canvas = Object.assign(document.createElement("canvas"), { width: 1000, height: 360 });
  const scale = Math.max(1000 / bitmap.width, 360 / bitmap.height);
  canvas.getContext("2d")!.drawImage(bitmap, (1000 - bitmap.width * scale) / 2, (360 - bitmap.height * scale) / 2, bitmap.width * scale, bitmap.height * scale);
  for (let quality = 0.85; quality > 0.3; quality -= 0.1) {
    const url = canvas.toDataURL("image/jpeg", quality);
    if (url.length < 290_000) return url;
  }
  throw new Error("الصورة كبيرة جداً");
}

export default function WelcomeCardDesigner({ spot, background, saved, set }: { spot: Spot; background?: string; saved: boolean; set: (key: string, value: unknown) => void }) {
  const [error, setError] = useState("");
  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (e.type === "pointermove" && !e.buttons) return;
    const box = e.currentTarget.getBoundingClientRect();
    const clamp = (n: number) => Math.round(Math.min(100, Math.max(0, n)));
    set("welcome_card", { ...spot, x: clamp(((e.clientX - box.left) / box.width) * 100), y: clamp(((e.clientY - box.top) / box.height) * 100) });
  };
  return <div className="atlas-card-designer">
    <h3>بطاقة الترحيب</h3>
    <p>اضغط أو اسحب داخل المعاينة لتحديد مكان صورة العضو.</p>
    <div className="atlas-card-canvas" onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); move(e); }} onPointerMove={move}>
      {background ? <img src={background} alt="الخلفية" draggable={false} /> : <em>{background === "" || !saved ? "الخلفية الأصلية" : "خلفيتك المحفوظة"}</em>}
      <span style={{ left: `${spot.x}%`, top: `${spot.y}%`, height: `${spot.size}%` }} />
      {spot.text && <b>أهلاً بك في<br />اسم العضو</b>}
    </div>
    <label>حجم صورة العضو<input type="range" min={20} max={80} value={spot.size} onChange={(e) => set("welcome_card", { ...spot, size: Number(e.target.value) })} /></label>
    <label className="atlas-bot-check"><input type="checkbox" checked={spot.text} onChange={(e) => set("welcome_card", { ...spot, text: e.target.checked })} />كتابة الاسم والعدد على البطاقة</label>
    <label>خلفيتك<input type="file" accept="image/*" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) { setError(""); toBackground(f).then((url) => set("welcome_bg", url)).catch(() => setError("تعذرت قراءة الصورة، اختر صورة أخرى")); } }} /></label>
    <button type="button" onClick={() => set("welcome_bg", "")}>إرجاع الخلفية الأصلية</button>
    {error && <p role="alert">{error}</p>}
  </div>;
}
