import { describe, expect, it } from "vitest";
import { BURST_SECONDS, BURST_SPEED, weatherBurst } from "./components/earthOrb";
import { NO_RIPPLE } from "./components/orbEffects";

describe("Gaia's weather burst when a task is finished", () => {
  it("runs the weather 20 times as fast at its height, within three seconds", () => {
    const speeds = [1.0, 1.4, 1.85].map(weatherBurst);

    expect(BURST_SPEED).toBe(20);
    expect(BURST_SECONDS).toBe(3);
    expect(speeds).toEqual([20, 20, 20]);
  });

  it("gathers speed and settles back gradually, never jumping", () => {
    const step = 0.001;
    let biggest = 0;
    for (let t = -0.5; t < 3.5; t += step) biggest = Math.max(biggest, Math.abs(weatherBurst(t + step) - weatherBurst(t)));

    expect(biggest).toBeLessThan(0.05);
  });

  it("starts and ends gently, barely faster just inside each end", () => {
    const edges = [weatherBurst(0.05), weatherBurst(BURST_SECONDS - 0.05)];

    for (const speed of edges) expect(speed).toBeLessThan(1.1);
  });

  it("is only part way up halfway through gathering speed and settling back", () => {
    const ramps = [weatherBurst(0.4), weatherBurst(2.45)];

    for (const speed of ramps) {
      expect(speed).toBeGreaterThan(5);
      expect(speed).toBeLessThan(15);
    }
  });

  it("leaves the weather at its own pace otherwise", () => {
    const speeds = [-1, 0, BURST_SECONDS, 10, NO_RIPPLE].map(weatherBurst);

    expect(speeds).toEqual([1, 1, 1, 1, 1]);
  });

  it("moves the weather about 42 seconds' worth in its three seconds", () => {
    let moved = 0;
    for (let t = 0; t < BURST_SECONDS; t += 0.001) moved += weatherBurst(t) * 0.001;

    expect(moved).toBeCloseTo(41.95, 0);
  });
});
