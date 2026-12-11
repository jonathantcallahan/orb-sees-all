import { useCallback, useEffect, useRef, useState } from "react";

/** The nearest box that scrolls a title, whose top edge cuts it while it's stuck. */
function scrollerOf(el: HTMLElement): HTMLElement | null {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const overflow = getComputedStyle(p).overflowY;
    if (overflow === "auto" || overflow === "scroll" || overflow === "overlay") return p;
  }
  return null;
}

/** Stuck: cut along its top by the edge it scrolls under, and not gone. A title only part in view at the bottom isn't stuck. */
export function isStuck(title: { top: number; bottom: number }, edge: number): boolean {
  return title.top < edge - 0.5 && title.bottom > edge;
}

/**
 * Whether a sticky title is stuck, its list scrolled up under it, for the hairline a stuck title draws
 * (as a chat's title has). The title must stick 1px past the edge its list clips at, so that edge cuts
 * it while it's stuck: `top: -1px`, or its top padding's height plus one.
 */
export function useStuck<T extends HTMLElement>(): [(el: T | null) => void, boolean] {
  const [stuck, setStuck] = useState(false);
  const stop = useRef<(() => void) | null>(null);
  const ref = useCallback((el: T | null) => {
    stop.current?.();
    stop.current = null;
    if (!el) return;
    const scroller = scrollerOf(el);
    const check = () => setStuck(isStuck(el.getBoundingClientRect(), scroller ? scroller.getBoundingClientRect().top + scroller.clientTop : 0));
    // Checked on every scroll too, not only when the observer sees the title come into or leave
    // full view: a jump (a reveal, a quick swipe) can take it from cut at the bottom to cut at the
    // top without that, and it was left unmarked, its tasks showing through it.
    const observer = new IntersectionObserver(check, { threshold: [0, 1] });
    observer.observe(el);
    const target: HTMLElement | Window = scroller ?? window;
    target.addEventListener("scroll", check, { passive: true });
    stop.current = () => {
      observer.disconnect();
      target.removeEventListener("scroll", check);
    };
  }, []);
  useEffect(() => () => stop.current?.(), []);
  return [ref, stuck];
}
