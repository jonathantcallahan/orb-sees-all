import { useEffect, useRef, useState, type CSSProperties } from "react";
import { focusNow, nowOnCalendar, type FocusCalendar } from "../dayPlan";
import { CARD_WIDTH, TUCK } from "../orbMode";
import { blockDone, formatRemaining, restOf, seriesAt, type PomodoroSeries } from "../pomodoro";
import { FocusKind } from "./FocusKind";
import { PomodoroField } from "./PomodoroField";
import "./FloatingFocus.css";

/**
 * Current focus beside the floating orb, while a series runs or is paused: what the calendar has now
 * (see nowOnCalendar), as under the calendar's date, with the kind of block the timer is in and the
 * countdown (In a meeting and the meeting's countdown during one, On a break during lunch; neither in a
 * dead zone before a meeting). Under them, four rows of the block's dots (see PomodoroField) filling
 * from left to right, in the accent while you focus and a pastel rainbow on a break; none during a
 * meeting, lunch or a dead zone.
 * It's a card of its own, tucked under the orb's left (see focusCard), \`left\` from the window's left.
 * It keeps the time itself from the series and the calendar, so it moves on while the app's window is
 * hidden (and its timers slowed).
 */
export function FloatingFocus({ series, calendar, left }: { series: PomodoroSeries; calendar: FocusCalendar; left: number }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const latest = useRef(series);
  latest.current = series;
  const dots = useRef<HTMLDivElement>(null);
  const timer = seriesAt(series, now);
  if (!timer) return null;
  const at = nowOnCalendar(calendar, calendar.meetings, restOf(timer), now);
  const { name, left: remaining, paused } = focusNow(at, timer, now);
  const meeting = at?.kind === "meeting";
  // A break on the calendar (lunch): read like a meeting, as On a break.
  const lunch = at?.kind === "break" && !!at.title;
  const dead = at?.kind === "dead";
  const countdown = remaining === null ? null : formatRemaining(remaining);
  const label = meeting ? "In a meeting" : lunch ? "On a break" : timer.phase === "focus" ? "Focus" : "Break";
  const doneX = () => {
    const t = seriesAt(latest.current, Date.now());
    return t ? blockDone(t, Date.now()) * (dots.current?.clientWidth ?? 0) : 0;
  };
  return (
    <div className={`floating-focus ${meeting || lunch ? "in-meeting" : timer.phase}`} style={{ left, width: CARD_WIDTH, "--tuck": `${TUCK}px` } as CSSProperties}>
      <div className="floating-focus-title">Current focus</div>
      <div className="floating-focus-now">
        {at && <FocusKind kind={at.kind} />}
        <span className={`floating-focus-name${name ? "" : " muted"}`}>{name ?? "Nothing on the calendar now"}</span>
      </div>
      {!dead && (
        <div className={`floating-focus-controls${paused ? " paused" : ""}`}>
          <span className="floating-focus-phase">
            <span className={!meeting && !lunch && !paused ? "text-shimmer" : undefined}>{label}</span>
          </span>
          {countdown && <span className="floating-focus-time">{countdown}</span>}
        </div>
      )}
      {!meeting && !lunch && !dead && (
        <div className="floating-focus-dots" ref={dots}>
          <PomodoroField doneY={doneX} still={timer.paused} rainbow={timer.phase === "break"} across />
        </div>
      )}
    </div>
  );
}
