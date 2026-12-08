/**
 * The Dashboard area's chats: the area's own, about all its numbers, and one about each chart. Each is
 * a Mochi chat (its key starts like the Mochi chat's, so it's treated as one: the planner's context,
 * and changes proposed as cards) told each turn what the Dashboard shows, and how each number is read,
 * so it can look further in Amplitude, Sentry and BigQuery.
 */

import {
  allMetrics,
  groupLines,
  latestChange,
  metricInterval,
  periodLabel,
  periods,
  series,
  formatFull,
  type DashboardConfig,
  type DashboardMetric,
  type MetricData,
} from "./dashboard";
import { globalActionDocs, globalTaskRules, sessionMarker } from "./openInClaude";

export const DASHBOARD_CHAT = "global:dashboard";
export const CHART_CHAT = "global:dashboard-chart:";

/** What a Dashboard chat is about: all of it, or one chart. */
export type DashboardChatAbout = { kind: "dashboard" } | { kind: "chart"; id: string; label: string };

/** A chart's chat, by its metric's id. */
export const chartChatKey = (id: string) => `${CHART_CHAT}${id}`;

/** What a chat is about, from its key: the Dashboard, one of its charts, or neither. */
export function dashboardChatSubject(key: string): { kind: "dashboard" } | { kind: "chart"; id: string } | null {
  if (key === DASHBOARD_CHAT) return { kind: "dashboard" };
  if (key.startsWith(CHART_CHAT) && key.length > CHART_CHAT.length) return { kind: "chart", id: key.slice(CHART_CHAT.length) };
  return null;
}

const UNIT_WORDS: Record<DashboardMetric["unit"], string> = {
  percent: "a rate",
  usd: "US dollars",
  count: "a count",
  days: "days",
  ms: "milliseconds",
  number: "a number",
};

/** A metric as the chat reads it: what it is, its latest and its change, and with `every`, each week's or day's number. */
function metricText(config: DashboardConfig, m: DashboardMetric, data: Record<string, MetricData>, now: Date, every: boolean): string {
  const interval = metricInterval(config, m);
  const at = periods(interval, now);
  const values = series(m, data, at);
  const change = latestChange(values);
  const source = m.derive ? `worked out: ${m.derive.divide[0]} ÷ ${m.derive.divide[1]}` : `from ${m.source}`;
  const lines = [`${m.label} [${m.id}] (${interval === "day" ? "daily" : "weekly"}, ${UNIT_WORDS[m.unit]}, ${source}${m.lowerIsBetter ? "; lower is better" : ""})${m.about ? `: ${m.about}` : ""}`];
  lines.push(
    `  Latest, ${periodLabel(at[at.length - 1], interval)}: ${formatFull(values[values.length - 1], m.unit)}${change === null ? "" : ` (${change >= 0 ? "up" : "down"} ${Math.abs(change * 100).toFixed(1)}% from the ${interval} before)`}`,
  );
  if (every) lines.push(`  By ${interval}, oldest first: ${at.map((d, i) => `${d} ${formatFull(values[i], m.unit)}`).join("; ")}`);
  const groups = groupLines(m, data, at);
  if (groups && m.breakdown) {
    const rest = groups.some((g) => g.other) ? ", and the rest as Other" : "";
    if (every) {
      lines.push(`  Split by ${m.breakdown.by} (the biggest${rest}), by ${interval}, oldest first:`);
      for (const g of groups) lines.push(`    ${g.name}: ${at.map((d, i) => `${d} ${formatFull(g.values[i], m.unit)}`).join("; ")}`);
    } else {
      lines.push(`  By ${m.breakdown.by}${rest ? " (the rest as Other)" : ""}, ${periodLabel(at[at.length - 1], interval)}: ${groups.map((g) => `${g.name} ${formatFull(g.values[g.values.length - 1], m.unit)}`).join("; ")}`);
    }
  }
  const link = m.derive ? data[m.derive.divide[0]]?.link : data[m.id]?.link;
  if (link) lines.push(`  Where to see it: ${link}`);
  if (m.read) lines.push(`  How it's read: ${m.read}`);
  if (m.breakdown) lines.push(`  How each ${m.breakdown.by} is read: ${m.breakdown.read}`);
  return lines.join("\n");
}

/**
 * What the Dashboard shows, for its chats each turn: every chart with each of its numbers for the
 * Dashboard's own chat; for a chart's, that chart in full and the others' latest. Then how each source
 * is read, so the chat can look further. Null when there's no dashboard set up, or no such chart.
 */
export function dashboardChatText(subject: { kind: "dashboard" } | { kind: "chart"; id: string }, config: DashboardConfig | null, data: Record<string, MetricData>, now: Date): string | null {
  if (!config) return null;
  const chart = subject.kind === "chart" ? allMetrics(config).find((m) => m.id === subject.id) : null;
  if (subject.kind === "chart" && !chart) return null;
  const parts = [`What my Dashboard (${config.title ?? "Dashboard"}) shows now. Weeks run Monday to Sunday, days midnight to midnight, UTC; only complete ones are shown.`];
  if (chart) {
    parts.push(`The chart we're talking about:\n${metricText(config, chart, data, now, true)}`);
    // What a worked-out chart is worked out from.
    const inputs = chart.derive ? allMetrics(config).filter((m) => chart.derive!.divide.includes(m.id)) : [];
    if (inputs.length) parts.push(`What it's worked out from:\n${inputs.map((m) => metricText(config, m, data, now, true)).join("\n")}`);
  }
  for (const section of config.sections) {
    const others = section.metrics.filter((m) => m.id !== chart?.id);
    if (others.length) parts.push(`${section.title}:\n${others.map((m) => metricText(config, m, data, now, !chart)).join("\n")}`);
  }
  if (!chart && config.helpers.length) parts.push(`Read only to work others out:\n${config.helpers.map((m) => metricText(config, m, data, now, true)).join("\n")}`);
  const used = new Set(chart ? [chart, ...allMetrics(config).filter((m) => chart.derive?.divide.includes(m.id))].map((m) => m.source) : allMetrics(config).map((m) => m.source));
  const sources = config.sources.filter((s) => used.has(s.id));
  if (sources.length) parts.push(`How each source is read (to look further, read it yourself the same way):\n${sources.map((s) => `- ${s.id}: ${s.how}`).join("\n")}`);
  return parts.join("\n\n");
}

/** A Dashboard chat's opening prompt, with the user's first message. */
export function dashboardChatPrompt(key: string, about: DashboardChatAbout, firstMessage: string): string {
  const subject =
    about.kind === "dashboard"
      ? "my Dashboard's numbers: what changed, why it might have, what needs my attention, and what to look into"
      : `one chart on my Dashboard, ${about.label}: what it shows, why it moved, what's behind it, and how it's worked out`;
  return [
    sessionMarker(key),
    "",
    `You're the assistant inside my day planner, Mochi. I'm talking to you about ${subject}.`,
    "Each turn, my planner tells you what its Dashboard shows (each chart's numbers week by week or day by day, where each comes from and how it's read), along with everything else it shows. Answer from that first. To look further, read the sources yourself as the planner says each is read (Amplitude, Sentry, and BigQuery through U-Know), and Slack, Jira, email and Drive for what was going on at the time, but keep it brief.",
    "Say where each number you give comes from, and when a change looks like a change in how something is measured rather than in what happened, say so.",
    "You can't change the planner yourself. Propose each change as its own block, which the planner shows me as a card to apply or turn down:",
    "[orb] action",
    '{"type": "...", ...}',
    "[orb] end",
    "The changes you can propose, as JSON:",
    globalActionDocs(),
    globalTaskRules(),
    "Changing what the Dashboard shows, or how a number is read, isn't something you can propose: say what you'd change, and I'll have it changed.",
    "Propose only changes I asked for or would clearly want, and say in a sentence what each does. Don't assume a change happened until my planner lists it as applied. If what I mean is unclear, ask.",
    `My message: ${firstMessage}`,
  ].join("\n");
}
