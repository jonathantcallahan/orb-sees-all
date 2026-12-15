import { describe, expect, it } from "vitest";
import { clockMinutes, dayRange, layoutDay, nowOffset } from "./calendar";
import { JobQueue } from "./jobs/queue";
import { claudeSessionUrl, sessionPrompt, taskChatPrompt } from "./openInClaude";
import { nameFromChannel, projectName } from "./projects";
import { readingContext } from "./reading";
import { reminderText, toSlackMentions, windowStart } from "./prompts";
import { localDate, nextWorkday, shouldRunMorning } from "./scheduler";
import { applyTaskState, compareProjects, describePressure, DEFAULT_TASK_STATE, formatMinutes, carriedDoneDays, keepDoneInToday, stillOpen, isFiltering, matchesFilter, type DueFilter, matchesProjectFilter, NO_FILTER, NO_PROJECT_FILTER, orbMood, pressure, splitToday, foldTomorrowOrder, taskPriority, type EffectivePriority, type TaskFilter, type TaskState, LOAD_SCALE } from "./tasks";

const st = ({ done = false, dismissed = false }: { done?: boolean; dismissed?: boolean }): TaskState => ({
  ...DEFAULT_TASK_STATE,
  status: done ? "done" : "todo",
  done,
  dismissed,
});

describe("shouldRunMorning", () => {
  const schedule = { time: "07:30", weekdaysOnly: true };
  // Thursday 29 Oct 2026, local time.
  const at = (h: number, m: number, day = 29) => new Date(2026, 9, day, h, m);

  it("waits until the scheduled time", () => {
    expect(shouldRunMorning(at(7, 29), schedule, null)).toBe(false);
    expect(shouldRunMorning(at(7, 30), schedule, null)).toBe(true);
  });

  it("catches up later in the day after sleeping through it", () => {
    expect(shouldRunMorning(at(11, 5), schedule, "2026-10-28")).toBe(true);
  });

  it("runs once per day", () => {
    expect(shouldRunMorning(at(9, 0), schedule, "2026-10-29")).toBe(false);
  });

  it("skips weekends unless told otherwise", () => {
    expect(shouldRunMorning(at(9, 0, 31), schedule, null)).toBe(false);
    expect(shouldRunMorning(at(9, 0, 31), { ...schedule, weekdaysOnly: false }, null)).toBe(true);
  });
});

describe("nextWorkday", () => {
  const next = (y: number, m: number, d: number) => localDate(nextWorkday(new Date(y, m - 1, d, 16, 30)));

  it("is tomorrow from Monday to Thursday", () => {
    expect([next(2026, 12, 7), next(2026, 12, 10)]).toEqual(["2026-12-08", "2026-12-11"]);
  });

  it("is Monday from a Friday, Saturday or Sunday", () => {
    expect([next(2026, 12, 11), next(2026, 12, 12), next(2026, 12, 13)]).toEqual(["2026-12-14", "2026-12-14", "2026-12-14"]);
  });

  it("rolls over the end of a month and a year", () => {
    expect([next(2026, 12, 31), next(2027, 1, 29)]).toEqual(["2027-01-01", "2027-02-01"]);
  });

  it("is Monday across a daylight saving change on the weekend", () => {
    expect(next(2026, 3, 6)).toBe("2026-03-09");
  });
});

describe("applyTaskState", () => {
  const tasks = [
    { id: "a", title: "A" },
    { id: "b", title: "B" },
    { id: "c", title: "C" },
  ];

  it("keeps a checked task checked after a refresh returns it again", () => {
    const states = new Map([["a", st({ done: true, dismissed: false })]]);
    const refreshed = [...tasks];
    expect(applyTaskState(refreshed, states).find((t) => t.id === "a")?.done).toBe(true);
  });

  it("hides dismissed tasks and sorts done ones last", () => {
    const states = new Map([
      ["a", st({ done: true, dismissed: false })],
      ["b", st({ done: false, dismissed: true })],
    ]);
    expect(applyTaskState(tasks, states).map((t) => t.id)).toEqual(["c", "a"]);
  });
});

describe("compareProjects", () => {
  it("puts blocked, then at risk, then the rest within a priority", () => {
    const list = [
      { name: "z", status: "on_track" as const },
      { name: "y", status: null },
      { name: "x", status: "at_risk" as const },
      { name: "w", status: "blocked" as const },
    ];
    expect(list.sort(compareProjects).map((p) => p.name)).toEqual(["w", "x", "z", "y"]);
  });

  it("puts P0 projects first, whatever their status", () => {
    const list = [
      { name: "a", status: "blocked" as const, priority: "P2" },
      { name: "b", status: "on_track" as const, priority: "P0" },
      { name: "c", status: "at_risk" as const, priority: null },
      { name: "d", status: "blocked" as const, priority: "P0" },
    ];
    expect(list.sort(compareProjects).map((p) => p.name)).toEqual(["d", "b", "a", "c"]);
  });
});

describe("windowStart", () => {
  const now = new Date("2026-10-29T15:00:00Z");

  it("reads 14 days on the first run", () => {
    expect(windowStart(null, now, 14).date).toBe("2026-10-15");
  });

  it("overlaps the last refresh by an hour", () => {
    const w = windowStart("2026-10-29T07:30:00Z", now, 14);
    expect(w.unix).toBe(Date.parse("2026-10-29T06:30:00Z") / 1000);
  });
});

describe("JobQueue", () => {
  const deferred = () => {
    let resolve!: () => void;
    const promise = new Promise<void>((r) => (resolve = r));
    return { promise, resolve };
  };

  it("dedupes jobs with the same key", async () => {
    const q = new JobQueue(3);
    let calls = 0;
    const gate = deferred();
    const fn = async () => {
      calls++;
      await gate.promise;
    };
    const a = q.run("project:1", fn);
    const b = q.run("project:1", fn);
    expect(a).toBe(b);
    gate.resolve();
    await a;
    expect(calls).toBe(1);
    expect(q.keys()).toEqual([]);
  });

  it("limits concurrency", async () => {
    const q = new JobQueue(2);
    let active = 0;
    let peak = 0;
    const gates = [deferred(), deferred(), deferred()];
    const jobs = gates.map((g, i) =>
      q.run(`j${i}`, async () => {
        peak = Math.max(peak, ++active);
        await g.promise;
        active--;
      }),
    );
    await Promise.resolve();
    gates.forEach((g) => g.resolve());
    await Promise.all(jobs);
    expect(peak).toBe(2);
  });

  it("lets a coordinating job wait on others without taking a slot", async () => {
    const q = new JobQueue(1);
    await q.run("all", () => q.run("child", async () => "done"), false);
  });
});

describe("pressure", () => {
  const now = new Date(2026, 9, 29, 9, 0);
  const none = new Map<string, TaskState>();
  const task = (id: string, priority: EffectivePriority | null, extra: { due?: string; projectId?: string } = {}) => ({ id, priority, ...extra });

  it("is calm with nothing on the user", () => {
    expect(pressure([], none, now)).toMatchObject({ load: 0, level: 0 });
  });

  it("weighs blocking and high-priority work most, and due dates a little", () => {
    const p = pressure(
      [
        task("a", "blocking", { projectId: "C1" }), // 6
        task("b", "critical", { projectId: "C1" }), // 2.5
        task("c", "high", { projectId: "C2", due: "2026-10-30" }), // 0.75 + 0.5 due soon
        task("d", "medium", { due: "2026-10-28" }), // 0.1 + 1 overdue
        task("e", null), // 0.05
      ],
      none,
      now,
    );
    // Only C1 has a blocker of yours; C2 just has a task.
    expect(p).toMatchObject({ projectsOnMe: 1, criticalTasks: 2 });
    expect(p.load).toBeCloseTo(10.9);
    expect(p.level).toBeCloseTo(1 - Math.exp(-10.9 / LOAD_SCALE));
  });

  it("tallies everything that feeds the score", () => {
    const p = pressure(
      [
        task("a", "blocking"),
        task("b", "critical", { due: "2026-10-30" }),
        task("c", "high", { due: "2026-10-27" }),
        task("d", "medium"),
        task("e", null),
        task("f", "low"),
      ],
      none,
      now,
    );
    expect(p.tally).toEqual({ blocking: 1, critical: 1, high: 1, medium: 1, low: 2, dueSoon: 1, overdue: 1 });
  });

  it("describes the tally in a sentence", () => {
    const tally = { blocking: 0, critical: 2, high: 19, medium: 24, low: 5, dueSoon: 3, overdue: 1 };
    expect(describePressure({ projectsOnMe: 2, tally })).toBe(
      "2 projects are blocked on you. You have 2 critical, 19 high, 24 medium and 5 low-priority tasks, 3 due soon and 1 overdue.",
    );
    expect(describePressure({ projectsOnMe: 1, tally: { ...tally, high: 0, medium: 0, low: 0, critical: 0, blocking: 1, dueSoon: 0, overdue: 0 } })).toBe(
      "1 project is blocked on you. You have 1 blocking task.",
    );
    expect(describePressure({ projectsOnMe: 0, tally: { blocking: 0, critical: 0, high: 1, medium: 0, low: 0, dueSoon: 0, overdue: 0 } })).toBe("You have 1 high-priority task.");
    expect(describePressure({ projectsOnMe: 0, tally: { blocking: 0, critical: 0, high: 0, medium: 0, low: 0, dueSoon: 0, overdue: 0 } })).toBeNull();
  });

  it("barely notices a long medium and low backlog", () => {
    const backlog = Array.from({ length: 40 }, (_, i) => task(`m${i}`, i % 2 ? "medium" : "low"));
    expect(orbMood(pressure(backlog, none, now))).toBe("serene");
  });

  it("ignores done and dismissed tasks", () => {
    const states = new Map([
      ["a", st({ done: true, dismissed: false })],
      ["b", st({ done: false, dismissed: true })],
    ]);
    expect(pressure([task("a", "critical"), task("b", "critical")], states, now)).toMatchObject({ load: 0, level: 0 });
  });

  it("eases with every task finished, and never pins at 1", () => {
    const tasks = Array.from({ length: 30 }, (_, i) => task(`t${i}`, "critical"));
    const levels = [0, 10, 20, 29].map((done) => {
      const states = new Map(tasks.slice(0, done).map((t) => [t.id, st({ done: true })] as const));
      return pressure(tasks, states, now).level;
    });
    expect(levels[0]).toBeLessThan(1);
    expect(levels).toEqual([...levels].sort((a, b) => b - a));
    expect(new Set(levels).size).toBe(levels.length);
  });
});

describe("splitToday", () => {
  const today = "2026-10-29";
  const t = (id: string, todayOn: string | null, done = false) => ({ id, todayOn, done });

  it("plans tasks picked for today and carries unfinished ones forward", () => {
    const { planned, rest } = splitToday(
      [t("a", today), t("b", "2026-10-27"), t("c", "2026-10-27", true), t("d", null), t("e", today, true)],
      today,
    );
    expect(planned.map((p) => [p.id, p.carriedFrom])).toEqual([
      ["a", null],
      ["b", "2026-10-27"],
      ["e", null],
    ]);
    expect(rest.map((r) => r.id)).toEqual(["c", "d"]);
  });

  it("keeps a task finished since the switch in Today until it's moved out, but not older ones", () => {
    const since = "2026-10-29T06:00:00.000Z";
    const done = (id: string, todayOn: string | null, doneAt: string) => ({ id, todayOn, done: true, doneAt });
    const { planned, rest } = splitToday(
      [done("carried", "2026-10-20", "2026-10-29T09:00:00.000Z"), done("old", "2026-10-20", "2026-10-21T09:00:00.000Z"), done("moved-out", null, "2026-10-29T09:00:00.000Z"), done("later", "2026-10-30", "2026-10-29T09:00:00.000Z")],
      today,
      since,
    );
    expect(planned.map((p) => [p.id, p.carriedFrom])).toEqual([["carried", "2026-10-20"]]);
    expect(rest.map((r) => r.id)).toEqual(["old", "moved-out"]);
  });

  it("keeps tasks planned for tomorrow apart until their day, when they join the ones carried over", () => {
    const tasks = [t("tomorrow", "2026-10-30"), t("today", today), t("carried", "2026-10-28"), t("unplanned", null)];

    const before = splitToday(tasks, today);
    const after = splitToday(tasks, "2026-10-30");

    expect(before.later.map((p) => p.id)).toEqual(["tomorrow"]);
    expect(before.planned.map((p) => p.id)).toEqual(["today", "carried"]);
    expect(after.later).toEqual([]);
    expect(after.planned.map((p) => [p.id, p.carriedFrom])).toEqual([
      ["tomorrow", null],
      ["today", today],
      ["carried", "2026-10-28"],
    ]);
    expect(after.rest.map((r) => r.id)).toEqual(["unplanned"]);
  });

  it("keeps tasks planned for Monday out of Today over the weekend", () => {
    const tasks = [t("monday", "2026-12-14"), t("carried", "2026-12-11")];

    const sunday = splitToday(tasks, "2026-12-13");
    const monday = splitToday(tasks, "2026-12-14");

    expect(sunday.later.map((p) => p.id)).toEqual(["monday"]);
    expect(monday.planned.map((p) => [p.id, p.carriedFrom])).toEqual([
      ["monday", null],
      ["carried", "2026-12-11"],
    ]);
  });
});

describe("foldTomorrowOrder", () => {
  const order = { today: ["a", "moved", "b"], tomorrow: ["moved", "c"], tomorrowOn: "2026-10-30", all: ["x"] };

  it("leaves Tomorrow's order alone until its day", () => {
    const folded = foldTomorrowOrder(order, "2026-10-29");

    expect(folded).toBe(order);
  });

  it("puts Tomorrow's tasks after the ones carried over once its day comes", () => {
    const folded = foldTomorrowOrder(order, "2026-10-30");

    expect(folded).toEqual({ today: ["a", "b", "moved", "c"], tomorrow: [], tomorrowOn: null, all: ["x"] });
  });

  it("folds in an order whose day has passed while Mochi was closed", () => {
    const folded = foldTomorrowOrder(order, "2026-11-02");

    expect(folded.today).toEqual(["a", "b", "moved", "c"]);
  });
});

describe("keepDoneInToday", () => {
  const today = "2026-10-29";
  const since = "2026-10-29T06:00:00.000Z";
  const state = (over: Partial<TaskState>): TaskState => ({ ...DEFAULT_TASK_STATE, ...over });

  it("keeps a finished task still in Today that a refresh stopped listing, and nothing else it dropped", () => {
    const states = new Map<string, TaskState>([
      ["done-today", state({ status: "done", done: true, todayOn: today, doneAt: "2026-10-29T10:00:00.000Z" })],
      ["done-out", state({ status: "done", done: true, todayOn: null, doneAt: "2026-10-29T10:00:00.000Z" })],
      ["open", state({ todayOn: today })],
      ["gone", state({ status: "done", done: true, todayOn: today, dismissed: true })],
    ]);
    const previous = ["done-today", "done-out", "open", "gone", "kept"].map((id) => ({ id }));
    expect(keepDoneInToday(previous, [{ id: "kept" }, { id: "new" }], states, today, since).map((t) => t.id)).toEqual(["kept", "new", "done-today"]);
  });
});

describe("carriedDoneDays", () => {
  it("is the earlier days of finished tasks still in Today, for their meeting prep", () => {
    const since = "2026-10-27T06:00:00.000Z";
    const done = (todayOn: string | null, doneAt: string, over: Partial<TaskState> = {}): TaskState => ({ ...DEFAULT_TASK_STATE, status: "done", done: true, todayOn, doneAt, ...over });
    const states = new Map<string, TaskState>([
      ["a", done("2026-10-28", "2026-10-28T15:00:00.000Z")],
      ["b", done("2026-10-27", "2026-10-27T15:00:00.000Z")],
      ["c", done("2026-10-28", "2026-10-28T16:00:00.000Z")],
      // Finished before finished tasks stayed, moved out, dismissed, today's, or still open: none of these.
      ["old", done("2026-10-20", "2026-10-20T15:00:00.000Z")],
      ["out", done(null, "2026-10-28T15:00:00.000Z")],
      ["gone", done("2026-10-26", "2026-10-28T15:00:00.000Z", { dismissed: true })],
      ["today", done("2026-10-29", "2026-10-29T15:00:00.000Z")],
      ["open", { ...DEFAULT_TASK_STATE, todayOn: "2026-10-25" }],
    ]);
    expect(carriedDoneDays(states, "2026-10-29", since)).toEqual(["2026-10-27", "2026-10-28"]);
  });
});

describe("stillOpen", () => {
  it("leaves out the tasks you finished, so a refresh isn't told they're open", () => {
    const states = new Map<string, TaskState>([
      ["done", { ...DEFAULT_TASK_STATE, status: "done", done: true, todayOn: "2026-10-29" }],
      ["started", { ...DEFAULT_TASK_STATE, status: "in_progress" }],
    ]);
    expect(stillOpen([{ id: "done" }, { id: "started" }, { id: "untouched" }], states).map((t) => t.id)).toEqual(["started", "untouched"]);
  });
});

describe("formatMinutes", () => {
  it("formats minutes and hours", () => {
    expect(formatMinutes(45)).toBe("45m");
    expect(formatMinutes(60)).toBe("1h");
    expect(formatMinutes(150)).toBe("2h 30m");
  });
});

describe("orbMood", () => {
  const m = (load: number) => orbMood({ load, level: 1 - Math.exp(-load / LOAD_SCALE) });

  it("is pleased only when nothing is waiting", () => {
    expect(m(0)).toBe("pleased");
    expect(m(0.25)).toBe("serene");
  });

  it("moves through each mood as the load grows", () => {
    const moods = [0, 2, 7, 14, 22, 33, 50, 80].map(m);
    expect(moods).toEqual(["pleased", "serene", "content", "attentive", "restless", "agitated", "irritated", "furious"]);
  });

  it("takes real trouble to be furious", () => {
    // Ten critical tasks and twenty high ones: busy, not furious.
    expect(m(10 * 2.5 + 20 * 0.75)).toBe("agitated");
    // Four blockers on top of that is.
    expect(m(10 * 2.5 + 20 * 0.75 + 4 * 6)).toBe("irritated");
  });
});

describe("project names", () => {
  it("derives a readable name from the channel", () => {
    expect(nameFromChannel("tmp-asset-refunds")).toBe("Asset refunds");
    expect(nameFromChannel("tmp-ucs-googleadmob")).toBe("Ucs googleadmob");
  });

  it("prefers the name Claude gave the project", () => {
    expect(projectName({ name: "tmp-ucs-googleadmob", snapshot: null })).toBe("Ucs googleadmob");
    expect(projectName({ name: "tmp-ucs-googleadmob", snapshot: { name: "UCS Google AdMob" } as never })).toBe("UCS Google AdMob");
  });
});

describe("calendar layout", () => {
  // Local times on 29 Oct 2026.
  const at = (h: number, m = 0) => new Date(2026, 9, 29, h, m).toISOString();
  const ev = (id: string, s: [number, number], e: [number, number]) => ({ id, start: at(...s), end: at(...e) });

  it("shows 8am to 6pm, stretched for early or late meetings", () => {
    expect(dayRange([ev("a", [10, 0], [11, 0])])).toEqual({ startHour: 8, endHour: 24 });
    expect(dayRange([ev("a", [7, 30], [8, 0]), ev("b", [18, 0], [19, 15])])).toEqual({ startHour: 7, endHour: 24 });
  });

  it("positions events by time and splits overlapping ones into columns", () => {
    const range = { startHour: 8, endHour: 18 };
    const placed = layoutDay(
      [ev("a", [9, 0], [10, 0]), ev("b", [9, 30], [10, 30]), ev("c", [11, 0], [11, 30]), ev("d", [9, 0], [9, 30])],
      range,
    );
    const byId = Object.fromEntries(placed.map((p) => [p.event.id, p]));
    expect(byId.a).toMatchObject({ top: 60, height: 60, columns: 2 });
    expect(byId.b.column).not.toBe(byId.a.column);
    // d ends before b starts, so it can reuse a column.
    expect(byId.d.columns).toBe(2);
    expect(byId.c).toMatchObject({ top: 180, height: 30, column: 0, columns: 1 });
  });

  it("shows only the last hour of the past", () => {
    const events = [ev("a", [9, 0], [10, 0]), ev("b", [12, 30], [14, 0])];
    const range = dayRange(events, new Date(2026, 9, 29, 13, 15));
    // Exactly an hour before 1:15pm.
    expect(range).toEqual({ startHour: 12.25, endHour: 24 });
    const placed = layoutDay(events, range);
    // The 9am meeting is gone; the 12:30 one starts 15 minutes down.
    expect(placed.map((p) => [p.event.id, p.top, p.height])).toEqual([["b", 15, 90]]);
  });

  it("starts an hour before now early in the morning, before the usual 8am", () => {
    expect(dayRange([ev("a", [10, 0], [11, 0])], new Date(2026, 9, 29, 6, 30))).toEqual({ startHour: 5.5, endHour: 24 });
    expect(dayRange([], new Date(2026, 9, 29, 0, 20))).toEqual({ startHour: 0, endHour: 24 });
    // Half an hour back, while the pomodoro timer is on.
    expect(dayRange([], new Date(2026, 9, 29, 13, 15), 30)).toEqual({ startHour: 12.75, endHour: 24 });
  });

  it("clips a meeting that started before the grid", () => {
    const placed = layoutDay([ev("a", [11, 30], [13, 0])], { startHour: 12, endHour: 18 });
    expect(placed[0]).toMatchObject({ top: 0, height: 60 });
  });

  it("places the now line only inside the range", () => {
    const range = { startHour: 8, endHour: 18 };
    expect(nowOffset(new Date(2026, 9, 29, 13, 15), range)).toBe(315);
    expect(nowOffset(new Date(2026, 9, 29, 7, 0), range)).toBeNull();
  });
});

describe("readingContext", () => {
  const project = (over: object) => ({
    channel_id: "C1", name: "tmp-asset-refunds", hidden: false, state: "tracked" as const, found_reason: null, merged_into: null, channels: [], local_repos: [], gh_repos: [],
    last_refreshed_at: "2026-10-29T07:00:00Z", snapshot: null, profile: null, last_error: null, focus: null, status_override: null, kind_choice: null, docs: null, requirements: null, epics: [], shared_channels: [], ship_choice: null, ...over,
  });
  const snapshot = (level: "P0" | "P1" | "P2" | "P3", status: "on_track" | "at_risk" | "blocked" | "idle" = "on_track") => ({
    name: "x", description: "", status, status_reason: "late codes",
    raci: { role: "accountable" as const, reason: "" }, priority: { level, reason: "" },
    blockers: [
      { id: "b1", what: "Reason codes", owners: [{ name: "Alex", is_me: false }] },
      { id: "t1", what: "QA decisions", owners: [{ name: "You", is_me: true }] },
    ],
    my_tasks: [{ id: "t1", title: "Confirm QA decisions", assessment: { automation: "human" as const, suggestion: "", needs_details: false, priority: "critical" as const, estimate_minutes: 20 } }],
    active: [],
    recent_updates: [{ summary: "Kickoff held", date: "2026-10-20" }, { summary: "Dev-complete moved to Nov 17", date: "2026-10-28", link: "https://slack.com/p" }],
    summary: "",
  });
  const people = [{ name: "Sam Lead", role: "Director, sponsor" }, { name: "Alex", role: "Engineer" }];

  it("briefs on the key projects, newest updates first, with the people behind them", () => {
    const ctx = readingContext({
      projects: [
        project({ channel_id: "C1", name: "tmp-asset-refunds", snapshot: snapshot("P1"), profile: { goal: "", people } }),
        project({ channel_id: "C2", name: "tmp-side", snapshot: snapshot("P3", "blocked"), profile: { goal: "", people: [{ name: "Pat", role: "PM" }] } }),
        project({ channel_id: "C3", name: "tmp-launch", snapshot: snapshot("P0"), profile: { goal: "", people: [{ name: "sam lead", role: "Director" }] } }),
      ],
      adhoc: { tasks: [], replies: [{ id: "r1", source: "slack", from: "Kim", summary: "OK to ship?", where: "DM", received: "2026-10-29T08:00:00Z" }], news: [{ id: "n1", headline: "Reorg announced" }], refreshed_at: null },
      manual: [{ id: "m1", title: "Done thing", description: null, project_id: null, created_at: "" }],
      assessments: new Map(),
      states: new Map([["t1", { status: "todo", dismissed: false, todayOn: "2026-10-29", done: false }], ["m1", { status: "done", dismissed: false, todayOn: null, done: true }]]),
      today: "2026-10-29",
    });
    // P0 before P1; a P3 isn't key, even blocked.
    expect(ctx.projects.map((p) => p.priority)).toEqual(["P0", "P1"]);
    expect(ctx.projects[1]).toMatchObject({
      as_of: "2026-10-29",
      blocked_on_me: ["QA decisions"],
      blocked_on_others: ["Reason codes (Alex)"],
      recent_updates: [{ what: "Dev-complete moved to Nov 17", date: "2026-10-28" }, { what: "Kickoff held", date: "2026-10-20" }],
    });
    // Each person once, across the key projects only.
    expect(ctx.people.map((p) => p.name)).toEqual(["sam lead", "Alex"]);
    expect(ctx.tasks[0]).toEqual({ id: "t1", title: "Confirm QA decisions", project: expect.any(String), priority: "blocking", due: null });
    expect(ctx.replies_waiting).toEqual([{ from: "Kim", about: "OK to ship?", where: "DM", received: "2026-10-29" }]);
    expect(ctx.news).toEqual([{ what: "Reorg announced", date: null }]);
  });

  it("drops a blocker marked resolved, and counts a P2 only when it's in trouble", () => {
    const ctx = readingContext({
      projects: [project({ snapshot: snapshot("P2", "at_risk") }), project({ channel_id: "C9", snapshot: snapshot("P2") })],
      adhoc: { tasks: [], replies: [], news: [], refreshed_at: null },
      manual: [],
      assessments: new Map(),
      states: new Map([["blocker:b1", { status: "todo", dismissed: true, todayOn: null, done: false }]]),
      today: "2026-10-29",
    });
    expect(ctx.projects).toHaveLength(1);
    expect(ctx.projects[0].blocked_on_others).toEqual([]);
  });

  it("lists an update you moved to the inbox as waiting on you, not as an update too", () => {
    const moved = (id: string, summary: string) => ({ id, source: "slack" as const, from: "x", summary, where: null, received: "2026-10-29T08:00:00Z" });
    const ctx = readingContext({
      projects: [project({ snapshot: snapshot("P1") })],
      adhoc: {
        tasks: [],
        replies: [moved("update:https://slack.com/p", "Dev-complete moved to Nov 17"), moved("update:n1", "Reorg announced")],
        news: [{ id: "n1", headline: "Reorg announced" }, { id: "n2", headline: "Offsite booked" }],
        refreshed_at: null,
      },
      manual: [],
      assessments: new Map(),
      states: new Map(),
      today: "2026-10-29",
    });
    expect(ctx.projects[0].recent_updates.map((u) => u.what)).toEqual(["Kickoff held"]);
    expect(ctx.news.map((n) => n.what)).toEqual(["Offsite booked"]);
    expect(ctx.replies_waiting.map((r) => r.about)).toEqual(["Dev-complete moved to Nov 17", "Reorg announced"]);
  });

  it("uses the due dates you set, including taking one off", () => {
    const ctx = readingContext({
      projects: [],
      adhoc: { tasks: [{ id: "s1", title: "Reply to Kim", source: "slack" as const, due: "2026-11-02" }, { id: "s2", title: "Review the spec", source: "email" as const, due: "2026-11-03" }], replies: [], news: [], refreshed_at: null },
      manual: [{ id: "m1", title: "Book the room", description: null, project_id: null, created_at: "" }],
      assessments: new Map(),
      states: new Map(),
      today: "2026-10-29",
      dueOverrides: { s1: { due: null }, m1: { due: "2026-11-01" } },
    });
    expect(Object.fromEntries(ctx.tasks.map((t) => [t.id, t.due]))).toEqual({ s1: null, s2: "2026-11-03", m1: "2026-11-01" });
  });
});

describe("reminders", () => {
  it("tags each owner and links the message that raised the blocker", () => {
    const owners = [{ name: "Alex Example", slack_user_id: "U1" }, { name: "Sam", slack_user_id: "U2" }];
    const text = reminderText(owners, "Refund reason codes", "https://slack.com/p1");
    expect(text).toMatch(/^@Alex Example @Sam /);
    expect(text).toContain("*Refund reason codes*");
    expect(text.endsWith("https://slack.com/p1")).toBe(true);
    expect(toSlackMentions(text, owners)).toMatch(/^<@U1> <@U2> Is there a problem/);
  });

});

describe("task priority", () => {
  it("makes any task in a P0 project critical", () => {
    expect(taskPriority("low", "P0")).toBe("critical");
    expect(taskPriority(null, "P0")).toBe("critical");
  });

  it("makes a task that's blocking its project 'blocking', above everything", () => {
    expect(taskPriority("low", "P3", true)).toBe("blocking");
    expect(taskPriority("critical", "P0", true)).toBe("blocking");
  });

  it("counts blocking tasks as critical pressure", () => {
    const p = pressure(
      [
        { id: "a", priority: taskPriority("low", "P3", true) },
        { id: "b", priority: taskPriority("low", "P3", false) },
      ],
      new Map(),
      new Date(2026, 9, 29),
    );
    expect(p.criticalTasks).toBe(1);
  });

  it("otherwise keeps Claude's assessment", () => {
    expect(taskPriority("medium", "P1")).toBe("medium");
    expect(taskPriority("high", null)).toBe("high");
    expect(taskPriority(undefined, "P2")).toBeNull();
  });

  it("counts open P0 tasks as critical pressure", () => {
    const p = pressure(
      [
        { id: "a", priority: taskPriority("medium", "P0") },
        { id: "b", priority: taskPriority(null, "P0") },
      ],
      new Map(),
      new Date(2026, 9, 29),
    );
    expect(p.criticalTasks).toBe(2);
  });
});

describe("task filters", () => {
  const t = (status: "todo" | "in_progress" | "waiting" | "done", priority: "critical" | "high" | "medium" | "low" | null, recommended = false) => ({ status, priority, recommended });

  it("lets everything through with no filter", () => {
    expect(matchesFilter(t("done", null), NO_FILTER)).toBe(true);
  });

  it("filters meeting prep as its own source, apart from requests", () => {
    const f: TaskFilter = { ...NO_FILTER, sources: ["meeting"] };
    expect(matchesFilter({ ...t("todo", null), source: "meeting" }, f)).toBe(true);
    expect(matchesFilter({ ...t("todo", null), source: "request" }, f)).toBe(false);
  });

  it("requires every filter that's set", () => {
    const f: TaskFilter = { ...NO_FILTER, statuses: ["in_progress"], priorities: ["critical"], recommendedOnly: false };
    expect(matchesFilter(t("in_progress", "critical"), f)).toBe(true);
    expect(matchesFilter(t("in_progress", "high"), f)).toBe(false);
    expect(matchesFilter(t("waiting", "critical"), f)).toBe(false);
  });

  it("matches any of several picks within a filter", () => {
    const f: TaskFilter = { ...NO_FILTER, statuses: ["todo", "waiting"], priorities: ["critical", "high"], recommendedOnly: false };
    expect(matchesFilter(t("waiting", "high"), f)).toBe(true);
    expect(matchesFilter(t("todo", "critical"), f)).toBe(true);
    expect(matchesFilter(t("in_progress", "high"), f)).toBe(false);
    expect(matchesFilter(t("todo", "low"), f)).toBe(false);
  });

  it("filters on blocking like any other priority", () => {
    expect(matchesFilter({ status: "todo", priority: "blocking" }, { ...NO_FILTER, priorities: ["blocking"] })).toBe(true);
    expect(matchesFilter({ status: "todo", priority: "critical" }, { ...NO_FILTER, priorities: ["blocking"] })).toBe(false);
  });

  it("filters by where a task came from", () => {
    const f: TaskFilter = { ...NO_FILTER, sources: ["project", "own"] };
    expect(matchesFilter({ ...t("todo", "low"), source: "project" }, f)).toBe(true);
    expect(matchesFilter({ ...t("todo", "low"), source: "request" }, f)).toBe(false);
  });

  it("treats unassessed tasks as unrated, and can require recommended", () => {
    expect(matchesFilter(t("todo", null), { ...NO_FILTER, priorities: ["unrated"] })).toBe(true);
    expect(matchesFilter(t("todo", "low"), { ...NO_FILTER, recommendedOnly: true })).toBe(false);
    expect(matchesFilter(t("todo", "low", true), { ...NO_FILTER, recommendedOnly: true })).toBe(true);
  });
});

describe("project filters", () => {
  const p = { status: "at_risk" as const, priority: "P0" as const, role: "accountable" as const };

  it("requires every filter that's set", () => {
    expect(matchesProjectFilter(p, NO_PROJECT_FILTER)).toBe(true);
    expect(matchesProjectFilter(p, { kinds: [], statuses: ["at_risk"], priorities: ["P0"], roles: ["accountable", "responsible"] })).toBe(true);
    expect(matchesProjectFilter(p, { ...NO_PROJECT_FILTER, roles: ["informed"] })).toBe(false);
    expect(matchesProjectFilter(p, { ...NO_PROJECT_FILTER, priorities: ["P1"] })).toBe(false);
  });

  it("shows projects, workstreams or both, and leaves out ones not yet read as either when filtering by type", () => {
    const project = { ...p, kind: "project" as const };
    const workstream = { ...p, kind: "workstream" as const };
    const unread = { ...p, kind: null };
    const only = (kinds: ("project" | "workstream")[]) => ({ ...NO_PROJECT_FILTER, kinds });
    expect([project, workstream, unread].map((x) => matchesProjectFilter(x, NO_PROJECT_FILTER))).toEqual([true, true, true]);
    expect([project, workstream, unread].map((x) => matchesProjectFilter(x, only(["project"])))).toEqual([true, false, false]);
    expect([project, workstream, unread].map((x) => matchesProjectFilter(x, only(["workstream"])))).toEqual([false, true, false]);
    expect([project, workstream, unread].map((x) => matchesProjectFilter(x, only(["project", "workstream"])))).toEqual([true, true, false]);
    expect(matchesProjectFilter(workstream, { ...only(["workstream"]), statuses: ["blocked"] })).toBe(false);
  });
});

describe("open in Claude", () => {
  const task = { title: "Search bestseller tweak", description: "Rebalance daily vs weekly.", link: "https://slack.com/p1", projectName: "Search" };
  const plan = {
    approach: "Draft a ticket for Raj.",
    steps: [{ title: "Read PAY-6931", detail: "for the current weights", link: "https://jira/PAY-6931" }, { title: "Draft the ticket", detail: null, link: null }],
    open_questions: ["Cap at top 20 or top 50?"],
    sources: [{ title: "Sep 29 thread", link: "https://slack.com/p2" }],
  };

  it("includes the task and the plan, and asks to start with step 1", () => {
    const p = sessionPrompt(task, plan);
    expect(p).toContain("Task: Search bestseller tweak");
    expect(p).toContain("Project: Search");
    expect(p).toContain("1. Read PAY-6931 (for the current weights https://jira/PAY-6931)");
    expect(p).toContain("2. Draft the ticket");
    expect(p).toContain("- Cap at top 20 or top 50?");
    expect(p).toMatch(/starting with step 1/);
  });

  it("keeps the prompt under Claude Desktop's limit", () => {
    expect(sessionPrompt({ title: "x", description: "y".repeat(20000) }, plan).length).toBeLessThanOrEqual(13500);
  });

  it("talks the plan through, then has Claude work through its own steps, stopping only for the user", () => {
    const p = taskChatPrompt({ ...task, id: "t-1" }, "Claude can draft the ticket.", [
      { title: "Get the export from Eric", by: "you" },
      { title: "Draft the ticket text", by: "claude" },
      { title: "Check the numbers", by: null },
      { title: "File the ticket", by: "you" },
    ]);
    expect(p).toMatch(/^Orb task: t-1\n\nI'd like to work through this task from my day planner with you/);
    expect(p).toContain("Your suggestion: Claude can draft the ticket.");
    expect(p).toContain("1. [Me] Get the export from Eric\n2. Draft the ticket text\n3. Check the numbers\n4. [Me] File the ticket");
    expect(p).toMatch(/Don't do the steps marked \[Me\]/);
    expect(p).toMatch(/ask me for that step's result \(as a waiting report\) and stop/);
    expect(p).toMatch(/Talk the plan through with me first/);
    expect(p).toMatch(/don't start the steps/);
    expect(p).toMatch(/When I tell you to go ahead, carry out the plan as we last stated it/);
    expect(p).toMatch(/keep going on your own through your steps in order/);
    expect(p).toMatch(/Don't post to Slack yourself/);
    expect(p).toContain("[orb] send step N to");
    expect(p).toMatch(/Don't send email or change anything outside this session yourself/);
    expect(p).toMatch(/Jira tickets go to my planner/);
  });


  it("builds a claude://code/new link that decodes back to the prompt and folder", () => {
    const url = claudeSessionUrl("Fix the test & ship it", "/Users/me/repo");
    expect(url.startsWith("claude://code/new?")).toBe(true);
    const params = new URLSearchParams(url.split("?")[1]);
    expect(params.get("q")).toBe("Fix the test & ship it");
    expect(params.get("folder")).toBe("/Users/me/repo");
    expect(url).not.toContain("+");
  });
});

describe("manual priority", () => {
  it("beats Claude's rating and P0, but never Blocking", () => {
    expect(taskPriority("low", null, false, "critical")).toBe("critical");
    expect(taskPriority("high", "P0", false, "low")).toBe("low");
    expect(taskPriority("high", "P0", true, "low")).toBe("blocking");
    expect(taskPriority("high", "P0", false, undefined)).toBe("critical");
  });
});

describe("slack channel links", () => {
  it("uses the workspace domain from a permalink, so Enterprise Grid resolves it", async () => {
    const { slackChannelUrl } = await import("./projects");
    expect(slackChannelUrl("C123", [null, "https://example.slack.com/archives/C123/p1700000000000100"])).toBe("https://example.slack.com/archives/C123");
    expect(slackChannelUrl("C123")).toBe("https://slack.com/app_redirect?channel=C123");
  });
});

describe("slack threads", () => {
  it("finds the channel and thread a permalink points at", async () => {
    const { slackThread } = await import("./projects");
    expect(slackThread("https://example.slack.com/archives/D0ABC/p1700000000000100")).toEqual({ channelId: "D0ABC", threadTs: "1700000000.000100" });
    // Enterprise Grid addresses have an extra part.
    expect(slackThread("https://example.enterprise.slack.com/archives/C9/p1700000000000100")).toEqual({ channelId: "C9", threadTs: "1700000000.000100" });
    expect(slackThread("https://example.slack.com/archives/C1/p1700000000000100?thread_ts=1699999999.000200&cid=C1")).toEqual({
      channelId: "C1",
      threadTs: "1699999999.000200",
    });
    expect(slackThread("https://mail.google.com/mail/u/0/#all/abc")).toBeNull();
  });

  it("asks for exactly one threaded post, verbatim", async () => {
    const { sendReplyPrompt } = await import("./prompts");
    const p = sendReplyPrompt("C1", "1700000000.000100", "Sounds good, shipping Friday.");
    expect(p).toContain('thread_ts "1700000000.000100"');
    expect(p).toContain("exactly once");
    expect(p).toContain("Sounds good, shipping Friday.");
  });

  it("saves a reply as a draft in its thread instead, when asked", async () => {
    const { sendReplyPrompt } = await import("./prompts");
    const p = sendReplyPrompt("C1", "1700000000.000100", "Sounds good, shipping Friday.", true);
    expect(p).toContain('call slack_send_message_draft exactly once, with channel_id "C1", thread_ts "1700000000.000100"');
    expect(p).not.toContain("calling slack_send_message exactly once");
    expect(p).toContain("Sounds good, shipping Friday.");
  });
});

describe("blocker status check", () => {
  it("starts from the reminder when one was sent", async () => {
    const { checkBlockerPrompt } = await import("./prompts");
    const blocker = { id: "b1", what: "Refund codes", owners: [], since: null, link: null };
    const withReminder = checkBlockerPrompt({ projectName: "Refunds", channelId: "C1", blocker, userId: null, reminder: { at: "2026-10-29T10:00:00Z", link: "https://example.slack.com/archives/C1/p1" } });
    expect(withReminder).toContain("posted a reminder about it on 2026-10-29T10:00:00Z (https://example.slack.com/archives/C1/p1)");
    expect(checkBlockerPrompt({ projectName: "Refunds", channelId: "C1", blocker, userId: null })).not.toContain("reminder");
  });
});

describe("Orb assistance filter", () => {
  it("keeps tasks by what Orb can do, with unassessed tasks as their own option", () => {
    const f = { ...NO_FILTER, assistance: ["claude" as const, "assisted" as const] };
    const base = { status: "todo" as const, priority: null };
    expect(matchesFilter({ ...base, automation: "claude" }, f)).toBe(true);
    expect(matchesFilter({ ...base, automation: "assisted" }, f)).toBe(true);
    expect(matchesFilter({ ...base, automation: "human" }, f)).toBe(false);
    expect(matchesFilter({ ...base, automation: null }, f)).toBe(false);
    expect(matchesFilter({ ...base }, { ...NO_FILTER, assistance: ["unassessed"] })).toBe(true);
    expect(isFiltering({ ...NO_FILTER, assistance: ["human"] })).toBe(true);
  });
});

describe("due filter", () => {
  it("sorts tasks into overdue, due soon, later and no date, as the orb counts them", () => {
    const now = new Date(2026, 9, 30, 12);
    const f = (dues: DueFilter[]) => ({ ...NO_FILTER, dues });
    const base = { status: "todo" as const, priority: null };
    expect(matchesFilter({ ...base, due: "2026-10-29" }, f(["overdue"]), now)).toBe(true);
    expect(matchesFilter({ ...base, due: "2026-10-31" }, f(["soon"]), now)).toBe(true);
    expect(matchesFilter({ ...base, due: "2026-11-20" }, f(["later"]), now)).toBe(true);
    expect(matchesFilter({ ...base, due: null }, f(["none"]), now)).toBe(true);
    expect(matchesFilter({ ...base, due: "2026-11-20" }, f(["overdue", "soon"]), now)).toBe(false);
  });
});

describe("task order", () => {
  const t = (...ids: string[]) => ids.map((id) => ({ id }));
  it("rearranges saved tasks within their own slots, leaving new ones where they'd normally be", async () => {
    const { applyOrder } = await import("./tasks");
    expect(applyOrder(t("a", "b", "c"), []).map((x) => x.id)).toEqual(["a", "b", "c"]);
    expect(applyOrder(t("a", "b", "c"), ["c", "a", "b"]).map((x) => x.id)).toEqual(["c", "a", "b"]);
    // "new" is new and urgent: it keeps its default first place.
    expect(applyOrder(t("new", "a", "b", "c"), ["c", "a", "b"]).map((x) => x.id)).toEqual(["new", "c", "a", "b"]);
    // Saved ids that are gone are ignored.
    expect(applyOrder(t("a", "b"), ["gone", "b", "a"]).map((x) => x.id)).toEqual(["b", "a"]);
  });

  it("moves an id before another, or to the end", async () => {
    const { reorder } = await import("./tasks");
    expect(reorder(["a", "b", "c"], "c", "a")).toEqual(["c", "a", "b"]);
    expect(reorder(["a", "b", "c"], "a", null)).toEqual(["b", "c", "a"]);
    expect(reorder(["a", "b"], "x", "b")).toEqual(["a", "x", "b"]);
  });
});

describe("sinceWhen", () => {
  it("is relative within a day, then a date", async () => {
    const { sinceWhen } = await import("./tasks");
    const now = new Date(2026, 9, 30, 12, 0);
    expect(sinceWhen(new Date(2026, 9, 30, 11, 59, 50).toISOString(), now)).toBe("just now");
    expect(sinceWhen(new Date(2026, 9, 30, 9, 0).toISOString(), now)).toBe("3h ago");
    expect(sinceWhen(new Date(2026, 9, 28, 9, 0).toISOString(), now)).toBe(new Date(2026, 9, 28).toLocaleDateString([], { month: "short", day: "numeric" }));
    expect(sinceWhen(null, now)).toBe("");
  });
});

import { channelLabel } from "./projects";
describe("channel labels", () => {
  it("names channels with a pound sign, and group DMs and DMs by their people", () => {
    expect(channelLabel({ name: "tmp-launch", channel_id: "C1" })).toBe("#tmp-launch");
    expect(channelLabel({ name: "mpdm-ana--ben--cara-1", channel_id: "G1" })).toBe("ana, ben, cara");
    expect(channelLabel({ name: "ana", channel_id: "D1" })).toBe("ana");
    expect(channelLabel({ name: "Group DM (Aivaras, Aidas, Dima)", channel_id: "C9" })).toBe("Group DM (Aivaras, Aidas, Dima)");
    expect(channelLabel({ name: "#Group DM with Nicole, Jonas" })).toBe("Group DM with Nicole, Jonas");
  });
});

describe("task briefs", () => {
  it("gives sessions the user's own note when a short title was written from it", () => {
    const prompt = sessionPrompt({ title: "Review the launch checklist", brief: "Sam shared the launch sheet on Oct 19; check rows 12 and 40 against the item limit" }, null);
    expect(prompt).toContain("Task: Review the launch checklist");
    expect(prompt).toContain("My own note on it, as I wrote it: Sam shared the launch sheet");
  });
});

import { ESTIMATE_CHOICES, statusForBlockedSteps, taskEstimate } from "./tasks";
describe("task estimates", () => {
  it("keeps the estimate you picked over the plan's and what a later refresh estimates", () => {
    expect(taskEstimate({ steps: [{ minutes: 10 }, { minutes: 20 }] }, { estimate_minutes: 120 }, 45)).toBe(45);
    expect(taskEstimate(null, { estimate_minutes: 240 }, 5)).toBe(5);
  });
  it("offers 5, 10, 15, 30 and 45 minutes and 1.5, 2 and 3 hours to pick from", () => {
    expect(ESTIMATE_CHOICES).toEqual([
      { minutes: 5, label: "5 mins" },
      { minutes: 10, label: "10 mins" },
      { minutes: 15, label: "15 mins" },
      { minutes: 30, label: "30 mins" },
      { minutes: 45, label: "45 mins" },
      { minutes: 90, label: "1.5 hrs" },
      { minutes: 120, label: "2 hrs" },
      { minutes: 180, label: "3 hrs" },
    ]);
  });
  it("adds up the plan's per-step minutes once every step has one", () => {
    expect(taskEstimate({ steps: [{ minutes: 0 }, { minutes: 15 }, { minutes: 5 }] }, { estimate_minutes: 120 })).toBe(20);
  });
  it("falls back to the assessment's estimate for older plans and tasks with none", () => {
    expect(taskEstimate({ steps: [{ minutes: 10 }, {}] }, { estimate_minutes: 30 })).toBe(30);
    expect(taskEstimate(null, { estimate_minutes: null })).toBeNull();
    expect(taskEstimate(undefined, undefined)).toBeNull();
  });
});

import { dedupeStatements } from "./projects";
describe("decision and milestone duplicates", () => {
  it("collapses rewordings of the same decision, keeping the linked one", () => {
    const out = dedupeStatements([
      { what: "Results are split into 'Matches' and 'Related', with Related expanded when there are none", date: "2026-11-03", link: null },
      { what: "Results split into 'Matches' and 'Related', with Related expanded when there are no matches", date: "2026-11-03", link: "https://slack/x" },
      { what: "Rename the package to com.example.library", date: "2026-11-03", link: null },
    ]);
    expect(out).toHaveLength(2);
    expect(out[0].link).toBe("https://slack/x");
  });
  it("keeps different decisions, and the same words on different dates", () => {
    expect(dedupeStatements([{ what: "Ship on Nov 9", date: "2026-11-01" }, { what: "Ship on Nov 9", date: "2026-11-04" }])).toHaveLength(2);
    expect(dedupeStatements([{ what: "Use DocFX for package docs" }, { what: "Rename the package" }])).toHaveLength(2);
  });
});

import { projectStatus } from "./projects";
describe("project status", () => {
  const snapshot = { status: "on_track" } as never;
  it("shows the status the user set until a refresh after it", () => {
    const o = { status: "blocked" as const, reason: null, at: "2026-11-03T10:00:00Z" };
    expect(projectStatus({ snapshot, last_refreshed_at: "2026-11-03T09:00:00Z", status_override: o })).toBe("blocked");
    expect(projectStatus({ snapshot, last_refreshed_at: "2026-11-03T11:00:00Z", status_override: o })).toBe("on_track");
    expect(projectStatus({ snapshot, last_refreshed_at: null, status_override: null })).toBe("on_track");
  });
});

describe("a task's status as its plan's steps get blocked", () => {
  it("blocks the task when a step is blocked, before the work has started too", () => {
    expect(statusForBlockedSteps(true, false, "todo")).toBe("blocked");
    expect(statusForBlockedSteps(true, false, "in_progress")).toBe("blocked");
    expect(statusForBlockedSteps(true, true, "blocked")).toBeNull();
  });

  it("moves it on once nothing is blocked, and leaves a done task alone", () => {
    expect(statusForBlockedSteps(false, true, "blocked")).toBe("in_progress");
    // Blocked by hand, with no step blocked before: left as the user set it.
    expect(statusForBlockedSteps(false, false, "blocked")).toBeNull();
    expect(statusForBlockedSteps(true, false, "done")).toBeNull();
  });
});

describe("where a time falls on the calendar", () => {
  it("is its time on the clock, on the days the clocks change too", () => {
    for (const [month, day] of [[2, 8], [10, 1], [5, 15]]) {
      const midnight = new Date(2026, month, day);

      expect(clockMinutes(new Date(2026, month, day, 10, 30).getTime(), midnight)).toBe(630);
    }
  });

  it("is the day's start before it and its end after it", () => {
    const midnight = new Date(2026, 5, 15);

    expect([clockMinutes(midnight.getTime() - 60_000, midnight), clockMinutes(new Date(2026, 5, 16, 1).getTime(), midnight)]).toEqual([0, 24 * 60]);
  });
});
