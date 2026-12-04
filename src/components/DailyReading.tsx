import { shockOrb } from "../orbEvents";
import { JiraLinkMark } from "./JiraIcons";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { NewsItem } from "../schema";
import { moveToInbox, setTaskState, type Project, type StoredReading } from "../db";
import { inboxItemFromUpdate, newsKey, projectUpdateKey, type UpdateItem } from "../inboxMoves";
import { stateOf, type TaskState } from "../tasks";
import { projectName } from "../projects";
import { briefingKey, briefingUnread, updateLabel } from "../reading";
import { formatWhen, localDate } from "../scheduler";
import { useJobStatus } from "../useAppData";
import { Disclosure, ExternalLink, Reveal, Spinner } from "./common";
import { ExplainChat } from "./ExplainChat";
import { DockedChat, useChatDock } from "./chatDock";

type Update = UpdateItem;

/** Project updates and news, newest first. */
function collectUpdates(projects: Project[], news: NewsItem[]): Update[] {
  const fromProjects = projects
    .filter((p) => !p.hidden)
    .flatMap((p) =>
      (p.snapshot?.recent_updates ?? []).map((u) => ({
        key: projectUpdateKey(p.channel_id, u),
        label: projectName(p),
        text: u.summary,
        link: u.link,
        date: u.date,
      })),
    );
  const fromNews = news.map((n) => ({ key: newsKey(n), label: updateLabel(n.where), text: n.headline, link: n.link, date: n.date }));
  return [...fromProjects, ...fromNews].sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));
}

/** The updates still to read: not dismissed, and not moved to the inbox (`inbox` holds its ids). */
export function openUpdates(projects: Project[], news: NewsItem[], states: Map<string, TaskState>, inbox: Set<string>): Update[] {
  return collectUpdates(projects, news).filter((u) => !stateOf(states, u.key).dismissed && !inbox.has(u.key));
}

/** "Open thread" for Slack, "Open email" for Gmail, "Open" for anything else. */
function sourceLabel(link: string): string {
  if (link.includes("slack.com")) return "Open thread";
  if (link.includes("mail.google.com") || link.startsWith("gmail:")) return "Open email";
  return "Open";
}

/** Stack of update cards, newest on top; marking one read reveals the next. */
/** How long marking an update read takes: the top card leaving and the stack moving up. */
const ADVANCE_MS = 230;

/**
 * Updates as a stack of cards, the newest on top. Dismissing one, or moving it to the inbox, slides
 * it off to the right, fading, its button turning to "✓ Dismissed" or "✓ Moved"; the cards behind
 * glide forward into place, one a hair after the other, and the new update's text fades in on the
 * card that rose.
 */
function UpdateStack({ updates, onRead, onMove }: { updates: Update[]; onRead: (u: Update) => Promise<void>; onMove: (u: Update) => Promise<void> }) {
  /** How the top card is leaving, while it does. */
  const [leavingBy, setLeavingBy] = useState<"dismiss" | "move" | null>(null);
  const leaving = leavingBy !== null;
  /** The update whose Explain this chat is open. */
  const [explaining, setExplaining] = useState<Update | null>(null);
  // In the Detail view the chat opens in the dock beside the updates, not as a window.
  const dock = useChatDock();
  const explain = (u: Update) => (dock ? dock.open(`explain:${u.key}`) : setExplaining(u));
  // The update the docked chat explains, as it is now; gone once it's read, which closes the chat.
  const docked = dock?.owner?.startsWith("explain:") ? updates.find((u) => `explain:${u.key}` === dock.owner) : undefined;
  /** The top card arrived by the stack moving up, so it doesn't also slide in. */
  const [advanced, setAdvanced] = useState(false);
  const top = updates[0];
  const leave = (by: "dismiss" | "move") => {
    setLeavingBy(by);
    shockOrb();
    // The stack moves up before the update is removed; the card that rose is the next one.
    setTimeout(
      () =>
        (by === "move" ? onMove : onRead)(top).finally(() => {
          setAdvanced(true);
          setLeavingBy(null);
        }),
      ADVANCE_MS,
    );
  };
  // Up to two cards peek out behind the top one, as plain edges the same size as it.
  const behind = Math.min(updates.length - 1, 2);
  // While the top card leaves, each card behind moves a step forward.
  const place = (depth: number) => (leaving ? depth - 1 : depth);
  // The stack holds one height while there are updates, so the page below never jumps: the tallest
  // of the updates, measured off-screen at the stack's width, and never shrinking until they're all read.
  const measure = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(0);
  const keys = updates.map((u) => u.key).join("|");
  useLayoutEffect(() => {
    const el = measure.current;
    if (!el) return;
    const read = () => {
      const tallest = Math.max(0, ...[...el.children].map((c) => (c as HTMLElement).offsetHeight));
      setHeight((h) => Math.max(h, tallest));
    };
    read();
    const observer = new ResizeObserver(() => {
      // A new width can make every update taller or shorter: measure afresh.
      setHeight(0);
      read();
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [keys]);
  return (
    // The gap the cards behind peek into stays as long as there are updates, even once fewer are left.
    <div className={`update-stack${leaving ? " advancing" : ""}`} style={{ marginBottom: 16, height: height || undefined }}>
      <div ref={measure} className="update-measure" aria-hidden>
        {updates.map((u) => (
          <div key={u.key} className="card update-card">
            <div className="update-meta small">
              <span className="update-label">{u.label}</span>
              {u.date && <span className="timestamp">{formatWhen(u.date)}</span>}
            </div>
            <p className="update-text">{u.text}</p>
            <div className="update-actions small">
              <span>&nbsp;</span>
            </div>
          </div>
        ))}
      </div>
      {Array.from({ length: behind }, (_, i) => behind - i).map((depth) => (
        <div
          key={depth}
          className="card update-card-behind"
          style={{
            transform: `translateY(${place(depth) * 8}px) scale(${1 - place(depth) * 0.04})`,
            opacity: 1 - place(depth) * 0.3,
            // The nearer card springs forward first, the one behind it a beat later.
            transitionDelay: leaving ? `${30 + (depth - 1) * 30}ms` : "0ms",
          }}
          aria-hidden
        />
      ))}
      <div key={top.key} className={`card update-card${leaving ? " leaving" : ""}${advanced ? " advanced" : ""}`}>
        <div className="update-meta small">
          <span className="update-label">{top.label}</span>
          {top.date && <span className="timestamp">{formatWhen(top.date)}</span>}
        </div>
        <p className="update-text">{top.text}</p>
        <div className="update-actions small">
          <span className="muted">{updates.length > 1 ? `${updates.length - 1} more` : "Last one"}</span>
          <span className="update-links">
            {top.link && (
              <ExternalLink href={top.link} className="link-button small source-link">
                <JiraLinkMark href={top.link} size={12} />
                {sourceLabel(top.link)}
              </ExternalLink>
            )}
            <button className="link-button small source-link explain-link" onClick={() => explain(top)}>
              Explain
            </button>
            <button
              className="link-button small move-to-inbox"
              title="Put this in your inbox, to draft a response or make it a task"
              disabled={leaving}
              onClick={() => leave("move")}
            >
              {leavingBy === "move" ? <span className="read-tick">✓ Moved</span> : "Move to inbox"}
            </button>
            <button className="link-button small mark-read" disabled={leaving} onClick={() => leave("dismiss")}>
              {leavingBy === "dismiss" ? <span className="read-tick">✓ Dismissed</span> : "Dismiss"}
            </button>
          </span>
        </div>
      </div>
      {explaining && <ExplainChat update={explaining} onClose={() => setExplaining(null)} />}
      {dock && docked && (
        <DockedChat dock={dock} owner={`explain:${docked.key}`}>
          <ExplainChat key={docked.key} update={docked} onClose={() => dock.close(`explain:${docked.key}`)} />
        </DockedChat>
      )}
    </div>
  );
}

/** The Orb's reading for today: a proposed focus, then what's new. */
export function DailyReading({
  reading,
  projects,
  news,
  states,
  inbox,
  busy,
  updatesBusy = false,
  alwaysOpen = false,
  onChange,
}: {
  /** A refresh that brings updates (a project's, or the task refresh's news) is running. */
  updatesBusy?: boolean;
  /** Both sections always shown, Updates saying "All caught up" when there are none, with no way to fold them away (the Detail view's Updates area). */
  alwaysOpen?: boolean;
  reading: StoredReading | null;
  projects: Project[];
  news: NewsItem[];
  states: Map<string, TaskState>;
  /** Ids of what's in the inbox: an update moved there shows there, not here. */
  inbox: Set<string>;
  busy: boolean;
  onChange: () => void;
}) {
  // Open or folded away, remembered between launches.
  const [open, setOpen] = useState(() => localStorage.getItem("briefing-open") !== "0");
  useEffect(() => localStorage.setItem("briefing-open", open ? "1" : "0"), [open]);
  const [updatesOpen, setUpdatesOpen] = useState(() => localStorage.getItem("updates-open") !== "0");
  useEffect(() => localStorage.setItem("updates-open", updatesOpen ? "1" : "0"), [updatesOpen]);
  const status = useJobStatus("reading");
  const current = reading?.date === localDate(new Date()) ? reading : null;
  // Marked read: "All caught up" in its place, until the next one is written.
  const briefingRead = !!current && !briefingUnread(current, states, current.date);
  const updates = openUpdates(projects, news, states, inbox);

  return (
    <>
      <section className="reading">
        <header className="column-header">
          <h4 className="section-title">Daily briefing</h4>
          <div className="row reading-header-actions">
            {/* Written again from the bottom bar's Refresh menu; a spinner here while it's written. */}
            {busy && (
              <span className="section-spinner" aria-label={status ?? "Writing the briefing"}>
                <Spinner />
              </span>
            )}
            {current && !briefingRead && (
              <button
                className="link-button small briefing-read"
                onClick={async () => {
                  await setTaskState(briefingKey(current), { dismissed: true });
                  onChange();
                }}
              >
                Mark as read
              </button>
            )}
            {!alwaysOpen && <Disclosure open={open} what="the briefing" onToggle={() => setOpen(!open)} />}
          </div>
        </header>
        <Reveal open={alwaysOpen || open} className="reading-body">
          {briefingRead ? (
            <p className="small caught-up">All caught up</p>
          ) : current ? (
            <div className="reading-text">
              {/* Spoken in a few short paragraphs. */}
              {current.text.split(/\n\s*\n/).map((para, i) => (
                <p key={i}>{para.trim()}</p>
              ))}
            </div>
          ) : (
            <p className="muted small">{busy ? "Demian is preparing your briefing…" : "No briefing yet today. It's written after Refresh all."}</p>
          )}
        </Reveal>
      </section>

      {/* Updates are their own section, folded away on their own. Read them all and it stays, saying so. */}
      {(updates.length > 0 || alwaysOpen) && (
        <section className="reading">
          <header className="column-header">
            <h4 className="section-title">
              Updates
              {updatesBusy && (
                <span className="section-spinner" title="Reading what's new…" aria-label="Reading what's new">
                  <Spinner />
                </span>
              )}
            </h4>
            <div className="row reading-header-actions">
              {!alwaysOpen && <Disclosure open={updatesOpen} what="updates" onToggle={() => setUpdatesOpen(!updatesOpen)} />}
            </div>
          </header>
          <Reveal open={alwaysOpen || updatesOpen} className="reading-body">
            {updates.length > 0 ? (
              <UpdateStack
                updates={updates}
                onRead={async (u) => {
                  await setTaskState(u.key, { dismissed: true });
                  onChange();
                }}
                onMove={async (u) => {
                  await moveToInbox(inboxItemFromUpdate(u));
                  onChange();
                }}
              />
            ) : (
              <p className="small caught-up">All caught up</p>
            )}
          </Reveal>
        </section>
      )}
    </>
  );
}

