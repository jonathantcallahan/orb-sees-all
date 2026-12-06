import { describe, expect, it } from "vitest";
import { DRIFT_TILT, DRIFT_X, DRIFT_Y, driftAt, driftPath } from "./drift";

describe("drifting letters", () => {
  it("gives a letter the same path every time", () => {
    expect(driftPath("Rain", 2)).toEqual(driftPath("Rain", 2));
  });

  it("gives each letter a path of its own", () => {
    expect(driftAt(driftPath("Rain", 0), 3)).not.toEqual(driftAt(driftPath("Rain", 1), 3));
  });

  it("keeps a letter near its place", () => {
    const path = driftPath("Coffee shop", 4);
    for (let t = 0; t < 120; t += 0.37) {
      const [x, y, tilt] = driftAt(path, t);
      expect(Math.abs(x)).toBeLessThanOrEqual(DRIFT_X);
      expect(Math.abs(y)).toBeLessThanOrEqual(DRIFT_Y);
      expect(Math.abs(tilt)).toBeLessThanOrEqual(DRIFT_TILT);
    }
  });

  it("moves slowly, each wave going round in 4 to 10 seconds", () => {
    for (const speed of driftPath("Ocean", 3).speeds) {
      expect(speed).toBeGreaterThanOrEqual((2 * Math.PI) / 10);
      expect(speed).toBeLessThanOrEqual((2 * Math.PI) / 4);
    }
  });
});
