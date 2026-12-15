import { useEffect, useState } from "react";
import { busyMinutes, dayExcess, restMinutes, WORKDAY_MIN, type SessionLengths } from "../capacity";
import { busyTimes, DAY_END_HOUR, todayOverrun, type MeetingTimes, type PlanTask } from "../dayPlan";
import { usePomodoroForPlan } from "../pomodoro";
import { formatMinutes } from "../tasks";
import { WarningIcon } from "./common";

/** By how much a day runs over, small, after a warning sign in a faint red outline, with why on hover. */
function ExcessBadge({ minutes, title }: { minutes: number; title: string }) {
  return (
    <span className="day-excess" title={title}>
      <WarningIcon />
      {formatMinutes(minutes)}
    </span>
  );
}

/**
 * Right after a day's title, when its open tasks need more than the day holds (see dayExcess): by how
 * much, with what the day holds on hover. Nothing when they fit.
 */
export function DayExcess({ minutes, busy, lengths, meetingsKnown }: { minutes: number[]; busy: [number, number][]; lengths: SessionLengths; meetingsKnown: boolean }) {
  const excess = dayExcess(minutes, busy, lengths);
  if (excess <= 0) return null;
  const total = minutes.reduce((sum, m) => sum + m, 0);
  const meetings = busyMinutes(busy);
  const rests = restMinutes(minutes, lengths, busy.length);
  const less = [meetings ? `${formatMinutes(meetings)} of meetings` : "", rests ? `${formatMinutes(rests)} of rests between focus sessions` : ""].filter(Boolean);
  const holds = `The day holds ${formatMinutes(WORKDAY_MIN)}${less.length ? `, less ${less.join(" and ")}` : ""}.${meetingsKnown ? "" : " Its meetings aren't read yet: refresh the calendar to count them."}`;
  return <ExcessBadge minutes={excess} title={`${formatMinutes(excess)} more than fits: its tasks need ${formatMinutes(total)}. ${holds}`} />;
}

/**
 * Right after Today's title, when its open tasks, laid out on the calendar from now around its
 * meetings (with the rests between focus sessions while the timer's on), run past 5 PM: by how long,
 * with when they'd be done on hover. Nothing when they're done by then. Checked each minute.
 */
export function TodayExcess({ tasks, events, meetingsKnown }: { tasks: PlanTask[]; events: MeetingTimes[]; meetingsKnown: boolean }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(id);
  }, []);
  const timer = usePomodoroForPlan(now.getTime());
  const midnight = new Date(now).setHours(24, 0, 0, 0);
  const dayEnd = new Date(now).setHours(DAY_END_HOUR, 0, 0, 0);
  const { minutes: excess, doneAt } = todayOverrun(tasks, busyTimes(events), now.getTime(), dayEnd, timer);
  if (excess <= 0) return null;
  // To the same minute as the excess, and the day when it's after today's.
  const clock = new Date(doneAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const day = doneAt < midnight ? "" : doneAt < midnight + 86_400_000 ? "tomorrow at " : `${new Date(doneAt).toLocaleDateString([], { weekday: "long" })} at `;
  const done = `${day || "at "}${clock}`;
  const end = new Date(dayEnd).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  return (
    <ExcessBadge
      minutes={excess}
      title={`On the calendar, today's tasks are done ${done}, ${formatMinutes(excess)} past ${end}.${meetingsKnown ? "" : " Its meetings aren't read yet: refresh the calendar to count them."}`}
    />
  );
}
