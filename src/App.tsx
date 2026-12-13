import { listen } from "@tauri-apps/api/event";
import { Fragment, useEffect, useId, useMemo, useRef, useState } from "react";
import { Kbd, RefreshButton, ScrambleText, Spinner, updatedText } from "./components/common";
import { DailyReading, openUpdates } from "./components/DailyReading";
import { ArtHeading, ArtWall } from "./components/ArtWall";
import { LampGlow } from "./components/PaperLamp";
import { Mist } from "./components/Mist";
import { ProjectFilters, useProjectFilter } from "./components/TaskFilters";
import { UpdateButton } from "./components/UpdateButton";
import { NowPlayingBar } from "./components/NowPlaying";
import { AmbientBadge } from "./components/AmbientSound";
import { FocusMode } from "./components/FocusMode";
import { WindowButtons } from "./components/WindowButtons";
import { SetupScreen } from "./components/SetupScreen";
import { SignInNotice } from "./components/SignInNotice";
import { ConnectorNotice } from "./components/ConnectorNotice";
import { Onboarding } from "./components/Onboarding";
import { GlobalChat } from "./components/GlobalChat";
import { useHeld } from "./components/HeldChanges";
import { WhyPrompt } from "./components/WhyPrompt";
import { appKey, nextArea } from "./appKeys";
import { isWindows, MOD } from "./platform";
import { ProjectCard, ProjectDetail, ProjectRefresh } from "./components/ProjectCard";
import { KindBadge } from "./components/ProjectRequirements";
import { ProjectChat } from "./components/ProjectChat";
import { ProjectDue } from "./components/ProjectRecord";
import { revealTask } from "./components/TaskCard";
import { WatchedTopics } from "./components/WatchedTopics";
import { EpicsArea } from "./components/EpicsArea";
import { BacklogArea } from "./components/BacklogArea";
import { InsightsArea } from "./components/InsightsArea";
import { DashboardArea } from "./components/DashboardArea";
import { needsYou } from "./watched";
import { Inbox, InboxDetail, openReplies, useInboxSelection } from "./components/Inbox";
import { ReplyChat } from "./components/ExplainChat";
import { ChatDockProvider, InDock, type ChatDock } from "./components/chatDock";
import { TddChat, tddChatProject } from "./components/TddChat";
import { keepAreasAsTheyWere, setDashboardSetUp, startWithBasicAreas, useAreasOn, type Area } from "./features";
import { ensureProjectsUpgrade } from "./projectsUpgrade";
import { useDetailTab, type DetailTab } from "./viewMode";
import { Settings } from "./components/Settings";
import { TaskColumn } from "./components/TaskColumn";
import { TodayColumn } from "./components/TodayColumn";
import { getCaptureKey, getDashboardConfig, getNotes, getSetting, lastUpdated, markInterruptedJobs, saveSeen, setSetting } from "./db";
import { invoke } from "@tauri-apps/api/core";
import { seenAfter, toRecord, unreadIds, updateFacts } from "./unread";
import { setStandingNotes } from "./claude";
import { jiraConnection } from "./jira";
import { assessPendingTasks, captureInsight, checkWatchedTopics, maybeDistill, maybePruneOldData, maybePublishBacklogPage, maybeRunMorning, pollBacklogSuggestions, pollSelfDm, refreshAdhoc, refreshAll, refreshCalendar, refreshDashboard, refreshReading, refreshSprints, scanClaudeSessions } from "./jobs";
import { localDate } from "./scheduler";
import { briefingRead } from "./reading";
import { compareProjects, matchesProjectFilter, myBlockingIds, pressure, PRIORITY_RANK, stateOf, taskPriority, type PressureTask } from "./tasks";
import { canonicalId } from "./registry";
import { projectKind, projectPriority, projectStatus, projectName } from "./projects";
import { useTheme } from "./theme";
import { useOrbLook } from "./orbLook";
import { setUserProfile } from "./prompts";
import { OrbGlow } from "./components/PressureBlob";
import { PressureBars } from "./components/PressureBars";
import { useAppData, useJobStatus, useRunningJobs, useStatusFeed } from "./useAppData";
import { isChatJob } from "./statusFeed";

const refreshAllSafely = () => refreshAll().catch(() => {});

function useScheduler() {
  useEffect(() => {
    // Each minute: the morning refresh when it's due, learning from corrections once enough build up,
    // (once a day) letting go of what Mochi keeps only for a while, and with the backlog shared, its
    // suggestions read in and its page published when it's changed (each at its own pace).
    const check = () => {
      maybeRunMorning().catch(() => {});
      maybeDistill().catch(() => {});
      maybePruneOldData().catch(() => {});
      pollBacklogSuggestions().catch(() => {});
      maybePublishBacklogPage().catch(() => {});
    };
    markInterruptedJobs().then(check, check);
    // Whether Mochi reads Jira itself, which Epics can be on with alone.
    jiraConnection().catch(() => {});
    // Whether a dashboard is set up, which Dashboard is on with until it's turned on or off.
    getDashboardConfig().then((c) => setDashboardSetUp(!!c), () => {});
    // The Rust side emits a tick every minute, which reaches the webview even
    // while the window is hidden; the interval and focus check are backups.
    const interval = setInterval(check, 60_000);
    // Your own Slack DM, for messages tagged #mochi: checked every few minutes once turned on in Settings (see pollSelfDm).
    const pollDm = () => pollSelfDm().catch(() => {});
    pollDm();
    const dmInterval = setInterval(pollDm, 30_000);
    const onVisible = () => document.visibilityState === "visible" && check();
    document.addEventListener("visibilitychange", onVisible);
    const unlisteners = [listen("scheduler-tick", check), listen("tray-refresh-all", refreshAllSafely)];
    const onKey = (e: KeyboardEvent) => {
      const mod = isWindows ? e.ctrlKey : e.metaKey;
      const key = e.key.toLowerCase();
      if (mod && key === "r" && !e.shiftKey) {
        e.preventDefault();
        refreshAllSafely();
        return;
      }
      // WebView2 keeps browser shortcuts the app doesn't want: reloading (which drops runs in
      // progress), printing, find, and zoom.
      if (isWindows && (key === "f5" || (mod && (key === "r" || key === "p" || key === "f" || key === "=" || key === "+" || key === "-" || key === "0")))) {
        e.preventDefault();
      }
    };
    window.addEventListener("keydown", onKey);
    // Ctrl+wheel zooms in WebView2.
    const onWheel = (e: WheelEvent) => isWindows && e.ctrlKey && e.preventDefault();
    window.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      clearInterval(interval);
      clearInterval(dmInterval);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("wheel", onWheel);
      unlisteners.forEach((p) => p.then((un) => un()));
    };
  }, []);
}

/** Marks a project seen while its details are shown: showing them is opening it. */
function SeenWhileShown({ id, unread, onSeen }: { id: string; unread: boolean; onSeen: (id: string) => void }) {
  useEffect(() => {
    if (unread) onSeen(id);
  }, [id, unread]);
  return null;
}

/** One entry per canonical task, keeping the most urgent priority and earliest due date among its ids. */
function onePerTask(tasks: PressureTask[], aliases: Map<string, string>): PressureTask[] {
  const byId = new Map<string, PressureTask>();
  for (const t of tasks) {
    const id = canonicalId(t.id, aliases);
    const seen = byId.get(id);
    const rank = (p: PressureTask["priority"]) => (p ? PRIORITY_RANK[p] : 5);
    if (!seen) byId.set(id, { ...t, id });
    else
      byId.set(id, {
        ...seen,
        priority: rank(t.priority) < rank(seen.priority) ? t.priority : seen.priority,
        due: [seen.due, t.due].filter(Boolean).sort()[0] ?? null,
        projectId: seen.projectId ?? t.projectId,
      });
  }
  return [...byId.values()];
}

export default function App() {
  const { data, reload } = useAppData();
  const running = useRunningJobs();
  const [showSettings, setShowSettings] = useState(false);
  /** Settings opened from the chat's View learnings, scrolled to them. */
  const [settingsLearnings, setSettingsLearnings] = useState(false);
  const [showSetup, setShowSetup] = useState(false);
  // "first" on the first run, "replay" from the menu bar: only a first run sets which areas start on.
  const [showOnboarding, setShowOnboarding] = useState<false | "first" | "replay">(false);
  /** Settings' Simulate onboarding: the same screens, with made-up results, changing nothing. */
  const [simulateOnboarding, setSimulateOnboarding] = useState(false);
  const [showChat, setShowChat] = useState(false);
  // Changes waiting for the user's OK (a #mochi message's, a chat's remembered preference), counted on Chat.
  const held = useHeld();
  // The menu bar's hidden "Replay onboarding".
  useEffect(() => {
    const unlisten = listen("tray-onboarding", () => setShowOnboarding((cur) => cur || "replay"));
    return () => {
      unlisten.then((f) => f());
    };
  }, []);
  // First run: walk through setup until it's done. Anyone already using the app (it knows their
  // Slack user) counts as set up.
  // Someone already set up who upgraded keeps the areas they had, once (see keepAreasAsTheyWere), and
  // Projects is turned off if Jira or GitHub is missing (once; see projectsUpgrade). A first run starts
  // with Updates and Tasks.
  useEffect(() => {
    Promise.all([getSetting("setup_done"), getSetting("slack_user_id")]).then(([done, user]) => {
      if (done || user) {
        setSetting("setup_done", "1").catch(() => {});
        keepAreasAsTheyWere();
        ensureProjectsUpgrade();
      } else {
        startWithBasicAreas();
        setShowOnboarding("first");
      }
    }, () => {});
  }, []);
  // The open area, the project the Projects area shows, and the chat open in the Updates area.
  const [chosenTab, setTab] = useDetailTab();
  // Each area can be turned off in Settings (see features). One that's off isn't shown: the first
  // area on shows instead, and the one picked comes back when it's on again. With one area on, there's
  // no rail to pick from.
  const areas = useAreasOn();
  const tab: DetailTab = areas.includes(chosenTab) ? chosenTab : areas[0];
  // D (or ⌘D, Ctrl+D on Windows) opens the Mochi chat, or closes it if it's open; T shows the next
  // area. See appKey.
  const shownAreas = useRef({ tab, shown: [] as DetailTab[] });
  shownAreas.current = { tab, shown: DETAIL_TABS.map(({ id }) => id).filter((id) => areas.includes(id)) };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // A dialog over the areas (a docked chat sits in a column, not over them).
      const dialogOpen = !!document.querySelector(".modal:not(.docked)");
      const asked = appKey(e, { windows: isWindows, active: document.activeElement as HTMLElement | null, dialogOpen });
      if (asked !== "chat" && asked !== "next_area") return;
      e.preventDefault();
      if (asked === "chat") setShowChat((open) => !open);
      else setTab(nextArea(shownAreas.current.shown, shownAreas.current.tab));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  // Text highlighted in Firefox and sent with Mochi's extension becomes an insight, while Insights is
  // on (see src-tauri/src/capture.rs and captureInsight).
  const insightsOn = areas.includes("insights");
  useEffect(() => {
    if (!insightsOn) return;
    getCaptureKey()
      .then((key) => invoke("start_capture", { key }))
      .catch((e) => console.warn(e));
    const unlisten = listen<{ text: string; url: string; title: string }>("insight-captured", (e) => {
      captureInsight(e.payload).catch(() => {});
    });
    return () => {
      unlisten.then((f) => f());
    };
  }, [insightsOn]);
  const withProjects = areas.includes("projects");
  const watchedOn = areas.includes("watched");
  const [shownProject, setShownProject] = useState<string | null>(null);
  const [dockOwner, setDockOwner] = useState<string | null>(null);
  // A TDD draft's chat, open in place of the Projects area's details until you close it or pick
  // another project. Opening one selects its project.
  const [projectChat, setProjectChat] = useState<string | null>(null);
  // The shown project's own chat, under its details; it follows the project shown.
  const [projectChatOpen, setProjectChatOpen] = useState(false);
  const [dockTarget, setDockTarget] = useState<HTMLElement | null>(null);
  // The Updates area's two columns, which the painting hangs across.
  const [updatesSplit, setUpdatesSplit] = useState<HTMLElement | null>(null);
  // The inbox message open beside the inbox: the first, as Updates opens, unless one already is.
  const openInbox = data ? openReplies(data.adhoc.replies, data.taskStates, new Set(data.adhoc.tasks.map((t) => t.id))) : [];
  const [inboxShown, showInbox] = useInboxSelection(openInbox, tab === "updates" && !!data);
  // A chat opened from an update takes the column from the open message, and opening a message closes it.
  const dock = useMemo(
    () => ({
      owner: dockOwner,
      target: dockTarget,
      open: (owner: string) => {
        setDockOwner(owner);
        showInbox(null);
      },
      close: (owner: string) => setDockOwner((cur) => (cur === owner ? null : cur)),
    }),
    [dockOwner, dockTarget],
  );
  // The chat draws in the column itself, not into a target.
  const projectDock = useMemo<ChatDock>(
    () => ({
      owner: projectChat,
      target: null,
      open: (owner: string) => {
        setProjectChat(owner);
        const id = tddChatProject(owner);
        if (id) setShownProject(id);
      },
      close: (owner: string) => setProjectChat((cur) => (cur === owner ? null : cur)),
    }),
    [projectChat],
  );
  const [theme, setTheme] = useTheme();
  const [orbLook, setOrbLook] = useOrbLook();
  // Who you are, for the prompts (learned in the background; see learnRole).
  useEffect(() => {
    getSetting("user_profile").then(setUserProfile, () => {});
    getNotes().then(setStandingNotes, () => {});
  }, []);
  const [projectFilter, setProjectFilter] = useProjectFilter();
  useScheduler();

  // Unread dots (see unread.ts): what Mochi has found about each task, project and topic, against
  // what you've seen of it.
  const facts = useMemo(
    () =>
      data
        ? updateFacts({
            projects: withProjects ? data.projects.filter((p) => !p.hidden && p.state === "tracked") : [],
            adhoc: data.adhoc.tasks,
            manual: data.manual,
            watched: data.watched,
            taskAliases: data.taskAliases,
            refinedDescriptions: data.refinedDescriptions,
            taskChecks: data.taskChecks,
            taskStates: data.taskStates,
          })
        : null,
    [data, withProjects],
  );
  const unread = useMemo(() => (data && facts ? unreadIds(facts.facts, facts.mine, data.seen, data.unreadStarted) : new Set<string>()), [data, facts]);
  // What you have when dots begin starts read; so does each task of your own when it first appears.
  useEffect(() => {
    if (!data || !facts) return;
    const ids = toRecord(facts.facts, facts.mine, data.seen, data.unreadStarted);
    if (!ids.length && data.unreadStarted) return;
    saveSeen(ids.map((id) => [id, facts.facts.get(id) ?? []]))
      .then(() => (data.unreadStarted ? undefined : setSetting("unread_started", new Date().toISOString())))
      .then(reload, () => {});
  }, [facts]);
  /** Opening an item marks what's new about it seen. */
  const markSeen = (id: string) => {
    const current = facts?.facts.get(id);
    if (!data || !current || !unread.has(id)) return;
    saveSeen([[id, seenAfter(data.seen[id], current)]]).then(reload, () => {});
  };

  // Pick up anything written to the database while the window was in the background.
  useEffect(() => {
    window.addEventListener("focus", reload);
    return () => window.removeEventListener("focus", reload);
  }, [reload]);

  if (!data) return <div className="loading">Loading…</div>;

  // Watched topics that need you (an action ready, or set to Human): a dot on their area's icon.
  const watchedNeedYou = data.watched.filter((t) => needsYou(t, stateOf(data.taskStates, t.id))).length;
  // With Projects off, projects aren't shown or refreshed, so their tasks (as their last refresh left
  // them) stay out of the list and the orb: refreshes find tasks in every channel instead.
  const projects = data.projects
    .filter((p) => !p.hidden && withProjects)
    .sort((a, b) =>
      compareProjects(
        { name: a.name, status: projectStatus(a) ?? null, priority: projectPriority(a)?.level },
        { name: b.name, status: projectStatus(b) ?? null, priority: projectPriority(b)?.level },
      ),
    );
  const recommended = new Set(data.reading?.date === localDate(new Date()) ? (data.reading.recommended ?? []) : []);
  const shownProjects = projects.filter((p) =>
    matchesProjectFilter(
      { kind: projectKind(p), status: projectStatus(p) ?? null, priority: projectPriority(p)?.level, role: p.snapshot?.raci?.role },
      projectFilter,
    ),
  );
  // A due date you set wins over the one a refresh found.
  const dueFor = (id: string, found: string | null | undefined) => {
    const set = data.dueOverrides[canonicalId(id, data.taskAliases)] ?? data.dueOverrides[id];
    return set ? set.due : (found ?? null);
  };
  // Every open task the user owns, at the priority its card shows, so the orb weighs what you see.
  // The same work from several sources counts once, under its canonical id, at its highest priority.
  // The orb shows the load of your tasks; with Tasks off there's no list for it to weigh, so it rests.
  const withTasks = areas.includes("tasks");
  const load = pressure(
    onePerTask(withTasks ? [
      ...projects.flatMap((p) => {
        const blocking = new Set(myBlockingIds(p.snapshot?.blockers, data.taskStates));
        return (p.snapshot?.my_tasks ?? []).map((t) => ({
          id: t.id,
          due: dueFor(t.id, t.due),
          projectId: p.channel_id,
          priority: taskPriority(t.assessment?.priority, projectPriority(p)?.level, blocking.has(t.id), data.priorityOverrides[t.id]),
        }));
      }),
      ...data.adhoc.tasks.map((t) => ({
        id: t.id,
        due: dueFor(t.id, t.due),
        priority: taskPriority(t.assessment?.priority, null, false, data.priorityOverrides[t.id]),
      })),
      ...data.manual.map((t) => ({
        id: t.id,
        due: dueFor(t.id, null),
        projectId: t.project_id,
        priority: taskPriority(data.assessments.get(t.id)?.priority, null, false, data.priorityOverrides[t.id]),
      })),
    ] : [], data.taskAliases),
    data.taskStates,
  );

  // What's in the Updates area's inbox, and the messages already on the task list (kept out of it).
  const replyIds = new Set(data.adhoc.replies.map((r) => r.id));
  const adhocTaskIds = new Set(data.adhoc.tasks.map((t) => t.id));
  // Today's briefing and every update read and the inbox empty (and no chat open beside them): the
  // Updates area hangs a painting across its two columns. Not before today's briefing is written (a first
  // run, or a morning before its refresh), nor while a refresh that brings updates runs.
  const showArt =
    briefingRead(data.reading, data.taskStates, localDate(new Date())) &&
    !running.includes("reading") &&
    !running.includes("all") &&
    openUpdates(withProjects ? data.projects : [], data.adhoc.news, data.taskStates, replyIds).length === 0 &&
    openReplies(data.adhoc.replies, data.taskStates, adhocTaskIds).length === 0 &&
    !dockOwner;

  // The project whose TDD chat is open in the Projects area's column, if any.
  const chatProject = data.projects.find((p) => p.channel_id === tddChatProject(projectChat)) ?? null;

  return (
    <div className="app">
      {/* No top bar: Settings and Refresh all sit small in the top-left corner, with what's refreshing beside them. */}
      {/* The window has no title bar on macOS: this strip along the top drags the window (and zooms it on double-click). */}
      {!isWindows && <div className="window-drag" data-tauri-drag-region />}
      {!isWindows && <WindowButtons />}
      <nav className="app-tools" aria-label="App">
        <button className={`glass-button look-${orbLook}`} onClick={() => setShowSettings(true)}>
          Settings
        </button>
        <button
          className={`glass-button chat-button look-${orbLook}`}
          onClick={() => setShowChat(true)}
          title={held.length ? `Chat with Mochi: ${held.length} waiting for your OK` : "Chat with Mochi"}
          aria-label={`Chat with Mochi (D)${held.length ? `, ${held.length} waiting for your OK` : ""}`}
          aria-keyshortcuts="D"
        >
          Chat
          {held.length > 0 && <span className="timestamp"> {held.length}</span>}
          <Kbd keys="D" outlined />
        </button>
        <SignInNotice look={orbLook} />
        <ConnectorNotice look={orbLook} />
        <BottomStatus running={running} />
        <UpdateButton />
      </nav>
      {/* The bottom-right corner: the song playing (only read on macOS), then the ambient sound. */}
      <div className="corner-tools">
        {!isWindows && <NowPlayingBar look={orbLook} />}
        <AmbientBadge look={orbLook} />
      </div>

      {/* The orb and calendar, a rule, a rail of icons for the areas, then the open area in a
          panel with rounded top corners, flush with the bottom of the window. */}
      <main className="detail-layout">
        {/* While the Updates area's painting hangs, a paper lamp hangs in the orb's place, its own warm
            light on the wall in place of the orb's glow. */}
        {tab === "updates" && showArt ? <LampGlow /> : <OrbGlow look={orbLook} level={load.level} />}
        <TodayColumn
          pressure={load}
          orbLook={orbLook}
          lamp={tab === "updates" && showArt}
          working={running.length > 0}
          calendar={data.calendar}
          taskStates={data.taskStates}
          busy={running.includes("calendar")}
          onChange={reload}
        />
        {/* With one area on, no icons: the rail's column only holds the calendar's hours. */}
        {areas.length > 1 && (
        <nav className="detail-rail" aria-label="Areas">
          {DETAIL_TABS.filter(({ id }) => areas.includes(id)).map(({ id, label, rects, paths, outline, soft }, i, shown) => {
            // A watched topic that needs you puts a dot on its area's icon.
            const dot = id === "watched" && watchedNeedYou > 0;
            const line = i > 0 && BELOW_THE_LINE.includes(id) && !BELOW_THE_LINE.includes(shown[i - 1].id);
            return (
              <Fragment key={id}>
              {line && <hr className="detail-rail-line" aria-hidden />}
              <button
                className={`detail-tab${soft ? ` soft ${soft}` : ""}${tab === id ? " on" : ""}`}
                onClick={() => setTab(id)}
                title={label}
                aria-label={dot ? `${label}, ${watchedNeedYou} need you` : label}
                aria-current={tab === id ? "page" : undefined}
              >
                {soft ? <SoftIcon shape={soft} /> : tab !== id && outline ? viewIcon(outline.rects, true, 18, [], outline.lines) : viewIcon(rects, tab !== id, 18, paths)}
                {dot && <span className="tab-dot" aria-hidden />}
              </button>
              </Fragment>
            );
          })}
        </nav>
        )}
        <div className="detail-panel">
          {tab === "updates" && (
            <ChatDockProvider value={dock}>
              <div className="detail-split updates-split" ref={setUpdatesSplit}>
                {/* With everything read, the three sections (each saying "All caught up") give way to a
                    line about the painting. */}
                <section className="column detail-pane">
                  {showArt ? (
                    <ArtHeading />
                  ) : (
                    <>
                      <DailyReading
                        alwaysOpen
                        reading={data.reading}
                        projects={withProjects ? data.projects : []}
                        news={data.adhoc.news}
                        states={data.taskStates}
                        inbox={replyIds}
                        busy={running.includes("reading")}
                        updatesBusy={running.some((k) => k.startsWith("project:") || k === "adhoc")}
                        onChange={reload}
                      />
                      <Inbox
                        replies={data.adhoc.replies}
                        states={data.taskStates}
                        taskIds={adhocTaskIds}
                        busy={running.includes("adhoc")}
                        keepTitle
                        selected={dockOwner ? null : inboxShown}
                        onSelect={(id) => {
                          showInbox(id);
                          setDockOwner(null);
                        }}
                        onChange={reload}
                      />
                    </>
                  )}
                </section>
                {/* The open inbox message, with its chat, to draft the reply, in the rest of the column.
                    Else a chat opened from an update; with
                    neither, a line about them, or nothing while the painting hangs. */}
                {(() => {
                  const shown = dockOwner ? undefined : openInbox.find((r) => r.id === inboxShown);
                  if (!shown)
                    return (
                      <section className="detail-pane chat-dock" ref={setDockTarget}>
                        {!dockOwner && !showArt && <p className="muted small chat-dock-empty">Click a message in the Inbox to read it here, or Explain on an Update to open a chat about it</p>}
                      </section>
                    );
                  return (
                    <div className="project-pane with-chat inbox-pane">
                      <section className="column detail-pane project-detail-pane inbox-detail-pane">
                        <InboxDetail reply={shown} onChange={reload} />
                      </section>
                      <section className="detail-pane chat-dock project-chat-pane">
                        <InDock>
                          <ReplyChat key={shown.id} reply={shown} onSent={reload} />
                        </InDock>
                      </section>
                    </div>
                  );
                })()}
                {showArt && <ArtWall split={updatesSplit} />}
              </div>
            </ChatDockProvider>
          )}
          {tab === "epics" && <EpicsArea running={running} />}
          {tab === "backlog" && <BacklogArea />}
          {tab === "insights" && <InsightsArea />}
          {tab === "dashboard" && <DashboardArea />}
          {tab === "watched" && watchedOn && (
            <WatchedTopics
              topics={data.watched}
              unread={unread}
              onSeen={markSeen}
              projects={projects.map((p) => ({ id: p.channel_id, name: projectName(p) }))}
              states={data.taskStates}
              running={running}
              onViewTask={
                areas.includes("tasks")
                  ? (id) => {
                      revealTask(id);
                      setTab("tasks");
                    }
                  : undefined
              }
              onChange={reload}
            />
          )}
          {tab === "tasks" && (
            <TaskColumn
          adhoc={data.adhoc}
          manual={data.manual}
          calendar={data.calendar?.day ?? null}
          earlierDays={data.earlierDays}
          nextDayMeetings={data.nextDayMeetings}
          projects={projects}
          filterProject={null}
          onClearFilter={() => {}}
          taskStates={data.taskStates}
          plans={data.plans}
          assessments={data.assessments}
          recommended={recommended}
          descriptionOverrides={data.descriptionOverrides}
          taskChecks={data.taskChecks}
          sessionLinks={data.sessionLinks}
          priorityOverrides={data.priorityOverrides}
          dueOverrides={data.dueOverrides}
          estimateOverrides={data.estimateOverrides}
          unread={unread}
          onSeen={markSeen}
          projectOverrides={data.projectOverrides}
          taskAliases={data.taskAliases}
          refinedDescriptions={data.refinedDescriptions}
          taskBriefs={data.taskBriefs}
          notDuplicates={data.notDuplicates}
          mergedFrom={data.mergedFrom}
          running={running}
          sideBySide
          headerExtra={<PressureBars pressure={load} />}
          onChange={reload}
        />
          )}
          {tab === "projects" && (
            <ChatDockProvider value={projectDock}>
            <div className="detail-split projects-split">
              <section className="column detail-pane">
          <header className="column-header">
            <div className="row">
              <h2>Projects</h2>
            </div>
            <ProjectFilters filter={projectFilter} onChange={setProjectFilter} />
          </header>
          <div className="project-list">
          {projects.length === 0 && (
            <p className="muted small">
              {running.includes("discover") ? "Finding your project channels…" : "No projects yet. Refresh all to find your project channels."}
            </p>
          )}
          {projects.length > 0 && shownProjects.length === 0 && <p className="muted small">No projects match the filters.</p>}
          {shownProjects.map((p) => (
            <ProjectCard
              key={p.channel_id}
              project={p}
              busy={running.includes(`project:${p.channel_id}`)}
              selected={(shownProject ?? shownProjects[0]?.channel_id) === p.channel_id}
              unread={unread.has(p.channel_id)}
              onChange={reload}
              onSelect={() => {
                setShownProject(p.channel_id);
                // Another project's details take the chat's place.
                if (chatProject && chatProject.channel_id !== p.channel_id) setProjectChat(null);
              }}
            />
          ))}
          </div>
              </section>
              {chatProject ? (
                <section className="detail-pane chat-dock">
                  <InDock>
                    <TddChat key={chatProject.channel_id} project={chatProject} onClose={() => setProjectChat(null)} onChange={reload} />
                  </InDock>
                </section>
              ) : (
                (() => {
                  const project = shownProjects.find((p) => p.channel_id === shownProject) ?? shownProjects[0];
                  const chatting = !!project && projectChatOpen;
                  return (
                    // The details, and while its chat is open, the chat in the column's bottom two fifths.
                    <div className={`project-pane${chatting ? " with-chat" : ""}`}>
                      <section className="column detail-pane project-detail-pane">
                        {project ? (
                          <>
                            <SeenWhileShown id={project.channel_id} unread={unread.has(project.channel_id)} onSeen={markSeen} />
                            <header className="column-header project-head">
                              <div className="detail-title">
                                <div className="detail-title-line">
                                  <h2>{projectName(project)}</h2>
                                  <button
                                    className={`project-chat-button${chatting ? " on" : ""}`}
                                    aria-pressed={chatting}
                                    aria-label={chatting ? "Close the project's chat" : "Chat about this project"}
                                    onClick={() => setProjectChatOpen(!chatting)}
                                  >
                                    Chat
                                  </button>
                                </div>
                              </div>
                              {/* Its due date, what kind it is, and its refresh (when it last refreshed on hover). */}
                              <span className="row project-head-tools">
                                <ProjectDue project={project} onChange={reload} />
                                <KindBadge project={project} onChange={reload} />
                                <ProjectRefresh project={project} busy={running.includes(`project:${project.channel_id}`)} />
                              </span>
                            </header>
                            <ProjectDetail project={project} onChange={reload} taskStates={data.taskStates} />
                          </>
                        ) : (
                          <p className="muted small">Pick a project to see its details.</p>
                        )}
                      </section>
                      {chatting && (
                        <section className="detail-pane chat-dock project-chat-pane">
                          <InDock>
                            <ProjectChat key={project.channel_id} project={project} projects={data.projects} onClose={() => setProjectChatOpen(false)} onApplied={reload} />
                          </InDock>
                        </section>
                      )}
                    </div>
                  );
                })()
              )}
            </div>
            </ChatDockProvider>
          )}
        </div>
      </main>

      {/* Over everything but the haze and the song playing (see FocusMode). */}
      <FocusMode />
      <Mist level={load.level} look={orbLook} />

      <WhyPrompt />
      {showChat && (
        <GlobalChat
          projects={withProjects ? data.projects : []}
          onClose={() => setShowChat(false)}
          onApplied={reload}
          onViewLearnings={() => {
            setShowChat(false);
            setSettingsLearnings(true);
            setShowSettings(true);
          }}
        />
      )}
      {simulateOnboarding && <Onboarding simulate onDone={() => setSimulateOnboarding(false)} />}
      {showOnboarding && (
        <Onboarding
          firstRun={showOnboarding === "first"}
          onDone={() => {
            setShowOnboarding(false);
            reload();
            refreshAll().catch(() => {});
          }}
        />
      )}
      {showSetup && (
        <SetupScreen
          onClose={() => setShowSetup(false)}
          onDone={() => {
            setShowSetup(false);
            reload();
            refreshAll().catch(() => {});
          }}
        />
      )}
      {showSettings && <Settings showLearnings={settingsLearnings} onOpenSetup={() => { setShowSettings(false); setShowSetup(true); }} onSimulateOnboarding={() => { setShowSettings(false); setSimulateOnboarding(true); }} projects={data.projects} theme={theme} onThemeChange={setTheme} orbLook={orbLook} onOrbLookChange={setOrbLook} onClose={() => { setShowSettings(false); setSettingsLearnings(false); }} onSaved={reload} />}
    </div>
  );
}

/** The bolt in Epics' icon: from its top right point down to the left, across, down to its bottom point, and back up. */
const EPIC_BOLT = "M8.1 3.25L4.8 7.6H7L5.9 10.75L9.2 6.4H7";

/**
 * The Detail view's areas, in the rail's order, each drawn like the layout icons (filled for the area
 * you're in, outlined for the others): Updates, one square split into three bands; Tasks, four small
 * squares making a larger one; Projects, a single square; Epics, a lightning bolt in a square;
 * Watched topics, a square split along its diagonal; Dashboard, a square split by a chart's line
 * rising to its top right (outlined, one square with the line across it). Then, under a line across the rail, Backlog and
 * Insights, drawn softer (see SoftIcon): a triangle and a circle fading into the background, which
 * glow with slowly swirling color, with no box around them, when open or hovered. An area with
 * something waiting on you has a dot at its top right.
 */
const DETAIL_TABS: { id: DetailTab; label: string; rects: Rect[]; paths?: string[]; outline?: Outline; soft?: SoftShape }[] = [
  {
    id: "updates",
    label: "Updates",
    rects: [
      [1, 1, 12, 3.6, 0.9],
      [1, 5.2, 12, 3.6, 0.9],
      [1, 9.4, 12, 3.6, 0.9],
    ],
  },
  {
    id: "tasks",
    label: "Tasks",
    rects: [
      [1, 1, 5.4, 5.4, 1],
      [7.6, 1, 5.4, 5.4, 1],
      [1, 7.6, 5.4, 5.4, 1],
      [7.6, 7.6, 5.4, 5.4, 1],
    ],
  },
  { id: "projects", label: "Projects", rects: [[1, 1, 12, 12, 1.6]] },
  {
    id: "epics",
    label: "Sprint",
    rects: [],
    // A lightning bolt in a square, as Jira marks an epic: open, the square with the bolt cut out of it;
    // otherwise the square's outline with the bolt drawn in it.
    outline: { rects: [[1, 1, 12, 12, 1.6]], lines: [`${EPIC_BOLT}Z`] },
    paths: [`M2.6 1H11.4A1.6 1.6 0 0 1 13 2.6V11.4A1.6 1.6 0 0 1 11.4 13H2.6A1.6 1.6 0 0 1 1 11.4V2.6A1.6 1.6 0 0 1 2.6 1Z${EPIC_BOLT}Z`],
  },
  {
    id: "watched",
    label: "Watched topics",
    rects: [],
    // A square split along its diagonal into two halves, every corner rounded, the cut's too.
    paths: ["M3 1H11.4Q13 1 13 2.6V11Q13 11.9 12.36 11.26L2.74 1.64Q2.1 1 3 1Z", "M1 3V11.4Q1 13 2.6 13H11Q11.9 13 11.26 12.36L1.64 2.74Q1 2.1 1 3Z"],
  },
  {
    id: "dashboard",
    label: "Dashboard",
    rects: [],
    // Open, a square split in two by a chart's line, from its bottom left corner to its top right, up,
    // down and up again, every corner rounded; otherwise one square with the line drawn across it.
    outline: { rects: [[1, 1, 12, 12, 1.6]], lines: ["M1.66 11.91L5 6.4L8 9L12.33 2.08"] },
    paths: ["M2.38 12.23L4.83 8.19Q5.19 7.59 5.72 8.05L7.65 9.73Q8.18 10.19 8.55 9.59L12.52 3.23Q13 2.47 13 3.37L13 11.4Q13 13 11.4 13L2.81 13Q1.91 13 2.38 12.23Z", "M1 10.6L1 2.6Q1 1 2.6 1L11.18 1Q12.08 1 11.6 1.76L8.19 7.22Q7.82 7.81 7.29 7.35L5.34 5.66Q4.81 5.21 4.45 5.8L1.47 10.73Q1 11.5 1 10.6Z"],
  },
  { id: "backlog", label: "Backlog", rects: [], soft: "triangle" },
  { id: "insights", label: "Insights", rects: [], soft: "circle" },
];

type Rect = [x: number, y: number, w: number, h: number, r: number];

/** An icon drawn differently outlined: its blocks, and lines across them. */
type Outline = { rects: Rect[]; lines: string[] };

/** The areas below the rail's line: the opportunities and the evidence for them. */
const BELOW_THE_LINE: DetailTab[] = ["backlog", "insights"];

type SoftShape = "triangle" | "circle";

/**
 * Backlog's and Insights' icons, softer than the rest: a triangle of the rail's gray fading toward its
 * base, or a circle of it lighter toward its edge, each blurred so it fades into what's behind it. The blur
 * reaches past the icon's box into the tab's. The gray is the tab's, so the open area's is darker, as
 * the others' are.
 */
function SoftIcon({ shape, size = 18 }: { shape: SoftShape; size?: number }) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  return (
    <svg width={size} height={size} viewBox="0 0 14 14" overflow="visible" aria-hidden>
      <defs>
        {shape === "triangle" ? (
          <linearGradient id={`${id}-fill`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="currentColor" />
            <stop offset="1" stopColor="currentColor" stopOpacity="0.45" />
          </linearGradient>
        ) : (
          <radialGradient id={`${id}-fill`}>
            <stop offset="0" stopColor="currentColor" />
            <stop offset="1" stopColor="currentColor" stopOpacity="0.4" />
          </radialGradient>
        )}
        <filter id={`${id}-soft`} x="-1" y="-1" width="3" height="3">
          <feGaussianBlur stdDeviation={shape === "triangle" ? 1.6 : 1.9} />
        </filter>
      </defs>
      {shape === "triangle" ? (
        <path d="M5.92 1.62Q7 -0.3 8.08 1.62L12.82 9.99Q13.9 11.9 11.7 11.9H2.3Q0.1 11.9 1.18 9.99Z" fill={`url(#${id}-fill)`} filter={`url(#${id}-soft)`} />
      ) : (
        <circle cx="7" cy="7" r="6.4" fill={`url(#${id}-fill)`} filter={`url(#${id}-soft)`} />
      )}
    </svg>
  );
}

/**
 * A rail icon: filled for the area you're in; for the others, outlines drawn inside each block's
 * edge (inset by half the stroke), so neighboring blocks keep their gaps. `lines` are drawn as lines
 * of the outline's width, open or not.
 */
function viewIcon(rects: Rect[], outlined: boolean, size = 14, paths: string[] = [], lines: string[] = []) {
  // The outline is 1 screen pixel whatever size the icon is drawn at.
  const stroke = 14 / size;
  const inset = outlined ? stroke / 2 : 0;
  return (
    <svg width={size} height={size} viewBox="0 0 14 14" aria-hidden>
      {rects.map(([x, y, w, h, r], i) => (
        <rect
          key={i}
          x={x + inset}
          y={y + inset}
          width={w - inset * 2}
          height={h - inset * 2}
          rx={r}
          fill={outlined ? "none" : "currentColor"}
          stroke={outlined ? "currentColor" : "none"}
          strokeWidth={stroke}
        />
      ))}
      {paths.map((d, i) => (
        // An outlined path is drawn a little smaller about the center, so its stroke stays inside like a rect's.
        <path
          key={`p${i}`}
          d={d}
          transform={outlined ? `translate(7 7) scale(${(12 - stroke) / 12}) translate(-7 -7)` : undefined}
          fill={outlined ? "none" : "currentColor"}
          // A shape inside another is cut out of it (Epics' bolt).
          fillRule="evenodd"
          stroke={outlined ? "currentColor" : "none"}
          strokeWidth={outlined ? stroke / ((12 - stroke) / 12) : 0}
          strokeLinejoin="round"
        />
      ))}
      {lines.map((d, i) => (
        <path key={`l${i}`} d={d} fill="none" stroke="currentColor" strokeWidth={stroke} strokeLinejoin="round" strokeLinecap="round" />
      ))}
    </svg>
  );
}

/**
 * What can be refreshed on its own, from the bottom bar's menu: each area that used to have its own
 * refresh button. `jobs` are the keys of the jobs that refresh it (a prefix ending in ":" stands for
 * all of a kind), so it shows a spinner while they run. `logged` is the job, as the refresh log names
 * it, whose last finish is when the area was last updated.
 */
const REFRESH_AREAS: { label: string | ((on: Area[]) => string); jobs: string[]; logged: string; run: () => Promise<unknown>; areas?: Area[] }[] = [
  { label: "Calendar", jobs: ["calendar"], logged: "calendar", run: refreshCalendar },
  // Then your Claude Code sessions, matched against the tasks those found (whether or not Slack and
  // email could be read); any it adds are assessed.
  // It also reads the messages for Updates' inbox and news, so it's there with Tasks off too.
  {
    label: (on) => (on.includes("tasks") ? "Tasks" : "Inbox and news"),
    areas: ["tasks", "updates"],
    jobs: ["adhoc", "assess", "sessions"],
    logged: "adhoc",
    run: () =>
      Promise.allSettled([refreshAdhoc(), assessPendingTasks()])
        .then(() => scanClaudeSessions())
        .then((added) => (added.length ? assessPendingTasks() : undefined)),
  },
  // Each only while its area is on: the briefing is in Updates.
  { label: "Daily briefing", areas: ["updates"], jobs: ["reading"], logged: "reading", run: refreshReading },
  { label: "Sprint", areas: ["epics"], jobs: ["sprint:"], logged: "sprint", run: refreshSprints },
  { label: "Watched topics", areas: ["watched"], jobs: ["watch:"], logged: "watch", run: checkWatchedTopics },
  { label: "Dashboard", areas: ["dashboard"], jobs: ["dashboard:"], logged: "dashboard", run: () => refreshDashboard() },
];

/** When a line of Refresh's menu was last updated: just the time today, else the date and time. */
function LastUpdated({ at }: { at: string | undefined }) {
  return at ? <span className="timestamp" title={`Last updated ${new Date(at).toLocaleString()}`}>{updatedText(at)}</span> : null;
}

/**
 * The bottom bar's Refresh everything, or while anything loads, its line of text in its place. Its
 * own component, so the status streaming in re-renders this line alone, not the whole app. Pointing
 * at either opens a small menu above it: Everything, or one area on its own (see REFRESH_AREAS).
 */
function BottomStatus({ running }: { running: string[] }) {
  const allStatus = useJobStatus("all");
  const areas = useAreasOn();
  /** What's loading: the running jobs' steps, taking turns. */
  const loadingStatus = useStatusFeed();
  // What's running in the background: chats show their own progress.
  const loading = running.filter((k) => !isChatJob(k));
  const isRunning = (job: string) => running.some((k) => (job.endsWith(":") ? k.startsWith(job) : k === job));
  // Read again as jobs finish, and as the menu opens, so a time from yesterday shows its date.
  const [updated, setUpdated] = useState<Record<string, string>>({});
  const readUpdated = () => lastUpdated().then(setUpdated, () => {});
  const runningKey = running.join(",");
  useEffect(() => {
    readUpdated();
  }, [runningKey]);
  return (
    <span className="refresh-menu-anchor" onPointerEnter={readUpdated} onFocus={readUpdated}>
      {loading.length === 0 ? (
        <RefreshButton busy={running.includes("all")} status={allStatus} title={`Refresh everything (${MOD}R)`} onClick={refreshAllSafely} />
      ) : (
        <span className="bottom-status small" title={loadingStatus}>
          <ScrambleText text={loadingStatus ? `${loadingStatus}…` : `${loading.filter((k) => k !== "all").length || 1} refreshing…`} />
        </span>
      )}
      <span className="card menu-card refresh-menu small" role="menu" aria-label="Refresh">
        <button role="menuitem" className="link-button small" disabled={running.includes("all")} onClick={refreshAllSafely}>
          {running.includes("all") && <Spinner />}
          Everything
          <Kbd keys={`${MOD}R`} />
          <LastUpdated at={updated.all} />
        </button>
        {REFRESH_AREAS.filter((area) => !area.areas || area.areas.some((x) => areas.includes(x))).map((area) => {
          const label = typeof area.label === "string" ? area.label : area.label(areas);
          const busy = area.jobs.some(isRunning);
          return (
            <button key={area.logged} role="menuitem" className="link-button small" disabled={busy} onClick={() => area.run().catch(() => {})}>
              {busy && <Spinner />}
              {label}
              <LastUpdated at={updated[area.logged]} />
            </button>
          );
        })}
      </span>
    </span>
  );
}
