import type { CSSProperties } from "react";
import { ArrowUpRight, BookOpen, Crown, ExternalLink, Link2, Users } from "lucide-react";
import type { GuildSiteConfig } from "../../../shared/guildSite";

export type GuildSiteViewConfig = Pick<GuildSiteConfig,
  "slug" | "title" | "description" | "inviteUrl" | "primaryColor" | "accentColor" | "showRules" | "showStaff" | "imageUrl" | "bannerUrl" | "theme"
> & Partial<Pick<GuildSiteConfig, "rules" | "staff" | "showMembers" | "showOnline" | "socialLinks" | "customButtons">>;

export default function GuildSiteView({
  page,
  memberCount,
  onlineCount,
  preview = false,
}: {
  page: GuildSiteViewConfig;
  memberCount?: number;
  onlineCount?: number;
  preview?: boolean;
}) {
  const style = {
    "--guild-primary": page.primaryColor,
    "--guild-accent": page.accentColor,
  } as CSSProperties;
  const rules = page.showRules && Array.isArray(page.rules) ? page.rules : [];
  const staff = page.showStaff && Array.isArray(page.staff) ? page.staff : [];
  const socialLinks = Array.isArray(page.socialLinks) ? page.socialLinks : [];
  const customButtons = Array.isArray(page.customButtons) ? page.customButtons : [];

  return <main className={`atlas-guild-site${preview ? " is-preview" : ""} theme-${page.theme || "light"}` } style={style} dir="rtl">
    {preview && <div className="guild-site-preview-label"><span/> معاينة خاصة · تغييراتك غير محفوظة أو منشورة</div>}
    <header className="guild-site-topbar">
      <a className="guild-site-brand" href={preview ? undefined : "/"} aria-label="ATLAS">
        <img src="/media/atlas/atlas-orbit-hd.webp" alt=""/><span>ATLAS</span>
      </a>
      <span className="guild-site-kicker">مجتمع Discord</span>
    </header>

    <section className="guild-site-hero">
      <div className="guild-site-glow" aria-hidden="true"/>
      <div className="guild-site-hero-copy">
        {page.imageUrl && <img className="guild-site-community-image" src={page.imageUrl} alt="صورة المجتمع" loading="lazy"/>}
        <p className="guild-site-eyebrow"><span/> مساحة المجتمع</p>
        <h1>{page.title || "اسم السيرفر"}</h1>
        <p className="guild-site-description">{page.description || "أضف وصفًا يعرّف الزوار بهذا المجتمع وما يميّزه."}</p>
        <div className="guild-site-actions">
          {page.inviteUrl ? preview
            ? <button className="guild-site-primary" type="button" disabled>انضم إلى السيرفر <ArrowUpRight size={16}/></button>
            : <a className="guild-site-primary" href={page.inviteUrl} target="_blank" rel="noopener noreferrer">انضم إلى السيرفر <ArrowUpRight size={16}/></a>
            : <span className="guild-site-no-invite">لم يضف المسؤول رابط دعوة بعد</span>}
          {customButtons.map((button, index) => <a className="guild-site-secondary" key={`${index}:${button.label}`} href={button.url} target="_blank" rel="noopener noreferrer">{button.label}<ExternalLink size={14}/></a>)}
          {page.showMembers && <span className="guild-site-stat"><Users size={16}/>{Number.isSafeInteger(memberCount) ? memberCount!.toLocaleString("en-US") : preview ? "—" : "غير متاح"} عضو</span>}
          {page.showOnline && <span className="guild-site-stat"><i className="guild-site-online-dot"/>{Number.isSafeInteger(onlineCount) ? onlineCount!.toLocaleString("en-US") : "غير متاح"} متصل</span>}
        </div>
      </div>
      <div className={`guild-site-hero-visual${page.bannerUrl ? " has-banner" : ""}`} aria-label={page.bannerUrl ? "بانر المجتمع" : undefined}>
        {page.bannerUrl ? <img src={page.bannerUrl} alt="" fetchPriority="high"/> : page.imageUrl ? <img src={page.imageUrl} alt="" loading="lazy"/> : <span className="guild-site-visual-placeholder">{(page.title || "م").trim().slice(0, 1)}</span>}
        <span className="guild-site-visual-caption"><i/><span>{page.bannerUrl ? "بانر المجتمع" : "مجتمع ATLAS"}</span></span>
      </div>
    </section>

    {socialLinks.length > 0 && <section className="guild-site-social-section" aria-label="روابط التواصل">
      <div><small>تواصل معنا</small><h2>تابع المجتمع</h2></div>
      <div className="guild-site-social-links">{socialLinks.map((link, index) => <a key={`${index}:${link.label}`} href={link.url} target="_blank" rel="noopener noreferrer"><Link2 size={15}/><span>{link.label}</span><ArrowUpRight size={13}/></a>)}</div>
    </section>}

    {rules.length > 0 && <section className="guild-site-section">
      <div className="guild-site-section-heading"><span><BookOpen size={18}/></span><div><small>إرشادات المجتمع</small><h2>قوانين السيرفر</h2></div></div>
      <ol className="guild-site-rule-list">{rules.map((rule, index) => <li key={`${index}:${rule}`}><b>{String(index + 1).padStart(2, "0")}</b><span>{rule}</span></li>)}</ol>
    </section>}

    {staff.length > 0 && <section className="guild-site-section">
      <div className="guild-site-section-heading"><span><Crown size={18}/></span><div><small>الفريق المسؤول</small><h2>طاقم الإدارة</h2></div></div>
      <div className="guild-site-staff-grid">{staff.map((person, index) => <article key={`${index}:${person.name}`}><span className="guild-site-staff-mark"><Crown size={16}/></span><div><b>{person.name}</b><small>{person.role}</small></div></article>)}</div>
    </section>}

    <footer className="guild-site-footer"><span>مساحة مجتمعية مقدّمة عبر <b>ATLAS</b></span><a href="/" aria-label="العودة إلى ATLAS">ATLAS <ArrowUpRight size={13}/></a></footer>
  </main>;
}
