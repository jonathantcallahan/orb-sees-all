import { describe, expect, it } from "vitest";
import { matchesWords, searchWords } from "./search";

describe("a search", () => {
  it("finds words that start with what's typed, in any case", () => {
    expect(matchesWords("Better UI for refunds", "ui REFUND")).toBe(true);
  });

  it("doesn't find what's typed inside a word", () => {
    expect(matchesWords("Faster builds and a new guide", "ui")).toBe(false);
  });

  it("finds a word after punctuation or a quote mark", () => {
    expect(matchesWords("“Please add a UI-heavy mode” https://survey.example.com/r/1", "please heavy example.com")).toBe(true);
  });

  it("needs every word", () => {
    expect(matchesWords("Better UI for refunds", "ui pricing")).toBe(false);
  });

  it("finds everything when nothing is typed", () => {
    expect(matchesWords("anything", "   ")).toBe(true);
    expect(searchWords("  ")).toEqual([]);
  });
});
