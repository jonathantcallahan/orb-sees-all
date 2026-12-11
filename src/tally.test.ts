import { describe, expect, it } from "vitest";
import { doneTimesToday, focusedFinishes, tallyStrokes, tallyWidth } from "./tally";

describe("the tally of tasks done today", () => {
  const at = (d: number, h: number) => new Date(2026, 10, d, h).toISOString();

  it("takes each task finished today once, earliest first, and none from other days or not done", () => {
    const tasks = [
      { id: "b", done: true, doneAt: at(24, 23) },
      { id: "a", done: true, doneAt: at(24, 9) },
      { id: "a", done: true, doneAt: at(24, 9) },
      { id: "c", done: true, doneAt: at(23, 23) },
      { id: "d", done: false, doneAt: null },
      { id: "e", done: true, doneAt: null },
    ];
    expect(doneTimesToday(tasks, "2026-11-24")).toEqual([at(24, 9), at(24, 23)].map((d) => new Date(d).getTime()));
    expect(doneTimesToday(tasks, "2026-11-25")).toEqual([]);
  });

  it("draws a stroke a mark, the fifth struck across the four", () => {
    expect(tallyStrokes(0)).toEqual([]);
    const seven = tallyStrokes(7);
    expect(seven).toHaveLength(7);
    // The fifth runs from low left to high right, across the group.
    const [x0, y0, , , x1, y1] = seven[4].match(/-?[\d.]+/g)!.map(Number);
    expect(x0).toBeLessThan(1);
    expect(x1).toBeGreaterThan(15);
    expect(y0).toBeGreaterThan(y1 + 6);
    // The sixth starts the next group, further right.
    expect(Number(seven[5].match(/^M(-?[\d.]+)/)![1])).toBeGreaterThan(20);
  });

  it("scrawls each stroke the same way every time", () => {
    expect(tallyStrokes(9)).toEqual(tallyStrokes(9));
    expect(tallyStrokes(9).slice(0, 4)).toEqual(tallyStrokes(4));
    expect(new Set(tallyStrokes(4)).size).toBe(4);
  });

  it("is as wide as its marks", () => {
    expect(tallyWidth(0)).toBe(0);
    expect(tallyWidth(1)).toBe(5);
    expect(tallyWidth(4)).toBe(17);
    expect(tallyWidth(5)).toBe(19);
    expect(tallyWidth(6)).toBe(27);
    expect(tallyWidth(10)).toBe(41);
  });
});

describe("the tally of the times you lost focus", () => {
  it("draws a stroke a mark, the fifth still struck across the four", () => {
    const six = tallyStrokes(6, true);
    expect(six).toHaveLength(6);
    const xs = (d: string) => d.match(/[ML](-?[\d.]+) (-?[\d.]+)/g)!.map((p) => p.slice(1).split(" ").map(Number));
    const strike = xs(six[4]);
    expect(strike[0][0]).toBeLessThan(1);
    expect(strike[strike.length - 1][0]).toBeGreaterThan(15);
    expect(strike[0][1]).toBeGreaterThan(strike[strike.length - 1][1] + 6);
    expect(xs(six[5])[0][0]).toBeGreaterThan(20);
  });

  it("scrawls rougher strokes than the tasks' tally, the same way every time", () => {
    const rough = tallyStrokes(4, true);

    expect(rough).toEqual(tallyStrokes(4, true));
    expect(rough.every((d) => (d.match(/L/g) ?? []).length >= 3)).toBe(true);
    expect(rough).not.toEqual(tallyStrokes(4));
  });
});

describe("which tasks done shimmer", () => {
  const MIN = 60_000;
  const sessions: [number, number][] = [
    [0, 25 * MIN],
    [30 * MIN, 55 * MIN],
  ];

  it("shimmers a task finished in a focus session", () => {
    expect(focusedFinishes([10 * MIN], sessions, [])).toEqual([true]);
  });

  it("doesn't shimmer a task finished outside a focus session", () => {
    expect(focusedFinishes([27 * MIN, 60 * MIN], sessions, [])).toEqual([false, false]);
  });

  it("doesn't shimmer a task finished after you lost focus in that session", () => {
    expect(focusedFinishes([20 * MIN], sessions, [15 * MIN])).toEqual([false]);
  });

  it("still shimmers a task finished before you lost focus, or in another session", () => {
    expect(focusedFinishes([10 * MIN, 40 * MIN], sessions, [15 * MIN])).toEqual([true, true]);
  });
});
