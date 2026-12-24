/** The moments «Deshacer lo que hizo…» offers (components/UndoBy.tsx), in the device's zone. */
import { fromLocal, toLocal } from "@boni/calendar";

export const SINCE = ["hour", "today", "yesterday", "week", "other"] as const;
export type SinceKey = (typeof SINCE)[number];

const DAYS = { today: 0, yesterday: 1, week: 7 } as const;

/** The instant a choice names, seen at `now`: a day from its 0:00; null for «Otro momento», which says its own. */
export function sinceOf(key: SinceKey, now: number, tz: string): number | null {
  if (key === "other") return null;
  if (key === "hour") return now - 3_600_000;
  return fromLocal(toLocal(now, tz).day - DAYS[key], 0, tz);
}
