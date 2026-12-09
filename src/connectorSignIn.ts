import { CONNECTORS, connectorChecks, findInit, probeConnectors } from "./setup";
import type { StreamingCliRunner } from "./cli";

/**
 * The connectors Claude Code has signed out, as the runs see them: each run's first (init) line
 * lists every connector and its state. One a run needed (it was given its tools) and found signed
 * out is noted here; it's cleared when any run, or a check, finds it connected again. The bottom
 * bar says which and how to sign in while any is noted. Claude Code doesn't fail a run over it:
 * the run goes on without that connector's tools, so without this nothing would say so.
 */

/** Claude Code's prefix for a server's tools: "claude.ai Slack" names its tools "mcp__claude_ai_Slack__…". */
export const toolPrefix = (server: string) => `mcp__${server.replace(/[^A-Za-z0-9_-]/g, "_")}__`;

export interface SignedOutConnector {
  id: string;
  label: string;
  purpose: string;
}

let signedOut: SignedOutConnector[] = [];
const listeners = new Set<() => void>();
function set(next: SignedOutConnector[]) {
  if (next.length === signedOut.length && next.every((c, i) => c.id === signedOut[i].id)) return;
  signedOut = next;
  listeners.forEach((l) => l());
}

export const connectorSignIn = {
  get: () => signedOut,
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};

/**
 * Notes the connectors a run's transcript shows: signed out (and needed by the run, which was given
 * `tools`) or connected again. Returns the ids of the ones it needed and found signed out, or null
 * when the transcript has no init line (the run didn't start), leaving the state as it was.
 */
export function noteConnectors(stdout: string, tools: string[]): string[] | null {
  const init = findInit(stdout);
  if (!init) return null;
  const checks = connectorChecks(init.mcp_servers ?? []);
  const needed = (id: string) => {
    const server = CONNECTORS.find((c) => c.id === id)?.server;
    return !!server && tools.some((t) => t.startsWith(toolPrefix(server)));
  };
  const out = checks.filter((c) => c.state === "needs_auth" && needed(c.id)).map((c) => c.id);
  const connected = new Set(checks.filter((c) => c.state === "connected").map((c) => c.id));
  const kept = signedOut.filter((c) => !connected.has(c.id) && !out.includes(c.id));
  const added = checks.filter((c) => out.includes(c.id)).map(({ id, label, purpose }) => ({ id, label, purpose }));
  set([...kept, ...added].sort((a, b) => CONNECTORS.findIndex((c) => c.id === a.id) - CONNECTORS.findIndex((c) => c.id === b.id)));
  return out;
}

/** "Slack", "Slack and Gmail", "Slack, Gmail and Google Calendar". */
export function labelList(ids: string[]): string {
  const labels = ids.map((id) => CONNECTORS.find((c) => c.id === id)?.label ?? id);
  return labels.length > 1 ? `${labels.slice(0, -1).join(", ")} and ${labels[labels.length - 1]}` : (labels[0] ?? "");
}

/** What a refresh that missed these connectors logs, and shows where it shows its errors. */
export const connectorSignedOutError = (ids: string[]) =>
  `Couldn't read ${labelList(ids)}: Claude Code's ${ids.length > 1 ? "connectors need" : "connector needs"} you to sign in again (see the notice at the bottom left). The next refresh after that reads what was missed.`;

/** Asks Claude Code again (one tiny run), and clears every connector it finds connected. */
export async function recheckConnectors(stream?: StreamingCliRunner): Promise<void> {
  const checks = await probeConnectors(stream);
  if (!checks) return;
  const connected = new Set(checks.filter((c) => c.state === "connected").map((c) => c.id));
  set(signedOut.filter((c) => !connected.has(c.id)));
}

/** Clears the state, for tests. */
export function resetConnectorSignIn() {
  set([]);
}
