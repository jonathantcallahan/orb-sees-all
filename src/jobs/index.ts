import { backlogOn, dashboardOn, epicsOn, projectsOn, tasksOn, updatesOn, watchedTopicsOn } from "../features";
import { backlogPage, PAGE_NAME_SETTING, PAGE_STATE_SETTING, pageNameOk, parsePageState, parseSuggestState, slackChannel, SUGGEST_CHANNEL_SETTING, SUGGEST_FORM_SETTING, SUGGEST_STATE_SETTING, suggestOldest, takeSuggestions } from "../backlogShare";
import { ensureProjectsUpgrade, projectsUpgradeSettled } from "../projectsUpgrade";
import { invoke } from "@tauri-apps/api/core";
import type { z } from "zod";
import { codeScope, placeLeftovers, unplacedRequirements, withEpicCreated, withInitiativeApplied, withItemCreated, withItemMoved, withRequirementIssue, withStoryApplied } from "../plan";
import { projectChatKey, projectOfChat, projectRecordText } from "../projectChat";
import { epicChatText, issueChatText, personChatText, sprintChatSubject, sprintsChatText } from "../sprintChat";
import { dashboardChatPrompt, dashboardChatSubject, dashboardChatText, type DashboardChatAbout } from "../dashboardChat";
import { activeChannels, activeEpics, channelSharers, jiraSite, readChannels, mergeProfile, withCloudJiraLinks, newRelatedChannels, planDiscovery, projectContext, projectName, projectKind, projectPriority, projectStatus, guideTitle, pathToShip, shipTarget, requirementCounts, requirementRows, requirementsDue, slackTarget, slackThread } from "../projects";
import { acceptedRefinements, buildIndex, type IndexEntry } from "../taskIndex";
import { ASK_PERMISSION_MODE, CHAT_PERMISSION_MODE, forgetRuns, notesPrompt, runClaude, runSessionTurn, sessionIdIn, watchTool, TOOLS, type ClaudeResult } from "../claude";
import { connectorSignedOutError } from "../connectorSignIn";
import { chatSessionName, TDD_CHAT, type ChatNameLookup } from "../sessionNames";
import { askInChat, clearAsks, dropAsk, setNoAutoMode } from "../chatAsks";
import * as db from "../db";
import { needsOk, withHeld } from "../held";
import { addToSprintPrompt, issueDetailPrompt, applyInitiativePrompt, applyStoryPrompt, dashboardPrompt, insightPlacePrompt, insightsFromLinkPrompt, changeJiraIssuePrompt, createDocPrompt, readDocPrompt, suggestEditsPrompt, createEpicPrompt, createEventPrompt, createItemPrompt, createTicketPrompt, moveIssuePrompt, distillPrompt, epicCheckPrompt, epicChildrenPrompt, sprintEpicsPrompt, issuesByKeyPrompt, learnRolePrompt, recheckStepsPrompt, requirementsPrompt, sendToChannelPrompt, setUserProfile, unplacedNote } from "../prompts";
import { actionDocsVersion, sprintChatPrompt, globalActionDocs, globalChatPrompt, globalTaskRules, hasOldActionDocs, projectChatPrompt, sessionMarker, tddChatNote, tddChatPrompt, updatedActionDocs } from "../openInClaude";
import { TITLE_RULE } from "../baseLessons";
import { asksAboutDocs, googleDocId, parseDocEdit, planSuggestions, type DocEdit } from "../docEdits";
import { askToRestate, changedParts, codeRequests, connectSession, sentHashes, turnNote, type TurnPart, currentSessionSteps, latestNotes, listSessions, linkSession, parseActions, parseTaskLinks, withChatLinks, withEdit, ORB_NOTE, sendDestination, sendProblem, ticketFailure, type PendingSend, type PlanStep, type SessionLink, type SessionProgress, type StepProgress } from "../sessions";
import { adhocPrompt, assessPrompt, backlogSuggestionsPrompt, opportunityTitlePrompt, tddDraftPrompt, calendarPrompt, checkBlockerPrompt, checkTaskPrompt, sendReplyPrompt, type CheckTaskInput, readingPrompt, sameWorkPrompt, sessionScanPrompt, shortenTitlesPrompt, selfDmActionsPrompt, selfDmPrompt, selfDmReplyPrompt, watchedEntryPrompt, watchedTopicPrompt, discoveryPrompt, planPrompt, projectPrompt, type PlanPromptInput } from "../prompts";
import { localDate, nextWorkday, shouldRunMorning } from "../scheduler";
import { actionsFromPlan, openOutcomes, stillWatched, WATCH_CHAT } from "../watched";
import { afterMissedRead, parseSelfDmState, SELF_DM_TRIES, selfDmEvery, selfDmOldest, selfDmReplies, takeFromPoll, unreadReason, type SelfDmOutcome } from "../selfDm";
import { AdhocSnapshot, BacklogSuggestions, OpportunityTitle, DashboardRead, Distilled, InsightPlace, InsightsFound, EpicChildren, SprintEpics, SPRINT_CHOICES, isSprintChoice, type SprintChoice, EpicCreated, InitiativeApplied, IssueDetail, ItemCreated, SprintAdded, StoryApplied, BlockerCheck, CalendarDay, JiraIssueChanged, TaskCheck, DailyReading, Discovery, DocRead, ManualAssessmentBatch, ProjectEpic, ProjectRefresh, RequirementsRead, TddDraft, LearnedRole, GlobalAction, SameWork, SessionScan, SelfDmActions, SelfDmPoll, SelfDmReplied, SentMessage, ShortTitles, WatchedCheck, WatchedEntry, StepRecheck, TaskPlan, type Blocker, type NewOpportunity } from "../schema";
import { blockerKey, keepDoneInToday, longTitled, sinceWhen, stateOf, stillOpen, workedOn } from "../tasks";
import { doneStaysSince } from "../todayDone";
import { readingContext } from "../reading";
import { linkKind } from "../links";
import { pageText, readableUrl } from "../pageText";
import { capturedInsight, linked, opportunityForInsight, unlinkedFrom } from "../insights";
import { MEETINGS_BACK_DAYS, MEETINGS_READ_SETTING, parseMeetingsRead, withMeetingsRead } from "../meetingTasks";
import { mergeReads, periods, sourceDue, sourceMetrics, wantedPeriods, type DashboardConfig, type DashboardSource } from "../dashboard";
import { asUserHasIt, keepDismissed, learningFor, lessonsFor, planLearning } from "../feedback";
import { codeFor, codeNote, githubReposOf, projectOfTask, resolveCheckout, type CodeSource } from "../code";
import { acceptedMerges } from "../duplicates";
import { acceptedSessionMatches, nextScanSince, scanCandidates, scanEntry, scanSkips } from "../sessionScan";
import { childrenWithChange, EPICS_PROJECT_SETTING, keepsLastRead, SPRINT_WORD, sprintKey, sprintWithChange } from "../sprintEpics";
import { sizeFieldSetting, SIZES_READ } from "../sizes";
import { jiraConnection } from "../jira";
import { changeIssue, createInSprint, readEpicChildren, readIssueDetail, readIssuesByKey, readSprintEpics } from "../jiraEpics";
import { issueDescription, newBacklogItem, retitledItem, statusInSprint, titleExamples, type BacklogItem } from "../backlog";
import { backlogChatContext, backlogChatKey, backlogChatPrompt, backlogOfChat, fillBacklogItem, leftNote, LINKS_KEY, linksLeft, mergeFills, mergeLinks, fillSummary, type FillFields, type Filled, type Left } from "../backlogChat";
import { JobQueue } from "./queue";
import { byRecency, collectTracking, epicItem, projectRepos, recheckGithubItem, type TrackedItem } from "./tracking";

export const queue = new JobQueue(3);

/** Bumped after every job so the UI knows to reload from the database. */
let version = 0;
const versionListeners = new Set<() => void>();
export const dataVersion = {
  get: () => version,
  subscribe: (l: () => void) => {
    versionListeners.add(l);
    return () => versionListeners.delete(l);
  },
};
export function bump() {
  version++;
  versionListeners.forEach((l) => l());
}

/** Told when a job adds insights or opportunities (a task sent to the backlog, a suggestion from Slack), so the Insights and Backlog areas read them again. */
const insightListeners = new Set<() => void>();
export const insightsAdded = {
  subscribe: (l: () => void) => {
    insightListeners.add(l);
    return () => {
      insightListeners.delete(l);
    };
  },
};

/** Told when a job changes an opportunity (adding it to a sprint), with the opportunity as it's saved, so the Backlog area shows it. */
const backlogListeners = new Set<(item: BacklogItem) => void>();
export const backlogItemChanged = {
  subscribe: (l: (item: BacklogItem) => void) => {
    backlogListeners.add(l);
    return () => {
      backlogListeners.delete(l);
    };
  },
};

/** What each running job is doing right now, keyed like the queue ("project:C123", "adhoc", ...). */
let statuses = new Map<string, string>();
const statusListeners = new Set<() => void>();
export const jobStatus = {
  get: () => statuses,
  subscribe: (l: () => void) => {
    statusListeners.add(l);
    return () => statusListeners.delete(l);
  },
};
function setStatus(key: string, text: string | null) {
  statuses = new Map(statuses);
  if (text) statuses.set(key, text);
  else statuses.delete(key);
  statusListeners.forEach((l) => l());
}

/** Runs a job through the queue, reporting what it's doing under its key until it ends. */
function track<T>(key: string, fn: (status: (text: string) => void) => Promise<T>, limited = true): Promise<T> {
  if (!queue.has(key)) setStatus(key, "Waiting for a free slot");
  return queue.run(
    key,
    async () => {
      const status = (text: string) => setStatus(key, text);
      status("Starting");
      try {
        return await fn(status);
      } finally {
        setStatus(key, null);
      }
    },
    limited,
  );
}

async function model(): Promise<string> {
  return (await db.getSetting("model")) ?? "opus";
}

/**
 * Wraps a job body with the refresh log and a UI reload. A body that did its work but missed part of
 * it returns `error` to log it that way, keeping what it did.
 */
async function logged<T>(job: string, scope: string | null, fn: () => Promise<{ value: T; costUsd?: number; error?: string }>): Promise<T> {
  const id = await db.logStart(job, scope);
  try {
    const { value, costUsd, error } = await fn();
    await db.logFinish(id, { costUsd, ...(error ? { error } : {}) });
    return value;
  } catch (e) {
    await db.logFinish(id, { error: (e as Error).message });
    throw e;
  } finally {
    bump();
  }
}

async function userId(): Promise<string> {
  const id = await db.getSetting("slack_user_id");
  if (id) return id;
  // Learning the role reads the Slack profile; with Projects off there's no finding projects, which is the other way.
  if (!projectsOn()) await learnRole();
  else await discoverProjects();
  const found = await db.getSetting("slack_user_id");
  if (!found) throw new Error("Couldn't find your Slack user.");
  return found;
}

export function discoverProjects(): Promise<void> {
  return track("discover", (status) =>
    logged("discover", null, async () => {
      const [projects, known, knownEpics] = await Promise.all([db.listProjects(), db.listProjectChannels(), db.listProjectEpics()]);
      const live = projects.filter((p) => p.state === "tracked" || p.state === "suggested");
      const ignored = new Set(projects.filter((p) => p.state === "ignored").map((p) => p.channel_id));
      const { data, costUsd } = await runClaude({
        onStatus: status,
        prompt: discoveryPrompt({
          known: live.map((p) => ({
            project_id: p.channel_id,
            name: projectName(p),
            aliases: p.profile?.aliases ?? [],
            channels: activeChannels(p).map((c) => c.name),
            epics: activeEpics(p).map((e) => e.epic_key),
          })),
          // Unlinked channels, and every channel of a project the user ignored.
          skip: known.filter((c) => c.role === "excluded" || ignored.has(c.project_id)).map((c) => c.name),
          // The same for epics.
          skipEpics: knownEpics.filter((e) => e.excluded || ignored.has(e.project_id)).map((e) => e.epic_key),
        }),
        schema: Discovery,
        // Slack for channels, Jira for epics.
        tools: [...TOOLS.slackRead, ...TOOLS.jiraRead],
        // Sorting channels and epics into projects; the cheaper model is fine here.
        model: "sonnet",
        // Paging through every channel and a look inside the unclear ones, then the epic searches.
        maxTurns: 50,
      });
      await db.setSetting("slack_user_id", data.user_id);
      await db.applyDiscovery(planDiscovery(data.projects, known, new Set(projects.map((p) => p.channel_id)), knownEpics));
      return { value: undefined, costUsd };
    }),
  );
}

/** Every open task from every source, for refreshes to check new work against. */
async function loadTaskIndex(): Promise<IndexEntry[]> {
  const [projects, adhoc, manual, assessments, states, aliases, descriptions, notDuplicates] = await Promise.all([
    db.listProjects(),
    db.getAdhoc(),
    db.listManualTasks(),
    db.getAssessments(),
    db.getTaskStates(),
    db.getTaskAliases(),
    db.getDescriptionOverrides(),
    db.getNotDuplicates(),
  ]);
  // With Projects off, its tasks are hidden, so new work isn't matched (or merged) against them.
  const visible = projectsOn() ? projects.filter((p) => !p.hidden) : [];
  const nameOf = new Map(visible.map((p) => [p.channel_id, projectName(p)]));
  const entries = buildIndex(
    [
      ...manual.map((t) => ({
        id: t.id,
        title: t.title,
        description: t.description ?? assessments.get(t.id)?.description,
        project: t.project_id ? nameOf.get(t.project_id) : null,
      })),
      // Tasks as the user has them: their edited description over the refresh's.
      ...visible.flatMap((p) => (p.snapshot?.my_tasks ?? []).map((t) => ({ ...t, description: descriptions[t.id] ?? t.description, project: nameOf.get(p.channel_id) }))),
      ...adhoc.tasks.map((t) => ({ ...t, description: descriptions[t.id] ?? t.description })),
    ],
    states,
    aliases,
  );
  // Pairs the user said aren't duplicates, so a refresh never folds one into the other.
  const listed = new Set(entries.map((e) => e.id));
  const separate = new Map<string, string[]>();
  for (const key of notDuplicates) {
    const [a, b] = key.split("|");
    if (!listed.has(a) || !listed.has(b)) continue;
    separate.set(a, [...(separate.get(a) ?? []), b]);
    separate.set(b, [...(separate.get(b) ?? []), a]);
  }
  return entries.map((e) => (separate.has(e.id) ? { ...e, not_same_as: separate.get(e.id) } : e));
}

/**
 * Records the refinements a refresh reported: the new item becomes another source of the existing
 * task, and its description (the refresh's update of that task) is kept for the card.
 */
async function recordRefinements(tasks: { id: string; refines?: string | null; description?: string | null }[], index: IndexEntry[]) {
  const accepted = acceptedRefinements(tasks, index, await db.getTaskAliases());
  for (const { id, target } of accepted) {
    await db.addTaskAlias(id, target, "refined");
    const description = tasks.find((t) => t.id === id)?.description;
    if (description) await db.saveRefinedDescription(target, description);
  }
}

/**
 * Reads a project's guiding doc into its requirements (see requirementsPrompt) when it's due, or
 * always with force. A failure is recorded on the requirements rather than thrown, so it never stops
 * a refresh. Runs inside whatever job calls it, showing under "requirements:<id>" meanwhile.
 */
async function readGuide(project: db.Project, force: boolean): Promise<number | undefined> {
  const doc = project.docs?.doc;
  // A workstream has no requirements doc to read.
  if (!doc || projectKind(project) === "workstream" || !requirementsDue(project, new Date(), force)) return undefined;
  const key = `requirements:${project.channel_id}`;
  setStatus(key, `Reading ${guideTitle(project) ?? doc.title}`);
  try {
    const same = project.requirements?.link === doc.link && !project.requirements.unreadable ? project.requirements : null;
    const { data, costUsd } = await runClaude({
      prompt: requirementsPrompt({
        doc: { link: doc.link, title: guideTitle(project) ?? doc.title },
        previous: same
          ? { requirements: same.requirements.map(({ id, text, section }) => ({ id, text, section })), docUpdated: force ? null : same.docUpdated }
          : null,
      }),
      schema: RequirementsRead,
      tools: TOOLS.driveRead,
      model: await model(),
    });
    await db.saveRequirementsRead(project.channel_id, doc, data);
    return costUsd;
  } catch (e) {
    await db.saveRequirementsError(project.channel_id, doc, (e as Error).message);
    return undefined;
  } finally {
    setStatus(key, null);
    bump();
  }
}

/** Reads a project's guiding doc again now, whether or not it changed (Read again in its details). */
export function readRequirements(projectId: string): Promise<void> {
  return track(`requirements:${projectId}`, () =>
    logged("requirements", projectId, async () => {
      const project = await db.getProject(projectId);
      return { value: undefined, costUsd: project ? await readGuide(project, true) : undefined };
    }),
  );
}

/**
 * Links (or with null removes) a project's guiding doc, then refreshes the project: the refresh reads
 * the doc's requirements first, then finds how far along each one is.
 */
export async function linkProjectDoc(projectId: string, doc: { link: string; title: string; kind?: string | null } | null): Promise<void> {
  await db.setProjectDoc(projectId, doc);
  bump();
  if (doc) refreshProject(projectId).catch(() => {});
}

export async function refreshProject(channelId: string): Promise<void> {
  // Resolve before taking a queue slot: discovery needs a slot of its own.
  const uid = await userId();
  return track(`project:${channelId}`, (status) =>
    logged("project", channelId, async () => {
      const allProjects = await db.listProjects();
      const project = allProjects.find((p) => p.channel_id === channelId);
      if (!project) throw new Error(`Unknown project ${channelId}`);
      try {
        // Its open pull requests: only those its tickets name, from its feed as the last refresh left it.
        const pullRequests = ((await db.getProjectTracking())[channelId]?.items ?? [])
          .filter((i) => i.kind === "pr" && (i.state === "open" || i.state === "draft"))
          .map(({ title, url, state, review, checks }) => ({ title, url, state, review: review ?? null, checks: checks ?? null }));

        // Its guiding doc's requirements, read again when they're due, so this refresh can say how
        // far along each one is.
        const readCost = await readGuide(project, false);
        const withDoc = readCost === undefined ? project : ((await db.getProject(channelId)) ?? project);
        const doc = withDoc.docs?.doc ?? null;
        const rows = requirementRows(withDoc);
        // The requirements its plan has to place, each on the issue that delivers it.
        const guided = doc && projectKind(project) !== "workstream" ? rows.map(({ requirement }) => requirement) : [];
        const descoped = (progress: { id: string; status: string }[]) => progress.filter((p) => p.status === "descoped").map((p) => p.id);

        const startedAt = new Date();
        // This project's own tasks are already in its previous snapshot; the index adds everything else.
        const own = new Set((project.snapshot?.my_tasks ?? []).map((t) => t.id));
        const index = (await loadTaskIndex()).filter((e) => !own.has(e.id));
        // What the user has taught it about this project, and its tasks as the user has them.
        const [learning, descriptions, priorities, statesBefore] = await Promise.all([
          learningFor(channelId, ["projects", "tasks", "priority"]),
          db.getDescriptionOverrides(),
          db.getPriorityOverrides(),
          db.getTaskStates(),
        ]);
        // Its tasks still open: the ones you finished stay in Today regardless (see stillOpen).
        const previous = project.snapshot
          ? { ...project.snapshot, my_tasks: stillOpen(project.snapshot.my_tasks, statesBefore).map((t) => asUserHasIt(t, descriptions, priorities)) }
          : null;
        const { data, costUsd, signedOut } = await runClaude({
        onStatus: status,
          prompt: projectPrompt({
            index,
            // Its own channels, then ones it shares with other projects, and which projects those are.
            channels: readChannels(project).map(({ channel_id, name }) => ({ channel_id, name })),
            sharing: [...channelSharers(project, allProjects)].map(([channel_id, others]) => ({
              channel_id,
              name: readChannels(project).find((c) => c.channel_id === channel_id)?.name ?? channel_id,
              with: others,
            })),
            userId: uid,
            previous,
            profile: project.profile,
            excluded: project.channels.filter((c) => c.role === "excluded").map((c) => c.channel_id),
            learning,
            lastRefreshedAt: project.last_refreshed_at,
            pullRequests,
            now: startedAt,
            statusSetByUser:
              project.status_override && (!project.last_refreshed_at || project.status_override.at > project.last_refreshed_at) ? project.status_override : null,
            kindSetByUser: project.kind_choice?.kind ?? null,
            prioritySetByUser: project.priority_choice?.level ?? null,
            kind: projectKind(project),
            epics: activeEpics(project).map((e) => ({ key: e.epic_key, title: e.title })),
            excludedEpics: project.epics.filter((e) => e.excluded).map((e) => e.epic_key),
            // Newly linked epics, or no path of epics with their issues yet: their issues are read in
            // full, not just what changed.
            readAllChildren:
              !project.snapshot?.path?.steps.some((s) => s.items?.length) || activeEpics(project).some((e) => !project.last_refreshed_at || e.at > project.last_refreshed_at!),
            shipSetByUser: project.ship_choice && (!project.last_refreshed_at || project.ship_choice.at > project.last_refreshed_at) ? project.ship_choice : null,
            // Until its plan keeps its own dependencies, the ones its old map found carry over.
            dependencies: project.snapshot?.path?.steps.some((s) => s.items?.some((i) => i.waits_on?.length)) ? [] : await db.oldMapDependencies(channelId),
            guide: doc && projectKind(project) !== "workstream"
              ? {
                  title: guideTitle(withDoc) ?? doc.title,
                  link: doc.link,
                  requirements: rows.map(({ requirement: r }) => ({ id: r.id, text: r.text, section: r.section })),
                  progress: rows.flatMap(({ requirement: r, progress: pr }) => (pr ? [{ id: r.id, status: pr.status, note: pr.note }] : [])),
                }
              : null,
          }),
          schema: ProjectRefresh,
          // Jira too, to find the project's epics, Confluence to give a requirements doc found there
          // by its link on the cloud site, and Granola for its meetings.
          tools: [...TOOLS.slackRead, ...TOOLS.jiraRead, ...TOOLS.confluenceRead, ...TOOLS.granolaRead],
          model: await model(),
          // A plan that leaves requirements out is asked once more to place them.
          recheck: guided.length
            ? (d) => {
                const missing = unplacedRequirements(d.path, guided.map((r) => r.id), descoped(d.requirements_progress));
                if (!missing.length) return null;
                status("Placing the requirements the plan left out");
                return unplacedNote(guided.filter((r) => missing.includes(r.id)));
              }
            : undefined,
        });
        // Without Slack it couldn't read the project's channels: keeping the last refresh (and when it
        // was) has the next one read what this one would have missed.
        if (signedOut.includes("slack") && readChannels(project).length) throw new Error(connectorSignedOutError(["slack"]));
        const { profile: found, related_channels, epics, requirements_progress, ...read } = data;
        // What's known builds up: the refresh's profile folds into the last one (kept in history),
        // with the user's own names for the project among its aliases.
        if (project.profile) await db.archiveProfile(channelId, project.profile);
        // Jira links from before the move to the cloud site point at the same issues on the epics' site.
        const site = jiraSite([...epics.map((e) => e.link), ...project.epics.map((e) => e.link)]);
        const fixed = withCloudJiraLinks(read, mergeProfile(project.profile, found, project.focus?.aliases ?? []), site);
        // Any it still left out go in the epic with the rest of their section of the doc.
        const snapshot = guided.length && fixed.snapshot.path ? { ...fixed.snapshot, path: placeLeftovers(fixed.snapshot.path, guided, descoped(requirements_progress)) } : fixed.snapshot;
        const profile = fixed.profile;
        // A task you finished stays in Today until you move it out, even once the refresh stops listing it.
        const states = await db.getTaskStates();
        const myTasks = keepDoneInToday(project.snapshot?.my_tasks ?? [], snapshot.my_tasks, states, localDate(new Date()), doneStaysSince());
        // Record when this refresh started, so the next one's window covers
        // anything posted while this one ran.
        await db.saveProjectSnapshot(channelId, { ...snapshot, my_tasks: myTasks }, profile, startedAt.toISOString());
        // Who's on it, in the people record that spans projects: their part in this one and their face.
        await db.recordPeople(channelId, profile.people, startedAt.toISOString());
        if (doc && rows.length && projectKind(project) !== "workstream") await db.saveRequirementsProgress(channelId, doc.link, requirements_progress);
        // Epics it found join it the same way: never one linked elsewhere or that the user unlinked.
        for (const e of epics) await db.linkEpic(channelId, { key: e.key, title: e.title, link: e.link }, "discovered");
        // Channels the project turned up in join it, unless they're already linked somewhere or the user unlinked them.
        for (const c of newRelatedChannels(related_channels, await db.listProjectChannels())) await db.linkChannel(channelId, c, "discovered");
        // Its tracking feed: the epics just found, and its repos' PRs and branches (read locally with gh).
        status("Checking GitHub");
        // The repos of the pull requests and branches its tickets link too, so the plan can show their state.
        const ticketCode = (snapshot.path?.steps ?? []).flatMap((s) => [...(s.code ?? []), ...(s.items ?? []).flatMap((i) => i.code ?? [])]);
        const links = [...profile.resources.map((r) => r.link), ...snapshot.recent_updates.map((u) => u.link), ...snapshot.my_tasks.map((t) => t.link), ...ticketCode];
        // Its code: what names its work's keys in its repos, and what its plan links.
        const scope = codeScope(snapshot.path, [...epics, ...activeEpics(project).map((e) => ({ key: e.epic_key }))]);
        await db.saveProjectTracking(channelId, await collectTracking(projectRepos(project.gh_repos, links), epics, scope));
        await recordRefinements(data.my_tasks, index);
        await keepDismissed(data.my_tasks, channelId);
        return { value: undefined, costUsd: costUsd + (readCost ?? 0) };
      } catch (e) {
        await db.saveProjectError(channelId, (e as Error).message);
        throw e;
      }
    }),
  );
}

/**
 * Drafts a TDD for a project that has no requirements doc (see tddDraftPrompt), for the user to
 * review. Nothing is created until they do (see createProjectDoc).
 */
export async function draftProjectTdd(projectId: string): Promise<void> {
  // Why the last try failed, for the draft's chat and its button to say (see tddDraftError).
  setStatus(tddDraftError(projectId), null);
  return draftTdd(projectId).catch((e: Error) => {
    setStatus(tddDraftError(projectId), e.message);
    throw e;
  });
}

/** The status key that holds why drafting a project's TDD last failed (read with useJobStatus). */
export const tddDraftError = (projectId: string) => `tdd-error:${projectId}`;

function draftTdd(projectId: string): Promise<void> {
  return track(`tdd:${projectId}`, (status) =>
    logged("tdd", projectId, async () => {
      const project = (await db.listProjects()).find((p) => p.channel_id === projectId);
      if (!project) throw new Error(`Unknown project ${projectId}`);
      const p = project.profile;
      const ship = shipTarget(project);
      const { data, costUsd } = await runClaude({
        onStatus: status,
        prompt: tddDraftPrompt({
          name: projectName(project),
          purpose: p?.goal || project.snapshot?.description || null,
          context: projectContext(project).map((e) => e.text),
          people: (p?.people ?? []).map((x) => ({ name: x.name, role: x.role })),
          path: (pathToShip(project)?.steps ?? []).map((s) => ({ what: s.what, status: s.status, owners: s.owners, track: s.track })),
          ship: ship ? { what: ship.what, date: ship.date } : null,
          epics: activeEpics(project).map((e) => ({ key: e.epic_key, title: e.title })),
          channels: readChannels(project).map(({ channel_id, name }) => ({ channel_id, name })),
          resources: (p?.resources ?? []).map((r) => ({ title: r.title, link: r.link })),
          decisions: p?.decisions ?? [],
        }),
        schema: TddDraft,
        tools: [...TOOLS.slackRead, ...TOOLS.jiraRead, ...TOOLS.driveRead, ...TOOLS.granolaRead],
        model: await model(),
        maxTurns: 60,
      });
      await db.saveDocDraft(projectId, { at: new Date().toISOString(), title: data.title.trim() || `${projectName(project)} TDD`, markdown: data.markdown, sources: data.sources });
      bump();
      return { value: undefined, costUsd };
    }),
  );
}

/**
 * Creates the TDD the user reviewed (and maybe edited) in their Google Drive, and links it as the
 * project's requirements doc, which reads its requirements.
 */
export async function createProjectDoc(projectId: string, title: string, markdown: string): Promise<void> {
  return track(`tdd-create:${projectId}`, (status) =>
    logged("doc", projectId, async () => {
      const { data, costUsd } = await runClaude({
        onStatus: (s) => status(s === "Working" ? "Creating the doc" : s),
        prompt: createDocPrompt(title, markdown),
        schema: SentMessage,
        tools: TOOLS.docCreate,
        model: "sonnet",
        maxTurns: 6,
      });
      if (!data.sent || !data.link) throw new Error(data.error ?? "Google Drive didn't create the doc");
      await dropTddDraft(projectId);
      await linkProjectDoc(projectId, { link: data.link, title, kind: "TDD" });
      return { value: undefined, costUsd };
    }),
  );
}

/**
 * The status key of a change Mochi proposed in a project's plan being made in Jira (read with
 * useJobStatus): one at a time per project.
 */
export const planApplyKey = (projectId: string) => `plan-apply:${projectId}`;
/** Kept for the epic button's name; the same key. */
export const epicCreateKey = planApplyKey;

/** Runs one reviewed plan change in Jira, then records it in the project's path. */
function applyInJira<T extends { sent: boolean; error?: string | null }>(
  projectId: string,
  working: string,
  run: { prompt: string; schema: z.ZodType<T>; turns: number },
  done: (data: T) => Promise<void>,
): Promise<T> {
  return track(planApplyKey(projectId), (status) =>
    logged("plan-apply", projectId, async () => {
      const { data, costUsd } = await runClaude({
        onStatus: (s) => status(s === "Working" ? working : s),
        prompt: run.prompt,
        schema: run.schema,
        tools: TOOLS.planApply,
        model: "sonnet",
        maxTurns: run.turns,
      });
      if (!data.sent) throw new Error(data.error ?? "Jira didn't make the change");
      await done(data);
      bump();
      return { value: data, costUsd };
    }),
  );
}

/**
 * Creates an epic Mochi proposed, as the user reviewed it, in Jira (see createEpicPrompt): then it's
 * one of the project's epics, and the path shows it as created, with the stories the user ticked in it.
 */
export function createProposedEpic(
  projectId: string,
  what: string,
  epic: { projectKey: string; summary: string; description: string; move: string[]; parent?: string | null },
): Promise<EpicCreated> {
  return applyInJira(projectId, "Creating the epic in Jira", { prompt: createEpicPrompt(epic), schema: EpicCreated, turns: 10 + epic.move.length }, async (data) => {
    if (!data.key) throw new Error(data.error ?? "Jira didn't create the epic");
    const link = data.link ?? null;
    await db.linkEpic(projectId, { key: data.key, title: epic.summary, link }, "user");
    await db.updatePath(projectId, (path) => withEpicCreated(path, what, { key: data.key!, link }, epic.summary, data.moved));
  });
}

/**
 * Creates a story or task Mochi proposed, as the user reviewed it, in Jira (see createItemPrompt):
 * work in no ticket (by its id or title), or the story for a requirement no issue delivers (by the
 * requirement, in the epic of that name). Then the path shows its ticket, in its epic when it went in one.
 */
export function createProposedItem(
  projectId: string,
  which: { id?: string | null; title: string } | { requirement: string; step: string | null },
  item: Parameters<typeof createItemPrompt>[0],
): Promise<ItemCreated> {
  return applyInJira(projectId, `Creating the ${item.issueType.toLowerCase()} in Jira`, { prompt: createItemPrompt(item), schema: ItemCreated, turns: 6 }, async (data) => {
    if (!data.key) throw new Error(data.error ?? "Jira didn't create it");
    const ticket = { key: data.key, link: data.link ?? null };
    await db.updatePath(projectId, (path) =>
      "requirement" in which
        ? withRequirementIssue(path, which.step, which.requirement, { ...ticket, title: item.summary, type: item.issueType, parent: data.parent ?? null })
        : withItemCreated(path, which, ticket, data.parent ?? null, item.description),
    );
  });
}

/**
 * Puts an initiative of the plan in Jira, as the user reviewed it (see applyInitiativePrompt): a
 * proposed one, or a Jira epic that's an initiative's worth of work, with the epics under it. The
 * epics it creates become the project's, and the path shows it all as applied.
 */
export function applyInitiative(
  projectId: string,
  initiativeId: string,
  change: Parameters<typeof applyInitiativePrompt>[0],
): Promise<InitiativeApplied> {
  const moves = change.newEpics.reduce((n, e) => n + e.move.length, 0) + change.epics.length;
  return applyInJira(projectId, "Making the change in Jira", { prompt: applyInitiativePrompt(change), schema: InitiativeApplied, turns: 12 + 2 * change.newEpics.length + moves }, async (data) => {
    if (!data.key) throw new Error(data.error ?? "Jira didn't create the initiative");
    for (const e of data.epics) await db.linkEpic(projectId, { key: e.key, title: e.name, link: e.link ?? null }, "user");
    await db.updatePath(projectId, (path) => withInitiativeApplied(path, initiativeId, { key: data.key!, link: data.link ?? null }, data.epics, data.moved));
  });
}

/**
 * Makes a story-sized Jira epic a story in the epic the plan puts it in, as the user reviewed it (see
 * applyStoryPrompt). It's no longer one of the project's epics.
 */
export function applyStory(projectId: string, change: { key: string; into: string; replace: boolean }): Promise<StoryApplied> {
  return applyInJira(projectId, "Making the change in Jira", { prompt: applyStoryPrompt(change), schema: StoryApplied, turns: change.replace ? 16 : 6 }, async (data) => {
    await db.unlinkEpic(projectId, change.key);
    await db.updatePath(projectId, (path) => withStoryApplied(path, change.key, { key: data.key ?? change.key, link: data.link ?? null }, change.into));
  });
}

/**
 * Makes a change to one Jira issue that a chat proposed, as the user applied it from its card (see
 * changeJiraIssuePrompt), then brings what the Epics area has read up to date with it; a sprint read it
 * can't bring up to date is read again. Throws when Jira made none of it.
 */
export async function changeJiraIssue(a: Extract<GlobalAction, { type: "change_jira_issue" }>): Promise<JiraIssueChanged> {
  const key = a.key.trim().toUpperCase();
  // Made through Mochi's own connection to Jira when there is one (see jira.ts), else by Claude.
  const jira = await jiraConnection();
  return track(
    `jira:${key}`,
    (status) =>
      logged("jira-change", key, async () => {
        if (jira) status(`Changing ${key} in Jira`);
        const { data, costUsd } = jira
          ? { data: await changeIssue(jira, { ...a, key }), costUsd: 0 }
          : await runClaude({
              onStatus: (s) => status(s === "Working" ? `Changing ${key} in Jira` : s),
              prompt: changeJiraIssuePrompt({ ...a, key }),
              schema: JiraIssueChanged,
              tools: TOOLS.jiraChange,
              model: "sonnet",
              maxTurns: 14,
            });
        if (!data.sent) throw new Error(data.error ?? "Jira didn't make the change");
        if (data.issue) await updateEpicReads(data.before, data.issue, { epic: !!a.epic, sprint: !!a.sprint });
        bump();
        return { value: data, costUsd };
      }),
    !jira,
  );
}

/** The job adding an opportunity to a sprint, by the opportunity's id. */
export const sprintAddKey = (id: string) => `sprint-add:${id}`;

/**
 * Adds an opportunity to one of the sprints the Epics area has read, as the user picked it from its
 * details: creates its Jira issue in that sprint (through Mochi's own connection to Jira when there is
 * one, else by Claude), then keeps the issue on the opportunity, puts it On roadmap and reads the sprint
 * again so the Epics area shows it. An issue created but not taken into the sprint is kept, and the
 * result's error says why; throws when no issue was created.
 */
export async function addOpportunityToSprint(id: string, project: string, which: SprintChoice): Promise<SprintAdded> {
  const jira = await jiraConnection();
  return track(
    sprintAddKey(id),
    (status) =>
      logged("sprint-add", id, async () => {
        const item = (await db.getBacklog())[id];
        if (!item) throw new Error("That opportunity is gone");
        if (item.issue) throw new Error(`It's already in Jira as ${item.issue.key}`);
        if (!item.title.trim()) throw new Error("Give it a title first: that's its issue's summary");
        const read = (await db.getSprintEpics())[sprintKey(project, which)]?.sprint;
        if (!read?.name) throw new Error(`${project} has no ${SPRINT_WORD[which]} to add it to`);
        const sprint = read.name;
        // The very sprint the Epics area shows, by its id: another team's can have the same name.
        const input = { projectKey: project, summary: item.title.trim(), description: issueDescription(item), sprint: { id: read.id ?? null, name: sprint } };
        if (jira) status(`Adding it to ${sprint} in Jira`);
        const { data, costUsd } = jira
          ? { data: await createInSprint(jira, input), costUsd: 0 }
          : await runClaude({
              onStatus: (s) => status(s === "Working" ? `Adding it to ${sprint} in Jira` : s),
              prompt: addToSprintPrompt(input),
              schema: SprintAdded,
              tools: TOOLS.sprintAdd,
              model: "sonnet",
              maxTurns: 8,
            });
        if (!data.key) throw new Error(data.error ?? "Jira didn't create it");
        // As it is now: it may have been changed while Jira worked.
        const now = (await db.getBacklog())[id] ?? item;
        const saved = { ...now, status: statusInSprint(now.status), issue: { key: data.key, link: data.link ?? "", sprint: data.sprint ?? null } };
        await db.saveBacklogItem(saved);
        backlogListeners.forEach((l) => l(saved));
        if (data.sprint) loadSprintEpics(project, which).catch(() => {});
        bump();
        return { value: data, costUsd };
      }),
    !jira,
  );
}

/**
 * Fills in an opportunity's fields as a chat gave them, each with its source (see fillBacklogItem):
 * what it filled and what it left, and why. Saved, and shown in the Backlog area at once.
 */
export async function fillOpportunity(id: string, fields: FillFields): Promise<{ filled: Filled[]; left: Left[] }> {
  const [items, scoring, lists] = await Promise.all([db.getBacklog(), db.getBacklogScoring(), db.getBacklogLists()]);
  const item = items[id];
  if (!item) throw new Error("That opportunity is gone");
  const { item: next, filled, left } = fillBacklogItem(item, fields, { scoring, areas: lists.areas });
  if (filled.length) {
    await db.saveBacklogItem(next);
    backlogListeners.forEach((l) => l(next));
  }
  return { filled, left };
}

/**
 * Links insights to an opportunity by their ids, and tells the Backlog and Insights areas. Returns how
 * many it linked (not those already linked), the ids no insight has, and those the user took off it,
 * which stay off.
 */
export async function linkInsights(id: string, ids: string[]): Promise<{ linked: number; unknown: string[]; unlinked: string[] }> {
  if (!ids.length) return { linked: 0, unknown: [], unlinked: [] };
  if (!(await db.getBacklog())[id]) throw new Error("That opportunity is gone");
  const insights = await db.getInsights();
  const known = (i: string) => Object.hasOwn(insights, i);
  const unknown = ids.filter((i) => !known(i));
  const unlinked = ids.filter((i) => known(i) && unlinkedFrom(insights[i], id));
  const changed = ids.flatMap((i) => {
    if (!known(i) || unlinked.includes(i)) return [];
    const next = linked(insights[i], id, true);
    return next === insights[i] ? [] : [next];
  });
  try {
    for (const insight of changed) await db.saveInsight(insight);
  } finally {
    if (changed.length) insightListeners.forEach((l) => l());
  }
  return { linked: changed.length, unknown, unlinked };
}

/** The Epics area's reads with an issue as a change left it (see sprintWithChange); those that can't be are read again. */
async function updateEpicReads(before: JiraIssueChanged["before"], issue: NonNullable<JiraIssueChanged["issue"]>, moved: { epic: boolean; sprint: boolean }) {
  const now = new Date().toISOString();
  const [sprints, children] = await Promise.all([db.getSprintEpics(), db.getEpicChildren()]);
  const again: string[] = [];
  for (const [key, read] of Object.entries(sprints)) {
    const next = sprintWithChange(read, before, issue, moved, now);
    if (next === null) again.push(key);
    else if (next !== read) await db.patchSprintEpics(key, next);
  }
  for (const [key, read] of Object.entries(childrenWithChange(children, issue, moved.epic, now))) await db.patchEpicChildren(key, read);
  for (const key of again) {
    const at = key.lastIndexOf(":");
    const which = key.slice(at + 1);
    if (isSprintChoice(which)) loadSprintEpics(key.slice(0, at), which).catch(() => {});
  }
}

/** Moves an issue into the epic the plan puts it in, as the user reviewed it. */
export function moveIntoEpic(projectId: string, key: string, into: string): Promise<z.infer<typeof SentMessage>> {
  return applyInJira(projectId, `Moving ${key}`, { prompt: moveIssuePrompt(key, into), schema: SentMessage, turns: 5 }, async () => {
    await db.updatePath(projectId, (path) => withItemMoved(path, key, into));
  });
}

export { TDD_CHAT };
export const tddChatKey = (projectId: string) => `${TDD_CHAT}${projectId}`;

/**
 * The draft's file, as its chat works on it: written from the stored draft when they differ (the
 * user edited it by hand since), and where it is. Throws when there's no draft any more.
 */
async function tddDraftFile(projectId: string): Promise<string> {
  const draft = (await db.listProjects()).find((p) => p.channel_id === projectId)?.doc_draft;
  if (!draft) throw new Error("The TDD draft is gone: it was created or thrown away.");
  return invoke<string>("write_draft", { name: projectId, text: draft.markdown });
}

/** A path as Claude Code's permission rules write it: on Windows, C:\Users\me is /c/Users/me. */
export const rulePath = (path: string) => path.replace(/\\/g, "/").replace(/^([A-Za-z]):/, (_, drive: string) => `/${drive.toLowerCase()}`);
/** What the chat may do to the draft's file, and nothing else: read and change it. */
export const draftFileRules = (path: string) => ["Read", "Edit", "Write"].map((tool) => `${tool}(/${rulePath(path)})`);

/** The draft's file as its chat is leaving it, while a turn runs (shown live), or null. */
export const readTddDraftFile = (projectId: string) => invoke<string | null>("read_draft", { name: projectId });

/** Keeps what the chat changed in the draft's file as the draft. */
async function keepTddDraftEdits(projectId: string): Promise<void> {
  const [text, draft] = await Promise.all([readTddDraftFile(projectId), db.listProjects().then((ps) => ps.find((p) => p.channel_id === projectId)?.doc_draft)]);
  if (!draft || text == null || !text.trim() || text === draft.markdown) return;
  await db.saveDocDraft(projectId, { ...draft, markdown: text, updated: new Date().toISOString() });
  bump();
}

/** The draft is done with (created, or thrown away): it goes, with its chat and the chat's file. */
async function dropTddDraft(projectId: string): Promise<void> {
  await db.deleteDocDraft(projectId);
  await db.deleteSessionLink(tddChatKey(projectId));
  await invoke("remove_draft", { name: projectId }).catch(() => {});
}

/** Discard on a TDD draft. */
export async function discardTddDraft(projectId: string): Promise<void> {
  await dropTddDraft(projectId);
  bump();
}

/**
 * Starts a TDD draft's chat with the user's first message: a session that changes the draft's file
 * as they ask (see tddChatNote); resolves once it's linked, while the first turn runs on.
 */
export async function startTddChat(projectId: string, message: string, onTurn: () => void): Promise<void> {
  const project = (await db.listProjects()).find((p) => p.channel_id === projectId);
  const draft = project?.doc_draft;
  if (!project || !draft) throw new Error("The TDD draft is gone: it was created or thrown away.");
  const key = tddChatKey(projectId);
  await linkSession(key);
  await db.updateSessionLink(key, { topic: true });
  bump();
  const prompt = tddChatPrompt(
    {
      key,
      name: projectName(project),
      purpose: project.profile?.goal || project.snapshot?.description || null,
      epics: activeEpics(project).map((e) => ({ key: e.epic_key, title: e.title })),
      channels: readChannels(project).map(({ channel_id, name }) => ({ channel_id, name })),
      sources: draft.sources,
    },
    message,
  );
  runTaskSession(key, prompt, true).then(onTurn, onTurn);
}

export async function refreshAdhoc(): Promise<void> {
  const uid = await userId();
  return track("adhoc", (status) =>
    logged("adhoc", null, async () => {
      // As the refresh last wrote it: it writes the inbox afresh, and moved updates are kept apart.
      const previous = await db.getStoredAdhoc();
      const startedAt = new Date();
      const index = await loadTaskIndex();
      const [learning, descriptions, priorities, states, plans] = await Promise.all([
        learningFor(null, ["tasks", "priority"]),
        db.getDescriptionOverrides(),
        db.getPriorityOverrides(),
        db.getTaskStates(),
        db.getTaskPlans(),
      ]);
      // With Projects off, projects aren't refreshed, so their channels' tasks are found here too; with
      // Updates off there's no inbox or news, so messages waiting on a reply are tasks.
      const withProjects = projectsOn();
      const withUpdates = updatesOn();
      // What it's told is still open: not the tasks you finished, which stay in Today regardless.
      const open = stillOpen(previous.tasks, states);
      // Tasks the user has worked on stay tasks when the refresh sorts quick replies into the inbox.
      const worked = open.map((t) => t.id).filter((id) => workedOn(id, states, plans, descriptions, priorities));
      const projects = withProjects ? (await db.listProjects()).filter((p) => !p.hidden) : [];
      // Meetings since a few days ago are read for your action items, each once (see meetingTasks).
      const meetingsRead = parseMeetingsRead(await db.getSetting(MEETINGS_READ_SETTING));
      const meetingsSince = localDate(new Date(startedAt.getTime() - MEETINGS_BACK_DAYS * 86_400_000));
      const { data, costUsd, signedOut } = await runClaude({
        onStatus: status,
        prompt: adhocPrompt({
          index,
          userId: uid,
          previous: open.map((t) => asUserHasIt(t, descriptions, priorities)),
          previousReplies: previous.replies,
          learning,
          projects: withProjects,
          updates: withUpdates,
          worked,
          projectChannels: projects.flatMap((p) => activeChannels(p).map((c) => c.name)),
          lastRefreshedAt: previous.refreshed_at,
          now: startedAt,
          meetings: { since: meetingsSince, read: Object.keys(meetingsRead) },
        }),
        schema: AdhocSnapshot,
        tools: [...TOOLS.slackRead, ...TOOLS.gmailRead, ...TOOLS.granolaRead, ...TOOLS.zoomRead],
        model: await model(),
        // Reading every DM and mention thread and the day's meeting notes, plus skimming wider channels for news.
        maxTurns: 120,
      });
      await db.setSetting(MEETINGS_READ_SETTING, JSON.stringify(withMeetingsRead(meetingsRead, data.meetings_read, startedAt)));
      // A task you finished stays in Today until you move it out, even once the refresh stops listing it.
      const tasks = keepDoneInToday(previous.tasks, data.tasks, await db.getTaskStates(), localDate(new Date()), doneStaysSince());
      // A carried-over reply comes back without its text (it isn't asked for again): it keeps the one it had.
      const kept = new Map(previous.replies.map((r) => [r.id, r.text]));
      const replies = data.replies.map((r) => ({ ...r, text: r.text ?? kept.get(r.id) ?? null }));
      // With Slack or Gmail signed out it read only the rest: the next refresh starts where this one
      // should have, so it reads what this one missed.
      const missed = signedOut.filter((id) => id === "slack" || id === "gmail");
      await db.saveAdhoc({ tasks, replies, news: data.news, refreshed_at: missed.length ? previous.refreshed_at : startedAt.toISOString() });
      await recordRefinements(data.tasks, index);
      await keepDismissed(data.tasks, null);
      return { value: undefined, costUsd, ...(missed.length ? { error: connectorSignedOutError(missed) } : {}) };
    }),
  );
}

export function refreshCalendar(): Promise<void> {
  return track("calendar", (status) =>
    logged("calendar", null, async () => {
      const projects = await db.listProjects();
      const { data, costUsd, signedOut } = await runClaude({
        onStatus: status,
        prompt: calendarPrompt({
          date: localDate(new Date()),
          nextDate: localDate(nextWorkday(new Date())),
          timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          // With Projects off there are none to tie meetings to.
          projectNames: projectsOn() ? projects.filter((p) => !p.hidden).map((p) => projectName(p)) : [],
        }),
        schema: CalendarDay,
        tools: [...TOOLS.calendarRead, ...TOOLS.slackRead, ...TOOLS.gmailRead],
        model: await model(),
      });
      // Without the calendar it saw no meetings, not a free day: the day keeps the meetings it had.
      if (signedOut.includes("calendar")) throw new Error(connectorSignedOutError(["calendar"]));
      await db.saveCalendarDay(data);
      return { value: undefined, costUsd };
    }),
  );
}

/** Reads what the user wrote about a topic to watch into its fields. No tools: it only reads their words. */
export async function parseWatchedEntry(text: string): Promise<WatchedEntry> {
  const projects = (await db.listProjects()).filter((p) => !p.hidden).map((p) => ({ id: p.channel_id, name: projectName(p) }));
  const { data } = await runClaude({ prompt: watchedEntryPrompt(text, new Date(), projects), schema: WatchedEntry, tools: [], model: "sonnet", maxTurns: 2 });
  // Only a project they have: an id Claude made up is dropped.
  return { ...data, project_id: projects.some((p) => p.id === data.project_id) ? data.project_id : null };
}

/**
 * Watches a topic from what the user wrote: it's added at once (titled with their words), then
 * Mochi fills in its fields from them and checks it. If filling in fails, it stays as written.
 * Filling in is one quick call with no tools, so it takes no slot in the queue: a refresh under way
 * doesn't keep the card on "Generating title…".
 */
export async function watchFromText(text: string): Promise<string> {
  const id = await db.addWatchedTopic(text, null, []);
  bump();
  track(
    `watchfill:${id}`,
    async (status) => {
      status("Filling in your watched topic");
      try {
        const f = await parseWatchedEntry(text);
        await db.updateWatchedTopic(id, {
          topic: f.topic.trim() || text,
          details: f.details?.trim() || null,
          projectId: f.project_id ?? null,
          outcomes: f.outcomes.map((o) => ({ id: crypto.randomUUID(), when: o.when, event: o.event, by: o.when === "not_by" ? (o.by ?? null) : null, then: o.then })),
        });
      } catch {
        // Left as they wrote it; they can fill it in with Edit.
      } finally {
        bump();
      }
    },
    false,
  )
    .then(() => checkWatchedTopic(id))
    .catch(() => {});
  return id;
}

/** A new opportunity's id, as the Backlog area makes them. */
const newBacklogId = () => `b:${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;

/** Adds an opportunity to the top of the backlog, from outside the Backlog area (a task sent to it), and returns it as saved. */
export async function addOpportunity(fields: Pick<BacklogItem, "title" | "summary" | "problem" | "notes">): Promise<BacklogItem> {
  const items = Object.values(await db.getBacklog());
  const item = { ...newBacklogItem(items, new Date(), newBacklogId()), ...fields };
  await db.saveBacklogItem(item);
  insightListeners.forEach((l) => l());
  return item;
}

/**
 * Writes a new opportunity's title the way the backlog's titles read (OPPORTUNITY_TITLE_RULE), as a
 * task the user adds gets a short title written for it: one quick call with no tools, outside the
 * queue, its progress in the bottom bar. Only a title still as it was typed is changed, and the typed
 * text stays as a note when the new title is shorter (see retitledItem).
 */
export function retitleOpportunity(id: string): Promise<void> {
  return track(
    `retitle:${id}`,
    async (status) => {
      status("Writing the new opportunity's title");
      const items = await db.getBacklog();
      const typed = items[id]?.title.trim();
      if (!typed) return;
      const { data } = await runClaude({
        prompt: opportunityTitlePrompt({ title: typed, summary: items[id].summary.trim(), examples: titleExamples(Object.values(items), id) }),
        schema: OpportunityTitle,
        tools: [],
        model: "sonnet",
        maxTurns: 2,
      });
      const now = (await db.getBacklog())[id];
      const next = now ? retitledItem(now, typed, data.title) : null;
      if (!next) return;
      await db.saveBacklogItem(next);
      backlogListeners.forEach((l) => l(next));
    },
    false,
  );
}

/**
 * The topic, product area and opportunities for an insight being added, from the user's lists (null
 * or none where nothing fits), and when none fits an insight that asks for something or reports a bug,
 * a new opportunity for it (see opportunityForInsight): one quick call with no tools, outside the
 * queue, its progress in the bottom bar.
 */
export function suggestInsightPlace(
  text: string,
  source: string,
): Promise<{ topic: string | null; area: string | null; opportunities: string[]; newOpportunity: NewOpportunity }> {
  return track(
    `insightplace:${crypto.randomUUID()}`,
    async (status) => {
      status("Suggesting a topic, area and opportunities");
      const [lists, items] = await Promise.all([db.getBacklogLists(), db.getBacklog()]);
      const topics = lists.topics.map((t) => t.name);
      const areas = lists.areas.map((a) => a.name);
      const opportunities = Object.values(items).map((i) => ({ id: i.id, title: i.title, summary: i.summary }));
      const { data } = await runClaude({ prompt: insightPlacePrompt({ text, source, topics, areas, opportunities }), schema: InsightPlace, tools: [], model: "sonnet", maxTurns: 2 });
      const fits = [...new Set(data.opportunities)].filter((id) => id in items);
      return {
        topic: data.topic && topics.includes(data.topic) ? data.topic : null,
        area: data.area && areas.includes(data.area) ? data.area : null,
        opportunities: fits,
        newOpportunity: fits.length ? null : (data.new_opportunity ?? null),
      };
    },
    false,
  );
}

/**
 * Adds what the user highlighted on a page and sent from Mochi's Firefox extension as an insight, at
 * the top of the list, with the page as its link and its title as the source; then fills in its topic,
 * product area and opportunities from a suggestion (see suggestInsightPlace), making a new opportunity
 * for it when it asks for something none of them covers. The same words already there aren't added again.
 */
export async function captureInsight(c: { text: string; url: string; title: string }): Promise<void> {
  const insights = Object.values(await db.getInsights());
  if (insights.some((i) => i.text.trim().toLowerCase() === c.text.trim().toLowerCase())) return;
  const insight = capturedInsight(c, insights, new Date(), `i:${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`);
  await db.saveInsight(insight);
  insightListeners.forEach((l) => l());
  const place = await suggestInsightPlace(insight.text, insight.source).catch(() => null);
  if (!place || (!place.topic && !place.area && !place.opportunities.length && !place.newOpportunity)) return;
  const now = (await db.getInsights())[insight.id];
  if (!now) return;
  const area = now.area ?? place.area ?? undefined;
  const made = opportunityForInsight(place.newOpportunity, Object.values(await db.getBacklog()), area, new Date(), newBacklogId());
  if (made?.made) await db.saveBacklogItem(made.item);
  await db.saveInsight({
    ...now,
    ...(place.topic && !now.topic ? { topic: place.topic } : {}),
    ...(place.area && !now.area ? { area: place.area } : {}),
    opportunities: [...new Set([...now.opportunities, ...place.opportunities, ...(made ? [made.item.id] : [])])],
  });
  insightListeners.forEach((l) => l());
}

/**
 * Finds user insights at a link the user gave and adds them to the Insights area, newest at the top,
 * each with its topic, product area and the opportunities it supports where those are clear. A doc,
 * Drive file, Confluence page, Slack thread or Jira issue is read in a run with just the tools to read
 * it; any other page Mochi fetches itself (the address given, nothing else), and its text goes to a
 * run with no tools at all. Either way no run has a way to send what it reads anywhere. One already
 * there, by its words, isn't added again. Returns how many were added.
 */
export function insightsFromLink(url: string): Promise<number> {
  return track(`insights:${url}`, (status) =>
    logged("insights_link", url, async () => {
      status("Reading the link for insights");
      const [items, insights, lists] = await Promise.all([db.getBacklog(), db.getInsights(), db.getBacklogLists()]);
      const kind = linkKind(url);
      const tools =
        kind === "docs" || kind === "sheets" || kind === "slides" || kind === "drive" || kind === "confluence"
          ? TOOLS.driveRead
          : kind === "slack"
            ? TOOLS.slackRead
            : kind === "jira"
              ? TOOLS.jiraRead
              : [];
      let page: string | null = null;
      if (!tools.length) {
        const fetched = await invoke<{ url: string; content_type: string; body: string }>("fetch_page", { url: readableUrl(url) });
        page = pageText(fetched.body, fetched.content_type);
        if (!page) throw new Error("The page had no text to read");
      }
      status("Finding insights in it");
      const opportunities = Object.values(items).map((i) => ({ id: i.id, title: i.title, summary: i.summary }));
      const { data, costUsd } = await runClaude({
        prompt: insightsFromLinkPrompt({ url, page, topics: lists.topics.map((t) => t.name), areas: lists.areas.map((a) => a.name), opportunities }),
        schema: InsightsFound,
        tools,
        model: await model(),
        maxTurns: page ? 2 : 16,
      });
      if (!data.insights.length && data.error) throw new Error(data.error);
      const known = new Set(Object.values(insights).map((i) => i.text.trim().toLowerCase()));
      const topics = new Set(lists.topics.map((t) => t.name));
      const areas = new Set(lists.areas.map((a) => a.name));
      const top = Object.values(insights).reduce((min, i) => Math.min(min, i.order), 0);
      const at = new Date().toISOString();
      const added = data.insights.filter((f) => f.text.trim() && !known.has(f.text.trim().toLowerCase()));
      // Opportunities made for insights none fit, so others asking for the same thing share one.
      const backlog = Object.values(items);
      for (const [n, f] of added.entries()) {
        const fits = [...new Set(f.opportunities)].filter((id) => id in items);
        const area = f.area && areas.has(f.area) ? f.area : undefined;
        const made = fits.length ? null : opportunityForInsight(f.new_opportunity, backlog, area, new Date(), newBacklogId());
        if (made?.made) {
          await db.saveBacklogItem(made.item);
          backlog.push(made.item);
        }
        await db.saveInsight({
          id: `i:${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`,
          text: f.text.trim(),
          source: f.source.trim(),
          link: f.link?.trim() || url,
          ...(f.topic && topics.has(f.topic) ? { topic: f.topic } : {}),
          ...(f.area && areas.has(f.area) ? { area: f.area } : {}),
          opportunities: made ? [made.item.id] : fits,
          order: top - added.length + n,
          created_at: at,
          updated_at: at,
        });
      }
      if (added.length) insightListeners.forEach((l) => l());
      return { value: added.length, costUsd };
    }),
  );
}

/** The tools each kind of Dashboard source is read with, and its name in the bottom bar. */
const DASHBOARD_SOURCES = {
  amplitude: { tools: TOOLS.amplitudeRead, name: "Amplitude" },
  sentry: { tools: TOOLS.sentryRead, name: "Sentry" },
  uknow: { tools: TOOLS.uknowRead, name: "BigQuery" },
} as const;

/**
 * Reads the Dashboard's numbers (see dashboard.ts), each source in its own run, side by side: every
 * source, or with `only`, those named. A source asks for the weeks or days it's missing, or all of them
 * when `force` (Refresh's menu) or it reads them all at once. A source that fails keeps what it read
 * before; the refresh fails only when every source does.
 */
export async function refreshDashboard(force = true, only?: string[]): Promise<void> {
  const config = await db.getDashboardConfig();
  if (!config) return;
  const sources = config.sources.filter((s) => !only || only.includes(s.id));
  const results = await Promise.allSettled(sources.map((source) => readDashboardSource(config, source, force)));
  const failed = results.flatMap((r) => (r.status === "rejected" ? [r.reason] : []));
  if (failed.length && failed.length === results.length) throw failed[0];
}

const triedKey = (source: string) => `dashboard_tried_at:${source}`;

function readDashboardSource(config: DashboardConfig, source: DashboardSource, force: boolean): Promise<void> {
  return track(`dashboard:${source.id}`, (status) =>
    logged("dashboard", source.id, async () => {
      await db.setSetting(triedKey(source.id), String(Date.now()));
      const metrics = sourceMetrics(config, source.id);
      const wanted = wantedPeriods(source, metrics, await db.getDashboardData(), periods(source.interval, new Date()), force);
      if (!metrics.length || !wanted.length) return { value: undefined };
      const { tools, name } = DASHBOARD_SOURCES[source.tools];
      status(`Reading the dashboard's numbers from ${name}`);
      const { data, costUsd } = await runClaude({
        onStatus: status,
        prompt: dashboardPrompt({ how: source.how, metrics: metrics.map((m) => ({ id: m.id, label: m.label, read: m.read ?? "", breakdown: m.breakdown })), interval: source.interval, dates: wanted }),
        schema: DashboardRead,
        tools,
        model: await model(),
        maxTurns: source.maxTurns ?? 30,
      });
      if (!data.metrics.some((m) => m.points.some((p) => typeof p.value === "number"))) {
        throw new Error(data.problems.join(" ") || `No numbers came back from ${name}`);
      }
      // Read again: the other sources' runs save theirs alongside.
      await db.saveDashboardData(mergeReads(await db.getDashboardData(), data.metrics, metrics, wanted, new Date()));
      return { value: undefined, costUsd };
    }),
  );
}

/** Reads the Dashboard's sources that are due (see sourceDue): their latest week's or day's numbers aren't all in yet. */
export async function maybeRefreshDashboard(): Promise<void> {
  if (!dashboardOn()) return;
  const [config, data] = await Promise.all([db.getDashboardConfig(), db.getDashboardData()]);
  if (!config) return;
  const now = new Date();
  const due: string[] = [];
  for (const source of config.sources) {
    const tried = await db.getSetting(triedKey(source.id));
    if (sourceDue(config, source, data, now, tried ? Number(tried) : null)) due.push(source.id);
  }
  if (due.length) await refreshDashboard(false, due);
}

/**
 * Takes the conditional actions a topic's Discuss chat wrote (its "[orb] plan" lines) as the topic's
 * own, once per new list, read against the topic as it is now. Lines it can't read change nothing.
 * Returns whether anything changed.
 */
export async function applyDiscussedActions(id: string, lines: string[]): Promise<boolean> {
  const topic = await db.getWatchedTopic(id);
  if (!topic) return false;
  const outcomes = actionsFromPlan(topic.outcomes, lines);
  if (!outcomes) return false;
  const key = db.watchedActionsKey(id);
  const sig = lines.join("\n");
  if ((await db.getSetting(key)) === sig) return false;
  await db.updateWatchedTopic(id, { outcomes });
  await db.setSetting(key, sig);
  bump();
  checkWatchedTopic(id).catch(() => {});
  return true;
}

/** Checks one watched topic: its status, and whether each outcome it's still waiting on has happened. */
export function checkWatchedTopic(id: string): Promise<void> {
  return track(`watch:${id}`, (status) =>
    logged("watch", id, async () => {
      const topic = await db.getWatchedTopic(id);
      if (!topic) return { value: undefined };
      const project = topic.projectId ? (await db.listProjects()).find((p) => p.channel_id === topic.projectId) : null;
      const { data, costUsd } = await runClaude({
        onStatus: status,
        prompt: watchedTopicPrompt({
          userId: await db.getSetting("slack_user_id"),
          today: localDate(new Date()),
          topic: topic.topic,
          details: topic.details,
          project: project ? { name: projectName(project), channels: activeChannels(project).map((c) => `#${c.name} (${c.channel_id})`) } : null,
          checkedAt: topic.checkedAt,
          lastSummary: topic.status?.summary ?? null,
          outcomes: openOutcomes(topic).map((o) => ({ id: o.id, event: o.event, by: o.by })),
        }),
        schema: WatchedCheck,
        tools: [...TOOLS.slackRead, ...TOOLS.gmailRead, ...TOOLS.jiraRead, ...TOOLS.granolaRead],
        // A focused look at one topic: the cheaper model is plenty.
        model: "sonnet",
        maxTurns: 30,
      });
      await db.saveWatchedCheck(id, { summary: data.summary, links: data.links.slice(0, 3) }, data.outcomes);
      return { value: undefined, costUsd };
    }),
  );
}

/**
 * Checks every topic still watched (not done, not unwatched), so each shows where it stands now;
 * conditional actions are only looked into while still open.
 */
export async function checkWatchedTopics(): Promise<void> {
  // Off in Settings: none are checked.
  if (!watchedTopicsOn()) return;
  const states = await db.getTaskStates();
  const topics = (await db.listWatchedTopics()).filter((t) => stillWatched(stateOf(states, t.id)));
  await Promise.allSettled(topics.map((t) => checkWatchedTopic(t.id)));
}

/** Once a day: what Mochi keeps only for a while goes (see pruneOldData). */
export async function maybePruneOldData(now = new Date()): Promise<void> {
  const today = now.toISOString().slice(0, 10);
  if ((await db.getSetting("pruned_on")) === today) return;
  await db.setSetting("pruned_on", today);
  if (await db.pruneOldData(now)) bump();
}

/** How often the backlog's suggestions channel is read. */
const SUGGESTIONS_EVERY_MS = 15 * 60_000;
let suggestionsBusy = false;
let suggestionsLastRun = 0;

/**
 * Reads the Slack channel teammates suggest backlog items in (set in Settings, while Backlog is on)
 * every quarter of an hour, and adds each new suggestion to the top of the backlog as Not reviewed,
 * with who suggested it. A failed read starts from the same place next time; its error is logged once.
 */
export async function pollBacklogSuggestions(now = new Date()): Promise<void> {
  if (suggestionsBusy || !backlogOn() || now.getTime() - suggestionsLastRun < SUGGESTIONS_EVERY_MS) return;
  const channel = slackChannel((await db.getSetting(SUGGEST_CHANNEL_SETTING)) ?? "");
  if (!channel) return;
  suggestionsBusy = true;
  suggestionsLastRun = now.getTime();
  const state = parseSuggestState(await db.getSetting(SUGGEST_STATE_SETTING));
  try {
    const { data } = await runClaude({
      prompt: backlogSuggestionsPrompt(channel, suggestOldest(state, now)),
      schema: BacklogSuggestions,
      tools: TOOLS.suggestionsRead,
      // A mechanical read: the cheapest model.
      model: "haiku",
      maxTurns: 10,
      noJson: (reply) => ({ unreachable: unreadReason(reply), latest_ts: null, suggestions: [] }),
    });
    if (data.unreachable) throw new Error(`Slack wasn't reachable: ${data.unreachable}`);
    const { added, state: next } = takeSuggestions(Object.values(await db.getBacklog()), state, data, now);
    for (const item of added) await db.saveBacklogItem(item);
    await db.setSetting(SUGGEST_STATE_SETTING, JSON.stringify(next));
    if (added.length) {
      bump();
      insightListeners.forEach((l) => l());
    }
  } catch (e) {
    const error = (e as Error).message;
    if (error !== state.lastError) await db.logFinish(await db.logStart("suggestions", null), { error });
    await db.setSetting(SUGGEST_STATE_SETTING, JSON.stringify({ ...state, lastError: error }));
  } finally {
    suggestionsBusy = false;
  }
}

/** What publishing the backlog page came to: whether a publish script ran, and where the page is kept. */
export interface PagePublished {
  published: boolean;
  site: string;
  script: string;
  output: string;
}

/** The page's title: the user's own when they've named the page, else plain Backlog. */
const pageTitle = (name: string | null) => (name ? `${name.replace(/-/g, " ").replace(/^./, (c) => c.toUpperCase())}` : "Backlog");

/**
 * Writes the read-only backlog page (see backlogPage) and hands it to the user's publish script, if they
 * have one (see publish_backlog_page in lib.rs). Unless `force`, a backlog that hasn't changed since the
 * last publish isn't published again.
 */
export function publishBacklogPage(force = false): Promise<PagePublished | null> {
  return track(
    "backlog-page",
    async (status) => {
      status("Publishing the backlog page");
      const [items, scoring, form, nameRaw, stateRaw] = await Promise.all([
        db.getBacklog(),
        db.getBacklogScoring(),
        db.getSetting(SUGGEST_FORM_SETTING),
        db.getSetting(PAGE_NAME_SETTING),
        db.getSetting(PAGE_STATE_SETTING),
      ]);
      const name = nameRaw && pageNameOk(nameRaw) ? nameRaw : null;
      const state = parsePageState(stateRaw);
      const page = backlogPage(Object.values(items), scoring, { formLink: form, title: pageTitle(name), at: new Date() });
      if (!force && page.hash === state.hash) return null;
      const at = new Date().toISOString();
      try {
        const done = await invoke<PagePublished>("publish_backlog_page", { html: page.html, page: name });
        await db.setSetting(PAGE_STATE_SETTING, JSON.stringify({ hash: done.published ? page.hash : state.hash, at, error: null }));
        return done;
      } catch (e) {
        const error = String(e);
        await db.setSetting(PAGE_STATE_SETTING, JSON.stringify({ ...state, at, error }));
        if (error !== state.error) await db.logFinish(await db.logStart("backlog-page", null), { error });
        throw new Error(error);
      } finally {
        bump();
      }
    },
    false,
  );
}

/** How often the page is checked for changes to publish. */
const PAGE_EVERY_MS = 30 * 60_000;
let pageLastTry = 0;

/** Publishes the backlog page when it's changed, at most every half hour, while Backlog is on and a page is named. */
export async function maybePublishBacklogPage(now = new Date()): Promise<void> {
  if (!backlogOn() || now.getTime() - pageLastTry < PAGE_EVERY_MS) return;
  const name = await db.getSetting(PAGE_NAME_SETTING);
  if (!name || !pageNameOk(name)) return;
  pageLastTry = now.getTime();
  await publishBacklogPage();
}

let selfDmBusy = false;
let selfDmLastRun = 0;

/**
 * Checks the user's own Slack DM for messages tagged #mochi and does what each asks: anything the
 * global chat can do (add a task, watch a topic, create or change a project, ...), applied at once
 * through applyAction, since tagging the message is the instruction. Changes that reach outside
 * Mochi or shape every later run (see needsOk) wait for the user's OK in the Mochi chat instead. Then each
 * message gets a reaction and a reply in its thread with what was done, or a question when Mochi
 * couldn't tell. The read only reads, and the reply text is the app's own account of what happened,
 * posted as written. Runs outside the job queue and the status line, since it runs every few
 * minutes: it never holds up a refresh, and the refresh log gets an entry only when it acts on
 * something or starts failing.
 */
export async function pollSelfDm(now = new Date()): Promise<void> {
  if (selfDmBusy) return;
  const every = selfDmEvery(await db.getSetting("self_dm_every"));
  if (every === "off" || now.getTime() - selfDmLastRun < Number(every) * 1000 - 2000) return;
  const uid = await db.getSetting("slack_user_id");
  if (!uid) return;
  selfDmBusy = true;
  selfDmLastRun = now.getTime();
  const state = parseSelfDmState(await db.getSetting("self_dm_state"));
  const oldest = selfDmOldest(state, now);
  try {
    let read: Awaited<ReturnType<typeof runClaude<SelfDmPoll>>>;
    try {
      read = await runClaude({
        prompt: selfDmPrompt(uid, oldest),
        schema: SelfDmPoll,
        tools: TOOLS.selfDmRead,
        // A mechanical read, every few minutes: the cheapest model. Room to look for the Slack
        // connector again while it's still connecting.
        model: "haiku",
        maxTurns: 10,
        // Told it couldn't read the DM (a refused or missing Slack tool), Claude sometimes says so in
        // words rather than in the JSON: nothing was read, so it's a missed read, in its own words.
        noJson: (reply) => ({ unreachable: unreadReason(reply), latest_ts: null, messages: [] }),
      });
      if (read.data.unreachable) throw new Error(`Slack wasn't reachable: ${read.data.unreachable}`);
    } catch (e) {
      // Nothing was read: the next check reads from the same place. It's logged only once the reads
      // keep failing (see afterMissedRead).
      const missed = afterMissedRead(state, (e as Error).message);
      if (missed.log) await db.logFinish(await db.logStart("selfdm", null), { error: missed.log });
      await db.setSetting("self_dm_state", JSON.stringify(missed.state));
      return;
    }
    const { messages, state: next } = takeFromPoll(state, read.data, oldest, now, read.costUsd);
    if (messages.length === 0) {
      await db.setSetting("self_dm_state", JSON.stringify(next));
      return;
    }
    // What each message asks for, against what the planner shows now (the global chat's context, with ids).
    let asked: Awaited<ReturnType<typeof runClaude<SelfDmActions>>>;
    try {
      asked = await runClaude({
        prompt: selfDmActionsPrompt(messages, await globalContext(undefined)),
        schema: SelfDmActions,
        tools: TOOLS.slackRead,
        model: "sonnet",
        maxTurns: 20,
      });
    } catch (e) {
      // Tried again next check, from the same place; after a few failures in a row the messages are
      // skipped, so a message Mochi can't work out isn't retried forever. (A failed read doesn't count.)
      const error = (e as Error).message;
      const tries = state.tries + 1;
      if (tries < SELF_DM_TRIES) {
        if (error !== state.lastError) await db.logFinish(await db.logStart("selfdm", null), { error });
        await db.setSetting("self_dm_state", JSON.stringify({ ...state, lastError: error, tries }));
        return;
      }
      await db.logFinish(await db.logStart("selfdm", `Skipped ${messages.length} from your DM after ${tries} tries`), { error });
      await db.setSetting("self_dm_state", JSON.stringify({ ...next, lastError: error }));
      return;
    }
    // globalActions imports from this module, so it's loaded when first needed rather than at the top.
    const { actionNames, applyAction, describeAction } = await import("../globalActions");
    const names = actionNames(await db.listProjects());
    const outcomes: SelfDmOutcome[] = [];
    let addedTask = false;
    for (const m of messages) {
      const result = asked.data.results.find((r) => r.ts === m.ts);
      const changes: SelfDmOutcome["changes"] = [];
      for (const raw of result?.actions ?? []) {
        const parsed = GlobalAction.safeParse(raw);
        if (!parsed.success) {
          changes.push({ ok: false, line: "Couldn't read one of the changes, so it wasn't made." });
          continue;
        }
        const a = parsed.data;
        const what = describeAction(a, names.project, names.channel, names.item);
        if (needsOk(a)) {
          // Waits as a card in the Mochi chat (see held.ts): the message may carry someone else's words.
          await db.updateHeld((list) => withHeld(list, [{ kind: "action", action: a, said: m.text, from: "Your #mochi message" }], new Date()));
          changes.push({ ok: true, line: `Waiting for your OK in Mochi's chat: ${lowerFirst(what)}` });
          continue;
        }
        try {
          changes.push({ ok: true, line: await applyAction(a, m.text, what) });
          if (a.type === "add_task") addedTask = true;
        } catch (e) {
          changes.push({ ok: false, line: `Couldn't ${lowerFirst(what)}: ${(e as Error).message}` });
        }
      }
      outcomes.push({ ts: m.ts, changes, question: result?.question?.trim() || null });
    }
    // Acted on: from here they're never read again, even if the reply below fails.
    await db.setSetting("self_dm_state", JSON.stringify({ ...next, usd: next.usd + asked.costUsd }));
    bump();
    if (addedTask) assessPendingTasks().catch(() => {});
    const done = outcomes.flatMap((o) => o.changes.filter((c) => c.ok).map((c) => c.line));
    const log = await db.logStart("selfdm", `${messages.length} from your DM${done.length ? `: ${done.join(" ").slice(0, 200)}` : ""}`);
    let replyCost = 0;
    try {
      const replies = selfDmReplies(outcomes);
      const replied = await runClaude({ prompt: selfDmReplyPrompt(uid, replies), schema: SelfDmReplied, tools: TOOLS.selfDmReply, model: "haiku", maxTurns: replies.length * 2 + 2 });
      replyCost = replied.costUsd;
    } catch {
      // The changes are made; the messages just aren't answered in Slack.
    }
    await db.logFinish(log, { costUsd: read.costUsd + asked.costUsd + replyCost });
  } catch (e) {
    // Nothing was acted on: the state stays where it was, so the next check reads the same messages again.
    const message = (e as Error).message;
    if (message !== state.lastError) {
      const log = await db.logStart("selfdm", null);
      await db.logFinish(log, { error: message });
    }
    await db.setSetting("self_dm_state", JSON.stringify({ ...state, lastError: message }));
  } finally {
    selfDmBusy = false;
  }
}

const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

/**
 * Once: shortens the titles of the user's own tasks that run long, written before titles had a
 * length rule. The original text stays as the task's brief (see retitleManualTask), and becomes its
 * description when it has none, so nothing the user wrote is lost. Only a title still as it was is
 * changed.
 */
export async function shortenLongTitles(): Promise<void> {
  if (await db.getSetting("titles_shortened")) return;
  const states = await db.getTaskStates();
  const long = longTitled((await db.listManualTasks()).filter((t) => !states.get(t.id)?.done && !states.get(t.id)?.dismissed));
  if (long.length) {
    await logged("titles", `${long.length} tasks`, async () => {
      const { data, costUsd } = await runClaude({
        prompt: shortenTitlesPrompt(long.map((t) => ({ id: t.id, title: t.title }))),
        schema: ShortTitles,
        tools: [],
        model: "sonnet",
        maxTurns: 2,
      });
      for (const { id, title } of data.titles) {
        const t = long.find((x) => x.id === id);
        const short = title.trim();
        if (!t || !short || short.length >= t.title.trim().length) continue;
        await db.retitleManualTask(id, short, t.title);
        await db.describeManualTaskIfEmpty(id, t.title);
      }
      return { value: undefined, costUsd };
    });
  }
  await db.setSetting("titles_shortened", new Date().toISOString());
}

/**
 * Given on every turn of a watched topic's chat, in place of a task's step list: the session-wide
 * instructions are about tasks and their plans, and this chat's "plan" is the topic's conditional
 * actions, in their own form.
 */
const WATCH_CHAT_CONTEXT = [
  "This chat is about a topic I'm watching in my planner, not a task: there are no steps to carry out or report on, so write no `[orb] step` lines.",
  "Its plan is the topic's conditional actions. When we agree to add, change or remove one, write the whole list as an `[orb] plan` block, one numbered line per action in exactly this form, and nothing else in the block:",
  "`If <what happens> | hasn't happened by YYYY-MM-DD | then <what to do>` or `If <what happens> | has happened | then <what to do>`.",
  "No [Me] markers and no task-style steps. My planner takes that list as the topic's actions and hides the block, so say in a sentence what changed.",
].join(" ");

/**
 * Given on every turn of a task's chat: the project it's filed under, the projects it could move
 * to, and how it changes its task as it works (made when its turn ends, see applyChatChanges), plus
 * what came of its recent changes.
 */
async function taskChangesNote(taskId: string, own: db.Project | null, link: SessionLink | undefined): Promise<string> {
  const tracked = (await db.listProjects()).filter((p) => p.state === "tracked");
  const applied = Object.values(link?.applied ?? {});
  // Only tasks I added myself can be renamed; the others take their titles from each refresh.
  const mine = taskId.startsWith("manual:");
  return [
    own ? `My planner files this task under the project "${projectName(own)}" [id ${own.channel_id}].` : "My planner doesn't file this task under any project.",
    "You keep this task current yourself as you work, with the blocks below. My planner takes them when your turn ends, with nothing for me to click, and tells you how a change went on your next turn. So don't ask me first or say you can't: do it, and say in a sentence what you changed.",
    `- Its ${mine ? "title and " : ""}description say what the task is: what's asked, for whom, and what done looks like, in a few plain sentences. Rewrite the whole description when that changes, or when I ask, and never add a findings section, a log or a list of links to it:\n[orb] action\n{"type": "update_task", ${mine ? '"new_title": "..." or null, ' : ""}"description": "..." or null}\n[orb] end\nnull leaves it as it is.${mine ? ` A new title: ${TITLE_RULE}` : " Its title comes from where the task was found, so only its description can change."}`,
    '- The tickets, PRs, threads and docs it involves go on its links, which I see on the task, as you find them: one a line, "Title | url", the title a few words naming the thing ("ABC-123 checkout redesign epic"). They add to its links; one already there isn\'t added again.\n[orb] links\nTitle | https://...\n[orb] end',
    "- What you find as you work (findings, where things stand, what you've ruled out) goes in your notes on the task. I don't see them; they're given back to you every turn, even in a new conversation. Write them whole each time, short and current:\n[orb] notes\n...\n[orb] end",
    "If its description ever has findings or a list of links in it, move them out: the links to its links, the findings to your notes, and the description rewritten without them.",
    `- If I say it belongs to a different project:\n[orb] action\n{"type": "set_task_project", "project_id": "<id from the list below>"}\n[orb] end\nUse an id from this list, and ask me if more than one could fit:\n${tracked.map((p) => `- ${projectName(p)} [id ${p.channel_id}]`).join("\n")}`,
    backlogOn()
      ? '- If I ask to send it to the opportunity backlog (an idea to weigh up later, not work to do now):\n[orb] action\n{"type": "send_task_to_backlog", "summary": "<what it is, in a sentence or two>", "problem": "<the user problem it solves>" or null}\n[orb] end\nMy planner adds it to the backlog as an opportunity named like the task, then takes the task off my list. Only when I ask.'
      : "",
    link?.links?.length ? `Its links from you so far: ${link.links.map((l) => `${l.title ?? "(no title)"} | ${l.url}`).join("; ")}` : "",
    link?.notes ? `Your notes on this task:\n${link.notes}` : "",
    applied.length ? `Changes you made to this task, the latest last: ${applied.slice(-6).map((a) => `${a.summary}. ${a.result}`).join(" ")}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

/**
 * Given on every turn of a task's chat, so the steps on its card follow the conversation: a session
 * left to judge it on its own often carries on with work the steps don't list.
 */
const PLAN_REMINDER =
  "If what I just said changes the work (it asks for something the steps don't cover, drops or changes a step, or moves one between us), restate the whole plan as an [orb] plan block before you carry on, finished steps included, and number your reports against it.";

/** Tasks per Claude call when assessing the user's own tasks. */
const ASSESS_BATCH = 12;

/**
 * Has Claude assess the user's own open tasks that don't have an assessment
 * yet, drafting a description where they left none. Works in batches and
 * rechecks between them, so tasks added mid-run are picked up.
 */
export function assessPendingTasks(): Promise<void> {
  // Tasks seen for the first time this run: once assessed, checked against the rest for the same work.
  const fresh = new Set<string>();
  return track("assess", async (status) => {
    // Each task gets one try per run, so a result that still lacks steps can't loop forever.
    const tried = new Set<string>();
    for (;;) {
      const [tasks, assessed, states] = await Promise.all([db.listManualTasks(), db.getAssessments(), db.getTaskStates()]);
      // Unassessed tasks, and ones Claude said it can help with but assessed before it listed its steps.
      const missingSteps = (id: string) => {
        const a = assessed.get(id);
        return !!a && a.automation !== "human" && !a.claude_steps?.length;
      };
      const pending = tasks.filter(
        (t) =>
          !tried.has(t.id) && (!assessed.has(t.id) || missingSteps(t.id)) && !states.get(t.id)?.done && !states.get(t.id)?.dismissed,
      );
      if (pending.length === 0) return;
      const batch = pending.slice(0, ASSESS_BATCH);
      for (const t of batch) {
        tried.add(t.id);
        if (!assessed.has(t.id)) fresh.add(t.id);
      }
      await logged("assess", `${batch.length} tasks`, async () => {
        const { data, costUsd } = await runClaude({
        onStatus: status,
          prompt: assessPrompt({
            userId: await db.getSetting("slack_user_id"),
            tasks: batch.map((t) => ({ id: t.id, title: t.title, description: t.description })),
          }),
          schema: ManualAssessmentBatch,
          tools: [...TOOLS.slackRead, ...TOOLS.gmailRead, ...TOOLS.jiraRead],
          model: await model(),
          maxTurns: 60,
        });
        const ids = new Set(batch.map((t) => t.id));
        const results = data.assessments.filter((a) => ids.has(a.id));
        if (results.length === 0) throw new Error("Claude returned no assessments for this batch");
        await db.saveAssessments(results);
        // A task added as a detailed note gets the short title written for it; the note becomes its brief.
        for (const r of results) {
          const t = batch.find((b) => b.id === r.id);
          const title = r.title?.trim();
          if (t && title && title !== t.title.trim()) await db.retitleManualTask(t.id, title, t.title);
        }
        return { value: undefined, costUsd };
      });
    }
    // After the assess job, not inside it, so the merge pass takes its own slot in the queue.
  }).then(() => (fresh.size ? dedupeTasks([...fresh]).catch(() => {}) : undefined));
}

/**
 * Folds open tasks that are the same work (SAME_WORK_RULE) into one card each: all of them after a
 * full refresh (refreshes run side by side, so two can each add the same work), or only those
 * matching `focus`, tasks just added. Each merge is recorded under the kept task so its card can
 * show it and Separate can undo it; a pair the user separated is never merged again.
 */
export function dedupeTasks(focus?: string[]): Promise<void> {
  return track(focus ? `dedupe:${focus.join(",")}` : "dedupe", (status) =>
    logged("dedupe", focus ? `${focus.length} new` : "all open", async () => {
      const index = await loadTaskIndex();
      const open = new Set(index.map((e) => e.id));
      const [aliases, manual, links, notDuplicates] = await Promise.all([db.getTaskAliases(), db.listManualTasks(), db.getSessionLinks(), db.getNotDuplicates()]);
      const focusOpen = focus?.map((id) => aliases.get(id) ?? id).filter((id) => open.has(id));
      if (index.length < 2 || (focus && !focusOpen?.length)) return { value: undefined };
      const { data, costUsd } = await runClaude({
        onStatus: status,
        prompt: sameWorkPrompt(index, focusOpen),
        schema: SameWork,
        tools: [],
        // Judging meaning across many short entries: worth more than the cheapest model, no tools needed.
        model: "sonnet",
        maxTurns: 2,
      });
      const merges = acceptedMerges(data.groups, {
        open,
        mine: new Set(manual.map((t) => t.id)),
        notDuplicates,
        sessions: new Set(Object.entries(links).filter(([, l]) => !!l.sessionId).map(([id]) => id)),
        aliases,
        focus: focusOpen ? new Set(focusOpen) : undefined,
      });
      const titleOf = new Map(index.map((e) => [e.id, e.title]));
      for (const m of merges) await db.mergeTasks(m.keep, m.drop, titleOf.get(m.drop) ?? m.drop);
      if (merges.length) bump();
      return { value: undefined, costUsd };
    }),
  );
}

/** The first session scan looks back this far; later ones, from where the one before left off (see nextScanSince). */
const SCAN_FIRST_DAYS = 7;
const SCAN_MARGIN_MS = 10 * 60_000;
/** Most sessions one scan looks at (the newest; the rest wait for the next), and most tasks it adds, so a busy week doesn't flood the list. */
const SCAN_SESSIONS = 20;
const SCAN_NEW_TASKS = 5;

/**
 * Looks through your Claude Code sessions with activity since the last scan (see sessionScan.ts):
 * each one that's an open task's work is connected to it, and each that's unfinished work no task
 * covers becomes a task of yours, connected to it. Resolves with the tasks it added, for assessing.
 */
export function scanClaudeSessions(): Promise<string[]> {
  return track("sessions", (status) =>
    logged("sessions", "Claude Code sessions", async () => {
      const now = Date.now();
      const since = Number((await db.getSetting("session_scan_since")) ?? 0) || now - SCAN_FIRST_DAYS * 86_400_000;
      const [decisions, linksBefore] = await Promise.all([db.getSessionScan(), db.getSessionLinks()]);
      // One more than a scan takes, to know whether more are waiting.
      const listed = await listSessions(since, SCAN_SESSIONS + 1, scanSkips(decisions, linksBefore));
      const waiting = scanCandidates(listed, decisions);
      const sessions = waiting.slice(0, SCAN_SESSIONS);
      const decided = new Set<string>();
      const done = () => db.setSetting("session_scan_since", String(nextScanSince({ now, since, more: listed.length > SCAN_SESSIONS, waiting, decided, marginMs: SCAN_MARGIN_MS })));
      if (!sessions.length) {
        await done();
        return { value: [] };
      }
      const [index, projects, lessons] = await Promise.all([loadTaskIndex(), db.listProjects(), lessonsFor(["tasks"])]);
      const tracked = projects.filter((p) => !p.hidden);
      status(`Looking through ${sessions.length} Claude Code session${sessions.length === 1 ? "" : "s"}`);
      const { data, costUsd } = await runClaude({
        onStatus: status,
        prompt: sessionScanPrompt({
          sessions: sessions.map((s) => scanEntry(s, sinceWhen(new Date(s.modifiedMs).toISOString()))),
          index,
          projects: tracked.map((p) => ({ id: p.channel_id, name: projectName(p), folders: p.local_repos })),
          lessons,
        }),
        schema: SessionScan,
        tools: [],
        // Judging what a conversation was for against many short entries: as for merging, no tools.
        model: "sonnet",
        maxTurns: 2,
      });
      // Read now, not before Claude answered: a task you opened a chat on meanwhile follows its own session.
      const links = await db.getSessionLinks();
      const matches = acceptedSessionMatches(data.sessions, {
        sessions,
        open: new Set(index.map((e) => e.id)),
        // Any task with a link already follows, or is about to follow, a session of its own.
        linked: new Set(Object.keys(links)),
        projects: new Set(tracked.map((p) => p.channel_id)),
        maxNew: SCAN_NEW_TASKS,
      });
      const created: string[] = [];
      for (const m of matches) {
        if (m.action === "connect") {
          await connectSession(m.taskId, m.session, { session: m.session.title, created: false });
          await db.saveSessionScanDecision(m.session.sessionId, { decision: "connected", taskId: m.taskId, at: now });
        } else if (m.action === "new") {
          const id = await db.addManualTask(m.title, m.projectId, m.description);
          await connectSession(id, m.session, { session: m.session.title, created: true });
          await db.saveSessionScanDecision(m.session.sessionId, { decision: "created", taskId: id, at: now });
          created.push(id);
        } else {
          await db.saveSessionScanDecision(m.session.sessionId, { decision: "skipped", at: m.session.modifiedMs });
        }
        decided.add(m.session.sessionId);
      }
      await done();
      if (matches.some((m) => m.action !== "skip")) bump();
      return { value: created, costUsd };
    }),
  );
}

/** Has Claude critically re-examine a task: captured right, still needed, not a duplicate. */
export function checkTask(taskId: string, task: CheckTaskInput["task"], otherTasks: CheckTaskInput["otherTasks"]): Promise<void> {
  return track(`taskcheck:${taskId}`, (status) =>
    logged("taskcheck", taskId, async () => {
      const { data, costUsd } = await runClaude({
        onStatus: status,
        prompt: checkTaskPrompt({ task, otherTasks, userId: await db.getSetting("slack_user_id") }),
        schema: TaskCheck,
        tools: [...TOOLS.slackRead, ...TOOLS.gmailRead, ...TOOLS.jiraRead, ...TOOLS.driveRead],
        model: await model(),
      });
      await db.saveTaskCheck(taskId, data);
      return { value: undefined, costUsd };
    }),
  );
}

/** Has Claude dig into whether a blocker is real and whether it was already solved somewhere else. */
export function checkBlocker(
  projectName: string,
  /** The project's main Slack channel; null for a project with no channel. */
  channelId: string | null,
  blocker: Blocker,
  reminder?: { at: string; link: string | null } | null,
  kind: "blocker" | "active" = "blocker",
): Promise<void> {
  return track(`check:${blocker.id}`, (status) =>
    logged("check", blocker.id, async () => {
      const { data, costUsd } = await runClaude({
        onStatus: status,
        prompt: checkBlockerPrompt({ projectName, channelId, blocker, reminder, kind, userId: await db.getSetting("slack_user_id") }),
        schema: BlockerCheck,
        tools: [...TOOLS.slackRead, ...TOOLS.gmailRead, ...TOOLS.jiraRead, ...TOOLS.driveRead],
        model: await model(),
      });
      await db.saveBlockerCheck(blocker.id, data);
      return { value: undefined, costUsd };
    }),
  );
}

/**
 * What a working session can use: it reads everything Orb can read and writes nothing. Slack
 * messages it drafts come back to Orb, which posts them once the user approves (sendHandoff).
 */
/** Working sessions run on Opus 5.5 at medium effort: careful enough for multi-step work, without the cost of max effort on every turn. */
const SESSION_MODEL = { model: "claude-opus-5-5", effort: "medium" } as const;

/** A message stating a lasting preference ("stop using…", "don't…", "always…", "from now on…"). */
const PREFERENCE_ASK = /\b(stop|don'?t|do not|never|always|from now on|going forward|in future|next time)\b/i;
const PREFERENCE_REMINDER =
  ORB_NOTE +
  " if this is a lasting preference, hand it to me on its own line as `[orb] remember <scope>: <the preference, as an instruction>` (scope: plans, writing, tasks, priority, projects or global). I save it and apply it to every later plan, refresh and session. You can't save memories or files yourself, so don't try or say you couldn't.)";

/** A message asking to schedule something or about the calendar. */
const EVENT_ASK = /\b(schedul\w*|invite|meeting|calendar|book (a|some) time|set up a (call|meeting|sync))\b/i;
const EVENT_REMINDER =
  ORB_NOTE + " you can read my calendar, find a time that's free for every attendee with suggest_time (look up their emails in Slack first, and never pick a time from my calendar alone), and have me create events: write the invite as a block, a line `[orb] event: <title>` (or `[orb] event step N: <title>`), then `when:`, `who:` and optionally `meet: yes` lines, a blank line, the description, and `[orb] end`. I show it to the user to review, create it and send the invites. Don't call create_event yourself, and don't say you lack calendar access.)";
/** A message that asks for a Jira ticket. */
const TICKET_ASK = /\b(jira|tickets?)\b/i;
/** Said with such a message, every time: a session that once decided it can't file tickets keeps saying so otherwise. */
const TICKET_REMINDER =
  ORB_NOTE + " you can file Jira tickets here, through me. Write the ticket as a block, a line `[orb] ticket: <summary>` (or `[orb] ticket step N: <summary>` for a plan step), then `project:`, `type:` and, when they apply, `epic:`, `component:`, `priority:`, `labels:` and `links:` lines, a blank line, the description, and `[orb] end`. I show it to the user to review and file it in Jira as them, then send you its link. Don't call any Jira tool that creates or changes issues, and don't say you can't file tickets or that it's the user's step; if you said so earlier, that was wrong.)";

/**
 * Said with a message about making or changing a doc, every time: a session that once decided it can't
 * (it has no tool that writes to a doc) keeps saying so from its own history otherwise.
 */
const DOC_REMINDER =
  ORB_NOTE +
  " you can create Google Docs and suggest edits in existing ones here, through me. You have no tool that writes to a doc and don't need one: never search for one, and never say creating or editing docs is turned off or needs a permission; if you said so earlier, that was wrong. To create a doc, write a block: a line `[orb] doc: <title>` (or `[orb] doc step N: <title>` for a plan step), then its content in Markdown, then `[orb] end`. To change a doc that's already there, read it with read_doc, then write a block: a line `[orb] edit: <the doc's title>` (or `[orb] edit step N: <title>`), a line `doc: <its link>`, then each change as `Replace:` and `With:` lines, `Insert after:` and `Text:` lines (words added in the same paragraph), `New paragraph after:` and `Text:` lines, or a `Delete:` line, quoting the doc's text exactly as it is, then `[orb] end`; all the changes to one doc go in one block, and each doc gets its own. I show either to the user to review, then create the doc in their Drive, or add the edits to the doc as suggestions in their name, and tell you. I can't add comments to a doc: when asked for comments, offer to suggest the changes instead.)";

// A chat also searches the web, which background jobs don't. A task's chat also gets Amplitude's
// experiment and flag tools, which can change them too: the user is in the conversation, and
// SESSION_DISPLAY says to change one only when they ask.
const SESSION_TOOLS = [...TOOLS.slackRead, ...TOOLS.gmailRead, ...TOOLS.calendarRead, ...TOOLS.driveRead, ...TOOLS.jiraRead, ...TOOLS.zoomRead, ...TOOLS.amplitudeRead, ...TOOLS.webSearch];
/**
 * A chat's tools on a turn you started (your message, or a button you pressed): the Amplitude
 * experiment and flag tools too, which can change what real users see. A turn Mochi starts itself
 * (after a send, a recheck, code it added) doesn't get them, as no one's there to have asked.
 */
export const sessionTools = (byUser: boolean) => (byUser ? [...SESSION_TOOLS, ...TOOLS.amplitudeExperiments] : SESSION_TOOLS);

/**
 * Runs the next turn of a task's working session in the background: the first turn from the start
 * prompt, later ones with the user's reply. The session works until it's done or needs the user,
 * reporting through its transcript; the user never has to open Claude unless they want to.
 */
/** The chat turns under way, by task, so Stop can end one. */
const turnStops = new Map<string, AbortController>();

/** What a chat shows after you stopped its turn (lastError); Carry on picks it up again. */
export const STOPPED_BY_YOU = "You stopped it.";

/** Stop in a chat: ends the turn under way, and everything it started. */
export function stopTaskSession(taskId: string) {
  turnStops.get(taskId)?.abort();
  clearAsks(taskId);
}

/** What a chat is called in Claude Code, from what its key is about in Mochi's data (see sessionNames.ts). */
async function sessionNameFor(key: string): Promise<string | null> {
  const [index, projects, epics, sprints, children, adhoc, config, watched, backlog] = await Promise.all([
    loadTaskIndex().catch(() => []),
    db.listProjects(),
    db.listProjectEpics(),
    db.getSprintEpics(),
    db.getEpicChildren(),
    db.getAdhoc(),
    db.getDashboardConfig(),
    db.listWatchedTopics(),
    db.getBacklog().catch(() => ({}) as Record<string, BacklogItem>),
  ]);
  const issues = new Map<string, string>();
  for (const e of epics) if (e.title) issues.set(e.epic_key, e.title);
  for (const read of Object.values(children)) for (const i of read.issues) issues.set(i.key, i.title);
  for (const sprint of Object.values(sprints))
    for (const e of sprint.epics) issues.set(e.key, e.title);
  const replies = new Map([...adhoc.replies.map((r) => [r.id, r.summary] as const), ...adhoc.news.map((n) => [`update:${n.id}`, n.headline] as const)]);
  const look: ChatNameLookup = {
    task: (id) => index.find((t) => t.id === id)?.title ?? null,
    project: (id) => {
      const p = projects.find((x) => x.channel_id === id);
      return p ? projectName(p) : null;
    },
    issue: (k) => issues.get(k) ?? null,
    watched: (id) => watched.find((t) => t.id === id)?.topic ?? null,
    chart: (id) => config?.sections.flatMap((sec) => sec.metrics).find((m) => m.id === id)?.label ?? null,
    update: (k) => replies.get(k) ?? null,
    opportunity: (id) => backlog[id]?.title.trim() || null,
  };
  return chatSessionName(key, look);
}

function runTaskSession(taskId: string, prompt: string, byUser: boolean): Promise<void> {
  // Made before the turn waits for a free slot, so Stop works on a turn that hasn't started yet too.
  const stopper = new AbortController();
  turnStops.set(taskId, stopper);
  const done = () => {
    if (turnStops.get(taskId) === stopper) turnStops.delete(taskId);
  };
  return track(`session:${taskId}`, (status) =>
    logged("session", taskId, async () => {
      if (stopper.signal.aborted) {
        await db.updateSessionLink(taskId, { lastError: STOPPED_BY_YOU });
        throw new Error("Stopped");
      }
      const link = (await db.getSessionLinks())[taskId];
      await db.updateSessionLink(taskId, { lastError: null });
      // An opportunity's fill-in chat (see backlogChat.ts), and how many blocks it had written before this turn.
      const backlogFor = backlogOfChat(taskId);
      let backlogBlocksBefore = 0;
      try {
        const global = taskId.startsWith("global:");
        // A project's chat: the Mochi chat, centered on that project (see projectChat.ts).
        const chatProjectId = projectOfChat(taskId);
        const watched = taskId.startsWith(WATCH_CHAT) ? await db.getWatchedTopic(taskId.slice(WATCH_CHAT.length)) : null;
        // A TDD draft's chat works on the draft's file, written from the draft as it stands now.
        const tddFor = taskId.startsWith(TDD_CHAT) ? taskId.slice(TDD_CHAT.length) : null;
        const draftPath = tddFor ? await tddDraftFile(tddFor) : null;
        /** A task's own chat, with a plan to keep current (not the Mochi chat, a watched topic, or a chat about something else). */
        const taskChat = !global && !watched && !backlogFor && !link?.topic;
        // Once the plan has moved on from the opening prompt's (the session restated it, or Orb
        // re-checked it), the session sees the list the card shows, with where each step stands, so
        // its step numbers match it.
        const shown = taskChat && link ? await currentSessionSteps(link).catch(() => null) : null;
        const steps = shown?.plan
          .map((st, i) => {
            const s = shown.steps[i + 1];
            return `${i + 1}. ${st.by === "you" ? "[Me] " : ""}${st.title} (${s ? s.state : "not started"})`;
          })
          .join("\n");
        // Sessions carry out plans and write messages for the user, so they get those lessons too.
        const lessons = await lessonsFor(["plans", "writing"]);
        // The code they can read: the task's project's, or for the Mochi chat every project's that's
        // already on hand (it spans them all, so it doesn't clone).
        // A task filed under no project gets the same as the Mochi chat, so a question only the code
        // answers never finds it missing.
        const own = chatProjectId
          ? ((await db.listProjects()).find((p) => p.channel_id === chatProjectId) ?? null)
          : global
            ? null
            : watched || tddFor
            ? ((await db.listProjects()).find((p) => p.channel_id === (watched ? watched.projectId : tddFor)) ?? null)
            : await projectOfTask(taskId);
        const everyProject = !own;
        const codeProjects = everyProject ? (await db.listProjects()).filter((p) => p.state === "tracked") : [own];
        const projectCode = codeProjects.length ? await codeFor(codeProjects, !everyProject, everyProject ? 12 : 4) : [];
        // Plus code the session asked for along the way ("[orb] code …"), while it's still on disk.
        const onDisk = link?.code?.length ? await invoke<string[]>("existing_dirs", { paths: link.code.map((c) => c.dir) }).catch(() => []) : [];
        const code = [...projectCode, ...(link?.code ?? []).filter((c) => onDisk.includes(c.dir) && !projectCode.some((p) => p.dir === c.dir))];
        // What the planner tells the chat with this turn, in parts. The first turn has them all in its
        // system prompt. Claude Code keeps that system prompt when a chat is resumed and ignores a new
        // one, so a resumed turn gets the parts that changed since in its message, as a note the chat
        // doesn't show (see turnNote).
        const parts: TurnPart[] = [
          { key: "notes", text: notesPrompt() },
          // A Mochi chat begun with an older list of the changes it can propose is given the current one.
          { key: "docs", text: global && hasOldActionDocs(link) ? updatedActionDocs() : "" },
          {
            key: "planner",
            text: global
              ? [await globalContext(link), chatProjectId && own ? projectRecordText(own, ((await db.getProjectTracking())[own.channel_id]?.items ?? []).filter((i) => i.kind !== "epic")) : "", await sprintChatContext(taskId), await dashboardChatContext(taskId)]
                  .filter(Boolean)
                  .join("\n\n")
              : watched
                ? WATCH_CHAT_CONTEXT
                : backlogFor
                  ? await backlogContextFor(backlogFor)
                  : draftPath
                  ? tddChatNote(draftPath)
                  : [
                    taskChat ? await taskChangesNote(taskId, own, link) : "",
                    steps
                      ? shown?.rechecked
                        ? `I re-checked your steps against our conversation, so my planner's list, and its step numbers, may differ from the ones you've been using. From now on, number every [orb] report against this list, not your earlier one:\n${steps}`
                        : `My planner now shows these steps; number your [orb] reports against this list:\n${steps}`
                      : "",
                    taskChat ? PLAN_REMINDER : "",
                  ]
                    .filter(Boolean)
                    .join("\n\n"),
          },
          { key: "lessons", text: lessons.length ? `What my corrections have taught you about how I like plans and messages:\n${lessons.map((l) => `- ${l}`).join("\n")}` : "" },
          { key: "code", text: codeNote(code, everyProject ? [] : codeProjects) },
        ];
        const resumed = !!link?.sessionId;
        // runSessionTurn puts the standing notes in the system prompt itself.
        const context = resumed
          ? undefined
          : parts
              .filter((p) => p.key !== "notes")
              .map((p) => p.text)
              .filter(Boolean)
              .join("\n\n") || undefined;
        const told = resumed ? turnNote(changedParts(parts, link?.sent)) : "";
        // The reply as it's written, for the chat to show live: at most every 80ms, and always the
        // latest text in the end (Claude Code sends a reply in quick bursts, so a dropped update can be
        // most of it).
        const liveKey = `live:${taskId}`;
        let latest = "";
        let flush = 0;
        let last = 0;
        const publish = () => {
          flush = 0;
          last = Date.now();
          setStatus(liveKey, latest);
        };
        const onText = (text: string) => {
          latest = text;
          const wait = 80 - (Date.now() - last);
          if (wait <= 0) publish();
          else if (!flush) flush = window.setTimeout(publish, wait);
        };
        // Asked for a doc: say plainly how, every time. A session that once decided it can't make
        // docs (it can't call Drive itself) keeps saying so from its own history otherwise.
        // What the chat had already written, so only this turn's changes to its task are made after it.
        const blocksBefore = taskChat || backlogFor ? (await chatBlocks(taskId).catch(() => [])).length : 0;
        backlogBlocksBefore = blocksBefore;
        // Not in a TDD draft's chat, where "doc" and "ticket" mean the draft and the tickets it cites,
        // and the doc is created from the planner.
        const reminders = draftPath
          ? []
          : [asksAboutDocs(prompt) ? DOC_REMINDER : "", EVENT_ASK.test(prompt) ? EVENT_REMINDER : "", TICKET_ASK.test(prompt) ? TICKET_REMINDER : ""];
        const asked = [prompt, told, ...reminders, PREFERENCE_ASK.test(prompt) ? PREFERENCE_REMINDER : ""].filter(Boolean).join("\n\n");
        // Auto mode's check decides the tools the chat wasn't given, unless the user would rather be
        // asked about each (the chat_auto_mode setting, "off"). Whatever it can't decide, and every
        // one where auto mode isn't available, is asked in the chat (see chatAsks).
        const permissionMode = (await db.getSetting("chat_auto_mode")) === "off" ? ASK_PERMISSION_MODE : CHAT_PERMISSION_MODE;
        const turn = await runSessionTurn({
          signal: stopper.signal,
          prompt: asked,
          // Named every turn, so it reads as what it's about where Claude Desktop lists it, and a
          // renamed task renames its chat. One whose task is gone keeps the name it had.
          name: (await sessionNameFor(taskId).catch(() => null)) ?? undefined,
          // A TDD chat also reads meetings, which the draft drew on.
          // The Dashboard's chats read its sources as its runs do: Sentry, and BigQuery through U-Know.
          tools: draftPath
            ? [...sessionTools(byUser), ...TOOLS.granolaRead]
            : dashboardChatSubject(taskId)
              ? [...sessionTools(byUser), ...TOOLS.sentryRead, ...TOOLS.uknowRead]
              : sessionTools(byUser),
          ...SESSION_MODEL,
          resume: link?.sessionId,
          cwd: link?.cwd,
          onStatus: status,
          context,
          onText,
          dirs: code.map((c) => c.dir),
          permissionMode,
          // Only the draft's file: an "Always" answer lasts for its turn, never saved for later ones.
          allowRules: draftPath ? draftFileRules(draftPath) : undefined,
          onAsk: (ask) => askInChat(taskId, ask),
          onAskGone: (id) => dropAsk(taskId, id),
          // Auto mode asked for and not given: Claude Code asks about everything instead, and the chat says why.
          onMode: (mode) => setNoAutoMode(taskId, permissionMode === CHAT_PERMISSION_MODE && mode !== CHAT_PERMISSION_MODE),
        }).finally(() => {
          // The whole reply goes out before it's cleared, so the chat holds all of it until the
          // transcript's copy arrives.
          window.clearTimeout(flush);
          if (latest) setStatus(liveKey, latest);
          window.setTimeout(() => setStatus(liveKey, null), 60);
          clearAsks(taskId);
          setNoAutoMode(taskId, false);
        });
        if (turn.sessionId) await db.updateSessionLink(taskId, { sessionId: turn.sessionId });
        // What the turn changed in the draft is kept, even when it ended badly.
        if (tddFor) await keepTddDraftEdits(tddFor).catch(() => {});
        if (turn.error) throw new Error(turn.error);
        // Told: the next turn is told only what changes after this.
        await db.updateSessionLink(taskId, { sent: sentHashes(parts) });
        // The changes it made to its task this turn (its description, title, project, links, notes).
        if (taskChat) await applyChatChanges(taskId, blocksBefore).catch(() => {});
        // What it filled in on its opportunity; anything it wrote that wasn't, it's told, so it says so.
        const left = backlogFor ? await applyBacklogFills(taskId, backlogFor, blocksBefore).catch(() => []) : [];
        // Not after a turn that was itself such a note, so the two never go back and forth.
        if (left.length && !prompt.startsWith(ORB_NOTE)) void continueTaskSession(taskId, leftNote(left)).catch(() => {});
        // Code it asked to read: added for its next turns, and it's told so it carries on. That turn
        // waits for this one to finish (see continueTaskSession), so it isn't awaited here.
        const note = await addRequestedCode(taskId).catch(() => null);
        if (note) void continueTaskSession(taskId, note).catch(() => {});
        return { value: undefined, costUsd: turn.costUsd };
      } catch (e) {
        const stopped = (e as Error).message === "Stopped";
        // A TDD chat stopped partway keeps the edits it made before it stopped.
        if (taskId.startsWith(TDD_CHAT)) await keepTddDraftEdits(taskId.slice(TDD_CHAT.length)).catch(() => {});
        // A fill-in chat closed partway keeps what it had filled in by then.
        if (backlogFor) await applyBacklogFills(taskId, backlogFor, backlogBlocksBefore).catch(() => {});
        await db.updateSessionLink(taskId, { lastError: stopped ? STOPPED_BY_YOU : (e as Error).message });
        throw e;
      }
    }),
  ).finally(done);
}

/**
 * The "[orb] …" blocks a task's chat has written so far, from its transcript. It's found by its
 * marker if the card hasn't found it yet (it looks every few seconds while the card is shown).
 */
async function chatBlocks(taskId: string): Promise<{ header: string; body: string }[]> {
  const link = (await db.getSessionLinks())[taskId];
  if (!link) return [];
  let path = link.path;
  if (!path) {
    const found = await invoke<{ path: string; sessionId: string } | null>("find_session", { marker: sessionMarker(taskId), sinceMs: link.startedAt });
    if (!found) return [];
    path = found.path;
    await db.updateSessionLink(taskId, { path: found.path, sessionId: found.sessionId });
  }
  const { sends } = await invoke<{ sends: { header: string; body: string }[] }>("read_session_progress", { path });
  return sends;
}

/**
 * A task chat's changes to its task in the turn just ended (its blocks after the first `before`): the
 * links it added and its notes, kept on its link, and its changes to the task itself, made (see
 * applyTaskChatChanges). Only that turn's: a change from an earlier one that was never made (a
 * stopped turn's, or one from before chats made their own changes) stays a card to apply.
 */
async function applyChatChanges(taskId: string, before: number): Promise<void> {
  const fresh = (await chatBlocks(taskId)).slice(before);
  if (!fresh.length) return;
  const added = parseTaskLinks(fresh);
  const notes = latestNotes(fresh);
  if (added.length || notes !== null) {
    await db.updateSessionLink(taskId, (link) => ({ ...(added.length ? { links: withChatLinks(link.links ?? [], added) } : {}), ...(notes !== null ? { notes } : {}) }));
  }
  const { applyTaskChatChanges } = await import("../globalActions");
  await applyTaskChatChanges(taskId, parseActions(fresh));
}

/** An opportunity as its fill-in chat is told it each turn: its fields now, their answers, and its insights. */
async function backlogContextFor(id: string): Promise<string> {
  const [items, scoring, lists, insights] = await Promise.all([db.getBacklog(), db.getBacklogScoring(), db.getBacklogLists(), db.getInsights()]);
  const item = items[id];
  return item ? backlogChatContext(item, { scoring, areas: lists.areas }, Object.values(insights)) : "That opportunity isn't in my backlog any more: don't fill anything in.";
}

/**
 * A fill-in chat's fill-ins in the turn just ended (its blocks after the first `before`), made on its
 * opportunity as one change, a field written twice taking the later value. What came of each block is
 * kept on the chat's link, as a task chat's changes are; what wasn't filled in comes back.
 */
async function applyBacklogFills(chatKey: string, id: string, before: number): Promise<Left[]> {
  const fresh = parseActions((await chatBlocks(chatKey)).slice(before)).filter((c) => c.action?.type === "update_backlog_item");
  if (!fresh.length) return [];
  const actions = fresh.map((c) => c.action);
  const { filled, left: unfilled } = await fillOpportunity(id, mergeFills(actions, id));
  const wanted = mergeLinks(actions, id);
  // Fill-ins already made are kept and told, even when the links fail.
  const links = await linkInsights(id, wanted).catch((e: Error) => ({ linked: 0, unknown: [], unlinked: [], error: e.message }));
  const left = [
    ...unfilled,
    ...linksLeft(links.unknown, links.unlinked),
    ...("error" in links ? [{ key: LINKS_KEY, label: "Insights", value: wanted.join(", "), why: `they couldn't be linked (${links.error})` }] : []),
  ];
  const result = fillSummary(filled, left, links.linked);
  const summary = filled.length ? "Filled in the opportunity's fields" : links.linked ? "Linked insights to the opportunity" : "Changed nothing on the opportunity";
  await db.updateSessionLink(chatKey, (link) => ({ applied: { ...(link.applied ?? {}), ...Object.fromEntries(fresh.map((c) => [c.key, { summary, result }])) } }));
  return left;
}

/**
 * The code a session asked for ("[orb] code …"), or tried to read and was refused (its file tools
 * only reach its own folders), that it hasn't been answered about: each found checkout is added to
 * its code folders (see resolveCheckout), and the note to tell it comes back, or null when there's
 * nothing new. A refused read counts as asking for the git checkout it's in, outside the folders
 * macOS guards (see checkout_root): sessions don't reliably ask.
 */
async function addRequestedCode(taskId: string): Promise<string | null> {
  const link = (await db.getSessionLinks())[taskId];
  if (!link?.path) return null;
  const { lines, blocked = [] } = await invoke<{ lines: string[]; blocked?: string[] }>("read_session_progress", { path: link.path });
  const refused = await Promise.all(blocked.map((path) => invoke<string | null>("checkout_root", { path }).catch(() => null)));
  const fresh = [...new Set([...codeRequests(lines), ...refused.filter((r): r is string => !!r)])].filter((ask) => !link.codeAsked?.includes(ask));
  if (!fresh.length) return null;
  const found: CodeSource[] = [];
  const missing: string[] = [];
  for (const ask of fresh) {
    const source = await resolveCheckout(ask);
    if (source) found.push(source);
    else missing.push(ask);
  }
  const code = [...(link.code ?? []), ...found.filter((f) => !link.code?.some((c) => c.dir === f.dir))];
  await db.updateSessionLink(taskId, { code, codeAsked: [...(link.codeAsked ?? []), ...fresh] });
  return [
    ORB_NOTE,
    found.length ? `you can read ${found.map((f) => `${f.label} (${f.dir})`).join(", ")} now with Read, Grep and Glob; reads there that were refused will work if you try them again.` : "",
    missing.length
      ? `I couldn't find ${missing.map((m) => `"${m}"`).join(", ")} as a code checkout on this computer or a GitHub repo I can copy. Ask me for it by its GitHub owner/name if you know it, or tell the user which repo you need so they can add it to a project in Settings.`
      : "",
    "Carry on where you left off.)",
  ]
    .filter(Boolean)
    .join(" ");
}

/** How many of a project's open blockers and active items the global chat's context lists. */
const CONTEXT_ITEMS = 3;
/** The same for a blocked or at-risk project. */
const CONTEXT_ITEMS_URGENT = 8;

/** How many people the global chat's context lists from the people record. */
const CONTEXT_PEOPLE = 40;

/**
 * Who's on the tracked projects, from the people record: each person's part in each project and what
 * they're doing on it, the most central first, for the global chat to answer who's doing what.
 */
function peopleSection(people: db.PersonRecord[], projects: db.Project[]): string {
  const names = new Map(projects.filter((p) => p.state === "tracked").map((p) => [p.channel_id, projectName(p)]));
  const lines = people
    .map((person) => {
      const parts = Object.entries(person.projects).filter(([id]) => names.has(id));
      return { person, parts, weight: Math.max(0, ...parts.map(([, x]) => x.importance)) };
    })
    .filter((x) => x.parts.length)
    .sort((a, b) => b.weight - a.weight || b.parts.length - a.parts.length)
    .slice(0, CONTEXT_PEOPLE)
    .map(({ person, parts }) => `- ${person.name}: ${parts.map(([id, x]) => `${x.role} on ${names.get(id)}${x.working_on ? ` (${x.working_on})` : ""}`).join("; ")}`);
  return lines.length ? `People on my projects, and what they're doing on them:\n${lines.join("\n")}` : "";
}

/** What the planner shows right now, for the global chat's next turn, so it works from current ids. */
async function globalContext(link: SessionLink | undefined): Promise<string> {
  // Only what the areas that are on hold: no projects with Projects off, no briefing with Updates off.
  const withProjects = projectsOn();
  const withUpdates = updatesOn();
  const [allProjects, reading, adhoc, manual, states, profile, notes, aliases, moved, sessions, people] = await Promise.all([
    db.listProjects(),
    db.getReading(),
    db.getAdhoc(),
    db.listManualTasks(),
    db.getTaskStates(),
    db.getSetting("user_profile"),
    db.getNotes(),
    db.getTaskAliases(),
    db.getProjectOverrides(),
    db.getSessionLinks(),
    db.listPeople(),
  ]);
  const projects = withProjects ? allProjects : [];
  const open = (id: string) => !["done"].includes(states.get(id)?.status ?? "todo") && !states.get(id)?.dismissed;
  const projectLines = projects
    .filter((p) => p.state !== "merged")
    .map((p) => {
      const channels =
        readChannels(p)
          .map((c) => `#${c.name} (${c.channel_id}${c.shared ? ", shared from another project" : ""})`)
          .join(", ") || "none (no Slack channel)";
      const epicList = activeEpics(p).map((e) => `${e.epic_key} (${e.title})`).join(", ");
      const shown = projectStatus(p);
      const setByMe = p.status_override && shown === p.status_override.status && p.status_override.at > (p.last_refreshed_at ?? "");
      const status = shown ? ` — ${shown}${setByMe ? " (set by me)" : p.snapshot ? `: ${p.snapshot.status_reason}` : ""}` : "";
      // Open blockers and active work, with ids, so the chat can mark them done or check them.
      const items = p.state === "tracked" && p.snapshot
        ? [...p.snapshot.blockers.map((b) => ({ ...b, kind: "blocker" })), ...(p.snapshot.active ?? []).map((a) => ({ ...a, kind: "active" }))]
            .filter((it) => !states.get(blockerKey(it.id))?.dismissed)
            .map((it) => `${it.kind} [id ${it.id}] ${it.what} (${it.owners.map((o) => (o.is_me ? "me" : o.name)).join(", ") || "no owner"})`)
        : [];
      // A few per project, blockers first, so the context stays short however big the board gets;
      // a project that's blocked or at risk shows more, since it's the likeliest to come up.
      const cap = shown === "blocked" || shown === "at_risk" ? CONTEXT_ITEMS_URGENT : CONTEXT_ITEMS;
      if (items.length > cap) items.splice(cap, items.length, `${items.length - cap} more not listed`);
      const context = projectContext(p)
        .map((c) => `${c.text}${c.by === "you" ? " (mine)" : ""}`)
        .join("; ");
      const repos = [...p.local_repos, ...githubReposOf(p)];
      // Project or workstream, and a project's requirements doc and how far along its requirements are.
      const kind = projectKind(p);
      const counts = requirementCounts(requirementRows(p));
      const doc = p.docs?.doc
        ? ` Requirements doc: ${guideTitle(p)} (${p.docs.doc.link})${counts.total ? `, ${counts.done} of ${counts.total} requirements done` : ""}.`
        : kind === "project"
          ? " No requirements doc linked."
          : "";
      const kindNote = kind ? ` A ${kind}${p.kind_choice ? " (set by me)" : ""}.` : "";
      const priority = projectPriority(p);
      const priorityNote = priority ? ` Priority ${priority.level}${priority.byYou ? " (set by me)" : ""}.` : "";
      const ship = p.snapshot?.path?.ship;
      const shipNote = kind === "project" && ship ? ` Ships: ${ship.what || "?"}${ship.date ? ` on ${ship.date}` : ", no date named"}.` : "";
      return `- ${projectName(p)} [id ${p.channel_id}, ${p.state}] channels: ${channels}. Epics: ${epicList || "none"}${status}.${kindNote}${priorityNote}${shipNote}${doc}${context ? ` Context: ${context}.` : ""} Code: ${repos.length ? repos.join(", ") : "none mapped"}${items.length ? `\n  Open: ${items.join("; ")}` : ""}`;
    });
  const calendar = await db.getCalendarDay(localDate(new Date()));
  // Each task as its card shows it: one merged into another isn't listed on its own (its card is the
  // other's), and one you moved shows under the project you moved it to.
  const nameOf = (id: string | null | undefined) => {
    const p = id ? projects.find((x) => x.channel_id === id) : undefined;
    return p ? projectName(p) : null;
  };
  const filedIn = (id: string, found: string | null) => nameOf(moved[id]) ?? found;
  const tasks = [
    ...projects
      .filter((p) => p.state === "tracked")
      .flatMap((p) => (p.snapshot?.my_tasks ?? []).map((t) => ({ id: t.id, title: t.title, where: filedIn(t.id, projectName(p)) ?? projectName(p), gist: t.description }))),
    ...adhoc.tasks.map((t) => ({ id: t.id, title: t.title, where: filedIn(t.id, null) ?? t.source, gist: t.description })),
    ...manual.map((t) => ({ id: t.id, title: t.title, where: nameOf(t.project_id) ? `added by me, in ${nameOf(t.project_id)}` : "added by me", gist: t.description })),
    ...(calendar?.day.events ?? []).flatMap((ev) => ev.prep.map((p) => ({ id: p.id, title: p.title, where: `prep for ${ev.title}`, gist: null }))),
  ].filter((t) => !aliases.has(t.id) && open(t.id));
  // What a task's own chat agreed its steps are (they can say more about it than its title).
  const chatSteps = (id: string) => {
    const s = sessions[id];
    const steps = s?.recheck?.plan.map((st) => st.title) ?? s?.loggedPlan?.map((st) => st.replace(/^\[Me\]\s*/, ""));
    return steps?.length ? ` Steps agreed in its chat: ${steps.join("; ").replace(/\s+/g, " ").slice(0, 400)}` : "";
  };
  const today = localDate(new Date());
  // Past the cap, the ones least likely to come up go: Today's tasks first, then my own (newest
  // first, so one just added is always there), then the rest.
  const added = new Map(manual.map((t) => [t.id, t.created_at ?? ""]));
  const rank = (t: (typeof tasks)[number]) => (states.get(t.id)?.todayOn === today ? 0 : added.has(t.id) ? 1 : 2);
  const byRelevance = (list: typeof tasks) => [...list].sort((a, b) => rank(a) - rank(b) || (added.get(b.id) ?? "").localeCompare(added.get(a.id) ?? ""));
  const taskLine = (t: (typeof tasks)[number]) => {
    const st = states.get(t.id);
    const gist = t.gist ? ` — ${t.gist.replace(/\s+/g, " ").slice(0, 120)}` : "";
    return `- [id ${t.id}] ${t.title} (${t.where}${st?.todayOn === today ? ", in Today's tasks" : ""}${st?.status && st.status !== "todo" ? `, ${st.status.replace("_", " ")}` : ""})${gist}${chatSteps(t.id)}`;
  };
  return [
    // The current changes and rules, every turn: a chat open since before one was added still knows it.
    `The changes you can propose, as [orb] action blocks (the current list, which replaces any earlier one):\n${globalActionDocs()}\n\n${globalTaskRules()}`,
    "What my planner shows right now:",
    `About me: ${profile?.trim() || "(not set)"}`,
    notes.length ? `Corrections I've already given:\n${notes.map((n) => `- ${n}`).join("\n")}` : "",
    withProjects ? `Projects (tracked ones are on the board; suggested and ignored ones aren't):\n${projectLines.join("\n") || "(none)"}` : "",
    withProjects ? peopleSection(people, projects) : "",
    reading && withUpdates ? `Today's briefing: ${reading.text}` : "",
    `My open tasks (use these ids in task changes):\n${byRelevance(tasks).slice(0, 120).map(taskLine).join("\n") || "(none)"}`,
    link?.applied && Object.keys(link.applied).length
      ? `Changes you proposed that I've applied (the rest I haven't, or turned down):\n${Object.values(link.applied).map((a) => `- ${a.summary}. ${a.result}`).join("\n")}`
      : "",
    link?.dismissedKeys?.length ? `I turned down ${link.dismissedKeys.length} of your proposed changes.` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}

/**
 * Re-checks a task chat's steps against its conversation when they may have drifted (a report went
 * missing, a step was reported that the card doesn't have, or you said something the session didn't
 * restate the plan for), and keeps the result: the card shows it, with the
 * session's later reports on top, and the session is shown the same list on its next turn so its
 * step numbers line up.
 */
export function recheckSessionSteps(
  taskId: string,
  task: string,
  steps: { title: string; by: "claude" | "you" | null; progress?: StepProgress }[],
  progress: SessionProgress,
  /** The list the session's own step numbers follow: the plan it last wrote, else the one it started with. */
  sessionSteps: { title: string; by: "claude" | "you" | null }[] = steps,
): Promise<void> {
  const key = `${progress.reports ?? 0}:${progress.messages?.length ?? 0}`;
  return track(`recheck:${taskId}`, (status) =>
    logged("recheck", taskId, async () => {
      // Recorded first, so a failed re-check isn't retried until the conversation moves on.
      await db.updateSessionLink(taskId, { recheckedKey: key });
      status("Re-checking the steps");
      const { data, costUsd } = await runClaude({
        prompt: recheckStepsPrompt({
          task,
          steps: steps.map((st) => ({ title: st.title, by: st.by, state: st.progress?.state ?? null, note: st.progress?.note })),
          conversation: progress.messages ?? [],
        }),
        schema: StepRecheck,
        tools: [],
        model: "sonnet",
        maxTurns: 2,
      });
      const plan: PlanStep[] = data.steps.map((st) => ({ title: st.title, by: st.by }));
      const states: Record<number, StepProgress> = {};
      data.steps.forEach((st, i) => {
        if (st.state !== "todo") states[i + 1] = st.note ? { state: st.state, note: st.note } : { state: st.state };
      });
      if (plan.length) await db.updateSessionLink(taskId, { recheck: { plan, states, reports: progress.reports ?? 0, userMessages: progress.userMessages ?? 0 } });
      // The card's list isn't the one the session numbers by (steps added, dropped, reworded or
      // reordered since it last wrote its plan): the session restates it, so its step numbers match
      // the card's from here on. Otherwise it goes on reporting, and handing over, against its own
      // list, and a report or a sent message lands on the wrong step. Once per list, and once for
      // each thing you've said, and not while it waits on you (see askToRestate), so a session isn't
      // asked again and again.
      const line = (st: { title: string; by: string | null }) => `${st.by === "you" ? "[Me] " : ""}${st.title}`;
      const shown = plan.map(line).join("\n");
      const link = (await db.getSessionLinks())[taskId];
      const heard = progress.userMessages ?? 0;
      if (plan.length && askToRestate(shown, sessionSteps.map(line).join("\n"), link, heard, plan.map((_, i) => states[i + 1]))) {
        await db.updateSessionLink(taskId, { alignAsked: shown, alignAskedHeard: heard });
        const list = plan.map((st, i) => `${i + 1}. ${line(st)} (${states[i + 1]?.state ?? "not started"})`).join("\n");
        void continueTaskSession(
          taskId,
          `${ORB_NOTE} I re-checked your steps against our conversation, and my planner now shows this list:\n${list}\nRestate it as your plan, an [orb] plan block with these steps in this order, and from now on number every report and hand-off against it. Hand over again, with its new step number, anything still waiting for the user to send or create. Then carry on where you left off without redoing finished work.)`,
        ).catch(() => {});
      }
      return { value: undefined, costUsd };
    }),
  );
}

/**
 * Opens a task's chat (Open in chat): the session talks the plan through, then carries it out once
 * you tell it to go ahead there. Resolves once the task is linked, while Claude's opening turn runs
 * on; `onTurn` hears when that turn ends.
 */
export async function startTaskChat(taskId: string, prompt: string, onTurn: () => void): Promise<void> {
  await linkSession(taskId);
  bump();
  runTaskSession(taskId, prompt, true).then(onTurn, onTurn);
}

/**
 * Opens a chat session about something that isn't a task (an update to explain, a message to reply
 * to). It's a session like a task's, keyed by `key`; resolves once it's linked, while Claude's first
 * answer is written.
 */
export async function startChatSession(key: string, prompt: string, onTurn: () => void): Promise<void> {
  await linkSession(key);
  await db.updateSessionLink(key, { topic: true });
  bump();
  runTaskSession(key, prompt, true).then(onTurn, onTurn);
}

/**
 * Opens an opportunity's fill-in chat (see backlogChat.ts), the first time with Mochi's look for what's
 * known about it; resolves once it's linked, while that turn runs on.
 */
export async function startBacklogChat(id: string, title: string, onTurn: () => void): Promise<void> {
  const key = backlogChatKey(id);
  if (backlogChatsStarting.has(key)) return;
  backlogChatsStarting.add(key);
  try {
    // A conversation to reopen, or its first turn under way. One closed before it got going starts again.
    if ((await db.getSessionLinks())[key]?.sessionId || queue.has(`session:${key}`)) return;
    await startChatSession(key, backlogChatPrompt(key, { id, title }), onTurn);
  } finally {
    backlogChatsStarting.delete(key);
  }
}

/** Fill-in chats being started, so opening one twice at once starts it once. */
const backlogChatsStarting = new Set<string>();

/** The global chat's current conversation, kept across restarts until New chat starts another. */
export async function globalChatKey(fresh = false): Promise<string> {
  const current = await db.getSetting("global_chat_key");
  if (current && !fresh) return current;
  const key = `global:${Date.now()}`;
  await db.setSetting("global_chat_key", key);
  return key;
}

/** Starts the global chat's session with the user's first message; resolves once it's linked. */
export async function startGlobalChat(key: string, message: string, onTurn: () => void): Promise<void> {
  await linkSession(key);
  // Its opening prompt carries the changes it can propose, as they are now.
  await db.updateSessionLink(key, { openedDocs: actionDocsVersion() });
  bump();
  runTaskSession(key, globalChatPrompt(key, message), true).then(onTurn, onTurn);
}

/** Starts a chat from the Epics area (see sprintChat.ts) with its first message. */
export async function startSprintChat(key: string, about: Parameters<typeof sprintChatPrompt>[1], message: string, onTurn: () => void): Promise<void> {
  await linkSession(key);
  await db.updateSessionLink(key, { openedDocs: actionDocsVersion() });
  bump();
  runTaskSession(key, sprintChatPrompt(key, about, message), true).then(onTurn, onTurn);
}

/** What the Epics area shows of a chat's sprints, epic, person or issue, told to its chat each turn; "" for any other chat. */
async function sprintChatContext(taskId: string): Promise<string> {
  const subject = sprintChatSubject(taskId);
  if (!subject) return "";
  const [sprints, children, issues] = await Promise.all([db.getSprintEpics(), db.getEpicChildren(), subject.kind === "issue" ? db.getIssueDetails() : {}]);
  const text =
    subject.kind === "sprints"
      ? sprintsChatText(subject.project, sprints, children)
      : subject.kind === "epic"
        ? epicChatText(subject.epic, sprints, children)
        : subject.kind === "issue"
          ? issueChatText(subject.issue, issues, children)
          : personChatText(subject.project, subject.name, sprints, children);
  return text ?? "The Epics area hasn't read this yet: read it from Jira.";
}

/** Starts a chat from the Dashboard area (see dashboardChat.ts) with its first message. */
export async function startDashboardChat(key: string, about: DashboardChatAbout, message: string, onTurn: () => void): Promise<void> {
  await linkSession(key);
  await db.updateSessionLink(key, { openedDocs: actionDocsVersion() });
  bump();
  runTaskSession(key, dashboardChatPrompt(key, about, message), true).then(onTurn, onTurn);
}

/** What the Dashboard shows, told to its chats each turn; "" for any other chat. */
async function dashboardChatContext(taskId: string): Promise<string> {
  const subject = dashboardChatSubject(taskId);
  if (!subject) return "";
  const [config, data] = await Promise.all([db.getDashboardConfig(), db.getDashboardData()]);
  return dashboardChatText(subject, config, data, new Date()) ?? "The Dashboard has no such chart set up.";
}

/**
 * Starts a project's chat (see projectChat.ts) with the user's first message; resolves once it's
 * linked, while the first answer is written.
 */
export async function startProjectChat(project: db.Project, message: string, onTurn: () => void): Promise<void> {
  const key = projectChatKey(project.channel_id);
  await linkSession(key);
  await db.updateSessionLink(key, { openedDocs: actionDocsVersion() });
  bump();
  runTaskSession(key, projectChatPrompt(key, { name: projectName(project), id: project.channel_id }, message), true).then(onTurn, onTurn);
}

/** Continues a task's working session with the user's answer to what it asked. */
/**
 * The chat's next turn. `byUser` when you started it (your message, or a button you pressed); a turn
 * Mochi starts itself gets fewer tools (see sessionTools).
 */
export async function continueTaskSession(taskId: string, message: string, byUser = false): Promise<void> {
  // One turn at a time: a turn still running would swallow this one (the queue dedupes by key), so wait it out.
  const key = `session:${taskId}`;
  while (queue.has(key)) await queue.run(key, async () => {}).catch(() => {});
  return runTaskSession(taskId, message, byUser);
}

/**
 * A Google Doc as read_doc gives it (all its tabs), read by a run that does nothing else. Claude Code
 * saves a big doc to a file instead of passing it back, and Mochi reads that file.
 */
async function readGoogleDoc(docId: string, status: (s: string) => void): Promise<{ doc: unknown; costUsd: number }> {
  const read = watchTool("read_doc");
  // Its runs are kept until a big doc's saved copy is read, then forgotten (see forgetRuns).
  const sessions = new Set<string>();
  try {
    let costUsd = 0;
    try {
      costUsd = (
        await runClaude({
          prompt: readDocPrompt(docId),
          schema: DocRead,
          noJson: () => ({ read: true }),
          tools: TOOLS.docRead,
          model: "sonnet",
          maxTurns: 8,
          onStatus: () => status("Reading the doc"),
          onLine: (line) => {
            read.onLine(line);
            const session = line.includes('"session_id"') ? sessionIdIn(line) : null;
            if (session) sessions.add(session);
          },
          keepRun: true,
        })
      ).costUsd;
    } catch (e) {
      // The doc is what matters: a run that stumbled after reading it has done its part.
      if (!read.last()) throw e;
    }
    const result = read.last();
    if (!result) throw new Error("Google Docs didn't return the doc.");
    const saved = result.match(/saved to (\/\S+?\.(?:txt|json))\b/)?.[1];
    const text = saved ? await invoke<string>("read_tool_result", { path: saved }) : result;
    try {
      return { doc: JSON.parse(text), costUsd };
    } catch {
      throw new Error(`Couldn't read the doc: ${text.trim().slice(0, 300)}`);
    }
  } finally {
    forgetRuns(sessions);
  }
}

/**
 * Suggests edits the user reviewed in a Google Doc. Mochi works out where each one goes from the
 * doc as it is now, so the run that makes them only passes the requests on.
 */
async function suggestDocEdits(title: string, edit: DocEdit, status: (s: string) => void): Promise<ClaudeResult<z.infer<typeof SentMessage>>> {
  const docId = googleDocId(edit.doc!)!;
  status("Reading the doc");
  const read = await readGoogleDoc(docId, status);
  const plan = planSuggestions(read.doc, edit.changes);
  if (!plan.requests.length) throw new Error(`None of the changes could be placed. ${plan.skipped.join(" ")}`);
  const doc = read.doc as { content?: { revisionId?: string }; revisionId?: string };
  const sent = await runClaude({
    prompt: suggestEditsPrompt(title, docId, plan.requests, doc.content?.revisionId ?? doc.revisionId ?? null),
    schema: SentMessage,
    tools: TOOLS.docSuggest,
    model: "sonnet",
    maxTurns: 8,
    onStatus: () => status("Suggesting the edits"),
  });
  const left = plan.skipped.length ? `${plan.skipped.length === 1 ? "One change was" : `${plan.skipped.length} changes were`} left out. ${plan.skipped.join(" ")}` : null;
  return {
    data: { sent: sent.data.sent, link: edit.doc, error: sent.data.sent ? left : (sent.data.error ?? null) },
    costUsd: read.costUsd + sent.costUsd,
    durationMs: sent.durationMs,
    signedOut: sent.signedOut,
  };
}

/**
 * Posts a Slack message a working session handed over, as the user wrote or approved it, then
 * records it as sent (finishing its step) and tells the session so it carries on. With `draft`, a
 * Slack message is saved as a draft in its conversation instead, for the user to send from Slack:
 * Mochi's part is done all the same.
 */
export function sendHandoff(taskId: string, send: PendingSend, text: string, draft = false): Promise<void> {
  return track(`handoff:${taskId}`, (status) =>
    logged("send", taskId, async () => {
      // Never posts where the card didn't say it would: the card blocks these too. Edits are checked as
      // you left them.
      const problem = sendProblem({ ...send, text });
      if (problem) throw new Error(`${problem} Nothing was ${send.kind === "edit" ? "suggested" : "sent"}.`);
      const doc = send.kind === "doc";
      const event = send.kind === "event";
      const ticket = send.kind === "ticket";
      const edit = send.kind === "edit";
      // Something to create or change rather than a Slack message.
      const other = doc || event || ticket || edit;
      // The doc the edits are for, by link and id: sendProblem has made sure it's a Google Doc.
      const editDoc = edit ? parseDocEdit(text).doc! : null;
      // Only a Slack message can wait as a draft.
      const asDraft = draft && !other;
      const slackWrite = asDraft ? TOOLS.slackDraft : TOOLS.slackSend;
      const thread = other ? null : slackThread(send.to);
      // Several people: the group DM is opened first, after looking up anyone named.
      const group = other || thread ? null : slackTarget(send.to);
      const groupDm = group?.kind === "group" ? group : null;
      const { data, costUsd } = edit
        ? await suggestDocEdits(send.to, parseDocEdit(text), status)
        : await runClaude({
            onStatus: (s) => status(s === "Working" ? (doc ? "Creating the doc" : event ? "Creating the event" : ticket ? "Filing the ticket" : asDraft ? "Saving the draft in Slack" : "Posting to Slack") : s),
            prompt: doc
              ? createDocPrompt(send.to, text)
              : event
                ? createEventPrompt(send.to, text)
                : ticket
                  ? createTicketPrompt(send.to, text)
                  : thread
                    ? sendReplyPrompt(thread.channelId, thread.threadTs, text, asDraft)
                    : sendToChannelPrompt(send.to, text, asDraft),
            schema: SentMessage,
            // A channel by name needs looking up first.
            tools: doc
              ? TOOLS.docCreate
              : event
                ? TOOLS.eventCreate
                : ticket
                  ? TOOLS.ticketCreate
                  : thread
                    ? slackWrite
                    : [...slackWrite, ...(groupDm ? TOOLS.slackGroupDm : []), ...TOOLS.slackRead],
            model: "sonnet",
            maxTurns: ticket ? 10 : groupDm ? 8 + groupDm.names.length : 6,
          });
      if (!data.sent)
        throw new Error(
          (ticket && data.error ? ticketFailure(data.error, text) : data.error) ??
            (doc ? "Google Drive didn't create the doc" : event ? "Google Calendar didn't create the event" : ticket ? "Jira didn't create the ticket" : edit ? "Google Docs didn't take the suggestions" : asDraft ? "Slack didn't save the draft" : "Slack didn't accept the message"),
        );
      const link = (await db.getSessionLinks())[taskId];
      // Its link, kept with the step it finished, for a chip beside that step.
      // The step it finished, by title too: the chip stays beside that step if the steps are renumbered later.
      const stepTitle = send.step && link ? (await currentSessionSteps(link).catch(() => null))?.plan[send.step - 1]?.title : undefined;
      const url = data.link ?? editDoc;
      const artifact = url
        ? [{ ...(send.step ? { step: send.step } : {}), ...(stepTitle ? { stepTitle } : {}), url, title: other ? send.to : `${asDraft ? "Draft" : "Message"} in ${sendDestination(send)}` }]
        : [];
      await db.updateSessionLink(taskId, {
        sentKeys: [...(link?.sentKeys ?? []), send.key],
        // What you edited went out; the saved edit has done its job.
        edits: withEdit(link?.edits, send.key, null, send.text),
        artifacts: [...(link?.artifacts ?? []), ...artifact],
        ...(send.step ? { doneSteps: [...(link?.doneSteps ?? []), send.step] } : {}),
      });
      const edited = text !== send.text ? (edit ? ` I changed them first; these are the ones I suggested:\n\n${text}` : ` I edited it first; this is what ${other || asDraft ? "it says" : "went out"}:\n\n${text}`) : "";
      // How the user rewrote Claude's draft says something about how they write.
      if (text !== send.text)
        db.logFeedback({ kind: "message_edit", subject: "message", subject_id: taskId, before: { to: send.to, text: send.text }, after: { text } }).catch(() => {});
      continueTaskSession(
        taskId,
        `${edit ? `I suggested your edits in the Google Doc "${send.to}" (${url}): they show there as suggestions until someone accepts them${data.error ? `. Not all of them went in: ${data.error}` : ""}` : doc ? `I created the Google Doc "${send.to}"` : ticket ? `I filed the Jira ticket "${send.to}"${data.error ? ` (${data.error})` : ""}` : event ? `I created the event "${send.to}" and sent its invites${data.moved ? `, moved to ${data.moved} since the reviewed time was no longer free for everyone` : ""}` : `I ${asDraft ? "saved" : "sent"} the message to ${sendDestination(send)}${send.to.startsWith("http") ? ` (${send.to})` : ""}${asDraft ? " as a Slack draft, to send myself" : ""}`}${!edit && data.link ? ` (${data.link})` : ""}.${edited}\n\nCarry on with the next step.`,
      ).catch(() => {});
      return { value: undefined, costUsd };
    }),
  );
}

/** Rebuilds a project's tracking feed now: GitHub read again, epics as the last refresh found them. */
export function refreshTracking(projectId: string): Promise<void> {
  return track(`tracking:${projectId}`, async () => {
    const [project, stored] = await Promise.all([db.getProject(projectId), db.getProjectTracking()]);
    if (!project) return;
    const prior = stored[projectId];
    const links = [...(project.profile?.resources ?? []).map((r) => r.link), ...(project.snapshot?.recent_updates ?? []).map((u) => u.link)];
    const repos = projectRepos(project.gh_repos, [...links, ...(prior?.repos ?? []).map((r) => `https://github.com/${r}`)]);
    const scope = codeScope(project.snapshot?.path, [...(prior?.epics ?? []), ...activeEpics(project).map((e) => ({ key: e.epic_key }))]);
    await db.saveProjectTracking(projectId, await collectTracking(repos, prior?.epics ?? [], scope));
    bump();
  });
}

/** The Jira field a project keeps T-shirt sizes in: its id, null when it has none, undefined when no sprint read has looked yet. */
async function sizeField(project: string): Promise<string | null | undefined> {
  const v = await db.getSetting(sizeFieldSetting(project)).catch(() => null);
  return v === null || v === undefined ? undefined : v || null;
}

/**
 * A read of issues as it's kept: each with its type, due date and size, null when it has none (so a
 * read without one is told from an older read), and the field the sizes were read from.
 */
const keptIssues = (data: EpicChildren, field: string | null | undefined): EpicChildren => ({
  ...data,
  size_field: field ?? null,
  issues: data.issues.map((i) => ({ ...i, type: i.type ?? null, due: i.due ?? null, size: field ? (i.size ?? null) : null })),
});

// The Epics area's reads go through Mochi's own connection to Jira when one is set up (see jira.ts): a
// few requests, done in a moment, without waiting for a free slot among Claude's runs. Otherwise Claude
// reads Jira for them, through its connector.

/**
 * The details of some of a sprint's issues, by their keys, for one of the Epics area's lists of them
 * (Unaffiliated, or a person's; see listStoreKey): kept with the epics' issues, under `key`. Their sizes
 * are read from the field of `project`, the Jira project the Epics area follows.
 */
export async function loadIssuesByKey(key: string, issues: string[], project: string): Promise<void> {
  const jira = await jiraConnection();
  return track(
    `epic:${key}`,
    (status) =>
      logged("epic", key, async () => {
        const field = await sizeField(project);
        if (jira) status("Reading the issues from Jira");
        const { data, costUsd } = jira
          ? { data: await readIssuesByKey(jira, issues, field), costUsd: 0 }
          : await runClaude({
              onStatus: status,
              prompt: issuesByKeyPrompt(issues, field),
              schema: EpicChildren,
              tools: TOOLS.jiraRead,
              model: "sonnet",
              maxTurns: 10,
            });
        await db.saveEpicChildren(key, keptIssues(data, field));
        bump();
        return { value: undefined, costUsd };
      }),
    !jira,
  );
}

/**
 * Reads an epic's issues from Jira, each for its card. Their sizes are read from the field of `project`,
 * the Jira project the Epics area follows: the epic itself can be in another (a size field is the site's,
 * not a project's).
 */
export async function loadEpicChildren(key: string, project: string): Promise<void> {
  const jira = await jiraConnection();
  return track(
    `epic:${key}`,
    (status) =>
      logged("epic", key, async () => {
        const field = await sizeField(project);
        if (jira) status(`Reading ${key}'s issues from Jira`);
        const { data, costUsd } = jira
          ? { data: await readEpicChildren(jira, key, field), costUsd: 0 }
          : await runClaude({
              onStatus: status,
              prompt: epicChildrenPrompt(key, field),
              schema: EpicChildren,
              tools: TOOLS.jiraRead,
              model: "sonnet",
              maxTurns: 10,
            });
        await db.saveEpicChildren(key, keptIssues(data, field));
        bump();
        return { value: undefined, costUsd };
      }),
    !jira,
  );
}

/** The job reading one issue in full for its detail view, by the issue's key. */
export const issueJobKey = (key: string) => `issue:${key}`;

/** Reads one Jira issue in full for its detail view in the Epics area: through Mochi's own connection to Jira when there is one, else by Claude. */
export async function loadIssueDetail(key: string, project: string): Promise<void> {
  const jira = await jiraConnection();
  return track(
    issueJobKey(key),
    (status) =>
      logged("issue", key, async () => {
        const field = await sizeField(project);
        if (jira) status(`Reading ${key} from Jira`);
        const { data, costUsd } = jira
          ? { data: await readIssueDetail(jira, key, field), costUsd: 0 }
          : await runClaude({
              onStatus: status,
              prompt: issueDetailPrompt(key, field),
              schema: IssueDetail,
              tools: TOOLS.jiraRead,
              model: "sonnet",
              maxTurns: 4,
            });
        await db.saveIssueDetail(key, data);
        bump();
        return { value: undefined, costUsd };
      }),
    !jira,
  );
}

/** Reads one of a Jira project's sprints (see SprintChoice) and the epics with work in it, for the Epics area. */
export async function loadSprintEpics(project: string, which: SprintChoice): Promise<void> {
  const key = sprintKey(project, which);
  const jira = await jiraConnection();
  return track(
    `sprint:${key}`,
    (status) =>
      logged("sprint", key, async () => {
        const field = await sizeField(project);
        if (jira) status(`Reading ${project}'s ${SPRINT_WORD[which]} from Jira`);
        const { data, costUsd } = jira
          ? { data: await readSprintEpics(jira, project, which, field), costUsd: 0 }
          : await runClaude({
              onStatus: status,
              prompt: sprintEpicsPrompt(project, which, field),
              schema: SprintEpics,
              tools: TOOLS.jiraRead,
              model: "sonnet",
              // Finding the size field the first time takes a few turns more.
              maxTurns: field === undefined ? 30 : 26,
            });
        // A read that finds no sprint leaves one still in its dates in place (see keepsLastRead).
        if (!data.sprint && !data.error && keepsLastRead(which, (await db.getSprintEpics())[key], Date.now())) return { value: undefined, costUsd };
        // The size field, kept once found, so later reads go straight to it. One that holds none of the
        // sprint's sizes is forgotten, so the next read looks again (sizes come in, or another field has them).
        // Not for Ready for refinement, whose issues aren't sized until they're refined.
        const found = field === undefined ? (data.size_field ?? null) : field;
        const all = [...data.epics.flatMap((e) => e.issues), ...data.strays];
        if (field === undefined && found && !data.error) await db.setSetting(sizeFieldSetting(project), found);
        if (field && which !== "refinement" && !data.error && all.length > 0 && !all.some((i) => i.size)) await db.deleteSetting(sizeFieldSetting(project));
        const issue = (i: SprintEpics["strays"][number]) => ({ ...i, type: i.type ?? null, size: found ? (i.size ?? null) : null });
        await db.saveSprintEpics(key, {
          ...data,
          size_field: found,
          sizes_read: SIZES_READ,
          epics: data.epics.map((e) => ({ ...e, sized: found ? (e.sized ?? null) : null, issues: e.issues.map(issue) })),
          strays: data.strays.map(issue),
        });
        return { value: undefined, costUsd };
      }),
    !jira,
  );
}

/**
 * The sprints of the Jira project the Epics area follows, if it follows one: Refresh's menu and Refresh
 * everything. Ready for refinement only once it's been opened, as it's the largest and least looked at.
 */
export async function refreshSprints(): Promise<void> {
  const project = await db.getSetting(EPICS_PROJECT_SETTING);
  if (!project) return;
  const read = await db.getSprintEpics();
  const which = SPRINT_CHOICES.filter((c) => c !== "refinement" || read[sprintKey(project, c)]);
  await Promise.allSettled(which.map((c) => loadSprintEpics(project, c)));
}

/** Looks at one item in a project's tracking feed again: a PR or branch with gh, an epic through Jira. */
export function recheckTrackedItem(projectId: string, item: TrackedItem): Promise<void> {
  return track(`tracking:${item.id}`, (status) =>
    logged("tracking", item.id, async () => {
      let fresh: TrackedItem | null = null;
      let costUsd = 0;
      let epic: ProjectEpic | null = null;
      if (item.kind === "epic") {
        const res = await runClaude({
          onStatus: status,
          prompt: epicCheckPrompt(item.id.slice("epic:".length)),
          schema: ProjectEpic,
          tools: TOOLS.jiraRead,
          model: "sonnet",
          maxTurns: 8,
        });
        epic = res.data;
        fresh = epicItem(res.data);
        costUsd = res.costUsd;
      } else fresh = await recheckGithubItem(item);
      const tracking = (await db.getProjectTracking())[projectId];
      if (tracking) {
        // A branch that's gone (merged and deleted) drops out of the feed.
        const items = tracking.items.flatMap((x) => (x.id === item.id ? (fresh ? [fresh] : []) : [x])).sort(byRecency);
        const epics = epic ? tracking.epics.map((e) => (e.key === epic!.key ? epic! : e)) : tracking.epics;
        await db.saveProjectTracking(projectId, { ...tracking, items, epics });
      }
      return { value: undefined, costUsd };
    }),
  );
}

/**
 * Writes today's briefing: the key projects' news and the tasks that need the user, from what the
 * app already knows, plus new messages from the people who matter, read fresh (Slack and Gmail,
 * reading only) since the start of yesterday, or of Friday on a Monday.
 */
export function refreshReading(): Promise<void> {
  return track("reading", (status) =>
    logged("reading", null, async () => {
      const now = new Date();
      const today = localDate(now);
      const [projects, adhoc, manual, assessments, states, priorityOverrides, dueOverrides, userId] = await Promise.all([
        // With Projects off, the briefing leaves projects out: they aren't refreshed or shown.
        projectsOn() ? db.listProjects() : Promise.resolve([] as db.Project[]),
        db.getAdhoc(),
        db.listManualTasks(),
        db.getAssessments(),
        db.getTaskStates(),
        db.getPriorityOverrides(),
        db.getDueOverrides(),
        db.getSetting("slack_user_id"),
      ]);
      const context = readingContext({ projects, adhoc, manual, assessments, states, today, priorityOverrides, dueOverrides });
      const { data, costUsd } = await runClaude({
        onStatus: status,
        prompt: readingPrompt(context, userId, messagesSince(now)),
        schema: DailyReading,
        tools: [...TOOLS.slackRead, ...TOOLS.gmailRead],
        model: await model(),
        maxTurns: 16,
      });
      // Keep only ids that are real tasks, in case the model invents one.
      const ids = new Set(context.tasks.map((t) => t.id));
      await db.saveReading({
        date: today,
        text: data.reading,
        recommended: data.recommended.filter((id) => ids.has(id)),
        created_at: new Date().toISOString(),
      });
      return { value: undefined, costUsd };
    }),
  );
}

/** Where the briefing's new messages start: the start of yesterday, or of Friday on a Monday (local time). */
export function messagesSince(now: Date): { date: string; unix: number } {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (now.getDay() === 1 ? 3 : 1));
  return { date: localDate(start), unix: Math.floor(start.getTime() / 1000) };
}

export type PlanTask = Omit<PlanPromptInput, "userId"> & { id: string };

/** Asks Claude to research a task and propose a plan; the latest plan per task is kept. */
export function planTask(task: PlanTask): Promise<void> {
  return track(`plan:${task.id}`, (status) =>
    logged("plan", task.id, async () => {
      // The task's project code, so the plan can rest on how things are actually built.
      const project = await projectOfTask(task.id);
      if (project) status("Getting the code");
      const code = project ? await codeFor([project]) : [];
      const note = codeNote(code, project ? [project] : []);
      const { data, costUsd } = await runClaude({
        onStatus: status,
        dirs: code.map((c) => c.dir),
        prompt: `${planPrompt({ ...task, userId: await db.getSetting("slack_user_id"), learning: await planLearning() })}${note ? `\n\n${note}` : ""}`,
        schema: TaskPlan,
        tools: [...TOOLS.slackRead, ...TOOLS.gmailRead, ...TOOLS.calendarRead, ...TOOLS.driveRead, ...TOOLS.jiraRead, ...TOOLS.zoomRead, ...TOOLS.amplitudeRead],
        model: await model(),
      });
      await db.saveTaskPlan(task.id, data, costUsd);
      return { value: undefined, costUsd };
    }),
  );
}

/** Rediscovers channels, then refreshes the calendar, ad-hoc tasks and every visible project. */
/**
 * Works out the user's role from their Slack profile and activity, calendar and Jira, and saves it
 * as the prompts' description of them (the chat can correct it), along with the first name they go by.
 * Returns the role.
 */
/** How often Claude looks at the user's role again, in the morning refresh. */
const ROLE_EVERY_MS = 7 * 24 * 60 * 60 * 1000;

export function learnRole(): Promise<string> {
  return track("role", (status) =>
    logged("role", null, async () => {
      const { data, costUsd } = await runClaude({
        onStatus: status,
        prompt: learnRolePrompt(),
        schema: LearnedRole,
        tools: [...TOOLS.slackRead, ...TOOLS.calendarRead, ...TOOLS.jiraRead],
        model: "sonnet",
        maxTurns: 14,
      });
      const role = data.role.trim();
      if (role) {
        await db.setSetting("user_profile", role);
        setUserProfile(role);
      }
      await db.setSetting("user_profile_at", String(Date.now()));
      const name = data.name?.trim();
      if (name) await db.setSetting("user_name", name);
      // Finding projects also learns it, but not while Projects is off.
      const slackId = data.user_id?.trim();
      if (slackId && !(await db.getSetting("slack_user_id"))) await db.setSetting("slack_user_id", slackId);
      return { value: role, costUsd };
    }),
  );
}

/** Distil after this many new corrections, or once a day when there are any. */
const DISTILL_AFTER = 5;
const DISTILL_EVERY_MS = 24 * 60 * 60 * 1000;

/** Distils the user's corrections into lessons when enough have built up (see distillLessons). */
export async function maybeDistill(): Promise<void> {
  if (!(await db.getSetting("setup_done"))) return;
  const pending = await db.listFeedback({ undistilled: true, limit: DISTILL_AFTER });
  if (!pending.length) return;
  const last = Number((await db.getSetting("lessons_distilled_at")) ?? 0);
  if (pending.length >= DISTILL_AFTER || Date.now() - last > DISTILL_EVERY_MS) await distillLessons();
}

/**
 * Turns the user's corrections into lessons: short, scoped guidance that every later refresh,
 * plan and session is given (see lessonsFor). Also infers a reason for corrections given none.
 * Lessons the user wrote or edited are kept as they are.
 */
export function distillLessons(): Promise<void> {
  return track("lessons", (status) =>
    logged("lessons", null, async () => {
      status("Learning from your corrections");
      const [feedback, lessons, projects] = await Promise.all([db.listFeedback({ limit: 150 }), db.listLessons(), db.listProjects()]);
      const names = new Map(projects.map((p) => [p.channel_id, projectName(p)]));
      const { data, costUsd } = await runClaude({
        prompt: distillPrompt({
          feedback: feedback.map((f) => ({
            id: f.id,
            kind: f.kind,
            at: f.at,
            project: f.project_id ? (names.get(f.project_id) ?? f.project_id) : null,
            before: f.before,
            after: f.after,
            reason: f.reason,
          })),
          lessons: lessons.map((l) => ({ scope: l.scope, text: l.text, evidence: l.evidence, origin: l.origin })),
          projects: projects.filter((p) => p.state === "tracked").map((p) => ({ id: p.channel_id, name: projectName(p) })),
        }),
        schema: Distilled,
        tools: [],
        model: "sonnet",
        maxTurns: 2,
      });
      const known = new Set(feedback.map((f) => f.id));
      for (const r of data.reasons) if (known.has(r.id) && !feedback.find((f) => f.id === r.id)?.reason) await db.setFeedbackReason(r.id, r.reason, "inferred");
      await db.replaceLearnedLessons(data.lessons.map((l) => ({ ...l, text: l.text.trim() })).filter((l) => l.text));
      await db.markDistilled(feedback.map((f) => f.id));
      await db.setSetting("lessons_distilled_at", String(Date.now()));
      return { value: undefined, costUsd };
    }),
  );
}

export function refreshAll(): Promise<void> {
  return track(
    "all",
    async (status) => {
      await db.setSetting("last_full_refresh_date", localDate(new Date()));
      // Claude works out who you are the first time, and looks again each week, so every prompt knows
      // your current role without you writing it.
      const roleAt = Number((await db.getSetting("user_profile_at")) ?? 0);
      if (!(await db.getSetting("user_profile"))?.trim() || Date.now() - roleAt > ROLE_EVERY_MS) {
        status("Getting to know your role");
        await learnRole().catch(() => {});
      }
      // What the latest corrections teach goes into this refresh's prompts.
      await maybeDistill().catch(() => {});
      // Each area is refreshed only while it's on (see features): projects to find and refresh, the
      // task list (and the inbox and news in Updates, which come from the same read of Slack and
      // email), and the briefing. After an upgrade, Projects is first turned off if Jira or GitHub is
      // missing, so this refresh doesn't read projects that are about to go.
      if (!projectsUpgradeSettled()) status("Checking Jira and GitHub");
      await ensureProjectsUpgrade();
      const withProjects = projectsOn();
      const withUpdates = updatesOn();
      const readMessages = tasksOn() || withUpdates;
      if (withProjects) {
        status("Finding your project channels");
        try {
          await discoverProjects();
        } catch {
          // Still refresh the projects we already know about.
        }
      }
      const projects = withProjects ? (await db.listProjects()).filter((p) => !p.hidden) : [];
      const what = [
        projects.length ? `${projects.length} project${projects.length === 1 ? "" : "s"}` : "",
        "your calendar",
        readMessages ? (tasksOn() ? "tasks" : "messages") : "",
      ].filter(Boolean);
      status(`Refreshing ${what.length > 1 ? `${what.slice(0, -1).join(", ")} and ${what[what.length - 1]}` : what[0]}`);
      await Promise.allSettled([
        refreshCalendar(),
        ...(readMessages ? [refreshAdhoc(), assessPendingTasks()] : []),
        checkWatchedTopics(),
        ...(epicsOn() ? [refreshSprints()] : []),
        maybeRefreshDashboard(),
        ...projects.map((p) => refreshProject(p.channel_id)),
      ]);
      // Your own Claude Code sessions: connected to the tasks they're the work of (including any this
      // refresh just found), or made tasks of their own, which are then assessed like ones you add.
      status("Looking through your Claude Code sessions");
      const fromSessions = await scanClaudeSessions().catch(() => [] as string[]);
      if (fromSessions.length) await assessPendingTasks().catch(() => {});
      // Refreshes ran side by side, so two may have added the same work; and this catches any already there.
      status("Merging duplicate tasks");
      await dedupeTasks().catch(() => {});
      // The reading summarizes everything above, so it goes last. It's in Updates.
      if (withUpdates) {
        status("Writing the daily briefing");
        await refreshReading().catch(() => {});
      }
      // Once, for tasks written before titles had a length rule.
      await shortenLongTitles().catch(() => {});
      // When it finished, for Refresh's menu.
      await db.setSetting("last_full_refresh_at", new Date().toISOString());
    },
    false,
  );
}

export async function maybeRunMorning(now = new Date()) {
  // Not until first-run setup is done: without Claude Code and the connectors every job would fail.
  if (!(await db.getSetting("setup_done"))) return;
  const due = shouldRunMorning(
    now,
    {
      time: (await db.getSetting("refresh_time")) ?? "07:30",
      weekdaysOnly: ((await db.getSetting("weekdays_only")) ?? "1") === "1",
    },
    await db.getSetting("last_full_refresh_date"),
  );
  if (due) await refreshAll();
}
