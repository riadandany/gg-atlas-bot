import { useEffect, useState, type MouseEvent } from "react";
import { siteConfig, type ModalId } from "@/config/siteConfig";

interface KinHeaderProps {
  onNavigateSection: (hash: string) => void;
  onOpenModal: (modal: ModalId) => void;
}

export function KinHeader({
  onNavigateSection,
  onOpenModal,
}: KinHeaderProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileMenuOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileMenuOpen]);

  const handleLinkClick = (
    e: MouseEvent<HTMLAnchorElement>,
    href: string,
    modal?: ModalId
  ) => {
    e.preventDefault();
    setMobileMenuOpen(false);
    if (modal) {
      onOpenModal(modal);
    } else {
      onNavigateSection(href);
    }
  };

  return (
    <>
      <header className="hd" data-header>
        <div className="hd__bar" data-sq>
          <a
            className="hd__tile"
            href="#top"
            aria-label={siteConfig.header.homeLabel}
            data-sq
            onClick={(e) => handleLinkClick(e, "#top")}
          >
            <span className="mark" aria-hidden="true">
              <i />
              <i />
              <i />
              <i />
              <i />
              <i />
              <i />
              <i />
              <i />
            </span>
          </a>

          <time className="hd__clock" data-clock>
            <span data-hm>14:05</span>
            <span className="hd__sec" data-s>
              :00
            </span>
          </time>

          <i className="hd__rule" aria-hidden="true" />

          <button
            type="button"
            className="hd__status"
            onClick={() => onOpenModal("status")}
            aria-label={siteConfig.header.statusAriaLabel}
          >
            <i className="hd__dot" aria-hidden="true" />
            {siteConfig.header.statusLabel}
          </button>

          <i className="hd__rule hd__rule--status" aria-hidden="true" />

          <nav className="hd__nav" aria-label={siteConfig.header.navLabel}>
            {siteConfig.header.navLinks.map((item) => (
              <a
                key={item.id}
                href={item.href}
                onClick={(e) =>
                  handleLinkClick(
                    e,
                    item.href,
                    item.action === "modal" ? item.modal : undefined
                  )
                }
              >
                {item.label}
              </a>
            ))}
          </nav>

          <a
            className="hd__btn hd__btn--card"
            href={siteConfig.header.signInHref}
            data-sq
            onClick={(e) =>
              handleLinkClick(e, siteConfig.header.signInHref, "signin")
            }
          >
            {siteConfig.header.signInLabel}
          </a>

          <button
            type="button"
            className="hd__menu-btn"
            data-sq
            aria-expanded={mobileMenuOpen}
            aria-controls="kin-mobile-nav"
            aria-label={
              mobileMenuOpen
                ? siteConfig.header.mobileMenuCloseLabel
                : siteConfig.header.mobileMenuLabel
            }
            onClick={() => setMobileMenuOpen((prev) => !prev)}
          >
            <span className="hd__menu-lines" aria-hidden="true">
              <i />
              <i />
            </span>
          </button>

          <a
            className="hd__btn hd__btn--main"
            href={siteConfig.header.ctaHref}
            data-sq
            onClick={(e) =>
              handleLinkClick(e, siteConfig.header.ctaHref, "access")
            }
          >
            {siteConfig.header.ctaLabel}
          </a>
        </div>
      </header>

      {mobileMenuOpen ? (
        <>
          <div
            className="kin-mobile-drawer-backdrop"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <nav
            id="kin-mobile-nav"
            className="kin-mobile-drawer"
            aria-label={siteConfig.header.navLabel}
          >
            <div className="kin-mobile-drawer__status">
              <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                <i className="hd__dot" aria-hidden="true" />
                {siteConfig.header.statusLabel}
              </span>
              <span style={{ color: "var(--lavender)", fontSize: 12 }}>
                {siteConfig.hero.badge}
              </span>
            </div>

            <div className="kin-mobile-drawer__links">
              <a
                className="kin-mobile-drawer__link"
                href="#os"
                onClick={(e) => handleLinkClick(e, "#os")}
              >
                <span>{siteConfig.header.osLinkLabel}</span>
                <span className="ico-flip" aria-hidden="true">
                  ↘
                </span>
              </a>
              {siteConfig.header.navLinks.map((item) => (
                <a
                  key={item.id}
                  className="kin-mobile-drawer__link"
                  href={item.href}
                  onClick={(e) =>
                    handleLinkClick(
                      e,
                      item.href,
                      item.action === "modal" ? item.modal : undefined
                    )
                  }
                >
                  <span>{item.label}</span>
                  <span
                    className={item.action === "modal" ? "ico-flip" : undefined}
                    aria-hidden="true"
                  >
                    {item.action === "modal" ? "↗" : "↘"}
                  </span>
                </a>
              ))}
            </div>

            <div className="kin-mobile-drawer__actions">
              <a
                className="kin-btn kin-btn--secondary"
                href={siteConfig.header.signInHref}
                onClick={(e) =>
                  handleLinkClick(e, siteConfig.header.signInHref, "signin")
                }
              >
                {siteConfig.header.signInLabel}
              </a>
              <a
                className="kin-btn kin-btn--primary"
                href={siteConfig.header.ctaHref}
                onClick={(e) =>
                  handleLinkClick(e, siteConfig.header.ctaHref, "access")
                }
              >
                {siteConfig.header.ctaLabel}
              </a>
            </div>
          </nav>
        </>
      ) : null}
    </>
  );
}
