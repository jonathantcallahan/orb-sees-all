import { describe, expect, it } from "vitest";
import {
  completeDays,
  completeWeeks,
  dayLabel,
  formatFull,
  formatShort,
  groupLines,
  latestChange,
  mergeReads,
  metricInterval,
  parseConfig,
  RETRY_MS,
  series,
  sourceDue,
  wantedPeriods,
  weekLabel,
  weekOf,
  type DashboardConfig,
  type DashboardMetric,
  type GroupRead,
  type MetricData,
} from "./dashboard";

const config = (over: Partial<DashboardConfig> = {}): DashboardConfig => ({
  sources: [
    { id: "web", tools: "amplitude", how: "one weekly query", interval: "week" },
    { id: "site", tools: "sentry", how: "a query a day", interval: "day", oneAtATime: true },
  ],
  sections: [
    {
      title: "Store",
      metrics: [
        { id: "revenue", label: "Revenue", unit: "usd", source: "web" },
        { id: "per_visitor", label: "Revenue per visitor", unit: "usd", derive: { divide: ["revenue", "visitors"] } },
      ],
    },
    { title: "Site", metrics: [{ id: "errors", label: "Errors", unit: "count", source: "site", lowerIsBetter: true }] },
  ],
  helpers: [{ id: "visitors", label: "Visitors", unit: "count", source: "web" }],
  ...over,
});

const data = (points: Record<string, Record<string, number | null>>): Record<string, MetricData> =>
  Object.fromEntries(Object.entries(points).map(([id, p]) => [id, { points: p, read_at: "2026-12-01T00:00:00Z" }]));

// A daily metric split by route, and one by error type, read with their groups.
const byRoute: DashboardMetric = { id: "slow", label: "Slow", unit: "ms", source: "site", breakdown: { by: "route", read: "each route's p95" } };
const byType: DashboardMetric = { id: "errors", label: "Errors", unit: "count", source: "site", breakdown: { by: "error type", read: "each type's count" } };
const withGroups = (id: string, points: Record<string, number | null>, groups: Record<string, GroupRead[]>): Record<string, MetricData> => ({
  [id]: { points, groups, read_at: "2026-12-01T00:00:00Z" },
});
const g = (...pairs: [string, number][]): GroupRead[] => pairs.map(([name, value]) => ({ name, value }));

// A Friday.
const NOW = new Date("2026-12-04T16:00:00Z");

describe("weeks and days", () => {
  it("start weeks on the Monday, in UTC", () => {
    expect(weekOf(new Date("2026-12-06T23:59:00Z"))).toBe("2026-11-30");
  });

  it("are the complete weeks before now, oldest first", () => {
    expect(completeWeeks(NOW, 3)).toEqual(["2026-11-09", "2026-11-16", "2026-11-23"]);
  });

  it("are the complete days before now, oldest first", () => {
    expect(completeDays(NOW, 2)).toEqual(["2026-12-02", "2026-12-03"]);
  });

  it("read as their days", () => {
    expect([weekLabel("2026-11-23"), weekLabel("2026-11-30"), dayLabel("2026-12-03")]).toEqual(["Nov 23 – 29", "Nov 30 – Dec 6", "Thu, Dec 3"]);
  });

  it("are a metric's source's, or for one worked out, its first part's", () => {
    const c = config();

    expect([metricInterval(c, c.sections[1].metrics[0]), metricInterval(c, c.sections[0].metrics[1])]).toEqual(["day", "week"]);
  });
});

describe("a metric's numbers", () => {
  const revenue = config().sections[0].metrics[0];
  const perVisitor = config().sections[0].metrics[1];

  it("are what was read, with gaps where nothing was", () => {
    expect(series(revenue, data({ revenue: { "2026-11-16": 10 } }), ["2026-11-16", "2026-11-23"])).toEqual([10, null]);
  });

  it("are worked out from two others when it divides them", () => {
    const kept = data({ revenue: { a: 100, b: 50, c: 5 }, visitors: { a: 20, b: 0 } });

    expect(series(perVisitor, kept, ["a", "b", "c"])).toEqual([5, null, null]);
  });
});

describe("what a refresh asks for", () => {
  const days = ["2026-12-01", "2026-12-02", "2026-12-03"];
  const site = config().sources[1];
  const errors: DashboardMetric[] = [config().sections[1].metrics[0]];

  it("is all of it from a source that reads it at once", () => {
    expect(wantedPeriods(config().sources[0], errors, data({ errors: { "2026-12-03": 1 } }), days, false)).toEqual(days);
  });

  it("is what's missing from a source read one at a time", () => {
    const kept = data({ errors: { "2026-12-01": null, "2026-12-02": null, "2026-12-03": 4 } });

    // An old day known to have nothing isn't asked again; a recent one is.
    expect(wantedPeriods(site, errors, kept, days, false)).toEqual(["2026-12-02"]);
  });

  it("is all of it when the refresh was asked for", () => {
    expect(wantedPeriods(site, errors, data({ errors: { "2026-12-01": 1, "2026-12-02": 2, "2026-12-03": 3 } }), days, true)).toEqual(days);
  });

  it("is, for a split metric, the days whose groups were never read", () => {
    const kept = withGroups("slow", { "2026-12-01": 1, "2026-12-02": 2, "2026-12-03": 3 }, { "2026-12-01": [], "2026-12-03": g(["GET /", 3]) });

    expect(wantedPeriods(site, [byRoute], kept, days, false)).toEqual(["2026-12-02"]);
  });
});

describe("keeping what a run read", () => {
  const metrics = [config().sections[0].metrics[0]];

  it("takes what was asked for, and never lets an empty number replace one", () => {
    const kept = data({ revenue: { "2026-11-16": 7 } });

    const out = mergeReads(
      kept,
      [{ id: "revenue", link: "https://example.com/q", points: [{ date: "2026-11-16", value: null }, { date: "2026-11-23", value: 9 }, { date: "2020-01-06", value: 1 }] }],
      metrics,
      ["2026-11-16", "2026-11-23"],
      NOW,
    );

    expect(out.revenue.points).toEqual({ "2026-11-16": 7, "2026-11-23": 9 });
  });

  it("keeps a split metric's groups a day at a time, never letting an empty list replace one", () => {
    const kept = withGroups("errors", { "2026-12-02": 5 }, { "2026-12-01": g(["TypeError", 4]), "2026-12-02": g(["TypeError", 3]) });

    const out = mergeReads(
      kept,
      [
        {
          id: "errors",
          link: null,
          points: [],
          groups: [
            { date: "2026-12-02", top: [] },
            { date: "2026-12-03", top: [{ name: " Error ", value: 2 }, { name: "Odd", value: null }, ...g(["A", 1], ["B", 1], ["C", 1], ["D", 1])] },
          ],
        },
      ],
      [byType],
      ["2026-12-02", "2026-12-03"],
      NOW,
    );

    expect(out.errors.groups).toEqual({ "2026-12-01": g(["TypeError", 4]), "2026-12-02": g(["TypeError", 3]), "2026-12-03": g(["Error", 2], ["A", 1], ["B", 1], ["C", 1]) });
  });

  it("leaves out metrics the source doesn't read", () => {
    expect(mergeReads({}, [{ id: "made_up", link: null, points: [{ date: "2026-11-23", value: 1 }] }], metrics, ["2026-11-23"], NOW)).toEqual({});
  });
});

describe("whether a source is due a refresh", () => {
  const [web, site] = config().sources;

  it("is when one of its metrics has no number for its latest week", () => {
    expect(sourceDue(config(), web, data({ revenue: { "2026-11-23": 1 } }), NOW, null)).toBe(true);
  });

  it("isn't when its latest week is all in", () => {
    expect(sourceDue(config(), web, data({ revenue: { "2026-11-23": 1 }, visitors: { "2026-11-23": 1 } }), NOW, null)).toBe(false);
  });

  it("is, for a daily one, when yesterday isn't in", () => {
    expect(sourceDue(config(), site, data({ errors: { "2026-12-02": 1 } }), NOW, null)).toBe(true);
  });

  it("is when a split metric's groups weren't read for yesterday", () => {
    const split = config({ sections: [{ title: "Site", metrics: [byType] }] });

    expect(sourceDue(split, site, withGroups("errors", { "2026-12-03": 1 }, { "2026-12-02": [] }), NOW, null)).toBe(true);
  });

  it("waits a while after a try that came back without it", () => {
    expect(sourceDue(config(), site, {}, NOW, NOW.getTime() - RETRY_MS / 2)).toBe(false);
  });
});

describe("a split metric's lines", () => {
  const days = ["2026-12-01", "2026-12-02", "2026-12-03"];

  it("are its biggest groups, by how often and how high each was listed", () => {
    const kept = withGroups("slow", {}, { "2026-12-01": g(["B", 1], ["A", 2]), "2026-12-02": g(["A", 3], ["B", 4]), "2026-12-03": g(["A", 5], ["E", 6]) });

    expect(groupLines({ ...byRoute }, kept, days)?.map((l) => [l.name, l.values])).toEqual([
      ["A", [2, 3, 5]],
      ["B", [1, 4, null]],
      ["E", [null, null, 6]],
    ]);
  });

  it("show none for a group a day didn't list, unless the split says that means none", () => {
    const kept = withGroups("slow", {}, { "2026-12-01": g(["A", 0.2]), "2026-12-03": [] });

    expect(groupLines({ ...byRoute, breakdown: { by: "route", read: "", absentIsZero: true } }, kept, days)?.[0].values).toEqual([0.2, null, 0]);
  });

  it("for a count, are one fewer, and the rest as Other", () => {
    const groups = { "2026-12-01": g(["A", 50], ["B", 20], ["C", 10], ["D", 5]), "2026-12-02": g(["A", 40], ["B", 30], ["C", 10], ["D", 5]) };

    const lines = groupLines(byType, withGroups("errors", { "2026-12-01": 100, "2026-12-02": 90, "2026-12-03": 80 }, groups), days);

    expect(lines?.map((l) => [l.name, l.values, !!l.other])).toEqual([
      ["A", [50, 40, null], false],
      ["B", [20, 30, null], false],
      ["C", [10, 10, null], false],
      ["Other", [20, 10, null], true],
    ]);
  });

  it("are null for a metric that isn't split, or whose groups weren't read", () => {
    expect([groupLines({ ...byRoute, breakdown: undefined }, withGroups("slow", {}, { "2026-12-01": g(["A", 1]) }), days), groupLines(byRoute, {}, days)]).toEqual([null, null]);
  });
});

describe("numbers", () => {
  it("read short on a card", () => {
    expect([formatShort(955844.55, "usd"), formatShort(4.85, "usd"), formatShort(0.017, "percent"), formatShort(2104, "ms"), formatShort(441895, "count"), formatShort(null, "count")]).toEqual([
      "$956K",
      "$4.85",
      "1.70%",
      "2.1 s",
      "442K",
      "—",
    ]);
  });

  it("read in full in a tooltip", () => {
    expect([formatFull(955844.55, "usd"), formatFull(6.77, "days"), formatFull(null, "ms")]).toEqual(["$955,845", "6.77 days", "No data"]);
  });

  it("change from the one before", () => {
    expect([latestChange([null, 100, 110]), latestChange([100, null]), latestChange([0, 5]), latestChange([0, 0])]).toEqual([0.1, null, null, 0]);
  });
});

describe("a setup as kept", () => {
  it("is read, weekly and with no helpers unless it says otherwise", () => {
    const { helpers, ...rest } = config();

    const parsed = parseConfig({ ...rest, sources: [{ id: "web", tools: "amplitude", how: "q" }] });

    expect([parsed?.helpers, parsed?.sources[0].interval]).toEqual([[], "week"]);
  });

  it("is null when it isn't one", () => {
    expect(parseConfig({ sections: "no" })).toBeNull();
  });

  it("drops a split it can't read, and keeps the rest", () => {
    const parsed = parseConfig(config({ sections: [{ title: "Site", metrics: [{ ...byType, breakdown: { by: "" } as never }] }] }));

    expect(parsed?.sections[0].metrics[0]).toMatchObject({ id: "errors", breakdown: undefined });
  });
});
