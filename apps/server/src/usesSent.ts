// What an app says it counted of its own use (D-199; partsUsed.ts keeps it): read here, where the stand-in server of the browser specs reads it too (T-28), so it imports only what a browser can run.
import { dayToIso, isoToDay } from "@boni/calendar";
import { isUsePart, USE_DAYS_LATE, type UsePart } from "@boni/views";

export interface UseSent {
  /** The device's civil day, as its number and as «2027-01-02». */
  at: number;
  day: string;
  part: UsePart;
  n: number;
}

/**
 * `{ days: { "2027-01-02": { "screen.today": 3 } } }`; null when it is not that. A part that is not of the list is left
 * out: it is a newer app's, or somebody's words.
 */
export function usesSent(body: unknown): UseSent[] | null {
  const days = (body as { days?: unknown } | null)?.days;
  if (typeof days !== "object" || days === null || Array.isArray(days)) return null;
  const list = Object.entries(days);
  // The device's day may be the one after the server's, or the one before.
  if (list.length > USE_DAYS_LATE + 2) return null;
  const out: UseSent[] = [];
  for (const [day, parts] of list) {
    const at = isoToDay(day);
    if (at === null || dayToIso(at) !== day) return null;
    if (typeof parts !== "object" || parts === null || Array.isArray(parts)) return null;
    for (const [part, n] of Object.entries(parts)) {
      if (!isUsePart(part)) continue;
      if (typeof n !== "number" || !Number.isInteger(n) || n < 1) return null;
      out.push({ at, day, part, n });
    }
  }
  return out;
}
