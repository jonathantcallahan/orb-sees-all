/**
 * The first-run check: is everything the app depends on in place? Claude Code installed, signed in
 * with a claude.ai account (only that login brings the claude.ai connectors), and the connectors
 * connected. The checks themselves are cheap: `claude auth status` costs nothing, and one tiny
 * headless run reports every connector's state in its first (init) line.
 */
import { runCli, runCliStreaming, type CliRunner, type StreamingCliRunner } from "./cli";

export type ConnectorState = "connected" | "needs_auth" | "pending" | "failed" | "missing";

export interface ConnectorCheck {
  id: string;
  label: string;
  /** What the app uses it for. */
  purpose: string;
  required: boolean;
  state: ConnectorState;
  /** Claude Code's own word for a state the app doesn't know, e.g. "disabled". */
  rawStatus?: string;
}

export interface SetupReport {
  /** Each check is null until it has run; a check runs only when the ones before it pass. */
  claude: { ok: boolean; version?: string } | null;
  login: { ok: boolean; method?: string; email?: string } | null;
  connectors: ConnectorCheck[] | null;
  /**
   * The probe saw no claude.ai connectors and Claude Code isn't signed in with a Claude account, so
   * it may be on an API key or a gateway token. (A gateway in settings.json shows as a token login,
   * though the app's runs switch the gateway off and use a claude.ai login underneath if there is
   * one.) Signed in with a Claude account and seeing none just means none are added yet: that's the
   * connectors step, every one marked to add, not a sign-in problem.
   */
  noClaudeAi?: boolean;
  /** Set when the probe couldn't run, e.g. Claude Code failed to start. */
  probeError?: string;
  gh: { ok: boolean } | null;
}

/**
 * The connectors the app uses, matched against Claude Code's MCP server names. Keep this in step with
 * the tool lists in claude.ts: a connector whose tools the runs use belongs here, so setup can say
 * what to connect and why.
 */
export const CONNECTORS: { id: string; label: string; purpose: string; required: boolean; /** Its MCP server name in Claude Code. */ server: string }[] = [
  { id: "slack", label: "Slack", purpose: "Projects, tasks, replies and news", required: true, server: "claude.ai Slack" },
  { id: "gmail", label: "Gmail", purpose: "Email tasks and replies", required: true, server: "claude.ai Gmail" },
  { id: "calendar", label: "Google Calendar", purpose: "Today's meetings, prep and finding times", required: true, server: "claude.ai Google Calendar" },
  { id: "drive", label: "Google Drive", purpose: "Finding docs, and creating the ones you approve", required: false, server: "claude.ai Google Drive" },
  { id: "docs", label: "Google Docs", purpose: "Reading docs linked in your work", required: false, server: "claude.ai Google Docs" },
  { id: "sheets", label: "Google Sheets", purpose: "Reading sheets linked in your work", required: false, server: "claude.ai Google Sheets" },
  { id: "slides", label: "Google Slides", purpose: "Reading decks linked in your work", required: false, server: "claude.ai Google Slides" },
  { id: "claude_docs", label: "Claude Docs", purpose: "Reading docs people share from Claude", required: false, server: "claude.ai Claude Docs" },
  { id: "zoom", label: "Zoom", purpose: "Meeting summaries, and your action items in them", required: false, server: "claude.ai Zoom for Claude" },
  { id: "granola", label: "Granola", purpose: "Meeting notes, for project updates and your action items", required: false, server: "claude.ai Granola" },
  { id: "amplitude", label: "Amplitude", purpose: "Product analytics for planning", required: false, server: "claude.ai Amplitude" },
  { id: "jira", label: "Atlassian Rovo", purpose: "Jira tickets and epics, and requirements docs in Confluence", required: false, server: "claude.ai Atlassian Rovo" },
];

/** The "init" line of a stream-json transcript: the session's tools and MCP servers. */
export function findInit(stdout: string): { mcp_servers?: { name: string; status: string }[] } | null {
  for (const line of stdout.split("\n")) {
    try {
      const obj = JSON.parse(line);
      if (obj?.type === "system" && obj.subtype === "init") return obj;
    } catch {
      // Not JSON; keep looking.
    }
  }
  return null;
}

/** Each connector the app uses and its state, from the init line's MCP server list. */
export function connectorChecks(servers: { name: string; status: string }[]): ConnectorCheck[] {
  return CONNECTORS.map(({ server, ...c }) => {
    const status = servers.find((s) => s.name === server)?.status;
    const state: ConnectorState =
      status === "connected"
        ? "connected"
        : status === "needs-auth"
          ? "needs_auth"
          : status === "pending"
            ? "pending"
            : status
              ? "failed"
              : "missing";
    return { ...c, state, ...(state === "failed" ? { rawStatus: status } : {}) };
  });
}

/** Ready when Claude Code is signed in and every required connector is connected. */
export function isReady(r: SetupReport): boolean {
  return !!r.claude?.ok && !!r.login?.ok && !!r.connectors?.every((c) => !c.required || c.state === "connected");
}

/** The same settings override as the refresh jobs: a gateway login would hide the connectors. */
const USE_CLAUDE_AI_LOGIN = JSON.stringify({ env: { ANTHROPIC_BASE_URL: "", ANTHROPIC_AUTH_TOKEN: "" } });

/** How long setup's one-turn probe may take (see runSetupChecks). */
export const PROBE_LIMITS = { idleSecs: 90, totalSecs: 120 };

/** The probe's prompt, on stdin like every run's (Rust takes no prompt on the command line). */
const PROBE_INPUT = { stdin: "Reply with OK." };

const PROBE_ARGS = [
  "-p",
  "--output-format",
  "stream-json",
  "--verbose",
  "--settings",
  USE_CLAUDE_AI_LOGIN,
  "--model",
  "haiku",
  "--max-turns",
  "1",
  "--tools",
  "",
  // Only its first line matters: no session left behind among the user's in Claude Desktop.
  "--no-session-persistence",
];

/**
 * What Projects needs, from a full setup check: the Jira connector connected and GitHub signed in.
 * Null until both were checked, and while Jira is still connecting (setup doesn't wait for an
 * optional connector), so a slow start isn't taken for a missing one.
 */
export function projectConnectorsOf(r: SetupReport): { jira: boolean; github: boolean } | null {
  if (!r.connectors || !r.gh) return null;
  const jira = r.connectors.find((c) => c.id === "jira")?.state;
  if (jira === "pending") return null;
  return { jira: jira === "connected", github: r.gh.ok };
}

/**
 * Just what Projects needs, for Settings' Projects switch: GitHub signed in (gh), and the Jira
 * connector connected, from one probe like setup's (looked at again once while it's still connecting).
 * Null when it couldn't tell: the probe didn't run, or Jira was still connecting.
 */
export async function checkProjectConnectors(run: CliRunner = runCli, stream: StreamingCliRunner = runCliStreaming): Promise<{ jira: boolean; github: boolean } | null> {
  const gh = run("gh", ["auth", "status"]).catch(() => null);
  let jira: ConnectorState | null = null;
  for (let attempt = 0; attempt < 2 && (attempt === 0 || jira === "pending"); attempt++) {
    const probe = await stream("claude", PROBE_ARGS, undefined, PROBE_INPUT, { limits: PROBE_LIMITS }).catch(() => null);
    const init = findInit(probe?.stdout ?? "");
    jira = init ? (connectorChecks(init.mcp_servers ?? []).find((c) => c.id === "jira")?.state ?? "missing") : null;
  }
  if (jira === null || jira === "pending") return null;
  return { jira: jira === "connected", github: (await gh)?.code === 0 };
}

/** Each connector's state from one probe like setup's, or null when the probe didn't run. */
export async function probeConnectors(stream: StreamingCliRunner = runCliStreaming): Promise<ConnectorCheck[] | null> {
  const probe = await stream("claude", PROBE_ARGS, undefined, PROBE_INPUT, { limits: PROBE_LIMITS }).catch(() => null);
  const init = findInit(probe?.stdout ?? "");
  return init ? connectorChecks(init.mcp_servers ?? []) : null;
}

/** Runs every check in order, reporting progress; later checks are skipped when an earlier one fails. */
export async function runSetupChecks(
  onProgress: (r: SetupReport) => void,
  run: CliRunner = runCli,
  stream: StreamingCliRunner = runCliStreaming,
): Promise<SetupReport> {
  const report: SetupReport = { claude: null, login: null, connectors: null, gh: null };
  const step = () => onProgress({ ...report });

  const gh = await run("gh", ["auth", "status"]).catch(() => null);
  report.gh = { ok: gh?.code === 0 };

  const version = await run("claude", ["--version"]).catch(() => null);
  report.claude = { ok: version?.code === 0, version: version?.stdout.trim().split(" ")[0] };
  step();
  if (!report.claude.ok) return report;

  const auth = await run("claude", ["auth", "status"]).catch(() => null);
  try {
    const s = JSON.parse(auth?.stdout ?? "");
    report.login = { ok: !!s.loggedIn, method: s.loggedIn ? s.authMethod : undefined, email: s.email };
  } catch {
    report.login = { ok: false };
  }
  step();
  if (!report.login.ok) return report;

  // A one-turn run on the cheapest model; only its init line matters. A connector can still be
  // connecting when that line is written, so look again (twice at most) while a needed one is pending.
  for (let attempt = 0; attempt < 3; attempt++) {
    // One cheap turn: if it hasn't answered in two minutes, it's stuck (a connector that never
    // connects, say), and Rust stops it so setup can say so and offer to check again.
    const probe = await stream("claude", PROBE_ARGS, undefined, PROBE_INPUT, { limits: PROBE_LIMITS }).catch((e) => ({ code: -1, stdout: "", stderr: String(e) }));
    const init = findInit(probe.stdout);
    if (!init) {
      report.probeError = (probe.stderr || probe.stdout).trim().slice(-300) || `claude exited ${probe.code}`;
      break;
    }
    const servers = init.mcp_servers ?? [];
    report.connectors = connectorChecks(servers);
    report.noClaudeAi = report.login.method !== "claude.ai" && !servers.some((s) => s.name.startsWith("claude.ai "));
    if (!report.connectors.some((c) => c.required && c.state === "pending")) break;
    step();
  }
  step();
  return report;
}
