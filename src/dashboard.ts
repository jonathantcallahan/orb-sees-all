/**
 * The Dashboard area's numbers: a set of metrics in sections, each read week by week or day by day
 * from Amplitude, Sentry or BigQuery (through U-Know) by a background run, and shown as the latest
 * week's or day's value with the trailing ones as a line (see DashboardArea). What the dashboard holds,
 * and how each number is read, is the user's own setup, kept in Mochi's database and nowhere else;
 * this file only knows its shape.
 *
 * Weeks run Monday to Sunday, UTC, and are named by their Monday ("2026-11-23"); days run midnight to
 * midnight, UTC, and are named by their date. Only complete weeks and days are read and shown.
 */

import { z } from "zod";

/** How many complete weeks a weekly metric shows. */
export const WEEKS = 24;

/** How many complete days a daily metric shows. */
export const DAYS = 30;

/** How long after a refresh that left the latest week or day unread the next can try again (the data may lag). */
export const RETRY_MS = 6 * 60 * 60_000;

/** A week or day whose number came back empty is read again while it's one of the latest two. */
const RECENT = 2;

/** The most weeks or days kept for a metric: older ones are dropped. */
const KEEP = 120;

const DAY_MS = 24 * 60 * 60_000;

/** The most groups a metric split by something is read and shown with, the biggest first. */
export const GROUPS = 4;

/** What a number is: a fraction shown as a percent, dollars, a count, days, milliseconds, or a plain number. */
export const Unit = z.enum(["percent", "usd", "count", "days", "ms", "number"]);
export type Unit = z.infer<typeof Unit>;

/** How often a source's numbers are: one a week, or one a day. */
export type Interval = "week" | "day";

/** Units whose numbers add up, so a metric's groups and the rest (Other) make up its total. */
const ADDITIVE = new Set<Unit>(["count", "usd"]);

/** A metric also read for each of its biggest groups (error types, pages, routes), shown as a line each. */
const Breakdown = z.object({
  /** What its groups are, for the legend: "error type", "page", "route". */
  by: z.string().min(1),
  /** How its source reads each group's number for a week or day, for the run. */
  read: z.string(),
  /** A group missing from a week or day that was read had none (failed requests by route), rather than too few to list. */
  absentIsZero: z.boolean().optional(),
});
export type Breakdown = z.infer<typeof Breakdown>;

const Metric = z.object({
  id: z.string().min(1),
  label: z.string(),
  unit: Unit.catch("number"),
  /** The source that reads it (see Source), unless it's worked out from other metrics. */
  source: z.string().optional(),
  /** How its source reads it, for the run. */
  read: z.string().optional(),
  /** Worked out from two other metrics, week by week: the first divided by the second. */
  derive: z.object({ divide: z.tuple([z.string(), z.string()]) }).optional(),
  /** What it is, in a sentence, for its card. */
  about: z.string().optional(),
  /** Whether a fall is good news (time in a queue, errors, page load). */
  lowerIsBetter: z.boolean().optional(),
  /** Also read for its biggest groups. One that can't be read is left out, rather than losing the whole setup. */
  breakdown: Breakdown.optional().catch(undefined),
});
export type DashboardMetric = z.infer<typeof Metric>;

/** Where numbers come from, and the run's instructions for reading them there. */
const Source = z.object({
  id: z.string().min(1),
  tools: z.enum(["amplitude", "sentry", "uknow"]),
  how: z.string(),
  /** A number a week (the default) or a day. */
  interval: z.enum(["week", "day"]).catch("week").default("week"),
  /** Read a week or day at a time: a refresh asks only for those still missing. Otherwise every one, each time. */
  oneAtATime: z.boolean().optional(),
  /** At most 100, so a config can't run a source without end. */
  maxTurns: z.number().int().positive().max(100).optional(),
});
export type DashboardSource = z.infer<typeof Source>;

export const DashboardConfig = z.object({
  title: z.string().optional(),
  sources: z.array(Source),
  sections: z.array(z.object({ title: z.string(), metrics: z.array(Metric) })),
  /** Metrics read only to work others out (paying buyers, for revenue per paying user), not shown. */
  helpers: z.array(Metric).default([]),
});
export type DashboardConfig = z.infer<typeof DashboardConfig>;

/** One of a metric's groups for a week or day, as read. */
export interface GroupRead {
  name: string;
  value: number | null;
}

/**
 * What's kept of a metric's reads: its number each week or day (null when its source had none), and
 * where to see it. For a metric split by something, each week's or day's biggest groups, biggest first
 * (an empty list when it had none).
 */
export interface MetricData {
  points: Record<string, number | null>;
  groups?: Record<string, GroupRead[]>;
  link?: string | null;
  read_at: string;
}

/** The setup as kept, or null when there isn't one or it can't be read. */
export function parseConfig(value: unknown): DashboardConfig | null {
  const parsed = DashboardConfig.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/** Every metric, shown and helper, in order. */
export function allMetrics(config: DashboardConfig): DashboardMetric[] {
  return [...config.sections.flatMap((s) => s.metrics), ...config.helpers];
}

const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const startOfDay = (at: Date) => Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate());

/** The Monday (UTC) starting the week `at` is in. */
export function weekOf(at: Date): string {
  return isoDay(startOfDay(at) - ((at.getUTCDay() + 6) % 7) * DAY_MS);
}

/** The last `n` complete weeks before `now`, by their Mondays, oldest first. */
export function completeWeeks(now: Date, n = WEEKS): string[] {
  const thisWeek = Date.parse(`${weekOf(now)}T00:00:00Z`);
  return Array.from({ length: n }, (_, i) => isoDay(thisWeek - (n - i) * 7 * DAY_MS));
}

/** The last `n` complete days before `now` (UTC), oldest first. */
export function completeDays(now: Date, n = DAYS): string[] {
  const today = startOfDay(now);
  return Array.from({ length: n }, (_, i) => isoDay(today - (n - i) * DAY_MS));
}

/** The complete weeks or days a metric of this interval shows, oldest first. */
export const periods = (interval: Interval, now: Date) => (interval === "day" ? completeDays(now) : completeWeeks(now));

/** A week's Sunday, from its Monday. */
export const weekEnd = (week: string) => isoDay(Date.parse(`${week}T00:00:00Z`) + 6 * DAY_MS);

/** How often a metric's numbers are: its source's, or for one worked out, the first it's worked out from's. */
export function metricInterval(config: DashboardConfig, metric: DashboardMetric): Interval {
  const sourceId = metric.derive ? allMetrics(config).find((m) => m.id === metric.derive!.divide[0])?.source : metric.source;
  return config.sources.find((s) => s.id === sourceId)?.interval ?? "week";
}

const hasNumber = (data: MetricData | undefined, at: string) => typeof data?.points[at] === "number";

/** Whether a split metric's groups were never read for a week or day. */
const groupsUnread = (metric: DashboardMetric, data: MetricData | undefined, at: string) => !!metric.breakdown && !metric.derive && !(at in (data?.groups ?? {}));

/** A metric's number for each week or day (null where there's none), read or worked out. */
export function series(metric: DashboardMetric, data: Record<string, MetricData>, at: string[]): (number | null)[] {
  if (metric.derive) {
    const [a, b] = metric.derive.divide;
    return at.map((w) => {
      const top = data[a]?.points[w];
      const bottom = data[b]?.points[w];
      return typeof top === "number" && typeof bottom === "number" && bottom !== 0 ? top / bottom : null;
    });
  }
  return at.map((w) => data[metric.id]?.points[w] ?? null);
}

/** The metrics a source reads. */
export function sourceMetrics(config: DashboardConfig, source: string): DashboardMetric[] {
  return allMetrics(config).filter((m) => !m.derive && m.source === source);
}

/**
 * The weeks or days a refresh asks a source for: all of them, when it reads them all at once or the
 * refresh was asked for; otherwise those any of its metrics has no number for, and hasn't been told
 * there's none (a recent one is asked again, as its data may have been late), or a split one's groups
 * were never read for.
 */
export function wantedPeriods(source: DashboardSource, metrics: DashboardMetric[], data: Record<string, MetricData>, at: string[], force: boolean): string[] {
  if (!source.oneAtATime || force) return at;
  const recent = new Set(at.slice(-RECENT));
  return at.filter((w) =>
    metrics.some((m) => (!hasNumber(data[m.id], w) && (recent.has(w) || !(w in (data[m.id]?.points ?? {})))) || groupsUnread(m, data[m.id], w)),
  );
}

/** One metric as a run read it: a number for each week (by its Monday) or day, and for one split by something, its groups. */
export interface MetricRead {
  id: string;
  points: { date: string; value: number | null }[];
  groups?: { date: string; top: GroupRead[] }[];
  link: string | null;
}

const finite = (v: number | null | undefined) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/**
 * What's kept after a run: each of the source's metrics with the weeks or days it read. A number
 * replaces what was there; an empty one never replaces a number. Groups are kept the same way, a
 * week's or day's list at a time. Those it wasn't asked for, and metrics it doesn't read, are left
 * out; only the latest KEEP are kept.
 */
export function mergeReads(
  data: Record<string, MetricData>,
  reads: MetricRead[],
  metrics: DashboardMetric[],
  asked: string[],
  now: Date,
): Record<string, MetricData> {
  const ids = new Set(metrics.map((m) => m.id));
  const wanted = new Set(asked);
  const out: Record<string, MetricData> = {};
  for (const read of reads) {
    if (!ids.has(read.id)) continue;
    const before = out[read.id] ?? data[read.id];
    const points = { ...(before?.points ?? {}) };
    for (const p of read.points) {
      if (!wanted.has(p.date)) continue;
      const value = finite(p.value);
      if (value !== null || typeof points[p.date] !== "number") points[p.date] = value;
    }
    const groups = { ...(before?.groups ?? {}) };
    for (const g of read.groups ?? []) {
      if (!wanted.has(g.date)) continue;
      const top = g.top.flatMap((t) => (finite(t.value) === null || !t.name.trim() ? [] : [{ name: t.name.trim(), value: finite(t.value) }])).slice(0, GROUPS);
      if (top.length || !groups[g.date]?.length) groups[g.date] = top;
    }
    const kept = Object.keys(points).sort().slice(-KEEP);
    const keptGroups = Object.keys(groups).sort().slice(-KEEP);
    out[read.id] = {
      points: Object.fromEntries(kept.map((w) => [w, points[w]])),
      ...(keptGroups.length ? { groups: Object.fromEntries(keptGroups.map((w) => [w, groups[w]])) } : {}),
      link: read.link || before?.link || null,
      read_at: now.toISOString(),
    };
  }
  return out;
}

/**
 * Whether a refresh should read a source: one of its metrics has no number (or a split one, no groups)
 * for its latest complete week or day yet, and its last try (if any) was long enough ago that the data
 * may have come in since.
 */
export function sourceDue(config: DashboardConfig, source: DashboardSource, data: Record<string, MetricData>, now: Date, lastTry: number | null): boolean {
  if (lastTry !== null && now.getTime() - lastTry < RETRY_MS) return false;
  const latest = periods(source.interval, now).at(-1)!;
  return sourceMetrics(config, source.id).some((m) => !hasNumber(data[m.id], latest) || groupsUnread(m, data[m.id], latest));
}

/** One of a split metric's lines: a group's number for each week or day shown, or for a total that adds up, the rest. */
export interface GroupLine {
  name: string;
  values: (number | null)[];
  other?: boolean;
}

/**
 * A split metric's groups as lines over the weeks or days shown, or null when it isn't split or none
 * were read. The biggest across them come first (by how often each was listed, and how high); GROUPS
 * of them, or for a total that adds up, one fewer and the rest as Other. A group not listed for a week
 * or day that was read has no number there, or none at all when the split says so.
 */
export function groupLines(metric: DashboardMetric, data: Record<string, MetricData>, at: string[]): GroupLine[] | null {
  if (!metric.breakdown || metric.derive) return null;
  const groups = data[metric.id]?.groups ?? {};
  const score = new Map<string, number>();
  for (const w of at) (groups[w] ?? []).forEach((g, i) => score.set(g.name, (score.get(g.name) ?? 0) + GROUPS - i));
  if (!score.size) return null;
  const rest = ADDITIVE.has(metric.unit);
  const names = [...score]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, rest ? GROUPS - 1 : GROUPS)
    .map(([name]) => name);
  const zero = !!metric.breakdown.absentIsZero;
  const lines: GroupLine[] = names.map((name) => ({
    name,
    values: at.map((w) => {
      const list = groups[w];
      if (!list) return null;
      return list.find((g) => g.name === name)?.value ?? (zero ? 0 : null);
    }),
  }));
  if (rest) {
    const total = series(metric, data, at);
    const other = at.map((w, i) => (total[i] === null || !groups[w] ? null : Math.max(0, total[i]! - lines.reduce((sum, l) => sum + (l.values[i] ?? 0), 0))));
    if (other.some((v) => v !== null)) lines.push({ name: "Other", values: other, other: true });
  }
  return lines;
}

/** The change from the one before last to the last, as a fraction of the earlier (none from nothing to nothing), or null. */
export function latestChange(values: (number | null)[]): number | null {
  const [before, last] = values.slice(-2);
  if (typeof before !== "number" || typeof last !== "number") return null;
  if (before === 0) return last === 0 ? 0 : null;
  return (last - before) / Math.abs(before);
}

/** The average of those that have a number, or null. */
export function average(values: (number | null)[]): number | null {
  const nums = values.filter((v): v is number => typeof v === "number");
  return nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : null;
}

const compact = (v: number, digits: number) => {
  const abs = Math.abs(v);
  if (abs >= 1e9) return `${(v / 1e9).toFixed(digits)}B`;
  if (abs >= 1e6) return `${(v / 1e6).toFixed(digits)}M`;
  if (abs >= 1e4) return `${(v / 1e3).toFixed(abs >= 1e5 ? 0 : 1)}K`;
  return Math.round(v).toLocaleString("en-US");
};

/** A number short, for a card's headline and its chart's scale: "$956K", "1.70%", "2.1 s", "442K". */
export function formatShort(v: number | null, unit: Unit): string {
  if (v === null) return "—";
  switch (unit) {
    case "percent": {
      const pct = v * 100;
      return `${pct.toFixed(Math.abs(pct) < 10 ? 2 : 1)}%`;
    }
    case "usd":
      return Math.abs(v) < 1000 ? `$${v.toFixed(Math.abs(v) < 100 ? 2 : 0)}` : `$${compact(v, 2)}`;
    case "count":
      return compact(v, 2);
    case "days":
      return `${v.toFixed(1)} days`;
    case "ms":
      return Math.abs(v) >= 1000 ? `${(v / 1000).toFixed(1)} s` : `${Math.round(v)} ms`;
    default:
      return Math.abs(v) >= 1e4 ? compact(v, 2) : v.toLocaleString("en-US", { maximumFractionDigits: 2 });
  }
}

/** A number in full, for a tooltip: "$955,845", "1.70%", "2,104 ms", "441,895". */
export function formatFull(v: number | null, unit: Unit): string {
  if (v === null) return "No data";
  switch (unit) {
    case "percent":
      return `${(v * 100).toFixed(2)}%`;
    case "usd":
      return `$${v.toLocaleString("en-US", { minimumFractionDigits: Math.abs(v) < 100 ? 2 : 0, maximumFractionDigits: Math.abs(v) < 100 ? 2 : 0 })}`;
    case "count":
      return Math.round(v).toLocaleString("en-US");
    case "days":
      return `${v.toFixed(2)} days`;
    case "ms":
      return `${Math.round(v).toLocaleString("en-US")} ms`;
    default:
      return v.toLocaleString("en-US", { maximumFractionDigits: 2 });
  }
}

const month = (d: Date) => d.toLocaleString("en-US", { month: "short", timeZone: "UTC" });

/** A week as a short span: "Nov 23 – 29", or "Nov 30 – Dec 6" across months. */
export function weekLabel(week: string): string {
  const start = new Date(`${week}T00:00:00Z`);
  const end = new Date(`${weekEnd(week)}T00:00:00Z`);
  return start.getUTCMonth() === end.getUTCMonth()
    ? `${month(start)} ${start.getUTCDate()} – ${end.getUTCDate()}`
    : `${month(start)} ${start.getUTCDate()} – ${month(end)} ${end.getUTCDate()}`;
}

/** A day with its weekday: "Thu, Dec 3". */
export function dayLabel(day: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  return `${d.toLocaleString("en-US", { weekday: "short", timeZone: "UTC" })}, ${month(d)} ${d.getUTCDate()}`;
}

/** A week or a day, as its tooltip names it. */
export const periodLabel = (at: string, interval: Interval) => (interval === "day" ? dayLabel(at) : weekLabel(at));
