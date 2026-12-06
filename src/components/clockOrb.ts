/**
 * Chronos: the PlayStation 2's crystal clock (see crystalClock for how it tells the time), drawn on
 * its own in the orb's place, with no glass around it, in the soft purple fog it hangs in on the PS2.
 * The fog fills the calendar column (see PressureBlob), a pale lavender mist on a light page.
 *
 * The clock is drawn in passes, each a post-process on the one before, the way the PS2 drew it:
 * - The fog: dark plum at the middle, a dusky violet haze toward the edges, big soft clouds rolling
 *   slowly through it. Drawn at half size (it's soft anyway). It rolls faster, and warmer, under stress.
 * - The orbs and their trails over it: bright blue-white cores in soft halos, each trail the orb's
 *   last 1.5 seconds, tapering as it fades (the patent's after-images).
 * - The rods, in front: glass that shows what's behind it bent by each facet and tinted blue, with
 *   a cool sky and a key light glinting off the facets as they turn, lit by the orbs flying past.
 *   The hour's rod holds its light, a glowing column with a bright surface. Orbs that pass in front
 *   of a rod are drawn again over it (the rods mark where they are, in the stencil buffer); behind
 *   one they show through its glass.
 * - Bloom: the brightest light (the orbs, the hour's light, glints) blurred at three sizes and
 *   added back, so it glows as the PS2's did.
 * - The finish: the light rolled off filmically and laid on the page. Every pass keeps how much it
 *   covers in its alpha, so the page shows where the fog thins out and the glow carries past it.
 *
 * The shared effects move the clock itself: an update's hit squashes it, and a finished task sends a
 * pulse of light out along every rod. It leans toward the cursor; its own motion is the time's alone.
 */
import * as THREE from "three";
import { isDark, type Theme } from "../theme";
import { NOISE } from "./orbNoise";
import type { OrbUniforms } from "./orbEffects";
import { clockDirection, faceTurn, GAP, hourFill, hourRod, localSeconds, orbPosition, ORBS, ROD_LENGTH, RODS, rodTurn } from "../crystalClock";

/** How much bigger than its own RADIUS (0.9) the clock is drawn: its rods' tips about two thirds of the way to the box's edge. */
const CLOCK_SCALE = 1.4;
/** How far out the motes rise, a little inside the rods' tips. */
const MOTE_RADIUS = 1.15;
const ROD_RADIUS = 0.044;
/** Each trail: how many points along it, and how far back it reaches in time. */
const TRAIL_POINTS = 40;
const TRAIL_SECONDS = 1.5;
const TRAIL_WIDTH = 0.05;
const HEAD_SIZE = 0.075;
/** Light past this (in linear HDR) glows; on a light page, past the pale fog. */
const BLOOM_THRESHOLD = 0.75;
const BLOOM_THRESHOLD_LIGHT = 1.3;
const BLOOM_LEVELS = 3;

/** Render layers: the fog and the orbs under the rods, then the rods and the orbs in front. */
const BACK = 1;
const FRONT = 2;

const QUAD_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const FOG = /* glsl */ `
uniform float uDrift;
uniform float uStress;
uniform vec2 uResolution;
// The clock's middle and the orb's box, in the canvas's pixels; uFill 1 when the canvas fills the
// calendar column, not the box alone.
uniform vec2 uCenter;
uniform vec2 uBox;
uniform float uFill;
// 1 on a light page, where the fog is a pale lavender mist instead, so dark text reads on it.
uniform float uLight;
varying vec2 vUv;
${NOISE}
float fogFbm(vec3 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 3; i++) {
    v += a * snoise(p);
    p = p * 1.9 + vec3(1.7, 9.2, 3.1);
    a *= 0.45;
  }
  return v;
}
void main() {
  // Centered on the clock, the rods' tips about 1 out.
  vec2 px = vUv * uResolution;
  vec2 p = (px - uCenter) / uBox.y / 0.33;
  float r = length(p);
  // Big soft clouds that roll slowly, and a cooler cast drifting through them: no shapes to pick out.
  float cloud = fogFbm(vec3(p * 0.85, uDrift * 0.35));
  float cool = smoothstep(0.0, 0.5, fogFbm(vec3(p * 0.5 + 7.0, uDrift * 0.2)));
  // Dark plum at the middle, lightening through the rods to a dusky violet haze past their tips.
  vec3 middle = mix(vec3(0.016, 0.009, 0.026), vec3(0.055, 0.037, 0.1), uLight);
  vec3 haze = mix(vec3(0.095, 0.058, 0.165), vec3(0.66, 0.57, 0.92), uLight);
  vec3 col = mix(middle, haze, smoothstep(0.15, 2.2, r));
  col *= 1.0 + mix(0.45, 0.18, uLight) * cloud;
  col = mix(col, col * vec3(0.8, 0.9, 1.2), cool * 0.5);
  col = mix(col, col * vec3(1.6, 0.7, 0.95), uStress * 0.7);
  float cover;
  if (uFill > 0.5) {
    // Filling the column: further from the page's text color down behind the calendar, so it stays
    // easy to read, and thinning only at the column's edges, unevenly, as fog does.
    col *= mix(1.0, mix(0.6, 1.1, uLight), smoothstep(2.4, 5.0, r));
    vec2 edges = min(px, uResolution - px);
    cover = smoothstep(0.0, uBox.y * 0.12, min(edges.x, edges.y) * (1.0 + 0.4 * cloud));
  } else {
    // In the box: thinning into the page by its edge (a circle that fits its shorter side).
    vec2 box = (px - uCenter) * 2.0 / min(uBox.x, uBox.y);
    cover = 1.0 - smoothstep(0.6, 1.0, length(box) - 0.08 * cloud);
  }
  gl_FragColor = vec4(col * cover, cover);
}
`;

const COPY = /* glsl */ `
uniform sampler2D tSrc;
varying vec2 vUv;
void main() {
  gl_FragColor = texture2D(tSrc, vUv);
}
`;

/** The light worth glowing: what's past the threshold, eased in over a soft knee. */
const BRIGHT = /* glsl */ `
uniform sampler2D tSrc;
uniform float uThreshold;
varying vec2 vUv;
void main() {
  vec3 c = texture2D(tSrc, vUv).rgb;
  float l = max(c.r, max(c.g, c.b));
  float knee = uThreshold * 0.5;
  float soft = clamp(l - uThreshold + knee, 0.0, 2.0 * knee);
  soft = soft * soft / (4.0 * knee + 1e-4);
  float keep = max(soft, l - uThreshold) / max(l, 1e-4);
  gl_FragColor = vec4(c * keep, 1.0);
}
`;

/** One direction of a Gaussian blur, nine taps a texel `uDir` apart. */
const BLUR = /* glsl */ `
uniform sampler2D tSrc;
uniform vec2 uDir;
varying vec2 vUv;
void main() {
  float w[5] = float[5](0.227, 0.1945, 0.1216, 0.054, 0.0162);
  vec3 c = texture2D(tSrc, vUv).rgb * w[0];
  for (int i = 1; i < 5; i++) {
    c += texture2D(tSrc, vUv + uDir * float(i)).rgb * w[i];
    c += texture2D(tSrc, vUv - uDir * float(i)).rgb * w[i];
  }
  gl_FragColor = vec4(c, 1.0);
}
`;

const COMPOSITE = /* glsl */ `
uniform sampler2D tScene;
uniform sampler2D tBloom0;
uniform sampler2D tBloom1;
uniform sampler2D tBloom2;
uniform float uBloom;
varying vec2 vUv;
void main() {
  vec4 c = texture2D(tScene, vUv);
  vec3 glow = (texture2D(tBloom0, vUv).rgb * 0.55 + texture2D(tBloom1, vUv).rgb * 0.8 + texture2D(tBloom2, vUv).rgb * 1.0) * uBloom;
  // The glow covers the page as much as it lights it.
  gl_FragColor = vec4(c.rgb + glow, clamp(c.a + max(glow.r, max(glow.g, glow.b)), 0.0, 1.0));
}
`;

const ROD_VERTEX = /* glsl */ `
attribute float aRod;
uniform float uHourRod;
varying vec3 vNormal;
varying vec3 vViewPos;
varying float vAlong;
varying float vLit;
void main() {
  vec4 local = instanceMatrix * vec4(position, 1.0);
  vec4 view = modelViewMatrix * local;
  vViewPos = view.xyz;
  vNormal = normalize(mat3(modelViewMatrix) * mat3(instanceMatrix) * normal);
  vAlong = position.y / ${ROD_LENGTH.toFixed(4)};
  vLit = abs(aRod - uHourRod) < 0.5 ? 1.0 : 0.0;
  gl_Position = projectionMatrix * view;
}
`;

const ROD_FRAGMENT = /* glsl */ `
uniform sampler2D tBack;
uniform vec2 uResolution;
uniform float uFill;
uniform vec3 uOrbs[${ORBS}];
uniform vec3 uLiquid;
uniform float uRippleAge;
varying vec3 vNormal;
varying vec3 vViewPos;
varying float vAlong;
varying float vLit;
void main() {
  vec3 N = normalize(vNormal);
  if (!gl_FrontFacing) N = -N;
  vec3 V = normalize(-vViewPos);
  float ndv = clamp(dot(N, V), 0.0, 1.0);
  float fres = pow(1.0 - ndv, 3.0);
  vec2 uv = gl_FragCoord.xy / uResolution;
  // What's behind, bent by the facet (a little more for blue, so its edges split faintly), and
  // tinted the blue of the glass.
  vec2 bend = N.xy * 0.016 * (0.45 + fres);
  vec3 behind = vec3(texture2D(tBack, uv - bend * 1.08).r, texture2D(tBack, uv - bend).g, texture2D(tBack, uv - bend * 0.92).b);
  vec3 col = behind * vec3(0.5, 0.72, 1.15) + vec3(0.012, 0.025, 0.07);
  // A cool sky above and the fog's violet below, in the reflection, strongest at grazing angles.
  vec3 R = reflect(-V, N);
  vec3 sky = mix(vec3(0.09, 0.04, 0.2), vec3(0.32, 0.5, 1.0), smoothstep(-0.3, 0.8, R.y));
  col += sky * (0.06 + 0.85 * fres);
  // A key light up and to the left: a hard glint where a facet meets it, and a broad sheen, so the
  // facets flash in turn as the rod turns.
  vec3 key = normalize(vec3(-0.4, 0.75, 0.55));
  col += vec3(0.9, 0.95, 1.0) * pow(max(dot(R, key), 0.0), 48.0) * 2.2;
  col += vec3(0.35, 0.55, 1.0) * pow(max(dot(N, key), 0.0), 10.0) * 0.3;
  // The orbs' light on the glass as they fly past.
  for (int i = 0; i < ${ORBS}; i++) {
    vec3 L = uOrbs[i] - vViewPos;
    float d2 = dot(L, L);
    float facing = max(dot(N, L * inversesqrt(d2)), 0.0);
    col += vec3(0.25, 0.55, 1.0) * (0.25 + facing) * 0.0035 / (d2 + 0.0035);
  }
  // The hour's light, from the inner end up to its level: brightest straight on, with a bright
  // surface where it ends.
  if (vLit > 0.5 && uFill > 0.001) {
    float inside = 1.0 - smoothstep(uFill - 0.006, uFill + 0.006, vAlong);
    float surface = exp(-pow((vAlong - uFill) / 0.014, 2.0));
    col += uLiquid * (inside * (0.6 + 0.6 * ndv * ndv) + surface * 1.8);
  }
  // A finished task: a pulse of light runs out along every rod from the middle.
  if (uRippleAge < 4.0) {
    float d = vAlong - uRippleAge * 0.9;
    col += vec3(0.45, 0.8, 1.6) * exp(-d * d * 90.0) * exp(-uRippleAge * 0.9);
  }
  gl_FragColor = vec4(col, 1.0);
}
`;

const TRAIL_VERTEX = /* glsl */ `
attribute vec3 aTangent;
attribute vec2 aUv;
varying vec2 vUv;
void main() {
  vUv = aUv;
  vec4 center = modelViewMatrix * vec4(position, 1.0);
  vec3 t = (modelViewMatrix * vec4(aTangent, 0.0)).xyz;
  vec2 side = vec2(-t.y, t.x);
  float l = length(side);
  side = l > 1e-6 ? side / l : vec2(0.0, 1.0);
  center.xy += side * (aUv.y - 0.5) * ${TRAIL_WIDTH.toFixed(3)} * mix(1.0, 0.12, aUv.x);
  gl_Position = projectionMatrix * center;
}
`;

const TRAIL_FRAGMENT = /* glsl */ `
varying vec2 vUv;
void main() {
  float x = abs(vUv.y * 2.0 - 1.0);
  float core = exp(-x * x * 9.0);
  float halo = exp(-x * x * 2.2) * (1.0 - smoothstep(0.7, 1.0, x));
  float fade = pow(clamp(1.0 - vUv.x, 0.0, 1.0), 1.4);
  vec3 c = (vec3(0.45, 1.05, 2.4) * core + vec3(0.04, 0.16, 0.55) * halo) * fade;
  gl_FragColor = vec4(c, min(max(c.r, max(c.g, c.b)), 1.0));
}
`;

const HEAD_VERTEX = /* glsl */ `
attribute vec2 aCorner;
varying vec2 vCorner;
void main() {
  vCorner = aCorner;
  vec4 center = modelViewMatrix * vec4(position, 1.0);
  center.xy += aCorner * ${HEAD_SIZE.toFixed(3)};
  gl_Position = projectionMatrix * center;
}
`;

const HEAD_FRAGMENT = /* glsl */ `
varying vec2 vCorner;
void main() {
  float d2 = dot(vCorner, vCorner);
  float core = exp(-d2 * 28.0);
  float halo = exp(-d2 * 5.0) * (1.0 - smoothstep(0.6, 1.0, d2));
  vec3 c = vec3(1.8, 2.4, 3.2) * core + vec3(0.1, 0.3, 0.85) * halo;
  gl_FragColor = vec4(c, min(max(c.r, max(c.g, c.b)), 1.0));
}
`;

/** Where the motes rise (there's no ball): a sphere round the clock, moved by the shared effects as the other looks' surfaces are. */
const SURFACE = /* glsl */ `
float moteRadius(vec3 n) {
  return (${MOTE_RADIUS.toFixed(3)} + 0.1 * shock(n) + 0.05 * ripple(n) + 0.6 * ferro(n)) * squash(n);
}
float orbSurface(vec3 n) {
  return moteRadius(normalize(n));
}
// Working, motes rise off patches that drift slowly round the clock.
float orbMoteWhere(vec3 n) {
  return smoothstep(0.2, 0.75, snoise(normalize(n) * 1.8 + vec3(0.0, uClock * 0.04, 0.0)) * 0.5 + 0.5);
}
`;

/** The clock onto the page: its light rolled off filmically, laid over the page as much as it covers it. */
const FINISH = /* glsl */ `
uniform sampler2D tClock;
varying vec2 vUv;
// ACES's filmic curve (Narkowicz's fit), so the glow rolls off instead of clipping.
vec3 filmic(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}
void main() {
  vec4 c = texture2D(tClock, vUv);
  float cover = clamp(c.a, 0.0, 1.0);
  // The passes keep their light weighted by its cover: unweighted for the curve, weighted again for
  // the canvas, which takes it premultiplied.
  vec3 col = pow(filmic(c.rgb / max(cover, 0.001)), vec3(1.0 / 2.2));
  gl_FragColor = vec4(col * cover, cover);
}
`;

/** A hexagonal prism along +y, its inner end at y = 0, its faces flat. */
function rodGeometry(): THREE.BufferGeometry {
  const prism = new THREE.CylinderGeometry(ROD_RADIUS, ROD_RADIUS, ROD_LENGTH, 6, 1);
  prism.translate(0, ROD_LENGTH / 2, 0);
  const flat = prism.toNonIndexed();
  prism.dispose();
  flat.computeVertexNormals();
  return flat;
}

/** Every orb's trail as one ribbon mesh: TRAIL_POINTS pairs of points each, head first. */
function trailGeometry(): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  const count = ORBS * TRAIL_POINTS * 2;
  geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute("aTangent", new THREE.BufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage));
  const uv = new Float32Array(count * 2);
  const index: number[] = [];
  for (let o = 0; o < ORBS; o++)
    for (let i = 0; i < TRAIL_POINTS; i++) {
      const v = (o * TRAIL_POINTS + i) * 2;
      const age = i / (TRAIL_POINTS - 1);
      uv.set([age, 0, age, 1], v * 2);
      if (i < TRAIL_POINTS - 1) index.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
    }
  geometry.setAttribute("aUv", new THREE.BufferAttribute(uv, 2));
  geometry.setIndex(index);
  return geometry;
}

/** A quad for each orb's head, turned to face the camera in its shader. */
function headGeometry(): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(ORBS * 4 * 3), 3).setUsage(THREE.DynamicDrawUsage));
  const corners = new Float32Array(ORBS * 4 * 2);
  const index: number[] = [];
  for (let o = 0; o < ORBS; o++) {
    corners.set([-1, -1, 1, -1, 1, 1, -1, 1], o * 8);
    const v = o * 4;
    index.push(v, v + 1, v + 2, v, v + 2, v + 3);
  }
  geometry.setAttribute("aCorner", new THREE.BufferAttribute(corners, 2));
  geometry.setIndex(index);
  return geometry;
}

export function buildClockOrb(uniforms: OrbUniforms) {
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const resolution = new THREE.Vector2(1, 1);

  // ---- the passes' buffers: the fog, what's behind the rods, the clock, its glow, the finish
  const hdr = { type: THREE.HalfFloatType, depthBuffer: false } as const;
  const fogTarget = new THREE.WebGLRenderTarget(1, 1, hdr);
  const backTarget = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
  const sceneTarget = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4, stencilBuffer: true });
  const bloomA = Array.from({ length: BLOOM_LEVELS }, () => new THREE.WebGLRenderTarget(1, 1, hdr));
  const bloomB = Array.from({ length: BLOOM_LEVELS }, () => new THREE.WebGLRenderTarget(1, 1, hdr));
  const clockTarget = new THREE.WebGLRenderTarget(1, 1, hdr);
  const targets = [fogTarget, backTarget, sceneTarget, ...bloomA, ...bloomB, clockTarget];

  // ---- full-screen passes
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  quad.frustumCulled = false;
  const postScene = new THREE.Scene();
  postScene.add(quad);
  const postCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const pass = (fragmentShader: string, passUniforms: Record<string, THREE.IUniform>) =>
    new THREE.ShaderMaterial({ vertexShader: QUAD_VERTEX, fragmentShader, uniforms: passUniforms, depthTest: false, depthWrite: false, blending: THREE.NoBlending });
  const fog = {
    uDrift: { value: Math.random() * 50 },
    uStress: uniforms.uStress,
    uResolution: { value: resolution },
    uCenter: { value: new THREE.Vector2() },
    uBox: { value: new THREE.Vector2(1, 1) },
    uFill: { value: 0 },
    uLight: { value: 0 },
  };
  const fogPass = pass(FOG, fog);
  const copyPass = pass(COPY, { tSrc: { value: null } });
  const brightPass = pass(BRIGHT, { tSrc: { value: sceneTarget.texture }, uThreshold: { value: BLOOM_THRESHOLD } });
  const blurPass = pass(BLUR, { tSrc: { value: null }, uDir: { value: new THREE.Vector2() } });
  const compositePass = pass(COMPOSITE, {
    tScene: { value: sceneTarget.texture },
    tBloom0: { value: bloomA[0].texture },
    tBloom1: { value: bloomA[1].texture },
    tBloom2: { value: bloomA[2].texture },
    uBloom: { value: 1 },
  });
  const finishPass = pass(FINISH, { tClock: { value: clockTarget.texture } });
  const passes = [fogPass, copyPass, brightPass, blurPass, compositePass, finishPass];
  const draw = (r: THREE.WebGLRenderer, material: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null) => {
    quad.material = material;
    r.setRenderTarget(to);
    r.render(postScene, postCamera);
  };

  // ---- the clock's own scene, seen by a camera that matches the orb's
  const clockScene = new THREE.Scene();
  const clockCamera = new THREE.PerspectiveCamera();
  // It leans with the facing group, drawn larger than its own size; inside, squashed by a hit.
  const tilt = new THREE.Group();
  tilt.scale.setScalar(CLOCK_SCALE);
  clockScene.add(tilt);
  const clock = new THREE.Group();
  clock.matrixAutoUpdate = false;
  tilt.add(clock);

  // The fog under everything, then (in front) what's behind the rods, laid down first.
  const backdrop = (texture: THREE.Texture, layer: number) => {
    const m = new THREE.Mesh(quad.geometry, new THREE.ShaderMaterial({ vertexShader: QUAD_VERTEX, fragmentShader: COPY, uniforms: { tSrc: { value: texture } }, depthTest: false, depthWrite: false }));
    m.frustumCulled = false;
    m.renderOrder = -10;
    m.layers.set(layer);
    clockScene.add(m);
    return m;
  };
  const fogBackdrop = backdrop(fogTarget.texture, BACK);
  const backBackdrop = backdrop(backTarget.texture, FRONT);

  // The rods: one instanced mesh, each rod placed by the face's turn and its own.
  const rodUniforms = {
    tBack: { value: backTarget.texture },
    uResolution: { value: resolution },
    uFill: { value: 0 },
    uHourRod: { value: 0 },
    uOrbs: { value: Array.from({ length: ORBS }, () => new THREE.Vector3()) },
    uLiquid: { value: new THREE.Vector3(0.32, 1.15, 2.4) },
    uRippleAge: uniforms.uRippleAge,
  };
  const rodMaterial = new THREE.ShaderMaterial({
    vertexShader: ROD_VERTEX,
    fragmentShader: ROD_FRAGMENT,
    uniforms: rodUniforms,
    // Marked in the stencil buffer, so the orbs in front of them are drawn again over them.
    stencilWrite: true,
    stencilRef: 1,
    stencilFunc: THREE.AlwaysStencilFunc,
    stencilZPass: THREE.ReplaceStencilOp,
  });
  const rodShape = rodGeometry();
  rodShape.setAttribute("aRod", new THREE.InstancedBufferAttribute(new Float32Array(Array.from({ length: RODS }, (_, i) => i)), 1));
  const rods = new THREE.InstancedMesh(rodShape, rodMaterial, RODS);
  rods.frustumCulled = false;
  rods.layers.set(FRONT);
  clock.add(rods);

  // The orbs and trails: drawn under the rods, then again, where they're in front of a rod, over it.
  const trails = trailGeometry();
  const heads = headGeometry();
  const glowMaterial = (vertexShader: string, fragmentShader: string, front: boolean) =>
    new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      transparent: true,
      // Light added, and its cover added to the alpha, so the page shows where there's neither.
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
      blendSrcAlpha: THREE.OneFactor,
      blendDstAlpha: THREE.OneFactor,
      depthWrite: false,
      depthTest: front,
      side: THREE.DoubleSide,
      ...(front ? { stencilWrite: true, stencilRef: 1, stencilFunc: THREE.EqualStencilFunc, stencilZPass: THREE.KeepStencilOp } : {}),
    });
  const glowMaterials: THREE.ShaderMaterial[] = [];
  for (const [layer, front] of [
    [BACK, false],
    [FRONT, true],
  ] as const) {
    const trailMaterial = glowMaterial(TRAIL_VERTEX, TRAIL_FRAGMENT, front);
    const headMaterial = glowMaterial(HEAD_VERTEX, HEAD_FRAGMENT, front);
    glowMaterials.push(trailMaterial, headMaterial);
    for (const mesh of [new THREE.Mesh(trails, trailMaterial), new THREE.Mesh(heads, headMaterial)]) {
      mesh.frustumCulled = false;
      mesh.layers.set(layer);
      mesh.renderOrder = 1;
      clock.add(mesh);
    }
  }

  // Nothing of its own in the orb's scene: the clock is drawn in its own, then laid on the page.
  const group = new THREE.Group();

  // ---- each frame's clock
  const face = new THREE.Matrix4();
  const place = new THREE.Matrix4();
  const step = new THREE.Matrix4();
  const axis = new THREE.Vector3();
  const point = new THREE.Vector3();
  const size = new THREE.Vector2();
  const trailPositions = trails.getAttribute("position") as THREE.BufferAttribute;
  const trailTangents = trails.getAttribute("aTangent") as THREE.BufferAttribute;
  const headPositions = heads.getAttribute("position") as THREE.BufferAttribute;
  const sample = new Float32Array(TRAIL_POINTS * 3);

  /** The rods, the orbs and the hour's light where the time puts them. */
  const setTime = (seconds: number) => {
    // The face turns about its hour rod; each rod sits at its hour, turning on its own axis.
    axis.set(...clockDirection(hourRod(seconds)));
    face.makeRotationAxis(axis, faceTurn(seconds));
    for (let i = 0; i < RODS; i++) {
      place.makeRotationZ(-(i / RODS) * Math.PI * 2);
      place.multiply(step.makeTranslation(0, GAP, 0));
      place.multiply(step.makeRotationY(rodTurn(seconds, i)));
      rods.setMatrixAt(i, step.multiplyMatrices(face, place));
    }
    rods.instanceMatrix.needsUpdate = true;
    rodUniforms.uHourRod.value = hourRod(seconds);
    rodUniforms.uFill.value = hourFill(seconds);

    for (let o = 0; o < ORBS; o++) {
      for (let i = 0; i < TRAIL_POINTS; i++) sample.set(orbPosition(seconds - (i / (TRAIL_POINTS - 1)) * TRAIL_SECONDS, o), i * 3);
      for (let i = 0; i < TRAIL_POINTS; i++) {
        const a = Math.max(i - 1, 0) * 3;
        const b = Math.min(i + 1, TRAIL_POINTS - 1) * 3;
        const v = (o * TRAIL_POINTS + i) * 2;
        for (const k of [v, v + 1]) {
          trailPositions.setXYZ(k, sample[i * 3], sample[i * 3 + 1], sample[i * 3 + 2]);
          trailTangents.setXYZ(k, sample[a] - sample[b], sample[a + 1] - sample[b + 1], sample[a + 2] - sample[b + 2]);
        }
      }
      for (let c = 0; c < 4; c++) headPositions.setXYZ(o * 4 + c, sample[0], sample[1], sample[2]);
    }
    trailPositions.needsUpdate = trailTangents.needsUpdate = headPositions.needsUpdate = true;
  };

  /** Where each orb is from the clock's camera, for their light on the rods. */
  const lightRods = (seconds: number) => {
    for (let o = 0; o < ORBS; o++)
      rodUniforms.uOrbs.value[o].copy(point.set(...orbPosition(seconds, o)).applyMatrix4(clock.matrixWorld).applyMatrix4(clockCamera.matrixWorldInverse));
  };

  /** The page's theme, checked every so often: on a light page the fog is pale, and too light to glow. */
  let frames = 0;
  const readPage = () => {
    if (frames++ % 30 !== 0) return;
    const light = isDark((document.documentElement.dataset.theme as Theme) ?? "system") ? 0 : 1;
    fog.uLight.value = light;
    brightPass.uniforms.uThreshold.value = light ? BLOOM_THRESHOLD_LIGHT : BLOOM_THRESHOLD;
  };

  /** Where the clock and the orb's box are on the canvas, which may fill the calendar column (the camera's view offset says where the box is in it). */
  const placeFog = (camera: THREE.PerspectiveCamera) => {
    const view = camera.view;
    if (view?.enabled) {
      const ratio = resolution.x / view.width;
      fog.uBox.value.set(view.fullWidth * ratio, view.fullHeight * ratio);
      fog.uCenter.value.set((view.fullWidth / 2 - view.offsetX) * ratio, resolution.y - (view.fullHeight / 2 - view.offsetY) * ratio);
      fog.uFill.value = 1;
    } else {
      fog.uBox.value.copy(resolution);
      fog.uCenter.value.copy(resolution).multiplyScalar(0.5);
      fog.uFill.value = 0;
    }
  };

  /** An update's hit squashes the clock along the hit, as it squashes the other looks' surfaces (see orbEffects' squash). */
  const squash = () => {
    const s = uniforms.uSquash.value;
    if (Math.abs(s) < 0.0005) {
      clock.matrix.identity();
      return;
    }
    const a = 1 - s;
    const b = 1 / Math.sqrt(Math.max(a, 0.2));
    const { x, y, z } = uniforms.uShockDir.value;
    const k = a - b;
    clock.matrix.set(b + k * x * x, k * x * y, k * x * z, 0, k * y * x, b + k * y * y, k * y * z, 0, k * z * x, k * z * y, b + k * z * z, 0, 0, 0, 0, 1);
  };

  const resize = (r: THREE.WebGLRenderer) => {
    r.getDrawingBufferSize(size);
    if (size.x === resolution.x && size.y === resolution.y) return;
    resolution.copy(size);
    for (const t of [backTarget, sceneTarget, clockTarget]) t.setSize(size.x, size.y);
    fogTarget.setSize(Math.max(1, size.x >> 1), Math.max(1, size.y >> 1));
    bloomA.forEach((t, i) => t.setSize(Math.max(1, size.x >> (i + 1)), Math.max(1, size.y >> (i + 1))));
    bloomB.forEach((t, i) => t.setSize(Math.max(1, size.x >> (i + 1)), Math.max(1, size.y >> (i + 1))));
  };

  return {
    group,
    surface: SURFACE,
    // The clock has no wave tips: its motes rise off drifting patches round it instead.
    moteWhere: true,
    moteGap: [0.03, 0.2] as [number, number],
    // Its fog fills the calendar column (see PressureBlob).
    fillsColumn: true,
    update: (dt: number) => {
      // The fog's roll: stepped, so a change in stress changes its speed, not where it is.
      fog.uDrift.value += dt * (0.2 + 0.55 * uniforms.uStress.value) * (still ? 0.2 : 1);
    },
    prerender: (r: THREE.WebGLRenderer, _scene: THREE.Scene, camera: THREE.Camera) => {
      resize(r);
      const seconds = localSeconds(new Date());
      // The clock leans toward the cursor with the facing group, and is seen as the orbs are.
      tilt.quaternion.copy(group.parent?.quaternion ?? tilt.quaternion);
      squash();
      placeFog(camera as THREE.PerspectiveCamera);
      readPage();
      clockCamera.copy(camera as THREE.PerspectiveCamera);
      clockCamera.updateProjectionMatrix();
      clockScene.updateMatrixWorld();
      clockCamera.updateMatrixWorld();
      setTime(seconds);
      lightRods(seconds);

      const before = r.getRenderTarget();
      draw(r, fogPass, fogTarget);
      // Behind the rods: the fog and the orbs.
      clockCamera.layers.set(BACK);
      r.setRenderTarget(backTarget);
      r.render(clockScene, clockCamera);
      // The rods over that, and the orbs in front of them.
      clockCamera.layers.set(FRONT);
      r.setRenderTarget(sceneTarget);
      r.render(clockScene, clockCamera);
      // The glow: the bright light, blurred at three sizes.
      draw(r, brightPass, bloomA[0]);
      for (let i = 0; i < BLOOM_LEVELS; i++) {
        if (i > 0) {
          copyPass.uniforms.tSrc.value = bloomA[i - 1].texture;
          draw(r, copyPass, bloomA[i]);
        }
        blurPass.uniforms.tSrc.value = bloomA[i].texture;
        blurPass.uniforms.uDir.value.set(1 / bloomA[i].width, 0);
        draw(r, blurPass, bloomB[i]);
        blurPass.uniforms.tSrc.value = bloomB[i].texture;
        blurPass.uniforms.uDir.value.set(0, 1 / bloomA[i].height);
        draw(r, blurPass, bloomA[i]);
      }
      draw(r, compositePass, clockTarget);
      r.setRenderTarget(before);
    },
    render: (r: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) => {
      // The clock onto the page, then the motes over it.
      draw(r, finishPass, null);
      const clear = r.autoClear;
      r.autoClear = false;
      r.clearDepth();
      r.render(scene, camera);
      r.autoClear = clear;
    },
    dispose: () => {
      targets.forEach((t) => t.dispose());
      passes.forEach((m) => m.dispose());
      glowMaterials.forEach((m) => m.dispose());
      for (const m of [fogBackdrop, backBackdrop]) (m.material as THREE.Material).dispose();
      quad.geometry.dispose();
      rodShape.dispose();
      rodMaterial.dispose();
      rods.dispose();
      trails.dispose();
      heads.dispose();
    },
  };
}
