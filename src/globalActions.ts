/**
 * Changes a chat makes to the planner itself (see GlobalAction), described in a line. The global
 * chat's are applied when the user clicks Apply on their card; a task chat's own changes to its task
 * are made when its turn ends (see applyTaskChatChanges). Each applies with the same db and job
 * functions the rest of the app uses, then starts the refresh that brings the board up to date; the
 * refresh runs on in the background.
 */
import { backlogOn, epicsOn, projectsOn, tasksOn, updatesOn, watchedTopicsOn } from "./features";
import { PROJECT_ACTIONS, TASK_ACTIONS } from "./openInClaude";
import * as db from "./db";
import { setStandingNotes } from "./claude";
import { addOpportunity, retitleOpportunity, assessPendingTasks, changeJiraIssue, checkBlocker, continueTaskSession, fillOpportunity, linkInsights, linkProjectDoc, refreshAdhoc, refreshAll, refreshCalendar, refreshProject, refreshReading, startBacklogChat, watchFromText } from "./jobs";
import { epicKeyFrom, primaryChannel, projectContext, projectName } from "./projects";
import { blockerKey } from "./tasks";
import { setUserProfile } from "./prompts";
import type { GlobalAction } from "./schema";
import { fillSummary, linksLeft, mergeLinks } from "./backlogChat";
import { localDate } from "./scheduler";

const quiet = (p: Promise<unknown>) => void p.catch(() => {});

/** A project's name for a card, by id; the id itself if it isn't known. */
type Names = (id: string) => string;
/** A project's blocker or active item, by project and item id, as the project shows it; null if it isn't there. */
type Items = (projectId: string, itemId: string) => string | null;

/** A YYYY-MM-DD date as "Dec 12" (with its year when it isn't this one); the text as given when it isn't a date. */
function shortDate(date: string): string {
  const m = date.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return date;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return d.toLocaleDateString(undefined, d.getFullYear() === new Date().getFullYear() ? { month: "short", day: "numeric" } : { month: "short", day: "numeric", year: "numeric" });
}

const isNone = (v: string) => v.trim().toLowerCase() === "none";

/** What a change to a Jira issue does, each part in a few words; none when it changes nothing. */
export function jiraChangeParts(a: Extract<GlobalAction, { type: "change_jira_issue" }>): string[] {
  const parts: string[] = [];
  if (a.status) parts.push(`move to ${a.status}`);
  if (a.assignee) parts.push(isNone(a.assignee) ? "unassign it" : `assign to ${a.assignee}`);
  if (a.due) parts.push(isNone(a.due) ? "clear its due date" : `due ${shortDate(a.due)}`);
  if (a.summary) parts.push(`rename to "${a.summary}"`);
  if (a.priority) parts.push(`${a.priority} priority`);
  if (a.epic) parts.push(isNone(a.epic) ? "take it out of its epic" : `move into the epic ${a.epic.trim().toUpperCase()}`);
  if (a.sprint) parts.push(a.sprint.trim().toLowerCase() === "backlog" ? "take it out of its sprint" : `move to ${a.sprint}`);
  if (a.comment) parts.push(`comment "${a.comment}"`);
  return parts;
}

/** Names for describing changes: projects, channels, and a project's open items, from the projects as they are now. */
export function actionNames(projects: db.Project[]): { project: Names; channel: Names; item: Items } {
  return {
    project: (id) => {
      const p = projects.find((x) => x.channel_id === id);
      return p ? projectName(p) : id;
    },
    channel: (id) => [...projects.flatMap((p) => p.channels), ...projects.flatMap((p) => p.shared_channels ?? [])].find((c) => c.channel_id === id)?.name ?? id,
    item: (projectId, itemId) => {
      const s = projects.find((x) => x.channel_id === projectId)?.snapshot;
      return [...(s?.blockers ?? []), ...(s?.active ?? [])].find((b) => b.id === itemId)?.what ?? null;
    },
  };
}

const channelList = (names: string[]) => names.map((n) => `#${n.replace(/^#/, "")}`).join(", ");

/** A task a change can name: its id, its title, and whether it's still open. */
export interface KnownTask {
  id: string;
  title: string;
  open: boolean;
  /** Where it came from (its Slack message, email or ticket), when it has a link. */
  link?: string | null;
}

const sameTitle = (s: string | null | undefined) =>
  (s ?? "")
    .toLowerCase()
    .replace(/["'“”‘’`]/g, "")
    .replace(/\s+/g, " ")
    .trim();

/**
 * The task a change means: the one its id names (or the task that id was merged into), else the one
 * open task with that title, since the chat sometimes loses an id it was given. Null when neither
 * finds exactly one, so the change fails rather than landing on a task that isn't there.
 */
export function findTask(tasks: KnownTask[], aliases: Map<string, string>, id: string | null | undefined, title: string | null | undefined): string | null {
  if (id?.trim()) {
    const canonical = aliases.get(id.trim()) ?? id.trim();
    if (tasks.some((t) => t.id === canonical)) return canonical;
  }
  const want = sameTitle(title);
  if (!want) return null;
  const matches = tasks.filter((t) => t.open && sameTitle(t.title) === want);
  return matches.length === 1 ? (aliases.get(matches[0].id) ?? matches[0].id) : null;
}

/** Every task on the board now (the user's own, Slack and email, projects', meeting prep), for findTask. */
async function knownTasks(): Promise<KnownTask[]> {
  const [projects, adhoc, manual, states, calendar] = await Promise.all([
    db.listProjects(),
    db.getAdhoc(),
    db.listManualTasks(),
    db.getTaskStates(),
    db.getCalendarDay(localDate(new Date())),
  ]);
  const aliases = await db.getTaskAliases();
  // A task merged into another is open only if that one is.
  const open = (id: string) => {
    const st = states.get(aliases.get(id) ?? id);
    return st?.status !== "done" && !st?.dismissed;
  };
  return [
    ...manual,
    ...adhoc.tasks,
    ...projects.flatMap((p) => p.snapshot?.my_tasks ?? []),
    ...(calendar?.day.events ?? []).flatMap((ev) => ev.prep),
  ].map((t) => ({ id: t.id, title: t.title, open: open(t.id), link: "link" in t && typeof t.link === "string" ? t.link : null }));
}

/** The id of the task a change means (see findTask), or an error the card shows. */
async function taskFor(a: { task_id?: string | null; title?: string | null }): Promise<string> {
  const [tasks, aliases] = await Promise.all([knownTasks(), db.getTaskAliases()]);
  const id = findTask(tasks, aliases, a.task_id, a.title);
  if (!id) throw new Error(`Couldn't find ${a.title ? `"${a.title}"` : "that task"} on your list`);
  return id;
}

/** A task chat's change to its task: moving it to another project, changing its title or description, or sending it to the backlog. */
const isTaskChange = (a: GlobalAction | null): a is Extract<GlobalAction, { type: "set_task_project" | "update_task" | "send_task_to_backlog" }> =>
  a?.type === "set_task_project" || a?.type === "update_task" || a?.type === "send_task_to_backlog";

/**
 * The changes a task's chat made that it may make: moving its own task to another project, changing
 * its title or description, and sending it to the opportunity backlog, and nothing else. Each is made about this task. One that names
 * another task is left out: a chat changes only its own task.
 */
export function taskChatChanges<T extends { action: GlobalAction | null }>(actions: T[], taskId: string, title: string): T[] {
  return actions.flatMap((item) => (isTaskChange(item.action) && (!item.action.task_id || item.action.task_id === taskId) ? [{ ...item, action: { ...item.action, task_id: taskId, title } }] : []));
}

/**
 * A turn's changes to its task, as the ones to make: its edits merged into one (a field it set later
 * wins, and one it left null keeps what an earlier edit set, so a rename and then a new description
 * both stand), and its last move. The rest come back as `merged`, made as part of those.
 */
export function mergeTaskChanges<T extends { key: string; action: GlobalAction | null }>(changes: T[]): { make: T[]; merged: T[] } {
  const edits = changes.filter((c) => c.action?.type === "update_task");
  const moves = changes.filter((c) => c.action?.type === "set_task_project");
  const sends = changes.filter((c) => c.action?.type === "send_task_to_backlog");
  const make: T[] = [];
  if (edits.length) {
    const last = edits[edits.length - 1];
    const merged = edits.reduce<Record<string, unknown>>((sum, c) => {
      const a = c.action as Extract<GlobalAction, { type: "update_task" }>;
      return { ...sum, ...(a.new_title != null ? { new_title: a.new_title } : {}), ...(a.description != null ? { description: a.description } : {}) };
    }, {});
    make.push({ ...last, action: { ...(last.action as object), new_title: null, description: null, ...merged } as GlobalAction });
  }
  if (moves.length) make.push(moves[moves.length - 1]);
  // Last: once it's in the backlog, it's off the list.
  if (sends.length) make.push(sends[sends.length - 1]);
  return { make, merged: changes.filter((c) => !make.some((m) => m.key === c.key)) };
}

/**
 * Makes the changes a task's chat made to its own task in a turn, when the turn ends, so it keeps the
 * task current as it works without a card for the user to click: its description, its title if the
 * user added it, its project; or, when the user asks, sends it to the opportunity backlog. What came of each is kept on the chat's link, which tells the chat on
 * its next turn (see taskChangesNote) and hides their cards.
 */
export async function applyTaskChatChanges(taskId: string, actions: { key: string; action: GlobalAction | null }[]): Promise<void> {
  const others = actions.filter((c) => isTaskChange(c.action) && c.action.task_id && c.action.task_id !== taskId);
  const mine = taskChatChanges(actions, taskId, "");
  if (!mine.length && !others.length) return;
  const [tasks, projects] = await Promise.all([knownTasks(), db.listProjects()]);
  const title = tasks.find((t) => t.id === taskId)?.title ?? "this task";
  const { make, merged } = mergeTaskChanges(mine.map((c) => ({ ...c, action: { ...(c.action as object), title } as GlobalAction })));
  const names = actionNames(projects);
  // In a line: a new description is the task's own to read, not the chat's to hear again each turn.
  const summary = (a: GlobalAction) => {
    const line = describeAction(a, names.project, names.channel, names.item);
    return line.length > 160 ? `${line.slice(0, 157)}…` : line;
  };
  const results: Record<string, { summary: string; result: string }> = {};
  for (const item of others) results[item.key] = { summary: summary(item.action!), result: "Not made: a task's chat changes only its own task." };
  for (const item of merged) results[item.key] = { summary: summary(item.action!), result: "Made together with your later change." };
  for (const item of make) {
    try {
      results[item.key] = { summary: summary(item.action!), result: await applyAction(item.action!, undefined, summary(item.action!)) };
    } catch (e) {
      results[item.key] = { summary: summary(item.action!), result: `Couldn't make it: ${(e as Error).message}` };
    }
  }
  await db.updateSessionLink(taskId, (link) => ({ applied: { ...(link.applied ?? {}), ...results } }));
}

/** A plan's steps in a line, for its card and for the task's chat. */
const stepList = (steps: { title: string; by: "claude" | "you" }[]) => steps.map((st, i) => `${i + 1}. ${st.by === "you" ? "[Me] " : ""}${st.title}`);

/** What a change will do, in a line, for its card. */
export function describeAction(a: GlobalAction, project: Names, channel: Names, item: Items): string {
  switch (a.type) {
    case "create_project": {
      const from = [...(a.channels.length ? [channelList(a.channels.map((c) => c.name))] : []), ...a.epics.map((k) => k.toUpperCase())];
      return `Add the project "${a.name}"${from.length ? `, from ${from.join(", ")}` : ""}`;
    }
    case "link_project_epic":
      return `Link the epic ${a.epic_key.toUpperCase()} to "${project(a.project_id)}"`;
    case "unlink_project_epic":
      return `Unlink the epic ${a.epic_key.toUpperCase()} from "${project(a.project_id)}"`;
    case "change_jira_issue":
      return `In Jira, ${a.key.trim().toUpperCase()}${a.title ? ` "${a.title}"` : ""}: ${jiraChangeParts(a).join("; ") || "nothing to change"}`;
    case "split_project": {
      const moving = [...(a.channel_ids.length ? [channelList(a.channel_ids.map(channel))] : []), ...a.epic_keys.map((k) => k.trim().toUpperCase())];
      const sharing = a.shared_channel_ids.length ? `, both reading ${channelList(a.shared_channel_ids.map(channel))}` : "";
      return `Split "${project(a.project_id)}": ${moving.length ? `move ${moving.join(", ")} into` : "start"} a new project, "${a.new_name}"${sharing}`;
    }
    case "merge_projects":
      return `Merge "${project(a.from_id)}" into "${project(a.into_id)}"`;
    case "rename_project":
      return `Rename "${project(a.project_id)}" to "${a.name}"`;
    case "set_project_tracking":
      return `${a.tracked ? "Track" : "Stop tracking"} "${project(a.project_id)}"`;
    case "add_project_context":
      return `Add to the context of "${project(a.project_id)}": ${a.entries.join(" · ")}`;
    case "add_project_repos":
      return `Read code for "${project(a.project_id)}" from ${[...a.github, ...a.local].join(", ")}`;
    case "remove_project_context":
      return `Remove from the context of "${project(a.project_id)}": ${a.entries.join(" · ")}`;
    case "set_project_status":
      return a.status === "auto"
        ? `Let refreshes set the status of "${project(a.project_id)}" again`
        : `Set "${project(a.project_id)}" to ${STATUS_WORDS[a.status]}${a.reason ? `: ${a.reason}` : ""}`;
    case "set_project_kind":
      return a.kind === "auto" ? `Let refreshes decide whether "${project(a.project_id)}" is a project or a workstream` : `Make "${project(a.project_id)}" a ${a.kind}`;
    case "set_project_doc":
      return a.link ? `Use ${a.title ? `"${a.title}"` : a.link} as the requirements doc of "${project(a.project_id)}"` : `Remove the requirements doc of "${project(a.project_id)}"`;
    case "resolve_project_item":
    case "check_project_item": {
      // Named from the item the id points to, not the chat's words for it, so the card says what Apply does.
      const what = item(a.project_id, a.item_id);
      if (!what) return `An item that isn't on "${project(a.project_id)}" any more (Apply will do nothing)`;
      return a.type === "resolve_project_item" ? `Mark "${what}" done in "${project(a.project_id)}"` : `Double check "${what}" in "${project(a.project_id)}"`;
    }
    case "unlink_channel":
      return `Unlink ${channel(a.channel_id)} from "${project(a.project_id)}"`;
    case "add_note":
      return `Remember: ${a.text}`;
    case "update_profile":
      return `Update how Mochi describes you: ${a.text}`;
    case "add_task":
      return [
        `Add the task "${a.title}"${a.project_id ? ` to "${project(a.project_id)}"` : ""}`,
        a.today ? "in Today's tasks" : "",
        a.status && a.status !== "todo" ? { in_progress: "in progress", waiting: "waiting", blocked: "blocked" }[a.status] : "",
        a.priority ? `${a.priority} priority` : "",
      ]
        .filter(Boolean)
        .join(", ");
    case "add_task_context":
      return `Add to "${a.title ?? "this task"}": ${a.text}`;
    case "update_task":
      return [
        a.new_title ? `Rename "${a.title ?? "this task"}" to "${a.new_title}"` : `Change "${a.title ?? "this task"}"`,
        a.description != null ? `with the description: ${a.description}` : "",
      ]
        .filter(Boolean)
        .join(", ");
    case "set_task_plan":
      return `New plan for "${a.title ?? "this task"}": ${stepList(a.steps).join(" · ")}`;
    case "set_task_project":
      return a.project_id ? `Move "${a.title ?? "this task"}" to "${project(a.project_id)}"` : `Take "${a.title ?? "this task"}" out of its project`;
    case "watch_topic":
      return `Watch: ${a.text}`;
    case "plan_today":
      return a.today ? `Move "${a.title ?? "this task"}" into Today's tasks` : `Take "${a.title ?? "this task"}" off Today's tasks`;
    case "set_task_status":
      return `Mark "${a.title ?? "this task"}" ${{ todo: "to do", in_progress: "in progress", waiting: "waiting", blocked: "blocked", done: "done" }[a.status]}`;
    case "set_task_priority":
      return `Set "${a.title ?? "this task"}" to ${a.priority} priority`;
    case "refresh":
      return a.what === "project" && a.project_id
        ? `Refresh "${project(a.project_id)}"`
        : { all: "Refresh everything", project: "Refresh the project", briefing: "Rebuild the daily briefing", calendar: "Refresh the calendar", tasks: "Refresh tasks and inbox" }[a.what];
    case "send_task_to_backlog":
      return `Send "${a.title ?? "this task"}" to the opportunity backlog, off your task list`;
    case "update_backlog_item": {
      const fields = Object.keys(a.fields);
      const links = mergeLinks([a], a.id ?? "").length;
      const what = [fields.length ? `fill in ${fields.join(", ")}` : "", links ? `link ${links} insight${links === 1 ? "" : "s"}` : ""].filter(Boolean).join(" and ") || "change nothing";
      return `${what.charAt(0).toUpperCase()}${what.slice(1)} on the opportunity${a.title ? ` "${a.title}"` : ""}`;
    }
  }
}

/**
 * A Slack, email, project or meeting-prep task's own description, by id: null when it has none,
 * undefined when no such task is on the board now.
 */
async function taskDescription(taskId: string): Promise<string | null | undefined> {
  const [projects, adhoc, calendar] = await Promise.all([db.listProjects(), db.getAdhoc(), db.getCalendarDay(localDate(new Date()))]);
  const found =
    projects.flatMap((p) => p.snapshot?.my_tasks ?? []).find((t) => t.id === taskId) ??
    adhoc.tasks.find((t) => t.id === taskId) ??
    (calendar?.day.events ?? []).flatMap((ev) => ev.prep).find((p) => p.id === taskId);
  if (!found) return undefined;
  // Meeting prep has no description of its own.
  return (found as { description?: string | null }).description ?? null;
}

const STATUS_WORDS = { blocked: "blocked", at_risk: "at risk", on_track: "on track", idle: "idle" } as const;

const KIND: Partial<Record<GlobalAction["type"], db.FeedbackKind>> = {
  create_project: "project_create",
  split_project: "project_split",
  merge_projects: "project_merge",
  rename_project: "project_rename",
  set_project_tracking: "project_track",
  add_project_context: "project_focus",
  remove_project_context: "project_focus",
  unlink_channel: "channel_unlink",
  add_note: "note",
};

/**
 * Applies a change and starts the refresh it needs, and records it as a correction with why (the
 * chat's stated reason, else what the user said). Returns what happened, in a line.
 */
export async function applyAction(a: GlobalAction, said?: string, summary?: string): Promise<string> {
  const result = await apply(a);
  const kind = KIND[a.type];
  if (kind) {
    const projectId = "project_id" in a ? a.project_id : a.type === "merge_projects" ? a.into_id : null;
    const reason = ("reason" in a && a.reason) || said;
    db.logFeedback({
      kind,
      subject: kind === "note" ? "briefing" : "project",
      subject_id: projectId ?? null,
      project_id: projectId ?? null,
      after: { ...a, summary },
      ...(reason ? { reason, reason_source: "chat" as const } : {}),
      source: "chat",
    }).catch(() => {});
  }
  return result;
}

async function apply(a: GlobalAction): Promise<string> {
  // A chat begun before Projects was turned off can still propose these.
  if (!projectsOn() && PROJECT_ACTIONS.has(a.type)) throw new Error("Projects is off. Turn it on in Settings to change a project.");
  if (!tasksOn() && TASK_ACTIONS.has(a.type)) throw new Error("Tasks is off. Turn it on in Settings to change a task.");
  switch (a.type) {
    case "create_project": {
      const epics = a.epics.map((k) => epicKeyFrom(k)).filter((k): k is string => !!k);
      const id = await db.createProject(a.name, a.channels, a.reason, epics);
      quiet(refreshProject(id));
      return `Added "${a.name}" and started reading it.`;
    }
    case "split_project": {
      const epics = a.epic_keys.map((k) => epicKeyFrom(k) ?? k);
      const id = await db.splitProject(a.project_id, a.new_name, a.channel_ids, a.reason, epics, a.shared_channel_ids);
      quiet(refreshProject(a.project_id));
      quiet(refreshProject(id));
      return `Split off "${a.new_name}" and started reading both projects.`;
    }
    case "merge_projects":
      await db.mergeProject(a.from_id, a.into_id);
      quiet(refreshProject(a.into_id));
      return "Merged them and started reading the combined project.";
    case "rename_project":
      await db.renameProject(a.project_id, a.name);
      return `Renamed it to "${a.name}".`;
    case "set_project_tracking":
      await db.setProjectState(a.project_id, a.tracked ? "tracked" : "ignored");
      if (a.tracked) quiet(refreshProject(a.project_id));
      return a.tracked ? "It's on the board and being read." : "It's off the board.";
    case "add_project_repos": {
      const p = await db.getProject(a.project_id);
      if (!p) throw new Error("Unknown project");
      const github = a.github.map((r) => r.trim().replace(/^https?:\/\/github\.com\//, "").replace(/\.git$/, "")).filter((r) => /^[\w.-]+\/[\w.-]+$/.test(r));
      await db.updateProjectConfig(a.project_id, {
        hidden: p.hidden,
        local_repos: [...new Set([...p.local_repos, ...a.local.map((d) => d.trim()).filter(Boolean)])],
        gh_repos: [...new Set([...p.gh_repos, ...github])],
      });
      return "Mapped. Plans and chats about this project can read its code now.";
    }
    case "add_project_context": {
      const current = (await db.listFocus()).get(a.project_id);
      const entries = a.entries.map((e) => e.trim()).filter(Boolean);
      await db.saveFocus(a.project_id, { context: [...(current?.context ?? []), ...entries] });
      quiet(refreshProject(a.project_id));
      return "Added to its context; it's being read again with it in mind.";
    }
    case "remove_project_context": {
      const focus = (await db.listFocus()).get(a.project_id);
      const p = await db.getProject(a.project_id);
      if (!p) throw new Error("Unknown project");
      const drop = new Set(a.entries.map((e) => e.trim().toLowerCase()));
      const gone = (t: string) => drop.has(t.trim().toLowerCase());
      // The user's own entries just go; Mochi's are remembered as removed, so refreshes leave them out.
      const theirs = projectContext(p).filter((c) => c.by === "mochi" && gone(c.text)).map((c) => c.text);
      await db.saveFocus(a.project_id, { context: (focus?.context ?? []).filter((t) => !gone(t)), removed: [...(focus?.removed ?? []), ...theirs] });
      return "Removed from its context.";
    }
    case "set_project_status":
      await db.setProjectStatus(a.project_id, a.status === "auto" ? null : a.status, a.reason ?? null);
      return a.status === "auto" ? "Its status comes from refreshes again." : `It's ${STATUS_WORDS[a.status]} now; refreshes keep to that unless something clearly changes.`;
    case "set_project_kind":
      await db.setProjectKind(a.project_id, a.kind === "auto" ? null : a.kind);
      return a.kind === "auto" ? "Refreshes decide whether it's a project or a workstream again." : `It's a ${a.kind} now.`;
    case "set_project_doc": {
      const link = a.link?.trim();
      if (link && !/^https?:\/\/\S+$/i.test(link)) return "That isn't a link to a doc, so nothing changed.";
      await linkProjectDoc(a.project_id, link ? { link, title: a.title?.trim() || "Requirements doc", kind: null } : null);
      return link ? "Linked; its requirements are read and checked in a refresh that's starting now." : "Its requirements doc is removed.";
    }
    case "resolve_project_item": {
      const p = await db.getProject(a.project_id);
      const item = [...(p?.snapshot?.blockers ?? []), ...(p?.snapshot?.active ?? [])].find((b) => b.id === a.item_id);
      if (!item) throw new Error("That item isn't on the project any more");
      await db.setTaskState(blockerKey(item.id), { dismissed: true });
      if (item.owners.some((o) => o.is_me)) await db.setTaskState(item.id, { status: "done" });
      return "Marked done.";
    }
    case "check_project_item": {
      const p = await db.getProject(a.project_id);
      const blocker = p?.snapshot?.blockers.find((b) => b.id === a.item_id);
      const active = p?.snapshot?.active?.find((b) => b.id === a.item_id);
      const item = blocker ?? active;
      if (!p || !item) throw new Error("That item isn't on the project any more");
      const reminders = await db.getReminders();
      quiet(checkBlocker(projectName(p), primaryChannel(p)?.channel_id ?? null, item, reminders[item.id], blocker ? "blocker" : "active"));
      return "Checking it; the result shows on the project.";
    }
    case "link_project_epic": {
      const key = epicKeyFrom(a.epic_key);
      if (!key) throw new Error(`"${a.epic_key}" isn't an epic key like ABC-123`);
      await db.linkEpic(a.project_id, { key }, "user");
      quiet(refreshProject(a.project_id));
      return `Linked ${key}; the project is being read again with it.`;
    }
    case "change_jira_issue": {
      if (!projectsOn() && !epicsOn()) throw new Error("Jira changes need Projects or Sprint on. Turn one on in Settings.");
      if (!jiraChangeParts(a).length) throw new Error("This card doesn't say what to change");
      const done = await changeJiraIssue(a);
      const key = a.key.trim().toUpperCase();
      const refused = done.not_changed.length ? ` Jira refused the ${done.not_changed.join(", ")} change${done.not_changed.length > 1 ? "s" : ""}${done.error ? `: ${done.error}` : "."}` : "";
      return `Changed ${key} in Jira${done.changed.length ? ` (${done.changed.join(", ")})` : ""}.${refused}`;
    }
    case "unlink_project_epic": {
      const key = epicKeyFrom(a.epic_key) ?? a.epic_key.trim().toUpperCase();
      if (!(await db.unlinkEpic(a.project_id, key))) throw new Error(`${key} isn't linked to that project`);
      quiet(refreshProject(a.project_id));
      return `Unlinked ${key}; the project is being read again without it.`;
    }
    case "unlink_channel":
      // A related channel it owns, or one it shares with another project.
      if (!(await db.unlinkChannel(a.channel_id, a.project_id)) && !(await db.unshareChannel(a.project_id, a.channel_id)))
        throw new Error("That channel isn't one of the project's related or shared channels");
      quiet(refreshProject(a.project_id));
      return "Unlinked; the project is being read again without it.";
    case "add_note": {
      const notes = [...(await db.getNotes()), a.text.trim()];
      await db.saveNotes(notes);
      setStandingNotes(notes);
      if (!updatesOn()) return "Saved. Every refresh will take it into account.";
      quiet(refreshReading());
      return "Saved. Every refresh will take it into account; the daily briefing is being rebuilt now.";
    }
    case "update_profile":
      await db.setSetting("user_profile", a.text.trim());
      setUserProfile(a.text);
      if (!updatesOn()) return "Updated how Mochi describes you.";
      quiet(refreshReading());
      return "Updated how Mochi describes you; the daily briefing is being rebuilt.";
    case "add_task": {
      const id = await db.addManualTask(a.title, a.project_id ?? null, a.description?.trim() || null);
      if (a.today || a.status) await db.setTaskState(id, { ...(a.today ? { todayOn: localDate(new Date()) } : {}), ...(a.status ? { status: a.status } : {}) });
      if (a.priority) await db.setPriorityOverride(id, a.priority);
      quiet(assessPendingTasks());
      // Its id, so the chat can change it in later cards without waiting for the task list.
      return `Added "${a.title}" to your tasks${a.today ? ", in Today's tasks" : ""} (id ${id}).`;
    }
    case "add_task_context": {
      const id = await taskFor(a);
      const text = a.text.trim();
      const add = (current: string | null | undefined) => (current?.trim() ? `${current.trim()}\n\n${text}` : text);
      const mine = (await db.listManualTasks()).find((t) => t.id === id);
      if (mine) {
        // As the card's description edit does: the old assessment was of the old text, so it's done again.
        await db.updateManualTask(mine.id, { title: mine.title, description: add(mine.description) });
        await db.clearAssessment(mine.id);
        quiet(assessPendingTasks());
        return "Added to its description; it's being looked at again with it.";
      }
      // Other tasks are rewritten by each refresh, so the description goes in as the user's edit of
      // the one the card shows (their earlier edit, else the refreshed one, else the original).
      const original = await taskDescription(id);
      if (original === undefined) throw new Error("That task isn't on your list any more");
      const [overrides, refined] = await Promise.all([db.getDescriptionOverrides(), db.getRefinedDescriptions()]);
      await db.saveDescriptionOverride(id, add(overrides[id] ?? refined[id] ?? original));
      return "Added to its description.";
    }
    case "update_task": {
      const id = await taskFor(a);
      const mine = (await db.listManualTasks()).find((t) => t.id === id);
      // Tasks from Slack, email and projects get their titles from each refresh, so only their
      // description can change: it's kept over what the refresh found, as the card's own edit was.
      if (!mine) {
        if (a.description == null) throw new Error("Only a task you added yourself can be renamed; its description can be changed instead");
        await db.saveDescriptionOverride(id, a.description.trim() || null);
        return "Updated its description.";
      }
      const title = a.new_title?.trim() || mine.title;
      const description = a.description != null ? a.description.trim() || null : mine.description;
      await db.updateManualTask(id, { title, description });
      // As the card's own edit does: before work starts, Claude looks at it again; once a chat has it, its plan stays.
      if (!(await db.getSessionLinks())[id]?.sessionId) {
        await db.clearAssessment(id);
        quiet(assessPendingTasks());
      }
      return a.new_title ? `Renamed it to "${title}".` : "Updated it.";
    }
    case "set_task_project": {
      const id = await taskFor(a);
      const to = a.project_id ? await db.getProject(a.project_id) : null;
      if (a.project_id && !to) throw new Error("That project isn't on your board");
      // Moved back to where it was found: nothing to remember.
      const aliases = await db.getTaskAliases();
      const foundIn = (await db.listProjects()).find((p) => (p.snapshot?.my_tasks ?? []).some((t) => (aliases.get(t.id) ?? t.id) === id));
      await db.setTaskProject(id, foundIn && foundIn.channel_id === a.project_id ? null : a.project_id);
      return to ? `It's under "${projectName(to)}" now.` : "It's out of its project now.";
    }
    case "set_task_plan": {
      const id = await taskFor(a);
      const steps = a.steps.map((st) => ({ title: st.title.trim(), by: st.by })).filter((st) => st.title);
      // A task with a chat shows the chat's steps: the chat takes the new plan and restates it, so its
      // step numbers and reports follow it.
      if ((await db.getSessionLinks())[id]?.sessionId) {
        quiet(
          continueTaskSession(
            id,
            ["From my planner's chat: I've changed this task's plan. Restate it exactly as below as an [orb] plan block, keeping each step's state where it's the same work, then carry on as before (if we were still talking the plan through, keep talking it through).", ...stepList(steps)].join("\n"),
          ),
        );
        return "Sent to the task's chat; its steps update as Claude restates the plan.";
      }
      const current = (await db.getTaskPlans()).get(id)?.plan;
      await db.saveTaskPlan(id, { approach: current?.approach ?? "", steps, open_questions: current?.open_questions ?? [], sources: current?.sources ?? [] }, 0);
      return "The task's plan is updated.";
    }
    case "watch_topic": {
      if (!watchedTopicsOn()) throw new Error("Watched topics is off. Turn it on in Settings to watch a topic.");
      // As the Watched topics box does: added at once, then filled in (title, project, conditional actions) and checked.
      await watchFromText(a.text.trim());
      return "Watching it; it's in Watched topics, being filled in and checked.";
    }
    case "plan_today":
      await db.setTaskState(await taskFor(a), { todayOn: a.today ? localDate(new Date()) : null });
      return a.today ? "It's in Today's tasks." : "It's off Today's tasks.";
    case "set_task_status":
      await db.setTaskState(await taskFor(a), { status: a.status });
      return "Done.";
    case "set_task_priority":
      await db.setPriorityOverride(await taskFor(a), a.priority);
      return "Priority set.";
    case "refresh": {
      if (a.what === "project" && !projectsOn()) throw new Error("Projects is off. Turn it on in Settings to reread a project.");
      if (a.what === "briefing" && !updatesOn()) throw new Error("Updates, where the daily briefing is, is off. Turn it on in Settings to reread it.");
      const run = {
        all: refreshAll,
        project: () => (a.project_id ? refreshProject(a.project_id) : refreshAll()),
        briefing: refreshReading,
        calendar: refreshCalendar,
        tasks: refreshAdhoc,
      }[a.what];
      quiet(run());
      return "Started.";
    }
    case "send_task_to_backlog": {
      if (!backlogOn()) throw new Error("Backlog is off. Turn it on in Settings to send tasks to it.");
      const id = await taskFor(a);
      const task = (await knownTasks()).find((t) => t.id === id);
      const title = (task?.title ?? a.title ?? "").trim();
      const item = await addOpportunity({ title, summary: a.summary?.trim() ?? "", problem: a.problem?.trim() ?? "", notes: task?.link ? [`From the task: ${task.link}`] : [] });
      await db.setTaskState(id, { dismissed: true });
      // As for one added in the Backlog area: its title written the way the backlog's read, and Mochi
      // fills in what it can and asks about the rest.
      quiet(retitleOpportunity(item.id));
      quiet(startBacklogChat(item.id, item.title, () => {}));
      return `Added "${title}" to the opportunity backlog, and taken off the task list.`;
    }
    case "update_backlog_item": {
      if (!a.id) throw new Error("It doesn't say which opportunity");
      const { filled, left } = await fillOpportunity(a.id, a.fields);
      const links = await linkInsights(a.id, mergeLinks([a], a.id));
      return fillSummary(filled, [...left, ...linksLeft(links.unknown, links.unlinked)], links.linked);
    }
  }
}
