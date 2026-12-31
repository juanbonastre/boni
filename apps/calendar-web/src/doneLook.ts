/** The class of an entry already done, as its calendar says it looks (rule D-173): struck through unless it says another way. */
import type { CalendarDef } from "@boni/calendar";

export function doneClass(
  ev: { done: boolean; calendarId: string },
  calendars: ReadonlyMap<string, Pick<CalendarDef, "ticks">>,
): string {
  if (!ev.done) return "";
  const look = calendars.get(ev.calendarId)?.ticks?.look;
  return look ? `done look-${look}` : "done";
}
