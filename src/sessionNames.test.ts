import { describe, expect, it } from "vitest";
import { chatSessionName, NAME_MAX, type ChatNameLookup } from "./sessionNames";

const none: ChatNameLookup = { task: () => null, project: () => null, issue: () => null, watched: () => null, chart: () => null, update: () => null };
const look: ChatNameLookup = {
  task: (id) => ({ "manual:1": "Reply to Ana about refunds", "gmail:abc": "Send the Q4 numbers" })[id] ?? null,
  project: (id) => ({ C1: "Self-serve refunds" })[id] ?? null,
  issue: (key) => ({ "CPS-8858": "Publisher payouts page", "CPS-100": "Refunds epic" })[key] ?? null,
  watched: (id) => ({ w1: "Asset Store outages" })[id] ?? null,
  chart: (id) => ({ errors: "Errors" })[id] ?? null,
  update: (key) => ({ "update:n1": "Search launch moved to Monday" })[key] ?? null,
};

describe("chatSessionName", () => {
  it.each([
    ["manual:1", "Mochi: Reply to Ana about refunds"],
    ["gmail:abc", "Mochi: Send the Q4 numbers"],
    ["global:1793629891627", "Mochi chat"],
    ["global:project:C1", "Mochi: Self-serve refunds"],
    ["global:issue:CPS-8858", "Mochi: CPS-8858 Publisher payouts page"],
    ["global:epic:CPS-100", "Mochi: CPS-100 Refunds epic"],
    ["global:sprints:CPS", "Mochi: CPS sprints"],
    ["global:person:CPS:Ana Lopez", "Mochi: Ana Lopez in CPS's sprints"],
    ["global:dashboard", "Mochi: Dashboard"],
    ["global:dashboard-chart:errors", "Mochi: Errors chart"],
    ["watchchat:w1", "Mochi: Watching Asset Store outages"],
    ["tddchat:C1", "Mochi: TDD draft for Self-serve refunds"],
    ["update:n1", "Mochi: Update: Search launch moved to Monday"],
  ])("names %s from what it's about", (key, name) => {
    expect(chatSessionName(key, look)).toBe(name);
  });

  it.each([
    ["global:issue:CPS-1", "Mochi: CPS-1"],
    ["global:dashboard-chart:failure_rate", "Mochi: Failure rate chart"],
    ["update:https://example.atlassian.net/browse/CPS-8751", "Mochi: Update: CPS-8751"],
    ["4r0rb7kdrhoaqs5#wishlist-pagination-decision", "Mochi: Wishlist pagination decision"],
  ])("still names %s from its key when Mochi no longer has it", (key, name) => {
    expect(chatSessionName(key, none)).toBe(name);
  });

  it.each(["manual:gone", "global:project:C9", "watchchat:w9", "tddchat:C9", "update:n9"])("gives no name to %s when Mochi no longer has what it's about", (key) => {
    expect(chatSessionName(key, none)).toBeNull();
  });

  it("keeps a long title to one short line", () => {
    const name = chatSessionName("manual:1", { ...none, task: () => `A very long\ntitle ${"word ".repeat(40)}` }) ?? "";

    expect(name.length).toBeLessThanOrEqual(NAME_MAX);
    expect(name).not.toContain("\n");
    expect(name.endsWith("…")).toBe(true);
  });
});
