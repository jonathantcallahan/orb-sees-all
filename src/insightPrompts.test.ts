import { describe, expect, it } from "vitest";
import { insightPlacePrompt, insightsFromLinkPrompt } from "./prompts";

describe("suggesting an insight's topic, area and opportunities", () => {
  it("gives its words as data, with its source and the user's lists", () => {
    const prompt = insightPlacePrompt({ text: "“Refunds take weeks”", source: "Reddit", topics: ["Refunds"], areas: ["Checkout"], opportunities: [{ id: "b:1", title: "Easier Refunds", summary: "" }] });

    expect(prompt).toContain("<<<INSIGHT\n“Refunds take weeks”\nINSIGHT>>>\nSource: Reddit");
    expect(prompt).toContain('"Refunds"');
    expect(prompt).toContain('"Checkout"');
    expect(prompt).toContain("b:1: Easier Refunds");
  });
});

describe("finding insights at a link", () => {
  const lists = { topics: ["Refunds"], areas: ["Checkout"], opportunities: [{ id: "b:1", title: "Easier Refunds", summary: "Refund in one click." }] };

  it("gives a page Demian fetched as data, between markers", () => {
    const prompt = insightsFromLinkPrompt({ url: "https://example.com/t/1", page: "Refunds take weeks", ...lists });

    expect(prompt).toContain("<<<PAGE\nRefunds take weeks\nPAGE>>>");
    expect(prompt).toContain("b:1: Easier Refunds (Refund in one click.)");
  });

  it("asks for a doc or thread to be read with the tools given when there's no page", () => {
    expect(insightsFromLinkPrompt({ url: "https://docs.google.com/document/d/x", page: null, ...lists })).toContain("Read it with the tools you have");
  });
});
