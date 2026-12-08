import { openUrl } from "@tauri-apps/plugin-opener";
import { useEffect, useState, useSyncExternalStore } from "react";
import {
  average,
  dayLabel,
  formatFull,
  formatShort,
  groupLines,
  latestChange,
  metricInterval,
  periodLabel,
  periods,
  series,
  weekLabel,
  type DashboardConfig,
  type DashboardMetric,
  type GroupLine,
  type Interval,
  type MetricData,
  type Unit,
} from "../dashboard";
import { chartChatKey, DASHBOARD_CHAT, type DashboardChatAbout } from "../dashboardChat";
import * as db from "../db";
import { dataVersion, maybeRefreshDashboard } from "../jobs";
import { InDock } from "./chatDock";
import { DashboardChat } from "./DashboardChat";

/**
 * The Dashboard area: the user's numbers in their sections (see dashboard.ts), a card for each, with
 * the latest week's or day's value, how it moved from the one before, and the trailing weeks or days as
 * a line. Beside them, a chat about them all, or about one chart while its Chat button is on. Opening it
 * reads the sources whose latest numbers aren't all in yet; Refresh's menu reads them all again.
 */
export function DashboardArea() {
  const version = useSyncExternalStore(dataVersion.subscribe, dataVersion.get);
  const [kept, setKept] = useState<{ config: DashboardConfig | null; data: Record<string, MetricData> } | null>(null);
  // The chart whose chat is open in the right column, instead of the Dashboard's own.
  const [chart, setChart] = useState<{ id: string; label: string } | null>(null);
  useEffect(() => {
    let live = true;
    Promise.all([db.getDashboardConfig(), db.getDashboardData()]).then(([config, data]) => live && setKept({ config, data }), () => {});
    return () => {
      live = false;
    };
  }, [version]);
  useEffect(() => {
    maybeRefreshDashboard().catch(() => {});
  }, []);
  if (!kept) return null;
  if (!kept.config) return <DashboardView config={null} data={kept.data} now={new Date()} />;
  const about: DashboardChatAbout = chart ? { kind: "chart", ...chart } : { kind: "dashboard" };
  const key = chart ? chartChatKey(chart.id) : DASHBOARD_CHAT;
  return (
    <div className="detail-split dashboard-split">
      <DashboardView
        config={kept.config}
        data={kept.data}
        now={new Date()}
        chat={chart?.id ?? null}
        onChat={(m) => setChart(chart?.id === m.id ? null : { id: m.id, label: m.label })}
      />
      <section className="detail-pane chat-dock">
        <InDock>
          <DashboardChat key={key} chatKey={key} about={about} title={kept.config.title ?? "Dashboard"} onClose={chart ? () => setChart(null) : undefined} />
        </InDock>
      </section>
    </div>
  );
}

/**
 * The dashboard as set up and read so far: its sections of cards, or a line saying there's none set up.
 * With `onChat`, each card has a Chat button, on for the chart whose chat is open (`chat`).
 */
export function DashboardView({
  config,
  data,
  now,
  chat = null,
  onChat,
}: {
  config: DashboardConfig | null;
  data: Record<string, MetricData>;
  now: Date;
  chat?: string | null;
  onChat?: (metric: DashboardMetric) => void;
}) {
  // Once the cards have scrolled under the title, a line sets it off from them, as the chat's title has.
  const [scrolled, setScrolled] = useState(false);
  if (!config) {
    return (
      <section className="column detail-pane dashboard-area">
        <header className="column-header">
          <h2>Dashboard</h2>
        </header>
        <p className="muted small">No dashboard is set up yet.</p>
      </section>
    );
  }
  const timeline = { week: periods("week", now), day: periods("day", now) };
  // How often a set of numbers is, and which is the latest: said once in the header when every chart is
  // the same, else under each section's title.
  const note = (interval: Interval) =>
    interval === "day" ? `Daily, last ${timeline.day.length} days · yesterday ${dayLabel(timeline.day.at(-1)!)}` : `Weekly, last ${timeline.week.length} weeks · last week ${weekLabel(timeline.week.at(-1)!)}`;
  const only = (metrics: DashboardMetric[]) => {
    const intervals = new Set(metrics.map((m) => metricInterval(config, m)));
    return intervals.size === 1 ? [...intervals][0] : null;
  };
  const everywhere = only(config.sections.flatMap((s) => s.metrics));
  return (
    <section className="column detail-pane dashboard-area" onScroll={(e) => setScrolled(e.currentTarget.scrollTop > 0)}>
      <header className={`column-header dash-head${scrolled ? " scrolled" : ""}`}>
        <div className="title-line">
          <h2>{config.title ?? "Dashboard"}</h2>
          <span className="muted dash-note">
            {everywhere === "day"
              ? `${note("day")} · midnight to midnight, UTC`
              : everywhere === "week"
                ? `${note("week")} · Monday to Sunday, UTC`
                : "Weeks run Monday to Sunday, days midnight to midnight, UTC"}
          </span>
        </div>
      </header>
      {config.sections.map((section) => {
        const interval = everywhere ? null : only(section.metrics);
        return (
          <section key={section.title} className="dash-section" aria-label={section.title}>
            <div className="title-line">
              <h3 className="section-title dash-section-title">{section.title}</h3>
              {interval && <span className="muted small">{note(interval)}</span>}
            </div>
            <div className="dash-grid">
              {section.metrics.map((m) => {
                const interval = metricInterval(config, m);
                const at = timeline[interval];
                return (
                  <MetricCard
                    key={m.id}
                    metric={m}
                    interval={interval}
                    at={at}
                    values={series(m, data, at)}
                    groups={groupLines(m, data, at)}
                    link={linkOf(m, data)}
                    chatting={chat === m.id}
                    onChat={onChat && (() => onChat(m))}
                  />
                );
              })}
            </div>
          </section>
        );
      })}
    </section>
  );
}

/** Where to see a metric: its own link, or for one worked out from two others, the first's. */
function linkOf(m: DashboardMetric, data: Record<string, MetricData>): string | null {
  return (m.derive ? data[m.derive.divide[0]]?.link : data[m.id]?.link) ?? null;
}

/**
 * A metric's card: its name (what it is, on hover) and Chat button, the latest week's or day's value,
 * its change from the one before (green when it's good news, red when it isn't), the average of them
 * all, and its weeks or days as a line, or for one split by something, a line for each of its biggest
 * groups, named in a legend under it.
 */
function MetricCard({
  metric,
  interval,
  at,
  values,
  groups,
  link,
  chatting,
  onChat,
}: {
  metric: DashboardMetric;
  interval: Interval;
  at: string[];
  values: (number | null)[];
  groups: GroupLine[] | null;
  link: string | null;
  chatting: boolean;
  onChat?: () => void;
}) {
  // A source that loads late leaves the latest day empty for a while: show the latest that has a number, and say which.
  const latest = values.findLastIndex((v) => v !== null);
  const upTo = latest < 0 ? values : values.slice(0, latest + 1);
  const last = upTo[upTo.length - 1];
  const change = latestChange(upTo);
  const behind = latest >= 0 && latest < values.length - 1 ? latest : null;
  const avg = average(values);
  const counted = values.filter((v) => v !== null).length;
  // A change that rounds to nothing is shown without an arrow or a color.
  const moved = change !== null && Math.abs(change) >= 0.0005;
  const better = !moved ? null : change! > 0 !== !!metric.lowerIsBetter;
  return (
    <article className="card dash-card">
      <header className="dash-card-head">
        <span className="dash-label" title={metric.about}>
          {metric.label}
        </span>
        {onChat && (
          <button
            className={`project-chat-button dash-chat${chatting ? " on" : ""}`}
            aria-pressed={chatting}
            aria-label={chatting ? `Close the chat about ${metric.label}` : `Chat about ${metric.label}`}
            onClick={onChat}
          >
            Chat
          </button>
        )}
        {link && (
          <button className="link-button small dash-open" onClick={() => openUrl(link).catch(() => {})} title="Open where this number comes from" aria-label={`Open where ${metric.label} comes from`}>
            ↗
          </button>
        )}
      </header>
      <div className="dash-value">{formatShort(last, metric.unit)}</div>
      <div className="dash-change small">
        {change !== null ? (
          <>
            <span className={better === null ? "" : better ? "good" : "bad"}>
              {moved ? (change > 0 ? "▲ " : "▼ ") : ""}
              {Math.abs(change * 100).toFixed(1)}%
            </span>{" "}
            <span className="muted">vs the {interval} before</span>
            {behind !== null && (
              <span className="muted" title={`${periodLabel(at[at.length - 1], interval)} isn't in yet`}>
                {" "}
                · {periodLabel(at[behind], interval)}
              </span>
            )}
          </>
        ) : (
          <span className="muted">No {interval} before to compare</span>
        )}
      </div>
      {avg !== null && (
        <div className="dash-avg small">
          <span className="muted">{`${counted}-${interval === "day" ? "day" : "wk"} avg`}</span> {formatShort(avg, metric.unit)}
        </div>
      )}
      <TrendLine label={metric.label} unit={metric.unit} interval={interval} at={at} values={values} groups={groups} />
      <div className="dash-axis">
        <span>{shortDate(at[0])}</span>
        <span>{shortDate(at[at.length - 1])}</span>
      </div>
      {groups && metric.breakdown && (
        <ul className="dash-legend" aria-label={`${metric.label} by ${metric.breakdown.by}`}>
          <li className="dash-legend-by">By {metric.breakdown.by}</li>
          {groups.map((g, i) => (
            <li key={g.name} title={g.name}>
              <span className={`dash-key ${seriesClass(g, i)}`} aria-hidden />
              <span className="dash-legend-name">{g.name}</span>
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}

const shortDate = (date: string) => new Date(`${date}T00:00:00Z`).toLocaleString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/** A split metric's line's color: its place among the biggest groups, or the rest's gray. */
const seriesClass = (line: GroupLine, i: number) => (line.other ? "dash-s-other" : `dash-s${i + 1}`);

/**
 * A line through some weeks' or days' numbers, broken where one has none (a lone one is a dot), and
 * the same runs filled down to the bottom.
 */
function linePaths(values: (number | null)[], x: (i: number) => number, y: (v: number) => number): { line: string; fill: string } {
  const runs: number[][] = [];
  values.forEach((v, i) => {
    if (v === null) return;
    if (i > 0 && values[i - 1] !== null && runs.length) runs[runs.length - 1].push(i);
    else runs.push([i]);
  });
  return {
    line: runs.map((r) => (r.length === 1 ? `M${x(r[0])} ${y(values[r[0]]!)}h0` : r.map((i, k) => `${k ? "L" : "M"}${x(i)} ${y(values[i]!)}`).join(""))).join(""),
    fill: runs
      .filter((r) => r.length > 1)
      .map((r) => `M${x(r[0])} 100${r.map((i) => `L${x(i)} ${y(values[i]!)}`).join("")}L${x(r[r.length - 1])} 100Z`)
      .join(""),
  };
}

/**
 * A metric's weeks or days as a line between its lowest and highest (labeled at the line's right), or
 * with `groups`, a line for each group; pointing at it, or arrowing along it, shows one's value, and
 * each group's.
 */
function TrendLine({
  label,
  unit,
  interval,
  at,
  values,
  groups,
}: {
  label: string;
  unit: Unit;
  interval: Interval;
  at: string[];
  values: (number | null)[];
  groups: GroupLine[] | null;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const drawn = groups ?? [{ name: label, values }];
  const nums = drawn.flatMap((l) => l.values.filter((v): v is number => typeof v === "number"));
  if (!nums.length) return <div className="dash-plot empty" aria-hidden />;
  const [lo, hi] = [Math.min(...nums), Math.max(...nums)];
  const pad = (hi - lo || Math.abs(hi) || 1) * 0.1;
  const [bottom, top] = [lo - pad, hi + pad];
  const n = values.length;
  const x = (i: number) => (n > 1 ? (i / (n - 1)) * 100 : 50);
  const y = (v: number) => (1 - (v - bottom) / (top - bottom)) * 100;
  const single = groups ? null : linePaths(values, x, y);
  const lastAt = drawn.reduce((m, l) => Math.max(m, l.values.findLastIndex((v) => v !== null)), -1);
  const shown = hover;
  const tipX = shown === null ? 0 : x(shown);
  // The week nearest the pointer, along the lines (the scale's labels sit to their right).
  const nearest = (clientX: number, plot: HTMLElement) => {
    const rect = (plot.querySelector(".dash-lines") ?? plot).getBoundingClientRect();
    return Math.max(0, Math.min(n - 1, Math.round(((clientX - rect.left) / rect.width) * (n - 1))));
  };
  const said =
    shown === null
      ? ""
      : `; ${periodLabel(at[shown], interval)}: ${formatFull(values[shown], unit)}${groups ? `, ${groups.map((g) => `${g.name} ${g.values[shown] === null ? "none" : formatFull(g.values[shown], unit)}`).join(", ")}` : ""}`;
  return (
    <div
      className="dash-plot"
      tabIndex={0}
      role="img"
      aria-label={`${label}, ${n} ${interval}s${said}`}
      onPointerMove={(e) => setHover(nearest(e.clientX, e.currentTarget))}
      onPointerLeave={() => setHover(null)}
      onFocus={() => setHover(lastAt >= 0 ? lastAt : n - 1)}
      onBlur={() => setHover(null)}
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft") setHover((i) => Math.max(0, (i ?? n - 1) - 1));
        else if (e.key === "ArrowRight") setHover((i) => Math.min(n - 1, (i ?? 0) + 1));
        else return;
        e.preventDefault();
      }}
    >
      <div className="dash-lines">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
          <path className="dash-grid-line" d={`M0 ${y(hi)}H100M0 ${y(lo)}H100`} />
          {single ? (
            <>
              <path className="dash-fill" d={single.fill} />
              <path className="dash-line" d={single.line} />
            </>
          ) : (
            // The biggest group drawn last, on top; each set off from those under it by a ring of the card's color.
            groups!
              .map((g, i) => ({ g, i, d: linePaths(g.values, x, y).line }))
              .reverse()
              .map(({ g, i, d }) => (
                <g key={g.name} className={seriesClass(g, i)}>
                  <path className="dash-halo" d={d} />
                  <path className="dash-series" d={d} />
                </g>
              ))
          )}
        </svg>
        {/* The highest and lowest numbers, at the line's right end. */}
        <span className="dash-scale" style={{ top: `${y(hi)}%` }} aria-hidden>
          {formatShort(hi, unit)}
        </span>
        {lo !== hi && (
          <span className="dash-scale" style={{ top: `${y(lo)}%` }} aria-hidden>
            {formatShort(lo, unit)}
          </span>
        )}
        {!groups && lastAt >= 0 && shown === null && <span className="dash-dot" style={{ left: `${x(lastAt)}%`, top: `${y(values[lastAt]!)}%` }} aria-hidden />}
        {shown !== null && (
          <>
            <span className="dash-cross" style={{ left: `${tipX}%` }} aria-hidden />
            {groups
              ? groups.map((g, i) =>
                  g.values[shown] === null ? null : <span key={g.name} className={`dash-dot ${seriesClass(g, i)}`} style={{ left: `${tipX}%`, top: `${y(g.values[shown]!)}%` }} aria-hidden />,
                )
              : values[shown] !== null && <span className="dash-dot" style={{ left: `${tipX}%`, top: `${y(values[shown]!)}%` }} aria-hidden />}
            <div
              className={`card meeting-card hover-tip small dash-tip${groups ? " wide" : ""}`}
              role="tooltip"
              // A group's tooltip spans the chart, so its rows fit wherever the pointer is.
              style={groups ? undefined : tipX > 60 ? { right: `${100 - tipX}%` } : { left: `${tipX}%` }}
            >
              <div>
                <strong>{formatFull(values[shown], unit)}</strong> <span className="muted">· {periodLabel(at[shown], interval)}</span>
              </div>
              {groups?.map((g, i) => (
                <div key={g.name} className="dash-tip-row">
                  <span className={`dash-key ${seriesClass(g, i)}`} aria-hidden />
                  <span className="dash-tip-name">{g.name}</span>
                  <span className="dash-tip-value">{g.values[shown] === null ? "—" : formatFull(g.values[shown], unit)}</span>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
