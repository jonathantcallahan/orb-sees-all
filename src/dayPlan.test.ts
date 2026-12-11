import { describe, expect, it } from "vitest";
import { busyTimes, layoutTasks, planAnchor, type PlanTask } from "./dayPlan";

const at = (h: number, m = 0) => new Date(2026, 11, 11, h, m).getTime();
const iso = (h: number, m = 0) => new Date(at(h, m)).toISOString();
const midnight = at(24);
const task = (id: string, minutes: number): PlanTask => ({ id, title: id, minutes });
/** Each slot as "id 9:00-9:30". */
const times = (slots: { id: string; start: number; end: number }[]) =>
  slots.map((s) => {
    const hm = (ms: number) => `${new Date(ms).getHours()}:${String(new Date(ms).getMinutes()).padStart(2, "0")}`;
    return `${s.id} ${hm(s.start)}-${hm(s.end)}`;
  });

describe("today's tasks on the calendar", () => {
  it("lays them out one after another, in Today's order", () => {
    const slots = layoutTasks([task("a", 30), task("b", 15)], [], at(9), midnight);

    expect(times(slots)).toEqual(["a 9:00-9:30", "b 9:30-9:45"]);
  });

  it("moves a task after a meeting it would otherwise be cut short by", () => {
    const slots = layoutTasks([task("a", 45)], busyTimes([{ start: iso(9, 30), end: iso(10) }]), at(9), midnight);

    expect(times(slots)).toEqual(["a 10:00-10:45"]);
  });

  it("splits a task around a meeting when both pieces are at least half an hour", () => {
    const slots = layoutTasks([task("a", 90)], busyTimes([{ start: iso(9, 45), end: iso(10) }]), at(9), midnight);

    expect(times(slots)).toEqual(["a 9:00-9:45", "a 10:00-10:45"]);
    expect(slots.map((s) => `${s.part}/${s.parts}`)).toEqual(["1/2", "2/2"]);
  });

  it("leaves half an hour of a task for after a meeting rather than a shorter piece", () => {
    const slots = layoutTasks([task("a", 60)], busyTimes([{ start: iso(9, 45), end: iso(10) }]), at(9), midnight);

    expect(times(slots)).toEqual(["a 9:00-9:30", "a 10:00-10:30"]);
  });

  it("doesn't split a task that can't make two half-hour pieces", () => {
    const slots = layoutTasks([task("a", 45)], busyTimes([{ start: iso(9, 40), end: iso(10) }]), at(9), midnight);

    expect(times(slots)).toEqual(["a 10:00-10:45"]);
  });

  it("starts the next task where the one before ended, after its meeting", () => {
    const slots = layoutTasks([task("a", 45), task("b", 5)], busyTimes([{ start: iso(9, 30), end: iso(10) }]), at(9), midnight);

    expect(times(slots)).toEqual(["a 10:00-10:45", "b 10:45-10:50"]);
  });

  it("leaves out a task that doesn't fit before midnight, and the ones after it", () => {
    const slots = layoutTasks([task("a", 60), task("b", 120), task("c", 5)], [], at(22), midnight);

    expect(times(slots)).toEqual(["a 22:00-23:00"]);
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

describe("where today's tasks are laid out from", () => {
  const tasks = [task("a", 30), task("b", 60)];
  const layout = (from: number) => layoutTasks(tasks, [], from, midnight);

  it("stays put while the same task is first", () => {
    const anchor = planAnchor({ day: "2026-12-11", first: "a", anchor: at(9) }, "a", "2026-12-11", at(9, 20), layout);

    expect(anchor).toBe(at(9));
  });

  it("starts again from now when another task comes first", () => {
    const anchor = planAnchor({ day: "2026-12-11", first: "b", anchor: at(9) }, "a", "2026-12-11", at(9, 22), layout);

    expect(anchor).toBe(at(9, 20));
  });

  it("carries on from the end of a task's time when it ran out before the task was done", () => {
    const anchor = planAnchor({ day: "2026-12-11", first: "a", anchor: at(9) }, "a", "2026-12-11", at(9, 31), layout);

    expect(anchor).toBe(at(9, 30));
  });

  it("starts from now when the task's time ran out long ago", () => {
    const anchor = planAnchor({ day: "2026-12-11", first: "a", anchor: at(9) }, "a", "2026-12-11", at(13, 7), layout);

    expect(anchor).toBe(at(13, 5));
  });

  it("moves the next task up to now when the first is finished early", () => {
    const rest = [task("b", 60)];

    const anchor = planAnchor({ day: "2026-12-11", first: "a", anchor: at(9) }, "b", "2026-12-11", at(9, 12), (from) => layoutTasks(rest, [], from, midnight));

    expect(times(layoutTasks(rest, [], anchor, midnight))).toEqual(["b 9:10-10:10"]);
  });

  it("moves the tasks after one finished early up into its time", () => {
    const left = [task("a", 30), task("c", 15)];

    const anchor = planAnchor({ day: "2026-12-11", first: "a", anchor: at(9) }, "a", "2026-12-11", at(9, 5), (from) => layoutTasks(left, [], from, midnight));

    expect(times(layoutTasks(left, [], anchor, midnight))).toEqual(["a 9:00-9:30", "c 9:30-9:45"]);
  });

  it("starts from now on a new day", () => {
    const anchor = planAnchor({ day: "2026-12-10", first: "a", anchor: at(9) }, "a", "2026-12-11", at(8, 3), layout);

    expect(anchor).toBe(at(8));
  });
});
