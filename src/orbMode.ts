import { invoke } from "@tauri-apps/api/core";
import { useEffect } from "react";
import type { OrbLook } from "./components/PressureBlob";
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
}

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

const currentTheme = (): Theme => (document.documentElement.dataset.theme as Theme | undefined) ?? "system";

/** Puts the app away and floats the orb, drawn in `box` (in the window's CSS pixels), where it is now. */
export function floatOrb(box: Box, state: Omit<FloatingOrbState, "theme">) {
  const rect = { x: box.left, y: box.top, width: box.width, height: box.height };
  invoke("enter_orb_mode", { rect, state: { ...state, theme: currentTheme() } }).catch(() => {});
}

/** Keeps the floating orb showing what the app's orb shows: its look, the load, whether Mochi is working, the theme. */
export function useFloatingOrbState(state: Omit<FloatingOrbState, "theme">) {
  const full: FloatingOrbState = { ...state, theme: currentTheme() };
  const key = JSON.stringify(full);
  useEffect(() => {
    invoke("set_orb_state", { state: full }).catch(() => {});
  }, [key]);
}
