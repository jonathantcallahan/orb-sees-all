import { PaperLamp } from "./PaperLamp";
import { revealTask } from "./TaskCard";
import { showDetailTab } from "../viewMode";
import { useAreaOn } from "../features";
import { createPortal } from "react-dom";
import { openUrl } from "@tauri-apps/plugin-opener";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { setTaskState } from "../db";
import { localDate } from "../scheduler";
import { clockMinutes, dayRange, layoutDay, nowOffset } from "../calendar";
import { breakEventNow, busyTimes, focusCalendar, focusNow, holdDeadZones, isBreakEvent, meetingNow, nowOnCalendar, planDay, spanWithout, trackCalendar, trackDeadZones, useDeadStarts, useKeptBlocks, useTodayTasks, type DayPlan, type TaskSlot } from "../dayPlan";
import { FocusKind } from "./FocusKind";
import type { CalendarDay, CalendarEvent } from "../schema";
import { stateOf, type Pressure, type TaskState } from "../tasks";
import { MediaIcon, Spinner } from "./common";
import { ChoiceMenu, useDismiss } from "./TaskFilters";
import { PressureBlob, type OrbLook } from "./PressureBlob";
import { floatOrb, onOrb, useFloatingOrbState } from "../orbMode";
import { useJobStatus } from "../useAppData";
import { PomodoroField } from "./PomodoroField";
import { setFocusMode } from "../focusMode";
import {
  formatRemaining,
  restartPomodoro,
  restartPomodoroBlock,
  setPomodoroBusy,
  setPomodoroPhase,
  stopPomodoro,
  togglePomodoroPause,
  usePomodoro,
  usePomodoroActive,
  usePomodoroForPlan,
  usePomodoroSettings,
  usePomodoroStopped,
  type PomodoroPhase,
} from "../pomodoro";

/** Pixels per minute on the day grid (72px an hour). */
/**
 * Pixels per minute on the day grid (174px an hour): tall enough that even a 15-minute meeting
 * shows both its lines, the title and then its time with the prep count, with room around them.
 */
const PX_PER_MIN = 2.9;
/** The shortest a task's block can be, in px, and still hold its title (a line, its padding and borders). */
const TASK_TITLE_MIN_PX = 20;
/** Space kept clear above and below each event, so blocks don't touch hour lines or each other. */
const EVENT_INSET_BOTTOM = 2;
/** The hour line is a 1px rule drawn below its mark, so the top gap counts it to match the bottom. */
const EVENT_INSET_TOP = EVENT_INSET_BOTTOM + 1;

const time = (when: string | number) => new Date(when).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
/** "meet.google.com" from a call link, tolerating a malformed URL from the model. */
const hostOf = (url: string) => {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
};
/** How close (px) an hour label can sit to the now line before the line's time would overlap it. */
const NOW_LABEL_CLEARANCE = 13;
/**
 * A time split into its number and its AM/PM, so the Detail view's rail can drop the AM/PM (see
 * .time-period); 24-hour locales have none to drop.
 */
function TimeParts({ date, minutes }: { date: Date; minutes: boolean }) {
  const parts = new Intl.DateTimeFormat([], { hour: "numeric", ...(minutes ? { minute: "2-digit" } : {}) }).formatToParts(date);
  const period = parts.filter((p) => p.type === "dayPeriod").map((p) => p.value).join("");
  const number = parts.filter((p) => p.type !== "dayPeriod").map((p) => p.value).join("").trim();
  return (
    <>
      {number}
      {period && <span className="time-period"> {period}</span>}
    </>
  );
}
const hourLabel = (h: number) => <TimeParts date={new Date(2000, 0, 1, h)} minutes={false} />;

/**
 * The current time, refreshed every `everyMs`. The calendar's is every few seconds: often enough
 * that it and the now line move a pixel at a time (2.9px a minute is one about every 20s) instead
 * of a few at once each minute.
 */
function useNow(everyMs = 3_000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), everyMs);
    return () => clearInterval(id);
  }, [everyMs]);
  return now;
}

function VideoIcon() {
  return (
    <svg width="14" height="10" viewBox="0 0 14 10" aria-hidden>
      <rect x="0.5" y="1" width="9" height="8" rx="2" fill="currentColor" />
      <path d="M10 4 L13.5 1.8 V8.2 L10 6 Z" fill="currentColor" />
    </svg>
  );
}

/** How long a meeting's card stays up after the pointer leaves, so it can travel over to the card. */
const CARD_LINGER_MS = 250;

/** A meeting's prep items not dismissed, and how many are done. */
function prepOf(ev: CalendarEvent, states: Map<string, TaskState>) {
  const items = ev.prep.filter((p) => !stateOf(states, p.id).dismissed);
  return { items, done: items.filter((p) => stateOf(states, p.id).done).length };
}

/**
 * Details shown while hovering a meeting: what it's about, and its prep as a checklist you can tick
 * off right there, each item's link as a chip. The pointer can move from the meeting onto the card.
 */
function MeetingCard({
  ev,
  anchor,
  states,
  onChange,
  onEnter,
  onLeave,
}: {
  ev: CalendarEvent;
  anchor: DOMRect;
  states: Map<string, TaskState>;
  onChange: () => void;
  onEnter: () => void;
  onLeave: () => void;
}) {
  // Each prep item is a task, opened in Tasks: not while Tasks is off.
  const tasksShown = useAreaOn("tasks");
  const width = 280;
  // Beside the block, kept inside the window. In the lower half of the window it
  // grows upward from the block's bottom edge so it isn't cut off.
  const left = Math.min(anchor.right + 6, window.innerWidth - width - 8);
  const prep = prepOf(ev, states);
  const vertical = anchor.top > window.innerHeight / 2 ? { bottom: Math.max(8, window.innerHeight - anchor.bottom) } : { top: anchor.top };
  // Rendered into <body>: inside the column it would sit under the next column's layer.
  return createPortal(
    <div className="card meeting-card" style={{ left, width, ...vertical }} role="dialog" aria-label={ev.title} onMouseEnter={onEnter} onMouseLeave={onLeave}>
      <div className="meeting-card-title">{ev.title}</div>
      <div className="timestamp small">
        {time(ev.start)} – {time(ev.end)}
        {ev.video_link && ` · ${hostOf(ev.video_link)}`}
      </div>
      {ev.summary && <p className="small">{ev.summary}</p>}
      {ev.attendees.length > 0 && <div className="muted small">With {ev.attendees.join(", ")}</div>}
      {prep.items.length > 0 && (
        <>
          <h4>
            Prep <span className="timestamp">{prep.done}/{prep.items.length}</span>
          </h4>
          <ul className="checklist small meeting-prep">
            {prep.items.map((p) => {
              const done = stateOf(states, p.id).done;
              return (
                <li key={p.id} className={done ? "done" : undefined}>
                  <input
                    type="checkbox"
                    checked={done}
                    aria-label={p.title}
                    onChange={async (e) => {
                      // Prep you haven't touched is in Today without saying so (see TaskColumn): it says so
                      // now, so it stays there once it's done.
                      await setTaskState(p.id, { status: e.target.checked ? "done" : "todo", ...(states.has(p.id) ? {} : { todayOn: localDate(new Date()) }) });
                      onChange();
                    }}
                  />
                  <div className="task-body">
                    <span className="task-title">{p.title}</span>
                    {/* Each prep item is a task too: open its card in Tasks. */}
                    {tasksShown && (
                    <button
                      className="link-button small more-link prep-view-task"
                      onClick={() => {
                        revealTask(p.id);
                        showDetailTab("tasks");
                      }}
                    >
                      View in tasks
                    </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>,
    document.body,
  );
}

function DayGrid({
  events: all,
  states,
  pomodoroOn,
  pomodoroActive,
  onChange,
}: {
  events: CalendarEvent[];
  states: Map<string, TaskState>;
  /** The pomodoro timer is on in Settings: the calendar rests half an hour back rather than an hour. */
  pomodoroOn: boolean;
  /** A series is running (or paused), not stopped: its current block is drawn. */
  pomodoroActive: boolean;
  onChange: () => void;
}) {
  // The time here, not in the column, so only the calendar redraws as it moves.
  const now = useNow();
  // Meetings you declined don't take up space on your day.
  const events = all.filter((ev) => ev.my_response !== "declined");
  // The grid is the whole day, midnight to midnight, in its own scroll box under the header. It rests
  // an hour before now (see dayRange), so only the last hour of the past shows, and can be scrolled
  // up to earlier in the day or down to midnight; see useRestingScroll. While the pomodoro timer is
  // on, it takes room from the column, so the calendar rests only half an hour back (stopped too,
  // so stopping it doesn't move the calendar).
  const range = { startHour: 0, endHour: 24 };
  // Both on whole pixels, and from the same time, so as the day goes on the calendar and the now
  // line step together, one pixel at a time, and never shimmy against each other.
  const restPx = wholePx(dayRange(events, now, pomodoroOn ? 30 : 60).startHour * 60 * PX_PER_MIN);
  // Every whole hour from the start on, midnight at the bottom included.
  const firstHour = Math.ceil(range.startHour);
  const hours = Array.from({ length: range.endHour - firstHour + 1 }, (_, i) => firstHour + i);
  // Breaks on the calendar (lunch) are drawn as breaks, not meetings.
  const placed = layoutDay(events.filter((ev) => !isBreakEvent(ev)), range);
  const lunches = events.filter((ev) => isBreakEvent(ev) && ev.my_response !== "declined");
  const { slots, dead, breaks } = useDayPlan(events, states, now);
  // Tasks finished in their block keep it, ended when they were done (see followCalendar).
  const kept = useKeptBlocks(localDate(now)).filter((k) => stateOf(states, k.id).done);
  const nowTop = nowOffset(now, range);
  const [hover, setHover] = useState<{ ev: CalendarEvent; anchor: DOMRect } | null>(null);
  // Leaving a meeting closes its card a moment later, unless the pointer arrives on the card.
  const linger = useRef<number>(0);
  const keep = () => window.clearTimeout(linger.current);
  const release = () => {
    keep();
    linger.current = window.setTimeout(() => setHover(null), CARD_LINGER_MS);
  };
  useEffect(() => keep, []);
  const minutes = (range.endHour - range.startHour) * 60;
  // Where the now line sits, in px, and which hour labels its time would sit on top of: those step
  // aside (the Detail view shows the time beside the line; see .now-label).
  const nowPx = nowTop != null ? wholePx(nowTop * PX_PER_MIN) : null;
  const nearNow = (h: number) => nowPx != null && Math.abs((h - range.startHour) * 60 * PX_PER_MIN - nowPx) < NOW_LABEL_CLEARANCE;

  const scroll = useRestingScroll(restPx, () => setHover(null));

  return (
    <div className="day-scroll" {...scroll}>
    <div className="day-grid" style={{ height: minutes * PX_PER_MIN + 8 }}>
      {hours.map((h) => (
        <div key={h} className={`hour${nearNow(h) ? " near-now" : ""}`} style={{ top: (h - range.startHour) * 60 * PX_PER_MIN }}>
          <span className="hour-label">{hourLabel(h)}</span>
        </div>
      ))}
      <div className="events">
        {pomodoroActive && <PomodoroBlock range={range} cuts={[...dead, ...busyTimes(events)]} />}
        {dead.map(([from, to]) => {
          const place = blockPlace(from, to, range);
          return place && <DeadZone key={from} name="Pre-meeting dead zone" when={`${time(from)} – ${time(to)}`} style={place.style} />;
        })}
        {breaks.map(([from, to]) => {
          const place = blockPlace(from, to, range);
          return place && <DeadZone key={from} name="Break" when={`${time(from)} – ${time(to)}`} style={place.style} />;
        })}
        {lunches.map((ev) => {
          const place = blockPlace(new Date(ev.start).getTime(), new Date(ev.end).getTime(), range);
          return place && <DeadZone key={ev.id} name={ev.title} when={`${time(ev.start)} – ${time(ev.end)}`} style={place.style} />;
        })}
        {kept.map((k) => {
          const place = blockPlace(k.start, k.end, range);
          if (!place) return null;
          return <TaskBlock key={`done:${k.id}:${k.start}`} slot={{ ...k, part: 1, parts: 1 }} place={place.style} past done />;
        })}
        {slots.map((slot) => {
          const place = blockPlace(slot.start, slot.end, range);
          if (!place) return null;
          return <TaskBlock key={`${slot.id}:${slot.part}`} slot={slot} place={place.style} past={slot.end < now.getTime()} />;
        })}
        {placed.map(({ event: ev, top, height, column, columns }) => {
          const past = new Date(ev.end) < now;
          const current = !past && new Date(ev.start) <= now;
          // The call is worth surfacing from 10 minutes before until the meeting ends.
          const joinSoon = !past && new Date(ev.start).getTime() - now.getTime() <= 10 * 60_000;
          // Drawn height decides what fits: the name always, then the time with the prep count beside it.
          const px = Math.max(height * PX_PER_MIN - EVENT_INSET_TOP - EVENT_INSET_BOTTOM, 18);
          const prep = prepOf(ev, states);
          return (
            <div
              key={ev.id}
              role="link"
              tabIndex={0}
              className={`event-block rsvp-${ev.my_response ?? "accepted"}${past ? " past" : ""}${current ? " current" : ""}`}
              title={ev.my_response === "tentative" ? "You said maybe" : ev.my_response === "needs_action" ? "You haven't responded" : undefined}
              style={{
                top: top * PX_PER_MIN + EVENT_INSET_TOP,
                height: px,
                left: `${(column / columns) * 100}%`,
                width: `calc(${100 / columns}% - 2px)`,
              }}
              onClick={() => ev.link && openUrl(ev.link)}
              onKeyDown={(e) => e.key === "Enter" && ev.link && openUrl(ev.link)}
              onMouseEnter={(e) => {
                keep();
                setHover({ ev, anchor: e.currentTarget.getBoundingClientRect() });
              }}
              onMouseLeave={release}
            >
              <span className="event-name">{ev.title}</span>
              {px >= 34 && (
                <span className="event-when">
                  {time(ev.start)}
                  {prep.items.length > 0 && (
                    // One small circle per prep item, filled once it's done, the size of the orb's stat dots.
                    <span className={`event-prep${prep.done === prep.items.length ? " complete" : ""}`} aria-label={`${prep.done} of ${prep.items.length} prep done`}>
                      {prep.items.map((item, i) => (
                        <span key={item.id ?? i} className={`prep-dot${stateOf(states, item.id).done ? " done" : ""}`} />
                      ))}
                    </span>
                  )}
                </span>
              )}
              {ev.video_link && !past && (
                <button
                  className={`join${joinSoon ? " soon" : ""}`}
                  title={`Join the call (${hostOf(ev.video_link)})`}
                  aria-label="Join the call"
                  onClick={(e) => {
                    e.stopPropagation();
                    openUrl(ev.video_link!);
                  }}
                >
                  <VideoIcon />
                </button>
              )}
            </div>
          );
        })}
      </div>
      {nowPx != null && (
        <div className="now-line" style={{ top: nowPx }}>
          <span className="now-label">
            <TimeParts date={now} minutes />
          </span>
        </div>
      )}
      {hover && <MeetingCard ev={hover.ev} anchor={hover.anchor} states={states} onChange={onChange} onEnter={keep} onLeave={release} />}
    </div>
    </div>
  );
}

type DayRange = { startHour: number; endHour: number };

/**
 * A task's block on the calendar (see useDayPlan), or with \`done\` the block a task was finished in,
 * its title struck through. Too short to hold its title, it carries it on its top edge instead, the
 * edge broken around it, as a fieldset's is around its legend.
 */
function TaskBlock({ slot, place, past, done = false }: { slot: TaskSlot; place: { top: number; height: number }; past: boolean; done?: boolean }) {
  const short = place.height < TASK_TITLE_MIN_PX;
  const label = useRef<HTMLSpanElement>(null);
  // How wide the title on the edge is, for the break in the edge behind it.
  const [gap, setGap] = useState(0);
  useLayoutEffect(() => {
    const el = label.current;
    if (!el) return;
    const measure = () => setGap(el.offsetWidth);
    measure();
    const seen = new ResizeObserver(measure);
    seen.observe(el);
    return () => seen.disconnect();
  }, [short]);
  const when = `${time(slot.start)} – ${time(slot.end)}${slot.parts > 1 ? `, part ${slot.part} of ${slot.parts}` : ""}`;
  const open = () => openTaskInList(slot.id);
  return (
    <>
      <div
        role="link"
        tabIndex={0}
        aria-label={short ? slot.title : undefined}
        className={`event-block task-block${past ? " past" : ""}${done ? " done" : ""}${short ? " edge-titled" : ""}`}
        title={when}
        style={{ ...place, left: 0, width: "calc(100% - 2px)", ...(short ? { "--edge-gap": `${gap}px` } : {}) }}
        onClick={open}
        onKeyDown={(e) => e.key === "Enter" && open()}
      >
        {!short && <span className="event-name">{slot.title}</span>}
        {place.height >= 34 && <span className="event-when">{time(slot.start)}</span>}
      </div>
      {short && (
        <span ref={label} className={`task-edge-title${past ? " past" : ""}`} aria-hidden title={when} style={{ top: place.top }} onClick={open}>
          {slot.title}
        </span>
      )}
    </>
  );
}

/** Opens a task in Tasks, as a meeting's prep items do. */
function openTaskInList(id: string) {
  revealTask(id);
  showDetailTab("tasks");
}

/**
 * Today's open tasks on the calendar, in the times laid out for them, and the dead zones before
 * meetings (see dayPlan): from the list as Tasks last showed it, less any finished or dismissed since.
 */
function useDayPlan(events: CalendarEvent[], states: Map<string, TaskState>, now: Date): DayPlan {
  const day = localDate(now);
  // With Tasks off there's no list to lay out.
  const tasksOn = useAreaOn("tasks");
  const tasks = useTodayTasks(day).filter((t) => {
    if (!tasksOn) return false;
    const st = stateOf(states, t.id);
    return !st.done && !st.dismissed;
  });
  const midnight = new Date(now);
  midnight.setHours(24, 0, 0, 0);
  const timer = usePomodoroForPlan(now.getTime());
  const plan = planDay(tasks, busyTimes(events), now.getTime(), midnight.getTime(), timer);
  // A task finished in its block keeps the block (see followCalendar).
  useEffect(() => {
    if (!tasksOn) return;
    trackCalendar(day, plan.slots, (id) => {
      const st = stateOf(states, id);
      const at = st.done && st.doneAt ? Date.parse(st.doneAt) : NaN;
      return Number.isNaN(at) ? null : at;
    }, now.getTime());
  });
  // A dead zone under way stays where it began, rather than shrinking as now moves (see holdDeadZones).
  useEffect(() => trackDeadZones(plan.dead, now.getTime()));
  const held = useDeadStarts();
  const dead = holdDeadZones(plan.dead, held, plan.slots);
  // The timer is held through meetings and the dead zones under way, which aren't focus on a task.
  const busyRaw = JSON.stringify([...busyTimes(events), ...dead.filter(([from]) => from <= now.getTime())]);
  useEffect(() => setPomodoroBusy(JSON.parse(busyRaw)), [busyRaw]);
  return { ...plan, dead };
}

/** Minutes from the top of the calendar to time \`t\`, kept on today (the day it shows). */
function minutesInDay(t: number, range: DayRange): number {
  const midnight = new Date();
  midnight.setHours(0, 0, 0, 0);
  return Math.min(Math.max(clockMinutes(t, midnight) - range.startHour * 60, 0), (range.endHour - range.startHour) * 60);
}

/** Where a block from \`from\` to \`to\` sits on the calendar, in px, or null when it isn't on today. */
/** A dead zone before a meeting, a long break or a break on the calendar (lunch), drawn on it: a faint outline, with its name at the top left when there's room (see .dead-zone). */
function DeadZone({ name, when, style }: { name: string; when: string; style: { top: number; height: number } }) {
  return (
    <div className="dead-zone" title={when} style={{ ...style, left: 0, width: "calc(100% - 2px)" }}>
      {style.height >= 17 && <span className="event-name">{name}</span>}
    </div>
  );
}

function blockPlace(from: number, to: number, range: DayRange) {
  const top = minutesInDay(from, range);
  const bottom = minutesInDay(to, range);
  if (bottom <= top) return null;
  return { top, style: { top: wholePx(top * PX_PER_MIN) + EVENT_INSET_TOP, height: Math.max(wholePx((bottom - top) * PX_PER_MIN) - EVENT_INSET_TOP - EVENT_INSET_BOTTOM, 4) } };
}

/**
 * The pomodoro's current block on the calendar, its full length up to when it will end, under the
 * meetings: no title, just a field of small dots (see PomodoroField), steady down to now and
 * pulsing after, so it doesn't read as a meeting. Hidden while paused; carried on, its start has
 * moved later by the pause rather than the block stretching over it. A block running past midnight
 * runs off its bottom. None is drawn over a dead zone before a meeting or under a meeting (\`cuts\`,
 * both), where it would show past the meeting's right edge; nor after one that's still to come or under
 * way, until the block's time after it begins.
 */
function PomodoroBlock({ range, cuts }: { range: DayRange; cuts: [number, number][] }) {
  // The timer ticks every second; only the block redraws for it, not the calendar around it.
  const block = usePomodoro();
  if (!block || block.paused) return null;
  return (
    <>
      {spanWithout([block.start, block.end], cuts)
        .filter(([from]) => from <= Date.now())
        .map(([from, to]) => {
        const place = blockPlace(from, to, range);
        return (
          place && (
            <div key={from} className={`pomodoro-block ${block.phase}`} style={place.style} aria-hidden>
              <PomodoroField doneY={() => minutesInDay(Date.now(), range) * PX_PER_MIN - wholePx(place.top * PX_PER_MIN) - EVENT_INSET_TOP} />
            </div>
          )
        );
      })}
    </>
  );
}

const PHASES: { value: PomodoroPhase; label: string }[] = [
  { value: "focus", label: "Focus" },
  { value: "break", label: "Break" },
];

/**
 * The kind of block the timer is in, Focus or Break (Stopped while it's stopped), shimmering while
 * it runs. It opens a menu of the two: picking the other switches to it from its full length.
 */
function PhaseSelect({ phase, running }: { phase: PomodoroPhase | null; running: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  useDismiss(open, ref, () => setOpen(false));
  const label = PHASES.find((p) => p.value === phase)?.label ?? "Stopped";
  return (
    <span className="multi-filter pomodoro-phase-wrap" ref={ref}>
      <button className={`pomodoro-phase${open ? " open" : ""}`} aria-label={`Timer: ${label}`} aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className={running ? "text-shimmer" : undefined}>{label}</span>
      </button>
      {open && (
        <ChoiceMenu
          name="Timer"
          value={phase}
          options={PHASES}
          className="pomodoro-phase-menu"
          onPick={(p) => {
            setOpen(false);
            setPomodoroPhase(p);
          }}
        />
      )}
    </span>
  );
}

/**
 * The pomodoro timer's controls, on Current focus's second row just before its countdown (see CurrentFocus):
 * the kind of block it's in (see PhaseSelect). Pointing at it shows a
 * small menu below the pointer, like Refresh's: Restart series (from the first focus session), then
 * under a line Pause (Resume while paused), Restart timer (the block it's in, from its full length),
 * Stop and Full screen (see FocusMode) as a row of icons.
 * Stopped, it reads Stopped, and only Start works in its menu. During a meeting (one of \`events\`
 * you haven't declined) it reads In a meeting, during a break on the calendar (lunch; see
 * isBreakEvent) On a break, and held through a dead zone, when it carries on (see heldThrough). The
 * menu's still there then, to stop it, or with Pause to keep it paused after.
 */
export function PomodoroTimer({ events }: { events: CalendarEvent[] }) {
  // Ticking every second here, not in the column, so only the timer redraws.
  const timer = usePomodoro();
  const stopped = usePomodoroStopped();
  const now = useNow();
  const meeting = meetingNow(events, now.getTime());
  const lunch = !meeting && breakEventNow(events, now.getTime());
  const row = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  // The menu opens below where the pointer comes onto the timer, kept inside the column (which clips
  // past its edges), and stays there while the pointer moves.
  const place = (e: React.MouseEvent) => {
    const el = row.current;
    const card = menu.current;
    if (!el || !card || card.contains(e.target as Node)) return;
    const box = el.getBoundingClientRect();
    const column = el.closest(".column")?.getBoundingClientRect() ?? box;
    const left = Math.min(Math.max(e.clientX - card.offsetWidth / 2, column.left + 8), column.right - 8 - card.offsetWidth);
    card.style.left = `${left - box.left}px`;
  };
  if (!timer && !stopped) return null;
  const busy = meeting ? "In a meeting" : lunch ? "On a break" : timer?.heldUntil ? `Paused until ${time(timer.heldUntil)}` : null;
  // Held, it carries on by itself: Pause keeps it paused after.
  const running = !!timer && (!timer.paused || !!timer.heldUntil);
  const play = !timer ? "Start" : timer.heldUntil ? "Stay paused after" : timer.paused ? "Resume" : "Pause";
  return (
    <div ref={row} className={`pomodoro${busy ? " in-meeting" : timer ? ` ${timer.phase}` : ""}${timer?.paused && !busy ? " paused" : ""}`} onMouseEnter={place}>
      {busy ? <span className="pomodoro-phase">{busy}</span> : <PhaseSelect phase={timer?.phase ?? null} running={!!timer && !timer.paused} />}
      <div ref={menu} className="card menu-card pomodoro-tip small" role="menu" aria-label="Pomodoro timer">
        <button role="menuitem" className="link-button small" disabled={!timer} onClick={restartPomodoro}>
          Restart series
        </button>
        <div className="menu-divider" role="separator" />
        <div className="pomodoro-controls">
          <button role="menuitem" className="link-button small" aria-label={play} title={play} onClick={timer ? togglePomodoroPause : restartPomodoro}>
            <MediaIcon name={running ? "pause" : "play"} />
          </button>
          <button role="menuitem" className="link-button small" aria-label="Restart timer" title="Restart timer" disabled={!timer} onClick={restartPomodoroBlock}>
            <MediaIcon name="restart" />
          </button>
          <button role="menuitem" className="link-button small" aria-label="Stop" title="Stop" disabled={!timer} onClick={stopPomodoro}>
            <MediaIcon name="stop" />
          </button>
          <button role="menuitem" className="link-button small" aria-label="Full screen" title="Full screen" disabled={!timer} onClick={() => setFocusMode(true)}>
            <MediaIcon name="fullscreen" />
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Current focus, above the calendar's date while the timer is on: what the calendar has now (see
 * nowOnCalendar), a meeting, a task's block, a break or a dead zone, after a little icon spelling
 * which (MEET, TASK, REST or FREE; see FocusKind), and on a row of its own under it the timer's
 * controls (see PomodoroTimer), then a countdown.
 * During a meeting it counts down to the meeting's end; otherwise, while a series runs (or is
 * paused), the pomodoro timer's time left; stopped, to the end of what the calendar has. In a dead
 * zone before a meeting it has neither the controls nor a countdown, so no second row. It follows
 * the calendar, which lays Today's tasks out in their order, so nothing is dragged into it.
 */
export function CurrentFocus({ events, states }: { events: CalendarEvent[]; states: Map<string, TaskState> }) {
  const now = useNow(1_000);
  const plan = useDayPlan(events, states, now);
  const forPlan = usePomodoroForPlan(now.getTime());
  const timer = usePomodoro();
  const at = nowOnCalendar(plan, events, forPlan.rest, now.getTime());
  const { name, left, paused } = focusNow(at, timer, now.getTime());
  const dead = at?.kind === "dead";
  const countdown = left === null ? null : formatRemaining(left);
  return (
    <div className="pomodoro-task">
      <h4 className="section-title pomodoro-title">Current focus</h4>
      <div className={`current-focus-now ${at?.kind ?? "nothing"}`}>
        {at && <FocusKind kind={at.kind} />}
        {name ? (
          <span className="current-focus-name" title={name}>
            {name}
          </span>
        ) : (
          <span className="current-focus-name muted">Nothing on the calendar now</span>
        )}
      </div>
      {!dead && (
        <div className={`current-focus-controls${paused ? " paused" : ""}`}>
          <PomodoroTimer events={events} />
          {countdown && (
            <span className="pomodoro-time timestamp" role="timer" aria-label={`${name ?? "Nothing on the calendar"}, ${countdown} left${paused ? ", paused" : ""}`}>
              {countdown}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * A length on whole pixels, so the calendar's scroll and what's drawn over it land on the same ones
 * (a scroll position may not take part of a pixel) and step together.
 */
const wholePx = (px: number) => Math.round(px);

/** How long the calendar takes to ease back to where it rests, after you've scrolled it and left. */
const RETURN_MS = 1500;
/** How long it takes to glide to a new resting point (the pomodoro timer turned on, say). */
const GLIDE_MS = 700;
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

/**
 * The calendar's scroll box: it sits at `restPx` (an hour before now), following it as the day goes
 * on, a pixel at a time; a bigger move (the pomodoro timer turned on, waking from sleep) glides
 * there instead. Scroll it yourself and it stays where you put it while the pointer is over it;
 * leave, and it eases back over a second and a half. Only your own scrolling (wheel, touch, keys)
 * moves it off.
 */
function useRestingScroll(restPx: number, onUserScroll: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  const restPxRef = useRef(restPx);
  restPxRef.current = restPx;
  /** Scrolled away by the user, and not yet sent back. */
  const away = useRef(false);
  const frame = useRef(0);
  const stopReturn = () => cancelAnimationFrame(frame.current);
  /** Placed at its first resting point yet. */
  const placed = useRef(false);
  // Eases from where it is to the resting point (as it is each frame) over `ms`, then is at rest.
  const easeBack = (el: HTMLDivElement, ms: number) => {
    const from = el.scrollTop;
    const begin = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - begin) / ms);
      el.scrollTop = from + (restPxRef.current - from) * easeInOut(t);
      if (t < 1) frame.current = requestAnimationFrame(step);
      else {
        frame.current = 0;
        away.current = false;
      }
    };
    stopReturn();
    frame.current = requestAnimationFrame(step);
  };
  // At rest it follows the resting point: a pixel at a time, or gliding when it's further.
  useLayoutEffect(() => {
    const el = ref.current;
    // Scrolled away, or already easing toward it (which follows the point as it moves).
    if (!el || away.current || frame.current) return;
    // Where it can actually get to: late in the day the point is past the bottom of the scroll.
    const reachable = Math.min(restPx, Math.max(0, el.scrollHeight - el.clientHeight));
    if (!placed.current || Math.abs(el.scrollTop - reachable) <= 2) el.scrollTop = restPx;
    else easeBack(el, GLIDE_MS);
    placed.current = true;
  }, [restPx]);
  useEffect(() => stopReturn, []);
  const leftAlone = () => {
    stopReturn();
    frame.current = 0;
    away.current = true;
    onUserScroll();
  };
  return {
    ref,
    onWheel: leftAlone,
    onTouchMove: leftAlone,
    onKeyDown: (e: React.KeyboardEvent) => {
      if (["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "].includes(e.key)) leftAlone();
    },
    onMouseLeave: () => {
      const el = ref.current;
      if (away.current && el) easeBack(el, RETURN_MS);
    },
  };
}

export function TodayColumn({
  pressure,
  orbLook,
  lamp = false,
  working,
  calendar,
  taskStates,
  busy,
  onChange,
}: {
  pressure: Pressure;
  orbLook: OrbLook;
  /** A paper lamp shows at the top in place of the orb (while the Updates area's painting hangs). */
  lamp?: boolean;
  /** Orb is busy (a refresh or task session): the orb gives off motes. */
  working: boolean;
  calendar: { day: CalendarDay; refreshed_at: string } | null;
  taskStates: Map<string, TaskState>;
  busy: boolean;
  onChange: () => void;
}) {
  // The day's name changes at midnight; checking each minute is enough.
  const today = useNow(60_000);
  const pomodoroOn = usePomodoroSettings().on;
  // Running or paused: stopped, its current block leaves the calendar (what's done stays).
  const pomodoroActive = usePomodoroActive();
  const calendarStatus = useJobStatus("calendar");
  const events = calendar?.day.events ?? [];
  // While a series runs or is paused, the floating orb shows Current focus by its own clock, from the
  // calendar as it's laid out here.
  const plan = useDayPlan(events, taskStates, today);
  const shown = { look: orbLook, pressure, working, focus: pomodoroActive ? focusCalendar(plan, events) : null };
  useFloatingOrbState(shown);

  return (
    <section className="column today-column">
      {/* The lamp in the orb's own box, so the day below doesn't move. */}
      {lamp ? (
        <div className="pressure">
          <PaperLamp />
        </div>
      ) : (
        // Clicking the orb puts the app away and leaves it floating on the desktop (see orbMode).
        <PressureBlob
          pressure={pressure}
          look={orbLook}
          working={working}
          onClick={(e) => {
            const box = e.currentTarget.getBoundingClientRect();
            if (onOrb(e.clientX, e.clientY, box)) floatOrb(box, shown);
          }}
        />
      )}
      {/* While the timer is on, Current focus, above the day. */}
      {pomodoroOn && <CurrentFocus events={events} states={taskStates} />}
      {/* The day, "Tuesday November 10" with the weekday in the darker text color. */}
      <header className="column-header">
        <div>
          <h2>
            <span className="today-weekday">{today.toLocaleDateString([], { weekday: "long" })}</span>{" "}
            <span className="timestamp today-date">{today.toLocaleDateString([], { month: "long", day: "numeric" })}</span>
            {/* Refreshed from the bottom bar's Refresh menu; a spinner here while it runs. */}
            {busy && (
              <span className="section-spinner" aria-label={calendarStatus ?? "Refreshing the calendar"}>
                <Spinner />
              </span>
            )}
          </h2>
        </div>
      </header>

      {!calendar && <p className="muted small">{busy ? "Reading your calendar…" : "No calendar loaded for today yet."}</p>}
      {calendar && events.length === 0 && <p className="muted small">No meetings today.</p>}
      {calendar && <DayGrid events={events} states={taskStates} pomodoroOn={pomodoroOn} pomodoroActive={pomodoroActive} onChange={onChange} />}

    </section>
  );
}
