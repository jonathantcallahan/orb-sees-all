import { describe, expect, it } from "vitest";
import {
  completeDays,
  completeWeeks,
  dayLabel,
  formatFull,
  formatShort,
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

  it("waits a while after a try that came back without it", () => {
    expect(sourceDue(config(), site, {}, NOW, NOW.getTime() - RETRY_MS / 2)).toBe(false);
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
});
