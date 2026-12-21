import { siteConfig } from "@/config/siteConfig";

export function KinStage() {
  const [line1, line2] = siteConfig.hero.pixelTitleLines;

  return (
    <div className="stage" data-stage aria-hidden="true">
      <p className="hero__title">
        <span>{line1}</span> <span>{line2}</span>
      </p>
      <div className="stage__fallback" aria-hidden="true" />
      <div className="frame-head" data-frame-head>
        <span className="badge" data-sq>
          <i className="badge__dot" aria-hidden="true" />
          {siteConfig.os.frameBadge}
        </span>
        <p className="frame-head__title">
          {siteConfig.os.frameTitlePrimary}{" "}
          <span>{siteConfig.os.frameTitleSecondary}</span>
        </p>
      </div>
    </div>
  );
}
