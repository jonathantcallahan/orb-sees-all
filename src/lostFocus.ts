import { useMemo, useSyncExternalStore } from "react";
import { localDate } from "./scheduler";

/**
 * The times you lost focus today, marked from Lost focus after the Tasks title: a red tally there,
 * and a task finished in a focus session after one doesn't shimmer (see focusedFinishes). Kept in
 * localStorage, like the pomodoro timer; each day starts with none.
 */

const KEY = "lost-focus";
const listeners = new Set<() => void>();

function read(): string {
  try {
    return localStorage.getItem(KEY) ?? "";
  } catch {
    return "";
  }
}

let raw = read();

/** Today's times you lost focus, in ms, earliest first. */
export function lostFocusToday(now = Date.now()): number[] {
  try {
    const kept = JSON.parse(raw) as { day: string; at: number[] };
    return kept.day === localDate(new Date(now)) ? kept.at : [];
  } catch {
    return [];
  }
}

export function loseFocus(now = Date.now()) {
  raw = JSON.stringify({ day: localDate(new Date(now)), at: [...lostFocusToday(now), now] });
  try {
    localStorage.setItem(KEY, raw);
  } catch {
    // Kept for this run only.
  }
  for (const l of listeners) l();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export function useLostFocus(): number[] {
  const kept = useSyncExternalStore(subscribe, () => raw);
  const day = localDate(new Date());
  return useMemo(() => lostFocusToday(), [kept, day]);
}
