import { describe, expect, it } from "vitest";
import { DRAG_THRESHOLD, floatingRoom, ORB_HIT_RADIUS, onOrb, pomodoroStrip, SHADOW_ROOM, startsDrag, STRIP_DOTS, stripRoom, TIMER_MOULDING } from "./orbMode";
import { pauseClock, startClock, type PomodoroSeries } from "./pomodoro";
import { FIELD_STEP } from "./components/PomodoroField";

/** The orb's box in the Today column: 285px tall, as wide as the column allows. */
const box = { left: 20, top: 51, width: 245, height: 285 };
const center = { x: 20 + 245 / 2, y: 51 + 285 / 2 };

describe("clicking the orb", () => {
  it("lands on the orb at its center", () => {
    expect(onOrb(center.x, center.y, box)).toBe(true);
  });

  it("lands on the orb at the edge of its reach", () => {
    expect(onOrb(center.x + 285 * ORB_HIT_RADIUS, center.y, box)).toBe(true);
  });

  it("misses the orb in the empty corner of its box", () => {
    expect(onOrb(box.left + 10, box.top + 10, box)).toBe(false);
  });

  it("misses the orb just past its reach, measured by the box's height however wide it is", () => {
    expect(onOrb(center.x, center.y + 285 * ORB_HIT_RADIUS + 1, box)).toBe(false);
  });
});

describe("pressing the floating orb", () => {
  it("stays a click while the pointer barely moves", () => {
    expect(startsDrag({ x: 100, y: 100 }, { x: 100 + DRAG_THRESHOLD, y: 100 })).toBe(false);
  });

  it("drags once the pointer moves past the threshold", () => {
    expect(startsDrag({ x: 100, y: 100 }, { x: 103, y: 104 })).toBe(true);
  });
});

describe("the pomodoro beside the floating orb", () => {
  /** Where the orb's reach ends on its left, in its 285px box. */
  const reach = 285 / 2 - 285 * ORB_HIT_RADIUS;

  it("is three dots wide", () => {
    expect(pomodoroStrip(285, 285).dots.width).toBe(STRIP_DOTS * FIELD_STEP);
    expect(STRIP_DOTS).toBe(3);
  });

  it("sits on a canvas a dot step bigger than its dots all round, in the gilt moulding", () => {
    const strip = pomodoroStrip(285, 285);

    expect([strip.dots.left, strip.dots.top]).toEqual([FIELD_STEP, FIELD_STEP]);
    expect(strip.canvas).toEqual({ width: strip.dots.width + 2 * FIELD_STEP, height: strip.dots.height + 2 * FIELD_STEP });
    expect(strip.moulding).toBe(TIMER_MOULDING);
    expect([strip.width, strip.height]).toEqual([strip.canvas.width + 2 * TIMER_MOULDING, strip.canvas.height + 2 * TIMER_MOULDING]);
  });

  it("is about as tall as a calm orb, in whole rows of dots, centered on it", () => {
    const strip = pomodoroStrip(285, 285);

    expect(strip.dots.height).toBe(144);
    expect(strip.dots.height % FIELD_STEP).toBe(0);
    // On whole pixels, so within half a pixel of the orb's center.
    expect(Math.abs(strip.top + strip.height / 2 - 285 / 2)).toBeLessThanOrEqual(0.5);
  });

  it("stands left of the orb, outside its reach, past the left of the orb's box", () => {
    const strip = pomodoroStrip(285, 285);

    expect(strip.left + strip.width).toBeLessThan(reach);
    expect(strip.left).toBeLessThan(0);
  });

  it("has the window make room on the left for its frame and shadow", () => {
    const room = stripRoom(285, 285);

    expect(room + pomodoroStrip(285, 285).left).toBe(SHADOW_ROOM);
  });

  it("needs no room beside an orb whose box has room for it", () => {
    expect(stripRoom(600, 285)).toBe(0);
  });
});

describe("the room the floating orb's window makes for the pomodoro", () => {
  const settings = { on: true, focusMin: 25, breakMin: 5 };
  const now = new Date(2026, 11, 8, 15, 0).getTime();
  const running: PomodoroSeries = { clock: startClock(now - 10 * 60_000), settings };

  it("is the pomodoro's while one runs", () => {
    expect(floatingRoom(285, 285, running, now)).toBe(stripRoom(285, 285));
  });

  it("is the pomodoro's while one is paused", () => {
    const paused = { ...running, clock: pauseClock(running.clock, now) };

    expect(floatingRoom(285, 285, paused, now)).toBe(stripRoom(285, 285));
  });

  it("is none without a pomodoro", () => {
    expect(floatingRoom(285, 285, null, now)).toBe(0);
  });

  it("is none once the pomodoro is from an earlier day", () => {
    const tomorrow = new Date(2026, 11, 9, 9, 0).getTime();

    expect(floatingRoom(285, 285, running, tomorrow)).toBe(0);
  });
});
