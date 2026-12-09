import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { appKey } from "../appKeys";
import { isWindows } from "../platform";
import { inArea, matchesSearch, titlesFirst, type BacklogItem, type Choice } from "../backlog";
import { insightMatches, linked, newInsight, opportunityForInsight, sortInsights, type Insight, type InsightSort } from "../insights";
import type { NewOpportunity } from "../schema";
import { AreaFilter, ChoicePick, ChoiceRow, INSIGHT_OPEN_KEY, SearchBox, isText, LinkPicker, newId, openInBacklog, remember, remembered, StatusBadge, useBacklogData } from "./BacklogArea";
import { CloseIcon, InlineText, Kbd, Segmented } from "./common";
import { insightsFromLink, suggestInsightPlace } from "../jobs";
import { SiteLink } from "./LinkChips";
import { PillSelect } from "./TaskFilters";

/** Which topic's and which product area's insights are shown, remembered between launches: "all", "none" (none yet), or one's name. */
const TOPIC_KEY = "insights:topic";
const AREA_KEY = "insights:area";
/** Newest or oldest added first, remembered between launches. */
const SORT_KEY = "insights:sort";
const isSort = (v: unknown): v is InsightSort => v === "newest" || v === "oldest";
const SORTS: { value: InsightSort; text: string; label: string }[] = [
  { value: "newest", text: "Newest", label: "Newest" },
  { value: "oldest", text: "Oldest", label: "Oldest" },
];


/**
 * The Insights area: what users said and what the numbers show, the evidence for the Backlog's
 * opportunities, kept in Mochi and nowhere else. One card for each, in rows, newest added first (or
 * oldest, from the Sort menu), with
 * everything about it changed right there: its topic and product area, the opportunities it supports,
 * its words and its link. Add (or N) opens a window to add more: from a link Mochi reads for them, or
 * one written in. Opened from an opportunity, the insight's card is scrolled to and marked.
 */
export function InsightsArea() {
  const store = useBacklogData();
  const [search, setSearch] = useState("");
  const [topic, setTopic] = useState<string>(() => remembered(TOPIC_KEY, isText) ?? "all");
  const [area, setArea] = useState<string>(() => remembered(AREA_KEY, isText) ?? "all");
  const [sort, setSort] = useState<InsightSort>(() => remembered(SORT_KEY, isSort) ?? "newest");
  const [marked, setMarked] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const { data } = store;

  // N (or ⌘N, Ctrl+N on Windows) opens Add, as it goes to Add a task in Tasks (see appKey).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const dialogOpen = !!document.querySelector(".modal:not(.docked)");
      if (appKey(e, { windows: isWindows, active: document.activeElement as HTMLElement | null, dialogOpen }) !== "new_task") return;
      e.preventDefault();
      setAdding(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // An insight opened from an opportunity: shown whatever the filters, scrolled to and marked for a moment.
  useEffect(() => {
    if (!data) return;
    const id = remembered(INSIGHT_OPEN_KEY, isText);
    remember(INSIGHT_OPEN_KEY, null);
    if (!id || !data.insights.some((i) => i.id === id)) return;
    setSearch("");
    setTopic("all");
    setArea("all");
    setMarked(id);
    const t = setTimeout(() => setMarked(null), 2400);
    return () => clearTimeout(t);
  }, [data === null]);
  useEffect(() => {
    if (marked) document.querySelector(`[data-insight="${marked}"]`)?.scrollIntoView({ block: "center" });
  }, [marked]);

  // Worked out again when what's asked for changes, not as a card is changed, so it stays where it is.
  const ids = useMemo(() => {
    if (!data) return [];
    return sortInsights(
      data.insights.filter((i) => inArea(i.topic, topic) && inArea(i.area, area) && insightMatches(i, search)),
      sort,
    ).map((i) => i.id);
  }, [data === null, data?.insights.length, topic, area, search, sort]);

  if (!data) return null;
  const byId = new Map(data.insights.map((i) => [i.id, i]));
  const shown = ids.flatMap((id) => byId.get(id) ?? []);

  return (
    <section className="column detail-pane insights-area">
      <div className="insights-top">
        <header className="column-header backlog-head">
          <div className="title-line">
            <h2>User insights</h2>
            <span className="muted small">
              {data.insights.length.toLocaleString("en-US")} insight{data.insights.length === 1 ? "" : "s"} collected
            </span>
          </div>
          <div className="backlog-tools">
            <SearchBox value={search} onChange={setSearch} label="Search the insights" />
            {data.topics.length > 0 && (
              <PillSelect
                name="Topic"
                value={data.topics.some((t) => t.name === topic) || topic === "none" ? topic : "all"}
                options={[
                  { value: "all", text: "All topics", label: "All topics" },
                  { value: "none", text: "No topic", label: "No topic" },
                  ...data.topics.map((t) => ({ value: t.name, text: t.name, label: <>{t.name} <span className="segmented-note">{data.insights.filter((i) => i.topic === t.name).length}</span></> })),
                ]}
                onChange={(t) => {
                  setTopic(t);
                  remember(TOPIC_KEY, t);
                }}
              />
            )}
            {data.areas.length > 0 && (
              <AreaFilter
                areas={data.areas}
                value={area}
                onChange={(a) => {
                  setArea(a);
                  remember(AREA_KEY, a);
                }}
              />
            )}
            <PillSelect
              name="Sort by"
              value={sort}
              options={SORTS}
              onChange={(s) => {
                setSort(s);
                remember(SORT_KEY, s);
              }}
              align="right"
            />
            <button className="insights-add-button" onClick={() => setAdding(true)} aria-label="Add insights">
              Add
              <Kbd keys="N" outlined />
            </button>
          </div>
        </header>
      </div>
      {adding && <AddInsights topics={data.topics} areas={data.areas} items={data.items} insights={data.insights} onAdd={store.addInsight} onAddItem={store.addItem} onClose={() => setAdding(false)} />}
      {data.insights.length === 0 ? (
        <p className="muted small">No insights yet. Add one above: something a user said, a number, or a link.</p>
      ) : shown.length === 0 ? (
        <p className="muted small">Nothing here matches.</p>
      ) : (
        <div className="insight-grid">
          {shown.map((i) => (
            <InsightTile key={i.id} insight={i} items={data.items} topics={data.topics} areas={data.areas} marked={i.id === marked} onSave={store.saveInsight} onRemove={() => store.removeInsight(i.id)} />
          ))}
        </div>
      )}
    </section>
  );
}

/**
 * The window that adds insights: by processing a document at a link, which Mochi reads for the quotes and numbers in it
 * (see insightsFromLink) while the window closes and the bottom bar shows it working; or one insight
 * written in, with its source, link, topic, product area and the opportunities it supports, which
 * Mochi can suggest from its words (the bottom bar showing it working). When none fits one that asks
 * for something or reports a bug, the suggestion is a new opportunity, shown as New until the insight
 * is added and made then. Escape or Cancel closes it.
 */
function AddInsights({
  topics,
  areas,
  items,
  insights,
  onAdd,
  onAddItem,
  onClose,
}: {
  topics: Choice[];
  areas: Choice[];
  items: BacklogItem[];
  insights: Insight[];
  onAdd: (i: Insight) => void;
  onAddItem: (item: BacklogItem) => void;
  onClose: () => void;
}) {
  const [mode, setMode] = useState<"link" | "one">("link");
  const [url, setUrl] = useState("");
  const [text, setText] = useState("");
  const [source, setSource] = useState("");
  const [link, setLink] = useState("");
  const [topic, setTopic] = useState<string | undefined>();
  const [area, setArea] = useState<string | undefined>();
  const [opps, setOpps] = useState<string[]>([]);
  const [fresh, setFresh] = useState<NewOpportunity>(null);
  const [picking, setPicking] = useState(false);
  const [suggesting, setSuggesting] = useState(false);
  const suggest = () => {
    if (!text.trim() || suggesting) return;
    setSuggesting(true);
    suggestInsightPlace(text.trim(), source.trim())
      .then((s) => {
        if (s.topic) setTopic(s.topic);
        if (s.area) setArea(s.area);
        setOpps((chosen) => [...new Set([...chosen, ...s.opportunities])]);
        if (s.newOpportunity) setFresh(s.newOpportunity);
      })
      .catch(() => {})
      .finally(() => setSuggesting(false));
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const address = url.trim();
  const readable = /^https?:\/\/\S+$/.test(address);
  const find = () => {
    if (!readable) return;
    insightsFromLink(address).catch(() => {});
    onClose();
  };
  const addOne = () => {
    if (!text.trim()) return;
    const made = newInsight(text, insights, new Date(), newId("i"));
    const opp = opportunityForInsight(fresh ?? undefined, items, area, new Date(), newId("b"));
    if (opp?.made) onAddItem(opp.item);
    const supports = opp ? [...new Set([...opps, opp.item.id])] : opps;
    onAdd({ ...made, text: text.trim(), source: source.trim(), link: link.trim(), ...(topic ? { topic } : {}), ...(area ? { area } : {}), opportunities: supports });
    onClose();
  };
  return createPortal(
    <div className="modal-backdrop plan-modal-backdrop" onClick={onClose}>
      <div className="modal plan-modal add-insights" role="dialog" aria-label="Add insights" onClick={(e) => e.stopPropagation()}>
        <header className="column-header add-insights-head">
          <h2>Add insights</h2>
          <Segmented
            label="How to add them"
            value={mode}
            options={[
              { value: "link", label: "Process a document" },
              { value: "one", label: "One insight" },
            ]}
            onChange={setMode}
          />
        </header>
        {mode === "link" ? (
          <form
            className="add-insights-body"
            onSubmit={(e) => {
              e.preventDefault();
              find();
            }}
          >
            <input autoFocus className="add-insights-input" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="Paste a link: a Reddit thread, a forum post, a Google Doc, a Slack thread…" aria-label="Link to find insights in" />
            <p className="muted small add-insights-note">
              Mochi reads it and adds the quotes and numbers it finds, each with its topic, product area and the opportunities it supports. A doc, Confluence page, Slack thread or Jira issue is read
              through your connectors; any other page, Mochi fetches itself.
            </p>
          </form>
        ) : (
          <div className="backlog-answers add-insights-body add-insights-fields">
            <ChoiceRow label="Says">
              <textarea autoFocus className="add-insights-input" rows={4} value={text} onChange={(e) => setText(e.target.value)} placeholder="What they said, in quote marks, or the number and what it counts" aria-label="What it says" />
            </ChoiceRow>
            <ChoiceRow label="Source">
              <input className="add-insights-input" value={source} onChange={(e) => setSource(e.target.value)} placeholder="Where it came from" aria-label="Source" />
            </ChoiceRow>
            <ChoiceRow label="Link">
              <input className="add-insights-input" value={link} onChange={(e) => setLink(e.target.value)} placeholder="Where to read it" aria-label="Link" />
            </ChoiceRow>
            <ChoiceRow label="Topic">
              <ChoicePick name="Topic" look="topic" value={topic} choices={topics} empty="None" none="No topic" onChange={setTopic} />
            </ChoiceRow>
            <ChoiceRow label="Area">
              <ChoicePick name="Product area" look="area" value={area} choices={areas} empty="None" none="No product area" onChange={setArea} />
            </ChoiceRow>
            <ChoiceRow label="Opps">
              {opps.flatMap((id) => {
                const item = items.find((i) => i.id === id);
                return item ? (
                  <span key={id} className="badge insight-opp">
                    <span className="insight-opp-title">{item.title || "Untitled"}</span>
                    <button className="icon-button insight-opp-unlink" aria-label={`Take off ${item.title}`} onClick={() => setOpps(opps.filter((o) => o !== id))}>
                      <CloseIcon size={8} />
                    </button>
                  </span>
                ) : [];
              })}
              {fresh && (
                <span className="badge insight-opp insight-opp-new" title="Made when you add the insight">
                  <span className="insight-opp-title">New: {fresh.title}</span>
                  <button className="icon-button insight-opp-unlink" aria-label={`Don't make ${fresh.title}`} onClick={() => setFresh(null)}>
                    <CloseIcon size={8} />
                  </button>
                </span>
              )}
              {picking ? (
                <LinkPicker
                  placeholder="Find an opportunity…"
                  find={(q) =>
                    titlesFirst(
                      items.filter((i) => !opps.includes(i.id) && matchesSearch(i, q)).sort((a, b) => a.order - b.order),
                      q,
                    ).map((i) => ({
                        id: i.id,
                        label: (
                          <>
                            <span className="link-picker-text">{i.title || "Untitled"}</span>
                            <StatusBadge status={i.status} />
                          </>
                        ),
                      }))
                  }
                  onPick={(id) => setOpps((chosen) => (chosen.includes(id) ? chosen : [...chosen, id]))}
                  onClose={() => setPicking(false)}
                />
              ) : (
                <button className="badge insight-opp-add" aria-label="Link an opportunity it supports" onClick={() => setPicking(true)}>
                  {opps.length || fresh ? "+" : "Link one"}
                </button>
              )}
            </ChoiceRow>
          </div>
        )}
        <footer className="plan-modal-actions edit-actions compose-actions">
          {mode === "one" && (
            <button className="link-button add-insights-suggest" disabled={!text.trim() || suggesting} onClick={suggest}>
              Suggest topic, area and opps
            </button>
          )}
          <button className="cta-ghost" onClick={onClose}>
            Cancel
          </button>
          {mode === "link" ? (
            <button className="cta-primary" disabled={!readable} onClick={find}>
              Find insights
            </button>
          ) : (
            <button className="cta-primary" disabled={!text.trim()} onClick={addOne}>
              Add insight
            </button>
          )}
        </footer>
      </div>
    </div>,
    document.body,
  );
}

/**
 * An insight's card: its topic, product area and the
 * opportunities it supports, each a labeled row of small badges (the topic and area each a menu, each
 * opportunity opening in the Backlog, with × to unlink it, and one to link another). With more than
 * one opportunity, the first shows with "+N" after it, which on hover opens a panel of them all, as wide
 * as the card. Then its words, and at its foot, under a line, its link as the site it's on, and on
 * hover a Remove button. Every field is changed where it is.
 */
function InsightTile({
  insight,
  items,
  topics,
  areas,
  marked,
  onSave,
  onRemove,
}: {
  insight: Insight;
  items: BacklogItem[];
  topics: Choice[];
  areas: Choice[];
  marked: boolean;
  onSave: (i: Insight) => void;
  onRemove: () => void;
}) {
  const [linking, setLinking] = useState(false);
  const [removing, setRemoving] = useState(false);
  const set = (change: Partial<Insight>) => onSave({ ...insight, ...change });
  const supports = insight.opportunities.flatMap((id) => items.find((i) => i.id === id) ?? []);
  const oppBadge = (item: BacklogItem) => (
    <span key={item.id} className="badge insight-opp" onClick={() => openInBacklog(item.id)}>
      <button className="insight-opp-title" aria-label={`Open ${item.title || "Untitled"} in the Backlog`}>
        {item.title || "Untitled"}
      </button>
      <button
        className="icon-button insight-opp-unlink"
        aria-label={`Unlink ${item.title}`}
        onClick={(e) => {
          e.stopPropagation();
          set(linked(insight, item.id, false));
        }}
      >
        <CloseIcon size={8} />
      </button>
    </span>
  );
  return (
    <article className={`card insight-tile${marked ? " marked" : ""}`} data-insight={insight.id}>
      <div className="insight-tile-fields">
        {(topics.length > 0 || insight.topic) && (
          <ChoiceRow label="Topic">
            <ChoicePick name="Topic" look="topic" value={insight.topic} choices={topics} empty="None" none="No topic" onChange={(topic) => set({ topic })} />
          </ChoiceRow>
        )}
        {(areas.length > 0 || insight.area) && (
          <ChoiceRow label="Area">
            <ChoicePick name="Product area" look="area" value={insight.area} choices={areas} empty="None" none="No product area" onChange={(area) => set({ area })} />
          </ChoiceRow>
        )}
        <ChoiceRow label="Opp">
          <span className="insight-opps">
            {supports.length > 0 && oppBadge(supports[0])}
            {supports.length > 1 && (
              <span className="insight-opp-more" tabIndex={0} aria-label={`${supports.length - 1} more opportunities`}>
                <span className="badge insight-opp-count">+{supports.length - 1}</span>
                <span className="insight-opp-all">{supports.map(oppBadge)}</span>
              </span>
            )}
            {!linking && (
              <button className={`badge insight-opp-add${supports.length ? " another" : ""}`} aria-label="Link it to an opportunity it supports" onClick={() => setLinking(true)}>
                {supports.length ? "+" : "Link one"}
              </button>
            )}
          </span>
        </ChoiceRow>
      </div>
      {linking && (
        <LinkPicker
          placeholder="Find an opportunity…"
          find={(q) =>
            titlesFirst(
              items.filter((i) => !insight.opportunities.includes(i.id) && matchesSearch(i, q)).sort((a, b) => a.order - b.order),
              q,
            ).map((i) => ({
                id: i.id,
                label: (
                  <>
                    <span className="link-picker-text">{i.title || "Untitled"}</span>
                    <StatusBadge status={i.status} />
                  </>
                ),
              }))
          }
          onPick={(id) => set(linked(insight, id, true))}
          onClose={() => setLinking(false)}
        />
      )}
      <InlineText className="insight-tile-text" label="What it says" placeholder="What they said, or the number and what it counts" value={insight.text} onSave={(text) => set({ text })} multiline />
      <div className="insight-tile-foot small">
        {removing ? (
          <span className="insight-tile-confirm">
            Remove this insight?
            <button className="link-button small danger" onClick={onRemove}>
              Remove
            </button>
            <button className="link-button small" onClick={() => setRemoving(false)}>
              Keep it
            </button>
          </span>
        ) : (
          <>
            {insight.link ? (
              <SiteLink link={insight.link} source={insight.source} />
            ) : (
              <InlineText className="insight-tile-link" label="Link" placeholder="Add a link" value="" onSave={(link) => set({ link })} />
            )}
            <button className="cta-ghost insight-tile-remove" onClick={() => setRemoving(true)}>
              Remove
            </button>
          </>
        )}
      </div>
    </article>
  );
}
