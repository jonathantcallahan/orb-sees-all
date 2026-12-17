/**
 * The meetings the tasks refresh has read for the user's action items (see adhocPrompt), by id
 * ("granola:<id>" or "zoom:<id>"), with when: each meeting is read once, so an action item you
 * dismissed doesn't come back on the next refresh. A meeting whose notes weren't written yet isn't
 * marked read, so the next refresh reads it.
 */
export type MeetingsRead = Record<string, string>;

export const MEETINGS_READ_SETTING = "tasks:meetings-read";

/** How far back the refresh looks for meetings, in days. */
export const MEETINGS_BACK_DAYS = 3;

/** How long a read meeting is remembered: past how far back the refresh looks, so none is read twice. */
const KEPT_MS = (MEETINGS_BACK_DAYS + 1) * 86_400_000;

const MEETING_ID = /^(granola|zoom):[^\s#]{1,200}$/;

export function parseMeetingsRead(raw: string | null): MeetingsRead {
  try {
    const read = JSON.parse(raw ?? "{}");
    if (!read || typeof read !== "object" || Array.isArray(read)) return {};
    return Object.fromEntries(
      Object.entries(read as Record<string, unknown>).filter((e): e is [string, string] => MEETING_ID.test(e[0]) && typeof e[1] === "string" && !Number.isNaN(Date.parse(e[1]))),
    );
  } catch {
    return {};
  }
}

/** The meetings read with `ids` added as read `now`, and those read too long ago to be looked at again let go. */
export function withMeetingsRead(read: MeetingsRead, ids: string[], now: Date): MeetingsRead {
  const kept = Object.entries(read).filter(([, at]) => now.getTime() - Date.parse(at) < KEPT_MS);
  const added = ids.map((id) => id.trim()).filter((id) => MEETING_ID.test(id) && !(id in read));
  return Object.fromEntries([...kept, ...added.slice(0, 200).map((id) => [id, now.toISOString()] as const)]);
}
