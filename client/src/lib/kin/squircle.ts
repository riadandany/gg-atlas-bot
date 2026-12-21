const SMOOTHING = 0.6;
const rad = (deg: number): number => (deg * Math.PI) / 180;

function corner(r: number, smoothing: number, budget: number) {
  const s = Math.max(0, Math.min(smoothing, budget / r - 1));
  const p = Math.min((1 + s) * r, budget);
  const arcMeasure = 90 * (1 - s);
  const arc = Math.sin(rad(arcMeasure / 2)) * r * Math.SQRT2;
  const alpha = (90 - arcMeasure) / 2;
  const c = r * Math.tan(rad(alpha / 2)) * Math.cos(rad(45 * s));
  const d = c * Math.tan(rad(45 * s));
  const b = (p - arc - c - d) / 3;
  return { a: 2 * b, b, c, d, p, arc };
}

export function squirclePath(
  w: number,
  h: number,
  r: number,
  smoothing = SMOOTHING
): string {
  const budget = Math.min(w, h) / 2;
  const radius = Math.min(r, budget);
  if (!(radius > 0) || !(w > 0) || !(h > 0)) return `M0 0H${w}V${h}H0Z`;
  const { a, b, c, d, p, arc } = corner(radius, smoothing, budget);
  const n = (v: number) => +v.toFixed(3);
  const ab = a + b;
  const abc = a + b + c;
  const bc = b + c;
  return [
    `M${n(w - p)} 0`,
    `c${n(a)} 0 ${n(ab)} 0 ${n(abc)} ${n(d)}`,
    `a${n(radius)} ${n(radius)} 0 0 1 ${n(arc)} ${n(arc)}`,
    `c${n(d)} ${n(c)} ${n(d)} ${n(bc)} ${n(d)} ${n(abc)}`,
    `L${n(w)} ${n(h - p)}`,
    `c0 ${n(a)} 0 ${n(ab)} ${n(-d)} ${n(abc)}`,
    `a${n(radius)} ${n(radius)} 0 0 1 ${n(-arc)} ${n(arc)}`,
    `c${n(-c)} ${n(d)} ${n(-bc)} ${n(d)} ${n(-abc)} ${n(d)}`,
    `L${n(p)} ${n(h)}`,
    `c${n(-a)} 0 ${n(-ab)} 0 ${n(-abc)} ${n(-d)}`,
    `a${n(radius)} ${n(radius)} 0 0 1 ${n(-arc)} ${n(-arc)}`,
    `c${n(-d)} ${n(-c)} ${n(-d)} ${n(-bc)} ${n(-d)} ${n(-abc)}`,
    `L0 ${n(p)}`,
    `c0 ${n(-a)} 0 ${n(-ab)} ${n(d)} ${n(-abc)}`,
    `a${n(radius)} ${n(radius)} 0 0 1 ${n(arc)} ${n(-arc)}`,
    `c${n(c)} ${n(-d)} ${n(bc)} ${n(-d)} ${n(abc)} ${n(-d)}`,
    "Z",
  ].join(" ");
}

export function shapeSquircle(el: HTMLElement) {
  const w = el.offsetWidth;
  const h = el.offsetHeight;
  if (!w || !h) return;
  const r = parseFloat(window.getComputedStyle(el).borderTopLeftRadius) || 0;
  el.style.clipPath = `path("${squirclePath(w, h, r)}")`;
}

export function initSquircles(root: Document | HTMLElement = document): {
  refresh: () => void;
  destroy: () => void;
} {
  const observed = new Set<HTMLElement>();
  const ro = new ResizeObserver((entries) => {
    for (const entry of entries) {
      shapeSquircle(entry.target as HTMLElement);
    }
  });

  const refresh = () => {
    root.querySelectorAll<HTMLElement>("[data-sq]").forEach((el) => {
      shapeSquircle(el);
      if (!observed.has(el)) {
        observed.add(el);
        ro.observe(el);
      }
    });
  };

  refresh();

  return {
    refresh,
    destroy() {
      ro.disconnect();
      observed.clear();
    },
  };
}
