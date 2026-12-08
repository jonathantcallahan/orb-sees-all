import { useEffect, useRef, useState } from "react";
import { frameLayout } from "../art";
import { pomodoroStrip } from "../orbMode";
import { blockDone, seriesAt, type PomodoroSeries } from "../pomodoro";
import { Frame } from "./Frame";
import { PomodoroField } from "./PomodoroField";

/**
 * The pomodoro beside the floating orb, while a series runs or is paused: the calendar block's field
 * of dots (see PomodoroField), filling from the bottom up as focus mode's does, on a canvas in the
 * paintings' gilt frame. In the accent while you focus, a pastel rainbow on a break. Its place is
 * worked out from the orb's box in the window, `box.left` from the window's left (see pomodoroStrip).
 * It keeps the time itself from the series, so it moves on from block to block while the app's
 * window is hidden (and its timers slowed).
 */
export function PomodoroStrip({ series, box }: { series: PomodoroSeries; box: { left: number; width: number; height: number } }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const latest = useRef(series);
  latest.current = series;
  const timer = seriesAt(series, now);
  if (!timer) return null;
  const { left, top, moulding, canvas, dots } = pomodoroStrip(box.width, box.height);
  // The canvas runs under the gilt's lip, as a painting's does.
  const { over } = frameLayout("gilt", canvas.width, canvas.height);
  const doneY = () => {
    const t = seriesAt(latest.current, Date.now());
    return t ? blockDone(t, Date.now()) * dots.height : 0;
  };
  return (
    <div className={`pomodoro-strip ${timer.phase}`} style={{ left: box.left + left, top }}>
      <Frame kind="gilt" w={canvas.width} h={canvas.height} t={moulding} moulding={moulding} over={over}>
        <div className="pomodoro-dots" style={{ ...dots, left: dots.left + over, top: dots.top + over }}>
          <PomodoroField doneY={doneY} still={timer.paused} rainbow={timer.phase === "break"} />
        </div>
      </Frame>
    </div>
  );
}
