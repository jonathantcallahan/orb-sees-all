import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import React, { useEffect, useRef, useState } from "react";
import ReactDOM from "react-dom/client";
import { PomodoroField } from "./components/PomodoroField";
import { PressureBlob } from "./components/PressureBlob";
import { onOrb, pomodoroStrip, startsDrag, type FloatingOrbState } from "./orbMode";
import { blockDone, seriesAt, type PomodoroSeries } from "./pomodoro";

/** Whether this window is on screen. It's hidden, not closed, while the app is open. */
function useShown(): boolean {
  const [shown, setShown] = useState(!document.hidden);
  useEffect(() => {
    const update = () => setShown(!document.hidden);
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, []);
  return shown;
}

/**
 * The pomodoro beside the floating orb, while a series runs or is paused: the calendar block's field
 * of dots (see PomodoroField), three dots wide, filling from the bottom up as focus mode's does. In
 * the accent while you focus, a pastel rainbow on a break. It keeps the time itself from the series,
 * so it moves on from block to block while the app's window is hidden (and its timers slowed).
 */
function PomodoroStrip({ series }: { series: PomodoroSeries }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const latest = useRef(series);
  latest.current = series;
  const timer = seriesAt(series, now);
  if (!timer) return null;
  const box = pomodoroStrip(window.innerWidth, window.innerHeight);
  const doneY = () => {
    const t = seriesAt(latest.current, Date.now());
    return t ? blockDone(t, Date.now()) * box.height : 0;
  };
  return (
    <div className={`pomodoro-strip ${timer.phase}`} style={box}>
      <PomodoroField doneY={doneY} still={timer.paused} rainbow={timer.phase === "break"} />
    </div>
  );
}

/**
 * The floating orb (see orbMode): the app's orb alone in a small transparent window, without its
 * stats bars, and the pomodoro beside it while one runs. Dragging it moves it; clicking it brings
 * the app back. It draws only while shown.
 */
function FloatingOrb() {
  const [state, setState] = useState<FloatingOrbState | null>(null);
  const shown = useShown();
  const press = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    invoke<FloatingOrbState | null>("orb_state").then((s) => s && setState(s), () => {});
    const unlisten = listen<FloatingOrbState>("orb-state", (e) => setState(e.payload));
    return () => {
      unlisten.then((un) => un());
    };
  }, []);
  // The motes take the app's light or dark colors.
  useEffect(() => {
    if (state) document.documentElement.dataset.theme = state.theme;
  }, [state?.theme]);

  const drawn = state !== null && shown;
  // The app's window goes once the orb here has drawn: until then both show it, in the same place.
  useEffect(() => {
    if (!drawn) return;
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => invoke("orb_ready").catch(() => {}));
    });
    return () => cancelAnimationFrame(frame);
  }, [drawn]);

  if (!drawn) return null;
  return (
    <div
      className="floating-orb"
      onPointerDown={(e) => {
        if (e.button === 0) press.current = { x: e.screenX, y: e.screenY };
      }}
      onPointerMove={(e) => {
        if (press.current && e.buttons & 1 && startsDrag(press.current, { x: e.screenX, y: e.screenY })) {
          press.current = null;
          getCurrentWindow().startDragging().catch(() => {});
        }
      }}
      onPointerUp={(e) => {
        const pressed = press.current;
        press.current = null;
        if (pressed && onOrb(e.clientX, e.clientY, { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight })) {
          invoke("leave_orb_mode").catch(() => {});
        }
      }}
    >
      <PressureBlob pressure={state.pressure} look={state.look} working={state.working} bars={false} />
      {state.pomodoro && <PomodoroStrip series={state.pomodoro} />}
    </div>
  );
}

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <FloatingOrb />
  </React.StrictMode>,
);
