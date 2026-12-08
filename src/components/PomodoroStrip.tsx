import { useEffect, useRef, useState } from "react";
import { pomodoroStrip } from "../orbMode";
import { blockDone, seriesAt, type PomodoroSeries } from "../pomodoro";
import { PomodoroField } from "./PomodoroField";

/**
 * The pomodoro beside the floating orb, while a series runs or is paused: the calendar block's field
 * of dots (see PomodoroField), filling from the bottom up as focus mode's does, on solid white that
 * fades out toward the orb, its last few columns fading with it (see pomodoroStrip). In the accent
 * while you focus, a pastel rainbow on a break. Its place is worked out for a `width` by `height`
 * window with the orb centered in it. It keeps the time itself from the series, so it moves on from
 * block to block while the app's window is hidden (and its timers slowed).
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
  const { dots, fadeFrom, fadeTo, ...box } = pomodoroStrip(width, height);
  const doneY = () => {
    const t = seriesAt(latest.current, Date.now());
    return t ? blockDone(t, Date.now()) * dots.height : 0;
  };
  // The dots fade as the white does: the same gradient, from the dots' own left.
  const mask = `linear-gradient(to right, #000 ${fadeFrom - dots.left}px, transparent ${fadeTo - dots.left}px)`;
  return (
    <div className={`pomodoro-strip ${timer.phase}`} style={{ ...box, background: `linear-gradient(to right, #fff ${fadeFrom}px, transparent ${fadeTo}px)` }}>
      <div className="pomodoro-dots" style={{ ...dots, maskImage: mask, WebkitMaskImage: mask }}>
        <PomodoroField doneY={doneY} still={timer.paused} rainbow={timer.phase === "break"} />
      </div>
    </div>
  );
}
