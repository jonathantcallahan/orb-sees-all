/**
 * The Backlog area's opportunities: ideas that aren't in Jira yet, kept in Mochi's own database and
 * nowhere else. Each is scored by how it answers five questions (the effort, how many users it reaches,
 * the KPI it moves, how sure we are, and how bad the problem is), each answer worth some points. The
 * answers and their points are the user's own (see BacklogScoring), with generic ones until they have
 * their own.
 */

import { matchesWords, searchWords } from "./search";
import { TITLE_MAX } from "./baseLessons";

/** The kinds of work an opportunity can be, for splitting a sprint's capacity between them. */
export const WORK_TYPES = ["Feature", "Maintenance", "TechDebt", "Discovery"];

/** An opportunity's status, as the backlog's review gives it, in its order. */
export const BACKLOG_STATUSES = ["Not reviewed", "Review again later", "On roadmap", "Won't do", "Done"];

/** The statuses an opportunity is finished with: left out of Open. */
const CLOSED = new Set(["Won't do", "Done"]);

export const isClosed = (status: string) => CLOSED.has(status);

export type ScoredField = "effort" | "reach" | "kpi" | "confidence" | "severity";

/** The five questions an opportunity is scored on, in the table's order. */
export const SCORED_FIELDS: { field: ScoredField; label: string; question: string }[] = [
  { field: "effort", label: "Size", question: "How complex it is, as a T-shirt size: the story points Jira issues are sized in, not time" },
  { field: "reach", label: "Reach", question: "How many users it reaches" },
  { field: "kpi", label: "KPI", question: "The KPI it moves" },
  { field: "confidence", label: "Confidence", question: "How sure we are it works" },
  { field: "severity", label: "Severity", question: "How bad the problem is" },
];

export interface BacklogItem {
  id: string;
  title: string;
  /** What it is, in a sentence or two. */
  summary: string;
  /** Its notes, each added on its own and removed on its own, the oldest first. */
  notes: string[];
  /** The user problem it solves. */
  problem: string;
  status: string;
  /** The product area it's in, one of the user's (see Choice); none until one is picked. */
  area?: string;
  /** The kind of work it is, one of WORK_TYPES; none until one is picked. */
  workType?: string;
  /** Its answer to each scored question it has one for. */
  answers: Partial<Record<ScoredField, string>>;
  /** Who suggested it, and their message, when it came from the Slack form (see backlogShare.ts). */
  suggested?: { by: string | null; link: string | null };
  /** The Jira issue it became when it was added to a sprint, and the sprint (null when Jira didn't take it into one). */
  issue?: { key: string; link: string; sprint: string | null };
  /** Where it was put in the list: the lowest first. */
  order: number;
  created_at: string;
  updated_at: string;
}

/**
 * One of a list the user picks from, such as the product areas and insights' topics: its name, and
 * the group it's listed under. The lists are the user's own, kept as settings; none until they have them.
 */
export interface Choice {
  name: string;
  group?: string;
}

/** A list of choices as stored: names alone, or names with groups. Anything else is left out. */
export function parseChoices(raw: string | null): Choice[] {
  let stored: unknown;
  try {
    stored = raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
  if (!Array.isArray(stored)) return [];
  return stored.flatMap((c): Choice[] =>
    typeof c === "string" && c.trim()
      ? [{ name: c.trim() }]
      : c && typeof c.name === "string" && c.name.trim()
        ? [{ name: c.name.trim(), ...(typeof c.group === "string" && c.group ? { group: c.group } : {}) }]
        : [],
  );
}

/** Whether something with this pick (a product area, a topic) is shown with its filter at `filter`: "all", "none" (none picked yet), or a choice's name. */
export const inArea = (pick: string | undefined, filter: string) => filter === "all" || (filter === "none" ? !pick : pick === filter);

/** Which answer to each scored question is shown, as an area filter is: "all", "none" (not answered) or an answer. */
export type AnswerFilters = Partial<Record<ScoredField, string>>;

/** Whether an opportunity's answers are the ones shown, for every question filtered. */
export const inAnswers = (item: BacklogItem, filters: AnswerFilters) => SCORED_FIELDS.every(({ field }) => inArea(item.answers[field], filters[field] ?? "all"));

/** Each scored question's answers and what each is worth, in the order they're offered, with what an answer means when it's short. */
export type BacklogScoring = Record<ScoredField, { answer: string; points: number; hint?: string }[]>;

/** The answers until the user has their own (see db.getBacklogScoring). */
export const DEFAULT_SCORING: BacklogScoring = {
  // T-shirt sizes by complexity, as Jira issues are sized (see sizes.ts): the smaller, the more it's worth.
  effort: [
    { answer: "XS", points: 4, hint: "Trivial, 1 point: a small, well-understood change with no unknowns" },
    { answer: "S", points: 3, hint: "Simple, 2 points: a clear approach that touches few parts" },
    { answer: "M", points: 2, hint: "Moderate, 3 points: several parts, or some unknowns" },
    { answer: "L", points: 1, hint: "Complex, 5 points: many parts or teams, and real unknowns" },
    { answer: "XL", points: 0, hint: "Very complex, 8 points: across systems, with big unknowns; better split" },
    { answer: "XXL", points: 0, hint: "Too big or unclear to size, 13 points: needs breaking down first" },
  ],
  // The share of users it reaches.
  reach: [
    { answer: ">50%", points: 4, hint: "More than half of users" },
    { answer: "<50%", points: 3, hint: "Under half of users" },
    { answer: "<25%", points: 2, hint: "Under a quarter of users" },
    { answer: "<10%", points: 1, hint: "Under a tenth of users" },
    { answer: "Internal only", points: 0 },
  ],
  // Each KPI counts the same: moving any of them is worth doing.
  kpi: [
    { answer: "Adoption", points: 4 },
    { answer: "Conversion", points: 4 },
    { answer: "Retention", points: 4 },
    { answer: "Activation", points: 4 },
    { answer: "Revenue", points: 4 },
  ],
  confidence: [
    { answer: "Proven success here", points: 3 },
    { answer: "Clear user pain point", points: 2 },
    { answer: "Seen it work elsewhere", points: 1 },
    { answer: "Just a hypothesis", points: 0 },
  ],
  severity: [
    { answer: "User fully blocked", points: 3 },
    { answer: "Difficult workaround", points: 2 },
    { answer: "Nuisance", points: 1 },
    { answer: "Cosmetic only", points: 0 },
  ],
};

/**
 * Answers that have since been renamed, and what each is now. Effort was first a range of time in
 * words; it's a T-shirt size, the one covering the same range. Reach was a share of users in words;
 * it's the share with < or >. A KPI was paid or free; it's the KPI alone.
 */
const RENAMED: Partial<Record<ScoredField, Record<string, string>>> = {
  effort: {
    "Less than one week": "XS",
    "Less than one sprint": "S",
    "More than one sprint": "M",
    "More than two sprints": "L",
    "More than four sprints": "XL",
  },
  reach: {
    "More than 50% of users": ">50%",
    "Less than 50% of users": "<50%",
    "Less than 25% of users": "<25%",
    "Less than 10% of users": "<10%",
  },
  kpi: {
    "Adoption (paid)": "Adoption",
    "Adoption (free)": "Adoption",
    "Conversion (paid)": "Conversion",
    "Conversion (free)": "Conversion",
    "Retention (paid)": "Retention",
    "Retention (free)": "Retention",
  },
};

const renamed = (field: ScoredField, answer: unknown) => (typeof answer === "string" ? RENAMED[field]?.[answer.trim()] : undefined);

/** An opportunity with any answer that's since been renamed as it's called now; else the same object. */
export function withCurrentAnswers<T extends Pick<BacklogItem, "answers">>(item: T): T {
  const changes = SCORED_FIELDS.flatMap(({ field }) => {
    const now = renamed(field, item.answers[field]);
    return now ? [[field, now] as const] : [];
  });
  return changes.length ? { ...item, answers: { ...item.answers, ...Object.fromEntries(changes) } } : item;
}

/** An effort answer's hint from when sizes were time ("Under a week"), not complexity. */
const byTime = (hint: unknown) => typeof hint === "string" && /\b(week|sprint)s?\b/i.test(hint);

/** Scoring as stored, or the default where it's missing or malformed. A question whose answers have since been renamed, or effort sized by time, gets the default ones. */
export function parseScoring(raw: string | null): BacklogScoring {
  let stored: unknown = null;
  try {
    stored = raw ? JSON.parse(raw) : null;
  } catch {
    stored = null;
  }
  const out = { ...DEFAULT_SCORING };
  if (!stored || typeof stored !== "object") return out;
  for (const { field } of SCORED_FIELDS) {
    const list = (stored as Record<string, unknown>)[field];
    const old = Array.isArray(list) && list.some((o) => o && (renamed(field, o.answer) || (field === "effort" && byTime(o.hint))));
    if (!old && Array.isArray(list) && list.length && list.every((o) => o && typeof o.answer === "string" && typeof o.points === "number")) out[field] = list;
  }
  return out;
}

/** What an answer is worth: nothing when it isn't one of the question's answers. */
const pointsOf = (scoring: BacklogScoring, field: ScoredField, answer: string | undefined) =>
  answer ? (scoring[field].find((o) => o.answer === answer)?.points ?? 0) : 0;

/**
 * An opportunity's score, the points of its answers added up, and how many of the five questions it
 * answers; null with none answered.
 */
export function backlogScore(item: Pick<BacklogItem, "answers">, scoring: BacklogScoring): { score: number | null; answered: number } {
  const answered = SCORED_FIELDS.filter(({ field }) => item.answers[field]).length;
  if (!answered) return { score: null, answered };
  return { score: SCORED_FIELDS.reduce((sum, { field }) => sum + pointsOf(scoring, field, item.answers[field]), 0), answered };
}

/** The highest score there is: every question at its best answer. */
export const maxScore = (scoring: BacklogScoring) => SCORED_FIELDS.reduce((sum, { field }) => sum + Math.max(0, ...scoring[field].map((o) => o.points)), 0);

/** The Jira issues an opportunity's text links to, each once, as "KEY" and its link. */
export function jiraLinksIn(item: Pick<BacklogItem, "summary" | "notes" | "problem">): { key: string; link: string }[] {
  const found = new Map<string, string>();
  for (const text of [item.summary, ...item.notes, item.problem]) {
    for (const m of text.matchAll(/(?:https?:\/\/)?[\w.-]+\.[a-z]{2,}\/(?:browse\/|\S*?[?&]selectedIssue=)([A-Za-z][A-Za-z0-9_]+-\d+)\b\S*/g)) {
      const key = m[1].toUpperCase();
      if (!found.has(key)) found.set(key, /^https?:\/\//.test(m[0]) ? m[0] : `https://${m[0]}`);
    }
  }
  return [...found].map(([key, link]) => ({ key, link }));
}

/**
 * An opportunity with its notes as a list, from when they were one text: each paragraph of it a note;
 * else the same object.
 */
export function withNoteList(item: BacklogItem): BacklogItem {
  const notes: unknown = item.notes;
  if (Array.isArray(notes)) return item;
  const text = typeof notes === "string" ? notes : "";
  return { ...item, notes: text.split(/\n\s*\n/).map((n) => n.trim()).filter(Boolean) };
}

/** A note that reads as what an opportunity is: a sentence of four words or more, not a pointer ("Brief: …", a link) or an aside ("Specifically …"). */
const readsAsSummary = (note: string) => {
  const t = note.trim();
  return t.split(/\s+/).length >= 4 && /^[A-Z]/.test(t) && !/^brief:/i.test(t) && !/https?:\/\//.test(t) && !/^(specifically|primarily)\b/i.test(t);
};

/**
 * An opportunity from before it had a summary, with one: its first note, taken out of its notes, when
 * that reads as what it is, else none; else the same object.
 */
export function withSummary(item: BacklogItem): BacklogItem {
  if (typeof (item as { summary?: unknown }).summary === "string") return item;
  const [first, ...rest] = item.notes;
  return first !== undefined && readsAsSummary(first) ? { ...item, summary: first.trim(), notes: rest } : { ...item, summary: "" };
}

/** What an opportunity still needs before its score means something: a summary, and an answer to each scored question (by its label). */
export function stillNeeds(item: BacklogItem): { summary: boolean; answers: string[] } {
  return { summary: !item.summary.trim(), answers: SCORED_FIELDS.filter(({ field }) => !item.answers[field]).map(({ label }) => label) };
}

/** Which opportunities are shown: the ones still open, every one, or one status's. */
export type BacklogFilter = "open" | "all" | `status:${string}`;

export function inFilter(item: BacklogItem, filter: BacklogFilter): boolean {
  if (filter === "all") return true;
  if (filter === "open") return !isClosed(item.status);
  return item.status === filter.slice("status:".length);
}

/**
 * Whether every word searched for starts a word in the opportunity's title, summary, user problem,
 * notes, product area or work type. Its status and answers have filters of their own, and their words
 * ("Not reviewed", "Conversion") would match nearly all of them.
 */
export function matchesSearch(item: BacklogItem, search: string): boolean {
  return matchesWords([item.title, item.summary, item.problem, ...item.notes, item.area ?? "", item.workType ?? ""].join("\n"), search);
}

/** The opportunities a search found, those with every word in their title first, each part in the order given. */
export function titlesFirst(items: BacklogItem[], search: string): BacklogItem[] {
  if (!searchWords(search).length) return items;
  const inTitle = new Set(items.filter((i) => matchesWords(i.title, search)));
  return [...inTitle, ...items.filter((i) => !inTitle.has(i))];
}

export type BacklogSortKey = "order" | "title" | "status" | "score" | "insights" | "created" | ScoredField;
export interface BacklogSort {
  key: BacklogSortKey;
  /** Descending: the highest score, the most points, Z, the status furthest along, or the newest first. */
  desc: boolean;
}

export const DEFAULT_SORT: BacklogSort = { key: "score", desc: true };

/** The ways the Sort menu offers: by score, the highest first, or by when they were added, the newest first. */
export const SORTS: { sort: BacklogSort; label: string }[] = [
  { sort: { key: "score", desc: true }, label: "Score" },
  { sort: { key: "created", desc: true }, label: "Date added" },
];

/**
 * The opportunities in the order asked for. Empty values (no score, no answer, no insights) go last
 * either way; an answer sorts by its points; ties keep the list's own order. `insights` counts each
 * one's insights, by its id.
 */
export function sortBacklog(items: BacklogItem[], sort: BacklogSort, scoring: BacklogScoring, insights: Map<string, number> = new Map()): BacklogItem[] {
  const value = (item: BacklogItem): number | string | null => {
    switch (sort.key) {
      case "order":
        return item.order;
      case "title":
        return item.title.trim().toLowerCase() || null;
      case "status": {
        const i = BACKLOG_STATUSES.indexOf(item.status);
        return i < 0 ? (item.status ? BACKLOG_STATUSES.length : null) : i;
      }
      case "score":
        return backlogScore(item, scoring).score;
      case "insights":
        return insights.get(item.id) || null;
      case "created":
        return item.created_at || null;
      default: {
        const answer = item.answers[sort.key];
        return answer ? pointsOf(scoring, sort.key, answer) : null;
      }
    }
  };
  const keyed = items.map((item) => ({ item, v: value(item) }));
  keyed.sort((a, b) => {
    if (a.v === null || b.v === null) return a.v === b.v ? a.item.order - b.item.order : a.v === null ? 1 : -1;
    const d = typeof a.v === "number" && typeof b.v === "number" ? a.v - b.v : String(a.v).localeCompare(String(b.v));
    return (sort.desc ? -d : d) || a.item.order - b.item.order;
  });
  return keyed.map((k) => k.item);
}

/** A new, empty opportunity at the top of the list. */
export function newBacklogItem(items: BacklogItem[], now: Date, id: string): BacklogItem {
  const at = now.toISOString();
  const top = items.reduce((min, i) => Math.min(min, i.order), 0);
  return { id, title: "", summary: "", notes: [], problem: "", status: BACKLOG_STATUSES[0], answers: {}, order: top - 1, created_at: at, updated_at: at };
}

/**
 * Other opportunities' titles for a new one's to be written like: those short enough to be titles and
 * not questions, the newest first, each once.
 */
export function titleExamples(items: BacklogItem[], except: string, max = 40): string[] {
  const titles = [...items]
    .filter((i) => i.id !== except)
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .map((i) => i.title.trim())
    .filter((t) => t && t.length <= TITLE_MAX && !t.endsWith("?"));
  return [...new Set(titles)].slice(0, max);
}

/** Where the title an opportunity was typed with is kept, once a shorter one is written for it. */
export const TYPED_TITLE_NOTE = "As first written: ";

/**
 * An opportunity with the title written for it in place of the one it was typed with, which it keeps
 * as a note when the new title is shorter, so nothing typed is lost. Null when there's nothing to
 * change: no new title, the same one, one far too long, or a title the user has changed since.
 */
export function retitledItem(item: BacklogItem, typed: string, title: string | null | undefined): BacklogItem | null {
  const was = typed.trim();
  const next = (title ?? "").trim().replace(/\s+/g, " ").replace(/^["“]+|["”]+$/g, "").replace(/(?<!\.)\.$/, "").trim();
  if (!next || next === was || next.length > 120 || item.title.trim() !== was) return null;
  const keep = next.length < was.length && !item.notes.some((n) => n.includes(was));
  return { ...item, title: next, notes: keep ? [...item.notes, `${TYPED_TITLE_NOTE}${was}`] : item.notes };
}

/**
 * What an opportunity's Jira issue says, for adding it to a sprint: its summary, the user problem it
 * solves and its notes, each line as written. Lines rather than markdown, so it reads the same whether
 * Mochi or Claude creates the issue.
 */
export function issueDescription(item: Pick<BacklogItem, "summary" | "problem" | "notes">): string {
  const notes = item.notes.map((n) => n.trim()).filter(Boolean);
  return [item.summary.trim(), item.problem.trim() && `User problem it solves: ${item.problem.trim()}`, notes.length > 0 && `Notes:\n${notes.map((n) => `- ${n}`).join("\n")}`]
    .filter(Boolean)
    .join("\n\n");
}

/** The status an opportunity takes once it's in a sprint: On roadmap, unless it's already finished with. */
export const statusInSprint = (status: string) => (isClosed(status) ? status : "On roadmap");
