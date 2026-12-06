/**
 * Nyx: a dark glass ball that looks down hyperspace, purple clouds streaming out of a dark vanishing
 * point at the ball's middle, its walls at the rim. The tunnel is drawn in the
 * glass's own shader, bent like a lens toward the edge, so the shared effects (an update's hit, a
 * finished task's ripple, the spikes) move the glass and bend the tunnel with it. Under stress she
 * falls faster, and her clouds warm toward magenta.
 */
import * as THREE from "three";
import { NOISE } from "./orbNoise";
import { FERRO, RIPPLE, type OrbUniforms } from "./orbEffects";

/** The ball's radius, as the other looks'. */
const BALL = 1.05;

/** The tunnel, as GLSL; include it after NOISE. */
const HYPERSPACE = /* glsl */ `
float hyperspaceFbm(vec3 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * snoise(p);
    p = p * 2.03 + vec3(1.7, 9.2, 3.1);
    a *= 0.5;
  }
  return v;
}
// The tunnel's light at p: its vanishing point at the origin, its walls about 1 out, \`travel\` how
// far down it has fallen. \`cloud\` is the clouds' noise there, about -0.6 to 0.6.
vec3 hyperspace(vec2 p, float travel, float stress, out float cloud) {
  float r = length(p);
  float a = atan(p.y, p.x);
  // Down a tube: depth falls off with the distance from its far end, and moving along it carries
  // the clouds out from the middle. Round the tube by cos and sin, so there's no seam.
  float depth = 0.65 / max(r, 0.03);
  float z = depth - travel;
  float swirl = a + depth * 0.16;
  vec3 q = vec3(cos(swirl) * 1.5, sin(swirl) * 1.5, z * 0.85);
  cloud = hyperspaceFbm(q + vec3(0.0, 0.0, hyperspaceFbm(q * 1.3 + 4.0) * 0.9));
  float wisps = smoothstep(-0.2, 0.75, cloud);
  float hue = smoothstep(-0.35, 0.45, hyperspaceFbm(q * 0.45 + 11.0));
  vec3 deep = vec3(0.004, 0.003, 0.016);
  vec3 blue = vec3(0.025, 0.045, 0.15);
  vec3 violet = vec3(0.095, 0.035, 0.17);
  vec3 col = mix(deep, mix(blue, violet, hue), wisps);
  // The far end dark, a small hole, the walls brighter as they pass close.
  col *= mix(0.2, 1.0, smoothstep(0.015, 0.16, r)) * mix(1.0, 1.45, smoothstep(0.2, 0.8, r));
  return mix(col, col * vec3(1.9, 0.6, 0.95), stress * 0.75);
}
`;

/** How fast she falls down the tunnel, in its own units a second: faster under stress, slow for reduced motion. */
const fallSpeed = (stress: number, still: boolean) => (0.2 + 0.55 * stress) * (still ? 0.2 : 1);

/** The glass's surface, moved by the shared effects, for its own shape and the motes'. */
const SURFACE = /* glsl */ `
float ballRadius(vec3 n) {
  return (${BALL.toFixed(3)} + 0.1 * shock(n) + 0.05 * ripple(n) + 0.6 * ferro(n)) * squash(n);
}
float orbSurface(vec3 n) {
  return ballRadius(normalize(n));
}
// Working, motes rise off patches of the glass that drift slowly round it.
float orbMoteWhere(vec3 n) {
  return smoothstep(0.2, 0.75, snoise(normalize(n) * 1.8 + vec3(0.0, uClock * 0.04, 0.0)) * 0.5 + 0.5);
}
`;

const VERTEX = /* glsl */ `
uniform float uTime;
uniform float uStress;
${NOISE}
${RIPPLE}
${FERRO}
${SURFACE}
varying vec3 vNormal;
varying vec3 vViewPos;
vec3 ballPoint(vec3 n) {
  n = normalize(n);
  return n * ballRadius(n);
}
void main() {
  // Normals from the moved surface, by finite differences, so the lens follows the effects.
  vec3 n = normalize(position);
  vec3 a = normalize(cross(n, abs(n.y) < 0.99 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
  vec3 b = cross(n, a);
  vec3 p = ballPoint(n);
  vec3 surf = normalize(cross(ballPoint(n + a * 0.004) - p, ballPoint(n + b * 0.004) - p));
  if (dot(surf, n) < 0.0) surf = -surf;
  vNormal = normalize(normalMatrix * surf);
  vec4 view = modelViewMatrix * vec4(p, 1.0);
  vViewPos = view.xyz;
  gl_Position = projectionMatrix * view;
}
`;

const FRAGMENT = /* glsl */ `
uniform float uStress;
uniform float uTravel;
varying vec3 vNormal;
varying vec3 vViewPos;
${NOISE}
${HYPERSPACE}
// ACES's filmic curve (Narkowicz's fit), so the light rolls off instead of clipping.
vec3 filmic(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}
void main() {
  vec3 N = normalize(vNormal);
  vec3 V = normalize(-vViewPos);
  float edge = 1.0 - clamp(dot(N, V), 0.0, 1.0);
  // Down the tunnel through the glass, bent like a lens toward its edge and darker there, as through
  // thicker glass.
  float cloud;
  vec3 col = hyperspace(N.xy * (1.0 - 0.185 * pow(edge, 1.6)), uTravel, uStress, cloud) * mix(1.0, 0.5, edge * edge);
  // Its own reflections: a dim sky toward its edge, a sharp highlight, and a window's light that
  // fades out from its middle, so it reads as a sheen on the glass rather than a disc in it.
  vec3 R = reflect(-V, N);
  float fres = 0.04 + 0.96 * pow(edge, 5.0);
  col += mix(vec3(0.02, 0.015, 0.05), vec3(0.4, 0.5, 0.85), smoothstep(-0.2, 0.9, R.y)) * fres * 0.55;
  col += vec3(1.0) * pow(max(dot(R, normalize(vec3(-0.45, 0.65, 0.6))), 0.0), 140.0) * 1.4;
  col += vec3(0.75, 0.85, 1.0) * pow(smoothstep(0.86, 0.995, dot(R, normalize(vec3(-0.5, 0.55, 0.65)))), 2.0) * 0.07;
  col += vec3(0.3, 0.45, 1.0) * pow(edge, 8.0) * 0.5;
  gl_FragColor = vec4(pow(filmic(col), vec3(1.0 / 2.2)), 1.0);
}
`;

export function buildWarpOrb(uniforms: OrbUniforms) {
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const travel = { value: Math.random() * 50 };
  const geometry = new THREE.IcosahedronGeometry(1, 64);
  const material = new THREE.ShaderMaterial({ vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms: { ...uniforms, uTravel: travel } });
  const group = new THREE.Group();
  group.add(new THREE.Mesh(geometry, material));
  return {
    group,
    surface: SURFACE,
    // A smooth ball has no wave tips: its motes rise off drifting patches of the glass instead.
    moteWhere: true,
    moteGap: [0.03, 0.2] as [number, number],
    update: (dt: number) => {
      // Stepped, so a change in stress changes how fast she falls, not where she is.
      travel.value += dt * fallSpeed(uniforms.uStress.value, still);
    },
    dispose: () => {
      geometry.dispose();
      material.dispose();
    },
  };
}
