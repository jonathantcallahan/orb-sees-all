/**
 * The time behind Chronos, the orb modeled on the PlayStation 2's crystal clock (see clockOrb):
 * where everything in it is at a moment, from the local time alone, so it's right from the first
 * frame and after any pause.
 *
 * The clock as Sony described it (US patent 6,693,606) and fans have documented it:
 * - Twelve hexagonal crystal rods point out from the center like an analog clock's hour marks. The
 *   whole face turns once a minute like a spinning coin, about the current hour's rod, flat to the
 *   viewer at :00 and :30 and edge-on at :15 and :45. Each rod also turns on its own long axis, once
 *   every 15 seconds.
 * - The current hour's rod fills with light at the top of the hour, which drains toward the center
 *   as the hour goes, like an hourglass.
 * - Seven light orbs (one for each day of the week) swirl round the center in a sphere that starts
 *   small each hour and grows until the next. Through each minute they gather into fewer groups at
 *   the seconds that divide 60: one at :00 (where the hour hand points), two at :30, three at :20 and
 *   :40, four at :15 and :45, five every 12 seconds, six at :10 and :50, and fly apart in between.
 *
 * Positions are in the clock's own space: x right, y up, z toward the viewer, the face's center at
 * the origin, its rods' tips at RADIUS.
 */

const TAU = Math.PI * 2;

/** How far the rods' tips reach from the center. */
export const RADIUS = 0.9;
/** Where the rods' inner ends start: the clear middle the orbs fly in. */
export const GAP = RADIUS * 0.45;
/** Each rod's length, from its inner end to its tip. */
export const ROD_LENGTH = RADIUS - GAP;
export const RODS = 12;
export const ORBS = 7;
/** How long one turn of each rod on its own axis takes, in seconds. */
export const ROD_TURN = 15;
/** How long the orbs' sphere takes to shrink back after the hour, and the light to fill the next rod. */
const SETTLE = 5;

/** Seconds since local midnight, with the milliseconds. */
export function localSeconds(now: Date): number {
  return now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds() + now.getMilliseconds() / 1000;
}

const wrap = (x: number, n: number) => ((x % n) + n) % n;

/** The rod for the current hour, 0 (twelve o'clock) to 11, clockwise. */
export const hourRod = (seconds: number) => Math.floor(wrap(seconds, 43200) / 3600);

/** A direction in the face, `hours` round from twelve o'clock, clockwise as seen from the front. */
export function clockDirection(hours: number): [number, number, number] {
  const a = (hours / 12) * TAU;
  return [Math.sin(a), Math.cos(a), 0];
}

/**
 * How far the face has turned, about its hour rod, in radians: once a minute, flat to the viewer at
 * :00 and :30, edge-on at :15 and :45.
 */
export const faceTurn = (seconds: number) => (wrap(seconds, 60) / 60) * TAU;

/** How far rod `index` has turned on its own axis, in radians (each a little behind the one before, so their glints travel round). */
export const rodTurn = (seconds: number, index: number) => (seconds / ROD_TURN) * TAU + index * (TAU / RODS) * 0.5;

/**
 * How full the hour rod's light is, 0 to 1 of its length from its inner end: filling over the
 * first few seconds of the hour, then draining steadily to nothing by the next.
 */
export function hourFill(seconds: number): number {
  const s = wrap(seconds, 3600);
  return (1 - s / 3600) * Math.min(s / SETTLE, 1);
}

/**
 * The radius of the orbs' sphere: from half the clear middle at the start of the hour, growing to
 * nearly all of it by the end (so their meeting point at each minute nears the next hour's rod),
 * then shrinking back over a few seconds once the hour turns.
 */
export function orbitRadius(seconds: number): number {
  const s = wrap(seconds, 3600);
  const grow = 0.5 + 0.45 * (s / 3600);
  const settle = 0.5 + 0.45 * Math.max(1 - s / SETTLE, 0);
  return GAP * Math.max(grow, settle);
}

/**
 * Where orb `index` (0 to 6) is. Each orb goes round a circle through the hour hand's direction
 * twelve times a minute, plus (index + 1) more, so in a minute orb i gains i + 1 turns on the
 * pack: whichever orbs are a whole number of turns apart meet, which happens for every orb at
 * once at :00 and, at a second that divides 60 by n, in n groups (mod n). The tilt of each orb's
 * circle out of the face follows the same count, so the orbs that meet are on the same circle too,
 * and it sways slowly, so the swirl fills a sphere rather than one ring.
 */
export function orbPosition(seconds: number, index: number): [number, number, number] {
  const r = orbitRadius(seconds);
  const hours = wrap(seconds, 43200) / 3600;
  const [hx, hy] = clockDirection(hours);
  // In the face, a quarter turn on from the hour hand; out of it, toward the viewer.
  const px = hy;
  const py = -hx;
  const minute = (wrap(seconds, 60) / 60) * TAU;
  const spread = minute * (index + 1);
  const phase = minute * 12 + spread;
  const tilt = 0.9 + 0.3 * Math.sin((seconds / 240) * TAU) + 0.75 * Math.sin(spread);
  const along = Math.cos(phase) * r;
  const across = Math.sin(phase) * r;
  return [hx * along + px * across * Math.cos(tilt), hy * along + py * across * Math.cos(tilt), across * Math.sin(tilt)];
}

/**
 * How many groups the orbs are in at a whole second: the smallest n of 1 to 6 for which the second
 * is a multiple of 60 / n, else all seven apart.
 */
export function orbGroups(second: number): number {
  const s = wrap(Math.round(second), 60);
  for (let n = 1; n <= 6; n++) if (s % (60 / n) === 0) return n;
  return ORBS;
}
