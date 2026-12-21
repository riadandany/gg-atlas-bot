import { siteConfig } from "@/config/siteConfig";

const STEP_MS: Record<string, number> = {
  "rv--word": 45,
  "rv--chip": 60,
};
const COUNT_MS = 1400;

const PARTS: readonly { sel: string; kind: string }[] = [
  { sel: ".screen__eyebrow", kind: "rv" },
  { sel: ".screen__title .w", kind: "rv--word" },
  { sel: ".screen__text", kind: "rv" },
  { sel: ".chips > li", kind: "rv--chip" },
  { sel: ".panel__head", kind: "rv" },
  { sel: ".panel__text", kind: "rv" },
  { sel: ".stat", kind: "rv" },
  { sel: ".bars", kind: "rv" },
  { sel: ".ticks", kind: "rv" },
  { sel: ".track", kind: "rv" },
  { sel: ".legend", kind: "rv" },
  { sel: ".panel__note", kind: "rv" },
];

type CountElement = HTMLElement & { _kinCountRaf?: number };

function splitTitleWords(title: HTMLElement) {
  if (title.dataset.wordsSplit === "true") return;
  title.dataset.wordsSplit = "true";
  title.setAttribute("aria-label", (title.textContent ?? "").replace(/\s+/g, " ").trim());

  const walk = (node: Node) => {
    for (const child of [...node.childNodes]) {
      if (child.nodeType === Node.ELEMENT_NODE) {
        walk(child);
        continue;
      }
      if (child.nodeType !== Node.TEXT_NODE || !child.textContent?.trim()) {
        continue;
      }
      const frag = document.createDocumentFragment();
      for (const part of child.textContent.split(/(\s+)/)) {
        if (!part) continue;
        if (/^\s+$/.test(part)) {
          frag.append(" ");
          continue;
        }
        const span = document.createElement("span");
        span.className = "w";
        span.setAttribute("aria-hidden", "true");
        span.textContent = part;
        frag.append(span);
      }
      child.replaceWith(frag);
    }
  };
  walk(title);
}

function cascade(block: HTMLElement) {
  let d = 0;
  if (block.classList.contains("panel")) {
    block.classList.add("rv", "rv--panel");
    block.style.setProperty("--d", "0");
    d = 160;
  }
  const selector = PARTS.map((p) => p.sel).join(",");
  const parts = [...block.querySelectorAll<HTMLElement>(selector)];
  let last: string | null = null;
  for (const el of parts) {
    const match = PARTS.find((p) => el.matches(p.sel));
    if (!match) continue;
    const { kind } = match;
    if (last === "rv--word" && kind !== "rv--word") d += 60;
    el.classList.add("rv");
    if (kind !== "rv") el.classList.add(kind);
    el.style.setProperty("--d", String(d));
    d += STEP_MS[kind] ?? 90;
    last = kind;
  }
}

function formatCounter(el: HTMLElement, value: number): string {
  if (el.dataset.format === "hm") {
    const mins = Math.round(value);
    const units = siteConfig.agents.timeSavedPanel.hmUnits;
    return `${Math.floor(mins / 60)} ${units.hours} ${mins % 60} ${units.minutes}`;
  }
  return Math.round(value).toLocaleString(siteConfig.locale.numberLocale);
}

function animateCounter(el: CountElement, reducedMotion: boolean) {
  const to = Number(el.dataset.count);
  if (Number.isNaN(to)) return;
  if (el._kinCountRaf) window.cancelAnimationFrame(el._kinCountRaf);
  if (reducedMotion) {
    el.textContent = formatCounter(el, to);
    return;
  }
  const t0 = performance.now();
  const delay = 250;
  const frame = (now: number) => {
    const t = Math.min(Math.max((now - t0 - delay) / COUNT_MS, 0), 1);
    el.textContent = formatCounter(
      el,
      to * (t === 1 ? 1 : 1 - Math.pow(2, -10 * t))
    );
    if (t < 1) {
      el._kinCountRaf = window.requestAnimationFrame(frame);
    }
  };
  el.textContent = formatCounter(el, 0);
  el._kinCountRaf = window.requestAnimationFrame(frame);
}

export interface RevealController {
  revealVisible: () => void;
  destroy: () => void;
}

export function initReveal(root: Document | HTMLElement = document): RevealController {
  const still = window.matchMedia("(prefers-reduced-motion: reduce)");

  root.querySelectorAll<HTMLElement>(".screen__title").forEach(splitTitleWords);
  const blocks = [...root.querySelectorAll<HTMLElement>("[data-reveal]")];
  blocks.forEach(cascade);

  const revealBlock = (el: HTMLElement) => {
    if (!el.classList.contains("is-in")) {
      el.classList.add("is-in");
      el.querySelectorAll<CountElement>("[data-count]").forEach((counter) =>
        animateCounter(counter, still.matches)
      );
    }
  };

  const io = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        const el = entry.target as HTMLElement;
        if (entry.isIntersecting) {
          revealBlock(el);
        } else if (el.classList.contains("is-in") && entry.rootBounds) {
          el.dataset.dir =
            entry.boundingClientRect.top <
            entry.rootBounds.top + entry.rootBounds.height / 2
              ? "up"
              : "down";
          el.classList.remove("is-in");
        }
      }
    },
    { rootMargin: "0px 0px -4% 0px", threshold: 0.01 }
  );

  blocks.forEach((el) => io.observe(el));

  // Ensure elements currently visible (e.g., on deep link or short viewport) never stay hidden
  const revealVisible = () => {
    const vh = window.innerHeight;
    for (const el of blocks) {
      const r = el.getBoundingClientRect();
      if (r.top < vh * 0.96 && r.bottom > vh * 0.02) {
        revealBlock(el);
      }
    }
  };
  revealVisible();

  // Parallax scroll depth
  const depthItems = [...root.querySelectorAll<HTMLElement>("[data-depth]")].map(
    (el) => ({
      el,
      k: Number(el.dataset.depth) || 0,
      mid: 0,
    })
  );

  let raf = 0;
  function drift() {
    raf = 0;
    revealVisible();
    if (still.matches) {
      for (const it of depthItems) it.el.style.translate = "";
      return;
    }
    const c = window.scrollY + window.innerHeight / 2;
    for (const it of depthItems) {
      const off = it.mid - c;
      if (Math.abs(off) > window.innerHeight * 1.5) continue;
      it.el.style.translate = `0 ${(-off * it.k).toFixed(1)}px`;
    }
  }

  function measureDepth() {
    for (const it of depthItems) {
      it.el.style.translate = "";
      const r = it.el.getBoundingClientRect();
      it.mid = r.top + window.scrollY + r.height / 2;
    }
    drift();
  }

  const onScroll = () => {
    if (!raf) raf = window.requestAnimationFrame(drift);
  };

  let ro: ResizeObserver | null = null;
  if (depthItems.length > 0) {
    window.addEventListener("scroll", onScroll, { passive: true });
    ro = new ResizeObserver(measureDepth);
    ro.observe(document.body);
    measureDepth();
  }

  return {
    revealVisible,
    destroy() {
      io.disconnect();
      ro?.disconnect();
      window.removeEventListener("scroll", onScroll);
      if (raf) window.cancelAnimationFrame(raf);
      blocks.forEach((b) => {
        b.querySelectorAll<CountElement>("[data-count]").forEach((counter) => {
          if (counter._kinCountRaf) {
            window.cancelAnimationFrame(counter._kinCountRaf);
          }
        });
      });
    },
  };
}
