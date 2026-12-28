import { useState } from "react";
import { Bell, Send, X } from "lucide-react";
import "@/styles/admin-user-subscription.css";

async function send(userId: string, title: string, text: string) {
  const safeHtml = `<p>${text.replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" })[character] || character).replace(/\n/g, "<br>")}</p>`;
  const response = await fetch("/api/atlas/admin/notifications", {
    method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ user_id: userId, title: title.trim(), body_html: safeHtml }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "تعذر إرسال الإشعار.");
}

export default function AdminDiscordUserNotification({ userId, displayName, editable }: { userId: string; displayName: string; editable: boolean }) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);
  if (!editable) return null;
  const submit = async (event: React.FormEvent) => {
    event.preventDefault(); setBusy(true); setError(""); setSuccess(false);
    try { await send(userId, title, body); setSuccess(true); setTitle(""); setBody(""); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "تعذر إرسال الإشعار."); }
    finally { setBusy(false); }
  };
  return <>
    <button type="button" className="admin-user-sub-trigger admin-user-notice-trigger" onClick={() => { setOpen(true); setError(""); setSuccess(false); }}><Bell size={15}/> إشعار</button>
    {open && <div className="admin-user-sub-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) setOpen(false); }}>
      <form className="admin-user-sub-dialog" onSubmit={submit} role="dialog" aria-modal="true" aria-labelledby={`user-notice-title-${userId}`}>
        <header><div><small>إشعار خاص إلى</small><h2 id={`user-notice-title-${userId}`}>{displayName}</h2></div><button type="button" aria-label="إغلاق" disabled={busy} onClick={() => setOpen(false)}><X size={19}/></button></header>
        {error && <p className="admin-user-sub-error" role="alert">{error}</p>}{success && <p className="admin-user-sub-success" role="status">تم إرسال الإشعار إلى صندوق المستخدم داخل ATLAS.</p>}
        <label className="admin-user-notice-field">العنوان<input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={160} required/></label>
        <label className="admin-user-notice-field">نص الإشعار<textarea value={body} onChange={(event) => setBody(event.target.value)} maxLength={2000} rows={5} required placeholder="اكتب رسالة واضحة للمستخدم…"/></label>
        <div className="admin-user-sub-actions"><button type="submit" disabled={busy || !title.trim() || !body.trim()}><Send size={15}/>{busy ? "جارٍ الإرسال…" : "إرسال الإشعار"}</button></div>
        <p className="admin-user-sub-foot">يصل الإشعار إلى صندوقه داخل لوحة ATLAS. لا يُرسل رسالة خاصة عبر Discord.</p>
      </form>
    </div>}
  </>;
}
