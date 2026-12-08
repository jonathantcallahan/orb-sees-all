import { useEffect, useRef, useState } from "react";
import { pomodoroStrip } from "../orbMode";
import { blockDone, seriesAt, type PomodoroSeries } from "../pomodoro";
import { PomodoroField } from "./PomodoroField";

/**
 * The pomodoro beside the floating orb, while a series runs or is paused: the calendar block's field
 * of dots (see PomodoroField), filling from the bottom up as focus mode's does, on a glass card. In
 * the accent while you focus, a pastel rainbow on a break. Its place is worked out for a `width` by
 * `height` window with the orb centered in it (see pomodoroStrip). It keeps the time itself from the
 * series, so it moves on from block to block while the app's window is hidden (and its timers slowed).
 */
export function PomodoroStrip({ series, width, height }: { series: PomodoroSeries; width: number; height: number }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const latest = useRef(series);
  latest.current = series;
  const timer = seriesAt(series, now);
  if (!timer) return null;
  const { dots, ...box } = pomodoroStrip(width, height);
  const doneY = () => {
    const t = seriesAt(latest.current, Date.now());
    return t ? blockDone(t, Date.now()) * dots.height : 0;
  };
  return (
    <div className={`pomodoro-strip ${timer.phase}`} style={box}>
      <div className="pomodoro-dots" style={dots}>
        <PomodoroField doneY={doneY} still={timer.paused} rainbow={timer.phase === "break"} />
      </div>
    </div>
  );
}
