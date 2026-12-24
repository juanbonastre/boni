/** What moving the start of a repeated event by some days does to its rule. */
import type { Recurrence } from "./model.ts";

/** Whether the day its weeks begin on matters: every two weeks or more, on several days. */
const byWeeks = (r: Recurrence) =>
  r.freq === "weekly" && r.interval > 1 && new Set(r.byWeekday).size > 1;

/** The rule counted `offset` days from its days; a week more or less is the same rule. */
export function withOffset(r: Recurrence, offset: number): Recurrence {
  const { offset: _was, ...rest } = r;
  const days =
    r.freq === "weekly" ? ((((offset + 3) % 7) + 7) % 7) - 3 : r.freq === "daily" ? 0 : offset;
  return days && (r.freq !== "weekly" || byWeeks(r)) ? { ...rest, offset: days } : rest;
}

/**
 * A repetition whose start moved `days`: its weekdays, the weeks it counts and its last day with it. `turned` is how
 * many of those days are only another clock's: every month on the 1st moved to the 2nd is every month on the 2nd, but
 * told by a clock where it is still the last day of the month before, it goes on being the day before each 1st.
 */
export const shiftRule = (r: Recurrence, days: number, turned = 0): Recurrence =>
  days || turned
    ? withOffset(
        {
          ...r,
          ...(r.byWeekday?.length
            ? { byWeekday: r.byWeekday.map((w) => (((w + days) % 7) + 7) % 7) }
            : {}),
          ...(r.until != null ? { until: r.until + days } : {}),
        },
        (r.offset ?? 0) + (r.freq === "weekly" ? days : turned),
      )
    : r;
