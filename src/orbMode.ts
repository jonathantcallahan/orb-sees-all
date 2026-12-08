import { invoke } from "@tauri-apps/api/core";
import { useEffect } from "react";
import type { OrbLook } from "./components/PressureBlob";
import { FIELD_STEP } from "./components/PomodoroField";
import { pomodoroSeries, seriesAt, usePomodoroSeries, type PomodoroSeries } from "./pomodoro";
import type { Pressure } from "./tasks";
import type { Theme } from "./theme";

/**
 * The orb on its own: clicking it puts the app away and leaves the orb floating on the desktop, in a
 * small transparent window of its own (see floating.rs and orbWindow.tsx). Clicking it there brings
 * the app back as it was: its window is only hidden meanwhile, never moved or resized.
 */

/** What the floating orb shows, kept up to date by the app's window while it's open. */
export interface FloatingOrbState {
  look: OrbLook;
  pressure: Pressure;
  working: boolean;
  theme: Theme;
  /** The pomodoro series running or paused, for the strip beside the orb; it keeps the time itself. */
  pomodoro: PomodoroSeries | null;
  /** How much wider the window is than the orb's box, on the left, making room for the pomodoro (see floatingRoom). */
  room: number;
}

/** What the app's orb shows, which the floating orb shows too; the rest it reads itself. */
type Shown = Omit<FloatingOrbState, "theme" | "pomodoro" | "room">;

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * How far from its box's center a click still lands on the orb, as a share of the box's height. The
 * camera frames the box by its height: a calm orb's radius is about a quarter of it, and a lumpy one
 * under load (Mochi's) reaches about a third.
 */
export const ORB_HIT_RADIUS = 0.35;

/** Whether a click at (x, y) lands on the orb drawn in `box`, rather than the empty space around it. */
export function onOrb(x: number, y: number, box: Box): boolean {
  const dx = x - (box.left + box.width / 2);
  const dy = y - (box.top + box.height / 2);
  return Math.hypot(dx, dy) <= box.height * ORB_HIT_RADIUS;
}

/** How far the pointer moves with the button down, in pixels, before a press on the floating orb drags it instead of clicking it. */
export const DRAG_THRESHOLD = 4;

export function startsDrag(from: { x: number; y: number }, to: { x: number; y: number }): boolean {
  return Math.hypot(to.x - from.x, to.y - from.y) > DRAG_THRESHOLD;
}

/** The pomodoro beside the floating orb: its columns of dots. */
export const STRIP_DOTS = 3;
/** The canvas's margin round the dots, in pixels. */
const CANVAS_PAD = FIELD_STEP;
/**
 * How wide the pomodoro's gilt moulding is drawn, in pixels: on a Retina screen, a little past the
 * narrowest its twisted rope and beading still show at, rather than a blur of gold.
 */
export const TIMER_MOULDING = 16;
/**
 * A round orb's radius at rest, as a share of its box's height: the aura's and the Earth's, measured
 * in their renders. Lumpier looks reach further, more so under load (see ORB_HIT_RADIUS).
 */
export const ROUND_RADIUS = 0.215;
/**
 * How far the frame's right edge tucks under a round orb's left edge, in pixels: past its moulding and
 * a little into the canvas's margin, so the orb hides that side's gilt and none of the dots.
 */
export const TUCK = 20;
/** The room the frame's shadow needs from the window's edge, in pixels. */
export const SHADOW_ROOM = 14;

/**
 * Where the pomodoro goes beside the floating orb, drawn in a `width` by `height` box, from the box's
 * top left: in the paintings' gilt frame (see Frame), left of the orb and tucked a little under it (it's
 * drawn behind the orb), centered on it. Its canvas is a dot step bigger all round than its dots
 * (`dots`, on the canvas), which are about as tall as a calm orb, in whole rows. Beside an orb in a
 * narrow box it reaches past the box on the left, where the window makes room for it (see stripRoom).
 */
export function pomodoroStrip(width: number, height: number) {
  const across = STRIP_DOTS * FIELD_STEP;
  const tall = Math.round((height * 0.5) / FIELD_STEP) * FIELD_STEP;
  const canvas = { width: across + 2 * CANVAS_PAD, height: tall + 2 * CANVAS_PAD };
  const frame = { width: canvas.width + 2 * TIMER_MOULDING, height: canvas.height + 2 * TIMER_MOULDING };
  const right = width / 2 - height * ROUND_RADIUS + TUCK;
  return {
    left: Math.round(right - frame.width),
    top: Math.round((height - frame.height) / 2),
    ...frame,
    moulding: TIMER_MOULDING,
    canvas,
    dots: { left: CANVAS_PAD, top: CANVAS_PAD, width: across, height: tall },
  };
}

/** Whether a click at (x, y) lands on the pomodoro's frame beside the orb drawn in `box`. */
export function onStrip(x: number, y: number, box: Box): boolean {
  const strip = pomodoroStrip(box.width, box.height);
  const left = box.left + strip.left;
  const top = box.top + strip.top;
  return x >= left && x <= left + strip.width && y >= top && y <= top + strip.height;
}

/** How much wider than the orb's `width` by `height` box its window needs to be, on the left, for the pomodoro's frame and its shadow. */
export function stripRoom(width: number, height: number): number {
  return Math.max(0, SHADOW_ROOM - pomodoroStrip(width, height).left);
}

/**
 * The room the floating orb's window makes for the pomodoro, as the orb floats from its `width` by
 * `height` box: none unless one is running or paused then. Pomodoros start only in the app's window,
 * so none starts while the orb floats; one that ends leaves the room empty.
 */
export function floatingRoom(width: number, height: number, series: PomodoroSeries | null, now: number): number {
  return seriesAt(series, now) ? stripRoom(width, height) : 0;
}

const currentTheme = (): Theme => (document.documentElement.dataset.theme as Theme | undefined) ?? "system";

/** The room the floating orb's window opened with, the last time the orb floated (see floatingRoom). */
let room = 0;

/** Puts the app away and floats the orb, drawn in `box` (in the window's CSS pixels), where it is now. */
export function floatOrb(box: Box, state: Shown) {
  const pomodoro = pomodoroSeries();
  room = floatingRoom(box.width, box.height, pomodoro, Date.now());
  const rect = { x: box.left - room, y: box.top, width: box.width + room, height: box.height };
  invoke("enter_orb_mode", { rect, state: { ...state, theme: currentTheme(), pomodoro, room } }).catch(() => {});
}

/** Keeps the floating orb showing what the app's orb shows (its look, the load, whether Mochi is working), the theme and the pomodoro. */
export function useFloatingOrbState(state: Shown) {
  const full: FloatingOrbState = { ...state, theme: currentTheme(), pomodoro: usePomodoroSeries(), room };
  const key = JSON.stringify(full);
  useEffect(() => {
    invoke("set_orb_state", { state: full }).catch(() => {});
  }, [key]);
}
