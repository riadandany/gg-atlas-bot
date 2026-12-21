import * as THREE from "three";
import { PCDLoader } from "three/examples/jsm/loaders/PCDLoader.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { themeConfig, type PointCloudThemeConfig } from "@/config/themeConfig";
import { parseColorStops, soften, type ColorStopRgb } from "./tone";

export interface CloudPose {
  x: number;
  y: number;
  scale: number;
  yaw: number;
  pitch: number;
  roll: number;
}

export interface CloudUniforms {
  [uniform: string]: THREE.IUniform<unknown>;
  uState: THREE.IUniform<THREE.Texture>;
  uFlow: THREE.IUniform<THREE.Texture>;
  uOrigin: THREE.IUniform<THREE.Vector2>;
  uSpan: THREE.IUniform<number>;
  uUnits: THREE.IUniform<number>;
  uSize: THREE.IUniform<number>;
  uStreak: THREE.IUniform<number>;
  uViewport: THREE.IUniform<THREE.Vector2>;
  uCenter: THREE.IUniform<THREE.Vector2>;
  uRadius: THREE.IUniform<number>;
  uGrain: THREE.IUniform<number>;
  uScatter: THREE.IUniform<number>;
  uDim: THREE.IUniform<number>;
  uHead: THREE.IUniform<THREE.Vector2>;
  uHeadR: THREE.IUniform<number>;
  uTime: THREE.IUniform<number>;
}

export interface CloudController {
  fallback: boolean;
  renderer: THREE.WebGLRenderer | null;
  scene: THREE.Scene | null;
  camera: THREE.PerspectiveCamera | null;
  rig: THREE.Group | null;
  points: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial> | null;
  uniforms: CloudUniforms | null;
  bloom: UnrealBloomPass | null;
  ready: Promise<CloudController>;
  home: Float32Array | null;
  pointCount: number;
  box: THREE.Box3 | null;
  texSide: number;
  head: THREE.Vector3;
  unitsPerPx: number;
  localPerPx: number;
  heroY: number;
  pose: CloudPose | null;
  headNdc: THREE.Vector2;
  headPx: { w: number; h: number };
  onPlace: (() => void) | null;
  stageBox: { s: number; tx: number; ty: number };
  framed: boolean;
  state?: () => Record<string, unknown>;
  liquid?: unknown;
  render: () => void;
  place: (pose: CloudPose, gaze?: [number, number, number], anchor?: number) => void;
  dispose: () => void;
}

interface InternalBloomPass extends UnrealBloomPass {
  _getSeparableBlurMaterial?: (kernelRadius: number) => THREE.ShaderMaterial;
  highPassUniforms: Record<string, THREE.IUniform<unknown>>;
  materialHighPassFilter: THREE.ShaderMaterial;
  compositeMaterial: THREE.ShaderMaterial;
  separableBlurMaterials: THREE.ShaderMaterial[];
}

export function isWebGLAvailable(): boolean {
  try {
    const canvas = document.createElement("canvas");
    const gl =
      canvas.getContext("webgl2", { failIfMajorPerformanceCaveat: false }) ||
      canvas.getContext("webgl", { failIfMajorPerformanceCaveat: false });
    return Boolean(gl);
  } catch {
    return false;
  }
}

function headLine(
  pos: ArrayLike<number>,
  box: THREE.Box3,
  headShare: number
): number {
  const ROWS = 48;
  const span = headShare * (box.max.y - box.min.y);
  const y0 = box.max.y - span;
  const lo = new Float32Array(ROWS).fill(Infinity);
  const hi = new Float32Array(ROWS).fill(-Infinity);
  for (let i = 0; i < pos.length; i += 3) {
    if (pos[i + 1] < y0) continue;
    const r = Math.min(ROWS - 1, Math.floor(((pos[i + 1] - y0) / span) * ROWS));
    lo[r] = Math.min(lo[r], pos[i]);
    hi[r] = Math.max(hi[r], pos[i]);
  }
  const mids: number[] = [];
  for (let r = 0; r < ROWS; r++) {
    if (lo[r] <= hi[r]) mids.push((lo[r] + hi[r]) / 2);
  }
  mids.sort((a, b) => a - b);
  return mids[mids.length >> 1] ?? 0;
}

async function loadPCD(
  url: string,
  cfg: PointCloudThemeConfig
): Promise<Float32Array> {
  const { geometry } = await new PCDLoader().loadAsync(url);
  geometry.rotateX(Math.PI);
  geometry.rotateY(cfg.faceYaw);
  geometry.rotateX(cfg.facePitch);
  geometry.computeBoundingBox();
  const box = geometry.boundingBox;
  if (!box) {
    throw new Error("PCD geometry missing bounding box");
  }
  const centre = box.getCenter(new THREE.Vector3());
  const posAttr = geometry.getAttribute("position");
  centre.x = headLine(posAttr.array, box, cfg.headShare);
  geometry.translate(-centre.x, -centre.y, -centre.z);
  const result = new Float32Array(posAttr.array as ArrayLike<number>);
  geometry.dispose();
  return result;
}

const f4 = (v: number): string => v.toFixed(4);

function ramp(name: string, stops: readonly ColorStopRgb[]): string {
  const vec = (rgb: readonly [number, number, number]) =>
    `vec3(${rgb.map(f4).join(", ")})`;
  const steps = stops
    .slice(1)
    .map(
      ([pos, rgb], i) =>
        `  c = mix(c, ${vec(rgb)}, clamp((t - ${f4(stops[i][0] / 100)}) / ${f4((pos - stops[i][0]) / 100)}, 0., 1.));`
    )
    .join("\n");
  return `vec3 ${name}(float t){\n  vec3 c = ${vec(stops[0][1])};\n${steps}\n  return c;\n}`;
}

function createGrainsMaterial(
  uniforms: CloudUniforms,
  cfg: PointCloudThemeConfig
): THREE.ShaderMaterial {
  const touched = parseColorStops(cfg.goldenStops);
  const stops = soften(touched, cfg.saturation);

  return new THREE.ShaderMaterial({
    uniforms,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
attribute vec3 aHome;
attribute vec2 aRef;
uniform sampler2D uState, uFlow;
uniform vec2 uViewport, uOrigin, uCenter;
uniform float uUnits, uSize, uStreak, uSpan, uRadius, uScatter, uTime;
varying float vTail, vFade, vInk, vDrop;
varying vec2 vNdc;
varying vec3 vGrad, vTouched;
${ramp("ramp", stops)}
${ramp("touched", touched)}
void main(){
  vec4 st = texture2D(uState, aRef);
  vec3 r = fract(sin(vec3(dot(aRef, vec2(12.9898, 78.233)), dot(aRef, vec2(39.3468, 11.135)), dot(aRef, vec2(73.156, 52.235)))) * vec3(43758.5453, 24634.6345, 9631.7453));
  float k = uScatter * uScatter;
  vec3 fling = normalize(r - .5 + 1e-3) * (.35 + .65 * r.x) * ${cfg.scatter.toFixed(3)};
  vec3 drift = vec3(sin(uTime * .7 + r.y * 6.2832), cos(uTime * .6 + r.z * 6.2832), 0.) * ${cfg.drift.toFixed(3)};
  vDrop = step(1. - uScatter * ${cfg.dustRatio.toFixed(2)}, r.z);
  vec3 p = aHome + vec3(st.xy * uUnits, 0.) + (fling + drift) * k;
  mat4 mvp = projectionMatrix * modelViewMatrix;
  vec4 c = mvp * vec4(p, 1.);
  vec4 c2 = c + mvp * vec4(st.zw * uUnits, 0., 0.);
  vec2 v = (c2.xy / c2.w - c.xy / c.w) * .5 * uViewport;
  float sp = length(v);
  vec2 dir = sp > 1e-3 ? v / sp : vec2(1., 0.);
  float len = min(sp * 1.25, 18.) * uStreak;
  float h = uSize * (1. + uScatter * ${cfg.dustSize.toFixed(2)}) / (2. * c.w) * .5 * uViewport.y;
  vFade = smoothstep(0., 1.5, len);
  vec2 axis = normalize(mix(vec2(1., 0.), dir * sign(dir.x + 1e-6), vFade));
  vec2 lc = position.xy * vec2(h + len * .5, h);
  vec2 off = axis * lc.x + vec2(-axis.y, axis.x) * lc.y - dir * len * .5;
  vTail = (dot(off, -dir) - h) / max(len, 1e-3);
  c.xy += off / (.5 * uViewport) * c.w;
  gl_Position = c;
  vNdc = c.xy / c.w;

  float t = distance(aHome.xy, uCenter) / uRadius;
  vGrad = ramp(t);
  vTouched = touched(t);
  vInk = clamp(texture2D(uFlow, clamp((p.xy - uOrigin) / uSpan, 0., 1.)).w, 0., 1.);
}`,
    fragmentShader: /* glsl */ `
uniform float uGrain, uDim, uHeadR;
uniform vec2 uHead, uViewport;
varying float vTail, vFade, vInk, vDrop;
varying vec2 vNdc;
varying vec3 vGrad, vTouched;
float hash(vec2 p, vec2 k, float m){ return fract(sin(dot(p, k)) * m); }
vec3 overlay(vec3 b, vec3 s){ return mix(2. * b * s, 1. - 2. * (1. - b) * (1. - s), step(.5, b)); }
vec3 linear(vec3 c){ return mix(c / 12.92, pow((c + .055) / 1.055, vec3(2.4)), step(.04045, c)); }
void main(){
  if (vDrop > .5 || clamp(vTail, 0., 1.) * .55 * vFade > hash(gl_FragCoord.xy, vec2(12.9898, 78.233), 43758.5453)) discard;
  vec3 col = mix(vGrad, vTouched, vInk * ${cfg.touchStrength.toFixed(2)});
  col = mix(col, overlay(col, vec3(hash(gl_FragCoord.xy, vec2(39.3468, 11.135), 24634.6345))), uGrain);
  float r = length((vNdc - uHead) * vec2(uViewport.x / uViewport.y, 1.)) / uHeadR;
  float edge = smoothstep(.3, 1.3, r);
  float dir = -clamp(uHead.x / .3, -1., 1.);
  float side = smoothstep(-.2, 1., dir * (vNdc.x - uHead.x));
  col *= (1. - uDim * ${cfg.veilFace.toFixed(2)}) * (1. - uDim * ${cfg.veilEdge.toFixed(2)} * edge) * (1. - uDim * ${cfg.veilSide.toFixed(2)} * side);
  gl_FragColor = vec4(linear(col), 1.);
  #include <colorspace_fragment>
}`,
  });
}

function createFallbackCloud(host: HTMLElement): CloudController {
  host.dataset.webglFallback = "true";
  const ctrl: CloudController = {
    fallback: true,
    renderer: null,
    scene: null,
    camera: null,
    rig: null,
    points: null,
    uniforms: null,
    bloom: null,
    ready: null as unknown as Promise<CloudController>,
    home: null,
    pointCount: 0,
    box: null,
    texSide: 0,
    head: new THREE.Vector3(0, themeConfig.cloud.headY, 0),
    unitsPerPx: 0,
    localPerPx: 0,
    heroY: 0,
    pose: null,
    headNdc: new THREE.Vector2(),
    headPx: { w: 0, h: 0 },
    onPlace: null,
    stageBox: { s: 1, tx: 0, ty: 0 },
    framed: false,
    render: () => {},
    place: () => {},
    dispose: () => {
      delete host.dataset.webglFallback;
    },
  };
  ctrl.ready = Promise.resolve(ctrl);
  return ctrl;
}

export function initCloud(
  host: HTMLElement,
  cfg: PointCloudThemeConfig = themeConfig.cloud,
  onFallback?: () => void
): CloudController {
  if (!isWebGLAvailable()) {
    onFallback?.();
    return createFallbackCloud(host);
  }

  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: false, alpha: true });
  } catch {
    onFallback?.();
    return createFallbackCloud(host);
  }

  delete host.dataset.webglFallback;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setClearColor(0, 0);
  host.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(cfg.fov, 1, 0.01, 40);
  const rig = new THREE.Group();
  rig.rotation.order = "YXZ";
  scene.add(rig);

  const none = new THREE.DataTexture(
    new Float32Array(4),
    1,
    1,
    THREE.RGBAFormat,
    THREE.FloatType
  );
  none.needsUpdate = true;

  const uniforms: CloudUniforms = {
    uState: { value: none },
    uFlow: { value: none },
    uOrigin: { value: new THREE.Vector2() },
    uSpan: { value: 1 },
    uUnits: { value: 1 },
    uSize: { value: cfg.pointSize },
    uStreak: { value: cfg.streak },
    uViewport: { value: new THREE.Vector2(1, 1) },
    uCenter: { value: new THREE.Vector2(0, cfg.headY) },
    uRadius: { value: cfg.radius },
    uGrain: { value: cfg.grain },
    uScatter: { value: 0 },
    uDim: { value: 0 },
    uHead: { value: new THREE.Vector2() },
    uHeadR: { value: 1 },
    uTime: { value: 0 },
  };

  let disposed = false;
  const composerTarget = new THREE.WebGLRenderTarget(1, 1, {
    type: THREE.HalfFloatType,
  });
  const composer = new EffectComposer(renderer, composerTarget);
  const bloom = new UnrealBloomPass(
    new THREE.Vector2(1, 1),
    cfg.glowStrength,
    cfg.glowRadius,
    cfg.glowThreshold
  ) as InternalBloomPass;

  const composite = bloom.compositeMaterial;
  composite.fragmentShader = composite.fragmentShader
    .replace("vec3 bloom = 3.0 * bloomStrength * (", "vec3 bloom = 3.0 * (")
    .replace(
      "float bloomAlpha",
      `float lum = max( dot( bloom, vec3( .2126, .7152, .0722 ) ), 1e-5 );
       bloom = bloomStrength * bloom * ( pow( lum, ${cfg.glowGamma.toFixed(2)} ) / lum );
       float bloomAlpha`
    );
  composite.needsUpdate = true;

  const bloomDown = () => renderer.getPixelRatio();
  if (typeof bloom._getSeparableBlurMaterial === "function") {
    const radii = [3, 5, 7, 9, 11];
    bloom.separableBlurMaterials.forEach((m, i) => {
      m.dispose();
      bloom.separableBlurMaterials[i] = bloom._getSeparableBlurMaterial!(radii[i]);
    });
  }

  const uSrc = new THREE.Vector2(1, 1);
  bloom.highPassUniforms.uSrc = { value: uSrc };
  bloom.materialHighPassFilter.fragmentShader =
    bloom.materialHighPassFilter.fragmentShader
      .replace(
        "uniform sampler2D tDiffuse;",
        "uniform sampler2D tDiffuse;\nuniform vec2 uSrc;"
      )
      .replace(
        "vec4 texel = texture2D( tDiffuse, vUv );",
        `vec4 texel = .25 * ( texture2D( tDiffuse, vUv + uSrc * vec2( -1., -1. ) ) + texture2D( tDiffuse, vUv + uSrc * vec2( 1., -1. ) )
         + texture2D( tDiffuse, vUv + uSrc * vec2( -1., 1. ) ) + texture2D( tDiffuse, vUv + uSrc * vec2( 1., 1. ) ) );`
      );
  bloom.materialHighPassFilter.needsUpdate = true;

  const bloomSetSize = bloom.setSize.bind(bloom);
  bloom.setSize = (w: number, h: number) => {
    const down = bloomDown();
    bloomSetSize(Math.round(w / down), Math.round(h / down));
    uSrc.set(down / 2 / w, down / 2 / h);
  };

  const output = new OutputPass();
  output.material.fragmentShader = output.material.fragmentShader.replace(
    /#ifdef SRGB_TRANSFER[\s\S]*?#endif/,
    (match) =>
      `${match}\ngl_FragColor.a = max( gl_FragColor.a, max( gl_FragColor.r, max( gl_FragColor.g, gl_FragColor.b ) ) );`
  );

  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(bloom);
  composer.addPass(output);

  const headInRig = new THREE.Vector3();
  const lift = new THREE.Vector3();
  const probe = new THREE.Vector3();
  const headSize = new THREE.Vector2();
  let lastGaze: [number, number, number] = [0, 0, 0];
  let lastAnchor = 0;

  function render() {
    if (disposed || cloud.fallback) return;
    composer.render();
  }

  function place(
    pose: CloudPose,
    gaze: [number, number, number] = [0, 0, 0],
    anchor = 0
  ) {
    cloud.pose = pose;
    lastGaze = gaze;
    lastAnchor = anchor;
    if (!cloud.box) return;
    const { x, y, scale: s, yaw, pitch, roll } = pose;
    rig.scale.setScalar(s);
    rig.rotation.set(
      pitch + gaze[0] * anchor,
      yaw + gaze[1] * anchor,
      roll + gaze[2] * anchor
    );
    lift.copy(headInRig).multiplyScalar(s).applyEuler(rig.rotation);
    const half =
      (camera.position.z - lift.z) * Math.tan(THREE.MathUtils.degToRad(cfg.fov / 2));
    rig.position.set(x * half * camera.aspect - lift.x, y * half - lift.y, 0);
    rig.rotation.set(pitch + gaze[0], yaw + gaze[1], roll + gaze[2]);
    rig.updateMatrixWorld();

    cloud.localPerPx = cloud.unitsPerPx / s;
    uniforms.uUnits.value = cloud.localPerPx;
    uniforms.uSize.value = cfg.pointSize * s;

    if (cloud.points) {
      probe.copy(cloud.head);
      cloud.points.localToWorld(probe).project(camera);
      cloud.headNdc.set(probe.x, probe.y);
      cloud.headPx.w = (headSize.x * s) / cloud.unitsPerPx;
      cloud.headPx.h = (headSize.y * s) / cloud.unitsPerPx;
      uniforms.uHead.value.copy(cloud.headNdc);
      uniforms.uHeadR.value = Math.max(cloud.headPx.h / host.clientHeight, 1e-3);
    }
    cloud.onPlace?.();
  }

  function fit() {
    const box = cloud.box;
    if (!box || !host.clientHeight) return;
    const size = box.getSize(new THREE.Vector3());
    const view = Math.max(size.y / cfg.size, size.x / (cfg.wide * camera.aspect));
    camera.position.set(
      0,
      0,
      view / 2 / Math.tan(THREE.MathUtils.degToRad(cfg.fov / 2))
    );
    camera.lookAt(0, 0, 0);
    headInRig.set(0, cfg.headY - box.min.y, 0);
    cloud.heroY = (-view / 2 - cfg.bleed * view + headInRig.y) / (view / 2);
    cloud.unitsPerPx = view / host.clientHeight;
    document.documentElement.style.setProperty(
      "--bust-top",
      `${((1 + cfg.bleed - size.y / view) * 100).toFixed(2)}%`
    );
    place(
      cloud.pose || { x: 0, y: cloud.heroY, scale: 1, yaw: 0, pitch: 0, roll: 0 },
      lastGaze,
      lastAnchor
    );
  }

  function resize() {
    if (disposed || cloud.fallback) return;
    const w = host.clientWidth;
    const h = host.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    composer.setPixelRatio(renderer.getPixelRatio());
    composer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    uniforms.uViewport.value.set(w, h);
    fit();
    render();
  }

  const ro = new ResizeObserver(resize);
  ro.observe(host);

  const onContextLost = (event: Event) => {
    event.preventDefault();
    cloud.fallback = true;
    host.dataset.webglFallback = "true";
    onFallback?.();
  };
  renderer.domElement.addEventListener("webglcontextlost", onContextLost);

  const cloud: CloudController = {
    fallback: false,
    renderer,
    scene,
    camera,
    rig,
    points: null,
    uniforms,
    bloom,
    ready: null as unknown as Promise<CloudController>,
    home: null,
    pointCount: 0,
    box: null,
    texSide: 0,
    head: new THREE.Vector3(0, cfg.headY, 0),
    unitsPerPx: 0,
    localPerPx: 0,
    heroY: 0,
    pose: null,
    headNdc: new THREE.Vector2(),
    headPx: { w: 0, h: 0 },
    onPlace: null,
    stageBox: { s: 1, tx: 0, ty: 0 },
    framed: false,
    render,
    place,
    dispose() {
      if (disposed) return;
      disposed = true;
      ro.disconnect();
      renderer.domElement.removeEventListener("webglcontextlost", onContextLost);
      if (cloud.points) {
        cloud.points.geometry.dispose();
        cloud.points.material.dispose();
      }
      none.dispose();
      bloom.dispose();
      composerTarget.dispose();
      composer.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    },
  };

  resize();

  cloud.ready = loadPCD(cfg.modelUrl, cfg)
    .then((positions) => {
      if (disposed) return cloud;
      const n = positions.length / 3;
      cloud.home = positions;
      cloud.pointCount = n;
      cloud.box = new THREE.Box3().setFromArray(positions);

      const top = cloud.box.max.y;
      const low = cfg.headY - (top - cfg.headY);
      let lo = Infinity;
      let hi = -Infinity;
      for (let i = 1; i < positions.length; i += 3) {
        if (positions[i] < low) continue;
        lo = Math.min(lo, positions[i - 1]);
        hi = Math.max(hi, positions[i - 1]);
      }
      headSize.set(hi - lo, top - low);
      cloud.texSide = 2 ** Math.ceil(Math.log2(Math.sqrt(n)));

      const geometry = new THREE.InstancedBufferGeometry();
      geometry.setAttribute(
        "position",
        new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0], 3)
      );
      geometry.setIndex([0, 1, 2, 2, 1, 3]);
      geometry.setAttribute("aHome", new THREE.InstancedBufferAttribute(positions, 3));

      const ref = new Float32Array(n * 2);
      const side = cloud.texSide;
      for (let i = 0; i < n; i++) {
        ref[i * 2] = ((i % side) + 0.5) / side;
        ref[i * 2 + 1] = (Math.floor(i / side) + 0.5) / side;
      }
      geometry.setAttribute("aRef", new THREE.InstancedBufferAttribute(ref, 2));
      geometry.instanceCount = n;

      cloud.points = new THREE.Mesh(geometry, createGrainsMaterial(uniforms, cfg));
      cloud.points.frustumCulled = false;
      cloud.points.position.y = -cloud.box.min.y;
      rig.add(cloud.points);
      resize();
      return cloud;
    })
    .catch(() => {
      if (!disposed) {
        cloud.fallback = true;
        host.dataset.webglFallback = "true";
        onFallback?.();
      }
      return cloud;
    });

  return cloud;
}
