import { invoke } from "@tauri-apps/api/core";
import { useEffect } from "react";
import type { OrbLook } from "./components/PressureBlob";
import type { FocusCalendar } from "./dayPlan";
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
  /** The pomodoro series running or paused, for Current focus beside the orb; it keeps the time itself. */
  pomodoro: PomodoroSeries | null;
  /** The calendar, for Current focus to show what it has now by the floating orb's own clock; null without a series. */
  focus: FocusCalendar | null;
  /** How much wider the window is than the orb's box, on the left, making room for Current focus (see floatingRoom). */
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

/** How wide Current focus's card beside the floating orb is, in pixels (see FloatingFocus). */
export const CARD_WIDTH = 236;
/**
 * A round orb's radius at rest, as a share of its box's height: the aura's and the Earth's, measured
 * in their renders. Lumpier looks reach further, more so under load (see ORB_HIT_RADIUS).
 */
export const ROUND_RADIUS = 0.215;
/**
 * How far the card's right edge tucks under a round orb's left edge, in pixels. The card keeps that
 * much more room on its right, so the orb hides none of what's in it.
 */
export const TUCK = 20;
/** The room the card's shadow needs from the window's edge, in pixels. */
export const SHADOW_ROOM = 28;

/**
 * Where Current focus's card goes beside the floating orb, drawn in a \`width\` by \`height\` box, from
 * the box's left: left of the orb and tucked a little under it (it's drawn behind the orb). The card
 * centers itself on the orb's height. Beside an orb in a narrow box it reaches past the box on the
 * left, where the window makes room for it (see cardRoom).
 */
export function focusCard(width: number, height: number): { left: number; width: number } {
  const right = width / 2 - height * ROUND_RADIUS + TUCK;
  return { left: Math.round(right - CARD_WIDTH), width: CARD_WIDTH };
}

/** How much wider than the orb's \`width\` by \`height\` box its window needs to be, on the left, for the card and its shadow. */
export function cardRoom(width: number, height: number): number {
  return Math.max(0, SHADOW_ROOM - focusCard(width, height).left);
}

/**
 * The room the floating orb's window makes for Current focus beside it, as the orb floats from its
 * `width` by `height` box: none unless a pomodoro is running or paused then. Pomodoros start only in the app's window,
 * so none starts while the orb floats; one that ends leaves the room empty.
 */
export function floatingRoom(width: number, height: number, series: PomodoroSeries | null, now: number): number {
  return seriesAt(series, now) ? cardRoom(width, height) : 0;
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
