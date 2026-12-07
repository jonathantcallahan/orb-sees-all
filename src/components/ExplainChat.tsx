import { useCallback, useEffect, useState } from "react";
import { setTaskState } from "../db";
import * as db from "../db";
import { startChatSession } from "../jobs";
import { explainPrompt, replyPrompt, watchChatPrompt, type ExplainedUpdate, type ReplyTopic } from "../openInClaude";
import { WATCH_CHAT, type WatchedTopic } from "../watched";
import { unsentMessages, useSessionProgress, type SessionLink } from "../sessions";
import { useJobStatus } from "../useAppData";
import { SessionChat, type SessionAsk } from "./TaskCard";

/**
 * A chat about something that isn't a task, in the same window as a task's: the first time it opens,
 * a session starts from `prompt`; later it reopens that conversation. Given `suggest`, it waits for
 * your first message instead, suggesting that one (Tab puts it in the box), and starts from it. Messages
 * the session hands over to send show in the chat to review and send.
 */
function TopicChat({
  id,
  prompt,
  suggest,
  bare,
  title,
  ask,
  onSent,
  onPlan,
  onClose,
}: {
  id: string;
  prompt: (firstMessage?: string) => string;
  /** Wait for your first message, suggesting this one. */
  suggest?: string;
  /** No header (title, close or line), for a chat that sits right under what it's about. */
  bare?: boolean;
  title: string;
  /** What the chat is about, in a box at its top; null for none (the inbox's, under the message itself). */
  ask: SessionAsk | null;
  /** A handed-over message was sent. */
  onSent?: () => void;
  /** The session wrote a new "[orb] plan" block: its lines. */
  onPlan?: (lines: string[]) => void;
  /** Closes the chat; none for one that stays put (the inbox's). */
  onClose?: () => void;
}) {
  const [link, setLink] = useState<SessionLink | undefined>();
  const reload = useCallback(() => {
    db.getSessionLinks().then((links) => setLink(links[id]), () => {});
  }, [id]);
  useEffect(() => {
    (async () => {
      if (!suggest && !(await db.getSessionLinks())[id]) await startChatSession(id, prompt(), reload);
      reload();
    })();
  }, [id]);
  // Waiting for your first message: none sent yet, so sending one starts the session.
  const waiting = !!suggest && !link;
  const progress = useSessionProgress(id, link, reload);
  const working = useJobStatus(`session:${id}`);
  const sentCount = link?.sentKeys?.length ?? 0;
  const planKey = progress?.plan ? JSON.stringify(progress.plan) : null;
  useEffect(() => {
    if (planKey && progress?.plan) onPlan?.(progress.plan.map((s) => s.title));
  }, [planKey]);
  useEffect(() => {
    if (sentCount > 0) onSent?.();
  }, [sentCount]);
  return (
    <SessionChat
      taskId={id}
      title={title}
      ask={ask}
      messages={progress?.messages ?? []}
      working={working ?? (link && !link.sessionId ? "Reading the source" : undefined)}
      toSend={progress ? unsentMessages(progress.sends, link) : []}
      canReply={suggest ? true : !!link?.sessionId}
      complete={waiting ? suggest : undefined}
      bare={bare}
      onSend={waiting ? (message) => startChatSession(id, prompt(message), reload).then(reload, reload) : undefined}
      plain
      onClose={onClose}
      onChange={reload}
    />
  );
}

/** An update's Explain: a session reads where the update came from and explains it, then answers follow-ups. */
export function ExplainChat({ update, onClose }: { update: ExplainedUpdate; onClose: () => void }) {
  return (
    <TopicChat
      id={update.key}
      prompt={() => explainPrompt(update)}
      title="Update detail chat"
      ask={{ step: null, title: `Explain the following update from ${update.label}`, note: update.text }}
      onClose={onClose}
    />
  );
}

/** A watched topic's Discuss: a session reads the latest on it, says where it stands, then answers follow-ups. */
export function WatchChat({
  topic,
  projectName,
  onActions,
  onClose,
}: {
  topic: WatchedTopic;
  projectName: string | null;
  /** The chat restated the conditional actions (an "[orb] plan" block): its lines. */
  onActions: (lines: string[]) => void;
  onClose: () => void;
}) {
  return (
    <TopicChat
      id={`${WATCH_CHAT}${topic.id}`}
      prompt={() => watchChatPrompt({ ...topic, projectName })}
      title="Watched topic chat"
      ask={{ step: null, title: `About the watched topic "${topic.topic}"`, note: topic.status?.summary ?? "" }}
      onPlan={onActions}
      onClose={onClose}
    />
  );
}

/** What the reply chat suggests saying first, which Tab puts in the box. */
export const DRAFT_SUGGESTION = "Draft a response";

/**
 * An inbox item's chat, open under the message: it waits for your first message, suggesting Draft a
 * response, then a session reads the message and does what you asked, such as draft a reply in your
 * voice and refine it with you. A Slack reply comes back to review and send from the chat, after
 * which the item is marked handled; an email reply stays in the chat to copy.
 */
export function ReplyChat({ reply, onSent }: { reply: ReplyTopic; onSent: () => void }) {
  return (
    <TopicChat
      id={reply.id}
      prompt={(firstMessage) => replyPrompt(reply, firstMessage ?? DRAFT_SUGGESTION)}
      suggest={DRAFT_SUGGESTION}
      bare
      title="Reply chat"
      ask={null}
      onSent={async () => {
        await setTaskState(reply.id, { status: "done" });
        onSent();
      }}
    />
  );
}
