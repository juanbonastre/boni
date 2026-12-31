/**
 * The calendar's own model of what it paints: accounts, calendars and their properties, projects, events (timed or
 * all-day, with their repetition) and the proposal rows of Boni's inbox (`ghost:` ids).
 */
import type { CalendarTicks } from "./collectionDef.ts";
import type { Reminder } from "./reminders.ts";
import type { CivilDay } from "./time.ts";

export type PropertyType =
  | "text"
  | "number"
  | "select"
  | "multiselect"
  | "checkbox"
  | "date"
  | "url"
  | "project";

export interface SelectOption {
  id: string;
  label: string;
  color: string;
}

export interface PropertyDef {
  id: string;
  name: string;
  type: PropertyType;
  options?: SelectOption[];
  /** With a server: the collection has this property's field, so its name, type and options are changed in Boni. */
  field?: boolean;
}

export type PropValue = string | number | boolean | string[] | null;

export interface Account {
  id: string;
  name: string;
  email: string;
}

export interface CalendarDef {
  id: string;
  accountId: string;
  name: string;
  color: string;
  visible: boolean;
  readOnly?: boolean;
  /** Properties every event of this calendar can carry (like a Notion database schema). */
  schema: PropertyDef[];
  /** For a calendar made by a split: the node right above it (docs/clases.md §6, D-24). */
  group?: { id: string; name: string; field: string; fieldName: string };
  /** Every node above it, the definition first. */
  path?: { id: string; name: string; field: string; fieldName: string }[];
  /** The field the definition is split by (null when whole) and the fields that could split it. */
  split?: { field: string | null; choices: { id: string; name: string }[] };
  /** What marks its entries done (`CalendarTicks`, D-173). */
  ticks?: CalendarTicks;
}

export interface Project {
  id: string;
  name: string;
}

export type When =
  | { kind: "timed"; start: number; end: number; tz: string }
  | { kind: "allday"; startDay: CivilDay; endDay: CivilDay }; // endDay inclusive

export type Freq = "daily" | "weekly" | "monthly" | "yearly";

/**
 * A day of each month: the `n`th of its weekday `wd` (1 to 5, or -1, the last one), or with `wd` null the day `n` itself
 * (1 to 31, or -1, the last one). A month with no such day has none.
 */
export interface MonthDay {
  n: number;
  wd: number | null;
}

export interface Recurrence {
  freq: Freq;
  /** Every N days/weeks/months/years (>= 1). */
  interval: number;
  /** Weekly only: weekdays (0 = Sunday .. 6 = Saturday). Defaults to the start day's weekday. */
  byWeekday?: number[];
  /**
   * Monthly only, with one weekday in `byWeekday`: which of the month's it is («the second Tuesday»: 2; 1 to 5), or -1,
   * the last one. A month with no fifth has none.
   */
  nth?: number;
  /**
   * Monthly only, instead of `nth`: several days of each month («the second and the fourth Tuesday», «the 1st and the
   * 15th»), or its last day. All by their weekday or all by their number, in order (`monthDaysRule` makes them so), and
   * told where the rule is counted: `offset` days from the ones it falls on.
   */
  on?: MonthDay[];
  /** Last day (inclusive) an occurrence may start on. */
  until?: CivilDay | null;
  /** Total number of occurrences, deleted ones included. */
  count?: number | null;
  /**
   * How many days its days are from the ones the rule counts, for a rule told by another clock: every month on the 1st at
   * 00:30 in Tokyo is, in Madrid, each time the day before the 1st (-1), not the 31st nor the 30th.
   */
  offset?: number;
  /**
   * The months (or years) without its day have none, as in other services' calendars: every month on the 31st, seven
   * times a year. Without it, the last day of those months stands for it.
   */
  skips?: boolean;
}

export interface CalEvent {
  id: string;
  calendarId: string;
  title: string;
  when: When;
  location: string;
  description: string;
  props: Record<string, PropValue>;
  /**
   * The time zone chosen for this event (a flight's, the place it leaves from), when it is not its calendar's (D-141).
   * Null in a change takes it away.
   */
  zone?: string | null;
  /** Its calendar says it leaves its hours free (iCalendar's TRANSP), as Google's «Disponible»: only from an external one. */
  transparent?: true;
  /** Tasks show a checkbox instead of looking like a plain event. */
  isTask: boolean;
  done: boolean;
  created: number;
  updated: number;
  /** Present on a series master and on every occurrence expanded from it. */
  recurrence?: Recurrence | null;
  /** Days of the series that were deleted or detached (only on the master). */
  exdates?: CivilDay[];
  /** Occurrences only: id of the master this one was expanded from. */
  seriesId?: string;
  /** Occurrences only: the day (of the series' start) this occurrence belongs to. */
  occurrenceDay?: CivilDay;
  /**
   * A series stored as separate notes: every note of the series is a plain event carrying the same
   * `id` and the rule it was made with (unlike `recurrence`, which is one master that expands).
   */
  series?: { id: string; rule: Recurrence | null };
  /** This event's own reminders (`[]`: none); missing or null: its calendar's (reminders.ts). */
  reminders?: Reminder[] | null;
  /** The external calendar's event this record is linked to (its id), from the column mapped `external` (task 50). */
  external?: string | null;
  /** Set by the merged view when the external event is there: the record shows at its time, and this says whose. */
  linked?: LinkedExternal | null;
  /** The external calendar is here but no longer has the event the record is linked to. */
  linkLost?: boolean;
}

/** The external event a record is linked to, as the merged view found it (task 50). */
export interface LinkedExternal {
  id: string;
  calendarId: string;
  title: string;
  location: string;
  description: string;
}

export interface CalendarData {
  accounts: Account[];
  calendars: CalendarDef[];
  projects: Project[];
  events: CalEvent[];
}

/**
 * A pending proposal to create an event (Boni's inbox, plan b2): the server sends it as a row with this id prefix
 * (`ghost:<proposal id>`). It is drawn dashed and read only, never reminds, and is decided in Boni, not here.
 */
export const PROPOSAL_PREFIX = "ghost:";
export const isProposalId = (id: string): boolean => id.startsWith(PROPOSAL_PREFIX);
/** The proposal's own id, or null for any other event. */
export const proposalOf = (id: string): string | null =>
  isProposalId(id) ? id.slice(PROPOSAL_PREFIX.length) : null;
