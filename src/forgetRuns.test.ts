import { beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.fn(async (_cmd: string, _args?: unknown) => undefined);
vi.mock("@tauri-apps/api/core", () => ({ invoke }));

const { runClaude, sessionIdIn } = await import("./claude");
const { SelfDmPoll } = await import("./schema");

const output = (sessionId: string, result: string) => ({
  code: 0,
  stdout: [
    JSON.stringify({ type: "system", subtype: "init", session_id: sessionId }),
    JSON.stringify({ type: "result", is_error: false, result, total_cost_usd: 0.1, duration_ms: 10, session_id: sessionId }),
  ].join("\n"),
  stderr: "",
});
const ok = JSON.stringify({ unreachable: null, latest_ts: null, messages: [] });
const forgotten = () => invoke.mock.calls.filter(([cmd]) => cmd === "forget_run").map(([, a]) => (a as unknown as { sessionId: string }).sessionId);

describe("background runs' transcripts", () => {
  beforeEach(() => invoke.mockClear());

  it("are forgotten once the run is done", async () => {
    await runClaude({ prompt: "p", schema: SelfDmPoll, tools: [] }, vi.fn(async () => output("1f2e3d4c-0000-4000-8000-000000000001", ok)));
    expect(forgotten()).toEqual(["1f2e3d4c-0000-4000-8000-000000000001"]);
  });

  it("are forgotten when the run fails too", async () => {
    const failing = vi.fn(async () => ({ code: 1, stdout: JSON.stringify({ type: "system", subtype: "init", session_id: "aaaaaaaa-0000-4000-8000-000000000002" }), stderr: "boom" }));
    await expect(runClaude({ prompt: "p", schema: SelfDmPoll, tools: [] }, failing)).rejects.toThrow();
    expect(forgotten()).toEqual(["aaaaaaaa-0000-4000-8000-000000000002"]);
  });

  it("are forgotten when the run is stopped partway, from the session its first line named", async () => {
    const stopped = vi.fn(async (_program: string, _args: string[], onLine?: (line: string) => void) => {
      onLine?.(JSON.stringify({ type: "system", subtype: "init", session_id: "dddddddd-0000-4000-8000-000000000005" }));
      throw new Error("Stopped: no output for 300 seconds");
    });

    await expect(runClaude({ prompt: "p", schema: SelfDmPoll, tools: [] }, stopped)).rejects.toThrow("Stopped");

    expect(forgotten()).toEqual(["dddddddd-0000-4000-8000-000000000005"]);
  });

  it("are kept for a caller that reads a saved file afterwards", async () => {
    await runClaude({ prompt: "p", schema: SelfDmPoll, tools: [], keepRun: true }, vi.fn(async () => output("bbbbbbbb-0000-4000-8000-000000000003", ok)));
    expect(forgotten()).toEqual([]);
  });

  it("finds a run's session in its output", () => {
    expect(sessionIdIn(output("cccccccc-0000-4000-8000-000000000004", ok).stdout)).toBe("cccccccc-0000-4000-8000-000000000004");
    expect(sessionIdIn("not json\n")).toBeNull();
  });
});
