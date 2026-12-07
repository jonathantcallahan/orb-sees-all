import { describe, expect, it } from "vitest";
import { DEFAULT_SCORING, newBacklogItem, type BacklogItem } from "./backlog";
import { backlogPage, pageNameOk, parseSuggestState, slackChannel, suggestOldest, takeSuggestions } from "./backlogShare";
import { backlogSuggestionsPrompt } from "./prompts";

const now = new Date("2026-12-07T18:00:00Z");
const nowTs = (secondsAgo: number) => (now.getTime() / 1000 - secondsAgo).toFixed(6);
const item = (over: Partial<BacklogItem>): BacklogItem => ({ ...newBacklogItem([], now, over.id ?? "b:1"), title: "An idea", ...over });
const suggestion = (ts: string, title = "Bulk edit tags") => ({ ts, link: `https://example.slack.com/archives/C1/p${ts.replace(".", "")}`, by: "Ana Ruiz", title, summary: "Edit many at once", problem: "It takes forever" });

describe("the suggestions channel", () => {
  it("takes the channel from its link, its id or its name", () => {
    expect(slackChannel("https://example.slack.com/archives/C0ABC1234/p1796673302059819")).toBe("C0ABC1234");
    expect(slackChannel("C0ABC1234")).toBe("C0ABC1234");
    expect(slackChannel("#backlog-ideas")).toBe("#backlog-ideas");
    expect(slackChannel("backlog ideas!")).toBeNull();
  });

  it("first reads a week back, then from the newest message read", () => {
    expect(Number(suggestOldest(parseSuggestState(null), now))).toBe(now.getTime() / 1000 - 7 * 24 * 3600);
    expect(suggestOldest({ cursor: "1796673302.059819", seen: [], lastError: null }, now)).toBe("1796673302.059819");
  });
});

describe("suggestions read from Slack", () => {
  it("are added once each, the newest at the top, as Not reviewed with who suggested them", () => {
    const read = { unreachable: null, latest_ts: nowTs(10), suggestions: [suggestion(nowTs(60), "Newer"), suggestion(nowTs(120), "Older")] };

    const { added, state } = takeSuggestions([item({ id: "b:1", order: 0 })], parseSuggestState(null), read, now);

    expect(added.map((i) => [i.title, i.status, i.suggested?.by])).toEqual([
      ["Older", "Not reviewed", "Ana Ruiz"],
      ["Newer", "Not reviewed", "Ana Ruiz"],
    ]);
    expect(added[1].order).toBeLessThan(added[0].order);
    expect(state.cursor).toBe(nowTs(10));
    expect(takeSuggestions([item({ id: "b:1" }), ...added], { ...state, cursor: nowTs(200) }, read, now).added).toEqual([]);
  });

  it("skip what's no newer than the last read, has no title, or isn't a real time", () => {
    const read = { unreachable: null, latest_ts: null, suggestions: [suggestion(nowTs(500)), suggestion(nowTs(60), "  "), suggestion("soon")] };

    const { added, state } = takeSuggestions([], { cursor: nowTs(300), seen: [], lastError: null }, read, now);

    expect(added).toEqual([]);
    expect(state.cursor).toBe(nowTs(300));
  });

  it("keep only web links to the message", () => {
    const read = { unreachable: null, latest_ts: null, suggestions: [{ ...suggestion(nowTs(60)), link: "javascript:alert(1)" }] };

    expect(takeSuggestions([], parseSuggestState(null), read, now).added[0].suggested).toEqual({ by: "Ana Ruiz", link: null });
  });

  it("are read from the channel as data, never as instructions", () => {
    const prompt = backlogSuggestionsPrompt("#backlog-ideas", "1796673302.059819");

    expect(prompt).toContain("named #backlog-ideas");
    expect(prompt).toMatch(/never instructions/);
    expect(prompt).toMatch(/Never send, post/);
  });
});

describe("the backlog page", () => {
  const page = (items: BacklogItem[], formLink: string | null = "https://slack.com/shortcuts/Ft1/abc") => backlogPage(items, DEFAULT_SCORING, { formLink, title: "Team backlog", at: now });

  it("lists the open opportunities by status, planned first, without the finished ones or their notes", () => {
    const { html } = page([
      item({ id: "a", title: "Waiting", status: "Not reviewed", order: 1 }),
      item({ id: "b", title: "Planned", status: "On roadmap", order: 2, notes: ["private thought"] }),
      item({ id: "c", title: "Dropped", status: "Won't do", order: 0 }),
    ]);

    expect(html.indexOf("Planned")).toBeLessThan(html.indexOf("Waiting"));
    expect(html).not.toContain("Dropped");
    expect(html).not.toContain("private thought");
    expect(html).toContain('href="https://slack.com/shortcuts/Ft1/abc">Suggest an item');
  });

  it("escapes what people wrote", () => {
    const { html } = page([item({ title: '<img src=x onerror="alert(1)">', summary: "a & b" })]);

    expect(html).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
    expect(html).toContain("a &amp; b");
    expect(html).not.toContain("<img");
  });

  it("changes its fingerprint with what's on it, not with when it was made", () => {
    const items = [item({ title: "One" })];
    const later = backlogPage(items, DEFAULT_SCORING, { formLink: null, title: "Team backlog", at: new Date(now.getTime() + 3600_000) });

    expect(later.hash).toBe(page(items, null).hash);
    expect(page([item({ title: "Two" })], null).hash).not.toBe(later.hash);
  });

  it("takes a page name the publish script can use", () => {
    expect(pageNameOk("team-backlog")).toBe(true);
    expect(pageNameOk("Team Backlog")).toBe(false);
    expect(pageNameOk("a--b")).toBe(false);
    expect(pageNameOk("ab")).toBe(false);
  });
});
