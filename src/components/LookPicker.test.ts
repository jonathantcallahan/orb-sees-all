import { describe, expect, it } from "vitest";
import { nearestPlace } from "./LookPicker";

describe("nearestPlace", () => {
  it("stays put when the strip already holds the look", () => {
    expect(nearestPlace(14, 3, 11)).toBe(14);
  });

  it("slides forward when the look is a little ahead", () => {
    expect(nearestPlace(14, 5, 11)).toBe(16);
  });

  it("slides back, past the start, when the look is a little behind", () => {
    expect(nearestPlace(0, 10, 11)).toBe(-1);
  });

  it("goes the shorter way round the loop", () => {
    expect(nearestPlace(3, 9, 11)).toBe(-2);
  });
});
