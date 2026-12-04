import { useEffect, useState, useSyncExternalStore } from "react";
import { claudeSignIn, recheckClaudeSignIn } from "../claudeSignIn";
import { TERMINAL, useLoginCommand } from "../platform";
import { WarningIcon } from "./common";
import { Command } from "./SetupScreen";

/**
 * In the bottom bar while Claude Code is signed out: a warning, and pointing at it, the command to
 * sign in again. It checks again when the window comes back into focus (after signing in in
 * Terminal) and goes away once Claude Code is signed in.
 */
export function SignInNotice({ look }: { look: string }) {
  const signedOut = useSyncExternalStore(claudeSignIn.subscribe, claudeSignIn.get);
  const command = useLoginCommand();
  const [checking, setChecking] = useState(false);
  const check = () => {
    setChecking(true);
    recheckClaudeSignIn().finally(() => setChecking(false));
  };
  useEffect(() => {
    if (!signedOut) return;
    window.addEventListener("focus", check);
    return () => window.removeEventListener("focus", check);
  }, [signedOut]);
  if (!signedOut) return null;
  return (
    <span className="refresh-menu-anchor signin-anchor">
      <button className={`glass-button signin-notice look-${look}`} onClick={check} disabled={checking}>
        <WarningIcon />
        Claude is signed out
      </button>
      <span className="card menu-card refresh-menu signin-card small" role="note">
        <span>Claude Code's sign-in expired, so Demian can't read or refresh anything. In {TERMINAL}, run this and approve it in your browser:</span>
        <Command text={command} />
        <span className="muted">Demian checks again when you come back to it.</span>
      </span>
    </span>
  );
}
