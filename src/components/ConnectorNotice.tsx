import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { connectorSignIn, labelList, recheckConnectors } from "../connectorSignIn";
import { TERMINAL } from "../platform";
import { WarningIcon } from "./common";
import { Command } from "./SetupScreen";

/** How often coming back to the window may check again: each check is a tiny Claude run. */
const RECHECK_EVERY_MS = 60_000;

/**
 * In the bottom bar while a connector Mochi needs is signed out in Claude Code (see
 * connectorSignIn.ts): which, what Mochi can't do without it, and how to sign in again. It checks
 * again when clicked and when the window comes back into focus, and goes away once they're connected.
 */
export function ConnectorNotice({ look }: { look: string }) {
  const signedOut = useSyncExternalStore(connectorSignIn.subscribe, connectorSignIn.get);
  const [checking, setChecking] = useState(false);
  const last = useRef(0);
  const check = (force: boolean) => {
    if (checking || (!force && Date.now() - last.current < RECHECK_EVERY_MS)) return;
    last.current = Date.now();
    setChecking(true);
    recheckConnectors().finally(() => setChecking(false));
  };
  useEffect(() => {
    if (!signedOut.length) return;
    const onFocus = () => check(false);
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [signedOut.length, checking]);
  if (!signedOut.length) return null;
  const names = labelList(signedOut.map((c) => c.id));
  const many = signedOut.length > 1;
  return (
    <span className="refresh-menu-anchor signin-anchor">
      <button className={`glass-button signin-notice look-${look}`} onClick={() => check(true)} disabled={checking}>
        <WarningIcon />
        {names} {many ? "are" : "is"} signed out
      </button>
      <span className="card menu-card refresh-menu signin-card small" role="note">
        <span>
          Claude Code's {names} {many ? "connectors need" : "connector needs"} you to sign in again, so Mochi can't read {many ? "them" : "it"}:
        </span>
        <span className="connector-misses">
          {signedOut.map((c) => (
            <span key={c.id}>
              {c.label}: {c.purpose.charAt(0).toLowerCase() + c.purpose.slice(1)}
            </span>
          ))}
        </span>
        <span>In {TERMINAL}, run this, type /mcp, choose {many ? "each one" : `claude.ai ${signedOut[0].label}`} and sign in:</span>
        <Command text="claude" />
        <span className="muted">Or reconnect it at claude.ai, in Settings › Connectors. Mochi checks again when you come back to it, and the next refresh reads what was missed.</span>
      </span>
    </span>
  );
}
