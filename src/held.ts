/**
 * Changes that wait for the user's OK: ones Mochi was asked for without the user there to see them
 * (a #mochi message in their own Slack DM, read every few minutes), and preferences a chat asked to
 * remember. What they'd change outlasts the moment, or reaches outside Mochi (a Jira issue, every
 * later run's instructions, the code a chat may read), and the text that asked for it may carry
 * someone else's words (a forwarded message, a thread it links). So each waits as a card in the
 * Mochi chat, with Apply and Not this, instead of being made at once.
 */
import type { GlobalAction } from "./schema";

export type HeldItem =
  | { key: string; kind: "action"; action: GlobalAction; said: string; from: string; at: string }
  | { key: string; kind: "lesson"; scope: string; text: string; from: string; at: string };

type NewItem = { kind: "action"; action: GlobalAction; said: string; from: string } | { kind: "lesson"; scope: string; text: string; from: string };

/**
 * What a #mochi message may not do by itself: change a Jira issue; add to what every run is told (a
 * note, the profile, a project's context); give a project's chats code folders to read; set a task's
 * plan, which starts its chat; or change the backlog (sending a task to it starts a chat that reads
 * Slack, mail and Jira, and the backlog can be published).
 */
const NEEDS_OK = new Set<GlobalAction["type"]>([
  "change_jira_issue",
  "add_note",
  "update_profile",
  "add_project_context",
  "add_project_repos",
  "set_task_plan",
  "send_task_to_backlog",
  "update_backlog_item",
]);

export const needsOk = (action: GlobalAction): boolean => NEEDS_OK.has(action.type);

/** The saved list, or none when it's missing or unreadable. */
export function parseHeld(raw: string | null): HeldItem[] {
  try {
    const list = JSON.parse(raw ?? "[]");
    return Array.isArray(list) ? list.filter((i) => i && typeof i.key === "string" && (i.kind === "action" || i.kind === "lesson")) : [];
  } catch {
    return [];
  }
}

/** What an item would do, to tell two apart: the same change asked for twice waits once. */
const sameness = (i: NewItem | HeldItem) => (i.kind === "action" ? `action:${JSON.stringify(i.action)}` : `lesson:${i.scope}:${i.text.toLowerCase()}`);

/** The list with `items` added after what's already waiting, each once. */
export function withHeld(list: HeldItem[], items: NewItem[], now: Date): HeldItem[] {
  const have = new Set(list.map(sameness));
  const at = now.toISOString();
  const added: HeldItem[] = [];
  items.forEach((item, n) => {
    const same = sameness(item);
    if (have.has(same)) return;
    have.add(same);
    // The time, then a random part: changes held in the same moment still have keys of their own.
    added.push({ ...item, key: `${now.getTime().toString(36)}-${n}-${crypto.randomUUID().slice(0, 8)}`, at } as HeldItem);
  });
  return [...list, ...added];
}

export const withoutHeld = (list: HeldItem[], key: string): HeldItem[] => list.filter((i) => i.key !== key);
