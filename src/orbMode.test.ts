import { describe, expect, it } from "vitest";
import { DRAG_THRESHOLD, floatingRoom, ORB_HIT_RADIUS, onOrb, onStrip, pomodoroStrip, ROUND_RADIUS, SHADOW_ROOM, startsDrag, STRIP_DOTS, stripRoom, TIMER_MOULDING, TUCK } from "./orbMode";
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
  /** A round orb's left edge in its 285px box. */
  const orbEdge = 285 / 2 - 285 * ROUND_RADIUS;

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

  it("tucks its frame's right edge under a round orb's left edge", () => {
    const strip = pomodoroStrip(285, 285);

    // On whole pixels, so within half a pixel.
    expect(Math.abs(strip.left + strip.width - (orbEdge + TUCK))).toBeLessThanOrEqual(0.5);
  });

  it("hides its right side's moulding under a round orb", () => {
    const strip = pomodoroStrip(285, 285);

    expect(strip.left + strip.width - TIMER_MOULDING).toBeGreaterThan(orbEdge);
  });

  it("keeps its dots clear of a round orb", () => {
    const strip = pomodoroStrip(285, 285);

    expect(strip.left + strip.moulding + strip.dots.left + strip.dots.width).toBeLessThan(orbEdge);
  });

  it("fits beside the orb in its box, with room for its shadow", () => {
    expect(pomodoroStrip(285, 285).left).toBeGreaterThanOrEqual(SHADOW_ROOM);
    expect(stripRoom(285, 285)).toBe(0);
  });

  it("has the window make room on the left for its frame and shadow beside an orb in a narrow box", () => {
    const room = stripRoom(200, 285);

    expect(room + pomodoroStrip(200, 285).left).toBe(SHADOW_ROOM);
  });
});

describe("clicking the pomodoro beside the floating orb", () => {
  // The orb's box right of 30px of room the window makes for the pomodoro.
  const box = { left: 30, top: 0, width: 200, height: 285 };
  const strip = pomodoroStrip(200, 285);
  const left = box.left + strip.left;

  it("lands on it anywhere on its frame", () => {
    expect(onStrip(left + 1, strip.top + 1, box)).toBe(true);
    expect(onStrip(left + strip.width - 1, strip.top + strip.height - 1, box)).toBe(true);
  });

  it("misses it just past its left edge", () => {
    expect(onStrip(left - 1, strip.top + strip.height / 2, box)).toBe(false);
  });

  it("misses it just above it", () => {
    expect(onStrip(left + strip.width / 2, strip.top - 1, box)).toBe(false);
  });
});

describe("the room the floating orb's window makes for the pomodoro", () => {
  const settings = { on: true, focusMin: 25, breakMin: 5 };
  const now = new Date(2026, 11, 8, 15, 0).getTime();
  const running: PomodoroSeries = { clock: startClock(now - 10 * 60_000), settings };
  // An orb in a box too narrow for the pomodoro beside it, so the window makes room.
  const narrow = { width: 200, height: 285 };

  it("is the pomodoro's while one runs", () => {
    expect(floatingRoom(narrow.width, narrow.height, running, now)).toBe(stripRoom(narrow.width, narrow.height));
    expect(stripRoom(narrow.width, narrow.height)).toBeGreaterThan(0);
  });

  it("is the pomodoro's while one is paused", () => {
    const paused = { ...running, clock: pauseClock(running.clock, now) };

    expect(floatingRoom(narrow.width, narrow.height, paused, now)).toBe(stripRoom(narrow.width, narrow.height));
  });

  it("is none without a pomodoro", () => {
    expect(floatingRoom(narrow.width, narrow.height, null, now)).toBe(0);
  });

  it("is none once the pomodoro is from an earlier day", () => {
    const tomorrow = new Date(2026, 11, 9, 9, 0).getTime();

    expect(floatingRoom(narrow.width, narrow.height, running, tomorrow)).toBe(0);
  });
});
