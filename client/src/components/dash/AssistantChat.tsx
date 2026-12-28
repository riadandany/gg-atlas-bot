const IDEAS = ["فعل التذاكر", "جهز السجلات", "شغل الحماية", "فعل الأذكار", "جهز كل شي"];

/** Chat view over the assistant settings: the bot runs the request after saving. */
export default function AssistantChat({ request, reply, onChange }: { request: string; reply: string; onChange: (v: string) => void }) {
  return <div className="lx-chat">
    <p className="lx-msg">أهلاً! اكتب ماذا تريد تجهيزه أو إيقافه، ثم اضغط حفظ.</p>
    {reply && <p className="lx-msg">{reply}</p>}
    {request && <p className="lx-msg me">{request}</p>}
    <div className="lx-chips">{IDEAS.map((idea) => <button type="button" key={idea} onClick={() => onChange(idea)}>{idea}</button>)}</div>
    <textarea value={request} maxLength={300} rows={2} placeholder="مثال: فعل التذاكر والسجلات" aria-label="طلبك" onChange={(e) => onChange(e.target.value)} />
  </div>;
}
