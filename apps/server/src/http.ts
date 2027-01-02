import { randomUUID } from "node:crypto";
import { stat } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { join, normalize, resolve, sep } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { ToolRegistry } from "@boni/agent";
import {
  type CalEvent,
  dayToIso,
  formatReminderDefaults,
  isZone,
  occurrenceKey,
  ownReminders,
  parseReminderDefaults,
  type RowChange,
  remindersForAll,
  todayIn,
} from "@boni/calendar";
import { branch, rolesOf } from "@boni/entities";
import {
  assistantSession,
  closeDevice,
  keepsServer,
  sessionOf,
  signedInDevices,
  wrappedKeysIn,
} from "@boni/identity";
import { languageOf, setLanguage, type UserStore, wrappedKeyProvider } from "@boni/store";
import { automationRowTarget, dataRowTarget, readShow } from "@boni/views";
import {
  accountForDevices,
  keepReminderPrefs,
  readAccount,
  saveExternals,
  savePrefs,
  validExternals,
  validPrefs,
} from "./account.ts";
import { argNames, ROUTE_ACTIONS, ROUTE_RUNS, routeDecision, runAction } from "./actions.ts";
import { type AgentHost, serveAgent } from "./agent.ts";
import { AnyCharts } from "./anyCharts.ts";
import {
  auditAction,
  auditActions,
  auditRow,
  auditRowWas,
  auditSettings,
  auditStorage,
  auditSummary,
  recordCopy,
  recordFileRead,
  recordUserRead,
  setAuditSettings,
  systemColumns,
  undoHand,
} from "./audit.ts";
import {
  listUsers,
  login,
  logout,
  sessionApp,
  sessionUser,
  standing,
  tokenHash,
  type User,
  userOf,
} from "./auth.ts";
import { sandboxBox } from "./automations/box.ts";
import { onceOf } from "./automations/once.ts";
import { feedPage } from "./automations/pageFeed.ts";
import { shownOn } from "./automations/pages.ts";
import { isPrints } from "./automations/publish.ts";
import { SHARED_DEVICE_ROUTES } from "./automations/routes.ts";
import {
  byHand,
  forgetBegun,
  type ReadCalendar,
  startedByIt,
  toldSign,
} from "./automations/situation.ts";
import {
  deleteAutomationRow,
  deletedAutomationRows,
  SYS_AUTOMATIONS,
  withAutomationRows,
} from "./automationsCollection.ts";
import { BANK_ROUTES, bankRoutes } from "./bankRoutes.ts";
import type { Banks } from "./banks.ts";
import { BlocksError, blockRowsOf, computeBlocks, listedRows } from "./blocks.ts";
import { createByName, sharedKind } from "./byName.ts";
import { calendarName } from "./calendarEdit.ts";
import {
  type CalendarSource,
  calendarDefs,
  candidatesIn,
  StoreCalendar,
  storedCalendarDefs,
  windowsOf,
} from "./calendarStore.ts";
import { Calls } from "./calls.ts";
import { setTrialSound, setTrials } from "./callTrials.ts";
import type { MailService } from "./connectorActions.ts";
import type { CopiesOut } from "./copiesOut.ts";
import { COPY_CAN, copyAsked } from "./copy.ts";
import {
  addColumn,
  addFile,
  changeColumn,
  changedRows,
  collectionGone,
  columnsAsked,
  copyRow,
  createCollection,
  createRow,
  DataError,
  fileInline,
  getRow,
  inTrash,
  listRows,
  looksMark,
  madeOf,
  myDataRowOf,
  RowChanged,
  removeRow,
  restoreColumn,
  setProtection,
  setRowUi,
  setRule,
  trashedColumns,
  treeNotes,
  treeOf,
  viewsMoved,
} from "./data.ts";
import type { Db } from "./db.ts";
import { receiveDrop } from "./drops.ts";
import { ExternalItems, recordsOf } from "./externalItems.ts";
import { failuresShown } from "./failures.ts";
import type { Feeds } from "./feeds.ts";
import { busyNow, type FreeSource, freeOf, freePrefs, freeView, setFreePrefs } from "./free.ts";
import { othersWrote } from "./hands.ts";
import { happening } from "./happening.ts";
import { inboxContext } from "./inboxCard.ts";
import { intentionView, noteMissed, setIntention, tidyIntention } from "./intention.ts";
import { leftNoticeView, setLeftNotice } from "./leftNotice.ts";
import { changeLeft, modelOf, ownEvents } from "./leftUndone.ts";
import { clientAddress, LoginGuard } from "./limits.ts";
import type { Mails } from "./mail.ts";
import { MailError } from "./mailSettings.ts";
import { mcpAnswer } from "./mcp.ts";
import { measuresView } from "./measures.ts";
import { ServerMeasures } from "./measuring.ts";
import { changeMemory, forgetMemory, memoriesView } from "./memories.ts";
import { memory } from "./memory.ts";
import { categoryCalled } from "./money/collections.ts";
import { keepMoney, moneyIn, toColumns } from "./money/places.ts";
import { createMyData, deleteMyData, restoreMyData, updateMyData, withMyData } from "./myData.ts";
import { Analysis, AnalysisFailed, limitsFrom } from "./observations/analysis.ts";
import { Keeper } from "./observations/keeper.ts";
import { ObsError, Observations, spanOf } from "./observations/service.ts";
import { calendarDated } from "./observations/timeline.ts";
import {
  columnsMoved,
  dropRow,
  makeRow,
  offerRow,
  putInTrash,
  putRow,
  takeDropBack,
} from "./offlineWrites.ts";
import { CalcError, calculate } from "./ownCalcs.ts";
import {
  createView,
  getView,
  listViews,
  placeView,
  removeView,
  restoreView,
  updateView,
  ViewError,
  viewDetail,
  viewUses,
} from "./ownViews.ts";
import {
  copyPage,
  createPage,
  getPage,
  listPages,
  listTrash,
  PageError,
  restorePage,
  seedFromV1,
  seedTemplates,
  updatePage,
} from "./pages.ts";
import { ROUTES_USED, takeUses, usedHere, WIDGET_ROUTES } from "./partsUsed.ts";
import { noteBeside, noteRequest, SLOW_REQUEST_MS } from "./perf.ts";
import { addPlace, forgetPlace, placesView, renamePlace } from "./places.ts";
import { QuickForms } from "./quickForm.ts";
import { readFor, rowsRead } from "./reads.ts";
import { ReadThreads } from "./readThreads.ts";
import {
  foundRows,
  MAX_QUERY,
  namedNow,
  relatedReads,
  relatedTo,
  titledRows,
  titlesLearnt,
} from "./related.ts";
import { noticesOfAccount, type Push, withReminders } from "./reminders.ts";
import {
  BadBody,
  bodyOf,
  CORS,
  header,
  jsonOf,
  KEPT,
  MAX_BODY,
  SAFE,
  SessionEnded,
  send,
  sendFileChunks,
  sendWritten,
  stillIn,
  TooLarge,
  tokenOf,
  watchSession,
} from "./reply.ts";
import { allowed, knownRoute, type Listener, ROUTES, routeOf } from "./routes.ts";
import { addSample, samplesOf } from "./samples.ts";
import type { SecretKey } from "./secret.ts";
import { changeSeries, writtenIn } from "./seriesEdit.ts";
import { ownShares, sharedMark, sharing } from "./shared.ts";
import { answerHabit, habitCounts, tidyHabits } from "./situationHabits.ts";
import {
  addSituation,
  changeSituation,
  chatKnows,
  removeSituation,
  SITUATIONS,
  setChatKnows,
  situationsView,
} from "./situations.ts";
import { staticFiles } from "./staticFiles.ts";
import { openStream } from "./streams.ts";
import { systemCollections } from "./systemCollections.ts";
import { isSystemCollection, SYS_DATA } from "./systemIds.ts";
import { leftOf, todayOf } from "./today.ts";
import { emptyTrash, fileUses, missing, purged, purgeOne, trashOf } from "./trash.ts";
import { typesShown } from "./typeList.ts";
import { undoBy, undoByActors } from "./undoBy.ts";
import { ServerUpdate, UpdateError } from "./update.ts";
import { usageOf } from "./usage.ts";
import { isOfCollection } from "./v1/contract.ts";
import { serveV1 } from "./v1/http.ts";
import { V1Service } from "./v1/service.ts";
import { V1Store } from "./v1/store.ts";
import { StoreMoney } from "./v1/storeMoney.ts";
import { savedView, viewFirst } from "./viewFirst.ts";
import { type PushKeys, validKeys } from "./webpush.ts";

/** How long a part of a copy waits for whoever asked for it to read on. */
const COPY_IDLE_MS = 120_000;

/**
 * The server's HTTP API (JSON), all under /api, every call but login with `Authorization: Bearer
 * <token>`:
 *   POST /api/login     { user, password, device } -> { token, user }
 *   POST /api/logout
 *   GET  /api/me        -> { user }
 *   GET  /api/snapshot  -> the calendar now (definitions, rows, version, ignored notes)
 *   GET  /api/changes?since=N -> rows changed or removed after version N (or { full: true })
 *   GET  /api/stream    -> Server-Sent Events: one "changes" event per new version
 *   POST /api/apply     { base, changes } -> { version, aliases, left? } (`left`: values left out) | 409 { conflict }
 *                       | 400 { error: "invalid", message } (with BONI_WRITE); `rules`: the repetitions that app reads
 *   GET  /api/account   -> { prefs, externals, updated }: what the account shares among its devices
 *   PUT  /api/account/prefs     { prefs }      -> { updated }
 *   PUT  /api/account/externals { externals }  -> { updated } (stored encrypted)
 *   GET  /api/external?id=X[&fresh=1] -> { text, at }: that external calendar, downloaded by the server
 *   GET  /api/collections/candidates -> { candidates: [{ type, name, icon, count, tasks }], undated: [{ type, name, icon, tasks, days }] }
 *        (collections with a day and no calendar, and those with a field for one, `days`, and none chosen)
 *   POST /api/collections/add { type, day? } -> { id } (with BONI_WRITE): the collection as a calendar; `day`, the
 *        field it goes by when none is chosen yet
 *   POST /api/collections/remove { id } -> { type } (with BONI_WRITE): the calendar's definition gone, its records kept;
 *        added again (its collection's `type`), it is as it was
 *   POST /api/collections/split { id, field | null } -> { version } (with BONI_WRITE): one calendar per value of the
 *        field; the version is the first whose snapshot has the change, here and in the two below
 *   POST /api/collections/done { id, box?: field id | null | { new: name }, all?: true | false | null, look?: "strike" |
 *        "dim" | "plain" | null } -> { version } (with BONI_WRITE): what marks a calendar's entries done, whether every
 *        one has it and how a done one looks, kept in the collection its tasks are in (D-173)
 *   POST /api/collections/color { id, color } -> { version } (with BONI_WRITE): a calendar's colour, kept in its definition
 *   POST /api/collections/definition { id, name?, was?, set?: [{ id, name?, type?, options? }], remove?: [ids],
 *        external?: id | null } -> { version, over? } (`over`: the name replaced, when it is not `was`) | 400 { error }
 *        (with BONI_WRITE): its name, its properties and the one that links a record to an external event, saved whole
 *        in its definition or refused with the reason; a property with a field in the collection is only added or taken
 *        out, and no field and no record is touched
 *   POST /api/collections/link-column { collectionId } -> { column } (with BONI_WRITE): the column a record keeps
 *        its link to an external calendar's event in, made and mapped if missing (task 50)
 *   POST /api/collections/zone-column { collectionId } -> { column } (with BONI_WRITE): the column an event says its
 *        own time zone in, made and mapped if missing (D-141)
 *   PUT  /api/collections/reminders { collectionId, reminders?, eventColumn? } -> {} (with BONI_WRITE):
 *        a calendar's own reminders, kept in its definition; a list left out follows the ones for all calendars
 *   GET  /api/reminders?tz=&hours=&locale=&h24= -> { notices }: the account's reminders of the coming hours
 *   GET  /api/push -> { own }: how Boni's Android app listens to the notices server by itself, or null (tailnet)
 *   PUT  /api/push { endpoint } / DELETE /api/push: this device's UnifiedPush address (told when they change);
 *        { endpoint, for: "notices", keys: { p256dh, auth } }: Boni's app, told Boni's notices sealed for it (task 62)
 *   GET  /api/mail · PUT /api/mail { host, port, user, password?, folder, collections, on } · POST /api/mail/check ·
 *        POST /api/mail/reread { days } (the pending proposals of that mail withdrawn, the mail read again) ·
 *        GET · PUT /api/mail/guide { instructions?, rules?, keepExamples? } (the reading guide, docs/nucleo.md 7.4b) ·
 *        GET · PUT /api/mail/authserv { id: string | null } («Autenticación», AU-250: an owner's route) ·
 *        POST /api/mail/review (the reviewer now) · POST /api/mail/suggestion { id, accept } (the owner's answer) ·
 *        POST /api/mail/propose { id } (a mail's tasks proposed now, from the conversation: task 30) ·
 *        POST /api/mail/forget: the account's mailbox (mail.ts; a personal device; the password never comes back)
 *   GET  /api/backups -> the account's sealed copies · GET /api/backups/part?name=&from= -> bytes of one: for its desktop
 *        app, which keeps them on another computer (copiesOut.ts, D-115; a personal device, on the tailnet only)
 *   GET  /api/data/devices -> { devices }: who has a session on the account · DELETE /api/data/devices/:id -> { closed,
 *        devices }: that device's ended, never the one that asks (D-137; a personal device, on the tailnet only)
 *   GET · POST /api/data/situations · PUT · DELETE /api/data/situations/:id: his situations; PUT { now: { on, until } },
 *        by his hand · POST /api/data/situations/signs { sign, state, ago, still }: one of his devices tells of what it
 *        noticed, or repeats how it is (situations.ts, D-127)
 *   GET · PUT /api/data/intention -> { now, rules, missed, chat }: whether Boni may interrupt him, by his word for now
 *        (PUT { now: { mode, until } | null }) and in each situation (PUT { situation, rule }), and what did not sound
 *        (intention.ts, D-171; a personal device, to see it too); his answer to what Boni proposes of it (PUT { situation,
 *        habit, yes }) and whether the chat knows what he is doing (PUT { chat }; D-180)
 *   GET · POST /api/data/places · PUT · DELETE /api/data/places/:id: the places he gave a name to (places.ts, D-179; a
 *        personal device)
 *   /api/agent/banks/...: the banks he lets Boni read (bankRoutes.ts; a personal device; nothing secret comes back)
 * The stream also sends an "account" event ({ updated }) when the account's prefs or calendars change.
 * The first Boni's API v1 (/api/v1/..., /healthz) is v1/http.ts, on the tailnet only; the agent's
 * conversation API (/api/agent/...) is agent.ts, on the tailnet only too.
 * Anything else is the web app (static files of apps/calendar-web/dist), so a browser can open the calendar.
 */
export interface ServerOptions {
  db: Db;
  /** Whether devices may change the calendar and the v1 captures be written (BONI_WRITE). */
  write?: boolean;
  /** Encrypts the account's secrets (secret.ts). */
  key: SecretKey;
  /** Downloads external calendars for the accounts (feeds.ts). */
  feeds: Feeds;
  /** Tells devices by UnifiedPush when their reminders may have changed (reminders.ts); off without it. */
  push?: Push;
  /** Limits on logging in (limits.ts); the defaults when missing. */
  guard?: LoginGuard;
  /** The built web app to serve, if any. */
  webDir?: string | null;
  /** Boni's web app (apps/boni-web/dist), served at /boni/ on the tailnet entry only, like its APIs. */
  boniWebDir?: string | null;
  /** Which entry this server is (routes.ts); "tailnet" (everything) when missing. */
  listener?: Listener;
  /** The allow-list (tests only; ROUTES when missing). */
  routes?: Readonly<Record<string, "public" | "tailnet">>;
  /** The list of actions the routes reach through the policy (tests only; actions.ts `ACTIONS` when missing). */
  actions?: ToolRegistry;
  /** The server's time zone for the Boni API v1 (BONI_TZ): "today", a capture's time. */
  tz?: string;
  /** The clock (tests only). */
  now?: () => number;
  /** The agent's conversation API (agent.ts); off (503) when missing. */
  agent?: AgentHost;
  /** The accounts' mailboxes (mail.ts); 503 when missing. */
  mails?: Mails;
  /** The banks the accounts let Boni read (banks.ts); 503 when missing. */
  banks?: Banks;
  /** Proxies whose X-Forwarded-For is trusted besides loopback (BONI_TRUSTED_PROXIES; limits.ts). */
  trustedProxies?: ReadonlySet<string>;
  /** The server's own update (update.ts); off when missing. */
  update?: ServerUpdate;
  /** The server's own measures (measuring.ts); without it, over `agent`'s stores and with nothing kept of slowness. */
  measures?: ServerMeasures;
  /**
   * The threads that read for long beside the server (readThreads.ts, DT-36). Without it an export and the log's check
   * still have theirs, and whole collections are read here: a thread kept for them is worth it only in a server that stays.
   */
  reads?: ReadThreads;
  /** The accounts' sealed copies, for their desktop apps (copiesOut.ts); 503 where the server makes none. */
  copies?: CopiesOut;
  /** What Boni records by itself (observations/); over `agent`'s stores and with nothing done by the hour without it. */
  observations?: Observations;
}

export interface App {
  handler(listener: Listener): (req: IncomingMessage, res: ServerResponse) => void;
  /** Stops its timers. */
  close(): void;
}

/**
 * The web app's own files: only its scripts and styles run (inline style attributes are React's), it
 * talks to this server or to https (external calendars without a server), and no other site may frame it.
 */
const PAGE = {
  ...SAFE,
  "content-security-policy":
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; " +
    "connect-src 'self' https:; font-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; " +
    "frame-ancestors 'none'",
  "x-frame-options": "DENY",
};

/** One server per entry, all sharing one app (login limits, live streams): see `makeApp`. */
export function makeServer(opts: ServerOptions): Server {
  const app = makeApp(opts);
  const server = serve(app, opts.listener ?? "tailnet");
  server.on("close", () => app.close());
  return server;
}

/** An HTTP server for one entry of `app`. */
export function serve(app: App, listener: Listener): Server {
  const handle = app.handler(listener);
  // A slow client cannot hold a connection open forever while sending its request (the live stream's
  // answer is long, its request is not): 30 s to send it whole. A file dropped on Boni's window may be 1 GB
  // (A-24), and a pasted one goes as slowly as the connection: it may take as long as it keeps arriving, and stops after a minute with nothing.
  const server = createServer((req, res) => {
    if (carriesFile(req.method, req.url ?? "")) {
      req.socket.setTimeout(UPLOAD_IDLE_MS, () => req.socket.destroy());
      res.once("close", () => req.socket.setTimeout(0));
    } else {
      const t = setTimeout(() => {
        if (!req.complete) req.socket.destroy();
      }, REQUEST_MS);
      t.unref();
      res.once("close", () => clearTimeout(t));
    }
    handle(req, res);
  });
  server.requestTimeout = 0;
  server.headersTimeout = 15_000;
  return server;
}
/** How long a request may take to arrive whole; an upload instead, how long it may stall (A-24). */
export const REQUEST_MS = 30_000;
export const UPLOAD_IDLE_MS = 60_000;
/**
 * Whether a request brings a file, dropped (`/api/data/files/upload`) or pasted into a page (`/api/data/files`, up to 7 MB):
 * it is not cut while it keeps arriving. A pasted one had 30 s, never enough on a slow connection however many times it
 * was tried (task 274).
 */
export const carriesFile = (method: string | undefined, url: string): boolean =>
  method === "POST" && /^\/api\/data\/files(\/upload)?(\?|$)/.test(url);

/**
 * The server's state and routes. The tailnet entry and the public one are two servers over the same
 * app, so a change made through one reaches the live streams of the other. Failed logins are each entry's own.
 */
/** What the views he built refuse because of what is there (409). */
const VIEW_CONFLICTS = new Set(["stale", "taken", "too-many", "too-many-views", "unreadable"]);
/** Data errors that say the request clashes with what is there (409), not that it is malformed. */
// «locked»: a private collection lowered away from its own page (myData.ts says it as the protection route does).
const CONFLICTS = new Set([
  "taken",
  "not-empty",
  "in-use",
  "locked",
  "option-taken",
  "plays-role",
  "columns-changed",
  "columns-differ",
  "would-empty",
  "changed",
  "body-changed",
  "text-changed",
  "stale",
  "unreadable",
]);

/** The name of a checkbox asked for with a collection's role («Casilla nueva»), `{ new: name }`; undefined, it is not that. */
const newBox = (v: unknown): string | undefined => {
  const name = v && typeof v === "object" && "new" in v ? v.new : undefined;
  return typeof name === "string" && name.trim() ? name : undefined;
};

/** The changes a request has just made, for the device to know them as its own when it deletes (DT-48). */
const madeSince = (store: UserStore, from: number) =>
  Array.from({ length: store.version() - from }, (_, i) => from + 1 + i);

/** Why a task left undone was not ticked nor put on today; any other: it is not as he saw it. */
const LEFT_STATUS: Record<string, number> = { "bad-request": 400, "read-only": 403 };

/** What is not there, or is in the trash. */
const STATUS: Record<string, number> = {
  "not-found": 404,
  deleted: 410,
  "collection-deleted": 410,
};

/** The series of an agent's accounts, with an analysis process of their own (it starts when it is needed). */
export function observationsOf(
  agent: AgentHost,
  now: () => number = Date.now,
  log: (line: string) => void = console.log,
): Observations {
  const analysis = new Analysis({
    limits: limitsFrom(memory().limit),
    tmp: join(agent.dataDir, "tmp-analysis"),
    log,
  });
  return new Observations(agent, new Keeper({ stores: agent, analysis, now, log }), now);
}

export function makeApp(opts: ServerOptions): App {
  const { db, key, feeds, push } = opts;
  if (opts.agent && !opts.agent.dataKeyOf) {
    const keys = wrappedKeyProvider(key, wrappedKeysIn(db));
    opts.agent.dataKeyOf = (account) => keys.dataKey(String(account));
  }
  const writable = opts.write === true;
  const routes = opts.routes ?? ROUTES;
  // Apart for each entry: whoever fails on purpose at the one open to the internet does not keep the owner from signing in
  // from his own network.
  const tailnetGuard = opts.guard ?? new LoginGuard();
  const guards: Record<Listener, LoginGuard> = {
    tailnet: tailnetGuard,
    public: tailnetGuard.apart(),
  };
  /** Live streams of each account, told when its prefs or calendars change. */
  const accountListeners = new Map<number, Set<(updated: number) => void>>();
  const accountChanged = (userId: number, updated: number) => {
    for (const l of accountListeners.get(userId) ?? []) l(updated);
    push?.changed([userId]);
  };
  /**
   * An account's calendar: its own collections in Boni (their definitions are in its store, `calendar/defs`);
   * none when it keeps none.
   */
  const storeCalendars = new Map<number, StoreCalendar>();
  /** Open streams of accounts that had none yet (task 338): told the moment there is one. */
  const awaiting = new Map<number, Set<(c: StoreCalendar) => void>>();
  let started = false;
  const onStore = (account: number): boolean => {
    if (!opts.agent?.hasData) return false;
    try {
      return calendarDefs(opts.agent.store(account)).length > 0;
    } catch {
      return false;
    }
  };
  const calendarOf = (user: { id: number }): CalendarSource | null => {
    if (!onStore(user.id)) return null;
    let c = storeCalendars.get(user.id);
    if (!c) {
      c = new StoreCalendar((opts.agent as NonNullable<typeof opts.agent>).store(user.id), {
        write: writable,
      });
      storeCalendars.set(user.id, c);
      const id = user.id;
      c.subscribe(() => push?.changed([id]));
      // Its first one, after the start (each account's is read there): its phones ask for their reminders too.
      if (started) push?.changed([id]);
      for (const f of awaiting.get(id) ?? []) f(c);
    }
    return c;
  };
  // An outside event that moved is another reminder: the phones ask for theirs again (task 278).
  feeds.onChange = (account) => push?.changed([account]);
  if (push) {
    // Each calendar watched from the start: a change tells the account's devices (and its series are topped up).
    for (const u of listUsers(db)) {
      try {
        calendarOf(u);
      } catch (e) {
        console.warn("calendar", e instanceof Error ? e.message : e);
      }
    }
  }
  started = true;
  const webRoot = opts.webDir ? resolve(opts.webDir) : null;
  const boniRoot = opts.boniWebDir ? resolve(opts.boniWebDir) : null;

  const tz = opts.tz ?? "Europe/Madrid";
  const measures =
    opts.measures ?? (opts.agent?.hasData ? new ServerMeasures(opts.agent) : undefined);
  /** What each answer waited for another thread to measure (ms): it is not the server being slow. */
  const waited = new WeakMap<ServerResponse, number>();
  const measured = async (from: ServerMeasures, account: number, res: ServerResponse) => {
    const t0 = performance.now();
    try {
      return await from.of(account);
    } finally {
      waited.set(res, (waited.get(res) ?? 0) + performance.now() - t0);
    }
  };
  const observations =
    opts.observations ?? (opts.agent?.hasData ? observationsOf(opts.agent, opts.now) : undefined);
  const reads = opts.reads ?? (opts.agent?.hasData ? new ReadThreads(opts.agent) : undefined);
  /** The answers another thread worked on: long or not, they held nobody (`noteBeside`). */
  const beside = new WeakSet<ServerResponse>();
  const besideOf = async <T>(res: ServerResponse, read: () => Promise<T | null> | undefined) => {
    const got = (await read()) ?? null;
    if (got !== null) beside.add(res);
    return got;
  };
  const external = new ExternalItems(opts.feeds, tz);
  const externalsOf = (account: number) => readAccount(db, key, account).externals;
  /**
   * What «Buscar» finds in the account's external calendars (task 386), without those that are a record of his: that
   * record is found in their place (`records`).
   */
  const outsideFound = async (user: { id: number }, q: string, tz: string, now: number) => {
    const calendars = q.length <= MAX_QUERY ? externalsOf(user.id) : [];
    const { events: hits, missing } = external.found(user.id, calendars, q, {
      tz,
      today: todayIn(tz, now),
    });
    const calendar = hits.length ? calendarOf(user) : null;
    const snap = await calendar?.snapshot();
    const own = snap ? recordsOf(ownEvents(modelOf(snap, tz), snap.rows)) : new Map();
    return {
      records: hits.flatMap((h) => own.get(occurrenceKey(h.id)) ?? []),
      said: { external: hits.filter((h) => !own.has(occurrenceKey(h.id))), missing },
    };
  };
  /** What «Cuándo estás libre» is worked out from (free.ts), with the days as they are in `tz`; null without a store. */
  const freeSource = (account: number, tz: string): FreeSource | null => {
    const calendar = calendarOf({ id: account });
    if (!calendar || !opts.agent) return null;
    const { externals } = readAccount(db, key, account);
    const without = new Set(freePrefs(opts.agent.store(account)).without);
    const counted = externals.filter((c) => !without.has(c.id));
    return {
      store: opts.agent.store(account),
      calendar,
      external: externals,
      merged: (own) => external.merged(account, counted, own),
      tz,
      now: (opts.now ?? Date.now)(),
    };
  };
  if (opts.agent) {
    // Task 51: the inbox crosses each proposal with the account's external calendars, and a card accepted with
    // «Enlazar» needs the field its record keeps the link in (the calendar's, made if missing).
    const agentHost = opts.agent;
    agentHost.serverKeysFor = (account) => keepsServer(db, account);
    // F10: the actions of «Conectores» run on the accounts' mailboxes, as Ajustes does.
    agentHost.mails = opts.mails ?? null;
    agentHost.externalItems = (account, days) =>
      external.items(account, readAccount(db, key, account).externals, days);
    agentHost.hasExternal = (account, id) =>
      external.has(account, readAccount(db, key, account).externals, id);
    // Task 331: the notice of each day takes the very list of «Hoy», in the account's zone.
    agentHost.leftUndone = async (account) => {
      return leftOf(agentHost.store(account), calendarOf({ id: account }), {
        tz: agentHost.tz,
        now: (opts.now ?? Date.now)(),
        linked: (own) => external.linked(account, readAccount(db, key, account).externals, own),
      });
    };
    // The conversation's `entities.dated` and the MCP's `timeline` place his events with the same code (D-113).
    agentHost.datedOf = async (account, from, to) => {
      const calendar = calendarOf({ id: account });
      return calendar ? calendarDated(calendar, from, to, agentHost.tz) : [];
    };
    agentHost.freeOf = async (account, asked) => {
      const source = freeSource(account, agentHost.tz);
      return source && freeOf(source, asked);
    };
    agentHost.sharedDevice = (account, device) =>
      db
        .prepare("SELECT 1 FROM devices WHERE account_id = ? AND name = ? AND trust <> 'personal'")
        .get(account, device) !== undefined;
    agentHost.happening = async (account, signs, from, to) => {
      const { externals } = readAccount(db, key, account);
      const store = agentHost.store(account);
      const calendar = calendarOf({ id: account });
      return happening(
        {
          calendar,
          external: externals,
          merged: (own, ids) =>
            external.merged(
              account,
              externals.filter((c) => ids.has(c.id)),
              own,
            ),
          shared: new Set(
            ownShares(db, store, account).shares.flatMap((x) => branch(store.schema(), x.type)),
          ),
          others: (event, columns) =>
            !calendar || othersWrote(store, event, calendar.decides(event, columns)),
          tz: agentHost.tz,
        },
        signs,
        from,
        to,
      );
    };
    agentHost.linkField = async (account, typeId, device) =>
      (await calendarOf({ id: account })?.ensureLinkField(typeId, device)) ?? null;
    // Task 62: a notice of Boni's also goes by UnifiedPush to the account's devices with Boni closed.
    if (push) agentHost.phones = (account) => push.shows(account);
    if (push)
      agentHost.calls = new Calls({
        host: agentHost,
        push: (account, device, message, o) =>
          push.tell(account, device, message, o).catch(() => false),
        reaches: (account, device) => push.tells(account, device),
        trials: {
          sounds: (account) => agentHost.trialSounds(account),
          signedIn: (account, device) =>
            signedInDevices(db, account, "").some((d) => d.id === device),
        },
        busy: async (account, leaving) => {
          const source = freeSource(account, agentHost.tz);
          return source ? busyNow(source, leaving) : false;
        },
        tz: agentHost.tz,
        ...(opts.now ? { now: opts.now } : {}),
        log: (line) => console.log(line),
      });
    if (push)
      agentHost.pushNotice = (account, text, more, alone) =>
        push
          .notice(account, text, more, alone)
          // With no phone it is told all the same, on the computer; one that is for a single device says who took it.
          .then((n) => n > 0 || (!more?.one && !push.shows(account, more?.silent)))
          .catch((e) => {
            console.warn("push notice failed", e instanceof Error ? e.message : e);
            return false;
          });
    if (push) {
      push.say = (account, text) =>
        void agentHost.door.say(account, { text, integrity: "own", where: "phone" });
      push.onLeft = (account, text, more, alone) => {
        // It sounded on his computer.
        if (!alone && agentHost.listening(account)) return;
        const why = { by: "many" as const };
        const m = { id: randomUUID(), what: "notice" as const, text, how: "no" as const, why };
        const about = more.about ? { about: more.about } : {};
        noteMissed(agentHost.store(account), { ...m, ...about }, agentHost.now());
      };
    }
    // Task 208: the phone's distributor and the external calendars, among what is told when it stops working.
    if (push)
      push.onPost = (account, code) =>
        agentHost.health.report(account, { key: "push", kind: "push" }, code);
    opts.feeds.onDownload = (account, id, code) => {
      const thing = { key: `calendar:${id}`, kind: "calendar" as const };
      if (code === null) return agentHost.health.works(account, thing.key);
      const name = readAccount(db, key, account).externals.find((c) => c.id === id)?.name;
      // One being tried before it is saved, or already removed, is not his to be told about.
      if (name !== undefined) agentHost.health.failed(account, { ...thing, name }, code);
    };
  }
  /** The account's charts of its collections (D-178); null when it has no data in Boni. */
  const chartsOf = (account: number) => {
    if (!opts.agent?.hasData) return null;
    const at = (opts.now ?? Date.now)();
    return new AnyCharts(opts.agent.store(account), {
      today: dayToIso(todayIn(tz, at)),
      zone: tz,
      now: at,
    });
  };
  const v1store = new V1Store(db, chartsOf);
  /** The account's store when it keeps its movements in Boni. */
  const moneyStore = (account: number) => {
    if (!opts.agent?.hasData) return null;
    const store = opts.agent.store(account);
    return moneyIn(store).movements ? store : null;
  };
  const v1 = new V1Service({
    store: v1store,
    tz,
    writable,
    // "Apuntar gasto": the movement goes into Boni as a record of the collection of his money.
    intoBoni: (account, movement, device, id) => {
      const store = moneyStore(account);
      const type = store && moneyIn(store).movements;
      if (!store || !type) return null;
      if (id && store.get(id, { body: false })) return id;
      keepMoney(store);
      const values = { ...sharedKind(store, type), ...movement.values };
      const { category } = values;
      if (typeof category === "string")
        values.category = categoryCalled(store, category) ?? category;
      const kept = toColumns(store, type, values);
      return createByName(store, type, { ...movement, values: kept }, device, id ? { id } : {});
    },
    outOfBoni: (account, record, device) => {
      const store = opts.agent?.hasData ? opts.agent.store(account) : null;
      if (!store) return false;
      try {
        removeRow(store, record, device);
      } catch {
        return false;
      }
      return true;
    },
    moneyOf: (account) => {
      const store = moneyStore(account);
      return store ? new StoreMoney(store) : null;
    },
    quickOf: (account, moneyOnly) =>
      opts.agent?.hasData
        ? new QuickForms(
            opts.agent.store(account),
            opts.agent.mailTypeOf?.(account) ?? null,
            moneyOnly,
          )
        : null,
    chartsOf,
    hasView: (account, type, id) =>
      !!opts.agent?.hasData && savedView(opts.agent.store(account), type, id) !== null,
    versionOf: (account) => {
      const store = opts.agent?.hasData ? opts.agent.store(account) : undefined;
      // His views are not in the store's log, and a widget shows them (task 336).
      return store && `${store.version()}.${viewsMoved(store)}`;
    },
    rowsOf: (account, ids, device) => {
      const store = moneyStore(account);
      const def = store?.schema().types[moneyIn(store).movements ?? ""];
      if (!store || !def) return null;
      const rows = ids.flatMap((id) => store.get(id)?.entity ?? []);
      const { date, amount, category } = rolesOf(store.schema(), def.id);
      const read = [def.titleField, date, amount, category].filter((f): f is string => !!f);
      return listedRows(store, def, rows, read, { device, now: (opts.now ?? Date.now)() });
    },
    ...(opts.now ? { now: opts.now } : {}),
  });
  // A chart of the first pages pointed at on the screen (F9): its spec, and its numbers over the money given.
  if (opts.agent)
    opts.agent.savedChart = (account, id) => {
      const spec = v1.savedChart(account, id);
      const money = spec && opts.agent && moneyIn(opts.agent.store(account)).movements;
      return spec
        ? {
            spec,
            ...(isOfCollection(spec) ? { of: spec } : {}),
            collection: money ?? "",
            over: (money) => v1.computeOver(money, spec),
          }
        : null;
    };
  const hasMoney = () => listUsers(db).some((u) => moneyStore(u.id) !== null);
  // Captures that could not be written yet, and the apps told when their money changes.
  const flush = () => {
    try {
      const n = v1.flushOutbox();
      if (n) console.log(`v1 outbox: ${n} capture(s) written`);
    } catch (e) {
      console.error("v1 outbox", e);
    }
  };
  flush();
  // A first calendar made in Boni, or by an assistant, for the devices that wait for it.
  const look = () => {
    for (const id of [...awaiting.keys()]) calendarOf({ id });
  };
  const timers = [
    setInterval(flush, 60_000),
    setInterval(() => v1.checkData(), 4000),
    setInterval(look, 1000),
  ];
  for (const t of timers) t.unref();

  const authed = (req: IncomingMessage, res: ServerResponse): User | null => {
    const user = userOf(db, tokenOf(req));
    if (!user) send(res, 401, { error: "unauthorized" });
    return user;
  };

  /**
   * A request that is a use of a part by itself (D-199): one of `ROUTES_USED`, or what a widget of the phone asks, with the
   * app closed (`widget=1`). A collection shared with another account counts for who shares it.
   */
  const countUse = (req: IncomingMessage, res: ServerResponse, url: URL) => {
    const { route, params } = routeOf(req.method, url.pathname, routes);
    const part =
      url.searchParams.get("widget") === "1" && WIDGET_ROUTES.has(route)
        ? "widget.phone"
        : Object.hasOwn(ROUTES_USED, route) && ROUTES_USED[route];
    if (!part || res.statusCode !== 200 || !opts.agent?.hasData) return;
    try {
      const account = sessionUser(db, tokenOf(req))?.user.id;
      if (account === undefined) return;
      const of = part === "share.guest" ? Number(params.owner) : account;
      usedHere(opts.agent.store(of), part, (opts.now ?? Date.now)(), opts.agent.tz);
    } catch (e) {
      // Only a count: what was asked is answered already.
      console.warn("a use not counted", (e as Error).message);
    }
  };

  const api = async (
    req: IncomingMessage,
    res: ServerResponse,
    url: URL,
    listener: Listener,
  ): Promise<void> => {
    if (req.method === "OPTIONS") {
      res.writeHead(204, CORS);
      return void res.end();
    }
    const { route, params } = routeOf(req.method, url.pathname, routes);
    // Before anything else, login included: on the public entry only the allow-list exists.
    if (!allowed(route, listener, routes)) return send(res, 404, { error: "not-found" });
    const said = tokenOf(req);
    // What signs in brings no session, or one that is over; what signs out ends its own.
    if (said && !/\/log(in|out)$/.test(route)) watchSession(req, standing(db, said));
    // An assistant's token (one with a scope) is good for the MCP and nothing else: what it may do, what it is not shown and
    // what waits for the owner are kept there, and these routes are his own hand's (A-10).
    if (!route.endsWith(" /api/mcp") && sessionUser(db, tokenOf(req))?.scope)
      return send(res, 403, { error: "mcp-only" });
    // A route that changes something reaches its actions through the policy engine first, as the owner's own hand on this
    // device (P25, docs/sistema.md §4.1); with no session, the route itself answers 401. One that runs its action
    // itself (`ROUTE_RUNS`) is decided there, with the real arguments: once.
    if (Object.hasOwn(ROUTE_ACTIONS, route) && !Object.hasOwn(ROUTE_RUNS, route)) {
      const s = sessionUser(db, tokenOf(req));
      const d = s ? routeDecision(route, s, opts.actions) : null;
      if (d) return send(res, 403, { error: "policy", rule: d.rule });
    }
    if (route === "GET /healthz" || url.pathname.startsWith("/api/v1/"))
      return serveV1(
        { svc: v1, db, guard: guards[listener], tz, hasMoney, proxies: opts.trustedProxies },
        req,
        res,
        url,
        route,
        params,
        listener,
      );
    // «Automatizaciones» (docs/automatizaciones.md §7, AU-168): each route runs its action (automations/actions.ts)
    // through `runAction`, which asks the policy with the real arguments as the owner's hand. Changing one (and so
    // setting a «Sí» and publishing) is from a personal device, as a flow (D-41, decision 13); reading and testing
    // one, any of his: «Probar» writes in no collection (AU-90).
    if (url.pathname.startsWith("/api/agent/automations")) {
      const s = sessionUser(db, tokenOf(req));
      if (!s) return send(res, 401, { error: "unauthorized" });
      if (!opts.agent) return send(res, 503, { error: "agent-off" });
      if (req.method !== "GET" && !SHARED_DEVICE_ROUTES.has(route) && s.trust !== "personal")
        return send(res, 403, { error: "personal-device-only" });
      const store = opts.agent.store(s.user.id);
      const id = params.id ?? "";
      const automation = async (
        name: string,
        args: Record<string, unknown>,
        more: { once?: string; stopWaiting?: true; functions?: Record<string, string> } = {},
      ) => {
        const r = await runAction(name, args, {
          store,
          trust: s.trust,
          device: s.device,
          zone: (opts.agent as AgentHost).tz,
          ...more,
          ...(opts.actions ? { registry: opts.actions } : {}),
        });
        if ("refused" in r) return send(res, 403, { error: "policy", rule: r.refused });
        if ("error" in r) {
          const status =
            r.error === "not-found"
              ? 404
              : r.error === "too-large"
                ? 413
                : r.error === "not-available"
                  ? 503
                  : r.error === "personal-device-only"
                    ? 403
                    : r.error === "stale"
                      ? 409
                      : 400;
          return send(res, status, { error: r.error });
        }
        return send(res, 200, r.out ?? {});
      };
      const startWord = (said: unknown) => {
        const once = onceOf(said);
        return once ? { once } : {};
      };
      switch (route) {
        case "GET /api/agent/automations/:id":
          return automation("automations.read", { id });
        // F16 P1 (automations/conversion.ts): the conversion's band and «⋯ → Conversión», by any of his devices; «Cerrar»
        // on the band, from a personal one only.
        // F17: what connects his pages and the automations, by any of his devices.
        case "GET /api/agent/automations/pages":
          return automation("automations.read", { id: "pages", part: "pages" });
        case "GET /api/agent/automations/conversion":
          return automation("automations.read", { id: "conversion", part: "conversion" });
        case "POST /api/agent/automations/conversion":
          return automation("automations.convert", {});
        // «Funciones» (AU-147; automations/functions.ts): read by any of his devices, changed and tried from a personal one.
        case "GET /api/agent/automations/functions":
          return automation("automations.read", { id: "functions", part: "functions" });
        case "POST /api/agent/automations/functions": {
          const b = await bodyOf(req);
          return automation("automations.function", { do: "save", fn: b.fn });
        }
        case "POST /api/agent/automations/functions/test": {
          const b = await bodyOf(req);
          return automation("automations.test", { id: "functions", fn: b.fn ?? {} });
        }
        case "PUT /api/agent/automations/functions/:fn": {
          const b = await bodyOf(req);
          return automation("automations.function", {
            do: "save",
            id: params.fn ?? "",
            rev: b.rev,
            fn: b.fn,
          });
        }
        case "DELETE /api/agent/automations/functions/:fn":
          return automation("automations.function", { do: "delete", id: params.fn ?? "" });
        case "POST /api/agent/automations/functions/:fn/restore":
          return automation("automations.function", { do: "restore", id: params.fn ?? "" });
        // «Paquetes» (AU-145; automations/packages.ts): read by any of his devices, the rest from a personal one.
        case "GET /api/agent/automations/packages":
          return automation("automations.read", { id: "packages", part: "packages" });
        case "POST /api/agent/automations/packages/file": {
          const { name, about, automations, pages, views } = await bodyOf(req);
          const chosen = { name, about, automations, pages, ...(views ? { views } : {}) };
          return automation("automations.package", { do: "file", ...chosen });
        }
        case "POST /api/agent/automations/packages/preview": {
          const { text, choose } = await bodyOf(req);
          return automation("automations.package", { do: "preview", text, choose });
        }
        case "POST /api/agent/automations/packages": {
          const { text, choose, seen } = await bodyOf(req);
          return automation("automations.package", { do: "install", text, choose, seen });
        }
        case "DELETE /api/agent/automations/packages/:pack":
          return automation("automations.package", { do: "remove", id: params.pack ?? "" });
        case "POST /api/agent/automations/packages/:pack/restore":
          return automation("automations.package", { do: "restore", id: params.pack ?? "" });
        case "POST /api/agent/automations": {
          const b = await bodyOf(req);
          return automation(
            "automations.create",
            { automation: b.automation, ...(typeof b.page === "string" ? { page: b.page } : {}) },
            startWord(b.once),
          );
        }
        case "PUT /api/agent/automations/:id/draft": {
          const b = await bodyOf(req);
          // `rev`: the draft it started from; a newer one is not overwritten (409 `stale`).
          return automation("automations.edit", {
            id,
            automation: b.automation,
            ...(b.rev !== undefined ? { rev: b.rev } : {}),
          });
        }
        case "PUT /api/agent/automations/:id/layout": {
          const b = await bodyOf(req);
          return automation("automations.arrange", { id, places: b.places });
        }
        case "POST /api/agent/automations/:id/duplicate": {
          const b = await bodyOf(req);
          return automation("automations.duplicate", { id, name: b.name });
        }
        case "DELETE /api/agent/automations/:id":
          return automation("automations.delete", { id });
        // «Pedir a Boni» (AU-141) and «Escribir con IA» (AU-39): a proposal, and nothing kept. A slow route of the apps.
        case "POST /api/agent/automations/:id/ask": {
          const { what, rev, text, step, param } = await bodyOf(req);
          return automation("automations.ask", { id, what, rev, text, step, param });
        }
        case "POST /api/agent/automations/:id/restore":
          return automation("automations.restore", { id });
        // «Probar» and «Probar paso» (AU-90, AU-91): the trigger, its fields and, for one step, that step.
        case "POST /api/agent/automations/:id/test": {
          const b = await bodyOf(req);
          return automation("automations.test", {
            id,
            trigger: b.trigger,
            fields: b.fields,
            ...(b.step !== undefined ? { step: b.step } : {}),
            // The answers of the test's panel to the test that waits (AU-203).
            ...(b.answers !== undefined ? { answers: b.answers } : {}),
            // The app asks again for one that takes long (task 347): the route below.
            ...(b.later === true ? { later: true } : {}),
          });
        }
        // The answer of a test that was answered `running`, or `running` again: it waits for it (`TEST_WAIT`).
        case "GET /api/agent/automations/:id/test":
          return automation("automations.read", {
            id,
            part: "test",
            test: url.searchParams.get("test") ?? "",
          });
        // The last test's rows, a page at a time (AU-71, AU-72), and the sample a step's expressions preview with
        // (AU-20): reads of the automation, so automations.read, told which part.
        case "GET /api/agent/automations/:id/test/rows": {
          const q = url.searchParams;
          const offset = Number(q.get("offset") ?? "0");
          return automation("automations.read", {
            id,
            part: "rows",
            step: q.get("step") ?? "",
            side: q.get("side") ?? "",
            name: q.get("name") ?? "",
            offset: Number.isInteger(offset) ? offset : -1,
          });
        }
        case "GET /api/agent/automations/:id/test/sample":
          return automation("automations.read", {
            id,
            part: "sample",
            step: url.searchParams.get("step") ?? "",
          });
        // The line under an expression (AU-23, AU-27): what it is worth with one row, worked out by the box with the
        // text being typed (`expr`), asked when the owner stops typing. A read: it keeps nothing.
        case "GET /api/agent/automations/:id/test/preview": {
          const q = url.searchParams;
          const row = Number(q.get("row") ?? "0");
          const expr = q.get("expr");
          return automation("automations.read", {
            id,
            part: "preview",
            step: q.get("step") ?? "",
            param: q.get("param") ?? "",
            row: Number.isInteger(row) ? row : -1,
            ...(expr !== null ? { expr } : {}),
          });
        }
        // «Publicar» (AU-96), for the draft or, with ?version=, for «Volver a esta» (AU-98); and «Versiones».
        case "GET /api/agent/automations/:id/publish": {
          const version = url.searchParams.get("version");
          return automation("automations.read", {
            id,
            part: "publish",
            ...(version !== null ? { version } : {}),
          });
        }
        case "GET /api/agent/automations/:id/versions":
          return automation("automations.read", { id, part: "versions" });
        case "GET /api/agent/automations/:id/versions/:n":
          return automation("automations.read", { id, part: "version", version: params.n ?? "" });
        // «Publicar» the draft the screen showed (rev) or, «Volver a esta», an old version again (version); and the
        // switch «Encendida» (AU-194). Both from a personal device only (decision 13).
        case "POST /api/agent/automations/:id/publish": {
          const b = await bodyOf(req);
          const seen = b.functions;
          if (seen !== undefined && !isPrints(seen))
            return send(res, 400, { error: "bad-argument" });
          return automation(
            "automations.publish",
            {
              id,
              ...(b.rev !== undefined ? { rev: b.rev } : {}),
              ...(b.version !== undefined ? { version: b.version } : {}),
            },
            // The functions the screen showed (AU-147): `function-changed` when one is another by now.
            seen ? { functions: seen } : {},
          );
        }
        case "PUT /api/agent/automations/:id/enabled": {
          const b = await bodyOf(req);
          return automation("automations.enable", { id, enabled: b.enabled });
        }
        // «Ejecutar» (AU-97), «Reintentar» and «Deshacer y reintentar» (AU-18, AU-100), «Deshacer lo que hizo»
        // (AU-18), «Fijar» (AU-93) and «Abrir en el editor con estos datos» (AU-100): from a personal device only
        // (decision 13). A run answers at once with its summary and goes on in the server (runs.ts).
        case "POST /api/agent/automations/:id/run": {
          const b = await bodyOf(req);
          const args = { id, trigger: b.trigger, fields: b.fields };
          return automation("automations.run", args, startWord(b.once));
        }
        case "POST /api/agent/automations/:id/runs/:run/retry": {
          const b = await bodyOf(req);
          return automation(
            "automations.run",
            {
              id,
              retry: params.run ?? "",
              ...(b.undo !== undefined ? { undo: b.undo } : {}),
            },
            startWord(b.once),
          );
        }
        // «Quitar pausa» and «No» to a suggestion (AU-209, AU-210), «Aceptar» or «No» to «Revisar instrucciones»'s
        // (AU-211): from a personal device only (decision 13).
        case "POST /api/agent/automations/:id/learning": {
          const b = await bodyOf(req);
          return automation("automations.learn", {
            id,
            do: b.do,
            step: b.step,
            collection: b.collection,
            action: b.action,
            // «Aceptar» and «No» in «Ver el cambio» (AU-211).
            suggestion: b.suggestion,
          });
        }
        case "GET /api/agent/automations/:id/learning":
          return automation("automations.read", { id, part: "learning" });
        // A waiting run's question, answered from the run (AU-247): any device of the account unless its step asks
        // for a personal one, a speaker never (decision 26; `answerRun` holds it). No `answer` puts it away.
        case "POST /api/agent/automations/:id/runs/:run/answer": {
          const b = await bodyOf(req);
          return automation("automations.answer", {
            id,
            run: params.run ?? "",
            step: b.step,
            i: b.i,
            ...(b.answer !== undefined && b.answer !== null ? { answer: b.answer } : {}),
          });
        }
        case "POST /api/agent/automations/:id/runs/:run/undo": {
          const b = await bodyOf(req);
          if (b.wait !== undefined && typeof b.wait !== "boolean")
            return send(res, 400, { error: "bad-argument" });
          return automation(
            "automations.undo_run",
            { id, run: params.run ?? "" },
            b.wait ? { stopWaiting: true } : {},
          );
        }
        case "PUT /api/agent/automations/:id/pins/:step":
          return automation("automations.pin", { id, step: params.step ?? "" });
        case "DELETE /api/agent/automations/:id/pins/:step":
          return automation("automations.pin", { id, step: params.step ?? "", off: true });
        case "POST /api/agent/automations/:id/runs/:run/pin":
          return automation("automations.pin", { id, run: params.run ?? "" });
        // «Ejecuciones» (AU-99): the list, 50 at a time (?filter=all|failed|tests, ?before=<run id>), one run and a
        // page of one of its steps' rows; reads of the automation, so automations.read, told which part.
        case "GET /api/agent/automations/:id/runs": {
          const q = url.searchParams;
          return automation("automations.read", {
            id,
            part: "runs",
            filter: q.get("filter") ?? "all",
            ...(q.get("before") ? { before: q.get("before") } : {}),
          });
        }
        case "GET /api/agent/automations/:id/runs/:run":
          return automation("automations.read", { id, part: "run", run: params.run ?? "" });
        case "GET /api/agent/automations/:id/runs/:run/rows": {
          const q = url.searchParams;
          const offset = Number(q.get("offset") ?? "0");
          return automation("automations.read", {
            id,
            part: "runRows",
            run: params.run ?? "",
            step: q.get("step") ?? "",
            side: q.get("side") ?? "",
            name: q.get("name") ?? "",
            offset: Number.isInteger(offset) ? offset : -1,
          });
        }
        // «Ver todo» of what a run asked (AU-193): 50 at a time from ?offset.
        case "GET /api/agent/automations/:id/runs/:run/asked": {
          const offset = Number(url.searchParams.get("offset") ?? "0");
          return automation("automations.read", {
            id,
            part: "asked",
            run: params.run ?? "",
            offset: Number.isInteger(offset) ? offset : -1,
          });
        }
        default:
          return send(res, 404, { error: "not-found" });
      }
    }
    // «Ajustes → Bancos»: bankRoutes.ts, from a personal device.
    if (url.pathname === BANK_ROUTES || url.pathname.startsWith(`${BANK_ROUTES}/`)) {
      const banks = opts.agent?.hasData ? opts.banks : undefined;
      const session = sessionUser(db, tokenOf(req));
      return bankRoutes({ banks, session }, route, params, url, req, res);
    }
    if (url.pathname.startsWith("/api/agent/")) {
      if (
        req.method !== "GET" &&
        req.method !== "POST" &&
        req.method !== "PUT" &&
        // Only a conversation is deleted here (to the trash), and a key of a web.
        !(
          route === "DELETE /api/agent/conversations/:id" ||
          route === "DELETE /api/agent/webs/keys/:key"
        )
      )
        return send(res, 404, { error: "not-found" });
      const s = sessionUser(db, tokenOf(req));
      if (!s) return send(res, 401, { error: "unauthorized" });
      if (!opts.agent) return send(res, 503, { error: "agent-off" });
      return serveAgent(opts.agent, req, res, route, params, {
        account: s.user.id,
        device: s.device,
        trust: s.trust,
        stands: standing(db, tokenOf(req)),
      });
    }
    if (url.pathname.startsWith("/api/observations")) {
      // What Boni records by itself (observations/service.ts; docs/datos.md §6.5). His own, from a personal device.
      if (!knownRoute(req.method, url.pathname, routes))
        return send(res, 404, { error: "not-found" });
      const s = sessionUser(db, tokenOf(req));
      if (!s) return send(res, 401, { error: "unauthorized" });
      if (s.trust !== "personal") return send(res, 403, { error: "personal-device-only" });
      if (!observations) return send(res, 503, { error: "no-store" });
      const account = s.user.id;
      const series = params.series ?? "";
      const cut = params.cut ?? "";
      const q = (name: string) => url.searchParams.get(name);
      const body = async () => ((await bodyOf(req)) ?? {}) as Record<string, unknown>;
      try {
        if (route === "GET /api/observations") return send(res, 200, observations.list(account));
        if (route === "POST /api/observations")
          return send(res, 200, observations.open(account, await body(), s.device));
        if (route === "GET /api/observations/segments") {
          const span = spanOf(q("from"), q("to"));
          return send(res, 200, { series: await observations.segments(account, span) });
        }
        if (route === "PUT /api/observations/:series")
          return send(res, 200, observations.set(account, series, await body(), s.device));
        if (route === "PUT /api/observations/:series/place")
          return send(res, 200, { places: observations.place(account, series, await body()) });
        if (route === "POST /api/observations/:series/rows")
          return send(
            res,
            200,
            observations.append(account, series, (await body()).rows, s.device),
          );
        if (route === "GET /api/observations/:series/count") {
          const { from, to } = spanOf(q("from"), q("to"));
          const rows = await observations.count(account, series, from, to);
          // Only an app that is told of them asks him which are forgotten with it (D-99).
          return send(res, 200, {
            rows,
            ...(SITUATIONS.on
              ? { places: await observations.placesIn(account, series, from, to) }
              : {}),
          });
        }
        if (route === "POST /api/observations/:series/promote") {
          const calendar = calendarOf(s.user);
          if (!calendar) return send(res, 403, { error: "no-calendar" });
          const id = await observations.promote(account, series, await body(), s.device, calendar);
          return send(res, 200, { id });
        }
        if (route === "POST /api/observations/:series/cuts")
          return send(res, 200, await observations.cut(account, series, await body(), s.device));
        if (route === "POST /api/observations/cuts/:cut/restore")
          return send(res, 200, observations.uncut(account, cut, s.device));
        if (route === "DELETE /api/observations/cuts/:cut")
          return send(res, 200, await observations.purge(account, cut, s.device));
      } catch (e) {
        if (e instanceof ObsError) return send(res, e.status, { error: e.code });
        // The closed months could not be read now (DT-25): asked again, another process answers.
        if (e instanceof AnalysisFailed) return send(res, 503, { error: "analysis" });
        throw e;
      }
      return send(res, 404, { error: "not-found" });
    }
    if (route === "GET /api/data/devices" || route === "DELETE /api/data/devices/:id") {
      // Who has a session on his account, and closing another's (D-137): only his own account's, from a personal device.
      const token = tokenOf(req) ?? "";
      const s = sessionUser(db, token);
      if (!s) return send(res, 401, { error: "unauthorized" });
      if (s.trust !== "personal") return send(res, 403, { error: "personal-device-only" });
      const closed = params.id ? closeDevice(db, s.user.id, params.id, token) : 0;
      if (closed === null) return send(res, 404, { error: "not-found" });
      if (closed) console.log(`${closed} session(s) of a device closed from another one`);
      return send(res, 200, {
        ...(params.id ? { closed } : {}),
        devices: signedInDevices(db, s.user.id, token),
      });
    }
    if (route.endsWith(" /api/mcp")) {
      // Boni's MCP (mcp.ts): the assistants' tools over the account's collections. JSON answers only (no
      // stream to open), a personal device's session (`cli.ts token`).
      if (req.method === "GET") return send(res, 405, { error: "no-stream" });
      const s = sessionUser(db, tokenOf(req));
      if (!s) return send(res, 401, { error: "unauthorized" });
      if (!opts.agent?.hasData) return send(res, 503, { error: "no-store" });
      if (s.trust !== "personal") return send(res, 403, { error: "personal-device-only" });
      // A key made without a scope, before each had one, that an assistant uses: good for this and nothing else (A-10).
      if (!s.scope && assistantSession(db, tokenOf(req) ?? ""))
        console.log(
          `the key of "${s.device}" is an assistant's: from now on it is good for the MCP alone (another for a script: cli.ts token <name> <device> --app)`,
        );
      let body: unknown;
      try {
        body = await jsonOf(req);
      } catch (e) {
        // Too large is said as that (413), never as JSON that does not read.
        if (!(e instanceof BadBody)) throw e;
        return send(res, 400, {
          jsonrpc: "2.0",
          id: null,
          error: { code: -32700, message: "parse error" },
        });
      }
      const out = await mcpAnswer(
        opts.agent.store(s.user.id),
        s.device,
        body,
        opts.now ?? Date.now,
        s.scope,
        opts.agent.mailAccountOf?.(s.user.id) ?? null,
        (seen) =>
          inboxContext(seen, {
            external: (day) => opts.agent?.externalItems?.(s.user.id, [day]) ?? [],
            hasExternal: (id) => opts.agent?.hasExternal?.(s.user.id, id) ?? false,
            known: () => (opts.agent as AgentHost).mailsKnown(s.user.id, seen),
            now: (opts.now ?? Date.now)(),
            tz: (opts.agent as AgentHost).tz,
          }),
        (opts.agent as AgentHost).tz,
        opts.actions,
        keepsServer(db, s.user.id) ? opts.update : undefined,
        measures && {
          store: () => measured(measures, s.user.id, res),
          slow: () => (keepsServer(db, s.user.id) ? measures.slow() : null),
          copies: () => measures.copies(s.user.id),
        },
        (tool, args, at) =>
          besideOf(res, () =>
            opts.reads?.ask(s.user.id, {
              read: "mcp",
              tool,
              args,
              now: at,
              tz: (opts.agent as AgentHost).tz,
              device: s.device,
            }),
          ),
        (action, args) => (opts.agent as AgentHost).proposeFor(s.user.id, s.device, action, args),
        opts.agent.mailTypeOf?.(s.user.id) ?? null,
        {
          dated: async (from, to) => {
            const calendar = calendarOf(s.user);
            return calendar ? calendarDated(calendar, from, to, tz) : [];
          },
          recorded: async (from, to) =>
            (await observations?.segments(s.user.id, { from, to }, `mcp:${s.device}`)) ?? [],
          failures: (day, time) => (opts.agent as AgentHost).failures(s.user.id, day, time),
          sounds: opts.agent.trialSounds(s.user.id),
        },
      );
      if (out === null) {
        res.writeHead(202, { ...CORS, ...SAFE });
        return void res.end();
      }
      return send(res, 200, out);
    }
    if (route.includes(" /api/data/server")) {
      // The server's own update (update.ts, A-51): it needs no store, so it works with one that does not open.
      const s = sessionUser(db, tokenOf(req));
      if (!s) return send(res, 401, { error: "unauthorized" });
      if (s.trust !== "personal") return send(res, 403, { error: "personal-device-only" });
      // Of the machine an account that does not keep the server gets nothing (D-125): neither its update nor what was slow,
      // which is of everybody's work. What its own data takes, it does.
      const keeps = keepsServer(db, s.user.id);
      const update = (keeps && opts.update) || new ServerUpdate(null);
      try {
        // `measures`: this server knows how to measure itself (an app newer than its server asks nothing it cannot say).
        if (route === "GET /api/data/server")
          return send(res, 200, { ...update.view(), measures: !!measures });
        if (route === "GET /api/data/server/measures") {
          if (!measures || !opts.agent) return send(res, 503, { error: "no-store" });
          const m = await measured(measures, s.user.id, res);
          const store = opts.agent.store(s.user.id);
          const types = store.schema().types;
          const { externals } = readAccount(db, opts.key, s.user.id);
          return send(res, 200, {
            ...measuresView(
              m,
              keeps ? measures.slow() : null,
              measures.copies(s.user.id),
              (t) => types[t]?.name ?? t,
            ),
            // What failed these days, with his names: only a personal device gets here (A-53).
            failures: failuresShown(
              opts.agent.health.past.view(s.user.id),
              opts.agent.now(),
              languageOf(store),
              (kind, id) =>
                (kind === "calendar"
                  ? externals.find((c) => c.id === id)?.name
                  : store.journal.automationDraft(id)?.name) ?? null,
            ),
          });
        }
        if (route === "POST /api/data/server/look") {
          await update.look();
          return send(res, 200, {});
        }
        return send(res, 200, { id: await update.install(await bodyOf(req)) });
      } catch (e) {
        if (e instanceof UpdateError)
          return send(res, e.code === "bad-request" ? 400 : 409, { error: e.code });
        throw e;
      }
    }
    // A collection shared with another account of this server, on both sides (shared.ts, D-139).
    if (/ \/api\/share[ds]\b/.test(route)) {
      const s = sessionUser(db, tokenOf(req));
      if (!s) return send(res, 401, { error: "unauthorized" });
      if (!opts.agent?.hasData) return send(res, 503, { error: "no-store" });
      if (s.trust !== "personal") return send(res, 403, { error: "personal-device-only" });
      try {
        const answer = await sharing({
          db,
          host: opts.agent,
          account: s.user.id,
          device: s.device,
          route,
          params,
          query: url.searchParams,
          body: () => bodyOf(req),
        });
        return send(res, 200, answer);
      } catch (e) {
        if (!(e instanceof DataError)) throw e;
        const status = STATUS[e.code] ?? (CONFLICTS.has(e.code) ? 409 : 400);
        return send(res, status, { error: e.code, ...e.detail });
      }
    }
    if (route.includes(" /api/data/")) {
      // The user's collections as databases (data.ts): only from a personal device, reading too (the rows
      // hold what the AI may not see and money).
      const s = sessionUser(db, tokenOf(req));
      if (!s) return send(res, 401, { error: "unauthorized" });
      if (!opts.agent?.hasData) return send(res, 503, { error: "no-store" });
      if (s.trust !== "personal") return send(res, 403, { error: "personal-device-only" });
      const store = opts.agent.store(s.user.id);
      const now = opts.now ?? Date.now;
      // Boni's own records as read-only collections (systemCollections.ts), made only when a route needs them, and
      // «Mis datos» over them (myData.ts).
      const mailType = () => opts.agent?.mailTypeOf?.(s.user.id) ?? null;
      const sys = () =>
        withMyData(
          store,
          withAutomationRows(
            store,
            systemCollections(store, {
              now: now(),
              usdToEur: opts.agent?.models?.config(s.user.id).usdToEur ?? 0.9,
              // The zone the blocks take «today» in (below), so a record and «this month» agree.
              tz: opts.tz ?? "Europe/Madrid",
            }),
          ),
          { now: now(), tz: opts.tz ?? "Europe/Madrid", mailType: mailType() },
        );
      try {
        if (route === "GET /api/data/today" || route === "POST /api/data/today") {
          // Inicio's «Hoy» on the phone (today.ts): the device's timezone says which day it is.
          const tz = url.searchParams.get("tz") ?? "UTC";
          if (!isZone(tz)) return send(res, 400, { error: "tz" });
          const calendar = calendarOf(s.user);
          const at = {
            tz,
            now: now(),
            device: s.device,
            linked: (own: CalEvent[]) =>
              external.linked(s.user.id, readAccount(db, key, s.user.id).externals, own),
          };
          if (route === "GET /api/data/today") {
            // Only to an app that knows what an event of an external calendar is: another would open it as a record.
            const calendars = url.searchParams.get("can") === "external" && externalsOf(s.user.id);
            const outside = calendars && {
              calendars,
              merged: (own: readonly CalEvent[]) => external.merged(s.user.id, calendars, own),
            };
            return send(
              res,
              200,
              await todayOf(store, calendar, { ...at, ...(outside ? { external: outside } : {}) }),
            );
          }
          // A task left undone, ticked or put on today (leftUndone.ts, task 323).
          const body = await bodyOf(req);
          const r = await changeLeft(store, calendar, body, at);
          return send(res, "error" in r ? (LEFT_STATUS[r.error] ?? 409) : 200, r);
        }
        // One day of a repeated event, changed or deleted with those that he says it is for (seriesEdit.ts, D-143).
        if (route === "POST /api/data/series") {
          const tz = url.searchParams.get("tz") ?? "UTC";
          if (!isZone(tz)) return send(res, 400, { error: "tz" });
          if (!calendarOf(s.user)?.writable) return send(res, 403, { error: "read-only" });
          const at = { tz, now: now(), device: s.device };
          const done = changeSeries(store, await bodyOf(req), at);
          return send(res, 200, { ...done, seq: store.version() });
        }
        // «Cuándo estás libre» (free.ts, DT-55): its text for some days, and what he chooses for it.
        if (route === "GET /api/data/free") {
          const tz = url.searchParams.get("tz") ?? "";
          const source = isZone(tz) ? freeSource(s.user.id, tz) : null;
          const view = source && (await freeView(source, url.searchParams));
          return view ? send(res, 200, view) : send(res, 400, { error: "bad-request" });
        }
        if (route === "PUT /api/data/free")
          return setFreePrefs(store, await bodyOf(req))
            ? send(res, 200, {})
            : send(res, 400, { error: "bad-request" });
        // The app's language: what Boni writes on its own is in it (packages/store language.ts).
        if (route === "PUT /api/data/language")
          return setLanguage(store, (await bodyOf(req)).language)
            ? send(res, 200, {})
            : send(res, 400, { error: "bad-request" });
        // What the app counted of its own use (partsUsed.ts, D-199).
        if (route === "POST /api/data/uses")
          return takeUses(store, await bodyOf(req), now(), opts.agent.tz)
            ? send(res, 200, {})
            : send(res, 400, { error: "bad-request" });
        // The notice of each day of what was left undone (leftNotice.ts, task 331).
        if (route === "GET /api/data/left-notice" || route === "PUT /api/data/left-notice") {
          const zone = opts.agent.tz;
          if (route.startsWith("PUT") && !setLeftNotice(store, await bodyOf(req), now()))
            return send(res, 400, { error: "bad-request" });
          return send(res, 200, leftNoticeView(store, now(), zone));
        }
        // The places he gave a name to (places.ts, D-179): with the situations, and only on a device of his own.
        if (url.pathname.startsWith("/api/data/places")) {
          if (!SITUATIONS.on) return send(res, 404, { error: "not-found" });
          if (s.trust !== "personal") return send(res, 403, { error: "personal-device-only" });
          const id = params.id ?? "";
          const did =
            req.method === "GET"
              ? "ok"
              : req.method === "DELETE"
                ? forgetPlace(store, id)
                : id
                  ? renamePlace(store, id, await bodyOf(req))
                  : addPlace(store, await bodyOf(req));
          if (did === "bad") return send(res, 400, { error: "bad-request" });
          if (did === "gone") return send(res, 404, { error: "not-found" });
          if (did === "taken" || did === "near" || did === "full")
            return send(res, 409, { error: did });
          return send(res, 200, {
            ...(did === "ok" ? {} : { made: did.id }),
            ...placesView(store),
          });
        }
        // His situations (situations.ts, D-127): changed on a personal device, each sign told by the very device it is of.
        if (url.pathname.startsWith("/api/data/situations")) {
          const token = tokenOf(req) ?? "";
          const device = sessionOf(db, token)?.device;
          if (!device || !SITUATIONS.on) return send(res, 404, { error: "not-found" });
          if (s.trust !== "personal") return send(res, 403, { error: "personal-device-only" });
          if (route === "POST /api/data/situations/signs") {
            const { tz: zone, happening: has } = opts.agent;
            const read: ReadCalendar | undefined = has
              ? (...of) => has(s.user.id, ...of)
              : undefined;
            const o = { now: now(), zone, ...(read ? { read } : {}) };
            const r = await toldSign(store, device, await bodyOf(req), o);
            return r === "bad" ? send(res, 400, { error: "bad-request" }) : send(res, 200, r);
          }
          const id = params.id;
          const body = req.method === "POST" || req.method === "PUT" ? await bodyOf(req) : null;
          const said = (body as { now?: unknown } | null)?.now;
          const did =
            req.method === "GET"
              ? "ok"
              : req.method === "DELETE"
                ? removeSituation(store, id ?? "")
                  ? "ok"
                  : "gone"
                : !id
                  ? addSituation(store, device, body)
                  : said !== undefined && Object.keys(body as object).length === 1
                    ? await byHand(store, id, said, { now: now(), zone: opts.agent.tz })
                    : changeSituation(store, device, id, body);
          if (req.method === "DELETE" && did === "ok") {
            forgetBegun(store, now());
            tidyIntention(store, now());
            if (tidyHabits(store, now())) opts.agent.emit(s.user.id, "requests", {});
          }
          if (did === "bad") return send(res, 400, { error: "bad-request" });
          if (did === "gone") return send(res, 404, { error: "not-found" });
          if (did === "taken" || did === "full") return send(res, 409, { error: did });
          const signed = new Set(signedInDevices(db, s.user.id, token).map((d) => d.id));
          return send(res, 200, {
            ...(did === "ok" ? {} : { made: did.id }),
            ...situationsView(store, {
              me: device,
              now: now(),
              signedIn: (d) => signed.has(d),
              starts: (of) => startedByIt(store, of),
              calls: habitCounts(store),
            }),
          });
        }
        // Whether Boni may interrupt him, and what did not sound (intention.ts, D-171): his alone, to see too.
        if (url.pathname === "/api/data/intention") {
          if (!SITUATIONS.on) return send(res, 404, { error: "not-found" });
          if (s.trust !== "personal") return send(res, 403, { error: "personal-device-only" });
          if (req.method === "PUT") {
            const body = await bodyOf(req);
            const has = (key: string) => !!body && typeof body === "object" && key in body;
            // His answer to what Boni proposes of it (situationHabits.ts, D-180), whether the chat knows it, or what he sets.
            const answers = has("habit");
            const set = (answers ? answerHabit : has("chat") ? setChatKnows : setIntention)(
              store,
              body,
              now(),
            );
            if (set === "bad") return send(res, 400, { error: "bad-request" });
            if (set === "gone") return send(res, 404, { error: "not-found" });
            if (answers) opts.agent.emit(s.user.id, "requests", {});
            // What waited for this goes at once.
            void opts.agent.door.tick([s.user.id]);
          }
          return send(res, 200, { ...intentionView(store, now()), chat: chatKnows(store) });
        }
        // His phone ringing to ask him something (calls.ts, D-127): each by the very device of the session.
        if (url.pathname === "/api/data/calls" || url.pathname.startsWith("/api/data/calls/")) {
          const calls = opts.agent.calls;
          const device = sessionOf(db, tokenOf(req))?.device;
          if (!calls || !device) return send(res, 404, { error: "not-found" });
          const bad = () => send(res, 400, { error: "bad-request" });
          if (url.pathname.startsWith("/api/data/calls/trials")) {
            if (s.trust !== "personal") return send(res, 403, { error: "personal-device-only" });
            const sounds = opts.agent.trialSounds(s.user.id);
            if (route === "PUT /api/data/calls/trials/:id/sound") {
              const r = setTrialSound(
                store,
                sounds,
                device.id,
                params.id ?? "",
                await bodyOf(req),
                now(),
              );
              if (r === "gone") return send(res, 404, { error: "not-found" });
              return r === "bad" ? bad() : send(res, 200, { ok: true });
            }
            const set = setTrials(store, sounds, device.id, await bodyOf(req), now());
            return set === "bad" ? bad() : send(res, 200, { ok: true });
          }
          if (route === "PUT /api/data/calls") {
            const set = await calls.set(s.user.id, device, await bodyOf(req));
            if (set === "bad") return bad();
            if (set === "no-phone") return send(res, 409, { error: "no-phone" });
          }
          const id = params.id;
          if (!id) return send(res, 200, calls.view(s.user.id, device));
          if (route.startsWith("GET")) return send(res, 200, calls.open(s.user.id, device, id));
          const said = await bodyOf(req);
          const r = route.endsWith("/answer")
            ? await calls.answer(s.user.id, device, id, said)
            : await calls.report(s.user.id, device, id, said);
          return r === "bad" ? bad() : send(res, 200, r);
        }
        // Who reads and writes each collection (F6): the automations and flows that name it, and who did in the last 30 days.
        if (route === "GET /api/data/usage")
          return send(
            res,
            200,
            usageOf(store, {
              now: now(),
              tz: opts.tz ?? "Europe/Madrid",
              mailType: mailType(),
            }),
          );
        if (route === "GET /api/data/tree") {
          const type = url.searchParams.get("type");
          return send(res, 200, type ? { notes: treeNotes(store, type) } : treeOf(store));
        }
        if (route === "GET /api/data/samples") return send(res, 200, { samples: samplesOf(store) });
        if (route === "POST /api/data/types") {
          const b = await bodyOf(req);
          const made =
            b.sample === undefined
              ? createCollection(store, b, s.device, columnsAsked(b))
              : addSample(store, b.sample, s.device);
          return send(res, 200, made);
        }
        // A route that runs its action as the owner's hand (`ROUTE_RUNS`): its answer, or null once refused by the policy.
        // What its area's code refuses is said whole, as that code says it (below); a code of the action's own, by `said`.
        const hand = async (
          name: string,
          args: (n: ReturnType<typeof argNames>) => Record<string, unknown>,
          said: Readonly<Record<string, string>> = {
            "unknown-type": "not-found",
            "unknown-field": "not-found",
            "bad-argument": "bad-body",
          },
        ): Promise<unknown> => {
          const names = argNames(store);
          const r = await runAction(name, args(names), {
            store,
            trust: s.trust,
            device: s.device,
            ...(opts.actions ? { registry: opts.actions } : {}),
          });
          if ("refused" in r) {
            send(res, 403, { error: "policy", rule: r.refused });
            return null;
          }
          if (!("error" in r)) return r.out;
          if (r.cause instanceof DataError) throw r.cause;
          throw new DataError(said[r.error] ?? r.error);
        };
        if (route === "DELETE /api/data/types/:type") {
          const done = await hand("schema.delete_type", (n) => ({
            type: n.type(params.type ?? ""),
          }));
          return done === null ? undefined : send(res, 200, {});
        }
        if (route === "PUT /api/data/types/:type/parent") {
          const { parent } = await bodyOf(req);
          const known = (id: unknown) => typeof id === "string" && argNames(store).type(id) === id;
          if (known(params.type) && parent !== null && !known(parent))
            throw new DataError("bad-body");
          const done = await hand("schema.move_type", (n) => ({
            type: n.type(params.type ?? ""),
            parent,
          }));
          return done === null ? undefined : send(res, 200, {});
        }
        if (route === "PUT /api/data/types/:type/name") {
          const { name } = await bodyOf(req);
          const done = await hand("schema.rename_type", (n) => ({
            type: n.type(params.type ?? ""),
            name,
          }));
          return done === null ? undefined : send(res, 200, {});
        }
        // A collection's columns, as Notion's properties (task 40).
        if (route === "POST /api/data/types/:type/fields")
          return send(res, 200, addColumn(store, params.type ?? "", await bodyOf(req), s.device));
        if (route === "PUT /api/data/types/:type/fields/:field")
          return send(
            res,
            200,
            changeColumn(store, params.type ?? "", params.field ?? "", await bodyOf(req), s.device),
          );
        if (route === "DELETE /api/data/types/:type/fields/:field") {
          const done = await hand("schema.remove_field", (n) => ({
            type: n.type(params.type ?? ""),
            field: n.field(params.type, params.field ?? ""),
          }));
          return done === null ? undefined : send(res, 200, {});
        }
        if (route === "POST /api/data/types/:type/fields/:field/restore") {
          const b = await bodyOf(req);
          restoreColumn(store, params.type ?? "", params.field ?? "", s.device, b.undo);
          return send(res, 200, {});
        }
        // The deleted columns, for «Papelera» (as `pages-trash` lists the pages).
        if (route === "GET /api/data/fields-trash")
          return send(res, 200, { fields: trashedColumns(store) });
        if (route === "PUT /api/data/rows/:id/type") {
          const { type } = await bodyOf(req);
          const done = await hand(
            "entities.move",
            (n) => ({ id: params.id, type: typeof type === "string" ? n.type(type) : type }),
            { "unknown-type": "bad-body", "bad-argument": "bad-body" },
          );
          if (done === null) return;
          const { left } = done as { left?: string[] };
          return send(res, 200, left ? { left } : {});
        }
        if (route === "PUT /api/data/types/:type/tree") {
          const b = await bodyOf(req);
          if (typeof b.notes !== "boolean") return send(res, 400, { error: "bad-request" });
          const done = await hand("schema.set_tree", (n) => ({
            type: n.type(params.type ?? ""),
            on: b.notes,
          }));
          return done === null ? undefined : send(res, 200, {});
        }
        if (route === "PUT /api/data/types/:type/quick") {
          // {on, label, skip}: what changes of it; `skip`, the columns not asked for, by id, null for those chosen by none.
          const b = await bodyOf(req);
          const { on, label, skip } = b;
          if (
            (on !== undefined && typeof on !== "boolean") ||
            (label !== undefined && typeof label !== "string") ||
            (skip !== undefined &&
              skip !== null &&
              (!Array.isArray(skip) || skip.some((x) => typeof x !== "string")))
          )
            return send(res, 400, { error: "bad-request" });
          const done = await hand(
            "schema.set_quick",
            (n) => ({
              type: n.type(params.type ?? ""),
              ...(on === undefined ? {} : { on }),
              ...(label === undefined ? {} : { name: label }),
              ...(skip === undefined
                ? {}
                : { skip: skip && (skip as string[]).map((f) => n.field(params.type, f)) }),
            }),
            { "unknown-type": "not-found" },
          );
          return done === null ? undefined : send(res, 200, {});
        }
        if (route === "PUT /api/data/types/:type/roles") {
          // {roles: {role: field id | null, done: {new: name}}, ticks: {all, look}}: the page's controls name fields by
          // id, the action by name.
          const b = await bodyOf(req);
          const raw = b.roles ?? (b.ticks === undefined ? null : {});
          if (!raw || typeof raw !== "object" || Array.isArray(raw))
            return send(res, 400, { error: "bad-request" });
          const fields = Object.entries(raw as Record<string, unknown>);
          const isNew = (r: string, f: unknown) => r === "done" && !!newBox(f);
          if (fields.some(([r, f]) => f !== null && typeof f !== "string" && !isNew(r, f)))
            return send(res, 400, { error: "bad-request" });
          const done = await hand(
            "schema.set_roles",
            (n) => ({
              type: n.type(params.type ?? ""),
              roles: Object.fromEntries(
                fields.map(([r, f]) => [
                  r,
                  f === null || typeof f === "object" ? f : n.field(params.type, String(f)),
                ]),
              ),
              ...(b.ticks === undefined ? {} : { ticks: b.ticks }),
            }),
            { "unknown-type": "not-found" },
          );
          if (done === null) return;
          return send(res, 200, { roles: rolesOf(store.schema(), params.type ?? "") });
        }
        if (route === "GET /api/data/types") {
          const mail = opts.agent?.mailTypeOf?.(s.user.id) ?? null;
          return send(res, 200, { types: typesShown(store, mail, sys()), seq: store.version() });
        }
        if (route === "GET /api/data/types/:type/rows") {
          const type = params.type ?? "";
          // «Eliminadas» of «Automatizaciones» (AU-191): its deleted automations, as rows of the same collection.
          if (type === SYS_AUTOMATIONS && url.searchParams.get("deleted") === "1")
            return send(res, 200, { rows: deletedAutomationRows(store), columns: {} });
          // Boni's own are among them from the first time he looks (AU-221), as on the map.
          if (type === SYS_AUTOMATIONS) opts.agent?.boniCurrent(s.user.id);
          // More rows than an answer holds: each says its `next`, the `after` of the one that follows.
          const after = url.searchParams.get("after");
          if (isSystemCollection(type))
            return send(res, 200, { ...listRows(store, type, sys(), after), columns: {} });
          // Read by another thread while the server answers the rest (DT-36); here when that one is not there.
          const read = await besideOf(res, () =>
            opts.reads?.ask(s.user.id, { read: "rows", type, after }),
          );
          const { ids, body } = read ? { ids: read.ids, body: null } : rowsRead(store, type, after);
          recordUserRead(store, s.device, "data.rows", type, ids, false, now());
          return read ? sendWritten(res, 200, read.json) : send(res, 200, body);
        }
        // The first rows of a view he saved, for a widget (viewFirst.ts, task 336): the device's timezone says the day.
        if (route === "GET /api/data/types/:type/views/:view") {
          const zone = url.searchParams.get("tz") ?? "UTC";
          if (!isZone(zone)) return send(res, 400, { error: "tz" });
          const got = viewFirst(store, params.type ?? "", params.view ?? "", {
            zone,
            today: dayToIso(todayIn(zone, now())),
            device: s.device,
            now: now(),
            had: url.searchParams.get("had"),
          });
          return got ? send(res, 200, got) : send(res, 404, { error: "view-gone" });
        }
        // What changed since in the collections a screen shows (task 211): asked every few seconds while it is open.
        if (route === "GET /api/data/changes") {
          const since = Number(url.searchParams.get("since") || Number.NaN);
          if (!Number.isInteger(since) || since < 0) return send(res, 400, { error: "since" });
          const types = (url.searchParams.get("types") ?? "").split(",").filter(Boolean);
          const got = changedRows(store, types.slice(0, 50), since);
          const shown = Object.entries(got.types).map(([type, c]) => {
            const ids = c.rows.map((r) => r.id);
            if (ids.length) recordUserRead(store, s.device, "data.rows", type, ids, false, now());
            return [type, { ...c, columns: systemColumns(store, ids) }];
          });
          // What the automations show in his pages is not in the version: its own mark, for a page back in front (AU-134).
          const mark = store.journal.pageShownMark();
          const theirs = opts.agent?.hasData ? sharedMark(db, opts.agent, s.user.id) : null;
          return send(res, 200, {
            ...got,
            types: Object.fromEntries(shown),
            // Nor are the automations' names, which the rows' columns say: another one when any may have changed.
            names: store.journal.automationNamesMark(),
            ...(mark === null ? {} : { shown: mark }),
            // Nor how his collections look: their views, widths and hidden properties (D-150).
            looks: looksMark(store),
            // Nor is what others share with him, which is in their stores (D-139).
            ...(theirs === null ? {} : { shared: theirs }),
          });
        }
        // What a device keeps to open and search without network (copy.ts, DT-43), in parts and compressed.
        if (route === "GET /api/data/copy") {
          // Only what this server does with what waits on the device, before it is sent (§11.6).
          if (url.searchParams.has("can"))
            return send(res, 200, { version: store.version(), can: COPY_CAN });
          const asked = copyAsked(url.searchParams);
          if (!asked) return send(res, 400, { error: "bad-request" });
          const ask = {
            read: "copy" as const,
            asked,
            who: {
              device: s.device,
              mailType: opts.agent?.mailTypeOf?.(s.user.id) ?? null,
              zone: opts.tz ?? "Europe/Madrid",
              external: externalsOf(s.user.id).map((c) => c.name),
            },
            gzip: String(req.headers["accept-encoding"] ?? "").includes("gzip"),
          };
          const read =
            (await besideOf(res, () => opts.reads?.ask(s.user.id, ask))) ?? readFor(store, ask);
          recordCopy(store, s.device, asked, read.records, now());
          return sendWritten(res, 200, read.json, {
            "cache-control": "no-store",
            ...(ask.gzip ? { "content-encoding": "gzip" } : {}),
          });
        }
        if (route === "POST /api/data/types/:type/rows" && params.type === SYS_AUTOMATIONS) {
          // «Nueva» in «Automatizaciones» makes one by its own route.
          throw new DataError("read-only");
        }
        if (route === "POST /api/data/types/:type/rows" && params.type === SYS_DATA) {
          // «Nuevo» in «Mis datos»: a collection (or a page), its row back.
          const b = (await bodyOf(req)) as { values?: unknown };
          const id = createMyData(store, b.values ?? {}, s.device);
          return send(res, 200, {
            row: myDataRowOf(sys(), id),
          });
        }
        if (route === "POST /api/data/types/:type/rows") {
          const b = (await bodyOf(req)) as Record<string, unknown>;
          // Made on the device, with its own id: once, however many times it is sent (DT-47).
          if (b.id !== undefined) {
            const made = makeRow(store, params.type ?? "", b, s.device, now());
            return send(res, 200, { ...(made ?? { row: null, gone: true }), seq: store.version() });
          }
          return send(res, 200, {
            // `copy`: a row's duplicate, named `title`.
            row:
              b.copy === undefined
                ? createRow(store, params.type ?? "", b.values ?? {}, s.device)
                : copyRow(store, params.type ?? "", b.copy, b.title, s.device),
            // Its number: what the device sent shows over its copy until the copy gets there (DT-45).
            seq: store.version(),
          });
        }
        if (route === "POST /api/data/blocks" || route === "POST /api/data/blocks/rows") {
          // A page's numbers and charts (blocks.ts), or the rows one of them counts; "today" in the server's
          // zone like the API v1.
          const zone = opts.tz ?? "Europe/Madrid";
          const o = {
            today: dayToIso(todayIn(zone, now())),
            zone,
            device: s.device,
            now: now(),
            sys,
          };
          const body = await bodyOf(req);
          return send(
            res,
            200,
            route.endsWith("/rows")
              ? {
                  ...blockRowsOf(store, body, o),
                  version: store.version(),
                  names: store.journal.automationNamesMark(),
                }
              : computeBlocks(store, body, o),
          );
        }
        // The records a mention `[[Título]]` of a note names (task 110).
        if (route === "GET /api/data/titled") {
          await titlesLearnt(store);
          return send(res, 200, titledRows(store, url.searchParams.get("title") ?? ""));
        }
        // What the records its mentions named are called now (task 341).
        if (route === "POST /api/data/named") {
          const body = await bodyOf(req);
          await titlesLearnt(store);
          return send(res, 200, namedNow(store, body));
        }
        // What «Buscar» (Ctrl+K) finds among the records and pages (task 169).
        if (route === "GET /api/data/search") {
          const q = url.searchParams.get("q") ?? "";
          const tz = url.searchParams.get("tz") ?? "";
          // An app from before says no zone, and shows only records.
          const events = isZone(tz) ? await outsideFound(s.user, q, tz, now()) : null;
          return send(res, 200, { ...foundRows(store, q, events?.records), ...events?.said });
        }
        // «Memoria» (memories.ts): what Boni remembers, by part, for him to correct, move or take out.
        if (route === "GET /api/data/memories")
          return send(res, 200, { memories: memoriesView(store) });
        if (route === "PUT /api/data/memories/:id")
          return send(res, 200, changeMemory(store, params.id ?? "", await bodyOf(req), s.device));
        if (route === "DELETE /api/data/memories/:id")
          return send(
            res,
            200,
            forgetMemory(store, params.id ?? "", Number(url.searchParams.get("version")), s.device),
          );
        if (route === "GET /api/data/rows/:id/related")
          return send(res, 200, {
            ...relatedTo(store, params.id ?? "", readShow(url.searchParams.get("show"))),
            // For what is open to follow what changes elsewhere (A-63).
            ...madeOf(store, relatedReads(store, params.id ?? "")),
          });
        if (route === "GET /api/data/rows/:id") {
          const row = getRow(store, params.id ?? "");
          recordUserRead(store, s.device, "data.row", row.type, [row.id], true, now());
          return send(res, 200, { row, columns: systemColumns(store, [row.id])[row.id] });
        }
        // The audit (audit.ts): who did and saw what, a row's history, storage, and which reads are kept.
        if (route === "GET /api/data/audit/summary")
          return send(res, 200, auditSummary(store, url, now()));
        if (route === "GET /api/data/audit/actions")
          return send(res, 200, auditActions(store, url));
        if (route === "POST /api/data/audit/undo") {
          const b = await bodyOf(req);
          const from = store.version();
          const n = undoHand(store, s.device, b);
          if (n === null) return send(res, 409, { error: "cannot-undo" });
          // What each record is left as, for the device's copy (DT-45), to the app that asks for it.
          if (b.rows !== true) return send(res, 200, { undone: n });
          const ids = store.changesSince(from).entities.map((e) => e.entity.id);
          const rows = writtenIn(store, ids, madeSince(store, from));
          return send(res, 200, { undone: n, rows, seq: store.version() });
        }
        if (route === "GET /api/data/audit/undo-by") {
          const since = Number(url.searchParams.get("since") ?? Number.NaN);
          return Number.isInteger(since) && since >= 0
            ? send(res, 200, undoByActors(store, since))
            : send(res, 400, { error: "bad-request" });
        }
        if (route === "POST /api/data/audit/undo-by") {
          const { agent } = opts;
          const r = undoBy(store, s.device, await bodyOf(req), now(), (run, into) => {
            agent.undoKept(s.user.id, run, into);
          });
          return "error" in r
            ? send(res, r.error === "cannot-undo" ? 409 : 400, r)
            : send(res, 200, r);
        }
        if (route === "GET /api/data/audit/actions/:seq") {
          const a = auditAction(store, Number(params.seq));
          return a ? send(res, 200, a) : send(res, 404, { error: "not-found" });
        }
        if (route === "GET /api/data/audit/rows/:id") {
          const was = url.searchParams.get("was");
          const a =
            was === null
              ? auditRow(store, params.id ?? "")
              : auditRowWas(store, params.id ?? "", Number(was));
          return a ? send(res, 200, a) : send(res, 404, { error: "not-found" });
        }
        if (route === "GET /api/data/audit/verify") {
          beside.add(res);
          return send(res, 200, await (reads as ReadThreads).verify(s.user.id));
        }
        if (route === "GET /api/data/audit/storage")
          return send(res, 200, await auditStorage(store));
        if (route === "GET /api/data/audit/settings") return send(res, 200, auditSettings(store));
        if (route === "PUT /api/data/audit/settings") {
          const r = setAuditSettings(store, await bodyOf(req));
          return r ? send(res, 200, r) : send(res, 400, { error: "bad-request" });
        }
        // A row of an automation (AU-62): «Eliminar» and its Undo; it changes in its editor.
        if (automationRowTarget(params.id ?? "") !== null) {
          const id = params.id ?? "";
          if (route === "PUT /api/data/rows/:id") throw new DataError("read-only");
          if (
            route === "DELETE /api/data/rows/:id" ||
            route === "POST /api/data/rows/:id/restore"
          ) {
            deleteAutomationRow(store, id, route === "DELETE /api/data/rows/:id");
            return send(res, 200, {});
          }
        }
        // A row of «Mis datos» is a collection or a page: what changes in it is done to that (myData.ts).
        if (dataRowTarget(params.id ?? "") !== null) {
          const id = params.id ?? "";
          if (route === "PUT /api/data/rows/:id") {
            const b = (await bodyOf(req)) as { values?: unknown };
            updateMyData(store, id, b.values, s.device);
            return send(res, 200, {
              row: myDataRowOf(sys(), id),
            });
          }
          if (route === "DELETE /api/data/rows/:id") {
            deleteMyData(store, id, s.device);
            return send(res, 200, {});
          }
          if (route === "POST /api/data/rows/:id/restore") {
            restoreMyData(store, id, s.device);
            return send(res, 200, {});
          }
        }
        if (route === "PUT /api/data/rows/:id") {
          const b = await bodyOf(req);
          const id = params.id ?? "";
          if (inTrash(store, id))
            return send(res, 410, { error: "deleted", ...collectionGone(store, id) });
          // Written without network: what does not clash goes in, and the rest is told or waits in the Bandeja (DT-48).
          if (b.offer === true)
            return send(res, 200, {
              ...offerRow(store, id, b, s.device, now()),
              seq: store.version(),
            });
          // Written with columns in sight that are others now: it goes by what it said, as what was written without
          // network.
          if (columnsMoved(store, id, b, s.device)) throw new DataError("columns-changed");
          const from = store.version();
          const row = putRow(store, id, b, s.device, now());
          return send(res, 200, { row, seq: store.version(), own: madeSince(store, from) });
        }
        if (route === "DELETE /api/data/rows/:id") {
          const q = url.searchParams;
          const seen = q.get("seen");
          // Deleted without network: only what nobody changed since (DT-48).
          if (seen !== null) {
            if (!/^\d{1,15}$/.test(seen)) return send(res, 400, { error: "bad-request" });
            const own = (q.get("own") ?? "").split(",").filter(Boolean).map(Number);
            const drop = {
              seen: Number(seen),
              mark: q.get("mark") ?? "",
              own,
              entry: q.get("entry") ?? "",
            };
            const done = dropRow(store, params.id ?? "", drop, s.device, now());
            return send(res, 200, { ...done, seq: store.version() });
          }
          const from = store.version();
          putInTrash(store, params.id ?? "", s.device, q.get("entry"), now());
          return send(res, 200, { seq: store.version(), own: madeSince(store, from) });
        }
        if (route === "POST /api/data/rows/:id/restore") {
          const { over } = await bodyOf(req);
          if (purged(store, params.id ?? "")) return send(res, 404, { error: "purged" });
          const id = params.id ?? "";
          const from = store.version();
          const back = takeDropBack(store, id, over, s.device);
          // Whole, for the device's copy, that may have seen it go (DT-45).
          const now = store.get(id)?.entity;
          const row = now && {
            id,
            type: now.type,
            values: now.values,
            created: now.created,
            updated: now.updated,
            body: now.body ?? "",
          };
          const own = madeSince(store, from);
          return send(res, 200, { ...back, row, seq: store.version(), own });
        }
        if (route === "PUT /api/data/types/:type/row-ui") {
          const r = setRowUi(store, params.type ?? "", await bodyOf(req));
          return "error" in r ? send(res, r.status, { error: r.error }) : send(res, 200, r);
        }
        if (route === "PUT /api/data/types/:type/protection") {
          const r = setProtection(store, params.type ?? "", await bodyOf(req), s.device);
          return "error" in r ? send(res, r.status, { error: r.error }) : send(res, 200, r);
        }
        if (
          route === "POST /api/data/types/:type/rules" ||
          route === "PUT /api/data/rules/:id" ||
          route === "DELETE /api/data/rules/:id"
        ) {
          const r = setRule(
            store,
            route.startsWith("POST") ? { type: params.type } : { ruleId: params.id },
            await bodyOf(req),
            s.device,
            route.startsWith("DELETE"),
          );
          return "error" in r ? send(res, r.status, { error: r.error }) : send(res, 200, r);
        }
        // How many pages show these files, asked before they are deleted (trash.ts).
        if (route === "POST /api/data/files/uses")
          return send(res, 200, fileUses(store, (await bodyOf(req)).ids));
        // A file dropped on Boni's window, streamed as it arrives (drops.ts, A-24); its name in the query, and the
        // collection of files it is added to when it is one's «Nuevo» or was dropped on its table.
        if (route === "POST /api/data/files/upload") {
          const q = url.searchParams;
          const r = await receiveDrop(store, req, q.get("name"), s.device, now(), {
            into: q.get("into"),
            values: q.get("values"),
            id: q.get("id"),
          });
          // What was not read of a refused file is not waited for: the connection closes with the answer.
          if ("error" in r && !req.complete) res.setHeader("connection", "close");
          return "error" in r ? send(res, r.status, { error: r.error }) : send(res, 200, r);
        }
        // A file pasted or dropped into a page: kept as a row of a collection that holds files.
        if (route === "POST /api/data/files") {
          const r = addFile(store, await bodyOf(req), s.device);
          return "error" in r
            ? send(res, r.status, { error: r.error, options: r.options })
            : send(res, 200, r);
        }
        // An image a note shows in its text, as data any host's transport carries (text).
        if (route === "GET /api/data/files/:sha/inline") {
          const f = fileInline(store, params.sha ?? "");
          if (!f) return send(res, 404, { error: "not-found" });
          // Kept by the device (problem 165), unless its collection's reads are recorded: then each one is asked here.
          const recorded = recordFileRead(store, s.device, params.sha ?? "", now());
          return recorded ? send(res, 200, f) : send(res, 200, f, KEPT);
        }
        // Sent a part at a time: a dropped file may be 1 GB (A-24).
        if (route === "GET /api/data/files/:sha") {
          const sha = params.sha ?? "";
          const f = store.fileInfo(sha);
          if (!f) return send(res, 404, { error: "not-found" });
          recordFileRead(store, s.device, sha, now());
          return sendFileChunks(res, f.mime, f.size, store.fileChunks(sha));
        }
      } catch (e) {
        if (e instanceof RowChanged)
          return send(res, 409, { error: e.code, fields: e.fields, row: e.row });
        if (
          e instanceof DataError &&
          e.code === "not-found" &&
          (route === "GET /api/data/rows/:id" || route === "PUT /api/data/rows/:id")
        )
          return send(res, 404, missing(store, params.id ?? ""));
        if (e instanceof DataError)
          return send(res, STATUS[e.code] ?? (CONFLICTS.has(e.code) ? 409 : 400), {
            error: e.code,
            ...e.detail,
          });
        if (e instanceof BlocksError) return send(res, 400, { error: e.code });
        throw e;
      }
    }
    if (
      route.startsWith("GET /api/pages") ||
      route.startsWith("POST /api/pages") ||
      route.startsWith("PUT /api/pages") ||
      route.startsWith("DELETE /api/pages")
    ) {
      // The user's pages (pages.ts, docs/extensiones.md 6): any device of the account reads them; only a
      // personal one changes them.
      const s = sessionUser(db, tokenOf(req));
      if (!s) return send(res, 401, { error: "unauthorized" });
      if (!opts.agent?.hasData) return send(res, 503, { error: "no-store" });
      const store = opts.agent.store(s.user.id);
      const id = params.id ?? "";
      if (route === "GET /api/pages") {
        seedFromV1(store, v1store, s.user.id);
        seedTemplates(store);
        return send(res, 200, { pages: listPages(store) });
      }
      if (route === "GET /api/pages-trash") return send(res, 200, { pages: listTrash(store) });
      // «Papelera» whole (trash.ts): the rows too from a personal device, which is the one that reads them.
      if (route === "GET /api/pages-trash/all") {
        try {
          const before = url.searchParams.get("before");
          const mine = s.trust === "personal";
          // `purge`: this server deletes for good (D-73). The app offers it only where it is said.
          return send(res, 200, {
            ...trashOf(store, { rows: mine, before }),
            ...(mine && !s.scope ? { purge: true } : {}),
          });
        } catch (e) {
          if (e instanceof DataError) return send(res, 400, { error: e.code });
          throw e;
        }
      }
      if (route === "GET /api/pages/:id") {
        const p = getPage(store, id);
        return p ? send(res, 200, { page: p }) : send(res, 404, missing(store, id));
      }
      // What automations showed in its blocks (F17): rows of his, so only a personal device reads them.
      if (s.trust !== "personal") return send(res, 403, { error: "personal-device-only" });
      if (route === "GET /api/pages/:id/shown")
        return getPage(store, id)
          ? send(res, 200, shownOn(store, id))
          : send(res, 404, missing(store, id));
      // The automations its blocks take their data from, run now only to read (AU-135).
      if (route === "POST /api/pages/:id/feed") {
        const { blocks } = (await bodyOf(req)) as { blocks?: unknown };
        const hand = { device: s.device, now: Date.now(), trust: s.trust, zone: opts.agent.tz };
        const only = Array.isArray(blocks) ? blocks.map(String) : undefined;
        const fed = await feedPage(store, id, hand, undefined, only);
        return fed ? send(res, 200, fed) : send(res, 404, missing(store, id));
      }
      if (route === "DELETE /api/pages/:id/shown/:block")
        return store.journal.dropPageShown(id, params.block ?? "")
          ? send(res, 200, {})
          : send(res, 404, { error: "not-found" });
      if (route === "DELETE /api/pages-trash" || route === "DELETE /api/pages-trash/:id") {
        // A token given to an assistant for some of its tools is no hand of the user's.
        if (s.scope) return send(res, 403, { error: "personal-device-only" });
        try {
          if (route === "DELETE /api/pages-trash/:id") {
            purgeOne(store, id, s.device);
            return send(res, 200, { purged: 1 });
          }
          const until = url.searchParams.get("until");
          return send(res, 200, { purged: await emptyTrash(store, until, s.device) });
        } catch (e) {
          if (!(e instanceof DataError)) throw e;
          const status = e.code === "not-found" ? 404 : e.code === "conflict" ? 409 : 400;
          return send(res, status, { error: e.code });
        }
      }
      try {
        if (route === "POST /api/pages") {
          const b = await bodyOf(req);
          const page = createPage(store, b, s.device, b.id);
          return send(res, 200, { page, seq: store.version() });
        }
        if (route === "PUT /api/pages/:id" && inTrash(store, id))
          return send(res, 410, { error: "deleted" });
        if (route === "PUT /api/pages/:id") {
          const page = updatePage(store, id, await bodyOf(req), s.device);
          return send(res, 200, { page, seq: store.version() });
        }
        if (route === "POST /api/pages/:id/restore" && purged(store, id))
          return send(res, 404, { error: "purged" });
        if (route === "POST /api/pages/:id/restore")
          return send(res, 200, {
            page: restorePage(store, id, s.device),
            seq: store.version(),
          });
        if (route === "POST /api/pages/:id/copy")
          return send(res, 200, { ids: copyPage(store, id, s.device) });
        if (route === "DELETE /api/pages/:id") {
          const r = await runAction(
            "pages.delete",
            { page: id },
            {
              store,
              trust: s.trust,
              device: s.device,
              ...(opts.actions ? { registry: opts.actions } : {}),
            },
          );
          if ("refused" in r) return send(res, 403, { error: "policy", rule: r.refused });
          if ("error" in r) throw r.cause ?? new PageError("not-found");
          return send(res, 200, { seq: store.version() });
        }
      } catch (e) {
        if (e instanceof PageError && e.code === "not-found" && route === "PUT /api/pages/:id")
          return send(res, 404, missing(store, id));
        if (e instanceof PageError)
          return send(res, STATUS[e.code] ?? (CONFLICTS.has(e.code) ? 409 : 400), {
            error: e.code,
            // A save made on an older version: the page as it is now, for the app to merge with (task 209).
            ...(e.code === "stale" ? { page: getPage(store, id) } : {}),
          });
        throw e;
      }
    }
    if (
      route === "GET /api/views" ||
      route === "POST /api/views" ||
      route === "POST /api/views/:id/tab" ||
      route === "POST /api/views/calc" ||
      route === "PUT /api/views/:id" ||
      route === "GET /api/views/:id" ||
      route === "DELETE /api/views/:id" ||
      route === "POST /api/views/:id/restore"
    ) {
      // The views he built (ownViews.ts, docs/vistas.md): read by any device of the account, saved by a personal one's hand.
      const s = sessionUser(db, tokenOf(req));
      if (!s) return send(res, 401, { error: "unauthorized" });
      if (!opts.agent?.hasData) return send(res, 503, { error: "no-store" });
      const store = opts.agent.store(s.user.id);
      if (route === "GET /api/views") {
        const uses = viewUses(store);
        const views = listViews(store).map((v) => ({ ...v, uses: uses.get(v.id)?.length ?? 0 }));
        return send(res, 200, { views });
      }
      // Any device that shows his rows: it is given the values it shows, and reads nothing (ownCalcs.ts).
      if (route === "POST /api/views/calc" && !s.scope)
        try {
          return send(res, 200, await calculate(store, await bodyOf(req), sandboxBox()));
        } catch (e) {
          if (!(e instanceof CalcError)) throw e;
          return send(res, e.code === "bad-body" ? 400 : 503, { error: e.code });
        }
      if (s.trust !== "personal" || s.scope)
        return send(res, 403, { error: "personal-device-only" });
      const id = params.id ?? "";
      const body = route.startsWith("GET ") || route.startsWith("DELETE ") ? {} : await bodyOf(req);
      try {
        if (route === "GET /api/views/:id") return send(res, 200, viewDetail(store, id));
        if (route === "DELETE /api/views/:id") {
          removeView(store, id, url.searchParams.get("base"), s.device);
          return send(res, 200, { ok: true });
        }
        if (route === "POST /api/views/:id/restore" && purged(store, id))
          return send(res, 404, { error: "purged" });
        if (route === "POST /api/views/:id/restore")
          return send(res, 200, { view: restoreView(store, id, s.device) });
        if (route === "POST /api/views") return send(res, 200, createView(store, body, s.device));
        if (route === "PUT /api/views/:id")
          return send(res, 200, updateView(store, id, body, s.device));
        return send(res, 200, placeView(store, id, body));
      } catch (e) {
        if (!(e instanceof ViewError)) throw e;
        const status = STATUS[e.code] ?? (VIEW_CONFLICTS.has(e.code) ? 409 : 400);
        return send(res, status, {
          error: e.code,
          // Changed elsewhere since he saw it: as it is now.
          ...(e.code === "stale" ? { view: getView(store, id) } : {}),
        });
      }
    }
    if (
      route === "GET /api/mail" ||
      route === "PUT /api/mail" ||
      route === "POST /api/mail/check" ||
      route === "POST /api/mail/reread" ||
      route === "GET /api/mail/guide" ||
      route === "PUT /api/mail/guide" ||
      route === "GET /api/mail/authserv" ||
      route === "PUT /api/mail/authserv" ||
      route === "POST /api/mail/review" ||
      route === "POST /api/mail/suggestion" ||
      route === "POST /api/mail/propose" ||
      route === "POST /api/mail/forget" ||
      route === "GET /api/mail/webmail/:id"
    ) {
      // The account's mailbox (mail.ts), from a personal device only; the password never comes back.
      const s = sessionUser(db, tokenOf(req));
      if (!s) return send(res, 401, { error: "unauthorized" });
      if (s.trust !== "personal") return send(res, 403, { error: "personal-device-only" });
      const mails = opts.mails;
      if (!mails || !opts.agent?.hasData) return send(res, 503, { error: "no-store" });
      const id = s.user.id;
      if (route === "GET /api/mail") return send(res, 200, { mail: mails.view(id) });
      // Where a mail opens in its webmail (task 68): Gmail's own address of it, in its account.
      if (route === "GET /api/mail/webmail/:id") {
        try {
          return send(res, 200, { url: await mails.webmail(id, params.id ?? "") });
        } catch (e) {
          if (e instanceof MailError)
            return send(res, e.code === "not-found" ? 404 : 409, { error: e.code });
          throw e;
        }
      }
      if (route === "POST /api/mail/forget") {
        mails.forget(id);
        return send(res, 200, { mail: null });
      }
      // A route that runs its action as the owner's hand (`ROUTE_RUNS`): what it answers, or null once refused, with the
      // status each code always had here.
      const account = opts.agent.store(id);
      const hand = async (
        name: string,
        args: Record<string, unknown> = {},
        statuses: Readonly<Record<string, number>> = { "not-configured": 404 },
      ): Promise<unknown> => {
        const r = await runAction(name, args, {
          store: account,
          trust: s.trust,
          device: s.device,
          service: { mails, account: id, run: "", inFlow: false } satisfies Partial<MailService>,
          ...(opts.actions ? { registry: opts.actions } : {}),
        });
        if ("out" in r) return r.out;
        if ("refused" in r) send(res, 403, { error: "policy", rule: r.refused });
        else send(res, statuses[r.error] ?? 409, { error: r.error });
        return null;
      };
      if (route === "POST /api/mail/check") {
        const done = await hand("connectors.mail_check");
        return done === null ? undefined : send(res, 200, { mail: mails.view(id) });
      }
      if (route === "GET /api/mail/guide") return send(res, 200, { guide: mails.guide(id) });
      // «Autenticación» (AU-250): the servers his mail shows, and the one he trusts; only his hand sets it.
      if (route === "GET /api/mail/authserv") {
        const a = mails.authserv(id);
        return a ? send(res, 200, a) : send(res, 404, { error: "not-configured" });
      }
      if (route === "PUT /api/mail/authserv") {
        try {
          const b = (await bodyOf(req)) as { id?: unknown } | null;
          return send(res, 200, mails.setAuthserv(id, b?.id ?? null));
        } catch (e) {
          if (e instanceof MailError)
            return send(res, e.code === "not-configured" ? 404 : 400, { error: e.code });
          throw e;
        }
      }
      // Once «Leer correo» is an automation, where it creates and its guide are its steps' (AU-249): what a screen from
      // before sends would be kept where nothing reads it, so it is refused, never taken in silence (task 366).
      const inSteps = () => mails.readingCollections(id) !== null;
      if (route === "PUT /api/mail/guide") {
        try {
          const b = await bodyOf(req);
          if (inSteps()) return send(res, 409, { error: "mail-automation" });
          return send(res, 200, { guide: mails.saveGuide(id, b) });
        } catch (e) {
          if (e instanceof MailError) return send(res, 400, { error: e.code });
          throw e;
        }
      }
      if (route === "POST /api/mail/review") {
        const done = await hand("connectors.mail_review");
        return done === null ? undefined : send(res, 200, { mail: mails.view(id) });
      }
      if (route === "POST /api/mail/suggestion") {
        const b = await bodyOf(req);
        if (b.accept === true && inSteps()) return send(res, 409, { error: "mail-automation" });
        try {
          const guide = mails.answerSuggestion(
            id,
            String(b.id ?? ""),
            b.accept === true,
            b.changed === true,
          );
          return send(res, 200, { guide, mail: mails.view(id) });
        } catch (e) {
          if (e instanceof MailError) return send(res, 409, { error: e.code });
          throw e;
        }
      }
      if (route === "POST /api/mail/propose") {
        const b = await bodyOf(req);
        // Task 54: what happened («proposals» made; «already» waiting; «decided» taken), and again on demand.
        const done = await hand(
          "connectors.mail_propose",
          { id: String(b.id ?? ""), again: b.again === true },
          { "not-found": 404, "agent-off": 503 },
        );
        return done === null ? undefined : send(res, 200, done);
      }
      if (route === "POST /api/mail/reread") {
        const b = await bodyOf(req);
        const said = typeof b.days === "number" && Number.isFinite(b.days) ? b.days : 7;
        // As many as the app offers and the action takes.
        const days = Math.max(1, Math.min(Math.round(said), 30));
        const done = await hand("connectors.mail_reread", { days });
        return done === null ? undefined : send(res, 200, done);
      }
      try {
        const b = await bodyOf(req);
        if (Array.isArray(b.collections) && inSteps())
          return send(res, 409, { error: "mail-automation" });
        const mail = await mails.save(
          id,
          {
            ...(typeof b.host === "string" ? { host: b.host } : {}),
            ...(typeof b.port === "number" ? { port: b.port } : {}),
            ...(typeof b.user === "string" ? { user: b.user } : {}),
            ...(typeof b.password === "string" && b.password ? { password: b.password } : {}),
            ...(typeof b.folder === "string" ? { folder: b.folder } : {}),
            ...(Array.isArray(b.collections) ? { collections: b.collections as string[] } : {}),
            ...(typeof b.on === "boolean" ? { on: b.on } : {}),
          },
          () => stillIn(req),
        );
        if (mail.on) void mails.check(id);
        return send(res, 200, { mail });
      } catch (e) {
        if (e instanceof MailError) return send(res, 400, { error: e.code });
        throw e;
      }
    }
    if (route === "GET /api/export") {
      // Everything of the account in one zip (docs/nucleo.md 9.3), from a personal device only.
      const s = sessionUser(db, tokenOf(req));
      if (!s) return send(res, 401, { error: "unauthorized" });
      if (s.trust !== "personal") return send(res, 403, { error: "personal-device-only" });
      if (!opts.agent?.hasData) return send(res, 503, { error: "no-store" });
      // Made by another thread, which reads the whole store (DT-36), and sent as it is made at the client's pace (the
      // attachments alone are more than the container's memory: never the whole zip at once).
      beside.add(res);
      return (reads as ReadThreads).sendExport(
        s.user.id,
        {
          views: { charts: v1store.charts(s.user.id), shortcuts: v1store.shortcuts(s.user.id) },
          log: url.searchParams.get("log") === "1",
        },
        res,
        () =>
          res.writeHead(200, {
            ...CORS,
            ...SAFE,
            "content-type": "application/zip",
            "content-disposition": `attachment; filename="boni-${dayToIso(todayIn(opts.tz ?? "Europe/Madrid"))}.zip"`,
            "cache-control": "no-store",
          }),
      );
    }
    if (route === "GET /api/backups" || route === "GET /api/backups/part") {
      // The account's sealed copies, to be kept on another computer (D-115), from a personal device only.
      const s = sessionUser(db, tokenOf(req));
      if (!s) return send(res, 401, { error: "unauthorized" });
      if (s.trust !== "personal") return send(res, 403, { error: "personal-device-only" });
      if (!opts.copies) return send(res, 503, { error: "no-copies" });
      const leave = opts.copies.enter();
      if (!leave) return send(res, 429, { error: "too-many" });
      res.once("close", leave);
      if (route === "GET /api/backups") return send(res, 200, await opts.copies.list(s.user.id));
      const from = Number(url.searchParams.get("from") ?? 0);
      const p = await opts.copies.part(s.user.id, url.searchParams.get("name") ?? "", from);
      if (!p) return send(res, 404, { error: "not-found" });
      res.writeHead(200, {
        ...CORS,
        ...SAFE,
        "content-type": "application/octet-stream",
        "content-length": p.bytes.length,
        "cache-control": "no-store",
        "x-boni-size": p.size,
        "x-boni-made": p.made,
        "x-boni-sha256": p.sha256,
      });
      // Whoever stops reading half way (a computer that went to sleep) does not keep its place.
      res.setTimeout(COPY_IDLE_MS, () => res.destroy());
      return void res.end(p.bytes);
    }
    if (route === "POST /api/login") {
      const b = await bodyOf(req);
      const name = String(b.user ?? "").slice(0, 64);
      const from = clientAddress(
        req.socket.remoteAddress,
        header(req, "x-forwarded-for"),
        opts.trustedProxies,
      );
      const guard = guards[listener];
      if (!guard.allow(name, from)) {
        console.warn(`login refused (too many attempts): ${JSON.stringify(name)} from ${from}`);
        res.setHeader("retry-after", "900");
        return send(res, 429, { error: "too-many" });
      }
      const r = login(
        db,
        name,
        String(b.password ?? ""),
        String(b.device ?? ""),
        listener,
        "calendar",
      );
      if (!r) {
        console.warn(`login failed: ${JSON.stringify(name)} from ${from}`);
        guard.failed(name, from);
        return send(res, 401, { error: "bad-login" });
      }
      guard.succeeded(name);
      return send(res, 200, { token: r.token, user: { name: r.user.name } });
    }
    const user = authed(req, res);
    if (!user) return;
    const calendar = calendarOf(user);
    const hasStore = !!opts.agent?.hasData;
    /** Whether it keeps none for sure: a store that does not open now is an error, not an account with none. */
    const keepsNone = () => calendarDefs((opts.agent as AgentHost).store(user.id)).length === 0;
    // Boni Calendar's own routes that run their action itself (`ROUTE_RUNS`): what it answers, or the answer each
    // refusal always had here (the calendar's codes, never the action's words).
    const calendarAction = async (
      who: { id: number },
      name: string,
      args: (n: ReturnType<typeof argNames>) => Record<string, unknown>,
    ): Promise<{ out: unknown } | { status: void }> => {
      const s = sessionUser(db, tokenOf(req));
      const store = (opts.agent as NonNullable<typeof opts.agent>).store(who.id);
      if (!s) return { status: send(res, 401, { error: "unauthorized" }) };
      const r = await runAction(name, args(argNames(store)), {
        store,
        trust: s.trust,
        device: s.device,
        ...(opts.actions ? { registry: opts.actions } : {}),
      });
      if ("refused" in r) return { status: send(res, 403, { error: "policy", rule: r.refused }) };
      if ("error" in r) {
        // As before: a collection that is no calendar's, a field it cannot be split by, a colour that is none.
        const [status, error] =
          r.error === "not-a-candidate" || r.error === "unknown-type"
            ? [409, "not-a-candidate"]
            : r.error === "bad-field" || r.error === "unknown-field"
              ? [400, "bad-field"]
              : r.error === "bad-color" || r.error === "no-such-calendar"
                ? [404, "no-such-calendar"]
                : [400, r.error];
        return { status: send(res, status, { error }) };
      }
      // The one it adds may be the account's first.
      (calendar ?? calendarOf(who))?.changed();
      return r;
    };
    // The account's own, with a calendar or none (D-23, task 338): its session, its devices' addresses, its preferences
    // and external calendars with their reminders, and the way to its first calendar.
    switch (route) {
      case "POST /api/logout":
        logout(db, tokenOf(req) ?? "");
        return send(res, 200, {});
      case "GET /api/me":
        return send(res, 200, { user: { name: user.name }, write: writable });
      case "GET /api/account":
        return send(res, 200, accountForDevices(readAccount(db, key, user.id)));
      case "PUT /api/account/prefs": {
        const sent = validPrefs((await bodyOf(req)).prefs);
        if (!sent) return send(res, 400, { error: "bad-request" });
        const was = readAccount(db, key, user.id).prefs;
        const prefs = keepReminderPrefs(sent, was);
        const updated = savePrefs(db, user.id, prefs);
        accountChanged(user.id, updated);
        // Its calendars carry them (`withReminders`): the devices take their definitions again.
        if (!isDeepStrictEqual(remindersForAll(was), remindersForAll(prefs))) calendar?.retell();
        return send(res, 200, { updated });
      }
      case "PUT /api/account/externals": {
        const list = validExternals((await bodyOf(req)).externals);
        if (!list) return send(res, 400, { error: "bad-request" });
        const updated = saveExternals(db, key, user.id, list);
        feeds.keepOnly(
          user.id,
          list.map((c) => c.id),
        );
        accountChanged(user.id, updated);
        return send(res, 200, { updated });
      }
      case "GET /api/external": {
        const id = url.searchParams.get("id");
        const cal = readAccount(db, key, user.id).externals.find((c) => c.id === id);
        if (!cal) return send(res, 404, { error: "not-found" });
        try {
          const t0 = Date.now();
          const copy = await feeds.get(user.id, cal.id, cal.url, url.searchParams.has("fresh"));
          // Downloaded now (not the copy of a few minutes ago): said, so the log answers when a change took long.
          if (copy.at >= t0)
            console.log(
              `external ${cal.id}: ${Math.round(copy.text.length / 1024)} KB in ${Date.now() - t0} ms`,
            );
          return send(res, 200, copy);
        } catch (e) {
          // A device with none of its own gets the last good one; asked for a fresh one, it is told what failed.
          const kept = url.searchParams.has("fresh") ? null : feeds.peek(user.id, cal.id, cal.url);
          if (kept) return send(res, 200, kept);
          return send(res, 502, {
            error: "feed",
            message: e instanceof Error ? e.message : String(e),
          });
        }
      }
      case "GET /api/collections/candidates":
        if (!hasStore) break;
        return send(res, 200, candidatesIn((opts.agent as AgentHost).store(user.id)));
      case "POST /api/collections/add": {
        if (!hasStore) break;
        if (!writable) return send(res, 403, { error: "read-only" });
        const b = await bodyOf(req);
        if (typeof b.type !== "string") return send(res, 400, { error: "bad-request" });
        // With no day chosen yet, which of its dates it goes by (D-173).
        const { day } = b;
        if (day !== undefined && typeof day !== "string")
          return send(res, 400, { error: "bad-request" });
        const r = await calendarAction(user, "calendars.add", (n) => ({
          type: n.type(b.type as string),
          ...(day === undefined ? {} : { day: n.field(b.type as string, day) }),
        }));
        if (!("out" in r)) return r.status;
        return send(res, 200, { id: (r.out as { id: string }).id });
      }
      case "GET /api/reminders": {
        if (!hasStore) break;
        // Its phone keeps the reminders it has.
        if (!calendar && !keepsNone()) return send(res, 503, { error: "no-store" });
        const q = url.searchParams;
        const tz = q.get("tz") ?? "UTC";
        try {
          new Intl.DateTimeFormat("en", { timeZone: tz });
        } catch {
          return send(res, 400, { error: "tz" });
        }
        const hours = Math.min(14 * 24, Math.max(1, Number(q.get("hours")) || 7 * 24));
        const notices = await noticesOfAccount(
          calendar,
          readAccount(db, key, user.id),
          feeds,
          user.id,
          {
            tz,
            hours,
            locale: q.get("locale") === "en" ? "en" : "es",
            h24: q.get("h24") !== "0",
          },
        );
        return send(res, 200, { notices });
      }
      case "GET /api/push":
        // Boni's app receives its notices by itself with this (D-114); null, another app of the phone brings them.
        if (!push) return send(res, 404, { error: "no-push" });
        return send(res, 200, { own: push.own() });
      case "PUT /api/push": {
        const b = await bodyOf(req);
        const endpoint = String(b.endpoint ?? "");
        if (!push) return send(res, 404, { error: "no-push" });
        if (!push.allowed(endpoint)) return send(res, 400, { error: "push-host" });
        // Boni's app, for notices: only with the keys its device made, so a notice never travels in the clear.
        if (b.for === "notices" && !validKeys(b.keys))
          return send(res, 400, { error: "push-keys" });
        push.register(
          tokenHash(tokenOf(req) ?? ""),
          user.id,
          endpoint,
          b.for === "notices" ? (b.keys as PushKeys) : undefined,
          b.silent === true,
        );
        return send(res, 200, {});
      }
      case "DELETE /api/push":
        push?.unregister(tokenHash(tokenOf(req) ?? ""));
        return send(res, 200, {});
      case "GET /api/stream": {
        if (!hasStore) break;
        if (!calendar && !keepsNone()) return send(res, 503, { error: "no-store" });
        await calendar?.snapshot();
        sessionApp(db, tokenOf(req) ?? "", "calendar");
        const stream = openStream(res, standing(db, tokenOf(req)));
        const follow = (c: CalendarSource) =>
          stream.closed(c.subscribe((changes) => stream.say("changes", changes)));
        // One whose last calendar was taken away is still looked at: it says when there is another.
        const watched = calendar ?? storeCalendars.get(user.id);
        if (watched) follow(watched);
        else {
          // With none it hears of the account all the same, and of its first calendar.
          const wait = awaiting.get(user.id) ?? new Set();
          awaiting.set(user.id, wait);
          const done = () => {
            wait.delete(first);
            if (!wait.size) awaiting.delete(user.id);
          };
          const first = (c: StoreCalendar) => {
            done();
            follow(c);
            const say = ({ version }: { version: number }) =>
              stream.say("changes", { version, full: true, upserts: [], removes: [] });
            c.snapshot().then(say, (e) => console.warn("calendar", e));
          };
          wait.add(first);
          stream.closed(done);
        }
        const onAccount = (updated: number) => stream.say("account", { updated });
        const mine = accountListeners.get(user.id) ?? new Set();
        accountListeners.set(user.id, mine);
        mine.add(onAccount);
        stream.closed(() => mine.delete(onAccount));
        return;
      }
    }
    // The rest is the calendar's: an account that keeps none is told so.
    if (!calendar) return send(res, 403, { error: "no-calendar" });
    switch (route) {
      case "POST /api/apply": {
        if (!calendar.writable) return send(res, 403, { error: "read-only" });
        const b = await bodyOf(req);
        const base = Number(b.base);
        if (!Number.isInteger(base) || !Array.isArray(b.changes))
          return send(res, 400, { error: "bad-request" });
        const r = await calendar.apply(
          base,
          b.changes as RowChange[],
          windowsOf(tokenOf(req) ?? "", b.by),
          sessionUser(db, tokenOf(req))?.device,
          Array.isArray(b.over) && b.over.length ? windowsOf(tokenOf(req) ?? "", b.over) : [],
          // An app from before task 306 does not say.
          Number(b.rules) || 1,
        );
        if (r.ok) return send(res, 200, r);
        // A value over a limit is the device's to fix: a client error with the reason, nothing of it written.
        return "invalid" in r
          ? send(res, 400, { error: "invalid", message: r.invalid })
          : send(res, 409, { error: "conflict", conflict: r.conflict });
      }
      case "PUT /api/collections/reminders": {
        if (!calendar.writable) return send(res, 403, { error: "read-only" });
        const b = await bodyOf(req);
        if (typeof b.collectionId !== "string") return send(res, 400, { error: "bad-request" });
        // An app from before task 380 says «none» with null: not «as all the calendars».
        const said =
          b.reminders === null ? { timed: "none", allDay: "none" } : (b.reminders ?? undefined);
        if (said !== undefined && (typeof said !== "object" || Array.isArray(said)))
          return send(res, 400, { error: "bad-request" });
        // Only what parses as reminders is written (never free text into a definition).
        const reminders = said && ownReminders(parseReminderDefaults(said));
        // It also sends both lists as it was given them, and does not say which follow the rest (`follows`).
        const given =
          said && !("follows" in said)
            ? formatReminderDefaults(remindersForAll(readAccount(db, key, user.id).prefs))
            : undefined;
        const r = await calendar.setReminders(b.collectionId, {
          ...(reminders !== undefined ? { reminders, given } : {}),
          ...(b.eventColumn === true ? { eventColumn: true } : {}),
        });
        return r === "ok" ? send(res, 200, {}) : send(res, 409, { error: "conflict" });
      }
      case "POST /api/collections/remove": {
        if (!calendar.writable) return send(res, 403, { error: "read-only" });
        const b = await bodyOf(req);
        if (typeof b.id !== "string") return send(res, 400, { error: "bad-request" });
        const store = (opts.agent as NonNullable<typeof opts.agent>).store(user.id);
        const type = storedCalendarDefs(store).find((s) => s.raw.id === b.id)?.type;
        const r = await calendarAction(user, "calendars.remove", () => ({ calendar: b.id }));
        return "out" in r ? send(res, 200, { type }) : r.status;
      }
      case "POST /api/collections/split": {
        if (!calendar.writable) return send(res, 403, { error: "read-only" });
        const b = await bodyOf(req);
        if (typeof b.id !== "string" || (b.field !== null && typeof b.field !== "string"))
          return send(res, 400, { error: "bad-request" });
        const field = b.field;
        const r = await calendarAction(user, "calendars.split", (n) => ({
          calendar: b.id,
          ...(typeof field === "string"
            ? {
                field: n.field(n.calendarType(b.id as string), field),
              }
            : {}),
        }));
        return "out" in r ? send(res, 200, { version: calendar.changed() }) : r.status;
      }
      case "POST /api/collections/done": {
        // D-173: what marks its entries done: {id, box?: a checkbox's id | null | {new: name}, all?, look?}.
        if (!calendar.writable) return send(res, 403, { error: "read-only" });
        const b = await bodyOf(req);
        const { box, all, look } = b;
        const asked = [box, all, look].some((x) => x !== undefined);
        if (
          typeof b.id !== "string" ||
          !asked ||
          !(box === undefined || box === null || typeof box === "string" || newBox(box))
        )
          return send(res, 400, { error: "bad-request" });
        const store = (opts.agent as NonNullable<typeof opts.agent>).store(user.id);
        const type = argNames(store).taskType(b.id);
        if (!type) return send(res, 404, { error: "no-such-calendar" });
        const r = await calendarAction(user, "schema.set_roles", (n) => ({
          type: n.type(type),
          ...(box === undefined
            ? {}
            : { roles: { done: typeof box === "string" ? n.field(type, box) : box } }),
          ...(all === undefined && look === undefined
            ? {}
            : {
                ticks: {
                  ...(all === undefined ? {} : { all }),
                  ...(look === undefined ? {} : { look }),
                },
              }),
        }));
        return "out" in r ? send(res, 200, { version: calendar.changed() }) : r.status;
      }
      case "POST /api/collections/link-column": {
        // Task 50: the column a record keeps its link to an external calendar's event in, made and mapped if missing.
        if (!calendar.writable) return send(res, 403, { error: "read-only" });
        const b = await bodyOf(req);
        if (typeof b.collectionId !== "string") return send(res, 400, { error: "bad-request" });
        const column = await calendar.ensureLinkColumn(b.collectionId);
        return column ? send(res, 200, { column }) : send(res, 404, { error: "no-such-calendar" });
      }
      case "POST /api/collections/zone-column": {
        // D-141: the column an event says its own time zone in, made and mapped if missing.
        if (!calendar.writable) return send(res, 403, { error: "read-only" });
        const b = await bodyOf(req);
        if (typeof b.collectionId !== "string") return send(res, 400, { error: "bad-request" });
        const column = await calendar.ensureZoneColumn(b.collectionId);
        return column ? send(res, 200, { column }) : send(res, 404, { error: "no-such-calendar" });
      }
      case "POST /api/collections/color": {
        if (!calendar.writable) return send(res, 403, { error: "read-only" });
        const b = await bodyOf(req);
        if (typeof b.id !== "string" || typeof b.color !== "string")
          return send(res, 400, { error: "bad-request" });
        const r = await calendarAction(user, "calendars.color", () => ({
          calendar: b.id,
          color: b.color,
        }));
        return "out" in r ? send(res, 200, { version: calendar.changed() }) : r.status;
      }
      case "POST /api/collections/definition": {
        // Task 210: «Propiedades del calendario» (calendarEdit.ts), one edit of the definition, whole or refused.
        if (!calendar.writable) return send(res, 403, { error: "read-only" });
        const { id, was, ...changes } = await bodyOf(req);
        if (typeof id !== "string") return send(res, 400, { error: "bad-request" });
        // The name it replaces, when it is not the one the device knew: said there, since the last one stays (task 215).
        const store = opts.agent?.store(user.id);
        const name = store && typeof was === "string" ? calendarName(store, id) : undefined;
        const r = await calendarAction(user, "calendars.edit", () => ({ calendar: id, changes }));
        if (!("out" in r)) return r.status;
        const over =
          name !== undefined && name !== was && store && calendarName(store, id) !== name;
        return send(res, 200, { version: calendar.changed(), ...(over ? { over: name } : {}) });
      }
      case "GET /api/snapshot":
        return send(
          res,
          200,
          withReminders(await calendar.snapshot(), readAccount(db, key, user.id).prefs),
        );
      case "GET /api/changes": {
        await calendar.snapshot();
        const since = Number(url.searchParams.get("since"));
        if (!Number.isInteger(since)) return send(res, 400, { error: "since" });
        return send(res, 200, calendar.changes(since));
      }
      default:
        return send(res, 404, { error: "not-found" });
    }
  };

  const files = staticFiles();
  const staticFile = async (
    req: IncomingMessage,
    res: ServerResponse,
    pathname: string,
    listener: Listener,
  ): Promise<void> => {
    // /boni/... is Boni's web app (tailnet only); everything else is the calendar's, which also answers at /calendar/:
    // on the tailnet's address the root is Boni's, so that is the calendar's own (task 236, problem 425).
    const boni = pathname === "/boni" || pathname.startsWith("/boni/");
    const calendarPage = pathname === "/calendar" || pathname.startsWith("/calendar/");
    // The tailnet's address is Boni's (`boni.`, decided 2026-10-23): its root opens Boni, not the calendar's page
    // (another sign-in). The public entry (`calendar.`) keeps the calendar there.
    const home = pathname === "/" || pathname === "/index.html";
    if (home && listener === "tailnet" && boniRoot) {
      res.writeHead(302, { ...SAFE, location: "/boni/" });
      return void res.end();
    }
    if (pathname === "/boni" || pathname === "/calendar") {
      res.writeHead(301, { ...SAFE, location: `${pathname}/` });
      return void res.end();
    }
    const root = boni ? (listener === "tailnet" ? boniRoot : null) : webRoot;
    if (!root) return send(res, 404, { error: "not-found" });
    let rel: string;
    try {
      const own = boni ? "/boni" : calendarPage ? "/calendar" : "";
      rel = normalize(decodeURIComponent(pathname.slice(own.length))).replace(/^([/\\])+/, "");
    } catch {
      return send(res, 404, { error: "not-found" });
    }
    let file = join(root, rel || "index.html");
    // Inside the web app's folder only (not a sibling that merely starts with the same name).
    if (file !== root && !file.startsWith(root + sep))
      return send(res, 404, { error: "not-found" });
    try {
      if ((await stat(file)).isDirectory()) file = join(file, "index.html");
      const answer = await files(file, req.headers);
      res.writeHead(answer.status, {
        ...PAGE,
        ...answer.headers,
        "cache-control": rel.startsWith("assets/")
          ? "public, max-age=31536000, immutable"
          : "no-cache",
      });
      res.end(answer.body);
    } catch {
      send(res, 404, { error: "not-found" });
    }
  };

  return {
    close: () => {
      for (const t of timers) clearInterval(t);
      for (const c of storeCalendars.values()) c.close();
      storeCalendars.clear();
      void measures?.close();
      void reads?.close();
      observations?.close();
    },
    handler: (listener) => (req, res) => {
      const url = new URL(req.url ?? "/", "http://localhost");
      // How long each API request took, counted by its route when slow (perf.ts: the minute's line in the log).
      if (url.pathname.startsWith("/api/")) {
        const t0 = performance.now();
        res.on("finish", () => {
          // A path that is no route may be anyone's words: it is not counted, as its name would be kept and told.
          const route = knownRoute(req.method, url.pathname, routes);
          if (!route) return;
          const ms = performance.now() - t0 - (waited.get(res) ?? 0);
          if (beside.has(res)) noteBeside(route, ms, SLOW_REQUEST_MS);
          else noteRequest(route, ms);
        });
        // After its time is taken: this is not the request's.
        res.on("finish", () => countUse(req, res, url));
      }
      const handle =
        url.pathname.startsWith("/api/") || url.pathname === "/healthz"
          ? api(req, res, url, listener)
          : staticFile(req, res, url.pathname, listener);
      handle.catch((e) => {
        if (e instanceof TooLarge && !res.headersSent)
          return send(res, 413, { error: "too-large", max: MAX_BODY });
        if (e instanceof SessionEnded && !res.headersSent)
          return send(res, 401, { error: "unauthorized" });
        if (e instanceof BadBody && !res.headersSent) return send(res, 400, { error: "bad-body" });
        console.error(e);
        if (!res.headersSent) send(res, 500, { error: "server" });
        else res.end();
      });
    },
  };
}
