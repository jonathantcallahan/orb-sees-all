import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CliRunner } from "./cli";
import { claudeSignIn, isSignedOutError, noteClaudeRun, recheckClaudeSignIn } from "./claudeSignIn";

describe("isSignedOutError", () => {
  it.each([
    "Failed to authenticate: OAuth session expired and could not be refreshed",
    "Not logged in · Please run /login",
    "claude: OAuth token has expired",
  ])("knows %s means signed out", (error) => {
    expect(isSignedOutError(error)).toBe(true);
  });

  it.each(["Failed to authenticate. API Error: 403 Attention Required! | Cloudflare", "Reached max turns", "Claude's reply didn't match the schema: x"])(
    "doesn't take %s for signed out",
    (error) => {
      expect(isSignedOutError(error)).toBe(false);
    },
  );
});

describe("noteClaudeRun", () => {
  beforeEach(() => noteClaudeRun(null));

  it("leaves the notice as it was after another error", () => {
    noteClaudeRun("Not logged in · Please run /login");

    noteClaudeRun("Reached max turns");

    expect(claudeSignIn.get()).toBe(true);
  });

  it("tells subscribers when it changes", () => {
    const listener = vi.fn();
    const unsubscribe = claudeSignIn.subscribe(listener);

    noteClaudeRun("Not logged in · Please run /login");
    unsubscribe();

    expect(listener).toHaveBeenCalledTimes(1);
  });
});

describe("recheckClaudeSignIn", () => {
  const status = (stdout: string): CliRunner => async () => ({ code: 0, stdout, stderr: "" });
  beforeEach(() => noteClaudeRun("Not logged in · Please run /login"));

  it("clears the notice when Claude Code is signed in again", async () => {
    const run = vi.fn(status(JSON.stringify({ loggedIn: true })));

    await recheckClaudeSignIn(run);

    expect(run).toHaveBeenCalledWith("claude", ["auth", "status"]);
    expect(claudeSignIn.get()).toBe(false);
  });

  it("keeps the notice while it's still signed out", async () => {
    await recheckClaudeSignIn(status(JSON.stringify({ loggedIn: false })));

    expect(claudeSignIn.get()).toBe(true);
  });

  it("keeps the notice when the status can't be read", async () => {
    await recheckClaudeSignIn(status("not json"));

    expect(claudeSignIn.get()).toBe(true);
  });
});
