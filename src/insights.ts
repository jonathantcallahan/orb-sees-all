/**
 * The Insights area's user insights: what users said and what the numbers show, the evidence for the
 * Backlog's opportunities. Each is its words (a quote in its quote marks, or a number and what it
 * counts), with where it came from, and can support any number of opportunities (and an opportunity
 * have any number of insights). Kept in Demian's own database and nowhere else, as the backlog is.
 */

import { matchesWords } from "./search";

export interface Insight {
  id: string;
  /** What it says: a quote in its quote marks, or the number and what it counts. */
  text: string;
  /** Where it came from: a survey, an interview, a forum, a dashboard. */
  source: string;
  /** Where to read it, or more about it. */
  link: string;
  /** What it's about, one of the user's topics; none until one is picked. */
  topic?: string;
  /** The product area it's about, one of the user's product areas; none until one is picked. */
  area?: string;
  /** The opportunities it supports, by id. */
  opportunities: string[];
  /** Where it was put in the list: the lowest first. */
  order: number;
  created_at: string;
  updated_at: string;
}

const isAddress = (t: string) => /^https?:\/\/\S+$/.test(t);

/**
 * A new insight from what was typed, at the top of the list: an address is its link, with its words to
 * add, and anything else its words. Optionally supporting an opportunity already.
 */
export function newInsight(text: string, insights: Insight[], now: Date, id: string, opportunity?: string): Insight {
  const t = text.trim();
  const address = isAddress(t);
  const at = now.toISOString();
  const top = insights.reduce((min, i) => Math.min(min, i.order), 0);
  return {
    id,
    text: address ? "" : t,
    source: "",
    link: address ? t : "",
    opportunities: opportunity ? [opportunity] : [],
    order: top - 1,
    created_at: at,
    updated_at: at,
  };
}

/**
 * An insight from text the user highlighted on a page (see captureInsight), at the top of the list:
 * the text as its words, the page as its link, and the page's title (or, with none, its site) as where
 * it came from.
 */
export function capturedInsight(c: { text: string; url: string; title: string }, insights: Insight[], now: Date, id: string): Insight {
  const made = newInsight(c.text, insights, now, id);
  let site = "";
  try {
    site = new URL(c.url).hostname.replace(/^www\./, "");
  } catch {
    // No site to name.
  }
  return { ...made, text: c.text.trim(), link: c.url, source: c.title.trim() || site };
}

/**
 * The insight as it's kept now, the same object when it already is. Insights used to have a kind: a
 * quote's words go into quote marks instead, and words that were only a link's address go, the link
 * staying.
 */
export function withoutKind(insight: Insight): Insight {
  if (!("kind" in insight)) return insight;
  const { kind, ...rest } = insight as Insight & { kind: unknown };
  const t = rest.text.trim();
  const text = !t || t === rest.link.trim() ? "" : kind === "quote" && !/^["“”'‘]/.test(t) ? `“${t}”` : rest.text;
  return { ...rest, text };
}

/** Whether every word searched for starts a word in the insight's text, source, link, topic or product area. */
export function insightMatches(insight: Insight, search: string): boolean {
  return matchesWords([insight.text, insight.source, insight.link, insight.topic ?? "", insight.area ?? ""].join("\n"), search);
}

/** The order insights are listed in: the newest added first, or the oldest. */
export type InsightSort = "newest" | "oldest";

/**
 * The insights in the order they were added, the newest first or the oldest. Those added together (from
 * one document) keep the order they were in there either way.
 */
export function sortInsights(insights: Insight[], sort: InsightSort): Insight[] {
  const dir = sort === "newest" ? -1 : 1;
  return [...insights].sort((a, b) => (a.created_at === b.created_at ? a.order - b.order : a.created_at < b.created_at ? -dir : dir));
}

/** The insights supporting an opportunity, in the list's order. */
export function insightsFor(opportunity: string, insights: Insight[]): Insight[] {
  return insights.filter((i) => i.opportunities.includes(opportunity)).sort((a, b) => a.order - b.order);
}

/** How many insights support each opportunity, by its id. */
export function insightCounts(insights: Insight[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const i of insights) for (const o of new Set(i.opportunities)) counts.set(o, (counts.get(o) ?? 0) + 1);
  return counts;
}

/** The insight supporting the opportunity too (`on`), or no longer; the same object when that's already so. */
export function linked(insight: Insight, opportunity: string, on: boolean): Insight {
  const has = insight.opportunities.includes(opportunity);
  if (has === on) return insight;
  return { ...insight, opportunities: on ? [...insight.opportunities, opportunity] : insight.opportunities.filter((o) => o !== opportunity) };
}
