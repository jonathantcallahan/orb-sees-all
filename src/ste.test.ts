import { describe, expect, it } from "vitest";
import { steRule } from "./baseLessons";
import { SESSION_DISPLAY } from "./claude";
import { planPrompt, reminderText, selfDmActionsPrompt, updateRequestText } from "./prompts";
import { selfDmReplies } from "./selfDm";

// Contractions and -ing forms, which STE doesn't allow outside technical names.
const NOT_STE = /\b\w+n't\b|\b\w+'(?:s|re|ll|ve|d|m)\b|\b\w{3,}ing\b/i;

describe("strict ASD-STE100 for chat replies and message drafts", () => {
  it("is asked of every chat reply and every drafted Slack message or email", () => {
    expect(SESSION_DISPLAY).toContain(steRule("every reply to me in this chat, and every Slack message or email you draft for me (the message in an [orb] send block)"));
  });

  it("wins over the other writing rules and lessons on wording", () => {
    expect(steRule("x")).toMatch(/STE decides the wording over every other writing rule, example and lesson/);
    expect(SESSION_DISPLAY).toMatch(/win where they differ, except on STE/);
  });

  it("names the rules that make it strict", () => {
    const rule = steRule("x");
    expect(rule).toMatch(/only words the STE dictionary approves/);
    expect(rule).toMatch(/no more than 20 words/);
    expect(rule).toMatch(/no more than 25/);
    expect(rule).toMatch(/no more than three words/);
    expect(rule).toMatch(/active voice/);
    expect(rule).toMatch(/No contractions/);
  });

  it("is asked of the messages a plan drafts", () => {
    const prompt = planPrompt({ title: "x", description: null, link: null, requester: null, source: "Slack", userId: null });

    expect(prompt).toContain(steRule("the words of any message you draft for the user to send"));
  });

  it("is asked of the questions Demian asks in the #demian thread", () => {
    expect(selfDmActionsPrompt([{ ts: "1.0", text: "#demian x" }], "")).toContain(steRule("each question"));
  });

  it("is how the default reminder and update request read", () => {
    const owners = [{ name: "Sam" }];

    const texts = [reminderText(owners, "Refunds", null), updateRequestText(owners, "Refunds", null)];

    for (const t of texts) expect(t).not.toMatch(NOT_STE);
  });

  it("is how Demian says it couldn't tell what a #demian message asks", () => {
    const [reply] = selfDmReplies([{ ts: "1.0", changes: [], question: null }]);

    expect(reply.text).not.toMatch(NOT_STE);
  });
});
