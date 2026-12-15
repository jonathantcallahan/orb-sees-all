import { describe, expect, it } from "vitest";
import { needsOk, parseHeld, withHeld, withoutHeld, type HeldItem } from "./held";
import type { GlobalAction } from "./schema";

const jira: GlobalAction = { type: "change_jira_issue", key: "ABC-1", status: "Done" } as GlobalAction;
const task: GlobalAction = { type: "add_task", title: "Call Ana" } as GlobalAction;
const now = new Date("2026-12-07T12:00:00Z");

describe("changes that wait for your OK", () => {
  it("holds what reaches outside Mochi or shapes every later run, and lets small local changes through", () => {
    expect(needsOk(jira)).toBe(true);
    for (const type of ["add_note", "update_profile", "add_project_context", "add_project_repos", "set_task_plan", "send_task_to_backlog", "update_backlog_item"])
      expect(needsOk({ type } as GlobalAction), type).toBe(true);
    expect(needsOk(task)).toBe(false);
    expect(needsOk({ type: "watch_topic", text: "x" } as GlobalAction)).toBe(false);
  });

  it("adds each change once, after what's waiting, and takes one away by its key", () => {
    const one = withHeld([], [{ kind: "action", action: jira, said: "move it", from: "Your #mochi message" }], now);
    const two = withHeld(one, [
      { kind: "action", action: jira, said: "again", from: "Your #mochi message" },
      { kind: "lesson", scope: "plans", text: "Keep plans short", from: "A chat" },
    ], new Date(now.getTime() + 1000));
    expect(two.map((i) => i.kind)).toEqual(["action", "lesson"]);
    expect(withHeld(two, [{ kind: "lesson", scope: "plans", text: "keep plans SHORT", from: "A chat" }], now)).toHaveLength(2);
    expect(new Set(two.map((i) => i.key)).size).toBe(2);
    expect(withoutHeld(two, two[0].key).map((i) => i.kind)).toEqual(["lesson"]);
  });

  it("gives changes held in the same moment keys of their own", () => {
    const one = withHeld([], [{ kind: "lesson", scope: "plans", text: "Keep plans short", from: "A chat" }], now);

    const two = withHeld(one, [{ kind: "lesson", scope: "plans", text: "Name the owner", from: "A chat" }], now);

    expect(withoutHeld(two, two[0].key).map((i) => i.kind === "lesson" && i.text)).toEqual(["Name the owner"]);
  });

  it("reads a missing or broken list as empty, and drops entries it can't use", () => {
    expect(parseHeld(null)).toEqual([]);
    expect(parseHeld("not json")).toEqual([]);
    expect(parseHeld('{"key":"x"}')).toEqual([]);
    const kept: HeldItem = { key: "k", kind: "lesson", scope: "plans", text: "t", from: "A chat", at: now.toISOString() };
    expect(parseHeld(JSON.stringify([kept, { kind: "other" }, null]))).toEqual([kept]);
  });
});
