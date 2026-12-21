import * as THREE from "three";
import { GPUComputationRenderer } from "three/examples/jsm/misc/GPUComputationRenderer.js";
import type { CloudController } from "./cloud";

const STRENGTH = 0.5;
const RADIUS_PX = 150;
const SPREAD = 1;
const TURB = 0.6;
const RETURN = 1.2;
const MARGIN = 0.15;
const INK_RADIUS_PX = 110;
const INK_DECAY = 0.97;

const NOISE = /* glsl */ `
float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p){
  vec2 i = floor(p), f = fract(p), u = f * f * f * (f * (f * 6. - 15.) + 10.);
  return mix(mix(hash(i), hash(i + vec2(1., 0.)), u.x), mix(hash(i + vec2(0., 1.)), hash(i + vec2(1., 1.)), u.x), u.y);
}
vec2 curl(vec2 p){
  const float e = .35;
  float a = vnoise(p + vec2(0., e)) - vnoise(p - vec2(0., e));
  float b = vnoise(p + vec2(e, 0.)) - vnoise(p - vec2(e, 0.));
  return vec2(a, -b) / (2. * e);
}`;

const FLOW = /* glsl */ `
uniform vec2 uMouse, uVel, uOrigin;
uniform float uSpan, uUnits, uRadius, uPresence, uDecay, uInkRadius, uInkDecay;
void main(){
  vec2 uv = gl_FragCoord.xy / resolution.xy, texel = 1. / resolution.xy;
  vec2 suv = uv - texture2D(flow, uv).xy * texel * 2.5;
  vec4 c = texture2D(flow, suv) * .52
    + .12 * (texture2D(flow, suv + vec2(texel.x, 0.)) + texture2D(flow, suv - vec2(texel.x, 0.))
           + texture2D(flow, suv + vec2(0., texel.y)) + texture2D(flow, suv - vec2(0., texel.y)));
  vec2 v = c.xy;
  float p = c.z;
  vec2 d = (uOrigin + uv * uSpan - uMouse) / uUnits;
  float f = exp(-dot(d, d) / (uRadius * uRadius)) * uPresence;
  v += uVel * f * .22;
  p = max(p, f * clamp(length(uVel) * 2.5, 0., 1.));
  v *= uDecay;
  p *= uDecay;
  v = sign(v) * max(abs(v) - 1.2 / 127., 0.);
  p = max(p - 1.2 / 255., 0.);
  float ink = max(max(c.w * uInkDecay - .002, 0.), exp(-dot(d, d) / (uInkRadius * uInkRadius)) * uPresence);
  gl_FragColor = vec4(clamp(v, -1., 1.), p, ink);
}`;

const SIM = /* glsl */ `
uniform sampler2D uHome;
uniform vec2 uMouse, uOrigin;
uniform float uSpan, uUnits, uRadius, uPresence, uStrength, uSpread, uTurb, uReturn, uTime, uDt;
${NOISE}
void main(){
  vec2 uv = gl_FragCoord.xy / resolution.xy;
  vec4 hm = texture2D(uHome, uv);
  if (hm.w <= 0.) { gl_FragColor = vec4(0.); return; }
  vec4 st = texture2D(state, uv);
  vec2 off = st.xy, vel = st.zw;
  float sd = hm.z, light = .45 + sd * 1.1;

  vec2 p = hm.xy / uUnits + off;
  vec4 fl = texture2D(flow, clamp((hm.xy + off * uUnits - uOrigin) / uSpan, 0., 1.));
  vec2 toM = p - uMouse / uUnits;
  float r2 = dot(toM, toM);
  float f = exp(-r2 / (uRadius * uRadius)) * uPresence;
  vec2 n = toM * inversesqrt(r2 + 1.);
  float e = clamp(fl.z * 2. + f, 0., 1.);

  vec2 acc = n * f * 1.25 * uStrength * uSpread * light;
  acc += vec2(-n.y, n.x) * f * 1.45 * uStrength * uSpread * (.4 + sd);
  acc += (fl.xy * 42. * uSpread * light - vel) * e * .08;
  vec2 q = p * .0095 + vec2(uTime * .35, -uTime * .2);
  acc += (curl(q) + .5 * curl(q * 2.3 + 7.1)) * e * 1.2 * uSpread * uTurb * light;
  acc -= off * (.006 + .02 * uReturn) * (.65 + sd * .7);

  vel += acc * uDt;
  vel *= pow(mix(.93, .955, e), uDt);
  off += vel * uDt;
  if (dot(off, off) < .0004 && dot(vel, vel) < .0004) { off = vec2(0.); vel = vec2(0.); }
  gl_FragColor = vec4(off, vel);
}`;

export interface LiquidSimulation {
  step: (
    f: number,
    x: number,
    y: number,
    vx: number,
    vy: number,
    presence: number,
    time: number
  ) => void;
  reset: () => void;
  measure: () => { maxOffsetPx: number; moved: number; maxInk: number };
  dispose: () => void;
}

export function createLiquid(cloud: CloudController): LiquidSimulation | null {
  const { renderer, home, box, texSide: side, uniforms } = cloud;
  if (!renderer || !home || !box || !uniforms || !side) return null;

  const gpu = new GPUComputationRenderer(side, side, renderer);
  gpu.setDataType(THREE.HalfFloatType);

  const data = new Float32Array(side * side * 4);
  for (let i = 0, n = home.length / 3; i < n; i++) {
    data.set([home[i * 3], home[i * 3 + 1], Math.random(), 1], i * 4);
  }
  const homeTex = new THREE.DataTexture(
    data,
    side,
    side,
    THREE.RGBAFormat,
    THREE.FloatType
  );
  homeTex.needsUpdate = true;

  const span = Math.max(box.max.x - box.min.x, box.max.y - box.min.y) + 2 * MARGIN;
  const shared = {
    uMouse: { value: new THREE.Vector2() },
    uVel: { value: new THREE.Vector2() },
    uOrigin: {
      value: new THREE.Vector2(
        (box.min.x + box.max.x - span) / 2,
        (box.min.y + box.max.y - span) / 2
      ),
    },
    uSpan: { value: span },
    uUnits: { value: 1 },
    uRadius: { value: RADIUS_PX },
    uPresence: { value: 0 },
    uDecay: { value: 1 },
    uInkRadius: { value: INK_RADIUS_PX },
    uInkDecay: { value: 1 },
    uHome: { value: homeTex },
    uStrength: { value: STRENGTH },
    uSpread: { value: SPREAD },
    uTurb: { value: TURB },
    uReturn: { value: RETURN },
    uTime: { value: 0 },
    uDt: { value: 1 },
  };

  const flow = gpu.addVariable("flow", FLOW, gpu.createTexture());
  const state = gpu.addVariable("state", SIM, gpu.createTexture());
  flow.minFilter = flow.magFilter = THREE.LinearFilter;
  gpu.setVariableDependencies(flow, [flow]);
  gpu.setVariableDependencies(state, [state, flow]);
  Object.assign(flow.material.uniforms, shared);
  Object.assign(state.material.uniforms, shared);

  const error = gpu.init();
  if (error) {
    homeTex.dispose();
    return null;
  }

  const show = () => {
    uniforms.uState.value = gpu.getCurrentRenderTarget(state).texture;
    uniforms.uFlow.value = gpu.getCurrentRenderTarget(flow).texture;
  };
  uniforms.uOrigin.value.copy(shared.uOrigin.value);
  uniforms.uSpan.value = span;
  show();

  const zero = gpu.createTexture();

  return {
    step(f, x, y, vx, vy, presence, time) {
      shared.uMouse.value.set(x, y);
      shared.uVel.value.set(vx, vy);
      shared.uPresence.value = presence;
      shared.uUnits.value = cloud.localPerPx;
      shared.uDecay.value = Math.pow(0.968, f);
      shared.uInkDecay.value = Math.pow(INK_DECAY, f);
      shared.uDt.value = f;
      shared.uTime.value = time;
      gpu.compute();
      show();
    },
    reset() {
      for (const v of [flow, state]) {
        for (const t of v.renderTargets) {
          gpu.renderTexture(zero, t);
        }
      }
      show();
    },
    measure() {
      const read = (v: typeof state) => {
        const buf = new Uint16Array(side * side * 4);
        renderer.readRenderTargetPixels(
          gpu.getCurrentRenderTarget(v),
          0,
          0,
          side,
          side,
          buf
        );
        return buf;
      };
      const half = THREE.DataUtils.fromHalfFloat;
      const st = read(state);
      const fl = read(flow);
      let max = 0;
      let moved = 0;
      let ink = 0;
      for (let i = 0; i < st.length; i += 4) {
        const d = Math.hypot(half(st[i]), half(st[i + 1]));
        if (d > max) max = d;
        if (d > 0.5) moved++;
        ink = Math.max(ink, half(fl[i + 3]));
      }
      return {
        maxOffsetPx: Math.round(max * 10) / 10,
        moved,
        maxInk: Math.round(ink * 1e3) / 1e3,
      };
    },
    dispose() {
      homeTex.dispose();
      zero.dispose();
      gpu.dispose();
    },
  };
}
