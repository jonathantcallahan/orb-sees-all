import { describe, expect, it } from "vitest";
import { DRAG_THRESHOLD, ORB_HIT_RADIUS, onOrb, pomodoroStrip, SHADOW_ROOM, startsDrag, STRIP_DOTS } from "./orbMode";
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

describe("the pomodoro strip beside the floating orb", () => {
  it("is three dots wide", () => {
    expect(pomodoroStrip(285, 285).dots.width).toBe(STRIP_DOTS * FIELD_STEP);
    expect(STRIP_DOTS).toBe(3);
  });

  it("sits on a card a dot step bigger than its dots all round", () => {
    const strip = pomodoroStrip(285, 285);

    expect([strip.dots.left, strip.dots.top]).toEqual([FIELD_STEP, FIELD_STEP]);
    expect(strip.width).toBe(strip.dots.width + 2 * FIELD_STEP);
    expect(strip.height).toBe(strip.dots.height + 2 * FIELD_STEP);
  });

  it("is about as tall as a calm orb, in whole rows of dots, centered on it", () => {
    const strip = pomodoroStrip(285, 285);

    expect(strip.dots.height).toBe(144);
    expect(strip.dots.height % FIELD_STEP).toBe(0);
    // On whole pixels, so within half a pixel of the orb's center.
    expect(Math.abs(strip.top + strip.height / 2 - 285 / 2)).toBeLessThanOrEqual(0.5);
  });

  it("stands left of the orb, outside its reach, with room for its shadow", () => {
    const strip = pomodoroStrip(285, 285);

    expect(strip.left + strip.width).toBeLessThan(285 / 2 - 285 * ORB_HIT_RADIUS);
    expect(strip.left).toBeGreaterThanOrEqual(SHADOW_ROOM);
  });

  it("keeps room for its shadow in a window too narrow for it", () => {
    expect(pomodoroStrip(220, 285).left).toBe(SHADOW_ROOM);
  });
});
