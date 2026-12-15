import { describe, expect, it } from "vitest";
import { BACKLOG_STATUSES, newBacklogItem } from "./backlog";
import { insightCounts, insightMatches, insightsFor, linked, newInsight, opportunityForInsight, sortInsights, unlinkedFrom, withoutKind, type Insight } from "./insights";

const insight = (o: Partial<Insight> & { id: string }): Insight => ({
  text: o.id,
  source: "",
  link: "",
  opportunities: [],
  order: 0,
  created_at: "2026-12-01T00:00:00Z",
  updated_at: "2026-12-01T00:00:00Z",
  ...o,
});

describe("a new insight", () => {
  const now = new Date("2026-12-02T10:00:00Z");

  it("keeps what was typed as its words, quote marks and all", () => {
    expect(newInsight(" “Let me filter out AI art” ", [], now, "i:1")).toMatchObject({ text: "“Let me filter out AI art”", link: "" });
  });

  it("takes an address as its link, with its words to add", () => {
    expect(newInsight("https://forum.example.com/t/123", [], now, "i:1")).toMatchObject({ text: "", link: "https://forum.example.com/t/123" });
  });

  it("goes above every other one, supporting the opportunity it was written for", () => {
    const added = newInsight("38% of buyers never open the docs", [insight({ id: "a", order: -2 })], now, "i:1", "b:1");

    expect(added).toMatchObject({ order: -3, opportunities: ["b:1"] });
  });
});

describe("an insight kept with a kind", () => {
  const kept = (kind: string, o: Partial<Insight> & { id: string }) => ({ ...insight(o), kind }) as Insight;

  it("loses it, a quote's words going into quote marks", () => {
    const quote = withoutKind(kept("quote", { id: "a", text: "Let me filter out AI art" }));

    expect(quote).not.toHaveProperty("kind");
    expect(quote.text).toBe("“Let me filter out AI art”");
  });

  it("keeps a datapoint's words, and a quote already in quote marks as it is", () => {
    expect(withoutKind(kept("datapoint", { id: "a", text: "Asked for in 4 user responses" })).text).toBe("Asked for in 4 user responses");
    expect(withoutKind(kept("quote", { id: "b", text: "“Already quoted”" })).text).toBe("“Already quoted”");
  });

  it("drops words that were only its link's address, keeping the link", () => {
    const link = withoutKind(kept("link", { id: "a", text: "https://forum.example.com/t/1", link: "https://forum.example.com/t/1" }));

    expect(link).toMatchObject({ text: "", link: "https://forum.example.com/t/1" });
  });

  it("is left as it is without one", () => {
    const i = insight({ id: "a" });

    expect(withoutKind(i)).toBe(i);
  });
});

describe("linking insights and opportunities", () => {
  it("links and unlinks, and leaves one already so as it was", () => {
    const i = insight({ id: "a", opportunities: ["b:1"] });

    expect(linked(i, "b:2", true).opportunities).toEqual(["b:1", "b:2"]);
    expect(linked(i, "b:1", false).opportunities).toEqual([]);
    expect(linked(i, "b:1", true)).toBe(i);
  });

  it("remembers an opportunity the insight was taken off, until it's linked again", () => {
    const off = linked(insight({ id: "a", opportunities: ["b:1"] }), "b:1", false);

    expect(unlinkedFrom(off, "b:1")).toBe(true);
    expect(unlinkedFrom(linked(off, "b:1", true), "b:1")).toBe(false);
  });

  it("lists an opportunity's insights in the list's order", () => {
    const all = [
      insight({ id: "c", order: 3, opportunities: ["b:1"] }),
      insight({ id: "other", order: 0, opportunities: ["b:2"] }),
      insight({ id: "b", order: 2, opportunities: ["b:1"] }),
      insight({ id: "a", order: 1, opportunities: ["b:1"] }),
    ];

    expect(insightsFor("b:1", all).map((i) => i.id)).toEqual(["a", "b", "c"]);
  });

  it("counts each opportunity's insights", () => {
    const counts = insightCounts([insight({ id: "a", opportunities: ["b:1", "b:2"] }), insight({ id: "b", opportunities: ["b:1"] })]);

    expect([...counts]).toEqual([
      ["b:1", 2],
      ["b:2", 1],
    ]);
  });
});

it("finds an insight by its words, source or link", () => {
  const i = insight({ id: "a", text: "Please add a dark mode", source: "Annual survey", link: "https://survey.example.com/r/123" });

  expect(insightMatches(i, "dark survey")).toBe(true);
  expect(insightMatches(i, "example.com")).toBe(true);
  expect(insightMatches(i, "light")).toBe(false);
});

describe("the insights' order", () => {
  const first = insight({ id: "first", order: 5, created_at: "2026-12-01T09:00:00.000Z" });
  const batchA = insight({ id: "batchA", order: -2, created_at: "2026-12-02T09:00:00.000Z" });
  const batchB = insight({ id: "batchB", order: -1, created_at: "2026-12-02T09:00:00.000Z" });
  const latest = insight({ id: "latest", order: 9, created_at: "2026-12-03T09:00:00.000Z" });
  const ids = (list: Insight[]) => list.map((i) => i.id);

  it("is the newest added first, those added together in their own order", () => {
    expect(ids(sortInsights([first, batchB, latest, batchA], "newest"))).toEqual(["latest", "batchA", "batchB", "first"]);
  });

  it("is the oldest first when asked, those added together still in their own order", () => {
    expect(ids(sortInsights([latest, batchB, first, batchA], "oldest"))).toEqual(["first", "batchA", "batchB", "latest"]);
  });
});

describe("an opportunity for an insight none fits", () => {
  const now = new Date("2026-12-08T12:00:00Z");
  const existing = { ...newBacklogItem([], now, "b:old"), title: "Easier refunds", order: -3 };
  const proposal = { title: " Bulk export of invoices ", summary: "Export many invoices at once.", problem: "Accountants download them one by one.", kind: "request" as const };

  it("makes a new one at the top, not reviewed, in the insight's area", () => {
    const made = opportunityForInsight(proposal, [existing], "Billing", now, "b:new");

    expect(made?.made).toBe(true);
    expect(made?.item).toMatchObject({ id: "b:new", title: "Bulk export of invoices", summary: proposal.summary, problem: proposal.problem, area: "Billing", workType: "Feature", status: BACKLOG_STATUSES[0], order: -4 });
  });

  it("makes a bug Maintenance", () => {
    expect(opportunityForInsight({ ...proposal, kind: "bug" }, [], undefined, now, "b:new")?.item.workType).toBe("Maintenance");
  });

  it("uses one already there with the same title instead of making another", () => {
    const made = opportunityForInsight({ ...proposal, title: "easier  REFUNDS" }, [existing], "Billing", now, "b:new");

    expect(made).toEqual({ item: existing, made: false });
  });

  it("makes nothing without a proposal or a title", () => {
    expect(opportunityForInsight(null, [existing], undefined, now, "b:new")).toBeNull();
    expect(opportunityForInsight({ ...proposal, title: "  " }, [existing], undefined, now, "b:new")).toBeNull();
  });
});
