import { useMemo, useSyncExternalStore } from "react";
import { SESSIONS, taskSessions, type PlanBreak, type PlanSeries, type PomodoroForPlan, type PomodoroNow } from "./pomodoro";

/**
 * Today's tasks on the calendar. Each open task in Today takes what's left of its estimate (half an
 * hour with none; see UNESTIMATED_MIN) of free time after the one before it, in the order you arranged
 * Today, around your meetings. With the
 * pomodoro timer on, a task takes it in focus sessions as the timer sizes them, each followed by a
 * break; a meeting counts as one. A focus session is split around a meeting only when every piece is
 * at least half an hour; otherwise it goes after the meeting. The space left before a meeting when
 * the next session, or a half-hour piece of it, doesn't fit there is a dead zone. The first task is
 * the one you're focusing on, and it starts where its focus session started; until one runs, it
 * starts now, so the day keeps moving back while you're not at it.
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

/**
 * Today's tasks laid out: their slots, the dead zones before meetings that no task fits in, and the
 * long breaks between focus sessions (epoch ms). A short break is just the space between two slots.
 */
export interface DayPlan {
  slots: TaskSlot[];
  dead: [number, number][];
  breaks: [number, number][];
}

/** How long the calendar gives a task in Today with no estimate, in minutes, so every open one is on it in Today's order. */
export const UNESTIMATED_MIN = 30;

export interface LayoutOptions {
  /** The timer's series, to lay each task out in its focus sessions with a break after each. Without it, each in one stretch. */
  series?: PlanSeries | null;
  /** Focus done today on each task, in ms: each takes what's left of its estimate. */
  spent?: Record<string, number>;
  /** A break running before the first session. */
  rest?: PlanBreak | null;
}

/**
 * Lays \`tasks\` out one after another from \`from\`, around \`busy\`, up to \`until\`. A task that doesn't
 * fit before \`until\` is left out, and so is every task after it.
 */
export function layoutTasks(tasks: PlanTask[], busy: [number, number][], from: number, until: number, { series = null, spent = {}, rest = null }: LayoutOptions = {}): DayPlan {
  const slots: TaskSlot[] = [];
  const dead: [number, number][] = [];
  const breaks: [number, number][] = rest?.long && rest.to > rest.from ? [[rest.from, rest.to]] : [];
  let t = from;
  let session = series?.session ?? 0;
  // The break owed before the next focus session: none before the first.
  let owed: { ms: number; long: boolean } | null = null;
  for (const task of tasks) {
    const pieces: [number, number][] = [];
    const skipped: [number, number][] = [];
    const rested: [number, number][] = [];
    let at = t;
    let k = session;
    let left = 0;
    for (const length of taskSessions(task.minutes * MIN, spent[task.id] ?? 0, series?.focusMs ?? null)) {
      left = length;
      let rest = owed;
      // A short break before a session that then doesn't fit is part of the dead zone after it.
      let deadFrom: number | null = null;
      while (left > 0 && at < until) {
        const inside = busy.find(([s, e]) => s <= at && at < e);
        if (inside) {
          at = inside[1];
          rest = null;
          deadFrom = null;
          continue;
        }
        const next = busy.find(([s]) => s > at);
        const gapEnd = Math.min(next ? next[0] : until, until);
        if (rest) {
          if (rest.long) rested.push([at, Math.min(at + rest.ms, gapEnd)]);
          else deadFrom = at;
          at += rest.ms;
          rest = null;
          continue;
        }
        if (left <= gapEnd - at) {
          pieces.push([at, at + left]);
          at += left;
          left = 0;
          break;
        }
        // Fill the gap, but leave at least a half-hour piece for after the meeting.
        const piece = Math.min(gapEnd - at, left - MIN_PIECE);
        const filled = piece >= MIN_PIECE ? piece : 0;
        if (filled) {
          pieces.push([at, at + filled]);
          left -= filled;
        }
        // What's left before the meeting stays empty.
        const empty = filled ? at + filled : (deadFrom ?? at);
        if (gapEnd < until && empty < gapEnd) skipped.push([empty, gapEnd]);
        deadFrom = null;
        at = gapEnd;
      }
      if (left > 0) break;
      if (series) {
        owed = k === SESSIONS - 1 ? { ms: series.longBreakMs, long: true } : { ms: series.breakMs, long: false };
        k = (k + 1) % SESSIONS;
      }
    }
    if (left > 0) break;
    pieces.forEach(([start, end], i) => slots.push({ id: task.id, title: task.title, start, end, part: i + 1, parts: pieces.length }));
    dead.push(...skipped);
    breaks.push(...rested.filter(([s, e]) => e > s));
    t = at;
    session = k;
  }
  return { slots, dead, breaks };
}

/**
 * Today's tasks laid out by the timer: the task you're focusing on first (or Today's first, with no
 * task set), each for what's left of its estimate after today's focus on it (the time the timer
 * counts down from), from when the focus session running began or when the break running ends, or
 * from now while neither runs.
 */
export function planDay(tasks: PlanTask[], busy: [number, number][], now: number, until: number, timer: PomodoroForPlan): DayPlan {
  const focused = tasks.find((t) => t.id === timer.task);
  const ordered = focused ? [focused, ...tasks.filter((t) => t !== focused)] : tasks;
  // Focusing on a task that isn't in Today (or one you've just finished), they wait for you to start one.
  const aligned = timer.start !== null && (!timer.focusing || !!focused || timer.task === null);
  return layoutTasks(ordered, busy, aligned ? timer.start! : now, until, { series: timer.series, spent: timer.spent, rest: aligned ? timer.rest : null });
}

/** What the calendar has at a moment, until when (epoch ms): see nowOnCalendar. */
export type NowOnCalendar =
  | { kind: "meeting"; title: string; until: number }
  | { kind: "task"; id: string; title: string; until: number }
  | { kind: "break"; long: boolean; until: number; /** A break on the calendar's own title (see isBreakEvent). */ title?: string }
  | { kind: "dead"; until: number };

/** The parts of \`span\` outside every one of \`cuts\` (epoch ms), in order. */
export function spanWithout([from, to]: [number, number], cuts: [number, number][]): [number, number][] {
  let parts: [number, number][] = [[from, to]];
  for (const [cs, ce] of cuts) {
    parts = parts.flatMap(([s, e]): [number, number][] => {
      if (ce <= s || cs >= e) return [[s, e]];
      return [...(cs > s ? [[s, cs] as [number, number]] : []), ...(ce < e ? [[ce, e] as [number, number]] : [])];
    });
  }
  return parts;
}

export type MeetingTimes = { title: string; start: string; end: string; my_response?: string | null };

/** A task's block, as far as what's on the calendar goes. */
type SlotTimes = Pick<TaskSlot, "id" | "title" | "start" | "end">;
/** What the calendar lays out, as far as what's on it at a moment goes (see nowOnCalendar). */
type PlanTimes = { slots: SlotTimes[]; dead: [number, number][]; breaks: [number, number][] };

/**
 * Whether an event on the calendar is a break rather than a meeting: one with "lunch" in its title.
 * It still keeps tasks out of its time, but it's drawn and shown as a break.
 */
export const isBreakEvent = (ev: { title: string }): boolean => /\blunch\b/i.test(ev.title);

/** The event you haven't declined under way at \`now\`, a break or a meeting (the latest to start, if they overlap), and when it ends. */
function eventNow(events: MeetingTimes[], now: number, breaks: boolean): { title: string; until: number } | null {
  const ev = events
    .filter((ev) => ev.my_response !== "declined" && isBreakEvent(ev) === breaks && new Date(ev.start).getTime() <= now && now < new Date(ev.end).getTime())
    .sort((a, b) => new Date(b.start).getTime() - new Date(a.start).getTime())[0];
  return ev ? { title: ev.title, until: new Date(ev.end).getTime() } : null;
}

/** The meeting you haven't declined under way at \`now\` (the latest to start, if they overlap), and when it ends; a break on the calendar (lunch) isn't one. */
export const meetingNow = (events: MeetingTimes[], now: number) => eventNow(events, now, false);

/** The break on the calendar (lunch; see isBreakEvent) you haven't declined under way at \`now\`, and when it ends. */
export const breakEventNow = (events: MeetingTimes[], now: number) => eventNow(events, now, true);

/**
 * What the calendar has at \`now\`: a meeting you haven't declined (the latest to start, if they
 * overlap), else a break on the calendar (lunch, with its title), else a task's block, else the break
 * between focus sessions running (\`rest\`, or a long one laid out), else a dead zone before a
 * meeting; null for nothing.
 */
export function nowOnCalendar(plan: PlanTimes, events: MeetingTimes[], rest: PlanBreak | null, now: number): NowOnCalendar | null {
  const during = (from: number, to: number) => from <= now && now < to;
  const meeting = meetingNow(events, now);
  if (meeting) return { kind: "meeting", ...meeting };
  const lunch = breakEventNow(events, now);
  if (lunch) return { kind: "break", long: true, ...lunch };
  const slot = plan.slots.find((s) => during(s.start, s.end));
  if (slot) return { kind: "task", id: slot.id, title: slot.title, until: slot.end };
  if (rest && during(rest.from, rest.to)) return { kind: "break", long: rest.long, until: rest.to };
  const long = plan.breaks.find(([from, to]) => during(from, to));
  if (long) return { kind: "break", long: true, until: long[1] };
  const dead = plan.dead.find(([from, to]) => during(from, to));
  return dead ? { kind: "dead", until: dead[1] } : null;
}

/** When the working day ends, local time: Today's tasks running past it are its excess (see pastDayEnd). */
export const DAY_END_HOUR = 17;

/** How long, in whole minutes, the tasks laid out in \`plan\` run past \`dayEnd\` (epoch ms): 0 when they're done by then. */
/** How far ahead Today's tasks are laid out to see how long they run over: a week, so none is left out. */
const OVERRUN_SPAN_MS = 7 * 86_400_000;

/**
 * How long Today's tasks, laid out from \`now\` around \`busy\`, run past \`dayEnd\`, in minutes, and when
 * they're done. Laid out past midnight too: cut there, a day too full to finish would show none.
 */
export function todayOverrun(tasks: PlanTask[], busy: [number, number][], now: number, dayEnd: number, timer: PomodoroForPlan): { minutes: number; doneAt: number } {
  const minutes = pastDayEnd(planDay(tasks, busy, now, now + OVERRUN_SPAN_MS, timer), dayEnd);
  return { minutes, doneAt: dayEnd + minutes * 60_000 };
}

export function pastDayEnd(plan: Pick<DayPlan, "slots">, dayEnd: number): number {
  const done = plan.slots.reduce((last, s) => Math.max(last, s.end), -Infinity);
  return Math.max(0, Math.round((done - dayEnd) / 60_000));
}

/** What Current focus says in a dead zone before a meeting: it's for the small things. */
export const DEAD_ZONE_FOCUS = "Messages and planning";

/**
 * What Current focus shows for what the calendar has (\`at\`), with the pomodoro timer (\`timer\`, null
 * when stopped) at \`now\`: its name; how long is left, in ms (during a meeting or a break on the
 * calendar, to its end; otherwise, while a series runs or is paused, the timer's time left; stopped,
 * to the end of what the calendar has; none in a dead zone); and whether the timer is paused (never
 * during an event).
 */
export function focusNow(at: NowOnCalendar | null, timer: PomodoroNow | null, now: number): { name: string | null; left: number | null; paused: boolean } {
  const event = at?.kind === "meeting" || (at?.kind === "break" && !!at.title);
  const name = !at ? null : at.kind === "meeting" || at.kind === "task" ? at.title : at.kind === "break" ? (at.title ?? (at.long ? "Long break" : "Break")) : DEAD_ZONE_FOCUS;
  const left = at?.kind === "dead" ? null : event ? at!.until - now : timer ? timer.remainingMs : at ? at.until - now : null;
  return { name, left, paused: !event && !!timer?.paused };
}

/** The calendar as the floating orb needs it to show Current focus by its own clock (see FloatingFocus). */
export interface FocusCalendar extends PlanTimes {
  meetings: MeetingTimes[];
}

export function focusCalendar(plan: DayPlan, events: MeetingTimes[]): FocusCalendar {
  return {
    slots: plan.slots.map(({ id, title, start, end }) => ({ id, title, start, end })),
    dead: plan.dead,
    breaks: plan.breaks,
    meetings: events.map(({ title, start, end, my_response }) => ({ title, start, end, my_response })),
  };
}

// ---- shared between the Tasks list, which knows Today's order and estimates, and the calendar

const TASKS_KEY = "today-plan-tasks";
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

// ---- tasks finished in their block on the calendar

/** A task's block on the calendar that it was finished in: from when the block began to when it was done (epoch ms). */
export interface KeptBlock {
  id: string;
  title: string;
  start: number;
  end: number;
}

/** For a day: the task whose block the calendar last had under way, since when, and when that was seen; and the blocks of tasks finished in theirs. */
export interface CalendarTrail {
  day: string;
  current: { id: string; title: string; since: number; seen: number } | null;
  kept: KeptBlock[];
}

/** How long the calendar can go unseen and still count a task's block under way as one stretch. */
const SEEN_GAP = 5 * MIN;

/**
 * The trail after the calendar lays the day out again at \`now\` (see CalendarTrail). A task finished
 * (\`finished\` gives when, or null while it's open) while its block was under way keeps that block,
 * from when it began until it was done; one opened again loses it. Without the timer a task's block
 * starts at now, moving along, so it's taken to have begun when the calendar first had it under way.
 */
export function followCalendar(trail: CalendarTrail | null, day: string, slots: TaskSlot[], finished: (id: string) => number | null, now: number): CalendarTrail {
  const prev = trail?.day === day ? trail : { day, current: null, kept: [] };
  const kept = prev.kept.filter((k) => finished(k.id) !== null);
  const was = prev.current;
  const doneAt = was ? finished(was.id) : null;
  if (was && doneAt !== null && doneAt >= was.since && !kept.some((k) => k.id === was.id && k.start === was.since)) {
    kept.push({ id: was.id, title: was.title, start: was.since, end: Math.min(doneAt, now) });
  }
  const slot = slots.find((s) => s.start <= now && now < s.end);
  const going = slot && was && was.id === slot.id && now - was.seen <= SEEN_GAP;
  const current = slot ? { id: slot.id, title: slot.title, since: going ? Math.min(was.since, slot.start) : slot.start, seen: now } : null;
  return { day, current, kept };
}

const TRAIL_KEY = "calendar-trail";
const trailListeners = new Set<() => void>();
let trailRaw = read(TRAIL_KEY) ?? "";

function parsedTrail(raw: string): CalendarTrail | null {
  try {
    return raw ? (JSON.parse(raw) as CalendarTrail) : null;
  } catch {
    return null;
  }
}

/** How often the trail is saved just to note that the same block is still under way. */
const SEEN_EVERY = MIN;

/**
 * Follows the calendar's day as laid out at \`now\` (see followCalendar), saving the trail when it
 * changes (and now and then while the same block is still under way). Those showing the kept blocks
 * hear of it only when they change.
 */
export function trackCalendar(day: string, slots: TaskSlot[], finished: (id: string) => number | null, now: number) {
  const prev = parsedTrail(trailRaw);
  const next = followCalendar(prev, day, slots, finished, now);
  const same = (a: CalendarTrail | null, b: CalendarTrail) =>
    !!a && a.day === b.day && a.current?.id === b.current?.id && a.current?.since === b.current?.since && JSON.stringify(a.kept) === JSON.stringify(b.kept);
  if (same(prev, next) && (!next.current || now - (prev?.current?.seen ?? 0) < SEEN_EVERY)) return;
  const raw = JSON.stringify(next);
  trailRaw = raw;
  write(TRAIL_KEY, raw);
  if (JSON.stringify(prev?.day === day ? prev.kept : []) !== JSON.stringify(next.kept)) for (const l of trailListeners) l();
}

const subscribeTrail = (l: () => void) => {
  trailListeners.add(l);
  return () => trailListeners.delete(l);
};

/** The blocks of \`day\`'s tasks finished in theirs (see followCalendar). */
export function useKeptBlocks(day: string): KeptBlock[] {
  const raw = useSyncExternalStore(subscribeTrail, () => trailRaw);
  return useMemo(() => {
    const trail = parsedTrail(raw);
    return trail?.day === day ? trail.kept : [];
  }, [raw, day]);
}

// ---- dead zones held where they began

/** When each dead zone now under way began, by its end (the meeting it's before), epoch ms. */
export type DeadStarts = Record<string, number>;

/**
 * The dead zones as laid out, each under way one starting where it was first seen to (see
 * deadStartsSeen), rather than at now: laid out from now, it would shrink as now moves through it.
 */
export function holdDeadZones(dead: [number, number][], held: DeadStarts, slots: Pick<TaskSlot, "start" | "end">[] = []): [number, number][] {
  return dead.map(([from, to]) => {
    const start = Math.min(from, held[String(to)] ?? from);
    // Never back over a task's block laid out since: a task added after it began comes first.
    const after = slots.filter((s) => s.end > start && s.end <= from).reduce((last, s) => Math.max(last, s.end), start);
    return [after, to];
  });
}

/**
 * The dead zones' starts as held, with the start of each under way at \`now\` that isn't held yet, and
 * without those whose meeting has begun.
 */
export function deadStartsSeen(dead: [number, number][], held: DeadStarts, now: number): DeadStarts {
  const next: DeadStarts = Object.fromEntries(Object.entries(held).filter(([to]) => Number(to) > now));
  for (const [from, to] of dead) if (from <= now && now < to && next[String(to)] === undefined) next[String(to)] = from;
  return next;
}

const DEAD_KEY = "dead-zone-starts";
const deadListeners = new Set<() => void>();
let deadRaw = read(DEAD_KEY) ?? "{}";
const parsedDead = (raw: string): DeadStarts => {
  try {
    return JSON.parse(raw) as DeadStarts;
  } catch {
    return {};
  }
};

/** Notes the start of each dead zone under way at \`now\` that isn't held yet (see deadStartsSeen), telling those that show them. */
export function trackDeadZones(dead: [number, number][], now: number) {
  const raw = JSON.stringify(deadStartsSeen(dead, parsedDead(deadRaw), now));
  if (raw === deadRaw) return;
  deadRaw = raw;
  write(DEAD_KEY, raw);
  for (const l of deadListeners) l();
}

const subscribeDead = (l: () => void) => {
  deadListeners.add(l);
  return () => deadListeners.delete(l);
};

/** The dead zones' held starts (see holdDeadZones). */
export function useDeadStarts(): DeadStarts {
  const raw = useSyncExternalStore(subscribeDead, () => deadRaw);
  return useMemo(() => parsedDead(raw), [raw]);
}
