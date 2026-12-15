import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import React, { useEffect, useRef, useState } from "react";
import ReactDOM from "react-dom/client";
import { FloatingFocus } from "./components/FloatingFocus";
import { PressureBlob } from "./components/PressureBlob";
import { focusCard, onOrb, startsDrag, type FloatingOrbState } from "./orbMode";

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

/** This window's size, kept up to date: it changes each time the orb floats, with the room it makes for Current focus. */
function useWindowSize(): { width: number; height: number } {
  const [size, setSize] = useState({ width: window.innerWidth, height: window.innerHeight });
  useEffect(() => {
    const update = () => setSize({ width: window.innerWidth, height: window.innerHeight });
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);
  return size;
}

/**
 * The floating orb (see orbMode): the app's orb alone in a small transparent window, without its
 * stats bars, and Current focus tucked under its left while a pomodoro runs (see FloatingFocus).
 * Dragging it moves it; clicking it, or Current focus, brings the app back. It draws only while shown.
 */
function FloatingOrb() {
  const [state, setState] = useState<FloatingOrbState | null>(null);
  const shown = useShown();
  const size = useWindowSize();
  const press = useRef<{ x: number; y: number } | null>(null);

  // Each time it floats again: its window was hidden in between, which it isn't always told.
  const [floats, setFloats] = useState(0);
  useEffect(() => {
    invoke<FloatingOrbState | null>("orb_state").then((s) => s && setState(s), () => {});
    const unlisten = listen<FloatingOrbState>("orb-state", (e) => setState(e.payload));
    const unfloat = listen("orb-float", () => setFloats((n) => n + 1));
    return () => {
      unlisten.then((un) => un());
      unfloat.then((un) => un());
    };
  }, []);
  // The motes take the app's light or dark colors.
  useEffect(() => {
    if (state) document.documentElement.dataset.theme = state.theme;
  }, [state?.theme]);

  const drawn = state !== null && shown;
  // The app's window goes once the orb here has drawn, each time it floats: until then both show
  // it, in the same place.
  useEffect(() => {
    if (!drawn) return;
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => invoke("orb_ready").catch(() => {}));
    });
    return () => cancelAnimationFrame(frame);
  }, [drawn, floats]);

  if (!drawn) return null;
  // The orb's box, right of the room the window makes for Current focus.
  const room = Math.min(state.room ?? 0, size.width);
  const box = { left: room, top: 0, width: size.width - room, height: size.height };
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
        // Current focus, tucked under the orb, brings the app back too.
        const card = document.querySelector(".floating-focus")?.getBoundingClientRect();
        const onCard = !!card && e.clientX >= card.left && e.clientX <= card.right && e.clientY >= card.top && e.clientY <= card.bottom;
        if (pressed && (onOrb(e.clientX, e.clientY, box) || onCard)) {
          invoke("leave_orb_mode").catch(() => {});
        }
      }}
    >
      {/* Under the orb, which is drawn over its right edge. */}
      {state.pomodoro && state.focus && <FloatingFocus series={state.pomodoro} calendar={state.focus} left={box.left + focusCard(box.width, box.height).left} />}
      <div className="floating-orb-box" style={{ left: box.left, width: box.width }}>
        <PressureBlob pressure={state.pressure} look={state.look} working={state.working} bars={false} />
      </div>
    </div>
  );
}

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <FloatingOrb />
  </React.StrictMode>,
);
