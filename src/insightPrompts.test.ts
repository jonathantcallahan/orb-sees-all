import { describe, expect, it } from "vitest";
import { insightPlacePrompt, insightsFromLinkPrompt } from "./prompts";
import { InsightPlace } from "./schema";

describe("suggesting an insight's topic, area and opportunities", () => {
  it("gives its words as data, with its source and the user's lists", () => {
    const prompt = insightPlacePrompt({ text: "“Refunds take weeks”", source: "Reddit", topics: ["Refunds"], areas: ["Checkout"], opportunities: [{ id: "b:1", title: "Easier Refunds", summary: "" }] });

    expect(prompt).toContain("<<<INSIGHT\n“Refunds take weeks”\nINSIGHT>>>\nSource: Reddit");
    expect(prompt).toContain('"Refunds"');
    expect(prompt).toContain('"Checkout"');
    expect(prompt).toContain("b:1: Easier Refunds");
  });

  it("asks for a new opportunity only when none fits a request or bug report", () => {
    const prompt = insightPlacePrompt({ text: "“Let me export all invoices”", source: "", topics: [], areas: [], opportunities: [] });

    expect(prompt).toContain("If none of them fits and the insight clearly asks for something (a feature, a change) or reports a bug");
    expect(prompt).toContain('"new_opportunity": {"title": string, "summary": string, "problem": string, "kind": "request"|"bug"}|null');
  });
});

describe("reading what's proposed", () => {
  it("keeps a new opportunity, and drops one that's malformed", () => {
    const base = { topic: null, area: null, opportunities: [] };

    expect(InsightPlace.parse({ ...base, new_opportunity: { title: "Bulk export", summary: "s", problem: "p", kind: "bug" } }).new_opportunity).toEqual({ title: "Bulk export", summary: "s", problem: "p", kind: "bug" });
    expect(InsightPlace.parse({ ...base, new_opportunity: { summary: "no title" } }).new_opportunity).toBeNull();
    expect(InsightPlace.parse(base).new_opportunity).toBeUndefined();
  });
});

describe("finding insights at a link", () => {
  const lists = { topics: ["Refunds"], areas: ["Checkout"], opportunities: [{ id: "b:1", title: "Easier Refunds", summary: "Refund in one click." }] };

  it("gives a page Mochi fetched as data, between markers", () => {
    const prompt = insightsFromLinkPrompt({ url: "https://example.com/t/1", page: "Refunds take weeks", ...lists });

    expect(prompt).toContain("<<<PAGE\nRefunds take weeks\nPAGE>>>");
    expect(prompt).toContain("b:1: Easier Refunds (Refund in one click.)");
    expect(prompt).toContain("Insights asking for the same new thing get the same title.");
  });

  it("asks for a doc or thread to be read with the tools given when there's no page", () => {
    expect(insightsFromLinkPrompt({ url: "https://docs.google.com/document/d/x", page: null, ...lists })).toContain("Read it with the tools you have");
  });
});
