import { type CalEvent, type CalendarDef, parseIcal, type ReminderTexts } from "@boni/calendar";
import { getHost } from "./host.ts";
import { kvStore } from "./idb.ts";

/**
 * Calendars of other services (Google Calendar...) subscribed by their iCal address, read-only.
 * The address of a private calendar is a secret: it lives only in this device's settings, never in
 * the vault or the repo. The last copy read is kept per device (IndexedDB) so the calendar still
 * shows without a connection.
 */
export interface ExternalCal {
  id: string;
  name: string;
  url: string;
  color: string;
  /** Its own reminders, as text (`{ timed: "10m", allDay: "none" }`); what is missing follows those for all calendars. */
  reminders?: ReminderTexts;
}

/** One as the server gives it: with the reminders in force, and in `follows` those that are not its own (task 380). */
export function ownExternal({
  follows,
  ...c
}: ExternalCal & { follows?: ReminderTexts }): ExternalCal {
  if (!follows) return c;
  const { reminders, ...rest } = c;
  const own = Object.entries(reminders ?? {}).filter(([k]) => !(k in follows));
  return own.length ? { ...rest, reminders: Object.fromEntries(own) } : rest;
}

export interface ExternalStatus {
  state: "loading" | "ok" | "error";
  /** When the copy shown was downloaded. */
  at?: number;
  events?: number;
  /** Repeating events whose rule could not be repeated (shown once). */
  unsupported?: number;
  message?: string;
}

/** The sidebar group of external calendars. */
export const EXTERNAL_ACCOUNT = "external";

export const isExternalCalendar = (id: string): boolean => id.startsWith("ext-");
/** Events of external calendars (and their occurrences) never become rows or notes. */
export const isExternalEvent = (e: CalEvent): boolean => e.id.startsWith("ext:");

export const newExternalId = (): string => `ext-${Math.random().toString(36).slice(2, 10)}`;

export function externalDef(c: ExternalCal, visible: boolean): CalendarDef {
  return {
    id: c.id,
    accountId: EXTERNAL_ACCOUNT,
    name: c.name,
    color: c.color,
    visible,
    readOnly: true,
    schema: [],
  };
}

interface Cached {
  text: string;
  at: number;
}
const feeds = kvStore<Cached>("boni-calendar-external", "feeds");

/** The last copy downloaded for a calendar, or null. */
export async function cachedFeed(id: string): Promise<Cached | null> {
  const v = await feeds.get(id);
  return v && typeof v.text === "string" ? v : null;
}

export const saveFeed = (id: string, text: string, at: number): Promise<void> =>
  feeds.put(id, { text, at });

export const forgetFeed = (id: string): Promise<void> => feeds.delete(id);

/** Forgets the copy of every calendar on this device (they were an account's that left it). */
export const forgetAllFeeds = (): Promise<void> => feeds.clear();

/** Downloads a feed through the host (the desktop shell or Obsidian: no browser CORS rules). */
export async function downloadFeed(url: string): Promise<string> {
  const fetchText = getHost().fetchText;
  if (!fetchText) {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.text();
  }
  const r = await fetchText(url);
  if (!r.ok) throw new Error(r.message);
  return r.value;
}

/** Events of a feed, or an error when the text is not a calendar at all. */
export function readFeed(c: ExternalCal, text: string, tz: string) {
  if (!/BEGIN:VCALENDAR/i.test(text)) throw new Error("not-ical");
  return parseIcal(text, { calendarId: c.id, defaultTz: tz });
}

/** How often the account's external calendars are downloaded again while the app is open. */
export const EXTERNAL_EVERY_MS = 10 * 60_000;
/**
 * A copy older than this is downloaded again when the window comes back (decided 2026-11-04: a change in Google
 * Calendar took long to show; the desktop window hides in the tray, so closing and opening it starts nothing).
 */
export const EXTERNAL_OLD_MS = 5 * 60_000;

/** Whether a calendar of `ids` has no copy yet or one older than `maxAge` at `now`; one on its way is not due. */
export function needsRefresh(
  status: Record<string, ExternalStatus>,
  ids: readonly string[],
  now: number,
  maxAge = EXTERNAL_OLD_MS,
): boolean {
  return ids.some((id) => {
    const st = status[id];
    if (st?.state === "loading") return false;
    return !st || st.at === undefined || now - st.at > maxAge;
  });
}
