import { useState } from "react";

/** The least a chat under details in a column, or the details over it, is kept to, in px. */
const MIN_PX = 120;
/** How far an arrow key moves the edge, as a share of the column. */
const STEP = 0.05;

const storageKey = (key: string) => `chat-height:${key}`;

function read(key: string): number | null {
  try {
    const v = Number(localStorage.getItem(storageKey(key)));
    return v > 0 && v < 1 ? v : null;
  } catch {
    return null;
  }
}

function write(key: string, share: number | null) {
  try {
    if (share === null) localStorage.removeItem(storageKey(key));
    else localStorage.setItem(storageKey(key), String(share));
  } catch {
    // Kept for this run only.
  }
}

/**
 * How much of its column a chat docked under details takes, as you last left it by dragging its top
 * edge (see ChatResizeHandle), remembered under `key` between launches; null for the area's own
 * default.
 */
export function useChatShare(key: string): [number | null, (share: number | null, save?: boolean) => void] {
  const [share, setShare] = useState<number | null>(() => read(key));
  const set = (next: number | null, save = true) => {
    setShare(next);
    if (save) write(key, next);
  };
  return [share, set];
}

/** A size for the chat at `share` of its column, kept clear of either end by MIN_PX. */
export const chatSize = (share: number) => `clamp(${MIN_PX}px, ${(share * 100).toFixed(2)}%, calc(100% - ${MIN_PX}px))`;

/**
 * The top edge of a chat docked under details in a column: drag it up or down to make the chat
 * taller or shorter, use the arrow keys once it has focus, or double-click it to go back to the
 * area's default. It sits inside the chat's section, whose parent is the column it splits.
 */
export function ChatResizeHandle({ share, onShare }: { share: number | null; onShare: (share: number | null, save?: boolean) => void }) {
  const [dragging, setDragging] = useState(false);
  const shareAt = (el: HTMLElement, clientY: number) => {
    const column = el.parentElement?.parentElement;
    if (!column) return null;
    const box = column.getBoundingClientRect();
    if (box.height <= 2 * MIN_PX) return null;
    const px = Math.min(Math.max(box.bottom - clientY, MIN_PX), box.height - MIN_PX);
    return px / box.height;
  };
  const current = (el: HTMLElement) => {
    const chat = el.parentElement;
    const column = chat?.parentElement;
    if (!chat || !column) return share ?? 0.33;
    return chat.getBoundingClientRect().height / column.getBoundingClientRect().height;
  };
  return (
    <div
      className={`chat-resize${dragging ? " dragging" : ""}`}
      role="separator"
      aria-orientation="horizontal"
      aria-label="Resize the chat"
      aria-valuenow={Math.round((share ?? 0) * 100) || undefined}
      tabIndex={0}
      title="Drag to resize the chat; double-click for its usual size"
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        setDragging(true);
      }}
      onPointerMove={(e) => {
        if (!dragging) return;
        const next = shareAt(e.currentTarget, e.clientY);
        if (next !== null) onShare(next, false);
      }}
      onPointerUp={(e) => {
        if (!dragging) return;
        setDragging(false);
        const next = shareAt(e.currentTarget, e.clientY);
        if (next !== null) onShare(next);
      }}
      onPointerCancel={() => setDragging(false)}
      onDoubleClick={() => onShare(null)}
      onKeyDown={(e) => {
        if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
        e.preventDefault();
        const next = Math.min(Math.max(current(e.currentTarget) + (e.key === "ArrowUp" ? STEP : -STEP), 0.1), 0.9);
        onShare(next);
      }}
    />
  );
}
