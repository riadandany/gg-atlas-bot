import { siteConfig } from "@/config/siteConfig";

export interface HeaderClockController {
  tick: () => void;
  destroy: () => void;
}

export function initHeaderClock(el: HTMLElement | null): HeaderClockController | null {
  if (!el) return null;
  const clock = el.querySelector<HTMLTimeElement>("[data-clock]");
  const hm = el.querySelector<HTMLElement>("[data-hm]");
  const sec = el.querySelector<HTMLElement>("[data-s]");
  if (!clock || !hm || !sec) return null;

  const formatter = new Intl.DateTimeFormat(siteConfig.locale.clockLocale, {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });

  let timer = 0;

  function tick() {
    const now = new Date();
    const [h, m, s] = formatter.format(now).split(":");
    const nextHm = `${h}:${m}`;
    if (hm!.textContent !== nextHm) hm!.textContent = nextHm;
    sec!.textContent = `:${s}`;
    clock!.dateTime = now.toISOString();
    window.clearTimeout(timer);
    timer = window.setTimeout(tick, 1000 - now.getMilliseconds() + 5);
  }

  const onVisibilityChange = () => {
    if (!document.hidden) tick();
  };

  document.addEventListener("visibilitychange", onVisibilityChange);
  tick();

  return {
    tick,
    destroy() {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    },
  };
}
