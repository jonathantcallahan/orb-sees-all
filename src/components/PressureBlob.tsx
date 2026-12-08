import { useEffect, useRef } from "react";
import * as THREE from "three";
import { orbMood, type Pressure } from "../tasks";
import { PressureBars } from "./PressureBars";
import { NO_RIPPLE } from "./orbEffects";
import { pointNearestTip } from "./orbPointing";
import { ORB_AGITATE_EVENT, ORB_SHOCK_EVENT, ORB_SPIN_EVENT, TASK_DONE_EVENT } from "../orbEvents";
import { buildParticles, type OrbMotes } from "./orbParticles";
import { isDark, type Theme } from "../theme";
import { buildGlassOrb } from "./glassOrb";
import { buildPorcelainOrb } from "./porcelainOrb";
import { buildOrenOrb } from "./orenOrb";
import { buildResinOrb } from "./resinOrb";
import { buildOpalOrb } from "./opalOrb";
import { buildAuraOrb } from "./auraOrb";
import { buildFrostOrb } from "./frostOrb";
import { buildPrismOrb } from "./prismOrb";
import { buildKittenOrb } from "./kittenOrb";
import { buildEarthOrb } from "./earthOrb";
import { buildClockOrb } from "./clockOrb";
import { buildWarpOrb } from "./warpOrb";
import { listenToMusic, MusicResponse } from "../orbMusic";

/** Rotation speed in radians per second at stress 0 and 1. */
// Halved on 2026-11-05 for every look alike, so each still turns at its pace relative to the others.
const SPIN = { calm: 0.05, stressed: 1.1 };
/** How far the orb turns toward the cursor, in radians (about 35 degrees). */
const FACE_ANGLE = 0.6;

/** The orb looks a user can pick in Settings: Mochi (crystal), Roth (glass), Ophelia (porcelain), Oren (film), Penelope (resin), Edith (opal), Ephedra (aura), Artemis (frost, the listening orb), Moss (prism), Kitten (a gem with a star in it), Gaia (earth), Nyx (warp, hyperspace in a dark glass ball) and Chronos (clock, the PS2's crystal clock). */
export type OrbLook = "crystal" | "glass" | "porcelain" | "film" | "resin" | "opal" | "aura" | "frost" | "prism" | "kitten" | "earth" | "warp" | "clock";

/** Mote colors for each look while Orb works: bright on a dark page, deeper on a light one. */
/** How far above its surroundings a point must stand to count as a wave tip, per look (their waves differ in depth). */
const TIP: Record<OrbLook, [number, number]> = {
  glass: [0.006, 0.03],
  crystal: [0.006, 0.03],
  porcelain: [0.006, 0.03],
  film: [0.006, 0.03],
  resin: [0.006, 0.03],
  opal: [0.006, 0.03],
  aura: [0.006, 0.03],
  frost: [0.006, 0.03],
  prism: [0.006, 0.03],
  // Kitten's motes come off its cross (see kittenOrb's MOTES), whose points and ridges stand out less.
  kitten: [0.002, 0.02],
  // Gaia's motes rise off her clouds instead (see earthOrb), so this goes unused.
  earth: [0.006, 0.03],
  // Nyx's and Chronos's rise off patches round them (see warpOrb and clockOrb), so these go unused too.
  warp: [0.006, 0.03],
  clock: [0.006, 0.03],
};

// The light ones are deep enough to read as small dots on a light page (they used to be about 40%
// lighter, and faded into it).
const MOTE_COLORS: Record<OrbLook, { dark: [number, number, number]; light: [number, number, number] }> = {
  glass: { dark: [0.45, 0.85, 1.0], light: [0.08, 0.2, 0.55] },
  crystal: { dark: [0.78, 0.9, 1.0], light: [0.17, 0.23, 0.45] },
  porcelain: { dark: [1.0, 0.97, 0.93], light: [0.32, 0.3, 0.29] },
  film: { dark: [0.55, 0.85, 1.0], light: [0.05, 0.24, 0.48] },
  resin: { dark: [1.0, 0.92, 0.7], light: [0.55, 0.25, 0.37] },
  opal: { dark: [0.7, 0.95, 0.9], light: [0.14, 0.3, 0.44] },
  aura: { dark: [1.0, 0.97, 0.85], light: [0.32, 0.36, 0.48] },
  frost: { dark: [0.85, 0.85, 1.0], light: [0.27, 0.27, 0.55] },
  prism: { dark: [0.6, 0.9, 0.95], light: [0.04, 0.3, 0.37] },
  // Kitten's motes are inside its glass, against it rather than the page, so only `dark` is used.
  kitten: { dark: [0.9, 0.75, 1.0], light: [0.3, 0.18, 0.62] },
  // Gaia's are vapor off her clouds: white with a touch of sky, or a deep ocean blue on a light page.
  earth: { dark: [0.88, 0.94, 1.0], light: [0.07, 0.2, 0.5] },
  // Nyx's are the lilac of her clouds, or a deep violet on a light page.
  warp: { dark: [0.82, 0.76, 1.0], light: [0.26, 0.12, 0.48] },
  // Chronos's are sparks like his orbs: blue-white, or a deep indigo on a light page.
  clock: { dark: [0.7, 0.85, 1.0], light: [0.16, 0.14, 0.5] },
};

/**
 * The orb. `working` is true while Orb is busy (a refresh, a task session): it then gives off motes
 * from the tips of its waves. `bars` shows the stats bars under it; `onClick` makes its box clickable.
 */
export function PressureBlob({
  pressure,
  look = "crystal",
  working = false,
  bars = true,
  onClick,
}: {
  pressure: Pressure;
  look?: OrbLook;
  working?: boolean;
  bars?: boolean;
  onClick?: (e: React.MouseEvent<HTMLDivElement>) => void;
}) {
  const mount = useRef<HTMLDivElement>(null);
  const target = useRef(pressure.level);
  target.current = pressure.level;
  const workingRef = useRef(working);
  workingRef.current = working;

  useEffect(() => {
    const el = mount.current!;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    // Before drawing glass, three renders what's behind it into a buffer, which it clears to
    // half-transparent white when the canvas is transparent (renderTransmissionPass). Glass over
    // empty space then looks milky white instead of showing the page. Clear it to transparent.
    const setClearColor = renderer.setClearColor.bind(renderer);
    renderer.setClearColor = (color, alpha) =>
      alpha === 0.5 && new THREE.Color(color).getHex() === 0xffffff ? setClearColor(0x000000, 0) : setClearColor(color, alpha);
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 100);
    // Far enough back that fully spiked (radius ~1.7) still fits in frame.
    camera.position.z = 6.4;

    const uniforms = {
      uTime: { value: 0 },
      uStress: { value: target.current },
      uRippleAge: { value: NO_RIPPLE },
      uRippleOrigin: { value: new THREE.Vector3(0, 0, 1) },
      uShockAge: { value: NO_RIPPLE },
      uShockDir: { value: new THREE.Vector3(1, 0, 0) },
      uSquash: { value: 0 },
      uSpike: { value: 0 },
      uSpikeDir: { value: new THREE.Vector3(0, 0, 1) },
      uClock: { value: 0 },
      uWorking: { value: 0 },
    };
    const orb =
      look === "clock" ? buildClockOrb(uniforms) : look === "warp" ? buildWarpOrb(uniforms) : look === "earth" ? buildEarthOrb(uniforms, renderer) : look === "kitten" ? buildKittenOrb(uniforms) : look === "prism" ? buildPrismOrb(uniforms) : look === "frost" ? buildFrostOrb(uniforms, renderer) : look === "aura" ? buildAuraOrb(uniforms) : look === "opal" ? buildOpalOrb(uniforms, renderer) : look === "resin" ? buildResinOrb(uniforms) : look === "film" ? buildOrenOrb(uniforms, renderer) : look === "porcelain" ? buildPorcelainOrb(uniforms, renderer) : look === "glass" ? buildGlassOrb(uniforms, renderer) : buildGlassOrb(uniforms, renderer, "clear");
    if ("environment" in orb) scene.environment = orb.environment as THREE.Texture;
    const blob = orb.group;
    // Motes off the wave tips while Orb works; they ride along as the orb turns.
    const moteColor = new THREE.Color();
    // On a light page the motes' bright centers would vanish into it, so they're deepened instead.
    const lightPage = { value: 0 };
    // A look may give off its motes from inside its glass (Kitten's, off its cross): seen through
    // the glass, against it rather than the page.
    const motes = (orb as { motes?: OrbMotes }).motes ?? null;
    // A look may say where its motes rise instead of its wave tips, and have them swing in and out
    // rather than drift away (Ephedra: over her lightest areas, swinging).
    const where = "moteWhere" in orb && orb.moteWhere === true;
    const oscillate = "moteOscillate" in orb && orb.moteOscillate === true;
    // A look may also set how far off its surface its motes sit (Ephedra's: close to it).
    const gap = (orb as { moteGap?: [number, number] }).moteGap ?? motes?.gap;
    const particles = buildParticles(orb.surface, uniforms, moteColor, renderer.getPixelRatio(), TIP[look], lightPage, { ...(motes ?? {}), gap, where, oscillate });
    if (motes) particles.points.layers.set(motes.layer);
    blob.add(particles.points);
    const paintMotes = () => {
      const dark = motes !== null || isDark((document.documentElement.dataset.theme as Theme) ?? "system");
      moteColor.setRGB(...MOTE_COLORS[look][dark ? "dark" : "light"]);
      lightPage.value = dark ? 0 : 1;
    };
    paintMotes();
    // The orb spins inside a group that turns it toward the cursor when the cursor comes near.
    const facing = new THREE.Group();
    facing.add(blob);
    scene.add(facing);
    const toward = { x: 0, y: 0 };
    // How fully the orb is following the cursor, 0 to 1. It holds its spin while it follows, so it
    // keeps facing the cursor instead of turning away from it.
    let attention = 0;
    let held = 0;
    // Where the cursor is relative to the orb's center, in orb-box units, wherever it is: the spikes aim at it.
    const cursor = { x: 0, y: 1 };
    const onPointer = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      const size = Math.max(r.width, r.height) / 2;
      // -1 to 1 across the orb's box, from its center.
      const dx = (e.clientX - (r.left + r.width / 2)) / size;
      const dy = (e.clientY - (r.top + r.height / 2)) / size;
      cursor.x = dx;
      cursor.y = dy;
      // Full attention inside the box, fading out by twice its size.
      const near = Math.max(0, Math.min(1, 2 - Math.hypot(dx, dy)));
      attention = near;
      toward.x = Math.max(-1, Math.min(1, dx)) * near;
      toward.y = Math.max(-1, Math.min(1, dy)) * near;
    };
    const onLeave = () => {
      attention = 0;
      toward.x = 0;
      toward.y = 0;
    };
    window.addEventListener("pointermove", onPointer);
    // A finished task sends ripples out from the point of the orb facing the viewer.
    const onTaskDone = () => {
      blob.updateWorldMatrix(true, false);
      const toViewer = new THREE.Vector3(0, 0, 1).applyQuaternion(blob.getWorldQuaternion(new THREE.Quaternion()).invert());
      uniforms.uRippleOrigin.value.copy(toViewer.normalize());
      uniforms.uRippleAge.value = 0;
    };
    window.addEventListener(TASK_DONE_EVENT, onTaskDone);
    // An update read: a shockwave runs through the orb the way the card flew, right and a little up
    // on screen (turned into the orb's own frame, since it spins).
    const onShock = () => {
      blob.updateWorldMatrix(true, false);
      const way = new THREE.Vector3(1, 0.3, 0).normalize().applyQuaternion(blob.getWorldQuaternion(new THREE.Quaternion()).invert());
      uniforms.uShockDir.value.copy(way.normalize());
      uniforms.uShockAge.value = 0;
      // The hit: a kick to the squash spring (added, so hits in quick succession stack).
      squashVelocity += 0.45;
    };
    // The soft body's give: a slow, well-damped spring (about one sway a second, settling smoothly
    // after a rebound or two) that the hit nudges; the orb gives a little along the hit and swells
    // around it.
    let squashVelocity = 0;
    window.addEventListener(ORB_SHOCK_EVENT, onShock);
    // A spin-up: a quick push, fast for about half a second, then a smooth coast back down.
    let spinAge = 3;
    const onSpin = () => {
      spinAge = 0;
    };
    window.addEventListener(ORB_SPIN_EVENT, onSpin);
    // Hovering an overdue task: ferrofluid spikes grow toward the cursor and the orb chitters.
    let agitated = false;
    const onAgitate = (e: Event) => {
      agitated = (e as CustomEvent<boolean>).detail;
    };
    window.addEventListener(ORB_AGITATE_EVENT, onAgitate);
    const aim = new THREE.Vector3();
    const toOrb = new THREE.Quaternion();
    document.addEventListener("pointerleave", onLeave);
    // The molten orbs turn slowly, so their oozing reads as weight rather than spin. Penelope, a
    // still piece of glass, turns slower still, a third of their pace.
    // Edith, a stone, barely turns: about a tenth of their pace.
    // Artemis turns slowly too, about a sixth of their pace, so the music, not the spin, moves her.
    // Moss, a standing crystal, turns at about a fifth of their pace.
    // Mochi turns at half the molten pace, so he drifts rather than spins; Oren, a bubble, at a quarter.
    // Kitten, a gem, turns at a little over half the molten pace: about once every six minutes when calm.
    // Gaia turns at about a fifth of that pace, about once every 28 minutes when calm.
    // Nyx's ball is smooth, so her turn barely shows; she turns at Gaia's pace.
    // Chronos has no ball to turn (only his motes do); his clock keeps the time's own motion.
    const spinScale =
      look === "kitten" ? 0.35 : look === "earth" || look === "warp" || look === "clock" ? 0.075 : look === "resin" ? 0.2 : look === "opal" ? 0.06 : look === "frost" ? 0.1 : look === "prism" ? 0.12 : look === "film" ? 0.15 : look === "crystal" ? 0.3 : 0.6;
    const upright = look === "opal" || look === "prism" || look === "kitten" || look === "earth" || look === "warp" || look === "clock";
    // Upright looks turn about their long axis first, so their spin stays in rotation.y however they
    // tip, and standing back up is taking rotation.x and .z back to 0.
    if (upright) blob.rotation.order = "YXZ";
    // Kitten, while it follows the cursor, points the nearest point of the cross inside it at it.
    const pointsTip = look === "kitten";
    const pointed = new THREE.Quaternion();

    // A look whose backdrop fills the top of the calendar column (Chronos's fog) draws from the
    // window's top-left corner to the rule beside the calendar and down to the calendar's title,
    // behind the column (fixed, so the column doesn't clip it), the camera still framing the orb's box.
    const column = "fillsColumn" in orb && orb.fillsColumn === true ? el.closest<HTMLElement>(".today-column") : null;
    const canvas = renderer.domElement;
    const resize = () => {
      const box = el.getBoundingClientRect();
      camera.aspect = box.width / box.height;
      if (column) {
        const col = column.getBoundingClientRect();
        // The rule, where there is one: the last 16px of the column's right padding are the gap before it.
        const right = Math.min(col.right, col.right - parseFloat(getComputedStyle(column).paddingRight) + 16);
        const title = column.querySelector(".column-header")?.getBoundingClientRect().top ?? col.bottom;
        Object.assign(canvas.style, { position: "fixed", left: "0", top: "0", width: `${right}px`, height: `${title}px`, zIndex: "-1", pointerEvents: "none" });
        renderer.setSize(right, title, false);
        camera.setViewOffset(box.width, box.height, -box.left, -box.top, right, title);
      } else {
        canvas.style.cssText = "";
        renderer.setSize(box.width, box.height, false);
        camera.clearViewOffset();
      }
      camera.updateProjectionMatrix();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(el);
    if (column) observer.observe(column);
    resize();

    const motion = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0.2 : 1;
    const clock = new THREE.Clock();
    let frame = 0;
    const tick = () => {
      const dt = Math.min(clock.getDelta(), 0.1);
      // Ease toward the target so changes in pressure ramp instead of jumping.
      const stress = uniforms.uStress.value + (target.current - uniforms.uStress.value) * Math.min(dt * 1.2, 1);
      uniforms.uStress.value = stress;
      uniforms.uTime.value += dt * motion;
      if (uniforms.uRippleAge.value < NO_RIPPLE) uniforms.uRippleAge.value += dt;
      if (uniforms.uShockAge.value < NO_RIPPLE) uniforms.uShockAge.value += dt * motion;
      // Spring step, in small substeps so it stays stable at low frame rates.
      for (let i = 0, n = Math.ceil(dt / 0.008); i < n; i++) {
        const h = dt / n;
        squashVelocity += (-42 * uniforms.uSquash.value - 4.2 * squashVelocity) * h;
        uniforms.uSquash.value += squashVelocity * h * motion;
      }
      uniforms.uClock.value += dt;
      // Motes fade in over about half a second when work starts, and out a little slower.
      const work = workingRef.current && motion === 1 ? 1 : 0;
      uniforms.uWorking.value += (work - uniforms.uWorking.value) * Math.min(dt * (work ? 2.5 : 1.5), 1);
      if (frame % 30 === 0) paintMotes();
      // Spikes surge in quickly and sink back a little slower.
      const spike = uniforms.uSpike.value;
      uniforms.uSpike.value = spike + ((agitated ? 1 : 0) - spike) * Math.min(dt * (agitated ? 5 : 2.5), 1);
      if (uniforms.uSpike.value > 0.001) {
        // Aim at the cursor: its direction from the orb's center in view space, then into the orb's own space.
        aim.set(cursor.x, -cursor.y, 0.6).normalize();
        blob.getWorldQuaternion(toOrb).invert();
        uniforms.uSpikeDir.value.copy(aim.applyQuaternion(toOrb));
      }
      // A faint tremor while agitated.
      const shake = 0.012 * uniforms.uSpike.value * motion;
      facing.position.set((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake, 0);
      spinAge = Math.min(spinAge + dt, 3);
      const push = Math.min(spinAge / 0.08, 1);
      const burst = spinAge < 3 ? 6 * push * push * (3 - 2 * push) * Math.exp(-spinAge * 2.4) : 0;
      // While it follows the cursor its spin eases to a stop, and picks up again once the cursor
      // leaves. A spin-up still goes through.
      held += (attention - held) * Math.min(dt * 3, 1);
      const spin = ((SPIN.calm + (SPIN.stressed - SPIN.calm) * stress * stress) * (1 - held) + burst) * motion * spinScale;
      blob.rotation.y += dt * spin;
      // Edith, Moss, Kitten and Gaia stand upright: they turn only about their long axis (and lean toward
      // the cursor with the facing group, coming back upright when it leaves); the others also tumble.
      // Kitten tips over to point at the cursor while it follows it, and stands back up after.
      const pointing = pointsTip && motion === 1 ? held : 0;
      if (upright) {
        const back = Math.min(dt * 3, 1) * (1 - pointing);
        blob.rotation.x -= blob.rotation.x * back;
        blob.rotation.z -= blob.rotation.z * back;
      } else blob.rotation.x += dt * spin * 0.35;
      // Turn toward the cursor (up to about 35 degrees), easing so it follows rather than snaps.
      const ease = Math.min(dt * 4, 1);
      facing.rotation.y += (toward.x * FACE_ANGLE * motion - facing.rotation.y) * ease;
      facing.rotation.x += (toward.y * FACE_ANGLE * motion - facing.rotation.x) * ease;
      if (pointing > 0.001) {
        // At the cursor's direction from the orb's center, as the spikes aim (the scene's space is
        // the view's), eased like the lean so it follows rather than snaps.
        aim.set(cursor.x, -cursor.y, 0.6).normalize();
        blob.quaternion.slerp(pointNearestTip(facing.quaternion, blob.quaternion, aim, pointed), ease * pointing);
      }
      // A look that sees part of itself through another part (Edith's stone through her glass)
      // draws that part first.
      // A look that moves with something besides the shared uniforms (Artemis's music) steps it here.
      if ("update" in orb) (orb.update as (dt: number) => void)(dt);
      if ("prerender" in orb) (orb.prerender as (r: THREE.WebGLRenderer, s: THREE.Scene, c: THREE.Camera) => void)(renderer, scene, camera);
      // A look with a finish of its own (Kitten's glow and grain) draws itself to the screen.
      if ("render" in orb) (orb.render as (r: THREE.WebGLRenderer, s: THREE.Scene, c: THREE.Camera) => void)(renderer, scene, camera);
      else renderer.render(scene, camera);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", onPointer);
      window.removeEventListener(TASK_DONE_EVENT, onTaskDone);
      window.removeEventListener(ORB_SHOCK_EVENT, onShock);
      window.removeEventListener(ORB_SPIN_EVENT, onSpin);
      window.removeEventListener(ORB_AGITATE_EVENT, onAgitate);
      document.removeEventListener("pointerleave", onLeave);
      observer.disconnect();
      orb.dispose();
      particles.dispose();
      renderer.dispose();
      el.removeChild(renderer.domElement);
    };
  }, [look]);

  const mood = orbMood(pressure);

  return (
    <div className={`pressure mood-${mood}`}>
      <div
        ref={mount}
        className="pressure-blob"
        {...(onClick ? { role: "button", "aria-label": "Float the orb on the desktop", onClick } : { "aria-hidden": true })}
      />
      {bars && <PressureBars pressure={pressure} />}
    </div>
  );
}

type Rgb = [number, number, number];
const lerp = (a: Rgb, b: Rgb, t: number): Rgb => [0, 1, 2].map((i) => Math.round(a[i] + (b[i] - a[i]) * t)) as Rgb;

/** Three glow colors for a look at a stress level, each easing from its calm color to its stressed one. */
function glowColors(look: OrbLook, level: number): string[] {
  const t = Math.min(Math.max(level, 0), 1);
  const pairs: Record<OrbLook, [Rgb, Rgb][]> = {
    // The Glass core's cool ramp: cyan and blue when calm, violet and magenta under stress.
    glass: [
      [[60, 200, 255], [150, 80, 230]],
      [[40, 90, 240], [220, 70, 180]],
      [[100, 160, 255], [120, 80, 225]],
    ],
    // The same core seen through clear glass, with a touch of the rainbow its edges throw.
    crystal: [
      [[70, 190, 255], [160, 80, 235]],
      [[60, 100, 240], [230, 70, 170]],
      [[120, 230, 200], [255, 170, 90]],
    ],
    // Porcelain's light: milky white when calm, a faint rose blush under stress.
    porcelain: [
      [[250, 248, 244], [255, 214, 210]],
      [[235, 238, 248], [250, 200, 205]],
      [[255, 250, 240], [255, 225, 200]],
    ],
    // Penelope: her pools of color, green-yellow, peach-pink and baby blue when calm, warming
    // to yellow, rose and lavender under stress.
    resin: [
      [[180, 245, 60], [230, 235, 50]],
      [[255, 200, 190], [245, 120, 140]],
      [[200, 225, 245], [190, 175, 255]],
    ],
    // Ephedra: her pastel fields, green, blue and pink when calm, warming to peach and rose.
    aura: [
      [[180, 240, 190], [255, 205, 150]],
      [[175, 210, 255], [240, 170, 220]],
      [[255, 200, 225], [255, 160, 170]],
    ],
    // Edith: an opal's fire, green, blue and violet when calm, gold, orange and red under stress.
    opal: [
      [[90, 220, 180], [255, 170, 60]],
      [[90, 140, 255], [240, 80, 60]],
      [[180, 120, 255], [255, 120, 90]],
    ],
    // Artemis: the pastels of her inner orb, pink, sky blue and cyan, warming to magenta under stress.
    frost: [
      [[255, 175, 225], [235, 110, 205]],
      [[110, 185, 255], [150, 110, 245]],
      [[120, 240, 235], [190, 150, 255]],
    ],
    // Moss: the crystal's film colors, cyan, yellow and pink when calm, warming to red and orange under stress.
    prism: [
      [[90, 205, 235], [235, 70, 50]],
      [[250, 235, 60], [245, 155, 40]],
      [[230, 110, 160], [225, 50, 110]],
    ],
    // Kitten: her royal blue, the magenta of her facets and the mint of her rim, warming to
    // violet, hot pink and rose under stress.
    kitten: [
      [[70, 60, 235], [150, 60, 230]],
      [[210, 80, 230], [250, 70, 150]],
      [[90, 230, 200], [240, 140, 200]],
    ],
    // Gaia: her ocean blue, sky and green land when calm, warming to amber, rose and a stormy
    // violet under stress, as her air does.
    earth: [
      [[40, 110, 235], [255, 150, 60]],
      [[120, 190, 255], [235, 90, 90]],
      [[80, 190, 120], [150, 90, 200]],
    ],
    // Nyx: her tunnel's indigo, violet and lilac when calm, warming to magenta, rose and orchid
    // under stress, as her clouds do.
    warp: [
      [[60, 50, 200], [200, 55, 175]],
      [[140, 70, 225], [240, 85, 140]],
      [[175, 150, 255], [215, 120, 235]],
    ],
    // Chronos: the clock's indigo, the tunnel's violet and the orbs' blue-white when calm, warming
    // to magenta, rose and lilac under stress, as his tunnel does.
    clock: [
      [[55, 60, 210], [190, 60, 190]],
      [[130, 70, 220], [235, 85, 140]],
      [[110, 185, 255], [170, 130, 250]],
    ],
    // Oren: sea blue and aqua when calm, deepening to indigo under stress.
    film: [
      [[60, 150, 255], [70, 80, 220]],
      [[40, 200, 230], [60, 120, 230]],
      [[120, 190, 255], [110, 90, 240]],
    ],
  };
  return pairs[look].map(([calm, stressed]) => `rgb(${lerp(calm, stressed, t).join(" ")})`);
}

/**
 * Light the orb casts on the wall behind it: large, blurred, drifting patches of its colors, very
 * faint. Drawn behind the whole page, centered on the orb, so it can spread past its column.
 */
export function OrbGlow({ look, level }: { look: OrbLook; level: number }) {
  const glow = useRef<HTMLDivElement>(null);
  // Artemis's glow pulses lightly with the music: a little brighter and larger with the bass and on
  // each hit. Set as a style variable each frame, not through React.
  useEffect(() => {
    if (look !== "frost") return;
    const music = new MusicResponse();
    const stop = listenToMusic((heard) => music.hear(heard));
    let last = performance.now();
    let frame = requestAnimationFrame(function tick(now) {
      music.step(Math.min((now - last) / 1000, 0.1));
      last = now;
      const pulse = Math.min(1, 0.55 * music.breath + 0.6 * music.hit + 0.25 * music.level);
      glow.current?.style.setProperty("--music", pulse.toFixed(3));
      frame = requestAnimationFrame(tick);
    });
    return () => {
      cancelAnimationFrame(frame);
      stop();
      glow.current?.style.removeProperty("--music");
    };
  }, [look]);
  return (
    <div ref={glow} className="orb-glow" aria-hidden>
      {glowColors(look, level).map((color, i) => (
        <span key={i} className={`orb-glow-${i}`} style={{ backgroundColor: color }} />
      ))}
    </div>
  );
}
