import { useEffect, useRef, useState, type MouseEvent } from "react";
import type { User } from "@supabase/supabase-js";
import {
  ArrowUpLeft,
  Check,
  ChevronDown,
  ChevronLeft,
  Headphones,
  LayoutDashboard,
  LogIn,
  LogOut,
  Menu,
  Play,
  MessageCircle,
  Search,
  ShieldCheck,
  Sparkles,
  UsersRound,
  UserRound,
  X,
  Zap,
} from "lucide-react";
import AtlasPublicPlanTeaser from "@/components/AtlasPublicPlanTeaser";
import "@/styles/atlas-home.css";

const BOT_INVITE =
  "https://discord.com/oauth2/authorize?client_id=1584606026991403131&permissions=8&integration_type=0&scope=bot";

type HomeNotice = { kind: "success" | "error"; text: string };
type HomeAuthProps = {
  user: User | null;
  onLogin: (returnTo?: string) => void | Promise<void>;
  onLogout: () => void | Promise<void>;
};
type AtlasHomeLandingProps = HomeAuthProps & {
  notice: HomeNotice | null;
  onDismissNotice: () => void;
};

const featureCards = [
  {
    number: "01",
    icon: ShieldCheck,
    title: "إشراف يومي واضح",
    copy: "أوامر لإدارة القنوات والإشراف اليومي، من الحظر والطرد والتحذير إلى تنظيف الرسائل وتنظيم القنوات.",
    tag: "إدارة المجتمع",
  },
  {
    number: "02",
    icon: Sparkles,
    title: "حماية قابلة للضبط",
    copy: "منع الروابط والسبام، مع تنبيهات Anti-Raid وAnti-Nuke للمراجعة؛ دون معاقبة المشتبه بهم تلقائيًا.",
    tag: "تنبيهات للمراجعة",
  },
  {
    number: "03",
    icon: Headphones,
    title: "تذاكر وتفاعل",
    copy: "تذاكر خاصة مع استلام فريق الدعم، إلى جانب الاقتراحات والشكاوى والسحوبات ونظام المستويات.",
    tag: "دعم المجتمع",
  },
];

const navItems = [
  { href: "#features", label: "المزايا" },
  { href: "/store", label: "المتجر" },
  { href: "#video", label: "لمحة مرئية" },
  { href: "#invite", label: "ابدأ مع ATLAS" },
];

function BrandMark() {
  return (
    <a className="atlas-home__brand" href="#top" aria-label="ATLAS BOT — الرئيسية">
      <span className="atlas-home__brand-seal">
        <img src="/media/atlas/atlas-orbit-hd.webp" alt="" />
      </span>
      <span className="atlas-home__brand-word">
        <strong>ATLAS</strong>
        <small>BOT</small>
      </span>
    </a>
  );
}

function ProfileAvatar({ user, large = false }: { user: User; large?: boolean }) {
  const [broken, setBroken] = useState(false);
  const metadata = user.user_metadata || {};
  const avatarUrl = String(metadata.avatar_url || metadata.picture || "");
  const name = String(metadata.global_name || metadata.full_name || metadata.name || user.email || "عضو Discord");
  useEffect(() => setBroken(false), [avatarUrl]);
  return (
    <span className={`atlas-home__account-avatar${large ? " atlas-home__account-avatar--large" : ""}`}>
      {avatarUrl && !broken
        ? <img src={avatarUrl} alt={`الصورة الشخصية لـ ${name}`} referrerPolicy="no-referrer" onError={() => setBroken(true)} />
        : <UserRound aria-hidden="true" size={large ? 23 : 18} />}
    </span>
  );
}

function AccountMenu({ user, onLogout }: Pick<HomeAuthProps, "user" | "onLogout"> & { user: User }) {
  const [open, setOpen] = useState(false);
  const accountRef = useRef<HTMLDivElement>(null);
  const metadata = user.user_metadata || {};
  const displayName = String(metadata.global_name || metadata.full_name || metadata.name || user.email?.split("@")[0] || "عضو Discord");

  useEffect(() => {
    const closeOnOutsidePointer = (event: PointerEvent) => {
      if (!accountRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", closeOnOutsidePointer);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsidePointer);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, []);

  return (
    <div className="atlas-home__account" ref={accountRef}>
      <button
        className="atlas-home__account-trigger"
        type="button"
        aria-label={`قائمة الحساب: ${displayName}`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(value => !value)}
      >
        <ProfileAvatar user={user} />
        <span className="atlas-home__account-trigger-label">{displayName}</span>
        <ChevronDown aria-hidden="true" size={15} />
      </button>
      {open && (
        <div className="atlas-home__account-panel" role="menu" aria-label="إجراءات حساب Discord">
          <div className="atlas-home__account-intro">
            <ProfileAvatar user={user} large />
            <span>
              <strong>{displayName}</strong>
              <small>{user.email || "حساب Discord متصل"}</small>
            </span>
          </div>
          <a role="menuitem" href="/dashboard" onClick={() => setOpen(false)}>
            <LayoutDashboard aria-hidden="true" size={17} />
            <span>لوحة التحكم</span>
            <ChevronLeft aria-hidden="true" size={14} />
          </a>
          <button
            className="atlas-home__account-logout"
            type="button"
            role="menuitem"
            onClick={() => { setOpen(false); void onLogout(); }}
          >
            <LogOut aria-hidden="true" size={17} />
            <span>تسجيل الخروج</span>
          </button>
        </div>
      )}
    </div>
  );
}

function Header({ user, onLogin, onLogout }: HomeAuthProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const closeMenu = () => setMenuOpen(false);

  return (
    <header className="atlas-home__header">
      <div className="atlas-home__header-inner">
        <BrandMark />
        <nav className="atlas-home__nav" aria-label="التنقل الرئيسي">
          {navItems.map(item => <a key={item.href} href={item.href}>{item.label}</a>)}
        </nav>
        {user
          ? <AccountMenu user={user} onLogout={onLogout} />
          : <button className="atlas-home__header-cta" type="button" onClick={() => void onLogin("/")}>
              <MessageCircle aria-hidden="true" size={16} /><span>تسجيل الدخول</span>
            </button>}
        <button
          className="atlas-home__menu-button"
          type="button"
          aria-label={menuOpen ? "إغلاق القائمة" : "فتح القائمة"}
          aria-expanded={menuOpen}
          aria-controls="atlas-mobile-nav"
          onClick={() => setMenuOpen(open => !open)}
        >
          {menuOpen ? <X size={21} /> : <Menu size={21} />}
        </button>
      </div>
      {menuOpen && (
        <nav className="atlas-home__mobile-nav" id="atlas-mobile-nav" aria-label="التنقل للهاتف">
          {navItems.map(item => (
            <a key={item.href} href={item.href} onClick={closeMenu}>
              {item.label}<ChevronLeft aria-hidden="true" size={16} />
            </a>
          ))}
          {!user && <a href="/" onClick={event => { event.preventDefault(); closeMenu(); void onLogin("/"); }}>
            تسجيل الدخول عبر Discord<LogIn aria-hidden="true" size={16} />
          </a>}
          <a href="/dashboard" onClick={event => { closeMenu(); if (!user) { event.preventDefault(); void onLogin("/dashboard"); } }}>
            لوحة التحكم<ArrowUpLeft aria-hidden="true" size={16} />
          </a>
          <a href="/subscriptions" onClick={closeMenu}>الاشتراكات<ArrowUpLeft aria-hidden="true" size={16} /></a>
        </nav>
      )}
    </header>
  );
}

function MobileDock({ user, onLogin }: Pick<HomeAuthProps, "user" | "onLogin">) {
  const [active, setActive] = useState("#top");
  const dockItems = [
    { href: "#top", label: "الرئيسية", icon: UsersRound },
    { href: "#features", label: "المزايا", icon: ShieldCheck },
    { href: "#video", label: "الفيديو", icon: Play },
  ];

  useEffect(() => {
    const sections = ["top", "features", "video", "invite"]
      .map(id => document.getElementById(id))
      .filter((section): section is HTMLElement => Boolean(section));
    if (!("IntersectionObserver" in window)) return;
    const observer = new IntersectionObserver(
      entries => {
        const visible = entries.filter(entry => entry.isIntersecting).sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
        if (visible) setActive(`#${visible.target.id}`);
      },
      { rootMargin: "-22% 0px -55% 0px", threshold: [0.05, 0.25, 0.5] },
    );
    sections.forEach(section => observer.observe(section));
    return () => observer.disconnect();
  }, []);

  const openDashboard = (event: MouseEvent<HTMLAnchorElement>) => {
    if (!user) { event.preventDefault(); void onLogin("/dashboard"); }
  };

  return (
    <nav className="atlas-home__mobile-dock" aria-label="تنقل سريع في ATLAS">
      {dockItems.map(({ href, label, icon: Icon }) => (
        <a key={href} href={href} className={active === href ? "is-active" : ""} aria-current={active === href ? "location" : undefined} onClick={() => setActive(href)}>
          <Icon aria-hidden="true" size={19} /><span>{label}</span>
        </a>
      ))}
      <a className="atlas-home__dock-dashboard" href="/dashboard" onClick={openDashboard}>
        <LayoutDashboard aria-hidden="true" size={19} /><span>لوحتي</span>
      </a>
    </nav>
  );
}

function HeroObject() {
  return (
    <figure className="atlas-home__visual">
      <picture>
        <source
          media="(prefers-reduced-motion: reduce)"
          srcSet="/media/atlas/atlas-banner-ar-static.webp"
        />
        <img
          src="/media/atlas/atlas-banner-ar.gif"
          alt="لافتة ATLAS الأصلية باللغة العربية، وبها مجسمها الكروي الذهبي المتحرك."
          width={1360}
          height={480}
          decoding="async"
          fetchPriority="high"
        />
      </picture>
    </figure>
  );
}

function Hero({ user, onLogin }: Pick<HomeAuthProps, "user" | "onLogin">) {
  return (
    <section className="atlas-home__hero" id="top" aria-labelledby="atlas-home-title">
      <div className="atlas-home__container atlas-home__hero-layout">
        <div className="atlas-home__hero-copy">
          <p className="atlas-home__eyebrow"><span /> أدوات عربية لمجتمعات Discord</p>
          <h1 id="atlas-home-title">إدارة أوضح لمجتمعك.</h1>
          <p className="atlas-home__hero-description">من الإشراف اليومي إلى التذاكر والاقتراحات، تساعد ATLAS فريقك على تنظيم سيرفر Discord.</p>
          <div className="atlas-home__hero-actions">
            {user
              ? <a className="atlas-home__button atlas-home__button--gold" href="/dashboard"><LayoutDashboard aria-hidden="true" size={18} /> لوحة التحكم <ArrowUpLeft aria-hidden="true" size={17} /></a>
              : <button className="atlas-home__button atlas-home__button--gold" type="button" onClick={() => void onLogin("/")}><MessageCircle aria-hidden="true" size={18} /> تسجيل الدخول عبر Discord <ArrowUpLeft aria-hidden="true" size={17} /></button>}
            <a className="atlas-home__button atlas-home__button--glass" href={BOT_INVITE} target="_blank" rel="noreferrer">أضف ATLAS إلى سيرفرك <ArrowUpLeft aria-hidden="true" size={17} /></a>
          </div>
          <div className="atlas-home__trust-row" aria-label="مميزات التجربة">
            <span><Check aria-hidden="true" size={15} /> واجهة عربية</span>
            <i aria-hidden="true" />
            <span><Check aria-hidden="true" size={15} /> إعدادات قابلة للضبط</span>
          </div>
        </div>
        <HeroObject />
      </div>
      <a className="atlas-home__scroll-cue" href="#features"><span>اكتشف عالم ATLAS</span><span className="atlas-home__scroll-line" aria-hidden="true" /></a>
    </section>
  );
}

function normalizeSearchText(value: string) {
  return value
    .toLocaleLowerCase("ar")
    .normalize("NFKD")
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[أإآٱ]/g, "ا");
}

function Features() {
  const [query, setQuery] = useState("");
  const normalizedQuery = normalizeSearchText(query.trim());
  const flexibleQuery = normalizedQuery.replace(/^ال/, "");
  const filteredCards = featureCards.filter(({ title, copy, tag }) => {
    const searchableText = normalizeSearchText(`${title} ${copy} ${tag}`);
    return searchableText.includes(normalizedQuery) || searchableText.includes(flexibleQuery);
  });

  return (
    <section className="atlas-home__section atlas-home__features" id="features" aria-labelledby="atlas-features-title">
      <div className="atlas-home__container">
        <div className="atlas-home__section-heading">
          <div>
            <p className="atlas-home__eyebrow"><span /> صُمّم لمجتمعك</p>
            <h2 id="atlas-features-title">مزايا ATLAS</h2>
          </div>
          <p>أدوات للإشراف والحماية والتفاعل، يضبطها فريقك بحسب احتياج السيرفر.</p>
        </div>
        <label className="atlas-home__feature-search">
          <Search aria-hidden="true" size={20} />
          <input
            type="search"
            value={query}
            onChange={event => setQuery(event.target.value)}
            placeholder="ابحث في مزايا ATLAS…"
            aria-label="ابحث في مزايا ATLAS"
            autoComplete="off"
          />
          {query && (
            <button type="button" onClick={() => setQuery("")} aria-label="مسح البحث">
              <X aria-hidden="true" size={17} />
            </button>
          )}
        </label>
        <p className="atlas-home__search-status" role="status" aria-live="polite">
          {normalizedQuery
            ? filteredCards.length
              ? `عُثر على ${filteredCards.length} من المزايا`
              : "لا توجد مزايا مطابقة؛ جرّب كلمة أخرى."
            : "ابحث عن الإشراف أو الحماية أو التذاكر والتفاعل."}
        </p>
        <div className="atlas-home__feature-grid">
          {filteredCards.map(({ number, icon: Icon, title, copy, tag }) => (
            <article className="atlas-home__feature-card" key={number}>
              <div className="atlas-home__feature-top">
                <span className="atlas-home__feature-icon"><Icon aria-hidden="true" size={22} /></span>
                <span className="atlas-home__feature-number">{number}</span>
              </div>
              <h3>{title}</h3>
              <p>{copy}</p>
              <div className="atlas-home__feature-tag"><span /> {tag}</div>
            </article>
          ))}
        </div>
        {filteredCards.length > 0 && <div className="atlas-home__feature-note">
          <span className="atlas-home__note-mark"><Zap aria-hidden="true" size={18} /></span>
          <p><strong>إعداد يناسب سيرفرك.</strong> اضبط الترحيب وقنوات السجلات والاقتراحات، وفعّل الاقتصاد أو المستويات والسحوبات عند الحاجة. تتوفر أيضاً نسخ احتياطية لإعدادات السيرفر.</p>
          <a href="/features">
            تفاصيل المزايا <ArrowUpLeft aria-hidden="true" size={16} />
          </a>
        </div>}
      </div>
    </section>
  );
}

function VideoShowcase() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [started, setStarted] = useState(false);

  const startVideo = () => {
    const video = videoRef.current;
    if (video) void video.play().catch(() => undefined);
  };

  return (
    <section className="atlas-home__section atlas-home__video-section" id="video" aria-labelledby="atlas-video-title">
      <div className="atlas-home__container atlas-home__video-layout">
        <div className="atlas-home__video-copy">
          <p className="atlas-home__eyebrow"><span /> داخل عالم ATLAS</p>
          <h2 id="atlas-video-title">شاهد طريقة عمل ATLAS</h2>
          <p>لمحة عن أدوات ATLAS للإشراف والتفاعل والحماية في مجتمعات Discord.</p>
          <div className="atlas-home__video-points">
            <span><ShieldCheck size={17} aria-hidden="true" /> أدوات إشراف وحماية</span>
            <span><Headphones size={17} aria-hidden="true" /> دعم وتفاعل للمجتمع</span>
          </div>
        </div>
        <div className="atlas-home__video-frame">
          <span className="atlas-home__video-corner atlas-home__video-corner--one" aria-hidden="true" />
          <span className="atlas-home__video-corner atlas-home__video-corner--two" aria-hidden="true" />
          <div className="atlas-home__video-stage">
            <video
              ref={videoRef}
              controls
              playsInline
              preload="metadata"
              poster="/media/atlas/atlas-ad-poster.jpg"
              aria-label="الفيديو التعريفي عن ATLAS"
              onPlay={() => setStarted(true)}
            >
              <source src="/media/atlas/atlas-ad.mp4" type="video/mp4" />
              متصفحك لا يدعم تشغيل الفيديو.
            </video>
            {!started && (
              <button className="atlas-home__video-poster" type="button" onClick={startVideo} aria-label="تشغيل الفيديو التعريفي عن ATLAS">
                <span className="atlas-home__poster-seal"><img src="/media/atlas/atlas-orbit-hd.webp" alt="" /></span>
                <span className="atlas-home__poster-copy">
                  <small>ATLAS BOT · لمحة تعريفية</small>
                  <strong>أدواتٌ عملية،<br />ومجتمعٌ أكثر تنظيمًا.</strong>
                  <i>فيديو تعريفي · ٣١ ثانية</i>
                </span>
                <span className="atlas-home__poster-play"><Play aria-hidden="true" size={20} fill="currentColor" /></span>
              </button>
            )}
          </div>
          <div className="atlas-home__video-label"><span className="atlas-home__video-live-dot" /> ATLAS · لمحة تعريفية</div>
        </div>
      </div>
    </section>
  );
}

function FinalCallout({ user, onLogin }: Pick<HomeAuthProps, "user" | "onLogin">) {
  return (
    <section className="atlas-home__container atlas-home__final-wrap" id="invite">
      <div className="atlas-home__final">
        <div className="atlas-home__final-orbit" aria-hidden="true"><span /><span /></div>
        <div className="atlas-home__final-content">
          <p className="atlas-home__eyebrow"><span /> خطوتك التالية</p>
          <h2>أضف ATLAS إلى سيرفرك</h2>
          <p>سجّل الدخول عبر Discord للوصول إلى لوحة التحكم، أو أضف البوت إلى سيرفرك.</p>
          <div className="atlas-home__final-actions">
            {user
              ? <a className="atlas-home__button atlas-home__button--gold" href="/dashboard"><LayoutDashboard aria-hidden="true" size={17} /> افتح لوحة التحكم <ArrowUpLeft aria-hidden="true" size={17} /></a>
              : <button className="atlas-home__button atlas-home__button--gold" type="button" onClick={() => void onLogin("/")}><LogIn aria-hidden="true" size={17} /> تسجيل الدخول <ArrowUpLeft aria-hidden="true" size={17} /></button>}
            <a className="atlas-home__text-link" href={BOT_INVITE} target="_blank" rel="noreferrer">أضف ATLAS إلى سيرفرك <ArrowUpLeft aria-hidden="true" size={17} /></a>
          </div>
        </div>
        <div className="atlas-home__final-seal" aria-hidden="true"><img src="/media/atlas/atlas-orbit-hd.webp" alt="" /><span>ATLAS</span></div>
      </div>
    </section>
  );
}

function Footer() {
  return (
    <footer className="atlas-home__footer">
      <div className="atlas-home__container atlas-home__footer-inner">
        <BrandMark />
        <p>أدواتٌ عملية لإدارة مجتمعات Discord.</p>
        <nav aria-label="روابط ATLAS الرسمية">
          <a href="/features">المزايا</a>
          <a href="/subscriptions">الاشتراكات</a>
          <a href="/dashboard">لوحة التحكم</a>
          <a href="https://gg-atlas-bot.vercel.app/" target="_blank" rel="noreferrer">الموقع الرسمي</a>
          <a href={BOT_INVITE} target="_blank" rel="noreferrer">إضافة البوت</a>
        </nav>
        <span className="atlas-home__copyright">© {new Date().getFullYear()} ATLAS BOT</span>
      </div>
    </footer>
  );
}

export default function AtlasHomeLanding({ user, onLogin, onLogout, notice, onDismissNotice }: AtlasHomeLandingProps) {
  return (
    <div className="atlas-home" dir="rtl" lang="ar">
      <div className="atlas-home__ambient" aria-hidden="true"><span className="atlas-home__ambient-orbit" /></div>
      <Header user={user} onLogin={onLogin} onLogout={onLogout} />
      {notice && <div className={`atlas-home__notice atlas-home__notice--${notice.kind}`} role="status" aria-live="polite">
        <span>{notice.text}</span><button type="button" aria-label="إغلاق الإشعار" onClick={onDismissNotice}>×</button>
      </div>}
      <main>
        <Hero user={user} onLogin={onLogin} />
        <Features />
        <div className="atlas-home__plans atlas-home__container"><AtlasPublicPlanTeaser /></div>
        <VideoShowcase />
        <FinalCallout user={user} onLogin={onLogin} />
      </main>
      <Footer />
      <MobileDock user={user} onLogin={onLogin} />
    </div>
  );
}
