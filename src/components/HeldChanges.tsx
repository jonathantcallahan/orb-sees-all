import { useEffect, useState, useSyncExternalStore } from "react";
import * as db from "../db";
import { actionNames, applyAction, describeAction } from "../globalActions";
import type { HeldItem } from "../held";
import { withoutHeld } from "../held";
import { bump, dataVersion } from "../jobs";
import type { Project } from "../db";
import { Spinner } from "./common";

const SCOPES: Record<string, string> = { plans: "plans", writing: "writing", tasks: "tasks", priority: "priorities", projects: "projects", global: "everything" };

/** The changes waiting for the user's OK (see held.ts), kept current as they're added or settled. */
export function useHeld(): HeldItem[] {
  const version = useSyncExternalStore(dataVersion.subscribe, dataVersion.get);
  const [held, setHeld] = useState<HeldItem[]>([]);
  useEffect(() => {
    db.getHeld().then(setHeld, () => {});
  }, [version]);
  return held;
}

/**
 * Changes Mochi was asked for while you weren't there to see them (a #mochi message), and
 * preferences a chat asked to remember: each a card with where it came from, Apply and Not this.
 */
export function HeldChanges({ projects, onApplied }: { projects: Project[]; onApplied: () => void }) {
  const held = useHeld();
  const names = actionNames(projects);
  if (!held.length) return null;
  return (
    <>
      {held.map((item) => (
        <HeldRow key={item.key} item={item} summary={item.kind === "action" ? describeAction(item.action, names.project, names.channel, names.item) : `Remember for ${SCOPES[item.scope] ?? item.scope}: ${item.text}`} onApplied={onApplied} />
      ))}
    </>
  );
}

function HeldRow({ item, summary, onApplied }: { item: HeldItem; summary: string; onApplied: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const settle = async () => {
    await db.updateHeld((list) => withoutHeld(list, item.key));
    bump();
  };
  const apply = async () => {
    setBusy(true);
    setError(null);
    try {
      if (item.kind === "action") await applyAction(item.action, item.said, summary);
      else await db.addLesson(item.scope, item.text);
      await settle();
      onApplied();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="handoff action-card small" role="group" aria-label={`${item.from}: waiting for your OK`}>
      <span className="handoff-eyebrow">{item.from}</span>
      <div className="handoff-head">
        <span className="action-summary">{summary}</span>
        <span className="action-buttons">
          <button className="cta-ghost" disabled={busy} onClick={settle}>
            Not this
          </button>
          <button className="cta-primary" disabled={busy} onClick={apply}>
            {busy ? <Spinner /> : "Apply"}
          </button>
        </span>
      </div>
      {item.kind === "action" && item.said && (
        <div className="muted handoff-preview" title={item.said}>
          {item.said}
        </div>
      )}
      {error && <div className="error">Couldn't apply it: {error}</div>}
    </div>
  );
}
