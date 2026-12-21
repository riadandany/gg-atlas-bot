import type { CSSProperties } from "react";
import { siteConfig } from "@/config/siteConfig";

export function AgentsSection() {
  const { timeSavedPanel, goldenTimePanel } = siteConfig.agents;

  return (
    <section className="screen screen--left" id="agents" data-screen="agents">
      <div className="screen__col">
        <header className="screen__head" data-reveal data-depth="0.04">
          <p className="screen__eyebrow">
            <span className="badge" data-sq>
              <i
                className="badge__dot badge__dot--live"
                aria-hidden="true"
              />
              {siteConfig.agents.badge}
            </span>
            <span>{siteConfig.agents.eyebrow}</span>
          </p>
          <h2 className="screen__title">
            {siteConfig.agents.titlePrimary}{" "}
            <span className="screen__sub">
              {siteConfig.agents.titleSecondary}
            </span>
          </h2>
          <p className="screen__text">{siteConfig.agents.body}</p>
        </header>

        <ul className="chips" data-reveal data-depth="0.06">
          {siteConfig.agents.chips.map((chip) => (
            <li key={chip.label} className="chip" data-sq>
              {chip.label}
              {chip.kbd ? <kbd data-sq>{chip.kbd}</kbd> : null}
            </li>
          ))}
        </ul>

        <article className="panel" data-sq data-reveal data-depth="0.1">
          <div className="panel__head">
            <h3 className="panel__title">{timeSavedPanel.title}</h3>
            <span className="badge" data-sq>
              <span
                data-count={String(timeSavedPanel.minutesCount)}
                data-format="hm"
              >
                {timeSavedPanel.initialFormatted}
              </span>
            </span>
          </div>
          <div className="bars">
            <div className="bars__plot is-grown" aria-hidden="true">
              {timeSavedPanel.values.map((h, j) => {
                const cls =
                  j === timeSavedPanel.now
                    ? "now"
                    : j < timeSavedPanel.now && h > 10
                      ? "on"
                      : "";
                return (
                  <i
                    key={j}
                    className={cls || undefined}
                    style={{ "--h": h, "--j": j } as CSSProperties}
                  />
                );
              })}
            </div>
            <div className="bars__axis">
              {timeSavedPanel.axis.map((label) => (
                <span
                  key={label}
                  className={
                    label === timeSavedPanel.nowLabel ? "is-now" : undefined
                  }
                >
                  {label}
                </span>
              ))}
            </div>
          </div>
          <p className="panel__note">
            <span data-count={String(timeSavedPanel.handledCount)}>
              {timeSavedPanel.handledCount.toLocaleString(
                siteConfig.locale.numberLocale
              )}
            </span>{" "}
            {timeSavedPanel.noteSuffix}
          </p>
        </article>

        <article className="panel" data-sq data-reveal data-depth="0.1">
          <div className="panel__head">
            <h3 className="panel__title">{goldenTimePanel.title}</h3>
            <span className="badge badge--yellow" data-sq>
              {goldenTimePanel.badge}
            </span>
          </div>
          <div className="stat">
            <p className="stat__value">
              <span data-count={String(goldenTimePanel.percentCount)}>
                {goldenTimePanel.percentCount}
              </span>
              <small>%</small>
            </p>
            <p className="stat__label">{goldenTimePanel.statLabel}</p>
          </div>
          <div className="ticks" aria-hidden="true">
            {Array.from({ length: goldenTimePanel.totalTicks }, (_, j) => (
              <i
                key={j}
                className={j < goldenTimePanel.litTicks ? "on" : "now"}
                style={{ "--j": j } as CSSProperties}
              />
            ))}
          </div>
          <p className="panel__note">{goldenTimePanel.note}</p>
        </article>
      </div>
    </section>
  );
}
