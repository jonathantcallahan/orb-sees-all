import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, expect, it, vi } from "vitest";

// The app's database in memory, built from its migrations, behind the SQL plugin db.ts talks to.
const sql = vi.hoisted(() => ({ db: null as unknown as DatabaseSync }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/event", () => ({ listen: async () => () => {} }));
vi.mock("@tauri-apps/plugin-sql", () => {
  // The plugin numbers its parameters $1, $2 and on; SQLite takes them by those names.
  const named = (params: unknown[] = []) => Object.fromEntries(params.map((v, i) => [`$${i + 1}`, v]));
  const conn = {
    select: async (query: string, params?: unknown[]) => sql.db.prepare(query).all(named(params)),
    execute: async (query: string, params?: unknown[]) => sql.db.prepare(query).run(named(params)),
  };
  return { default: { get: () => conn } };
});

const MIGRATIONS = new URL("../src-tauri/migrations/", import.meta.url);

/** db.ts as the app loads it when it starts. */
async function startApp() {
  vi.resetModules();
  return import("./db");
}

beforeEach(() => {
  sql.db = new DatabaseSync(":memory:");
  for (const file of readdirSync(MIGRATIONS).sort()) sql.db.exec(readFileSync(new URL(file, MIGRATIONS), "utf8"));
});

describe("a time estimate you pick", () => {
  it("is still there after a restart", async () => {
    await (await startApp()).setEstimateOverride("t1", 90);

    expect(await (await startApp()).getEstimateOverrides()).toEqual({ t1: 90 });
  });

  it("replaces the one you picked before", async () => {
    const db = await startApp();
    await db.setEstimateOverride("t1", 90);

    await db.setEstimateOverride("t1", 15);

    expect(await db.getEstimateOverrides()).toEqual({ t1: 15 });
  });

  it("is gone when you go back to Automatic", async () => {
    const db = await startApp();
    await db.setEstimateOverride("t1", 90);

    await db.setEstimateOverride("t1", null);

    expect(await db.getEstimateOverrides()).toEqual({});
  });

  it("carries over to the task it's merged into", async () => {
    const db = await startApp();
    await db.setEstimateOverride("drop", 30);

    await db.mergeTasks("keep", "drop", "Review the launch checklist");

    expect((await db.getEstimateOverrides()).keep).toBe(30);
  });

  it("doesn't replace the one the kept task has when merged", async () => {
    const db = await startApp();
    await db.setEstimateOverride("keep", 120);
    await db.setEstimateOverride("drop", 30);

    await db.mergeTasks("keep", "drop", "Review the launch checklist");

    expect((await db.getEstimateOverrides()).keep).toBe(120);
  });
});
