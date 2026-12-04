import { useEffect, useRef } from "react";
import { encouragementAt } from "../encouragement";
import { setFocusMode, useFocusMode, useFocusTaskTitle } from "../focusMode";
import { formatRemaining, usePomodoro, type PomodoroNow } from "../pomodoro";
import { PomodoroField } from "./PomodoroField";

/**
 * The pomodoro's focus mode: the block's field of dots across Demian's window, steady where it's
 * done and waving above, the edge moving up the page as the block runs, and at the bottom left, in
 * Settings' place, a small Focus (or Break) badge, the time left and a line of encouragement, and in
 * the middle of the bottom row the task you're focusing on. In a break the dots take drifting pastel
 * colors, and the encouragement and the task go. The haze and the song playing
 * stay over it (see .focus-mode in the CSS). A click anywhere, or Esc, closes it; so does the timer
 * stopping.
 */
export function FocusMode() {
  const on = useFocusMode();
  const timer = usePomodoro();
  const task = useFocusTaskTitle();
  const latest = useRef<PomodoroNow | null>(timer);
  latest.current = timer;
  useEffect(() => {
    if (on && !timer) setFocusMode(false);
  }, [on, timer]);
  useEffect(() => {
    if (!on) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setFocusMode(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [on]);
  if (!on || !timer) return null;
  // How far through the block is, as a height on the screen (the field is drawn upside down, so it
  // fills from the bottom): smoothly while it runs, where it stopped while paused.
  const doneY = (height: number) => {
    const t = latest.current;
    if (!t) return 0;
    const done = t.paused ? 1 - t.remainingMs / t.lengthMs : (Date.now() - t.start) / t.lengthMs;
    return Math.min(Math.max(done, 0), 1) * height;
  };
  const phase = timer.phase === "focus" ? "Focus" : "Break";
  const rest = timer.phase === "break";
  const close = () => setFocusMode(false);
  return (
    <>
      <div className={`focus-mode ${timer.phase}`} role="dialog" aria-label={`${phase} mode: click anywhere to close`} onClick={close}>
        {/* A break fills the same way, in drifting pastel colors. */}
        <PomodoroField doneY={() => doneY(window.innerHeight)} still={timer.paused} rainbow={rest} />
      </div>
      {/* In Settings' place at the bottom left, over the haze as Settings is (so beside the field, not in it). */}
      <div className={`focus-mode-timer ${timer.phase}`} onClick={close}>
        {/* As the calendar's timer shows it (see PhaseSelect): its word shimmering while it runs. */}
        <span className="focus-mode-badge">
          <span className={timer.paused ? undefined : "text-shimmer"}>{phase}</span>
        </span>
        <span className="focus-mode-time timestamp" role="timer" aria-label={`${formatRemaining(timer.remainingMs)} left${timer.paused ? ", paused" : ""}`}>
          {formatRemaining(timer.remainingMs)}
        </span>
        {/* A new one every five minutes (see encouragement), while you focus. */}
        {!rest && <span className="focus-mode-line">{encouragementAt(Date.now())}</span>}
      </div>
      {/* The task you're focusing on, in the middle of the bottom row, shimmering while the timer runs. */}
      {task && !rest && (
        <div className="focus-mode-task" onClick={close}>
          <span className={timer.paused ? undefined : "text-shimmer"}>{task}</span>
        </div>
      )}
    </>
  );
}
