import { describe, expect, it } from "vitest";
import { busyMinutes, dayExcess, restMinutes } from "./capacity";
import { busyTimes } from "./dayPlan";
import { nextLocalDate } from "./scheduler";

const at = (h: number, m = 0) => new Date(2026, 11, 11, h, m).getTime();
const timer = { focusMin: 25, breakMin: 5 };

describe("the rest between a day's focus sessions", () => {
  it("is a break after every session but the last", () => {
    const rest = restMinutes([30, 15, 45], timer);

    expect(rest).toBe(10);
  });

  it("counts a task over 45 minutes in the timer's sessions, with every fourth break long", () => {
    // 25, 25, 25, 25 and 20: four breaks, the fourth one 15 minutes.
    const rest = restMinutes([120], timer);

    expect(rest).toBe(30);
  });

  it("lets a meeting take the place of a short break", () => {
    const rest = restMinutes([30, 30, 30], timer, 1);

    expect(rest).toBe(5);
  });

  it("is none when the meetings take every short break's place", () => {
    const rest = restMinutes([30, 30, 30], timer, 5);

    expect(rest).toBe(0);
  });

  it("takes the timer's break length for a long break longer than 15 minutes", () => {
    const rest = restMinutes([25, 25, 25, 25, 25], { focusMin: 25, breakMin: 20 });

    expect(rest).toBe(80);
  });

  it("leaves out tasks without an estimate", () => {
    const rest = restMinutes([30, 0, 30], timer);

    expect(rest).toBe(5);
  });
});

describe("a day's excess", () => {
  it("counts a day's meetings once where they overlap", () => {
    const busy = busyTimes([
      { start: new Date(at(10)).toISOString(), end: new Date(at(11)).toISOString() },
      { start: new Date(at(10, 30)).toISOString(), end: new Date(at(11, 30)).toISOString() },
    ]);

    expect(busyMinutes(busy)).toBe(90);
  });

  it("is none when the tasks, their rests and the meetings fit in 8 hours", () => {
    // Eight 45-minute sessions (6h), a long break and five short ones (40m), and a 1h meeting.
    const excess = dayExcess(Array(8).fill(45), [[at(13), at(14)]], timer);

    expect(excess).toBe(0);
  });

  it("is how far the day runs past 8 hours", () => {
    // Nine 45-minute sessions (6h 45m), two long breaks and five short ones (55m), and a 1h meeting.
    const excess = dayExcess(Array(9).fill(45), [[at(13), at(14)]], timer);

    expect(excess).toBe(40);
  });

  it("is never more than the tasks themselves", () => {
    const excess = dayExcess([30], [[at(8), at(17)]], timer);

    expect(excess).toBe(30);
  });

  it("is none without tasks", () => {
    const excess = dayExcess([], [[at(8), at(17)]], timer);

    expect(excess).toBe(0);
  });
});

describe("tomorrow's date", () => {
  it("rolls over the end of a month and a year", () => {
    expect(nextLocalDate(new Date(2026, 11, 31, 23, 30))).toBe("2027-01-01");
  });

  it("is the next day across a daylight saving change", () => {
    expect(nextLocalDate(new Date(2026, 2, 8, 0, 30))).toBe("2026-03-09");
  });
});
