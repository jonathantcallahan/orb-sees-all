import { busyMinutes, dayExcess, restMinutes, WORKDAY_MIN, type SessionLengths } from "../capacity";
import { formatMinutes } from "../tasks";
import { WarningIcon } from "./common";

/**
 * A day's total: the time its open tasks still need, then how far that runs past what the day holds
 * (see dayExcess), small, in a faint red outline after a warning sign.
 */
export function DayTotal({ minutes, busy, lengths, meetingsKnown }: { minutes: number[]; busy: [number, number][]; lengths: SessionLengths; meetingsKnown: boolean }) {
  const total = minutes.reduce((sum, m) => sum + m, 0);
  if (total <= 0) return null;
  const excess = dayExcess(minutes, busy, lengths);
  const meetings = busyMinutes(busy);
  const rests = restMinutes(minutes, lengths, busy.length);
  const less = [meetings ? `${formatMinutes(meetings)} of meetings` : "", rests ? `${formatMinutes(rests)} of rests between focus sessions` : ""].filter(Boolean);
  const holds = `The day holds ${formatMinutes(WORKDAY_MIN)}${less.length ? `, less ${less.join(" and ")}` : ""}.${meetingsKnown ? "" : " Its meetings aren't read yet: refresh the calendar to count them."}`;
  return (
    <span className="today-total" title={excess ? `${formatMinutes(excess)} more than fits. ${holds}` : holds}>
      {formatMinutes(total)}
      {excess > 0 && (
        <span className="day-excess">
          <WarningIcon />
          {formatMinutes(excess)}
        </span>
      )}
    </span>
  );
}
