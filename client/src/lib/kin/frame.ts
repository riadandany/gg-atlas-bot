import { themeConfig } from "@/config/themeConfig";
import type { CloudController } from "./cloud";

const PIN_VH = 1.7;
const HOLD = 0.5;
const OUT_VH = 1;
const HERO_GO = 0.05;
const HERO_BACK = 0.03;
const OUT_LEN = 0.45;
const S_END = 0.56;
const R_END = 28;
const K0 = 3.6;
const BLUR = 44;
const BLUR_EASE = 0.55;
const GLASS_K = 1.5;
const SHRINK: readonly [number, number] = [0.06, 0.5];
const GROUND: readonly [number, number] = [0.1, 0.42];
const HEAD_RANGE: readonly [number, number] = [0.2, 0.44];
const LEN = 0.22;
const SPRING = { k: 26, c: 10 };
const DRIFT = { k: 16, c: 8 };
const FRAME_DRIFT = -4;
const LAG: readonly [number, number] = [7, 20];
const SWAY_Y = [1, 0.7, 1.15, 0.8, 1.2, 0.6, 0.9];
const HEAD_SCALE = 1 / S_END;
const TYPE_MS = 34;
const TYPE_DELAY = 350;

const clamp = (v: number, a: number, b: number): number =>
  Math.max(a, Math.min(b, v));
const seg = (v: number, [a, b]: readonly [number, number]): number =>
  clamp((v - a) / (b - a), 0, 1);
const inOut = (t: number): number =>
  t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
const out = (t: number): number => 1 - Math.pow(1 - t, 4);
const expo = (t: number): number => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t));
const smooth = (t: number): number => t * t * (3 - 2 * t);

interface WidgetState {
  el: HTMLElement;
  at: number;
  outAt: number;
  drift: number;
  sway: number;
  landed: boolean;
  glassy: boolean;
  css: string;
  cx: number;
  cy: number;
  sx: { x: number; v: number };
  sy: { x: number; v: number };
  k: number;
  c: number;
}

export interface FrameController {
  readonly p: number;
  destroy: () => void;
}

export function initFrame(opts: {
  section: HTMLElement | null;
  stage: HTMLElement | null;
  head: HTMLElement | null;
  header: HTMLElement | null;
  cloud: CloudController;
}): FrameController | null {
  const { section, stage, head, header, cloud } = opts;
  if (!section || !stage) return null;

  const still = window.matchMedia("(prefers-reduced-motion: reduce)");
  const root = document.documentElement;
  const bgFrom = themeConfig.ground.darkRgb;
  const bgTo = themeConfig.ground.lightRgb;

  const widgets: WidgetState[] = [
    ...section.querySelectorAll<HTMLElement>(".ow"),
  ].map((el, i) => ({
    el,
    at: Number(el.dataset.at) || 0,
    outAt: 0,
    drift: Number(el.dataset.drift) || 0,
    sway: SWAY_Y[i % SWAY_Y.length],
    landed: false,
    glassy: false,
    css: "",
    cx: 0,
    cy: 0,
    sx: { x: 0, v: 0 },
    sy: { x: 0, v: 0 },
    k: 0,
    c: 0,
  }));

  [...widgets]
    .sort((a, b) => b.at - a.at)
    .forEach((w, i, all) => {
      w.outAt = (i * (1 - OUT_LEN)) / Math.max(all.length - 1, 1);
    });

  const depths = widgets.map((w) => w.drift);
  const dMin = Math.min(...depths);
  const dMax = Math.max(...depths);
  for (const w of widgets) {
    w.k =
      LAG[0] +
      (LAG[1] - LAG[0]) * ((w.drift - dMin) / Math.max(dMax - dMin, 1));
    w.c = 2 * Math.sqrt(w.k) * 0.95;
  }

  const bars = section.querySelector<HTMLElement>(".minibars");
  const composer = section.querySelector<HTMLElement>(".composer__text");
  const typed = composer?.querySelector<HTMLElement>("[data-typed]") ?? null;
  const placeholder = typed?.textContent ?? "";
  let typing = 0;

  let top = 0;
  let raf = 0;
  let last = 0;
  const p = { x: 0, v: 0, t: 0 };
  let mx = 0;
  let my = 0;
  const dx = { x: 0, v: 0 };
  const dy = { x: 0, v: 0 };
  let ox = 0;
  let oy = 0;

  const END = PIN_VH + HOLD + OUT_VH;
  const target = () => {
    p.t = clamp((window.scrollY - top) / Math.max(1, window.innerHeight), 0, END);
  };

  function measure() {
    top = section!.getBoundingClientRect().top + window.scrollY;
    for (const w of widgets) {
      w.cx = w.el.offsetLeft + w.el.offsetWidth / 2 - window.innerWidth / 2;
      w.cy = w.el.offsetTop + w.el.offsetHeight / 2 - window.innerHeight / 2;
      w.css = "";
    }
    target();
  }

  function step(dt: number): boolean {
    if (still.matches) {
      p.x = p.t;
      p.v = 0;
      return false;
    }
    const n = Math.ceil(dt / (1 / 240));
    const h = n > 0 ? dt / n : 0;
    for (let i = 0; i < n; i++) {
      p.v += (SPRING.k * (p.t - p.x) - SPRING.c * p.v) * h;
      p.x += p.v * h;
    }
    if (Math.abs(p.t - p.x) < 2e-4 && Math.abs(p.v) < 2e-3) {
      p.x = p.t;
      p.v = 0;
      return false;
    }
    return true;
  }

  let heroOut = false;
  function heroState() {
    const outNow = heroOut ? p.t > HERO_BACK : p.t > HERO_GO;
    if (outNow === heroOut) return;
    heroOut = outNow;
    root.classList.toggle("is-hero-out", outNow);
  }

  let stageCss = "";
  let groundCss = "";
  let headCss = "";

  function typeText() {
    if (!composer || !typed) return;
    const text = composer.dataset.type ?? "";
    window.clearTimeout(typing);
    if (still.matches) {
      typed.textContent = text;
      composer.classList.remove("is-empty");
      return;
    }
    let i = 0;
    const next = () => {
      i += 1;
      typed.textContent = text.slice(0, i);
      composer.classList.remove("is-empty");
      if (i < text.length) typing = window.setTimeout(next, TYPE_MS);
    };
    typing = window.setTimeout(next, TYPE_DELAY);
  }

  function land(el: HTMLElement) {
    if (bars && el.contains(bars)) bars.classList.add("is-grown");
    if (composer && el.contains(composer)) typeText();
  }

  function leave(el: HTMLElement) {
    if (bars && el.contains(bars)) bars.classList.remove("is-grown");
    if (composer && typed && el.contains(composer)) {
      window.clearTimeout(typing);
      typed.textContent = placeholder;
      composer.classList.add("is-empty");
    }
  }

  composer?.classList.add("is-empty");

  function apply() {
    heroState();
    const q = clamp(p.x / PIN_VH, 0, 1);
    const o = clamp((p.x - PIN_VH - HOLD) / OUT_VH, 0, 1);
    const k = inOut(seg(q, SHRINK)) * (1 - inOut(o));
    const s = 1 - (1 - S_END) * k;
    const framed = q > 0 && o < 1;

    stage!.classList.toggle("is-framed", framed);
    const fxVal = (ox * FRAME_DRIFT * k).toFixed(1);
    const fyVal = (oy * FRAME_DRIFT * k).toFixed(1);
    const sc = framed
      ? `translate(${fxVal}px, ${fyVal}px) scale(${s.toFixed(4)})|${((R_END * k) / s).toFixed(1)}px`
      : "|";

    cloud.stageBox.s = framed ? s : 1;
    cloud.stageBox.tx = framed ? Number(fxVal) : 0;
    cloud.stageBox.ty = framed ? Number(fyVal) : 0;

    if (sc !== stageCss) {
      stageCss = sc;
      const [tr, radius] = sc.split("|");
      stage!.style.transform = tr;
      stage!.style.borderRadius = radius;
    }
    cloud.framed = framed;

    const g = seg(q, GROUND) * (1 - seg(o, [0.3, 0.9]));
    const gc =
      g > 0
        ? `rgb(${bgTo
            .map((c, i) => Math.round(bgFrom[i] + (c - bgFrom[i]) * g))
            .join(", ")})`
        : "";
    if (gc !== groundCss) {
      groundCss = gc;
      root.style.backgroundColor = gc;
    }

    header?.classList.toggle("is-light", g > 0.5);

    if (head) {
      const e = out(seg(q, HEAD_RANGE)) * (1 - smooth(seg(o, [0, 0.4])));
      const hc =
        e > 0
          ? `${e.toFixed(3)}|translateY(${((1 - e) * 24).toFixed(1)}px) scale(${HEAD_SCALE.toFixed(4)})`
          : `0|scale(${HEAD_SCALE.toFixed(4)})`;
      if (hc !== headCss) {
        headCss = hc;
        const [opStr, trStr] = hc.split("|");
        head.style.opacity = opStr;
        head.style.transform = trStr;
        head.style.filter =
          e > 0 && e < 1 ? `blur(${((1 - e) * 10).toFixed(1)}px)` : "";
      }
    }

    for (const w of widgets) {
      const t = seg(q, [w.at, w.at + LEN]);
      const tOut = seg(o, [w.outAt, w.outAt + OUT_LEN]);
      const e = still.matches ? (t > 0 ? 1 : 0) : expo(t);
      const eOut = still.matches ? (tOut > 0 ? 1 : 0) : Math.pow(tOut, 2.2);
      const k2 = 1 + (K0 - 1) * (1 - e + eOut);
      const here = e * (1 - tOut);
      const wx = w.cx * (k2 - 1) + w.sx.x * w.drift * here;
      const wy = w.cy * (k2 - 1) + w.sy.x * w.drift * w.sway * here;
      const op =
        (still.matches ? t : smooth(clamp(t / 0.45, 0, 1))) *
        (1 - (still.matches ? tOut : smooth(clamp((tOut - 0.3) / 0.7, 0, 1))));
      const flying = (t > 0 && t < 1) || (tOut > 0 && tOut < 1);
      const blur =
        flying && !still.matches
          ? BLUR * Math.pow((k2 - 1) / (K0 - 1), BLUR_EASE)
          : 0;
      const glass = still.matches
        ? 1
        : clamp((GLASS_K - k2) / (GLASS_K - 1), 0, 1);
      const glassy = glass > 0;
      if (glassy !== w.glassy) {
        w.glassy = glassy;
        w.el.classList.toggle("has-glass", glassy);
      }

      const css = `${op.toFixed(3)}|translate(${wx.toFixed(1)}px, ${wy.toFixed(1)}px) scale(${k2.toFixed(4)})|${blur > 0.05 ? `blur(${blur.toFixed(1)}px)` : ""}|${glass.toFixed(3)}`;
      if (css !== w.css) {
        w.css = css;
        const [opStr, trStr, fStr, glStr] = css.split("|");
        w.el.style.opacity = opStr;
        w.el.style.transform = trStr;
        w.el.style.filter = fStr;
        w.el.style.setProperty("--glass", glStr);
        w.el.style.setProperty("--solid", (1 - Number(glStr)).toFixed(3));
      }

      if (t === 1 && !w.landed) {
        w.landed = true;
        land(w.el);
      } else if (t < 1 && w.landed) {
        w.landed = false;
        leave(w.el);
      }
    }
  }

  function tick(now: number) {
    const dt = last ? Math.min(Math.max((now - last) / 1e3, 0), 0.25) : 1 / 60;
    last = now;
    target();
    const moving = step(dt);
    let drifting = false;
    const n = Math.ceil(dt / (1 / 240));
    const h = n > 0 ? dt / n : 0;

    const follow = (
      s: { x: number; v: number },
      tVal: number,
      k: number,
      c: number
    ) => {
      for (let i = 0; i < n; i++) {
        s.v += (k * (tVal - s.x) - c * s.v) * h;
        s.x += s.v * h;
      }
      if (Math.abs(tVal - s.x) < 1e-3 && Math.abs(s.v) < 0.01) {
        s.x = tVal;
        s.v = 0;
      } else {
        drifting = true;
      }
    };

    follow(dx, mx, DRIFT.k, DRIFT.c);
    follow(dy, my, DRIFT.k, DRIFT.c);
    for (const w of widgets) {
      follow(w.sx, mx, w.k, w.c);
      follow(w.sy, my, w.k, w.c);
    }
    ox = dx.x;
    oy = dy.x;
    apply();
    raf = moving || drifting ? window.requestAnimationFrame(tick) : 0;
    if (!raf) last = 0;
  }

  const kick = () => {
    if (!raf && !document.hidden) raf = window.requestAnimationFrame(tick);
  };

  const onResize = () => {
    measure();
    kick();
  };

  const onPointerMove = (e: PointerEvent) => {
    if (p.x <= 0 || still.matches || e.pointerType === "touch") return;
    mx = (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
    my = (e.clientY / Math.max(1, window.innerHeight)) * 2 - 1;
    kick();
  };

  window.addEventListener("scroll", kick, { passive: true });
  window.addEventListener("resize", onResize, { passive: true });
  window.addEventListener("pointermove", onPointerMove, { passive: true });

  const ro = new ResizeObserver(measure);
  ro.observe(document.body);
  measure();
  p.x = p.t;
  apply();

  return {
    get p() {
      return p.x;
    },
    destroy() {
      if (raf) window.cancelAnimationFrame(raf);
      window.clearTimeout(typing);
      ro.disconnect();
      window.removeEventListener("scroll", kick);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("pointermove", onPointerMove);
      root.style.backgroundColor = "";
      root.classList.remove("is-hero-out");
      header?.classList.remove("is-light");
      stage.classList.remove("is-framed");
      stage.style.transform = "";
      stage.style.borderRadius = "";
    },
  };
}
