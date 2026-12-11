import { useMemo, useSyncExternalStore } from "react";

/**
 * Today's tasks on the calendar. Each open task in Today takes its estimate of free time after the
 * one before it, in the order you arranged Today, around your meetings. A task is split around a
 * meeting only when every piece is at least half an hour; otherwise it goes after the meeting. The
 * tasks are laid out from where the first one starts. Until the pomodoro timer runs, that's now, so
 * the day keeps moving back while you're not at it. While it runs, the start stays put as long as the
 * same task is first, so changing the order or estimates of the rest moves only them. Once another
 * task comes first (you moved it there, or finished the one before), they start again from now; and
 * when a task's time runs out before it's done, they start again from there, so you can carry on
 * with it. The space left before a
 * meeting when the next task, or a half-hour piece of it, doesn't fit there is a dead zone.
 */

export interface PlanTask {
  id: string;
  title: string;
  /** Its estimate, in minutes. */
  minutes: number;
}

export interface TaskSlot {
  id: string;
  title: string;
  /** Epoch ms. */
  start: number;
  end: number;
  /** Which piece this is (from 1) of how many, for a task split around meetings. */
  part: number;
  parts: number;
}

const MIN = 60_000;
/** The shortest piece of a task split around a meeting, in ms. */
export const MIN_PIECE = 30 * MIN;

/** Meetings you haven't declined as busy times, sorted, overlapping ones merged. */
export function busyTimes(events: { start: string; end: string; my_response?: string | null }[]): [number, number][] {
  const spans = events
    .filter((ev) => ev.my_response !== "declined")
    .map((ev): [number, number] => [new Date(ev.start).getTime(), new Date(ev.end).getTime()])
    .filter(([s, e]) => e > s)
    .sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const [s, e] of spans) {
    const last = merged[merged.length - 1];
    if (last && s <= last[1]) last[1] = Math.max(last[1], e);
    else merged.push([s, e]);
  }
  return merged;
}

/** Today's tasks laid out: their slots, and the dead zones before meetings that no task fits in (epoch ms). */
export interface DayPlan {
  slots: TaskSlot[];
  dead: [number, number][];
}

/**
 * Lays `tasks` out one after another from `from`, around `busy`, up to `until`. A task that doesn't
 * fit before `until` is left out, and so is every task after it.
 */
export function layoutTasks(tasks: PlanTask[], busy: [number, number][], from: number, until: number): DayPlan {
  const slots: TaskSlot[] = [];
  const dead: [number, number][] = [];
  let t = from;
  for (const task of tasks) {
    let left = task.minutes * MIN;
    const pieces: [number, number][] = [];
    const skipped: [number, number][] = [];
    while (left > 0 && t < until) {
      const inside = busy.find(([s, e]) => s <= t && t < e);
      if (inside) {
        t = inside[1];
        continue;
      }
      const next = busy.find(([s]) => s > t);
      const gapEnd = Math.min(next ? next[0] : until, until);
      if (left <= gapEnd - t) {
        pieces.push([t, t + left]);
        t += left;
        left = 0;
        break;
      }
      // Fill the gap, but leave at least a half-hour piece for after the meeting.
      const piece = Math.min(gapEnd - t, left - MIN_PIECE);
      const filled = piece >= MIN_PIECE ? piece : 0;
      if (filled) {
        pieces.push([t, t + filled]);
        left -= filled;
      }
      // What's left before the meeting stays empty.
      if (gapEnd < until && t + filled < gapEnd) skipped.push([t + filled, gapEnd]);
      t = gapEnd;
    }
    if (left > 0) break;
    pieces.forEach(([start, end], i) => slots.push({ id: task.id, title: task.title, start, end, part: i + 1, parts: pieces.length }));
    dead.push(...skipped);
  }
  return { slots, dead };
}

/** Where the day's tasks were laid out from, and the task that was first. */
export interface SavedPlan {
  day: string;
  first: string | null;
  anchor: number;
}

const toFiveMinutes = (ms: number) => Math.floor(ms / (5 * MIN)) * 5 * MIN;

/**
 * Where to lay the day's tasks out from: now, until the timer runs. While it runs, where they were,
 * unless another task is first or it's a new day (then from now, to the five minutes), or a task's
 * last piece has ended with it still open (then from its end, or now if that's long past).
 */
export function planAnchor(saved: SavedPlan | null, first: string | null, day: string, now: number, layout: (from: number) => TaskSlot[], timerRunning = true): number {
  if (!timerRunning) return now;
  if (!saved || saved.day !== day || saved.first !== first) return toFiveMinutes(now);
  const ran = layout(saved.anchor).find((s) => s.part === s.parts && s.end <= now);
  return ran ? Math.max(ran.end, toFiveMinutes(now)) : saved.anchor;
}

// ---- shared between the Tasks list, which knows Today's order and estimates, and the calendar

const TASKS_KEY = "today-plan-tasks";
const PLAN_KEY = "today-plan";
const listeners = new Set<() => void>();

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Kept for this run only.
  }
}

let published = read(TASKS_KEY) ?? "";
let savedPlan = read(PLAN_KEY);

/** Today's open tasks as the Tasks list last showed them, kept so the calendar has them whichever area is open. */
export function publishTodayTasks(day: string, tasks: PlanTask[]) {
  const next = JSON.stringify({ day, tasks });
  if (next === published) return;
  published = next;
  write(TASKS_KEY, next);
  for (const l of listeners) l();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** Today's tasks as last published, or none when they were published on another day. */
export function useTodayTasks(day: string): PlanTask[] {
  const raw = useSyncExternalStore(subscribe, () => published);
  return useMemo(() => {
    try {
      const kept = JSON.parse(raw) as { day: string; tasks: PlanTask[] };
      return kept.day === day ? kept.tasks : [];
    } catch {
      return [];
    }
  }, [raw, day]);
}

export function getSavedPlan(): SavedPlan | null {
  try {
    return savedPlan ? (JSON.parse(savedPlan) as SavedPlan) : null;
  } catch {
    return null;
  }
}

export function savePlan(plan: SavedPlan) {
  const next = JSON.stringify(plan);
  if (next === savedPlan) return;
  savedPlan = next;
  write(PLAN_KEY, next);
}
