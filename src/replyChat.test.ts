import { describe, expect, it } from "vitest";
import { replyPrompt } from "./openInClaude";

const reply = { id: "https://x.slack.com/archives/C1/p1", source: "slack" as const, from: "Sam", summary: "Wants the summary reviewed", link: "https://x.slack.com/archives/C1/p1" };

describe("an inbox message's chat", () => {
  it("starts from your first message, after the message's context", () => {
    const prompt = replyPrompt(reply, "Draft a response");

    expect(prompt.trim().endsWith("My message: Draft a response")).toBe(true);
    expect(prompt.indexOf("From: Sam")).toBeLessThan(prompt.indexOf("My message:"));
  });

  it("does what you asked, drafting a reply when that's it", () => {
    expect(replyPrompt(reply, "Who else was in this thread?")).toMatch(/do what my message below asks\. When it asks for a reply, propose a short one in my voice/);
  });
});
