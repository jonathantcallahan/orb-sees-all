import { useEffect, useRef, useState } from "react";
import { addManualTask, setTaskState } from "../db";
import { assessPendingTasks } from "../jobs";
import type { QuickReply } from "../schema";
import { stateOf, type TaskState } from "../tasks";
import { formatWhen } from "../scheduler";
import { nextOpen, openOnShow } from "../inbox";
import { isMovedUpdate } from "../inboxMoves";
import { CloseIcon, ExternalLink, Spinner } from "./common";

const SOURCE_LABEL = { slack: "Slack", email: "Email" } as const;

/**
 * Slack messages and emails waiting on a response from the user. Clicking one opens it beside the
 * inbox (see InboxDetail), where Draft response opens a chat with Claude to write the reply. Inbox
 * items aren't tasks: one that turns out to need real work can be made into a task (Create as task),
 * which takes it out of the inbox. A message that's already on the task list (`taskIds`) doesn't show
 * here as well.
 */
export function Inbox({
  replies,
  states,
  taskIds,
  busy = false,
  keepTitle = false,
  selected = null,
  onSelect,
  onChange,
}: {
  replies: QuickReply[];
  states: Map<string, TaskState>;
  taskIds: Set<string>;
  /** The task refresh that fills it is running: a spinner by its title. */
  busy?: boolean;
  /** Shown when it's empty too, saying "All caught up" (the Updates area); otherwise it's left out. */
  keepTitle?: boolean;
  /** The message open beside the inbox (see useInboxSelection). */
  selected?: string | null;
  /** Opens a message beside the inbox; without it, the rows can't be opened. */
  onSelect?: (id: string) => void;
  onChange: () => void;
}) {
  const open = openReplies(replies, states, taskIds);
  if (open.length === 0 && !keepTitle) return null;

  return (
    <section className="inbox">
      <h4 className="section-title">
        Inbox {open.length > 0 && <span className="muted">{open.length}</span>}
        {busy && (
          <span className="section-spinner" title="Looking for new messages…" aria-label="Looking for new messages">
            <Spinner />
          </span>
        )}
      </h4>
      {open.length > 0 ? (
        <div className="inbox-list">
        {open.map((r) => (
          <InboxItem key={r.id} reply={r} selected={r.id === selected} onSelect={onSelect && (() => onSelect(r.id))} onChange={onChange} />
        ))}
        </div>
      ) : (
        <p className="small caught-up">All caught up</p>
      )}
    </section>
  );
}

/** The inbox's messages still waiting: not done or dismissed, and not on the task list (`taskIds`). */
export function openReplies(replies: QuickReply[], states: Map<string, TaskState>, taskIds: Set<string>): QuickReply[] {
  return replies.filter((r) => {
    const st = stateOf(states, r.id);
    return !st.done && !st.dismissed && !taskIds.has(r.id);
  });
}

/**
 * Which inbox message is open beside the inbox. Each time the inbox comes into view (`shown`), its
 * first message opens unless one already is (see openOnShow); when the open one leaves the inbox, the
 * next opens (see nextOpen).
 */
export function useInboxSelection(open: QuickReply[], shown: boolean): [string | null, (id: string | null) => void] {
  const [selected, select] = useState<string | null>(null);
  const order = useRef<string[]>([]);
  const ids = open.map((r) => r.id);
  const key = ids.join("\n");
  useEffect(() => {
    if (selected && !ids.includes(selected)) select(nextOpen(order.current, ids, selected));
    order.current = ids;
  }, [key]);
  useEffect(() => {
    if (shown) select(openOnShow(ids, selected));
  }, [shown]);
  return [selected, select];
}

/** One inbox row: who it's from and what they asked. Clicking it opens it beside the inbox. */
function InboxItem({ reply: r, selected, onSelect, onChange }: { reply: QuickReply; selected: boolean; onSelect?: () => void; onChange: () => void }) {
  return (
    <div
      className={`card inbox-item${selected ? " selected" : ""}${onSelect ? " selectable" : ""}`}
      title={r.where ?? undefined}
      tabIndex={onSelect ? 0 : undefined}
      aria-current={selected || undefined}
      onClick={(e) => {
        if (!(e.target as HTMLElement).closest("a, button")) onSelect?.();
      }}
      onKeyDown={(e) => {
        if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          onSelect?.();
        }
      }}
    >
      <div className="inbox-row">
        <span className={`source ${r.source}`}>{SOURCE_LABEL[r.source]}</span>
        <span className="inbox-from">{r.from}</span>
        <span className="inbox-summary">{r.summary}</span>
        {r.received && (
          <span className="inbox-time" title={new Date(r.received).toLocaleString()}>
            {formatWhen(r.received)}
          </span>
        )}
        <button
          className="icon-button inbox-action"
          title="Mark as handled"
          aria-label="Mark as handled"
          onClick={async () => {
            await setTaskState(r.id, { status: "done" });
            onChange();
          }}
        >
          <CloseIcon />
        </button>
      </div>
    </div>
  );
}

/**
 * An inbox message, open beside the inbox: what they asked, then who sent it where and when, right
 * over the message itself, then its actions (Create as task, and a link to the message in Slack or
 * Gmail). Its chat, to draft the reply, sits under these details (see ReplyChat).
 */
export function InboxDetail({ reply: r, onChange }: { reply: QuickReply; onChange: () => void }) {
  const [creating, setCreating] = useState(false);
  const [createFailed, setCreateFailed] = useState(false);
  // Set once the task exists, so a retry after a failed hand-off doesn't add it twice.
  const created = useRef(false);
  useEffect(() => {
    created.current = false;
    setCreateFailed(false);
  }, [r.id]);
  const createTask = async () => {
    setCreating(true);
    setCreateFailed(false);
    try {
      if (!created.current) {
        const where = r.where ? ` (${r.where})` : "";
        await addManualTask(`${r.from}: ${r.summary}`, null, `${r.from} asked${where}: ${r.summary}${r.link ? `\n${r.link}` : ""}`);
        created.current = true;
        assessPendingTasks().catch(() => {});
      }
      await setTaskState(r.id, { status: "done" });
      onChange();
    } catch {
      setCreateFailed(true);
    } finally {
      setCreating(false);
    }
  };
  return (
    <>
      <header className="column-header inbox-head">
        <h2 className="inbox-head-title">{r.summary}</h2>
      </header>
      <div className="inbox-body">
        <div className="inbox-meta small">
          <span className={`source ${r.source}`}>{SOURCE_LABEL[r.source]}</span>
          <span className="inbox-meta-from">{r.from}</span>
          {r.where && <span className="muted">{r.where}</span>}
          {r.received && (
            <span className="timestamp" title={new Date(r.received).toLocaleString()}>
              {formatWhen(r.received)}
            </span>
          )}
        </div>
        {/* A moved update is all in its title; a message waits for the refresh to read its text. */}
        {r.text ? (
          <p className="inbox-message">{r.text}</p>
        ) : (
          !isMovedUpdate(r.id) && <p className="muted small">The message itself shows here from the next refresh.</p>
        )}
      </div>
      <div className="inbox-actions">
        <button className={`link-button small${createFailed ? " error" : ""}`} title="Add this to your tasks and take it out of the inbox" disabled={creating} onClick={createTask}>
          {createFailed ? "Couldn't create it. Try again" : "Create as task"}
        </button>
        {r.link && (
          <ExternalLink href={r.link} className="link-button small inbox-open">
            Open in {r.source === "slack" ? "Slack" : "Gmail"}
          </ExternalLink>
        )}
      </div>
    </>
  );
}
