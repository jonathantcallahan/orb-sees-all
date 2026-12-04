import { useCallback, useEffect, useState } from "react";
import * as db from "../db";
import type { Project } from "../db";
import type { DashboardChatAbout } from "../dashboardChat";
import { actionNames, describeAction } from "../globalActions";
import { startDashboardChat } from "../jobs";
import { unsentMessages, useSessionProgress, type PendingAction, type SessionLink } from "../sessions";
import { useJobStatus } from "../useAppData";
import { ActionRow } from "./ActionRow";
import { SessionChat } from "./TaskCard";

/** Example messages for the empty reply box: the kinds of things the chat is for. */
function examplePrompts(about: DashboardChatAbout): string[] {
  if (about.kind === "dashboard") return ["What changed most last week?", "What needs my attention?", "Why did errors jump?", "How is revenue trending?"];
  return [`Why did ${about.label} move?`, `What's behind ${about.label}?`, `How is ${about.label} worked out?`, `Is this change real, or a tracking change?`];
}

/**
 * The Dashboard area's chat, in its right column: the area's own, about all its numbers, or one about a
 * chart, opened from the chart's Chat button and closed back to the area's. Ask, and have Demian change
 * what it knows, each change a card to apply (see dashboardChat.ts). One ongoing conversation each, kept
 * across restarts, as the Epics area's chats are.
 */
export function DashboardChat({ chatKey, about, title, onClose }: { chatKey: string; about: DashboardChatAbout; title: string; onClose?: () => void }) {
  const [link, setLink] = useState<SessionLink | undefined>();
  const [projects, setProjects] = useState<Project[]>([]);
  const reload = useCallback(() => {
    db.getSessionLinks().then((links) => setLink(links[chatKey]), () => {});
  }, [chatKey]);
  useEffect(reload, [reload]);
  // The projects' names, so a change's card can name what it touches.
  useEffect(() => {
    db.listProjects().then(setProjects, () => {});
  }, []);
  const progress = useSessionProgress(chatKey, link, reload);
  const working = useJobStatus(`session:${chatKey}`);
  const names = actionNames(projects);
  const describe = (item: PendingAction) => (item.action ? describeAction(item.action, names.project, names.channel, names.item) : (item.error ?? "Couldn't read this change"));
  const started = !!link;
  return (
    <SessionChat
      taskId={chatKey}
      title={about.kind === "dashboard" ? "Dashboard chat" : "Chart chat"}
      subtitle={about.kind === "dashboard" ? title : about.label}
      ask={null}
      plain
      messages={progress?.messages ?? []}
      working={working ?? (link && !link.sessionId ? "Starting" : undefined)}
      toSend={progress ? unsentMessages(progress.sends, link) : []}
      canReply
      placeholder={started ? (about.kind === "dashboard" ? "Ask about the numbers…" : `Ask about ${about.label}…`) : examplePrompts(about)}
      extra={(progress?.actions ?? []).map((item) => (
        <ActionRow
          key={item.key}
          chatKey={chatKey}
          item={item}
          link={link}
          describe={describe}
          said={[...(progress?.messages ?? [])].reverse().find((m) => m.role === "user")?.text}
          onChange={reload}
        />
      ))}
      onSend={started ? undefined : (message) => startDashboardChat(chatKey, about, message, reload).then(reload, reload)}
      onClose={onClose}
      onChange={reload}
    />
  );
}
