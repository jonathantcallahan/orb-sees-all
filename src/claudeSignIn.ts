import { runCli, type CliRunner } from "./cli";
import { TERMINAL } from "./platform";

/**
 * Whether Claude Code is signed out, as the runs show it: set when one fails because its sign-in
 * expired (or it was never signed in), cleared when a run gets through or a check finds it signed
 * in again. The bottom bar shows how to sign in while it's set.
 */

/** Whether an error from a Claude run means Claude Code isn't signed in. */
export function isSignedOutError(error: string): boolean {
  return /not logged in|please run \/login|oauth (session|token) (has )?expired|could not be refreshed/i.test(error);
}

/** What a run that failed this way says instead of Claude Code's own error. */
export const SIGNED_OUT_ERROR = `Claude Code's sign-in expired. Sign in again in ${TERMINAL} (see the notice at the bottom left), then try again.`;

let signedOut = false;
const listeners = new Set<() => void>();
function set(value: boolean) {
  if (value === signedOut) return;
  signedOut = value;
  listeners.forEach((l) => l());
}

export const claudeSignIn = {
  get: () => signedOut,
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};

/** Notes how a Claude run ended: null when it got through. Any other error leaves the state as it was. */
export function noteClaudeRun(error: string | null): void {
  if (error === null) set(false);
  else if (isSignedOutError(error)) set(true);
}

/** Asks Claude Code whether it's signed in now, and clears the notice if it is. */
export async function recheckClaudeSignIn(run: CliRunner = runCli): Promise<boolean> {
  const out = await run("claude", ["auth", "status"]).catch(() => null);
  let ok = false;
  try {
    ok = !!JSON.parse(out?.stdout ?? "").loggedIn;
  } catch {
    ok = false;
  }
  if (ok) set(false);
  return ok;
}
