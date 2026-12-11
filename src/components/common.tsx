import { openUrl } from "@tauri-apps/plugin-opener";
import { JiraLinkMark } from "./JiraIcons";
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { setTaskState } from "../db";
import { formatWhen } from "../scheduler";
import type { ViewTask } from "../tasks";
import type { StepState } from "../sessions";
import { MOD } from "../platform";

export function ExternalLink({
  href,
  children,
  className,
  title,
  label,
  style,
}: {
  href?: string | null;
  children: ReactNode;
  className?: string;
  title?: string;
  /** The link's name for screen readers, when it shows only an icon. */
  label?: string;
  style?: CSSProperties;
}) {
  // Only web and mail addresses open: a link can come from a page, a message or Claude's reply.
  if (!href || !/^(?:https?:\/\/|mailto:)/i.test(href))
    return (
      <span className={className} title={title} aria-label={label} style={style}>
        {children}
      </span>
    );
  return (
    <a
      className={className}
      title={title}
      aria-label={label}
      style={style}
      href={href}
      onClick={(e) => {
        e.preventDefault();
        openUrl(href);
      }}
    >
      {children}
    </a>
  );
}

/** A keyboard shortcut as a small hint, e.g. ⌘D ("Ctrl" and the letter on Windows). */
export function Kbd({ keys, outlined }: { keys: string; outlined?: boolean }) {
  return (
    <kbd className={`kbd${outlined ? " outlined" : ""}${keys === "␣" ? " space" : keys === "↵" ? " return" : ""}`} aria-hidden>
      {keys}
    </kbd>
  );
}

/** A T-shirt, for a T-shirt size: drawn to fill its box as a Jira issue type's mark does, at the same size. */
export function TshirtIcon() {
  return (
    <svg className="tshirt-icon" width="12" height="12" viewBox="0 0 14 14" aria-hidden>
      <path d="M4.65 1.25 1 3.21l1.17 2.74 1.7-.66v7.44h6.26V5.29l1.69.66L13 3.21 9.35 1.25c-.39 1.04-1.3 1.7-2.35 1.7s-1.96-.66-2.35-1.7Z" />
    </svg>
  );
}

/** A warning: a triangle with "!", drawn in light gray lines, its words (if any) on hover and for screen readers. */
export function WarningIcon({ label }: { label?: string }) {
  return (
    <svg className="warning-icon" width="13" height="13" viewBox="0 0 13 13" {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}>
      {label && <title>{label}</title>}
      <path d="M5.6 2.1a1 1 0 0 1 1.8 0l4.3 7.9a1 1 0 0 1-.9 1.5H2.2a1 1 0 0 1-.9-1.5z" />
      <path d="M6.5 5.2v2.6M6.5 9.4v.05" />
    </svg>
  );
}

export function RefreshButton({
  busy,
  onClick,
  title,
  status,
  tip,
}: {
  busy: boolean;
  onClick: () => void;
  title: string;
  /** What the refresh is doing, for screen readers while it runs (the spinner alone is shown, with no tooltip). */
  status?: string;
  /** Shown as a tooltip on hover in place of the title, such as when it last refreshed; none while it runs. */
  tip?: ReactNode;
}) {
  const label = busy && status ? `${status}…` : title;
  const button = (
    <button className={`icon-button refresh${busy ? " busy" : ""}`} onClick={onClick} disabled={busy} title={busy || tip ? undefined : title} aria-label={label}>
      {busy ? <Spinner /> : "↻"}
    </button>
  );
  return <span className="refresh-wrap">{tip && !busy ? <HoverTip text={tip}>{button}</HoverTip> : button}</span>;
}

export function Checklist({ tasks, onChange, empty }: { tasks: ViewTask[]; onChange: () => void; empty?: string }) {
  if (!tasks.length) return empty ? <p className="muted small">{empty}</p> : null;
  return (
    <ul className="checklist">
      {tasks.map((t) => (
        <li key={t.id} className={t.done ? "done" : undefined}>
          <input
            type="checkbox"
            checked={t.done}
            onChange={async (e) => {
              await setTaskState(t.id, { status: e.target.checked ? "done" : "todo" });
              onChange();
            }}
          />
          <div className="task-body">
            <ExternalLink href={t.link} className="task-title">
              <JiraLinkMark href={t.link} />
              {t.title}
            </ExternalLink>
            {(t.detail || t.due) && (
              <div className="muted small">
                {t.detail}
                {t.detail && t.due && " · "}
                {t.due && <span className="due timestamp">Due {formatWhen(t.due)}</span>}
              </div>
            )}
          </div>
          <button
            className="icon-button dismiss"
            title="Dismiss"
            aria-label="Dismiss"
            onClick={async () => {
              await setTaskState(t.id, { dismissed: true });
              onChange();
            }}
          >
            <CloseIcon />
          </button>
        </li>
      ))}
    </ul>
  );
}

/** A time the way the app shows "updated …": just the time today, else the date and time. */
export function updatedText(at: string): string {
  const d = new Date(at);
  const today = d.toDateString() === new Date().toDateString();
  return d.toLocaleString([], today ? { hour: "numeric", minute: "2-digit" } : { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

/** Claude Code's working indicator: a star that grows through these glyphs and back. */
/**
 * Claude Code's working glyph, frame by frame. U+FE0E asks for the plain text form: WebView2 (on
 * Windows) otherwise draws ✳ as a green color emoji.
 */
export const SPINNER_FRAMES = ["·", "✢", "✳", "✶", "✻", "✽", "✻", "✶", "✳", "✢"].map((f) => (f === "·" ? f : `${f}\uFE0E`));

export function Spinner() {
  const [frame, setFrame] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setFrame((f) => (f + 1) % SPINNER_FRAMES.length), 120);
    return () => clearInterval(timer);
  }, []);
  return (
    <span className={`spinner${SPINNER_FRAMES[frame] === "·" ? " dot" : ""}`} aria-hidden>
      {SPINNER_FRAMES[frame]}
    </span>
  );
}

/** A message to post, editable in a centered modal before it goes out. Esc cancels; ⌘↩ (Ctrl+↩) sends. */
export function ComposeModal({
  heading,
  note,
  text,
  status,
  failed,
  busy,
  onChange,
  onCancel,
  onSend,
  actions,
  sendLabel = "Send",
  secondary,
  tall = false,
}: {
  heading: string;
  /** Where it will go, shown until there's a status to report. */
  note: string;
  text: string;
  status: string | null;
  failed: boolean;
  busy: boolean;
  onChange: (text: string) => void;
  onCancel: () => void;
  /** Without it there's nothing to send from here (an email you reply to in Gmail): Cancel reads Close. */
  onSend?: () => void;
  /** Extra footer actions, beside Cancel (e.g. Copy, Open thread). */
  actions?: ReactNode;
  /** The primary button's label; Send by default. */
  sendLabel?: string;
  /** Another way to send it, as a button just before the primary one (Create as draft). */
  secondary?: { label: string; title?: string; onClick: () => void };
  /** A taller editor, for a whole document. */
  tall?: boolean;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onCancel();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel]);
  // The editor grows to show all the text; only when the window would then be taller than the
  // screen does it stop growing and scroll (the modal's max height lets it shrink back to fit).
  const editor = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const fit = () => {
      const el = editor.current;
      if (!el) return;
      el.style.height = "auto";
      el.style.height = `${Math.min(el.scrollHeight + 2, window.innerHeight)}px`;
    };
    fit();
    // Again once layout has settled (fonts, styles), and whenever the window changes size.
    const frame = requestAnimationFrame(fit);
    window.addEventListener("resize", fit);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", fit);
    };
  }, [text]);

  // Portaled to <body>; clicks still bubble through React, so stop them before they select the project.
  return createPortal(
    <div
      className="modal-backdrop plan-modal-backdrop"
      onClick={(e) => {
        e.stopPropagation();
        onCancel();
      }}
    >
      <div className="modal plan-modal" role="dialog" aria-label={heading} onClick={(e) => e.stopPropagation()}>
        <header className="column-header">
          <h2>{heading}</h2>
        </header>
        <textarea
          ref={editor}
          autoFocus
          className="description-editor compose-editor"
          rows={tall ? 18 : 6}
          value={text}
          disabled={busy}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) onSend?.();
          }}
        />
        <div className="compose-note">
          <span className={`small ${failed ? "error" : "muted"} remind-status`}>{status ?? note}</span>
          {actions}
        </div>
        {/* The buttons sit under a line that runs the window's full width. */}
        <footer className="plan-modal-actions edit-actions compose-actions">
          <button className="cta-ghost" disabled={busy} onClick={onCancel}>
            {onSend ? "Cancel" : "Close"}
          </button>
          {secondary && (
            <button className="cta-ghost" disabled={busy || !text.trim()} onClick={secondary.onClick} title={secondary.title}>
              {secondary.label}
            </button>
          )}
          {onSend && (
            <button className="cta-primary" disabled={busy || !text.trim()} onClick={onSend} title={`${sendLabel} (${MOD}↩)`}>
              {sendLabel}
            </button>
          )}
        </footer>
      </div>
    </div>,
    document.body,
  );
}

/** The green dot after the name of a task, project or topic Mochi found something new about, until you open it. */
export function UnreadDot() {
  return <span className="unread-dot" role="img" aria-label="Updated" />;
}

/** Playback marks, drawn small in the text's color: the player's controls and the pomodoro timer's. */
const MEDIA_ICONS: Record<"previous" | "play" | "pause" | "next" | "stop" | "restart" | "fullscreen", ReactNode> = {
  previous: <path d="M2.2 2.2h1.7v7.6H2.2zM10.2 2.3v7.4L4.6 6z" />,
  play: <path d="M3.4 1.9v8.2L10.2 6z" />,
  pause: <path d="M2.9 2.2h2.2v7.6H2.9zM6.9 2.2h2.2v7.6H6.9z" />,
  next: <path d="M9.8 2.2H8.1v7.6h1.7zM1.8 2.3v7.4L7.4 6z" />,
  stop: <rect x="2.6" y="2.6" width="6.8" height="6.8" rx="1.3" />,
  // An arrow going back round, its head at the top pointing the way it turns.
  restart: (
    <>
      <path d="M5.3 2.6A3.9 3.9 0 1 1 2.6 4.5" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
      <path d="M5 .9 5.6 4.3 3.4 2.9z" />
    </>
  ),
  // Four corners, drawn in the restart arrow's stroke.
  fullscreen: <path d="M2 4.7V2h2.7M7.3 2H10v2.7M10 7.3V10H7.3M4.7 10H2V7.3" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />,
};

export function MediaIcon({ name }: { name: keyof typeof MEDIA_ICONS }) {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor" aria-hidden>
      {MEDIA_ICONS[name]}
    </svg>
  );
}

/** A close mark drawn as two strokes, so it centers exactly (the × character sits low in most fonts). */
export function CloseIcon({ size = 10 }: { size?: number }) {
  return (
    <svg className="close-icon" width={size} height={size} viewBox="0 0 10 10" aria-hidden>
      <path d="M2 2l6 6M8 2l-6 6" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

/** A section's folding label: its name in gray, how many it holds (when that's counted), and an arrow that turns as it opens (a project's details' Channels, Also called…). */
export function FoldLabel({ label, count, open, onToggle }: { label: string; count?: number; open: boolean; onToggle: () => void }) {
  return (
    <button className="fold-label" aria-expanded={open} onClick={onToggle}>
      {label}
      {count !== undefined && <span className="timestamp">{count}</span>}
      <svg className="fold-chevron" width="10" height="10" viewBox="0 0 10 10" aria-hidden>
        <path d="M3.5 2 6.5 5l-3 3" />
      </svg>
    </button>
  );
}

/** The arrow that folds a section away and opens it again. */
export function Disclosure({ open, what, onToggle }: { open: boolean; what: string; onToggle: () => void }) {
  return (
    <button className="task-toggle" aria-expanded={open} aria-label={open ? `Hide ${what}` : `Show ${what}`} onClick={onToggle}>
      <svg className={`disclosure${open ? " open" : ""}`} width="10" height="10" viewBox="0 0 10 10" aria-hidden>
        <path d="M3.5 2 6.5 5 3.5 8" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
  );
}

/**
 * Content that opens and closes smoothly, the same way task cards do: its height animates through a
 * one-row grid, its content fades in just after and out just before. The content is rendered once
 * it's first opened, then kept so closing can animate; while closed it's inert.
 */
export function Reveal({ open, children, className }: { open: boolean; children: ReactNode; className?: string }) {
  const [mounted, setMounted] = useState(open);
  const [shown, setShown] = useState(open);
  useEffect(() => {
    if (open && !mounted) {
      // Mount closed first, then open on the next frame, so the height has somewhere to animate from.
      setMounted(true);
      requestAnimationFrame(() => requestAnimationFrame(() => setShown(true)));
    } else setShown(open);
  }, [open]);
  return (
    <div className={`reveal${shown ? "" : " closed"}${className ? ` ${className}` : ""}`} inert={!shown} aria-hidden={!shown}>
      <div className="reveal-inner">{mounted && children}</div>
    </div>
  );
}

/** Characters a scrambling letter flips through: punctuation and a few funky ones. */
const SCRAMBLE_GLYPHS = "!<>-_/\\[]{}=+*^?#%&$@░▒▓◆◇○●◎※¤§¶∆∑∂ƒ≈≠∞λΩ";
const SCRAMBLE_MS = 500;

/**
 * Text that, when it changes, morphs from the old string into the new one: each letter flips
 * through random characters (some funky) and lands on its new letter at its own random moment,
 * all within half a second (or `duration`). With reduced motion it just changes. It shimmers too
 * (see .text-shimmer), as it's always something working.
 */
export function ScrambleText({ text, duration = SCRAMBLE_MS, from }: { text: string; duration?: number; from?: string }) {
  return <span className="scramble text-shimmer">{useScrambled(text, duration, from)}</span>;
}

/** The scramble as a string (ScrambleText's), for places that can't hold a span, like a placeholder. */
export function useScrambled(text: string, duration = SCRAMBLE_MS, from?: string): string {
  // `from` starts it from other text (scrambled noise, say) and morphs into `text` on first show.
  const [shown, setShown] = useState(from ?? text);
  const current = useRef(from ?? text);
  useEffect(() => {
    const from = current.current;
    if (from === text) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      current.current = text;
      setShown(text);
      return;
    }
    const length = Math.max(from.length, text.length);
    // Each position starts scrambling and settles at its own moment within the half second.
    const starts = Array.from({ length }, () => Math.random() * duration * 0.4);
    const ends = starts.map((s) => s + duration * 0.3 + Math.random() * (duration * 0.6 - s));
    const begin = performance.now();
    let frame = 0;
    const glyph = () => SCRAMBLE_GLYPHS[Math.floor(Math.random() * SCRAMBLE_GLYPHS.length)];
    const step = (now: number) => {
      const t = now - begin;
      let out = "";
      for (let i = 0; i < length; i++) {
        if (t >= ends[i]) out += text[i] ?? "";
        else if (t >= starts[i]) out += glyph();
        else out += from[i] ?? "";
      }
      current.current = out;
      setShown(out);
      if (t < duration) frame = requestAnimationFrame(step);
      else {
        current.current = text;
        setShown(text);
      }
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [text]);
  return shown;
}

/** How wide a tooltip can be, so one near the right edge is moved in to fit. */
const TIP_WIDTH = 300;

/**
 * A (?) icon that explains something in a tooltip: on hover, or on focus from the keyboard. Clicking
 * it does nothing else, so it can sit inside a button (a setting's label) without pressing it.
 */
export function InfoTip({ children, label = "More about this" }: { children: ReactNode; label?: string }) {
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  const show = (el: HTMLElement) => setAnchor(el.getBoundingClientRect());
  const hide = () => setAnchor(null);
  return (
    <span
      className="info-tip"
      role="img"
      tabIndex={0}
      aria-label={label}
      onMouseEnter={(e) => show(e.currentTarget)}
      onMouseLeave={hide}
      onFocus={(e) => show(e.currentTarget)}
      onBlur={hide}
      onClick={(e) => {
        e.stopPropagation();
        e.preventDefault();
      }}
    >
      {/* A solid gray disc with a white question mark. */}
      <svg width="12" height="12" viewBox="0 0 14 14" aria-hidden>
        <circle cx="7" cy="7" r="7" fill="currentColor" />
        <path d="M5.1 5.3a1.9 1.9 0 1 1 2.75 1.7c-.55.28-.85.65-.85 1.2v.35" fill="none" stroke="#fff" strokeWidth="1.5" strokeLinecap="round" />
        <circle cx="7" cy="10.6" r="0.85" fill="#fff" />
      </svg>
      {anchor &&
        createPortal(
          <div
            className="card info-tip-body"
            role="tooltip"
            style={{ left: Math.max(8, Math.min(anchor.left - 8, window.innerWidth - TIP_WIDTH - 8)), top: anchor.bottom + 6, maxWidth: TIP_WIDTH }}
          >
            {children}
          </div>,
          document.body,
        )}
    </span>
  );
}

/**
 * A plan step's marker: dashed when not started, turning while in progress, amber and still while waiting on you,
 * checked when done, a red bar when blocked on someone else, struck through when skipped.
 */
export function StepCircle({ state, human = false }: { state?: StepState; human?: boolean }) {
  return (
    <svg className={`step-circle${state ? ` ${state}` : ""}${human ? " human" : ""}`} width="12" height="12" viewBox="0 0 12 12" aria-hidden>
      {state === "skipped" ? (
        <>
          <circle cx="6" cy="6" r="5" fill="none" stroke="currentColor" strokeWidth="1.3" />
          <path d="M3.2 8.8 8.8 3.2" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
        </>
      ) : state === "blocked" ? (
        <>
          <circle cx="6" cy="6" r="5.5" fill="currentColor" />
          <path d="M3.5 6h5" stroke="var(--bg)" strokeWidth="1.5" strokeLinecap="round" />
        </>
      ) : state === "done" ? (
        <>
          <circle cx="6" cy="6" r="5.5" fill="currentColor" />
          <path d="M3.4 6.2 5.2 8l3.4-3.6" fill="none" stroke="var(--bg)" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
        </>
      ) : (
        <circle cx="6" cy="6" r="5" fill="none" stroke="currentColor" strokeWidth="1.3" strokeDasharray="2.4 1.8" />
      )}
    </svg>
  );
}

/**
 * Shows `text` in a small card under its child while it's hovered (the webview doesn't show native
 * title tooltips). With no text, renders the child alone.
 */
export function HoverTip({ text, whenClipped = false, children }: { text: ReactNode; whenClipped?: boolean; children: ReactNode }) {
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  if (!text) return <>{children}</>;
  return (
    <span
      className="hover-tip-anchor"
      onMouseEnter={(e) => {
        // `whenClipped`: only when the text in it (.clip-text) is cut short, on one line or after two,
        // since otherwise it's all there.
        const clip = e.currentTarget.querySelector<HTMLElement>(".clip-text");
        if (whenClipped && (!clip || (clip.scrollWidth <= clip.clientWidth && clip.scrollHeight - clip.clientHeight <= 1))) return;
        setAnchor(e.currentTarget.getBoundingClientRect());
      }}
      onMouseLeave={() => setAnchor(null)}
    >
      {children}
      {anchor && createPortal(<TipBox anchor={anchor} text={text} />, document.body)}
    </span>
  );
}

/**
 * HoverTip's card, under its anchor and starting at its left edge, moved left as far as it needs to
 * stay inside the window (by 8px), so one near the right edge isn't squeezed narrow against it.
 */
function TipBox({ anchor, text }: { anchor: DOMRect; text: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [left, setLeft] = useState(anchor.left);
  useLayoutEffect(() => {
    const width = ref.current?.offsetWidth ?? 0;
    setLeft(Math.max(8, Math.min(anchor.left, window.innerWidth - width - 8)));
  }, [anchor, text]);
  return (
    <div ref={ref} className="card meeting-card hover-tip small" role="tooltip" style={{ left, top: anchor.bottom + 6 }}>
      {text}
    </div>
  );
}

/**
 * Sizes a textarea to what's in it, growing and shrinking as it changes, so it never needs a scroll
 * bar or a resize handle. Pass anything else that changes its height (a placeholder) too.
 */
export function useAutoGrow(...deps: unknown[]) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    // scrollHeight leaves out the borders.
    el.style.height = `${el.scrollHeight + el.offsetHeight - el.clientHeight}px`;
  }, deps);
  return ref;
}

const Chevron = () => (
  <svg width="8" height="8" viewBox="0 0 8 8" aria-hidden>
    <path d="M1.5 3 4 5.5 6.5 3" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/**
 * A value you can change, as a badge the width of what it shows: clicking opens a small menu of
 * the choices under it. Every changeable value drawn as a badge uses it, so they look and work
 * alike. Escape or a click elsewhere closes the menu.
 */
export function BadgeSelect<T extends string>({
  label,
  value,
  options,
  empty = false,
  arrow = true,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  /** Nothing chosen yet: the badge's text is muted. */
  empty?: boolean;
  /** The small arrow saying it opens a menu. */
  arrow?: boolean;
  onChange: (value: T) => void;
}) {
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const close = () => setAnchor(null);
  useEffect(() => {
    if (!anchor) return;
    const onDown = (e: MouseEvent) => {
      if (!menu.current?.contains(e.target as Node) && !button.current?.contains(e.target as Node)) close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      close();
      button.current?.focus();
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey, true);
    // The chosen item takes focus, so the menu works from the keyboard.
    menu.current?.querySelector<HTMLButtonElement>(".on, button")?.focus();
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [anchor]);
  const text = options.find((o) => o.value === value)?.label ?? value;
  return (
    <>
      <button
        ref={button}
        type="button"
        className={`badge badge-select${empty ? " none" : ""}${anchor ? " open" : ""}`}
        aria-label={`${label}: ${text}`}
        aria-haspopup="menu"
        aria-expanded={!!anchor}
        onClick={(e) => (anchor ? close() : setAnchor(e.currentTarget.getBoundingClientRect()))}
      >
        {text}
        {arrow && <Chevron />}
      </button>
      {anchor &&
        createPortal(
          <div
            ref={menu}
            className="card badge-menu"
            role="menu"
            aria-label={label}
            style={{ left: Math.min(anchor.left, window.innerWidth - 240), top: anchor.bottom + 4 }}
            onKeyDown={(e) => {
              // Up and down move between the choices.
              if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
              e.preventDefault();
              const items = [...(menu.current?.querySelectorAll<HTMLButtonElement>("button") ?? [])];
              const at = items.indexOf(document.activeElement as HTMLButtonElement);
              items[(at + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length]?.focus();
            }}
          >
            {options.map((o) => (
              <button
                key={o.value}
                type="button"
                role="menuitemradio"
                aria-checked={o.value === value}
                className={`badge-menu-item${o.value === value ? " on" : ""}`}
                onClick={() => {
                  onChange(o.value);
                  close();
                  button.current?.focus();
                }}
              >
                {o.label}
              </button>
            ))}
          </div>,
          document.body,
        )}
    </>
  );
}

/** An on/off switch: a checkbox drawn as a sliding toggle. */
export function Switch({ label, checked, onChange, disabled }: { label: string; checked: boolean; onChange: (on: boolean) => void; disabled?: boolean }) {
  return <input type="checkbox" role="switch" className="switch" aria-label={label} checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />;
}

/** A small set of choices shown side by side, the picked one raised: for a setting with a few values (the visualizers have more). */
export function Segmented<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: ReactNode }[]; onChange: (v: T) => void }) {
  return (
    // A long row of choices (the visualizers) sits a little tighter, so it fits beside its label.
    <div className={`segmented${options.length > 5 ? " many" : ""}`} role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} role="radio" aria-checked={o.value === value} className={o.value === value ? "on" : undefined} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

/**
 * Text that's changed where it is: shown as text, it becomes editable in place when clicked (or with
 * Return, focused), in the same type, and is saved when it's left. Return saves it, and on several
 * lines ⌘Return does; Escape puts it back as it was. With nothing in it, `placeholder` shows, faint.
 */
export function InlineText({
  value,
  onSave,
  label,
  placeholder,
  multiline,
  display,
  className = "",
}: {
  value: string;
  onSave: (text: string) => void;
  label: string;
  placeholder: string;
  multiline?: boolean;
  /** How it shows while it isn't being changed, when that's not just the text. */
  display?: ReactNode;
  className?: string;
}) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(value);
  const box = useRef<HTMLTextAreaElement>(null);
  const fit = () => {
    const b = box.current;
    if (!b) return;
    b.style.height = "0px";
    b.style.height = `${b.scrollHeight}px`;
  };
  useLayoutEffect(() => {
    if (!editing || !box.current) return;
    fit();
    box.current.focus();
    box.current.setSelectionRange(box.current.value.length, box.current.value.length);
  }, [editing]);
  const start = () => {
    setText(value);
    setEditing(true);
  };
  const commit = () => {
    setEditing(false);
    const t = multiline ? text.trim() : text.replace(/\s+/g, " ").trim();
    if (t !== value) onSave(t);
  };
  if (editing)
    return (
      <textarea
        ref={box}
        className={`inline-text editing ${className}`}
        value={text}
        rows={1}
        aria-label={label}
        placeholder={placeholder}
        onChange={(e) => {
          setText(e.target.value);
          fit();
        }}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            setText(value);
            setEditing(false);
          } else if (e.key === "Enter" && (!multiline || e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            e.currentTarget.blur();
          }
        }}
      />
    );
  return (
    <span
      role="button"
      tabIndex={0}
      aria-label={`${label}: ${value || "none"}. Click to change it`}
      className={`inline-text${value ? "" : " empty"} ${className}`}
      onClick={start}
      onKeyDown={(e) => {
        if (e.key !== "Enter" && e.key !== " ") return;
        e.preventDefault();
        start();
      }}
    >
      {value ? (display ?? value) : placeholder}
    </span>
  );
}
