const IDEAS = [["🎫", "فعل التذاكر"], ["📖", "جهز السجلات"], ["🛡️", "شغل الحماية"], ["📿", "فعل الأذكار"], ["⚡", "جهز كل شي"]] as const;

/** Chat view over the assistant settings: the bot runs the request after saving. */
export default function AssistantChat({ request, reply, onChange }: { request: string; reply: string; onChange: (v: string) => void }) {
  return <div className="lx-chat">
    <header className="pg-bot"><span aria-hidden="true">✨</span><div><b>مساعد ATLAS</b><small>يجهز أنظمة سيرفرك بالكلام</small></div></header>
    <p className="lx-msg">أهلاً! اختر اقتراحًا أو اكتب طلبك، ثم اضغط حفظ.</p>
    {reply && <p className="lx-msg">{reply}</p>}
    {request && <><p className="lx-msg me">{request}</p><small className="pg-wait">⏳ احفظ التغييرات لإرسال الطلب</small></>}
    <div className="lx-chips">{IDEAS.map(([icon, idea]) => <button type="button" key={idea} aria-pressed={request === idea} onClick={() => onChange(idea)}>{icon} {idea}</button>)}</div>
    <textarea value={request} maxLength={300} rows={2} placeholder="مثال: فعل التذاكر والسجلات" aria-label="طلبك" onChange={(e) => onChange(e.target.value)} />
  </div>;
}
