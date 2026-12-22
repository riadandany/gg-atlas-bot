import { siteConfig } from "@/config/siteConfig";
import type { CloudPose } from "./cloud";

const LEFT: CloudPose = {
  x: -0.66,
  y: 0.64,
  scale: 3.3,
  yaw: 0.48,
  pitch: 0.03,
  roll: -0.28,
};
const RIGHT: CloudPose = {
  ...LEFT,
  x: -LEFT.x,
  yaw: -LEFT.yaw,
  roll: -LEFT.roll,
};
const KEYS = Object.keys(LEFT) as (keyof CloudPose)[];
const CENTER_DROP = 0.08;
const DESKTOP_HERO_DROP = 0.30;
const OS_IN: readonly [number, number] = [0.12, 0.8];
const OS_OUT: readonly [number, number] = [2.2, 3.2];
const TO_LEFT: readonly [number, number] = [-1, -0.2];
const WINDOW: readonly [number, number] = [-0.6, 0.1];
const CONDENSE = 0.42;

/* RTL: editorial columns mirror (Memory on the left, Agents on the right), so the
   bust must sit on the opposite side of the copy it accompanies. */
const MIRROR = siteConfig.locale.dir === "rtl" ? -1 : 1;
const MIRRORED_KEYS: ReadonlySet<keyof CloudPose> = new Set(["x", "yaw", "roll"]);

const clamp = (v: number, a: number, b: number): number =>
  Math.max(a, Math.min(b, v));

const smooth = (a: number, b: number, v: number): number => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

export interface ScrollPoseSample {
  pose: CloudPose;
  scatter: number;
  hero: number;
  dim: number;
}

export interface ScrollChoreography {
  at: (y: number, heroY: number) => ScrollPoseSample;
  destroy: () => void;
}

export function initScroll(targets: {
  os: HTMLElement;
  memory: HTMLElement;
  agents: HTMLElement;
}): ScrollChoreography {
  let osTop = 0;
  let memoryTop = 0;
  let agentsTop = 0;
  let vh = 1;

  const topOf = (el: HTMLElement) => el.getBoundingClientRect().top + window.scrollY;

  function measure() {
    vh = window.innerHeight || 1;
    osTop = topOf(targets.os);
    memoryTop = topOf(targets.memory);
    agentsTop = topOf(targets.agents);
  }

  const ro = new ResizeObserver(measure);
  ro.observe(document.body);
  window.addEventListener("resize", measure, { passive: true });
  measure();

  return {
    at(y: number, heroY: number): ScrollPoseSample {
      const around = (t: number, [a, b]: readonly [number, number]) =>
        smooth(t + a * vh, t + b * vh, y);
      const inOS = around(osTop, OS_IN);
      const outOS = around(osTop, OS_OUT);
      const toLeft = around(memoryTop, TO_LEFT);
      const u = clamp(
        (y - (agentsTop + WINDOW[0] * vh)) / ((WINDOW[1] - WINDOW[0]) * vh),
        0,
        1
      );
      const side = smooth(0.3, 0.7, u);
      const scatter = smooth(0, 0.4, u) * (1 - smooth(0.6, 1, u));
      const centre: CloudPose = {
        // On desktop the hero copy occupies the left column; offset the initial bust
        // to the right, then let the existing chapter choreography move it across.
        x: window.matchMedia("(min-width: 1100px)").matches ? 0.3 * MIRROR : 0,
        y: heroY - (CENTER_DROP + (window.matchMedia("(min-width: 1100px)").matches ? DESKTOP_HERO_DROP : 0)) * inOS * (1 - outOS),
        scale: 1,
        yaw: 0,
        pitch: 0,
        roll: 0,
      };
      const pose: CloudPose = {
        x: 0,
        y: 0,
        scale: 1,
        yaw: 0,
        pitch: 0,
        roll: 0,
      };
      for (const k of KEYS) {
        const screen = LEFT[k] + (RIGHT[k] - LEFT[k]) * side;
        const v = centre[k] + (screen - centre[k]) * toLeft;
        pose[k] = MIRRORED_KEYS.has(k) ? v * MIRROR : v;
      }
      pose.scale *= 1 - CONDENSE * scatter;
      return { pose, scatter, hero: 1 - inOS, dim: toLeft };
    },
    destroy() {
      ro.disconnect();
      window.removeEventListener("resize", measure);
    },
  };
}
