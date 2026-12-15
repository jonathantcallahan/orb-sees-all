import { afterEach, describe, expect, it, vi } from "vitest";
import { blockDone, clampMinutes, focusDone, formatRemaining, fromEarlierDay, heldThrough, pauseClock, pomodoroAt, restartBlockClock, resumeClock, seriesAt, startClock, switchPhaseClock, taskFocusMs } from "./pomodoro";

const settings = { on: true, focusMin: 25, breakMin: 5 };
const MIN = 60_000;
const T0 = Date.UTC(2026, 10, 10, 15, 0);

describe("the pomodoro timer", () => {
  it("takes a break after every focus session, four times, then starts over", () => {
    const clock = startClock(T0);
    const at = (min: number) => pomodoroAt(clock, settings, T0 + min * MIN);
    expect([0, 25, 30, 55, 60, 85, 90, 115, 130].map((m) => [at(m).session, at(m).phase])).toEqual([
      [0, "focus"],
      [0, "break"],
      [1, "focus"],
      [1, "break"],
      [2, "focus"],
      [2, "break"],
      [3, "focus"],
      [3, "break"],
      [0, "focus"],
    ]);
    expect(at(10)).toMatchObject({ index: 0, lengthMs: 25 * MIN, remainingMs: 15 * MIN });
    expect(at(27)).toMatchObject({ index: 1, lengthMs: 5 * MIN, remainingMs: 3 * MIN });
  });

  it("makes the last break of a series a long one, of 15 minutes", () => {
    const t = pomodoroAt(startClock(T0), settings, T0 + 115 * MIN);

    expect(t).toMatchObject({ index: 7, phase: "break", lengthMs: 15 * MIN });
  });

  it("knows when the current block began and when it ends", () => {
    const now = pomodoroAt(startClock(T0), settings, T0 + 40 * MIN);
    expect(now.start).toBe(T0 + 30 * MIN);
    expect(now.end).toBe(T0 + 55 * MIN);
  });

  it("stands still while paused, and carries on from there", () => {
    const paused = pauseClock(startClock(T0), T0 + 10 * MIN);
    const during = pomodoroAt(paused, settings, T0 + 40 * MIN);
    expect(during.paused).toBe(true);
    expect(during.remainingMs).toBe(15 * MIN);
    // The block is drawn ending 15 minutes from now, however long the pause.
    expect(during.end).toBe(T0 + 55 * MIN);
    const resumed = resumeClock(paused, T0 + 40 * MIN);
    expect(pomodoroAt(resumed, settings, T0 + 45 * MIN)).toMatchObject({ index: 0, remainingMs: 10 * MIN, paused: false });
  });

  it("moves a block's start later by a pause in it, rather than stretching it, and the next block follows it", () => {
    // Paused 10 minutes into the first session for 20 minutes, then carried on.
    const clock = resumeClock(pauseClock(startClock(T0), T0 + 10 * MIN), T0 + 30 * MIN);
    expect(pomodoroAt(clock, settings, T0 + 35 * MIN)).toMatchObject({ index: 0, start: T0 + 20 * MIN, end: T0 + 45 * MIN });
    // The break starts when the first session ended, pause and all.
    expect(pomodoroAt(clock, settings, T0 + 47 * MIN)).toMatchObject({ index: 1, phase: "break", start: T0 + 45 * MIN, end: T0 + 50 * MIN });
    // Paused again in the break: its start moves on by that pause too.
    const again = resumeClock(pauseClock(clock, T0 + 47 * MIN), T0 + 49 * MIN);
    expect(pomodoroAt(again, settings, T0 + 50 * MIN)).toMatchObject({ index: 1, start: T0 + 47 * MIN, end: T0 + 52 * MIN });
  });

  it("restarts the block it's in from its full length, and carries on through the series from there", () => {
    // 10 minutes into the second focus session.
    const now = T0 + 40 * MIN;
    const restarted = restartBlockClock(startClock(T0), settings, now);
    expect(pomodoroAt(restarted, settings, now)).toMatchObject({ index: 2, session: 1, phase: "focus", remainingMs: 25 * MIN, start: now, end: now + 25 * MIN });
    // Its break follows when it ends.
    expect(pomodoroAt(restarted, settings, now + 26 * MIN)).toMatchObject({ index: 3, phase: "break", remainingMs: 4 * MIN });
  });

  it("restarts a paused block running, from its full length", () => {
    const paused = pauseClock(startClock(T0), T0 + 27 * MIN);
    const now = T0 + 60 * MIN;
    expect(pomodoroAt(restartBlockClock(paused, settings, now), settings, now)).toMatchObject({ index: 1, phase: "break", remainingMs: 5 * MIN, paused: false });
  });

  it("switches to the next break, or the next focus session, from its full length", () => {
    // 10 minutes into the second focus session.
    const now = T0 + 40 * MIN;
    const toBreak = switchPhaseClock(startClock(T0), settings, "break", now);
    expect(pomodoroAt(toBreak, settings, now)).toMatchObject({ index: 3, session: 1, phase: "break", remainingMs: 5 * MIN, start: now });
    const toFocus = switchPhaseClock(toBreak, settings, "focus", now + MIN);
    expect(pomodoroAt(toFocus, settings, now + MIN)).toMatchObject({ index: 4, session: 2, phase: "focus", remainingMs: 25 * MIN, paused: false });
  });

  it("leaves the clock as it is when switched to the kind of block it's in", () => {
    const clock = pauseClock(startClock(T0), T0 + 10 * MIN);

    expect(switchPhaseClock(clock, settings, "focus", T0 + 20 * MIN)).toBe(clock);
  });

  it("starts the series over when switched to focus from its last break", () => {
    // Two minutes into the last break: four sessions and three breaks in.
    const now = T0 + (4 * 25 + 3 * 5 + 2) * MIN;

    expect(pomodoroAt(switchPhaseClock(startClock(T0), settings, "focus", now), settings, now)).toMatchObject({ index: 0, session: 0, phase: "focus" });
  });

  it("knows the focus sessions it has run, finished or (asked) the part done of the current one", () => {
    const clock = startClock(T0);
    // 10 minutes into the second session.
    const now = T0 + 40 * MIN;
    expect(focusDone(clock, settings, now)).toEqual([[T0, T0 + 25 * MIN]]);
    expect(focusDone(clock, settings, now, true)).toEqual([
      [T0, T0 + 25 * MIN],
      [T0 + 30 * MIN, now],
    ]);
    // In a break, the session before it is finished, and there's no current focus to add.
    expect(focusDone(clock, settings, T0 + 27 * MIN, true)).toEqual([[T0, T0 + 25 * MIN]]);
  });

  it("draws a session paused part way as long as its focus, ending where it ended", () => {
    const clock = resumeClock(pauseClock(startClock(T0), T0 + 10 * MIN), T0 + 30 * MIN);
    expect(focusDone(clock, settings, T0 + 50 * MIN)).toEqual([[T0 + 20 * MIN, T0 + 45 * MIN]]);
    // Set aside while paused in it: the 10 minutes done, ending at the pause.
    const paused = pauseClock(startClock(T0), T0 + 10 * MIN);
    expect(focusDone(paused, settings, T0 + 20 * MIN, true)).toEqual([[T0, T0 + 10 * MIN]]);
  });

  it("leaves out the times a restarted block's clock only implies", () => {
    // Restarted 10 minutes into the second session: the first session isn't this clock's to show.
    const now = T0 + 40 * MIN;
    const restarted = restartBlockClock(startClock(T0), settings, now);
    expect(focusDone(restarted, settings, now + 5 * MIN, true)).toEqual([[now, now + 5 * MIN]]);
  });

  it("reads its time left as minutes and seconds", () => {
    expect(formatRemaining(25 * MIN)).toBe("25:00");
    expect(formatRemaining(61_500)).toBe("1:02");
    expect(formatRemaining(400)).toBe("0:01");
    expect(formatRemaining(90 * MIN)).toBe("1:30:00");
  });

  it("keeps lengths typed in Settings to whole minutes in range", () => {
    expect(clampMinutes(0, 25)).toBe(1);
    expect(clampMinutes(12.4, 25)).toBe(12);
    expect(clampMinutes(999, 25)).toBe(180);
    expect(clampMinutes(Number("abc"), 25)).toBe(25);
  });
});

describe("how much of a block is done", () => {
  it("grows smoothly while the block runs", () => {
    const now = T0 + 40 * MIN + 30_000;
    const timer = pomodoroAt(startClock(T0), settings, now);

    expect(blockDone(timer, now)).toBeCloseTo(10.5 / 25);
  });

  it("stays where it was paused", () => {
    const timer = pomodoroAt(pauseClock(startClock(T0), T0 + 10 * MIN), settings, T0 + 40 * MIN);

    expect(blockDone(timer, T0 + 40 * MIN)).toBeCloseTo(10 / 25);
  });

  it("is never more than the whole block", () => {
    const timer = pomodoroAt(startClock(T0), settings, T0);

    expect(blockDone(timer, T0 + 60 * MIN)).toBe(1);
  });
});

describe("a series' timer, kept from the series alone (the floating orb's)", () => {
  it("moves on from block to block by itself", () => {
    const series = { clock: startClock(T0), settings };

    expect(seriesAt(series, T0 + 27 * MIN)).toMatchObject({ phase: "break", remainingMs: 3 * MIN });
  });

  it("has no timer without a series", () => {
    expect(seriesAt(null, T0)).toBeNull();
  });

  it("has no timer once the series' day is over", () => {
    const series = { clock: startClock(T0), settings };

    expect(seriesAt(series, T0 + 24 * 60 * MIN)).toBeNull();
  });
});

describe("restarting the timer", () => {
  it("clears the series' focus on Restart series, and only the block's part on Restart timer", async () => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
    vi.useFakeTimers();
    try {
      const noon = new Date(2026, 10, 10, 12).getTime();
      vi.setSystemTime(noon);
      vi.resetModules();
      const p = await import("./pomodoro");
      p.setPomodoroSettings({ on: true, focusMin: 25, breakMin: 5 });
      p.restartPomodoro();
      // Ten minutes into the first focus session: starting the series over leaves nothing of it.
      vi.setSystemTime(noon + 10 * MIN);
      p.restartPomodoro();
      expect(JSON.parse(store.get("pomodoro-done")!)).toEqual([]);
      // A whole session and ten minutes into the second: Restart timer keeps the first, not the second's part.
      const start = noon + 10 * MIN;
      vi.setSystemTime(start + 40 * MIN);
      p.restartPomodoroBlock();
      expect(JSON.parse(store.get("pomodoro-done")!)).toEqual([[start, start + 25 * MIN]]);
      // A Stop still keeps what was done.
      vi.setSystemTime(start + 50 * MIN);
      p.stopPomodoro();
      expect(JSON.parse(store.get("pomodoro-done")!)).toEqual([
        [start, start + 25 * MIN],
        [start + 40 * MIN, start + 50 * MIN],
      ]);
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });
});

describe("stopping the timer", () => {
  it("keeps the focus done before a Stop, but leaves no sliver from one just after starting", async () => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
    vi.useFakeTimers();
    try {
      const noon = new Date(2026, 10, 10, 12).getTime();
      vi.setSystemTime(noon);
      vi.resetModules();
      const p = await import("./pomodoro");
      p.setPomodoroSettings({ on: true, focusMin: 25, breakMin: 5 });
      p.restartPomodoro();
      vi.setSystemTime(noon + 20_000);
      p.stopPomodoro();
      expect(JSON.parse(store.get("pomodoro-done")!)).toEqual([]);
      p.restartPomodoro();
      vi.setSystemTime(noon + 20_000 + 10 * MIN);
      p.stopPomodoro();
      expect(JSON.parse(store.get("pomodoro-done")!)).toEqual([[noon + 20_000, noon + 20_000 + 10 * MIN]]);
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });
});

describe("switching the timer", () => {
  it("keeps the part of the focus session it leaves for a break, and starts a stopped one", async () => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
    vi.useFakeTimers();
    try {
      const noon = new Date(2026, 10, 10, 12).getTime();
      vi.setSystemTime(noon);
      vi.resetModules();
      const p = await import("./pomodoro");
      p.setPomodoroSettings({ on: true, focusMin: 25, breakMin: 5 });
      p.restartPomodoro();
      vi.setSystemTime(noon + 10 * MIN);
      p.setPomodoroPhase("break");
      expect(JSON.parse(store.get("pomodoro-done")!)).toEqual([[noon, noon + 10 * MIN]]);
      expect(pomodoroAt(JSON.parse(store.get("pomodoro-clock-2")!), settings, noon + 10 * MIN)).toMatchObject({ phase: "break", remainingMs: 5 * MIN });
      p.stopPomodoro();
      p.setPomodoroPhase("break");
      expect(pomodoroAt(JSON.parse(store.get("pomodoro-clock-2")!), settings, noon + 10 * MIN)).toMatchObject({ phase: "break", remainingMs: 5 * MIN });
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });
});

describe("holding the timer through meetings and dead zones", () => {
  const meeting: [number, number] = [T0 + 10 * MIN, T0 + 40 * MIN];

  it("pauses it where a meeting begins and carries on where it ends", () => {
    const during = heldThrough(startClock(T0), [meeting], T0 + 20 * MIN);
    const after = heldThrough(during, [meeting], T0 + 50 * MIN);

    expect(during).toMatchObject({ pausedAt: T0 + 10 * MIN, heldUntil: T0 + 40 * MIN });
    expect(pomodoroAt(after, settings, T0 + 50 * MIN)).toMatchObject({ phase: "focus", remainingMs: 5 * MIN, paused: false, heldUntil: null });
  });

  it("holds it through meetings one after another", () => {
    const next: [number, number] = [T0 + 40 * MIN, T0 + 60 * MIN];

    const held = heldThrough(startClock(T0), [meeting, next], T0 + 45 * MIN);

    expect(held).toMatchObject({ pausedAt: T0 + 10 * MIN, heldUntil: T0 + 60 * MIN });
  });

  it("holds a series started in a meeting from its start", () => {
    const held = heldThrough(startClock(T0 + 20 * MIN), [meeting], T0 + 30 * MIN);

    expect(held).toMatchObject({ pausedAt: T0 + 20 * MIN, heldUntil: T0 + 40 * MIN });
  });

  it("leaves a pause of your own as it is", () => {
    const paused = pauseClock(startClock(T0), T0 + 5 * MIN);

    expect(heldThrough(paused, [meeting], T0 + 50 * MIN)).toBe(paused);
  });

  it("leaves a series alone for a meeting over before it began", () => {
    const clock = startClock(T0 + 45 * MIN);

    expect(heldThrough(clock, [meeting], T0 + 50 * MIN)).toBe(clock);
  });
});

describe("starting the timer each day", () => {
  const stubStore = (store: Map<string, string>) =>
    vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
  const noon = new Date(2026, 10, 10, 12).getTime();
  const on = JSON.stringify({ on: true, focusMin: 25, breakMin: 5 });

  it("counts a series as from an earlier day by when it really began", () => {
    const midnight = new Date(2026, 10, 10).getTime();

    const verdicts = [startClock(midnight - MIN), startClock(midnight + MIN), { ...startClock(midnight - 90 * MIN), since: midnight + MIN }].map((c) => fromEarlierDay(c, midnight));

    expect(verdicts).toEqual([true, false, false]);
  });

  it("is stopped when turned on in Settings", async () => {
    stubStore(new Map());
    vi.useFakeTimers();
    try {
      vi.setSystemTime(noon);
      vi.resetModules();
      const p = await import("./pomodoro");

      p.setPomodoroSettings({ on: true });

      expect(localStorage.getItem("pomodoro-clock-2")).toBeNull();
      expect(localStorage.getItem("pomodoro-stopped")).toBe("1");
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });

  it("stops a series from yesterday when it loads, as of midnight, so nothing of it lands on today", async () => {
    const lateLastNight = new Date(2026, 10, 9, 23, 50).getTime();
    const store = new Map([
      ["pomodoro", on],
      ["pomodoro-clock-2", JSON.stringify(startClock(lateLastNight))],
      ["pomodoro-task", "manual:a"],
    ]);
    stubStore(store);
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date(2026, 10, 10, 9).getTime());
      vi.resetModules();
      const p = await import("./pomodoro");

      p.setPomodoroTask("manual:b");

      expect(store.get("pomodoro-clock-2")).toBeUndefined();
      expect(store.get("pomodoro-stopped")).toBe("1");
      expect(JSON.parse(store.get("pomodoro-done")!)).toEqual([]);
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });

  it("carries on with a series from earlier today when it loads", async () => {
    const clock = JSON.stringify(startClock(noon - 30 * MIN));
    const store = new Map([
      ["pomodoro", on],
      ["pomodoro-clock-2", clock],
    ]);
    stubStore(store);
    vi.useFakeTimers();
    try {
      vi.setSystemTime(noon);
      vi.resetModules();
      const p = await import("./pomodoro");

      p.setPomodoroTask("manual:a");

      expect(store.get("pomodoro-clock-2")).toBe(clock);
      expect(store.has("pomodoro-stopped")).toBe(false);
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });

  it("stays stopped when it loads on with no series", async () => {
    const store = new Map([["pomodoro", on]]);
    stubStore(store);
    vi.useFakeTimers();
    try {
      vi.setSystemTime(noon);
      vi.resetModules();
      const p = await import("./pomodoro");

      p.setPomodoroTask("manual:a");

      expect(store.has("pomodoro-clock-2")).toBe(false);
      expect(store.get("pomodoro-stopped")).toBe("1");
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });
});

describe("focus sessions sized for the task you're focusing on", () => {
  it("are what's left of a task of 45 minutes or less", () => {
    expect(taskFocusMs(15 * MIN, 0, 25 * MIN)).toBe(15 * MIN);
    expect(taskFocusMs(45 * MIN, 10 * MIN, 25 * MIN)).toBe(35 * MIN);
  });

  it("are the usual length for a longer task, or what's left when that's less", () => {
    expect(taskFocusMs(60 * MIN, 0, 25 * MIN)).toBe(25 * MIN);
    expect(taskFocusMs(60 * MIN, 50 * MIN, 25 * MIN)).toBe(10 * MIN);
  });

  it("start another round of a task whose estimate is used up", () => {
    expect(taskFocusMs(15 * MIN, 15 * MIN, 25 * MIN)).toBe(15 * MIN);
  });

  it("run an hour-long task as 25, 25 and 10 minutes of focus, with breaks between", () => {
    const clock = { ...startClock(T0), plan: { task: "a", estimateMs: 60 * MIN, spentMs: 0, fromBlock: 0 } };

    const blocks = [0, 25, 30, 55, 60].map((m) => pomodoroAt(clock, settings, T0 + m * MIN)).map((t) => [t.phase, t.lengthMs / MIN]);

    expect(blocks).toEqual([
      ["focus", 25],
      ["break", 5],
      ["focus", 25],
      ["break", 5],
      ["focus", 10],
    ]);
  });

  it("count the focus done on the task before the series", () => {
    const clock = { ...startClock(T0), plan: { task: "a", estimateMs: 30 * MIN, spentMs: 20 * MIN, fromBlock: 0 } };

    expect(pomodoroAt(clock, settings, T0).lengthMs).toBe(10 * MIN);
  });

  describe("in the running timer", () => {
    const store = new Map<string, string>();
    const noon = new Date(2026, 10, 10, 12).getTime();
    const clockAt = (now: number) => pomodoroAt(JSON.parse(store.get("pomodoro-clock-2")!), settings, now);
    const startedAtNoon = async () => {
      store.clear();
      vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
      vi.useFakeTimers();
      vi.setSystemTime(noon);
      vi.resetModules();
      const p = await import("./pomodoro");
      p.setPomodoroSettings({ on: true, focusMin: 25, breakMin: 5 });
      p.restartPomodoro();
      return p;
    };
    afterEach(() => {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    });

    it("don't count a meeting as focus on the task", async () => {
      const p = await startedAtNoon();
      p.setPomodoroTask("manual:a", 60);
      p.setPomodoroBusy([[noon + 10 * MIN, noon + 40 * MIN]]);
      vi.setSystemTime(noon + 50 * MIN);

      p.stopPomodoro();

      expect(JSON.parse(store.get("pomodoro-spent")!).ms).toEqual({ "manual:a": 20 * MIN });
    });

    it("don't carry yesterday's focus into today when the app stays open overnight", async () => {
      const p = await startedAtNoon();
      p.setPomodoroTask("manual:a", 60);
      vi.setSystemTime(noon + 40 * MIN);
      p.stopPomodoro();
      vi.setSystemTime(noon + 24 * 60 * MIN);

      const plan = p.pomodoroForPlan(Date.now());

      expect(plan.spent).toEqual({});
      expect(JSON.parse(store.get("pomodoro-spent")!).ms).toEqual({});
    });

    it("give the calendar the focus session running as where Today's first task starts", async () => {
      const p = await startedAtNoon();

      const plan = p.pomodoroForPlan(noon + 10 * MIN);

      expect(plan).toMatchObject({ start: noon, focusing: true, rest: null, series: { session: 0, focusMs: 25 * MIN, breakMs: 5 * MIN, longBreakMs: 15 * MIN } });
    });

    it("give the calendar now as where Today's first task starts while the timer is paused", async () => {
      const p = await startedAtNoon();
      vi.setSystemTime(noon + 10 * MIN);
      p.togglePomodoroPause();

      const plan = p.pomodoroForPlan(noon + 20 * MIN);

      expect(plan).toMatchObject({ start: null, focusing: true });
    });

    it("give the calendar the end of the break running as where the next session starts", async () => {
      const p = await startedAtNoon();

      const plan = p.pomodoroForPlan(noon + 27 * MIN);

      expect(plan).toMatchObject({ start: noon + 30 * MIN, focusing: false, rest: { from: noon + 25 * MIN, to: noon + 30 * MIN, long: false }, series: { session: 1 } });
    });

    it("give the calendar the long break, and a new series after it", async () => {
      const p = await startedAtNoon();

      const plan = p.pomodoroForPlan(noon + 120 * MIN);

      expect(plan).toMatchObject({ start: noon + 130 * MIN, rest: { from: noon + 115 * MIN, to: noon + 130 * MIN, long: true }, series: { session: 0 } });
    });

    it("start the focus session over at the task's time left when it becomes the one you're focusing on", async () => {
      const p = await startedAtNoon();
      vi.setSystemTime(noon + 10 * MIN);

      p.setPomodoroTask("manual:a", 30);

      expect(clockAt(noon + 10 * MIN)).toMatchObject({ phase: "focus", remainingMs: 30 * MIN });
    });

    it("take the focus already done on the task off its session when its estimate changes", async () => {
      const p = await startedAtNoon();
      p.setPomodoroTask("manual:a", 30);
      vi.setSystemTime(noon + 20 * MIN);

      p.setPomodoroTask("manual:a", 45);

      expect(clockAt(noon + 20 * MIN)).toMatchObject({ phase: "focus", remainingMs: 25 * MIN });
    });

    it("let a break carry on, and size the next session for the task", async () => {
      const p = await startedAtNoon();
      vi.setSystemTime(noon + 27 * MIN);

      p.setPomodoroTask("manual:a", 15);

      expect(clockAt(noon + 27 * MIN)).toMatchObject({ phase: "break", remainingMs: 3 * MIN });
      expect(clockAt(noon + 30 * MIN)).toMatchObject({ phase: "focus", lengthMs: 15 * MIN });
    });

    it("keep the focus done on a task when the timer stops, for the next time", async () => {
      const p = await startedAtNoon();
      p.setPomodoroTask("manual:a", 30);
      vi.setSystemTime(noon + 12 * MIN);

      p.stopPomodoro();

      expect(JSON.parse(store.get("pomodoro-spent")!).ms).toEqual({ "manual:a": 12 * MIN });
    });
  });
});
