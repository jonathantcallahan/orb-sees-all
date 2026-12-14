import { backlogOfChat } from "./backlogChat";
import { CHART_CHAT, DASHBOARD_CHAT } from "./dashboardChat";
import { PROJECT_CHAT } from "./projectChat";
import { sprintChatSubject } from "./sprintChat";
import { WATCH_CHAT } from "./watched";

/**
 * The names Mochi's chats go by in Claude Code (`claude --name`), so the sessions read as what
 * they're about where Claude Desktop lists them, rather than as the folder they run in.
 */

/** What a chat's key names, looked up in Mochi's own data; null for one that isn't there (any more). */
export interface ChatNameLookup {
  task(id: string): string | null;
  project(id: string): string | null;
  /** A Jira issue's or epic's title, by key. */
  issue(key: string): string | null;
  watched(id: string): string | null;
  chart(id: string): string | null;
  /** An update or inbox message moved into a chat, by its key. */
  update(key: string): string | null;
  /** A backlog opportunity's title, by its id. */
  opportunity?(id: string): string | null;
}

/** How long a name may be; Claude Desktop shows about this much. */
export const NAME_MAX = 80;

/** A TDD draft's chat, keyed by its project: "tddchat:<project id>". */
export const TDD_CHAT = "tddchat:";

const clip = (text: string) => {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length > NAME_MAX ? `${t.slice(0, NAME_MAX - 1).trimEnd()}…` : t;
};
const mochi = (what: string | null | undefined) => clip(what?.trim() ? `Mochi: ${what}` : "Mochi");
/** "align-james-position" -> "Align james position". */
const words = (slug: string) => {
  const t = slug.replace(/[-_]+/g, " ").trim();
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : "";
};
/** A Jira key in a link (".../browse/CPS-8751"), if there is one. */
const keyIn = (text: string) => text.match(/\b[A-Z][A-Z0-9]+-\d+\b/)?.[0] ?? null;

/**
 * The chat's name, or null when Mochi can't say what it's about any more (its task finished and
 * went, its project was removed): a chat keeps the name it had then, rather than taking a vaguer one.
 */
export function chatSessionName(key: string, look: ChatNameLookup): string | null {
  const sprint = sprintChatSubject(key);
  if (sprint?.kind === "issue" || sprint?.kind === "epic") {
    const k = sprint.kind === "issue" ? sprint.issue : sprint.epic;
    const title = look.issue(k);
    return mochi(title ? `${k} ${title}` : k);
  }
  if (sprint?.kind === "sprints") return mochi(`${sprint.project} sprints`);
  if (sprint?.kind === "person") return mochi(sprint.name ? `${sprint.name} in ${sprint.project}'s sprints` : `${sprint.project}'s sprints`);
  if (key === DASHBOARD_CHAT) return mochi("Dashboard");
  if (key.startsWith(CHART_CHAT)) {
    const id = key.slice(CHART_CHAT.length);
    return mochi(`${look.chart(id) ?? words(id)} chart`);
  }
  if (key.startsWith(PROJECT_CHAT)) {
    const project = look.project(key.slice(PROJECT_CHAT.length));
    return project ? mochi(project) : null;
  }
  if (key.startsWith(WATCH_CHAT)) {
    const topic = look.watched(key.slice(WATCH_CHAT.length));
    return topic ? mochi(`Watching ${topic}`) : null;
  }
  const opportunity = backlogOfChat(key);
  if (opportunity) {
    const title = look.opportunity?.(opportunity);
    return title ? mochi(`Backlog: ${title}`) : null;
  }
  if (key.startsWith(TDD_CHAT)) {
    const project = look.project(key.slice(TDD_CHAT.length));
    return project ? mochi(`TDD draft for ${project}`) : null;
  }
  // The Mochi chat itself (global:<when it started>).
  if (/^global:\d+$/.test(key)) return "Mochi chat";
  if (key.startsWith("update:")) {
    const about = look.update(key) ?? keyIn(key);
    return about ? mochi(`Update: ${about}`) : null;
  }
  const title = look.task(key) ?? look.update(key);
  if (title) return mochi(title);
  // A meeting's prep item ("<event id>#<slug>") names itself.
  const hash = key.lastIndexOf("#");
  if (hash > 0) return mochi(words(key.slice(hash + 1)));
  return null;
}
