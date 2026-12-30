/**
 * When a schedule comes («Programada», and the hours a connector or a task keeps): its latest time at or before now, in a
 * zone, and how long after it one missed still runs. Pure (automations/scheduler.ts, leftNotice.ts).
 */
import { fromLocal, toLocal, weekday } from "@boni/calendar";

export interface Schedule {
  every: "day" | "week" | "hour";
  /** "HH:MM" in the server's zone; for `hour`, only its minutes count. 08:00 when not given. */
  at?: string;
  /** For `week`: 0 Sunday … 6 Saturday; Monday when not given. */
  day?: number;
}

/** The latest instant at or before `now` that the schedule names, in the zone `tz`. */
export function lastSlot(s: Schedule, now: number, tz: string): number {
  const { day, minute } = toLocal(now, tz);
  const [h, m] = (s.at ?? "08:00").split(":").map(Number) as [number, number];
  if (s.every === "hour") {
    let slotDay = day;
    let slot = Math.floor(minute / 60) * 60 + m;
    if (slot > minute) slot -= 60;
    if (slot < 0) {
      slotDay -= 1;
      slot += 1440;
    }
    return fromLocal(slotDay, slot, tz);
  }
  const at = h * 60 + m;
  if (s.every === "day") return fromLocal(minute >= at ? day : day - 1, at, tz);
  let d = day - ((weekday(day) - (s.day ?? 1) + 7) % 7);
  if (d === day && minute < at) d -= 7;
  return fromLocal(d, at, tz);
}

/** How long after its time a run missed (the server was down) still runs: half an hour for hourly, three hours else. */
export const graceOf = (s: Schedule) => (s.every === "hour" ? 30 : 180) * 60_000;
