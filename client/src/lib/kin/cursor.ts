import * as THREE from "three";
import type { CloudController, CloudPose } from "./cloud";
import { createLiquid, type LiquidSimulation } from "./liquid";
import type { ScrollChoreography } from "./scroll";

interface Spring {
  x: number;
  v: number;
  t: number;
}

interface SpringParams {
  k: number;
  c: number;
}

const POSE: SpringParams = { k: 30, c: 11 };
const DUST: SpringParams = { k: 26, c: 10 };
const FLOAT: SpringParams = { k: 10, c: 6 };
const FLOAT_X = 0.035;
const FLOAT_Y = 0.05;
const FLOAT_YAW = 0.07;
const FLOAT_PITCH = 0.04;
const D = 0.41;
const YAW_MAX = 0.6;
const PITCH_UP = -0.35;
const PITCH_DOWN = 0.3;
const LEAN = 0.18;
const TURN: SpringParams = { k: 110, c: 15 };
const SWAY: SpringParams = { k: 45, c: 9 };
const GLOW: SpringParams = { k: 18, c: 8 };
const GLOW_REACH = 0.1;
const MOUSE_EASE = 0.22;
const PRESENCE_IN = 0.1;
const PRESENCE_OUT = 0.035;
const WAKE_PX = 40;
const SETTLE_FRAMES = 270;
const IDLE_MS = 1500;
const DT_MAX = 0.25;
const STEP = 1 / 240;

const spring = (): Spring => ({ x: 0, v: 0, t: 0 });
const clamp = (v: number, a: number, b: number): number =>
  Math.max(a, Math.min(b, v));
const ease = (k: number, f: number): number => 1 - Math.pow(1 - k, f);

function settle(s: Spring, { k, c }: SpringParams, dt: number, eps: number): boolean {
  const n = Math.ceil(dt / STEP);
  const h = n > 0 ? dt / n : 0;
  for (let i = 0; i < n; i++) {
    s.v += (k * (s.t - s.x) - c * s.v) * h;
    s.x += s.v * h;
  }
  if (Math.abs(s.t - s.x) < eps && Math.abs(s.v) < eps * 10) {
    s.x = s.t;
    s.v = 0;
    return false;
  }
  return true;
}

export interface CursorController {
  readonly liquid: LiquidSimulation | null | undefined;
  state: () => Record<string, unknown>;
  destroy: () => void;
}

export function initCursor(
  cloud: CloudController,
  scroll: ScrollChoreography
): CursorController | null {
  const { camera, rig, points, head, box, render, uniforms } = cloud;
  if (cloud.fallback || !camera || !rig || !points || !box || !uniforms) {
    return null;
  }

  const fine = window.matchMedia("(hover: hover) and (pointer: fine)");
  const still = window.matchMedia("(prefers-reduced-motion: reduce)");
  const live = () => fine.matches && !still.matches;

  const yaw = spring();
  const pitch = spring();
  const roll = spring();
  let on = false;
  let px = 0;
  let py = 0;
  let raf = 0;
  let last = 0;
  let time = 0;
  let clock = 0;

  const pose: Record<keyof CloudPose, Spring> = {
    x: spring(),
    y: spring(),
    scale: spring(),
    yaw: spring(),
    pitch: spring(),
    roll: spring(),
  };
  const dust = spring();
  const heroW = spring();
  const dim = spring();
  const fx = spring();
  const fy = spring();

  function want() {
    const w = scroll.at(window.scrollY, cloud.heroY);
    for (const k of Object.keys(pose) as (keyof CloudPose)[]) {
      pose[k].t = w.pose[k];
    }
    dust.t = still.matches ? 0 : w.scatter;
    heroW.t = w.hero;
    dim.t = w.dim;
  }

  function snap() {
    want();
    for (const s of [...Object.values(pose), dust, heroW, dim]) {
      s.x = s.t;
      s.v = 0;
    }
  }

  const gx = spring();
  const gy = spring();
  gx.x = gx.t = head.x;
  gy.x = gy.t = head.y;

  let liquid: LiquidSimulation | null | undefined;
  let mx = 0;
  let my = 0;
  let fresh = true;
  let presence = 0;
  let presenceT = 0;
  let settled = SETTLE_FRAMES;
  let moved = 0;

  const local = new THREE.Vector2();
  const wake = new THREE.Vector2();
  const rect = { left: 0, top: 0, width: 1, height: 1 };

  const placeStageBounds = () => {
    const { s, tx, ty } = cloud.stageBox;
    const W = window.innerWidth;
    const H = window.innerHeight;
    rect.width = Math.max(1, W * s);
    rect.height = Math.max(1, H * s);
    rect.left = (W - rect.width) / 2 + tx;
    rect.top = (H - rect.height) / 2 + ty;
  };
  placeStageBounds();

  const ray = new THREE.Ray();
  const inv = new THREE.Matrix4();
  const hit = new THREE.Vector3();

  function cast(x: number, y: number): THREE.Ray {
    camera!.updateMatrixWorld();
    ray.origin.setFromMatrixPosition(camera!.matrixWorld);
    ray.direction
      .set(
        ((x - rect.left) / rect.width) * 2 - 1,
        -((y - rect.top) / rect.height) * 2 + 1,
        0.5
      )
      .unproject(camera!)
      .sub(ray.origin)
      .normalize();
    return ray;
  }

  const eye = new THREE.Vector3();
  const front = new THREE.Plane(new THREE.Vector3(0, 0, 1), -D);

  function target() {
    const w = heroW.x;
    let hy = yaw.t / (w || 1);
    let hp = pitch.t / (w || 1);
    eye.copy(head).add(points!.position).add(rig!.position);
    if (cast(px, py).intersectPlane(front, hit)) {
      hy = clamp(Math.atan2(hit.x - eye.x, D), -YAW_MAX, YAW_MAX);
      hp = clamp(Math.atan2(eye.y - hit.y, D), PITCH_UP, PITCH_DOWN);
    }
    yaw.t = w * hy;
    pitch.t = w * hp;
    roll.t = -yaw.t * LEAN;
    fx.t = clamp((px / Math.max(1, window.innerWidth)) * 2 - 1, -1, 1);
    fy.t = clamp(1 - (py / Math.max(1, window.innerHeight)) * 2, -1, 1);
  }

  function aim() {
    target();
    kick();
  }

  const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  const locate = (x: number, y: number) =>
    cast(x, y)
      .applyMatrix4(inv.copy(points!.matrixWorld).invert())
      .intersectPlane(plane, hit);

  function stir(dt: number): boolean {
    if (!liquid) return false;
    const f = clamp(dt * 60, 0.25, 3);
    if (presenceT && performance.now() - moved > IDLE_MS) presenceT = 0;
    mx += (px - mx) * ease(MOUSE_EASE, f);
    my += (py - my) * ease(MOUSE_EASE, f);
    presence +=
      (presenceT - presence) *
      ease(presenceT > presence ? PRESENCE_IN : PRESENCE_OUT, f);
    if (presence < 1e-3 && !presenceT) presence = 0;
    settled = presence > 0 ? 0 : settled + f;
    if (settled >= SETTLE_FRAMES) return false;

    const p = locate(mx, my);
    if (p) {
      const u = cloud.localPerPx || 1;
      const vx = fresh ? 0 : clamp((p.x - local.x) / u / f, -60, 60);
      const vy = fresh ? 0 : clamp((p.y - local.y) / u / f, -60, 60);
      wake.x += (vx - wake.x) * 0.5;
      wake.y += (vy - wake.y) * 0.5;
      local.set(p.x, p.y);
      fresh = false;
    }
    time += (f / 60) * (1 + presence * 1.6);
    liquid.step(
      f,
      local.x,
      local.y,
      clamp(wake.x / WAKE_PX, -1, 1),
      clamp(wake.y / WAKE_PX, -1, 1),
      presence,
      time
    );
    return true;
  }

  function advance(dt: number): boolean {
    clock += dt;
    placeStageBounds();
    want();
    let posing = false;
    if (still.matches) {
      snap();
    } else {
      for (const k of Object.keys(pose) as (keyof CloudPose)[]) {
        posing = settle(pose[k], POSE, dt, 1e-4) || posing;
      }
      const d1 = settle(dust, DUST, dt, 1e-4);
      const d2 = settle(heroW, POSE, dt, 1e-4);
      const d3 = settle(dim, POSE, dt, 1e-4);
      posing = posing || d1 || d2 || d3;
    }

    if (on) target();
    else fx.t = fy.t = 0;

    const t1 = settle(yaw, TURN, dt, 1e-4);
    const t2 = settle(pitch, TURN, dt, 1e-4);
    const t3 = settle(roll, SWAY, dt, 1e-4);
    const turning = t1 || t2 || t3;

    const f1 = settle(fx, FLOAT, dt, 1e-4);
    const f2 = settle(fy, FLOAT, dt, 1e-4);
    const floating = f1 || f2;

    const f = 1 - heroW.x;
    cloud.place(
      {
        x: pose.x.x + fx.x * FLOAT_X * f,
        y: pose.y.x + fy.x * FLOAT_Y * f,
        scale: pose.scale.x,
        yaw: pose.yaw.x + fx.x * FLOAT_YAW * f,
        pitch: pose.pitch.x - fy.x * FLOAT_PITCH * f,
        roll: pose.roll.x,
      },
      [pitch.x, yaw.x, roll.x],
      f
    );

    uniforms!.uScatter.value = dust.x;
    uniforms!.uDim.value = dim.x;
    uniforms!.uTime.value = clock;

    const p = on ? locate(px, py) : null;
    gx.t = p
      ? clamp(p.x, box!.min.x - GLOW_REACH, box!.max.x + GLOW_REACH)
      : head.x;
    gy.t = p
      ? clamp(p.y, box!.min.y - GLOW_REACH, box!.max.y + GLOW_REACH)
      : head.y;
    const g1 = settle(gx, GLOW, dt, 1e-5);
    const g2 = settle(gy, GLOW, dt, 1e-5);
    const gliding = g1 || g2;
    uniforms!.uCenter.value.set(gx.x, gy.x);

    const flowing = liquid ? stir(dt) : false;
    render();
    return Boolean(
      posing || floating || dust.x > 1e-3 || turning || gliding || flowing
    );
  }

  function tick(now: number) {
    const dt = last ? Math.min(Math.max((now - last) / 1e3, 0), DT_MAX) : 1 / 60;
    last = now;
    raf = advance(dt) ? window.requestAnimationFrame(tick) : 0;
    if (!raf) last = 0;
  }

  const kick = () => {
    if (!raf && !document.hidden) raf = window.requestAnimationFrame(tick);
  };

  const halt = () => {
    if (raf) window.cancelAnimationFrame(raf);
    raf = 0;
    last = 0;
  };

  function leave() {
    on = false;
    presenceT = 0;
    yaw.t = pitch.t = roll.t = 0;
    kick();
  }

  function rest() {
    halt();
    on = false;
    presence = presenceT = 0;
    settled = SETTLE_FRAMES;
    fresh = true;
    for (const s of [yaw, pitch, roll, fx, fy]) s.x = s.v = s.t = 0;
    gx.x = gx.t = head.x;
    gy.x = gy.t = head.y;
    gx.v = gy.v = 0;
    uniforms!.uCenter.value.set(head.x, head.y);
    liquid?.reset();
    snap();
    advance(0);
  }

  const onPointerMove = (e: PointerEvent) => {
    if (!live() || e.pointerType === "touch") return;
    px = e.clientX;
    py = e.clientY;
    moved = performance.now();
    if (liquid === undefined) liquid = createLiquid(cloud);
    if (presence === 0) {
      mx = px;
      my = py;
      fresh = true;
    }
    on = true;
    presenceT = 1;
    aim();
  };

  const onResizeAim = () => {
    if (on) aim();
    kick();
  };

  const onPointerLeave = () => {
    if (on) leave();
  };

  const onPointerOut = (e: PointerEvent) => {
    if (on && !e.relatedTarget) leave();
  };

  const onVisibilityChange = () => {
    if (document.hidden) halt();
    else kick();
  };

  const onMediaChange = () => {
    if (!live()) rest();
  };

  window.addEventListener("pointermove", onPointerMove, { passive: true });
  window.addEventListener("resize", onResizeAim, { passive: true });
  window.addEventListener("scroll", kick, { passive: true });
  document.documentElement.addEventListener("pointerleave", onPointerLeave);
  document.addEventListener("pointerout", onPointerOut);
  document.addEventListener("visibilitychange", onVisibilityChange);
  fine.addEventListener("change", onMediaChange);
  still.addEventListener("change", onMediaChange);

  const r5 = (v: number) => Math.round(v * 1e5) / 1e5;
  const probe = new THREE.Vector3();
  const ndc = (y: number): [number, number] => {
    rig.updateMatrixWorld();
    probe.set(0, y, 0).applyMatrix4(points.matrixWorld).project(camera);
    return [r5(probe.x), r5(probe.y)];
  };

  snap();
  advance(0);

  return {
    get liquid() {
      return liquid;
    },
    state: () => ({
      yaw: r5(yaw.x),
      pitch: r5(pitch.x),
      roll: r5(roll.x),
      targetYaw: r5(yaw.t),
      targetPitch: r5(pitch.t),
      targetRoll: r5(roll.t),
      presence: r5(presence),
      cursor: [r5(local.x), r5(local.y)],
      glow: [r5(gx.x), r5(gy.x)],
      wake: Math.round(Math.hypot(wake.x, wake.y) * 100) / 100,
      settle: Math.round(Math.min(settled, SETTLE_FRAMES)),
      unitsPerPx: Math.round(cloud.unitsPerPx * 1e7) / 1e7,
      headNdc: ndc(head.y),
      bottomNdc: ndc(box.min.y),
      topNdc: ndc(box.max.y),
      raf: raf ? 1 : 0,
      pose: Object.fromEntries(
        Object.entries(pose).map(([k, s]) => [k, r5(s.x)])
      ),
      dust: r5(dust.x),
      hero: r5(heroW.x),
      dim: r5(dim.x),
      float: [r5(fx.x), r5(fy.x)],
    }),
    destroy() {
      halt();
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("resize", onResizeAim);
      window.removeEventListener("scroll", kick);
      document.documentElement.removeEventListener("pointerleave", onPointerLeave);
      document.removeEventListener("pointerout", onPointerOut);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      fine.removeEventListener("change", onMediaChange);
      still.removeEventListener("change", onMediaChange);
      liquid?.dispose();
    },
  };
}
