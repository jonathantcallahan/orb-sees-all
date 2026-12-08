import { invoke } from "@tauri-apps/api/core";
import { useEffect } from "react";
import type { OrbLook } from "./components/PressureBlob";
import { FIELD_STEP } from "./components/PomodoroField";
import { pomodoroSeries, usePomodoroSeries, type PomodoroSeries } from "./pomodoro";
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
}

/** What the app's orb shows, which the floating orb shows too; the rest it reads itself. */
type Shown = Omit<FloatingOrbState, "theme" | "pomodoro">;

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

/** The pomodoro strip beside the floating orb: its solid columns of dots, and the columns more that fade out toward the orb with its white. */
export const STRIP_DOTS = 3;
/** The glass card's margin round the dots, in pixels. */
const CARD_PAD = FIELD_STEP;
/** The room between the card and the orb's reach (see ORB_HIT_RADIUS), in pixels. */
const CARD_GAP = 2;
/** The room the card's shadow needs from the window's edge, in pixels. */
export const SHADOW_ROOM = 8;

/**
 * Where the pomodoro strip goes in the floating orb's window (`width` by `height`, the orb centered
 * in it): a glass card left of the orb, just outside its reach, centered on it and about as tall as a
 * calm orb, with whole rows of dots (`dots`, within the card) a dot step in from its edges. In a narrow
 * window it keeps room for its shadow from the window's left edge, nearer the orb.
 */
export function pomodoroStrip(width: number, height: number) {
  const across = STRIP_DOTS * FIELD_STEP;
  const tall = Math.round((height * 0.5) / FIELD_STEP) * FIELD_STEP;
  const card = across + 2 * CARD_PAD;
  const right = width / 2 - height * ORB_HIT_RADIUS - CARD_GAP;
  return {
    left: Math.max(SHADOW_ROOM, Math.round(right - card)),
    top: Math.round((height - tall) / 2) - CARD_PAD,
    width: card,
    height: tall + 2 * CARD_PAD,
    dots: { left: CARD_PAD, top: CARD_PAD, width: across, height: tall },
  };
}

const currentTheme = (): Theme => (document.documentElement.dataset.theme as Theme | undefined) ?? "system";

/** Puts the app away and floats the orb, drawn in `box` (in the window's CSS pixels), where it is now. */
export function floatOrb(box: Box, state: Shown) {
  const rect = { x: box.left, y: box.top, width: box.width, height: box.height };
  invoke("enter_orb_mode", { rect, state: { ...state, theme: currentTheme(), pomodoro: pomodoroSeries() } }).catch(() => {});
}

/** Keeps the floating orb showing what the app's orb shows (its look, the load, whether Mochi is working), the theme and the pomodoro. */
export function useFloatingOrbState(state: Shown) {
  const full: FloatingOrbState = { ...state, theme: currentTheme(), pomodoro: usePomodoroSeries() };
  const key = JSON.stringify(full);
  useEffect(() => {
    invoke("set_orb_state", { state: full }).catch(() => {});
  }, [key]);
}
