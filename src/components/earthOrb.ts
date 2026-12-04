/**
 * Gaia: the Earth, from a NASA-style model (see scripts/earth-orb.py), standing upright and turning
 * slowly, lit by the real sun: day and night fall where they fall on Earth right now (see sun.ts),
 * turning with her, with a soft twilight between.
 *
 * - At night, the Earth as satellites see it (NASA's Black Marble): the land faintly moonlit and the
 *   cities lit, coming on after sunset, under the clouds.
 * - The ground: the model's color and relief maps, baked once into cube maps by direction (see
 *   bakeEarth), so the planet can be drawn on a fine sphere that the shared effects (an update's
 *   hit, the spikes) still move. The relief shades its mountains; the
 *   oceans, picked out by their color, brighten faintly where they'd reflect the sun.
 * - The weather: clouds drawn over the ground the way real-time cloud renderers draw them (see
 *   CLOUDS), thickest along the equator and in the middle latitudes, clear over the subtropics,
 *   drifting east and winding into eddies. They're see-through where thin, shade their own far
 *   sides, redden near the day's edge and shadow the ground. Calm, the skies are mostly fair;
 *   under stress the cover builds, darkens and moves faster, and lightning flickers in the thickest
 *   of it (not with reduced motion). A finished task doesn't ripple her: it runs her weather up to
 *   20 times as fast for three seconds (see weatherBurst).
 * - The air: a blue haze over the disc, thickest at its edge, and a glow past it, brightest on the
 *   sun's side, and all round her edge when the sun is behind her; its edge and the glow warm toward
 *   amber under stress.
 * - Working, motes rise off the clouds like vapor.
 *
 * The model loads and is baked after the orb is built, so the planet fades in a moment later.
 */
import * as THREE from "three";
import earthUrl from "../assets/earth.glb?url";
// NASA Earth Observatory's Black Marble 2016, by Joshua Stevens from Suomi NPP VIIRS data (Miguel
// Román, NASA Goddard), made smaller by scripts/earth-orb.py.
import lightsUrl from "../assets/earth-lights.jpg";
import { NOISE, NOISE4 } from "./orbNoise";
import { FERRO, RIPPLE, type OrbUniforms } from "./orbEffects";
import { earthDirection, subsolarPoint } from "../sun";

const RADIUS = 1.05;
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
/** Where the sun is now, as a direction in the model's own space (see sun.ts). */
const sunNow = () => {
  const { lat, lon } = subsolarPoint(new Date());
  return new THREE.Vector3(...earthDirection(lat, lon));
};
/** How often the sun's place is worked out again, in seconds: it moves a quarter of a degree a minute. */
const SUN_EVERY = 10;

/** A finished task's burst of weather: how many times as fast it runs at its height, and for how long, in seconds. */
export const BURST_SPEED = 20;
export const BURST_SECONDS = 3;
/** How long the burst takes to gather speed, and to settle back, inside its three seconds. */
const BURST_RISE = 0.8;
const BURST_FALL = 1.1;
/** 0 to 1 with no jump in speed or in its change at either end (Perlin's smootherstep). */
const smoother = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

/**
 * How many times as fast the weather runs, \`age\` seconds after a task was finished (the shared
 * ripple's clock): gathering speed smoothly up to BURST_SPEED, holding it, then settling back,
 * all within BURST_SECONDS; else 1.
 */
export function weatherBurst(age: number): number {
  if (age <= 0 || age >= BURST_SECONDS) return 1;
  const t = Math.min(1, age / BURST_RISE, (BURST_SECONDS - age) / BURST_FALL);
  return 1 + (BURST_SPEED - 1) * smoother(t);
}

/**
 * Cloud density at a direction, 0 to 1, built as real-time cloud renderers build theirs:
 *
 * - Shape: Perlin noise dilated by inverted Worley (cellular) noise, as in Guerrilla's Horizon Zero
 *   Dawn clouds (Schneider, SIGGRAPH 2015), so the clouds are billowy rather than smooth blobs, with
 *   finer Worley noise eroding their thin edges into wisps.
 * - Coverage: a low-frequency weather map, again as theirs, that says where cloud forms and how much:
 *   a broken convective band along the equator, clear subtropics, and long frontal bands and large
 *   systems in the middle latitudes. Stress adds cover.
 *   (Over the ground, deserts stay mostly clear too: see the body's fragment.)
 * - Motion: the cover drifts east, the jet streams swaying ahead of it and back, and it's carried
 *   along a curl-noise swirl (Bridson et al., SIGGRAPH 2007; turned about the sphere's normal, as in
 *   Cameron's gas giants), so it winds into eddies, strongest in the middle latitudes, without
 *   gathering or thinning anywhere.
 *
 * Everything moves on uCloudTime, and nothing in it builds up over time, so the weather stays
 * the same kind of weather however long the app runs.
 *
 * Time: weather systems take about a month to circle the globe, and the cover circles it in about
 * 126 units of uCloudTime, so a unit stands for about six hours. Calm, a second is about half an
 * hour of weather and the cover circles the globe in about 23 minutes (see update).
 * The clouds change in place over that time as real ones do, the smaller the faster: each layer of
 * the shape has time as a fourth axis of its noise, or cells that wander, so it forms and fades
 * over the lifetime of clouds its size rather than sliding along unchanged.
 */
const CLOUDS = /* glsl */ `
${NOISE4}
uniform float uCloudTime;
// Lifetimes, in units of uCloudTime (about six hours each): the weather map's systems about five
// days, fronts and the largest cloud masses about three, cloud clusters about a day, and the
// smallest clouds that show at the orb's size (about 100 km) a few hours.
const float SYSTEM_LIFE = 20.0;
const float FRONT_LIFE = 12.0;
const float MASS_LIFE = 12.0;
const float CLUSTER_LIFE = 4.0;
const float SMALL_LIFE = 1.5;
vec3 cloudHash(vec3 p) {
  p = vec3(dot(p, vec3(127.1, 311.7, 74.7)), dot(p, vec3(269.5, 183.3, 246.1)), dot(p, vec3(113.5, 271.9, 124.6)));
  return fract(sin(p) * 43758.5453);
}
// Inverted Worley noise: 1 at each cell's point, falling off between them. Each point wanders
// round its cell on a beat \`life\` long, so the billows form and fade in place.
float cells(vec3 p, float life) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  float d = 1.0;
  for (int x = -1; x <= 1; x++)
    for (int y = -1; y <= 1; y++)
      for (int z = -1; z <= 1; z++) {
        vec3 g = vec3(float(x), float(y), float(z));
        vec3 h = cloudHash(i + g);
        vec3 r = g + 0.5 + 0.4 * sin(uCloudTime * 6.2831 / life * (0.7 + 0.6 * h.yzx) + h * 6.2831) - f;
        d = min(d, dot(r, r));
      }
  return clamp(1.0 - sqrt(d), 0.0, 1.0);
}
float remap(float v, float lo, float hi, float toLo, float toHi) {
  return toLo + (v - lo) / max(hi - lo, 1e-4) * (toHi - toLo);
}
// One step along a curl-noise swirl on the sphere: a noise field's slope turned a quarter turn about
// the surface's normal.
vec3 swirl(vec3 p, float scale, float amount, vec3 drift) {
  vec3 q = p * scale + drift;
  const float e = 0.05;
  float n0 = snoise(q);
  vec3 slope = vec3(snoise(q + vec3(e, 0.0, 0.0)) - n0, snoise(q + vec3(0.0, e, 0.0)) - n0, snoise(q + vec3(0.0, 0.0, e)) - n0) / e;
  return normalize(p + cross(p, slope) * amount / scale);
}
// The winds: v, at latitude lat, carried east, the middle latitudes swaying ahead and back.
vec3 windTurn(vec3 v, float lat) {
  float t = uCloudTime;
  float wind = t * 0.05 + 0.35 * sin(t * 0.04) * smoothstep(0.25, 0.75, abs(lat));
  return vec3(cos(wind) * v.x - sin(wind) * v.z, v.y, sin(wind) * v.x + cos(wind) * v.z);
}
// Where the cloud at a direction is in the moving weather: carried by the winds, and round the
// eddies, strongest in the middle latitudes, where the weather systems turn. The eddies travel, as
// cyclones do, crossing their own size over a few days.
vec3 cloudPlace(vec3 n) {
  float t = uCloudTime;
  float eddy = 0.5 + 0.7 * smoothstep(0.3, 0.7, abs(n.y));
  vec3 p = windTurn(n, n.y);
  p = swirl(p, 1.3, 0.11 * eddy, vec3(0.0, 0.0, t / SYSTEM_LIFE));
  return swirl(p, 3.4, 0.03 * eddy, vec3(t / FRONT_LIFE, 0.0, 0.0));
}
// The density at a place in the weather (see cloudPlace), at latitude lat. Without \`fine\`, a
// cheaper one without the cells or the finest detail, close enough for shading and shadows.
float cloudDensity(vec3 p, float lat, bool fine) {
  float t = uCloudTime;
  float a = abs(lat);

  // The weather map. The climate's belts, by latitude: the equator's band (about 6 degrees either
  // side), the subtropics (near 27 degrees) and the middle latitudes (near 51 degrees).
  float band = exp(-lat * lat / 0.012);
  float sub = (a - 0.45) / 0.15;
  float subtropics = exp(-sub * sub);
  float mid = (a - 0.78) / 0.15;
  float middle = exp(-mid * mid);
  // Large systems, and the long curving bands of fronts in the middle latitudes.
  float systems = 0.5 + 0.5 * snoise(vec4(p * vec3(1.6, 2.6, 1.6), t / SYSTEM_LIFE));
  float front = 1.0 - abs(snoise(vec4(p * vec3(1.8, 3.2, 1.8) + 5.3, t / FRONT_LIFE)));
  front *= front * front;
  // The equator's band is broken into clusters, not a ring.
  float coverage = 0.31 + 0.16 * band * (0.3 + 0.7 * systems) - 0.22 * subtropics + middle * (0.18 * systems + 0.4 * front) + 0.2 * systems + 0.15 * uStress;
  coverage = clamp(coverage, 0.0, 1.0);

  // The shape: Perlin-Worley, stretched a little along the latitude lines, kept where the
  // coverage allows, then eroded at its edges.
  vec3 q = p * vec3(1.0, 1.5, 1.0);
  float perlin = 0.55 * snoise(vec4(q * 3.0, t / MASS_LIFE)) + 0.3 * snoise(vec4(q * 6.5, t / CLUSTER_LIFE));
  if (fine) perlin += 0.15 * snoise(vec4(q * 14.0, t / SMALL_LIFE));
  perlin = 0.5 + 0.5 * perlin;
  // Dilated by the cells (by about their average, for the cheap one).
  float worley = fine ? 0.72 * cells(q * 5.0, CLUSTER_LIFE) + 0.28 * cells(q * 12.0, SMALL_LIFE) : 0.5;
  float shape = remap(perlin, 0.0, 1.0, worley * 0.65, 1.0);
  float density = clamp(remap(shape, 1.0 - coverage, 1.0, 0.0, 1.0), 0.0, 1.0) * coverage;
  // Eroded between the fine cells, and only where the cloud is thin, so its edges break into
  // billows and wisps while its body stays whole.
  if (fine) {
    float detail = cells(q * 30.0, SMALL_LIFE);
    density = clamp(remap(density, (1.0 - detail) * 0.35 * (1.0 - density), 1.0, 0.0, 1.0), 0.0, 1.0);
  }
  return clamp(density * 1.25, 0.0, 1.0);
}
float clouds(vec3 n) {
  return cloudDensity(cloudPlace(n), n.y, true);
}
`;

/**
 * The surface for the motes and the ground: a sphere, moved by the shared effects. The motes rise
 * off the clouds, the more the thicker they are (orbMoteWhere), rather than off wave tips, which a
 * planet doesn't have.
 */
const SURFACE = /* glsl */ `
float earthRadius(vec3 n) {
  return (${RADIUS.toFixed(3)} + 0.1 * shock(n) + 0.6 * ferro(n)) * squash(n);
}
float orbSurface(vec3 n) {
  return earthRadius(normalize(n));
}
${CLOUDS}
float orbMoteWhere(vec3 n) {
  return smoothstep(0.25, 0.75, clouds(normalize(n)));
}
`;

const BODY_VERTEX = /* glsl */ `
uniform float uTime;
uniform float uStress;
${NOISE}
${RIPPLE}
${FERRO}
${SURFACE}
varying vec3 vDir;
varying vec3 vNormal;
varying vec3 vViewPos;
vec3 earthPoint(vec3 n) {
  n = normalize(n);
  return n * earthRadius(n);
}
void main() {
  // Normals from the moved surface, by finite differences, so the light follows the effects.
  vec3 n = normalize(position);
  vec3 a = normalize(cross(n, abs(n.y) < 0.99 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
  vec3 b = cross(n, a);
  vec3 p = earthPoint(n);
  vec3 surf = normalize(cross(earthPoint(n + a * 0.004) - p, earthPoint(n + b * 0.004) - p));
  if (dot(surf, n) < 0.0) surf = -surf;
  vDir = n;
  vNormal = normalize(normalMatrix * surf);
  vec4 view = modelViewMatrix * vec4(p, 1.0);
  vViewPos = view.xyz;
  gl_Position = projectionMatrix * view;
}
`;

const BODY_FRAGMENT = /* glsl */ `
uniform float uTime;
uniform float uStress;
uniform float uClock;
uniform float uReady;
uniform samplerCube uColorMap;
uniform samplerCube uReliefMap;
uniform sampler2D uLights;
uniform vec3 uSunEarth;
uniform mat3 normalMatrix;
${NOISE}
${CLOUDS}
varying vec3 vDir;
varying vec3 vNormal;
varying vec3 vViewPos;
vec3 toLinear(vec3 c) { return pow(c, vec3(2.2)); }
vec3 toScreen(vec3 c) { return pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2)); }
void main() {
  vec3 d = normalize(vDir);
  vec3 N = normalize(vNormal);
  vec3 V = normalize(-vViewPos);
  // The sun, from the model's own space into the view, so day and night turn with her.
  vec3 L = normalize(normalMatrix * uSunEarth);
  vec3 raw = textureCube(uColorMap, d).rgb;
  vec3 albedo = toLinear(raw);
  // The oceans, by their color: blue well above red and green, and not ice.
  float water = smoothstep(0.03, 0.1, raw.b - 0.9 * max(raw.r, raw.g)) * (1.0 - smoothstep(0.5, 0.7, raw.r));
  // The relief: how far the baked normal leans off the plain sphere, added to the moved surface's.
  vec3 relief = textureCube(uReliefMap, d).xyz * 2.0 - 1.0;
  vec3 lean = relief - d * dot(relief, d);
  vec3 Nr = normalize(N + normalMatrix * lean * 1.6 * (1.0 - water));

  float sun = dot(N, L);
  // Day, with a soft twilight a few degrees either side of the terminator.
  float day = smoothstep(-0.1, 0.12, sun);
  // The sun on the ground, wrapped a little so the terminator is soft; faint light on the night side.
  float lit = max((dot(Nr, L) + 0.08) / 1.08, 0.0) * day;
  // At night, almost nothing: from orbit the night side is near black.
  vec3 col = albedo * (0.006 + 1.25 * lit);
  // The oceans: the sunglint, as seen from orbit, a broad faint brightening of the water where it
  // faces halfway between the sun and you, its waves spreading the sun out rather than mirroring it.
  vec3 H = normalize(L + V);
  col += vec3(0.75, 0.82, 0.9) * 0.035 * pow(max(dot(N, H), 0.0), 6.0) * water * day;

  // The night as satellites see it (NASA's Black Marble): the land faintly moonlit and the cities
  // lit, coming on as the sun goes down. Read by longitude and latitude, its gradients taken from
  // a copy of the longitude that wraps on the far side, so the date line, where the map's two edges
  // meet, doesn't draw as a seam. The clouds over them, drawn next, dim or hide them.
  vec2 ll = vec2(atan(-d.x, -d.z) / 6.2831853 + 0.5, asin(clamp(d.y, -1.0, 1.0)) / 3.1415927 + 0.5);
  float wrapped = fract(ll.x + 0.5);
  vec2 dx = dFdx(ll);
  vec2 dy = dFdy(ll);
  float dxWrapped = dFdx(wrapped);
  float dyWrapped = dFdy(wrapped);
  if (abs(dxWrapped) + abs(dyWrapped) < abs(dx.x) + abs(dy.x)) {
    dx.x = dxWrapped;
    dy.x = dyWrapped;
  }
  vec3 night = toLinear(textureGrad(uLights, ll, dx, dy).rgb);
  // The cities a little brighter than the map has them, against the dark around them.
  night *= 1.0 + 2.0 * smoothstep(0.03, 0.3, dot(night, vec3(0.2126, 0.7152, 0.0722)));
  col += night * (1.0 - smoothstep(-0.12, 0.02, sun));

  // The clouds. How much of what's under them shows is Beer's law: thin cloud is see-through,
  // thick cloud solid. A little way toward the sun: the cloud that shadows the ground here, and
  // whether this is a cloud top's sunny side or its shaded one.
  vec3 sunHere = uSunEarth;
  vec3 place = cloudPlace(d);
  // A little way toward the sun, in the weather: the winds and eddies carry a point and its neighbor
  // alike, so it's the same place, nudged that way.
  vec3 sunward = normalize(place + windTurn(sunHere, d.y) * 0.012);
  // Deserts, by their color (light, and warm rather than green or white), stay mostly clear.
  float desert = smoothstep(0.06, 0.18, raw.r - raw.b) * smoothstep(0.35, 0.55, raw.r) * (1.0 - water);
  float clear = 1.0 - 0.75 * desert;
  float cloud = cloudDensity(place, d.y, true) * clear;
  float toward = cloudDensity(sunward, d.y, false) * clear;
  col *= 1.0 - 0.55 * (1.0 - exp(-4.0 * toward)) * day;
  float alpha = 1.0 - exp(-4.0 * cloud);
  // Thick cloud scatters more light back out than thin (the powder term), and a top's side away from
  // the sun is in its own shade.
  float powder = 1.0 - exp(-8.0 * cloud);
  float lee = clamp((toward - cloudDensity(place, d.y, false) * clear) * 2.5, 0.0, 1.0);
  // Near the day's edge the sunlight on them reddens, as it comes through more air.
  vec3 sunlight = mix(vec3(1.0, 0.6, 0.36), vec3(1.0), smoothstep(-0.02, 0.35, sun));
  float storm = smoothstep(0.5, 1.0, uStress);
  vec3 cloudColor = mix(vec3(1.0), vec3(0.74, 0.76, 0.83), storm * smoothstep(0.5, 1.0, cloud));
  vec3 cloudLit = cloudColor * (0.004 + 1.1 * sunlight * max((sun + 0.15) / 1.15, 0.0) * day * (0.6 + 0.4 * powder) * (1.0 - 0.4 * lee));
  col = mix(col, cloudLit, alpha);
#ifndef STILL
  // Lightning in the thickest storm cloud under high stress: now and then a patch of it flashes.
  vec3 cell = floor(d * 18.0);
  float roll = fract(sin(dot(cell, vec3(12.9898, 78.233, 37.719)) + floor(uClock * 6.0) * 17.13) * 43758.5453);
  float flash = step(0.996, roll) * smoothstep(0.5, 0.0, length(fract(d * 18.0) - 0.5));
  col += vec3(0.75, 0.8, 1.0) * 0.9 * flash * smoothstep(0.7, 1.0, uStress) * smoothstep(0.7, 0.95, cloud);
#endif

  // The air: a blue haze over the disc, and thicker toward the edge, where it warms toward amber
  // under stress. Lit on the sun's side.
  float facing = clamp(dot(N, V), 0.0, 1.0);
  float rim = pow(1.0 - facing, 2.6);
  vec3 blue = vec3(0.16, 0.42, 1.0);
  vec3 edgeSky = mix(blue, vec3(1.0, 0.45, 0.16), smoothstep(0.3, 1.0, uStress));
  float airLit = smoothstep(-0.35, 0.5, sun);
  col = mix(col, blue * (0.15 + 0.9 * airLit), 0.07 * mix(0.25, 1.0, airLit));
  col = mix(col, edgeSky * (0.15 + 0.9 * airLit), clamp(0.85 * rim, 0.0, 1.0) * mix(0.25, 1.0, airLit));

  gl_FragColor = vec4(toScreen(col), uReady);
}
`;

/** The glow past the planet's edge: a camera-facing disc behind it, brightest on the sun's side. */
const HALO_VERTEX = /* glsl */ `
uniform vec3 uSunEarth;
varying vec2 vUv;
varying vec3 vSun;
void main() {
  vUv = position.xy;
  vSun = normalize(mat3(modelViewMatrix) * uSunEarth);
  vec4 center = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  gl_Position = projectionMatrix * (center + vec4(position.xy, 0.0, 0.0));
}
`;

const HALO_FRAGMENT = /* glsl */ `
uniform float uStress;
uniform float uReady;
varying vec2 vUv;
varying vec3 vSun;
void main() {
  float r = length(vUv) / ${RADIUS.toFixed(3)};
  float glow = exp(-max(r - 1.0, 0.0) * 9.0) * smoothstep(0.9, 1.0, r);
  // Brightest on the sun's side; with the sun behind her, the air all round her edge lights up.
  float lit = 0.25 + 0.75 * smoothstep(-0.5, 0.8, dot(normalize(vUv), normalize(vSun.xy + vec2(1e-5))));
  lit = max(lit, 0.85 * smoothstep(0.0, -0.9, vSun.z));
  vec3 color = mix(vec3(0.45, 0.7, 1.0), vec3(1.0, 0.68, 0.42), smoothstep(0.3, 1.0, uStress));
  gl_FragColor = vec4(color, glow * lit * 0.6 * uReady);
}
`;

const BAKE_VERTEX = /* glsl */ `
varying vec2 vUv;
varying vec3 vPos;
varying vec3 vNormal;
void main() {
  vUv = uv;
  vec4 world = modelMatrix * vec4(position, 1.0);
  vPos = world.xyz;
  vNormal = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

/** The color map as it is, byte for byte (the orb's shader turns it to linear itself). */
const BAKE_COLOR = /* glsl */ `
uniform sampler2D uMap;
varying vec2 vUv;
void main() {
  gl_FragColor = vec4(texture2D(uMap, vUv).rgb, 1.0);
}
`;

/**
 * The relief: the normal map's normal in the model's own space, packed into a color. Its tangent
 * frame comes from the screen-space change in position and uv, as three.js builds it for a model
 * without tangents; seen from inside the sphere, the screen's handedness is the other way round,
 * so the frame is turned back.
 */
const BAKE_RELIEF = /* glsl */ `
uniform sampler2D uNormalMap;
uniform vec2 uNormalScale;
varying vec2 vUv;
varying vec3 vPos;
varying vec3 vNormal;
void main() {
  vec3 N = normalize(vNormal);
  vec3 q0 = dFdx(vPos);
  vec3 q1 = dFdy(vPos);
  vec2 st0 = dFdx(vUv);
  vec2 st1 = dFdy(vUv);
  vec3 q1perp = cross(q1, N);
  vec3 q0perp = cross(N, q0);
  vec3 T = q1perp * st0.x + q0perp * st1.x;
  vec3 B = q1perp * st0.y + q0perp * st1.y;
  float size = max(dot(T, T), dot(B, B));
  float scale = size == 0.0 ? 0.0 : -inversesqrt(size);
  vec3 m = texture2D(uNormalMap, vUv).xyz * 2.0 - 1.0;
  m.xy *= uNormalScale;
  gl_FragColor = vec4(normalize(T * scale * m.x + B * scale * m.y + N * m.z) * 0.5 + 0.5, 1.0);
}
`;

/**
 * Loads the model and bakes its maps into cube maps by direction: a cube camera at its center
 * draws the inside of its sphere, once with the color map and once with the relief. Sampled by
 * direction, they fit any sphere, with the model's own mapping and no seams of its own. Null when
 * the orb was put away while the model loaded (its renderer may be gone).
 */
async function bakeEarth(renderer: THREE.WebGLRenderer, cancelled: () => boolean) {
  const { GLTFLoader } = await import("three/examples/jsm/loaders/GLTFLoader.js");
  const gltf = await new GLTFLoader().loadAsync(earthUrl);
  const meshes: THREE.Mesh[] = [];
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
  });
  const mesh = meshes[0];
  if (!mesh) throw new Error("The Earth model has no mesh");
  const source = mesh.material as THREE.MeshStandardMaterial;
  const put = () => {
    mesh.geometry.dispose();
    source.map?.dispose();
    source.normalMap?.dispose();
    source.dispose();
  };
  if (cancelled()) {
    put();
    return null;
  }
  if (!source.map || !source.normalMap) throw new Error("The Earth model is missing its maps");
  // Read as stored, without mipmaps: the cube faces take the maps at about their own size.
  for (const map of [source.map, source.normalMap]) {
    map.colorSpace = THREE.NoColorSpace;
    map.generateMipmaps = false;
    map.minFilter = THREE.LinearFilter;
    map.needsUpdate = true;
  }
  const colorMaterial = new THREE.ShaderMaterial({ vertexShader: BAKE_VERTEX, fragmentShader: BAKE_COLOR, uniforms: { uMap: { value: source.map } }, side: THREE.BackSide });
  const reliefMaterial = new THREE.ShaderMaterial({
    vertexShader: BAKE_VERTEX,
    fragmentShader: BAKE_RELIEF,
    uniforms: { uNormalMap: { value: source.normalMap }, uNormalScale: { value: source.normalScale.clone() } },
    side: THREE.BackSide,
  });
  const inside = new THREE.Mesh(mesh.geometry, colorMaterial);
  inside.matrixAutoUpdate = false;
  inside.matrix.copy(mesh.matrixWorld);
  const scene = new THREE.Scene();
  scene.add(inside);
  const size = new THREE.Sphere();
  mesh.geometry.computeBoundingSphere();
  size.copy(mesh.geometry.boundingSphere!).applyMatrix4(mesh.matrixWorld);
  const bake = (resolution: number) => {
    const target = new THREE.WebGLCubeRenderTarget(resolution, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
    new THREE.CubeCamera(size.radius * 0.01, size.radius * 4, target).update(renderer, scene);
    return target;
  };
  const color = bake(512);
  inside.material = reliefMaterial;
  const relief = bake(256);
  put();
  colorMaterial.dispose();
  reliefMaterial.dispose();
  return { color, relief };
}

export function buildEarthOrb(uniforms: OrbUniforms, renderer: THREE.WebGLRenderer) {
  // The weather's own clock, faster under stress (see update). Added to the shared uniforms so the
  // motes, which read the clouds, have it too. Each launch starts at a different point in it.
  const clouds = { uCloudTime: { value: 20 + Math.random() * 200 } };
  Object.assign(uniforms, clouds);
  // No lightning with reduced motion, as it flashes, and the weather slows as the other looks do.
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const group = new THREE.Group();
  const shared = {
    ...uniforms,
    ...clouds,
    uReady: { value: 0 },
    uSunEarth: { value: sunNow() },
    uColorMap: { value: null as THREE.Texture | null },
    uReliefMap: { value: null as THREE.Texture | null },
    uLights: { value: null as THREE.Texture | null },
  };

  const haloGeometry = new THREE.PlaneGeometry(RADIUS * 3, RADIUS * 3);
  const haloMaterial = new THREE.ShaderMaterial({ vertexShader: HALO_VERTEX, fragmentShader: HALO_FRAGMENT, uniforms: shared, transparent: true, depthWrite: false });
  const halo = new THREE.Mesh(haloGeometry, haloMaterial);
  halo.renderOrder = -1;
  halo.frustumCulled = false;

  const bodyGeometry = new THREE.IcosahedronGeometry(1, 96);
  const bodyMaterial = new THREE.ShaderMaterial({ vertexShader: BODY_VERTEX, fragmentShader: BODY_FRAGMENT, uniforms: shared, transparent: true, defines: still ? { STILL: "" } : {} });
  const body = new THREE.Mesh(bodyGeometry, bodyMaterial);
  halo.visible = body.visible = false;
  group.add(halo, body);

  let disposed = false;
  let sunAge = 0;
  let maps: Awaited<ReturnType<typeof bakeEarth>> | null = null;
  let lights: THREE.Texture | null = null;
  const ready = Promise.all([bakeEarth(renderer, () => disposed), new THREE.TextureLoader().loadAsync(lightsUrl)]).then(
    ([baked, night]) => {
      if (!baked || disposed) {
        night.dispose();
        baked?.color.dispose();
        baked?.relief.dispose();
        return;
      }
      maps = baked;
      // Read as stored (the shader turns it to linear), wrapping round at the date line.
      night.colorSpace = THREE.NoColorSpace;
      night.wrapS = THREE.RepeatWrapping;
      night.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
      night.needsUpdate = true;
      lights = night;
      shared.uColorMap.value = baked.color.texture;
      shared.uReliefMap.value = baked.relief.texture;
      shared.uLights.value = night;
      halo.visible = body.visible = true;
    },
    (error) => console.error("Couldn't load Gaia's model", error),
  );

  return {
    group,
    surface: SURFACE,
    // Motes rise off the clouds, not wave tips (see SURFACE), and drift up like vapor.
    moteWhere: true,
    moteGap: [0.03, 0.22] as [number, number],
    /** Settles once the model is loaded and baked (or failed to). */
    ready,
    update: (dt: number) => {
      sunAge += dt;
      if (sunAge >= SUN_EVERY) {
        sunAge = 0;
        shared.uSunEarth.value.copy(sunNow());
      }
      // Stepped rather than taken from the orb's time times a speed, so a change in stress (or a
      // finished task's burst) changes how fast the weather moves, not where it is.
      clouds.uCloudTime.value += dt * mix(0.09, 0.3, uniforms.uStress.value) * (still ? 0.2 : 1) * weatherBurst(uniforms.uRippleAge.value);
      if (body.visible) shared.uReady.value = Math.min(1, shared.uReady.value + dt * 1.5);
    },
    dispose: () => {
      disposed = true;
      haloGeometry.dispose();
      haloMaterial.dispose();
      bodyGeometry.dispose();
      bodyMaterial.dispose();
      maps?.color.dispose();
      maps?.relief.dispose();
      lights?.dispose();
    },
  };
}
