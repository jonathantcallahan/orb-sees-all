import { describe, expect, it } from "vitest";
import { parseConfig, type DashboardConfig, type MetricData } from "./dashboard";
import { chartChatKey, DASHBOARD_CHAT, dashboardChatPrompt, dashboardChatSubject, dashboardChatText } from "./dashboardChat";

const config = parseConfig({
  title: "Store KPIs",
  sources: [
    { id: "web", tools: "amplitude", how: "the store funnel, weekly", interval: "week" },
    { id: "site", tools: "sentry", how: "errors by day", interval: "day" },
  ],
  sections: [
    {
      title: "Store",
      metrics: [
        { id: "revenue", label: "Revenue", unit: "usd", source: "web" },
        { id: "per_buyer", label: "Revenue per buyer", unit: "usd", derive: { divide: ["revenue", "buyers"] } },
      ],
    },
    { title: "Site", metrics: [{ id: "errors", label: "Errors", unit: "count", source: "site", lowerIsBetter: true }] },
  ],
  helpers: [{ id: "buyers", label: "Buyers", unit: "count", source: "web" }],
}) as DashboardConfig;

const read = (points: Record<string, number>): MetricData => ({ points, link: "https://example.com/q", read_at: "2026-12-01T00:00:00Z" });
const data = {
  revenue: read({ "2026-11-16": 900, "2026-11-23": 1000 }),
  buyers: read({ "2026-11-16": 10, "2026-11-23": 20 }),
  errors: read({ "2026-12-02": 40, "2026-12-03": 30 }),
};
// A Friday.
const NOW = new Date("2026-12-04T16:00:00Z");

describe("the Dashboard's chats", () => {
  it("say what they're about from their keys", () => {
    expect([dashboardChatSubject(DASHBOARD_CHAT), dashboardChatSubject(chartChatKey("revenue")), dashboardChatSubject(chartChatKey("")), dashboardChatSubject("global:1764000000000")]).toEqual([
      { kind: "dashboard" },
      { kind: "chart", id: "revenue" },
      null,
      null,
    ]);
  });

  it("are Mochi chats", () => {
    expect([DASHBOARD_CHAT, chartChatKey("revenue")].every((k) => k.startsWith("global:"))).toBe(true);
  });

  it("are told every chart's numbers, and how each source is read, for the whole dashboard", () => {
    const text = dashboardChatText({ kind: "dashboard" }, config, data, NOW)!;

    expect(text).toContain("Revenue [revenue] (weekly, US dollars, from web)");
    expect(text).toContain("Latest, Thu, Dec 3: 30 (down 25.0% from the day before)");
    expect(text).toContain("2026-11-23 $1,000");
    expect(text).toContain("- site: errors by day");
  });

  it("are told one chart in full, what it's worked out from, and the others' latest, for a chart", () => {
    const text = dashboardChatText({ kind: "chart", id: "per_buyer" }, config, data, NOW)!;

    expect(text).toMatch(/The chart we're talking about:\nRevenue per buyer \[per_buyer\] \(weekly, US dollars, worked out: revenue ÷ buyers\)/);
    expect(text).toContain("What it's worked out from:\nRevenue [revenue]");
    expect(text).not.toContain("2026-12-02 40");
    expect(text).not.toContain("- site:");
  });

  it("are told a split chart's groups, day by day for its own chat and the latest for another chart's", () => {
    const split = parseConfig({
      ...config,
      sections: [config.sections[0], { title: "Site", metrics: [{ id: "errors", label: "Errors", unit: "count", source: "site", breakdown: { by: "error type", read: "each type's count" } }] }],
    })!;
    const kept = { ...data, errors: { ...data.errors, groups: { "2026-12-02": [{ name: "TypeError", value: 30 }], "2026-12-03": [{ name: "TypeError", value: 25 }] } } };

    const [chart, all] = [dashboardChatText({ kind: "chart", id: "errors" }, split, kept, NOW)!, dashboardChatText({ kind: "chart", id: "revenue" }, split, kept, NOW)!];

    expect(chart).toContain("Split by error type (the biggest, and the rest as Other), by day, oldest first:\n    TypeError:");
    expect(chart).toContain("2026-12-02 30; 2026-12-03 25");
    expect(chart).toContain("How each error type is read: each type's count");
    expect(all).toContain("By error type (the rest as Other), Thu, Dec 3: TypeError 25; Other 5");
  });

  it("have nothing to say about a chart that isn't on the dashboard, or with no dashboard", () => {
    expect([dashboardChatText({ kind: "chart", id: "made_up" }, config, data, NOW), dashboardChatText({ kind: "dashboard" }, null, data, NOW)]).toEqual([null, null]);
  });

  it("open with the chart they're about and my first message", () => {
    const prompt = dashboardChatPrompt(chartChatKey("revenue"), { kind: "chart", id: "revenue", label: "Revenue" }, "Why did it drop?");

    expect(prompt).toContain("one chart on my Dashboard, Revenue");
    expect(prompt.trimEnd().endsWith("My message: Why did it drop?")).toBe(true);
  });
});
