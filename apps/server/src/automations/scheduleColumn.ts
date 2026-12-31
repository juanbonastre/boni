/** The hours of a version («Programada», AU-114) as the store's column keeps them: written on publishing, read by each tick. */
import { type Automation, SCHEDULE_DAYS, SCHEDULE_EVERY } from "@boni/automations";
import type { Schedule } from "../schedule.ts";

/** One schedule trigger of a version and its rules, as the column keeps them. */
export interface ScheduleEntry {
  step: string;
  rules: Schedule[];
}

/** Monday 1 … Saturday 6, Sunday 0, as `Schedule.day` counts them. */
const DAY_NUMBER: Record<string, number> = Object.fromEntries(
  SCHEDULE_DAYS.map((d, i) => [d, (i + 1) % 7]),
);

/** A rule of a «Programada» (its `rules` row) as the scheduler reads it, or null when it is not one. */
function ruleOf(row: unknown): Schedule | null {
  const r = row as Record<string, unknown> | null;
  if (!r || typeof r !== "object") return null;
  const every = r.every;
  if (typeof every !== "string" || !(SCHEDULE_EVERY as readonly string[]).includes(every))
    return null;
  const at = typeof r.at === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(r.at) ? r.at : "08:00";
  return {
    every: every as Schedule["every"],
    at,
    ...(every === "week" ? { day: DAY_NUMBER[String(r.day)] ?? 1 } : {}),
  };
}

/** The «Programada» triggers of a version and their rules, as the column keeps them (JSON), or null with none. */
export function scheduleColumn(a: Automation): string | null {
  const entries: ScheduleEntry[] = [];
  for (const s of a.steps) {
    if (s.type !== "schedule") continue;
    const rows = Array.isArray(s.params.rules) ? s.params.rules : [];
    const rules = rows.map(ruleOf).filter((r): r is Schedule => r !== null);
    if (rules.length) entries.push({ step: s.id, rules });
  }
  return entries.length ? JSON.stringify(entries) : null;
}
