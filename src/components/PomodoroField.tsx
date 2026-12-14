import { useEffect, useRef } from "react";

/** How often the pulsing dots are drawn (ms). */
const PULSE_FRAME_MS = 50;
/** The dot field's grid: a dot every 6px. */
export const FIELD_STEP = 6;
/**
 * How far ahead of the border between done and pulsing a dot may already have frozen, as a share of
 * the field's height (within the px bounds); stragglers keep pulsing up to half as far behind it.
 */
const FREEZE_AHEAD = 0.07;
const FREEZE_AHEAD_PX: [number, number] = [10, 64];
/** The share of dots that freeze ahead of the border: the rest are the stragglers behind it. */
const FREEZE_EARLY = 0.75;
/**
 * A break's rainbow: soft patches of pastel color, one for each hue here, each drifting slowly round
 * the field on its own path (a slow swing across and another up and down, in radians a second, from
 * its own starting point), blending where they overlap.
 */
const PATCHES = [
  { hue: 0, ax: 0.043, ay: 0.031, px: 0.3, py: 2.1 },
  { hue: 50, ax: 0.029, ay: 0.047, px: 2.4, py: 0.7 },
  { hue: 130, ax: 0.051, ay: 0.026, px: 4.1, py: 3.9 },
  { hue: 195, ax: 0.034, ay: 0.039, px: 1.2, py: 5.2 },
  { hue: 255, ax: 0.024, ay: 0.053, px: 5.6, py: 1.6 },
  { hue: 310, ax: 0.046, ay: 0.022, px: 3.3, py: 4.6 },
];
/** How far each patch's color reaches, as a share of the field's longer side. */
const PATCH_REACH = 0.15;
/** Colors are rounded to steps of this much (of 255) per channel, so neighboring dots share one. */
const COLOR_STEP = 6;

/** An HSL color (degrees, percent, percent) as RGB, 0 to 255. */
const hslToRgb = (h: number, s: number, l: number): [number, number, number] => {
  const a = (s / 100) * Math.min(l / 100, 1 - l / 100);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    return 255 * (l / 100 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)));
  };
  return [f(0), f(8), f(4)];
};
/** Over how many px a dot settles from pulsing to frozen, either side of its freeze point. */
const SETTLE = 4;

/** A steady pseudo-random number in [0, 1) for a dot. */
const dotRandom = (i: number, j: number, k: number) => {
  const v = Math.sin(i * 127.1 + j * 311.7 + k * 74.7) * 43758.5453;
  return v - Math.floor(v);
};
const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};

/**
 * Where a dot freezes, against the border between done and pulsing, in px (positive: ahead of it, so
 * before the border reaches the dot). Most freeze ahead, a few far ahead and more and more nearer
 * the border; the rest straggle, pulsing on behind it, fewer the further behind.
 */
const freezeAt = (i: number, j: number, ahead: number) =>
  dotRandom(i, j, 7) < FREEZE_EARLY ? ahead * dotRandom(i, j, 8) ** 1.6 : -(ahead / 2) * dotRandom(i, j, 9) ** 1.6;


/**
 * The pomodoro block's dots on the calendar. What's done of the block, from its top down to now,
 * is a steady field of full dots; the rest, below the now line, pulse in and out, each dot on its
 * own beat. The border between them isn't a line: as it comes down, dots ahead of it freeze one by
 * one, a few well ahead and more and more nearer it, each settling over a few px, while some
 * stragglers pulse on behind it (see freezeAt). Only whole dots are
 * drawn: none where a meeting covers the field, even in part, so none shows cut by a meeting's edge
 * or through a meeting that's over (drawn half see-through). A finished block (`still`), or any
 * with reduced motion, holds still. Drawn on a canvas, as each dot's size changes on its own; its
 * color comes from the CSS (see .pomodoro-field). \`doneY\` is how far down the block now is, in px.
 * With \`rainbow\` (focus mode's breaks), each dot takes its color from drifting patches of pastel
 * color instead (see PATCHES), their saturation and lightness from the CSS (--rainbow-s, --rainbow-l).
 * With \`across\` it fills from left to right instead, \`doneY\` then how far along from the left it is.
 */
export function PomodoroField({ doneY, still = false, rainbow = false, across = false }: { doneY: () => number; still?: boolean; rainbow?: boolean; across?: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const latest = useRef(doneY);
  latest.current = doneY;
  useEffect(() => {
    const el = canvas.current!;
    const ctx = el.getContext("2d")!;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let frame = 0;
    let wait = 0;
    let color = "";
    // In a rainbow, each patch's color (see PATCHES), the tone they were made in, and a style for each
    // rounded color used so far.
    let patchColors: [number, number, number][] = [];
    let tone = "";
    const styles = new Map<number, string>();
    let readAt = -Infinity;
    // The meetings, as rects in the canvas's own px with a little margin: no dots under them. Only a
    // calendar block's own day has any (focus mode's field has none, whatever is behind it).
    let covered: { left: number; right: number; top: number; bottom: number }[] = [];
    // The rows at the top already drawn done and steady, which stay as they are (they're most of a
    // big field late in a block), and what they were drawn with: when that changes, all are drawn again.
    let kept = 0;
    let keptWith = "";
    // The pulsing's clock: it runs only while the timer does.
    let clock = 0;
    let last = performance.now();
    // Draws the field as it is now. The pulsing only moves on while the timer runs.
    const steady = still || reduce;
    const paint = (now: number) => {
      const doneY = latest.current;
      if (!steady) clock += Math.min(now - last, 100) / 1000;
      last = now;
      // The color follows the CSS (gray at rest, in color under the pointer), and the meetings can
      // move: both are checked a few times a second.
      if (now - readAt > 100) {
        const css = getComputedStyle(el);
        color = css.color;
        if (rainbow) {
          const sat = parseFloat(css.getPropertyValue("--rainbow-s")) || 50;
          const light = parseFloat(css.getPropertyValue("--rainbow-l")) || 72;
          if (tone !== `${sat} ${light}`) {
            tone = `${sat} ${light}`;
            patchColors = PATCHES.map((p) => hslToRgb(p.hue, sat, light));
            styles.clear();
          }
          color = tone;
        }
        const box = el.getBoundingClientRect();
        covered = [...(el.closest(".events")?.querySelectorAll(".event-block") ?? [])].map((ev) => {
          const r = ev.getBoundingClientRect();
          return { left: r.left - box.left - 2, right: r.right - box.left + 2, top: r.top - box.top - 2, bottom: r.bottom - box.top + 2 };
        });
        readAt = now;
      }
      const dpr = window.devicePixelRatio || 1;
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (el.width !== Math.round(w * dpr) || el.height !== Math.round(h * dpr)) {
        el.width = Math.round(w * dpr);
        el.height = Math.round(h * dpr);
      }
      const done = doneY();
      const cols = Math.floor(w / FIELD_STEP);
      const rows = Math.floor(h / FIELD_STEP);
      const x0 = FIELD_STEP / 2;
      const y0 = (h - rows * FIELD_STEP + FIELD_STEP) / 2;
      const drawnWith = `${color}|${el.width}x${el.height}|${covered.map((r) => [r.left, r.top, r.right, r.bottom].map(Math.round).join(",")).join(";")}`;
      const ahead = Math.min(Math.max((across ? w : h) * FREEZE_AHEAD, FREEZE_AHEAD_PX[0]), FREEZE_AHEAD_PX[1]);
      // The rows done and steady in this frame, past the last straggler. None in a rainbow, whose colors
      // drift over the done dots too, or filling across, where every row has dots on both sides of the edge.
      const steadyRows = rainbow || across ? 0 : Math.min(Math.max(Math.floor((done - ahead / 2 - SETTLE - 1 - y0) / FIELD_STEP) + 1, 0), rows);
      // All of it again when what it's drawn with has changed, or the edge has gone back up (Restart timer).
      if (drawnWith !== keptWith || steadyRows < kept) {
        kept = 0;
        keptWith = drawnWith;
      }
      const from = kept;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const clearTop = from ? y0 + from * FIELD_STEP - FIELD_STEP / 2 : 0;
      ctx.clearRect(0, clearTop, w, h - clearTop);
      ctx.fillStyle = color;
      // Where each patch is now, and how far its color reaches.
      const reach = 1 / (2 * (PATCH_REACH * Math.max(w, h)) ** 2);
      const patches = rainbow
        ? PATCHES.map((p, k) => ({
            x: w * (0.5 + 0.45 * Math.sin(clock * p.ax + p.px)),
            y: h * (0.5 + 0.45 * Math.sin(clock * p.ay + p.py)),
            rgb: patchColors[k],
          }))
        : [];
      let shade = -1;
      for (let i = 0; i < cols; i++) {
        const x = x0 + i * FIELD_STEP;
        for (let j = from; j < rows; j++) {
          const y = y0 + j * FIELD_STEP;
          if (covered.some((r) => x > r.left && x < r.right && y > r.top && y < r.bottom)) continue;
          if (rainbow) {
            // The patches' colors, each weighted by how near its patch is.
            let r = 0;
            let g = 0;
            let b = 0;
            let sum = 1e-9;
            for (const p of patches) {
              const near = Math.exp(-((x - p.x) ** 2 + (y - p.y) ** 2) * reach);
              r += near * p.rgb[0];
              g += near * p.rgb[1];
              b += near * p.rgb[2];
              sum += near;
            }
            const step = (v: number) => Math.min(255, Math.round(v / sum / COLOR_STEP) * COLOR_STEP);
            const key = (step(r) << 16) | (step(g) << 8) | step(b);
            if (key !== shade) {
              shade = key;
              let style = styles.get(key);
              if (!style) styles.set(key, (style = `rgb(${key >> 16} ${(key >> 8) & 255} ${key & 255})`));
              ctx.fillStyle = style;
            }
          }
          // 0 once it's frozen, 1 while it pulses: past its freeze point (see freezeAt), it settles.
          const pulsing = smooth(-SETTLE, SETTLE, (across ? x : y) - done - freezeAt(i, j, ahead));
          // Each dot on its own beat, a few seconds long, from a speck to a full dot and back.
          const beat = 0.5 + 0.5 * Math.sin(clock * (0.9 + 1.6 * dotRandom(i, j, 1)) + dotRandom(i, j, 2) * Math.PI * 2);
          // Done: full dots (r 1, at 55%). A rainbow's pulse comes up stronger, so its colors show.
          ctx.globalAlpha = rainbow ? 0.55 - pulsing * (0.4 - 0.45 * beat) : 0.55 - pulsing * (0.45 - 0.3 * beat);
          ctx.beginPath();
          ctx.arc(x, y, 1 - pulsing * (0.65 - 0.65 * beat), 0, Math.PI * 2);
          ctx.fill();
        }
      }
      kept = steadyRows;
    };
    // Pulsing is drawn about 20 times a second, plenty for dots that swell over a few seconds and
    // far less work than every frame; less often when a frame takes long to draw (a field the size of
    // the screen, in focus mode), so drawing keeps to about a fifth of the time. Standing still, once
    // a second is enough for the edge.
    const loop = (now: number) => {
      const start = performance.now();
      paint(now);
      const took = performance.now() - start;
      wait = window.setTimeout(() => (frame = requestAnimationFrame(loop)), steady ? 1000 : Math.max(PULSE_FRAME_MS, took * 5));
    };
    // The block moves and changes size on Restart timer: drawn again at once at its new size, or the
    // old drawing would show stretched until the next one.
    const resized = new ResizeObserver(() => paint(performance.now()));
    resized.observe(el);
    loop(performance.now());
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(wait);
      resized.disconnect();
    };
  }, [still, rainbow, across]);
  return <canvas ref={canvas} className="pomodoro-field" aria-hidden />;
}
