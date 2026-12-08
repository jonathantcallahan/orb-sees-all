import { getVersion } from "@tauri-apps/api/app";
import { invoke } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import { API_TOKENS_URL, forgetJiraToken, hasJiraToken, jiraConnection, jiraSettings, jiraWhoAmI, saveJiraSettings, siteOrigin } from "../jira";
import { setStandingNotes } from "../claude";
import { RELEASE_NOTES } from "../releaseNotes";
import { label, loadWhyLevel, recordCorrection, saveWhyLevel, type WhyLevel } from "../feedback";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import * as db from "../db";
import { dataVersion, discoverProjects, publishBacklogPage } from "../jobs";
import { httpsLink, PAGE_NAME_SETTING, PAGE_STATE_SETTING, pageNameOk, parsePageState, parseSuggestState, slackChannel, SUGGEST_CHANNEL_SETTING, SUGGEST_FORM_SETTING, SUGGEST_STATE_SETTING } from "../backlogShare";
import { useListeningStatus, type ListeningState } from "../orbMusic";
import { activeChannels, activeEpics, channelLabel, projectName } from "../projects";
import { areaOn, DANGER_ZONE, epicsGate, jiraDirect, useJiraDirect, projectConnectors, projectConnectorsReady, projectConnectorsRecent, projectsGate, saveProjectConnectors, setAreaOn, useAreasOn, useProjectConnectors, type Area } from "../features";
import { checkProjectConnectors } from "../setup";
import { clampMinutes, POMODORO_MAX_MIN, setPomodoroSettings, usePomodoroSettings } from "../pomodoro";
import { ago } from "../tasks";
import { localDate } from "../scheduler";
import { parseSelfDmState, SELF_DM_DEFAULT, selfDmEvery, type SelfDmEvery, type SelfDmState } from "../selfDm";
import type { Theme } from "../theme";
import { CloseIcon, InfoTip, Reveal, Segmented, Spinner, Switch } from "./common";
import { LookPicker } from "./LookPicker";
import { AmbientControls } from "./AmbientSound";
import type { OrbLook } from "./PressureBlob";

const lines = (text: string) =>
  text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

/** Settings' switch for each area beside the calendar (see features), in the rail's order. */
const AREA_ROWS: { area: Area; label: string; hint: string }[] = [
  {
    area: "updates",
    label: "Updates",
    hint: "The daily briefing, news and your inbox of messages waiting on a reply. Turned off, there's no briefing or news, and messages waiting on a reply go on your task list.",
  },
  { area: "tasks", label: "Tasks", hint: "Your task list, found in Slack, email and your projects, and the tasks you add. Turning it off hides the list; your tasks are kept." },
  {
    area: "projects",
    label: "Projects",
    hint: "Your projects, with their people, plans, requirements and pull requests. Turned off, projects aren't found or refreshed, and refreshes find tasks in every Slack channel instead. Your projects are kept for when you turn it on.",
  },
  {
    area: "epics",
    label: "Sprint",
    hint: "A Jira project's current or upcoming sprint, or Ready for refinement, by epic: the epics with work in it, and each one's issues and who they're assigned to. Turned off, its sprints aren't read.",
  },
  {
    area: "backlog",
    label: "Backlog",
    hint: "Opportunities that aren't in Jira yet, to sort, search and score, each with the insights that support it. They're kept in Mochi, on this computer. Turning it off hides them; they're kept.",
  },
  {
    area: "insights",
    label: "Insights",
    hint: "What users said and what the numbers show: quotes and datapoints, each supporting opportunities in the Backlog. Kept in Mochi, on this computer. Turning it off hides them; they're kept.",
  },
  {
    area: "watched",
    label: "Watched topics",
    hint: "Things to keep an eye on, with what to do if something happens or doesn't by a date. Mochi checks them every refresh. Turning it off hides them and stops the checks; the topics are kept.",
  },
  {
    area: "dashboard",
    label: "Dashboard",
    hint: "Your numbers, day by day or week by week, read from Amplitude, Sentry and BigQuery as your dashboard is set up. A refresh reads them once a day or week is complete. Turning it off stops reading them; what was read is kept.",
  },
];

/** What the DM setting does, and today's checks and their cost once there are some. */
function dmHint(every: SelfDmEvery, state: SelfDmState | null, areas: Area[]): string {
  const [projects, tasks] = [areas.includes("projects"), areas.includes("tasks")];
  const does = [
    tasks && "adds a task",
    areas.includes("watched") && "watches a topic",
    projects && "creates or changes a project",
    (projects || tasks) && `adds context to a ${projects && tasks ? "project or task" : projects ? "project" : "task"}`,
  ].filter(Boolean);
  const what = `Send yourself a Slack message with #mochi in it and Mochi does what it says: ${does.length ? `${does.join(", ")}, and anything else` : "anything"} its chat can do. It replies in the message's thread with what it did. Nothing else in your DM is read.`;
  if (every === "off" || !state) return what;
  if (state.lastError) return `${what} Last check failed: ${state.lastError}`;
  const today = state.day === localDate(new Date());
  return today && state.runs > 0 ? `${what} ${state.runs} checks today, $${state.usd.toFixed(2)}.` : what;
}

/** A length in whole minutes, saved once you leave the field or press Return. */
function MinutesInput({ label, value, onChange }: { label: string; value: number; onChange: (minutes: number) => void }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const commit = () => {
    // Left empty, it keeps the length it had.
    const minutes = text.trim() ? clampMinutes(Number(text), value) : value;
    setText(String(minutes));
    if (minutes !== value) onChange(minutes);
  };
  return (
    <span className="minutes-input">
      <input
        type="number"
        className="time-input"
        aria-label={`${label}, in minutes`}
        min={1}
        max={POMODORO_MAX_MIN}
        step={1}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
      />
      <span className="muted small">min</span>
    </span>
  );
}

/** One setting: its name and a line on what it does on the left, its control on the right. */
const SCOPE_LABEL: Record<string, string> = {
  global: "Everything",
  projects: "Projects",
  tasks: "Tasks",
  priority: "Priorities",
  plans: "Plans",
  writing: "Writing",
};

/** One learned lesson: where it applies, its text (click to reword, which makes it yours), and forget. */
function LessonRow({ lesson, projects, onChange }: { lesson: db.Lesson; projects: db.Project[]; onChange: () => void }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(lesson.text);
  const project = lesson.scope.startsWith("project:") ? projects.find((p) => `project:${p.channel_id}` === lesson.scope) : undefined;
  const scope = project ? projectName(project) : (SCOPE_LABEL[lesson.scope] ?? lesson.scope);
  const save = async () => {
    setEditing(false);
    if (text.trim() && text.trim() !== lesson.text) await db.saveLesson(lesson.id, text.trim());
    onChange();
  };
  return (
    <li className="small">
      <span className="lesson">
        <span className="lesson-scope">{scope}</span>
        {editing ? (
          <input
            className="lesson-edit"
            value={text}
            autoFocus
            onChange={(e) => setText(e.target.value)}
            onBlur={save}
            onKeyDown={(e) => {
              if (e.key === "Enter") save();
              if (e.key === "Escape") {
                setText(lesson.text);
                setEditing(false);
              }
            }}
          />
        ) : (
          <span className="lesson-text" onClick={() => setEditing(true)} title={lesson.origin === "user" ? "Yours" : `Learned from ${lesson.evidence.length} correction${lesson.evidence.length === 1 ? "" : "s"}`}>
            {lesson.text}
          </span>
        )}
      </span>
      <button
        className="icon-button"
        aria-label="Forget this"
        title="Forget this"
        onClick={async () => {
          await db.deleteLesson(lesson.id);
          onChange();
        }}
      >
        <CloseIcon />
      </button>
    </li>
  );
}

/** Settings > Release notes: the version you're on and what changed lately; older versions open on request. */
function ReleaseNotes() {
  const [version, setVersion] = useState<string | null>(null);
  const [older, setOlder] = useState(false);
  useEffect(() => {
    getVersion().then(setVersion, () => {});
  }, []);
  const date = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString([], { month: "short", day: "numeric" });
  // Notes for versions newer than this copy (written ahead of a release) wait until it's out.
  const newer = (a: string, b: string) => {
    const [x, y] = [a, b].map((v) => v.split(".").map(Number));
    for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
    return false;
  };
  const released = version ? RELEASE_NOTES.filter((r) => !newer(r.version, version)) : RELEASE_NOTES;
  const recent = released.slice(0, 3);
  const rest = released.slice(3);
  const Version = ({ r }: { r: (typeof RELEASE_NOTES)[number] }) => (
    <div className="release">
      <div className="release-head">
        <span className="setting-label">{r.version}</span>
        <span className="timestamp">{date(r.date)}</span>
        {r.version === version && <span className="timestamp">· you're on this one</span>}
      </div>
      <ul className="release-notes">
        {r.notes.map((n) => (
          <li key={n}>{n}</li>
        ))}
      </ul>
    </div>
  );
  return (
    <section className="settings-section">
      <h4>Release notes</h4>
      <div className="settings-group">
        <div className="setting-row stacked">
          {recent.map((r) => (
            <Version key={r.version} r={r} />
          ))}
          {rest.length > 0 && (
            <>
              <Reveal open={older}>
                {rest.map((r) => (
                  <Version key={r.version} r={r} />
                ))}
              </Reveal>
              <button className="link-button small more-link release-more" onClick={() => setOlder(!older)}>
                {older ? "Show fewer" : "Earlier versions"}
              </button>
            </>
          )}
        </div>
      </div>
    </section>
  );
}

/** About Artemis, the listening orb: what she hears, the permission, and how listening is going. */
function listeningHint(listening: ListeningState): ReactNode {
  if (listening.state === "unavailable") return "Artemis moves with the music playing on your Mac, which needs macOS 14.2 or later.";
  if (listening.state === "error") return `Artemis moves with the music playing on your Mac, but can't hear it right now (${listening.detail ?? "unknown error"}). She keeps trying.`;
  return (
    <>
      Artemis moves with whatever is playing on your Mac. macOS asks once to let Mochi hear it; it only measures the sound as it plays, and nothing is recorded or
      sent anywhere. If she stays still while music plays, allow Mochi under System Settings › Privacy &amp; Security › System Audio Recording.
    </>
  );
}

/**
 * The key that pairs Mochi's Firefox extension with this Mac (see src-tauri/src/capture.rs), to paste
 * in the extension's settings, with a button that copies it.
 */
function CaptureKeyRow() {
  const [key, setKey] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    db.getCaptureKey().then(setKey, () => {});
  }, []);
  return (
    <SettingRow
      label="Firefox extension"
      hint="Send to Mochi adds text you highlight in Firefox to Insights, with the page's link, and suggests its topic, area and opportunities. Paste this key in the extension's settings to pair it with Mochi. Mochi only takes what carries it, sent from this Mac."
      note={key ? <code className="capture-key">{key}</code> : null}
    >
      <button
        className="cta-ghost"
        disabled={!key}
        onClick={() => {
          if (!key) return;
          navigator.clipboard.writeText(key).then(
            () => {
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            },
            () => {},
          );
        }}
      >
        {copied ? "Copied" : "Copy key"}
      </button>
    </SettingRow>
  );
}

function SettingRow({ label, hint, note, children }: { label: string; hint?: ReactNode; note?: ReactNode; children: ReactNode }) {
  return (
    <div className="setting-row">
      <div className="setting-text">
        <span className="setting-label">
          {label}
          {hint && <InfoTip label={`About ${label}`}>{hint}</InfoTip>}
        </span>
        {/* A line of gray text under the label, always shown (the hint is on hover). */}
        {note && <span className="setting-note">{note}</span>}
      </div>
      <div className="setting-control">{children}</div>
    </div>
  );
}

/**
 * What Mochi keeps and for how long, and deleting all of it: its database, drafts and code copies,
 * the Claude Code transcripts of its runs and chats, and the saved Jira token. Mochi then restarts
 * empty. A second click confirms, since it can't be undone.
 */
function YourData() {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const kept = `Mochi keeps its refresh log for ${db.KEEP_DAYS.refreshLog} days, your corrections for ${db.KEEP_DAYS.feedback}, past calendar days for ${db.KEEP_DAYS.calendar}, and cached Jira and check results for ${db.KEEP_DAYS.cache}. Background runs' Claude transcripts are deleted when each run ends. Your tasks, projects, backlog and insights stay until you delete them.`;
  const deleteAll = async () => {
    setBusy(true);
    setError(null);
    try {
      const jiraEmail = (await jiraSettings().catch(() => null))?.email ?? null;
      localStorage.clear();
      await db.closeDb().catch(() => {});
      await invoke("delete_all_data", { jiraEmail });
    } catch (e) {
      setError((e as Error).message ?? String(e));
      setBusy(false);
    }
  };
  return (
    <section className="settings-section">
      <h4>Your data</h4>
      <div className="settings-group">
        <SettingRow label="Kept for" note={kept}>
          <span />
        </SettingRow>
        <SettingRow
          label="Delete all of Mochi's data"
          note={confirming ? "This deletes everything Mochi keeps on this computer, its chats' transcripts and your saved Jira token, then restarts Mochi. It can't be undone." : undefined}
        >
          {confirming ? (
            <span className="action-buttons">
              <button className="cta-ghost" disabled={busy} onClick={() => setConfirming(false)}>
                Cancel
              </button>
              <button className="cta-primary" disabled={busy} onClick={deleteAll}>
                {busy ? <Spinner /> : "Delete everything"}
              </button>
            </span>
          ) : (
            <button className="cta-ghost" onClick={() => setConfirming(true)}>
              Delete…
            </button>
          )}
        </SettingRow>
        {error && <div className="setting-row error small">Couldn't delete it all: {error}</div>}
      </div>
    </section>
  );
}

/** A Jira site the app has already seen (in an epic's link), to start the Site field with. */
async function knownJiraSite(): Promise<string> {
  const sprints = await db.getSprintEpics().catch(() => ({}));
  const link = Object.values(sprints)
    .flatMap((s) => s.epics)
    .map((e) => e.link)
    .find((l): l is string => !!l && !!siteOrigin(l));
  return link ? siteOrigin(link)!.replace("https://", "") : "";
}

/**
 * Sharing the backlog (see backlogShare.ts): the Slack channel teammates' suggestions are posted to,
 * the form's link for the page's Suggest button, and the page's name, which Mochi hands to the user's
 * publish script along with the page's folder. Without a script, the page is only written to disk.
 */
function BacklogSharing() {
  const [channel, setChannel] = useState("");
  const [form, setForm] = useState("");
  const [name, setName] = useState("");
  const [where, setWhere] = useState<{ site: string; script: string; found: boolean } | null>(null);
  const [suggest, setSuggest] = useState(parseSuggestState(null));
  const [page, setPage] = useState(parsePageState(null));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const version = useSyncExternalStore(dataVersion.subscribe, dataVersion.get);
  useEffect(() => {
    (async () => {
      const [c, f, n, ss, ps] = await Promise.all([SUGGEST_CHANNEL_SETTING, SUGGEST_FORM_SETTING, PAGE_NAME_SETTING, SUGGEST_STATE_SETTING, PAGE_STATE_SETTING].map((k) => db.getSetting(k)));
      setChannel((v) => v || (c ?? ""));
      setForm((v) => v || (f ?? ""));
      setName((v) => v || (n ?? ""));
      setSuggest(parseSuggestState(ss));
      setPage(parsePageState(ps));
      const [site, script, found] = await invoke<[string, string, boolean]>("backlog_page_script");
      setWhere({ site, script, found });
    })().catch(() => {});
  }, [version]);
  const keep = (key: string, value: string) => db.setSetting(key, value.trim()).catch(() => {});
  const channelOk = !channel.trim() || !!slackChannel(channel);
  const formOk = !form.trim() || !!httpsLink(form);
  const nameOk = !name.trim() || pageNameOk(name.trim());
  const publish = async () => {
    setBusy(true);
    setError(null);
    try {
      await publishBacklogPage(true);
    } catch (e) {
      setError(failure(e));
    } finally {
      setBusy(false);
    }
  };
  const pageNote = !nameOk
    ? <span className="setting-note-error">Lowercase letters, digits and single hyphens, 3 to 49 of them.</span>
    : error || page.error
      ? <span className="setting-note-error">{error ?? page.error}</span>
      : where && !where.found
        ? `Mochi writes the page to ${where.site}. To publish it, add a script at ${where.script}: it's run with that folder and this name.`
        : page.at
          ? `Published ${ago(page.at)}, when the backlog has changed.`
          : "Published when the backlog changes, at most every half hour.";
  return (
    <section className="settings-section">
      <h4>Share the backlog</h4>
      <div className="settings-group">
        <SettingRow
          label="Suggestions channel"
          hint="Make a Slack workflow with a form (a title, a summary and the problem it solves) that posts each answer to a channel, with who submitted it. Mochi reads the channel every 15 minutes and adds each suggestion to the top of the backlog as Not reviewed."
          note={!channelOk ? <span className="setting-note-error">Paste the channel's link, or its #name.</span> : suggest.lastError ? <span className="setting-note-error">{suggest.lastError}</span> : undefined}
        >
          <input
            className="time-input setting-text-input"
            aria-label="Suggestions channel"
            placeholder="#backlog-ideas or its link"
            spellCheck={false}
            value={channel}
            onChange={(e) => setChannel(e.target.value)}
            onBlur={() => channelOk && keep(SUGGEST_CHANNEL_SETTING, channel)}
          />
        </SettingRow>
        <SettingRow label="Form link" hint="The Slack workflow's link, for the page's Suggest an item button." note={!formOk ? <span className="setting-note-error">An https link.</span> : undefined}>
          <input
            className="time-input setting-text-input"
            aria-label="Form link"
            placeholder="https://slack.com/shortcuts/…"
            spellCheck={false}
            value={form}
            onChange={(e) => setForm(e.target.value)}
            onBlur={() => formOk && keep(SUGGEST_FORM_SETTING, form)}
          />
        </SettingRow>
        <SettingRow label="Page" hint="A read-only page of the open backlog: each opportunity's summary, problem, work type, size, score and who suggested it. Its notes stay in Mochi." note={pageNote}>
          <input
            className="time-input setting-text-input"
            aria-label="Page name"
            placeholder="team-backlog"
            spellCheck={false}
            value={name}
            onChange={(e) => setName(e.target.value)}
            onBlur={() => nameOk && keep(PAGE_NAME_SETTING, name)}
          />
          <button className="cta-ghost" onClick={publish} disabled={busy || !name.trim() || !nameOk}>
            Publish now
          </button>
        </SettingRow>
      </div>
    </section>
  );
}

/** What went wrong, from an Error or the app's own message. */
const failure = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * Mochi's own connection to Jira (see jira.ts): the site, the Atlassian account's email and an API
 * token, which is kept in the Keychain. With all three, the Epics area reads Jira itself, and the
 * changes applied from its chats are made the same way, rather than through Claude.
 */
function JiraConnection() {
  const [site, setSite] = useState("");
  const [email, setEmail] = useState("");
  const [token, setToken] = useState("");
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [check, setCheck] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => {
    (async () => {
      const s = await jiraSettings();
      setSite(s.site || (await knownJiraSite()));
      setEmail(s.email);
      setSaved(await hasJiraToken(s.email));
    })();
  }, []);
  const ready = !!siteOrigin(site) && email.includes("@");
  // The site and email aren't secret: kept as they're typed. A token is kept per email.
  const keep = async () => {
    if (!ready) return;
    await saveJiraSettings({ site, email });
    setSaved(await hasJiraToken(email));
  };
  const test = async () => {
    setBusy(true);
    try {
      const jira = await jiraConnection();
      if (!jira) throw new Error("Add the site, your email and a token first.");
      setCheck({ ok: true, text: `Connected as ${await jiraWhoAmI(jira)}. The Epics tab reads Jira itself.` });
    } catch (e) {
      setCheck({ ok: false, text: failure(e) });
    } finally {
      setBusy(false);
    }
  };
  const save = async () => {
    if (busy || !ready || !token.trim()) return;
    setBusy(true);
    try {
      await saveJiraSettings({ site, email, token });
      setToken("");
      setSaved(true);
    } catch (e) {
      setCheck({ ok: false, text: failure(e) });
      setBusy(false);
      return;
    }
    await test();
  };
  const remove = async () => {
    setBusy(true);
    try {
      await forgetJiraToken(email);
      setSaved(false);
      setCheck(null);
    } catch (e) {
      setCheck({ ok: false, text: failure(e) });
    } finally {
      setBusy(false);
    }
  };
  const tokenNote = check ? (
    <span className={check.ok ? undefined : "setting-note-error"}>{check.text}</span>
  ) : saved ? (
    "Kept in your Keychain."
  ) : (
    <>
      Make one at{" "}
      <button className="link-button small" onClick={() => openUrl(API_TOKENS_URL)}>
        id.atlassian.com
      </button>
      , with as short an expiry as you can.
    </>
  );
  return (
    <section className="settings-section">
      <h4>Jira</h4>
      <div className="settings-group">
        <SettingRow label="Site" hint="Your Jira Cloud address.">
          <input
            className="time-input setting-text-input"
            aria-label="Jira site"
            placeholder="your-site.atlassian.net"
            spellCheck={false}
            value={site}
            onChange={(e) => setSite(e.target.value)}
            onBlur={keep}
          />
        </SettingRow>
        <SettingRow label="Email" hint="The email you sign in to Atlassian with.">
          <input
            type="email"
            className="time-input setting-text-input"
            aria-label="Atlassian email"
            spellCheck={false}
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              setCheck(null);
            }}
            onBlur={keep}
          />
        </SettingRow>
        <SettingRow
          label="API token"
          hint="With a site, email and token, Mochi reads the Epics tab straight from Jira, and makes the changes you apply from its chats there too: in a moment, and without a Claude run. Without them, Claude reads Jira through its connector. The token stays in your Keychain."
          note={tokenNote}
        >
          {saved ? (
            <>
              <button className="cta-ghost" onClick={test} disabled={busy}>
                Test
              </button>
              <button className="cta-ghost" onClick={remove} disabled={busy}>
                Remove
              </button>
            </>
          ) : (
            <>
              <input
                type="password"
                className="time-input setting-text-input short"
                aria-label="Jira API token"
                placeholder="Paste a token"
                autoComplete="off"
                spellCheck={false}
                value={token}
                onChange={(e) => setToken(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && save()}
              />
              <button className="cta-ghost" onClick={save} disabled={busy || !ready || !token.trim()}>
                Save
              </button>
            </>
          )}
        </SettingRow>
      </div>
    </section>
  );
}

/**
 * One project: shown or hidden, its channels, and (opened with Repos) the repos Orb reads for it
 * and a way to merge it into another project.
 */
function ProjectRow({ project, others, onSaved }: { project: db.Project; others: db.Project[]; onSaved: () => void }) {
  const [open, setOpen] = useState(false);
  const [local, setLocal] = useState(project.local_repos.join("\n"));
  const [gh, setGh] = useState(project.gh_repos.join("\n"));
  const dirty = local !== project.local_repos.join("\n") || gh !== project.gh_repos.join("\n");
  const repoCount = project.local_repos.length + project.gh_repos.length;

  return (
    <div className={`settings-project${project.hidden ? " hidden" : ""}`}>
      <div className="settings-project-head">
        <div className="settings-project-name">
          <span>{projectName(project)}</span>
          {project.state === "suggested" && <span className="chip">Suggested</span>}
        </div>
        <button className={`filter-select${open ? " open" : ""}`} onClick={() => setOpen(!open)} aria-expanded={open}>
          {repoCount ? `Repos · ${repoCount}` : "Repos"}
          <svg className="filter-chevron" width="8" height="8" viewBox="0 0 8 8" aria-hidden>
            <path d="M1.5 3 4 5.5 6.5 3" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
        <Switch
          label={`Show ${projectName(project)}`}
          checked={!project.hidden}
          onChange={async (on) => {
            await db.updateProjectConfig(project.channel_id, { hidden: !on, local_repos: project.local_repos, gh_repos: project.gh_repos });
            onSaved();
          }}
        />
      </div>
      <div className="settings-project-channels">
        {activeChannels(project).map((c) => (
          <span key={c.channel_id} className="chip">
            {channelLabel(c)}
            {c.role === "related" && (
              <button
                className="chip-remove"
                aria-label={`Unlink ${channelLabel(c)} from this project`}
                onClick={async () => {
                  await db.unlinkChannel(c.channel_id, project.channel_id);
                  onSaved();
                  recordCorrection(
                    { kind: "channel_unlink", subject: "project", subject_id: project.channel_id, project_id: project.channel_id, before: { channel: c.name, project: projectName(project) } },
                    label.unlink(c.name),
                  );
                }}
              >
                <CloseIcon size={7} />
              </button>
            )}
          </span>
        ))}
        {project.shared_channels.map((c) => (
          <span key={c.channel_id} className="chip" title="Shared with the project that owns it">
            {channelLabel(c)} (shared)
            <button
              className="chip-remove"
              aria-label={`Stop reading ${channelLabel(c)} in this project`}
              onClick={async () => {
                await db.unshareChannel(project.channel_id, c.channel_id);
                onSaved();
              }}
            >
              <CloseIcon size={7} />
            </button>
          </span>
        ))}
        {activeEpics(project).map((e) => (
          <span key={e.epic_key} className="chip" title={e.title}>
            {e.epic_key}
            <button
              className="chip-remove"
              aria-label={`Unlink ${e.epic_key} from this project`}
              onClick={async () => {
                await db.unlinkEpic(project.channel_id, e.epic_key);
                onSaved();
              }}
            >
              <CloseIcon size={7} />
            </button>
          </span>
        ))}
      </div>
      <Reveal open={open}>
        <div className="settings-project-body">
          <label className="field">
            <span className="field-label">Local repos</span>
            <textarea rows={2} value={local} onChange={(e) => setLocal(e.target.value)} placeholder="/Users/you/repo, one per line" />
          </label>
          <label className="field">
            <span className="field-label">GitHub repos</span>
            <textarea rows={2} value={gh} onChange={(e) => setGh(e.target.value)} placeholder="owner/repo, one per line" />
          </label>
          <div className="settings-project-actions">
            {others.length > 0 ? (
              <select
                className="filter-select"
                value=""
                aria-label="Merge into another project"
                onChange={async (e) => {
                  if (!e.target.value) return;
                  await db.mergeProject(project.channel_id, e.target.value);
                  onSaved();
                }}
              >
                <option value="">Merge into…</option>
                {others.map((o) => (
                  <option key={o.channel_id} value={o.channel_id}>
                    {projectName(o)}
                  </option>
                ))}
              </select>
            ) : (
              <span />
            )}
            <button
              className="cta-primary"
              disabled={!dirty}
              onClick={async () => {
                await db.updateProjectConfig(project.channel_id, { hidden: project.hidden, local_repos: lines(local), gh_repos: lines(gh) });
                onSaved();
              }}
            >
              Save repos
            </button>
          </div>
        </div>
      </Reveal>
    </div>
  );
}

export function Settings({
  showLearnings = false,
  onOpenSetup,
  onSimulateOnboarding,
  projects,
  theme,
  onThemeChange,
  orbLook,
  onOrbLookChange,
  onClose,
  onSaved,
}: {
  /** Opens the setup checklist, to check Claude Code and the connectors again. */
  onOpenSetup: () => void;
  /** Walks through onboarding's screens with made-up results, to see them; changes nothing. */
  onSimulateOnboarding: () => void;
  projects: db.Project[];
  theme: Theme;
  onThemeChange: (t: Theme) => void;
  orbLook: OrbLook;
  onOrbLookChange: (look: OrbLook) => void;
  onClose: () => void;
  onSaved: () => void;
  /** Opened from the Mochi chat's View learnings: scrolled to what Mochi knows and has learned, unfolded. */
  showLearnings?: boolean;
}) {
  const listening = useListeningStatus();
  const pomodoro = usePomodoroSettings();
  const areas = useAreasOn();
  const connectors = useProjectConnectors();
  const direct = useJiraDirect();
  // With Projects off without Jira and GitHub, or Epics off without Jira (Claude's or Mochi's own; as
  // Settings opens, or once you turn one off), check them, so its switch can be turned on as soon as they're set up (it's left
  // off until they are). A check from the last few minutes stands: each costs a turn. Check setup
  // checks again whenever you ask.
  const needsCheck = () =>
    ((!areaOn("projects") && !projectConnectorsReady()) || (!areaOn("epics") && !projectConnectors()?.jira && !jiraDirect())) && !projectConnectorsRecent(projectConnectors());
  const [checkingConnectors, setCheckingConnectors] = useState(needsCheck);
  const [connectorCheckFailed, setConnectorCheckFailed] = useState(false);
  const projectsShown = areas.includes("projects");
  const epicsShown = areas.includes("epics");
  useEffect(() => {
    if (!needsCheck()) {
      setCheckingConnectors(false);
      return;
    }
    let live = true;
    setCheckingConnectors(true);
    setConnectorCheckFailed(false);
    checkProjectConnectors()
      .then((c) => {
        if (!live) return;
        if (c) saveProjectConnectors(c);
        else setConnectorCheckFailed(true);
      })
      .catch(() => live && setConnectorCheckFailed(true))
      .finally(() => live && setCheckingConnectors(false));
    return () => {
      live = false;
    };
  }, [projectsShown, epicsShown]);
  /** Settings' switch for an area (see AREA_ROWS). */
  const areaRow = ({ area, label, hint }: (typeof AREA_ROWS)[number]) => {
    const on = areas.includes(area);
    // Projects needs Jira and GitHub, and Epics Jira: neither can be turned on until they're set up.
    const check = { on, connectors, checking: checkingConnectors, checkFailed: connectorCheckFailed, direct };
    const gate = area === "projects" ? projectsGate(check) : area === "epics" ? epicsGate(check) : null;
    const blocked = !!gate?.blocked;
    const note =
      area !== "projects" && area !== "epics" ? undefined : (
        <>
          {area === "projects" ? "Requires connection to Jira and GitHub." : "Requires connection to Jira: Atlassian Rovo, or Jira below."}
          {gate?.why && ` ${gate.why}`}
          {blocked && !checkingConnectors && (
            <>
              {" "}
              <button className="link-button small" onClick={onOpenSetup}>
                Check setup
              </button>
            </>
          )}
        </>
      );
    return (
      <SettingRow key={area} label={label} hint={hint} note={note}>
        {/* The last area on stays on. */}
        <Switch label={label} checked={on} disabled={blocked || (on && areas.length === 1)} onChange={(v) => setAreaOn(area, v)} />
      </SettingRow>
    );
  };
  const [time, setTime] = useState("07:30");
  const [weekdaysOnly, setWeekdaysOnly] = useState(true);
  const [whyLevel, setWhyLevel] = useState<WhyLevel>(loadWhyLevel);
  const [model, setModel] = useState("opus");
  const [dmEvery, setDmEvery] = useState<SelfDmEvery>(SELF_DM_DEFAULT);
  const [dmState, setDmState] = useState<SelfDmState | null>(null);
  const [log, setLog] = useState<db.LogEntry[]>([]);
  const [discovering, setDiscovering] = useState(false);
  const [showLog, setShowLog] = useState(false);
  const [notes, setNotes] = useState<string[]>([]);
  const [lessons, setLessons] = useState<db.Lesson[]>([]);
  const [lessonsOpen, setLessonsOpen] = useState(showLearnings);
  const learnings = useRef<HTMLDivElement>(null);
  // Once what Mochi knows has loaded, bring it into view.
  useEffect(() => {
    if (showLearnings && (notes.length || lessons.length)) learnings.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, [showLearnings, notes.length > 0 || lessons.length > 0]);
  const reloadLessons = () => db.listLessons().then(setLessons, () => {});

  useEffect(() => {
    (async () => {
      setTime((await db.getSetting("refresh_time")) ?? "07:30");
      setWeekdaysOnly(((await db.getSetting("weekdays_only")) ?? "1") === "1");
      setModel((await db.getSetting("model")) ?? "opus");
      setDmEvery(selfDmEvery(await db.getSetting("self_dm_every")));
      setDmState(parseSelfDmState(await db.getSetting("self_dm_state")));
      setNotes(await db.getNotes());
      reloadLessons();
      setLog(await db.recentLog(30));
    })();
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const weekCost = log
    .filter((l) => Date.now() - new Date(l.started_at).getTime() < 7 * 86_400_000)
    .reduce((sum, l) => sum + (l.cost_usd ?? 0), 0);

  const shown = projects.filter((p) => p.state !== "merged");
  // Rendered into <body> so nothing on the page can clip or offset it.
  return createPortal(
    <div className="modal-backdrop plan-modal-backdrop" onClick={onClose}>
      <div className="modal settings-modal" role="dialog" aria-label="Settings" onClick={(e) => e.stopPropagation()}>
        <header className="settings-head">
          <h2>Settings</h2>
          <button className="icon-button" onClick={onClose} title="Close" aria-label="Close">
            <CloseIcon />
          </button>
        </header>

        <div className="settings-scroll">
          <section className="settings-section">
            <h4>Morning refresh</h4>
            <div className="settings-group">
              <SettingRow label="Refresh at" hint="Mochi reads your channels, inbox and calendar then, and on launch if it missed it.">
                <input
                  type="time"
                  className="time-input"
                  value={time}
                  onChange={async (e) => {
                    setTime(e.target.value);
                    await db.setSetting("refresh_time", e.target.value);
                  }}
                />
              </SettingRow>
              <SettingRow label="Weekdays only" hint="Skip the morning refresh on Saturday and Sunday.">
                <Switch
                  label="Weekdays only"
                  checked={weekdaysOnly}
                  onChange={async (on) => {
                    setWeekdaysOnly(on);
                    await db.setSetting("weekdays_only", on ? "1" : "0");
                  }}
                />
              </SettingRow>
            </div>
          </section>

          <section className="settings-section">
            <h4>Look</h4>
            <div className="settings-group">
              <SettingRow label="Appearance">
                <Segmented
                  label="Appearance"
                  value={theme}
                  onChange={onThemeChange}
                  options={[
                    { value: "system", label: "Match macOS" },
                    { value: "light", label: "Light" },
                    { value: "dark", label: "Dark" },
                  ]}
                />
              </SettingRow>
              <SettingRow label="Visualizer" hint={orbLook === "frost" ? listeningHint(listening) : undefined}>
                <LookPicker value={orbLook} onChange={onOrbLookChange} />
              </SettingRow>
            </div>
          </section>

          <section className="settings-section">
            <h4>Features</h4>
            <div className="settings-group">{AREA_ROWS.filter(({ area }) => !DANGER_ZONE.includes(area)).map(areaRow)}</div>
            <div className="danger-zone-head">
              <h5>Danger zone</h5>
              <p>
                These were configured in a highly personalized way. They aren't tested for other users and may require forking and customizing the repo. I'm not even sure what will happen if
                you activate them.
              </p>
            </div>
            <div className="settings-group danger-zone">{AREA_ROWS.filter(({ area }) => DANGER_ZONE.includes(area)).map(areaRow)}</div>
          </section>

          <JiraConnection />

          {areas.includes("backlog") && <BacklogSharing />}

          <section className="settings-section">
            <h4>Pomodoro</h4>
            <div className="settings-group">
              <SettingRow label="Pomodoro timer" hint="A focus timer above the calendar: a focus session, then a break, over and over. Start it from the timer each day. The block you're in shows on the calendar.">
                <Switch label="Pomodoro timer" checked={pomodoro.on} onChange={(on) => setPomodoroSettings({ on })} />
              </SettingRow>
              <SettingRow label="Focus session" hint="How long each focus session lasts. Changing it starts the series over.">
                <MinutesInput label="Focus session" value={pomodoro.focusMin} onChange={(focusMin) => setPomodoroSettings({ focusMin })} />
              </SettingRow>
              <SettingRow label="Break" hint="How long each break lasts. Changing it starts the series over.">
                <MinutesInput label="Break" value={pomodoro.breakMin} onChange={(breakMin) => setPomodoroSettings({ breakMin })} />
              </SettingRow>
            </div>
          </section>

          <section className="settings-section">
            <h4>Ambient sound</h4>
            <div className="settings-group">
              <div className="setting-row stacked">
                <span className="setting-label">
                  Sound
                  <InfoTip label="About Sound">
                    A looping recording or noise to play while you work. Some come in versions, like the ocean close by or far off. While one is picked, its name sits at the bottom right: point at it for these controls, or click it to play or pause. Binaurals are binaural beats: two tones a few hertz apart, one in each ear, played quietly under the sound. Through headphones you hear the difference as a slow pulse.
                  </InfoTip>
                </span>
                <AmbientControls credit />
              </div>
            </div>
          </section>

          <section className="settings-section">
            <h4>Claude</h4>
            <div className="settings-group">
              <SettingRow label="Model" hint={model === "opus" ? "Most accurate reads of your channels and tasks." : "Cheaper and faster, a little less careful."}>
                <Segmented
                  label="Model"
                  value={model}
                  onChange={async (m) => {
                    setModel(m);
                    await db.setSetting("model", m);
                  }}
                  options={[
                    { value: "opus", label: "Opus" },
                    { value: "sonnet", label: "Sonnet" },
                  ]}
                />
              </SettingRow>
              <SettingRow label="Tasks from your Slack DM" hint={dmHint(dmEvery, dmState, areas)}>
                <Segmented
                  label="Tasks from your Slack DM"
                  value={dmEvery}
                  onChange={async (every) => {
                    setDmEvery(every);
                    await db.setSetting("self_dm_every", every);
                  }}
                  options={[
                    { value: "300", label: "Every 5 minutes" },
                    { value: "off", label: "Off" },
                  ]}
                />
              </SettingRow>
              <SettingRow
                label="Ask why after a change"
                hint="After you change a task or project, Mochi can ask why, so it learns the reason."
              >
                <Segmented
                  label="Ask why after a change"
                  value={whyLevel}
                  onChange={(level) => {
                    setWhyLevel(level);
                    saveWhyLevel(level);
                  }}
                  options={[
                    { value: "always", label: "Always" },
                    { value: "less", label: "Less often" },
                    { value: "rarely", label: "Rarely" },
                    { value: "never", label: "Never" },
                  ]}
                />
              </SettingRow>
              {/* Everything Mochi has learned, in one list: what you told the chat, then the lessons from your corrections. */}
              {notes.length + lessons.length > 0 && (
                <div className="setting-row stacked" ref={learnings}>
                  {/* The (?) sits between the label and the arrow, outside the toggle: a button can't hold another control. */}
                  <div className="setting-text setting-label learned-toggle">
                    <button className="setting-toggle" onClick={() => setLessonsOpen(!lessonsOpen)} aria-expanded={lessonsOpen}>
                      What Mochi has learned <span className="timestamp">{notes.length + lessons.length}</span>
                    </button>
                    <InfoTip label="About What Mochi has learned">
                      What you told the chat and lessons from your corrections, used in every refresh, plan and message. Click a lesson to reword it.
                    </InfoTip>
                    <button className="setting-toggle" tabIndex={-1} aria-hidden onClick={() => setLessonsOpen(!lessonsOpen)}>
                      <svg className={`disclosure${lessonsOpen ? " open" : ""}`} width="10" height="10" viewBox="0 0 10 10" aria-hidden>
                        <path d="M3.5 2 6.5 5 3.5 8" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    </button>
                  </div>
                  <Reveal open={lessonsOpen}>
                    <ul className="notes-list">
                      {notes.map((note, i) => (
                        <li key={`note-${i}`} className="small">
                          <span className="lesson">
                            <span className="lesson-scope">You said</span>
                            <span className="lesson-text" style={{ cursor: "default" }}>{note}</span>
                          </span>
                          <button
                            className="icon-button"
                            aria-label="Forget this"
                            title="Forget this"
                            onClick={async () => {
                              const next = notes.filter((_, j) => j !== i);
                              setNotes(next);
                              setStandingNotes(next);
                              await db.saveNotes(next);
                            }}
                          >
                            <CloseIcon />
                          </button>
                        </li>
                      ))}
                      {lessons.map((l) => (
                        <LessonRow key={l.id} lesson={l} projects={projects} onChange={reloadLessons} />
                      ))}
                    </ul>
                  </Reveal>
                </div>
              )}
              {areas.includes("insights") && <CaptureKeyRow />}
              <SettingRow label="Setup" hint="Check Claude Code and your connectors to Slack, Gmail, Calendar and Jira.">
                <button className="cta-ghost" onClick={onOpenSetup}>
                  Check setup
                </button>
              </SettingRow>
            </div>
          </section>

          <ReleaseNotes />

          {/* Only while Projects is on. */}
          {areas.includes("projects") && (
          <section className="settings-section">
            <div className="settings-section-head">
              <h4>Projects</h4>
              <button
                className="cta-ghost"
                disabled={discovering}
                onClick={async () => {
                  setDiscovering(true);
                  await discoverProjects().catch(() => {});
                  setDiscovering(false);
                  onSaved();
                }}
              >
                {discovering ? (
                  <span title="Finding projects…" aria-label="Finding projects">
                    <Spinner />
                  </span>
                ) : (
                  "Find projects"
                )}
              </button>
            </div>
            <div className="settings-group">
              {shown.length === 0 && <div className="setting-row muted small">No projects yet. Find projects to look for your #tmp channels and your Jira epics.</div>}
              {shown.map((p) => (
                <ProjectRow
                  key={`${p.channel_id}:${p.hidden}:${p.local_repos}:${p.gh_repos}`}
                  project={p}
                  others={projects.filter((o) => o.channel_id !== p.channel_id && o.state === "tracked")}
                  onSaved={onSaved}
                />
              ))}
            </div>
          </section>
          )}

          <section className="settings-section">
            <button className="settings-section-head settings-toggle" onClick={() => setShowLog(!showLog)} aria-expanded={showLog}>
              <h4>Recent refreshes</h4>
              <span className="timestamp small">${weekCost.toFixed(2)} in the last 7 days</span>
              <svg className={`filter-chevron${showLog ? " up" : ""}`} width="8" height="8" viewBox="0 0 8 8" aria-hidden>
                <path d="M1.5 3 4 5.5 6.5 3" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
            <Reveal open={showLog}>
              <div className="settings-group">
                {log.length === 0 && <div className="setting-row muted small">Nothing yet.</div>}
                {log.map((l) => (
                  <div key={l.id} className="log-row small">
                    <span className={`log-dot ${l.status}`} aria-label={l.status} />
                    <span className="log-job">
                      {l.job}
                      {l.scope && <span className="muted"> · {projects.find((p) => p.channel_id === l.scope)?.name ?? l.scope}</span>}
                      {l.error && <span className="log-error">{l.error}</span>}
                    </span>
                    <span className="timestamp">{l.cost_usd != null && `$${l.cost_usd.toFixed(2)}`}</span>
                    <span className="timestamp log-time">{ago(l.started_at)}</span>
                  </div>
                ))}
              </div>
            </Reveal>
          </section>

          <YourData />

          {/* For working on setup; hidden in released builds. */}
          {import.meta.env.DEV && (
          <section className="settings-section">
            <div className="settings-group">
              <SettingRow label="Simulate onboarding" hint="Walk through the first-run screens as a new user sees them: each step missing in turn, then passing. Nothing is installed or changed.">
                <button className="cta-ghost" onClick={onSimulateOnboarding}>
                  Simulate
                </button>
              </SettingRow>
            </div>
          </section>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
