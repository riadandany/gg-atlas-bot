import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from "react";
import { siteConfig, type MemoryRangeKey } from "@/config/siteConfig";

export function MemorySection() {
  const { rememberedPanel, storagePanel } = siteConfig.memory;
  const [range, setRange] = useState<MemoryRangeKey>(rememberedPanel.defaultRange);
  const [hasSwitched, setHasSwitched] = useState(false);
  const [grown, setGrown] = useState(true);
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const dataset = rememberedPanel.datasets[range];

  useEffect(() => {
    if (!hasSwitched) return;
    let raf1 = 0;
    let raf2 = 0;
    raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        setGrown(true);
      });
    });
    return () => {
      window.cancelAnimationFrame(raf1);
      window.cancelAnimationFrame(raf2);
    };
  }, [range, hasSwitched]);

  const selectRange = (nextRange: MemoryRangeKey) => {
    if (nextRange === range) return;
    setHasSwitched(true);
    setGrown(false);
    setRange(nextRange);
  };

  const handleTabKeyDown = (
    e: KeyboardEvent<HTMLButtonElement>,
    idx: number
  ) => {
    const ranges = rememberedPanel.ranges;
    const rtl = siteConfig.locale.dir === "rtl";
    const nextKey = rtl ? "ArrowLeft" : "ArrowRight";
    const prevKey = rtl ? "ArrowRight" : "ArrowLeft";
    if (e.key === nextKey) {
      e.preventDefault();
      const next = ranges[(idx + 1) % ranges.length];
      selectRange(next);
      tabRefs.current[next]?.focus();
    } else if (e.key === prevKey) {
      e.preventDefault();
      const prev = ranges[(idx - 1 + ranges.length) % ranges.length];
      selectRange(prev);
      tabRefs.current[prev]?.focus();
    }
  };

  const formatNum = (n: number) =>
    n.toLocaleString(siteConfig.locale.numberLocale);

  return (
    <section
      className="screen screen--right"
      id="memory"
      data-screen="memory"
    >
      <div className="screen__col">
        <header className="screen__head" data-reveal data-depth="0.04">
          <p className="screen__eyebrow">
            <span className="badge" data-sq>
              <i className="badge__dot" aria-hidden="true" />
              {siteConfig.memory.badge}
            </span>
            <span>{siteConfig.memory.eyebrow}</span>
          </p>
          <h2 className="screen__title">
            {siteConfig.memory.titlePrimary}{" "}
            <span className="screen__sub">
              {siteConfig.memory.titleSecondary}
            </span>
          </h2>
          <p className="screen__text">{siteConfig.memory.body}</p>
        </header>

        <ul className="chips" data-reveal data-depth="0.06">
          {siteConfig.memory.chips.map((chip) => (
            <li key={chip.label} className="chip" data-sq>
              {chip.label}
            </li>
          ))}
        </ul>

        <article className="panel" data-sq data-reveal data-depth="0.1">
          <div className="panel__head">
            <h3 className="panel__title">{rememberedPanel.title}</h3>
            <div
              className="seg"
              data-sq
              role="tablist"
              aria-label={rememberedPanel.rangeAriaLabel}
            >
              {rememberedPanel.ranges.map((key, idx) => {
                const active = key === range;
                return (
                  <button
                    key={key}
                    ref={(el) => {
                      tabRefs.current[key] = el;
                    }}
                    className={`seg__btn${active ? " is-on" : ""}`}
                    data-sq
                    role="tab"
                    aria-selected={active}
                    tabIndex={active ? 0 : -1}
                    type="button"
                    data-range={key}
                    onClick={() => selectRange(key)}
                    onKeyDown={(e) => handleTabKeyDown(e, idx)}
                  >
                    {rememberedPanel.rangeLabels[key]}
                  </button>
                );
              })}
            </div>
          </div>

          <div
            className="bars"
            role="tabpanel"
            aria-label={`${rememberedPanel.title} — ${rememberedPanel.rangeLabels[range]}`}
          >
            <div
              className={`bars__plot${grown ? " is-grown" : ""}`}
              aria-hidden="true"
            >
              {dataset.values.map((h, j) => {
                const cls =
                  j === dataset.now
                    ? "now"
                    : j < dataset.now && h > 10
                      ? "on"
                      : "";
                return (
                  <i
                    key={`${range}-${j}`}
                    className={cls || undefined}
                    style={{ "--h": h, "--j": j } as CSSProperties}
                  />
                );
              })}
            </div>
            <div className="bars__axis">
              {dataset.axis.map((label) => (
                <span
                  key={`${range}-${label}`}
                  className={
                    label === rememberedPanel.nowLabel ? "is-now" : undefined
                  }
                >
                  {label}
                </span>
              ))}
            </div>
          </div>

          <p className="panel__note" key={range}>
            {hasSwitched ? (
              <>
                <span>{formatNum(dataset.keptCount)}</span>{" "}
                {rememberedPanel.keptSuffix} ·{" "}
                <span>{formatNum(dataset.forgottenCount)}</span>{" "}
                {rememberedPanel.forgottenSuffix}
              </>
            ) : (
              <>
                <span data-count={String(dataset.keptCount)}>
                  {formatNum(dataset.keptCount)}
                </span>{" "}
                {rememberedPanel.keptSuffix} ·{" "}
                <span data-count={String(dataset.forgottenCount)}>
                  {formatNum(dataset.forgottenCount)}
                </span>{" "}
                {rememberedPanel.forgottenSuffix}
              </>
            )}
          </p>
        </article>

        <article className="panel" data-sq data-reveal data-depth="0.1">
          <div className="panel__head">
            <h3 className="panel__title">{storagePanel.title}</h3>
            <span className="badge badge--quiet" data-sq>
              {storagePanel.badge}
            </span>
          </div>
          <div className="track" aria-hidden="true">
            <i
              style={
                {
                  "--w": storagePanel.devicePercent,
                  "--c": "var(--lavender)",
                } as CSSProperties
              }
            />
          </div>
          <div className="legend">
            <span>
              <i style={{ "--c": "var(--lavender)" } as CSSProperties} />
              {storagePanel.deviceLabel}
            </span>
            <span>
              <i style={{ "--c": "var(--fill-3)" } as CSSProperties} />
              {storagePanel.cloudLabel}
            </span>
          </div>
          <ul className="chips">
            {storagePanel.chips.map((chip) => (
              <li key={chip.label} className="chip" data-sq>
                {chip.label}
                {chip.kbd ? <kbd data-sq>{chip.kbd}</kbd> : null}
              </li>
            ))}
          </ul>
        </article>
      </div>
    </section>
  );
}
