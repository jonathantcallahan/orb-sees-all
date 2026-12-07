import { describe, expect, it, vi } from "vitest";
import type { Project } from "./db";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("./db", () => ({}));

const { githubReposOf, reposByUse } = await import("./code");

const project = (over: { gh_repos?: string[]; snapshot?: unknown; profile?: unknown }) =>
  ({ gh_repos: [], local_repos: [], snapshot: null, profile: null, ...over }) as unknown as Project;

const item = (code: string[], suggested: string[] = []) => ({ code, suggested_code: suggested });

describe("a project's GitHub repos", () => {
  it("include the repos of its path's pull requests: an epic's, its issues', and the ones suggested for them", () => {
    const p = project({
      snapshot: {
        path: {
          steps: [
            {
              code: ["https://github.com/acme/api/pull/1"],
              items: [item(["https://github.com/acme/web/pull/2"], ["https://github.com/acme/docs/pull/3"])],
            },
          ],
        },
      },
    });

    expect(githubReposOf(p)).toEqual(["acme/api", "acme/web", "acme/docs"]);
  });

  it("read a stored path from before its steps and issues had code", () => {
    const p = project({ gh_repos: ["acme/api"], snapshot: { path: { steps: [{ items: [{}] }, {}] } } });

    expect(githubReposOf(p)).toEqual(["acme/api"]);
  });
});

describe("repos by use", () => {
  it("puts the repos the most projects have first, then keeps the projects' order", () => {
    const projects = [project({ gh_repos: ["acme/a", "acme/b"] }), project({ gh_repos: ["acme/c", "acme/b"] }), project({ gh_repos: ["acme/d"] })];

    expect(reposByUse(projects)).toEqual(["acme/b", "acme/a", "acme/c", "acme/d"]);
  });
});
