import { describe, expect, it } from "vitest";
import { ENCOURAGEMENT_EVERY_MS, ENCOURAGEMENTS, encouragementAt } from "./encouragement";

describe("focus mode's encouragement", () => {
  const start = 40 * ENCOURAGEMENT_EVERY_MS;

  it("holds for five minutes", () => {
    expect(encouragementAt(start + ENCOURAGEMENT_EVERY_MS - 1)).toBe(encouragementAt(start));
  });

  it("moves to the next line after five minutes", () => {
    expect(encouragementAt(start + ENCOURAGEMENT_EVERY_MS)).not.toBe(encouragementAt(start));
  });

  it("goes through every line before one comes round again", () => {
    const seen = new Set(Array.from({ length: ENCOURAGEMENTS.length }, (_, i) => encouragementAt(start + i * ENCOURAGEMENT_EVERY_MS)));

    expect(seen.size).toBe(ENCOURAGEMENTS.length);
  });
});
