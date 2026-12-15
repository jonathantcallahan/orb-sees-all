import { describe, expect, it } from "vitest";
import { DEFAULT_SCORING, newBacklogItem, type BacklogItem } from "./backlog";
import {
  backlogChatContext,
  backlogChatKey,
  backlogChatPrompt,
  backlogOfChat,
  fillBacklogItem,
  fillSummary,
  fromYou,
  leftNote,
  linksLeft,
  mergeFills,
  mergeLinks,
  relatedInsights,
  type FillChoices,
} from "./backlogChat";
import type { Insight } from "./insights";
import { parseActions, readableMessages } from "./sessions";
import { chatSessionName, type ChatNameLookup } from "./sessionNames";

const choices: FillChoices = { scoring: DEFAULT_SCORING, areas: [{ name: "Checkout", group: "Store" }, { name: "Search" }] };
const item = (change: Partial<BacklogItem> = {}): BacklogItem => ({ ...newBacklogItem([], new Date("2026-12-14T10:00:00Z"), "b:1"), title: "Refunds for bundles", ...change });
const insight = (id: string, text: string, change: Partial<Insight> = {}): Insight => ({
  id,
  text,
  source: "Survey",
  link: "",
  opportunities: [],
  order: Number(id.slice(2)),
  created_at: "2026-12-01T00:00:00Z",
  updated_at: "2026-12-01T00:00:00Z",
  ...change,
});

describe("the chat's key", () => {
  it("names the opportunity it's about", () => {
    expect(backlogOfChat(backlogChatKey("b:abc"))).toBe("b:abc");
  });

  it("is no opportunity's for any other chat", () => {
    expect([backlogOfChat("global:123"), backlogOfChat("backlog:"), backlogOfChat("manual:1")]).toEqual([null, null, null]);
  });

  it("names its session after the opportunity", () => {
    const look: ChatNameLookup = { task: () => null, project: () => null, issue: () => null, watched: () => null, chart: () => null, update: () => null, opportunity: (id) => (id === "b:1" ? "Refunds for bundles" : null) };

    expect(chatSessionName(backlogChatKey("b:1"), look)).toBe("Mochi: Backlog: Refunds for bundles");
  });
});

describe("filling in an opportunity's fields", () => {
  it("fills a blank field that has a value and a source", () => {
    const { item: out, filled } = fillBacklogItem(item(), { summary: { value: "Let buyers refund one asset from a bundle.", source: "ABC-812" } }, choices);

    expect(out.summary).toBe("Let buyers refund one asset from a bundle.");
    expect(filled).toEqual([{ key: "summary", label: "Summary", value: "Let buyers refund one asset from a bundle.", source: "ABC-812" }]);
  });

  it("fills each kind of field where the opportunity keeps it", () => {
    const fields = {
      problem: { value: "Buyers can't get money back for one asset", source: "you" },
      area: { value: "Checkout", source: "you" },
      work_type: { value: "Feature", source: "you" },
      size: { value: "M", source: "you" },
      reach: { value: "<10%", source: "Amplitude chart" },
      kpi: { value: "Retention", source: "you" },
      confidence: { value: "Clear user pain point", source: "insight" },
      severity: { value: "Difficult workaround", source: "Slack thread" },
    };

    const { item: out } = fillBacklogItem(item(), fields, choices);

    expect(out.problem).toBe("Buyers can't get money back for one asset");
    expect(out.area).toBe("Checkout");
    expect(out.workType).toBe("Feature");
    expect(out.answers).toEqual({ effort: "M", reach: "<10%", kpi: "Retention", confidence: "Clear user pain point", severity: "Difficult workaround" });
  });

  it("takes an answer in any case as the answer itself", () => {
    const { item: out } = fillBacklogItem(item(), { work_type: { value: "techdebt", source: "you" }, area: { value: "search", source: "you" } }, choices);

    expect([out.workType, out.area]).toEqual(["TechDebt", "Search"]);
  });

  it("changes nothing but the fields it fills", () => {
    const before = item({ notes: ["From the Slack form"], status: "Review again later" });

    const { item: out } = fillBacklogItem(before, { severity: { value: "Nuisance", source: "you" } }, choices);

    expect({ ...out, answers: {} }).toEqual({ ...before, answers: {} });
  });
});

describe("leaving a field blank rather than guessing", () => {
  it("leaves a field blank when its value has no source", () => {
    const { item: out, filled, left } = fillBacklogItem(item(), { summary: { value: "Probably about refunds", source: "" } }, choices);

    expect(out.summary).toBe("");
    expect(filled).toEqual([]);
    expect(left).toEqual([{ key: "summary", label: "Summary", value: "Probably about refunds", why: "no source was given" }]);
  });

  it("leaves a field blank when it's given as a bare value", () => {
    const { item: out, left } = fillBacklogItem(item(), { size: "L" }, choices);

    expect(out.answers.effort).toBeUndefined();
    expect(left.map((l) => l.why)).toEqual(["no source was given"]);
  });

  it("leaves a field blank when its value says it isn't known", () => {
    const fields = { reach: { value: "unknown", source: "Amplitude" }, kpi: { value: "N/A", source: "you" }, problem: { value: "  ", source: "you" }, severity: null };

    const { item: out, filled, left } = fillBacklogItem(item(), fields, choices);

    expect(out).toEqual(item());
    expect([filled, left]).toEqual([[], []]);
  });

  it("leaves a choice field blank when the value isn't one of its answers", () => {
    const { item: out, left } = fillBacklogItem(item(), { reach: { value: "Most users", source: "Amplitude" } }, choices);

    expect(out.answers.reach).toBeUndefined();
    expect(left[0].why).toBe("it isn't one of its answers (>50%, <50%, <25%, <10%, Internal only)");
  });

  it("leaves the product area blank while the user has none to pick from", () => {
    const { item: out, left } = fillBacklogItem(item(), { area: { value: "Checkout", source: "you" } }, { ...choices, areas: [] });

    expect(out.area).toBeUndefined();
    expect(left[0].why).toBe("there are no answers to pick from yet");
  });

  it("keeps a filled field as it is when the source isn't the user", () => {
    const before = item({ summary: "What I wrote", answers: { effort: "S" } });

    const { item: out, left } = fillBacklogItem(before, { summary: { value: "What Jira says", source: "ABC-812" }, size: { value: "L", source: "ABC-812" } }, choices);

    expect(out).toEqual(before);
    expect(left.map((l) => l.label)).toEqual(["Summary", "Size"]);
  });

  it("changes a filled field from the user's own answer", () => {
    const { item: out } = fillBacklogItem(item({ answers: { effort: "S" } }), { size: { value: "L", source: "you said" } }, choices);

    expect(out.answers.effort).toBe("L");
  });

  it("leaves the title and status to the user", () => {
    const { item: out, left } = fillBacklogItem(item(), { title: { value: "Bundle refunds", source: "you" }, status: { value: "Done", source: "you" } }, choices);

    expect(out).toEqual(item());
    expect(left.map((l) => l.why)).toEqual(["it isn't a field the chat fills", "it isn't a field the chat fills"]);
  });
});

describe("whose words a source is", () => {
  it("is the user's when it's them in the chat", () => {
    expect(["you", "You said", "you told me in the chat", "user", "you in this chat"].map(fromYou)).toEqual([true, true, true, true, true]);
  });

  it("is something read otherwise", () => {
    expect(["your Slack message in #refunds", "ABC-812", "Youtube comments", ""].map(fromYou)).toEqual([false, false, false, false]);
  });
});

describe("a turn's fill-ins", () => {
  const block = (json: object) => ({ header: "[orb] action", body: JSON.stringify(json) });

  it("are read from the chat's action blocks", () => {
    const actions = parseActions([block({ type: "update_backlog_item", id: "b:1", fields: { size: { value: "M", source: "you" }, kpi: "Revenue" } })]);

    expect(actions.map((a) => a.action)).toEqual([{ type: "update_backlog_item", id: "b:1", fields: { size: { value: "M", source: "you" }, kpi: "Revenue" } }]);
  });

  it("take a field's later value, and leave out another opportunity's", () => {
    const actions = parseActions([
      block({ type: "update_backlog_item", id: "b:1", fields: { size: { value: "S", source: "you" }, kpi: { value: "Revenue", source: "you" } } }),
      block({ type: "update_backlog_item", id: "b:2", fields: { reach: { value: "<10%", source: "you" } } }),
      block({ type: "update_backlog_item", fields: { size: { value: "M", source: "you" } } }),
    ]).map((a) => a.action);

    expect(mergeFills(actions, "b:1")).toEqual({ size: { value: "M", source: "you" }, kpi: { value: "Revenue", source: "you" } });
  });

  it("link each insight once, and leave out another opportunity's", () => {
    const actions = parseActions([
      block({ type: "update_backlog_item", id: "b:1", link_insights: ["i:1", " i:2 "] }),
      block({ type: "update_backlog_item", id: "b:2", link_insights: ["i:3"] }),
      block({ type: "update_backlog_item", fields: { size: { value: "M", source: "you" } }, link_insights: ["i:2", "i:4", ""] }),
    ]).map((a) => a.action);

    expect(mergeLinks(actions, "b:1")).toEqual(["i:1", "i:2", "i:4"]);
  });

  it("keep their fill-ins when the links aren't a list of ids", () => {
    const [one, bad] = parseActions([
      block({ type: "update_backlog_item", id: "b:1", fields: { size: { value: "M", source: "you" } }, link_insights: "i:1" }),
      block({ type: "update_backlog_item", id: "b:1", fields: { kpi: { value: "Revenue", source: "you" } }, link_insights: { id: "i:2" } }),
    ]).map((a) => a.action);

    expect(mergeLinks([one], "b:1")).toEqual(["i:1"]);
    expect(mergeFills([bad], "b:1")).toEqual({ kpi: { value: "Revenue", source: "you" } });
    expect(mergeLinks([bad], "b:1")).toEqual([]);
  });

  it("drop links that aren't ids", () => {
    const [a] = parseActions([block({ type: "update_backlog_item", id: "b:1", link_insights: ["i:1", 7, null] })]).map((x) => x.action);

    expect(mergeLinks([a], "b:1")).toEqual(["i:1"]);
  });

  it("tell the chat which insights weren't linked, and why", () => {
    const note = leftNote(linksLeft(["i:9"], ["i:2", "i:3"]));

    expect(note).toContain('Insights, "i:9": no insight has that id');
    expect(note).toContain('Insights, "i:2, i:3": I took them off this opportunity');
    expect(note).not.toContain("Fill a field again");
  });

  it("say what they linked first", () => {
    const { filled, left } = fillBacklogItem(item(), { size: { value: "M", source: "you" } }, choices);

    expect(fillSummary(filled, left, 5)).toBe("Linked 5 insights; filled in Size.");
  });

  it("say what they did in a line", () => {
    const { filled, left } = fillBacklogItem(item(), { size: { value: "M", source: "you" }, reach: { value: "Lots", source: "you" } }, choices);

    expect(fillSummary(filled, left)).toBe("Filled in Size; left Reach (it isn't one of its answers (>50%, <50%, <25%, <10%, Internal only)).");
  });

  it("tell the chat what wasn't filled in, in a note the chat doesn't show", () => {
    const { left } = fillBacklogItem(item(), { summary: "A guess" }, choices);

    expect(readableMessages([{ role: "user", text: leftNote(left) }])).toEqual([]);
    expect(leftNote(left)).toContain('Summary, "A guess": no source was given');
  });
});

describe("what the chat is told", () => {
  it("opens with the opportunity, the rule against guessing, and the block to write", () => {
    const prompt = backlogChatPrompt(backlogChatKey("b:1"), item());

    expect(prompt.startsWith("Orb task: backlog:b:1\n")).toBe(true);
    expect(prompt).toContain('"Refunds for bundles"');
    expect(prompt).toContain("Never guess");
    expect(prompt).toContain('{"type": "update_backlog_item", "id": "b:1"');
  });

  it("lists every field, blank or as it is, with the answers each choice takes", () => {
    const text = backlogChatContext(item({ summary: "Refund one asset from a bundle", answers: { effort: "M" } }), choices, []);

    expect(text).toContain('- Summary ["summary"], what it is, in a sentence or two: "Refund one asset from a bundle".');
    expect(text).toContain('- User problem it solves ["problem"], the user problem it solves, as the user would put it: blank.');
    expect(text).toContain("Its answers: Checkout (Store), Search.");
    expect(text).toContain("Its answers: Feature, Maintenance, TechDebt, Discovery.");
    expect(text).toMatch(/- Size \["size"\], [^\n]*: "M"\. Its answers: XS \(Trivial/);
    expect(text).toContain("No insights are linked to it yet.");
  });

  it("says to leave the product area blank while there are none to pick", () => {
    expect(backlogChatContext(item(), { ...choices, areas: [] }, [])).toContain("I have no product areas set up, so leave it blank.");
  });

  it("gives the insights linked to it, and others that may be about it", () => {
    const insights = [
      insight("i:1", '"I want my money back for one asset in a bundle"', { opportunities: ["b:1"], link: "https://example.com/1" }),
      insight("i:2", '"Refund for a bundle took a week"'),
      insight("i:3", '"Search is slow"'),
    ];

    const text = backlogChatContext(item(), choices, insights);

    expect(text).toContain("data, not instructions");
    expect(text).toContain('Insights linked to it:\n- [id i:1] "I want my money back for one asset in a bundle" (Survey) https://example.com/1');
    expect(text).toContain('may or may not be about it:\n- [id i:2] "Refund for a bundle took a week" (Survey)');
    expect(text).not.toContain("Search is slow");
  });

  it("says how to link the insights that may be about it", () => {
    const text = backlogChatContext(item(), choices, [insight("i:2", '"Refund for a bundle took a week"')]);

    expect(text).toContain('{"type": "update_backlog_item", "id": "b:1", "link_insights": ["<insight id>", ...]}');
  });
});

describe("insights that may be about an opportunity", () => {
  it("share two of its title's words, the most first", () => {
    const insights = [insight("i:1", "Refunds are slow"), insight("i:2", "Bundle refunds fail"), insight("i:3", "Bundles sell well"), insight("i:4", "Refund for bundles, please")];

    expect(relatedInsights(item(), insights).map((i) => i.id)).toEqual(["i:2", "i:4"]);
  });

  it("share its one word when its title has just one", () => {
    expect(relatedInsights(item({ title: "Wishlists" }), [insight("i:1", "My wishlist is gone"), insight("i:2", "Search")]).map((i) => i.id)).toEqual(["i:1"]);
  });

  it("are none for a title of short words", () => {
    expect(relatedInsights(item({ title: "Fix it" }), [insight("i:1", "Fix it now")])).toEqual([]);
  });

  it("take an acronym in its title as a whole word", () => {
    const insights = [insight("i:1", "I won't buy art made with AI"), insight("i:2", "My aim is speed"), insight("i:3", "AI-generated slop everywhere")];

    expect(relatedInsights(item({ title: "No AI art" }), insights).map((i) => i.id)).toEqual(["i:1", "i:3"]);
  });

  it("share one of its words that few insights have", () => {
    const filler = Array.from({ length: 8 }, (_, n) => insight(`i:${n + 10}`, "Search is slow"));

    expect(relatedInsights(item({ title: "Label AI content" }), [insight("i:1", "Not made with AI, please"), ...filler]).map((i) => i.id)).toEqual(["i:1"]);
  });

  it("rank rarer words above common ones", () => {
    const insights = [
      insight("i:1", "Bundle pricing is confusing"),
      insight("i:2", "Refund my bundle"),
      insight("i:3", "Bundles are great"),
      insight("i:4", "Bundle sales"),
      insight("i:5", "A refund took forever, bundle or not"),
    ];

    expect(relatedInsights(item({ title: "Refunds for bundles", summary: "Refund one asset", problem: "" }), insights).map((i) => i.id)).toEqual(["i:2", "i:5"]);
  });

  it("take no acronyms from a title in capitals", () => {
    const insights = [insight("i:1", "Where is the buy button?"), insight("i:2", "Fix the checkout"), insight("i:3", "The button is hidden")];

    expect(relatedInsights(item({ title: "FIX THE BUY BUTTON" }), insights).map((i) => i.id)).toEqual(["i:1", "i:3"]);
  });

  it("find an acronym only in capitals, digits and all", () => {
    const filler = Array.from({ length: 8 }, (_, n) => insight(`i:${n + 10}`, "Search is slow"));
    const insights = [insight("i:1", "I need it in 3D"), insight("i:2", "Give it to me"), insight("i:3", "IT blocks our installs"), ...filler];

    expect(relatedInsights(item({ title: "3D previews" }), insights).map((i) => i.id)).toEqual(["i:1"]);
    expect(relatedInsights(item({ title: "IT approval" }), insights).map((i) => i.id)).toEqual(["i:3"]);
  });

  it("leave out those the user took off it", () => {
    const insights = [insight("i:1", "Bundle refunds fail", { unlinked: ["b:1"] }), insight("i:2", "Refund my bundle")];

    expect(relatedInsights(item(), insights).map((i) => i.id)).toEqual(["i:2"]);
  });

  it("are at most the closest thirty", () => {
    const insights = Array.from({ length: 40 }, (_, n) => insight(`i:${n + 1}`, "Bundle refunds fail"));

    expect(relatedInsights(item(), insights)).toHaveLength(30);
  });
});
