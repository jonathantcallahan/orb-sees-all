/**
 * Oren: a soap bubble.
 *
 * A bubble is a film of soapy water a few hundred nanometers thick, so what you see is almost all
 * light bouncing off it: the sky reflected, and colors from thin-film interference, where light
 * reflecting off the film's front and back surfaces adds up or cancels depending on how thick the
 * film is there. MeshPhysicalMaterial models that interference (iridescence); here the film's
 * thickness isn't fixed but swirls slowly across the surface, as the soap drains and eddies in a
 * real bubble, so the colors move in bands. A bubble is nearly all reflection, so each pixel is
 * as opaque as the light it reflects: where it reflects little it's clear and the page shows
 * through, in light theme or dark, and it shows more toward the edges, where it reflects more
 * (Fresnel), with a faint edge so it still reads against a white page.
 *
 * Its shape is a rounded bubble that wobbles gently and slowly, more so under stress (close to a
 * real bubble's wobble, well short of the other orbs' molten lobes), and still takes the shared
 * ripples and ferrofluid spikes, so it reacts like the other orbs.
 */
import * as THREE from "three";
import { NOISE } from "./orbNoise";
import { FERRO, RIPPLE, type OrbUniforms } from "./orbEffects";
import { isDark, type Theme } from "../theme";

/** The bubble's radius at a direction: round, with a slow wobble, ripples and spikes. Also the particles' surface. */
export const BUBBLE_SURFACE = /* glsl */ `
float bubbleRadius(vec3 n, float t) {
  // Close to a bubble's gentle wobble: small, and slow.
  float wobble = snoise(n * 0.75 + vec3(t * 0.15, t * 0.1, -t * 0.125)) * mix(0.09, 0.14, uStress);
  float sway = sin(dot(n, vec3(0.0, 1.0, 0.3)) * 2.0 + t * 0.45) * 0.03;
  return (1.12 + wobble + sway + 0.14 * ripple(n) + 0.1 * shock(n) + 0.6 * ferro(n)) * squash(n);
}
float orbSurface(vec3 n) {
  return bubbleRadius(normalize(n), uTime);
}
`;

const BUBBLE_SHAPE = /* glsl */ `
uniform float uTime;
uniform float uStress;
${NOISE}
${RIPPLE}
${FERRO}
${BUBBLE_SURFACE}
varying vec3 vBubbleDir;
varying float vBubbleHeight;
vec3 bubblePoint(vec3 n) {
  n = normalize(n);
  return n * bubbleRadius(n, uTime);
}
`;

const BUBBLE_NORMAL = /* glsl */ `
vec3 bN = normalize(normal);
vec3 bA = normalize(cross(bN, abs(bN.y) < 0.99 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
vec3 bB = cross(bN, bA);
vec3 bPos = bubblePoint(bN);
vec3 objectNormal = normalize(cross(bubblePoint(bN + bA * 0.004) - bPos, bubblePoint(bN + bB * 0.004) - bPos));
if (dot(objectNormal, bN) < 0.0) objectNormal = -objectNormal;
vBubbleDir = bN;
// How high up the bubble this is in the world, -1 to 1, whichever way the orb has turned: the film drains downward.
vBubbleHeight = normalize(mat3(modelMatrix) * bN).y;
`;

/**
 * The film's thickness, which sets its colors. Gravity drains a bubble's film downward, so it's
 * thinnest at the top and thickest at the bottom, and its colors lie in bands by height: pale
 * pastels low down, where it's about a micron thick, then stronger colors in bands about 200 nm
 * apart, vivid near the top. Swirls in the film, slowly turning, break the bands up, and where they
 * thin the top enough it reaches black film, too thin to reflect at all.
 */
const FILM_THICKNESS = /* glsl */ `
#include <lights_physical_fragment>
#ifdef USE_IRIDESCENCE
{
  vec3 p = normalize(vBubbleDir);
  float t = uClock * 0.05;
  vec3 q = vec3(snoise(p * 1.4 + vec3(t, 0.0, 0.0)), snoise(p * 1.4 + vec3(4.2, t, 1.3)), snoise(p * 1.4 + vec3(-2.7, 2.1, t)));
  float swirl = snoise(p * 0.8 + q * 0.5 + vec3(0.0, -t * 1.6, 0.0));
  float up = vBubbleHeight * 0.5 + 0.5;
  material.iridescenceThickness = max(mix(1100.0, 160.0, pow(up, 0.8)) + swirl * 140.0, 0.0);
}
#endif
`;

/**
 * How the film lays over the page. On a dark page a bubble shows as light: its highlights and tints,
 * as opaque as they are bright, with the sky's dim, even reflection taken out so the body stays
 * clear. On a light page it's clear too: only the film's colors show, as a tint strongest toward the
 * rim, with the light as a glint and a fine edge in the film's colors. Its neutral gray
 * reflection is left out there, since over a light page it could only gray it. Color goes out
 * premultiplied either way.
 */
const FILM_LIGHT = /* glsl */ `
if (uLightPage > 0.5) {
  float facing = clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0);
  float fres = pow(1.0 - facing, 2.2);
  // The reflection split into its color (brightest channel at 1) and how bright it is. Its neutral
  // part, the sky's even gray, is left out: laid over a light page it would only gray it.
  float peak = max(outgoingLight.r, max(outgoingLight.g, outgoingLight.b));
  vec3 hue = outgoingLight / max(peak, 1e-4);
  float chroma = (1.0 - min(hue.r, min(hue.g, hue.b))) * smoothstep(0.04, 0.2, peak);
  // The film's color as a tint over the page, faint across the body and strongest toward the rim.
  // Kept see-through: a film's colors are a faint wash, never a solid patch.
  float tint = clamp(chroma * (0.27 + 0.85 * fres), 0.0, 0.5);
  // The light, as a glint brighter than the page.
  float glint = smoothstep(0.8, 1.2, peak) * 0.55;
  // A fine edge in the film's own color, so the bubble keeps its outline on a white page.
  float edge = 0.26 * pow(1.0 - facing, 6.0);
  // Layered edge, then tint, then glints, each "over" the last, in premultiplied color. It's
  // composed in display (sRGB) color and handed back linear, since the output step that follows
  // encodes it: encoding a color already scaled by its opacity would brighten a faint tint past
  // the page, and darken it once the opacity grows.
  vec3 shown = sRGBTransferOETF(vec4(hue, 1.0)).rgb;
  vec3 c = shown * 0.72 * edge;
  float a = edge;
  c = shown * tint + c * (1.0 - tint);
  a = tint + a * (1.0 - tint);
  c = vec3(glint) + c * (1.0 - glint);
  a = glint + a * (1.0 - glint);
  gl_FragColor = vec4(sRGBTransferEOTF(vec4(c, 1.0)).rgb, a);
} else {
  float facing = clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0);
  float rim = pow(1.0 - facing, 1.8);
  // The sky's dim, even reflection is taken out, so only highlights and tints remain: the body
  // stays clear over a white page as well as a dark one.
  vec3 light = max(outgoingLight * (0.22 + 1.2 * rim) - vec3(0.07), vec3(0.0));
  float bright = clamp(max(light.r, max(light.g, light.b)), 0.0, 1.0);
  // Kept see-through, the glints too: a film's colors are a wash over the page, never a solid patch.
  vec3 film = min(light, vec3(bright)) * 0.4;
  float la = bright * 0.4;
  // A fine neutral-gray edge: a dark line on a white page, a light one on a dark page.
  float edge = 0.32 * pow(1.0 - facing, 5.0);
  float a = clamp(la + edge * (1.0 - la), 0.0, 1.0);
  gl_FragColor = vec4(film + vec3(0.5) * edge * (1.0 - la), a);
}
`;

/** Where the light comes from: high on the left, a little in front, so its glint sits upper left. */
const LIGHT_DIR = new THREE.Vector3(-0.55, 0.65, 0.55).normalize();

/**
 * What the bubble reflects: natural light, as from an overcast sky or a big window far away. One
 * broad, soft-edged light, a sky that's brighter above than below, and nothing else, so the bubble
 * shows one soft glint instead of a room's many lights.
 */
function naturalLight(): THREE.Scene {
  const scene = new THREE.Scene();
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: { uLight: { value: LIGHT_DIR } },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uLight;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float toward = dot(d, uLight);
        // The sky: dim below, brighter above, and gray, so it tints only through the film.
        vec3 sky = mix(vec3(0.06), vec3(0.45), smoothstep(-0.35, 0.85, d.y));
        // The light: a broad disc with a soft edge, and a wide glow around it.
        float disc = smoothstep(0.9, 0.985, toward);
        float glow = pow(max(toward, 0.0), 5.0);
        gl_FragColor = vec4(sky + vec3(1.0, 0.98, 0.94) * (34.0 * disc + 1.1 * glow), 1.0);
      }
    `,
  });
  scene.add(new THREE.Mesh(new THREE.SphereGeometry(10, 64, 32), material));
  return scene;
}

export function buildOrenOrb(uniforms: OrbUniforms, renderer: THREE.WebGLRenderer) {
  // Which theme the page is in, followed as it changes (Settings, or macOS when matching it).
  const lightPage = { value: 0 };
  const scheme = window.matchMedia("(prefers-color-scheme: dark)");
  const readTheme = () => {
    lightPage.value = isDark((document.documentElement.dataset.theme as Theme) ?? "system") ? 0 : 1;
  };
  readTheme();
  scheme.addEventListener("change", readTheme);
  const themeObserver = new MutationObserver(readTheme);
  themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

  const geometry = new THREE.IcosahedronGeometry(1, 128);
  const material = new THREE.MeshPhysicalMaterial({
    // A film has no body color of its own: all it shows is what it reflects.
    color: new THREE.Color(0, 0, 0),
    metalness: 0,
    roughness: 0.0,
    // What's behind the film: air, since a bubble is a film of water between air outside and in. Both
    // of its surfaces then reflect, and their reflections interfere, which is what colors it.
    ior: 1.0,
    specularIntensity: 1,
    iridescence: 1,
    iridescenceIOR: 1.33,
    iridescenceThicknessRange: [0, 1200],
    envMapIntensity: 1.3,
    transparent: true,
    // Premultiplied "over": the shader writes color already scaled by its opacity.
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.OneFactor,
    blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      uTime: uniforms.uTime,
      uStress: uniforms.uStress,
      uRippleAge: uniforms.uRippleAge,
      uShockAge: uniforms.uShockAge,
      uShockDir: uniforms.uShockDir,
      uSquash: uniforms.uSquash,
      uRippleOrigin: uniforms.uRippleOrigin,
      uSpike: uniforms.uSpike,
      uSpikeDir: uniforms.uSpikeDir,
      uClock: uniforms.uClock,
      uLightPage: lightPage,
    });
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\n${BUBBLE_SHAPE}`)
      .replace("#include <beginnormal_vertex>", BUBBLE_NORMAL)
      .replace("#include <begin_vertex>", "vec3 transformed = bPos;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nuniform float uClock;\nuniform float uLightPage;\nvarying vec3 vBubbleDir;\nvarying float vBubbleHeight;\n${NOISE}`)
      .replace("#include <lights_physical_fragment>", FILM_THICKNESS)
      .replace("#include <opaque_fragment>", FILM_LIGHT);
  };
  const group = new THREE.Group();
  group.add(new THREE.Mesh(geometry, material));

  // Natural light: a bubble shows what it reflects, so it's lit by one soft, distant light.
  const pmrem = new THREE.PMREMGenerator(renderer);
  const sky = naturalLight();
  const environment = pmrem.fromScene(sky, 0.04).texture;
  pmrem.dispose();
  sky.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      o.geometry.dispose();
      (o.material as THREE.Material).dispose();
    }
  });

  return {
    group,
    environment,
    surface: BUBBLE_SURFACE,
    dispose: () => {
      scheme.removeEventListener("change", readTheme);
      themeObserver.disconnect();
      geometry.dispose();
      material.dispose();
      environment.dispose();
    },
  };
}
