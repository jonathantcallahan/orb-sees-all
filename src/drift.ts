/**
 * Letters that drift: each wanders on its own slow path around where it sits (the ambient sound's
 * badge, while it plays). A path is two slow waves on each axis and one for a slight tilt, at speeds
 * and phases of its own, picked from the text and the letter's place so it's the same every time.
 */
export interface DriftPath {
  /** Angular speeds (radians a second) and phases of the x, y and tilt waves. */
  speeds: number[];
  phases: number[];
}

/** How far a letter goes from its place: px across, px up and down, and degrees of tilt. */
export const DRIFT_X = 1.1;
export const DRIFT_Y = 1.3;
export const DRIFT_TILT = 4;

/** A small seeded random number generator (mulberry32), so a text's paths don't change. */
function random(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const hash = (text: string) => [...text].reduce((h, ch) => Math.imul(h ^ ch.charCodeAt(0), 16777619), 2166136261);

/** The path of the letter at `index` in `text`: each wave goes round once in 4 to 10 seconds. */
export function driftPath(text: string, index: number): DriftPath {
  const next = random(hash(text) + index * 7919);
  const speeds = Array.from({ length: 5 }, () => (2 * Math.PI) / (4 + next() * 6));
  const phases = Array.from({ length: 5 }, () => next() * 2 * Math.PI);
  return { speeds, phases };
}

/** Where a letter on `path` is at `t` seconds: its x and y in px and its tilt in degrees. */
export function driftAt(path: DriftPath, t: number): [number, number, number] {
  const w = (i: number) => Math.sin(path.speeds[i] * t + path.phases[i]);
  return [DRIFT_X * (0.6 * w(0) + 0.4 * w(1)), DRIFT_Y * (0.6 * w(2) + 0.4 * w(3)), DRIFT_TILT * w(4)];
}
