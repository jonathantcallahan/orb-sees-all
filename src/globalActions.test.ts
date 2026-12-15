import { describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("./db", () => ({}));
vi.mock("./jobs", () => ({}));
vi.mock("./claude", () => ({}));

const { describeAction, findTask, mergeTaskChanges, taskChatChanges } = await import("./globalActions");

const project = (id: string) => (id === "C1" ? "Store" : id);
const channel = (id: string) => id;
const items = (projectId: string, itemId: string) => (projectId === "C1" && itemId === "b1" ? "Legal sign-off" : null);

describe("action cards", () => {
  it("say what a Jira change does to which issue", () => {
    const a = { type: "change_jira_issue", key: "pay-8579", title: "Refund emails", status: "In Progress", assignee: "none", due: "2026-12-12", sprint: "backlog", comment: "Picked up." } as const;
    const year = new Date(2026, 11, 12).getFullYear() === new Date().getFullYear();
    expect(describeAction(a, project, channel, items)).toBe(
      `In Jira, PAY-8579 "Refund emails": move to In Progress; unassign it; due ${year ? "Dec 12" : "Dec 12, 2026"}; take it out of its sprint; comment "Picked up."`,
    );
    expect(describeAction({ type: "change_jira_issue", key: "PAY-1" }, project, channel, items)).toBe("In Jira, PAY-1: nothing to change");
    expect(describeAction({ type: "change_jira_issue", key: "PAY-2", epic: "none" }, project, channel, items)).toBe("In Jira, PAY-2: take it out of its epic");
  });

  it("count each insight a backlog change links once", () => {
    const a = { type: "update_backlog_item", id: "b:1", title: "Refunds", fields: {}, link_insights: ["i:1", "i:1", " "] } as const;
    expect(describeAction({ ...a, link_insights: [...a.link_insights] }, project, channel, items)).toBe('Link 1 insight on the opportunity "Refunds"');
  });

  it("names a project item from its id, not the chat's words for it", () => {
    const a = { type: "resolve_project_item", project_id: "C1", item_id: "b1", what: "Something else" } as const;
    expect(describeAction(a, project, channel, items)).toBe('Mark "Legal sign-off" done in "Store"');
    const check = { type: "check_project_item", project_id: "C1", item_id: "b1", what: "Something else" } as const;
    expect(describeAction(check, project, channel, items)).toBe('Double check "Legal sign-off" in "Store"');
  });

  it("says so when the item isn't on the project", () => {
    const a = { type: "resolve_project_item", project_id: "C1", item_id: "gone", what: "Legal sign-off" } as const;
    expect(describeAction(a, project, channel, items)).toMatch(/isn't on "Store" any more/);
  });
});

describe("context and watching", () => {
  it("describes adding to a task and watching a topic", () => {
    expect(describeAction({ type: "add_task_context", task_id: "m1", title: "Book venue", text: "Ana prefers Thursday" }, project, channel, items)).toBe('Add to "Book venue": Ana prefers Thursday');
    expect(describeAction({ type: "watch_topic", text: "Legal sign-off by Friday, else chase them" }, project, channel, items)).toBe("Watch: Legal sign-off by Friday, else chase them");
  });
});

describe("adding a task from the chat", () => {
  it("describes Today, status and priority on the card", () => {
    const a = { type: "add_task", title: "Get codes", today: true, status: "in_progress", priority: "high" } as const;
    expect(describeAction(a, project, channel, items)).toBe('Add the task "Get codes", in Today\'s tasks, in progress, high priority');
  });
});

describe("changing an existing task from the chat", () => {
  const tasks = [
    { id: "manual:1", title: "Find the store link for the draft listing", open: true },
    { id: "manual:2", title: "Book the venue", open: false },
    { id: "slack:3", title: "Reply to Ana", open: true },
  ];
  const aliases = new Map([["slack:9", "slack:3"]]);

  it("finds the task by its id, or the task that id was merged into", () => {
    expect(findTask(tasks, aliases, "manual:1", null)).toBe("manual:1");
    expect(findTask(tasks, aliases, "slack:9", null)).toBe("slack:3");
    // A done task can still be changed by id (to reopen it).
    expect(findTask(tasks, aliases, "manual:2", "Book the venue")).toBe("manual:2");
  });

  it("falls back to an open task with that exact title when the id is missing or wrong", () => {
    expect(findTask(tasks, aliases, null, "Find the store link for the draft listing")).toBe("manual:1");
    expect(findTask(tasks, aliases, "manual:404", '"find the store  link for the draft listing"')).toBe("manual:1");
    // Not by a title that only resembles one, and not a closed task by title.
    expect(findTask(tasks, aliases, null, "Find the store link")).toBeNull();
    expect(findTask(tasks, aliases, null, "Book the venue")).toBeNull();
    // Nothing to go on: the change fails rather than landing on a task that isn't there.
    expect(findTask(tasks, aliases, "manual:404", null)).toBeNull();
  });

  it("describes moving a task to another project", () => {
    expect(describeAction({ type: "set_task_project", task_id: "slack:3", title: "Review the spec", project_id: "C1" }, project, channel, items)).toBe('Move "Review the spec" to "Store"');
    expect(describeAction({ type: "set_task_project", task_id: "manual:1", title: "Review the spec", project_id: null }, project, channel, items)).toBe('Take "Review the spec" out of its project');
  });

  it("describes blocking, renaming and replanning a task on the card", () => {
    expect(describeAction({ type: "set_task_status", task_id: "manual:1", title: "Get the URL", status: "blocked" }, project, channel, items)).toBe('Mark "Get the URL" blocked');
    expect(describeAction({ type: "update_task", task_id: "manual:1", title: "Get the URL", new_title: "Check Sam's account settings" }, project, channel, items)).toBe(
      'Rename "Get the URL" to "Check Sam\'s account settings"',
    );
    expect(
      describeAction(
        { type: "set_task_plan", task_id: "manual:1", title: "Get the URL", steps: [{ title: "Sam confirms the org", by: "claude" }, { title: "Send the URL", by: "you" }] },
        project,
        channel,
        items,
      ),
    ).toBe('New plan for "Get the URL": 1. Sam confirms the org · 2. [Me] Send the URL');
  });
});

describe("a task's chat changing its task", () => {
  it("keeps only moves and edits of its own task, and leaves out any that name another", () => {
    const changes = taskChatChanges(
      [
        { key: "a", action: { type: "set_task_project", task_id: "slack:other", title: "Something else", project_id: "C1" } as const },
        { key: "b", action: { type: "set_task_status", task_id: "slack:3", status: "done" } as const },
        { key: "c", action: null },
        { key: "d", action: { type: "update_task", new_title: null, description: "Review the spec with design first." } as const },
        { key: "e", action: { type: "set_task_project", task_id: "slack:3", project_id: "C2" } as const },
      ],
      "slack:3",
      "Review the spec",
    );
    expect(changes).toEqual([
      { key: "d", action: { type: "update_task", task_id: "slack:3", title: "Review the spec", new_title: null, description: "Review the spec with design first." } },
      { key: "e", action: { type: "set_task_project", task_id: "slack:3", title: "Review the spec", project_id: "C2" } },
    ]);
  });
});

describe("a turn's changes to its task", () => {
  const edit = (key: string, new_title: string | null, description: string | null) => ({ key, action: { type: "update_task", new_title, description } as const });
  const move = (key: string, project_id: string) => ({ key, action: { type: "set_task_project", project_id } as const });

  it("merges its edits field by field, so a rename and a later description both stand, and keeps its last move", () => {
    const { make, merged } = mergeTaskChanges([edit("a", "Fix the export", null), move("m1", "C1"), edit("b", null, "First."), edit("c", null, "Second."), move("m2", "C2")]);
    expect(make).toEqual([
      { key: "c", action: { type: "update_task", new_title: "Fix the export", description: "Second." } },
      { key: "m2", action: { type: "set_task_project", project_id: "C2" } },
    ]);
    expect(merged.map((c) => c.key)).toEqual(["a", "m1", "b"]);
  });

  it("makes nothing when there's nothing", () => {
    expect(mergeTaskChanges([])).toEqual({ make: [], merged: [] });
  });

  it("sends the task to the backlog last, after its edits", () => {
    const send = { key: "s", action: { type: "send_task_to_backlog", summary: "Save a whole asset in one click." } as const };

    const { make } = mergeTaskChanges([send, edit("a", null, "First.")]);

    expect(make.map((c) => c.key)).toEqual(["a", "s"]);
  });
});

describe("a task's chat sending its task to the backlog", () => {
  it("is one of the changes it may make to its own task", () => {
    const changes = taskChatChanges([{ key: "s", action: { type: "send_task_to_backlog", summary: "Save a whole asset in one click.", problem: null } as const }], "manual:7", "One-click save");

    expect(changes).toEqual([{ key: "s", action: { type: "send_task_to_backlog", task_id: "manual:7", title: "One-click save", summary: "Save a whole asset in one click.", problem: null } }]);
  });

  it("reads as moving the task off the list", () => {
    expect(describeAction({ type: "send_task_to_backlog", title: "One-click save" }, (id) => id, (id) => id, () => null)).toBe('Send "One-click save" to the opportunity backlog, off your task list');
  });
});
