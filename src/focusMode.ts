import { useSyncExternalStore } from "react";
import { usePomodoroTask } from "./pomodoro";

/**
 * The pomodoro's full-screen focus mode (see FocusMode): opened from the timer's menu, closed by a
 * click anywhere. Not kept: it's closed when the app starts.
 */
let open = false;
const listeners = new Set<() => void>();

export function setFocusMode(on: boolean) {
  if (open === on) return;
  open = on;
  for (const l of listeners) l();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

export function useFocusMode(): boolean {
  return useSyncExternalStore(subscribe, () => open);
}

/**
 * The active pomodoro task's title, as the Tasks list last showed it (only the list knows tasks'
 * titles), kept by its id so focus mode can name it whichever area is open, and after a restart.
 */
const TASK_KEY = "pomodoro-task-title";
let named: string | null = (() => {
  try {
    return localStorage.getItem(TASK_KEY);
  } catch {
    return null;
  }
})();

export function rememberFocusTask(id: string, title: string) {
  const next = JSON.stringify({ id, title });
  if (next === named) return;
  named = next;
  try {
    localStorage.setItem(TASK_KEY, next);
  } catch {
    // Kept for this run only.
  }
  for (const l of listeners) l();
}

/** The active pomodoro task's title, while the task it was kept for is still the active one. */
export function useFocusTaskTitle(): string | null {
  const id = usePomodoroTask();
  const raw = useSyncExternalStore(subscribe, () => named);
  try {
    const kept = raw ? (JSON.parse(raw) as { id: string; title: string }) : null;
    return kept && id && kept.id === id ? kept.title : null;
  } catch {
    return null;
  }
}
