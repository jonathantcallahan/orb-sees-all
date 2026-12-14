import { describe, expect, it } from "vitest";
import { CARD_WIDTH, cardRoom, DRAG_THRESHOLD, floatingRoom, focusCard, ORB_HIT_RADIUS, onOrb, ROUND_RADIUS, SHADOW_ROOM, startsDrag, TUCK } from "./orbMode";
import { pauseClock, startClock, type PomodoroSeries } from "./pomodoro";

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

describe("Current focus beside the floating orb", () => {
  /** A round orb's left edge in its 285px box. */
  const orbEdge = 285 / 2 - 285 * ROUND_RADIUS;

  it("is a card of its own width", () => {
    expect(focusCard(285, 285).width).toBe(CARD_WIDTH);
  });

  it("tucks its right edge under a round orb's left edge", () => {
    const card = focusCard(285, 285);

    // On whole pixels, so within half a pixel.
    expect(Math.abs(card.left + card.width - (orbEdge + TUCK))).toBeLessThanOrEqual(0.5);
  });

  it("has the window make room on the left for the card and its shadow", () => {
    const room = cardRoom(285, 285);

    expect(room + focusCard(285, 285).left).toBe(SHADOW_ROOM);
  });

  it("needs no room beside an orb in a box wide enough for it", () => {
    expect(cardRoom(700, 285)).toBe(0);
  });
});

describe("the room the floating orb's window makes for Current focus", () => {
  const settings = { on: true, focusMin: 25, breakMin: 5 };
  const now = new Date(2026, 11, 8, 15, 0).getTime();
  const running: PomodoroSeries = { clock: startClock(now - 10 * 60_000), settings };
  // An orb in a box too narrow for Current focus beside it, so the window makes room.
  const narrow = { width: 200, height: 285 };

  it("is the card's while a pomodoro runs", () => {
    expect(floatingRoom(narrow.width, narrow.height, running, now)).toBe(cardRoom(narrow.width, narrow.height));
    expect(cardRoom(narrow.width, narrow.height)).toBeGreaterThan(0);
  });

  it("is the card's while a pomodoro is paused", () => {
    const paused = { ...running, clock: pauseClock(running.clock, now) };

    expect(floatingRoom(narrow.width, narrow.height, paused, now)).toBe(cardRoom(narrow.width, narrow.height));
  });

  it("is none without a pomodoro", () => {
    expect(floatingRoom(narrow.width, narrow.height, null, now)).toBe(0);
  });

  it("is none once the pomodoro is from an earlier day", () => {
    const tomorrow = new Date(2026, 11, 9, 9, 0).getTime();

    expect(floatingRoom(narrow.width, narrow.height, running, tomorrow)).toBe(0);
  });
});
