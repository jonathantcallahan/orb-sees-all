import { localDate } from "./scheduler";

/**
 * The tally after the Tasks column's title: a mark for each task finished today, in fives (four
 * upright strokes, the fifth struck across them), drawn as if by hand, and a rougher one of the times
 * you lost focus. Kept pure so it can be tested.
 */

/** When each task finished today (local time) was finished, in ms, earliest first: each task once, however many lists it's in. */
export function doneTimesToday(tasks: { id: string; done: boolean; doneAt?: string | null }[], today: string): number[] {
  const at = new Map<string, number>();
  for (const t of tasks) if (t.done && t.doneAt && localDate(new Date(t.doneAt)) === today) at.set(t.id, new Date(t.doneAt).getTime());
  return [...at.values()].sort((a, b) => a - b);
}

/**
 * For each finish in \`done\`, whether it came in a focus session (\`sessions\`, [from, to]) without
 * your losing focus (\`lost\`) in that session before it.
 */
export function focusedFinishes(done: number[], sessions: [number, number][], lost: number[]): boolean[] {
  return done.map((at) => {
    const session = sessions.find(([from, to]) => from <= at && at <= to);
    return !!session && !lost.some((l) => session[0] <= l && l <= at);
  });
}

/** A tally's height, and how far apart its strokes and its groups of five are. */
export const TALLY_HEIGHT = 16;
const STEP = 4;
const GROUP = 22;
const FIRST = 2;

/** A small seeded random number generator (mulberry32): the same seed, the same numbers, so a mark keeps its scrawl. */
function seeded(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t = (t + 0x6d2b79f5) | 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

const n = (v: number) => Number(v.toFixed(2));

/**
 * A scraggly stroke from (x0, y0) to (x1, y1): a few wavering legs, each off the straight line by up
 * to \`wobble\` across it, as if drawn in a hurry.
 */
function scrawl(j: (a: number, b: number) => number, x0: number, y0: number, x1: number, y1: number, wobble: number): string {
  const legs = 3;
  const len = Math.hypot(x1 - x0, y1 - y0);
  const [nx, ny] = [-(y1 - y0) / len, (x1 - x0) / len];
  let d = `M${n(x0)} ${n(y0)}`;
  for (let k = 1; k <= legs; k++) {
    const f = k === legs ? 1 : k / legs + j(-0.1, 0.1);
    const off = k === legs ? 0 : j(-wobble, wobble);
    const along = k === legs ? 0 : j(-0.6, 0.6);
    d += `L${n(x0 + (x1 - x0) * f + nx * off + along)} ${n(y0 + (y1 - y0) * f + ny * off)}`;
  }
  return d;
}

/**
 * The tally's strokes for \`count\` marks, as SVG paths, in the order they're drawn. Each upright leans
 * and bows a little, starts and stops a little differently and sometimes flicks at its foot; each
 * fifth is struck across its four, rising to the right. Each stroke's wobble comes from its place, so
 * it's the same every time it's drawn. \`scraggly\` ones (the times you lost focus) are rougher: they
 * waver along their length, lean and overshoot more, and sometimes snag back at the end.
 */
export function tallyStrokes(count: number, scraggly = false): string[] {
  const strokes: string[] = [];
  for (let i = 0; i < count; i++) {
    const r = seeded(scraggly ? i * 7919 + 101 : i * 9973 + 17);
    const j = (a: number, b: number) => a + (b - a) * r();
    const group = Math.floor(i / 5);
    const gx = group * GROUP;
    if (scraggly) {
      const strike = i % 5 === 4;
      const x0 = strike ? gx + j(-2, 0.4) : gx + FIRST + (i % 5) * STEP + j(-0.8, 0.8) + j(-1.5, 1.2);
      const y0 = strike ? j(11, 14.2) : j(0.6, 3.8);
      const x1 = strike ? gx + FIRST + 3 * STEP + j(2.4, 5) : gx + FIRST + (i % 5) * STEP + j(-0.8, 0.8);
      const y1 = strike ? j(1.6, 4.6) : j(12.6, 15.4);
      let d = scrawl(j, x0, y0, x1, y1, strike ? 0.8 : 0.5);
      // Now and then a snag back as the pen drags off.
      if (r() < 0.5) d += `l${n(j(-1.4, 1.4))} ${n(strike ? j(0.4, 1.6) : j(-1.6, -0.4))}`;
      strokes.push(d);
      continue;
    }
    if (i % 5 === 4) {
      // The fifth: struck across the four, from low on the left to high on the right.
      const x0 = gx + j(-1.2, 0.2);
      const y0 = j(11.6, 13.4);
      const x1 = gx + FIRST + 3 * STEP + j(2.2, 3.6);
      const y1 = j(2.6, 4.4);
      strokes.push(`M${n(x0)} ${n(y0)}Q${n((x0 + x1) / 2 + j(-1, 1))} ${n((y0 + y1) / 2 + j(-1.2, 1.2))} ${n(x1)} ${n(y1)}`);
      continue;
    }
    const x = gx + FIRST + (i % 5) * STEP + j(-0.5, 0.5);
    const top = j(1.4, 3.2);
    const bottom = j(13, 14.8);
    const lean = j(-0.9, 0.7);
    const x0 = x + lean;
    const x1 = x - lean * 0.3;
    let d = `M${n(x0)} ${n(top)}Q${n((x0 + x1) / 2 + j(-0.8, 0.8))} ${n((top + bottom) / 2)} ${n(x1)} ${n(bottom)}`;
    // Now and then a little flick at its foot, as the pen lifts.
    if (r() < 0.45) d += `q${n(j(0.2, 0.5))} ${n(j(0.3, 0.7))} ${n(j(0.6, 1.3))} ${n(j(0, 0.5))}`;
    strokes.push(d);
  }
  return strokes;
}

/** How wide a tally of `count` marks is drawn. */
export function tallyWidth(count: number): number {
  if (count <= 0) return 0;
  const full = Math.floor(count / 5);
  const rest = count % 5;
  const last = rest === 0 ? (full - 1) * GROUP + FIRST + 3 * STEP + 4 : full * GROUP + FIRST + (rest - 1) * STEP + 2;
  return Math.ceil(last + 1);
}
