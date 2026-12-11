import { describe, expect, it } from "vitest";
import { isStuck } from "./useStuck";

describe("a sticky title", () => {
  it("is stuck when the edge it scrolls under cuts its top", () => {
    expect(isStuck({ top: 98, bottom: 140 }, 100)).toBe(true);
  });

  it("isn't stuck where it sits in its list", () => {
    expect(isStuck({ top: 100, bottom: 142 }, 100)).toBe(false);
  });

  it("isn't stuck when it's only part in view at the bottom", () => {
    expect(isStuck({ top: 280, bottom: 322 }, 100)).toBe(false);
  });

  it("isn't stuck once it's scrolled out of view", () => {
    expect(isStuck({ top: 40, bottom: 90 }, 100)).toBe(false);
  });
});
