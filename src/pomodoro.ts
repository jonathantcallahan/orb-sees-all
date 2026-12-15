/**
 * The pomodoro timer, turned on in Settings: it sits above the calendar, and its current block is
 * drawn on the calendar too.
 *
 * A series is four focus sessions, each followed by a break (the last a long one, of 15 minutes), and
 * repeats until you stop it or its day ends: each day the timer waits, stopped, for you to start it. The timer is a clock rather than a
 * countdown: it keeps when the series started and how long it's been paused, and works out where in
 * the series it is from the time now. So it carries on across reloads and relaunches without anything
 * ticking in the background, and goes from block to block on its own.
 *
 * It can be stopped from its menu (it reads 00:00 and its current block leaves the calendar, until
 * started again), switched between a focus session and a break (the next one, from its full
 * length), and holds the task you're focusing on: one dragged into Today's "Active pomodoro
 * task". Its focus sessions are then sized for that task: one for what's left of its estimate, or
 * for a task over 45 minutes, sessions of the usual length (the last one what's left, when less).
 * The focus time done today stays on the calendar when the series is stopped or given new
 * lengths. A restart clears what it starts over: Restart series the series' focus time, Restart
 * timer the part done of the block it restarts (the sessions finished before it stay).
 *
 * Kept in localStorage, like the theme and the orb's look, so it shows from the first frame.
 */
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";

export type PomodoroPhase = "focus" | "break";

/** How many focus sessions a series has (the timer's square has a quarter for each). */
export const SESSIONS = 4;

/** The blocks of one series, in order: a focus session, then a break, four times (the last break a long one). Then it starts over. */
export const SERIES: PomodoroPhase[] = Array.from({ length: SESSIONS }, () => ["focus", "break"] as PomodoroPhase[]).flat();

export interface PomodoroSettings {
  on: boolean;
  /** How long each focus session lasts, in minutes. */
  focusMin: number;
  /** How long each break lasts, in minutes. */
  breakMin: number;
}

export const POMODORO_DEFAULTS: PomodoroSettings = { on: false, focusMin: 25, breakMin: 5 };

/** How long the break that ends a series is, in minutes (or a break's usual length, when longer). */
export const LONG_BREAK_MIN = 15;

/** The longest a session or break can be set to, in minutes. */
export const POMODORO_MAX_MIN = 180;

/** Where the series is in time: when it started, and its pauses (in ms since the epoch). */
export interface PomodoroClock {
  startedAt: number;
  /** When it was paused, while it is. */
  pausedAt: number | null;
  /** Everything it's been paused before the current pause, in ms. */
  pausedMs: number;
  /**
   * The recent pauses before the current one, [from, to], oldest first: so a finished block's end
   * is placed where it really was on the calendar. (Older ones are folded into startedAt.)
   */
  pauses?: [number, number][];
  /**
   * When this clock began, for real: Restart timer backdates startedAt so the series carries on from
   * the block it restarted, and the blocks before that didn't happen at the times it implies.
   */
  since?: number;
  /** The task its focus sessions are sized for, from a block on. */
  plan?: FocusPlan;
  /** While it's held through a meeting or dead zone (see heldThrough): when that ends and it carries on. */
  heldUntil?: number;
}

/** The task you're focusing on, which a series' focus sessions are sized for. */
export interface FocusPlan {
  task: string;
  estimateMs: number;
  /** Focus already done on it today, before this clock. */
  spentMs: number;
  /** The first block, counted from the clock's start, sized for it. */
  fromBlock: number;
}

const MIN = 60_000;
/** A task up to this long is focused on in one session; a longer one in sessions of the usual length. */
const ONE_SESSION_MS = 45 * MIN;

/**
 * What's left of a task's estimate after the focus done on it. Once its estimate is used up and it
 * still isn't done, it's another round of it.
 */
export function taskLeftMs(estimateMs: number, spentMs: number): number {
  const left = estimateMs - (spentMs % estimateMs);
  return left < MIN ? estimateMs : left;
}

/**
 * How long a focus session on a task is: what's left of its estimate, or for a task over 45
 * minutes, the usual length (what's left, when less).
 */
export function taskFocusMs(estimateMs: number, spentMs: number, focusMs: number): number {
  const left = taskLeftMs(estimateMs, spentMs);
  return estimateMs > ONE_SESSION_MS ? Math.min(focusMs, left) : left;
}

/**
 * The focus sessions a task still takes, as the timer sizes them (see taskFocusMs), in ms; with no
 * usual length (the timer off), what's left of it in one.
 */
export function taskSessions(estimateMs: number, spentMs: number, focusMs: number | null): number[] {
  let left = taskLeftMs(estimateMs, spentMs);
  if (focusMs === null || estimateMs <= ONE_SESSION_MS) return [left];
  const sessions: number[] = [];
  for (; left >= MIN; left -= Math.min(focusMs, left)) sessions.push(Math.min(focusMs, left));
  return sessions;
}

/** The most pauses kept apart; older ones are long before the current block. */
const PAUSES_KEPT = 40;

/** The timer at a moment. */
export interface PomodoroNow {
  /** Which block of the series (see SERIES) is running. */
  index: number;
  /** Which focus session of the series it is, from 0: during a break, the one just done. */
  session: number;
  phase: PomodoroPhase;
  /** How long the block is, and how much of it is left, in ms. */
  lengthMs: number;
  remainingMs: number;
  paused: boolean;
  /** While it's held through a meeting or dead zone, when it carries on; else null. */
  heldUntil: number | null;
  /**
   * When it will end if it isn't paused again, and when it began as the calendar shows it: its
   * full length before its end, so a pause moves its start later rather than stretching it.
   */
  start: number;
  end: number;
}

const isLongBreak = (index: number) => index === SERIES.length - 1;

/** The break the timer is in at \`t\`, as the calendar lays tasks out after it: none during focus. */
export function restOf(t: PomodoroNow): PlanBreak | null {
  return t.phase === "focus" ? null : { from: t.start, to: t.end, long: isLongBreak(t.index) };
}

/** How long block \`index\` of the series is, before any sizing for a task. */
const blockMs = (index: number, s: PomodoroSettings) =>
  (SERIES[index] === "focus" ? s.focusMin : isLongBreak(index) ? Math.max(s.breakMin, LONG_BREAK_MIN) : s.breakMin) * MIN;

/** One block of a series: which (from the clock's start, and in SERIES), when it begins in running time (pauses not counted), and how long it is. */
interface Block {
  n: number;
  index: number;
  phase: PomodoroPhase;
  startMs: number;
  lengthMs: number;
}

/** The clock's blocks, in order, without end: focus sessions from its plan's block on are sized for its task. */
function* blocks(clock: PomodoroClock, settings: PomodoroSettings): Generator<Block> {
  const plan = clock.plan;
  let spent = plan?.spentMs ?? 0;
  let startMs = 0;
  for (let n = 0; ; n++) {
    const index = n % SERIES.length;
    const phase = SERIES[index];
    const sized = phase === "focus" && !!plan && n >= plan.fromBlock;
    const lengthMs = sized ? Math.max(taskFocusMs(plan.estimateMs, spent, blockMs(index, settings)), MIN) : blockMs(index, settings);
    yield { n, index, phase, startMs, lengthMs };
    if (sized) spent += lengthMs;
    startMs += lengthMs;
  }
}

/** How long the clock has run at `now`, pauses not counted. */
const runningAt = (clock: PomodoroClock, now: number) => Math.max(0, (clock.pausedAt ?? now) - clock.startedAt - clock.pausedMs);

/** The block the clock is in at `now`. */
function blockAt(clock: PomodoroClock, settings: PomodoroSettings, now: number): Block {
  const running = runningAt(clock, now);
  for (const b of blocks(clock, settings)) if (running < b.startMs + b.lengthMs) return b;
  throw new Error("unreachable");
}

/** Where the series is at `now`. */
export function pomodoroAt(clock: PomodoroClock, settings: PomodoroSettings, now: number): PomodoroNow {
  const { index, phase, startMs, lengthMs } = blockAt(clock, settings, now);
  const remainingMs = startMs + lengthMs - runningAt(clock, now);
  const session = SERIES.slice(0, index + 1).filter((p) => p === "focus").length - 1;
  const end = now + remainingMs;
  return { index, session, phase, lengthMs, remainingMs, paused: clock.pausedAt !== null, heldUntil: clock.heldUntil ?? null, start: end - lengthMs, end };
}

/** The focus the clock has done on its plan's task up to `now`: sessions finished, and with `current` the part done of the one it's in. */
export function planFocusDone(clock: PomodoroClock, settings: PomodoroSettings, now: number, current = true): number {
  const plan = clock.plan;
  if (!plan) return 0;
  const running = runningAt(clock, now);
  let sum = 0;
  for (const b of blocks(clock, settings)) {
    if (b.startMs >= running) break;
    if (b.phase !== "focus" || b.n < plan.fromBlock) continue;
    if (b.startMs + b.lengthMs <= running) sum += b.lengthMs;
    else if (current) sum += running - b.startMs;
  }
  return sum;
}

/**
 * The moment the series had run for \`runningMs\` (paused time not counted): its start, plus every
 * pause that began before then. Pauses older than those kept are already in startedAt.
 */
function wallTime(clock: PomodoroClock, runningMs: number): number {
  const kept = clock.pauses ?? [];
  // Those folded into startedAt, which were all before any of the kept ones.
  const folded = clock.pausedMs - kept.reduce((sum, [from, to]) => sum + (to - from), 0);
  let t = clock.startedAt + folded + runningMs;
  for (const [from, to] of kept) {
    // A pause from the very moment a session ends belongs after it, not inside it.
    if (from >= t) break;
    t += to - from;
  }
  return t;
}

export const startClock = (now: number): PomodoroClock => ({ startedAt: now, pausedAt: null, pausedMs: 0, since: now });

/** How much of the block is done, 0 to 1: smoothly while it runs, where it stopped while paused. */
export function blockDone(t: PomodoroNow, now: number): number {
  const done = t.paused ? 1 - t.remainingMs / t.lengthMs : (now - t.start) / t.lengthMs;
  return Math.min(Math.max(done, 0), 1);
}

/**
 * The focus sessions the clock has run up to \`now\`, as [from, to] (ms since the epoch), oldest
 * first: those finished, and with \`current\` the part done of the one it's in. Each as long as the
 * focus it held, ending where it ended (or was set aside): a pause in it moves its start later, as
 * on the calendar, rather than stretching it. Only what's happened since the clock began (see
 * since), in the last day.
 */
export function focusDone(clock: PomodoroClock, settings: PomodoroSettings, now: number, current = false): [number, number][] {
  const at = clock.pausedAt ?? now;
  const running = runningAt(clock, now);
  const since = Math.max(clock.since ?? clock.startedAt, now - 86_400_000);
  const out: [number, number][] = [];
  for (const { phase, startMs: t, lengthMs: length } of blocks(clock, settings)) {
    if (t >= running) break;
    const finished = t + length <= running;
    if (phase === "focus" && (finished || current)) {
      const to = finished ? wallTime(clock, t + length) : at;
      const from = Math.max(to - (finished ? length : running - t), since);
      if (to > from) out.push([from, to]);
    }
  }
  return out;
}

/** The clock with its focus sessions sized for \`plan\`'s task, or as it is without one. */
const withPlan = (clock: PomodoroClock, plan: FocusPlan | null): PomodoroClock => (plan ? { ...clock, plan } : clock);

/**
 * A clock at block \`index\` of the series, now, running, \`intoMs\` into it (from its full length
 * unless told otherwise): the blocks before it count as done, so the next ones follow on from it.
 * With a plan, its focus sessions from this block on are sized for its task.
 */
function clockAtBlock(index: number, settings: PomodoroSettings, now: number, plan: FocusPlan | null = null, intoMs = 0): PomodoroClock {
  const before = SERIES.slice(0, index).reduce((sum, _, i) => sum + blockMs(i, settings), 0);
  return withPlan({ ...startClock(now - intoMs - before), since: now }, plan && { ...plan, fromBlock: index });
}

/** The clock with the block it's in started over from its full length, now, running. */
export function restartBlockClock(clock: PomodoroClock, settings: PomodoroSettings, now: number, plan: FocusPlan | null = null): PomodoroClock {
  return clockAtBlock(pomodoroAt(clock, settings, now).index, settings, now, plan);
}

/**
 * The clock moved on to the next block of \`phase\` (a break from a focus session, a focus session
 * from a break), from its full length, now, running. Already in one, the clock unchanged.
 */
export function switchPhaseClock(clock: PomodoroClock, settings: PomodoroSettings, phase: PomodoroPhase, now: number, plan: FocusPlan | null = null): PomodoroClock {
  const { index } = pomodoroAt(clock, settings, now);
  if (SERIES[index] === phase) return clock;
  let next = (index + 1) % SERIES.length;
  while (SERIES[next] !== phase) next = (next + 1) % SERIES.length;
  return clockAtBlock(next, settings, now, plan);
}

export const pauseClock = (c: PomodoroClock, now: number): PomodoroClock => (c.pausedAt === null ? { ...c, pausedAt: now } : c);

export const resumeClock = (c: PomodoroClock, now: number): PomodoroClock =>
  c.pausedAt === null
    ? c
    : { ...c, pausedAt: null, pausedMs: c.pausedMs + (now - c.pausedAt), pauses: [...(c.pauses ?? []), [c.pausedAt, now] as [number, number]].slice(-PAUSES_KEPT) };

/** The clock no longer held: paused, it stays paused until you carry on. */
const withoutHold = ({ heldUntil: _, ...c }: PomodoroClock): PomodoroClock => c;

/**
 * The clock held through \`busy\` (meetings and dead zones, [from, to]) up to \`now\`: running into one,
 * it's paused from where that begins and carries on where it ends (or where the last of several in a
 * row ends), so that time isn't focus on its task. A pause of your own stays as it is.
 */
export function heldThrough(clock: PomodoroClock, busy: [number, number][], now: number): PomodoroClock {
  let c = clock;
  for (let step = 0; step < 100; step++) {
    const until = c.heldUntil;
    if (until !== undefined) {
      const after = busy.find(([from, to]) => from <= until && to > until);
      if (after) c = { ...c, heldUntil: after[1] };
      else if (until <= now) c = resumeClock(withoutHold(c), until);
      else return c;
      continue;
    }
    if (c.pausedAt !== null) return c;
    // Running since it began or last carried on: a meeting over before that doesn't hold it.
    const runningFrom = Math.max(c.since ?? c.startedAt, ...(c.pauses ?? []).map(([, to]) => to));
    const next = busy.filter(([from, to]) => to > runningFrom && from < now).sort((a, b) => a[0] - b[0])[0];
    if (!next) return c;
    c = { ...pauseClock(c, Math.max(next[0], runningFrom)), heldUntil: next[1] };
  }
  return c;
}

/** Time left as "24:59", or "1:04:59" past an hour. A block's last second reads 0:01, never 0:00. */
export function formatRemaining(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

/** A length typed in Settings, as whole minutes within range. */
export function clampMinutes(value: number, fallback: number): number {
  return Number.isFinite(value) ? Math.min(POMODORO_MAX_MIN, Math.max(1, Math.round(value))) : fallback;
}

// ---- stored, and shared by Settings and the timer

const SETTINGS_KEY = "pomodoro";
// A new key since breaks come after every session: a clock kept for the old order (three sessions,
// then a break) would land part way into some other block, so it starts a fresh series instead.
const CLOCK_KEY = "pomodoro-clock-2";
const OLD_CLOCK_KEY = "pomodoro-clock";
/** Set while it's on but stopped from its menu. */
const STOPPED_KEY = "pomodoro-stopped";
/** The id of the task you're focusing on. */
const TASK_KEY = "pomodoro-task";
/** Its estimate, in ms. */
const ESTIMATE_KEY = "pomodoro-task-estimate";
/** Focus done today on each task, from series set aside: what's left of a task's estimate counts it. */
const SPENT_KEY = "pomodoro-spent";
/** Today's focus time from series since set aside (stopped, given new lengths), so it stays on the calendar. */
const DONE_KEY = "pomodoro-done";

interface Stored {
  /** The day it's for (its midnight): a new one starts with no focus done (see newDay). */
  day: number;
  settings: PomodoroSettings;
  /** The series running, or null: off in Settings, or on but stopped. */
  clock: PomodoroClock | null;
  task: string | null;
  /** The task's estimate, in ms, when it has one: its focus sessions are sized for it (see FocusPlan). */
  estimate: number | null;
  /** Focus time done today in series set aside, [from, to]. */
  done: [number, number][];
  /** Focus done today on each task in series set aside, in ms, by task id. */
  spent: Record<string, number>;
}

/** Midnight this morning, local time. */
const startOfToday = () => new Date().setHours(0, 0, 0, 0);

/** Only what's today. */
const today = (blocks: [number, number][]) => blocks.filter(([, to]) => to > startOfToday());

/** Started before \`dayStart\`: the timer doesn't carry a series into a new day, it waits for you to start one. */
export const fromEarlierDay = (clock: PomodoroClock, dayStart: number) => (clock.since ?? clock.startedAt) < dayStart;

function read<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function load(): Stored {
  localStorage.removeItem(OLD_CLOCK_KEY);
  const stored = read<Partial<PomodoroSettings>>(SETTINGS_KEY) ?? {};
  const settings: PomodoroSettings = {
    on: stored.on === true,
    focusMin: clampMinutes(Number(stored.focusMin), POMODORO_DEFAULTS.focusMin),
    breakMin: clampMinutes(Number(stored.breakMin), POMODORO_DEFAULTS.breakMin),
  };
  const stopped = localStorage.getItem(STOPPED_KEY) === "1";
  const clock = settings.on && !stopped ? read<PomodoroClock>(CLOCK_KEY) : null;
  const spent = read<{ day: number; ms: Record<string, number> }>(SPENT_KEY);
  const s: Stored = {
    day: startOfToday(),
    settings,
    clock,
    task: settings.on ? localStorage.getItem(TASK_KEY) : null,
    estimate: settings.on ? Number(localStorage.getItem(ESTIMATE_KEY)) || null : null,
    done: today(read<[number, number][]>(DONE_KEY) ?? []),
    spent: spent?.day === startOfToday() ? spent.ms : {},
  };
  // Each day it waits for you to start it: on with no series, or one from an earlier day, it's
  // stopped, and that series' focus was the earlier day's, not today's.
  if (!settings.on || stopped || (clock && !fromEarlierDay(clock, startOfToday()))) return s;
  const next = { ...s, clock: null, task: null, estimate: null };
  write(next);
  return next;
}

/** A new day: a series still running from the day before stops as of midnight, and none of that day's focus counts as this one's. */
function newDay(s: Stored, dayStart: number): Stored {
  const old = !!s.clock && fromEarlierDay(s.clock, dayStart);
  return { ...s, day: dayStart, spent: {}, done: today(s.done), ...(old ? { clock: null, task: null, estimate: null } : {}) };
}

let state: Stored | null = null;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

/** Today's meetings and dead zones, [from, to], as the calendar has them: the timer is held through each (see heldThrough). */
let busy: [number, number][] = [];
let busyRaw = "[]";

/**
 * The timer as of now: on a new day it starts over (see newDay), and a series that's run into a
 * meeting or dead zone is held through it. A change is saved, and told just after (not while
 * whoever asked is drawing).
 */
function current(): Stored {
  let s = (state ??= load());
  if (s.day !== startOfToday()) s = newDay(s, startOfToday());
  const clock = s.clock && heldThrough(s.clock, busy, Date.now());
  if (clock !== s.clock) s = { ...s, clock };
  if (s === state) return s;
  state = s;
  write(s);
  queueMicrotask(notify);
  return s;
}

let settleTimer: ReturnType<typeof setTimeout> | undefined;

/** Brings the timer up to now, then waits for its next change: where it's held until, or the next meeting or dead zone while it runs. */
function settle() {
  const s = current();
  clearTimeout(settleTimer);
  const now = Date.now();
  const at = s.clock?.heldUntil ?? (s.clock && s.clock.pausedAt === null ? Math.min(...busy.map(([from]) => from).filter((from) => from > now)) : Infinity);
  if (Number.isFinite(at)) settleTimer = setTimeout(settle, Math.min(at - now + 50, 2 ** 31 - 1));
}

/** Tells the timer today's meetings and dead zones, as the calendar has them now. */
export function setPomodoroBusy(spans: [number, number][]) {
  const raw = JSON.stringify(spans);
  if (raw === busyRaw) return;
  busyRaw = raw;
  busy = spans;
  settle();
}

function write(next: Stored) {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(next.settings));
  if (next.clock) localStorage.setItem(CLOCK_KEY, JSON.stringify(next.clock));
  else localStorage.removeItem(CLOCK_KEY);
  if (next.settings.on && !next.clock) localStorage.setItem(STOPPED_KEY, "1");
  else localStorage.removeItem(STOPPED_KEY);
  if (next.task) localStorage.setItem(TASK_KEY, next.task);
  else localStorage.removeItem(TASK_KEY);
  if (next.task && next.estimate) localStorage.setItem(ESTIMATE_KEY, String(next.estimate));
  else localStorage.removeItem(ESTIMATE_KEY);
  localStorage.setItem(DONE_KEY, JSON.stringify(next.done));
  localStorage.setItem(SPENT_KEY, JSON.stringify({ day: startOfToday(), ms: next.spent }));
}

function save(next: Stored) {
  state = next;
  write(next);
  for (const l of listeners) l();
}

/** Pieces of focus shorter than this aren't kept when a series is set aside: a Stop or Restart just after starting leaves no sliver on the calendar. */
const MIN_KEPT_MS = 60_000;

/**
 * Today's focus time, with the series now running set aside: before it's stopped or replaced. The
 * part of the session it's in that's already done is kept (unless it's under a minute), or with
 * `current` false left out, for the block that's starting over.
 */
function setAside(s: Stored, now: number, current = true): [number, number][] {
  const running = s.clock ? focusDone(s.clock, s.settings, now, current).filter(([from, to]) => to - from >= MIN_KEPT_MS) : [];
  return today([...s.done, ...running]);
}

/**
 * Today's focus on each task, with what the series now running has done on its task: before it's
 * stopped or replaced. With \`current\` false, the part done of the session it's in is left out.
 */
function spentWith(s: Stored, now: number, current = true): Record<string, number> {
  const plan = s.clock?.plan;
  if (!plan) return s.spent;
  return { ...s.spent, [plan.task]: plan.spentMs + planFocusDone(s.clock!, s.settings, now, current) };
}

/** The plan for the task you're focusing on, from block \`fromBlock\`, or null with no task or no estimate. */
const planFor = (s: Pick<Stored, "task" | "estimate">, spent: Record<string, number>, fromBlock: number): FocusPlan | null =>
  s.task && s.estimate ? { task: s.task, estimateMs: s.estimate, spentMs: spent[s.task] ?? 0, fromBlock } : null;

/** Stopped, with the series set aside: its task goes back to Today's tasks. */
const ended = (s: Stored, now: number): Stored => ({ ...s, clock: null, task: null, estimate: null, spent: spentWith(s, now), done: setAside(s, now) });

/** Checks for a new day, and a meeting starting or ending, every half minute while anything shows the timer (by the wall clock, so sleep doesn't fool it). */
let dayCheck: ReturnType<typeof setInterval> | undefined;

const subscribe = (l: () => void) => {
  listeners.add(l);
  dayCheck ??= setInterval(settle, 30_000);
  return () => {
    listeners.delete(l);
    if (listeners.size) return;
    clearInterval(dayCheck);
    dayCheck = undefined;
  };
};

/**
 * Changes the settings. Turning the timer on shows it stopped, for you to start; turning it off
 * stops it; a new length starts a fresh series, since the old position wouldn't mean anything at
 * the new lengths (stopped, it stays stopped).
 */
export function setPomodoroSettings(change: Partial<PomodoroSettings>) {
  const s = current();
  const { settings, clock } = s;
  const next = { ...settings, ...change };
  const lengthsChanged = next.focusMin !== settings.focusMin || next.breakMin !== settings.breakMin;
  const now = Date.now();
  const spent = spentWith(s, now);
  const nextClock = !next.on || !settings.on ? null : clock && lengthsChanged ? withPlan(startClock(now), planFor(s, spent, 0)) : clock;
  const kept = nextClock === clock;
  save({
    day: s.day,
    settings: next,
    clock: nextClock,
    task: next.on ? s.task : null,
    estimate: next.on ? s.estimate : null,
    done: kept ? s.done : setAside(s, now),
    spent: kept ? s.spent : spent,
  });
}

/** Pauses the timer, or carries on from where it was paused. */
export function togglePomodoroPause() {
  const s = current();
  if (!s.clock) return;
  const now = Date.now();
  // Held through a meeting, Pause keeps it paused after.
  const clock = s.clock.heldUntil !== undefined ? withoutHold(s.clock) : s.clock.pausedAt === null ? pauseClock(s.clock, now) : resumeClock(s.clock, now);
  save({ ...s, clock });
}

/**
 * Starts the series over from its first focus session (or starts one, when stopped). The series'
 * focus time leaves the calendar with it; what's from series stopped before stays.
 */
export function restartPomodoro() {
  const s = current();
  const now = Date.now();
  if (s.settings.on) save({ ...s, clock: withPlan(startClock(now), planFor(s, s.spent, 0)), done: s.done });
}

/**
 * Starts the block it's in over from its full length, running; stopped, starts a series. The part
 * done of the block leaves the calendar; the focus sessions finished before it stay.
 */
export function restartPomodoroBlock() {
  const s = current();
  if (!s.settings.on) return;
  const now = Date.now();
  const spent = spentWith(s, now, false);
  const clock = s.clock
    ? restartBlockClock(s.clock, s.settings, now, planFor(s, spent, 0))
    : withPlan(startClock(now), planFor(s, spent, 0));
  save({ ...s, clock, spent, done: setAside(s, now, false) });
}

/**
 * Switches the timer to a focus session or a break, from its full length, running: the next one in
 * the series. Already in one, nothing changes. The part done of the session it leaves stays on the
 * calendar. Stopped, it starts a series at the first one.
 */
export function setPomodoroPhase(phase: PomodoroPhase) {
  const s = current();
  if (!s.settings.on) return;
  const now = Date.now();
  if (!s.clock) return save({ ...s, clock: clockAtBlock(SERIES.indexOf(phase), s.settings, now, planFor(s, s.spent, 0)) });
  const spent = spentWith(s, now);
  const clock = switchPhaseClock(s.clock, s.settings, phase, now, planFor(s, spent, 0));
  if (clock !== s.clock) save({ ...s, clock, spent, done: setAside(s, now) });
}

/**
 * Stops the timer: it reads 00:00 and its block leaves the calendar, until started again. The
 * focus session is over, so its task goes back to Today's tasks.
 */
export function stopPomodoro() {
  const s = current();
  if (s.settings.on) save(ended(s, Date.now()));
}

/**
 * Sets the task you're focusing on (null for none), with its estimate in minutes when it has one,
 * and keeps that estimate up to date. The series' focus sessions are sized for it from now: a focus
 * session starts over at the task's time left (the part done stays on the calendar), and in a
 * break, the next session is the task's.
 */
export function setPomodoroTask(id: string | null, estimateMin: number | null = null) {
  const s = current();
  const estimate = id && estimateMin ? estimateMin * MIN : null;
  if (s.task === id && s.estimate === estimate) return;
  const next = { ...s, task: id, estimate };
  if (!s.clock || (!s.clock.plan && !estimate)) return save(next);
  const now = Date.now();
  const spent = spentWith(s, now);
  const t = pomodoroAt(s.clock, s.settings, now);
  const focus = t.phase === "focus";
  const clock = clockAtBlock(t.index, s.settings, now, planFor(next, spent, 0), focus ? 0 : t.lengthMs - t.remainingMs);
  // Paused stays paused; held, it's held again for the rest of the meeting (see heldThrough).
  const running = s.clock.pausedAt === null || s.clock.heldUntil !== undefined;
  save({ ...next, clock: running ? clock : pauseClock(clock, now), spent, done: focus ? setAside(s, now) : s.done });
}

/** On but stopped from its menu. */
export function usePomodoroStopped(): boolean {
  return useSyncExternalStore(subscribe, () => current().settings.on && !current().clock);
}

/** The id of the task you're focusing on while a series runs (running or paused), else null. */
export function usePomodoroTask(): string | null {
  return useSyncExternalStore(subscribe, () => (current().clock ? current().task : null));
}

/**
 * Focus sessions finished today, for the calendar: those of series set aside and those the running
 * one has finished (the one it's in is drawn as the current block), and with \`inProgress\` the part
 * done of the one it's in. Kept up to date each second while a series runs.
 */
export function usePomodoroFocusDone(inProgress = false): [number, number][] {
  const s = useSyncExternalStore(subscribe, current);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    // From now, not from when the last series' ticking stopped.
    setNow(Date.now());
    if (!s.clock) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [s.clock]);
  return today([...s.done, ...(s.clock ? focusDone(s.clock, s.settings, Math.max(now, s.clock.startedAt), inProgress) : [])]);
}

/** The series as the calendar lays Today's tasks out in it: a break after each focus session. */
export interface PlanSeries {
  /** Which focus session of the series comes first, from 0: the long break comes after the last. */
  session: number;
  focusMs: number;
  breakMs: number;
  longBreakMs: number;
}

/** A break before the first focus session: [from, to] (epoch ms), and whether it's the long one. */
export interface PlanBreak {
  from: number;
  to: number;
  long: boolean;
}

/** What the calendar lays Today's tasks out by (see dayPlan). */
export interface PomodoroForPlan {
  /** Focus done today on each task, in ms, up to the start of the session running. */
  spent: Record<string, number>;
  /** The task you're focusing on, while a series runs or is paused. */
  task: string | null;
  /**
   * When the first focus session starts, while it's set: the one running, when it began; after a
   * break, when the break ends (paused, when it would if carried on now). Otherwise it's now.
   */
  start: number | null;
  /** Whether that first session is one you're in (running or paused), rather than after a break. */
  focusing: boolean;
  /** The break running or paused, before it. */
  rest: PlanBreak | null;
  /** The series, while the timer's on. */
  series: PlanSeries | null;
}

function forPlan(s: Stored, now: number): PomodoroForPlan {
  const off = { spent: s.spent, task: null, start: null, focusing: false, rest: null };
  if (!s.settings.on) return { ...off, series: null };
  const lengths = { focusMs: s.settings.focusMin * MIN, breakMs: blockMs(1, s.settings), longBreakMs: blockMs(SERIES.length - 1, s.settings) };
  if (!s.clock) return { ...off, series: { session: 0, ...lengths } };
  const t = pomodoroAt(s.clock, s.settings, Math.max(now, s.clock.startedAt));
  const focusing = t.phase === "focus";
  const running = focusing && !t.paused;
  return {
    spent: spentWith(s, now, !running),
    task: s.task,
    start: running ? t.start : focusing ? null : t.end,
    focusing,
    rest: restOf(t),
    series: { session: focusing ? t.session : (t.session + 1) % SESSIONS, ...lengths },
  };
}

/** The timer as the calendar lays Today's tasks out by it, at \`now\`. */
export const pomodoroForPlan = (now: number) => forPlan(current(), now);

export function usePomodoroForPlan(now: number): PomodoroForPlan {
  const s = useSyncExternalStore(subscribe, current);
  return useMemo(() => forPlan(s, now), [s, now]);
}

/** A series and its lengths: where the timer is at any moment follows from them (see pomodoroAt). */
export interface PomodoroSeries {
  clock: PomodoroClock;
  settings: PomodoroSettings;
}

/** The timer at `now` for a series, or null for none or once its day is over (the timer stops it at midnight). */
export function seriesAt(series: PomodoroSeries | null, now: number): PomodoroNow | null {
  if (!series || fromEarlierDay(series.clock, new Date(now).setHours(0, 0, 0, 0))) return null;
  return pomodoroAt(series.clock, series.settings, Math.max(now, series.clock.startedAt));
}

/** The series running or paused, or null: for the floating orb's window, which keeps the time itself. */
export function pomodoroSeries(): PomodoroSeries | null {
  const s = current();
  return s.clock ? { clock: s.clock, settings: s.settings } : null;
}

/** The series running or paused, followed as you change it (not every second, as it doesn't change with time). */
export function usePomodoroSeries(): PomodoroSeries | null {
  useSyncExternalStore(subscribe, current);
  return pomodoroSeries();
}

/** A series is running or paused (on, and not stopped). Changes only when that does, not every second. */
export function usePomodoroActive(): boolean {
  return useSyncExternalStore(subscribe, () => current().clock !== null);
}

export function usePomodoroSettings(): PomodoroSettings {
  return useSyncExternalStore(subscribe, () => current().settings);
}

/** The timer now, updated every second while it's on; null while it's off. */
export function usePomodoro(): PomodoroNow | null {
  const { settings, clock } = useSyncExternalStore(subscribe, current);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!clock) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [clock]);
  return clock ? pomodoroAt(clock, settings, Math.max(now, clock.startedAt)) : null;
}
