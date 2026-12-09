import { beforeEach, describe, expect, it, vi } from "vitest";
import { runClaude } from "./claude";
import type { StreamingCliRunner } from "./cli";
import { connectorSignedOutError, connectorSignIn, labelList, noteConnectors, recheckConnectors, resetConnectorSignIn, toolPrefix } from "./connectorSignIn";
import { SelfDmPoll } from "./schema";

const SLACK_READ = "mcp__claude_ai_Slack__slack_read_channel";
const GMAIL_READ = "mcp__claude_ai_Gmail__search_threads";

const init = (servers: Record<string, string>) =>
  JSON.stringify({ type: "system", subtype: "init", mcp_servers: Object.entries(servers).map(([name, status]) => ({ name, status })) });
const result = (text: string) => JSON.stringify({ type: "result", is_error: false, result: text, total_cost_usd: 0.1, duration_ms: 10, session_id: "s1" });
const transcript = (servers: Record<string, string>, text = "{}") => `${init(servers)}\n${result(text)}`;

beforeEach(() => resetConnectorSignIn());

describe("toolPrefix", () => {
  it("names a server's tools the way Claude Code does", () => {
    const prefixes = ["claude.ai Slack", "claude.ai Zoom for Claude", "claude.ai U-Know"].map(toolPrefix);

    expect(prefixes).toEqual(["mcp__claude_ai_Slack__", "mcp__claude_ai_Zoom_for_Claude__", "mcp__claude_ai_U-Know__"]);
  });
});

describe("noteConnectors", () => {
  it("notes a connector the run needed and found signed out", () => {
    const out = noteConnectors(transcript({ "claude.ai Slack": "needs-auth", "claude.ai Gmail": "connected" }), [SLACK_READ, GMAIL_READ]);

    expect(out).toEqual(["slack"]);
    expect(connectorSignIn.get().map((c) => c.label)).toEqual(["Slack"]);
  });

  it("leaves out a signed-out connector the run wasn't given tools of", () => {
    const out = noteConnectors(transcript({ "claude.ai Slack": "needs-auth" }), [GMAIL_READ]);

    expect(out).toEqual([]);
    expect(connectorSignIn.get()).toEqual([]);
  });

  it("clears a connector a later run finds connected, even one it didn't need", () => {
    noteConnectors(transcript({ "claude.ai Slack": "needs-auth" }), [SLACK_READ]);

    noteConnectors(transcript({ "claude.ai Slack": "connected" }), [GMAIL_READ]);

    expect(connectorSignIn.get()).toEqual([]);
  });

  it("keeps a connector a run didn't hear about while connecting", () => {
    noteConnectors(transcript({ "claude.ai Slack": "needs-auth" }), [SLACK_READ]);

    noteConnectors(transcript({ "claude.ai Slack": "pending" }), [GMAIL_READ]);

    expect(connectorSignIn.get().map((c) => c.id)).toEqual(["slack"]);
  });

  it("changes nothing when the run never started", () => {
    noteConnectors(transcript({ "claude.ai Slack": "needs-auth" }), [SLACK_READ]);

    const out = noteConnectors(result("{}"), [SLACK_READ]);

    expect(out).toBeNull();
    expect(connectorSignIn.get().map((c) => c.id)).toEqual(["slack"]);
  });

  it("lists connectors in the setup order", () => {
    noteConnectors(transcript({ "claude.ai Gmail": "needs-auth" }), [GMAIL_READ]);

    noteConnectors(transcript({ "claude.ai Slack": "needs-auth", "claude.ai Gmail": "needs-auth" }), [SLACK_READ]);

    expect(connectorSignIn.get().map((c) => c.id)).toEqual(["slack", "gmail"]);
  });

  it("tells subscribers only when the list changes", () => {
    const listener = vi.fn();
    const stop = connectorSignIn.subscribe(listener);

    noteConnectors(transcript({ "claude.ai Slack": "needs-auth" }), [SLACK_READ]);
    noteConnectors(transcript({ "claude.ai Slack": "needs-auth" }), [SLACK_READ]);
    stop();

    expect(listener).toHaveBeenCalledTimes(1);
  });
});

describe("recheckConnectors", () => {
  it("clears the connectors a probe finds connected", async () => {
    noteConnectors(transcript({ "claude.ai Slack": "needs-auth", "claude.ai Gmail": "needs-auth" }), [SLACK_READ, GMAIL_READ]);
    const probe: StreamingCliRunner = async () => ({ code: 0, stdout: transcript({ "claude.ai Slack": "connected", "claude.ai Gmail": "needs-auth" }), stderr: "" });

    await recheckConnectors(probe);

    expect(connectorSignIn.get().map((c) => c.id)).toEqual(["gmail"]);
  });

  it("keeps the list when the probe doesn't run", async () => {
    noteConnectors(transcript({ "claude.ai Slack": "needs-auth" }), [SLACK_READ]);
    const probe: StreamingCliRunner = async () => {
      throw new Error("spawn failed");
    };

    await recheckConnectors(probe);

    expect(connectorSignIn.get().map((c) => c.id)).toEqual(["slack"]);
  });
});

describe("runClaude", () => {
  it("reports the connectors it needed and found signed out", async () => {
    const run: StreamingCliRunner = async () => ({
      code: 0,
      stdout: transcript({ "claude.ai Slack": "needs-auth", "claude.ai Gmail": "connected" }, '{"latest_ts":null,"messages":[]}'),
      stderr: "",
    });

    const { signedOut } = await runClaude({ prompt: "p", schema: SelfDmPoll, tools: [SLACK_READ, GMAIL_READ] }, run);

    expect(signedOut).toEqual(["slack"]);
  });

  it("reports none when everything it needed was connected", async () => {
    const run: StreamingCliRunner = async () => ({ code: 0, stdout: transcript({ "claude.ai Slack": "connected" }, '{"latest_ts":null,"messages":[]}'), stderr: "" });

    const { signedOut } = await runClaude({ prompt: "p", schema: SelfDmPoll, tools: [SLACK_READ] }, run);

    expect(signedOut).toEqual([]);
  });
});

describe("labelList and connectorSignedOutError", () => {
  it("names one, two or three connectors", () => {
    expect([labelList(["slack"]), labelList(["slack", "gmail"]), labelList(["slack", "gmail", "calendar"])]).toEqual([
      "Slack",
      "Slack and Gmail",
      "Slack, Gmail and Google Calendar",
    ]);
  });

  it("says what was missed and that the next refresh reads it", () => {
    const error = connectorSignedOutError(["slack", "gmail"]);

    expect(error).toContain("Couldn't read Slack and Gmail");
    expect(error).toContain("connectors need you to sign in again");
    expect(error).toContain("next refresh");
  });
});
