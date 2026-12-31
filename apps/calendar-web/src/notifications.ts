import {
  type CalEvent,
  civilFromDays,
  expandAll,
  formatMinute,
  fromLocal,
  isExternalId,
  isProposalId,
  type ReminderDefaults,
  seenIn,
  todayIn,
  toLocal,
  upcomingAlerts,
} from "@boni/calendar";
import { dayText } from "./dateText.ts";
import { eventThere } from "./eventName.ts";
import { t } from "./i18n.ts";

/**
 * Reminders as notifications (phase 5): what the host shows, already worded. The host (desktop shell,
 * Android) keeps the list and shows each one at its time; a new list replaces the previous one.
 */
export interface Notice {
  /** Stable for the same event and moment, so a host can tell what is new. */
  id: string;
  eventId: string;
  at: number;
  title: string;
  body: string;
  /**
   * Until when it is still worth showing late: the event's end (its first day's, when it lasts whole days). A host that
   * was off or asleep at `at` shows it then, if it already had it; one it never had is past (task 278, D-97).
   */
  until: number;
}

/** How far ahead a host is given notices (the app sends a new list long before it runs out). */
export const NOTICE_HOURS = 48;
/** How long after its time a notice is still handed over, for the host that could not show it. */
const LATE_MS = NOTICE_HOURS * 3_600_000;
/** An event with no length is still worth a late notice this long. */
const LEAST_MS = 15 * 60_000;

/** "Today", "Tomorrow" or "Mon 20 Oct". */
function dayWord(day: number, today: number, locale: "es" | "en"): string {
  if (day === today) return t("notice.today", undefined, locale);
  if (day === today + 1) return t("notice.tomorrow", undefined, locale);
  return dayText(day, locale, civilFromDays(today).y, { bare: true });
}

/**
 * The notices due in the next `hours` (48 by default) from `now`, and those before it whose event has not ended,
 * for events (series kept as masters are expanded here). Worded in `locale` (also on the server, which has no page language).
 */
export function noticesFor(
  events: readonly CalEvent[],
  defaultsOf: (calendarId: string) => ReminderDefaults | undefined,
  opts: { now: number; tz: string; h24: boolean; locale: "es" | "en"; hours?: number },
): Notice[] {
  const { now, tz, h24, locale } = opts;
  const hours = opts.hours ?? NOTICE_HOURS;
  const today = todayIn(tz, now);
  const to = now + hours * 3_600_000;
  // Days whose events can remind inside the window (reminders up to a few days before). A proposal waiting in
  // Boni's inbox never reminds: it is not an event until it is accepted.
  const expanded = expandAll(
    // One of the user's with no title is still being written; an outside one just has none.
    events.filter((e) => (e.title.trim() !== "" || isExternalId(e.id)) && !isProposalId(e.id)),
    today - 1,
    today + Math.ceil(hours / 24) + 30,
  );
  // The first with each id, as a search would find it.
  const byId = new Map<string, CalEvent>();
  for (const e of expanded) if (!byId.has(e.id)) byId.set(e.id, e);
  const alerts = upcomingAlerts(expanded, defaultsOf, now - LATE_MS, to, tz);
  // Of an event's reminders that are past only the last still says something: three at once would say the same.
  const last = new Map(alerts.flatMap((a) => (a.at < now ? [[a.eventId, a.id] as const] : [])));
  return alerts.flatMap((a) => {
    if (a.at < now && last.get(a.eventId) !== a.id) return [];
    const ev = byId.get(a.eventId);
    const end =
      ev?.when.kind === "timed" ? ev.when.end : fromLocal(toLocal(a.start, tz).day + 1, 0, tz);
    const until = Math.max(end, a.at + LEAST_MS, a.start + LEAST_MS);
    if (a.at < now && until <= now) return [];
    const startDay = toLocal(a.start, tz).day;
    let when = dayWord(startDay, today, locale);
    if (ev && ev.when.kind === "timed") {
      const s = toLocal(ev.when.start, tz);
      const e = toLocal(ev.when.end, tz);
      when += `, ${formatMinute(s.minute, h24, locale)}–${formatMinute(e.minute, h24, locale)}`;
      const there = eventThere(seenIn(ev, tz), h24, locale);
      if (there) when += ` (${there})`;
    } else when += `, ${t("notice.allDay", undefined, locale)}`;
    return {
      id: a.id,
      eventId: a.eventId,
      at: a.at,
      title: a.title.trim() || t("event.untitled", undefined, locale),
      body: a.location ? `${when} · ${a.location}` : when,
      until,
    };
  });
}
