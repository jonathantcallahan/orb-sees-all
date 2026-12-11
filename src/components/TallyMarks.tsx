import { useId, useRef } from "react";
import { loseFocus, useLostFocus } from "../lostFocus";
import { usePomodoroFocusDone } from "../pomodoro";
import { focusedFinishes, TALLY_HEIGHT, tallyStrokes, tallyWidth } from "../tally";

/** How long apart the marks are drawn when several come at once. */
const STAGGER_MS = 140;

const stillMotion = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * One tally of \`count\` marks (see tallyStrokes). A new mark is drawn in as it's added, stroke by
 * stroke; those already there when it first shows are simply there. Marks \`opal\` picks shimmer.
 */
function Tally({ count, label, scraggly = false, opal = [] }: { count: number; label: string; scraggly?: boolean; opal?: boolean[] }) {
  const id = `${useId().replace(/[^\w-]/g, "")}-opal`;
  // Marks from `from` on are new since the count last grew: those are drawn in.
  const last = useRef(count);
  const from = useRef(count);
  if (count !== last.current) {
    from.current = count > last.current ? last.current : count;
    last.current = count;
  }
  if (count <= 0) return null;
  const width = tallyWidth(count);
  return (
    <svg className={`tally${scraggly ? " lost" : ""}`} width={width} height={TALLY_HEIGHT} viewBox={`0 0 ${width} ${TALLY_HEIGHT}`} role="img" aria-label={label}>
      <title>{label}</title>
      {opal.some(Boolean) && (
        <defs>
          {/* Opal: a milky play of color drifting along the strokes. */}
          <linearGradient id={id} className="opal" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="18" y2="8" spreadMethod="reflect">
            <stop offset="0" />
            <stop offset="0.25" />
            <stop offset="0.5" />
            <stop offset="0.75" />
            <stop offset="1" />
            {!stillMotion() && <animateTransform attributeName="gradientTransform" type="translate" from="0 0" to="36 16" dur="5s" repeatCount="indefinite" />}
          </linearGradient>
        </defs>
      )}
      {tallyStrokes(count, scraggly).map((d, i) => (
        <path
          key={i}
          d={d}
          pathLength={1}
          className={i >= from.current ? "tally-new" : undefined}
          style={{
            stroke: opal[i] ? `url(#${id})` : undefined,
            animationDelay: i >= from.current ? `${(i - from.current) * STAGGER_MS * (scraggly ? 2 : 1)}ms` : undefined,
          }}
        />
      ))}
    </svg>
  );
}

/**
 * The tallies after the Tasks column's title: a mark for each task finished today, then Lost focus,
 * a second title that adds a mark to its own tally, a red, rougher one, each time you click it. A task finished in a focus
 * session you hadn't lost focus in shimmers like an opal. Nothing of a tally on a day with none yet.
 */
export function TallyMarks({ done }: { done: number[] }) {
  const sessions = usePomodoroFocusDone(true);
  const lost = useLostFocus();
  const opal = focusedFinishes(done, sessions, lost);
  return (
    <>
      <Tally count={done.length} label={`${done.length} ${done.length === 1 ? "task" : "tasks"} done today`} opal={opal} />
      <button type="button" className="lost-focus" onClick={() => loseFocus()}>
        Lost focus
      </button>
      <Tally count={lost.length} label={`Lost focus ${lost.length === 1 ? "once" : `${lost.length} times`} today`} scraggly />
    </>
  );
}
