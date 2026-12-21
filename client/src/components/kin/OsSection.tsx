import type { CSSProperties } from "react";
import { siteConfig } from "@/config/siteConfig";

export function OsSection() {
  return (
    <section
      className="os"
      id="os"
      data-screen="os"
      aria-labelledby="os-title"
    >
      <h2 className="sr-only" id="os-title">
        {siteConfig.os.srHeading}
      </h2>
      <div className="os__pin">
        {siteConfig.os.gallery.map((item) => (
          <figure
            key={item.id}
            className={`ow ow--img ${item.className}`}
            data-at={String(item.at)}
            data-drift={String(item.drift)}
            data-sq
          >
            <img
              className="ph"
              src={item.src}
              alt={item.alt}
              width={640}
              height={430}
              decoding="async"
              data-sq
            />
            <figcaption>
              {item.caption} <span>{item.count}</span>
            </figcaption>
          </figure>
        ))}

        <div className="ow ow--add" data-at=".50" data-drift="18" data-sq>
          <span>{siteConfig.os.addImageLabel}</span>
          <span className="lkey" data-sq aria-hidden="true">
            <i className="plus" />
          </span>
        </div>

        <div className="ow ow--tools" data-at=".40" data-drift="9" data-sq>
          {siteConfig.os.toolbarChips.map((chip) => (
            <span key={chip.label} className="lchip" data-sq>
              {chip.label}
              {chip.kbd ? <kbd data-sq>{chip.kbd}</kbd> : null}
            </span>
          ))}
        </div>

        <article
          className="ow ow--chart"
          data-at=".46"
          data-drift="14"
          data-sq
        >
          <div className="ow__head">
            <span>{siteConfig.os.focusChart.title}</span>
            <span className="ow__up">{siteConfig.os.focusChart.delta}</span>
          </div>
          <div className="minibars" aria-hidden="true">
            {siteConfig.os.focusChart.bars.map((height, idx) => (
              <i
                key={idx}
                className={
                  idx === siteConfig.os.focusChart.nowIndex ? "now" : undefined
                }
                style={{ "--h": height } as CSSProperties}
              />
            ))}
          </div>
          <div className="minibars__axis">
            <span>{siteConfig.os.focusChart.axisStart}</span>
            <span>{siteConfig.os.focusChart.axisEnd}</span>
          </div>
        </article>

        <div
          className="ow ow--composer"
          data-at=".58"
          data-drift="6"
          data-sq
        >
          <p
            className="composer__text"
            data-type={siteConfig.os.composer.typedPrompt}
          >
            <span data-typed>{siteConfig.os.composer.placeholder}</span>
            <i className="caret-text" aria-hidden="true" />
          </p>
          <div className="composer__bar">
            <span className="lkey" data-sq aria-hidden="true">
              <i className="plus" />
            </span>
            {siteConfig.os.composer.chips.map((label) => (
              <span key={label} className="lchip" data-sq>
                {label}
              </span>
            ))}
            <span className="composer__end">
              <span className="lkey" data-sq aria-hidden="true">
                <i className="mic" />
              </span>
              <span className="lkey lkey--send" data-sq aria-hidden="true">
                <i className="arrow arrow--up" />
              </span>
            </span>
          </div>
          <i className="composer__glow" aria-hidden="true" />
        </div>

        <div
          className="ow ow--toast"
          data-at=".72"
          data-drift="11"
          data-sq
          role="status"
        >
          <span className="done" aria-hidden="true" />
          {siteConfig.os.toastText}
        </div>
      </div>
    </section>
  );
}
