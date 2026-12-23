/** The order the palette lists the events it finds in: the nearest to now first, before or after. */
import { fromLocal, type When } from "@boni/calendar";

/** An all-day event starts at the first instant of its day where the person is (`tz`), never at UTC's. */
export function nearestFirst<E extends { when: When }>(events: E[], now: number, tz: string): E[] {
  const far = (e: E) =>
    Math.abs((e.when.kind === "timed" ? e.when.start : fromLocal(e.when.startDay, 0, tz)) - now);
  return [...events].sort((a, b) => far(a) - far(b));
}
