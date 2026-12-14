import { busyMinutes, dayExcess, restMinutes, WORKDAY_MIN, type SessionLengths } from "../capacity";
import { formatMinutes } from "../tasks";
import { WarningIcon } from "./common";

/**
 * A day's total: a faint red warning sign, right after the section's title, when its open tasks need
 * more than the day holds (see dayExcess), by how much on hover; then, at the right, the time they need.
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
    <>
      {excess > 0 && (
        <span className="day-excess">
          <WarningIcon label={`${formatMinutes(excess)} more than fits. ${holds}`} />
        </span>
      )}
      <span className="today-total" title={holds}>
        {formatMinutes(total)}
      </span>
    </>
  );
}
