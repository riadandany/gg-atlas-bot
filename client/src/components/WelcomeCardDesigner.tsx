import { useState, type PointerEvent } from "react";
import "@/styles/cardDesigner.css";

type Spot = { x: number; y: number; size: number; text: boolean; tx?: number; ty?: number; ts?: number; color?: string; style?: string };

const TEMPLATES = [
  ["classic", "كلاسيكي", { x: 19, y: 50, tx: 36, ty: 27 }],
  ["center", "وسطي", { x: 50, y: 27, size: 36, tx: 50, ty: 50, ts: 70 }],
  ["minimal", "بسيط", { x: 82, y: 50, tx: 8, ty: 23 }],
  ["neon", "نيون", { x: 19, y: 50, tx: 38, ty: 25 }],
  ["glass", "زجاجي", { x: 18, y: 50, tx: 39, ty: 16 }],
] as const;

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
  const [target, setTarget] = useState<"avatar" | "text">("avatar");
  const scale = (spot.ts ?? 100) / 100;
  const center = spot.style === "center";
  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (e.type === "pointermove" && !e.buttons) return;
    const box = e.currentTarget.getBoundingClientRect();
    const clamp = (n: number) => Math.round(Math.min(100, Math.max(0, n)));
    const x = clamp(((e.clientX - box.left) / box.width) * 100), y = clamp(((e.clientY - box.top) / box.height) * 100);
    set("welcome_card", { ...spot, ...(target === "avatar" ? { x, y } : { tx: x, ty: y }) });
  };
  return <div className="atlas-card-designer">
    <h3>بطاقة الترحيب</h3>
    <div className="atlas-card-row">{TEMPLATES.map(([id, label, preset]) => <button type="button" key={id} aria-pressed={(spot.style ?? "classic") === id} onClick={() => set("welcome_card", { ...spot, size: 48, ts: 100, ...preset, style: id })}>{label}</button>)}</div>
    <div className="atlas-card-row">{(["avatar", "text"] as const).map((id) => <button type="button" key={id} aria-pressed={target === id} onClick={() => setTarget(id)}>{id === "avatar" ? "حرّك الصورة" : "حرّك الكتابة"}</button>)}</div>
    <div className="atlas-card-canvas" style={{ containerType: "inline-size" }} onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); move(e); }} onPointerMove={move}>
      {background ? <img src={background} alt="الخلفية" draggable={false} /> : <em>{background === "" || !saved ? "الخلفية الأصلية" : "خلفيتك المحفوظة"}</em>}
      <span style={{ left: `${spot.x}%`, top: `${spot.y}%`, height: `${spot.size}%` }} />
      {spot.text && <b style={{ left: `${spot.tx ?? 36}%`, top: `${spot.ty ?? 27}%`, fontSize: `${6 * scale}cqw`, lineHeight: 1.6, whiteSpace: "nowrap", textAlign: center ? "center" : "right", transform: center ? "translateX(-50%)" : undefined, color: spot.color || undefined }}>أهلاً بك في<br />اسم العضو</b>}
    </div>
    <label>حجم صورة العضو<input type="range" min={20} max={80} value={spot.size} onChange={(e) => set("welcome_card", { ...spot, size: Number(e.target.value) })} /></label>
    <label>حجم الكتابة<input type="range" min={60} max={150} value={spot.ts ?? 100} onChange={(e) => set("welcome_card", { ...spot, ts: Number(e.target.value) })} /></label>
    <label>لون التمييز<input type="color" value={spot.color || "#dfbd70"} onChange={(e) => set("welcome_card", { ...spot, color: e.target.value })} /></label>
    <label className="atlas-bot-check"><input type="checkbox" checked={spot.text} onChange={(e) => set("welcome_card", { ...spot, text: e.target.checked })} />كتابة الاسم والعدد على البطاقة</label>
    <label>خلفيتك<input type="file" accept="image/*" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) { setError(""); toBackground(f).then((url) => set("welcome_bg", url)).catch(() => setError("تعذرت قراءة الصورة، اختر صورة أخرى")); } }} /></label>
    <button type="button" onClick={() => set("welcome_bg", "")}>إرجاع الخلفية الأصلية</button>
    {error && <p role="alert">{error}</p>}
  </div>;
}
