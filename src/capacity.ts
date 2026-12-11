import { LONG_BREAK_MIN, SESSIONS, taskSessions } from "./pomodoro";

/**
 * How much a day holds: 8 hours, less its meetings and the rests between the focus sessions of the
 * tasks planned for it. Tasks past that are its excess, shown in red beside the day's total.
 */
export const WORKDAY_MIN = 8 * 60;

const MIN = 60_000;

/** The timer's lengths, in minutes. */
export interface SessionLengths {
  focusMin: number;
  breakMin: number;
}

/** Minutes of these busy times (see busyTimes). */
export const busyMinutes = (busy: [number, number][]): number => busy.reduce((sum, [s, e]) => sum + (e - s) / MIN, 0);

/**
 * The rest between the focus sessions these tasks take, as the timer sizes them (see taskSessions),
 * in minutes: a break after every session but the last, every fourth a long one. Each meeting takes
 * the place of a short break, as it does on the calendar.
 */
export function restMinutes(taskMinutes: number[], { focusMin, breakMin }: SessionLengths, meetings = 0): number {
  const sessions = taskMinutes.reduce((n, m) => n + (m > 0 ? taskSessions(m * MIN, 0, focusMin * MIN).length : 0), 0);
  const breaks = Math.max(0, sessions - 1);
  const long = Math.floor(breaks / SESSIONS);
  const short = Math.max(0, breaks - long - meetings);
  return short * breakMin + long * Math.max(breakMin, LONG_BREAK_MIN);
}

/**
 * How far a day's tasks, with the rests between them and its meetings, run past its 8 hours, in
 * minutes: 0 when they fit, and never more than the tasks themselves.
 */
export function dayExcess(taskMinutes: number[], busy: [number, number][], lengths: SessionLengths): number {
  const tasks = taskMinutes.reduce((sum, m) => sum + m, 0);
  const over = tasks + restMinutes(taskMinutes, lengths, busy.length) + busyMinutes(busy) - WORKDAY_MIN;
  return Math.round(Math.min(tasks, Math.max(0, over)));
}
