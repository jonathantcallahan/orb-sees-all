import { describe, expect, it } from "vitest";
import { breakEventNow, busyTimes, deadStartsSeen, holdDeadZones, DEAD_ZONE_FOCUS, focusNow, isBreakEvent, meetingNow, pastDayEnd, followCalendar, layoutTasks, nowOnCalendar, planDay, spanWithout, todayOverrun, type PlanTask } from "./dayPlan";
import type { PomodoroForPlan, PomodoroNow } from "./pomodoro";

const at = (h: number, m = 0) => new Date(2026, 11, 11, h, m).getTime();
const iso = (h: number, m = 0) => new Date(at(h, m)).toISOString();
const midnight = at(24);
const task = (id: string, minutes: number): PlanTask => ({ id, title: id, minutes });
const hm = (ms: number) => `${new Date(ms).getHours()}:${String(new Date(ms).getMinutes()).padStart(2, "0")}`;
/** Each slot as "id 9:00-9:30". */
const times = (slots: { id: string; start: number; end: number }[]) => slots.map((s) => `${s.id} ${hm(s.start)}-${hm(s.end)}`);
/** Each dead zone as "9:30-9:40". */
const spans = (dead: [number, number][]) => dead.map(([from, to]) => `${hm(from)}-${hm(to)}`);

describe("today's tasks on the calendar", () => {
  it("lays them out one after another, in Today's order", () => {
    const { slots } = layoutTasks([task("a", 30), task("b", 15)], [], at(9), midnight);

    expect(times(slots)).toEqual(["a 9:00-9:30", "b 9:30-9:45"]);
  });

  it("moves a task after a meeting it would otherwise be cut short by", () => {
    const { slots } = layoutTasks([task("a", 45)], busyTimes([{ start: iso(9, 30), end: iso(10) }]), at(9), midnight);

    expect(times(slots)).toEqual(["a 10:00-10:45"]);
  });

  it("splits a task around a meeting when both pieces are at least half an hour", () => {
    const { slots } = layoutTasks([task("a", 90)], busyTimes([{ start: iso(9, 45), end: iso(10) }]), at(9), midnight);

    expect(times(slots)).toEqual(["a 9:00-9:45", "a 10:00-10:45"]);
    expect(slots.map((s) => `${s.part}/${s.parts}`)).toEqual(["1/2", "2/2"]);
  });

  it("leaves half an hour of a task for after a meeting rather than a shorter piece", () => {
    const { slots } = layoutTasks([task("a", 60)], busyTimes([{ start: iso(9, 45), end: iso(10) }]), at(9), midnight);

    expect(times(slots)).toEqual(["a 9:00-9:30", "a 10:00-10:30"]);
  });

  it("doesn't split a task that can't make two half-hour pieces", () => {
    const { slots } = layoutTasks([task("a", 45)], busyTimes([{ start: iso(9, 40), end: iso(10) }]), at(9), midnight);

    expect(times(slots)).toEqual(["a 10:00-10:45"]);
  });

  it("starts the next task where the one before ended, after its meeting", () => {
    const { slots } = layoutTasks([task("a", 45), task("b", 5)], busyTimes([{ start: iso(9, 30), end: iso(10) }]), at(9), midnight);

    expect(times(slots)).toEqual(["a 10:00-10:45", "b 10:45-10:50"]);
  });

  it("leaves out a task that doesn't fit before midnight, and the ones after it", () => {
    const { slots } = layoutTasks([task("a", 60), task("b", 120), task("c", 5)], [], at(22), midnight);

    expect(times(slots)).toEqual(["a 22:00-23:00"]);
  });

  it("marks the space before a meeting the next task doesn't fit in as a dead zone", () => {
    const { dead } = layoutTasks([task("a", 30), task("b", 45)], busyTimes([{ start: iso(9, 40), end: iso(10) }]), at(9), midnight);

    expect(spans(dead)).toEqual(["9:30-9:40"]);
  });

  it("marks what's left before a meeting after a task's first half-hour piece as a dead zone", () => {
    const { dead } = layoutTasks([task("a", 60)], busyTimes([{ start: iso(9, 45), end: iso(10) }]), at(9), midnight);

    expect(spans(dead)).toEqual(["9:30-9:45"]);
  });

  it("has no dead zone where a task runs right up to a meeting", () => {
    const { dead } = layoutTasks([task("a", 90)], busyTimes([{ start: iso(9, 45), end: iso(10) }]), at(9), midnight);

    expect(dead).toEqual([]);
  });

  it("leaves the free time after the last task alone", () => {
    const { dead } = layoutTasks([task("a", 30)], busyTimes([{ start: iso(11), end: iso(12) }]), at(9), midnight);

    expect(dead).toEqual([]);
  });

  it("counts meetings you declined as free, and overlapping ones as one", () => {
    const busy = busyTimes([
      { start: iso(9), end: iso(10) },
      { start: iso(9, 30), end: iso(10, 30) },
      { start: iso(11), end: iso(12), my_response: "declined" },
    ]);

    expect(busy).toEqual([[at(9), at(10, 30)]]);
  });
});

describe("today's tasks lined up with the focus session", () => {
  const tasks = [task("a", 30), task("b", 60)];
  const MIN = 60_000;
  const timer = (t: Partial<PomodoroForPlan>): PomodoroForPlan => ({ spent: {}, task: null, start: null, focusing: false, rest: null, series: null, ...t });

  it("starts the first task now while no focus session runs", () => {
    const { slots } = planDay(tasks, [], at(9, 22), midnight, timer({}));

    expect(times(slots)).toEqual(["a 9:22-9:52", "b 9:52-10:52"]);
  });

  it("starts the task you're focusing on where its focus session started", () => {
    const { slots } = planDay(tasks, [], at(9, 22), midnight, timer({ task: "a", focusing: true, start: at(9, 5) }));

    expect(times(slots)).toEqual(["a 9:05-9:35", "b 9:35-10:35"]);
  });

  it("puts the task you're focusing on first", () => {
    const { slots } = planDay(tasks, [], at(9, 22), midnight, timer({ task: "b", focusing: true, start: at(9) }));

    expect(times(slots)).toEqual(["b 9:00-10:00", "a 10:00-10:30"]);
  });

  it("lines Today's first task up with a focus session that has no task", () => {
    const { slots } = planDay(tasks, [], at(9, 22), midnight, timer({ focusing: true, start: at(9, 5) }));

    expect(times(slots)).toEqual(["a 9:05-9:35", "b 9:35-10:35"]);
  });

  it("starts now while you focus on a task that isn't in Today", () => {
    const { slots } = planDay(tasks, [], at(9, 22), midnight, timer({ task: "x", focusing: true, start: at(9) }));

    expect(times(slots)).toEqual(["a 9:22-9:52", "b 9:52-10:52"]);
  });

  it("gives each task what's left of its estimate after today's focus on it", () => {
    const { slots } = planDay(tasks, [], at(9, 22), midnight, timer({ task: "a", spent: { a: 10 * MIN, b: 25 * MIN } }));

    expect(times(slots)).toEqual(["a 9:22-9:42", "b 9:42-10:17"]);
  });

  it("gives a task another round once its estimate is used up", () => {
    const { slots } = planDay(tasks, [], at(9), midnight, timer({ spent: { a: 30 * MIN } }));

    expect(times(slots)).toEqual(["a 9:00-9:30", "b 9:30-10:30"]);
  });

  it("moves the next task up to now when the one you were focusing on is finished early", () => {
    const { slots } = planDay([task("b", 60)], [], at(9, 12), midnight, timer({ task: "a", focusing: true, start: at(9) }));

    expect(times(slots)).toEqual(["b 9:12-10:12"]);
  });
});

describe("today's tasks in the timer's focus sessions", () => {
  const MIN = 60_000;
  const series = (session = 0) => ({ series: { session, focusMs: 25 * MIN, breakMs: 5 * MIN, longBreakMs: 15 * MIN } });

  it("leaves a break after each focus session", () => {
    const { slots, breaks } = layoutTasks([task("a", 30), task("b", 15)], [], at(9), midnight, series());

    expect([times(slots), breaks]).toEqual([["a 9:00-9:30", "b 9:35-9:50"], []]);
  });

  it("takes a task over 45 minutes in sessions of the usual length", () => {
    const { slots } = layoutTasks([task("a", 60)], [], at(9), midnight, series());

    expect(times(slots)).toEqual(["a 9:00-9:25", "a 9:30-9:55", "a 10:00-10:10"]);
  });

  it("takes a long break after the fourth session", () => {
    const tasks = [task("a", 30), task("b", 15), task("c", 20), task("d", 10), task("e", 15)];

    const { slots, breaks } = layoutTasks(tasks, [], at(9), midnight, series());

    expect([times(slots), spans(breaks)]).toEqual([["a 9:00-9:30", "b 9:35-9:50", "c 9:55-10:15", "d 10:20-10:30", "e 10:45-11:00"], ["10:30-10:45"]]);
  });

  it("counts the sessions from where the series is", () => {
    const { slots, breaks } = layoutTasks([task("a", 30), task("b", 15)], [], at(9), midnight, series(3));

    expect([times(slots), spans(breaks)]).toEqual([["a 9:00-9:30", "b 9:45-10:00"], ["9:30-9:45"]]);
  });

  it("leaves no break after the last task", () => {
    const { breaks } = layoutTasks([task("a", 30)], [], at(9), midnight, series(3));

    expect(breaks).toEqual([]);
  });

  it("counts a meeting as a break", () => {
    const { slots } = layoutTasks([task("a", 30), task("b", 15)], [[at(9, 30), at(10)]], at(9), midnight, series());

    expect(times(slots)).toEqual(["a 9:00-9:30", "b 10:00-10:15"]);
  });

  it("cuts a long break short at a meeting", () => {
    const { slots, breaks } = layoutTasks([task("a", 30), task("b", 15)], [[at(9, 40), at(10)]], at(9), midnight, series(3));

    expect([times(slots), spans(breaks)]).toEqual([["a 9:00-9:30", "b 10:00-10:15"], ["9:30-9:40"]]);
  });

  it("makes the short break before a session that doesn't fit part of the dead zone", () => {
    const { slots, dead } = layoutTasks([task("a", 30), task("b", 30)], [[at(10), at(11)]], at(9), midnight, series());

    expect([times(slots), spans(dead)]).toEqual([["a 9:00-9:30", "b 11:00-11:30"], ["9:30-10:00"]]);
  });

  it("starts after the break running, and shows it when it's the long one", () => {
    const timer: PomodoroForPlan = { spent: {}, task: null, start: at(9, 15), focusing: false, rest: { from: at(9), to: at(9, 15), long: true }, ...series(0) };

    const { slots, breaks } = planDay([task("a", 30)], [], at(9, 5), midnight, timer);

    expect([times(slots), spans(breaks)]).toEqual([["a 9:15-9:45"], ["9:00-9:15"]]);
  });
});

describe("what's on the calendar now", () => {
  const plan = {
    slots: [{ id: "a", title: "Write the notes", start: at(9), end: at(10), part: 1, parts: 1 }],
    dead: [[at(10), at(10, 20)]] as [number, number][],
    breaks: [[at(12), at(12, 30)]] as [number, number][],
  };
  const meeting = (title: string, from: number, to: number, my_response: string | null = null) => ({ title, start: new Date(from).toISOString(), end: new Date(to).toISOString(), my_response });

  it("is the task whose block it's in, until the block ends", () => {
    expect(nowOnCalendar(plan, [], null, at(9, 30))).toEqual({ kind: "task", id: "a", title: "Write the notes", until: at(10) });
  });

  it("is the meeting under way rather than a task laid out then, the latest to start if they overlap", () => {
    const events = [meeting("Standup", at(9), at(10)), meeting("Design review", at(9, 15), at(9, 45))];

    expect(nowOnCalendar(plan, events, null, at(9, 30))).toEqual({ kind: "meeting", title: "Design review", until: at(9, 45) });
  });

  it("isn't a meeting you declined", () => {
    expect(nowOnCalendar(plan, [meeting("Skip", at(9), at(10), "declined")], null, at(9, 30))?.kind).toBe("task");
  });

  it("is the break the timer is in, or a long one laid out", () => {
    expect(nowOnCalendar(plan, [], { from: at(11), to: at(11, 5), long: false }, at(11, 2))).toEqual({ kind: "break", long: false, until: at(11, 5) });
    expect(nowOnCalendar(plan, [], null, at(12, 10))).toEqual({ kind: "break", long: true, until: at(12, 30) });
  });

  it("is a dead zone before a meeting, or nothing", () => {
    expect(nowOnCalendar(plan, [], null, at(10, 5))).toEqual({ kind: "dead", until: at(10, 20) });
    expect(nowOnCalendar(plan, [], null, at(15))).toBeNull();
  });
});

describe("a span less the dead zones", () => {
  it("keeps the parts outside them, in order", () => {
    expect(spans(spanWithout([at(9), at(11)], [[at(9, 30), at(9, 45)], [at(10, 30), at(12)]]))).toEqual(["9:00-9:30", "9:45-10:30"]);
  });

  it("is the whole span when none overlap it, and nothing when one covers it", () => {
    expect(spans(spanWithout([at(9), at(10)], [[at(10), at(11)]]))).toEqual(["9:00-10:00"]);
    expect(spanWithout([at(9), at(10)], [[at(8), at(11)]])).toEqual([]);
  });
});

describe("a task finished in its block on the calendar", () => {
  const day = "2026-12-11";
  const slot = (id: string, start: number, end: number) => ({ id, title: id, start, end, part: 1, parts: 1 });
  const open = () => null;

  it("keeps the block from when it began until it was done, earlier than planned", () => {
    const under = followCalendar(null, day, [slot("a", at(9), at(10))], open, at(9, 5));

    const after = followCalendar(under, day, [slot("b", at(9, 40), at(10, 10))], (id) => (id === "a" ? at(9, 40) : null), at(9, 40));

    expect(after.kept).toEqual([{ id: "a", title: "a", start: at(9), end: at(9, 40) }]);
  });

  it("counts a block that starts at now, moving along, from when the calendar first had it", () => {
    let trail = followCalendar(null, day, [slot("a", at(9), at(10))], open, at(9));
    trail = followCalendar(trail, day, [slot("a", at(9, 3), at(10, 3))], open, at(9, 3));

    trail = followCalendar(trail, day, [], (id) => (id === "a" ? at(9, 4) : null), at(9, 4));

    expect(trail.kept).toEqual([{ id: "a", title: "a", start: at(9), end: at(9, 4) }]);
  });

  it("loses the block when the task is opened again", () => {
    const done = followCalendar(followCalendar(null, day, [slot("a", at(9), at(10))], open, at(9)), day, [], () => at(9, 30), at(9, 30));

    expect(followCalendar(done, day, [slot("a", at(9, 31), at(10, 31))], open, at(9, 31)).kept).toEqual([]);
  });

  it("starts each day afresh", () => {
    const done = followCalendar(followCalendar(null, day, [slot("a", at(9), at(10))], open, at(9)), day, [], () => at(9, 30), at(9, 30));

    expect(followCalendar(done, "2026-12-12", [], () => at(9, 30), at(9, 31))).toEqual({ day: "2026-12-12", current: null, kept: [] });
  });
});

describe("what Current focus shows", () => {
  const now = new Date(2026, 11, 14, 13, 0).getTime();
  const timer: PomodoroNow = { index: 0, session: 0, phase: "focus", lengthMs: 25 * 60_000, remainingMs: 12 * 60_000, paused: false, heldUntil: null, start: now - 13 * 60_000, end: now + 12 * 60_000 };

  it("counts a task down by the timer while a series runs", () => {
    expect(focusNow({ kind: "task", id: "a", title: "Write notes", until: now + 40 * 60_000 }, timer, now)).toEqual({ name: "Write notes", left: 12 * 60_000, paused: false });
  });

  it("counts a meeting down to its end, never paused", () => {
    expect(focusNow({ kind: "meeting", title: "Sync", until: now + 20 * 60_000 }, { ...timer, paused: true }, now)).toEqual({ name: "Sync", left: 20 * 60_000, paused: false });
  });

  it("has the small things and no countdown in a dead zone", () => {
    expect(focusNow({ kind: "dead", until: now + 10 * 60_000 }, timer, now)).toEqual({ name: DEAD_ZONE_FOCUS, left: null, paused: false });
  });

  it("counts down to the end of what the calendar has while the timer is stopped", () => {
    expect(focusNow({ kind: "break", long: true, until: now + 5 * 60_000 }, null, now)).toEqual({ name: "Long break", left: 5 * 60_000, paused: false });
  });
});

describe("how long Today's tasks run past the end of the day", () => {
  const slot = (start: number, end: number) => ({ id: "a", title: "A", start, end, part: 1, parts: 1 });

  it("is how long past 5 PM the last task ends", () => {
    expect(pastDayEnd({ slots: [slot(at(15), at(16)), slot(at(16, 30), at(17, 15))] }, at(17))).toBe(15);
  });

  it("is nothing when they're done by then", () => {
    expect(pastDayEnd({ slots: [slot(at(15), at(16, 45))] }, at(17))).toBe(0);
  });

  it("is nothing with no tasks", () => {
    expect(pastDayEnd({ slots: [] }, at(17))).toBe(0);
  });

  it("counts a task that doesn't fit before midnight", () => {
    const idle: PomodoroForPlan = { spent: {}, task: null, start: null, focusing: false, rest: null, series: null };

    const over = todayOverrun([task("a", 8 * 60)], [], at(18), at(17), idle);

    expect(over).toEqual({ minutes: 9 * 60, doneAt: at(26) });
  });
});

describe("a lunch on the calendar", () => {
  const lunch = { title: "Team lunch", start: new Date(at(12)).toISOString(), end: new Date(at(13)).toISOString() };
  const empty = { slots: [], dead: [], breaks: [] };

  it("is a break, by the word lunch in its title", () => {
    expect([isBreakEvent({ title: "Lunch" }), isBreakEvent({ title: "Lunch & learn" }), isBreakEvent({ title: "Launch review" })]).toEqual([true, true, false]);
  });

  it("isn't a meeting under way", () => {
    expect(meetingNow([lunch], at(12, 30))).toBeNull();
  });

  it("is the break under way", () => {
    expect(breakEventNow([lunch], at(12, 30))).toEqual({ title: "Team lunch", until: at(13) });
  });

  it("is on the calendar as a break with its title", () => {
    expect(nowOnCalendar(empty, [lunch], null, at(12, 30))).toEqual({ kind: "break", long: true, title: "Team lunch", until: at(13) });
  });

  it("shows in Current focus by its title, counting down to its end whatever the timer", () => {
    const timer = { index: 0, session: 0, phase: "focus" as const, lengthMs: 25 * 60_000, remainingMs: 7 * 60_000, paused: true, heldUntil: null, start: at(12), end: at(12, 25) };

    expect(focusNow({ kind: "break", long: true, title: "Team lunch", until: at(13) }, timer, at(12, 30))).toEqual({ name: "Team lunch", left: 30 * 60_000, paused: false });
  });
});

describe("a dead zone under way", () => {
  it("holds the start it was first seen at", () => {
    const held = deadStartsSeen([[at(14, 40), at(15)]], {}, at(14, 41));

    expect(held).toEqual({ [String(at(15))]: at(14, 40) });
  });

  it("stays where it began as now moves through it", () => {
    const held = { [String(at(15))]: at(14, 40) };

    expect(holdDeadZones([[at(14, 47), at(15)]], held)).toEqual([[at(14, 40), at(15)]]);
  });

  it("starts after a task's block laid out since it began", () => {
    const held = { [String(at(15))]: at(14, 30) };

    expect(holdDeadZones([[at(14, 50), at(15)]], held, [{ start: at(14, 35), end: at(14, 50) }])).toEqual([[at(14, 50), at(15)]]);
  });

  it("isn't held before it begins", () => {
    expect(deadStartsSeen([[at(14, 40), at(15)]], {}, at(14, 30))).toEqual({});
  });

  it("keeps its first start, not a later one", () => {
    const held = { [String(at(15))]: at(14, 40) };

    expect(deadStartsSeen([[at(14, 47), at(15)]], held, at(14, 47))).toEqual(held);
  });

  it("is forgotten once its meeting begins", () => {
    expect(deadStartsSeen([], { [String(at(15))]: at(14, 40) }, at(15))).toEqual({});
  });
});
