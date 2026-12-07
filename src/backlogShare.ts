/**
 * Sharing the backlog: teammates suggest opportunities through a Slack form that posts to a channel,
 * which Mochi reads in as Not reviewed (see pollBacklogSuggestions), and see the backlog on a
 * read-only page Mochi writes and hands to a publish script of yours (see publishBacklogPage).
 */
import { backlogScore, isClosed, maxScore, newBacklogItem, type BacklogItem, type BacklogScoring } from "./backlog";
import type { BacklogSuggestions } from "./schema";

/** The Slack channel suggestions are posted to: its link, id or #name. */
export const SUGGEST_CHANNEL_SETTING = "backlog:suggest-channel";
/** The Slack form's link, for the page's Suggest button. */
export const SUGGEST_FORM_SETTING = "backlog:suggest-form";
/** How far the channel has been read, and the suggestions already added (see SuggestState). */
export const SUGGEST_STATE_SETTING = "backlog:suggest-state";
/** The page's name, handed to the publish script. */
export const PAGE_NAME_SETTING = "backlog:page-name";
/** When the page was last published, what it held, and how it went (see PageState). */
export const PAGE_STATE_SETTING = "backlog:page-state";

/** How far back the first read of the channel looks. */
const FIRST_LOOK_BACK_S = 7 * 24 * 3600;

/**
 * The channel to read, from what the user pasted: a channel's id, from its link or as typed, or its
 * #name. Null when it's none of these.
 */
export function slackChannel(text: string): string | null {
  const t = text.trim();
  const linked = t.match(/\/archives\/([CG][A-Z0-9]{6,})(?:[/?#]|$)/);
  if (linked) return linked[1];
  if (/^[CG][A-Z0-9]{6,}$/.test(t)) return t;
  const name = t.replace(/^#/, "");
  return /^[a-z0-9][a-z0-9._-]{0,79}$/.test(name) ? `#${name}` : null;
}

/** A web address, or null: only https links go on an item or the page. */
export const httpsLink = (url: string | null | undefined): string | null => (url && /^https:\/\/[^\s"'<>]+$/.test(url.trim()) ? url.trim() : null);

export interface SuggestState {
  /** The newest message read, as a Slack ts; null before the first read. */
  cursor: string | null;
  /** The suggestions already added, by their message's ts (the latest few hundred). */
  seen: string[];
  /** The last read's error, so it's logged once rather than every read. */
  lastError: string | null;
}

export function parseSuggestState(raw: string | null): SuggestState {
  try {
    const s = JSON.parse(raw ?? "null") as Partial<SuggestState> | null;
    return {
      cursor: typeof s?.cursor === "string" ? s.cursor : null,
      seen: Array.isArray(s?.seen) ? s.seen.filter((x): x is string => typeof x === "string") : [],
      lastError: typeof s?.lastError === "string" ? s.lastError : null,
    };
  } catch {
    return { cursor: null, seen: [], lastError: null };
  }
}

/** Where a read of the channel starts: after the newest message read, or a week back the first time. */
export const suggestOldest = (state: SuggestState, now: Date) => state.cursor ?? (Math.floor(now.getTime() / 1000) - FIRST_LOOK_BACK_S).toFixed(6);

/** A Slack ts as a number, or null when it isn't one or is in the future. */
function tsValue(ts: string | null | undefined, now: Date): number | null {
  if (!ts || !/^\d{9,11}(\.\d+)?$/.test(ts)) return null;
  const v = Number(ts);
  return v * 1000 > now.getTime() + 60_000 ? null : v;
}

/** An opportunity's id for the suggestion in a message, the same each time it's read. */
const suggestionId = (ts: string) => `b:slack-${ts.replace(".", "-")}`;

/**
 * The suggestions a read found that aren't in the backlog yet, as opportunities at the top of the list,
 * the newest first, waiting to be reviewed; and how far the channel's been read now.
 */
export function takeSuggestions(items: BacklogItem[], state: SuggestState, read: BacklogSuggestions, now: Date): { added: BacklogItem[]; state: SuggestState } {
  const after = tsValue(state.cursor, now) ?? 0;
  const seen = new Set(state.seen);
  const have = new Set(items.map((i) => i.id));
  const added: BacklogItem[] = [];
  const fresh = read.suggestions
    .filter((s) => (tsValue(s.ts, now) ?? 0) > after && !seen.has(s.ts) && !have.has(suggestionId(s.ts)) && s.title.trim())
    .sort((a, b) => Number(a.ts) - Number(b.ts));
  for (const s of fresh) {
    const item = newBacklogItem([...items, ...added], now, suggestionId(s.ts));
    added.push({
      ...item,
      title: s.title.trim().slice(0, 200),
      summary: (s.summary ?? "").trim(),
      problem: (s.problem ?? "").trim(),
      suggested: { by: s.by?.trim() || null, link: httpsLink(s.link) },
    });
    seen.add(s.ts);
  }
  const latest = tsValue(read.latest_ts, now);
  return {
    added,
    state: {
      cursor: latest !== null && latest > after ? read.latest_ts! : state.cursor,
      seen: [...seen].slice(-300),
      lastError: null,
    },
  };
}

export interface PageState {
  /** What the page last published held (see backlogPage), so an unchanged backlog isn't published again. */
  hash: string | null;
  /** When it was last published, or tried. */
  at: string | null;
  /** Why the last try failed, or null. */
  error: string | null;
}

export function parsePageState(raw: string | null): PageState {
  try {
    const s = JSON.parse(raw ?? "null") as Partial<PageState> | null;
    return { hash: typeof s?.hash === "string" ? s.hash : null, at: typeof s?.at === "string" ? s.at : null, error: typeof s?.error === "string" ? s.error : null };
  } catch {
    return { hash: null, at: null, error: null };
  }
}

/** The page's sections, in its order: what's planned first, then what's waiting. Finished ones aren't shown. */
const SECTIONS = ["On roadmap", "Not reviewed", "Review again later"];

const esc = (text: string) => text.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** A short, stable fingerprint of a text (FNV-1a), to tell whether the page changed. */
function fingerprint(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return h.toString(16).padStart(8, "0");
}

/**
 * The read-only page: the open opportunities by status, each in the backlog's order, with its summary,
 * the problem it solves, its work type, size and priority score, who suggested it and its Jira issue.
 * Its notes stay in Mochi. `hash` covers what's on it, not when it was made.
 */
export function backlogPage(items: BacklogItem[], scoring: BacklogScoring, opts: { formLink: string | null; title: string; at: Date }): { html: string; hash: string } {
  const open = items.filter((i) => !isClosed(i.status) && i.title.trim()).sort((a, b) => a.order - b.order);
  const statuses = [...SECTIONS, ...new Set(open.map((i) => i.status).filter((s) => !SECTIONS.includes(s)))];
  const top = maxScore(scoring);
  const form = httpsLink(opts.formLink);
  const card = (i: BacklogItem) => {
    const { score } = backlogScore(i, scoring);
    const facts = [i.workType, i.answers.effort && `Size ${i.answers.effort}`, score !== null && `Score ${score} of ${top}`].filter(Boolean) as string[];
    const issue = i.issue && httpsLink(i.issue.link);
    const by = i.suggested?.by ? `Suggested by ${esc(i.suggested.by)}` : "";
    const from = i.suggested?.link ? ` <a href="${esc(i.suggested.link)}">in Slack</a>` : "";
    return `<li class="item">
<h3>${esc(i.title.trim())}</h3>
${facts.length || issue ? `<p class="facts">${facts.map(esc).join(" · ")}${issue ? `${facts.length ? " · " : ""}<a href="${esc(issue)}">${esc(i.issue!.key)}</a>` : ""}</p>` : ""}
${i.summary.trim() ? `<p>${esc(i.summary.trim())}</p>` : ""}
${i.problem.trim() ? `<p><span class="label">Problem it solves</span> ${esc(i.problem.trim())}</p>` : ""}
${by ? `<p class="by">${by}${from}</p>` : ""}
</li>`;
  };
  const sections = statuses
    .map((status) => ({ status, list: open.filter((i) => i.status === status) }))
    .filter((s) => s.list.length)
    .map((s) => `<section>
<h2>${esc(s.status)} <span class="count">${s.list.length}</span></h2>
<ol>
${s.list.map(card).join("\n")}
</ol>
</section>`)
    .join("\n");
  const body = `<header>
<h1>${esc(opts.title)}</h1>
${form ? `<a class="suggest" href="${esc(form)}">Suggest an item</a>` : ""}
</header>
<p class="note">Read only. ${form ? "Suggestions from the form are added as Not reviewed." : ""}</p>
${sections || `<p class="note">Nothing in the backlog yet.</p>`}`;
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(opts.title)}</title>
<style>
:root { color-scheme: light dark; --text: #1d1d1f; --muted: #6e6e73; --line: #e5e5ea; --accent: #0a66d8; }
@media (prefers-color-scheme: dark) { :root { --text: #f2f2f7; --muted: #98989f; --line: #38383a; --accent: #5aa2ff; } }
body { margin: 0 auto; max-width: 760px; padding: 32px 20px 64px; font: 15px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: var(--text); }
header { display: flex; align-items: center; justify-content: space-between; gap: 16px; }
h1 { font-size: 26px; margin: 0; }
h2 { font-size: 17px; margin: 32px 0 8px; }
h3 { font-size: 15px; margin: 0 0 2px; }
p { margin: 4px 0; }
a { color: var(--accent); }
ol { list-style: none; margin: 0; padding: 0; }
.item { padding: 12px 0; border-bottom: 1px solid var(--line); }
.count, .note, .facts, .by, .updated, .label { color: var(--muted); }
.facts, .by, .updated { font-size: 13px; }
.label { font-size: 13px; margin-right: 4px; }
.suggest { padding: 7px 14px; border-radius: 8px; background: var(--accent); color: #fff; text-decoration: none; white-space: nowrap; }
</style>
</head>
<body>
${body}
<p class="updated">Updated ${esc(opts.at.toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" }))}</p>
</body>
</html>
`;
  return { html, hash: fingerprint(`${opts.title}\n${body}`) };
}

/** A name for the page to pass to the publish script: lowercase letters, digits and single hyphens. */
export const pageNameOk = (name: string) => /^[a-z0-9](?:[a-z0-9]|-(?!-)){1,47}[a-z0-9]$/.test(name);
