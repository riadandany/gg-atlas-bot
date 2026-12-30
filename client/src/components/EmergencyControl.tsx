import { useCallback, useEffect, useState } from "react";
import { BellRing, LoaderCircle, LockKeyhole, ShieldAlert, ShieldCheck, UserRound, UserRoundPlus } from "lucide-react";
import { atlasDashboardMutation, atlasDashboardRequest, type DiscordSession } from "@/lib/atlasAuth";
import { AtlasConfirmDialog } from "@/components/AtlasFeedback";

type EmergencyResult = { action: "on" | "off" | "unknown"; ok: boolean; message: string; at: string };
type Status = { active: boolean; pending_action: "on" | "off" | null; result: EmergencyResult | null };
type RequestState = { action: "on" | "off"; baseline: string } | null;

const rules = [
  { Icon: LockKeyhole, text: <>يوقف الكتابة وفتح المواضيع وإنشاء <b>روابط دعوة جديدة</b> في القنوات التي يديرها البوت.</> },
  { Icon: UserRoundPlus, text: <>لا يُلغي الدعوات الموجودة؛ يستطيع مسؤولو السيرفر إبطالها يدويًا من Discord.</> },
  { Icon: BellRing, text: <>يُبقي سجل الاستعادة محفوظًا، ثم يعيد فقط الصلاحيات التي غيّرها البوت عند الإيقاف.</> },
  { Icon: UserRound, text: <>قد يتجاوز الأعضاء الذين لديهم صلاحية <bdi dir="ltr">Administrator</bdi> قيود Discord.</> },
];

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
    const timer = window.setInterval(() => { void refresh().catch((e) => setError(e instanceof Error ? e.message : "تعذر تحديث الحالة")); }, 2000);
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
      void refresh().catch(() => {});
    } catch (e) { setError(e instanceof Error ? e.message : "تعذر إرسال الطلب"); }
    finally { setBusy(false); }
  };

  const waiting = Boolean(request || status?.pending_action);
  const active = Boolean(status?.active);
  return <section className="ax-card ax-emergency" aria-labelledby="ax-emergency-title">
    <header className="ax-card-head"><div className="ax-emergency-heading">{active ? <ShieldAlert size={21} aria-hidden="true" /> : <ShieldCheck size={21} aria-hidden="true" />}<h3 id="ax-emergency-title">{active ? "السيرفر في حالة الطوارئ" : "السيرفر بوضعه الطبيعي"}</h3></div>{active && <span className="ax-emergency-state active" role="status">وضع الطوارئ مفعّل</span>}</header>
    <p className="ax-emergency-intro">إذا حدث هجوم أو سُرق حساب إداري، فعّل وضع الطوارئ لحماية السيرفر. سيقفل البوت الصلاحيات التي يستطيع إدارتها ويحفظ حالتها لاستعادتها عند الإيقاف.</p>
    <ul className="ax-emergency-rules" aria-label="ما الذي يفعله وضع الطوارئ">
      {rules.map(({ Icon, text }, index) => <li key={index}><span className={`ax-emergency-rule-icon tone-${index}`}><Icon size={18} aria-hidden="true" /></span><span>{text}</span></li>)}
    </ul>
    <div className="ax-emergency-action-card">
      {waiting && <div className="ax-emergency-state pending" role="status"><LoaderCircle size={17} className="ax-emergency-spin" /> جارٍ تطبيق الإجراء بواسطة البوت…</div>}
      {error && <p className="ax-emergency-error" role="alert">{error}</p>}
      {status?.result?.message && !waiting && !error && <p className={`ax-emergency-result${status.result.ok ? "" : " bad"}`} role="status">{status.result.message}</p>}
      <button type="button" className={active ? "ax-emergency-off" : "ax-emergency-on"} disabled={!status || waiting || busy} onClick={() => setConfirm(active ? "off" : "on")}>
        {busy ? "جارٍ إرسال الطلب…" : active ? <><ShieldCheck size={19} /> إيقاف وضع الطوارئ</> : <><ShieldAlert size={19} /> تفعيل وضع الطوارئ</>}
      </button>
      <p className="ax-emergency-command">يمكن أيضًا استخدام الأمر <bdi dir="ltr">/emergency on</bdi> أو <bdi dir="ltr">/emergency off</bdi> في Discord.</p>
    </div>
    <AtlasConfirmDialog open={Boolean(confirm)} title={confirm === "on" ? "تأكيد تفعيل وضع الطوارئ" : "تأكيد إيقاف وضع الطوارئ"}
      description={confirm === "on" ? "سيطلب الموقع من البوت تقييد الكتابة والمواضيع وإنشاء الدعوات الجديدة في القنوات التي يديرها. لا يمكن إبطال الدعوات الموجودة، وقد يتجاوز Administrator القيود. لن يظهر التفعيل إلا بعد إقرار البوت." : "سيطلب الموقع من البوت استعادة القيم التي غيّرها وحدها. إذا تعذرت استعادة بعض القنوات فسيظل الوضع معلّقاً وتبقى لقطة الاستعادة محفوظة للمحاولة مجدداً."}
      confirmLabel={confirm === "on" ? "أرسل طلب التفعيل" : "أرسل طلب الإيقاف"} busy={busy} onCancel={() => setConfirm(null)} onConfirm={() => void send()} />
  </section>;
}
