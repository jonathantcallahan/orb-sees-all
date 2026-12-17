import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import * as db from "../db";
import {
  BACKLOG_STATUSES,
  backlogScore,
  DEFAULT_SCORING,
  DEFAULT_SORT,
  inFilter,
  isClosed,
  jiraLinksIn,
  matchesSearch,
  titlesFirst,
  newBacklogItem,
  SCORED_FIELDS,
  SORTS,
  sortBacklog,
  stillNeeds,
  type BacklogFilter,
  type BacklogItem,
  type BacklogScoring,
  type BacklogSort,
  type BacklogSortKey,
  type Choice,
  type ScoredField,
  inAnswers,
  inArea,
  WORK_TYPES,
  type AnswerFilters,
} from "../backlog";
import { insightCounts, insightMatches, insightsFor, linked, newInsight, type Insight } from "../insights";
import { jiraConnection } from "../jira";
import { appKey } from "../appKeys";
import { isWindows } from "../platform";
import { addOpportunityToSprint, backlogItemChanged, dataVersion, insightsAdded, retitleOpportunity, sprintAddKey, stopTaskSession } from "../jobs";
import { backlogChatKey } from "../backlogChat";
import { cloudJiraLink } from "../projects";
import { showDetailTab } from "../viewMode";
import { CloseIcon, ExternalLink, FoldLabel, HoverTip, InlineText, Kbd, Reveal, TshirtIcon, WarningIcon } from "./common";
import { JiraKey } from "./JiraIcons";
import { SiteLink } from "./LinkChips";
import { Chevron, keepInside, OverflowBar, PillSelect, useDismiss } from "./TaskFilters";
import { EPICS_PROJECT_SETTING, SPRINT_LABEL, sprintsToAddTo } from "../sprintEpics";
import { useAreaOn } from "../features";
import { useRunningJobs } from "../useAppData";
import type { SprintChoice } from "../schema";
import { BacklogChat } from "./BacklogChat";

/** What's shown, how it's sorted and which one is open, remembered between launches. */
const FILTER_KEY = "backlog:filter";
/** Which product area's opportunities are shown: "all", "none" (no area yet), or an area's name. */
const AREA_KEY = "backlog:area";
/** Which kind of work's opportunities are shown: "all", "none" (no work type yet), or a work type. */
const WORK_TYPE_KEY = "backlog:workType";
const ANSWERS_KEY = "backlog:answers";
const SORT_KEY = "backlog:sort";
const OPEN_KEY = "backlog:open";
/** The opportunity whose fill-in chat is open, if any. */
const CHAT_KEY = "backlog:chat";
/** The insight open in the Insights area. */
export const INSIGHT_OPEN_KEY = "insights:open";

export function remembered<T>(key: string, valid: (v: unknown) => v is T): T | null {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? "null");
    return valid(v) ? v : null;
  } catch {
    return null;
  }
}

export function remember(key: string, value: unknown) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage refused: it's forgotten at the next launch.
  }
}

export const isText = (v: unknown): v is string => typeof v === "string";

/** Opens an opportunity in the Backlog area, from anywhere. */
export function openInBacklog(id: string) {
  remember(OPEN_KEY, id);
  showDetailTab("backlog");
}

/** Opens an insight in the Insights area, from anywhere. */
export function openInInsights(id: string) {
  remember(INSIGHT_OPEN_KEY, id);
  showDetailTab("insights");
}

// One the Sort menu no longer offers is forgotten, so the list sorts by score.
const isSort = (v: unknown): v is BacklogSort => !!v && typeof v === "object" && SORTS.some((s) => s.sort.key === (v as BacklogSort).key) && typeof (v as BacklogSort).desc === "boolean";
const isFilter = (v: unknown): v is BacklogFilter => typeof v === "string" && (v === "open" || v === "all" || v.startsWith("status:"));

export const newId = (prefix: string) => `${prefix}:${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;

/**
 * The backlog's opportunities, its scoring and the insights, with the user's product areas and topics,
 * read once as an area opens (again when a job adds insights or opportunities), and the changes to them: each
 * made here at once and saved in the background. Opportunities aren't taken out; one that won't be
 * done is marked Won't do.
 */
export function useBacklogData() {
  const [data, setData] = useState<{ items: BacklogItem[]; scoring: BacklogScoring; insights: Insight[]; areas: Choice[]; topics: Choice[] } | null>(null);
  useEffect(() => {
    Promise.all([db.getBacklog(), db.getBacklogScoring(), db.getInsights(), db.getBacklogLists()]).then(
      ([items, scoring, insights, lists]) => setData({ items: Object.values(items), scoring, insights: Object.values(insights), ...lists }),
      () => setData({ items: [], scoring: DEFAULT_SCORING, insights: [], areas: [], topics: [] }),
    );
  }, []);
  useEffect(
    () =>
      insightsAdded.subscribe(() => {
        Promise.all([db.getInsights(), db.getBacklog()]).then(
          // Opportunities a job made are added; those already shown keep any edit still being saved.
          ([insights, items]) =>
            setData((d) => d && { ...d, insights: Object.values(insights), items: [...Object.values(items).filter((i) => !d.items.some((x) => x.id === i.id)), ...d.items] }),
          () => {},
        );
      }),
    [],
  );
  useEffect(() => backlogItemChanged.subscribe((item) => setData((d) => d && { ...d, items: d.items.map((i) => (i.id === item.id ? item : i)) })), []);
  const saveItem = (item: BacklogItem) => {
    setData((d) => d && { ...d, items: d.items.map((i) => (i.id === item.id ? item : i)) });
    db.saveBacklogItem(item).catch(() => {});
  };
  /** Resolves once it's saved. */
  const addItem = (item: BacklogItem): Promise<void> => {
    setData((d) => d && { ...d, items: [item, ...d.items] });
    return db.saveBacklogItem(item);
  };
  const saveInsight = (insight: Insight) => {
    setData((d) => d && { ...d, insights: d.insights.map((i) => (i.id === insight.id ? insight : i)) });
    db.saveInsight(insight).catch(() => {});
  };
  const addInsight = (insight: Insight) => {
    setData((d) => d && { ...d, insights: [insight, ...d.insights] });
    db.saveInsight(insight).catch(() => {});
  };
  const removeInsight = (id: string) => {
    setData((d) => d && { ...d, insights: d.insights.filter((i) => i.id !== id) });
    db.deleteInsight(id).catch(() => {});
  };
  return { data, saveItem, addItem, saveInsight, addInsight, removeInsight };
}

/** The Jira site's origin, for links to issues on it; null until known, or when Mochi doesn't read Jira itself. */
function useJiraSite(): string | null {
  const [site, setSite] = useState<string | null>(null);
  useEffect(() => {
    jiraConnection().then((j) => setSite(j?.site ?? null), () => {});
  }, []);
  return site;
}

/** A status's lozenge color, as the Plan view's are: done in green, on the roadmap in blue, to look at again in amber. */
const STATUS_LOOK: Record<string, string> = { Done: "done", "On roadmap": "in_progress", "Review again later": "later" };

/**
 * The Backlog area: opportunities that aren't in Jira yet, kept in Mochi and nowhere else. On the
 * left, a card for each, the open ones by default, highest score first: its title, status, how many
 * insights support it and its score. Clicking one shows everything about it on the right, to change: its
 * status, product area and answers, the user problem it solves, its notes, and the insights that
 * support it. A new one is added from the box at the top, and stays at the top until
 * the area is opened again. Adding one opens its fill-in chat across the lower third, where Mochi fills
 * in what it finds a source for and asks about the rest; Chat in its details opens it again.
 */
export function BacklogArea() {
  const store = useBacklogData();
  const site = useJiraSite();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<BacklogFilter>(() => remembered(FILTER_KEY, isFilter) ?? "open");
  const [area, setArea] = useState<string>(() => remembered(AREA_KEY, isText) ?? "all");
  const [workType, setWorkType] = useState<string>(() => remembered(WORK_TYPE_KEY, isText) ?? "all");
  const [answers, setAnswers] = useState<AnswerFilters>(() => remembered(ANSWERS_KEY, isAnswerFilters) ?? {});
  const [sort, setSort] = useState<BacklogSort>(() => remembered(SORT_KEY, isSort) ?? DEFAULT_SORT);
  const [open, setOpen] = useState<string | null>(() => remembered(OPEN_KEY, isText));
  const [chat, setChat] = useState<string | null>(() => remembered(CHAT_KEY, isText));
  // Added since the area opened: kept at the top, whatever the sort and filter, so they don't jump away.
  const [added, setAdded] = useState<string[]>([]);
  const [draft, setDraft] = useState("");
  // N (or ⌘N, Ctrl+N on Windows) jumps to Add an opportunity, as it goes to Add a task in Tasks (see appKey).
  const addOpportunity = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const dialogOpen = !!document.querySelector(".modal:not(.docked)");
      if (appKey(e, { windows: isWindows, active: document.activeElement as HTMLElement | null, dialogOpen }) !== "new_task") return;
      e.preventDefault();
      addOpportunity.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const { data } = store;
  const counts = useMemo(() => insightCounts(data?.insights ?? []), [data?.insights]);

  // The order is worked out again when what's asked for changes or another one opens, not as the open
  // one is changed, so it stays where it is while you work on it.
  const ids = useMemo(() => {
    if (!data) return [];
    const rest = data.items.filter((i) => !added.includes(i.id) && inFilter(i, filter) && inArea(i.area, area) && inArea(i.workType, workType) && inAnswers(i, answers) && matchesSearch(i, search));
    return [...added, ...titlesFirst(sortBacklog(rest, sort, data.scoring, counts), search).map((i) => i.id)];
  }, [data === null, data?.items.length, filter, area, workType, answers, search, sort, open, added]);

  if (!data) return null;
  const byId = new Map(data.items.map((i) => [i.id, i]));
  const shown = ids.flatMap((id) => byId.get(id) ?? []);
  const selected = open ? byId.get(open) : undefined;
  const openCount = data.items.filter((i) => !isClosed(i.status)).length;

  const select = (id: string | null) => {
    setOpen(id);
    remember(OPEN_KEY, id);
  };
  const chatAbout = (id: string | null) => {
    setChat(id);
    remember(CHAT_KEY, id);
  };
  const chatItem = chat ? byId.get(chat) : undefined;
  // Closing the chat ends its turn under way, keeping what it filled in by then. One that another
  // opportunity's chat takes the place of carries on out of sight.
  const closeChat = () => {
    if (chat) stopTaskSession(backlogChatKey(chat));
    chatAbout(null);
  };
  const filterAnswer = (field: ScoredField, value: string) => {
    const next = { ...answers };
    if (value === "all") delete next[field];
    else next[field] = value;
    setAnswers(next);
    remember(ANSWERS_KEY, next);
  };
  const choose = (f: BacklogFilter) => {
    setFilter(f);
    remember(FILTER_KEY, f);
  };
  const sortBy = (key: BacklogSortKey) => {
    const next = SORTS.find((s) => s.sort.key === key)?.sort ?? DEFAULT_SORT;
    setSort(next);
    remember(SORT_KEY, next);
  };
  const add = (title: string) => {
    const item = { ...newBacklogItem(data.items, new Date(), newId("b")), title };
    setAdded([item.id, ...added]);
    select(item.id);
    // Once it's saved, so the chat's first turn finds it. The chat starts from the title as typed.
    store.addItem(item).then(() => {
      chatAbout(item.id);
      retitleOpportunity(item.id).catch(() => {});
    }, () => {});
  };

  const filters = [
    { value: "open" as BacklogFilter, text: "Open", label: <>Open <span className="segmented-note">{openCount}</span></> },
    ...BACKLOG_STATUSES.map((s) => ({ value: `status:${s}` as BacklogFilter, text: s, label: s })),
    { value: "all" as BacklogFilter, text: "All", label: <>All <span className="segmented-note">{data.items.length}</span></> },
  ];
  const sorts = SORTS.map((s) => ({ value: s.sort.key, text: s.label, label: s.label }));

  return (
    <div className="backlog-area">
    <div className="detail-split backlog-split">
      <section className="column detail-pane backlog-list-pane">
        {/* The search with the sort beside it, and under them the filters on one line, those that
            don't fit in More filters. */}
        <div className="backlog-tools">
          <SearchBox value={search} onChange={setSearch} label="Search the backlog" />
          <PillSelect name="Sort by" value={sort.key} options={sorts} onChange={sortBy} align="right" />
        </div>
        <OverflowBar
          className="backlog-filters"
          items={[
            { key: "show", active: filter !== "open", node: <PillSelect name="Show" value={filter} options={filters} onChange={choose} /> },
            ...(data.areas.length > 0
              ? [
                  {
                    key: "area",
                    active: area !== "all",
                    node: (
                      <AreaFilter
                        areas={data.areas}
                        value={area}
                        onChange={(a) => {
                          setArea(a);
                          remember(AREA_KEY, a);
                        }}
                      />
                    ),
                  },
                ]
              : []),
            {
              key: "workType",
              active: workType !== "all",
              node: (
                <WorkTypeFilter
                  items={data.items}
                  value={workType}
                  onChange={(w) => {
                    setWorkType(w);
                    remember(WORK_TYPE_KEY, w);
                  }}
                />
              ),
            },
            ...SCORED_FIELDS.map(({ field, label }) => ({
              key: field,
              active: !!answers[field],
              node: <AnswerFilter field={field} label={label} value={answers[field] ?? "all"} items={data.items} scoring={data.scoring} onChange={(v) => filterAnswer(field, v)} />,
            })),
          ]}
        />
        <form
          className="add-task backlog-add"
          onSubmit={(e) => {
            e.preventDefault();
            if (!draft.trim()) return;
            add(draft.trim());
            setDraft("");
          }}
        >
          <input ref={addOpportunity} value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Add an opportunity…" aria-label="Add an opportunity (N)" aria-keyshortcuts="N" />
          {draft.trim() ? <Kbd keys="↵" outlined /> : !draft && <Kbd keys="N" outlined />}
        </form>
        <div className="project-list backlog-list">
          {data.items.length === 0 ? (
            <p className="muted small">No opportunities yet. Add one above: an idea that isn't in Jira yet.</p>
          ) : shown.length === 0 ? (
            <p className="muted small">Nothing here matches.</p>
          ) : (
            shown.map((item) => <OpportunityCard key={item.id} item={item} scoring={data.scoring} insights={counts.get(item.id) ?? 0} selected={item.id === open} onSelect={() => select(item.id)} />)
          )}
        </div>
      </section>
      {/* The open one's details, and under them, across the column's lower third, its fill-in chat. */}
      <div className="backlog-side">
      <section className="column detail-pane backlog-detail-pane">
        {selected ? (
          <OpportunityDetail
            key={selected.id}
            item={selected}
            scoring={data.scoring}
            insights={data.insights}
            areas={data.areas}
            site={site}
            onSave={store.saveItem}
            onSaveInsight={store.saveInsight}
            onAddInsight={store.addInsight}
            chatting={chat === selected.id}
            onChat={() => (chat === selected.id ? closeChat() : chatAbout(selected.id))}
            onClose={() => select(null)}
          />
        ) : (
          <p className="muted small chat-dock-empty">Click an opportunity to see its details and the insights that support it</p>
        )}
      </section>
      {chatItem && <BacklogChat key={chatItem.id} id={chatItem.id} title={chatItem.title} onClose={closeChat} />}
      </div>
    </div>
    </div>
  );
}

/** An opportunity's status, in the Plan view's lozenge. */
export function StatusBadge({ status }: { status: string }) {
  return <span className={`badge plan-status backlog-status ${STATUS_LOOK[status] ?? "next"}`}>{status || "No status"}</span>;
}

/** An answer to a scored question, as a badge: effort's T-shirt size with a T-shirt, as the Epics tab shows an issue's. */
function AnswerBadge({ field, answer, title }: { field: ScoredField; answer: string; title?: string }) {
  const badge =
    field === "effort" ? (
      <span className="badge size-badge">
        <TshirtIcon />
        {answer}
      </span>
    ) : (
      <span className="badge backlog-badge">{answer}</span>
    );
  return <HoverTip text={title}>{badge}</HoverTip>;
}

/** An answer's points, and what a short one means, for its badge's hover. */
function answerTitle(scoring: BacklogScoring, field: ScoredField, answer: string): string {
  const option = scoring[field].find((o) => o.answer === answer);
  const label = SCORED_FIELDS.find((f) => f.field === field)?.label;
  const points = option?.points ?? 0;
  return `${label}: ${answer}${option?.hint ? `, ${option.hint.toLowerCase()}` : ""} (${points} point${points === 1 ? "" : "s"})`;
}

/** An opportunity's score; dimmed when it isn't scored on every answer yet. */
function Score({ item, scoring }: { item: BacklogItem; scoring: BacklogScoring }) {
  const { score, answered } = backlogScore(item, scoring);
  if (score === null) return null;
  const partial = answered < SCORED_FIELDS.length;
  return (
    <HoverTip text={`Priority score${partial ? `, on ${answered} of ${SCORED_FIELDS.length} answers` : ""}`}>
      <span className={`backlog-score${partial ? " partial" : ""}`}>{score}</span>
    </HoverTip>
  );
}

/**
 * An opportunity's card, on one line: its title (cut short when it's long), its status, how many
 * insights support it (when any do) and its score at the right, or, while it has no summary or an
 * unanswered question, a warning saying so on hover in its place. Clicking it (or Return or Space, on it)
 * shows it on the right.
 */
function OpportunityCard({ item, scoring, insights, selected, onSelect }: { item: BacklogItem; scoring: BacklogScoring; insights: number; selected: boolean; onSelect: () => void }) {
  const needs = needsText(item);
  return (
    <div
      className={`card project backlog-card${selected ? " selected" : ""}${isClosed(item.status) ? " closed" : ""}`}
      role="button"
      tabIndex={0}
      aria-current={selected ? "true" : undefined}
      onClick={onSelect}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget || (e.key !== "Enter" && e.key !== " ")) return;
        e.preventDefault();
        onSelect();
      }}
    >
      <span className="backlog-card-title">{item.title.trim() || <span className="muted">Untitled</span>}</span>
      <StatusBadge status={item.status} />
      {insights > 0 && (
        <HoverTip text={`${insights} insight${insights === 1 ? "" : "s"} support it`}>
          <span className="badge backlog-card-count">
            <BubbleIcon />
            {insights}
          </span>
        </HoverTip>
      )}
      {needs ? (
        <HoverTip text={needs}>
          <span className="backlog-card-needs">
            <WarningIcon label={needs} />
          </span>
        </HoverTip>
      ) : (
        <Score item={item} scoring={scoring} />
      )}
    </div>
  );
}

/** What an opportunity still needs, in words ("Needs a summary and answers for Effort and Reach"), or null when it has it all. */
function needsText(item: BacklogItem): string | null {
  const { summary, answers } = stillNeeds(item);
  const list = answers.length > 1 ? `${answers.slice(0, -1).join(", ")} and ${answers[answers.length - 1]}` : answers[0];
  const parts = [summary && "a summary", answers.length && `${answers.length > 1 ? "answers" : "an answer"} for ${list}`].filter(Boolean);
  return parts.length ? `Needs ${parts.join(" and ")}` : null;
}

/** An opportunity's status as its badge, which opens the statuses. */
function StatusPick({ status, onChange }: { status: string; onChange: (status: string) => void }) {
  const statuses = BACKLOG_STATUSES.includes(status) ? BACKLOG_STATUSES : [status, ...BACKLOG_STATUSES];
  return (
    <span className="badge-pick backlog-status-pick">
      <PillSelect name="Status" value={status} options={statuses.map((s) => ({ value: s, text: s, label: <StatusBadge status={s} /> }))} onChange={onChange} />
    </span>
  );
}

/**
 * An opportunity's answer to one scored question, as its badge, which opens the answers as badges (what
 * each means and its points on hover); the first takes it off. An answer that isn't one of the question's (since
 * changed) stays, worth nothing, until another is picked.
 */
function AnswerPick({ field, label, value, scoring, onChange }: { field: ScoredField; label: string; value: string | undefined; scoring: BacklogScoring; onChange: (v: string) => void }) {
  const current = value ?? "";
  const options = scoring[field];
  const known = !current || options.some((o) => o.answer === current);
  return (
    <span className={`badge-pick answer-pick${current ? "" : " empty"}`}>
      <PillSelect
        name={label}
        value={current}
        trigger={current ? <AnswerBadge field={field} answer={current} title={answerTitle(scoring, field, current)} /> : <span className="choice-none">Not answered</span>}
        options={[
          { value: "", text: "Not answered", label: <span className="choice-none">Not answered</span> },
          ...(known ? [] : [{ value: current, text: current, label: <AnswerBadge field={field} answer={current} title={answerTitle(scoring, field, current)} /> }]),
          ...options.map((o) => ({ value: o.answer, text: answerTitle(scoring, field, o.answer), label: <AnswerBadge field={field} answer={o.answer} title={answerTitle(scoring, field, o.answer)} /> })),
        ]}
        onChange={onChange}
      />
    </span>
  );
}

/** A speech bubble, for insights: as the rail draws the Insights area's, small. */
export function BubbleIcon() {
  return (
    <svg className="bubble-icon" width="11" height="11" viewBox="0 0 14 14" aria-hidden>
      <path d="M3.2 1.5H10.8Q12.5 1.5 12.5 3.2V8.3Q12.5 10 10.8 10H6.6L3.9 12.4Q3.4 12.8 3.4 12.2V10H3.2Q1.5 10 1.5 8.3V3.2Q1.5 1.5 3.2 1.5Z" />
    </svg>
  );
}

/** A text field that saves when it's left (or with Return), not on every key. */
export function Field({ label, value, onSave, placeholder, className }: { label: string; value: string; onSave: (v: string) => void; placeholder?: string; className?: string }) {
  const [text, setText] = useState(value);
  const editing = useRef(false);
  useEffect(() => {
    if (!editing.current) setText(value);
  }, [value]);
  const commit = () => {
    editing.current = false;
    if (text !== value) onSave(text);
  };
  const props = {
    value: text,
    placeholder,
    "aria-label": label,
    onFocus: () => (editing.current = true),
    onChange: (e: { target: { value: string } }) => setText(e.target.value),
    onBlur: commit,
  };
  return (
    <label className={`backlog-field${className ? ` ${className}` : ""}`}>
      <span className="backlog-label small muted">{label}</span>
      <input {...props} onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()} />
    </label>
  );
}

/**
 * A box to find something to link by typing: what matches shows under it, the first picked with
 * Return; with `onCreate`, the last choice makes a new one from what was typed. With `onClose`, it's
 * there only for one link: picking, Escape or leaving it closes it.
 */
export function LinkPicker({
  placeholder,
  find,
  onPick,
  onCreate,
  onClose,
}: {
  placeholder: string;
  find: (search: string) => { id: string; label: ReactNode }[];
  onPick: (id: string) => void;
  onCreate?: { label: (text: string) => string; run: (text: string) => void };
  onClose?: () => void;
}) {
  const [text, setText] = useState("");
  const q = text.trim();
  const found = q ? find(q).slice(0, 8) : [];
  const done = () => {
    setText("");
    onClose?.();
  };
  // A choice is clicked without taking the focus from the box, which would close it first.
  const keepFocus = (e: ReactMouseEvent) => e.preventDefault();
  return (
    <div className="link-picker">
      <input
        value={text}
        autoFocus={!!onClose}
        onChange={(e) => setText(e.target.value)}
        onBlur={onClose}
        placeholder={placeholder}
        aria-label={placeholder}
        onKeyDown={(e) => {
          if (e.key === "Escape") done();
          if (e.key !== "Enter" || !q) return;
          e.preventDefault();
          if (found[0]) onPick(found[0].id);
          else onCreate?.run(q);
          done();
        }}
      />
      {q && (
        <div className="link-picker-results" role="listbox" aria-label={placeholder}>
          {found.map((f) => (
            <button
              key={f.id}
              role="option"
              aria-selected={false}
              className="link-picker-option"
              onMouseDown={keepFocus}
              onClick={() => {
                onPick(f.id);
                done();
              }}
            >
              {f.label}
            </button>
          ))}
          {onCreate && (
            <button
              role="option"
              aria-selected={false}
              className="link-picker-option create"
              onMouseDown={keepFocus}
              onClick={() => {
                onCreate.run(q);
                done();
              }}
            >
              {onCreate.label(q)}
            </button>
          )}
          {!found.length && !onCreate && <span className="muted small link-picker-none">Nothing matches</span>}
        </div>
      )}
    </div>
  );
}

/**
 * An insight among an opportunity's: its words, then under a line its link as the site it's on (or,
 * with none, where it came from), in small type; clicking its words shows it in Insights, and × (on
 * hover) unlinks it.
 */
function InsightMini({ insight, onOpen, onUnlink }: { insight: Insight; onOpen: () => void; onUnlink: () => void }) {
  return (
    <div className="insight-mini">
      <button className="insight-mini-body" onClick={onOpen}>
        <span className="insight-mini-text">{insight.text || insight.link}</span>
      </button>
      {(insight.link || insight.source) && (
        <span className="insight-mini-source">{insight.link ? <SiteLink link={insight.link} source={insight.source} /> : insight.source}</span>
      )}
      <button className="icon-button insight-unlink" aria-label="Unlink this insight" onClick={onUnlink}>
        <CloseIcon />
      </button>
    </div>
  );
}

/** A plus, for adding. */
function PlusIcon() {
  return (
    <svg className="plus-icon" width="16" height="16" viewBox="0 0 16 16" aria-hidden>
      <path d="M8 3v10M3 8h10" />
    </svg>
  );
}

/** One of the user's product areas or topics, as a badge: an area outlined, a topic tinted. */
export function ChoiceBadge({ look, name }: { look: "area" | "topic"; name: string }) {
  return <span className={`badge choice-badge ${look}`}>{name}</span>;
}

/**
 * A pick from one of the user's lists (product areas, topics), shown as its badge, which opens the
 * list, each choice with its group; the first choice takes it off. With none picked it shows `empty`,
 * faint. A choice since taken off the list stays until another is picked.
 */
export function ChoicePick({
  name,
  look,
  value,
  choices,
  empty,
  none,
  onChange,
}: {
  name: string;
  look: "area" | "topic";
  value: string | undefined;
  choices: Choice[];
  /** What it says while none is picked. */
  empty: string;
  /** The menu's first choice, which takes it off. */
  none: string;
  onChange: (v: string | undefined) => void;
}) {
  const current = value ?? "";
  const known = !current || choices.some((c) => c.name === current);
  const options = [
    { value: "", text: none, label: <span className="choice-none">{none}</span> },
    ...(known ? [] : [{ value: current, text: current, label: <ChoiceBadge look={look} name={current} /> }]),
    ...choices.map((c) => ({
      value: c.name,
      text: c.group ? `${c.name}, ${c.group}` : c.name,
      label: (
        <>
          <ChoiceBadge look={look} name={c.name} />
          {c.group && <span className="muted choice-group">{c.group}</span>}
        </>
      ),
    })),
  ];
  return (
    <span className={`badge-pick choice-pick${current ? "" : " empty"}`}>
      <PillSelect name={name} value={current} options={options} trigger={current ? <ChoiceBadge look={look} name={current} /> : <span className="choice-none">{empty}</span>} onChange={(v) => onChange(v || undefined)} />
    </span>
  );
}

const isAnswerFilters = (v: unknown): v is AnswerFilters =>
  typeof v === "object" && v !== null && !Array.isArray(v) && Object.values(v).every((x) => typeof x === "string");

/**
 * The menu picking which opportunities are shown by their answer to one scored question: any, those
 * not answered yet, or one answer's, each with how many have it.
 */
function AnswerFilter({ field, label, value, items, scoring, onChange }: { field: ScoredField; label: string; value: string; items: BacklogItem[]; scoring: BacklogScoring; onChange: (v: string) => void }) {
  const count = (answer: string | undefined) => items.filter((i) => i.answers[field] === answer).length;
  const options = [
    { value: "all", text: `Any ${label === "KPI" ? label : label.toLowerCase()}`, label: `Any ${label === "KPI" ? label : label.toLowerCase()}` },
    { value: "none", text: "Not answered", label: <>Not answered <span className="segmented-note">{count(undefined)}</span></> },
    ...scoring[field].map((o) => ({
      value: o.answer,
      text: answerTitle(scoring, field, o.answer),
      label: (
        <>
          <AnswerBadge field={field} answer={o.answer} title={answerTitle(scoring, field, o.answer)} />
          <span className="segmented-note">{count(o.answer)}</span>
        </>
      ),
    })),
  ];
  const current = options.some((o) => o.value === value) ? value : "all";
  return <PillSelect name={label} value={current} options={options} trigger={current === "all" ? label : `${label}: ${current === "none" ? "not answered" : current}`} onChange={onChange} />;
}

/** The menu picking which kind of work's opportunities are shown: any, those with none yet, or one work type's, each with how many have it. */
function WorkTypeFilter({ items, value, onChange }: { items: BacklogItem[]; value: string; onChange: (v: string) => void }) {
  const count = (type: string | undefined) => items.filter((i) => i.workType === type).length;
  const options = [
    { value: "all", text: "Any work type", label: "Any work type" },
    { value: "none", text: "No work type", label: <>No work type <span className="segmented-note">{count(undefined)}</span></> },
    ...WORK_TYPES.map((t) => ({ value: t, text: t, label: <>{t} <span className="segmented-note">{count(t)}</span></> })),
  ];
  const current = options.some((o) => o.value === value) ? value : "all";
  return <PillSelect name="Work type" value={current} options={options} trigger={current === "all" ? "Work type" : `Work type: ${current === "none" ? "none" : current}`} onChange={onChange} />;
}

/** The menu picking which product area's things are shown: all, those with none yet, or one area's. */
export function AreaFilter({ areas, value, onChange, align }: { areas: Choice[]; value: string; onChange: (v: string) => void; align?: "left" | "right" }) {
  const options = [
    { value: "all", text: "All areas", label: "All areas" },
    { value: "none", text: "No product area", label: "No product area" },
    ...areas.map((a) => ({ value: a.name, text: a.name, label: a.name })),
  ];
  return <PillSelect name="Product area" value={options.some((o) => o.value === value) ? value : "all"} options={options} onChange={onChange} align={align} />;
}

/** What went wrong adding an opportunity to a sprint, by its id, kept while Mochi runs so it's still there after its details close and open again. */
const sprintAddErrors = new Map<string, string>();

/** The Jira project the Epics area follows, and its sprints an opportunity can be added to, read again whenever a job finishes. */
function useSprintsToAddTo(): { project: string | null; sprints: { which: SprintChoice; name: string }[] } {
  const version = useSyncExternalStore(dataVersion.subscribe, dataVersion.get);
  const [found, setFound] = useState<{ project: string | null; sprints: { which: SprintChoice; name: string }[] }>({ project: null, sprints: [] });
  useEffect(() => {
    Promise.all([db.getSetting(EPICS_PROJECT_SETTING), db.getSprintEpics()]).then(
      ([project, reads]) => setFound({ project: project || null, sprints: sprintsToAddTo(project || null, reads) }),
      () => {},
    );
  }, [version]);
  return found;
}

/**
 * Add to sprint, before an opportunity's status: it opens the sprints the Epics area has read for its
 * Jira project (by which and by name), and picking one creates the opportunity's issue in it. Once it has
 * its issue, the issue's key stands in its place, with its sprint on hover. Out of reach, with why on
 * hover, until Epics is on, follows a project and has read a sprint, and while it's being added.
 */
function AddToSprint({ item, site, onError }: { item: BacklogItem; site: string | null; onError: (error: string | null) => void }) {
  const epicsOn = useAreaOn("epics");
  const { project, sprints } = useSprintsToAddTo();
  const busy = useRunningJobs().includes(sprintAddKey(item.id));
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useDismiss(open, ref, () => setOpen(false));
  if (item.issue) {
    const href = item.issue.link ? cloudJiraLink(item.issue.link, site) : site ? `${site}/browse/${item.issue.key}` : null;
    return (
      <HoverTip text={item.issue.sprint ? `In ${item.issue.sprint}` : "Not in a sprint"}>
        <JiraKey type={null} href={href} className="plan-key backlog-sprint-key">
          {item.issue.key}
        </JiraKey>
      </HoverTip>
    );
  }
  const why = !epicsOn
    ? "Turn on Epics in Settings to add opportunities to its sprints"
    : !project
      ? "Pick a Jira project in the Epics area to add opportunities to its sprints"
      : !sprints.length
        ? `Open the Epics area to read ${project}'s sprints first`
        : !item.title.trim()
          ? "Give it a title first: that's its issue's summary"
          : null;
  const add = (which: SprintChoice) => {
    setOpen(false);
    if (!project) return;
    sprintAddErrors.delete(item.id);
    onError(null);
    addOpportunityToSprint(item.id, project, which).then(
      (r) => {
        if (r.error) sprintAddErrors.set(item.id, r.error);
        onError(r.error ?? null);
      },
      (e: Error) => {
        sprintAddErrors.set(item.id, e.message);
        onError(e.message);
      },
    );
  };
  return (
    <HoverTip text={why}>
      <div className="multi-filter pill-select backlog-sprint-pick" ref={ref}>
        <button
          className={`filter-select${open ? " open" : ""}`}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-disabled={!!why || busy}
          disabled={busy}
          onClick={() => !why && setOpen(!open)}
        >
          Add to sprint
          <Chevron />
        </button>
        {open && (
          <div ref={keepInside} className="multi-filter-menu sprint-add-menu" role="menu" aria-label={`Add to a sprint in ${project}`}>
            {sprints.map((s) => (
              <button key={s.which} role="menuitem" className="multi-filter-option" onClick={() => add(s.which)}>
                <span className="kind-option">
                  <span>{SPRINT_LABEL[s.which]}</span>
                  {s.name.toLowerCase() !== SPRINT_LABEL[s.which].toLowerCase() && <span className="muted">{s.name}</span>}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    </HoverTip>
  );
}

const WORK_TYPE_CHOICES: Choice[] = WORK_TYPES.map((name) => ({ name }));

/**
 * Everything about the open opportunity, to change: its title with its status after it, any Jira issues
 * its text links to, its product area and answers, each a badge that opens its choices, with its
 * priority score under them, its summary, the user problem it solves and its notes, then the insights that support it in a row of tiles to scroll through, after a square +
 * that links another or writes a new one.
 */
function OpportunityDetail({
  item,
  scoring,
  insights,
  areas,
  site,
  onSave,
  onSaveInsight,
  onAddInsight,
  chatting,
  onChat,
  onClose,
}: {
  item: BacklogItem;
  scoring: BacklogScoring;
  insights: Insight[];
  areas: Choice[];
  site: string | null;
  onSave: (item: BacklogItem) => void;
  onSaveInsight: (insight: Insight) => void;
  onAddInsight: (insight: Insight) => void;
  /** Whether its fill-in chat is open; Chat opens it, or closes it. */
  chatting: boolean;
  onChat: () => void;
  onClose: () => void;
}) {
  const set = (change: Partial<BacklogItem>) => onSave({ ...item, ...change });
  const answer = (field: ScoredField, value: string) => {
    const answers = { ...item.answers };
    if (value) answers[field] = value;
    else delete answers[field];
    set({ answers });
  };
  const { score } = backlogScore(item, scoring);
  const supporting = insightsFor(item.id, insights);
  const [adding, setAdding] = useState(false);
  const jira = jiraLinksIn(item);
  const [sprintError, setSprintError] = useState(() => sprintAddErrors.get(item.id) ?? null);
  return (
    <div className="backlog-detail">
      <header className="column-header backlog-detail-head">
        <Field label="Title" value={item.title} onSave={(title) => set({ title })} className="backlog-title-field" placeholder="What's the opportunity?" />
        <AddToSprint item={item} site={site} onError={setSprintError} />
        <StatusPick status={item.status} onChange={(status) => set({ status })} />
        <button
          className={`project-chat-button backlog-chat-button${chatting ? " on" : ""}`}
          aria-pressed={chatting}
          aria-label={chatting ? `Close the chat filling in ${item.title}` : `Chat with Mochi to fill in ${item.title}`}
          onClick={onChat}
        >
          Chat
        </button>
        <button className="icon-button" title="Close" aria-label={`Close ${item.title}`} onClick={onClose}>
          <CloseIcon />
        </button>
      </header>
      {sprintError && <p className="error small backlog-sprint-error">{sprintError}</p>}
      {item.suggested && (
        <p className="backlog-score-line small muted">
          Suggested{item.suggested.by ? ` by ${item.suggested.by}` : ""}
          {item.suggested.link && (
            <>
              {" "}
              <ExternalLink href={item.suggested.link}>in Slack</ExternalLink>
            </>
          )}
        </p>
      )}
      {jira.length > 0 && (
        <p className="backlog-score-line small">
          {jira.map((j) => (
            <JiraKey key={j.key} type={null} href={cloudJiraLink(j.link, site)} className="plan-key">
              {j.key}
            </JiraKey>
          ))}
        </p>
      )}
      <div className="backlog-answers">
        {(areas.length > 0 || item.area) && (
          <ChoiceRow label="Product area">
            <ChoicePick name="Product area" look="area" value={item.area} choices={areas} empty="No product area" none="No product area" onChange={(area) => set({ area })} />
          </ChoiceRow>
        )}
        <ChoiceRow label="Work type">
          <ChoicePick name="Work type" look="area" value={item.workType} choices={WORK_TYPE_CHOICES} empty="No work type" none="No work type" onChange={(workType) => set({ workType })} />
        </ChoiceRow>
        {SCORED_FIELDS.map(({ field, label, question }) => (
          <ChoiceRow key={field} label={label} title={question}>
            <AnswerPick field={field} label={label} value={item.answers[field]} scoring={scoring} onChange={(v) => answer(field, v)} />
          </ChoiceRow>
        ))}
        <ChoiceRow label="Priority score">{score === null ? <span className="choice-none">None</span> : <Score item={item} scoring={scoring} />}</ChoiceRow>
      </div>
      <Section name="Summary" folds={false}>
        <InlineText className="backlog-problem" label="Summary" placeholder="None entered" value={item.summary} onSave={(summary) => set({ summary })} multiline />
      </Section>
      <Section name="User problem it solves" folds={false}>
        <InlineText className="backlog-problem" label="User problem it solves" placeholder="None entered" value={item.problem} onSave={(problem) => set({ problem })} multiline />
      </Section>
      <Section name="Notes" count={item.notes.length}>
        <NoteList notes={item.notes} onChange={(notes) => set({ notes })} />
      </Section>
      <Section name="Supporting insights" count={supporting.length}>
        <div className="insight-mini-grid">
          <button className={`insight-add-tile${adding ? " on" : ""}`} title="Link an insight, or write a new one" aria-label="Link an insight, or write a new one" onClick={() => setAdding(!adding)}>
            <PlusIcon />
          </button>
          {supporting.map((i) => (
            <InsightMini key={i.id} insight={i} onOpen={() => openInInsights(i.id)} onUnlink={() => onSaveInsight(linked(i, item.id, false))} />
          ))}
        </div>
        {adding && (
        <LinkPicker
          placeholder="Find an insight, or write a new one…"
          find={(q) =>
            insights
              .filter((i) => !i.opportunities.includes(item.id) && insightMatches(i, q))
              .sort((a, b) => a.order - b.order)
              .map((i) => ({
                id: i.id,
                label: <span className="link-picker-text">{i.text || i.link}</span>,
              }))
          }
          onPick={(id) => {
            const i = insights.find((x) => x.id === id);
            if (i) onSaveInsight(linked(i, item.id, true));
          }}
          onCreate={{ label: (t) => `Add “${t}” as a new insight`, run: (t) => onAddInsight(newInsight(t, insights, new Date(), newId("i"), item.id)) }}
          onClose={() => setAdding(false)}
        />
        )}
      </Section>
    </div>
  );
}

/** Which sections of the details are folded away, by name: the same for every opportunity, and kept between launches. */
const FOLDED_KEY = "backlog:folded";
const isNameList = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === "string");

/**
 * A section of the details under its label, in gray as a project's details' Channels and Links are. One
 * that `folds` has an arrow, and is open until it's folded.
 */
function Section({ name, count, folds = true, children }: { name: string; count?: number; folds?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(() => !folds || !(remembered(FOLDED_KEY, isNameList) ?? []).includes(name));
  const toggle = () => {
    const folded = (remembered(FOLDED_KEY, isNameList) ?? []).filter((n) => n !== name);
    remember(FOLDED_KEY, open ? [...folded, name] : folded);
    setOpen(!open);
  };
  if (!folds)
    return (
      <section className="backlog-section">
        <span className="backlog-section-label">
          {name}
          {count !== undefined && <span className="timestamp">{count}</span>}
        </span>
        <div className="backlog-section-body">{children}</div>
      </section>
    );
  return (
    <section className="backlog-section">
      <FoldLabel label={name} count={count} open={open} onToggle={toggle} />
      <Reveal open={open}>
        <div className="backlog-section-body">{children}</div>
      </Reveal>
    </section>
  );
}

/** An area's search box: S goes to it (see appKey), and shows in it while it's empty. */
export function SearchBox({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const dialogOpen = !!document.querySelector(".modal:not(.docked)");
      if (appKey(e, { windows: isWindows, active: document.activeElement as HTMLElement | null, dialogOpen }) !== "search") return;
      e.preventDefault();
      box.current?.focus();
      box.current?.select();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return (
    <span className="search-box">
      <input ref={box} className="backlog-search" type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder="Search" aria-label={label} />
      {!value && <Kbd keys="S" outlined />}
    </span>
  );
}

/** A label and its choice, as a row of a grid of them (the details', an insight card's). */
export function ChoiceRow({ label, title, children }: { label: string; title?: string; children: ReactNode }) {
  return (
    <>
      <HoverTip text={title}>
        <span className="backlog-label small muted">{label}</span>
      </HoverTip>
      <span className="backlog-choice">{children}</span>
    </>
  );
}

/** An opportunity's notes: each on its own line with × to remove it, and a box to add another. */
function NoteList({ notes, onChange }: { notes: string[]; onChange: (notes: string[]) => void }) {
  const [draft, setDraft] = useState("");
  return (
    <>
      {notes.length > 0 && (
        <ul className="notes-list">
          {notes.map((note, i) => (
            <li key={`${i}:${note}`} className="small">
              <span className="backlog-note">{note}</span>
              <button className="icon-button" aria-label="Remove this note" title="Remove this note" onClick={() => onChange(notes.filter((_, j) => j !== i))}>
                <CloseIcon />
              </button>
            </li>
          ))}
        </ul>
      )}
      <form
        className="add-task backlog-note-add"
        onSubmit={(e) => {
          e.preventDefault();
          const note = draft.trim();
          if (!note) return;
          onChange([...notes, note]);
          setDraft("");
        }}
      >
        <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Add a note" aria-label="Add a note" />
        {draft.trim() && <Kbd keys="↵" outlined />}
      </form>
    </>
  );
}
