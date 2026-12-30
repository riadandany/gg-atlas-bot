import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, LoaderCircle, ShieldAlert, ShieldCheck } from "lucide-react";
import { atlasDashboardMutation, atlasDashboardRequest, type DiscordSession } from "@/lib/atlasAuth";
import { AtlasConfirmDialog } from "@/components/AtlasFeedback";

type EmergencyResult = { action: "on" | "off" | "unknown"; ok: boolean; message: string; at: string };
type Status = { active: boolean; pending_action: "on" | "off" | null; result: EmergencyResult | null };
type RequestState = { action: "on" | "off"; baseline: string } | null;

export default function EmergencyControl({ guildId, session }: { guildId: string; session: DiscordSession }) {
  const base = `/api/atlas/dashboard/guilds/${encodeURIComponent(guildId)}/emergency`;
  const [status, setStatus] = useState<Status | null>(null);
  const [error, setError] = useState("");
  const [request, setRequest] = useState<RequestState>(null);
  const [confirm, setConfirm] = useState<"on" | "off" | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    const latest = await atlasDashboardRequest<Status>(base, session);
    setStatus(latest);
    if (request && latest.pending_action === null && latest.result?.action === request.action && latest.result.at !== request.baseline) {
      setRequest(null);
      setError(latest.result.ok ? "" : latest.result.message || "تعذر تطبيق وضع الطوارئ بالكامل.");
    }
  }, [base, session, request]);

  useEffect(() => { let alive = true; void atlasDashboardRequest<Status>(base, session).then((value) => { if (alive) { setStatus(value); if (value.pending_action) setRequest({ action: value.pending_action, baseline: value.result?.at || "" }); } }).catch((e) => { if (alive) setError(e instanceof Error ? e.message : "تعذر تحميل الحالة"); }); return () => { alive = false; }; }, [base, session]);
  useEffect(() => {
    if (!request) return;
    const timer = window.setInterval(() => { void refresh().catch((e) => setError(e instanceof Error ? e.message : "تعذر تحديث الحالة")); }, 4000);
    return () => window.clearInterval(timer);
  }, [request, refresh]);

  const send = async () => {
    if (!confirm) return;
    const action = confirm;
    setBusy(true); setError(""); setConfirm(null);
    const baseline = status?.result?.at || "";
    try {
      await atlasDashboardMutation(base, { action }, session);
      setRequest({ action, baseline });
    } catch (e) { setError(e instanceof Error ? e.message : "تعذر إرسال الطلب"); }
    finally { setBusy(false); }
  };

  const waiting = Boolean(request || status?.pending_action);
  const active = Boolean(status?.active);
  return <section className="ax-card ax-emergency" aria-labelledby="ax-emergency-title">
    <header className="ax-card-head"><h3 id="ax-emergency-title">وضع الطوارئ</h3>{active ? <ShieldAlert size={20} aria-label="مفعّل" /> : <ShieldCheck size={20} aria-label="متوقف" />}</header>
    <p className="ax-note">يقيّد إرسال الرسائل والمواضيع وإنشاء الدعوات الجديدة في القنوات التي يستطيع البوت إدارتها، ثم يعيد عند الإيقاف القيم التي غيّرها وحدها.</p>
    <div className={`ax-emergency-state${active ? " active" : ""}`} role="status">{waiting ? <><LoaderCircle size={17} className="ax-emergency-spin"/> الطلب قيد الانتظار حتى يقرّ البوت بالتطبيق</> : active ? "وضع الطوارئ مفعّل" : status ? "وضع الطوارئ متوقف" : "جارٍ تحميل الحالة…"}</div>
    {error && <p className="ax-emergency-error" role="alert">{error}</p>}
    {status?.result?.message && !waiting && !error && <p className={`ax-emergency-result${status.result.ok ? "" : " bad"}`} role="status">{status.result.message}</p>}
    <button type="button" className={active ? "ax-emergency-off" : "ax-emergency-on"} disabled={!status || waiting || busy} onClick={() => setConfirm(active ? "off" : "on")}>
      {busy ? "جارٍ إرسال الطلب…" : active ? "إيقاف وضع الطوارئ" : "تفعيل وضع الطوارئ"}
    </button>
    <ul className="ax-emergency-limits">
      <li><b>الصلاحية:</b> يلزم أن تكون مالك السيرفر أو تملك Administrator، ويجب أن يكون البوت متصلاً ولديه Manage Channels على القنوات.</li>
      <li><b>الاستثناءات:</b> Administrator يتجاوز قيود Discord؛ روابط الدعوة الموجودة لا تُلغى، ويُمنع إنشاء روابط جديدة حيث تنجح صلاحيات البوت فقط.</li>
      <li><b>الاستعادة:</b> لا تُعاد إلا الصلاحيات التي غيّرها البوت، وتُحفظ لقطة الاستعادة حتى تكتمل العملية. لا تُحذف الصفحات أو القنوات.</li>
    </ul>
    <AtlasConfirmDialog open={Boolean(confirm)} title={confirm === "on" ? "تأكيد تفعيل وضع الطوارئ" : "تأكيد إيقاف وضع الطوارئ"}
      description={confirm === "on" ? "سيطلب الموقع من البوت تقييد الكتابة والمواضيع وإنشاء الدعوات الجديدة في القنوات التي يديرها. لا يمكن إبطال الدعوات الموجودة، وقد يتجاوز Administrator القيود. لن يظهر التفعيل إلا بعد إقرار البوت." : "سيطلب الموقع من البوت استعادة القيم التي غيّرها وحدها. إذا تعذرت استعادة بعض القنوات فسيظل الوضع معلّقاً وتبقى لقطة الاستعادة محفوظة للمحاولة مجدداً."}
      confirmLabel={confirm === "on" ? "أرسل طلب التفعيل" : "أرسل طلب الإيقاف"} busy={busy} onCancel={() => setConfirm(null)} onConfirm={() => void send()} />
  </section>;
}
