import { useCallback, useEffect, useState } from "react";
import * as db from "../db";
import { backlogChatKey } from "../backlogChat";
import { startBacklogChat } from "../jobs";
import { unsentMessages, useSessionProgress, type SessionLink } from "../sessions";
import { useJobStatus } from "../useAppData";
import { InDock } from "./chatDock";
import { ChatResizeHandle, chatSize, useChatShare } from "./chatResize";
import { SessionChat } from "./TaskCard";

/**
 * An opportunity's fill-in chat, across the lower third of the Backlog area's right column (drag its
 * top edge to make it taller or shorter): Mochi says what it filled in
 * from what it found and asks about the rest, and your answers fill in more (see backlogChat.ts). The
 * first time it opens, Mochi starts looking; after that it reopens the same conversation. `onClose`
 * is its × and Esc.
 */
export function BacklogChat({ id, title, onClose }: { id: string; title: string; onClose: () => void }) {
  const key = backlogChatKey(id);
  const [link, setLink] = useState<SessionLink | undefined>();
  const reload = useCallback(() => {
    db.getSessionLinks().then((links) => setLink(links[key]), () => {});
  }, [key]);
  useEffect(() => {
    startBacklogChat(id, title, reload).then(reload, reload);
  }, [id]);
  const progress = useSessionProgress(key, link, reload);
  const working = useJobStatus(`session:${key}`);
  // As tall as you last dragged its top edge to, else the column's lower third.
  const [share, setShare] = useChatShare("backlog");
  return (
    <section className="backlog-chat-dock" style={share !== null ? { flexBasis: chatSize(share) } : undefined}>
      <ChatResizeHandle share={share} onShare={setShare} />
      <InDock>
        <SessionChat
          taskId={key}
          title="Filling in"
          subtitle={title.trim() || "Untitled"}
          ask={null}
          plain
          messages={progress?.messages ?? []}
          working={working ?? (link && !link.sessionId && !link.lastError ? "Starting" : undefined)}
          toSend={progress ? unsentMessages(progress.sends, link) : []}
          canReply
          placeholder="Answer Mochi, or tell it what to change…"
          onClose={onClose}
          onChange={reload}
        />
      </InDock>
    </section>
  );
}
