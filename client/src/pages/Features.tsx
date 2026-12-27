import { useEffect } from "react";
import { Link } from "wouter";
import { applySavedAtlasTheme } from "@/lib/atlasAuth";
import { ArrowUpLeft, Bot, KeyRound, LockKeyhole, ShieldCheck, SlidersHorizontal, Bell, CircleAlert } from "lucide-react";
import "@/styles/publicPages.css";

const capabilities = [
  { icon: LockKeyhole, title: "دخول مرتبط بـ Discord", text: "تسجيل الدخول إلى لوحة ATLAS عبر OAuth من Discord، مع بوابة صلاحيات تعتمد على أدوار Discord للوصول إلى واجهات التحكم المناسبة." },
  { icon: ShieldCheck, title: "بوابة لوحة السيرفر", text: "يتطلب عرض لوحة السيرفر وجود البوت في السيرفر، وتُقيّد صلاحية الوصول بمالك السيرفر أو من يحمل صلاحية Administrator في Discord." },
  { icon: KeyRound, title: "خطط واستحقاقات ورموز", text: "تدعم أدوات الإدارة إعداد الخطط واستحقاقات الصفحات والميزات، وإصدار رموز استرداد لخطط السيرفرات المؤهلة." },
  { icon: Bell, title: "إشعارات وأدوار الإدارة", text: "تتضمن واجهة الموقع إدارة إشعارات الموقع وأدوار الإدارة؛ وهي أدوات تحكم في الموقع وليست بحد ذاتها إثباتاً لتنفيذ البوت إجراءً داخل Discord." },
];

export default function Features() {
  useEffect(() => { applySavedAtlasTheme(); }, []);
  return <main className="atlas-public-page" dir="rtl">
    <header className="public-topbar"><Link href="/" className="public-brand"><img src="/media/atlas/atlas-orbit.webp" alt=""/> ATLAS <span>BOT</span></Link><nav aria-label="التنقل الرئيسي"><Link href="/features" aria-current="page">المزايا</Link><Link href="/subscriptions">الاشتراكات</Link><Link href="/team">الفريق</Link><Link href="/">الرئيسية</Link></nav></header>
    <section className="public-hero public-features-hero"><div className="public-hero-copy"><p className="public-eyebrow">مزايا ATLAS · بوضوح</p><h1>تحكمٌ أوضح،<br/>وحدودٌ موضّحة.</h1><p>تعرف على ما توفره واجهة ATLAS وما يحتاج إلى تحقق مستقل من تنفيذ البوت في Discord.</p><Link className="public-button" href="/subscriptions">استكشف الخطط <ArrowUpLeft size={17}/></Link></div><div className="public-orbit-frame"><img src="/media/atlas/subscription-orbit.jpg" alt="كرة ذهبية تحيط بها مدارات ضوئية"/></div></section>
    <section className="public-section"><div className="public-section-heading"><p className="public-eyebrow">المتوفر في الموقع</p><h2>أدوات تحكم يمكن وصفها بدقة</h2><p>هذه العناصر تخص واجهة الويب والتحكم والاستحقاقات، ولا تعني أن أي مهمة للبوت تعمل تلقائياً.</p></div><div className="public-capability-grid">{capabilities.map(({icon: Icon,title,text})=><article className="public-capability" key={title}><span className="public-icon"><Icon size={21}/></span><h3>{title}</h3><p>{text}</p></article>)}</div></section>
    <section className="public-notice" aria-labelledby="runtime-note"><div><CircleAlert size={22}/><h2 id="runtime-note">حدّ فاصل مهم</h2></div><p>إعدادات الموقع أو ظهور استحقاق لا تثبت وحدها أن البوت نفّذ الميزة داخل Discord. يلزم التحقق من وقت التشغيل وواجهة API الخاصة بمطوّر البوت الخارجي لتأكيد التنفيذ الفعلي من جهة البوت.</p><p>لا نعرض هنا حالة اتصال مباشرة، أو رصداً تلقائياً لمنشورات Discord، أو أتمتة Poster على أنها ميزات مؤكدة.</p></section>
    <section className="public-cta"><SlidersHorizontal size={22}/><h2>هل تريد معرفة الخطط المتاحة؟</h2><p>اعرض الخطط المنشورة حالياً واستحقاقاتها؛ الأسعار تأتي من بيانات الموقع.</p><Link className="public-button" href="/subscriptions">عرض الاشتراكات <ArrowUpLeft size={17}/></Link></section>
    <footer className="public-footer"><Link href="/">ATLAS</Link><span>واجهة تحكم لمجتمعات Discord</span><Link href="/subscriptions">الاشتراكات</Link></footer>
  </main>;
}
