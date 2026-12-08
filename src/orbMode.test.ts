import { describe, expect, it } from "vitest";
import { DRAG_THRESHOLD, ORB_HIT_RADIUS, onOrb, startsDrag } from "./orbMode";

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
