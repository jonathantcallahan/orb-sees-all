import { describe, expect, it } from "vitest";
import { GAP, ORBS, faceTurn, hourFill, hourRod, localSeconds, orbGroups, orbPosition, orbitRadius } from "./crystalClock";

/** How many separate points the orbs are at (positions closer than 1e-6 count as one). */
function distinctOrbs(seconds: number): number {
  const points: [number, number, number][] = [];
  for (let i = 0; i < ORBS; i++) {
    const p = orbPosition(seconds, i);
    if (!points.some((q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) < 1e-6)) points.push(p);
  }
  return points.length;
}

describe("crystal clock", () => {
  it("counts local seconds since midnight with the milliseconds", () => {
    expect(localSeconds(new Date(2026, 0, 1, 13, 5, 7, 500))).toBe(13 * 3600 + 5 * 60 + 7.5);
  });

  it("picks the hour's rod on a twelve-hour face", () => {
    expect([0, 3600 * 3 + 59, 13 * 3600 + 5, 23 * 3600 + 3599].map(hourRod)).toEqual([0, 3, 1, 11]);
  });

  it("turns the face flat at :00 and :30 and edge-on at :15 and :45", () => {
    expect([0, 15, 30, 45, 60].map((s) => faceTurn(7 * 3600 + s) / Math.PI)).toEqual([0, 0.5, 1, 1.5, 0]);
  });

  it("fills the hour rod at the top of the hour and drains it by the next", () => {
    expect(hourFill(0)).toBe(0);
    expect(hourFill(1800)).toBeCloseTo(0.5);
    expect(hourFill(3599.99)).toBeCloseTo(0, 4);
  });

  it("grows the orbs' sphere through the hour without a jump at the hour", () => {
    expect(orbitRadius(3600)).toBeCloseTo(orbitRadius(3600 - 1e-6), 6);
    expect(orbitRadius(3600 + 30)).toBeCloseTo(GAP * 0.5, 2);
    expect(orbitRadius(3600 * 1.5)).toBeGreaterThan(orbitRadius(3600 + 30));
  });

  it("gathers every orb where the hour hand points at the top of each minute", () => {
    const [x, y, z] = orbPosition(3 * 3600 + 20 * 60, 4);
    const r = orbitRadius(3 * 3600 + 20 * 60);
    // At 3:20 the hand is a third of the way from three to four o'clock.
    const a = ((3 + 20 / 60) / 12) * Math.PI * 2;

    expect(distinctOrbs(3 * 3600 + 20 * 60)).toBe(1);
    expect([x, y, z].map((v) => +v.toFixed(9))).toEqual([Math.sin(a) * r, Math.cos(a) * r, 0].map((v) => +v.toFixed(9)));
  });

  it("splits the orbs into as many groups as orbGroups says, every second of the minute", () => {
    const base = 9 * 3600 + 41 * 60;
    const seconds = Array.from({ length: 60 }, (_, s) => s);

    expect(seconds.map((s) => distinctOrbs(base + s))).toEqual(seconds.map(orbGroups));
  });

  it("names the groups the PS2 clock shows", () => {
    expect([0, 30, 20, 40, 15, 45, 12, 24, 10, 50, 7].map(orbGroups)).toEqual([1, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7]);
  });
});
