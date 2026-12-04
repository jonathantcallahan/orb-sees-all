import { describe, expect, it } from "vitest";
import { earthDirection, subsolarPoint } from "./sun";

describe("the subsolar point", () => {
  it("is over the Tropic of Cancer at the June solstice, near Greenwich at noon UTC", () => {
    const { lat, lon } = subsolarPoint(new Date(Date.UTC(2026, 5, 21, 12)));

    expect(lat).toBeCloseTo(23.44, 1);
    expect(Math.abs(lon)).toBeLessThan(1);
  });

  it("is over the Tropic of Capricorn at the December solstice", () => {
    expect(subsolarPoint(new Date(Date.UTC(2026, 11, 21, 12))).lat).toBeCloseTo(-23.44, 1);
  });

  it("crosses the equator at the March equinox", () => {
    expect(Math.abs(subsolarPoint(new Date(Date.UTC(2026, 2, 20, 14, 46))).lat)).toBeLessThan(0.05);
  });

  it("moves west a quarter turn in six hours", () => {
    const { lon } = subsolarPoint(new Date(Date.UTC(2026, 5, 21, 18)));

    expect(lon).toBeGreaterThan(-91);
    expect(lon).toBeLessThan(-89);
  });
});

const expectDirection = (got: number[], want: number[]) => got.forEach((v, i) => expect(v).toBeCloseTo(want[i], 6));

describe("a place on the model", () => {
  it("puts the north pole on its +y", () => {
    expectDirection(earthDirection(90, 0), [0, 1, 0]);
  });

  it("puts longitude 0 on the equator at its -z", () => {
    expectDirection(earthDirection(0, 0), [0, 0, -1]);
  });

  it("puts 90 degrees east at its -x", () => {
    expectDirection(earthDirection(0, 90), [-1, 0, 0]);
  });
});
