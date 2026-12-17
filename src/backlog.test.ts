import { describe, expect, it } from "vitest";
import { backlogScore, DEFAULT_SCORING, inAnswers, inArea, parseChoices, inFilter, jiraLinksIn, matchesSearch, titlesFirst, maxScore, newBacklogItem, parseScoring, sortBacklog, withNoteList, withCurrentAnswers, withSummary, stillNeeds, issueDescription, statusInSprint, titleExamples, retitledItem, TYPED_TITLE_NOTE, type BacklogItem } from "./backlog";

const item = (o: Partial<BacklogItem> & { id: string }): BacklogItem => ({
  title: o.id,
  summary: "",
  notes: [],
  problem: "",
  status: "Not reviewed",
  answers: {},
  order: 0,
  created_at: "2026-12-01T00:00:00Z",
  updated_at: "2026-12-01T00:00:00Z",
  ...o,
});

describe("an opportunity's score", () => {
  it("adds up the points of all five answers", () => {
    const answers = { effort: "L", reach: ">50%", kpi: "Conversion", confidence: "Clear user pain point", severity: "Difficult workaround" };

    expect(backlogScore({ answers }, DEFAULT_SCORING)).toEqual({ score: 13, answered: 5 });
  });

  it("counts the questions answered, and is null with none", () => {
    expect(backlogScore({ answers: { reach: "Internal only" } }, DEFAULT_SCORING)).toEqual({ score: 0, answered: 1 });
    expect(backlogScore({ answers: {} }, DEFAULT_SCORING)).toEqual({ score: null, answered: 0 });
  });

  it("gives an answer that isn't one of the question's nothing", () => {
    expect(backlogScore({ answers: { effort: "Whenever" } }, DEFAULT_SCORING).score).toBe(0);
  });

  it("is out of every question's best answer", () => {
    expect(maxScore(DEFAULT_SCORING)).toBe(18);
  });
});

describe("the user's own scoring", () => {
  it("replaces the default question by question", () => {
    const scoring = parseScoring(JSON.stringify({ confidence: [{ answer: "Proven here", points: 5 }], reach: "junk" }));

    expect(scoring.confidence).toEqual([{ answer: "Proven here", points: 5 }]);
    expect(scoring.reach).toEqual(DEFAULT_SCORING.reach);
  });

  it("falls back to the default when there's none or it doesn't parse", () => {
    expect(parseScoring(null)).toEqual(DEFAULT_SCORING);
    expect(parseScoring("{")).toEqual(DEFAULT_SCORING);
  });
});

describe("effort as a T-shirt size", () => {
  it("is worth more the smaller it is", () => {
    expect(DEFAULT_SCORING.effort.map((o) => [o.answer, o.points])).toEqual([
      ["XS", 4],
      ["S", 3],
      ["M", 2],
      ["L", 1],
      ["XL", 0],
      ["XXL", 0],
    ]);
  });

  it("is sized by complexity, as Jira issues are, not by time", () => {
    expect(DEFAULT_SCORING.effort.every((o) => !/week|sprint/i.test(o.hint ?? ""))).toBe(true);
  });

  it("replaces stored sizes that were ranges of time with the complexity sizes", () => {
    const byTime = [
      { answer: "XS", points: 4, hint: "Under a week" },
      { answer: "XL", points: 0, hint: "Over four sprints" },
    ];

    expect(parseScoring(JSON.stringify({ effort: byTime })).effort).toEqual(DEFAULT_SCORING.effort);
  });

  it("turns effort answered in words into the size for the same time", () => {
    const sized = withCurrentAnswers(item({ id: "a", answers: { effort: "More than one sprint", reach: "Internal only" } }));

    expect(sized.answers).toEqual({ effort: "M", reach: "Internal only" });
  });

  it("turns a paid or free KPI into the KPI alone, and a share of users in words into < or >", () => {
    const current = withCurrentAnswers(item({ id: "a", answers: { effort: "Less than one week", reach: "Less than 25% of users", kpi: "Conversion (paid)" } }));

    expect(current.answers).toEqual({ effort: "XS", reach: "<25%", kpi: "Conversion" });
  });

  it("leaves one already sized, or with no effort, as it was", () => {
    const sized = item({ id: "a", answers: { effort: "S" } });
    const none = item({ id: "b" });

    expect(withCurrentAnswers(sized)).toBe(sized);
    expect(withCurrentAnswers(none)).toBe(none);
  });

  it("replaces stored KPIs that were paid or free with the KPIs", () => {
    const scoring = parseScoring(JSON.stringify({ kpi: [{ answer: "Conversion (paid)", points: 4 }, { answer: "Other", points: 0 }] }));

    expect(scoring.kpi.map((o) => o.answer)).toEqual(["Adoption", "Conversion", "Retention", "Activation", "Revenue"]);
  });

  it("replaces stored effort answers in words with the sizes, keeping the other questions'", () => {
    const words = [
      { answer: "Less than one week", points: 4 },
      { answer: "More than four sprints", points: 0 },
    ];
    const scoring = parseScoring(JSON.stringify({ effort: words, confidence: [{ answer: "Proven here", points: 3 }] }));

    expect(scoring.effort).toEqual(DEFAULT_SCORING.effort);
    expect(scoring.confidence).toEqual([{ answer: "Proven here", points: 3 }]);
  });
});

describe("the Jira issues an opportunity links to", () => {
  it("finds browse and board links, with or without https, each once", () => {
    const links = jiraLinksIn({
      summary: "",
      notes: ["https://jira.example.com/browse/ABC-12 and https://jira.example.com/browse/ABC-12 again", "https://example.atlassian.net/jira/software/projects/ABC/boards/1?selectedIssue=ABC-9"],
      problem: "jira.example.com/browse/abc-7",
    });

    expect(links.map((l) => l.key)).toEqual(["ABC-12", "ABC-9", "ABC-7"]);
    expect(links[2].link).toBe("https://jira.example.com/browse/abc-7");
  });

  it("ignores keys that aren't in a link", () => {
    expect(jiraLinksIn({ summary: "", notes: ["Like ABC-12 or UTF-8"], problem: "" })).toEqual([]);
  });
});

describe("an opportunity from when its notes were one text", () => {
  const kept = (notes: unknown) => ({ ...item({ id: "a" }), notes }) as unknown as BacklogItem;

  it("has a note for each paragraph", () => {
    expect(withNoteList(kept("Save with one click.\nOr two.\n\n  Brief: https://docs.example.com/x \n")).notes).toEqual(["Save with one click.\nOr two.", "Brief: https://docs.example.com/x"]);
  });

  it("has none for an empty text, and keeps a list as it was", () => {
    const listed = item({ id: "b", notes: ["Notes"] });

    expect(withNoteList(kept("")).notes).toEqual([]);
    expect(withNoteList(listed)).toBe(listed);
  });
});

describe("an opportunity from before it had a summary", () => {
  const kept = (notes: string[]) => {
    const { summary: _, ...rest } = item({ id: "a", notes });
    return rest as BacklogItem;
  };

  it("takes its first note as its summary when that reads as what it is", () => {
    expect(withSummary(kept(["Lets buyers add assets to the cart from search.", "Commerce migration dependancy"]))).toMatchObject({
      summary: "Lets buyers add assets to the cart from search.",
      notes: ["Commerce migration dependancy"],
    });
  });

  it("leaves a pointer, a link, an aside or a short note in its notes, with no summary", () => {
    for (const note of ["Brief: Docs are hard to find for most users", "See https://example.com/x for how it works", "Specifically triangle count, resolution of textures.", "i.e. has not been updated in x time.", "Commerce migration dependancy"]) {
      expect(withSummary(kept([note]))).toMatchObject({ summary: "", notes: [note] });
    }
  });

  it("is left as it is once it has one, even an empty one", () => {
    const summed = item({ id: "b", notes: ["Lets buyers add assets to the cart from search."] });

    expect(withSummary(summed)).toBe(summed);
  });
});

describe("what an opportunity still needs", () => {
  it("is a summary and each unanswered question, by its label", () => {
    expect(stillNeeds(item({ id: "a", answers: { effort: "M", reach: ">50%", kpi: "Adoption" } }))).toEqual({ summary: true, answers: ["Confidence", "Severity"] });
  });

  it("is nothing once it has a summary and every answer", () => {
    const done = item({ id: "b", summary: "Lets buyers add to cart from search.", answers: { effort: "M", reach: ">50%", kpi: "Adoption", confidence: "Proven here", severity: "Nuissance" } });

    expect(stillNeeds(done)).toEqual({ summary: false, answers: [] });
  });
});

describe("what's shown", () => {
  const done = item({ id: "a", status: "Done" });
  const wont = item({ id: "b", status: "Won't do" });
  const open = item({ id: "c", status: "On roadmap", notes: ["Filter by render pipeline"] });

  it("leaves out the finished ones from Open", () => {
    expect([done, wont, open].filter((i) => inFilter(i, "open"))).toEqual([open]);
    expect([done, wont, open].filter((i) => inFilter(i, "status:Done"))).toEqual([done]);
    expect([done, wont, open].filter((i) => inFilter(i, "all"))).toHaveLength(3);
  });

  it("keeps the ones with every answer filtered for, or none yet where that's asked for", () => {
    const sized = item({ id: "d", answers: { effort: "M", reach: ">50%" } });

    expect(inAnswers(sized, { effort: "M", reach: ">50%" })).toBe(true);
    expect(inAnswers(sized, { effort: "M", kpi: "none" })).toBe(true);
    expect(inAnswers(sized, { effort: "L" })).toBe(false);
    expect(inAnswers(sized, { reach: "none" })).toBe(false);
    expect(inAnswers(sized, {})).toBe(true);
  });

  it("matches every word searched for, in any field and case", () => {
    expect(matchesSearch(open, "RENDER filter")).toBe(true);
    expect(matchesSearch(open, "render bundle")).toBe(false);
    expect(matchesSearch(open, "  ")).toBe(true);
  });

  it("doesn't match an opportunity's status or answers, which have filters", () => {
    const scored = item({ id: "s", title: "Gift cards", answers: { kpi: "Conversion" } });

    expect(matchesSearch(scored, "review")).toBe(false);
    expect(matchesSearch(scored, "conversion")).toBe(false);
  });

  it("matches the start of a word, not the inside of one", () => {
    const built = item({ id: "u", title: "Faster builds", summary: "A guide to UI-heavy packages" });

    expect(matchesSearch(built, "ui")).toBe(true);
    expect(matchesSearch(item({ id: "v", title: "Faster builds" }), "ui")).toBe(false);
  });

  it("puts the ones with every word in their title first, otherwise keeping their order", () => {
    const inSummary = item({ id: "a", title: "Store credit", summary: "Refunds as credit" });
    const inTitle = item({ id: "b", title: "Easier refunds" });
    const alsoInSummary = item({ id: "c", title: "Support", summary: "Refund status" });

    expect(titlesFirst([inSummary, inTitle, alsoInSummary], "refund").map((i) => i.id)).toEqual(["b", "a", "c"]);
    expect(titlesFirst([inSummary, inTitle], " ").map((i) => i.id)).toEqual(["a", "b"]);
  });
});

describe("sorting", () => {
  const high = item({ id: "high", order: 2, answers: { reach: ">50%", kpi: "Conversion" } });
  const low = item({ id: "low", order: 0, answers: { reach: "Internal only" } });
  const none = item({ id: "none", order: 1 });
  const ids = (items: BacklogItem[]) => items.map((i) => i.id);

  it("puts the highest score first, with unscored ones last either way", () => {
    expect(ids(sortBacklog([low, none, high], { key: "score", desc: true }, DEFAULT_SCORING))).toEqual(["high", "low", "none"]);
    expect(ids(sortBacklog([low, none, high], { key: "score", desc: false }, DEFAULT_SCORING))).toEqual(["low", "high", "none"]);
  });

  it("puts the one with the most insights first", () => {
    expect(ids(sortBacklog([low, none, high], { key: "insights", desc: true }, DEFAULT_SCORING, new Map([["low", 3], ["high", 1]])))).toEqual(["low", "high", "none"]);
  });

  it("sorts an answer by its points, not its words", () => {
    expect(ids(sortBacklog([low, high], { key: "reach", desc: true }, DEFAULT_SCORING))).toEqual(["high", "low"]);
  });

  it("sorts statuses in the review's order, and ties by the list's own order", () => {
    const a = item({ id: "a", order: 1, status: "Done" });
    const b = item({ id: "b", order: 3, status: "Not reviewed" });
    const c = item({ id: "c", order: 2, status: "Not reviewed" });

    expect(ids(sortBacklog([a, b, c], { key: "status", desc: false }, DEFAULT_SCORING))).toEqual(["c", "b", "a"]);
  });

  it("puts the most recently added first by date added, whatever the list's own order", () => {
    const older = item({ id: "older", order: 0, created_at: "2026-12-01T09:00:00Z" });
    const newest = item({ id: "newest", order: 2, created_at: "2026-12-12T09:00:00Z" });
    const middle = item({ id: "middle", order: 1, created_at: "2026-12-05T09:00:00Z" });

    expect(ids(sortBacklog([older, newest, middle], { key: "created", desc: true }, DEFAULT_SCORING))).toEqual(["newest", "middle", "older"]);
  });
});

it("adds a new opportunity above every other one", () => {
  const added = newBacklogItem([item({ id: "a", order: -3 }), item({ id: "b", order: 4 })], new Date("2026-12-02T10:00:00Z"), "b:new");

  expect(added).toMatchObject({ id: "b:new", order: -4, status: "Not reviewed", answers: {}, created_at: "2026-12-02T10:00:00.000Z" });
});

describe("the user's lists of product areas and topics", () => {
  it("takes names alone or with their groups, and leaves out anything else", () => {
    const raw = JSON.stringify(["Search", { name: "Checkout", group: "Storefront" }, { name: " " }, 3, { group: "Lost" }]);

    expect(parseChoices(raw)).toEqual([{ name: "Search" }, { name: "Checkout", group: "Storefront" }]);
  });

  it("is empty when there's none or it doesn't parse", () => {
    expect(parseChoices(null)).toEqual([]);
    expect(parseChoices("{")).toEqual([]);
    expect(parseChoices('{"name": "Search"}')).toEqual([]);
  });

  it("filters by one, by none picked yet, or not at all", () => {
    expect(inArea("Search", "Search")).toBe(true);
    expect(inArea("Search", "Checkout")).toBe(false);
    expect(inArea(undefined, "none")).toBe(true);
    expect(inArea("Search", "none")).toBe(false);
    expect(inArea(undefined, "all")).toBe(true);
  });
});

describe("an opportunity's work type", () => {
  const item = { id: "b:1", title: "Faster import", summary: "", notes: [], problem: "", status: "Not reviewed", answers: {}, order: 0, created_at: "", updated_at: "", workType: "TechDebt" };
  it("is shown by its filter", () => {
    expect(inArea(item.workType, "TechDebt")).toBe(true);
  });
  it("hides it from another work type's filter", () => {
    expect(inArea(item.workType, "Feature")).toBe(false);
  });
  it("is found by searching for it", () => {
    expect(matchesSearch(item, "techdebt")).toBe(true);
  });
});

describe("an opportunity added to a sprint", () => {
  it("describes its issue with its summary, the problem it solves and its notes", () => {
    const text = issueDescription({ summary: "Let sellers share affiliate links.", problem: "Sellers can't see which links sell.", notes: ["From the Q3 survey", "  ", "See the pricing doc"] });

    expect(text).toBe("Let sellers share affiliate links.\n\nUser problem it solves: Sellers can't see which links sell.\n\nNotes:\n- From the Q3 survey\n- See the pricing doc");
  });

  it("leaves out what it doesn't have", () => {
    const text = issueDescription({ summary: "", problem: "Too slow.", notes: [] });

    expect(text).toBe("User problem it solves: Too slow.");
  });

  it("goes On roadmap unless it's finished with", () => {
    const statuses = ["Not reviewed", "Review again later", "On roadmap", "Won't do", "Done"].map(statusInSprint);

    expect(statuses).toEqual(["On roadmap", "On roadmap", "On roadmap", "Won't do", "Done"]);
  });
});

describe("the titles a new opportunity's is written like", () => {
  it("are the others' short titles, the newest first, each once", () => {
    const items = [
      item({ id: "a", title: "Saved searches", created_at: "2026-12-01T00:00:00Z" }),
      item({ id: "b", title: "Show delivery dates", created_at: "2026-12-03T00:00:00Z" }),
      item({ id: "c", title: "Saved searches", created_at: "2026-12-02T00:00:00Z" }),
      item({ id: "new", title: "Add a way to save a search and get told when new results show up", created_at: "2026-12-04T00:00:00Z" }),
    ];

    expect(titleExamples(items, "new")).toEqual(["Show delivery dates", "Saved searches"]);
  });

  it("leave out long ones, questions and blanks", () => {
    const items = [
      item({ id: "a", title: "Add a tooltip on each card that shows the publisher's full disclosure text on hover" }),
      item({ id: "b", title: "Are we signing packages?" }),
      item({ id: "c", title: "  " }),
      item({ id: "d", title: "Package signing" }),
    ];

    expect(titleExamples(items, "x")).toEqual(["Package signing"]);
  });
});

describe("an opportunity with its title written for it", () => {
  const typed = "Add a way to save a search and get told when new results show up";

  it("takes the new title and keeps the typed one as a note", () => {
    const next = retitledItem(item({ id: "a", title: typed, notes: ["From the task: https://x"] }), typed, "Saved searches with alerts");

    expect(next?.title).toBe("Saved searches with alerts");
    expect(next?.notes).toEqual(["From the task: https://x", `${TYPED_TITLE_NOTE}${typed}`]);
  });

  it("adds no note when the new title is no shorter", () => {
    const next = retitledItem(item({ id: "a", title: "search by publisher" }), "search by publisher", "Search by Publisher");

    expect(next?.title).toBe("Search by Publisher");
    expect(next?.notes).toEqual([]);
  });

  it("drops quotes and a closing full stop from the new title", () => {
    const next = retitledItem(item({ id: "a", title: typed }), typed, '"Saved searches with alerts."');

    expect(next?.title).toBe("Saved searches with alerts");
  });

  it("changes nothing when there's no new title or it's the same", () => {
    const it_ = item({ id: "a", title: "Saved searches" });

    expect([retitledItem(it_, "Saved searches", null), retitledItem(it_, "Saved searches", " "), retitledItem(it_, "Saved searches", "Saved searches")]).toEqual([null, null, null]);
  });

  it("leaves a title the user changed since alone", () => {
    const next = retitledItem(item({ id: "a", title: "My own title" }), typed, "Saved searches with alerts");

    expect(next).toBeNull();
  });

  it("leaves one far too long alone", () => {
    const next = retitledItem(item({ id: "a", title: typed }), typed, "x".repeat(121));

    expect(next).toBeNull();
  });
});
