import { useEffect, useRef, useState, type FormEvent } from "react";
import { siteConfig, type ModalId } from "@/config/siteConfig";

interface KinDemoModalsProps {
  activeModal: ModalId | null;
  onClose: () => void;
  onNavigateSection: (hash: string) => void;
  webglFallback: boolean;
  pointCount: number;
}

export function KinDemoModals({
  activeModal,
  onClose,
  onNavigateSection,
  webglFallback,
  pointCount,
}: KinDemoModalsProps) {
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

  // Request Access demo state
  const [email, setEmail] = useState("");
  const [selectedFocus, setSelectedFocus] = useState<string>(
    siteConfig.modals.access.focusOptions[0]
  );
  const [accessConfirmed, setAccessConfirmed] = useState(false);

  // Sign In demo state
  const [handle, setHandle] = useState("");
  const [enclaveUnlocked, setEnclaveUnlocked] = useState(false);

  useEffect(() => {
    if (!activeModal) return;
    const prevActive = document.activeElement as HTMLElement | null;
    closeBtnRef.current?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);

    return () => {
      window.removeEventListener("keydown", onKeyDown);
      prevActive?.focus?.();
    };
  }, [activeModal, onClose]);

  if (!activeModal) return null;

  const { modals } = siteConfig;
  const renderer = modals.status.renderer;

  const handleAccessSubmit = (e: FormEvent) => {
    e.preventDefault();
    setAccessConfirmed(true);
  };

  const handleSignInSubmit = (e: FormEvent) => {
    e.preventDefault();
    setEnclaveUnlocked(true);
  };

  const rendererDetail = webglFallback
    ? renderer.fallback
    : pointCount > 0
      ? `${renderer.activePrefix} ${pointCount.toLocaleString(siteConfig.locale.numberLocale)} ${renderer.activeSuffix}`
      : renderer.initializing;

  return (
    <div
      className="kin-modal-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="kin-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="kin-modal-title"
        data-modal-id={activeModal}
      >
        <div className="kin-modal__top">
          <span className="badge">
            <i
              className={`badge__dot${activeModal === "status" ? " badge__dot--live" : ""}`}
              aria-hidden="true"
            />
            {modals.demoNoticeBadge}
          </span>
          <button
            ref={closeBtnRef}
            type="button"
            className="kin-modal__close"
            onClick={onClose}
            aria-label={modals.closeLabel}
          >
            ×
          </button>
        </div>

        {activeModal === "access" ? (
          <>
            <div className="kin-modal__head">
              <h2 className="kin-modal__title" id="kin-modal-title">
                {modals.access.title}
              </h2>
              <p className="kin-modal__sub">{modals.access.subtitle}</p>
            </div>
            <p className="kin-modal__disclaimer">
              {modals.access.demoDisclaimer}
            </p>

            {accessConfirmed ? (
              <div className="kin-result" role="status">
                <div className="kin-result__head">
                  <span className="done" aria-hidden="true" />
                  <span>{modals.access.confirmedTitle}</span>
                </div>
                <p className="kin-result__text">{modals.access.confirmedBody}</p>
                <p className="kin-result__meta">
                  {email.trim() || modals.access.emailPlaceholder} ·{" "}
                  {selectedFocus}
                </p>
                <div className="kin-modal__actions">
                  <button
                    type="button"
                    className="kin-btn kin-btn--secondary"
                    onClick={() => setAccessConfirmed(false)}
                  >
                    {modals.access.resetLabel}
                  </button>
                  <button
                    type="button"
                    className="kin-btn kin-btn--primary"
                    onClick={onClose}
                  >
                    {modals.access.doneLabel}
                  </button>
                </div>
              </div>
            ) : (
              <form className="kin-modal__form" onSubmit={handleAccessSubmit}>
                <label className="kin-field">
                  <span className="kin-field__label">
                    {modals.access.emailLabel}
                  </span>
                  <input
                    type="email"
                    className="kin-field__input"
                    placeholder={modals.access.emailPlaceholder}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                  />
                </label>

                <div className="kin-field">
                  <span className="kin-field__label">
                    {modals.access.focusLabel}
                  </span>
                  <div className="kin-choice-row" role="group">
                    {modals.access.focusOptions.map((option) => (
                      <button
                        key={option}
                        type="button"
                        className={`kin-choice${selectedFocus === option ? " is-on" : ""}`}
                        aria-pressed={selectedFocus === option}
                        onClick={() => setSelectedFocus(option)}
                      >
                        {option}
                      </button>
                    ))}
                  </div>
                </div>

                <button
                  type="submit"
                  className="kin-btn kin-btn--primary kin-btn--full"
                >
                  {modals.access.submitLabel}
                </button>
              </form>
            )}
          </>
        ) : null}

        {activeModal === "signin" ? (
          <>
            <div className="kin-modal__head">
              <h2 className="kin-modal__title" id="kin-modal-title">
                {modals.signin.title}
              </h2>
              <p className="kin-modal__sub">{modals.signin.subtitle}</p>
            </div>
            <p className="kin-modal__disclaimer">
              {modals.signin.demoDisclaimer}
            </p>

            {enclaveUnlocked ? (
              <div className="kin-result" role="status">
                <div className="kin-result__head">
                  <span className="done" aria-hidden="true" />
                  <span>{modals.signin.unlockedTitle}</span>
                </div>
                <p className="kin-result__text">{modals.signin.unlockedBody}</p>
                <p className="kin-result__meta">
                  {handle.trim() || modals.signin.handlePlaceholder} ·{" "}
                  {modals.signin.enclaveMeta}
                </p>
                <div className="kin-modal__actions">
                  <button
                    type="button"
                    className="kin-btn kin-btn--secondary"
                    onClick={() => setEnclaveUnlocked(false)}
                  >
                    {modals.signin.lockLabel}
                  </button>
                  <button
                    type="button"
                    className="kin-btn kin-btn--primary"
                    onClick={onClose}
                  >
                    {modals.signin.continueLabel}
                  </button>
                </div>
              </div>
            ) : (
              <form className="kin-modal__form" onSubmit={handleSignInSubmit}>
                <label className="kin-field">
                  <span className="kin-field__label">
                    {modals.signin.handleLabel}
                  </span>
                  <input
                    type="text"
                    className="kin-field__input"
                    placeholder={modals.signin.handlePlaceholder}
                    value={handle}
                    onChange={(e) => setHandle(e.target.value)}
                  />
                </label>

                <button
                  type="submit"
                  className="kin-btn kin-btn--primary kin-btn--full"
                >
                  {modals.signin.passkeyLabel}
                </button>
              </form>
            )}
          </>
        ) : null}

        {activeModal === "status" ? (
          <>
            <div className="kin-modal__head">
              <h2 className="kin-modal__title" id="kin-modal-title">
                {modals.status.title}
              </h2>
              <p className="kin-modal__sub">{modals.status.subtitle}</p>
            </div>
            <p className="kin-modal__disclaimer">
              {modals.status.demoDisclaimer}
            </p>

            <div className="kin-status-list">
              <div className="kin-status-row">
                <div>
                  <p className="kin-status-row__name">{renderer.name}</p>
                  <p className="kin-status-row__detail">{rendererDetail}</p>
                </div>
                <span
                  className={`kin-status-pill${webglFallback ? " kin-status-pill--quiet" : " kin-status-pill--live"}`}
                >
                  <i className="kin-status-pill__dot" aria-hidden="true" />
                  {webglFallback ? renderer.pillFallback : renderer.pillWebgl}
                </span>
              </div>

              {modals.status.subsystems.map((sys) => (
                <div key={sys.name} className="kin-status-row">
                  <div>
                    <p className="kin-status-row__name">{sys.name}</p>
                    <p className="kin-status-row__detail">{sys.detail}</p>
                  </div>
                  <span
                    className={`kin-status-pill kin-status-pill--${sys.tone}`}
                  >
                    <i className="kin-status-pill__dot" aria-hidden="true" />
                    {sys.state}
                  </span>
                </div>
              ))}
            </div>

            <div className="kin-field">
              <span className="kin-field__label">
                {modals.status.jumpHeading}
              </span>
              <div className="kin-jump-grid">
                {modals.status.jumpLinks.map((link) => (
                  <a
                    key={link.href}
                    href={link.href}
                    className="kin-jump-link"
                    onClick={(e) => {
                      e.preventDefault();
                      onClose();
                      onNavigateSection(link.href);
                    }}
                  >
                    <span>{link.label}</span>
                    <span className="ico-flip" aria-hidden="true">
                      ↘
                    </span>
                  </a>
                ))}
              </div>
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}
