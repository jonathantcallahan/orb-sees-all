import { busyMinutes, dayExcess, restMinutes, WORKDAY_MIN, type SessionLengths } from "../capacity";
import { formatMinutes } from "../tasks";
import { WarningIcon } from "./common";

/**
 * Right after a day's title, when its open tasks need more than the day holds (see dayExcess): by how
 * much, small, after a warning sign in a faint red outline, with what the day holds on hover. Nothing
 * when they fit.
 */
export function DayExcess({ minutes, busy, lengths, meetingsKnown }: { minutes: number[]; busy: [number, number][]; lengths: SessionLengths; meetingsKnown: boolean }) {
  const excess = dayExcess(minutes, busy, lengths);
  if (excess <= 0) return null;
  const total = minutes.reduce((sum, m) => sum + m, 0);
  const meetings = busyMinutes(busy);
  const rests = restMinutes(minutes, lengths, busy.length);
  const less = [meetings ? `${formatMinutes(meetings)} of meetings` : "", rests ? `${formatMinutes(rests)} of rests between focus sessions` : ""].filter(Boolean);
  const holds = `The day holds ${formatMinutes(WORKDAY_MIN)}${less.length ? `, less ${less.join(" and ")}` : ""}.${meetingsKnown ? "" : " Its meetings aren't read yet: refresh the calendar to count them."}`;
  return (
    <span className="day-excess" title={`${formatMinutes(excess)} more than fits: its tasks need ${formatMinutes(total)}. ${holds}`}>
      <WarningIcon />
      {formatMinutes(excess)}
    </span>
  );
}
