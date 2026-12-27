import { useState } from "react";

const READY = [["gaming", "سيرفر ألعاب"], ["community", "مجتمع عربي"], ["store", "متجر"]] as const;

export default function ReadyTemplates() {
  const [done, setDone] = useState("");
  return <>
    <h2>قوالب ATLAS الجاهزة</h2>
    <section>
      {READY.map(([key, title]) => <article key={key}>
        <h2>{title}</h2>
        <p>رتب ورومات مع ربط الترحيب والسجلات.</p>
        <div><button onClick={() => navigator.clipboard.writeText(`@ATLAS ready ${key}`).then(() => setDone(key), () => setDone(""))}>{done === key ? "نُسخ ✓" : "انسخ الأمر"}</button></div>
      </article>)}
    </section>
  </>;
}
