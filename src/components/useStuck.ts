import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Whether a sticky title is stuck, its list scrolled up under it, for the hairline a stuck title draws
 * (as a chat's title has). The title must stick 1px past the edge its list clips at, so that edge cuts
 * it while it's stuck: `top: -1px`, or its top padding's height plus one.
 */
export function useStuck<T extends HTMLElement>(): [(el: T | null) => void, boolean] {
  const [stuck, setStuck] = useState(false);
  const observer = useRef<IntersectionObserver | null>(null);
  const ref = useCallback((el: T | null) => {
    observer.current?.disconnect();
    observer.current = null;
    if (!el) return;
    observer.current = new IntersectionObserver(
      // Cut along its top, and not gone: a title only part in view at the bottom isn't stuck.
      ([e]) => setStuck(e.intersectionRatio > 0 && e.intersectionRatio < 1 && e.intersectionRect.top > e.boundingClientRect.top + 0.5),
      { threshold: [0, 1] },
    );
    observer.current.observe(el);
  }, []);
  useEffect(() => () => observer.current?.disconnect(), []);
  return [ref, stuck];
}
