import { describe, expect, it } from "vitest";
import { CalendarDay } from "./schema";

describe("a calendar day", () => {
  const meeting = { id: "e1", title: "Standup", start: "2026-12-15T09:30:00-06:00", end: "2026-12-15T09:45:00-06:00", attendees: [], prep: [] };

  it("keeps today's meetings when tomorrow's don't read", () => {
    const day = CalendarDay.parse({ date: "2026-12-15", events: [meeting], next_day: { date: "2026-12-16", events: [{ title: 7 }] } });

    expect(day.events).toHaveLength(1);
    expect(day.next_day).toBeNull();
  });
});
