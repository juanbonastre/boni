/// <reference path="./vite-env.d.ts" />
/**
 * The calendar's state (zustand): rows and what derives from them, settings, the view and the visible days, selection,
 * drag, undo, and the source of the data (the server; with no session, nothing).
 */
import {
  type Account,
  accountZone,
  addMonths,
  byMonth,
  type CalEvent,
  type CalendarData,
  type CalendarDef,
  type CalendarMapping,
  type CalendarView,
  type CivilDay,
  type Collection,
  type CollectionProvider,
  type CollectionSnapshot,
  calendarDefs,
  civilFromDays,
  columnToAdd,
  daysAround,
  diffRows,
  EVENT_ZONE_COLUMN,
  type EventChange,
  editOccurrence,
  editSeries,
  eventsInDays,
  eventsLost,
  eventToRow,
  expandAll,
  extendSeries,
  type FirstDay,
  generateCollectionSample,
  homeZone,
  inSeries,
  isProposalId,
  keptIn,
  type Locale,
  linkExternals,
  type Model,
  makeModel,
  makeProjector,
  memoryProvider,
  type OccurrenceCache,
  occurrenceId,
  ownReminders,
  type Projector,
  type PropertyDef,
  parseOccurrenceId,
  parseReminderDefaults,
  patchFrom,
  projectsOf,
  proposalOf,
  REMINDER_PREFS,
  type Recurrence,
  type Reminder,
  type ReminderDefaults,
  type Row,
  type RowChange,
  reconcileRows,
  remindersForAll,
  remindersInForce,
  resolveOccurrence,
  ruleFrom,
  type Scope,
  type SeriesContext,
  seenIn,
  setSeriesRule as setSeriesRuleOn,
  startOfMonth,
  startOfWeek,
  supportsDescription,
  supportsEvents,
  supportsLocation,
  supportsTasks,
  systemTimeZone,
  todayIn,
  toldIn,
  turnedBy,
  validateModel,
  type When,
  weekday,
  whenStartDay,
  withSchema,
  zoneChange,
} from "@boni/calendar";
import { MAX_TEXT } from "@boni/entities";
import { create } from "zustand";
import { nowMs } from "./clock.ts";
import {
  type DefinitionEdit,
  type PendingEdit,
  sameForms,
  schemaEdit,
  withEdits,
} from "./definitionEdits.ts";
import {
  cachedFeed,
  downloadFeed,
  EXTERNAL_ACCOUNT,
  type ExternalCal,
  type ExternalStatus,
  externalDef,
  forgetAllFeeds,
  forgetFeed,
  isExternalCalendar,
  isExternalEvent,
  newExternalId,
  readFeed,
  saveFeed,
} from "./external.ts";
import { idNow, type Step, stepOf, takeBack } from "./history.ts";
import { appRoot, getHost, openUrl, SERVER_TOKEN_KEY } from "./host.ts";
import { setLocale } from "./i18n.ts";
import { notesBridge } from "./notesBridge.ts";
import { serverProblem } from "./problems.ts";
import {
  applyChanges,
  type CalendarCandidates,
  type DoneEdit,
  type Following,
  forgetSnapshot,
  type LeftOut,
  leftOutboxes,
  login,
  outboxTaken,
  Remote,
  type RemoteChanges,
  RemoteError,
  type RemoteSnapshot,
  releaseOutbox,
  savedOutbox,
  savedSnapshot,
  saveOutbox,
  saveSnapshot,
} from "./remote.ts";
import { clickSelection, orderedVisibleIds } from "./selection.ts";
import { aliases, ServerWriter } from "./serverWriter.ts";
import { useWhere } from "./where.ts";

export type ViewKind = "day" | "week" | "days" | "month";

/** The weeks the month shows where they fit: any month whole. */
export const MONTH_ROWS = 6;

export type Theme = "dark" | "light" | "system";

export interface Settings {
  locale: Locale;
  theme: Theme;
  h24: boolean;
  firstDay: FirstDay;
  tz: string;
  secondTz: string | null;
  weekNumbers: boolean;
  defaultDuration: number;
  snap: number;
  density: "compact" | "comfortable";
  /**
   * The reminders for all calendars, but for what one says for itself (task 380), as text. Null: a server from before
   * them, which would not remind by them with the app closed.
   */
  timedReminders: string | null;
  allDayReminders: string | null;
  /** Calendars of other services read by their iCal address (kept on this device only). */
  externals: ExternalCal[];
  /** Boni Calendar Server this device uses (the session token is kept apart); none: nobody is signed in. */
  server: { url: string; user: string } | null;
}

/** A note the server could not show as a row, and why. */
export interface IgnoredNote {
  path: string;
  reason: string;
}

/** What the last read of the server's calendar found. */
export interface LoadState {
  status: "idle" | "loading" | "ready" | "error";
  root: string | null;
  notes: number;
  /** Notes the calendar cannot show (broken properties, no date), and why. */
  ignored: IgnoredNote[];
  /** Definitions or folders that could not be read. */
  problems: string[];
  message?: string;
}

export interface RemoteState {
  /**
   * "login": the session ended (or was revoked) and the device must log in again. "undated": no calendar has a date
   * column any more (deleted in Boni), and there is nothing to show until one has it (task 245).
   */
  status: "off" | "connecting" | "live" | "offline" | "login" | "undated";
  /** Why it is offline, in words. */
  message?: string;
}

export interface DragState {
  kind: "move" | "resize" | "create";
  id: string;
  when: When;
  /** Other selected events moving together with `id` (kind "move"). */
  group?: Record<string, When>;
}

/**
 * A change of events of a series whose question («which ones?») has no answer yet. Of the properties, in `patch.props`,
 * only what was typed: the others may have changed elsewhere by the time it is answered.
 */
interface HalfEdit {
  ids: string[];
  patch: Partial<CalEvent>;
}

export interface ScopePrompt {
  kind: "edit" | "delete";
  /** The events are a series kept as separate notes (a deletion keeps the past ones). */
  notes?: boolean;
  /** How many events it is asked of. */
  count: number;
  /** The change it is asked for, when it is one typed in the detail: kept if the window closes before the answer. */
  half?: HalfEdit;
  /** Asked again of a change left without its answer when the window closed: what was typed (empty: not a text). */
  left?: string;
  onChoose: (scope: Scope) => void;
  onCancel: () => void;
}

export type CtxTarget =
  | { kind: "event"; id: string }
  | { kind: "slot"; day: CivilDay; minute: number | null }
  /** The «+N» of a day with more at once than fit. */
  | { kind: "crowd"; ids: string[]; day: CivilDay }
  | { kind: "calendar"; id: string };

export interface Toast {
  id: number;
  text: string;
  params?: Record<string, string | number>;
  /** The step its «Deshacer» takes back. */
  undo?: Step;
  /** What its «Deshacer» does when what it tells is no step (a calendar taken away). */
  back?: () => void;
  /** The last step there was when it was told: with a later one, that is what Ctrl+Z takes back. */
  after?: Step;
}

/** An event another tab or device deleted while its detail was open here, with what was being typed in it. */
export interface LostEvent {
  row: Row;
  ev: CalEvent;
}

const SETTINGS_KEY = "boni-calendar:settings";
const DEVICE_KEY = "boni-calendar:device-name";
/**
 * Preferences shared by all the devices of a server account (phase 4). The theme, the density and the
 * timezone stay per device (a phone and a laptop, a trip).
 */
const ACCOUNT_PREFS = [
  "locale",
  "h24",
  "firstDay",
  "secondTz",
  "weekNumbers",
  "defaultDuration",
  "snap",
  "timedReminders",
  "allDayReminders",
] as const satisfies readonly (keyof Settings)[];
/** Sent only when changed here: a device that was away never puts an old one back (task 380). */
const isReminderPref = (k: string) => (Object.values(REMINDER_PREFS) as string[]).includes(k);
/** Device storage: changes to the account made without a connection, still to be sent. */
/** The change of a repeated event the window closed on before its question was answered, and its account (task 215). */
const HALF_KEY = "boni-calendar:half-edit";
const ACCOUNT_PENDING_KEY = "boni-calendar:account-pending";
/** Device storage: the server account this device already merged its own calendars with. */
const ACCOUNT_SYNCED_KEY = "boni-calendar:account-synced";
/** Below this width (CSS px) the app uses its phone layout. */
export const COMPACT_WIDTH = 640;
/** At this width or less the sidebar folds by itself, as Boni's does: the days need its room. */
export const NARROW_WIDTH = 860;
const UI_KEY = "boni-calendar:ui";

const DEFAULT_SETTINGS: Settings = {
  locale: "es",
  theme: "dark",
  h24: true,
  firstDay: 1,
  tz: systemTimeZone(),
  secondTz: null,
  weekNumbers: false,
  defaultDuration: 60,
  snap: 15,
  density: "comfortable",
  timedReminders: "none",
  allDayReminders: "none",
  externals: [],
  server: null,
};

function load<T>(key: string): Partial<T> {
  try {
    const raw = getHost().storage.get(key);
    return raw ? (JSON.parse(raw) as Partial<T>) : {};
  } catch {
    return {};
  }
}

function save(key: string, value: unknown): void {
  getHost().storage.set(key, JSON.stringify(value));
}

interface UiPersist {
  view: ViewKind;
  nDays: number;
  sidebarOpen: boolean;
  hiddenCalendars: string[];
  /** The collections of tasks the user said «Ahora no» to, or took out of the calendar: not offered again here. */
  notOffered: string[];
}

export interface AppState {
  /**
   * Rows are the only truth. `data` is derived from them (events are the projection of the rows
   * through each calendar's mapping): read it, never write it; edit through the store actions.
   */
  accounts: Account[];
  collections: Collection[];
  views: CalendarView[];
  rows: Row[];
  /** What `rows` were read from. */
  /**
   * Where the events come from: the server; «none», nobody is signed in and there is only the way in (`SignIn.tsx`); or
   * «sample», the invented calendar of whoever develops or tests the app (`askedSample`).
   */
  source: "none" | "sample" | "server";
  /** The connection to Boni Calendar Server (source "server"). */
  remote: RemoteState;
  /** The account is out, or its session is over: nothing of it is seen, and it reminds of nothing (A-61). */
  accountLeft: boolean;
  /**
   * The account whose calendars this tab holds in memory ("" for none). The tabs of a device share its storage but
   * each keeps its own copy of the settings and saves it whole: once another tab logged out or changed account, this
   * tab's copy is of an account no longer here and must never be written back (task 209).
   */
  heldAccount: string;
  /** Its session is over, also when the app starts again with no connection to find out: what is held is not seen. */
  heldOut: boolean;
  /** How many changes made here wait for the server after a send that failed: they go by themselves (task 215). */
  unsent: number;
  /**
   * External calendars (read-only, by iCal address): merged into `data` but never rows, so they are
   * never written anywhere. `events` per calendar, in the order of `settings.externals`.
   */
  external: { byCal: Record<string, CalEvent[]>; status: Record<string, ExternalStatus> };
  loaded: LoadState;
  projector: Projector;
  provider: CollectionProvider;
  data: CalendarData;
  settings: Settings;
  view: ViewKind;
  nDays: number;
  sidebarOpen: boolean;
  /** The single selected event, or null when none or several are selected. */
  selectedId: string | null;
  selectedIds: string[];
  anchorId: string | null;
  popoverId: string | null;
  detailMode: "popover" | "panel";
  drag: DragState | null;
  /**
   * Where the view goes; `event`: the one whose hours the grid also shows; `asked`: the user named that day (a date
   * typed, the small month, an event), and did not only turn pages.
   */
  nav: { seq: number; day: CivilDay; animate: boolean; event?: string; asked?: boolean };
  /** What each edit of the user changed (`history.ts`), the last one last; `future`: what undo took back, the same. */
  past: Step[];
  future: Step[];
  toast: Toast | null;
  /** Offered back until the user answers (`keepLost`, `forgetLost`). */
  lost: LostEvent | null;
  settingsOpen: boolean;
  /** A part of Settings to show when it opens ("external": the external calendars, to add one). */
  settingsFocus: "external" | "feeds" | "data" | null;
  paletteOpen: boolean;
  /** Opened to make an event («N»), not to look for one. */
  paletteNew: boolean;
  helpOpen: boolean;
  schemaCalendarId: string | null;
  /** Its properties were opened for its reminders («Avisos…»). */
  schemaFocus: "reminders" | null;
  /** The changes of definitions on their way to the server: only the properties screen shows them. */
  edits: PendingEdit[];
  /**
   * The event just created. While it has no title it is a draft: the grid shows only its range, highlighted,
   * and it is dropped (with its undo history) when its detail closes without a title.
   */
  newEventId: string | null;
  ctxMenu: { x: number; y: number; target: CtxTarget } | null;
  /** Days around the view that recurring events are expanded for. */
  win: { from: CivilDay; to: CivilDay };
  scopePrompt: ScopePrompt | null;

  today: () => CivilDay;
  setSettings: (patch: Partial<Settings>) => void;
  setView: (view: ViewKind, nDays?: number) => void;
  goTo: (day: CivilDay, animate?: boolean) => void;
  /** Goes to an event: its day, its hours when they are out of view, and its detail (search, a notice, a new one). */
  showEvent: (id: string, day: CivilDay) => void;
  goToday: () => void;
  step: (dir: 1 | -1) => void;
  toggleSidebar: () => void;
  /** The app is as narrow as a phone: drawer, bottom sheet, floating button (docs/design-guide.md, mobile). */
  compact: boolean;
  /** Too narrow for the sidebar beside the days (`NARROW_WIDTH`): it is folded, and opened only for now. */
  narrow: boolean;
  /** How many days fit in the grid at a width where a title can be read. */
  room: number;
  setRoom: (room: number) => void;
  /** How many weeks the month shows: six, or fewer where six would leave no line for the events (`monthRowsIn`). */
  monthRows: number;
  setMonthRows: (rows: number) => void;
  /** Events are being selected with the finger: a tap adds one or takes it out. */
  picking: boolean;
  /** The app's width changed (CSS px). */
  setWidth: (width: number) => void;
  toggleCalendar: (id: string) => void;
  /**
   * A calendar's name, colour and properties, resolved when they are saved: with a server, once its snapshot has them
   * (or it refused them and what it has is shown again).
   */
  updateCalendar: (
    id: string,
    patch: Partial<Pick<CalendarDef, "name" | "color" | "schema">>,
    /** The name it replaces came from elsewhere while the new one was being typed: said. */
    over?: boolean,
  ) => Promise<void>;
  setSchema: (id: string, schema: PropertyDef[]) => Promise<void>;
  /**
   * Which columns a calendar reads (date, times, task...). Ignored when the result would be invalid. With a server only
   * the link to external events is the calendar's: its day, times and tasks are its collection's roles (D-64).
   */
  setMapping: (id: string, mapping: CalendarMapping) => Promise<void>;
  /** Whether events of this calendar can be tasks (it maps a task column). */
  supportsTasks: (calendarId: string) => boolean;
  /** Whether something in this calendar can be an event: not where all is something to do. */
  supportsEvents: (calendarId: string) => boolean;
  /** Whether events of this calendar can keep a description (it maps a column, or the note's body, to it). */
  supportsDescription: (calendarId: string) => boolean;
  /** Whether events of this calendar can keep a place (it maps a column to it). */
  supportsLocation: (calendarId: string) => boolean;
  /** Whether events of this calendar can repeat (a recurrence column, or series kept as separate notes). */
  supportsRecurrence: (calendarId: string) => boolean;
  /** Whether repeating an event creates one note per occurrence (the calendar maps a series). */
  supportsSeries: (calendarId: string) => boolean;
  /** Gives an event a repetition rule as separate notes (or ends its series with a null rule). */
  setSeriesRule: (id: string, rule: Recurrence | null) => void;
  /** Creates the notes that open-ended series are missing; the number created. */
  extendSeries: () => number;
  /** The note of an event in the vault (read here or through the server), or null (sample data, not saved yet). */
  noteOfEvent: (id: string) => string | null;
  /** Opens an event's note: in Boni's window, or with `peek` in its small window (a double click). */
  openNote: (id: string, opts?: { peek?: boolean }) => Promise<void>;
  /** A double click on an event: its note in Boni's peek (decided 2026-10-22); false when it has none. */
  peekEvent: (id: string) => boolean;
  /** A proposal of Boni's inbox drawn in the calendar: its page in Boni's peek; false where the host cannot. */
  openProposal: (id: string) => boolean;
  /** Whether a proposal can be shown in Boni from here, and showing it: from its detail's button. */
  canOpenInbox: () => boolean;
  openInbox: (id: string) => void;
  select: (id: string | null, popover?: boolean) => void;
  /** A click on an event: selects it; with Shift a range, with Ctrl it adds or takes it out (never opens it). */
  clickSelect: (id: string, mods: { ctrl: boolean; shift: boolean }) => void;
  clearSelection: () => void;
  /** Starts selecting with the finger, from this event. */
  pick: (id: string) => void;
  selectAllVisible: () => void;
  /** The selected events with a moment in these days, as they show; `hidden`: also those of a hidden calendar. */
  selectedIn: (days: [CivilDay, CivilDay], hidden?: boolean) => string[];
  setDetailMode: (m: "popover" | "panel") => void;
  /** Where a new event goes when nobody says a calendar. */
  defaultCalendar: () => string;
  addEvent: (e: Partial<CalEvent> & { when: When }) => string;
  /** Drops a new event that never got a title, as if it had not been made. */
  discardDraft: (id: string) => void;
  setWindow: (from: CivilDay, to: CivilDay) => void;
  /** Visible-window events with recurring series expanded into occurrences. */
  expanded: () => CalEvent[];
  /** The event as the chosen time zone shows it, as `expanded` gives them; `data.events` has each in its own zone. */
  getEvent: (id: string) => CalEvent | null;
  /** The day that names it as one of a series (`occurrenceId`): the one it starts in its own zone. */
  dayInSeries: (id: string) => CivilDay;
  /** True when the event belongs to a read-only calendar (it can be selected but not edited). */
  isLocked: (id: string) => boolean;
  /** True when the event's time cannot change here: locked, or a record linked to an external event (task 50). */
  isTimeLocked: (id: string) => boolean;
  /**
   * A record of the user's and an external calendar's event made one (task 50; decided 2026-11-03: two items that
   * are the same thing can be made one): the record keeps the external event's id (its calendar gets the column the
   * first time), shows at the external event's time and the external event goes. `createLinked` makes the record
   * from the external event in a calendar of the user's; `unlinkEvent` lets both be two again.
   */
  linkEvents: (id: string, externalId: string) => Promise<void>;
  /** Gives an event a time zone of its own, or takes it away (null): the hours its detail says stay (D-141). */
  setEventZone: (id: string, zone: string | null) => Promise<void>;
  createLinked: (externalId: string, calendarId: string) => Promise<string | null>;
  unlinkEvent: (id: string) => void;
  updateEvent: (id: string, patch: Partial<CalEvent>, scope?: Scope) => void;
  updateEvents: (ids: string[], patch: Partial<CalEvent>, scope?: Scope) => void;
  /**
   * Like updateEvents, but asks "this / following / all" first when a recurring event is involved. `over`: it replaces
   * a value that changed elsewhere while the user typed: once saved, a toast says so and can bring that value back.
   */
  editEvents: (ids: string[], patch: Partial<CalEvent>, over?: boolean) => void;
  /** The reminders for all calendars. */
  remindersForAll: () => ReminderDefaults;
  /** Those in force in a calendar, of Boni or external: its own, or the ones for all where it `follows` them. */
  remindersOf: (calendarId: string) => ReminderDefaults;
  /** Sets a calendar's own: in its definition, or in the account for an external one. What `follows` is not kept. */
  setCalendarReminders: (calendarId: string, d: ReminderDefaults) => Promise<void>;
  /**
   * The server's collections that could be calendars, adding one as a calendar and taking a calendar away (decided
   * 2026-11-02: everything dated is a candidate; he picks which show, from «+ Añadir calendario»). The server
   * answers with a new snapshot on its stream.
   */
  /** `quiet`: nobody asked (the sidebar's offer), so a failure says nothing. */
  /** Null: they could not be read (`quiet`: and nothing says so). */
  calendarCandidates: (quiet?: boolean) => Promise<CalendarCandidates | null>;
  /** The collections of tasks not to be offered as a calendar on this device (task 236, problem 61). */
  notOffered: string[];
  stopOffering: (type: string) => void;
  addCalendar: (type: string, day?: string) => Promise<void>;
  removeCalendar: (calendarId: string) => Promise<void>;
  /** «Separar por»: the definition split by a field or whole again; and a colour kept in the definition (D-24). */
  setSplit: (calendarId: string, field: string | null) => Promise<void>;
  /** What marks its entries done, which ones and how a done one looks (D-173). */
  setDone: (calendarId: string, edit: DoneEdit) => Promise<void>;
  setCalendarColor: (calendarId: string, color: string) => Promise<void>;
  /** An event's own reminders (`null`: its calendar's). Adds the column for them to the definition if needed. */
  setEventReminders: (id: string, list: Reminder[] | null) => Promise<void>;
  deleteEvent: (id: string) => void;
  deleteEvents: (ids: string[], scope?: Scope) => void;
  removeEvents: (ids: string[]) => void;
  setScopePrompt: (p: ScopePrompt | null) => void;
  askScope: (
    ids: string[],
    kind: "edit" | "delete",
    run: (scope: Scope) => void,
    onCancel?: () => void,
    half?: HalfEdit,
  ) => void;
  /** The window goes: a change that waits for its question's answer is kept, to be asked again when it opens. */
  keepHalf: () => void;
  /** The window came back as it was, its question still there. */
  forgetHalf: () => void;
  duplicateEvent: (id: string) => string | null;
  duplicateEvents: (ids: string[]) => string[];
  showOnlyCalendar: (id: string) => void;
  showAllCalendars: () => void;
  setDrag: (d: DragState | null) => void;
  commitDrag: (scope?: Scope) => void;
  finishDrag: () => void;
  /** Takes back the last edit that still changes something (or only `step`), leaving what came from elsewhere since. */
  undo: (step?: Step) => void;
  redo: () => void;
  showToast: (text: string, undo?: boolean, params?: Record<string, string | number>) => void;
  clearToast: () => void;
  /** A toast someone is on (the pointer or the focus) waits; left, its time starts again. */
  holdToast: (held: boolean) => void;
  /** The hours an event had when it was made all day on this device, or null. */
  hoursOf: (ev: CalEvent) => TimedWhen | null;
  /** Makes the lost event again, with what was typed in it. */
  keepLost: () => void;
  forgetLost: () => void;
  resetData: () => void;
  /** Logs this device in to a Boni Calendar Server and shows its calendar; throws on a bad login. */
  connectServer: (url: string, user: string, password: string, device?: string) => Promise<void>;
  /** Leaves the server (ends this device's session): only the way in is left on the screen. */
  disconnectServer: () => Promise<void>;
  /** Shows the server's calendar (the last copy first) and follows its changes live. */
  loadServer: () => Promise<void>;
  /** The device lost its connection, or has one again: what waits is sent and the server followed at once. */
  networkChanged: (up: boolean) => void;
  /** The account logged out of since the app opened, to fill in its form again; never kept on the device. */
  lastServer: { url: string; user: string } | null;
  /** Downloads external calendars again (all, or one), showing the last copy until it arrives. */
  /** Reads the external calendars again (`id`: one of them, downloaded anew; `fresh`: downloaded anew, all). */
  loadExternal: (id?: string, o?: { fresh?: boolean }) => Promise<void>;
  addExternal: (c: Omit<ExternalCal, "id">) => string;
  updateExternal: (id: string, patch: Partial<Omit<ExternalCal, "id">>) => void;
  removeExternal: (id: string) => void;
  set: (patch: Partial<AppState>) => void;
}

const NOTHING: CollectionSnapshot = { accounts: [], collections: [], views: [], rows: [] };

/**
 * The invented calendar of whoever develops or tests the app: only where the address asks for it (`?sample`), and only
 * in a build made for that (`vite.config.ts`). A published one has neither it nor a way to it (A-64). Null: none.
 */
function askedSample(settings: Settings, hidden: Set<string>): CollectionSnapshot | null {
  if (!import.meta.env.BONI_SAMPLE) return null;
  if (!new URLSearchParams(globalThis.location?.search).has("sample")) return null;
  const snap = generateCollectionSample({
    anchorDay: todayIn(settings.tz, nowMs()),
    tz: settings.tz,
  });
  return {
    ...snap,
    views: snap.views.map((v) => (hidden.has(v.id) ? { ...v, visible: false } : v)),
  };
}

type Source = Pick<AppState, "accounts" | "collections" | "views" | "rows">;

/** Everything derived from the stored collections, views and rows. */
function derive(src: Source, tz: string, keep?: Projector): Pick<AppState, "projector" | "data"> {
  const projector = keep ?? makeProjector(makeModel(src.collections, src.views, { defaultTz: tz }));
  return {
    projector,
    data: {
      accounts: src.accounts,
      calendars: calendarDefs(src.collections, src.views),
      projects: projectsOf(src.rows),
      events: projector.project(src.rows),
    },
  };
}

type ExternalSlice = AppState["external"];

/**
 * `data` with the external calendars added (after the vault's or the sample's own). Idempotent:
 * whatever external data `own` already had is replaced.
 */
function withExternal(
  own: CalendarData,
  ext: ExternalSlice,
  externals: readonly ExternalCal[],
  hidden: (id: string) => boolean,
): CalendarData {
  const cals = own.calendars.filter((c) => !isExternalCalendar(c.id));
  const accounts = own.accounts.filter((a) => a.id !== EXTERNAL_ACCOUNT);
  const ownEvents = own.events.some(isExternalEvent)
    ? own.events.filter((e) => !isExternalEvent(e))
    : own.events;
  const extEvents = externals.flatMap((c) => ext.byCal[c.id] ?? []);
  if (externals.length === 0) {
    return cals.length === own.calendars.length && ownEvents === own.events
      ? own
      : { ...own, accounts, calendars: cals, events: ownEvents };
  }
  // A record linked to an external event shows at its time and the external event goes (task 50, `link.ts`).
  // A link is lost only in a calendar that was read: one still on its way, or with no copy here, says nothing.
  const read = new Set(externals.flatMap((c) => (ext.byCal[c.id] ? [c.id] : [])));
  const events = read.size ? [...linkExternals([...ownEvents, ...extEvents], read)] : ownEvents;
  return {
    ...own,
    accounts: [...accounts, { id: EXTERNAL_ACCOUNT, name: "", email: "" }],
    calendars: [...cals, ...externals.map((c) => externalDef(c, !hidden(c.id)))],
    events,
  };
}

/**
 * Whoever changed a definition on the server waits for the calendar the server sends back (its stream brings a new
 * snapshot): the properties editor shows «Guardando…» meanwhile (decided 2026-11-03: it took seconds with no sign).
 * Resolved by `applyLoad` once it has `version` (at once when it came before the answer), or after `ms` if nothing comes.
 */
let loadWaiters: { version: number; done: () => void }[] = [];
export function nextLoad(version: number, ms = 12_000): Promise<void> {
  return new Promise((resolve) => {
    if (!(server.version < version)) return resolve();
    const done = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(done, ms);
    loadWaiters.push({ version, done });
  });
}
function loadArrived(): void {
  const here = loadWaiters.filter((w) => w.version <= server.version);
  loadWaiters = loadWaiters.filter((w) => !here.includes(w));
  for (const w of here) w.done();
}

/** The projector can be kept when no view changed in a way that affects how rows read or write. */
function sameProjection(a: readonly CalendarView[], b: readonly CalendarView[]): boolean {
  return (
    a.length === b.length &&
    a.every((v, i) => {
      const w = b[i];
      return (
        w &&
        v.id === w.id &&
        v.collectionId === w.collectionId &&
        v.mapping === w.mapping &&
        v.tz === w.tz
      );
    })
  );
}

/** Whether it is the same moment, or the same days. */
function sameWhen(a: When | undefined, b: When): boolean {
  if (a?.kind === "timed" && b.kind === "timed") return a.start === b.start && a.end === b.end;
  return a?.kind === "allday" && b.kind === "allday"
    ? a.startDay === b.startDay && a.endDay === b.endDay
    : false;
}

const newEventId = (now: number): string =>
  `ev-${now.toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

type TimedWhen = Extract<When, { kind: "timed" }>;
/**
 * The hours of the events made all day on this device, by their first id: a row that is all day keeps none. Hours the
 * event gets later, here or elsewhere, take their place (the subscriber at the end of this file).
 */
const hours = new Map<string, TimedWhen>();
/** The hours an event that is all day now had, in the zone it had. */
const hoursOf = (ev: CalEvent): TimedWhen | null => {
  const of = (id: string | undefined) => hours.get(firstId(id ?? null) ?? "");
  return of(ev.id) ?? of(ev.seriesId) ?? null;
};
/** Keeps the hours of what an edit of `id` made all day (`next`, from `prev`). */
function keepHours(prev: readonly CalEvent[], next: readonly CalEvent[], id: string): void {
  const was = new Map(prev.map((e) => [e.id, e]));
  // An occurrence cut out of its series is a new event: its hours were the occurrence's.
  const source = resolveOccurrence(prev, id);
  for (const e of next) {
    if (e.when.kind !== "allday" || was.get(e.id) === e) continue;
    const before = (was.get(e.id) ?? source)?.when;
    if (before?.kind === "timed") hours.set(firstId(e.id) ?? e.id, before);
  }
}

/** Applies a list of per-event changes (patches or removals) in one pass, honouring recurrence scope. */
function applyEdits(
  events: CalEvent[],
  items: { id: string; change: EventChange }[],
  scope: Scope,
  now: number,
  today: CivilDay,
  screen: { tz: string; model: Model },
): CalEvent[] {
  let out = events;
  const ctx: SeriesContext = { newId: () => newEventId(now), now, today };
  // Several of one series changed together, each with the ones after it or with all: the first one takes them all, the
  // others chosen among them, which would move them again or, of a master, cut it again.
  const first = new Map<string, { id: string; at: number }>();
  const byId = items.length > 1 ? new Map(events.map((e) => [e.id, e])) : null;
  const seriesOf = (id: string, change: EventChange): string | undefined => {
    const master = byId?.get(parseOccurrenceId(id)?.seriesId ?? "");
    if (master?.recurrence) return master.id;
    return change.patch?.when ? byId?.get(id)?.series?.id : undefined;
  };
  if (scope !== "this")
    for (const { id, change } of items) {
      const sid = seriesOf(id, change);
      const ev = byId?.get(id);
      if (!sid) continue;
      const at = ev ? whenStartDay(ev.when) : (parseOccurrenceId(id)?.day ?? 0);
      const had = first.get(sid);
      if (!had || at < had.at) first.set(sid, { id, at });
    }
  const kept = (was: CalEvent, patch: Partial<CalEvent>) =>
    patchFrom(was, patch, screen.tz, homeZone(screen.model, was.calendarId), hoursOf(was)?.tz);
  const zones = (was: CalEvent | null) => ({
    tz: screen.tz,
    home: was ? homeZone(screen.model, was.calendarId) : undefined,
  });
  /** The days it moves in its own zone that whoever moved it did not see, by the clock they saw it by. */
  const unseenDays = (was: CalEvent, to: When, patch: Partial<CalEvent> = {}): number => {
    // In another zone it is still on the day it was seen on.
    if (patch.zone !== undefined) return whenStartDay(to) - whenStartDay(was.when);
    const seen = patch.when?.kind === "timed" ? patch.when.tz : (was.zone ?? screen.tz);
    return turnedBy(was.when, to, seen);
  };
  for (const { id, change } of items) {
    const head = first.get(seriesOf(id, change) ?? "");
    if (head && head.id !== id) continue;
    const prev = out;
    // Changed as the screen shows it, kept in the event's own zone.
    const was = change.patch ? resolveOccurrence(prev, id) : null;
    const it: { id: string; change: EventChange } =
      was && change.patch
        ? { id, change: { ...change, patch: kept(was, change.patch) } }
        : { id, change };
    const to = it.change.patch?.when;
    const turned = was && to ? unseenDays(was, to, change.patch) : 0;
    // A note of a series kept as separate notes is a plain event with a `series`; anything else may be an occurrence.
    out = out.find((e) => e.id === it.id)?.series
      ? editSeries(out, it.id, scope, { ...it.change, turned }, { ...ctx, ...zones(was) })
      : editOccurrence(out, it.id, scope, { ...it.change, turned }, ctx);
    if (it.change.patch?.when?.kind === "allday") keepHours(prev, out, it.id);
  }
  return out;
}

/** The zone of an outside event's hours when its calendar says none: the account's, or the device's without a server. */
const feedZone = (s: Pick<AppState, "views" | "settings">): string =>
  accountZone(s.views) ?? s.settings.tz;
/** The zone each outside calendar was read with. */
const readIn = new Map<string, string>();

const newSeriesId = (now: number): string =>
  `s-${Math.floor(now).toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

const occurrenceCache: OccurrenceCache = new WeakMap();
let expandedKey: { events: CalEvent[]; from: CivilDay; to: CivilDay; tz: string } | null = null;
let expandedValue: CalEvent[] = [];
/** A window's events as `tz` shows them; memoised on the events array, the window and the zone: reading again is free. */
export function expandedCache(
  events: CalEvent[],
  win: { from: CivilDay; to: CivilDay },
  tz: string,
): CalEvent[] {
  const k = expandedKey;
  if (k && k.events === events && k.from === win.from && k.to === win.to && k.tz === tz)
    return expandedValue;
  expandedKey = { events, from: win.from, to: win.to, tz };
  expandedValue = expandAll(events, ...daysAround(win.from, win.to), occurrenceCache).map((e) =>
    seenIn(e, tz),
  );
  return expandedValue;
}

let toastSeq = 0;
/** What a copy's title ends with. */
const COPY = " (2)";
/** The calendar properties the person filled in the current new event (its calendar gives new ones some of its own). */
const draftProps = new Set<string>();
/** Whether a new event without a title holds something the person wrote in it, or a repetition: then it is kept. */
const draftFilled = (ev: CalEvent): boolean =>
  !!(ev.location || ev.description || ev.reminders || ev.recurrence || ev.series) ||
  [...draftProps].some((k) => {
    const v = ev.props[k];
    return Array.isArray(v)
      ? v.length > 0
      : v !== null && v !== undefined && v !== "" && v !== false;
  });
/** How long a notice stays: the same as in Boni (its store's `DELETE_AFTER_MS`). */
const TOAST_MS = 6000;
let toastTimer: ReturnType<typeof setTimeout> | undefined;

/** The event a snapshot is taking away from the open detail, and what its field saves as it goes. */
let losing: { id: string; typed: Partial<CalEvent> } | null = null;

/** The live connection to the server (one per app). `snap` holds the server's rows as it sent them. */
const server: {
  version: number;
  snap: RemoteSnapshot | null;
  stream: Following | null;
  saveTimer: ReturnType<typeof setTimeout> | undefined;
  /** Looks for what other windows left waiting (`LEFT_EVERY_MS`). */
  leftTimer: ReturnType<typeof setInterval> | undefined;
  /** Asks again for the events of an account just in (`READ_AGAIN_MS`). */
  readTimer: ReturnType<typeof setTimeout> | undefined;
  remote: Remote | null;
  /** The account `remote` is a session of (`serverKey`; "" while there is none). */
  key: string;
  /** The account whose events are shown, also once its session ended ("" when signed out). */
  shown: string;
  writer: ServerWriter | null;
  /** Reads the snapshot again over the same connection (`loadServer` makes another, the stream stays with the first). */
  refresh: (() => Promise<void>) | null;
  /** The ids of the rows it has ever sent, or been asked to make again: one that goes was deleted elsewhere. */
  known: Set<string>;
} = {
  version: 0,
  snap: null,
  known: new Set(),
  stream: null,
  saveTimer: undefined,
  leftTimer: undefined,
  readTimer: undefined,
  remote: null,
  key: "",
  shown: "",
  writer: null,
  refresh: null,
};
/** The last request sent with a change of a definition: the next one goes after it. */
let lastEdit: Promise<unknown> = Promise.resolve();
/** What the server says of a change of a definition it refuses, when there is more to say than that it was not saved. */
const REFUSED: Record<string, string> = {
  "name-taken": "schema.nameTaken",
  "of-collection": "schema.ofCollection",
};
function stopFollowing() {
  lastEdit = Promise.resolve();
  useApp.setState({ edits: [], unsent: 0 });
  useWhere.getState().clear();
  server.stream?.stop();
  server.writer?.stop();
  clearTimeout(server.saveTimer);
  clearInterval(server.leftTimer);
  clearTimeout(server.readTimer);
  if (server.writer) releaseOutbox();
  server.stream = null;
  server.snap = null;
  server.version = 0;
  server.remote = null;
  server.key = "";
  server.writer = null;
  server.refresh = null;
}
const NO_EXTERNALS: readonly ExternalCal[] = [];
/** The external calendars held here are of an account whose session is over: neither seen nor changed until it is back. */
export const externalsAway = (s: AppState): boolean => s.heldOut && s.heldAccount !== "";
/** The external calendars there are to see: an account's while it is in (A-61), the device's own while anybody is. */
export const externalsShown = (s: AppState): readonly ExternalCal[] =>
  s.source === "none" || externalsAway(s) ? NO_EXTERNALS : s.settings.externals;
const lastWords = new Set<() => void>();
/** `save` is called as the session ends and takes the detail with it: a field has no other time to be saved in. */
export function onSessionEnd(save: () => void): () => void {
  lastWords.add(save);
  return () => void lastWords.delete(save);
}
/** The name this device logged in with last ("" for none, or by an app from before it was kept). */
export const deviceName = (): string => getHost().storage.get(DEVICE_KEY) ?? "";
/**
 * The name offered for this device at the login: the server knows each device of an account by it, so two with the same
 * one are one there, and go together when it is signed out (task 329).
 */
export async function suggestedDevice(): Promise<string> {
  const known =
    deviceName() ||
    (await getHost()
      .deviceName?.()
      .catch(() => ""));
  if (known) return known;
  if (navigator.userAgent.includes("Android")) return "Android";
  // As Boni calls it: the same browser is one device in «Actividad».
  return notesBridge() ? "Escritorio" : "navegador";
}
/** The connection to the server there is now. */
export const remoteNow = (): Remote | null => server.remote;
/**
 * The id this device first knew an event by: a new one's temporary id also after the server gave it its own, so what
 * shows the event sees one and the same through the change.
 */
export function firstId(id: string | null): string | null {
  for (const [before, now] of aliases) if (now === id) return firstId(before);
  return id;
}
/** `patch` with only the properties that are not as `ev` has them (the detail sends them all). */
function typedIn(ev: CalEvent, patch: Partial<CalEvent>): Partial<CalEvent> {
  if (!patch.props) return patch;
  const changed = Object.entries(patch.props).filter(
    ([k, v]) => JSON.stringify(v) !== JSON.stringify(ev.props[k] ?? null),
  );
  return { ...patch, props: Object.fromEntries(changed) };
}

/** `HalfEdit` as the device keeps it: of an account, and only for it. */
type KeptHalf = HalfEdit & { account: string };
function keptHalf(account: string): HalfEdit | null {
  const kept = load<KeptHalf>(HALF_KEY);
  return kept.account === account && Array.isArray(kept.ids) && kept.patch
    ? (kept as KeptHalf)
    : null;
}
const serverKey = (c: { url: string; user: string }) => `${c.url}|${c.user}`;
/** How long until an account's events are asked for again, when they could not be read as it came in. */
const READ_AGAIN_MS = 5_000;
/** How often a connected window looks for what others that are gone left waiting. */
const LEFT_EVERY_MS = 60_000;
/** The longest a logout waits for the server to take what is not sent, and for its session's end. */
const LOGOUT_WAIT_MS = 10_000;
/** `work`, or `ms` when it takes longer (a server that never answers): its failure is no concern of who waits. */
const atMost = (ms: number, work: Promise<unknown>): Promise<void> =>
  new Promise((done) => {
    const timer = setTimeout(done, ms);
    void work
      .catch(() => {})
      .then(() => {
        clearTimeout(timer);
        done();
      });
  });
/** The definition a calendar comes from: its own, or the one whose split made it. */
const rootOf = (v: { id: string; path?: { id: string }[] }): string => v.path?.[0]?.id ?? v.id;

/** The column an event's own reminders go to, added to its calendar the first time one has them. */
const EVENT_REMINDERS_COLUMN = { id: "avisos", name: "Avisos" };
/** The column that links a record to an external calendar's event (task 50), added the first time one is linked. */
const EVENT_LINK_COLUMN = { id: "evento-externo", name: "Evento externo" };

/** How long a click waits before showing an event's detail where a double click opens its note (ms). */
export const DOUBLE_CLICK_MS = 300;
let detailTimer: ReturnType<typeof setTimeout> | undefined;

export const useApp = create<AppState>((set, get) => {
  const urlTz =
    typeof location === "undefined" ? null : new URLSearchParams(location.search).get("tz");
  const settings: Settings = {
    ...DEFAULT_SETTINGS,
    ...getHost().settings,
    ...load<Settings>(SETTINGS_KEY),
    ...(urlTz ? { tz: urlTz } : {}),
  };
  const ui = load<UiPersist>(UI_KEY);
  const widthAtStart = appRoot()?.clientWidth ?? 1024;
  const narrowAtStart = widthAtStart < COMPACT_WIDTH;
  // The sidebar as it is (or would be) when the app is wide: a narrow pane closes it (it becomes a
  // drawer), and widening again brings it back as it was (a split pane in Obsidian, a resized window).
  let wideSidebar = ui.sidebarOpen ?? true;
  const hidden = new Set(ui.hiddenCalendars ?? []);
  setLocale(settings.locale);
  // A device logged in to a server shows the server's calendar (the last copy until it connects; the first
  // picture is empty); one with nobody in shows nothing but the way in.
  const wantServer = !!settings.server && !!getHost().storage.get(SERVER_TOKEN_KEY);
  const sample = wantServer ? null : askedSample(settings, hidden);
  const snapshot = sample ?? NOTHING;

  /**
   * The calendars that are hidden. Of the account's that are not on the screen (its session over, not read yet, or
   * unreadable now), those it had hidden stay so.
   */
  const hiddenNow = (s: AppState): string[] => {
    const hidden = s.data.calendars.filter((c) => !c.visible).map((c) => c.id);
    const { server: cfg } = s.settings;
    if (s.source === "none") return load<UiPersist>(UI_KEY).hiddenCalendars ?? [];
    if (s.source !== "server" || !cfg) return hidden;
    const none = s.collections.length === 0;
    // Its external calendars come after its events.
    const later = s.heldAccount !== serverKey(cfg);
    const seen = new Set(s.data.calendars.map((c) => c.id));
    const had = load<UiPersist>(UI_KEY).hiddenCalendars ?? [];
    const away = (id: string) => !seen.has(id) && (none || (later && isExternalCalendar(id)));
    return [...hidden, ...had.filter(away)];
  };
  const persistUi = () => {
    const s = get();
    save(UI_KEY, {
      view: s.view,
      nDays: s.nDays,
      sidebarOpen: wideSidebar,
      hiddenCalendars: hiddenNow(s),
      notOffered: s.notOffered,
    } satisfies UiPersist);
  };

  /** `own` (the vault's or the sample's data) with the external calendars as they are now. */
  const merge = (own: CalendarData): CalendarData => {
    const s = get();
    const hidden = new Set(load<UiPersist>(UI_KEY).hiddenCalendars ?? []);
    const shown = new Map(s.data.calendars.map((c) => [c.id, c.visible]));
    return withExternal(own, s.external, externalsShown(s), (id) =>
      shown.has(id) ? !shown.get(id) : hidden.has(id),
    );
  };
  /** Only the vault's or the sample's events: what rows are made of (never a proposal, decided in Boni). */
  const own = (events: readonly CalEvent[]): CalEvent[] =>
    events.filter((e) => !isExternalEvent(e) && !isProposalId(e.id));

  /** Stores new rows (and tells the provider what changed), as an edit of the user unless `history` says otherwise. */
  const setRows = (rows: Row[], history?: Partial<Pick<AppState, "past" | "future">>) => {
    const s = get();
    const changes = diffRows(s.rows, rows);
    set({
      rows,
      data: merge({ ...s.data, events: s.projector.project(rows) }),
      ...(history ?? { past: [...s.past.slice(-99), stepOf(s.rows, rows)], future: [] }),
    });
    void s.provider.apply(changes).catch(writeFailed);
  };

  /** A write did not happen: say so and show what the server really has. */
  const writeFailed = (e: unknown) => {
    console.error("write failed", e);
    const why = e instanceof RemoteError && e.reason ? REFUSED[e.reason] : undefined;
    get().showToast(why ?? "vault.saveFailed");
    if (get().source === "server") void (server.refresh ?? get().loadServer)();
  };

  /** Values the server could not keep in a change it took: said, with what was typed, which is nowhere else. */
  const sayLeft = (left: readonly LeftOut[], sent: readonly RowChange[]) => {
    const s = get();
    const mine = left.flatMap(({ id, prop }): { name: string | null; value: string }[] => {
      const change = sent.findLast((c) => c.op === "upsert" && c.row.id === id);
      const row = change?.op === "upsert" ? change.row : undefined;
      if (!row) return [];
      if (prop === undefined) return [{ name: null, value: "" }];
      // A whole row goes, also with a value of before that its list lost meanwhile: only what was changed here is said.
      const steps = s.past.flat().filter((r) => {
        const of = (r.after ?? r.before)?.id;
        return of !== undefined && firstId(of) === firstId(id);
      });
      const touched = ({ before, after }: Step[number]) =>
        before?.collectionId !== after?.collectionId ||
        JSON.stringify(before?.values[prop] ?? null) !==
          JSON.stringify(after?.values[prop] ?? null);
      if (steps.length > 0 && !steps.some(touched)) return [];
      const columns = s.collections.find((c) => c.id === row.collectionId)?.columns;
      const text = [row.values[prop] ?? ""].flat().join(", ");
      return [
        {
          name: columns?.find((c) => c.id === prop)?.name ?? prop,
          value: text.length > 60 ? `${text.slice(0, 60)}…` : text,
        },
      ];
    });
    const gone = mine.some((x) => x.name === null);
    const named = mine.flatMap((x) => (x.name === null ? [] : [{ ...x, name: x.name }]));
    const [one] = named;
    if (gone) s.showToast("value.calendarGone");
    else if (one && named.length === 1) s.showToast("value.notKept", false, one);
    else if (one)
      s.showToast("value.notKeptMany", false, {
        names: [...new Set(named.map((x) => x.name))].join(", "),
      });
  };

  /** Applies an edited event list as row changes, with undo history. False, and no undo step, when no row changes. */
  const commit = (next: CalEvent[]): boolean => {
    const s = get();
    const rows = reconcileRows(s.projector.model, s.rows, own(s.data.events), own(next));
    if (diffRows(s.rows, rows).length === 0) return false;
    setRows(rows);
    return true;
  };

  /** The days an event's rule gives, whenever it ends; "" with no rule. */
  const daysOf = ({ recurrence: r, when }: CalEvent): string => {
    if (!r) return "";
    const week = r.freq === "weekly" ? [...(r.byWeekday ?? [weekday(whenStartDay(when))])] : [];
    const month = r.nth ? [r.nth, ...(r.byWeekday ?? [])] : (r.on ?? []);
    return JSON.stringify([r.freq, r.interval, week.sort(), month, r.offset ?? 0]);
  };
  /**
   * A series that ended, or ends sooner: how many of its events went, with «Deshacer», as a deletion says it (task 258).
   * Nothing when it falls on other days now, in the same event or in new ones: the calendar shows them.
   */
  const sayEnded = (before: readonly CalEvent[], changed: boolean) => {
    const was = own(before);
    const now = own(get().data.events);
    const ids = new Set(was.map((e) => e.id));
    const rules = new Map(was.map((e) => [e.id, daysOf(e)]));
    const moved = (e: CalEvent) =>
      !!e.recurrence && !!rules.get(e.id) && rules.get(e.id) !== daysOf(e);
    if (!changed || now.some((e) => !ids.has(e.id) || moved(e))) return;
    const n = eventsLost(was, now);
    if (n === null) get().showToast("series.deletedSeveral", true);
    else if (n > 0) get().showToast(n > 1 ? "events.deleted" : "event.deleted", true, { n });
  };

  const aliasOf = (id: string) => aliases.get(id);
  /** The last of `steps` that still changes something, taken back; `left`: the ones before it. */
  const lastBack = (steps: Step[]) => {
    const s = get();
    for (let i = steps.length - 1; i >= 0; i--) {
      const r = takeBack(steps[i] ?? [], s.rows, s.projector.model, aliasOf);
      if (r.done.length) return { ...r, left: steps.slice(0, i) };
    }
    return null;
  };

  /** After undo or redo: what was selected, and the open detail, as long as their events still exist. */
  const keepSelected = () => {
    const s = get();
    const there = (id: string | null): string | null => {
      if (!id) return null;
      const ev = resolveOccurrence(s.data.events, id);
      // Its id changes shape when it becomes a series with a rule, or stops being one: it is followed.
      if (ev?.recurrence && !ev.seriesId) return occurrenceId(id, whenStartDay(ev.when));
      if (ev) return id;
      const alone = s.data.events.find((e) => e.id === parseOccurrenceId(id)?.seriesId);
      return alone && !alone.recurrence ? alone.id : null;
    };
    const selectedIds = [...new Set(s.selectedIds.flatMap((id) => there(id) ?? []))];
    set({
      popoverId: there(s.popoverId),
      selectedId: there(s.selectedId),
      selectedIds,
      anchorId: there(s.anchorId),
    });
  };

  /** Turns the view to a day that nobody named (`nav.asked`). */
  const turnTo = (day: CivilDay, animate = true) =>
    set((s) => ({ nav: { seq: s.nav.seq + 1, day, animate } }));

  /** The calendars whose events show, and can be changed: those that a selection of several takes. */
  const selectable = (): Set<string> =>
    new Set(
      get()
        .data.calendars.filter((c) => c.visible && !c.readOnly)
        .map((c) => c.id),
    );

  /** Replaces collections, views or accounts; the derived data follows. */
  const setDefinitions = (patch: Partial<Pick<Source, "accounts" | "collections" | "views">>) => {
    const s = get();
    const next: Source = {
      accounts: patch.accounts ?? s.accounts,
      collections: patch.collections ?? s.collections,
      views: patch.views ?? s.views,
      rows: s.rows,
    };
    const keep =
      next.collections === s.collections && sameProjection(s.views, next.views)
        ? s.projector
        : undefined;
    const d = derive(next, s.settings.tz, keep);
    // Only calendars changed: keep the very same events array so nothing that reads events re-renders.
    set({
      ...next,
      projector: d.projector,
      data: merge(
        keep ? { ...s.data, calendars: d.data.calendars, accounts: next.accounts } : d.data,
      ),
    });
  };

  /**
   * A change of a calendar's definition, saved by the server: sent after the ones before it, shown in the properties
   * screen meanwhile (`edits`) and done when a snapshot has it. Refused, without a connection or with no answer in
   * time, that screen shows the server's definitions again.
   */
  const saveDefinition = async (
    calendar: string,
    edit: DefinitionEdit,
    /** The name this device knew it by: another one there now came from elsewhere, and is said. */
    was?: string,
  ): Promise<void> => {
    const remote = server.remote;
    if (!remote) return writeFailed(new Error("no connection to the server"));
    const mine: PendingEdit = { calendar, edit };
    set((s) => ({ edits: [...s.edits, mine] }));
    const { color } = edit;
    const answer = lastEdit
      .catch(() => {})
      .then(() =>
        color === undefined
          ? remote.editDefinition(calendar, edit, was)
          : remote.setColor(calendar, color),
      );
    lastEdit = answer;
    try {
      const r = await answer;
      if (r.over !== undefined && server.remote === remote)
        get().showToast("schema.nameOver", false, { name: r.over });
      await nextLoad(r.version);
    } catch (e) {
      if (server.remote === remote) writeFailed(e);
    }
    set((s) => ({ edits: s.edits.filter((x) => x !== mine) }));
  };

  /**
   * Shows what a read of the vault found. When nothing that matters changed this only refreshes the
   * counts; otherwise unchanged notes keep their row (and event) objects, a calendar keeps being
   * visible or hidden as the user left it, and a selection survives if its event still exists. An event that goes
   * while its detail is open, and that the server had (`server.known`), was deleted elsewhere: it is offered back (`lost`).
   */
  const applyLoad = (
    r: { snapshot: CollectionSnapshot; notes: number; ignored: IgnoredNote[]; problems: string[] },
    root: string | null,
    provider: () => CollectionProvider,
  ) => {
    const source = "server" as const;
    const s = get();
    if (s.accountLeft) set({ accountLeft: false });
    const hidden = new Set(load<UiPersist>(UI_KEY).hiddenCalendars ?? []);
    const wasVisible = new Map(s.views.map((v) => [v.id, v.visible]));
    // Definitions are read again on every refresh: keep the previous objects when nothing changed in
    // them, so everything that compares them by identity (the projector, the calendar list) stays put.
    const prevView = new Map(s.views.map((v) => [v.id, v]));
    const prevColl = new Map(s.collections.map((c) => [c.id, c]));
    const same = <T>(a: T | undefined, b: T): T =>
      a && JSON.stringify(a) === JSON.stringify(b) ? a : b;
    const collections = r.snapshot.collections.map((c) => same(prevColl.get(c.id), c));
    const views = r.snapshot.views.map((v) => {
      const old = prevView.get(v.id);
      return {
        ...v,
        mapping: same(old?.mapping, v.mapping),
        visible: wasVisible.get(v.id) ?? !hidden.has(v.id),
      };
    });
    const loaded: LoadState = {
      status: "ready",
      root,
      notes: r.notes,
      ignored: r.ignored,
      problems: r.problems,
    };
    const sameRows =
      s.source === source &&
      s.rows.length === r.snapshot.rows.length &&
      s.rows.every((row, i) => row === r.snapshot.rows[i]);
    const sameDefs =
      JSON.stringify(s.collections) === JSON.stringify(collections) &&
      JSON.stringify(s.views) === JSON.stringify(views) &&
      JSON.stringify(s.accounts) === JSON.stringify(r.snapshot.accounts);
    if (sameRows && sameDefs) {
      if (JSON.stringify(s.loaded) !== JSON.stringify(loaded)) set({ loaded });
      loadArrived();
      return;
    }
    const sameCollections =
      collections.every((c, i) => c === s.collections[i]) &&
      collections.length === s.collections.length;
    const snap: CollectionSnapshot = {
      ...r.snapshot,
      collections: sameCollections ? s.collections : collections,
      views,
    };
    const keep = sameCollections && sameProjection(s.views, views) ? s.projector : undefined;
    const d = derive(snap, s.settings.tz, keep);
    d.data = merge(d.data);
    const ids = new Set(d.data.events.map((e) => e.id));
    // A new event is first known by a temporary id; once its note exists the row carries the path.
    const now = (id: string) => (ids.has(id) ? id : (aliases.get(id) ?? id));
    const selectedIds = s.selectedIds.map(now).filter((id) => ids.has(id));
    const shown = s.detailMode === "panel" ? s.selectedId : s.popoverId;
    const open = shown === null ? null : resolveOccurrence(s.data.events, shown);
    const openRow = open && s.rows.find((r) => r.id === (open.seriesId ?? open.id));
    const deleted =
      open &&
      openRow &&
      server.known.has(openRow.id) &&
      !s.isLocked(open.id) &&
      views.some((v) => v.id === open.calendarId) &&
      !resolveOccurrence(d.data.events, now(open.id));
    // Closing the detail leaves its field, and leaving a field saves it (`editEvents`): into here.
    // So does what still waited for which events of its series: there is nothing left to ask.
    const half = deleted && s.scopePrompt?.half?.ids[0] === open.id ? s.scopePrompt.half : null;
    const { props, ...typed } = half?.patch ?? {};
    if (half) set({ scopePrompt: null });
    losing = deleted
      ? { id: open.id, typed: props ? { ...typed, props: { ...open.props, ...props } } : typed }
      : null;
    set({
      ...snap,
      ...d,
      source,
      provider: provider(),
      // Values in the form of the definitions of before: Ctrl+Z would write them so.
      ...(s.source === source && (keep || sameForms(s, { collections, views }))
        ? {}
        : { past: [], future: [] }),
      selectedIds,
      selectedId: selectedIds.length === 1 ? (selectedIds[0] ?? null) : null,
      anchorId: s.anchorId && ids.has(now(s.anchorId)) ? now(s.anchorId) : null,
      popoverId: s.popoverId && ids.has(now(s.popoverId)) ? now(s.popoverId) : null,
      newEventId: s.newEventId ? now(s.newEventId) : null,
      loaded,
    });
    if (losing && open && openRow)
      set({
        lost: {
          row: openRow,
          ev: {
            ...open,
            ...patchFrom(
              open,
              losing.typed,
              s.settings.tz,
              homeZone(s.projector.model, open.calendarId),
            ),
          },
        },
      });
    losing = null;
    loadArrived();
  };

  const mapViews = (fn: (v: CalendarView) => CalendarView) =>
    setDefinitions({ views: get().views.map(fn) });

  /** Shows or hides external calendars (they are not views: their visibility lives in `data`). */
  const mapExternalVisible = (fn: (c: CalendarDef) => boolean) => {
    const s = get();
    if (!s.data.calendars.some((c) => isExternalCalendar(c.id))) return;
    set({
      data: {
        ...s.data,
        calendars: s.data.calendars.map((c) =>
          isExternalCalendar(c.id) ? { ...c, visible: fn(c) } : c,
        ),
      },
    });
  };

  /** Replaces the external slice and what `data` shows of it. */
  const setExternal = (patch: Partial<ExternalSlice>) => {
    set((s) => ({ external: { ...s.external, ...patch } }));
    // A linked record was painted at its external event's hour: from its row again, or it would keep that hour, and the
    // link, when the event leaves the calendar or the calendar goes (task 278).
    set((s) => ({
      data: merge(
        s.data.events.some((e) => e.linked || e.linkLost)
          ? { ...s.data, events: s.projector.project(s.rows) }
          : s.data,
      ),
    }));
  };

  /** Writes a calendar's reminders where its definition lives: the server. */
  /**
   * The calendar's mapping has a column for the link to an external event (task 50): the one it had, or a text
   * column added to its definition here and, on the server, kept there. False when it could not be.
   */
  const ensureLinkColumn = async (calendarId: string): Promise<boolean> => {
    const s = get();
    const view = s.views.find((v) => v.id === calendarId);
    if (!view || view.readOnly) return false;
    if (view.mapping.external) return true;
    const col = EVENT_LINK_COLUMN;
    setDefinitions({
      collections: s.collections.map((c) =>
        c.id === view.collectionId && !c.columns.some((x) => x.id === col.id)
          ? { ...c, columns: [...c.columns, { id: col.id, name: col.name, type: "text" as const }] }
          : c,
      ),
      views: s.views.map((v) =>
        v.id === view.id ? { ...v, mapping: { ...v.mapping, external: col.id } } : v,
      ),
    });
    if (s.source !== "server" || !server.remote) return true;
    try {
      const r = await server.remote.ensureLinkColumn(view.collectionId);
      if (r.column) return true;
      writeFailed(new Error("no link column"));
      return false;
    } catch (e) {
      writeFailed(e);
      return false;
    }
  };

  /** The definitions with the column where the events of a calendar say their zone. */
  const withZoneColumn = (view: CalendarView): Pick<Source, "collections" | "views"> => {
    const { collections, views } = get();
    // The calendars a split made share their definition's.
    const mine = views.filter((v) => rootOf(v) === rootOf(view));
    const added = new Map<string, string>();
    const next = collections.map((c) => {
      if (!mine.some((v) => v.collectionId === c.id)) return c;
      const col = columnToAdd(c.columns, EVENT_ZONE_COLUMN);
      added.set(c.id, col.id);
      return c.columns.includes(col) ? c : { ...c, columns: [...c.columns, col] };
    });
    return {
      collections: next,
      views: views.map((v) => {
        const timezone = mine.includes(v) ? added.get(v.collectionId) : undefined;
        const when = { ...v.mapping.when, timezone };
        return timezone ? { ...v, mapping: { ...v.mapping, when } as CalendarMapping } : v;
      }),
    };
  };
  /** The columns being asked for, by their collection: a second choice meanwhile waits for the same answer. */
  const zoneColumns = new Map<string, Promise<boolean>>();
  /**
   * The calendar has where its events say their own zone (D-141): the column it had, or one the server adds now. When it
   * could not be, that is said, nothing changes and it is false.
   */
  const ensureZoneColumn = (calendarId: string): Promise<boolean> => {
    const find = () => get().views.find((v) => v.id === calendarId);
    const view = find();
    if (!view || view.readOnly) return Promise.resolve(false);
    if (view.mapping.when.timezone) return Promise.resolve(true);
    const here = () => {
      const now = find();
      if (now && !now.mapping.when.timezone) setDefinitions(withZoneColumn(now));
      return !!now;
    };
    const { remote } = server;
    if (get().source !== "server" || !remote) return Promise.resolve(here());
    const { collectionId } = view;
    const waiting = zoneColumns.get(collectionId);
    if (waiting) return waiting;
    const ask = async () => {
      try {
        const { column } = await remote.ensureZoneColumn(collectionId);
        if (!column) throw new Error("no zone column");
        return server.remote === remote && here();
      } catch (e) {
        console.error("no zone column", e);
        const old = e instanceof RemoteError && e.status === 404;
        // Not in another account, if it is another by now.
        if (server.remote === remote)
          get().showToast(old ? "event.zoneOldServer" : "event.zoneFailed");
        return false;
      } finally {
        zoneColumns.delete(collectionId);
      }
    };
    const asked = ask();
    zoneColumns.set(collectionId, asked);
    return asked;
  };
  /** Whether an event, or another of its series that may go with it, has a zone of its own. */
  const saysZone = (id: string): boolean => {
    const ev = get().getEvent(id);
    const sid = ev?.series?.id;
    return !!ev?.zone || (!!sid && get().data.events.some((e) => e.zone && e.series?.id === sid));
  };
  /** The last zone chosen for each event while its calendar gets the column: that one counts. */
  const zoneChosen = new Map<string, object>();
  /** The id by which the server knows an event this device made: another while it was on its way. */
  const idHere = (id: string): string => {
    const p = parseOccurrenceId(id);
    return p ? occurrenceId(aliasOf(p.seriesId) ?? p.seriesId, p.day) : (aliasOf(id) ?? id);
  };

  const persistReminders = async (
    collectionId: string,
    edit: Parameters<Remote["setCollectionReminders"]>[1],
  ) => {
    const s = get();
    try {
      if (s.source === "server") await server.remote?.setCollectionReminders(collectionId, edit);
    } catch (e) {
      writeFailed(e);
    }
  };

  // ---- The server account (phase 4): preferences and external calendars shared by its devices ----
  /**
   * What waits to be sent; `prefsOf`: the account the preferences were changed in, and `keys` which ones; `own`: the ids
   * of the device's own calendars that no account has yet; `out`: `heldOut`.
   */
  type Pending = {
    prefs?: boolean;
    prefsOf?: string;
    keys?: string[];
    externals?: boolean;
    own?: string[];
    out?: boolean;
  };
  const pending = (): Pending => load<Pending>(ACCOUNT_PENDING_KEY);
  const setPending = (p: Pending) => save(ACCOUNT_PENDING_KEY, p);
  const toSend = (what: "prefs" | "externals", changed: readonly string[] = []) => {
    const { server: cfg } = get().settings;
    const p = pending();
    const key = cfg ? serverKey(cfg) : "";
    // Those of another account that was here are not this one's to send.
    const had = p.prefs && p.prefsOf === key ? (p.keys ?? []) : [];
    const of = what === "prefs" ? { prefsOf: key, keys: [...new Set([...had, ...changed])] } : {};
    setPending({ ...p, [what]: true, ...of });
  };
  const accountPrefs = (st: Settings) =>
    Object.fromEntries(ACCOUNT_PREFS.map((k) => [k, st[k]])) as Record<
      string,
      string | number | boolean | null
    >;
  /** Of this device's preferences, those changed here and not sent yet (`p.keys`; an older app did not say which). */
  const changedHere = (p: Pending) =>
    Object.fromEntries(
      Object.entries(accountPrefs(get().settings)).filter(([k]) =>
        p.keys ? p.keys.includes(k) : !isReminderPref(k),
      ),
    );
  /** What goes to the account: of the reminders for all, only what was changed here. */
  const prefsToSend = () => {
    const { keys = [] } = pending();
    return Object.fromEntries(
      Object.entries(accountPrefs(get().settings)).filter(
        ([k]) => !isReminderPref(k) || keys.includes(k),
      ),
    );
  };
  /** Settings changed because the account changed: not sent back. */
  let applyingAccount = false;
  /** The last sending of the external calendars (a new one is downloaded by the server after it). */
  let externalsSent: Promise<void> = Promise.resolve();
  let prefsTimer: ReturnType<typeof setTimeout> | undefined;

  /** The external calendars the server refused last: said once, also when they are tried again. */
  let refused: ExternalCal[] | null = null;
  /** Something of the account was not saved: kept to go with the next connection; calendars it refuses are said. */
  const accountFailed = (what: "prefs" | "externals", e: unknown) => {
    console.warn("account not saved yet", e);
    if (what === "prefs" || !(e instanceof RemoteError)) return;
    if (e.transient || e.kind === "unauthorized") return;
    const { externals } = get().settings;
    if (refused !== externals) get().showToast("external.notSaved");
    refused = externals;
  };

  /** Sends prefs or calendars to the account now, or marks them to be sent when there is a connection. */
  const pushAccount = (what: "prefs" | "externals"): Promise<void> => {
    if (get().source !== "server") return Promise.resolve();
    toSend(what);
    const remote = server.remote;
    // What is held here goes only to the account it is of, and only while its session is the device's.
    if (!remote || !following(remote) || server.key !== get().heldAccount) return Promise.resolve();
    const mine = () => JSON.stringify(changedHere(pending()));
    const was = mine();
    const sent =
      what === "prefs"
        ? remote.putPrefs(prefsToSend())
        : remote.putExternals(get().settings.externals);
    return sent.then(
      () => {
        if (!following(remote)) return;
        // Changed again meanwhile: that goes next, and what it changed is still to be known.
        if (what === "prefs" && mine() !== was) return;
        const { own, ...p } = pending();
        setPending({ ...p, ...(own && what === "prefs" ? { own } : {}), [what]: false });
      },
      (e) => {
        if (e instanceof RemoteError && e.kind === "unauthorized") {
          if (following(remote)) sessionOver(true);
          return;
        }
        accountFailed(what, e);
      },
    );
  };

  /** Keeps the downloaded events and states of only the calendars `externals` holds. */
  const keepExternals = (externals: readonly ExternalCal[]) => {
    const ids = new Set(externals.map((c) => c.id));
    const { byCal, status } = get().external;
    setExternal({
      byCal: Object.fromEntries(Object.entries(byCal).filter(([id]) => ids.has(id))),
      status: Object.fromEntries(Object.entries(status).filter(([id]) => ids.has(id))),
    });
  };

  /** Records that the device's calendars are now `key`'s ("" for no account's), here and in the device's storage. */
  const setSynced = (key: string) => {
    set({ heldAccount: key });
    getHost().storage.set(ACCOUNT_SYNCED_KEY, key);
  };
  /**
   * When another tab changed the device's account since this one last looked, the account's part of the settings
   * (its calendars, its server) becomes what that tab left in the device's storage, before this tab saves or syncs.
   */
  const catchUpAccount = () => {
    const device = getHost().storage.get(ACCOUNT_SYNCED_KEY) ?? "";
    if (device === get().heldAccount) return;
    set({ heldAccount: device });
    const stored = load<Settings>(SETTINGS_KEY);
    const externals = stored.externals ?? [];
    set({ settings: { ...get().settings, externals, server: stored.server ?? null } });
    keepExternals(externals);
  };

  /**
   * The session is over, closed from elsewhere or by another tab (A-61): what was being typed is saved in its queue, which
   * waits for the account with the question a repeated event left open, and nothing of it stays on the screen. `device`:
   * nor on the device, which is still its own (another tab's account may have the device already).
   */
  const sessionOver = (device: boolean) => {
    const cfg = get().settings.server;
    // Leaving a field saves it: before the detail closes, since a new event closed without a title goes.
    (globalThis.document?.activeElement as HTMLElement | null | undefined)?.blur?.();
    for (const save of [...lastWords]) save();
    set({ selectedId: null, selectedIds: [], anchorId: null, popoverId: null, newEventId: null });
    get().keepHalf();
    set({ scopePrompt: null });
    stopFollowing();
    applyLoad(
      {
        snapshot: NOTHING,
        notes: 0,
        ignored: [],
        problems: [],
      },
      null,
      () => get().provider,
    );
    set({
      past: [],
      future: [],
      lost: null,
      toast: null,
      remote: { status: "login" },
      heldOut: true,
    });
    if (device && cfg) {
      void forgetSnapshot(serverKey(cfg));
      // The server gives them again, but for a change to them it does not have. Without them the device is no account's:
      // one added now is its own, and joins the account's when it is back instead of taking their place.
      if (get().heldAccount && !pending().externals) {
        takeExternalsOff();
        setSynced("");
      } else setPending({ ...pending(), out: true });
    }
    accountGone();
    set((s) => ({ data: merge(s.data) }));
  };

  /** An account is in: what is held of it is seen again. */
  const backIn = () => {
    if (!get().heldOut) return;
    const { out: _out, ...waits } = pending();
    setPending(waits);
    set({ heldOut: false });
  };

  /** Its reminders leave this device, those shown and those to come (A-61), until an account's events come again. */
  const accountGone = () => {
    set({ accountLeft: true });
    getHost().notify?.clear?.();
  };

  /**
   * Whether `remote` is still this device's session: false once this tab logged out or connected again and, by the
   * device's storage, once another tab did, though the server may still answer `remote` (a logout without a
   * connection). Asked before a request and after every wait: what such a session brings must never be written on the
   * device, nor sent. A tab that finds its session gone stops following and says to log in again (task 209).
   */
  const following = (remote: Remote): boolean => {
    if (server.remote !== remote) return false;
    if (getHost().storage.get(SERVER_TOKEN_KEY) === remote.token) return true;
    sessionOver(false);
    catchUpAccount();
    return false;
  };

  /** Shows what the account has: its preferences and its calendars (downloading new or changed ones). */
  const applyAccount = (prefs: Record<string, unknown>, externals: ExternalCal[]) => {
    const st = get().settings;
    const patch: Partial<Settings> = {};
    for (const k of ACCOUNT_PREFS) {
      // A server that says nothing of the reminders for all keeps none: neither does this device.
      const v = isReminderPref(k) ? (prefs[k] ?? null) : prefs[k];
      const cur = st[k];
      if (v === undefined || v === cur) continue;
      if (cur === null || v === null || typeof v === typeof cur)
        (patch as Record<string, unknown>)[k] = v;
    }
    const before = new Map(st.externals.map((c) => [c.id, c]));
    if (JSON.stringify(externals) !== JSON.stringify(st.externals)) patch.externals = externals;
    if (Object.keys(patch).length === 0) return;
    applyingAccount = true;
    try {
      get().setSettings(patch);
    } finally {
      applyingAccount = false;
    }
    if (!patch.externals) return;
    keepExternals(externals);
    for (const c of externals) {
      const was = before.get(c.id);
      if (!was || was.url !== c.url) void get().loadExternal(c.id);
    }
  };

  /**
   * Takes the external calendars off this device (their private addresses, their copies, their downloads) and what
   * was waiting to be sent to the account: they belong to an account that is no longer the one here (task 209).
   * Those of `own` stay: the device's own, which the account never got.
   */
  const forgetAccountExternals = (own: readonly string[] = []) => {
    takeExternalsOff(own);
    setPending({});
    setSynced("");
  };
  /** The external calendars alone: their addresses, their copies and what is shown of them. */
  const takeExternalsOff = (own: readonly string[] = []) => {
    const all = get().settings.externals;
    const kept = all.filter((c) => own.includes(c.id));
    applyingAccount = true;
    try {
      get().setSettings({ externals: kept });
    } finally {
      applyingAccount = false;
    }
    keepExternals(kept);
    if (kept.length === 0) void forgetAllFeeds();
    else for (const c of all) if (!kept.includes(c)) void forgetFeed(c.id);
  };

  /**
   * When the account `key` is not the one whose calendars this device holds (in this tab or, after another tab
   * changed it, in the device's storage), what the device holds of that other account leaves it before anything is
   * shown or sent: the new account starts with what the server has for it.
   */
  const leaveOtherAccount = (key: string) => {
    catchUpAccount();
    const { heldAccount } = get();
    if (heldAccount && heldAccount !== key) forgetAccountExternals();
  };

  /**
   * Brings the account and this device together. The first time this device meets an account, the calendars it had
   * before it ever synced with one join the account's (and an account that never stored anything takes this device's
   * preferences); another account's calendars never do (task 209). Afterwards the account wins, except for changes
   * this device made offline.
   */
  const syncAccount = async (remote: Remote, key: string) => {
    if (!following(remote)) return;
    const acc = await remote.account();
    if (!following(remote)) return;
    const storage = getHost().storage;
    backIn();
    leaveOtherAccount(key);
    if (storage.get(ACCOUNT_SYNCED_KEY) !== key || acc.updated === 0) {
      const known = new Set(acc.externals.map((c) => c.url));
      const ids = new Set(acc.externals.map((c) => c.id));
      const mine = get()
        .settings.externals.filter((c) => !known.has(c.url))
        .map((c) => (ids.has(c.id) ? { ...c, id: newExternalId() } : c));
      const merged = [...acc.externals, ...mine];
      // The device is this account's from the moment the account's calendars are on it, in the same step: whatever
      // fails after (a dropped connection while sending), the next account to log in finds them marked as this one's
      // and never takes them as the device's own (task 209). What is not sent yet stays pending and goes again.
      setSynced(key);
      const p = pending();
      // Its own preferences, changed here before its session was closed and not sent yet, go too.
      const kept = !!p.prefs && p.prefsOf === key;
      const prefs = acc.updated === 0 || kept;
      setPending({
        ...(mine.length > 0 ? { own: mine.map((c) => c.id) } : {}),
        ...(prefs ? { prefs, prefsOf: key, ...(p.keys && kept ? { keys: p.keys } : {}) } : {}),
      });
      // Those changed here over the account's: the rest of the device's may be another account's.
      const changed = kept ? changedHere({ ...p, keys: p.keys ?? [] }) : {};
      const start = acc.updated === 0 ? changedHere({}) : {};
      applyAccount({ ...acc.prefs, ...start, ...changed }, merged);
      if (mine.length > 0) {
        externalsSent = pushAccount("externals");
        await externalsSent;
        if (!following(remote)) return;
        // Refused or not sent yet, they are not in the account (`accountFailed` says a refusal).
        if (!pending().externals) get().showToast("external.joined", false, { n: mine.length });
      }
      if (prefs) await pushAccount("prefs");
      return;
    }
    const p = pending();
    applyAccount(
      p.prefs ? { ...acc.prefs, ...changedHere(p) } : acc.prefs,
      p.externals ? get().settings.externals : acc.externals,
    );
    if (p.prefs) await pushAccount("prefs");
    if (p.externals) await pushAccount("externals");
  };

  return {
    ...snapshot,
    ...derive(snapshot, settings.tz),
    source: wantServer ? "server" : sample ? "sample" : "none",
    remote: { status: wantServer ? "connecting" : "off" },
    accountLeft: false,
    heldAccount: getHost().storage.get(ACCOUNT_SYNCED_KEY) ?? "",
    heldOut: pending().out === true,
    unsent: 0,
    loaded: {
      status: wantServer ? "loading" : "idle",
      root: null,
      notes: 0,
      ignored: [],
      problems: [],
    },
    provider: memoryProvider(snapshot),
    external: { byCal: {}, status: {} },
    settings,
    // A phone starts on three days, with the sidebar (a drawer there) closed.
    view: ui.view ?? (narrowAtStart ? "days" : "week"),
    nDays: wholeDays(ui.nDays ?? (narrowAtStart ? 3 : 7)),
    sidebarOpen: widthAtStart > NARROW_WIDTH && wideSidebar,
    compact: narrowAtStart,
    narrow: widthAtStart <= NARROW_WIDTH,
    lastServer: null,
    room: Number.POSITIVE_INFINITY,
    monthRows: MONTH_ROWS,
    picking: false,
    selectedId: null,
    selectedIds: [],
    anchorId: null,
    popoverId: null,
    detailMode: "popover",
    drag: null,
    nav: { seq: 0, day: todayIn(settings.tz, nowMs()), animate: false },
    past: [],
    future: [],
    toast: null,
    lost: null,
    settingsOpen: false,
    settingsFocus: null,
    paletteOpen: false,
    paletteNew: false,
    helpOpen: false,
    schemaCalendarId: null,
    schemaFocus: null,
    edits: [],
    newEventId: null,
    ctxMenu: null,
    win: {
      from: todayIn(settings.tz, nowMs()) - 21,
      to: todayIn(settings.tz, nowMs()) + 35,
    },
    scopePrompt: null,

    today: () => todayIn(get().settings.tz, nowMs()),

    setSettings: (patch) => {
      // Never the calendars of an account another tab took off the device (task 209).
      catchUpAccount();
      const next = { ...get().settings, ...patch };
      if (patch.locale) setLocale(patch.locale);
      save(SETTINGS_KEY, next);
      set({ settings: next });
      // With a server, what the account shares goes to it (the calendars at once, preferences shortly).
      if (!applyingAccount && get().source === "server") {
        if (patch.externals) externalsSent = pushAccount("externals");
        if (ACCOUNT_PREFS.some((k) => k in patch)) {
          // Marked at once: reloaded before it is sent, it goes with the next connection instead of being undone.
          toSend(
            "prefs",
            ACCOUNT_PREFS.filter((k) => k in patch),
          );
          clearTimeout(prefsTimer);
          prefsTimer = setTimeout(() => void pushAccount("prefs"), 400);
        }
      }
      // Rows without their own timezone follow the app's.
      if (patch.tz !== undefined) setDefinitions({ collections: [...get().collections] });
      if (patch.firstDay !== undefined) {
        // Re-align the visible range (week/month rows) to the new first day of the week.
        const vis = useVisible.getState().start;
        const center = get().view === "month" ? vis : vis + 3;
        turnTo(center, false);
      }
    },

    setView: (view, nDays) => {
      const prev = get();
      const vis = useVisible.getState().heading;
      const today = get().today();
      const prevN = visibleDays(prev);
      // The day asked for, while the view has not moved on from it.
      const { nav } = prev;
      const named =
        prev.view !== "month" && nav.asked && alignForView(nav.day, prev) === vis ? nav.day : null;
      let focus = vis;
      if (view === "day" || view === "days") {
        // Land on today when it is on screen, otherwise on the first visible day.
        const [from, to] =
          prev.view === "month" ? monthDaysShown(prev, vis) : [vis, vis + prevN - 1];
        focus = today >= from && today <= to ? today : from;
      } else if (view === "week" && prev.view === "month") {
        // Back from the month: today's week when today is in the month shown, otherwise the week of
        // the month's middle row (the month publishes that row's middle day as `vis`).
        const [from, to] = monthDaysShown(prev, vis);
        focus = today >= from && today <= to ? today : vis;
      } else if (view === "month" || view === "week") {
        focus = prev.view === "month" ? vis : (named ?? vis + Math.floor(prevN / 2));
      }
      const animate = prev.view !== "month" && view !== "month";
      set({
        view,
        nDays: wholeDays(nDays ?? prev.nDays),
        popoverId: null,
        nav: { seq: nav.seq + 1, day: focus, animate, asked: focus === named },
      });
      persistUi();
    },

    goTo: (day, animate = true) => {
      set((s) => ({ nav: { seq: s.nav.seq + 1, day, animate, asked: true } }));
    },

    showEvent: (id, day) => {
      set((s) => ({ nav: { seq: s.nav.seq + 1, day, animate: true, event: id, asked: true } }));
      get().select(id, true);
    },

    goToday: () => get().goTo(get().today()),

    step: (dir) => {
      const { view, settings } = get();
      const n = visibleDays(get());
      // From where the view is going, not from where its animation is: every press counts.
      const cur = useVisible.getState().heading;
      if (view === "month") turnTo(addMonths(startOfMonth(cur), dir));
      else if (view === "week" && n < 7) {
        // A week that does not fit goes by in parts, and no day of it is skipped.
        const first = startOfWeek(cur, settings.firstDay);
        const last = first + 7 - n;
        if (dir > 0) turnTo(cur < last ? Math.min(cur + n, last) : first + 7);
        else turnTo(cur > first ? Math.max(cur - n, first) : first - n);
      } else turnTo(cur + dir * n);
    },

    setRoom: (room) => {
      const s = get();
      if (room === s.room) return;
      const before = visibleDays(s);
      set({ room });
      const n = visibleDays(get());
      if (s.view === "month" || n === before) return;
      let day = useVisible.getState().heading;
      // Fewer days: the open event's is one of them.
      const ev = s.selectedId ? s.getEvent(s.selectedId) : null;
      const at = ev ? whenStartDay(ev.when) : undefined;
      if (at !== undefined && at >= day + n && at < day + before)
        day = s.view === "week" ? at : at - n + 1;
      turnTo(day, false);
    },

    setMonthRows: (rows) => {
      const s = get();
      if (rows === s.monthRows) return;
      const { heading } = useVisible.getState();
      // Where it was told to go, unless it was scrolled away since.
      const there = monthMiddle(alignForView(s.nav.day, s), s.monthRows) === heading;
      const [from, to] = daysShown(s, heading);
      set({ monthRows: rows });
      if (s.view !== "month") return;
      // Fewer weeks: the open event's is one of them.
      const ev = s.selectedId ? s.getEvent(s.selectedId) : null;
      const at = ev ? whenStartDay(ev.when) : undefined;
      const open = rows < s.monthRows && at !== undefined && at >= from && at <= to;
      turnTo(open ? at : there ? s.nav.day : heading, false);
    },

    setWidth: (width) => {
      const compact = width < COMPACT_WIDTH;
      const narrow = width <= NARROW_WIDTH;
      const s = get();
      if (compact === s.compact && narrow === s.narrow) return;
      // It folds whenever the app turns narrow (a drawer on a phone); wide again, the sidebar is as it was.
      const folds = compact !== s.compact ? compact : narrow;
      const sidebarOpen = folds ? false : narrow ? s.sidebarOpen : wideSidebar;
      set({ compact, narrow, sidebarOpen });
      // The phone's week is a list: it has room for its seven days, and goes where it is told and not where the grid
      // was scrolled to.
      if (compact && !s.compact && (s.view === "week" || s.view === "month"))
        set({ room: Number.POSITIVE_INFINITY });
      // With nobody in there is no grid that says which days are seen.
      if (compact && !s.compact && s.view === "week" && s.source !== "none")
        turnTo(useVisible.getState().heading, false);
    },

    toggleSidebar: () => {
      set((s) => ({ sidebarOpen: !s.sidebarOpen }));
      if (!get().narrow) wideSidebar = get().sidebarOpen;
      persistUi();
    },

    toggleCalendar: (id) => {
      if (isExternalCalendar(id)) mapExternalVisible((c) => (c.id === id ? !c.visible : c.visible));
      else mapViews((v) => (v.id === id ? { ...v, visible: !v.visible } : v));
      persistUi();
    },

    updateCalendar: async (id, patch, over) => {
      const { name, schema, ...viewPatch } = patch;
      const s = get();
      const view = s.views.find((v) => v.id === id);
      if (!view) return;
      if (s.source === "server") {
        // What changed is told from what the screen shows: the edits on their way are sent already.
        const { collections, views } = withEdits(s, s.edits);
        const cal = calendarDefs(collections, views).find((c) => c.id === id);
        const { color } = patch;
        if (color !== undefined && color !== cal?.color) await saveDefinition(id, { color });
        const edit: DefinitionEdit = {
          ...(name !== undefined && name !== cal?.name ? { name } : {}),
          ...(schema && cal ? schemaEdit(cal.schema, schema) : {}),
        };
        // Changed elsewhere while it was typed, the name shown is not the one it was typed over: it is said the same.
        const was = edit.name === undefined ? undefined : over ? "" : cal?.name;
        if (Object.keys(edit).length) await saveDefinition(id, edit, was);
        return;
      }
      let collections = s.collections;
      if (name !== undefined || schema) {
        collections = collections.map((c) => {
          if (c.id !== view.collectionId) return c;
          const renamed = name !== undefined ? { ...c, name } : c;
          return schema ? withSchema(renamed, view, schema) : renamed;
        });
      }
      setDefinitions({
        collections,
        views: s.views.map((v) => (v.id === id ? { ...v, ...viewPatch } : v)),
      });
    },

    setSchema: (id, schema) => get().updateCalendar(id, { schema }),

    setMapping: async (id, mapping) => {
      const s = get();
      if (s.source === "server") {
        return saveDefinition(id, { external: mapping.external ?? null });
      }
      const views = s.views.map((v) => (v.id === id ? { ...v, mapping } : v));
      const errors = validateModel(s.collections, views).filter((i) => i.severity === "error");
      if (errors.length > 0) return console.warn("mapping rejected", errors);
      setDefinitions({ views });
    },

    supportsTasks: (calendarId) => supportsTasks(get().projector.model, calendarId),
    supportsEvents: (calendarId) => supportsEvents(get().projector.model, calendarId),

    supportsLocation: (calendarId) => supportsLocation(get().projector.model, calendarId),
    supportsDescription: (calendarId) => supportsDescription(get().projector.model, calendarId),

    supportsRecurrence: (calendarId) => {
      const m = get().views.find((v) => v.id === calendarId)?.mapping;
      return !!m && !!(m.recurrence || m.series);
    },

    supportsSeries: (calendarId) => !!get().views.find((v) => v.id === calendarId)?.mapping.series,

    setSeriesRule: (id, rule) => {
      const s = get();
      const now = nowMs();
      const was = s.data.events.find((e) => e.id === id);
      const kept = rule && was ? ruleFrom(was, rule, was.zone ?? s.settings.tz) : rule;
      const changed = commit(
        setSeriesRuleOn(s.data.events, id, kept, newSeriesId(now), {
          newId: () => newEventId(now),
          now,
          today: s.today(),
        }),
      );
      sayEnded(s.data.events, changed);
    },

    extendSeries: () => {
      const s = get();
      const now = nowMs();
      const more = extendSeries(s.data.events, {
        newId: () => newEventId(now),
        now,
        today: s.today(),
      });
      if (more.length === 0) return 0;
      // Upkeep, not an edit of the user: no undo step.
      setRows(
        reconcileRows(s.projector.model, s.rows, own(s.data.events), [
          ...own(s.data.events),
          ...more,
        ]),
        {},
      );
      return more.length;
    },

    noteOfEvent: (id) => {
      const s = get();
      // With a server each row is a record of Boni (its id): the device opens it there when its host can.
      if (s.source !== "server" || !notesBridge()?.openNote) return null;
      const record = aliases.get(id) ?? id;
      return !isProposalId(record) && s.rows.some((r) => r.id === id) ? record : null;
    },

    openNote: async (id, opts) => {
      const record = get().noteOfEvent(id);
      const server = opts?.peek ? get().settings.server?.url : undefined;
      const r = record ? await notesBridge()?.openNote?.(record, { ...opts, server }) : null;
      if (r && !r.ok) get().showToast("vault.openFailed");
    },

    canOpenInbox: () => !!notesBridge()?.openProposal || !!get().settings.server,

    openInbox: (id) => {
      const s = get();
      const pid = proposalOf(id);
      // Where the device cannot open Boni itself, Boni's page on the same server does (its address says what to show).
      if (s.openProposal(id) || !pid || !s.settings.server) return;
      openUrl(
        `${s.settings.server.url.replace(/\/+$/, "")}/boni/?open=proposal:${encodeURIComponent(pid)}`,
      );
    },

    openProposal: (id) => {
      const pid = proposalOf(id);
      const open = notesBridge()?.openProposal;
      if (!pid || !open) return false;
      clearTimeout(detailTimer);
      get().select(id, false);
      void open(pid, get().settings.server?.url).then((r) => {
        if (!r.ok) get().showToast("vault.openFailed");
      });
      return true;
    },

    peekEvent: (id) => {
      const s = get();
      if (s.openProposal(id)) return true;
      const bridge = notesBridge();
      if (bridge?.noteApp !== "boni" || bridge.peek === false || !s.noteOfEvent(id)) return false;
      clearTimeout(detailTimer);
      // The first click of the two opened its detail: the peek shows the note instead.
      s.select(id, false);
      void s.openNote(id, { peek: true });
      return true;
    },

    select: (id, popover = true) =>
      set({
        selectedId: id,
        selectedIds: id ? [id] : [],
        anchorId: id,
        picking: false,
        // Moving or resizing a new event keeps its detail open (closing it would drop the draft).
        popoverId: popover || (id !== null && id === get().newEventId) ? id : null,
      }),

    clearSelection: () =>
      set({ selectedId: null, selectedIds: [], anchorId: null, popoverId: null, newEventId: null }),

    pick: (id) => set({ picking: true, selectedIds: [id], selectedId: null, popoverId: null }),

    clickSelect: (id, mods) => {
      const s = get();
      // Several at once are to be changed together: what can not be changed here is not one of them.
      if ((s.picking || mods.ctrl || mods.shift) && s.isLocked(id))
        return s.showToast("sel.locked");
      if (s.picking) {
        const had = s.selectedIds.includes(id);
        set({ selectedIds: had ? s.selectedIds.filter((x) => x !== id) : [...s.selectedIds, id] });
        return;
      }
      // A proposal of Boni's inbox opens in Boni's peek with one click (plan b2): there it is decided. Where the
      // host cannot, its detail shows it, read only.
      if (!mods.ctrl && !mods.shift && s.openProposal(id)) return;
      const several = mods.ctrl || mods.shift;
      const r = clickSelection({
        current: several ? s.selectedIds.filter((x) => !s.isLocked(x)) : s.selectedIds,
        anchor: s.anchorId,
        clicked: id,
        ordered: orderedVisibleIds(
          s.expanded().filter((e) => !isProposalId(e.id)),
          selectable(),
          s.settings.tz,
        ),
        ctrl: mods.ctrl,
        shift: mods.shift,
      });
      // Where a double click opens the note's peek, the detail waits for a moment: a second click opens the peek
      // without the detail showing and going (decided 2026-10-22).
      clearTimeout(detailTimer);
      const bridge = notesBridge();
      const wait =
        r.popover && bridge?.noteApp === "boni" && bridge.peek !== false && !!s.noteOfEvent(id);
      set({
        selectedIds: r.ids,
        selectedId: r.ids.length === 1 ? (r.ids[0] ?? null) : null,
        anchorId: r.anchor,
        popoverId: r.popover && !wait ? id : null,
      });
      if (wait)
        detailTimer = setTimeout(() => {
          if (get().selectedId === id && get().popoverId === null) set({ popoverId: id });
        }, DOUBLE_CLICK_MS);
    },

    selectedIn: ([from, to], hidden = false) => {
      if (get().selectedIds.length === 0) return [];
      // The repeated events of those days too, before the grid gets there.
      get().setWindow(from, to);
      const s = get();
      const visible = new Set(s.data.calendars.filter((c) => hidden || c.visible).map((c) => c.id));
      const shown = eventsInDays(s.expanded(), visible, from, to, s.settings.tz);
      return s.selectedIds.filter((id) => shown.some((e) => e.id === id));
    },

    selectAllVisible: () => {
      const s = get();
      const vis = useVisible.getState().start;
      const n = visibleDays(s);
      const [from, to] = s.view === "month" ? monthDaysShown(s, vis) : [vis, vis + n - 1];
      const ids = eventsInDays(s.expanded(), selectable(), from, to, s.settings.tz)
        .map((e) => e.id)
        .filter((id) => !isProposalId(id));
      set({
        selectedIds: ids,
        selectedId: ids.length === 1 ? (ids[0] ?? null) : null,
        anchorId: ids[0] ?? null,
        popoverId: null,
      });
    },

    // The event stays open whichever way it shows.
    setDetailMode: (m) =>
      set((s) => ({ detailMode: m, popoverId: m === "popover" ? s.selectedId : s.popoverId })),

    defaultCalendar: () => get().data.calendars.find((c) => c.visible && !c.readOnly)?.id ?? "main",

    addEvent: (e) => {
      const s = get();
      const calendarId = e.calendarId ?? s.defaultCalendar();
      const now = nowMs();
      const id = `ev-${now.toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
      const made: CalEvent = {
        calendarId,
        title: "",
        location: "",
        description: "",
        props: {},
        isTask: false,
        done: false,
        ...e,
        id,
        created: now,
        updated: now,
      };
      const ev = keptIn(made, made.zone ?? homeZone(s.projector.model, calendarId));
      draftProps.clear();
      const rule = ev.recurrence;
      if (rule && s.supportsSeries(calendarId))
        // Kept as one note per repetition: all of them in the one step.
        commit(
          setSeriesRuleOn(
            [...s.data.events, { ...ev, recurrence: undefined }],
            id,
            rule,
            newSeriesId(now),
            { newId: () => newEventId(now), now, today: s.today() },
          ),
        );
      else commit([...s.data.events, ev]);
      // A series shows by its days: the new one is its first.
      const shown =
        rule && !s.supportsSeries(calendarId) ? occurrenceId(id, whenStartDay(ev.when)) : id;
      set({
        selectedId: shown,
        selectedIds: [shown],
        anchorId: shown,
        popoverId: shown,
        newEventId: shown,
      });
      return shown;
    },

    discardDraft: (id) => {
      const s = get();
      const ev = s.data.events.find((e) => e.id === id);
      if (!ev || ev.title) return;
      if (draftFilled(ev)) {
        // An event of its own, only without a title.
        if (s.newEventId === id) set({ newEventId: null });
        return;
      }
      // Its steps go too, whatever id each knew it by.
      const has = (x: string) => s.rows.some((r) => r.id === x);
      const past = s.past.map((step) => {
        const kept = step.filter(
          (r) => idNow((r.before ?? r.after)?.id ?? "", has, aliasOf) !== id,
        );
        // The same step when none of it goes: a toast on screen may offer to take it back.
        return kept.length === step.length ? step : kept;
      });
      setRows(
        s.rows.filter((r) => r.id !== id),
        { past: past.filter((step) => step.length > 0), future: [] },
      );
      if (s.newEventId === id) set({ newEventId: null });
    },

    // The window only moves when a view gets near its edge, and then by a wide margin, so scrolling
    // does not re-expand the series (and re-render every row) on each step.
    setWindow: (from, to) => {
      const w = get().win;
      if (from >= w.from && to <= w.to) return;
      set({ win: { from: from - 56, to: to + 56 } });
    },

    expanded: () => expandedCache(get().data.events, get().win, get().settings.tz),

    getEvent: (id) => {
      const s = get();
      const ev = resolveOccurrence(s.data.events, id);
      return ev && seenIn(ev, s.settings.tz);
    },

    dayInSeries: (id) => {
      const ev = resolveOccurrence(get().data.events, id);
      return ev ? (ev.occurrenceDay ?? whenStartDay(ev.when)) : get().today();
    },

    isLocked: (id) => {
      // A pending proposal is accepted or rejected in Boni, never edited here.
      if (isProposalId(id)) return true;
      const ev = get().getEvent(id);
      return !!ev && get().data.calendars.find((c) => c.id === ev.calendarId)?.readOnly === true;
    },

    isTimeLocked: (id) => get().isLocked(id) || !!get().getEvent(id)?.linked,

    linkEvents: async (id, externalId) => {
      const ev = get().getEvent(id);
      if (!ev || get().isLocked(id) || !(await ensureLinkColumn(ev.calendarId))) return;
      get().updateEvents([id], { external: externalId }, "this");
    },

    createLinked: async (externalId, calendarId) => {
      const ext = get().getEvent(externalId);
      if (!ext || !(await ensureLinkColumn(calendarId))) return null;
      // The record is a note of an outside event, whose texts nobody here typed nor can shorten in its calendar: a
      // title or a place over what a text property takes is cut to it, so the server takes the record (task 209).
      const cut = (s: string) => s.slice(0, MAX_TEXT);
      return get().addEvent({
        calendarId,
        title: cut(ext.title),
        when: ext.when,
        location: cut(ext.location),
        description: ext.description,
        external: ext.id,
      });
    },

    setEventZone: async (id, zone) => {
      const told = (id: string) => {
        const ev = resolveOccurrence(get().data.events, id);
        return ev && toldIn(ev, get().settings.tz);
      };
      const was = told(id);
      if (!was || get().isTimeLocked(id)) return;
      const choice = {};
      zoneChosen.set(id, choice);
      const kept = zone === null || (await ensureZoneColumn(was.calendarId));
      if (zoneChosen.get(id) !== choice) return;
      zoneChosen.delete(id);
      if (!kept) return;
      // Its id may be another by now, and what it says too.
      const now = idHere(id);
      const ev = told(now);
      if (ev) get().editEvents([now], zoneChange(ev, zone, get().settings.tz));
    },

    unlinkEvent: (id) => get().updateEvents([id], { external: null }, "this"),

    updateEvent: (id, patch, scope = "all") => get().updateEvents([id], patch, scope),

    updateEvents: (all, patch, scope = "all") => {
      // Read-only calendars (subscriptions) are never edited, whatever the selection holds; nor is the time of a
      // record linked to an external event (its calendar rules it).
      const ids = all.filter(
        (id) =>
          !get().isLocked(id) && !(("when" in patch || "zone" in patch) && get().isTimeLocked(id)),
      );
      if (ids.length === 0) return;
      const now = nowMs();
      const isNew = ids.find((id) => id === get().newEventId);
      if (isNew && patch.props) {
        const was = get().getEvent(isNew)?.props ?? {};
        for (const [k, v] of Object.entries(patch.props)) if (v !== was[k]) draftProps.add(k);
      }
      commit(
        applyEdits(
          get().data.events,
          ids.map((id) => ({ id, change: { patch } })),
          scope,
          now,
          get().today(),
          { tz: get().settings.tz, model: get().projector.model },
        ),
      );
    },

    remindersForAll: () => remindersForAll({ ...get().settings }),

    remindersOf: (calendarId) => {
      const all = get().remindersForAll();
      if (isExternalCalendar(calendarId)) {
        const c = get().settings.externals.find((x) => x.id === calendarId);
        return remindersInForce(c?.reminders && parseReminderDefaults(c.reminders), all);
      }
      const own = get().views.find((v) => v.id === calendarId || rootOf(v) === calendarId);
      return remindersInForce(own?.reminders, all);
    },

    notOffered: ui.notOffered ?? [],
    stopOffering: (type) => {
      if (get().notOffered.includes(type)) return;
      set({ notOffered: [...get().notOffered, type] });
      persistUi();
    },

    calendarCandidates: async (quiet = false) => {
      if (get().source !== "server" || !server.remote) return { candidates: [] };
      try {
        return await server.remote.candidates();
      } catch (e) {
        if (!quiet) writeFailed(e);
        return null;
      }
    },

    addCalendar: async (type, day) => {
      if (get().source !== "server" || !server.remote) return;
      try {
        await server.remote.addCalendar(type, day);
        // The account's first: read now, not when the stream says so.
        if (get().remote.status === "undated") void server.refresh?.();
      } catch (e) {
        writeFailed(e);
      }
    },

    removeCalendar: async (calendarId) => {
      if (get().source !== "server" || !server.remote) return;
      try {
        // It is kept to be brought back as it is: with the colour chosen just before.
        await lastEdit.catch(() => {});
        const { type } = await server.remote.removeCalendar(calendarId);
        if (type) get().stopOffering(type);
        get().showToast("sidebar.calendarRemoved");
        const { toast } = get();
        // An older server does not say what brings it back.
        if (toast && type) {
          const back = () => void get().addCalendar(type);
          set({ toast: { ...toast, back, after: get().past.at(-1) } });
        }
      } catch (e) {
        writeFailed(e);
      }
    },

    setSplit: async (calendarId, field) => {
      if (get().source !== "server" || !server.remote) return;
      try {
        await nextLoad((await server.remote.setSplit(calendarId, field)).version);
      } catch (e) {
        writeFailed(e);
      }
    },

    setDone: async (calendarId, edit) => {
      if (get().source !== "server" || !server.remote) return;
      try {
        await nextLoad((await server.remote.setDone(calendarId, edit)).version);
      } catch (e) {
        writeFailed(e);
      }
    },

    setCalendarColor: (calendarId, color) => get().updateCalendar(calendarId, { color }),

    setCalendarReminders: async (calendarId, d) => {
      if (isExternalCalendar(calendarId)) {
        const own = ownReminders(d);
        const reminders = Object.keys(own).length ? own : undefined;
        get().updateExternal(calendarId, { reminders });
        return;
      }
      const s = get();
      const view = s.views.find((v) => v.id === calendarId || rootOf(v) === calendarId);
      if (!view || view.readOnly) return;
      // The calendars a split made share their definition's.
      setDefinitions({
        views: s.views.map((v) => (rootOf(v) === rootOf(view) ? { ...v, reminders: d } : v)),
      });
      const own = ownReminders(d);
      // A server from before those for all keeps nothing only when told null: «{}» would be a «none» of its own.
      const old = s.settings.timedReminders === null && !Object.keys(own).length;
      await persistReminders(view.collectionId, {
        reminders: old ? null : { ...own, follows: d.follows ?? [] },
      });
    },

    setEventReminders: async (id, list) => {
      const s = get();
      const ev = s.data.events.find((e) => e.id === (id.includes("~") ? id.split("~")[0] : id));
      const view = ev && s.views.find((v) => v.id === ev.calendarId);
      if (!ev || !view || view.readOnly) return;
      if (!view.mapping.reminders) {
        // The first event with reminders of its own: its calendar gets the column for them.
        const col = EVENT_REMINDERS_COLUMN;
        setDefinitions({
          collections: s.collections.map((c) =>
            c.id === view.collectionId && !c.columns.some((x) => x.id === col.id)
              ? {
                  ...c,
                  columns: [...c.columns, { id: col.id, name: col.name, type: "text" as const }],
                }
              : c,
          ),
          views: s.views.map((v) =>
            v.id === view.id ? { ...v, mapping: { ...v.mapping, reminders: col.id } } : v,
          ),
        });
        await persistReminders(view.collectionId, { eventColumn: true });
      }
      get().editEvents([id], { reminders: list });
    },

    hoursOf: (ev) => {
      const had = hoursOf(ev);
      return had && { ...had, tz: ev.zone ?? get().settings.tz };
    },

    keepLost: () => {
      const s = get();
      if (!s.lost) return;
      const { row, ev } = s.lost;
      set({ lost: null });
      if (!s.views.some((v) => v.id === ev.calendarId)) return s.showToast("vault.saveFailed");
      const now = nowMs();
      // An occurrence comes back as an event of its own, as a copy of one does.
      const { seriesId, occurrenceDay: _, exdates, recurrence, ...rest } = ev;
      const single = seriesId === undefined;
      const id = single && !s.rows.some((r) => r.id === row.id) ? row.id : newEventId(now);
      // Refused by the server, it is offered again.
      server.known.add(id);
      const back: CalEvent = {
        ...rest,
        ...(single ? { recurrence, exdates } : {}),
        id,
        updated: now,
      };
      setRows([...s.rows, eventToRow(s.projector.model, { ...row, id }, back)]);
      get().goTo(whenStartDay(seenIn(back, get().settings.tz).when));
      get().select(id, true);
    },

    forgetLost: () => set({ lost: null }),

    editEvents: (ids, patch, over) => {
      if (losing && ids.includes(losing.id)) {
        Object.assign(losing.typed, patch);
        return;
      }
      // To a calendar with nowhere to say an event's zone: that first, or the hours of the place would be lost.
      const to = get().views.find((v) => v.id === patch.calendarId);
      if (to && !to.mapping.when.timezone && ids.some(saysZone)) {
        void ensureZoneColumn(to.id).then((ok) => {
          if (ok) get().editEvents(ids.map(idHere), patch, over);
        });
        return;
      }
      const { tz } = get().settings;
      const [one] = ids.map((id) => resolveOccurrence(get().data.events, id));
      const first = one ? toldIn(one, tz) : null;
      // A series kept as notes: the rule is handled by creating or replacing the later notes.
      if (
        "recurrence" in patch &&
        first &&
        ids.length === 1 &&
        get().supportsSeries(first.calendarId)
      ) {
        return get().setSeriesRule(first.id, patch.recurrence ?? null);
      }
      // Changing the repetition rule itself always applies to the whole series.
      if ("recurrence" in patch) {
        const { events } = get().data;
        const { past } = get();
        const { recurrence: r } = patch;
        const master = first && events.find((e) => e.id === first.seriesId);
        const [day, start] = [first, master].map((e) => e && civilFromDays(whenStartDay(e.when)).d);
        // On several days of the month until now, and each month on this one's: the series is counted from its first,
        // which may be on another.
        const had = master?.recurrence;
        const own =
          r?.freq === "monthly" && !byMonth(r) && had && byMonth(had) && day && day !== start;
        const said = own ? { ...patch, recurrence: { ...r, on: [{ n: day, wd: null }] } } : patch;
        get().updateEvents(ids, said, "all");
        return sayEnded(events, get().past !== past);
      }
      const half = { ids, patch: first ? typedIn(first, patch) : patch };
      get().askScope(
        ids,
        "edit",
        (scope) => {
          const { past } = get();
          // Its other properties are the ones it has now: they may have changed elsewhere while it was asked.
          const props = { ...get().getEvent(ids[0] ?? "")?.props, ...half.patch.props };
          get().updateEvents(ids, patch.props ? { ...patch, props } : patch, scope);
          if (over && get().past !== past) get().showToast("event.changedElsewhere", true);
        },
        undefined,
        half,
      );
    },

    keepHalf: () => {
      const half = get().scopePrompt?.half;
      // Also when the session ended with the question open: it is asked when the account is back.
      // Never for an account another tab took off the device.
      const cfg = load<Settings>(SETTINGS_KEY).server;
      if (!half || !cfg || serverKey(cfg) !== server.shown) return;
      // By the ids the server gave: this window's go with it.
      const ids = half.ids.map(idHere);
      const kept: KeptHalf = { account: server.shown, ids, patch: half.patch };
      getHost().storage.set(HALF_KEY, JSON.stringify(kept));
    },

    forgetHalf: () => getHost().storage.set(HALF_KEY, ""),

    deleteEvent: (id) => get().removeEvents([id]),

    deleteEvents: (all, scope = "all") => {
      const ids = all.filter((id) => !get().isLocked(id));
      if (ids.length === 0) return;
      const now = nowMs();
      const events = get().data.events;
      const changed = commit(
        applyEdits(
          events,
          ids.map((id) => ({ id, change: { remove: true } })),
          scope,
          now,
          get().today(),
          { tz: get().settings.tz, model: get().projector.model },
        ),
      );
      get().clearSelection();
      // What went, each day of a series an event; one with no end has no number.
      const n = eventsLost(own(events), own(get().data.events));
      if (n !== null && n > 1) get().showToast("events.deleted", changed, { n });
      else if (n !== null) get().showToast("event.deleted", changed);
      else if (ids.length > 1) get().showToast("series.deletedSeveral", changed);
      else get().showToast(scope === "all" ? "series.deleted" : "series.deletedFrom", changed);
    },

    removeEvents: (all) => {
      // Read-only calendars (subscriptions) keep their events: nothing to ask about them.
      const ids = all.filter((id) => !get().isLocked(id));
      if (ids.length === 0) return get().showToast("ctx.readOnly");
      get().askScope(ids, "delete", (scope) => get().deleteEvents(ids, scope));
    },

    setScopePrompt: (p) => set({ scopePrompt: p }),

    askScope: (ids, kind, run, onCancel, half) => {
      const events = get().data.events;
      const notes = ids.some((id) => inSeries(events, id));
      const recurring = ids.some((id) => {
        const p = parseOccurrenceId(id);
        return !!p && events.some((e) => e.id === p.seriesId && e.recurrence);
      });
      if (!recurring && !notes) return run("all");
      set({
        scopePrompt: {
          kind,
          notes,
          count: ids.length,
          ...(half ? { half } : {}),
          onChoose: (scope) => {
            set({ scopePrompt: null });
            run(scope);
          },
          onCancel: () => {
            set({ scopePrompt: null });
            onCancel?.();
          },
        },
      });
    },

    duplicateEvent: (id) => get().duplicateEvents([id])[0] ?? null,

    duplicateEvents: (ids) => {
      const s = get();
      const now = nowMs();
      const copies: CalEvent[] = [];
      for (const id of ids) {
        const e = resolveOccurrence(s.data.events, id);
        if (!e || isProposalId(e.id)) continue;
        // A copy of an occurrence is a plain, single event.
        const { seriesId: _a, occurrenceDay: _b, exdates: _c, series: _d, ...own } = e;
        // Nor is it the outside event its original is: it would stay at that one's time (task 254).
        const { linked: _l, linkLost: _k, ...rest } = own;
        copies.push({
          ...rest,
          external: null,
          recurrence: null,
          id: newEventId(now),
          // Within what a title takes, or the server would refuse the copy (task 209).
          title: e.title ? `${e.title.slice(0, MAX_TEXT - COPY.length)}${COPY}` : "",
          created: now,
          updated: now,
        });
      }
      if (copies.length === 0) return [];
      commit([...s.data.events, ...copies]);
      const newIds = copies.map((c) => c.id);
      // A copy of an event without a title is kept for what it holds, as that one was.
      draftProps.clear();
      for (const k of Object.keys(copies[0]?.props ?? {})) draftProps.add(k);
      set({
        selectedIds: newIds,
        selectedId: newIds.length === 1 ? (newIds[0] ?? null) : null,
        anchorId: newIds[0] ?? null,
        newEventId: newIds.length === 1 ? (newIds[0] ?? null) : null,
      });
      return newIds;
    },

    showOnlyCalendar: (id) => {
      mapViews((v) => ({ ...v, visible: v.id === id }));
      mapExternalVisible((c) => c.id === id);
      persistUi();
    },

    showAllCalendars: () => {
      mapViews((v) => ({ ...v, visible: true }));
      mapExternalVisible(() => true);
      persistUi();
    },

    setDrag: (d) => set({ drag: d }),

    commitDrag: (scope = "all") => {
      const { drag, data } = get();
      if (!drag) return;
      set({ drag: null });
      const whens: Record<string, When> = { ...drag.group, [drag.id]: drag.when };
      commit(
        applyEdits(
          data.events,
          Object.entries(whens).map(([id, when]) => ({ id, change: { patch: { when } } })),
          scope,
          nowMs(),
          get().today(),
          { tz: get().settings.tz, model: get().projector.model },
        ),
      );
    },

    /** Ends a drag: asks for the scope first when a recurring event moved, keeping the preview on screen. */
    finishDrag: () => {
      const { drag } = get();
      if (!drag) return;
      const moved = Object.entries({ ...drag.group, [drag.id]: drag.when });
      // Let go where it was: nothing to ask, save or undo.
      if (moved.every(([id, when]) => sameWhen(get().getEvent(id)?.when, when)))
        return set({ drag: null });
      const ids = moved.map(([id]) => id);
      get().askScope(
        ids,
        "edit",
        (scope) => get().commitDrag(scope),
        () => set({ drag: null }),
      );
    },

    undo: (step) => {
      const s = get();
      // The last thing done, while its toast says so, though it is no step.
      if (!step && s.toast?.back && s.toast.after === s.past.at(-1)) {
        s.toast.back();
        return s.clearToast();
      }
      if (step && !s.past.includes(step)) return;
      const r = lastBack(step ? [step] : s.past);
      if (!r) return;
      setRows(r.rows, {
        past: step ? s.past.filter((x) => x !== step) : r.left,
        future: [...s.future, r.done],
      });
      keepSelected();
    },

    redo: () => {
      const s = get();
      const r = lastBack(s.future);
      if (!r) return;
      setRows(r.rows, { past: [...s.past, r.done], future: r.left });
      keepSelected();
    },

    showToast: (text, undo, params) => {
      set({ toast: { id: ++toastSeq, text, undo: undo ? get().past.at(-1) : undefined, params } });
      get().holdToast(false);
    },

    holdToast: (held) => {
      clearTimeout(toastTimer);
      if (!held) toastTimer = setTimeout(() => set({ toast: null }), TOAST_MS);
    },

    clearToast: () => set({ toast: null }),

    resetData: () => {
      const s = get();
      const sample = askedSample(s.settings, new Set());
      const snap = sample ?? NOTHING;
      // First, so that no external calendar is joined to what nobody is signed in to see (`externalsShown`).
      set({ source: sample ? "sample" : "none" });
      const d = derive(snap, s.settings.tz);
      set({
        ...snap,
        ...d,
        data: merge(d.data),
        provider: memoryProvider(snap),
        past: [],
        future: [],
        lost: null,
        selectedId: null,
        selectedIds: [],
        anchorId: null,
        popoverId: null,
        newEventId: null,
        ctxMenu: null,
        scopePrompt: null,
        drag: null,
        settingsOpen: false,
        paletteOpen: false,
        helpOpen: false,
        schemaCalendarId: null,
        // The drawer it was asked from: the phone's Back would close it, unseen, instead of leaving the app.
        ...(s.compact ? { sidebarOpen: false } : {}),
        accountLeft: false,
      });
    },

    connectServer: async (url, user, password, typed) => {
      const device = typed?.trim() || (await suggestedDevice());
      const { token, user: name } = await login(url, user, password, device);
      getHost().storage.set(DEVICE_KEY, device);
      const next = { url: url.trim().replace(/\/+$/, ""), user: name };
      // Another account takes this one's place: its calendars that could not be sent yet (the device's own, joined to
      // it in a first sync that failed) go to it now, while its session is still here, because they leave the device.
      const { heldAccount } = get();
      const leaving = heldAccount !== "" && heldAccount !== serverKey(next);
      if (leaving && pending().externals) await pushAccount("externals");
      if (leaving && pending().prefs) await pushAccount("prefs");
      const left = pending();
      const unsent =
        (leaving && !!(left.externals || left.prefs)) ||
        // Changed before its session was closed from elsewhere, which left the device no account's.
        (!!left.prefs && !!left.prefsOf && left.prefsOf !== serverKey(next));
      // Nor do its undo steps reach the next account.
      const was = get().settings.server;
      if (was && serverKey(was) !== serverKey(next)) {
        set({ past: [], future: [] });
        void notesBridge()?.signedOut?.(was.url);
        accountGone();
        // What it did not send stays, in its queue (task 328).
        void forgetSnapshot(serverKey(was));
      }
      getHost().storage.set(SERVER_TOKEN_KEY, token);
      stopFollowing();
      backIn();
      get().setSettings({ server: next });
      // From the way in to the account's calendar, empty until it comes: nothing of before is under it or can be undone.
      if (get().source !== "server")
        set({
          ...NOTHING,
          ...derive(NOTHING, get().settings.tz),
          source: "server",
          provider: memoryProvider(NOTHING),
          past: [],
          future: [],
        });
      set({ remote: { status: "connecting" } });
      await get().loadServer();
      if (unsent) get().showToast("account.unsent");
    },

    disconnectServer: async () => {
      catchUpAccount();
      const cfg = get().settings.server;
      const token = getHost().storage.get(SERVER_TOKEN_KEY);
      // What is still queued is sent first if it can be (otherwise it waits for the next login).
      const send = async () => {
        await server.writer?.flush();
        const p = pending();
        if (p.externals) await pushAccount("externals");
        if (p.prefs) await pushAccount("prefs");
      };
      await atMost(LOGOUT_WAIT_MS, send());
      const unsent = pending();
      stopFollowing();
      getHost().storage.set(SERVER_TOKEN_KEY, "");
      if (cfg) accountGone();
      server.shown = "";
      get().forgetHalf();
      // The account's external calendars leave the device with it (task 209): the next account, or this device on
      // its own, starts without them. A change to them (or to the account's preferences) that could not be sent goes
      // too, said: logging out without a connection must still leave nothing of the account here. The device's own,
      // which no account ever had (its first sync did not come to answer, or could not send them), stay.
      const { heldAccount } = get();
      const lost = unsent.prefs || (unsent.externals && heldAccount !== "");
      if (heldAccount) forgetAccountExternals(unsent.own);
      else setPending({});
      if (cfg) void forgetSnapshot(serverKey(cfg));
      get().setSettings({ server: null });
      set({ remote: { status: "off" }, lastServer: cfg });
      // Only the way in is left.
      get().resetData();
      if (lost) get().showToast("account.unsent");
      if (cfg) void notesBridge()?.signedOut?.(cfg.url);
      // Its session on the server ends last: nothing here waits for it.
      if (cfg && token) await atMost(LOGOUT_WAIT_MS, new Remote(cfg.url, token).logout());
    },

    loadServer: async () => {
      const cfg = get().settings.server;
      const token = getHost().storage.get(SERVER_TOKEN_KEY);
      // Nobody logged out, and the session is gone all the same (a phone that cannot open what it sealed, D-147): as one
      // closed from elsewhere, what was not sent waits for its account.
      if (cfg && !token) return sessionOver(true);
      // Logged out by a version of the app that left the account's calendars on the device (task 209).
      if (!token && get().heldAccount) {
        const some = get().settings.externals.length > 0;
        forgetAccountExternals();
        if (some) get().showToast("account.forgotten");
      }
      if (!cfg || !token) return;
      const remote = new Remote(cfg.url, token);
      const key = serverKey(cfg);
      leaveOtherAccount(key);
      const waiting = await savedOutbox(key);
      const before = await leftOutboxes(key);
      // Logged out, or in as another account, while the queues were read.
      if (getHost().storage.get(SERVER_TOKEN_KEY) !== token) return;
      if (before.left.length) {
        waiting.push(...before.left);
        void saveOutbox(key, waiting).then(before.taken);
      }
      const label = `${cfg.user} · ${remote.url}`;
      // Changes go through the server (when it lets this account write: otherwise its calendars come
      // read-only); what was not sent yet is kept on the device and shown on top of the server's rows.
      const writer = new ServerWriter(
        {
          // Only its own account's connection: after a logout with a send still on its way, never the next one's.
          remote: () => (server.remote === remote ? remote : null),
          version: () => server.version,
          save: (o) => saveOutbox(key, o),
          taken: (o) => outboxTaken(key, o),
          sent: () => {
            count();
            // It answers again: the stream need not wait for its next try.
            const { status } = get().remote;
            if (status === "offline") server.stream?.again();
            if (status === "undated") void server.refresh?.();
            if (server.snap) show(server.snap);
          },
          held: (e, first) => {
            if (!following(remote)) return;
            if (e.kind === "unauthorized") return fail(e);
            count();
            if (e.undated) return fail(e);
            // The stream may look open over a connection that is gone: it finds out now, and Settings says so.
            if (first && e.kind === "network") server.stream?.again();
          },
          left: (left, sent) => {
            if (following(remote)) sayLeft(left, sent);
          },
          rejected: (why, e, refused) => {
            console.error("server write failed", e);
            // What never happened can not be undone: its undo would write over the other device's edit.
            const ids = new Set(refused.map((c) => (c.op === "remove" ? c.id : c.row.id)));
            const isRefused = (id: string) => ids.has(id) || ids.has(aliasOf(id) ?? id);
            const kept = (st: Step) => !st.some((r) => isRefused((r.before ?? r.after)?.id ?? ""));
            set((s) => ({ past: s.past.filter(kept), future: s.future.filter(kept) }));
            count();
            get().showToast(why === "conflict" ? "vault.conflict" : "vault.saveFailed");
            if (server.snap) show(server.snap);
            void remote.snapshot().then(reload).catch(fail);
          },
        },
        waiting,
      );
      const count = () => {
        if (server.writer === writer && get().unsent !== writer.waiting)
          set({ unsent: writer.waiting });
      };
      server.remote = remote;
      server.key = key;
      server.shown = key;
      server.writer = writer;
      const show = (snap: RemoteSnapshot) => {
        if (!following(remote)) return;
        server.version = snap.version;
        server.snap = snap;
        const rows = writer.over(snap.rows, snap.version);
        applyLoad(
          {
            snapshot: { ...snap, rows },
            notes: snap.rows.length,
            ignored: snap.ignored,
            problems: snap.problems,
          },
          label,
          () => writer,
        );
        for (const r of snap.rows) server.known.add(r.id);
        askHalf();
      };
      /** The question the window closed on (`keepHalf`), once its events are here; and whether all there are, are. */
      let half = keptHalf(key);
      let whole = false;
      const askHalf = () => {
        const s = get();
        if (!half || s.scopePrompt || s.popoverId) return;
        const { ids, patch } = half;
        const first = s.getEvent(ids[0] ?? "");
        const { title, location, description, props = {} } = patch;
        const typed = [title, location, description, ...Object.values(props).flat()];
        const text = String(typed.find((x) => x && x !== true) ?? "");
        if (!first || !ids.every((id) => s.getEvent(id))) {
          // One made just before closing has the id its device gave it until the server takes it.
          if (!whole || writer.outbox.length > 0) return;
          half = null;
          s.forgetHalf();
          return s.showToast(text ? "half.gone" : "half.goneOther", false, { text });
        }
        half = null;
        s.forgetHalf();
        s.goTo(whenStartDay(first.when), false);
        if (ids.length === 1) s.select(first.id, true);
        s.editEvents(ids, patch.props ? { ...patch, props: { ...first.props, ...props } } : patch);
        const { scopePrompt } = get();
        if (scopePrompt) set({ scopePrompt: { ...scopePrompt, left: text } });
      };
      /** The server's stream is open now. */
      let followed = false;
      const reload = (snap: RemoteSnapshot) => {
        if (!following(remote)) return;
        whole = true;
        show(snap);
        void saveSnapshot(key, snap);
        // Answered with the stream open: a refusal before it (its only calendar without a date) is over.
        const { status } = get().remote;
        if (followed && (status === "offline" || status === "undated"))
          set({ remote: { status: "live" } });
      };
      const fail = (e: unknown) => {
        if (!following(remote)) return;
        if (e instanceof RemoteError && e.kind === "unauthorized") {
          sessionOver(true);
        } else if (e instanceof RemoteError && e.undated) {
          // As when one of several loses its date: it goes, with its events, and comes back with it. The device's copy stays.
          if (server.snap?.collections.length !== 0)
            show({
              accounts: server.snap?.accounts ?? [],
              collections: [],
              views: [],
              rows: [],
              version: server.version,
              ignored: [],
              problems: [],
            });
          set({ remote: { status: "undated" } });
        } else {
          set({ remote: { status: "offline", message: serverProblem(e, cfg.url) } });
          // In again and its events not read yet: they are asked for until they come, or nothing reminds of them (D-97).
          clearTimeout(server.readTimer);
          if (get().accountLeft)
            server.readTimer = setTimeout(() => {
              if (following(remote) && get().accountLeft) void server.refresh?.();
            }, READ_AGAIN_MS);
        }
      };
      /** With a connection, what a window closed without one left waiting goes from here. */
      let taking = false;
      const takeLeft = async () => {
        if (!followed || taking) return;
        taking = true;
        const { left, taken } = await leftOutboxes(key);
        if (server.writer === writer && left.length) {
          const kept = writer.adopt(left);
          if (server.snap) show(server.snap);
          await kept;
          await taken();
        }
        taking = false;
      };
      server.refresh = () => remote.snapshot().then(reload).catch(fail);
      const notSynced = (e: unknown) =>
        e instanceof RemoteError && e.kind === "unauthorized"
          ? fail(e)
          : console.warn("account", e);
      // The last copy first: the calendar opens at once, also without a connection.
      if (get().source !== "server" || get().rows.length === 0) {
        const cached = await savedSnapshot(key);
        if (cached) show(cached);
      }
      let answered = true;
      try {
        reload(await remote.snapshot());
      } catch (e) {
        fail(e);
        // With no calendar in Boni the account has its external ones and its preferences all the same (task 338).
        answered = e instanceof RemoteError && e.undated;
      }
      // Then the account's calendars, downloaded by the server (the app's start could not yet).
      if (answered)
        void syncAccount(remote, key)
          .catch(notSynced)
          .then(() => {
            if (following(remote)) void get().loadExternal();
          });
      // Without a connection too: what waited from before is counted, and tried again until it goes.
      void writer.flush();
      if (!following(remote) || server.stream) return;
      /** New rows, or a new snapshot when the server says so (definitions changed, too far behind). */
      const apply = async (c: RemoteChanges) => {
        if (!following(remote) || c.version <= server.version) return;
        if (c.full || !server.snap) return reload(await remote.snapshot());
        const snap: RemoteSnapshot = {
          ...server.snap,
          version: c.version,
          rows: applyChanges(server.snap.rows, c),
        };
        show(snap);
        clearTimeout(server.saveTimer);
        server.saveTimer = setTimeout(() => {
          if (following(remote)) void saveSnapshot(key, snap);
        }, 2000);
      };
      // What the first reading did not bring is asked for as the stream opens.
      let behind = !answered;
      server.leftTimer = setInterval(() => void takeLeft(), LEFT_EVERY_MS);
      server.stream = remote.follow(
        (c) => {
          if (!following(remote)) return;
          // A version skipped (the connection dropped between two) is caught up from the log.
          if (c.version > server.version + 1 && !c.full) {
            void remote.changes(server.version).then(apply).catch(fail);
          } else void apply(c).catch(fail);
        },
        (live, error) => {
          if (!following(remote)) return;
          if (error?.kind === "unauthorized" || error?.undated) return fail(error);
          followed = live;
          if (live) {
            // Its calendar may be back: read whole, as what was here went. Live only then, as an account with none has
            // its stream too (task 338).
            const back = get().remote.status === "undated";
            if (!back) set({ remote: { status: "live" } });
            void writer.flush();
            void takeLeft();
            if (back) void server.refresh?.();
            else if (behind) void remote.changes(server.version).then(apply).catch(fail);
            if (behind) void syncAccount(remote, key).catch(notSynced);
            behind = false;
            return;
          }
          behind = true;
          if (error || get().remote.status !== "undated") {
            const message = error && serverProblem(error, cfg.url);
            set({ remote: { status: "offline", message } });
          }
        },
        // The account changed on another device: its calendars or preferences.
        () => void syncAccount(remote, key).catch(notSynced),
      );
    },

    networkChanged: (up) => {
      if (!server.stream) return;
      // The browser says it before any request fails: what is shown is the last copy from now on.
      if (!up) return set({ remote: { status: "offline" } });
      server.stream.again();
      server.writer?.again();
    },

    loadExternal: async (only, o = {}) => {
      // Nobody is signed in to see them.
      if (get().source === "none") return;
      const fresh = o.fresh ?? !!only;
      // Never the calendars of an account another tab took off the device.
      catchUpAccount();
      const list = get().settings.externals.filter((c) => !only || c.id === only);
      await Promise.all(
        list.map(async (c) => {
          const status = (st: ExternalStatus) =>
            setExternal({ status: { ...get().external.status, [c.id]: st } });
          const stillThere = () => {
            catchUpAccount();
            return get().settings.externals.some((x) => x.id === c.id && x.url === c.url);
          };
          const show = (text: string, at: number) => {
            const tz = feedZone(get());
            const r = readFeed(c, text, tz);
            readIn.set(c.id, tz);
            setExternal({ byCal: { ...get().external.byCal, [c.id]: r.events } });
            return {
              state: "ok" as const,
              at,
              events: r.events.length,
              unsupported: r.unsupported,
            };
          };
          // The last copy first (instant, and works offline), then the network.
          let shown: ExternalStatus | null = null;
          if (!get().external.byCal[c.id] || readIn.get(c.id) !== feedZone(get())) {
            const cached = await cachedFeed(c.id);
            // The calendar may have been removed meanwhile (taken away, or its account logged out).
            if (!stillThere()) return;
            if (cached) {
              try {
                shown = show(cached.text, cached.at);
              } catch {
                shown = null;
              }
            }
          }
          // With a server it downloads the calendar (the device only talks to it); without a connection
          // to it, the last copy stays.
          const viaServer = get().source === "server";
          if (viaServer && !(server.remote && following(server.remote))) return;
          status({ ...(shown ?? get().external.status[c.id] ?? {}), state: "loading" });
          try {
            let text: string;
            let at = nowMs();
            if (viaServer && server.remote) {
              await externalsSent;
              const r = await server.remote.feed(c.id, fresh);
              text = r.text;
              at = r.at;
            } else text = await downloadFeed(c.url);
            // The calendar may have been removed or changed meanwhile.
            if (!stillThere()) return;
            status(show(text, at));
            void saveFeed(c.id, text, at);
          } catch (e) {
            if (!stillThere()) return;
            const message = e instanceof Error ? e.message : String(e);
            const prev = shown ?? get().external.status[c.id];
            status({ ...prev, state: "error", message });
          }
        }),
      );
    },

    // Each of the three starts from the calendars of the account here now, never from a list another tab left behind.
    addExternal: (c) => {
      catchUpAccount();
      const id = newExternalId();
      get().setSettings({ externals: [...get().settings.externals, { ...c, id }] });
      setExternal({});
      void get().loadExternal(id);
      return id;
    },

    updateExternal: (id, patch) => {
      catchUpAccount();
      const s = get();
      const before = s.settings.externals.find((c) => c.id === id);
      if (!before) return;
      s.setSettings({
        externals: s.settings.externals.map((c) => (c.id === id ? { ...c, ...patch } : c)),
      });
      if (patch.url !== undefined && patch.url !== before.url) {
        const { [id]: _drop, ...byCal } = get().external.byCal;
        setExternal({ byCal });
        // Gone first: read before, the copy of the old address would show as the new one's (task 278).
        void forgetFeed(id).then(() => get().loadExternal(id));
      } else setExternal({});
    },

    removeExternal: (id) => {
      catchUpAccount();
      const s = get();
      const at = s.settings.externals.findIndex((c) => c.id === id);
      const was = s.settings.externals[at];
      if (!was) return;
      s.setSettings({ externals: s.settings.externals.filter((c) => c.id !== id) });
      const { [id]: events, ...byCal } = get().external.byCal;
      const { [id]: _b, ...status } = get().external.status;
      setExternal({ byCal, status });
      void forgetFeed(id);
      s.showToast("external.removed", false, { name: was.name });
      const { toast } = get();
      const account = s.heldAccount;
      const back = () => {
        catchUpAccount();
        const now = get().settings.externals;
        // Never into another account's calendars.
        if (get().heldAccount !== account || now.some((c) => c.id === id)) return;
        get().setSettings({ externals: [...now.slice(0, at), was, ...now.slice(at)] });
        setExternal(events ? { byCal: { ...get().external.byCal, [id]: events } } : {});
        void get().loadExternal(id);
      };
      if (toast) set({ toast: { ...toast, back, after: get().past.at(-1) } });
    },

    set: (patch) => set(patch),
  };
});

/**
 * A new event without a title goes away when its detail closes (Escape, a click elsewhere, the close button,
 * another selection) or when its title is left empty: it never was more than a highlighted range. One with something
 * else written in it stays (`discardDraft`).
 */
useApp.subscribe((s, prev) => {
  const id = prev.newEventId;
  if (!id) return;
  const open = (st: AppState) =>
    st.popoverId === id || (st.detailMode === "panel" && st.selectedId === id);
  if (s.newEventId === id && (open(s) || !open(prev))) return;
  const ev = s.data.events.find((e) => e.id === id);
  if (ev && !ev.title) s.discardDraft(id);
});

/** Selecting with the finger ends with the last event taken out, deleted or left behind. */
useApp.subscribe((s) => {
  if (s.picking && s.selectedIds.length === 0) s.set({ picking: false });
});

/** A toast goes with its «Deshacer»: once its step is taken back some other way, that button would do nothing. */
useApp.subscribe((s, prev) => {
  if (s.past !== prev.past && s.toast?.undo && !s.past.includes(s.toast.undo)) s.clearToast();
});

/** Outside calendars are read again when the zone of their hours is another (the account's arrived, or it was changed). */
useApp.subscribe((s, prev) => {
  if (s.views === prev.views && s.settings.tz === prev.settings.tz) return;
  if (Object.keys(s.external.byCal).some((id) => readIn.get(id) !== feedZone(s)))
    void s.loadExternal();
});

/** An event with hours kept (`hours`) that has others now: those are the ones to bring back. */
useApp.subscribe((s, prev) => {
  if (hours.size === 0 || s.data.events === prev.data.events) return;
  const firstOf = new Map<string, string>();
  for (const first of hours.keys()) {
    let id = first;
    for (let next = aliases.get(id); next !== undefined && next !== id; next = aliases.get(id))
      id = next;
    firstOf.set(id, first);
  }
  for (const e of s.data.events) {
    const first = firstOf.get(e.id);
    if (first !== undefined && e.when.kind === "timed") hours.set(first, e.when);
  }
});

/**
 * Coarse "what is on screen" published by the grid (rounded to whole days). `heading`: the `start` it is moving to, the
 * same as `start` at rest.
 */
export const useVisible = create<{ start: CivilDay; weekStart: CivilDay; heading: CivilDay }>(
  () => ({ start: 0, weekStart: 0, heading: 0 }),
);

/** The row the month is named by, from 0: the third, or the second of three or four. */
const middleRow = (rows: number) => (rows > 4 ? 2 : 1);

/** The `start` the month publishes when its first row is `top`: the middle day of its middle row. */
export function monthMiddle(top: CivilDay, rows: number): CivilDay {
  return top + 7 * middleRow(rows) + 3;
}

useApp.subscribe((s, prev) => {
  if (s.nav === prev.nav) return;
  const first = alignForView(s.nav.day, s);
  useVisible.setState({ heading: s.view === "month" ? monthMiddle(first, s.monthRows) : first });
});

/** What decides how many days are on screen. */
type Shown = Pick<AppState, "view" | "nDays" | "room" | "monthRows">;

/** The first and the last day shown when the view's `start` (or `heading`) is this one. */
export function daysShown(s: Shown, start: CivilDay): [CivilDay, CivilDay] {
  if (s.view !== "month") return [start, start + visibleDays(s) - 1];
  const top = start - monthMiddle(0, s.monthRows);
  return [top, top + 7 * s.monthRows - 1];
}

/** The days of the month named by `middle` (`monthMiddle`) that are on screen: all, unless fewer than six weeks fit. */
export function monthDaysShown(s: Shown, middle: CivilDay): [CivilDay, CivilDay] {
  const [first, last] = daysShown(s, middle);
  return [
    Math.max(first, startOfMonth(middle)),
    Math.min(last, startOfMonth(addMonths(middle, 1)) - 1),
  ];
}

/**
 * The weeks that fit in a month `height` px high. Six while each has two lines for its events; in less (a phone on its
 * side) as many as leave three, but no fewer than three weeks: the first week's middle day may be of the month before (task 291).
 */
export function monthRowsIn(height: number): number {
  return height >= MONTH_ROWS * 69 ? MONTH_ROWS : Math.max(3, Math.floor(height / 88));
}

/** A number of days the grid can show: whole, 2 to 14. */
export function wholeDays(n: number): number {
  return Math.min(14, Math.max(2, Math.round(n) || 3));
}

/** The first day shown when going to `day`. A week with room for fewer days starts on it, and does not leave the week. */
export function alignForView(day: CivilDay, s: Shown & Pick<AppState, "settings">): CivilDay {
  const { firstDay } = s.settings;
  if (s.view === "month") {
    const first = startOfWeek(startOfMonth(day), firstDay);
    if (s.monthRows >= MONTH_ROWS) return first;
    // The month does not fit whole: the day's week is in the middle, or the last where the middle is another month's.
    const top = Math.max(first, startOfWeek(day, firstDay) - 7 * middleRow(s.monthRows));
    const same = startOfMonth(monthMiddle(top, s.monthRows)) === startOfMonth(day);
    return same ? top : top - 7;
  }
  if (s.view !== "week") return day;
  const first = startOfWeek(day, firstDay);
  return Math.min(day, first + 7 - visibleDays(s));
}

/** On a phone the week is a list of its days (`WeekList`), not seven columns. */
export const weekIsList = (s: Pick<AppState, "view" | "compact">): boolean =>
  s.view === "week" && s.compact;

/** How many days the grid shows: the view's, or as many as fit. */
export function visibleDays({ view, nDays, room }: Shown): number {
  return Math.min(view === "day" ? 1 : view === "days" ? nDays : 7, room);
}
