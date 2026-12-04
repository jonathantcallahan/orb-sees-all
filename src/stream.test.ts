import { describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn() }));

const event = (event: Record<string, unknown>) => ({ type: "stream_event", event });
const words = (text: string) => event({ type: "content_block_delta", delta: { type: "text_delta", text } });
const ended = (stop_reason: string) => event({ type: "message_delta", delta: { stop_reason } });
const result = { type: "result", subtype: "success", is_error: false, result: "", session_id: "s1", total_cost_usd: 0 };

async function textSeen(stream: Record<string, unknown>[]) {
  const { runSessionTurn } = await import("./claude");
  const lines = stream.map((l) => JSON.stringify(l));
  const seen: string[] = [];
  let args: string[] = [];
  await runSessionTurn({ prompt: "hi", tools: [], onText: (t) => seen.push(t) }, async (_p, a, onLine) => {
    args = a;
    lines.forEach((l) => onLine?.(l));
    return { code: 0, stdout: lines.join("\n"), stderr: "" };
  });
  return { seen, args };
}

describe("streamed session replies", () => {
  it("reports Claude's reply whole once its message ends the turn", async () => {
    const { seen, args } = await textSeen([event({ type: "message_start" }), words("Hello "), words("there"), ended("end_turn"), result]);

    expect(args).toContain("--include-partial-messages");
    expect(seen).toEqual(["Hello there"]);
  });

  it("leaves out a working note written before a tool call", async () => {
    const { seen } = await textSeen([
      event({ type: "message_start" }),
      words("Let me check the thread."),
      event({ type: "content_block_start", content_block: { type: "tool_use" } }),
      ended("tool_use"),
      event({ type: "message_start" }),
      words("Sam asked for the date. It is the 12th."),
      ended("end_turn"),
      result,
    ]);

    expect(seen).toEqual(["Sam asked for the date. It is the 12th."]);
  });

  it("shows nothing for a turn stopped while it was still working", async () => {
    const { seen } = await textSeen([event({ type: "message_start" }), words("Let me check the thread."), ended("tool_use"), result]);

    expect(seen).toEqual([]);
  });
});

describe("how a chat replies", () => {
  it("is told to write once a turn, at the end, in about 80 words at most", async () => {
    const { SESSION_DISPLAY } = await import("./claude");

    expect(SESSION_DISPLAY).toMatch(/Write to me once a turn: one message at the end, after your last tool call/);
    expect(SESSION_DISPLAY).toMatch(/no more than about 80 words/);
    expect(SESSION_DISPLAY).toMatch(/The \[orb\] lines and blocks below are the exception/);
  });
});
