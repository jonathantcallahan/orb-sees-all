import { describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("./db", () => ({}));

import { jiraClient, type Send } from "./jira";
import { changeIssue, commentBody, createInSprint, readIssueDetail, readEpicChildren, readIssuesByKey, readSprintEpics, refinementSprints, upcomingSprint } from "./jiraEpics";

let sites = 0;

/** A Jira that answers each request with `answer` (or 404 when it returns undefined), on a site of its own (fields are kept by site). */
function fakeJira(answer: (method: string, path: string, body: any) => unknown) {
  const sent: { method: string; path: string; body: any }[] = [];
  const send: Send = async (method, path, body) => {
    sent.push({ method, path, body });
    // The token signs in, unless a test says otherwise.
    const answered = answer(method, path, body);
    const out = answered === undefined && path === "/rest/api/3/myself" ? { accountId: "me" } : answered;
    if (out instanceof Error) return { status: 400, body: { errorMessages: [out.message] }, retry_after: 0 };
    return out === undefined ? { status: 404, body: { errorMessages: [`No ${method} ${path}`] }, retry_after: 0 } : { status: 200, body: out, retry_after: 0 };
  };
  return { jira: jiraClient(`https://site${++sites}.atlassian.net`, "me@example.com", send), sent };
}

const FIELDS = [
  { id: "customfield_10020", name: "Sprint", schema: { type: "array", custom: "com.pyxis.greenhopper.jira:gh-sprint" } },
  { id: "customfield_10349", name: "Estimate (T-shirt)", schema: { type: "option" } },
  { id: "customfield_10276", name: "T-Shirt Size", schema: { type: "option" } },
];
const status = (key: "done" | "indeterminate" | "new", name: string = key) => ({ name, statusCategory: { key } });
const epicParent = (key: string) => ({ key, fields: { issuetype: { name: "Epic", hierarchyLevel: 1 } } });
const person = (name: string) => ({ displayName: name, avatarUrls: { "48x48": `https://avatars/${name}` } });
const SPRINT_24 = { id: 24, name: "Sprint 24", state: "active", startDate: "2026-11-17T00:00:00.000Z", endDate: "2026-12-01T00:00:00.000Z" };

const empty = { issues: [], isLast: true };

describe("upcomingSprint", () => {
  const s = (id: number, name: string, startDate?: string) => ({ id, name, state: "future", startDate });

  it("takes the future sprint that starts soonest", () => {
    expect(upcomingSprint([s(3, "Sprint 26", "2026-12-15"), s(2, "Sprint 25", "2026-12-01"), s(9, "Backlog")], null)?.id).toBe(2);
  });

  it("goes by number after the sprint under way when none has a start date, never a bucket", () => {
    const future = [s(9, "Ready for refinement"), s(3, "Sprint 26"), s(2, "Sprint 25"), s(1, "Sprint 23")];
    expect(upcomingSprint(future, { id: 7, name: "Sprint 24" })?.id).toBe(2);
    expect(upcomingSprint([s(9, "Backlog")], { id: 7, name: "Sprint 24" })).toBeNull();
  });
});

describe("refinementSprints", () => {
  const s = (id: number, name: string) => ({ id, name, state: "future" });
  const ids = (found: { id: number }[]) => found.map((f) => f.id);

  it("takes the future sprints named Ready for refinement, in any case", () => {
    expect(ids(refinementSprints([s(2, "Sprint 25"), s(8, "Refinement ideas"), s(9, "Ready for Refinement"), s(12, "ready for refinement")]))).toEqual([9, 12]);
  });

  it("takes those named for refinement when none is named so, and none when no name says it", () => {
    expect(ids(refinementSprints([s(2, "Sprint 25"), s(8, "To refine")]))).toEqual([8]);
    expect(refinementSprints([s(2, "Sprint 25"), s(9, "Backlog")])).toEqual([]);
  });
});

describe("reading the Ready for refinement sprint", () => {
  const TEAM = { id: 3066, name: "Ready for Refinement", state: "future" };
  const OTHER = { id: 9386, name: "Ready for Refinement", state: "future" };

  it("reads the one holding most of the project's issues when another team's has the same name", async () => {
    const { jira, sent } = fakeJira((_method, path, body) => {
      if (path === "/rest/api/3/field") return FIELDS;
      if (path === "/rest/api/3/search/approximate-count") return { count: body.jql.endsWith("sprint = 3066") ? 50 : 1 };
      if (path !== "/rest/api/3/search/jql") return undefined;
      const jql: string = body.jql;
      if (jql.includes("sprint in futureSprints()"))
        return jql.includes("sprint not in (") ? empty : { issues: [{ key: "A-58", fields: { customfield_10020: [OTHER] } }, { key: "A-7", fields: { customfield_10020: [TEAM] } }], isLast: true };
      if (jql.endsWith("sprint = 3066")) return { issues: [{ key: "A-7", fields: { status: status("new") } }], isLast: true };
      return empty;
    });

    const out = await readSprintEpics(jira, "A", "refinement", null);

    expect(out.sprint).toEqual({ id: 3066, name: "Ready for Refinement", start: null, end: null });
    expect(out.strays.map((i) => i.key)).toEqual(["A-7"]);
    expect(sent.some((r) => r.path === "/rest/api/3/search/jql" && r.body.jql.endsWith("sprint = 9386"))).toBe(false);
  });
});

describe("readSprintEpics", () => {
  const sprintIssues = [
    // Two of epic A-10's, one done and sized M, one in progress sized L; one in no epic; one in epic A-20, sized only in the older field.
    { key: "A-1", fields: { parent: epicParent("A-10"), status: status("done"), statuscategorychangedate: "2026-11-20T10:00:00.000+0000", assignee: person("Ann"), issuetype: { name: "Story" }, customfield_10349: { value: "M" } } },
    { key: "A-2", fields: { parent: epicParent("A-10"), status: status("indeterminate"), assignee: null, issuetype: { name: "Bug" }, customfield_10349: { value: "L" } } },
    { key: "A-3", fields: { status: status("new"), assignee: person("Bo"), issuetype: { name: "Task" }, customfield_10349: { value: "S" } } },
    { key: "A-4", fields: { parent: epicParent("A-20"), status: status("new"), assignee: person("Bo"), issuetype: { name: "Story" }, customfield_10276: { value: "XL" } } },
    // An epic in the sprint itself.
    { key: "A-30", fields: { status: status("new"), issuetype: { name: "Epic", hierarchyLevel: 1 } } },
  ];
  const answer = (_method: string, path: string, body: any) => {
    if (path === "/rest/api/3/field") return FIELDS;
    if (path !== "/rest/api/3/search/jql") return undefined;
    const jql: string = body.jql;
    if (jql.includes("sprint in openSprints() AND sprint not in futureSprints()"))
      return jql.includes("sprint not in (24)") ? empty : { issues: [{ key: "A-1", fields: { customfield_10020: [{ id: 3, name: "Sprint 3", state: "closed" }, SPRINT_24] } }], isLast: true };
    if (jql.endsWith("AND sprint = 24")) return { issues: sprintIssues, isLast: true };
    // What the epics are under, read a level at a time: A-10 is under an initiative, which is under a theme.
    if (jql.startsWith("key in (") && body.fields.length === 1) {
      const keys: string[] = jql.slice("key in (".length, jql.indexOf(")")).split(", ");
      const above: Record<string, object> = {
        "A-1000": { key: "A-1000", fields: { parent: { key: "A-5000", fields: { issuetype: { name: "Theme" }, summary: "Revenue" } } } },
        "A-5000": { key: "A-5000", fields: {} },
      };
      return { issues: keys.flatMap((k) => (above[k] ? [above[k]] : [])), isLast: true };
    }
    if (jql.startsWith("key in ("))
      return {
        issues: [
          {
            key: "A-10",
            fields: {
              summary: "Checkout",
              status: status("indeterminate", "In Progress"),
              duedate: "2026-12-12",
              assignee: person("Cy"),
              parent: { key: "A-1000", fields: { issuetype: { name: "Initiative" }, summary: "Payments" } },
            },
          },
        ],
        isLast: true,
      };
    if (jql.startsWith("parent in (")) {
      // All of A-10's issues: the sprint's two and one more, done and sized S.
      const done = { key: "A-9", fields: { parent: { key: "A-10" }, status: status("done"), customfield_10349: { value: "S" } } };
      return { issues: [done, ...sprintIssues.slice(0, 2).map((i) => ({ key: i.key, fields: { ...i.fields, parent: { key: "A-10" } } })), { key: "A-4", fields: { parent: { key: "A-20" }, status: status("new") } }], isLast: true };
    }
    return undefined;
  };

  it("reads the sprint, its epics with their issues, counts and sizes, and the issues in no epic", async () => {
    const { jira } = fakeJira(answer);
    const read = await readSprintEpics(jira, "A", "current", undefined);
    expect(read.sprint).toEqual({ id: 24, name: "Sprint 24", start: SPRINT_24.startDate, end: SPRINT_24.endDate });
    // The size field is the one most of the sprint's issues have a size in.
    expect(read.size_field).toBe("customfield_10349");
    const a10 = read.epics.find((e) => e.key === "A-10")!;
    expect(a10).toMatchObject({ title: "Checkout", status: "In Progress", category: "in_progress", due: "2026-12-12", assignee: "Cy", link: `${jira.site}/browse/A-10` });
    expect(a10.issues).toEqual([
      { key: "A-1", category: "done", done_at: "2026-11-20T10:00:00.000+0000", assignee: "Ann", avatar: "https://avatars/Ann", type: "Story", size: "M" },
      { key: "A-2", category: "in_progress", done_at: null, assignee: null, avatar: null, type: "Bug", size: "L" },
    ]);
    expect(a10.progress).toEqual({ done: 2, started: 1, total: 3 });
    // What it's under, from the top down, for its breadcrumb.
    expect(a10.parents).toEqual([
      { key: "A-5000", type: "Theme", title: "Revenue", link: `${jira.site}/browse/A-5000` },
      { key: "A-1000", type: "Initiative", title: "Payments", link: `${jira.site}/browse/A-1000` },
    ]);
    expect(a10.sized?.sort()).toEqual(["L:in_progress", "M:done", "S:done"]);
    // An epic that can't be read keeps its key as its title; an epic in the sprint is listed with no issues.
    expect(read.epics.find((e) => e.key === "A-20")).toMatchObject({ title: "A-20", parents: null, progress: { done: 0, started: 0, total: 1 } });
    expect(read.epics.find((e) => e.key === "A-30")).toMatchObject({ issues: [] });
    expect(read.strays.map((i) => i.key)).toEqual(["A-3"]);
    expect(read.unparented).toBe(1);
  });

  it("reads sizes from the field it's given", async () => {
    const { jira } = fakeJira(answer);
    const read = await readSprintEpics(jira, "A", "current", "customfield_10276");
    expect(read.size_field).toBe("customfield_10276");
    expect(read.epics.find((e) => e.key === "A-20")!.issues[0].size).toBe("XL");
    expect(read.epics.find((e) => e.key === "A-10")!.issues[0].size).toBeNull();
  });

  it("reads Ready for refinement, a future sprint with no dates, and never the sprint numbering for it", async () => {
    const REFINE = { id: 66, name: "Ready for Refinement", state: "future" };
    const NEXT = { id: 25, name: "Sprint 25", state: "future", startDate: "2026-12-01T00:00:00.000Z" };
    const { jira, sent } = fakeJira((_m, path, body) => {
      if (path === "/rest/api/3/field") return FIELDS;
      if (path !== "/rest/api/3/search/jql") return undefined;
      const jql: string = body.jql;
      if (jql.includes("sprint in futureSprints()")) {
        if (jql.includes("sprint not in (25, 66)") || jql.includes("sprint not in (66, 25)")) return empty;
        if (jql.includes("sprint not in (25)")) return { issues: [{ key: "A-7", fields: { customfield_10020: [REFINE] } }], isLast: true };
        return { issues: [{ key: "A-5", fields: { customfield_10020: [NEXT] } }], isLast: true };
      }
      if (jql.endsWith("AND sprint = 66")) return { issues: [{ key: "A-7", fields: { status: status("new"), assignee: null, issuetype: { name: "Bug" } } }], isLast: true };
      return jql.startsWith("key in (") || jql.startsWith("parent in (") ? empty : undefined;
    });
    const read = await readSprintEpics(jira, "A", "refinement", "customfield_10276");
    expect(read.sprint).toEqual({ id: 66, name: "Ready for Refinement", start: null, end: null });
    expect(read.strays.map((i) => i.key)).toEqual(["A-7"]);
    expect(sent.some((r) => r.body?.jql?.includes("openSprints()"))).toBe(false);
  });

  it("finds no sprint when none is under way", async () => {
    const { jira } = fakeJira((_m, p) => (p === "/rest/api/3/field" ? FIELDS : p === "/rest/api/3/search/jql" ? empty : undefined));
    expect(await readSprintEpics(jira, "A", "current", null)).toMatchObject({ sprint: null, epics: [], strays: [] });
  });

  it("refuses a project key that isn't one", async () => {
    const { jira } = fakeJira(() => undefined);
    await expect(readSprintEpics(jira, "A) OR (1=1", "current", null)).rejects.toThrow(/Not a Jira project key/);
  });
});

describe("readEpicChildren and readIssuesByKey", () => {
  const issue = {
    key: "A-1",
    fields: {
      summary: "Pay",
      status: status("done", "Done"),
      issuetype: { name: "Story" },
      duedate: "2026-12-01",
      assignee: person("Ann"),
      created: "2026-11-01T00:00:00.000+0000",
      statuscategorychangedate: "2026-11-20T00:00:00.000+0000",
      customfield_10349: { value: "XS" },
    },
  };
  const card = {
    key: "A-1",
    title: "Pay",
    status: "Done",
    category: "done",
    type: "Story",
    due: "2026-12-01",
    size: "XS",
    assignee: "Ann",
    avatar: "https://avatars/Ann",
    created: "2026-11-01T00:00:00.000+0000",
    done_at: "2026-11-20T00:00:00.000+0000",
  };

  it("reads an epic's issues, each for its card", async () => {
    const { jira, sent } = fakeJira((_m, p) => (p === "/rest/api/3/search/jql" ? { issues: [issue], isLast: true } : undefined));
    const read = await readEpicChildren(jira, "A-10", "customfield_10349");
    expect(read).toEqual({ issues: [{ ...card, link: `${jira.site}/browse/A-1` }], error: null, size_field: "customfield_10349" });
    expect(sent[0].body.jql).toBe("parent = A-10 ORDER BY status ASC, updated DESC");
  });

  it("reads issues by their keys, leaving out anything that isn't a key", async () => {
    const { jira, sent } = fakeJira((_m, p) => (p === "/rest/api/3/search/jql" ? { issues: [issue], isLast: true } : undefined));
    const read = await readIssuesByKey(jira, ["A-1", "A-1", "nope"], null);
    expect(read.issues[0]).toMatchObject({ key: "A-1", size: null });
    expect(sent[0].body.jql).toBe("key in (A-1) ORDER BY status ASC, updated DESC");
  });

  it("still finds the others when Jira refuses a key that's gone", async () => {
    const keysIn = (jql: string) => jql.slice("key in (".length, jql.indexOf(")")).split(", ");
    const { jira } = fakeJira((_m, p, body) => {
      if (p !== "/rest/api/3/search/jql") return undefined;
      const keys = keysIn(body.jql);
      if (keys.includes("A-3")) return new Error("An issue with key 'A-3' does not exist for field 'key'.");
      return { issues: keys.map((key) => ({ ...issue, key })), isLast: true };
    });
    const read = await readIssuesByKey(jira, ["A-1", "A-2", "A-3", "A-4", "A-5"], null);
    expect(read.issues.map((i) => i.key).sort()).toEqual(["A-1", "A-2", "A-4", "A-5"]);
  });
});

describe("readSprintEpics with an epic Jira won't show", () => {
  it("keeps the other epics' titles and counts, and has none for that one", async () => {
    const keysIn = (jql: string, list: string) => jql.slice(jql.indexOf(list) + list.length, jql.indexOf(")", jql.indexOf(list))).split(", ");
    const { jira } = fakeJira((_m, path, body) => {
      if (path === "/rest/api/3/field") return FIELDS;
      if (path !== "/rest/api/3/search/jql") return undefined;
      const jql: string = body.jql;
      if (jql.includes("sprint in openSprints()")) return jql.includes("sprint not in (24)") ? empty : { issues: [{ key: "A-1", fields: { customfield_10020: [SPRINT_24] } }], isLast: true };
      if (jql.endsWith("AND sprint = 24"))
        return {
          issues: [
            { key: "A-1", fields: { parent: epicParent("A-10"), status: status("new"), assignee: null, issuetype: { name: "Story" } } },
            { key: "A-2", fields: { parent: epicParent("B-9"), status: status("new"), assignee: null, issuetype: { name: "Story" } } },
          ],
          isLast: true,
        };
      const list = jql.startsWith("key in (") ? "key in (" : "parent in (";
      const keys = keysIn(jql, list);
      // B-9 is in a project this account can't see: any search naming it is turned down.
      if (keys.includes("B-9")) return new Error("The issue key 'B-9' for field 'key' is invalid.");
      if (list === "key in (") return { issues: keys.map((key) => ({ key, fields: { summary: `Epic ${key}`, status: status("new") } })), isLast: true };
      return { issues: [{ key: "A-1", fields: { parent: { key: "A-10" }, status: status("new") } }], isLast: true };
    });
    const read = await readSprintEpics(jira, "A", "current", null);
    expect(read.epics.find((e) => e.key === "A-10")).toMatchObject({ title: "Epic A-10", progress: { done: 0, started: 0, total: 1 } });
    expect(read.epics.find((e) => e.key === "B-9")).toMatchObject({ title: "B-9", progress: null, issues: [{ key: "A-2" }] });
  });
});

describe("changeIssue", () => {
  const after = {
    key: "A-1",
    fields: {
      summary: "Pay",
      status: status("indeterminate", "In Progress"),
      issuetype: { name: "Story" },
      assignee: person("Ann"),
      duedate: null,
      parent: null,
      customfield_10020: [{ id: 25, name: "Sprint 25", state: "future" }, { id: 3, name: "Sprint 3", state: "closed" }],
    },
  };

  it("makes each change once and reads the issue before and after", async () => {
    const { jira, sent } = fakeJira((method, path) => {
      if (path === "/rest/api/3/field") return FIELDS;
      if (path.startsWith("/rest/api/3/issue/A-1?fields=status,parent")) return { key: "A-1", fields: { status: status("new"), parent: epicParent("A-10") } };
      if (path === "/rest/api/3/issue/A-1/transitions" && method === "GET") return { transitions: [{ id: "11", to: { name: "To Do" } }, { id: "21", to: { name: "In Progress" } }] };
      if (path === "/rest/api/3/issue/A-1/transitions") return null;
      if (path.startsWith("/rest/api/3/user/assignable/search")) return [{ accountId: "acc-ann", displayName: "Ann" }, { accountId: "acc-anna", displayName: "Anna" }];
      if (path === "/rest/api/3/issue/A-1" && method === "PUT") return null;
      if (path === "/rest/agile/1.0/backlog/issue") return null;
      if (path === "/rest/api/3/issue/A-1/comment") return {};
      if (path.startsWith("/rest/api/3/issue/A-1?fields=summary")) return after;
      return undefined;
    });
    const out = await changeIssue(jira, { key: "a-1", status: "in progress", assignee: "Ann", due: "none", epic: "none", sprint: "Backlog", comment: "Moved back.\n\nSee the thread." });
    expect(out.sent).toBe(true);
    expect(out.changed).toEqual(["status", "assignee", "due", "epic", "sprint", "comment"]);
    expect(out.not_changed).toEqual([]);
    expect(out.before).toEqual({ category: "todo", epic: "A-10" });
    expect(out.issue).toMatchObject({ key: "A-1", status: "In Progress", category: "in_progress", epic: null, sprints: ["Sprint 25"], link: `${jira.site}/browse/A-1` });
    expect(sent.find((s) => s.path === "/rest/api/3/issue/A-1/transitions" && s.method === "POST")!.body).toEqual({ transition: { id: "21" } });
    expect(sent.find((s) => s.method === "PUT")!.body).toEqual({ fields: { assignee: { accountId: "acc-ann" }, duedate: null, parent: null } });
    expect(sent.find((s) => s.path === "/rest/agile/1.0/backlog/issue")!.body).toEqual({ issues: ["A-1"] });
  });

  it("says what it couldn't change and why, and doesn't chain transitions", async () => {
    const { jira, sent } = fakeJira((method, path, body) => {
      if (path === "/rest/api/3/field") return FIELDS;
      if (path === "/rest/api/3/issue/A-1/transitions") return { transitions: [{ id: "11", to: { name: "In Progress" } }] };
      // Together the fields are refused; alone, the priority is.
      if (method === "PUT") return body.fields.priority ? new Error("Priority 'Urgent' doesn't exist") : null;
      if (path.startsWith("/rest/api/3/issue/A-1?fields=")) return after;
      return undefined;
    });
    const out = await changeIssue(jira, { key: "A-1", status: "Done", summary: "Pay faster", priority: "Urgent" });
    expect(out.changed).toEqual(["summary"]);
    expect(out.not_changed).toEqual(["status", "priority"]);
    expect(out.error).toMatch(/can't move to "Done".*In Progress/);
    expect(out.error).toMatch(/Priority 'Urgent' doesn't exist/);
    expect(sent.filter((s) => s.path.endsWith("/transitions") && s.method === "POST")).toHaveLength(0);
  });

  it("moves it into an open sprint by name", async () => {
    const { jira, sent } = fakeJira((_method, path) => {
      if (path === "/rest/api/3/field") return FIELDS;
      if (path === "/rest/api/3/search/jql") return { issues: [{ key: "A-5", fields: { customfield_10020: [{ id: 25, name: "Sprint 25", state: "future" }] } }], isLast: true };
      if (path === "/rest/agile/1.0/sprint/25/issue") return null;
      if (path.startsWith("/rest/api/3/issue/A-1?fields=")) return after;
      return undefined;
    });
    const out = await changeIssue(jira, { key: "A-1", sprint: "sprint 25" });
    expect(out.changed).toEqual(["sprint"]);
    expect(sent.find((s) => s.path === "/rest/api/3/search/jql")!.body.jql).toBe('project = A AND sprint = "sprint 25"');
  });
});

describe("readIssueDetail", () => {
  const comment = (n: number) => ({ author: person(`P${n}`), created: `2026-12-0${(n % 9) + 1}T10:00:00.000+0000`, body: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: `Comment ${n}` }] }] } });
  const issue = {
    key: "A-4",
    fields: {
      summary: "Refund emails",
      status: status("indeterminate", "In Review"),
      issuetype: { name: "Task" },
      priority: { name: "High" },
      assignee: person("Ben"),
      reporter: person("Ana"),
      created: "2026-10-12T10:00:00.000+0000",
      updated: "2026-12-05T16:00:00.000+0000",
      duedate: "2026-11-20",
      labels: ["refunds", 7],
      parent: { key: "A-1", fields: { summary: "Refunds", issuetype: { name: "Epic" } } },
      description: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Tell them", marks: [{ type: "strong" }] }] }] },
      comment: { total: 12, comments: Array.from({ length: 12 }, (_, i) => comment(i + 1)) },
      customfield_10020: [SPRINT_24, { id: 3, name: "Sprint 3", state: "closed" }],
      customfield_10349: { value: "XL" },
    },
    transitions: [
      { id: "11", name: "Back to work", to: status("indeterminate", "In Progress") },
      { id: "21", name: "Close", to: status("done", "Done") },
      { id: "31", name: "Finish", to: status("done", "Done") },
      { id: "41", name: "Stay", to: status("indeterminate", "In Review") },
    ],
  };

  it("reads its fields, its description as Markdown and its latest comments", async () => {
    const { jira, sent } = fakeJira((_method, path) => {
      if (path === "/rest/api/3/field") return FIELDS;
      if (path.startsWith("/rest/api/3/issue/A-4?fields=")) return issue;
      return undefined;
    });

    const out = await readIssueDetail(jira, "A-4", "customfield_10349");

    expect(out).toMatchObject({
      key: "A-4",
      title: "Refund emails",
      status: "In Review",
      category: "in_progress",
      type: "Task",
      priority: "High",
      assignee: "Ben",
      reporter: "Ana",
      due: "2026-11-20",
      size: "XL",
      sprints: ["Sprint 24"],
      labels: ["refunds"],
      parent: { key: "A-1", type: "Epic", title: "Refunds" },
      description: "**Tell them**",
      comment_count: 12,
      link: `${jira.site}/browse/A-4`,
      error: null,
    });
    expect(out.comments.map((c) => c.text)).toEqual(["Comment 3", "Comment 4", "Comment 5", "Comment 6", "Comment 7", "Comment 8", "Comment 9", "Comment 10", "Comment 11", "Comment 12"]);
    expect(out.comments[0].author).toBe("P3");
    expect(sent.find((r) => r.path.startsWith("/rest/api/3/issue/A-4"))!.path).toContain("customfield_10020,customfield_10349");
  });

  it("reads the statuses it can move to, each once, and not the one it's in", async () => {
    const { jira, sent } = fakeJira((_method, path) => {
      if (path === "/rest/api/3/field") return FIELDS;
      if (path.startsWith("/rest/api/3/issue/A-4?fields=")) return issue;
      return undefined;
    });

    const out = await readIssueDetail(jira, "A-4", null);

    expect(out.transitions).toEqual([
      { name: "In Progress", category: "in_progress" },
      { name: "Done", category: "done" },
    ]);
    expect(sent.find((r) => r.path.startsWith("/rest/api/3/issue/A-4"))!.path).toMatch(/&expand=transitions$/);
  });

  it("turns down what isn't an issue key", async () => {
    const { jira } = fakeJira(() => undefined);

    await expect(readIssueDetail(jira, "A-4; drop", null)).rejects.toThrow(/Not a Jira issue key/);
  });
});

describe("createInSprint", () => {
  const input = { projectKey: "abc", summary: "Affiliate links", description: "Share links.\n\nNotes:\n- From the survey", sprint: { id: 25, name: "Sprint 25" } };
  const types = (...names: string[]) => ({ issueTypes: names.map((name, i) => ({ id: String(i + 1), name, subtask: name === "Subtask", hierarchyLevel: name === "Epic" ? 1 : name === "Subtask" ? -1 : 0 })) });
  const answers = (issueTypes: unknown) => (method: string, path: string) => {
    if (path.startsWith("/rest/api/3/issue/createmeta/ABC/issuetypes")) return issueTypes;
    if (path === "/rest/api/3/issue" && method === "POST") return { id: "100", key: "ABC-7" };
    if (path === "/rest/api/3/field") return FIELDS;
    if (path === "/rest/api/3/search/jql") return { issues: [{ key: "ABC-5", fields: { customfield_10020: [{ id: 25, name: "Sprint 25", state: "active" }] } }], isLast: true };
    if (path === "/rest/agile/1.0/sprint/25/issue") return null;
    return undefined;
  };

  it("creates a story with the opportunity's title and description, in the sprint the Epics area read", async () => {
    const { jira, sent } = fakeJira(answers(types("Epic", "Task", "Story", "Subtask")));

    const out = await createInSprint(jira, input);

    expect(out).toEqual({ sent: true, key: "ABC-7", link: `${jira.site}/browse/ABC-7`, sprint: "Sprint 25", error: null });
    const created = sent.find((r) => r.path === "/rest/api/3/issue")!.body.fields;
    expect(created.project).toEqual({ key: "ABC" });
    expect(created.issuetype).toEqual({ id: "3" });
    expect(created.summary).toBe("Affiliate links");
    expect(created.description).toEqual(commentBody(input.description));
    expect(sent.find((r) => r.path === "/rest/agile/1.0/sprint/25/issue")!.body).toEqual({ issues: ["ABC-7"] });
    expect(sent.some((r) => r.path === "/rest/api/3/search/jql")).toBe(false);
  });

  it("without the sprint's id, finds it by name on the project's own boards, not another team's", async () => {
    const { jira, sent } = fakeJira((method, path) => {
      if (path.startsWith("/rest/agile/1.0/board?projectKeyOrId=ABC")) return { values: [{ id: 197 }] };
      if (path.startsWith("/rest/agile/1.0/board/197/sprint")) return { values: [{ id: 3066, name: "Ready for Refinement", state: "future" }] };
      if (path === "/rest/agile/1.0/sprint/3066/issue") return null;
      return answers(types("Story"))(method, path);
    });

    const out = await createInSprint(jira, { ...input, sprint: { name: "Ready for Refinement" } });

    expect(out.sprint).toBe("Ready for Refinement");
    expect(sent.find((r) => r.path === "/rest/agile/1.0/sprint/3066/issue")!.body).toEqual({ issues: ["ABC-7"] });
    expect(sent.some((r) => r.path === "/rest/api/3/search/jql")).toBe(false);
  });

  it("creates a task in a project with no stories, and no description when it has none", async () => {
    const { jira, sent } = fakeJira(answers(types("Epic", "Task", "Bug")));

    await createInSprint(jira, { ...input, description: " " });

    const created = sent.find((r) => r.path === "/rest/api/3/issue")!.body.fields;
    expect(created.issuetype).toEqual({ id: "2" });
    expect(created).not.toHaveProperty("description");
  });

  it("keeps the issue, and says why, when there's no open sprint of that name", async () => {
    const { jira } = fakeJira(answers(types("Story")));

    const out = await createInSprint(jira, { ...input, sprint: { name: "Sprint 99" } });

    expect(out).toMatchObject({ sent: true, key: "ABC-7", sprint: null });
    expect(out.error).toMatch(/Created ABC-7, but ABC has no open sprint named "Sprint 99"/);
  });
});

describe("commentBody", () => {
  it("keeps paragraphs and lines", () => {
    expect(commentBody("One\ntwo\n\nThree")).toEqual({
      type: "doc",
      version: 1,
      content: [
        { type: "paragraph", content: [{ type: "text", text: "One" }, { type: "hardBreak" }, { type: "text", text: "two" }] },
        { type: "paragraph", content: [{ type: "text", text: "Three" }] },
      ],
    });
  });
});

describe("a token Jira no longer accepts", () => {
  it("is caught when a search finds nothing, rather than read as no sprint", async () => {
    // Jira answers a search with a revoked or expired token as an anonymous one: nothing found. Who's asking is turned down.
    const send: Send = async (_method, path) =>
      path === "/rest/api/3/myself"
        ? { status: 401, body: { errorMessages: ["Client must be authenticated to access this resource."] }, retry_after: 0 }
        : { status: 200, body: path === "/rest/api/3/field" ? FIELDS : { issues: [], isLast: true }, retry_after: 0 };

    const read = readSprintEpics(jiraClient("https://signed-out.atlassian.net", "me@example.com", send), "A", "current", null);

    await expect(read).rejects.toThrow(/didn't accept the API token: it may have expired or been revoked/);
  });

  it("is checked only when a search finds nothing", async () => {
    const { jira, sent } = fakeJira((_m, path) => (path === "/rest/api/3/search/jql" ? { issues: [{ key: "A-1", fields: {} }], isLast: true } : undefined));

    await readIssuesByKey(jira, ["A-1"], null);

    expect(sent.some((s) => s.path === "/rest/api/3/myself")).toBe(false);
  });
});
