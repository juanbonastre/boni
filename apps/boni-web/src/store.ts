import {
  changeRecords,
  dayToIso,
  inColumns,
  isoToDay,
  recordDay,
  type Scope,
  type SeriesDone,
  type SeriesRecord,
  sharedChange,
  todayIn,
} from "@boni/calendar";
import { newId as entityId, MAX_LONGTEXT } from "@boni/entities";
import type { OpenKind, OpenScreen } from "@boni/entities/shared";
import {
  automationRowTarget,
  type ControlBlock,
  type DatabaseFilter,
  type DatabaseView,
  dataRowTarget,
  type FilterItem,
  filterRulesOf,
  isDay,
  isTextBlock,
  type ListShow,
  liveRules,
  MAX_VIEWS,
  type MarkdownSource,
  mapNodeOfRow,
  PAGE_LIMITS,
  type PageBlock,
  type PageEvent,
  type PageLimitPassed,
  type PageSpec,
  readMarkdown,
  resolveTemplateLinks,
  runRowTarget,
  type SavedView,
  SYS,
  tableRules,
  templatePage,
  textMark,
  withPassed,
  writeMarkdown,
} from "@boni/views";
import { useEffect, useMemo } from "react";
import { create } from "zustand";
import { automationsClient } from "./automations/client.ts";
import { refusalFailure } from "./automations/failure.ts";
import type { FunctionView } from "./automations/functions.ts";
import { allLeft, editorsLeft } from "./automations/leftDrafts.ts";
import { forgetNew } from "./automations/newDraft.ts";
import type { InstalledPackage } from "./automations/packages.ts";
import { DO, said } from "./automations/words.ts";
import {
  ASIDE_FILE,
  inAccount,
  nobody,
  notAside,
  putAside,
  signedOut,
  takeAside,
} from "./core/account.ts";
import {
  type AccessLevel,
  type AccessPartEdit,
  AgentApi,
  type AiLevel,
  type AreaAccuracy,
  type AskAnswer,
  type AutoAccept,
  type CellName,
  type ConversationSummary,
  changedIn,
  columnHome,
  type DataField,
  type DataRow,
  type DataType,
  type DataUsage,
  type DataValue,
  type DecisionsView,
  type FoundOutside,
  type Found as FoundRecord,
  fieldEditable,
  type HabitCard,
  type InboxRequest,
  type InstructionsCard,
  isGone,
  isPurged,
  type LearnedCell,
  type LearningCard,
  type LeftTask,
  type LevelForAll,
  type LiveEvent,
  type MailAuthserv,
  type MailGuide,
  type MailInput,
  type MailView,
  type ModelChoices,
  type ModelKind,
  type Named,
  type NamedFound,
  newerApps,
  type Offered,
  type OpenRef,
  type Origin,
  type Page,
  type PageChat,
  type PageInfo,
  type Painted,
  type Proposal,
  parseDecisions,
  parseToday,
  type Reached,
  type Rejection,
  type Related,
  type Reply,
  type RequestAnswer,
  type RolesEdit,
  type RowChanges,
  type RunDetail,
  type RunSummary,
  type ScreenRefs,
  type SeriesAsked,
  type StepWords,
  saidToday,
  stalePage,
  type Titled,
  type TitledFound,
  type Today,
  type TodayItem,
  type TrashedColumn,
  type TrashItem,
  type Tree,
  type TurnResult,
  type TurnView,
  textChangedIn,
  wholeTexts,
} from "./core/agent.ts";
import { inAppLanguage } from "./core/agentWords.ts";
import { catalogOf, hasPeriods } from "./core/anyChart.ts";
import {
  ApiError,
  BoniApi,
  GIVEN_UP,
  mayHaveArrived,
  NotConfiguredError,
  NotHereError,
  OfflineError,
  TimeoutError,
  type Transport,
  type TransportAnswer,
} from "./core/api.ts";
import type { SystemColumns } from "./core/audit.ts";
import { backStep } from "./core/back.ts";
import type { HistoryMark } from "./core/blame.ts";
import {
  type Place,
  readKept,
  restored,
  toKept,
  WINDOW_FILE,
  type WindowMode,
} from "./core/boniWindow.ts";
import { newOfAny, newSpec, normalize } from "./core/chartBuilder.ts";
import { ChartRepository, type ChartState, isChartGone } from "./core/charts.ts";
import { deviceZone, newId, nowIso, today } from "./core/clock.ts";
import {
  type ActionRequest,
  type ActionResult,
  type ChartCatalog,
  type ChartSpec,
  type FormComponent,
  type Json,
  type Option,
  parseScreen,
  parseShortcut,
  parseSpec,
  type Screen,
  type Shortcut,
  type Widget,
} from "./core/contract.ts";
import {
  type Correction,
  correctionNow,
  keepCorrections,
  keepWords,
  setCorrection,
  wordsTouched,
} from "./core/corrections.ts";
import { onCutPaste } from "./core/cutPaste.ts";
import { inRun } from "./core/docModel.ts";
import {
  type Back,
  both,
  type Draft,
  type Drafts,
  draftIn,
  draftToNew,
  madeDraft,
  type Unheard,
  withDraft,
  withoutHeard,
  withQueued,
} from "./core/drafts.ts";
import { forgetFiles, sendFile } from "./core/fileSends.ts";
import {
  acceptedName,
  type NotKept,
  notKeptText,
  unsendable,
  whyNotKept,
} from "./core/filesNotKept.ts";
import { localeOf, moment, setFormatLanguage } from "./core/format.ts";
import * as F from "./core/formLogic.ts";
import { onlyHere } from "./core/leaving.ts";
import { asList } from "./core/listBox.ts";
import type { DropRow, MadeEntry, MadeOp, NewRow, Refused } from "./core/made.ts";
import { names, renamedIn, rowOfMade } from "./core/made.ts";
import { mailError } from "./core/mailWords.ts";
import { focusMemory, type MemoryItem, type MemoryPart } from "./core/memories.ts";
import { newest } from "./core/newest.ts";
import { formStart } from "./core/newRow.ts";
import { mergeNote, type NoteMerged } from "./core/noteMerge.ts";
import { failedOf, type NotLoaded } from "./core/notLoaded.ts";
import { forgetStarts } from "./core/once.ts";
import { placeIn } from "./core/otherLayout.ts";
import { hasUnknownOption, isOwnType, ownName, pageIn, rowsIn, typesIn } from "./core/ownNames.ts";
import { changesOf, type PageChatEdit } from "./core/pageChatEdit.ts";
import type { PageLinks } from "./core/pageLinks.ts";
import { same, same as samePage, side as sideOf } from "./core/pageMerge.ts";
import { pageSender } from "./core/pageSend.ts";
import { neighbourOf, placeAt } from "./core/pageTree.ts";
import { titleLine } from "./core/pasteLine.ts";
import { forgetPlace, keepPlace, placeKept } from "./core/placeKept.ts";
import {
  inLayout,
  leftPlace,
  placeKey,
  returnable,
  type Place as Visited,
  withoutRows,
} from "./core/places.ts";
import {
  addPointed,
  focusRef,
  MAX_POINTED,
  type Pointed,
  type PointedRef,
  panelRef,
  pointKey,
  visibleControls,
  visibleRefs,
} from "./core/pointing.ts";
import { isUnsent, OfflineQueue, type QueuedAction } from "./core/queue.ts";
import { reachOf } from "./core/reach.ts";
import { refusalText, type Saving } from "./core/refusal.ts";
import {
  backInPlace,
  newReading,
  overKept,
  partGot,
  type Reading,
  type RowsLeft,
  someMoved,
  whenWhole,
  withPart,
} from "./core/rowParts.ts";
import { whyText } from "./core/runText.ts";
import { type OnScreen, ScreenReads } from "./core/screenReads.ts";
import { filterOf, litKeys, typeOfKey } from "./core/screenReplies.ts";
import { rangeIds, withBlocksBack } from "./core/selection.ts";
import { kindsOf, LAST_KNOWN, lastKnown, repeating } from "./core/series.ts";
import type { OwnShares, SharedCollection } from "./core/shared.ts";
import { canSaveDirectly, captured, filledValues, formOf } from "./core/shortcuts.ts";
import { quick, wasCut, watchTransport } from "./core/slow.ts";
import { addStep, clearSteps, lastStepAt, lastStepIsValue, runStep } from "./core/steps.ts";
import { readJson, Serial, type TextStore } from "./core/storage.ts";
import { unsent as notHere, resultOf, talkOf } from "./core/talk.ts";
import {
  type Caret,
  type Changed,
  caretAfter,
  type EditKind,
  editKind,
  goesOnAs,
  sameStep,
} from "./core/undoStep.ts";
import { hasUnread } from "./core/unreadTyping.ts";
import {
  alsoSent,
  answered,
  type BodyMade,
  carries,
  creating,
  type Failing,
  failedAgain,
  type KeptWrite,
  lateOf,
  lateWrite,
  made,
  merged,
  named,
  newPageWrite,
  ofAccount,
  overPage,
  overRow,
  type PagePatch,
  type PageWrite,
  pageOver,
  pageWrite,
  parseUnsent,
  partsOf,
  type RowWrite,
  refused,
  refusedPage,
  renamed,
  rowWrite,
  seenAs,
  stillKept,
  type UnsentWrite,
  withoutFields,
} from "./core/unsent.ts";
import {
  added,
  addedEnd,
  dropped,
  holdsFiles,
  MAX_DROP_BYTES,
  rowsAreFiles,
  type Upload,
  type UploadAnswer,
  type Uploads,
  uploadEnd,
  uploadHeard,
  uploadPlace,
  uploadsIn,
  withId,
  withUploads,
} from "./core/uploads.ts";
import { filterBack, movedTo, withoutField } from "./core/viewColumns.ts";
import { type ViewOf, viewFile, viewOf } from "./core/viewWidget.ts";
import { withSaid } from "./core/voice.ts";
import { type Waiting, type Waits, waitingIn } from "./core/waits.ts";
import { webmailOf } from "./core/webmail.ts";
import { withItsEnd, withTheirEnds } from "./core/when.ts";
import {
  type AppsState,
  type ClientSettings,
  host as defaultHost,
  type Host,
  type LoginAnswer,
  type LoginForm,
  openUrl,
  phoneLayout,
  requestTimeout,
  type SettingsPatch,
} from "./host.ts";
import { type T, translator } from "./i18n.ts";
import { MADE_FILE, OFFLINE_FILE, OfflineCopy, whoseCopy } from "./offline/device.ts";
import type { CopyState } from "./offline/keep.ts";
import { MadeHere } from "./offline/made.ts";
import type { Wrote } from "./offline/reader.ts";
import { pageValues } from "./offline/sent.ts";
import { forgetVoice, madeVoice } from "./voice.ts";

/**
 * App state, one store per page (the main window, each widget). No business logic: the server decides; this moves
 * data, keeps the offline queue and the last answers on the device (the app opens on them, also without network),
 * and follows the server's live changes.
 */

/** The form of an expense, which other screens of the first Boni name; any other's is of a collection (D-177). */
const EXPENSE_SCREEN = "capture-expense";
/** What is noted down with a form: its button in the «+», in the tray and in a page («Formulario rápido», D-177). */
export const quickButtons = (home: Screen | null): { label: string; screen: string }[] =>
  (home?.components ?? []).flatMap((c) =>
    c.type === "button" ? [{ label: c.label, screen: c.screen }] : [],
  );
/** The screen a capture was sent from: the one whose form sends that; a collection's form is called as what it sends. */
const formIdOf = (item: QueuedAction, screens: Readonly<Record<string, Screen>>): string => {
  const { action } = item.request;
  return (
    Object.keys(screens).find((id) => formOf(screens[id])?.submit.action === action) ??
    (action.startsWith("capture-") ? action : EXPENSE_SCREEN)
  );
};
/** The form of a refused one, for its fields' names; null when this device has not got it. */
export const formOfCapture = (item: QueuedAction, screens: Readonly<Record<string, Screen>>) =>
  formOf(screens[formIdOf(item, screens)]);
const FILES = {
  widgets: "widgets.json",
  charts: "charts.json",
  catalog: "catalog.json",
  home: "home.json",
  screens: "screens.json",
  options: "options.json",
  shortcuts: "shortcuts.json",
  today: "today.json",
  pages: "pages.json",
  lastPage: "last-page.json",
  recent: "recent.json",
  sidebar: "sidebar.json",
  boniWindow: WINDOW_FILE,
};
/** How many recent pages the sidebar keeps. */
const RECENT_MAX = 5;
/** Options a source gives at once, the most the server takes (`limit`). */
export const OPTION_LIST_LIMIT = 500;
const RELOAD_EVERY_MINUTES = 15;
const DELETE_AFTER_MS = 6000;

/** What is folded or unfolded in the sidebar, by its ids (`toggleFold`). */
export interface Fold {
  sections: string[];
  branches: string[];
  pages: string[];
}
/** Something opened lately (the sidebar's «Recientes», on this device). */
export type Recent =
  | { kind: "page"; id: string; title: string }
  | { kind: "collection"; id: string; title: string }
  | { kind: "row"; id: string; type: string; title: string };

export type View =
  | { kind: "home" }
  | { kind: "chart"; id: string; drill?: string | null }
  | { kind: "chat" }
  | { kind: "inbox" }
  | { kind: "log" }
  | { kind: "page"; id: string }
  /** A row of a collection opened as a page (its properties and its text), as Notion's. */
  /** What it was opened from inside of, to go back there (none: the sidebar, a search, a link: back to its collection). */
  /** `day`: of a series kept in one record, which of its days was opened («Hoy»); none: its first. */
  | {
      kind: "row";
      type: string;
      id: string;
      from?: "collection" | "allPages" | "page" | "today";
      day?: string;
    }
  /** «Todas las páginas» (decided 2026-10-28): the whole tree, to manage (filter, protection, the eye, move). */
  | { kind: "allPages" }
  /** «Hoy» on the computer (task 236): what the calendars hold today, as Inicio says it on the phone. */
  | { kind: "today" }
  /** «Memoria» (docs/preferencias.md §4): what Boni remembers of him, to correct it or take it out. */
  | { kind: "memory" }
  /** A collection someone else shared with this account (docs/datos.md §12.3): who, and which of theirs. */
  | { kind: "shared"; owner: number; type: string }
  /**
   * «Automatizaciones» (docs/automatizaciones.md §5.7): Boni's collection of them with its views («Tabla», «Mapa»);
   * `automation`: one in its editor (F14b), null for «Nueva»'s empty canvas; `map`: the map opened on something («Ver en el
   * mapa»), `n` new each time.
   */
  | {
      kind: "flows";
      automation?: string | null;
      /**
       * F14d P2: the automation's «Ejecuciones» tab (AU-99), on one run; `start`, new each time, runs it there
       * («Ejecutar» in the list's row, AU-97).
       */
      runs?: { run?: string; start?: number };
      /** The cell of one of its steps it was opened on («Abrir» of a suggestion or a pause, AU-209): a new one each time. */
      cell?: CellName;
      map?: {
        center: string | null;
        pages?: boolean;
        run?: string;
        /** Whose run it is, when it is an automation's (task 300); without it, one of the journal's (the conversation's). */
        automation?: string;
        /** «¿De dónde viene?»: the record asked about (its title) and where it comes from. */
        origin?: { title: string; origin: Origin };
        /** Where it was asked from: Back returns there on the phone and, from a run's «Recorrido», Esc on the desktop. */
        back?: { tab: Tab; view: View };
        n: number;
      };
    }
  | { kind: "audit"; filter: AuditFilter }
  /** One collection on a page of its own (its protection is unlocked only here). */
  | { kind: "collection"; type: string }
  /** A proposal on a page of its own, read-only (decided 2026-10-23): its values, its note, why and where from. */
  | { kind: "proposal"; id: string; back: View };
/**
 * The right side panel (on the phone, a sheet over the whole screen): a server screen (the capture form, maybe
 * filled in by a shortcut), the chart editor or the shortcut editor.
 */
export type Panel =
  | null
  | {
      kind: "screen";
      id: string;
      values?: F.Values;
      shortcut?: string;
      /** A capture the server refused, opened to correct it (task 244): what is sent takes its place. */
      again?: QueuedAction;
    }
  | { kind: "edit"; spec: ChartSpec; isNew: boolean }
  | { kind: "shortcut"; shortcut: Shortcut; isNew: boolean }
  /** A block of the open page: a control for each of its settings in the block catalogue. */
  | { kind: "block"; id: string }
  /** What the open page starts as it opens (AU-116). */
  | { kind: "opening" }
  /** The rows a data block counts (a click on it: «Lo que cuenta»), or those of one of its bars or points. */
  | {
      kind: "rows";
      id: string;
      drill?: string;
      label?: string;
      /** The page's values these rows were counted with (a figure of the chat's answer), not the page's now. */
      values?: Record<string, string | number>;
    }
  /** The rows one point of a chart's detail counts (problem 459). */
  | { kind: "chartRows"; id: string; drill: string | null; point: string; label: string }
  /** A record opened from the conversation without leaving it (a mail, as a mail client shows it), or from a table (`side`). */
  | { kind: "row"; type: string; id: string };
/**
 * The phone's places (decided 2026-10-31): Inicio (today), Páginas (his data), Boni (the conversation) and the Bandeja.
 * Capturing is the + button's, not a tab; charts are on Inicio and in the pages.
 */
export type Tab = "home" | "pages" | "boni" | "inbox";

/** One turn of the conversation: what the owner asked and what the agent answered (painted by the code). */
export interface ChatEntry {
  id: string;
  request: string;
  result: TurnResult | null;
  error: string | null;
  /** The steps it took, as they were seen live (docs/conversacion.md 3.5); kept for the session. */
  steps?: LiveStep[];
  /** What was pointed at for it: its chips, shown with the message (I-33). */
  pointed?: Pointed[];
  /** The owner edited its message (§3.1): its run was taken back and a later turn redid it. */
  corrected?: boolean;
  /** The run it corrects, for «Reintentar» to correct the same one when it did not arrive. */
  corrects?: string;
  /** The id it was sent with: tried again, it goes with the same one, and the server never does it twice. */
  sent?: string;
  /** When the server took it: its place among what other devices write (core/talk.ts). */
  at?: number;
  /** Boni is on it for another device, or for this one after it lost the wait. */
  working?: boolean;
}
/**
 * A step of a turn as it runs: what it is (the tool's title, or the kind of step), in the owner's words when the server
 * says them, whether it ended, and what it found.
 */
export interface LiveStep {
  id: string;
  op: string;
  what: string;
  done: boolean;
  words?: StepWords;
  n?: number;
  value?: number;
}
/** A place in a conversation: a turn, by its record or its run, and the words to look for in it. */
export interface TalkPlace {
  conversation: string;
  turn: string;
  run: string;
  /** Pieces of the line, to look for one after another; none, the message is enough. */
  words: string[];
  /** He said it, not Boni. */
  mine: boolean;
}
/** A message that waits for the turn going on (`conversation` null: the one still being made). */
export interface Queued {
  id: string;
  conversation: string | null;
  request: string;
  pointed: Pointed[];
  /** What was on the screen as he wrote it, which may not be there when its turn comes. */
  screen: ScreenRefs;
  /** Messages in it that left before and were not heard of (`sendUnheard`). */
  unheard?: Unheard[];
}
/** The turn that runs now: its entry, the live id the device gave it, what it did and said so far. */
export interface LiveTurn {
  entry: string;
  id: string;
  /** The conversation it answers in. */
  conversation: string | null;
  thinking: boolean;
  steps: LiveStep[];
  replies: Reply[];
  /** The answer as far as it is written (D-176). */
  text: string;
}

export type SubmitOutcome =
  /** `undo` takes it back, wherever it is by then. */
  | { kind: "done" | "queued"; message: string; undo: () => void }
  | { kind: "invalid"; message: string; fieldErrors: Record<string, string> }
  | { kind: "failed"; message: string };

export interface Toast {
  id: number;
  text: string;
  /** `boniAction`: the action of the list (F10) its button runs, as any control says it. */
  action?: { label: string; run: () => void; boniAction?: string };
  /** Something else to do with it, before its action (the phone's «Guardar como atajo» beside «Deshacer»). */
  also?: { label: string; run: () => void };
}

/**
 * What was typed here and the server could not take because of a change made elsewhere (task 211), standing in the
 * notice of `StaleNotice.tsx` until the person decides: a page or a row that is in the trash, or a cell whose value
 * changed since it was read (`typed`: what was written in it; `now`: what it has), or whose column was deleted
 * (`column`: its name and the collection it was of; task 217).
 */
export type Held =
  /** `away`: nothing was typed in it; what is open here was deleted elsewhere (task 220). */
  | {
      kind: "page" | "row";
      path: string;
      id: string;
      title: string;
      away?: true;
      /** Deleted for good, not in the trash (task 244): what was typed is only here. */
      purged?: true;
      /** In the trash with its whole collection, of this name. */
      collection?: string;
    }
  | {
      kind: "cell";
      path: string;
      id: string;
      field: string;
      typed: DataValue;
      now: DataValue;
      column?: { type: string; name: string };
      /** Written without network, the row has no place for it (DT-49): the collection it is in now, "" for another reason. */
      moved?: string;
      /** How its column is called, which may be of no collection this device has. */
      name?: string;
    };

/** A row open in the side panel: which, and once it is read, its values, its text as blocks and what points to it. */
export interface SideRow {
  type: string;
  id: string;
  row: DataRow | null;
  doc: Page | null;
  related: Related | null;
}

export interface State {
  /** What waits to be sent to the server: the changes, and what was made and deleted here (docs/datos.md §11.6). */
  waits: Waits;
  /** This server does nothing with what is made and deleted here (one of before D7): it waits, said in the bar. */
  waitsOld: boolean;
  /** «Cerrar sesión» with changes that the server does not have: how many, and his answer. */
  leaving: { n: number; answer: (go: boolean) => void } | null;
  /** What was typed and waits for the person's decision (task 211). */
  held: Held[];
  ready: boolean;
  settings: ClientSettings;
  t: T;
  view: View;
  panel: Panel;
  /** Something was typed or chosen in the open panel: closing it by hand asks first (`dismissPanel`). */
  panelEdited: boolean;
  /** The update of the desktop apps (A-52), as the shell says it goes; null: none asked for yet. */
  apps: AppsState | null;
  /** The phone asks whether to discard what the open panel holds. */
  discardAsk: boolean;
  tab: Tab;
  /**
   * The screens visited before this one, the latest last, for Back; on the computer `ahead`, those it came back from,
   * for the browser's Forward (core/places.ts). Whoever changes `trail` says it whole; otherwise it follows the view.
   */
  trail: readonly Visited[];
  ahead: readonly Visited[];
  /** The page «Mover a…» is choosing a place for. */
  movingPage: string | null;
  /** «Tus vistas» (docs/vistas.md §3), open on one of them or, "", on its list. */
  yourViews: string | null;
  /** The panel is another moment's: what was typed in it waits, unseen, for its account to be back. */
  panelAway: boolean;
  sidebarOpen: boolean;
  settingsOpen: boolean;
  /** The section Settings opens on (a link to Ajustes → Modelos), else the first. */
  settingsSection: string | null;
  /** The server's home screen (its buttons: what can be captured) and the screens it opens (forms). */
  home: Screen | null;
  screens: Record<string, Screen>;
  /** The editor's live preview: the card being edited shows it ("" for a new chart). */
  editPreview: { id: string; state: ChartState } | null;
  options: Record<string, Option[]>;
  chartSpecs: ChartSpec[];
  /** Charts deleted a moment ago: hidden while their toast offers Undo. */
  deleting: string[];
  /** Saved captures to repeat with one tap (shared by every device). */
  shortcuts: Shortcut[];
  /** Shortcuts deleted a moment ago: hidden while their toast offers Undo. */
  deletingShortcuts: string[];
  catalog: ChartCatalog | null;
  widgets: Widget[];
  /** Incremented to make every chart card reload (one request per chart per tick). */
  refreshTick: number;
  /** Incremented when the server says that some record changed: a widget with a list asks for it again (`watchDay`). */
  recordsTick: number;
  /** How many times the rows of each collection changed from here, by its id ("": of any): what counts them asks again. */
  rowTicks: Record<string, number>;
  pending: number;
  rejected: QueuedAction[];
  loadError: string | null;
  /** The server cannot be reached (core/reach.ts); `isOffline` is what says «Sin conexión». */
  lost: boolean;
  /** How many times it came back (or the person signed in): what could not load asks again by itself. */
  back: number;
  /** What could not load and is not here at all, by what it is (`rows:<collection>`, `page:<id>`…), and why. */
  notLoaded: Readonly<Record<string, NotLoaded>>;
  /**
   * What is on the screen from this device's copy, the server not reached (docs/datos.md §11.5), by the same keys: when
   * the server last said that this is how it was (epoch ms). It says so where it is shown (`KeptNote`).
   */
  fromCopy: Readonly<Record<string, number>>;
  toast: Toast | null;
  /** The open conversation's turns (docs/conversacion.md 3.1). */
  chat: ChatEntry[];
  chatBusy: boolean;
  /** The page's button being pressed (`page:block`), shown waiting in place until its turn answers (D-60, I-15). */
  pressing: string | null;
  /** The buttons whose automation is running, by `page:block`: only that button waits, the rest go on (AU-131). */
  starting: Readonly<Record<string, true>>;
  /** What connects his pages and the automations (AU-116, AU-131); null until it is asked, or on a server before it. */
  pageLinks: PageLinks | null;
  /** His saved functions (AU-147); null until they are asked, or on a server before them. */
  functions: readonly FunctionView[] | null;
  /** The packages installed (AU-145), whose templates the empty canvas offers; null until they are asked. */
  packages: readonly InstalledPackage[] | null;
  /** «Paquetes» is open over «Automatizaciones». */
  packagesOpen: boolean;
  /** The blocks of the pages an automation's step names, by page: asked once each; null for one that is gone. */
  pageBlocksOf: Readonly<Record<string, readonly PageBlock[] | null>>;
  /** Counts the times what the automations show in the pages may have changed: a page on the screen asks again. */
  shownTick: number;
  /** The owner's conversations, the latest first; null until they come. */
  conversations: ConversationSummary[] | null;
  /** The pages' chats read so far (D-61), by automation; null: it is no chat any more. */
  pageChats: Record<string, PageChat | null>;
  /** What is being changed of them and not saved yet, by automation: it stays while its panel or its page is away. */
  pageChatEdits: Record<string, PageChatEdit>;
  /** The one whose block asks what it is for (task 361); null: none. */
  pageChatAsked: string | null;
  /** The conversation open in the chat; null: a new one, made with its first message. */
  conversationId: string | null;
  /**
   * The turns of a conversation left while Boni answered in it (or that failed there unseen), as they go on: the ones
   * shown when it is opened again (task 222, problem 120).
   */
  chatsAway: Readonly<Record<string, ChatEntry[]>>;
  /** The messages sent while Boni answered: each its own turn, in order, once the one before is done. */
  chatQueue: Queued[];
  /**
   * What the owner is writing to each conversation and has not sent (core/drafts.ts): its text and what he pointed at
   * for it. The same on its screen and in its window, kept when either closes (F9).
   */
  chatDrafts: Drafts;
  /** Files dropped on Boni's window going up, or that could not, by conversation (core/uploads.ts, A-24). */
  chatUploads: Uploads;
  /** Files added to a collection of files going up, or that could not, by collection (task 213). */
  tableUploads: Uploads;
  /** How many lots of files pasted, dropped or chosen for a text are being kept now. */
  keeping: number;
  /** Pointing (`Ctrl+Shift+E`, F9): the pointer marks what the next message is about. */
  pointing: boolean;
  /** The turn running now, as it goes (3.5). */
  live: LiveTurn | null;
  /**
   * What «Modelo» may choose, by kind of call (AU-238, AU-242): a step's dropdown, a row «De la cuenta» and the chat's
   * chip. Asked when one of them opens, never on a key.
   */
  modelChoices: Partial<Record<ModelKind, ModelChoices>>;
  /** The message a search found, until its conversation is on the screen and taken to it (D-93). */
  talkAt: TalkPlace | null;
  /** The phone's list of conversations, a drawer opened from its top bar. */
  chatList: boolean;
  /** Inicio's «Hoy» on the phone: today in the owner's calendars; null until loaded, or from a server without it. */
  today: TodayItem[] | null;
  /** How many there are today, also those the server leaves out of the list. */
  todayTotal: number;
  /** The device's day that list is of. */
  todayDay: string | null;
  /** What was left undone before that day (task 323), the latest first, and how many there are, the ones not sent too. */
  todayLeft: LeftTask[];
  todayLeftTotal: number;
  /**
   * The external calendars whose events that list lacks, by name (task 386): their copy is on its way to the server. Null
   * when he has none.
   */
  todayMissing: readonly string[] | null;
  /** When the server said that list (epoch ms), and why it has not said it again since it was asked to. */
  todayAt: number | null;
  todayMissed: NotLoaded | null;
  /** That list is the one the device kept: the server has said none since the widget opened. */
  todayKept: boolean;
  /**
   * «Memoria»: what Boni remembers, and whose it is (the server and the account); null until it is read. `gone`: what
   * was taken out elsewhere while he was writing on it.
   */
  memories: { of: string; list: MemoryItem[]; gone: MemoryItem[] } | null;
  /** What others share with this account, whose it is said to; null until asked, or with a server from before. */
  shared: { of: string; list: SharedCollection[] } | null;
  /** What it shares with others, and with whom it can. */
  shares: ({ of: string } & OwnShares) | null;
  /** The collection whose «Compartir» is open. */
  sharing: string | null;
  /** A record's History, opened from its page (the desktop's button) or the phone's «…». */
  rowHistory: boolean;
  /** Notes written past the longest text there is, by row: not saved, and kept here until they fit (task 217). */
  longNotes: Readonly<Record<string, string>>;
  /** The user's pages (docs/extensiones.md 6): null while unknown (no server, agent store off). */
  pages: PageInfo[] | null;
  /** The open page with its blocks. */
  page: Page | null;
  /**
   * The pages whose last change is not saved (task 209), by id: the server refused it (none), or it passes limits of
   * PAGE_LIMITS (which, in which block) and is not sent until it is within them. What is on the screen stays.
   */
  pageHeld: Readonly<Record<string, readonly PageLimitPassed[]>>;
  /**
   * Where the caret goes next on the open page: a block (start or end of its text), the title, or its blocks (none).
   * `beside`: in the row of the side panel, whose blocks may have the ids of the page's.
   */
  pageFocus:
    | (({ block: string; at: "start" | "end" | number } | { title: true } | { blocks: true }) & {
        beside?: true;
      })
    | null;
  /** The collection just made in a page, whose block has its name open to be written. */
  naming: string | null;
  /** Titles of records asked for one by one (`loadRecordTitle`), by id. */
  recordTitles: Readonly<Record<string, string>>;
  /** A chart being created from a block of this page: saved, it takes that block's place. */
  chartForPage: { page: string; block: string } | null;
  /** The user's collections (as databases), and the rows loaded of each. */
  dataTypes: DataType[] | null;
  /** Who reads and writes each collection (F6), for the diagrams; null until asked. */
  dataUsage: DataUsage | null;
  /** The tree of the sidebar (docs/clases.md §2.7): collections and the records with a note they show. */
  tree: Tree | null;
  /** What was opened last on this device, newest first (the sidebar's «Recientes»). */
  recent: Recent[];
  /** The sidebar's folded sections and unfolded branches of the tree, on this device. */
  fold: Fold;
  /** The row open as a page, with its text. */
  row: DataRow | null;
  /** The open row's text as the page editor's blocks (saved back as Markdown). */
  rowDoc: Page | null;
  /** What points to the open row (its «Relacionado») and the titles of what it points to. */
  related: Related | null;
  /**
   * The row open in the side panel, beside the table it was pressed in (task 231): it is there only while the panel
   * shows it. Beside a page there are two texts to write in on the screen, and `inSide` says that the panel's is the
   * one being written (the last pressed or with the focus).
   */
  side: SideRow | null;
  inSide: boolean;
  /** The record just made with the phone's «+». */
  rowNew: string | null;
  /** With a record's History open, who wrote each block and property of its page, and whose to light. */
  historyMarks: HistoryMarks | null;
  /**
   * Blocks selected as a whole in the page being edited (Notion's): the block where it started, the one where it ends
   * (`beside`: of the side panel's row).
   */
  blockSel: { anchor: string; focus: string; beside?: true } | null;
  /** A file pasted or dropped with several collections of files to keep it in: the app asks once. */
  fileChoice: {
    options: { type: string; name: string }[];
    answer: (type: string | null) => void;
  } | null;
  /** One of Boni's screens as a page («Modelos»), edited like any page; `modified` when it is not Boni's. */
  rows: Record<
    string,
    {
      rows: DataRow[];
      titles: Record<string, string>;
      ghosts?: DataRow[];
      columns?: Record<string, SystemColumns>;
      /** The rows that are not here (a collection comes in parts); none when all are. */
      left?: RowsLeft;
    }
  >;
  /**
   * A page's tables (by «page/block»), each with the rows the server picked with its rules and the page's values
   * (docs/sistema.md §4.6, point 3; task 102): what it asked (`ask`), and while it asks again, `loading`.
   */
  tables: Record<string, PageTable>;
  /** The record opened from another app (its id), for the peek's "Abrir en Boni". */
  openedNote: string | null;
  /** How each collection is shown on its own page (this session). */
  /** Which saved view of each collection is open on this device (task 69), by its id. */
  activeViews: Record<string, string>;
  /** Ctrl+K: the quick find over the pages. */
  findOpen: boolean;
  /** What is in the trash, as far as it was read, while its list is open; `trashNext`: where the rest starts. */
  trash: TrashItem[] | null;
  trashNext: string | null;
  /** Whether what is in the trash can be deleted for good from here: the server does it, and this device may. */
  trashPurge: boolean;
  /** The pages in the trash, once a link to one of them is on the screen. */
  trashedPages: PageInfo[] | null;
  /** The deleted columns, while the trash is open (null until they come). */
  trashColumns: TrashedColumn[] | null;
  /** Files about to be deleted that `pages` pages show, waiting for the owner's word (FileUseDialog.tsx). */
  fileUse: { files: number; pages: number; answer: (remove: boolean) => void } | null;
  /**
   * A day of a repeated event about to be changed or deleted, waiting for which ones it is for (SeriesDialog.tsx,
   * D-143). `n`: how many rows; `past`: the past ones are kept whatever is said; `title` and `day`, of one alone.
   */
  seriesAsk: {
    kind: "edit" | "delete";
    n: number;
    past: boolean;
    title: string;
    day: string | null;
    answer: (scope: Scope | null) => void;
  } | null;
  /** Proposals waiting in the inbox, and the agent's latest runs (the log). */
  inbox: Proposal[];
  /** Questions from background work waiting for the owner (decided 2026-10-24: one queue with the proposals). */
  requests: InboxRequest[];
  /** The pauses and the suggestions of the automations' cells that wait (AU-209, AU-210). */
  cellNotices: LearningCard[];
  /** What Boni proposes of how he takes its calls while a situation of his goes on (D-180). */
  habitNotices: HabitCard[];
  /** What «Revisar instrucciones» suggests, waiting (AU-211). */
  instructionNotices: InstructionsCard[];
  /** The inbox is being read for a proposal opened by its id (its page waits instead of saying it is gone). */
  inboxLoading: boolean;
  /** Proposals being accepted or rejected right now (their card shows it; another can be decided meanwhile). */
  deciding: Record<string, "accept" | "done" | "reject">;
  /** Why deciding one failed, in the owner's words, on its card. */
  /** `code`: the server's, when it gave one (a run's proposal no longer valid says «Ejecutar otra vez», AU-193). */
  decideErrors: Record<string, { text: string; gone: boolean; code?: string }>;
  /** The inbox as a panel on the right (decided 2026-10-22): opens by itself when something new arrives. */
  inboxOpen: boolean;
  /** The user just opened it: the panel takes the focus, once (`inboxFocused`). */
  inboxAsked: boolean;
  /** The card that takes the focus next (inboxFocus.ts): `id`, one that came back, or the one now at `at`. */
  cardFocus: { id?: string; at: number } | null;
  /** The conversation over the screen (docs/sistema.md §4.7, F9): a window over what is open, or docked to the right. */
  boniWindow: WindowMode;
  /** Where the owner dragged the floating window (I-35); null: its corner, at the bottom right. */
  boniPlace: Place | null;
  /** Rows chosen in each table on screen (its selection), by the table: the screen gives them to Boni (F9). */
  chosenRows: Record<string, string[]>;
  /** What each table on screen leaves out without saving it: what is looked for in it, the phone's «Pendientes». */
  tableNow: Record<string, { type: string; search: string; rules: FilterItem[] }>;
  /** The run of an automation on the screen, on its own canvas. */
  runOpen: string | null;
  /** What he had open before the conversation filled the screen (chatAbout.ts): what his messages there go with. */
  chatAbout: { name: string; refs: ScreenRefs } | null;
  /** When Boni last opened something on the screen (F9): the main area lights for a moment. */
  lit: number;
  /**
   * What Boni lit or scrolled to on the screen (F9, `screen.highlight`, `screen.scroll`): the things by their keys
   * (`pointKey`, `controlKey`), lit for a moment wherever they are drawn; `n` again each time. `wrote`: what the turn
   * changed (task 104), lit by itself, which moves the page only when none of it is in view.
   */
  screenLight: { keys: string[]; wrote?: string[]; scroll: boolean; n: number } | null;
  /**
   * A collection Boni opened filtered (F9, `screen.filter`): its rules on top of the view's while it is on screen,
   * never saved; × takes it away, «Guardar» keeps it in the view (the owner's own change to the view).
   */
  boniFilter: { type: string; rules: FilterItem[]; caption: string | null; n: number } | null;
  runs: RunSummary[];
  /** What he refused in the Bandeja, for the Registro. */
  refusals: Rejection[];
  /** The Registro's «Acierto»: Boni's decisions per area (docs/fiabilidad.md). */
  accuracy: AreaAccuracy[];
  /** «Aprender» (docs/preferencias.md §5): whether Boni's learners may suggest anything on their own. */
  learning: boolean;
  /** The automations' cells of Settings › Decisiones (AU-209), null until read; whether this device answers them. */
  learnedCells: LearnedCell[] | null;
  mayAnswerCells: boolean;
  /** How often Boni would have accepted alone, and been right (shown on top of the Registro). */
  autoAccept: AutoAccept | null;
  /** Flips with every confirmation, so its button is never where the last one was. */
  confirmFlip: boolean;
}

export const configured = (s: ClientSettings) => Boolean(s.serverUrl && s.hasToken);

let hostRef: Host = defaultHost;
const store: TextStore = {
  read: (n) => hostRef.store.read(n),
  write: (n, t) => hostRef.store.write(n, t),
  remove: (n) => hostRef.store.remove(n),
  names: async () => (await hostRef.store.names?.()) ?? Object.values(FILES),
};
/** The same files, for a part of the app with a file of its own (viewShown.ts). */
export const deviceFiles = store;
/** Each account that is in, or nobody, is another time: what was read in one is never shown in the next. */
let era = 0;
/** Every request of the app, watched for a slow server (core/slow.ts, task 175) and one out of reach (core/reach.ts). */
const slowWatched = watchTransport(
  {
    request: (m, p, b) => (quick(p, b) ? whileThere(m, p, b) : hostRef.transport.request(m, p, b)),
  },
  requestTimeout,
);
/**
 * What answers in seconds, for as long as the server may be there (task 353): one that takes long makes it asked, and
 * with the server out of reach a reading has no answer. A write waits for its own: let go of, it may still arrive after
 * newer ones, and nobody would know of it.
 */
function whileThere(...[method, path, body]: Parameters<Transport["request"]>) {
  return new Promise<TransportAnswer>((answer, failed) => {
    const ended = reach.waits(() => {
      if (method !== "GET") return;
      ended();
      answer({ ok: false, offline: true, message: GIVEN_UP });
    });
    void hostRef.transport.request(method, path, body).then((r) => {
      ended();
      // One given up may be answered after all.
      if (r.ok) reach.tried(true);
      answer(r);
    }, failed);
  });
}
const transport: Transport = {
  async request(method, path, body) {
    const asked = era;
    const r = await slowWatched.request(method, path, body);
    if (r.ok) {
      reach.tried(true);
      if (method !== "GET" && asked === era && r.status < 300)
        offlineCopy.wrote(method, path, body, wholeTexts.get(Object(body)), r.body);
    } else if (r.offline && !r.timedOut) reach.tried(false);
    return asked === era || method !== "GET"
      ? r
      : { ok: false, offline: true, message: "signed out" };
  },
};
/** Whether the server can be reached: asked who is signed in, the smallest question it has. */
const reach = reachOf({
  async ask() {
    if (!configured(useStore.getState().settings)) return "unknown";
    const path = "api/v1/me";
    const began = Date.now();
    const r = await hostRef.transport.request("GET", path);
    if (r.ok) return "yes";
    return r.offline && !wasCut(Date.now() - began, requestTimeout(path)) ? "no" : "unknown";
  },
  changed(lost) {
    useStore.setState({ lost });
    if (lost) return;
    cameBack();
    // A host with a live connection reads everything again when that one opens.
    const { settings } = useStore.getState();
    if (!hostRef.live || settings.live || settings.liveUnsupported) void onChanged("all", pageRole);
  },
  hidden: () => document.visibilityState === "hidden",
});
/** What this page loads as (`init`). */
let pageRole: "main" | "widget" = "main";

/**
 * «Sin conexión», in one place for the top bar and every screen (task 220): the server cannot be reached, or the
 * host's live connection to it is down.
 */
export const isOffline = (s: Pick<State, "settings" | "lost">): boolean =>
  configured(s.settings) &&
  (s.lost || (!!hostRef.live && !s.settings.live && !s.settings.liveUnsupported));

/** The server is there again: what could not load asks by itself, and what was kept on the device goes. */
function cameBack() {
  useStore.setState((s) => ({ back: s.back + 1 }));
  if (hostRef.embed) void sendUnsent();
  if (pageRole !== "main") return;
  copyReadAgain();
  offlineCopy.wake(0);
  void sync().catch(() => 0);
  void sendUnsent();
}
const api = new BoniApi(transport);
const ownWords: Parameters<typeof inAppLanguage>[1] = {
  t: () => useStore.getState().t,
  seen: (type, rows) => {
    // Someone new, or a state not met before: its name comes with the collections (problem 299: the cell said its id).
    if (
      hasUnknownOption(
        get().dataTypes?.find((x) => x.id === type),
        rows,
      )
    )
      void loadDataTypes();
  },
};
const agent = inAppLanguage(new AgentApi(transport), ownWords);
/** The agent's API, for views that read and change things of their own («Modelos»). */
export const agentApi = agent;
/** What this device keeps of the collections, to open and search them without network (docs/datos.md §11). */
export const offlineCopy = new OfflineCopy({
  transport,
  // The installed apps, in their own windows, with someone in (DT-42): a browser may be another's.
  whose: () => {
    const { settings: s } = useStore.getState();
    const keeps = mainWindow && !hostRef.embed && !!(hostRef.desktop || hostRef.phone);
    return keeps && !away ? whoseCopy(s) : null;
  },
  user: () => useStore.getState().settings.user,
  read: (name) => hostRef.store.read(name),
  write: (name, text) => hostRef.store.write(name, text),
  wipe: async () => hostRef.dropDatabases?.(),
  waiting: () => [...madeHere.wrote(), ...unsent.filter((w) => !w.gone).flatMap(wroteOf)],
  change: (ops) => changeMade(ops),
  own: (id, own) => madeHere.own(id, own),
  seen: () => !hostRef.phone || document.visibilityState !== "hidden",
  upToDate: () => copyReadAgain(),
  moved: (state) => screenAgain(state),
});
/** The same questions, answered by this device's copy. */
const keptAgent = inAppLanguage(new AgentApi(offlineCopy.transport), ownWords);
/** A row made here is not in the copy: it is as it waits. */
const keptRow = keptAgent.dataRow;
keptAgent.dataRow = async (id) => {
  const made = madeHere.row(id);
  return made ? rowOfMade(made) : keptRow(id);
};

function changeMade(ops: readonly MadeOp[]) {
  try {
    return hostRef.changeMade?.(ops) ?? null;
  } catch {
    return null;
  }
}
/** What was made and deleted here and the server does not have yet (docs/datos.md §11.6). */
const madeHere = new MadeHere({
  change: changeMade,
  user: () => account,
  can: () => agent.offlineCan(),
  make: (e) => agent.makeRow(e),
  drop: (e) => agent.dropRow(e.id, e),
  later: (e) => (!unreached(e) ? null : e instanceof ApiError && !noSession(e) ? "failed" : "out"),
  refused: whyRefused,
  made: rowArrived,
  dropped: dropArrived,
  renamed: (type, was, now) => {
    unsent = unsent.map((w) => {
      if (w.kind !== "row" || !Object.values(w.values).some((v) => names(v, new Set([was]))))
        return w;
      const values = Object.fromEntries(
        Object.entries(w.values).map(([f, v]) => [f, renamedIn(v, was, now)]),
      );
      return { ...w, values, at: Math.max(Date.now(), w.at + 1) };
    });
    if (unsentKept) keepUnsent();
    rowsChanged(type);
  },
  changed: madeChanged,
  alone: (fn) => alone("boni-made", fn),
});

/** What waits to be sent, as it shows over the copy (DT-45). */
function wroteOf(w: UnsentWrite): Wrote[] {
  if (w.kind === "new-page")
    return [{ row: w.id, made: "page", values: pageValues({ title: "", parent: w.parent }) }];
  if (w.kind === "page") return [{ row: w.id, values: pageValues(w.patch), updated: w.at }];
  return [
    {
      row: w.id,
      values: w.values,
      updated: w.at,
      ...(w.body !== undefined ? { text: w.body } : {}),
    },
  ];
}

/** The server did not answer: it is off, out of reach or too slow, or what stands before it says that it is not there. */
const unanswered = (e: unknown) =>
  e instanceof OfflineError ||
  (e instanceof ApiError && e.status >= 502 && e.status <= 504 && e.code.startsWith("http_"));

export const sayFromCopy = (what: string, at: number | null) => {
  const { [what]: was, ...rest } = get().fromCopy;
  if (at !== null) set({ fromCopy: { ...rest, [what]: at } });
  else if (was !== undefined) set({ fromCopy: rest });
};
/** It is on the screen from this device's copy, not from the server. */
export const isKept = (what: string) => get().fromCopy[what] !== undefined;

/** A server that answers in this long (ms) is the only one drawn: twice would cost more than it saves. */
export const MEANWHILE_MS = 40;
/** What was read of the copy with the server there leaves the memory this long after the last time (ms). */
const LET_GO_MS = 60_000;
let forgetTimer: ReturnType<typeof setTimeout> | undefined;
function forgetSoon() {
  clearTimeout(forgetTimer);
  forgetTimer = setTimeout(() => {
    if (!Object.keys(get().fromCopy).length && !get().findOpen) offlineCopy.reader.forget();
  }, LET_GO_MS);
}

/**
 * Something to show, asked of the server; when it does not answer, of this device's copy (docs/datos.md §11.5), and
 * then `fromCopy` says of when it is, by `what` (none: nothing on the screen says it). Only for what is shown: what
 * decides whether something is still there, or is written, asks the server alone.
 */
export async function orKept<T>(
  what: string | null,
  ask: (a: typeof agent) => Promise<T>,
  /**
   * With the server there, what this device keeps, given while the server's comes (DT-52): only for what is not on the
   * screen yet. The answer is always the server's, and whoever asked puts it over this one.
   */
  meanwhile?: (kept: T) => void,
): Promise<T> {
  const mine = era;
  const kept = async () => {
    const got = await ask(keptAgent);
    if (what !== null && mine === era) sayFromCopy(what, offlineCopy.lastAt);
    return got;
  };
  // Of a row the server does not have yet there is only what is here.
  const id = what?.slice(what.indexOf(":") + 1);
  if (id && madeHere.row(id)) return ask(keptAgent);
  // Known to be out of reach: the copy at once, not after another wait.
  if (get().lost) {
    try {
      return await kept();
    } catch (e) {
      if (e instanceof NotHereError) throw e;
    }
  }
  let waits = true;
  if (meanwhile)
    setTimeout(async () => {
      if (!waits || mine !== era || !offlineCopy.keeps()) return;
      const got = await ask(keptAgent).catch(() => null);
      forgetSoon();
      if (got !== null && waits && mine === era) meanwhile(got);
    }, MEANWHILE_MS);
  try {
    const got = await ask(agent).finally(() => {
      waits = false;
    });
    if (what !== null && mine === era) sayFromCopy(what, null);
    return got;
  } catch (e) {
    if (!unanswered(e) || mine !== era) throw e;
    return await kept().catch((no) => {
      throw no instanceof NotHereError ? no : e;
    });
  }
}

/**
 * The phone's job brought the copy further with this page behind (docs/datos.md DT-51): what is on the screen, read
 * hours ago, is read again. With no network that is the copy's, and nothing older than it is taken for what there is.
 */
async function screenAgain({ types }: CopyState) {
  const mine = era;
  await cellLeft();
  if (mine !== era) return;
  const here = (type: string) => types[type]?.whole === true;
  const { rows, tables, side, view: v } = get();
  const open = side ?? (v.kind === "row" ? v : null);
  await Promise.all([
    loadPages(),
    loadTree(),
    loadDataTypes(),
    // Each asks its collection's tables again too.
    ...Object.keys(rows)
      .filter(here)
      .map((type) => loadRows(type)),
    ...Object.entries(tables)
      .filter(([, t]) => here(t.type) && !rows[t.type])
      .map(([key, t]) => loadTableRows(key, t.type, t.filter, t.controls, true)),
    v.kind === "page" ? openPage(v.id, v) : null,
    open?.type ? rowFromCopy(open.type, open.id) : null,
  ]);
  if (mine === era) refresh();
}

/** The open row as the copy has it now, when that is newer than what is on the screen. */
async function rowFromCopy(type: string, id: string) {
  const asked = rowAsked(id);
  const got = await keptAgent.dataRow(id).catch(() => null);
  const at = offlineCopy.lastAt;
  if (!got || got.updated <= (openedRow(id)?.updated ?? 0)) return;
  await rowCame(type, id, got, asked, true);
  if (get().lost && openedRow(id)) sayFromCopy(`row:${id}`, at);
}

/** The server answers again: everything that was shown from the copy is read from it. */
function copyReadAgain() {
  const kept = Object.keys(get().fromCopy);
  if (!kept.length) {
    // Nothing is read from the copy with the server there: the memory it took goes.
    if (!get().findOpen) offlineCopy.reader.forget();
    return;
  }
  let numbers = false;
  for (const what of kept) {
    const cut = what.indexOf(":");
    const [kind, id] = cut < 0 ? [what, ""] : [what.slice(0, cut), what.slice(cut + 1)];
    const { view: v, side, tables } = get();
    if (kind === "pages") void loadPages();
    else if (kind === "tree") void loadTree();
    else if (kind === "types") void loadDataTypes();
    else if (kind === "rows") void loadRows(id);
    else if (kind === "table" && tables[id]) {
      const { type, filter, controls } = tables[id];
      void loadTableRows(id, type, filter, controls, true);
    } else if (kind === "page" && v.kind === "page" && v.id === id) void openPage(id, v);
    else if (kind === "row" && (side?.id === id || (v.kind === "row" && v.id === id))) {
      const type = side?.id === id ? side.type : v.kind === "row" ? v.type : "";
      if (type) void rowAgain(type, id);
    } else if (kind === "related" && (side?.id === id || (v.kind === "row" && v.id === id)))
      void askRelated(id);
    else if (kind === "title") void loadRecordTitle(id, true);
    // Each says itself that it is the server's again, and leaves with what shows it.
    else if (kind === "blocks") numbers = true;
    else sayFromCopy(what, null);
  }
  if (numbers) refresh();
}

/**
 * What «Buscar» finds by the words typed (task 169): the server says it, and without it this device's copy does, as it
 * goes through the texts (docs/datos.md §11.5): `told` more than once, the last time with nothing `more` to come.
 */
export async function findRecords(
  q: string,
  told: (r: {
    rows: FoundRecord[];
    /** Of his external calendars, and those not looked in (task 386). */
    external?: readonly FoundOutside[];
    missing?: readonly string[];
    kept?: { at: number; missing: readonly string[]; more: boolean };
  }) => void,
  still: () => boolean,
): Promise<void> {
  const mine = era;
  const on = () => still() && mine === era;
  const here = () =>
    offlineCopy.find(
      q,
      ({ rows, at, missing, more }) => told({ rows, kept: { at, missing, more } }),
      on,
    );
  if (
    get().lost &&
    (await here().then(
      () => true,
      () => false,
    ))
  )
    return;
  try {
    const found = await agent.dataSearch(q, deviceZone());
    if (on()) told(found);
  } catch (e) {
    if (!unanswered(e) || !on()) throw e;
    await here().catch(() => {
      throw e;
    });
  }
}

/** «Reintentar» on what is shown from the copy: whether the server is there, and what is on the screen again. */
export function askAgain() {
  if (get().lost) reach.check();
  else copyReadAgain();
}

/** This page's conversation (the server keeps its history per conversation). */
const CONVERSATION = newId();
const queue = new OfflineQueue(store);
export const charts = new ChartRepository(
  () => (configured(useStore.getState().settings) ? api : null),
  store,
);

export function errorText(t: T, e: unknown): string {
  if (e instanceof TimeoutError) return t("error.timeout", { n: e.seconds });
  if (e instanceof NotHereError) return t("offline.notHere");
  if (e instanceof OfflineError) return t("error.offline");
  if (e instanceof NotConfiguredError) return t("error.notConfigured");
  if (e instanceof ApiError) {
    if (e.status === 401) return t("error.session");
    if (isChartGone(e.code)) return t(`chart.${e.code}`);
    // A route the server does not have (its own errors carry a code): it is older than this app.
    if (e.status === 404 && e.code === "http_404") return t("error.serverOld");
    // Only a code came, no words for a person: it is never shown (D-159). 0: an answer that was not Boni's.
    if (e.message === e.code)
      return t(e.status >= 400 && e.status < 500 ? "error.refused" : "error.server");
    return e.message;
  }
  return (e as Error)?.message || t("error.generic");
}

/**
 * Where this device keeps the view each collection has open. Declared before the store, which reads it as it is made:
 * declared after it, the read failed in silence and every collection opened on its first view after a restart.
 */
const ACTIVE_VIEWS = "boni:activeViews";

export const useStore = create<State>(() => ({
  held: [],
  ready: false,
  settings: {
    serverUrl: "",
    hasToken: false,
    user: "",
    device: "",
    legacyToken: false,
    sessionEnded: false,
    live: false,
    theme: "dark",
    language: "es",
    showWidgets: false,
    hiddenWidgets: [],
    autostart: false,
    layerAvailable: false,
  },
  t: translator("es"),
  view: { kind: "home" },
  panel: null,
  apps: null,
  panelEdited: false,
  discardAsk: false,
  tab: "home",
  trail: [],
  ahead: [],
  movingPage: null,
  yourViews: null,
  panelAway: false,
  sidebarOpen: true,
  settingsOpen: false,
  settingsSection: null,
  home: null,
  screens: {},
  editPreview: null,
  options: {},
  chartSpecs: [],
  deleting: [],
  shortcuts: [],
  deletingShortcuts: [],
  catalog: null,
  widgets: [],
  refreshTick: 0,
  recordsTick: 0,
  rowTicks: {},
  pending: 0,
  rejected: [],
  loadError: null,
  lost: false,
  back: 0,
  notLoaded: {},
  fromCopy: {},
  toast: null,
  chat: [],
  chatBusy: false,
  pressing: null,
  starting: {},
  pageLinks: null,
  functions: null,
  packages: null,
  packagesOpen: false,
  pageBlocksOf: {},
  shownTick: 0,
  conversations: null,
  pageChats: {},
  pageChatEdits: {},
  pageChatAsked: null,
  conversationId: null,
  chatsAway: {},
  chatQueue: [],
  chatDrafts: {},
  chatUploads: {},
  tableUploads: {},
  keeping: 0,
  pointing: false,
  live: null,
  modelChoices: {},
  talkAt: null,
  chatList: false,
  today: null,
  todayTotal: 0,
  todayDay: null,
  todayAt: null,
  todayMissed: null,
  todayKept: false,
  todayLeft: [],
  todayLeftTotal: 0,
  todayMissing: null,
  memories: null,
  shared: null,
  shares: null,
  sharing: null,
  rowHistory: false,
  longNotes: {},
  pages: null,
  page: null,
  pageHeld: {},
  pageFocus: null,
  naming: null,
  recordTitles: {},
  chartForPage: null,
  findOpen: false,
  waits: { unsent: [], made: [] },
  waitsOld: false,
  leaving: null,
  trash: null,
  trashNext: null,
  trashPurge: false,
  trashedPages: null,
  fileUse: null,
  seriesAsk: null,
  trashColumns: null,
  dataTypes: null,
  dataUsage: null,
  tree: null,
  recent: [],
  fold: { sections: [], branches: [], pages: [] },
  rows: {},
  tables: {},
  activeViews: readActiveViews(),
  openedNote: null,
  row: null,
  rowDoc: null,
  rowNew: null,
  related: null,
  side: null,
  inSide: false,
  historyMarks: null,
  blockSel: null,
  fileChoice: null,
  inbox: [],
  requests: [],
  cellNotices: [],
  habitNotices: [],
  instructionNotices: [],
  inboxLoading: false,
  deciding: {},
  decideErrors: {},
  inboxOpen: false,
  inboxAsked: false,
  cardFocus: null,
  boniWindow: "closed",
  boniPlace: null,
  chosenRows: {},
  tableNow: {},
  runOpen: null,
  chatAbout: null,
  lit: 0,
  screenLight: null,
  boniFilter: null,
  runs: [],
  refusals: [],
  accuracy: [],
  learning: true,
  learnedCells: null,
  mayAnswerCells: false,
  autoAccept: null,
  confirmFlip: false,
}));

const set = useStore.setState;
const get = useStore.getState;

// ---------- toasts (bottom centre, with Undo, as Boni Calendar) ----------
let toastSeq = 0;
export function toast(text: string, action?: Toast["action"], also?: Toast["also"]) {
  const id = ++toastSeq;
  const next: Toast = { id, text, action, ...(also ? { also } : {}) };
  if (action?.label === get().t("toast.undo"))
    next.action = { ...action, run: canUndo(next, action.run) };
  const over = undos.find((u) => u.toast.id === get().toast?.id);
  if (over) over.under = true;
  set({ toast: next });
  fadeIn(id, DELETE_AFTER_MS);
}
/** The one count of the notice on the screen: one that comes back starts its own, whatever was left of its first. */
let fading: ReturnType<typeof setTimeout>;
function fadeIn(id: number, ms: number) {
  clearTimeout(fading);
  fading = setTimeout(() => fadeToast(id), ms);
}
/** How long a notice stays once the pointer and the focus have left it. */
const TOAST_REST_MS = 1500;
/** Its time is up: it goes, unless the pointer or the focus is on it (problem 234). */
function fadeToast(id: number) {
  if (get().toast?.id !== id) return;
  const on = typeof document !== "undefined" && document.querySelector(HELD_TOAST);
  if (on) return fadeIn(id, TOAST_REST_MS);
  for (const u of undos) u.under = false;
  set({ toast: null });
}
const HELD_TOAST = ".toast:hover, .toast:focus-within";
export const dismissToast = () => set({ toast: null });
/** The notice's button: it goes, and the one it had covered, if it could be undone too, is back. */
export function pressToast(which: "action" | "also" = "action") {
  const action = get().toast?.[which];
  dismissToast();
  action?.run();
}

/** What a notice offered to undo: covered by another one, it comes back when that one is undone (problem 234). */
interface Undoable {
  toast: Toast;
  run: () => void;
  /** Another notice took its place before its time was up. */
  under: boolean;
}
const MAX_UNDOS = 20;
let undos: Undoable[] = [];
function canUndo(it: Toast, undo: () => void): () => void {
  const u: Undoable = {
    toast: it,
    under: false,
    run: () => {
      if (!undos.includes(u)) return;
      undos = undos.filter((x) => x !== u);
      if (get().toast?.id === it.id) dismissToast();
      undo();
      const before = undos.findLast((x) => x.under);
      if (!before || get().toast) return;
      before.under = false;
      set({ toast: before.toast });
      fadeIn(before.toast.id, DELETE_AFTER_MS);
    },
  };
  undos = [...undos, u].slice(-MAX_UNDOS);
  return u.run;
}
/** `commit` once the notice just shown is gone, however long it is held: until then its Undo costs nothing. */
function afterToast(forget: () => void, commit: () => void): () => void {
  const id = toastSeq;
  let timer: ReturnType<typeof setTimeout>;
  const look = () => {
    if (get().toast?.id === id) timer = setTimeout(look, 250);
    else {
      forget();
      commit();
    }
  };
  timer = setTimeout(look, DELETE_AFTER_MS);
  return () => clearTimeout(timer);
}

/** Where the user is, as Ctrl+Z tells one place from another (`core/steps.ts`). */
const placeNow = (): string => {
  const v = get().view as { kind: string; type?: string; id?: string };
  return [v.kind, v.type ?? "", v.id ?? ""].join("/");
};
/**
 * A toast that says a change made and offers to take it back: with its «Deshacer», or with Ctrl+Z in the same place
 * once the toast is gone (task 219). `place`, where it was asked for: the server may answer once the user is elsewhere.
 */
export function toastUndo(
  text: string,
  undo: () => unknown,
  place = placeNow(),
  also?: Toast["also"],
): () => void {
  const forget = () => {
    undos = undos.filter((u) => u.toast.id !== id);
    drop();
  };
  const action = {
    label: get().t("toast.undo"),
    run: () => {
      forget();
      undo();
    },
  };
  toast(text, action, also);
  const id = toastSeq;
  // By the keys as by its notice, which goes with it.
  const notice = undos.at(-1);
  const drop = addStep(place, {
    undo: () => (notice && undos.includes(notice) ? notice.run() : undo()),
  });
  return forget;
}
/** Ctrl+Z (or, with `redo`, Ctrl+Shift+Z) on what is not a page's text; false when nothing was changed here. */
export function undoStep(redo = false): boolean {
  return runStep(stepPlaces(), redo);
}
/** Where a decision of the Bandeja is kept for Ctrl+Z: it lies over any screen (task 225, problem 355). */
export const INBOX = "inbox";
/** The last notice of one: while it is on the screen Ctrl+Z is its «Deshacer», wherever the inbox was closed to. */
let inboxNotice = 0;
/** The places whose last change Ctrl+Z takes back now: the screen, and the inbox while it is in sight. */
function stepPlaces(): string[] {
  const { view, tab, inboxOpen, toast } = get();
  const inbox =
    inboxOpen ||
    view.kind === "inbox" ||
    view.kind === "proposal" ||
    (onPhone() && tab === "inbox") ||
    toast?.id === inboxNotice;
  // Writing a page's text, the keys are the text's.
  const at = typeof document === "undefined" ? null : document.activeElement;
  const typing = at instanceof HTMLElement && at.isContentEditable;
  return inbox && !typing ? [placeNow(), INBOX] : [placeNow()];
}
/**
 * Whether the last change made here was outside the page's text: Ctrl+Z is then that one's. With `redo`, whether the
 * first one to do again was. A step that also changed the page (a chart deleted) is the step's. With the text's all
 * undone, what was changed before it follows (a page deleted), but not the row's own title and values (problem 13).
 */
export const stepIsLast = (redo = false) => {
  const step = lastStepAt(stepPlaces(), redo);
  if (!step) return false;
  const { past, future } = historyNow();
  const value = !redo && lastStepIsValue(stepPlaces());
  const next = redo ? future.at(-1) : (past.at(-1) ?? (value ? future.at(-1) : undefined));
  const text = next?.at;
  return !text || (redo ? step <= text : step >= text);
};

/** Why something is not here (`notLoaded`); null once it is. */
function sayLoaded(what: string, e: unknown) {
  const { [what]: was, ...rest } = get().notLoaded;
  if (e !== null) set({ notLoaded: { ...rest, [what]: failedOf(e) } });
  else if (was) set({ notLoaded: rest });
}

/** The same of what the agent keeps: with it off there is nothing of it to read, and nothing to try again. */
const sayAsked = (what: string, e: unknown) =>
  sayLoaded(what, e instanceof ApiError && e.code === "agent-off" ? null : e);

// ---------- start ----------
function applySettings(settings: ClientSettings) {
  // The same words while the language is the same: the desktop sends its settings whenever its live connection
  // changes state, and a new `t` re-ran every screen's effects that read it (it put «Ejecuciones» back to its first
  // fifty after «Ver más»).
  const same = get().settings.language === settings.language;
  setFormatLanguage(settings.language);
  set({ settings, t: same ? get().t : translator(settings.language) });
  if (!same) languageChanged();
  sayTray();
}
/** The desktop's tray: its words in the app's language, and an entry for each form there is (D-177). */
function sayTray() {
  const { t, home } = get();
  hostRef.desktop?.setLabels({
    ...(mainWindow && home ? { forms: quickButtons(home) } : {}),
    ...Object.fromEntries(
      [
        "open",
        "capture",
        "widgets",
        "autostart",
        "refresh",
        "settings",
        "quit",
        "copyLate",
        "noPassword",
      ].map((k) => [k, t(`tray.${k}`)]),
    ),
  });
}

/** Titles read in another language, with what was deleted for good said in this one. */
function purgedIn(t: T, titles: Record<string, string>): Record<string, string> {
  const words = (["es", "en"] as const).map((l) => translator(l)("db.rel.purged"));
  return Object.fromEntries(
    Object.entries(titles).map(([id, x]) => [id, words.includes(x) ? t("db.rel.purged") : x]),
  );
}

/**
 * Another language: Boni's own names on the screen are said in it at once (ownNames.ts), and what the server words (a
 * chart's months) is asked again. The server is told too, for what it writes on its own.
 */
function languageChanged() {
  const { t, dataTypes, pages, page, rows, recent, refreshTick } = get();
  const own = new Map(
    (pages ?? []).filter((p) => p.template).map((p) => [p.id, pageIn(t, p).title]),
  );
  const types = dataTypes && typesIn(t, dataTypes);
  for (const d of types ?? []) if (isOwnType(d.id)) own.set(d.id, d.name);
  charts.invalidate();
  set({
    dataTypes: types,
    pages: pages?.map((p) => pageIn(t, p)) ?? null,
    page: page?.spec.template ? { ...page, title: ownName(t, page.title, "page") } : page,
    rows: Object.fromEntries(
      Object.entries(rows).map(([type, r]) => [
        type,
        {
          ...r,
          ...(isOwnType(type) ? { rows: rowsIn(t, type, r.rows) } : {}),
          titles: purgedIn(t, r.titles),
        },
      ]),
    ),
    recent: recent.map((r) => ({ ...r, title: own.get(r.id) ?? r.title })),
    refreshTick: refreshTick + 1,
  });
  tellLanguage();
}

/** What Boni writes on its own (a notice, the name of something new) is in the app's language: the server keeps it. */
let toldLanguage = "";
function tellLanguage() {
  const { settings } = get();
  const now = `${settings.user} ${settings.language}`;
  if (!mainWindow || !inAccount(settings) || toldLanguage === now) return;
  toldLanguage = now;
  // Not reached, or a server before it: told again at the next start or change.
  agent.setLanguage(settings.language).catch(() => {
    if (toldLanguage === now) toldLanguage = "";
  });
}

async function countQueue() {
  const items = await queue.items();
  set({
    pending: items.filter((i) => isUnsent(i)).length,
    rejected: items.filter((i) => i.error),
  });
}

/**
 * Starts the page: settings, what the device kept, shell events. Widget pages load less; a peek (a note opened from
 * another app, in a small window that closes when it loses the focus) loads as little as a widget. `own`: a page or a
 * collection in a window of its own (task 170), which is a main one but for what only that has (`ownWindow`).
 */
export async function init(kind: "main" | "widget" | "peek" | "own", h: Host = defaultHost) {
  const role = kind === "peek" ? "widget" : kind === "own" ? "main" : kind;
  pageRole = role;
  hostRef = h;
  mainWindow = role === "main";
  ownWindow = kind === "own";
  wasPhone = onPhone();
  applySettings(await h.getSettings());
  // Signed out, or its session over, as the window opens: the device's copies of it go unseen.
  away = mainWindow && signedOut(get().settings);
  if (away && !ownWindow) await nobodyIn(get().settings.user);
  if (kind !== "widget") window.addEventListener("keydown", zoomKeys);
  account = get().settings.user;
  const [
    widgets,
    specs,
    catalog,
    home,
    screens,
    options,
    shortcuts,
    pages,
    last,
    kept,
    launch,
    cells,
  ] = await Promise.all([
    readJson<{ widgets: Widget[] }>(h.store, FILES.widgets),
    readJson<{ charts: unknown[] }>(h.store, FILES.charts),
    readJson<ChartCatalog>(h.store, FILES.catalog),
    readJson<unknown>(h.store, FILES.home),
    readJson<Record<string, unknown>>(h.store, FILES.screens),
    readJson<Record<string, Option[]>>(h.store, FILES.options),
    readJson<{ shortcuts: unknown[] }>(h.store, FILES.shortcuts),
    readJson<{ pages: PageInfo[] }>(h.store, FILES.pages),
    readJson<{ page: Page }>(h.store, FILES.lastPage),
    h.store.read(UNSENT_FILE).catch(() => null),
    // A boni:// link that made the window (Boni Calendar's «Abrir en Boni»): taken before anything is painted.
    role === "main" ? (h.desktop?.takeLaunch?.() ?? addressLaunch(h)) : null,
    kind === "main" ? heldKept() : [],
  ]);
  // Its page or its collection has the whole window (task 170).
  if (ownWindow) set({ sidebarOpen: false });
  // Two of the same page (two tabs of a browser closed with it unsaved) are joined, and kept as one.
  const left = fromDevice(kept);
  takeUnsent(left);
  unsentKept = left.length > 0;
  // A widget never keeps what it only read: gone from the device's list, it was sent (`ticksKept`).
  if (kind === "widget") keptAt = Date.now();
  wasOut = unsentKept;
  takeLeft(kept);
  // One past a limit waits for its change, and one in the trash for «Restaurar», not for the server.
  unreachable = unsent.some((w) => !w.gone && !pageOver(w).length);
  if (unsent.length + leftNotes.length < left.length) keepUnsent();
  showGone();
  // Before anything kept is sent: what arrives takes its cell out of the notice (`notHeld`).
  if (kind !== "widget") keepHeld(kind === "main", cells);
  void readJson<{ items?: unknown }>(h.store, FILES.recent).then((r) => {
    const ok = (x: unknown): x is Recent => {
      const o = x as Partial<Record<string, unknown>> | null;
      return (
        !!o &&
        typeof o.id === "string" &&
        typeof o.title === "string" &&
        (o.kind === "page" ||
          o.kind === "collection" ||
          (o.kind === "row" && typeof o.type === "string"))
      );
    };
    if (Array.isArray(r?.items)) set({ recent: r.items.filter(ok).slice(0, RECENT_MAX) });
  });
  void readJson<{ [K in keyof Fold]?: unknown }>(h.store, FILES.sidebar).then((f) => {
    const ids = (v: unknown) =>
      Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, 500) : [];
    if (f)
      set({ fold: { sections: ids(f.sections), branches: ids(f.branches), pages: ids(f.pages) } });
  });
  // The device's copy of the pages and of the last one opened: the window opens on it without network.
  // With the pages made here that the server has not made yet (task 109): they were kept with what was typed in them.
  const cachedPages = Array.isArray(pages?.pages)
    ? withMade(pagesOver(pages.pages.map((p) => pageIn(get().t, p))))
    : unsent.some((w) => w.kind === "new-page")
      ? withMade([])
      : null;
  // What is typed on it before the server's copy comes is made on this one, the server's as it was here (task 209).
  const lastPage =
    last?.page && cachedPages?.some((p) => p.id === last.page.id)
      ? overPage(pageSends.arrived(last.page), unsent)
      : null;
  keptShown = lastPage?.id ?? null;
  // Reloaded, the window comes back to the screen it was on; a link says another.
  const was = role === "main" && !launch && !away && !h.embed ? placeKept(account) : null;
  const place = was && inLayout(was.at, onPhone());
  // Opened on another screen, what «Nueva» held is not for the next «Nueva» (AU-61).
  const canvas = place?.view.kind === "flows" && place.view.automation === null;
  if (role === "main" && !h.embed && !canvas) forgetNew();
  const start: View | null = lastPage && { kind: "page", id: lastPage.id };
  // On the phone `home` in another place than Inicio is that place's own screen.
  const own = place?.view.kind === "home" && !(onPhone() && place.tab !== "home");
  const opens = place && !own ? place.view : start;
  if (opens && !(launch && launchView(launch))) leftOn = openKey(opens);
  set({
    widgets: widgets?.widgets ?? [],
    chartSpecs: (specs?.charts ?? []).map(parseSpec),
    shortcuts: (shortcuts?.shortcuts ?? []).map(parseShortcut),
    catalog,
    home: home ? parseScreen(home) : null,
    screens: Object.fromEntries(Object.entries(screens ?? {}).map(([k, v]) => [k, parseScreen(v)])),
    options: options ?? {},
    pages: cachedPages,
    // The window opens on what the link names, loading (task 169); otherwise on the last page.
    ...(role === "main" && launch && launchView(launch)
      ? { view: launchView(launch) as View }
      : role === "main"
        ? {
            // The last page stays behind another screen, for Esc; never behind another page.
            page: opens?.kind === "page" && opens.id !== lastPage?.id ? null : lastPage,
            ...(opens ? { view: opens } : {}),
            ...(was && place ? { tab: place.tab, trail: was.trail } : {}),
          }
        : {}),
    ready: true,
  });
  h.onEvent((e) => {
    if (e.type === "tick") void onTick(e.minute, role, e.queue !== false);
    else if (e.type === "run") {
      if (role === "main" && e.state !== "running") void readWaiting(e.run);
    } else if (e.type === "elsewhere") {
      if (role === "main") void (e.left ? leftElsewhere() : Promise.resolve()).then(catchUp);
    } else if (e.type === "changed") void onChanged(e.what, role);
    else if (e.type === "refresh") void onChanged("all", role);
    else if (e.type === "network") reach.check();
    else if (e.type === "navigate") navigate(e.screen);
    else if (e.type === "settings") onSettingsChanged(e.settings);
    // The update of the apps is the main window's to say, and to start Boni again for.
    else if (e.type === "apps" && role === "main" && !ownWindow) onAppsState(e.state);
  });
  // The network came or went, or the window shows again after being left without it.
  window.addEventListener("offline", reach.check);
  window.addEventListener("online", reach.check);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible") return;
    // The phone's network may have gone while nobody looked, and nothing says so to a page that is hidden.
    if (get().lost || h.phone) reach.check();
    // On a phone, what the app sent while the page was hidden.
    offlineCopy.takeSent();
    // And what it brought to the copy.
    if (h.phone) void offlineCopy.look();
    offlineCopy.wake();
  });
  window.addEventListener("focus", () => offlineCopy.wake());
  if (role === "main") {
    madeHere.read();
    void offlineCopy.start();
  }
  if (navigator.onLine === false) reach.check();
  onCutPaste(document, (max) => toast(get().t("limit.cut", { max: countText(max) })));
  if (role === "main") {
    // What was typed in the last moment is sent as the window goes, and kept on the device until it is answered.
    window.addEventListener("pagehide", () => {
      leaveTyping();
      flushPage();
      void flushRowBody();
      keepUnsent();
      flushBoniWindow();
    });
    // A phone's browser or WebView may drop a tab in the background with no `pagehide`: what is pending goes, and
    // the list is kept, as it hides. Not on the desktop, whose window hides to the tray and quits with `pagehide`.
    if (!h.desktop)
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState !== "hidden") {
          // Back on a phone: the app may have sent what was kept while the page was hidden (task 109).
          if (h.phone && document.visibilityState === "visible") void forgetSent();
          return;
        }
        leaveTyping();
        flushPage();
        void flushRowBody();
        keepUnsent();
      });
    document.addEventListener("visibilitychange", () => void catchUp());
    window.addEventListener("focus", () => void catchUp());
    void sendUnsent();
    if (!ownWindow) void restoreBoniWindow();
    void countQueue();
    // The captures too, which only one window sends: an app opened for less than a minute left them there (task 343).
    if (!ownWindow) void sync().catch(() => 0);
    void reloadAll();
    // Boni may have been in the tray while its server was updated, or the window closed while the apps were.
    if (!ownWindow) {
      void lookApps().catch(() => undefined);
      void readAppsState().catch(() => undefined);
    }
    if (place) void readPlace(place.view);
    if (!h.embed)
      useStore.subscribe((s, prev) => {
        if (s.view !== prev.view || s.tab !== prev.tab || s.trail !== prev.trail)
          if (away) forgetPlace();
          else keepPlace(s, onPhone());
      });
    if (ownWindow) {
      const say = () => h.desktop?.windowShows?.(screenShown());
      say();
      useStore.subscribe((s, prev) => s.view !== prev.view && say());
    }
    void h.phone?.takeLaunch().then((target) => target && navigate(target));
    if (launch) navigate(launch);
    // A note asked for while the window was opening (a boni:// link) comes now that the page listens.
    h.desktop?.pageReady?.();
    publishTargets();
    if (!h.desktop && !h.phone) {
      // A plain browser has no shell sending ticks: keep its own minute.
      let minute = 0;
      setInterval(() => void onTick(++minute, role), 60_000);
    }
  } else if (kind === "peek") {
    // A note's text typed a moment before the peek closes is sent as it goes, and kept until it is answered.
    window.addEventListener("pagehide", () => {
      leaveTyping();
      void flushRowBody();
      keepUnsent();
    });
    h.desktop?.pageReady?.();
    h.embed?.ready();
    // In Boni Calendar's peek no other window sends what was typed here without a connection (task 280).
    if (h.embed) {
      if (!unsentKept) h.embed.waits?.(false);
      void sendUnsent();
      setInterval(() => void sendUnsent(), 60_000);
    }
  } else {
    chartsRead = loadCharts().catch(() => undefined);
  }
}

/** The charts as the server has them now (or not to be had), for a widget that is drawn once (Picture.tsx). */
export let chartsRead: Promise<unknown> = Promise.resolve();

/**
 * What a plain browser's address asks for, once (`?open=proposal:<id>`, Boni Calendar's button in a proposal; task
 * 218): only a proposal waiting in the inbox, which the page shows and never decides by itself.
 */
function addressLaunch(h: Host): string | null {
  if (h.desktop || h.phone || h.embed) return null;
  const open = new URLSearchParams(location.search).get("open");
  if (open === null) return null;
  // Reloaded, the page opens where it was left.
  window.history.replaceState(window.history.state, "", location.pathname);
  return /^proposal:[A-Za-z0-9_-]{1,100}$/.test(open) ? open : null;
}

/** The record a «note:» screen names and, of one that is a whole series, which day of it: `note:<id>[@YYYY-MM-DD]`. */
function noteOf(screen: string): { id: string; day?: string } {
  const [, id = "", day] = /^note:(.*?)(?:@(\d{4}-\d\d-\d\d))?$/s.exec(screen) ?? [];
  return { id, ...(day && isDay(day) ? { day } : {}) };
}

/**
 * What a window made by a link shows from its first paint (task 169; decided 2026-11-30: a link opened another
 * page first and only then the note): the note loading, or the proposal; nothing for other screens.
 */
function launchView(screen: string): View | null {
  if (/^note:[A-Za-z0-9_-]{1,100}(?:@\d{4}-\d\d-\d\d)?$/.test(screen))
    return { kind: "row", type: "", ...noteOf(screen) };
  if (/^proposal:[A-Za-z0-9_-]{1,100}$/.test(screen))
    return { kind: "proposal", id: screen.slice(9), back: { kind: "home" } };
  if (/^page:[A-Za-z0-9_-]{1,100}$/.test(screen)) return { kind: "page", id: screen.slice(5) };
  if (screen === "today" && !onPhone()) return { kind: "today" };
  const shown = viewOf(`@${screen}`);
  if (shown) return { kind: "collection", type: shown.type };
  if (/^collection:[A-Za-z0-9_-]{1,100}$/.test(screen))
    return { kind: "collection", type: screen.slice(11) };
  return null;
}

/** The launcher's or the tray's way to a form; open with something typed in it, that one stays (task 332). */
function openCapture(id: string) {
  const { panel, panelEdited } = get();
  if (panel?.kind !== "screen" || panel.id !== id || !panelEdited) openScreen(id);
}
/** «Apuntar» of an app just opened from outside, which has not been told yet what there is to note down in. */
async function firstCapture() {
  const home = get().home ?? (await api.home().catch(() => null));
  // Not even now: a form this device has kept.
  const id = home
    ? quickButtons(home)[0]?.screen
    : Object.keys(get().screens).find((x) => x.startsWith("capture-"));
  if (id) openCapture(id);
  else toast(get().t(home ? "quick.none" : "error.offline"));
}
/** What the tray, a widget or a phone's launcher shortcut asks the main window to show. */
export function navigate(screen: string) {
  if (screen.startsWith("note:")) {
    const { id, day } = noteOf(screen);
    void openNoteAt(id, day);
  } else if (screen.startsWith("proposal:")) void openProposal(screen.slice(9));
  else if (screen === "blank") {
    // The peek was hidden: its next note starts empty, never showing the last one for a moment.
    void flushRowBody();
    set({ row: null, rowDoc: null, view: { kind: "home" } });
  } else if (screen.startsWith("page:")) {
    fromOutside();
    void openPage(screen.slice(5));
  } else if (screen.startsWith("collection:")) {
    fromOutside();
    openCollection(screen.slice(11));
  } else if (viewOf(`@${screen}`)) {
    // A widget with a view he saved (task 336): that view, open in its collection; its first when it is gone.
    const { type, view } = viewOf(`@${screen}`) as ViewOf;
    fromOutside();
    chooseView(type, view);
    openCollection(type);
  } else if (screen === "settings" || screen.startsWith("settings:"))
    openSettings(true, screen.slice(9) || null);
  else if (screen === "chat") openChatFromOutside();
  else if (screen === "talk") {
    // Asked for in a window of its own (task 170): over what this one shows, which stays.
    fromOutside();
    openBoniWindow();
  } else if (screen.startsWith("conversation:")) {
    fromOutside();
    const [, conversation = "", turn, run = ""] = screen.split(":");
    if (turn) void openTalkAt({ conversation, turn, run, words: [], mine: true }, true);
    else void openConversation(conversation, true);
  } else if (screen === "inbox") {
    fromOutside();
    showInbox();
  } else if (screen === "today") {
    // A widget of the day (task 325): on the phone, Inicio says it.
    fromOutside();
    if (onPhone()) showTab("home");
    else showToday();
  } else if (screen === "capture" || screen.startsWith("capture:")) {
    const id = screen.slice("capture:".length) || quickButtons(get().home)[0]?.screen;
    if (id) openCapture(id);
    else void firstCapture();
  } else if (screen.startsWith("shortcut:")) {
    const sc = get().shortcuts.find((x) => x.id === screen.slice(9));
    // One that saves at once leaves what is open, and what is typed in it, as it is.
    if (!get().panelEdited) set({ panel: null });
    if (sc) void runShortcut(sc);
    else toast(get().t("shortcut.gone"));
  } else if (screen.startsWith("chart:")) {
    const id = screen.slice(6);
    overPanel(() => {
      set({ panel: null, tab: "home" });
      if (get().chartSpecs.some((c) => c.id === id)) showChart(id);
      else toast(get().t("shortcut.chartGone"));
    });
  } else if (screen.startsWith("edit:")) {
    const spec = get().chartSpecs.find((c) => c.id === screen.slice(5));
    if (spec) openEditor(spec);
  } else if (RUN_SCREEN.test(screen)) {
    // The notice of a run (AU-102): that run, open in its automation's «Ejecuciones», on the phone in «Páginas».
    const [, automation, run] = screen.split(":");
    fromOutside();
    // A form with something typed in it stays, asking on the phone (`clearForOutside`).
    const open = () => set({ view: automationView(automation as string, { run }) });
    if (onPhone()) void inPages(open);
    else open();
  } else showStart();
}
/** `run:<automation>:<run>`: what a notice of a run asks to show (notices.cjs, Notices.kt; AU-102, AU-247). */
const RUN_SCREEN = /^run:[A-Za-z0-9_-]{1,80}:[A-Za-z0-9_-]{1,80}$/;

/**
 * What is over the screen goes, for something asked from outside the app to be seen. What was typed is never dropped: a
 * record's text is sent first, and a panel with something typed in it asks before it goes on the phone, where it covers
 * the screen; on the computer it stays, beside what was asked for.
 */
function clearForOutside() {
  void flushRowBody();
  openSettings(false);
  set({ chatList: false, findOpen: false });
  if (get().panel && (onPhone() || !get().panelEdited)) dismissPanel();
}

/** The same, with the trash put away too. */
function fromOutside() {
  clearForOutside();
  closeTrash();
}

/**
 * Boni's circle and widget on the phone (task 115, F9): the conversation, the last one, over whatever was open, as the
 * desktop's circle opens it over the screen.
 */
function openChatFromOutside() {
  clearForOutside();
  showTab("boni");
}

function onSettingsChanged(s: ClientSettings) {
  const before = get().settings;
  const left =
    mainWindow && inAccount(before) && (!inAccount(s) || (before.user && before.user !== s.user));
  if (left) leaveAccount(before.user);
  const wasOffline = isOffline(get()) || !configured(before) || before.sessionEnded;
  applySettings(s);
  const back = away && inAccount(s);
  if (back) away = false;
  accountIs(s.user);
  if (back) comeBack(s.user);
  if (before.user !== s.user || before.hasToken !== s.hasToken || back)
    void offlineCopy.look().then(() => offlineCopy.wake(0));
  if (wasOffline && configured(s) && !s.sessionEnded && !isOffline(get())) cameBack();
  if (
    before.serverUrl !== s.serverUrl ||
    before.user !== s.user ||
    before.hasToken !== s.hasToken ||
    back
  ) {
    charts.invalidate();
    set({ options: {} });
    if (configured(s)) void reloadAll();
  }
}

// ---------- the account that leaves (core/account.ts) ----------
/** This is the app's own window: a widget and the peek keep what they show. */
let mainWindow = false;
/**
 * A page or a collection in a window of its own on the desktop (task 170, I-47). It is a main window to read and write
 * in; the conversation, the Bandeja, Ajustes and what the device remembers of the main window are that one's (`toMain`,
 * `keep`), so two windows never write them over each other.
 */
let ownWindow = false;
export const inOwnWindow = () => ownWindow;
/** What only the main window has (`navigate`): asked for in a window of its own, that one comes up on it. */
function toMain(screen: string): boolean {
  if (!ownWindow) return false;
  hostRef.desktop?.openMain(screen);
  return true;
}
/** The open screen as the shell names it, for the ones another window can open; "" for the rest. */
export function screenShown(): string {
  const { view, conversationId } = get();
  if (view.kind === "page") return `page:${view.id}`;
  if (view.kind === "chat") return conversationId ? `conversation:${conversationId}` : "talk";
  if (view.kind === "collection") return `collection:${view.type}`;
  return view.kind === "row" ? `note:${view.id}` : "";
}
/** Whether a page or a collection can be taken to a window of its own here: the desktop app's main window. */
export const opensWindows = () => !ownWindow && !!hostRef.desktop?.openWindow;
/** How long a window waits for what was just typed to reach the server, to open with it. */
const WINDOW_WAIT_MS = 1500;
/** A page or a collection in a window of its own (`page:<id>`, `collection:<id>`), what was being written sent first. */
export async function openInWindow(screen: string) {
  const page = screen.startsWith("page:") ? screen.slice(5) : "";
  flushPage();
  const sent = Promise.all([flushRowBody(), page ? pageStored(page) : true]);
  await Promise.race([sent, new Promise((done) => setTimeout(done, WINDOW_WAIT_MS))]);
  // Made here and not on the server yet: another window would find no page.
  if (page && creating(unsent, page)) return toast(get().t("window.notYet"));
  hostRef.desktop?.openWindow?.(screen);
}
/** A window of its own closed: what it could not send, and the cells it left undecided, are this one's. */
async function leftElsewhere() {
  if (holdsCells) addHeld(await heldKept());
  offlineCopy.takeSent();
  await sendUnsent();
}
/**
 * What this window shows, in the main one, and this one closed. Not while something here is saved nowhere, which would
 * go with it: a text over its limit, a form being filled in, a message that did not arrive or is not sent.
 */
export async function backToMain() {
  flushPage();
  await Promise.race([flushRowBody(), new Promise((done) => setTimeout(done, WINDOW_WAIT_MS))]);
  const s = get();
  const talking =
    s.view.kind === "chat" &&
    (s.chatBusy || !!s.chat.at(-1)?.error || !!draftIn(s.chatDrafts, s.conversationId).text);
  if (onlyHere() || (s.panel && s.panelEdited) || talking) return toast(s.t("window.holds"));
  hostRef.desktop?.openMain(screenShown() || undefined);
  hostRef.desktop?.closeWindow?.();
}
/** Nobody is in, after an account was: nothing of one is shown nor kept. */
let away = false;
/** Whether the account that is in now is still in, asked later: what is sent late is never sent as another's. */
export function sessionHere(): () => boolean {
  const mine = era;
  return () => mine === era;
}
/** What was on the screen and cannot be kept on the device, for the same account to find it again. */
let leftBy: { user: string; at: Visited; conversation: string | null } | null = null;
/** The device's file of what is put aside, written and read one after another. */
const asides = new Serial();

/** `user` is out: what it was writing is kept for it, and nothing of it stays on the screen nor on the device. */
function leaveAccount(user: string) {
  forgetVoice();
  forgetFiles();
  leaveTyping();
  flushPage();
  void flushRowBody();
  keepUnsent();
  editorsLeft();
  const s = get();
  leftBy = { user, at: screenOf(s, onPhone()), conversation: s.conversationId };
  const typed = {
    drafts: withQueued(draftsToKeep(s), wordsInCards(s)),
    longNotes: { ...s.longNotes },
  };
  // A form being filled in stays, unseen, with the screen it is drawn from: nowhere else has what was typed.
  const panelAway = s.panel !== null && s.panelEdited;
  const form = s.panel?.kind === "screen" ? s.panel.id : "";
  const charted = s.chartSpecs.map((c) => c.id);
  era++;
  away = true;
  namedBefore.clear();
  relatedShow.clear();
  // What was being read of its collections is nobody's.
  readings.clear();
  tableReadings.clear();
  listRead = -1;
  readTalkWhole();
  // Its copy leaves the device with it, from any window (docs/datos.md DT-44).
  void offlineCopy.clear();
  undos = [];
  clearSteps();
  mailboxView = null;
  clearTimeout(windowTimer);
  windowTimer = undefined;
  const screen = s.screens[form];
  set({
    ...nobody(),
    screens: panelAway && screen ? { [form]: screen } : {},
    panelAway,
    ...(panelAway ? {} : { panel: null, ...FRESH_PANEL }),
  });
  refresh();
  if (ownWindow) {
    // The rest of the device's files are the main window's to put away; this one's texts go after them.
    const { longNotes } = typed;
    if (Object.keys(longNotes).length)
      setTimeout(() => void putAside(store, user, { drafts: {}, longNotes, queue: [] }), 500);
    return;
  }
  void asides
    .run(async () => {
      await putAside(store, user, { ...typed, queue: [] });
      await queue.takeAll((items) =>
        putAside(store, user, { drafts: {}, longNotes: {}, queue: items }),
      );
      await forgetDevice(charted);
      await countQueue();
    })
    .catch(() => undefined);
}

/**
 * Words of `user`'s that did not arrive, known once its account had left: the answer to them came after. They go to
 * their conversation's bar, put aside while the account is not in; never to another's, nor sent as another's.
 */
function giveBack(user: string, said: Said) {
  const keep = () => {
    if (!away && account === user)
      return set((s) => ({ chatDrafts: withQueued(s.chatDrafts, [said]) }));
    void asides
      .run(() => putAside(store, user, { drafts: {}, longNotes: {}, queue: [] }, [said]))
      .catch(() => undefined);
  };
  // After the main window's own (`leaveAccount`).
  if (ownWindow && away) setTimeout(keep, 500);
  else keep();
}

const leftToast = (t: State["t"], name: string, n: number) =>
  t(n ? "auto.save.leftMore" : "auto.save.left", { name, n });
/** `user` is in, after nobody was: what was kept of it is its window's again. */
function comeBack(user: string) {
  const mine = leftBy?.user === user ? leftBy : null;
  leftBy = null;
  const form = mine !== null && get().panelAway;
  if (get().panelAway) set({ panelAway: false, ...(mine ? {} : { panel: null, ...FRESH_PANEL }) });
  showGone();
  if (holdsCells) void heldKept().then((cells) => account === user && addHeld(cells));
  // What was put aside is the main window's again.
  if (!ownWindow)
    void asides
      .run(async () => {
        const kept = await takeAside(store, user);
        if (!kept) return;
        set((s) => ({
          chatDrafts: { ...kept.drafts, ...s.chatDrafts },
          longNotes: { ...kept.longNotes, ...s.longNotes },
        }));
        await queue.putBack(kept.queue);
        await countQueue();
        // At once, as the rest of what waited: not at the next minute (task 343).
        if (get().settings.user === user) void sync().catch(() => 0);
      })
      .catch(() => undefined);
  // Where it was, unless a page it wrote in is no more.
  if (mine && mine.at.view.kind !== "home") returnTo(mine.at, [], [], form);
  else if (mine) set({ tab: mine.at.tab });
  // The conversation he was in, where what he was writing is.
  const { conversationId } = get();
  if (mine?.conversation && !conversationId) {
    set({ conversationId: mine.conversation });
    // Not read, it is said and stays open: what he was writing in it is there.
    void loadTurns(mine.conversation);
  }
  // An automation's editor goes on with what it owed as it opens; one that is not on the screen is said.
  const { view, t } = get();
  const open = view.kind === "flows" ? view.automation : undefined;
  const [left, ...more] = ownWindow ? [] : allLeft(user).filter((x) => x.id !== open);
  if (left)
    toast(leftToast(t, left.name || t("auto.newName"), more.length), {
      label: t(DO.open),
      run: () => showAutomation(left.id),
    });
}

/** The window opens with `user`'s session over (it was ended while it was closed): as `leaveAccount`, from the device. */
async function nobodyIn(user: string) {
  void offlineCopy.clear();
  if (user) {
    const { drafts } = readKept(await readJson<unknown>(store, FILES.boniWindow));
    await putAside(store, user, { drafts, longNotes: {}, queue: [] });
    await queue.takeAll((items) =>
      putAside(store, user, { drafts: {}, longNotes: {}, queue: items }),
    );
  }
  await forgetDevice([]);
}

/** The device's copies of an account, off it: all but what was typed and waits (`charted`: its charts). */
async function forgetDevice(charted: readonly string[]) {
  const names = (await store.names?.()) ?? [];
  // Of `made-offline.json`, what the server took goes with the copy (`clear`); what it did not waits, as the rest here.
  const waits = [UNSENT_FILE, HELD_FILE, ASIDE_FILE, "queue.json", OFFLINE_FILE, MADE_FILE];
  await Promise.all(
    names.filter((n) => !waits.includes(n)).map((n) => store.remove(n).catch(() => undefined)),
  );
  await charts.forgetAll(charted);
}

async function reloadAll() {
  if (away || !configured(get().settings)) return;
  set({ loadError: null });
  await Promise.all([
    loadCharts().catch((e) => set({ loadError: errorText(get().t, e) })),
    loadWidgets().catch(() => undefined),
    loadCatalog(true).catch(() => undefined),
    loadShortcuts().catch(() => undefined),
    takeRefused().catch(() => undefined),
    prefetch(),
    startPages(),
  ]);
  charts.invalidate();
  set((s) => ({ shownTick: s.shownTick + 1 }));
  refresh();
}

/** The versions already said to be newer: once each, while the window is open. */
let saidApps = "";
/** The desktop apps are older than the server's (A-52): a notice, that opens where they are updated. */
async function lookApps() {
  const here = await hostRef.desktop?.apps?.installed();
  if (!here || away || !configured(get().settings)) return;
  const news = newerApps(here, (await agentApi.serverUpdate()).desktop);
  const list = [
    ...(news.boni ? [`Boni ${news.boni}`] : []),
    ...(news.calendar ? [`Boni Calendar ${news.calendar}`] : []),
  ].join(" · ");
  if (!list || list === saidApps) return;
  saidApps = list;
  const t = get().t;
  toast(t("apps.notice", { list }), {
    label: t("apps.see"),
    run: () => openSettings(true, "desktop"),
  });
}

/**
 * How the update of the desktop apps goes (A-52). Once installed, Boni starts again at once, unless something typed here is
 * saved nowhere or a page is open in a window of its own: then he says when. What Ajustes would say is said in a notice while its row is not on the screen.
 */
function onAppsState(state: AppsState) {
  const was = get().apps;
  set({ apps: state });
  const t = get().t;
  const restart = () => hostRef.desktop?.apps?.restart();
  if (state.phase === "restart") {
    if (!state.windows && !onlyHere() && !(get().panel && get().panelEdited)) restart();
    else if (!appsRow.shown)
      toast(t("apps.phase.restart"), { label: t("apps.restart"), run: restart });
  } else if (state.error && was?.phase && !appsRow.shown) toast(t(`apps.error.${state.error}`));
}
async function readAppsState() {
  const state = await hostRef.desktop?.apps?.state();
  if (state) onAppsState(state);
}
/** «Las apps de este ordenador» is on the screen (AppsUpdate.tsx). */
export const appsRow = { shown: false };

/**
 * The money changed. What the window shows of it is asked again by itself, and only that (A-63); all of it, at most once
 * a minute however often it changes.
 */
const ALL_EVERY_MS = 60_000;
let allAt = Number.NEGATIVE_INFINITY;
let allTimer: ReturnType<typeof setTimeout> | undefined;
function refreshInTime() {
  allTimer ??= setTimeout(
    () => {
      allTimer = undefined;
      allAt = performance.now();
      if (!away) refresh();
    },
    Math.max(0, allAt + ALL_EVERY_MS - performance.now()),
  );
}

/** The server said something changed (live), or everything after a (re)connection. */
async function onChanged(what: string, role: "main" | "widget") {
  if (away || !configured(get().settings)) return;
  // Some record or another: a widget with a list asks for it; every other screen has its own way to know.
  if (what === "records") return void set((s) => ({ recordsTick: s.recordsTick + 1 }));
  offlineCopy.wake();
  if (what === "charts") {
    await loadCharts().catch(() => undefined);
    charts.invalidate();
    refresh();
  } else if (what === "widgets") {
    // With Boni only in the tray nobody else hears it (a chart deleted on the phone takes its widget).
    if (role === "main" || hostRef.desktop) await loadWidgets().catch(() => undefined);
  } else if (what === "data") {
    charts.invalidate();
    if (role === "widget") refresh();
    else refreshInTime();
  } else if (what === "shortcuts") {
    if (role === "main") await loadShortcuts().catch(() => undefined);
  } else if (what === "captures") {
    await takeRefused().catch(() => undefined);
  } else if (role === "main") {
    // A server that comes back may be a newer one.
    void lookApps().catch(() => undefined);
    await reloadAll();
  } else {
    if (hostRef.desktop) await loadWidgets().catch(() => undefined);
    await loadCharts().catch(() => undefined);
    charts.invalidate();
    refresh();
  }
}

/**
 * The coordinator's minute (one page gets ticks): the offline queue; and, only while there is no live connection,
 * everything again every 15 minutes (with it, changes arrive by themselves).
 */
async function onTick(minute: number, role: "main" | "widget", withQueue = true) {
  if (away) return;
  // Every window sends what was typed in it; the queue of captures, which they share, only one.
  if (withQueue) await sync().catch(() => 0);
  if (role === "main") await sendUnsent();
  if (role === "main" && configured(get().settings)) void readWaiting();
  // The inbox, every minute in the main window: new proposals open its panel.
  if (role === "main" && !ownWindow && configured(get().settings)) void loadInbox();
  if (!get().settings.live && minute % RELOAD_EVERY_MINUTES === 0) {
    await onChanged("all", role);
  }
}

export function refresh() {
  set((s) => ({ refreshTick: s.refreshTick + 1 }));
}

/**
 * Rows of a collection changed on the server from here (a cell, a new row, the trash, an Undo): the numbers and charts
 * that count them are asked again. Its mothers count them too, and in a mother's table the row may be a daughter's, so
 * its whole line changed. Without `type` (a change whose rows are not known here), everything.
 */
export function rowsChanged(type?: string) {
  if (!type) return refresh();
  const types = get().dataTypes ?? [];
  const line = new Set([type]);
  for (let id = types.find((x) => x.id === type)?.parent; id && !line.has(id); ) {
    line.add(id);
    id = types.find((x) => x.id === id)?.parent;
  }
  const under = [type];
  for (const id of under)
    for (const x of types)
      if (x.parent === id && !line.has(x.id)) {
        line.add(x.id);
        under.push(x.id);
      }
  const next = { ...get().rowTicks };
  for (const id of ["", ...line]) next[id] = (next[id] ?? 0) + 1;
  set({ rowTicks: next });
}

// ---------- the screens visited (core/places.ts) ----------
/** A screen only on the way to another («Páginas», as something of Inicio opens in it), by its key. */
let through: string | null = null;
/** The layout on when the last screen was noted: the same place in the other one is not another place. */
let wasPhone = false;
const onPhone = () => typeof window !== "undefined" && phoneLayout();
const scroller = () =>
  typeof document === "undefined" ? null : document.querySelector<HTMLElement>(".m-scroll");
const screenOf = (s: State, phone: boolean): Visited => ({ tab: s.tab, view: s.view, phone });
/** How far down Inicio is, to be found so again; when it is another screen that is on, where it was left. */
function inicioTop(): number | undefined {
  const s = get();
  const on = s.tab === "home" && s.view.kind !== "chart";
  return on ? scroller()?.scrollTop : s.trail.find((p) => p.phone && p.tab === "home")?.top;
}
useStore.subscribe((s, prev) => {
  if (s.view === prev.view && s.tab === prev.tab) return;
  const phone = onPhone();
  const same = phone === wasPhone;
  wasPhone = phone;
  if (s.trail !== prev.trail || !same) return;
  const [now, left] = [screenOf(s, phone), screenOf(prev, phone)];
  if (placeKey(now) === placeKey(left)) return;
  // A page shown with the id this device gave it, and then with the server's.
  const [a, b] = [left.view, now.view];
  if (a.kind === "page" && b.kind === "page" && sameMadePage(a.id, b.id)) return;
  if (placeKey(left) === through) return;
  const top = phone ? scroller()?.scrollTop : undefined;
  if (now.view.kind === "collection") {
    listFilters.delete(now.view.type);
    listSearches.delete(now.view.type);
  }
  set({ trail: leftPlace(s.trail, { ...left, ...(top ? { top } : {}) }), ahead: [] });
});
/**
 * What each list that ticks its rows shows («Pendientes», «Hechas», «Todas»), and by which box it was said: one that
 * goes by another box opens as its own. Until its collection is opened anew; a page's table keeps it while the app is
 * open, so that it is there on the way back from a row.
 */
export const listFilters = new Map<string, { box: string; show: ListShow }>();
/** What was chosen for the list `key` by the box it goes by now. */
export const chosenShow = (key: string, box: string | undefined): ListShow | undefined => {
  const was = listFilters.get(key);
  return was && was.box === box ? was.show : undefined;
};
/** What each of them was being searched for, as long. */
export const listSearches = new Map<string, string>();

/**
 * Back on a screen visited before, as opening it by a click would be: what was being written is saved. `trail` and
 * `ahead`: what is before and after it. `form`: the one being filled in over it stays, as for an account that is back
 * after its session was over (task 397).
 */
function returnTo(to: Visited, trail: readonly Visited[], ahead: readonly Visited[], form = false) {
  leaveTyping();
  flushPage();
  void flushRowBody();
  const { view, tab, top } = inLayout(to, phoneLayout());
  set({
    tab,
    view,
    trail,
    ahead,
    ...(view.kind === "row" ? { row: null, rowDoc: null, related: null } : {}),
    ...(view.kind === "page" || form ? {} : { panel: null }),
  });
  if (view.kind === "page") void openPage(view.id);
  else if (view.kind === "row") void openRow(view.type, view.id);
  else if (view.kind === "allPages") void loadTree();
  if (top) scrollBackTo(top);
}
/** How long a list may take to be as long as it was. */
const SCROLL_WAIT_MS = 3000;
/** The phone's screen as far down as it was left, once what it shows is that long; a touch meanwhile lets it be. */
function scrollBackTo(top: number) {
  const key = () => placeKey(screenOf(get(), true));
  const here = key();
  const until = Date.now() + SCROLL_WAIT_MS;
  let touched = false;
  const touch = () => {
    touched = true;
  };
  window.addEventListener("pointerdown", touch, { once: true, capture: true });
  const look = () => {
    if (touched || key() !== here) return;
    const el = scroller();
    if (el && el.scrollHeight - el.clientHeight >= top) el.scrollTop = top;
    else if (Date.now() < until) requestAnimationFrame(look);
    // Shorter than it was (something deleted): its end.
    else if (el) el.scrollTop = top;
  };
  requestAnimationFrame(look);
}
/** What a screen come back to by a reload reads for itself; the pages and the tree are read as the window opens. */
async function readPlace(v: View) {
  if (v.kind === "row" && v.type) await openRow(v.type, v.id);
  else if (v.kind === "proposal") await openProposal(v.id);
  else if (v.kind === "log") await loadRuns();
  else if (v.kind === "collection" && (await loadDataTypes()))
    if (get().view === v && !get().dataTypes?.some((d) => d.id === v.type))
      // Deleted meanwhile: what the window opens on otherwise.
      await openStart(v);
}
/**
 * How many things wait in the Bandeja: what every count of it says (its button, the sidebar, Inicio and the phone's tab),
 * so that none leaves out a card the others count.
 */
export const inboxCount = (s: State): number =>
  s.inbox.length +
  s.requests.length +
  s.cellNotices.length +
  s.instructionNotices.length +
  s.habitNotices.length;

/** On the computer, what is open over the screen, or a row beside its table, that Back closes first. */
export const dialogsOpen = (s: State) =>
  +s.settingsOpen +
  +s.findOpen +
  +(s.movingPage !== null) +
  +(s.yourViews !== null) +
  +(s.trash !== null) +
  +(s.side !== null);
/** The computer's Back (`-1`) and Forward (`1`), `steps` at a time: what is over the screen, then the screens. */
export function walk(steps: number) {
  for (let n = Math.abs(steps); n > 0; n--) {
    const s = get();
    if (steps < 0 && dialogsOpen(s)) {
      if (s.settingsOpen) openSettings(false);
      else if (s.findOpen) openFind(false);
      else if (s.movingPage) askMovePage(null);
      else if (s.yourViews !== null) askYourViews(null);
      else if (s.trash) closeTrash();
      else closePanel();
      continue;
    }
    const now = screenOf(s, false);
    if (steps < 0) {
      const trail = returnable(s.trail, now, s);
      const to = trail.pop();
      if (to) returnTo(to, trail, [...s.ahead, now]);
    } else {
      const ahead = returnable(s.ahead, now, s);
      const to = ahead.pop();
      if (to) returnTo(to, leftPlace(s.trail, now), ahead);
    }
  }
}

// ---------- navigation ----------
/** What was asked for over a panel with something typed: opened if that is discarded, else forgotten (task 332). */
let overTyped: (() => void) | null = null;
const FRESH_PANEL = { editPreview: null, panelEdited: false, discardAsk: false };
export const showHome = () => set({ view: { kind: "home" } });
/** Back from a chart or the conversation's screens: to the page open before, else the start. */
export const showStart = () => {
  const page = get().page;
  if (page) set({ view: { kind: "page", id: page.id } });
  else void openStart();
};
export const showChart = (id: string) => set({ view: { kind: "chart", id } });
/** The detail of one bar or slice of the chart on its own: navigation, so Back leaves it before the chart. */
export const setChartDrill = (drill: string | null) =>
  set((s) => (s.view.kind === "chart" ? { view: { ...s.view, drill } } : {}));
/** A server screen in the panel; `values` fill its form (a shortcut's), `shortcut` names the one that did. */
export const openScreen = (id: string, values?: F.Values, shortcut?: string) => {
  sideGivesWay();
  const { panel: open } = get();
  // The same form, open already, is that one, with what is typed in it and what it is sending (task 332).
  if (
    open?.kind !== "screen" ||
    open.id !== id ||
    open.shortcut !== shortcut ||
    open.again ||
    (!shortcut && values)
  )
    set({ panel: { kind: "screen", id, values, shortcut }, ...FRESH_PANEL });
  // The one the device has shows at once, and is asked for again: a column added since is in the form (task 244).
  void loadScreen(id).catch(() => undefined);
};
/** One of the phone's places, by its button below: afresh, with Inicio behind it. */
export const showTab = (tab: Tab) => {
  const home: Visited = { tab: "home", view: { kind: "home" }, phone: true, top: inicioTop() };
  set({ tab, view: { kind: "home" }, trail: tab === "home" ? [] : [home], ahead: [] });
};
/** What `open` opens, in the phone's «Páginas» and straight from the screen it was asked on. */
export async function inPages(open: () => unknown) {
  set({ tab: "pages", view: { kind: "home" } });
  through = placeKey(screenOf(get(), true));
  try {
    await open();
  } finally {
    through = null;
  }
}
export const openEditor = (spec: ChartSpec, isNew = false) => {
  sideGivesWay();
  set({ panel: { kind: "edit", spec: normalized(spec), isNew }, ...FRESH_PANEL });
};
/** «Nueva gráfica»: of a collection still to choose, or of the money with a server that draws no other (D-178). */
export const newChart = (): ChartSpec => {
  const title = get().t("charts.newTitle");
  return get().catalog?.any ? newOfAny(title) : newSpec(title);
};
export const closePanel = () => {
  if (get().side) void flushRowBody();
  set({ panel: null, chartForPage: null, side: null, inSide: false, ...FRESH_PANEL });
};
/**
 * Ctrl+= or Ctrl++ (bigger), Ctrl+- (smaller) and Ctrl+0 (the page's own size): the size of everything, where the
 * host keeps a zoom (the desktop app; decided 2026-11-02). Elsewhere the browser's own zoom does it.
 */
function zoomKeys(e: KeyboardEvent) {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
  const zoom = get().settings.zoom;
  if (typeof zoom !== "number") return;
  const next =
    e.key === "+" || e.key === "="
      ? zoom + 0.1
      : e.key === "-"
        ? zoom - 0.1
        : e.key === "0"
          ? 1
          : null;
  if (next === null) return;
  e.preventDefault();
  void saveSettings({ zoom: next });
}

/** What the open page starts as it opens, in the side panel («Al abrir…»). */
export const openPageOpening = () => {
  sideGivesWay();
  set({ panel: { kind: "opening" }, ...FRESH_PANEL });
};
/** A block's settings in the side panel («Modificar…»). */
export const openBlockPanel = (id: string) => {
  sideGivesWay();
  set({ panel: { kind: "block", id }, ...FRESH_PANEL });
};
/**
 * The collection a reply names. The planner names a type by its key ("correo"); its table's id is another thing
 * (`t_01…`, decided 2026-11-02: the mail's lines opened nothing). A name or an id work too.
 */
export const replyType = (typeName: string) =>
  get().dataTypes?.find((x) => x.key === typeName || x.id === typeName || x.name === typeName);

/**
 * A record a reply points to (its type by name or key, its id; decided 2026-11-02): a mail opens as a mail client
 * shows it, in a window of its own in the desktop app (task 30) and elsewhere in the side panel, with «Agrandar» for
 * its page; anything else opens as its page.
 */
export async function openRecord(typeName: string, id: string, inside = false) {
  if (!get().dataTypes) await loadDataTypes();
  const type = replyType(typeName);
  if (!type) return;
  const peek = hostRef.desktop?.openPeek;
  if (type.view === "mail" && peek) peek(`note:${id}`);
  else if (type.view === "mail") set({ panel: { kind: "row", type: type.id, id }, ...FRESH_PANEL });
  else if (inside && get().inSide) await openRowBeside(type.id, id);
  else await openRow(type.id, id, undefined, inside);
}

/**
 * A mail's tasks proposed now, from the conversation (task 30): they go to the inbox, which says so. When nothing
 * new comes of it, the toast says why (already waiting, already taken, nothing for you) and offers to read the mail
 * again (task 54; decided 2026-11-04: the user can propose it again).
 */
export async function proposeFromMail(id: string, again = false) {
  const t = get().t;
  try {
    const r = await agent.proposeFromMail(id, again);
    const retry = { label: t("mail.proposeAgain"), run: () => void proposeFromMail(id, true) };
    if (r.n) toast(r.n === 1 ? t("mail.proposedOne") : t("mail.proposed", { n: r.n }));
    else if (r.asks) toast(t("mail.proposedAsks"));
    else if (r.already) toast(t("mail.proposedAlready"), retry);
    else if (r.decided) toast(t("mail.proposedDecided"), retry);
    else toast(t("mail.proposedNone"), retry);
    if (r.n || r.asks || again) void loadInbox();
  } catch (e) {
    toast(
      t(
        e instanceof ApiError && e.code === "no-collections"
          ? "mail.proposeNoCollections"
          : e instanceof ApiError && e.code === "flow-off"
            ? "mail.proposeFlowOff"
            : "mail.proposeFailed",
      ),
    );
  }
}
/** What a data block counts, in the side panel (a click on it; `drill` a bar's or a point's key). */
export const openRowsPanel = (
  id: string,
  drill?: string,
  label?: string,
  values?: Record<string, string | number>,
) => {
  sideGivesWay();
  set({
    panel: {
      kind: "rows",
      id,
      ...(drill ? { drill } : {}),
      ...(label ? { label } : {}),
      ...(values ? { values } : {}),
    },
    ...FRESH_PANEL,
  });
};
/** What one point of a chart's detail counts, in the side panel. */
export const openChartRows = (id: string, drill: string | null, point: string, label: string) => {
  sideGivesWay();
  set({ panel: { kind: "chartRows", id, drill, point, label }, ...FRESH_PANEL });
};
export const chartRows = (id: string, drill: string | null, point: string) =>
  api.chartRows(id, drill, point);
/**
 * A click on a figure of a page chat's answer (D-08, docs/sistema.md §4.6 point 7): its page, and the rows it is in
 * the side panel, counted with the page's values it was read with, whatever they hold now.
 */
export async function openRowsOf(r: {
  page: string;
  block: string;
  values: Record<string, string | number>;
}) {
  await openPage(r.page);
  if (get().page?.id !== r.page) return;
  openRowsPanel(r.block, undefined, undefined, r.values);
}
export const markPanelEdited = () => {
  if (get().panel && !get().panelEdited) set({ panelEdited: true });
};
/** The user closes the panel (its close button, Back): with something typed in it the phone asks first. */
export const dismissPanel = () => {
  overTyped = null;
  if (get().panelEdited) set({ discardAsk: true });
  else closePanel();
};
export const keepEditing = () => set({ discardAsk: false });
/** «Descartar»: the panel goes with what was typed, and what was asked for over it comes. */
export const discardPanel = () => {
  const next = overTyped;
  overTyped = null;
  closePanel();
  next?.();
};
/** What the launcher, or a notice, asks to open in the panel: on the phone, something typed there is asked about first. */
function overPanel(open: () => void) {
  if (!onPhone() || !get().panel || !get().panelEdited) return open();
  dismissPanel();
  overTyped = open;
}
export const setEditPreview = (p: State["editPreview"]) => set({ editPreview: p });
/** The editor's draft as it is typed: the card being edited shows its title and colour at once. */
export const setEditDraft = (spec: ChartSpec) =>
  set((s) => (s.panel?.kind === "edit" ? { panel: { ...s.panel, spec } } : {}));
export const openSettings = (open = true, section: string | null = null) => {
  // Signed out, a window of its own has nothing to go on with: its session is the main one's.
  if (open && toMain(section ? `settings:${section}` : "settings")) return;
  set({ settingsOpen: open, settingsSection: open ? section : null });
};

/**
 * The phone's Back (Esc): closes the top thing, one at a time: settings, the panel (asking first when something was
 * typed in it), the conversations' drawer, a record's History, a chart's detail, then the screen visited before (the
 * order is `backStep`'s). False when there was nothing to close.
 * Menus and lists that components open close on Esc before this runs; Android's button is Esc too (`androidBack`).
 */
export function goBack(): boolean {
  const s = get();
  const step = backStep(s);
  switch (step?.closes) {
    case undefined:
      return false;
    case "settings":
      openSettings(false);
      break;
    case "question":
      keepEditing();
      break;
    case "panel":
      dismissPanel();
      break;
    case "chatList":
      toggleChatList(false);
      break;
    case "rowHistory":
      setRowHistory(false);
      break;
    case "visit":
      returnTo(step?.to as Visited, step?.leaves.trail ?? [], []);
      break;
    case "row":
      void flushRowBody();
      openCollection((s.view as { type: string }).type);
      break;
    case "loneRow":
      // A record opened from another app (Boni Calendar's «Abrir en Boni»): Back goes back to that app.
      void flushRowBody();
      showChat();
      set({ trail: [...s.trail] });
      return false;
    default:
      set(step?.leaves ?? {});
  }
  // A step up from a screen is not another screen to go back to.
  if (step?.closes !== "visit") set({ trail: [...s.trail] });
  return true;
}
/**
 * Android's Back button: the same as Esc, so whatever a component opened (a menu, a list of options) closes first,
 * then `goBack`. False when nothing took it (the app then goes to the background). A title or a cell being written is
 * left first, which saves it: its own Esc would let go of what was typed (task 211). A cell is all that Back leaves:
 * the sheet it is in stays open (task 219).
 */
export function androidBack(): boolean {
  const el = document.activeElement;
  if (el instanceof HTMLElement && el.matches(".doc-title, .db-input")) el.blur();
  if (el?.matches(".db-input")) return true;
  const e = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
  (document.activeElement ?? document.body).dispatchEvent(e);
  return e.defaultPrevented;
}
export const toggleSidebar = () => {
  if (ownWindow) return;
  foldedForRoom = false;
  set((s) => ({ sidebarOpen: !s.sidebarOpen }));
};
/** Whether the window folded the sidebar, and not the user: only then does more room bring it back. */
let foldedForRoom = false;
export function foldSidebar(tight: boolean) {
  if (tight && get().sidebarOpen) {
    foldedForRoom = true;
    set({ sidebarOpen: false });
  } else if (!tight && foldedForRoom) {
    foldedForRoom = false;
    set({ sidebarOpen: true });
  }
}

// ---------- the server's screens and lists ----------
/** What the device remembers of the main window: where it was, its sidebar and its conversation. */
const OF_MAIN: readonly string[] = [FILES.lastPage, FILES.recent, FILES.sidebar, FILES.boniWindow];
export async function keep(file: string, value: unknown) {
  if (ownWindow && OF_MAIN.includes(file)) return;
  // Nobody is in: nothing of an account is written, but what waits for it.
  if (away && file !== HELD_FILE) return;
  await store.write(file, JSON.stringify(value)).catch(() => undefined);
}

/** A source's list as the server has it now, kept on the device: without network a form still needs its lists (I-51). */
async function askOptions(source: string): Promise<Option[]> {
  const list = await api.options(source, "", OPTION_LIST_LIMIT);
  set((s) => ({ options: { ...s.options, [source]: list } }));
  // One after another: several lists come at once, and an older file must not end last.
  optionsKept = optionsKept.then(() => keep(FILES.options, get().options));
  return list;
}
let optionsKept = Promise.resolve();

/**
 * The whole list of a source (categories, people: tens of items), filtered here. The one known answers at once, and is
 * asked for again behind it: what was made since is in `options`, which an open list follows (task 244).
 */
export async function optionList(source: string, query = ""): Promise<Option[]> {
  if (query) return api.options(source, query, OPTION_LIST_LIMIT);
  const known = get().options[source];
  const asked = askOptions(source);
  if (!known) return asked;
  asked.catch(() => undefined); // offline: the one known stays
  return known;
}

/** A server screen (a form), kept on the device for the next time. */
export async function loadScreen(id: string) {
  const screen = await api.screen(id);
  set((s) => ({ screens: { ...s.screens, [id]: screen } }));
  await keep(FILES.screens, get().screens);
  return screen;
}

/** A form whose collection went goes from this device too; one that could not be read now stays. */
const noScreen = (id: string) => (e: unknown) => {
  if (!(e instanceof ApiError) || e.status !== 404) return null;
  const { [id]: _gone, ...screens } = get().screens;
  set({ screens });
  void keep(FILES.screens, screens);
  return null;
};
/** What the forms are made of, as the collections said it when they were last read. */
let formsMark: string | undefined;
/** Another form, name or column of one: what notes down is asked for again. */
function formsIn(types: readonly DataType[]) {
  const mark = JSON.stringify(types.map((d) => [d.quick, d.form, d.quick?.on && d.fields]));
  const first = formsMark === undefined;
  if (mark === formsMark) return;
  formsMark = mark;
  const { screens } = get();
  if (!first || types.some((d) => d.form && !screens[d.form])) void prefetch();
}
/**
 * The home screen (what can be noted down), and ahead of use every form there is a way to: its button, a shortcut,
 * «Nuevo» in a collection that has one (D-144), or one this device had; each with its lists.
 */
async function prefetch() {
  try {
    const home = await api.home();
    set({ home });
    sayTray();
    await keep(FILES.home, home);
    const { shortcuts, dataTypes, screens } = get();
    const ids = new Set([
      ...quickButtons(home).map((b) => b.screen),
      ...shortcuts.map((x) => x.screen),
      ...(dataTypes ?? []).flatMap((d) => d.form ?? []),
      ...Object.keys(screens),
    ]);
    const forms = await Promise.all([...ids].map((id) => loadScreen(id).catch(noScreen(id))));
    const sources = new Set<string>();
    for (const screen of forms)
      for (const f of formOf(screen)?.fields ?? [])
        if ((f.type === "choice" || f.type === "multi_choice") && f.source) sources.add(f.source);
    await Promise.all([...sources].map((src) => askOptions(src).catch(() => undefined)));
  } catch {
    // offline: what the device kept is shown; next round
  }
}

// ---------- captures and the offline queue ----------
/** How long what is being sent waits for its answer before the queue sends it again: a request's own limit. */
const SENDING_MS = 30_000;
/** The last one the server failed on: it may have it, so the same thing asked again is the same one (task 332). */
let unsure: { id: string; what: string } | null = null;
/** What names a capture's values, for `unsure`. */
const valuesKey = (action: string, values: F.Values) => JSON.stringify([action, values]);
/** Those sent from each form open that ended so, and what corrected them: the next one goes in their place (task 346). */
const failedFrom = new WeakMap<object, string[]>();

/** `instead`: those the server may have and he was told were not saved, which this one corrects. */
function captureRequest(
  action: string,
  values: Record<string, Json>,
  { instead = [], at = nowIso() }: { instead?: string[]; at?: string | null } = {},
): ActionRequest {
  // Of a form that corrects some, only one of those: another's with the same values is another.
  const known = unsure?.what === valuesKey(action, values) ? unsure.id : null;
  const same = known && (!instead.length || instead.includes(known)) ? known : null;
  const client_id = same ?? newId();
  const replaces = instead.filter((id) => id !== client_id);
  return {
    action,
    client_id,
    values,
    created_at: at,
    ...(replaces.length ? { replaces } : {}),
  };
}
/** The refused capture `again` with what was corrected in it, or a new one, sent from the form of `from`. */
function requestFrom(
  from: object | null,
  action: string,
  values: Record<string, Json>,
  again?: QueuedAction,
): ActionRequest {
  const was = again?.request;
  const maybeThere = again?.tried && was ? [...(was.replaces ?? []), was.client_id] : [];
  const instead = [...new Set([...maybeThere, ...((from && failedFrom.get(from)) ?? [])])];
  // Never at the server, or as it is and nothing sent since: the same one, with its id and its day.
  const same = was && valuesKey(was.action, was.values) === valuesKey(action, values);
  const its = [was?.client_id, ...(was?.replaces ?? [])];
  if (was && (!instead.length || (same && instead.every((id) => its.includes(id)))))
    return { ...was, action, values };
  return captureRequest(action, values, { instead, at: was?.created_at });
}

/**
 * A capture sent to the server, kept on this device before it leaves: Boni closed before the answer, it goes later, and
 * once (task 332). Answered, it is out of the queue; what the answer leaves to do is the caller's, which puts it back
 * (`queue.put`) if nobody is left to correct it. Throws as `api.action`, with a request that was not heard still kept.
 */
async function sendCapture(request: ActionRequest): Promise<ActionResult> {
  const id = request.client_id;
  const what = valuesKey(request.action, request.values);
  const { user } = get().settings;
  // A device that cannot keep it still sends it.
  await queue
    .put({ request, hold_until: Date.now() + SENDING_MS, tried: true })
    .then(() => inPlaceOf(request))
    .catch(() => undefined);
  if (unsure && [id, ...(request.replaces ?? [])].includes(unsure.id)) unsure = null;
  const done = async () => {
    await queue.dismiss(id);
    // Its account left meanwhile (a session over answers so), and what waited was put aside: neither is it there.
    if (hasLeft(user)) await inAside(() => notAside(store, user, id));
    await countQueue();
  };
  try {
    const r = await api.action(request);
    await done();
    // A server from before does not know that it takes their place.
    if (r.status === "ok") await takenOut(request).catch(() => undefined);
    return r;
  } catch (e) {
    if (!(e instanceof OfflineError)) {
      if (e instanceof ApiError && e.status >= 500) unsure = { id, what };
      await done();
    }
    throw e;
  }
}
/** Those a capture corrects are not in the queue any more: it is there for them. */
async function inPlaceOf({ replaces = [] }: ActionRequest) {
  for (const id of replaces) await queue.dismiss(id);
}
/** Those a capture corrects, off the server if they are there. Throws when nobody knows whether they are. */
async function takenOut({ replaces = [] }: ActionRequest) {
  for (const id of replaces)
    await api.undoAction(id).catch((e) => {
      if (!(e instanceof ApiError) || (e.status !== 404 && e.status !== 422)) throw e;
    });
}
/** Whether `user`, who was in, is not any more: signed out, their session over or another one in. */
const hasLeft = (user: string) => !!user && (away || get().settings.user !== user);
/** A change of what was put aside, after the main window has put it there (`leaveAccount`). */
async function inAside(change: () => Promise<void>) {
  if (ownWindow) await new Promise((done) => setTimeout(done, 500));
  await asides.run(change).catch(() => undefined);
}
/** It waits here to be sent; with its account gone while it was being sent, with the rest of that account's. */
async function waitHere(item: QueuedAction, user: string) {
  if (hasLeft(user))
    return inAside(() => putAside(store, user, { drafts: {}, longNotes: {}, queue: [item] }));
  await queue.put(item);
  await countQueue();
}
/** Kept as refused, with why, and said wherever he is: his form is no longer there to say it. */
async function keepRefused(item: QueuedAction, user: string) {
  const known = get().rejected.map((i) => i.request.client_id);
  await waitHere(item, user);
  sayRefusedCaptures(known);
}

/** `again`: the refused capture that `values` correct: sent with its id and its day, it takes its place in the queue. */
export async function submit(
  form: FormComponent,
  values: Record<string, Json>,
  again?: QueuedAction,
): Promise<SubmitOutcome> {
  const t = get().t;
  const {
    panel: from,
    settings: { user },
  } = get();
  const request = requestFrom(from, form.submit.action, values, again);
  const undo = () => void takeBack(request);
  if (!configured(get().settings)) {
    await waitHere({ request }, user);
    return { kind: "queued", message: t("submit.queuedNoServer"), undo };
  }
  /** Not saved: the form says why while it is open; closed, or one refused before, it stays among the refused. */
  const refused = async (message: string, fieldErrors: Record<string, string> = {}) => {
    const why = Object.keys(fieldErrors).length ? { field_errors: fieldErrors } : {};
    // The server failed on it, and may have it: corrected, it is another in its place, and so is one after that.
    const { client_id: id, replaces } = request;
    const maybeThere = unsure?.id === id;
    if ((maybeThere || replaces) && from) failedFrom.set(from, [...(replaces ?? []), id]);
    const tried = maybeThere ? { tried: true } : {};
    const item: QueuedAction = { request, error: message, ...why, ...tried };
    if (get().panel !== from) await keepRefused(item, user);
    else if (again) await waitHere(item, user);
  };
  try {
    const r = await sendCapture(request);
    if (r.status === "ok") {
      afterCapture();
      // Said by the app, in its language and its format: the server's words are Spanish and its amount has no dot.
      const what = captured(form, values, get().settings.language);
      return { kind: "done", message: what ? t("submit.saved", { what }) : t("submit.done"), undo };
    }
    if (r.status === "queued") return { kind: "queued", message: t("submit.queuedServer"), undo };
    if (r.status === "invalid") {
      const message = r.message || t("form.check");
      const fieldErrors = r.field_errors ?? {};
      await refused(message, fieldErrors);
      return { kind: "invalid", message, fieldErrors };
    }
    const message = r.message || t("submit.failed");
    await refused(message);
    return { kind: "failed", message };
  } catch (e) {
    if (e instanceof OfflineError) {
      // Sent and never answered: the server may have it all the same.
      await waitHere({ request, ...(mayHaveArrived(e) ? { tried: true } : {}) }, user);
      return { kind: "queued", message: t("submit.queuedOffline"), undo };
    }
    await refused(errorText(t, e));
    return { kind: "failed", message: errorText(t, e) };
  }
}

/** Says a capture is saved, or waits to be sent, and offers to take it back (problem 409). */
export const sayCaptured = (
  r: Extract<SubmitOutcome, { kind: "done" | "queued" }>,
  also?: Toast["also"],
) => toastUndo(r.message, r.undo, placeNow(), also);

/**
 * Takes a capture back wherever it is by now: still on the device, it is never sent; at the server, there too. One
 * that waits here may have reached the server with its answer lost, so the server is asked whenever it can be. Until
 * it says so, one it may have (`tried`) is not said undone: it goes back to wait.
 */
async function takeBack(request: ActionRequest) {
  const t = get().t;
  const waited = await queue.dismiss(request.client_id);
  await countQueue();
  if (waited && !configured(get().settings)) return toast(t("shortcut.undone"));
  try {
    await api.undoAction(request.client_id);
    afterCapture();
  } catch (e) {
    const unsent = waited && !waited.tried && !request.replaces && e instanceof OfflineError;
    // The server never had it: what waited here is gone, and that was all.
    const never = waited && e instanceof ApiError && e.status === 404;
    if (!unsent && !never) {
      // Refused for good, the server has it; with any other answer nobody knows: it waits again, never lost.
      const has = e instanceof ApiError && (e.status === 422 || e.status === 404);
      if (waited && !has) await queue.putBack([{ request, tried: true }]);
      await countQueue();
      return toast(has ? t("shortcut.undoFailed") : errorText(t, e));
    }
    // Nor are those it corrected to stay, which it would have taken out.
    try {
      if (never) await takenOut(request);
    } catch (e) {
      await queue.putBack([{ request, tried: true }]);
      await countQueue();
      return toast(errorText(t, e));
    }
  }
  toast(t("shortcut.undone"));
}
/** A capture saved or taken back: what counts it is asked again, here and in the widgets. */
function afterCapture() {
  charts.invalidate();
  refresh();
  hostRef.desktop?.broadcastRefresh();
}

/** Sends the offline queue now. */
export async function sync(): Promise<number> {
  if (!configured(get().settings)) return 0;
  const known = get().rejected.map((i) => i.request.client_id);
  const n = await queue.flush((r) => api.action(r));
  await countQueue();
  sayRefusedCaptures(known);
  if (n > 0) {
    charts.invalidate();
    refresh();
    hostRef.desktop?.broadcastRefresh();
  }
  return n;
}
/** Those refused now, but the `known` ones, are said wherever the user is: what waited looked sent (task 244). */
function sayRefusedCaptures(known: string[]) {
  const no = get().rejected.filter((i) => !known.includes(i.request.client_id));
  const [one] = no;
  if (!one || !mainWindow) return;
  const { t } = get();
  const what = captureWords(one);
  toast(
    no.length > 1
      ? t("queue.refusedN", { n: no.length })
      : t("queue.refused", { what: what || t("capture.title") }),
    { label: t("queue.correct"), run: () => void correctRejected(one) },
  );
}
/**
 * What the server said it kept and refused since (task 332): among this device's refused ones, to be corrected as any,
 * and only then let go of there. One round at a time, so one just corrected is not brought again by the round before.
 */
const refusals = new Serial();
const takeRefused = () => refusals.run(refusedHere);
async function refusedHere() {
  if (!mainWindow || !configured(get().settings)) return;
  const refused = await api.refused();
  if (!refused.length) return;
  const known = get().rejected.map((i) => i.request.client_id);
  await queue.putBack(refused);
  await countQueue();
  sayRefusedCaptures(known);
  for (const i of refused) await api.letGo(i.request.client_id).catch(() => undefined);
}

/** A capture in words («Cajas, 21 €»), as the form's fields read it. */
export function captureWords(item: QueuedAction): string {
  const { screens, settings } = get();
  const form = formOfCapture(item, screens);
  const { values } = item.request;
  if (form) return captured(form, values, settings.language);
  return [values.concept, values.amount].filter((v) => v != null && v !== "").join(", ");
}

/** «Descartar» of one refused: it was the only copy, so its notice has «Deshacer». */
export async function dismissRejected(clientId: string) {
  const out = await queue.dismiss(clientId);
  await countQueue();
  if (!out) return;
  const t = get().t;
  toastUndo(t("queue.dismissed", { what: captureWords(out) || t("capture.title") }), () =>
    queue.putBack([out]).then(countQueue),
  );
}

/** «Reintentar» of one refused: as it is, once what it named is back. */
export async function retryRejected(item: QueuedAction) {
  const id = item.request.client_id;
  await queue.again(id);
  await countQueue();
  await sync().catch(() => 0);
  const t = get().t;
  if (get().rejected.some((i) => i.request.client_id === id)) return;
  const waits = (await queue.items()).some((i) => i.request.client_id === id);
  toast(t(waits ? "submit.queuedOffline" : "submit.saved", { what: captureWords(item) }));
}

/**
 * «Corregir» of one refused: the form with what it had, what is wrong marked. The form and its lists are read again: a
 * column that went is no longer asked for, and one chosen that is not in its list any more leaves its field empty.
 */
export async function correctRejected(item: QueuedAction) {
  const id = formIdOf(item, get().screens);
  let screen: Screen | undefined = get().screens[id];
  let known = false;
  try {
    screen = await loadScreen(id);
    known = true;
  } catch (e) {
    // Its collection went: there is nowhere to correct it into (D-177). It stays where it is, to be discarded.
    if (e instanceof ApiError && e.status === 404) {
      noScreen(id)(e);
      return toast(get().t("quick.gone"));
    }
    // Without a connection, the form this device has; its lists may be of before, and take nothing out.
  }
  const form = formOf(screen);
  if (!form) return toast(get().t("error.offline"));
  const values = { ...item.request.values } as F.Values;
  for (const f of form.fields) {
    const v = values[f.id];
    if (!known || (f.type !== "choice" && f.type !== "multi_choice") || !f.source || !v) continue;
    const list = await askOptions(f.source).catch(() => null);
    if (!list || list.length >= OPTION_LIST_LIMIT) continue;
    const there = (x: unknown) => list.some((o) => o.value === x);
    if (Array.isArray(v)) values[f.id] = v.filter(there) as string[];
    else if (!there(v)) delete values[f.id];
  }
  overPanel(() => {
    sideGivesWay();
    set({
      panel: { kind: "screen", id, values, again: item },
      ...FRESH_PANEL,
    });
  });
}

// ---------- charts ----------
export async function loadCharts() {
  const chartSpecs = await api.charts();
  set({ chartSpecs });
  await keep(FILES.charts, { charts: chartSpecs });
  publishTargets();
  return chartSpecs;
}

/**
 * The list read again after a change that is kept already and put in it: when it cannot be, the change is not «not
 * done», or pressing again would do it twice (D-159). The list stays as it is here, on the device too.
 */
const chartsAgain = () =>
  loadCharts().catch(async () => {
    await keep(FILES.charts, { charts: get().chartSpecs });
    publishTargets();
  });
const shortcutsAgain = () =>
  loadShortcuts().catch(async () => {
    await keep(FILES.shortcuts, { shortcuts: get().shortcuts });
    publishTargets();
  });
const widgetsAgain = () =>
  loadWidgets().catch(async () => {
    const { widgets } = get();
    await keep(FILES.widgets, { widgets });
    hostRef.desktop?.setWidgets(widgets);
  });

export async function loadCatalog(force = false): Promise<ChartCatalog> {
  const known = get().catalog;
  if (known && !force) return known;
  const catalog = await api.catalog();
  set({ catalog });
  await keep(FILES.catalog, catalog);
  return catalog;
}

/** What a chart may show: the money's, as the server says it, or its collection's columns; null while they come. */
export const useCatalogOf = (spec: Pick<ChartSpec, "collection" | "date">) => {
  const t = useStore((s) => s.t);
  const catalog = useStore((s) => s.catalog);
  const dataTypes = useStore((s) => s.dataTypes);
  const { collection, date } = spec;
  return useMemo(
    () => catalogOf(t, catalog, dataTypes, { collection, date }),
    [t, catalog, dataTypes, collection, date],
  );
};
let typesAsked: Promise<unknown> | null = null;
/** Whether a chart's periods are offered: its collection's columns are asked for when only they know. */
export const useHasPeriods = (spec: ChartSpec): boolean => {
  const has = hasPeriods(spec, useCatalogOf(spec));
  useEffect(() => {
    if (has === null && !get().dataTypes)
      typesAsked ??= loadDataTypes().finally(() => {
        typesAsked = null;
      });
  }, [has]);
  return has === true;
};
/** The same outside a component. */
export const catalogFor = (spec: Pick<ChartSpec, "collection" | "date">) =>
  catalogOf(get().t, get().catalog, get().dataTypes, spec);
const normalized = (spec: ChartSpec) => normalize(spec, catalogFor(spec));

export const preview = (spec: ChartSpec, drill?: string | null) =>
  api.preview(spec, drill, get().settings.language);

/** The charts shown (without those being deleted). A new array only when one of them changes. */
export function useVisibleCharts(): ChartSpec[] {
  const specs = useStore((s) => s.chartSpecs);
  const deleting = useStore((s) => s.deleting);
  return useMemo(() => specs.filter((c) => !deleting.includes(c.id)), [specs, deleting]);
}

function afterChartChange() {
  charts.invalidate();
  refresh();
  hostRef.desktop?.broadcastRefresh();
}

/**
 * A quick change from a chart's controls (period, filters, order, kind, colour, on home): shown at once, saved,
 * and undoable from the toast (as every edit in Boni Calendar).
 */
export async function changeChart(next: ChartSpec, label?: string) {
  const t = get().t;
  const before = get().chartSpecs.find((c) => c.id === next.id);
  if (!before) return;
  const spec = normalized(next);
  set((s) => ({ chartSpecs: s.chartSpecs.map((c) => (c.id === spec.id ? spec : c)) }));
  try {
    await api.updateChart(spec);
    await keep(FILES.charts, { charts: get().chartSpecs });
    afterChartChange();
    toast(label ?? t("charts.changed"), {
      label: t("toast.undo"),
      run: () => void changeChart(before, t("charts.restored")),
    });
  } catch (e) {
    set((s) => ({ chartSpecs: s.chartSpecs.map((c) => (c.id === before.id ? before : c)) }));
    toast(errorText(t, e));
  }
}

/** The list with this one in the place of the one it was, or at the end. */
const putIn = <V extends { id: string }>(all: V[], one: V): V[] =>
  all.some((x) => x.id === one.id) ? all.map((x) => (x.id === one.id ? one : x)) : [...all, one];

/** Saves the editor's chart (new or edited). */
export async function saveChart(spec: ChartSpec) {
  const saved = spec.id ? await api.updateChart(spec) : await api.createChart(spec);
  set((s) => ({ chartSpecs: putIn(s.chartSpecs, saved) }));
  await chartsAgain();
  afterChartChange();
  const page = editing();
  const slot = get().chartForPage;
  if (!spec.id && saved?.id && page && slot?.page === page.id) {
    const chart: Block = { id: blockId(), type: "chart", chart: saved.id };
    const at = page.spec.blocks.findIndex((b) => b.id === slot.block);
    const blocks = [...page.spec.blocks];
    if (at < 0) blocks.push(chart);
    else blocks.splice(at, 1, chart);
    setPageBlocks(blocks);
  }
  set({ chartForPage: null });
  return saved;
}

export async function duplicateChart(spec: ChartSpec) {
  const t = get().t;
  try {
    const saved = await api.createChart({
      ...spec,
      id: "",
      title: `${spec.title} (${t("charts.copy")})`,
    });
    set((s) => ({ chartSpecs: putIn(s.chartSpecs, saved) }));
    await chartsAgain();
    afterChartChange();
    toast(t("charts.duplicated"));
    return saved;
  } catch (e) {
    toast(errorText(t, e));
    return null;
  }
}

/**
 * A chart deleted at once, with its blocks on the open page (problems 111 and 190: it waited for the toast to go, so a
 * reload brought it back, and its block stayed as an empty box). «Deshacer» or Ctrl+Z has the server put it back where
 * it was, and the page's blocks with it.
 */
export function deleteChart(id: string) {
  const t = get().t;
  set((s) => ({ deleting: [...s.deleting, id] }));
  const v = get().view;
  if (v.kind === "chart" && v.id === id) showStart();
  const blocksBack = takeChartBlocks(id);
  const chart = get().chartSpecs.find((c) => c.id === id);
  const widgets = get().widgets.filter((w) => w.chart_id === id); // they go and come with it
  const shownAgain = async () => {
    await chartsAgain();
    await widgetsAgain();
    afterChartChange();
    set((s) => ({ deleting: s.deleting.filter((d) => d !== id) }));
  };
  const gone = api.deleteChart(id);
  const forget = toastUndo(t("charts.deleted"), async () => {
    try {
      const what = await gone;
      if (!what) return;
      await api.restoreChart(what);
      set((s) => ({
        chartSpecs: chart ? putIn(s.chartSpecs, chart) : s.chartSpecs,
        widgets: widgets.reduce(putIn, s.widgets),
      }));
      await shownAgain();
      blocksBack();
    } catch (e) {
      toast(errorText(t, e));
    }
  });
  void gone.then(
    (what) => {
      // A server of before says nothing of what went, and cannot bring it back: it is not offered.
      if (!what) {
        forget();
        toast(t("charts.deleted"));
      }
      set((s) => ({
        chartSpecs: s.chartSpecs.filter((c) => c.id !== id),
        widgets: s.widgets.filter((w) => w.chart_id !== id),
      }));
      return shownAgain();
    },
    (e) => {
      // Not deleted: all of it stays as it was.
      forget();
      set((s) => ({ deleting: s.deleting.filter((d) => d !== id) }));
      blocksBack();
      toast(errorText(t, e));
    },
  );
}

/** Takes chart `id`'s blocks off the page being edited; what is given back puts them there again. */
const takeChartBlocks = (id: string) => takeBlocks((b) => b.type === "chart" && b.chart === id);

/**
 * Takes blocks off the document being edited; what is given back puts them there again, and nothing else: what was
 * written since stays (task 223). False when another document is open, which is left as it is.
 */
function takeBlocks(gone: (b: Block) => boolean): () => boolean {
  const page = editing();
  const before = page?.spec.blocks ?? [];
  const left = before.filter((b) => !gone(b));
  if (!page || left.length === before.length) return () => true;
  const source = rowSources.get(page.id);
  setPageBlocks(left);
  return () =>
    inDoc(page.id, (now) => {
      // Nothing else changed on the page: the removal is what its undo takes back.
      const untouched = JSON.stringify(now.spec.blocks) === JSON.stringify(left);
      if (untouched && historyNow().past.at(-1)?.spec === page.spec && undoPage()) return true;
      // A row's text read again since numbers its blocks anew.
      const again = source !== rowSources.get(page.id) ? blockId : undefined;
      setPageBlocks(withBlocksBack(now.spec.blocks, before, left, again));
      return true;
    }) ?? false;
}

/** Blocks deleted from the document's own menus, with their notice: `said`, and «Deshacer», from wherever it is asked. */
export function deleteBlocks(ids: readonly string[], said: string) {
  const { view, row } = get();
  const beside = get().inSide ? get().side : null;
  const back = takeBlocks((b) => ids.includes(b.id));
  toast(said, {
    label: get().t("toast.undo"),
    run: async () => {
      if (back()) return;
      // Another page is open by now: the one it was deleted from opens again, with it.
      if (beside) await openRowBeside(beside.type, beside.id);
      else if (view.kind === "page") await openPage(view.id);
      else if (view.kind === "row" && row?.type) await openRow(row.type, view.id);
      back();
    },
  });
}

/** A new order (dragged in the sidebar): at once, then saved. */
export async function orderCharts(ids: string[]) {
  const t = get().t;
  const before = get().chartSpecs;
  const byId = new Map(before.map((c) => [c.id, c]));
  set({ chartSpecs: ids.map((id) => byId.get(id)).filter((c): c is ChartSpec => Boolean(c)) });
  try {
    set({ chartSpecs: await api.orderCharts(ids) });
    await keep(FILES.charts, { charts: get().chartSpecs });
    hostRef.desktop?.broadcastRefresh();
  } catch (e) {
    set({ chartSpecs: before });
    toast(errorText(t, e));
  }
}

// ---------- shortcuts (kept on the device too: the phone opens on them without network) ----------
export async function loadShortcuts(): Promise<Shortcut[]> {
  const shortcuts = await api.shortcuts();
  set({ shortcuts });
  await keep(FILES.shortcuts, { shortcuts });
  publishTargets();
  return shortcuts;
}

/** How many shortcuts show when the app's icon is held (launchers show four or five). */
const LAUNCHER_MENU = 4;

/** The phone's launcher entries follow the shortcuts and charts (names, colours, which still exist). */
function publishTargets() {
  const phone = hostRef.phone;
  if (!phone) return;
  const s = get();
  phone.setTargets(
    [
      ...s.shortcuts.map((x) => ({ target: `shortcut:${x.id}`, label: x.label, color: x.color })),
      ...s.chartSpecs.map((c) => ({ target: `chart:${c.id}`, label: c.title, color: c.color })),
    ],
    Math.min(LAUNCHER_MENU, s.shortcuts.length),
  );
}

/** A shortcut or a chart on the phone's home screen. */
export async function pinToHome(entry: { target: string; label: string; color: string | null }) {
  const t = get().t;
  const ok = (await hostRef.phone?.pin(entry)) ?? false;
  if (!ok) toast(t("shortcut.pinUnsupported"));
}

/** The shortcuts shown (without those being deleted). A new array only when one of them changes. */
export function useVisibleShortcuts(): Shortcut[] {
  const list = useStore((s) => s.shortcuts);
  const deleting = useStore((s) => s.deletingShortcuts);
  return useMemo(() => list.filter((c) => !deleting.includes(c.id)), [list, deleting]);
}

export const openShortcutEditor = (shortcut: Shortcut, isNew = false) =>
  set({ panel: { kind: "shortcut", shortcut, isNew }, ...FRESH_PANEL });

/** Saves the shortcut editor's shortcut (new or edited). */
export async function saveShortcut(sc: Shortcut): Promise<Shortcut> {
  const saved = sc.id ? await api.updateShortcut(sc) : await api.createShortcut(sc);
  set((s) => ({ shortcuts: putIn(s.shortcuts, saved) }));
  await shortcutsAgain();
  return saved;
}

/** Deleting waits a few seconds (Undo in the toast) before it reaches the server, as a chart. */
export function deleteShortcut(id: string) {
  const t = get().t;
  set((s) => ({ deletingShortcuts: [...s.deletingShortcuts, id] }));
  const finish = async () => {
    if (!get().deletingShortcuts.includes(id)) return; // undone
    try {
      await api.deleteShortcut(id);
      set((s) => ({ shortcuts: s.shortcuts.filter((x) => x.id !== id) }));
      await shortcutsAgain();
    } catch (e) {
      toast(errorText(t, e));
    } finally {
      set((s) => ({ deletingShortcuts: s.deletingShortcuts.filter((d) => d !== id) }));
    }
  };
  const forget = toastUndo(t("shortcut.deleted"), () => {
    keepIt();
    set((s) => ({ deletingShortcuts: s.deletingShortcuts.filter((d) => d !== id) }));
  });
  const keepIt = afterToast(forget, () => void finish());
}

/** A new order (dragged): at once, then saved. */
export async function orderShortcuts(ids: string[]) {
  const t = get().t;
  const before = get().shortcuts;
  const byId = new Map(before.map((c) => [c.id, c]));
  set({ shortcuts: ids.map((id) => byId.get(id)).filter((c): c is Shortcut => Boolean(c)) });
  try {
    set({ shortcuts: await api.orderShortcuts(ids) });
    await keep(FILES.shortcuts, { shortcuts: get().shortcuts });
  } catch (e) {
    set({ shortcuts: before });
    toast(errorText(t, e));
  }
}

/** Two taps this close are one (a double click); and how long a shortcut is sent before it is said that it is. */
const DOUBLE_TAP_MS = 500;
const SLOW_MS = 400;
/** The shortcuts being sent, and when each was last tapped. */
const running = new Set<string>();
const tapped = new Map<string, number>();
/**
 * A tap on a shortcut. `open` (or a form it cannot fill completely): the form filled in. `save`: the capture is
 * sent at once, so what it counts shows at once (decided 2026-10-25), and its notice's Undo takes it out again.
 * Without a connection it goes through the offline queue, held back while its notice offers Undo; it survives
 * closing the app. Tapped twice at once, or again before the server answers, it is one (task 332).
 */
export async function runShortcut(sc: Shortcut) {
  const t = get().t;
  const form = formOf(get().screens[sc.screen]);
  const fill = () => overPanel(() => openScreen(sc.screen, sc.values, sc.id));
  if (sc.mode === "open" || !form) return fill();
  if (!canSaveDirectly(form, sc.values, today(), get().settings.language)) {
    fill();
    toast(t("shortcut.incomplete"));
    return;
  }
  const saying = () => toast(t("shortcut.saving", { label: sc.label }));
  if (running.has(sc.id)) return saying();
  const now = performance.now();
  if (now - (tapped.get(sc.id) ?? Number.NEGATIVE_INFINITY) < DOUBLE_TAP_MS) return;
  tapped.set(sc.id, now);
  running.add(sc.id);
  const slow = setTimeout(saying, SLOW_MS);
  try {
    await saveShortcutCapture(sc, form, fill);
  } finally {
    clearTimeout(slow);
    running.delete(sc.id);
  }
}

async function saveShortcutCapture(sc: Shortcut, form: FormComponent, fill: () => void) {
  const t = get().t;
  const values = F.payload(form, filledValues(form, sc.values, today()), get().settings.language);
  const request = captureRequest(form.submit.action, values);
  const undo = { label: t("toast.undo"), run: () => void takeBack(request) };
  const { user } = get().settings;
  let tried = false;
  if (configured(get().settings)) {
    try {
      const r = await sendCapture(request);
      if (r.status === "ok") {
        afterCapture();
        toast(t("shortcut.logged", { label: sc.label }), undo);
        return;
      }
      if (r.status === "queued") return toast(t("submit.queuedServer"), undo);
      const error = r.message || t("form.check");
      const { panel, panelEdited } = get();
      // What is being typed in another form stays: this one is with the refused, to correct it after.
      if (panel && panelEdited)
        return keepRefused({ request, error, field_errors: r.field_errors ?? {} }, user);
      fill();
      toast(error);
      return;
    } catch (e) {
      // Without a connection: the queue below.
      if (!(e instanceof OfflineError)) return toast(errorText(t, e));
      tried = mayHaveArrived(e);
    }
  }
  const hold_until = Date.now() + DELETE_AFTER_MS;
  await waitHere({ request, hold_until, ...(tried ? { tried } : {}) }, user);
  const timer = setTimeout(() => void sync().catch(() => 0), DELETE_AFTER_MS + 100);
  toast(t("shortcut.saving", { label: sc.label }), {
    label: t("toast.undo"),
    run: () => {
      clearTimeout(timer);
      // Its notice may have been held until after it went.
      void takeBack(request);
    },
  });
}

// ---------- widgets of this computer (kept on the device too: they appear at login without network) ----------
export async function loadWidgets(): Promise<Widget[]> {
  const widgets = await api.widgets();
  await keep(FILES.widgets, { widgets });
  set({ widgets });
  hostRef.desktop?.setWidgets(widgets);
  return widgets;
}

/** What a widget of the day (task 325) has for its chart: the server takes it as one (`TODAY`, v1/service.ts). */
export const TODAY_WIDGET = "@today";
export async function addWidget(chartId: string) {
  const t = get().t;
  try {
    const added = await api.addWidget(chartId, "medium");
    set((s) => ({ widgets: putIn(s.widgets, added) }));
    await widgetsAgain();
    toast(t("widgets.added"));
  } catch (e) {
    toast(errorText(t, e));
  }
}

export async function removeWidget(id: string) {
  const t = get().t;
  const w = get().widgets.find((x) => x.id === id);
  try {
    await api.deleteWidget(id);
    set((s) => ({ widgets: s.widgets.filter((x) => x.id !== id) }));
    await widgetsAgain();
    const of = w && viewOf(w.chart_id);
    if (of) void store.remove(viewFile(of)).catch(() => undefined);
    // One whose view is gone cannot be put back: no «Deshacer» that the server would refuse.
    const ui = of && get().dataTypes?.find((x) => x.id === of.type)?.rowUi;
    const lost = !!of && !!get().dataTypes && !ui?.views.some((v) => v.id === of.view);
    if (w)
      toast(
        t("widgets.removed"),
        lost ? undefined : { label: t("toast.undo"), run: () => void addWidget(w.chart_id) },
      );
  } catch (e) {
    const undone = e instanceof OfflineError && !mayHaveArrived(e);
    toast(undone ? t("db.offline") : errorText(t, e));
  }
}

/** One widget hidden or shown on this computer; shown with all of them switched off, they are on again. */
export const setWidgetHidden = (id: string, hidden: boolean) =>
  saveSettings({
    widgetHidden: { id, hidden },
    ...(hidden || get().settings.showWidgets ? {} : { showWidgets: true }),
  });

// ---------- settings and account ----------
export async function saveSettings(patch: SettingsPatch) {
  const next = await hostRef.setSettings(patch);
  onSettingsChanged(next);
  return next;
}

export async function login(form: LoginForm): Promise<LoginAnswer> {
  const r = await hostRef.login(form);
  if (r.ok) {
    onSettingsChanged(r.settings);
    // What was kept because the session had ended goes now.
    failing.clear();
    void sendUnsent();
  }
  return r;
}

/** How long signing out waits for what was just typed to reach the server; later, it waits for the next sign-in. */
const LAST_SAVES_MS = 2000;
/** How many pages and rows wait, written in any window of Boni on this device: they all leave the account. */
async function waitsInAll(): Promise<number> {
  const kept = await hostRef.everyUnsent?.().catch(() => null);
  madeHere.read();
  const { mine } = ofAccount(parseUnsent(kept ?? null), account);
  return waitingIn({ unsent: [...unsent, ...mine], made: madeHere.entries }).length;
}
export async function logout() {
  leaveTyping();
  flushPage();
  const saves = Promise.all([flushRowBody(), ...pageSaves.values()]);
  await Promise.race([saves, new Promise((r) => setTimeout(r, LAST_SAVES_MS))]);
  // What the server does not have yet waits here for this account: said before leaving it (DT-50).
  const captures = (await queue.items().catch(() => [])).filter((i) => !i.error).length;
  const n = (await waitsInAll()) + captures;
  if (n) {
    const go = await new Promise<boolean>((answer) => set({ leaving: { n, answer } }));
    set({ leaving: null });
    if (!go) return;
  }
  onSettingsChanged(await hostRef.logout());
}

export const suggestedDevice = () => hostRef.suggestedDevice();

// ---------- the agent ----------
export const showChat = () => void (toMain("talk") || set({ view: { kind: "chat" } }));
/** The Bandeja over the main area («Ampliar» of its panel, which closes); it loads its proposals when it opens. */
export const showInbox = () =>
  void (toMain("inbox") || set({ view: { kind: "inbox" }, inboxOpen: false }));
export const showLog = () => {
  set({ view: { kind: "log" } });
  void loadRuns();
};

/** Whether a turn stopped because the model did not answer, so asking again may work (a key with no credit does not). */
export const modelSilent = (code: string): boolean =>
  code.startsWith("model-") &&
  !/^model-(?:no-credit|spend-limit|too-long|bad-option|no-model|none-left|bad-key|forbidden)$/.test(
    code,
  );

/** Why a run stopped, in words: a fixed code from the server, never its data. */
const REPLY_ERROR =
  /^tool-reply-(not-a-mail|closed|no-sender|no-reply|gone|changed|left-day|other-box|other-text|unsure|auth|no-drafts|refused|mailbox|off|say|turn|day|text|gap)$/;
const PAGE_ERROR =
  /^(?:tool-page-|P35-)(off|turn|day|moved|loop|private|certificate|silent|large|pdf|type|empty|not-his-address|external-page|kept-from-models|page-device)$/;
export function agentErrorText(t: T, code: string): string {
  if (code === "agent-off") return t("agent.error.off");
  if (code === "page-changed") return t("button.start.page-changed");
  if (code === "declined") return t("agent.error.declined");
  // A card that waited too long, or that a server started since no longer has: what it asked is asked again.
  if (
    code === "nothing-pending" ||
    code === "run-expired" ||
    code === "confirmation-invalid" ||
    code === "turn-answer-refused"
  )
    return t("agent.error.cardGone");
  // His «Sí» was to rows that changed, went or were closed to the models while the card waited (task 276).
  if (code === "card-stale" || code === "engine-row.changed") return t("agent.error.cardStale");
  // A condition or a sum is worked out in the box, a part of the server of its own, and it does not answer (task 397).
  if (code === "engine-code.unavailable") return t("agent.error.box");
  // The owner's own Claude plan did not answer, and no other model did in its place (D-126): why, as it can be mended.
  // «Reintentar» asks again with the model the conversation has by then.
  if (/^model-plan-[a-z-]{1,24}$/.test(code))
    return t("agent.error.plan", { why: t(`run.why.${code.replace("-", ".")}`) });
  if (code === "plan-invalid") return t("agent.error.planInvalid");
  // A card accepted from the conversation whose state changed since it was seen (task 73).
  if (code === "changed") return t("inbox.changed");
  // A proposal that would end before it starts is not accepted (problem 26).
  if (code === "end-before-start") return t("inbox.endBeforeStart");
  // Its collection has no box to tick any more (task 375).
  if (code === "cannot-mark-done") return t("inbox.noDoneBox");
  // A rehearsal's «Descartar» (§3.4): nothing of it was done.
  if (code === "not-saved") return t("agent.error.notSaved");
  // What it was to change or read went before it got to it (D-163).
  if (code === "tool-not-found") return t("agent.error.notFound");
  // An earlier turn the planner asked to take back (C1) that could not be, as the edited message's say it.
  if (code === "tool-cannot-undo") return t("agent.error.turnCannotUndo");
  if (code === "tool-busy") return t("agent.error.turnBusy");
  if (code === "tool-corrected") return t("agent.error.turnCorrected");
  // A new collection that could not be made (D-128): one is there with that name, or two of its columns share one.
  if (code === "tool-type-exists") return t("agent.error.collectionExists");
  if (code === "tool-column-taken") return t("agent.error.columnTaken");
  // A block of a page that could not be put, changed, moved or taken off (D-170).
  const block = /^tool-(no-such-block|ambiguous-block|no-room|in-use|bad-block)$/.exec(code)?.[1];
  if (block) return t(`agent.error.block.${block}`);
  // A view of his own that could not be drawn (docs/vistas.md).
  const view = /^tool-(no-such-view|ambiguous-view|bad-view)$/.exec(code)?.[1];
  if (view) return t(`agent.error.view.${view}`);
  // A proposal he told Boni to accept or reject that could not be (task 256): why, or how many of several.
  const undecided = /^tool-proposal-(stale|gone|by-hand|changed|failed)$/.exec(code)?.[1];
  if (undecided) return t(`agent.error.proposal.${undecided}`);
  const some = /^tool-proposal-some-(\d+)$/.exec(code)?.[1];
  if (some)
    return t(some === "1" ? "agent.error.proposal.some.one" : "agent.error.proposal.some", {
      n: some,
    });
  // A column's change of kind that would empty values (task 209): how many, as the column's menu says it.
  const empties = /^tool-would-empty-(\d+)$/.exec(code)?.[1];
  if (empties)
    return t(empties === "1" ? "agent.error.wouldEmpty.one" : "agent.error.wouldEmpty", {
      n: empties,
    });
  // A page chat's run that failed (AU-137): its runs, in «Automatizaciones», say why.
  if (code === "run-failed") return t("agent.error.runFailed");
  // One that stopped on a model call its provider refused (task 189): why, and whose key, as «Ejecuciones» says it.
  // Its words carry no number, so the locale does not matter.
  if (code.startsWith("run-failed:"))
    return t("agent.error.runFailedWhy", {
      why: said(t, "failure", refusalFailure(code.slice("run-failed:".length)), "es-ES"),
    });
  // One of his automations he asked Boni to run (AU-142): why it did not start, or did not end well.
  const kept = /^tool-automation-(gone|unpublished|off|closed|running|changed|fields)$/.exec(
    code,
  )?.[1];
  if (kept) return t(`agent.error.automation.${kept}`);
  // A flow of before that is an automation now, asked for by its flow: a server before AU-152, or a turn kept from it.
  if (code === "tool-flow-converted") return t("agent.error.automation.closed");
  // A search on the internet that did not go out, or found no page (D-121).
  const search = /^tool-search-(off|turn|day|nothing|phrase)$/.exec(code)?.[1];
  if (search) return t(`agent.error.search.${search}`);
  const notSearched = /^P33-(external-search|kept-from-models)$/.exec(code)?.[1];
  if (notSearched) return t(`agent.error.search.${notSearched}`);
  // A web page that was not read (D-154): what the site answered, what is wrong with the address, or why Boni does not.
  const page = PAGE_ERROR.exec(code)?.[1];
  if (page) return t(`agent.error.page.${page}`);
  const answered = /^tool-page-status-(\d{3})$/.exec(code)?.[1];
  if (answered) return t("agent.error.page.status", { status: answered });
  const address = /^tool-page-address-(shape|long|scheme|port|user|number|private|key)$/.exec(
    code,
  )?.[1];
  if (address === "shape") return t("agent.error.page.shape");
  if (address)
    return t("agent.error.page.address", { why: t(`auto.problem.web.address.${address}`) });
  // The answer to a mail that could not be prepared or left in his drafts (D-146).
  const reply = REPLY_ERROR.exec(code)?.[1];
  if (reply) return t(`agent.error.reply.${reply}`);
  // A month closed by talking (D-152): what he answered is of something that moved on, or that file is no statement.
  const month =
    /^tool-(money-(?:not-found|settled|bad-answer|changed|foreign)|not-a-statement|bad-month)$/.exec(
      code,
    )?.[1];
  if (month) return t(`agent.error.month.${month.replace("money-", "")}`);
  // The mail's collections or guide asked for in the chat, once «Leer correo» holds them in its panels (task 287).
  if (code === "tool-mail-automation") return t("agent.error.mailAutomation");
  if (code === "automation-failed") return t("agent.error.automation.failed");
  if (code.startsWith("automation-failed:"))
    return t("agent.error.automation.failedWhy", {
      why: said(t, "failure", refusalFailure(code.slice("automation-failed:".length)), "es-ES"),
    });
  if (code === "automation-cancelled") return t("agent.error.automation.cancelled");
  // A question of a page's chat answered once it had been switched off or taken off its page (task 276).
  if (code === "no-chat" || code === "chat-off") return t("agent.error.chatOff");
  if (code === "chat-is-automation") return t("agent.error.chatIsAutomation");
  if (
    code === "undo-after-writes" ||
    code === "tool-turn-not-from-history" ||
    code === "tool-not-found"
  )
    return t("agent.error.undoTurn");
  // A known reason the provider gave (task 124) is said; the rest is the generic «didn't answer, try again».
  if (code.startsWith("model-"))
    return modelSilent(code)
      ? t("agent.error.model")
      : t("agent.error.reader", { why: whyText(t, code) });
  // A reader refused twice (AU-59): which one and why, as the Registro says it.
  if (code.startsWith("reader-failed:")) return t("agent.error.reader", { why: whyText(t, code) });
  // The limits of one request (P12) are not a security rule: say which one was hit.
  if (code.startsWith("P12-")) return t(`agent.error.limit.${code.slice(4)}`);
  const rule = /^(P\d{1,2}|R\d)/.exec(code)?.[1];
  if (rule) return t("agent.error.rule", { rule });
  // The server stopped while it did it (task 324).
  if (code === "cut-short") return t("agent.error.cutShort");
  return t("agent.error.generic", { code });
}

function patchEntry(id: string, patch: Partial<ChatEntry>) {
  const patched = (l: ChatEntry[]) => l.map((e) => (e.id === id ? { ...e, ...patch } : e));
  set((s) => ({
    chat: patched(s.chat),
    chatsAway: Object.fromEntries(Object.entries(s.chatsAway).map(([c, l]) => [c, patched(l)])),
  }));
}
/** A turn by its id, in the open conversation or in one left while Boni answers in it. */
const entryOf = (id: string) =>
  [get().chat, ...Object.values(get().chatsAway)].flat().find((e) => e.id === id);
/** A later answer of the same run: its replies follow the earlier ones; its question or confirmation replaces the last. */
/**
 * A run reports everything it has made so far each time it answers (after a question, a confirmation): the later
 * report replaces the earlier one, and one that brings nothing (a refusal) keeps what was shown (decided 2026-11-02:
 * «No, gracias» showed the whole answer again).
 */
function mergeResult(prev: TurnResult | null, next: TurnResult): TurnResult {
  if (!prev) return next;
  return {
    ...next,
    replies: next.replies.length ? next.replies : prev.replies,
    proposals: next.proposals.length ? next.proposals : prev.proposals,
    notices: next.notices.length ? next.notices : prev.notices,
    ...(next.instead || prev.instead ? { instead: next.instead ?? prev.instead } : {}),
  };
}
/** What a live event changes in the turn as it runs. */
function applyLive(l: LiveTurn, e: LiveEvent): LiveTurn {
  switch (e.type) {
    case "planning":
      return { ...l, thinking: true };
    case "planned":
      return { ...l, thinking: false };
    case "step":
      return e.state === "start"
        ? {
            ...l,
            thinking: false,
            steps: [
              ...l.steps,
              {
                id: e.id,
                op: e.op,
                what: e.what,
                done: false,
                ...(e.words ? { words: e.words } : {}),
              },
            ],
          }
        : {
            ...l,
            steps: l.steps.map((x) =>
              x.id === e.id
                ? {
                    ...x,
                    done: true,
                    ...(e.n !== undefined ? { n: e.n } : {}),
                    ...(e.value !== undefined ? { value: e.value } : {}),
                  }
                : x,
            ),
          };
    case "reply":
      return { ...l, replies: [...l.replies, e.reply] };
    default:
      return l;
  }
}

/**
 * A call that runs a turn (or goes on with one), watched live while the request waits (docs/conversacion.md 3.5):
 * the device makes an id for it, and asks the server what it did every moment until it answers. Any device can,
 * the phone and the desktop app too, since it is only requests.
 */
async function agentCall(
  id: string,
  call: (live: string) => Promise<TurnResult>,
  conversation = get().conversationId,
  /** What he wrote that goes with it: back to him when it did not arrive and his session ended meanwhile. */
  words?: Omit<Said, "conversation">,
): Promise<string | null> {
  let failed: string | null = null;
  const [mine, who] = [era, account];
  const liveId = newId();
  // What was asked of the conversation before this says nothing of it.
  talkMoved++;
  const card = entryOf(id)?.result?.pending?.id;
  if (card) answeredHere.add(card);
  set({
    chatBusy: true,
    live: { entry: id, id: liveId, conversation, thinking: true, steps: [], replies: [], text: "" },
  });
  let after = 0;
  /** What the turn did since the last look; true once it ended or waits on the owner. */
  const look = async () => {
    const r = await agent.live(liveId, after).catch(() => null);
    if (!r) return false;
    after += r.events.length;
    const l = get().live;
    if (l?.id === liveId && (r.events.length || r.text !== l.text)) {
      const now = r.events.reduce(applyLive, l);
      set({ live: { ...now, text: r.text, ...(r.text ? { thinking: false } : {}) } });
    }
    return r.done;
  };
  // One look at a time, each from where the last ended: the last look, made once it answers, could otherwise ask
  // from the same place as the one still on its way, and every step would show twice (seen on a phone).
  let looking: Promise<unknown> = Promise.resolve();
  const pull = () => {
    const next = looking.then(look);
    looking = next.catch(() => undefined);
    return next;
  };
  let running = true;
  void (async () => {
    while (running) {
      await new Promise((r) => setTimeout(r, LIVE_POLL_MS));
      if (!running || (await pull())) break;
    }
  })();
  /** A card waits on his yes to accept or reject proposals: this call may be his answer, by its buttons or in words. */
  const onInbox = get().chat.some(
    ({ result }) =>
      result?.pending?.kind === "confirm" && result.pending.view.tool.startsWith("inbox."),
  );
  try {
    const r = await call(liveId);
    running = false;
    // His account left while Boni answered: it is in the server, for when it is back.
    if (mine !== era) return null;
    // What it did after the last look (a quick turn answers between two); the watch ends on its next tick,
    // never waited on (a page whose clock is stopped would wait forever).
    await pull();
    const entry = entryOf(id);
    const steps = get().live?.id === liveId ? (get().live?.steps ?? []) : [];
    patchEntry(id, {
      result: mergeResult(entry?.result ?? null, r),
      error: null,
      ...(steps.length
        ? { steps: [...(entry?.steps ?? []), ...steps.map((x) => ({ ...x, done: true }))] }
        : {}),
    });
    if (r.pending?.kind === "confirm") set((s) => ({ confirmFlip: !s.confirmFlip }));
    // Answered on another device: what came of it is there (task 324).
    if (r.error === "nothing-pending") readTalkWhole();
    // The planner took an earlier turn back (C1, «antes te he dicho X, pero es Y»): it shows «Corregido», as an
    // edited message's does, and what its Undo took back leaves the pages, the log and the Bandeja.
    if (r.corrects && r.corrects !== entry?.result?.corrects) correctedRun(r.corrects);
    // A turn that changed something may have made or changed a page, or decided cards of the Bandeja (F10).
    // Accepting is a run of its own, not a change of this turn: also when a card about the Bandeja was answered.
    if (r.proposals.length || r.changed || onInbox) void loadInbox();
    if (r.changed || onInbox) {
      void pagesAfterRun();
      rowsChanged();
      // The open tables too, without waiting for their next look: what it wrote is there to be lit (task 104).
      askAfterTurn();
    }
    // Once per turn: an answer or a confirmation repeats the run's replies, what they did on the screen already done.
    const acted = entry?.result?.replies.some((x) => SCREEN_REPLIES.has(x.component));
    // What this answer wrote lights by itself, the plan asking or not (task 104).
    screenActs(acted ? [] : r.replies, r.touched);
  } catch (e) {
    const code = e instanceof ApiError ? e.code : null;
    failed = code ?? "error";
    if (mine !== era) {
      if (words) giveBack(who, { conversation, ...words });
      return failed;
    }
    // It may have arrived, its answer alone lost: read whole at the next look.
    readTalkWhole();
    if (card) answeredHere.delete(card);
    patchEntry(id, {
      error:
        code === "agent-off" || code === "chat-is-automation"
          ? agentErrorText(get().t, code)
          : // A fault of the server's, whose code says nothing to him (I-08).
            code === "internal" || code?.startsWith("http_5")
            ? get().t("error.generic")
            : errorText(get().t, e),
    });
  } finally {
    running = false;
    // The next account's conversation, or nobody's, is not touched.
    if (mine === era) {
      talkMoved++;
      if (get().live?.id === liveId) set({ live: null });
      set({ chatBusy: false });
      void loadConversations();
      sayAnswered(conversation, !!entryOf(id)?.error);
      goOnWithQueue(id, conversation);
      if (failed === "conversation-gone" && conversation) goneElsewhere(conversation);
    }
  }
  return failed;
}
/** An answer that came where the owner is not looking: said, with the way to it. */
function sayAnswered(conversation: string | null, failed: boolean) {
  const s = get();
  if (!conversation || conversation === s.conversationId || !s.chatsAway[conversation]) return;
  const name = s.conversations?.find((c) => c.id === conversation)?.title;
  const words = failed ? "chats.notAnswered" : "chats.answered";
  toast(s.t(words, { name: name || s.t("chats.untitled") }), {
    label: s.t("chats.openIt"),
    run: () => void openConversation(conversation),
  });
}
/**
 * Turn `last` of a conversation ended: the next message that waited goes. When it failed, was stopped or waits on the
 * owner, that conversation's go back to its bar instead, each on its own line, since they were written without knowing
 * it; those of other conversations go on.
 */
function goOnWithQueue(last: string, conversation: string | null) {
  const e = entryOf(last);
  if (!e || e.error || (e.result && (e.result.status !== "done" || e.result.pending)))
    unqueueOf(conversation);
  runNext();
}
/** The first message that waits, sent, unless Boni answers or its conversation is still being made. */
function runNext() {
  const { chatBusy, chatQueue } = get();
  const next = chatQueue.find((q) => q.conversation !== null || !makingChat);
  if (chatBusy || !next) return;
  const from = next.unheard?.find((u) => u.conversation)?.conversation;
  if (from) return void sendUnheard(next, from);
  set({ chatQueue: chatQueue.filter((q) => q !== next) });
  void turnOf(next.request, next.pointed, undefined, next.conversation, next.screen, next.id);
}
/** One that waits as it goes back to the bar: its first message made a conversation, or was to, with its id. */
const waited = ({ id, conversation, request, pointed, unheard }: Queued): Back => ({
  conversation,
  request,
  pointed,
  ...(unheard ? { unheard } : conversation ? {} : { sent: id }),
});
/** A conversation's messages that wait, back in its bar. */
const unqueueOf = (conversation: string | null) =>
  set((s) => {
    const back = s.chatQueue.filter((q) => q.conversation === conversation).map(waited);
    return back.length
      ? {
          chatQueue: s.chatQueue.filter((q) => q.conversation !== conversation),
          chatDrafts: withQueued(s.chatDrafts, back),
        }
      : {};
  });
/** A message that waits, taken back to the bar before its turn comes. */
export function unqueue(id: string) {
  set((s) => {
    const q = s.chatQueue.find((x) => x.id === id);
    return q
      ? {
          chatQueue: s.chatQueue.filter((x) => x !== q),
          chatDrafts: withQueued(s.chatDrafts, [waited(q)]),
        }
      : {};
  });
}
const LIVE_POLL_MS = 350;

/** The open conversation's unsent message (core/drafts.ts): its text and what the owner pointed at for it. */
export const draftOf = (s: Pick<State, "conversationId" | "chatDrafts">): Draft =>
  draftIn(s.chatDrafts, s.conversationId);
const putDraft = (change: (d: Draft) => Draft) =>
  set((s) => ({ chatDrafts: withDraft(s.chatDrafts, s.conversationId, change) }));
export const setDraftText = (text: string) => putDraft((d) => ({ ...d, text }));
/** What was dictated goes after what that conversation's bar has, which may not be the one open now (D-124). */
export function sayInDraft(conversation: string | null, said: string) {
  set((s) => ({
    chatDrafts: withDraft(s.chatDrafts, conversation, (d) => ({
      ...d,
      text: withSaid(d.text, said),
    })),
  }));
}
/** Takes a chip off the bar. */
export const unpoint = (key: string) =>
  putDraft((d) => ({ ...d, pointed: d.pointed.filter((p) => pointKey(p.ref) !== key) }));
/**
 * What the pointer marked goes to the bar as chips, for the next message; pointing ends and the conversation opens
 * over the screen, to write it.
 */
export function pointAt(more: readonly Pointed[]) {
  if (more.length) putDraft((d) => ({ ...d, pointed: addPointed(d.pointed, more) }));
  set({ pointing: false });
  // Open as it was left: an open one stays where it is (docked, it would take the Bandeja's place and put away the
  // card just pointed at).
  if (get().boniWindow === "closed") openBoniWindow();
}
/**
 * Pointing on or off (`Ctrl+Shift+E`, the bar's «Señalar»): on the desktop, over a screen with something to point at
 * (not the conversation's own, not under Ajustes, the search or the trash, as `Ctrl+E`).
 */
export function setPointing(on: boolean) {
  const s = get();
  // Pointing is for the conversation, which a window of its own has not (task 170).
  const may =
    !ownWindow &&
    !phoneLayout() &&
    s.view.kind !== "chat" &&
    !s.settingsOpen &&
    !s.findOpen &&
    s.trash == null;
  set({ pointing: on && may });
}
export const togglePointing = () => setPointing(!get().pointing);

/** The open conversation's files going up, or that could not (A-24). */
export const uploadsOf = (s: Pick<State, "conversationId" | "chatUploads">): readonly Upload[] =>
  uploadsIn(s.chatUploads, s.conversationId);
/** Whether files can be dropped here (a host that sends them: the desktop app and a browser). */
export const canDrop = () => !!hostRef.uploadFile;
/** Whether the bar has «Adjuntar»: a host that sends files, or the phone's own picker (task 114). */
export const canAttach = () => !!hostRef.uploadFile || !!hostRef.chooseFiles;
/** Whether «Adjuntar» opens the host's own picker (the phone) instead of the page's file input. */
export const hostPicks = () => !!hostRef.chooseFiles;
let uploadKeys = 0;
/**
 * A file about to go up: its name and size, and how its host sends it (`place`: to a collection, `uploadPlace`;
 * `name`: the one it goes with).
 */
export interface Outgoing {
  name: string;
  size: number;
  send(
    progress: (sent: number, size: number) => void,
    place?: string,
    name?: string,
  ): Promise<UploadAnswer>;
}
/** A file on its way up to `place`, with its row's id: sent again after its answer was lost, it is the same one. */
const sendUp = (
  file: Outgoing,
  progress: (sent: number) => void,
  place = "",
  question?: string,
): Promise<UploadAnswer> =>
  sendFile(
    question === undefined ? `up ${place}` : `answer ${question}`,
    file,
    (id) => file.send(progress, withId(place, id), nameToSend(file)),
    uploadHeard,
    question !== undefined,
  );
/** The name a file goes up with, everywhere the same: one the server would refuse is adapted (task 238). */
const nameToSend = (file: Outgoing): string => acceptedName(file.name, get().t("db.file"));
/**
 * Files dropped on Boni's window, or chosen with «Adjuntar» (docs/sistema.md §4.7, A-24): each goes up now, to his
 * files, whether or not the message is sent; once there it is a chip of this conversation's draft, as anything
 * pointed at.
 */
export function dropFiles(files: readonly File[]) {
  sendFiles(
    get().conversationId,
    files.flatMap((f) => outgoing(f) ?? []),
  );
}
/** «Adjuntar» on the phone (task 114): its own picker, and each file chosen goes up as a dropped one does. */
export async function attachFiles() {
  const choose = hostRef.chooseFiles;
  if (!choose) return;
  const conversation = get().conversationId;
  sendFiles(conversation, await choose());
}
function sendFiles(conversation: string | null, files: readonly Outgoing[]) {
  const change = (key: string, f: (u: Upload) => Upload | null) =>
    set((s) => ({
      chatUploads: withUploads(s.chatUploads, conversation, (l) =>
        l.flatMap((u) => (u.key === key ? (f(u) ?? []) : [u])),
      ),
    }));
  for (const file of files) {
    const u = dropped(`u${++uploadKeys}`, file);
    set((s) => ({ chatUploads: withUploads(s.chatUploads, conversation, (l) => [...l, u]) }));
    if (u.state !== "uploading") continue;
    let shown = 0;
    void sendUp(file, (sent) => {
      // A redraw a few times a second is enough for a bar.
      const now = Date.now();
      if (now - shown < 120) return;
      shown = now;
      change(u.key, (x) => ({ ...x, sent }));
    })
      // One the app could not even start ends as one cut does: left going up, it held every message after it.
      .catch((): UploadAnswer => ({ error: "offline" }))
      .then((answer) => {
        const end = uploadEnd(answer);
        if ("state" in end) return change(u.key, (x) => ({ ...x, state: end.state }));
        change(u.key, () => null);
        set((s) => ({
          chatDrafts: withDraft(s.chatDrafts, conversation, (d) => ({
            ...d,
            pointed: addPointed(d.pointed, [end.chip]),
          })),
        }));
      });
  }
}
/** Takes a file that could not go up off the bar. */
export const forgetUpload = (key: string) =>
  set((s) => ({
    chatUploads: withUploads(s.chatUploads, s.conversationId, (l) =>
      l.filter((u) => u.key !== key),
    ),
  }));

export async function sendTurn(text: string) {
  const request = text.trim();
  if (!request) return;
  // A file still going up is not on the bar yet: the message waits for it (the send button says so).
  if (uploadsOf(get()).some((u) => u.state === "uploading")) return;
  const bar = draftOf(get());
  // What the bar has that left before and was not heard of; an example touched is no part of it.
  const unheard = bar.text.trim() === request ? bar.unheard : undefined;
  const { conversationId: open, chat, chatBusy } = get();
  const left = unheard?.find((u) => u.conversation)?.conversation;
  // Moved to the new one's bar as Boni opened with no network: it goes where it was written (task 346).
  const back = !open && !chat.length && !!left;
  // The conversation asked for the message that was here, if the server made it: never left empty.
  if (!open && !back) madeWith ??= unheard?.find((u) => !u.conversation)?.sent ?? null;
  // What was pointed at goes with this message, once, and stays shown with it.
  const chips = bar.pointed.slice(-MAX_POINTED);
  const sent = sentAs(request, unheard);
  if (chips.length) putDraft((d) => ({ ...d, pointed: [] }));
  set({ pointing: false });
  if (back) {
    putDraft(() => ({ text: "", pointed: [] }));
    set({ conversationId: left });
    if (chatBusy) void loadTurns(left);
  }
  // While Boni answers it waits its turn, a message of its own (task 222, problem 120); and while the server says what
  // it has of it.
  if (chatBusy || back || (left && left === open)) {
    const conversation = get().conversationId;
    const screen = screenNow(chips.map((p) => p.ref));
    const more = unheard ? { unheard } : {};
    const waits = { id: sent, conversation, request, pointed: chips, screen, ...more };
    set((s) => ({ chatQueue: [...s.chatQueue, waits] }));
    if (!chatBusy && left) return sendUnheard(waits, left);
    // Written in a new conversation while he answers in another: made now, for the message to have where to wait.
    if (!conversation && get().live?.conversation && !makingChat) {
      const mine = era;
      try {
        await madeFor(request, sent);
      } catch (e) {
        // What waited was put aside as his account left.
        if (mine !== era) return;
        unqueueOf(null);
        toast(errorText(get().t, e));
      }
      runNext();
    }
    return;
  }
  await turnOf(request, chips, undefined, undefined, undefined, sent);
}
/** The id a message goes with: the one it left with before, not heard of and sent as it was, or a new one (task 346). */
const sentAs = (request: string, unheard: readonly Unheard[] = []): string =>
  unheard.find((u) => u.request === request)?.sent ?? newId();
/**
 * A message that waits with others in it that left before and were not heard of: the server says first which it has, and
 * only the rest goes (task 346). It waits meanwhile, so closed now or his session over, it is in the bar.
 */
async function sendUnheard(q: Queued, from: string): Promise<void> {
  const mine = era;
  set({ chatBusy: true });
  let turns: readonly TurnView[] = [];
  let failed: unknown = null;
  try {
    turns = (await agent.conversation(from)).turns;
  } catch (e) {
    // Deleted: sent there, it says so.
    if (!(e instanceof ApiError && e.status === 404)) failed = e;
  }
  if (mine !== era) return;
  set({ chatBusy: false });
  // Taken back to the bar meanwhile.
  if (!get().chatQueue.includes(q)) return runNext();
  if (failed) {
    unqueueOf(q.conversation);
    toast(errorText(get().t, failed));
    return runNext();
  }
  const has = new Set(turns.flatMap((x) => x.sent ?? []));
  const draft = { text: q.request, pointed: q.pointed, ...both(q.unheard) };
  const { text, pointed, unheard } = draftIn(
    withoutHeard({ [from]: draft }, (x) => has.has(x)),
    from,
  );
  set((s) => ({
    chatQueue: s.chatQueue.filter((x) => x !== q),
    // What he pointed at since is of what he writes next.
    ...(text
      ? {}
      : { chatDrafts: withQueued(s.chatDrafts, [{ ...q, request: "", pointed, unheard: [] }]) }),
  }));
  putTurns(from, turns, true);
  if (!text) return runNext();
  await turnOf(text, pointed, undefined, q.conversation, q.screen, sentAs(text, unheard));
}

/** A conversation is being made for its first message. */
let makingChat = false;
/** The message a conversation was asked for and not heard of: the next one is that one, never left empty behind it. */
let madeWith: string | null = null;
/**
 * A new conversation, made with its first message (its title comes from it): its id. `sent`: the id that message goes
 * with, so that asked for again it is the one the server made, its answer lost on the way.
 */
async function madeFor(request: string, sent: string): Promise<string> {
  makingChat = true;
  const mine = era;
  try {
    madeWith ??= sent;
    const made = await agent.newConversation({ first: madeWith });
    madeWith = null;
    // His account left meanwhile: it is not the next one's, and the message goes back to him (`turnOf`).
    if (mine !== era) throw new Error("signed out");
    talkMoved++;
    // Its title, as the server will give it from this first message (its first words).
    const title = request.length <= 60 ? request : `${request.slice(0, 57).trimEnd()}…`;
    // What the owner wrote on while the server made it is this conversation's draft now; and what he is dictating.
    madeVoice(made.id);
    set((s) => ({
      // Another opened meanwhile stays open.
      conversationId: s.conversationId ?? made.id,
      conversations: [{ ...made, title }, ...(s.conversations ?? [])],
      chatDrafts: madeDraft(s.chatDrafts, made.id),
      chatQueue: s.chatQueue.map((q) => (q.conversation ? q : { ...q, conversation: made.id })),
    }));
    return made.id;
  } finally {
    makingChat = false;
  }
}

/**
 * A turn of the owner's: a message from the bar, his words for «Otra…», or an edited message (`corrects`, the run of
 * the turn it corrects, §3.1). The error code when it failed.
 */
async function turnOf(
  request: string,
  chips: Pointed[],
  corrects?: string,
  /** The conversation it was written in, which may not be the open one (a message that waited). */
  into: string | null = get().conversationId,
  /** What was on the screen as he wrote it. */
  screen: ScreenRefs = screenNow(chips.map((p) => p.ref)),
  /** Sent again: the id it went with the first time. */
  sent: string = newId(),
): Promise<string | null> {
  const id = newId();
  const entry: ChatEntry = {
    id,
    request,
    sent,
    result: null,
    error: null,
    ...(chips.length ? { pointed: chips } : {}),
    ...(corrects ? { corrects } : {}),
  };
  set((s) => ({
    chatBusy: true,
    ...(into === s.conversationId || !into
      ? { chat: [...s.chat, entry] }
      : { chatsAway: { ...s.chatsAway, [into]: [...(s.chatsAway[into] ?? []), entry] } }),
  }));
  // A new conversation is made with its first message (its title comes from it).
  let conversation = into;
  const [mine, who] = [era, account];
  let unmade: unknown = null;
  if (!conversation)
    try {
      conversation = await madeFor(request, sent);
    } catch (e) {
      // A server without the list: the device keeps a conversation of its own there, as before. With any other, the
      // message did not arrive, and says so where it was written (task 346).
      if (!(e instanceof ApiError && e.status === 404)) unmade = e;
    }
  if (mine !== era) {
    giveBack(who, { conversation, request, pointed: chips, sent });
    return "signed-out";
  }
  return agentCall(
    id,
    async (live) => {
      if (unmade) throw unmade;
      return agent.turn(request, conversation ?? CONVERSATION, live, screen, chips, corrects, sent);
    },
    conversation,
    { request, pointed: chips, sent },
  );
}

/**
 * «Reintentar» beside what failed (task 222, problem 237): the same message again. A turn the server kept is taken back
 * first, as an edited one is, so what it did before failing is not done twice; one that never arrived is replaced, and
 * when it was a correction it corrects the same turn. One whose answer alone was lost is shown, never sent again.
 */
export async function retryTurn(entryId: string): Promise<void> {
  const e = get().chat.find((x) => x.id === entryId);
  if (!e || get().chatBusy) return;
  if (e.result?.run) return corrected(entryId, e);
  const conversation = get().conversationId;
  const mine = era;
  set({ chatBusy: true });
  const kept = conversation ? await agent.conversation(conversation).catch(() => null) : null;
  // His session ended meanwhile: the message was put aside as his account left.
  if (mine !== era) return;
  set({ chatBusy: false });
  // It arrived, and only its answer was lost: found by the id it was sent with, whatever another device wrote after it.
  // A server from before says no ids: the last one, by its words.
  const last = kept?.turns.at(-1);
  const there =
    kept?.version !== undefined
      ? kept.turns.find((x) => !!e.sent && x.sent === e.sent)
      : last?.request === e.request && !get().chat.some((x) => x.result?.run === last.run)
        ? last
        : undefined;
  if (there && conversation) {
    if (!there.sent) set((s) => ({ chat: s.chat.filter((x) => x.id !== entryId) }));
    await loadTurns(conversation);
    // It arrived and failed there: tried again as one the server kept.
    const now = get().chat.find((x) => x.result?.run === there.run);
    if (there.status === "stopped" && now) return corrected(now.id, e);
    return runNext();
  }
  const old = e.corrects ? get().chat.find((x) => x.result?.run === e.corrects) : undefined;
  set((s) => ({ chat: s.chat.filter((x) => x.id !== entryId) }));
  if (old && !old.corrected) return corrected(old.id, e, e.sent);
  await turnOf(e.request, e.pointed ?? [], undefined, undefined, undefined, e.sent);
}
/** Turn `entryId` taken back for the words of `e` (`sent`: the id they went with, when they may have arrived); where it cannot be, it is said and new words are not lost. */
async function corrected(entryId: string, e: ChatEntry, sent?: string): Promise<void> {
  const failed = await correctTurn(entryId, e.request, sent);
  if (failed === "corrected")
    return void (await turnOf(e.request, e.pointed ?? [], undefined, undefined, undefined, sent));
  if (failed !== "cannot-undo" && failed !== "busy") return;
  toast(get().t(failed === "busy" ? "chat.busyNow" : "chat.cannotUndo"));
  if (!get().chat.some((x) => x.request === e.request))
    set((s) => ({
      chatDrafts: withQueued(s.chatDrafts, [
        { conversation: s.conversationId, request: e.request, pointed: [] },
      ]),
    }));
}

/** A turn of the open conversation taken back, by its run: «Corregido», and what it did reloaded. */
function correctedRun(run: string) {
  set((x) => ({
    chat: x.chat.map((e) =>
      e.result?.run === run
        ? { ...e, corrected: true, result: { ...e.result, changed: false, pending: null } }
        : e,
    ),
  }));
  void loadInbox();
  void loadRuns();
  void pagesAfterRun();
}
/**
 * The owner corrects a message he sent (docs/conversacion.md §3.1, C1): the server takes its turn back (its Undo, through
 * the store's log) and runs the new words, with the chips it had, as a turn after it; both stay in the conversation.
 * A later change in the way ("cannot-undo") or a turn still going ("busy") stops it with nothing done: the new turn
 * goes, and the edit stays open with its state word.
 */
export async function correctTurn(
  entryId: string,
  text: string,
  sent?: string,
): Promise<string | null> {
  const request = text.trim();
  const s = get();
  const old = s.chat.find((e) => e.id === entryId);
  const run = old?.result?.run;
  // A device without the list corrects in its own conversation, as its turns go there (the server finds the run).
  if (!request || s.chatBusy || !old || !run) return "error";
  const n = s.chat.length;
  const failed = await turnOf(request, old.pointed ?? [], run, undefined, undefined, sent);
  const markOld = () =>
    set((x) => ({
      chat: x.chat.map((e) =>
        e.id === entryId && e.result
          ? { ...e, corrected: true, result: { ...e.result, changed: false, pending: null } }
          : e,
      ),
    }));
  if (failed === "cannot-undo" || failed === "busy" || failed === "corrected") {
    // Nothing was done: the turn it would have been goes away. Corrected already, on another device: so it shows.
    const made = get().conversationId === s.conversationId ? get().chat[n] : undefined;
    if (made) set((x) => ({ chat: x.chat.filter((e) => e.id !== made.id) }));
    if (failed === "corrected") markOld();
    return failed;
  }
  // Any other failure (the new words failed, or the network): the old turn as the server has it, which may have
  // taken it back before the new words failed.
  if (failed) {
    const c = get().conversationId;
    const kept = c ? await agent.conversation(c).catch(() => null) : null;
    if (kept?.turns.some((x) => x.run === run && x.corrected)) {
      markOld();
      void loadInbox();
      await Promise.all([loadRuns(), pagesAfterRun()]);
    }
    return failed;
  }
  markOld();
  // What its Undo took back: the pages, the log and the Bandeja (its proposals left it).
  void loadInbox();
  await Promise.all([loadRuns(), pagesAfterRun()]);
  return failed;
}

/**
 * The Bandeja's cards in the order it shows them (decided 2026-10-24, option A): proposals and questions mixed, the
 * oldest first, at the top. The panel and the screen (F9) both read it.
 */
export function inboxOrder(
  inbox: readonly Proposal[],
  requests: readonly InboxRequest[],
): ({ p: Proposal } | { r: InboxRequest })[] {
  return [
    ...inbox.map((p) => ({ p, at: p.created })),
    ...requests.map((r) => ({ r, at: r.created })),
  ]
    .sort((a, b) => a.at - b.at)
    .map((x) => ("p" in x ? { p: x.p } : { r: x.r }));
}

/** The screens a server from before does not know, as one it does; `screen` says which it is to the others. */
const SAID_AS: Readonly<Record<string, { kind: OpenKind; screen?: OpenScreen }>> = {
  today: { kind: "home", screen: "today" },
  memory: { kind: "chat", screen: "memory" },
  // Another person's: Boni is told nothing of it, not even that it is open (D-139).
  shared: { kind: "home" },
} satisfies Record<Exclude<View["kind"], OpenKind>, { kind: OpenKind; screen?: OpenScreen }>;
/** What filters the open collection now and its view does not keep (task 351): Boni's filter, the phone's, the search. */
function filteredNow(s: State, type: string): Pick<OpenRef, "filter" | "search"> {
  const now = Object.values(s.tableNow).find((x) => x.type === type);
  const filter = [
    ...(now?.rules ?? []),
    ...(s.boniFilter?.type === type ? s.boniFilter.rules : []),
  ];
  return { ...(filter.length ? { filter } : {}), ...(now?.search ? { search: now.search } : {}) };
}
/** The screens a tab of the phone shows over its own (MobileApp.tsx); any other view there is under it, not seen. */
const IN_TAB: Readonly<Record<Tab, readonly View["kind"][] | null>> = {
  home: [],
  pages: null,
  boni: ["inbox", "log", "audit", "memory", "proposal", "row"],
  inbox: ["proposal"],
};
/** The screen open, the phone's tabs said as the computer's screens. */
export function screenView({ tab, view }: State): View {
  if (!phoneLayout()) return view;
  const shown = IN_TAB[tab];
  const under = !!shown && view.kind !== "chart" && !shown.includes(view.kind);
  return placeIn(false, { tab, view: under ? { kind: "home" } : view }).view;
}
/**
 * What is on the screen as the owner writes (docs/sistema.md §4.7, F9; task 85), by reference: what is open (of a
 * collection, the view it shows), the Bandeja's cards when it is open, in its order, the rows chosen in its tables,
 * what he pointed at for this message, what is in view, what he was on (the focus) and what the right panel shows.
 * The server makes them values; what is closed to the models or no longer there it leaves out. With the conversation
 * filling the screen, what he had open before it (task 351).
 */
export function screenNow(pointed: readonly PointedRef[] = []): ScreenRefs {
  const s = get();
  const marked = pointed.length ? { pointed: pointed.slice(-MAX_POINTED) } : {};
  if (s.chatAbout && screenView(s).kind === "chat") return { ...s.chatAbout.refs, ...marked };
  return { ...refsOf(s), ...marked };
}
/** The screen of `s`, by reference; what is in view is read from the page, still that screen's. */
export function refsOf(s: State): ScreenRefs {
  const v = screenView(s) as {
    kind: string;
    id?: string;
    type?: string;
    automation?: string | null;
    map?: { run?: string; automation?: string };
  };
  const said = SAID_AS[v.kind];
  const run = v.kind !== "flows" ? null : v.map?.automation ? v.map.run : s.runOpen;
  const id = v.kind === "collection" ? (v.type ?? null) : (v.id ?? null);
  const view = v.kind === "collection" && v.type ? s.activeViews[v.type] : undefined;
  const dom = typeof document !== "undefined";
  const visible = dom ? visibleRefs() : [];
  const focus = dom ? focusRef() : null;
  const controls = dom ? visibleControls() : { list: [], more: 0 };
  const panel = panelRef(s.panel, s.page?.id ?? null);
  return {
    // «Hoy» is Inicio's list, and «Memoria» is opened from the conversation: said as those, which every server knows
    // (0.8.133 refuses a kind it does not).
    // An automation goes in a field of its own, not as the flow whose id it may keep: a server from before leaves it out.
    open: {
      kind: said?.kind ?? v.kind,
      id,
      ...(view ? { view } : {}),
      ...(v.kind === "flows" && v.automation ? { automation: v.automation } : {}),
      ...(run ? { run } : {}),
      ...(v.kind === "collection" && v.type ? filteredNow(s, v.type) : {}),
      ...(said?.screen ? { screen: said.screen } : {}),
    },
    // The Bandeja's cards when they are on the screen: its panel, or its own screen.
    inbox:
      s.inboxOpen || v.kind === "inbox"
        ? inboxOrder(s.inbox, s.requests)
            .slice(0, 20)
            .map((x) =>
              "p" in x ? { kind: "proposal", id: x.p.id } : { kind: "question", id: x.r.id },
            )
        : [],
    chosen: [...new Set(Object.values(s.chosenRows).flat())].slice(0, 50),
    ...(visible.length ? { visible } : {}),
    ...(focus ? { focus } : {}),
    ...(panel ? { panel } : {}),
    // What he can press there (task 167), none too: a server from before leaves out what it does not know.
    ...(dom ? { controls: controls.list } : {}),
    ...(controls.more ? { controlsLeft: controls.more } : {}),
  };
}

/** What Boni's «open» reply opens (F9), when it may: never what something from outside chose. */
export type OpenTarget = (
  | { kind: "place"; place: "inbox" | "flows" | "log" | "data" | "views" }
  | { kind: "collection"; type: DataType }
  | { kind: "record"; id: string; title: string | null; type: string | null }
  | { kind: "run"; run: string }
  | { kind: "automation"; automation: string }
) & {
  /**
   * «Ver en el mapa» (F8 with F9): on the map of «Automatizaciones», a run drawn on it with the step that stopped it
   * lit.
   */
  map: boolean;
};

/**
 * An «open» reply's target (F9; I-30), the same for opening it and for saying it: a place of the app by its fixed
 * name, a collection by the key the planner knows it by, a record only as a tool or the screen gave it (the code's
 * own id). Nothing whose value or whose step's condition came from outside.
 */
export function openTarget(r: Reply, types: readonly DataType[] | null): OpenTarget | null {
  const outside = (p: Painted | undefined) =>
    !p || p.integrity === "external" || p.integrity === "ambient";
  const d = r.data;
  const text = (p: Painted | undefined) =>
    p?.t === "v" && typeof p.value === "string" ? p.value : null;
  const map = d.map?.t === "v" && d.map.value === true && !outside(d.map);
  if (d.place) {
    const place = text(d.place);
    return !outside(d.place) &&
      (place === "inbox" ||
        place === "flows" ||
        place === "log" ||
        place === "data" ||
        place === "views")
      ? { kind: "place", place, map: false }
      : null;
  }
  if (d.collection) {
    const type = typeOfKey(text(d.collection), types);
    return type && !outside(d.collection) ? { kind: "collection", type, map } : null;
  }
  // A run only as a tool gave it (the code's own id, I-29), always on the map.
  if (d.run) {
    const run = text(d.run);
    return run && d.run.integrity === "own" ? { kind: "run", run, map: true } : null;
  }
  // One a conversation named by its flow of before is the automation of the same id (F16).
  const its = d.automation ?? d.flow;
  if (its) {
    const automation = text(its);
    return automation && !outside(its) ? { kind: "automation", automation, map } : null;
  }
  const rec = d.record?.t === "rec" && !outside(d.record) ? d.record : null;
  const id = rec?.fields.id;
  if (!rec || id?.t !== "v" || id.integrity !== "own" || typeof id.value !== "string") return null;
  // Its title by its collection's title field (a tool's record), or as the screen gave it.
  const typeKey = text(rec.fields.type);
  const def = typeKey
    ? types?.find((x) => x.key === typeKey || `type_${x.id}` === typeKey)
    : undefined;
  const titleKey = def?.fields.find((f) => f.id === def.titleField)?.key;
  const title = text(rec.fields.title) ?? (titleKey ? text(rec.fields[titleKey]) : null);
  return { kind: "record", id: id.value, title, type: def?.id ?? null, map };
}
let filterAsks = 0;
let lightAsks = 0;
/** Lights things on the screen by their keys (F9): Boni's highlight, and the conversation's «Ver» again. */
export function lightKeys(keys: readonly string[], scroll = false, wrote: readonly string[] = []) {
  if (keys.length || wrote.length)
    set({
      screenLight: {
        keys: [...keys],
        ...(wrote.length ? { wrote: [...wrote] } : {}),
        scroll,
        n: ++lightAsks,
      },
    });
}
/** × of Boni's filter: the view as it was. */
export const clearBoniFilter = () => set({ boniFilter: null });

/** The replies that act on the screen (F9): done once, when the turn comes. */
const SCREEN_REPLIES = new Set(["open", "filter", "highlight", "scroll"]);
/**
 * Boni over the screen (F9): what a turn that just came asks to open, filter, light or scroll to, done once; never
 * when a conversation is read again, nor when its run goes on (an answer, a confirmation repeat its replies). On the
 * phone, in the tab that shows it. From the Conversación screen the conversation goes on in the window, over it. What
 * the turn wrote (`wrote`) lights with it, where it is already on the screen: nothing opens for it.
 */
function screenActs(replies: readonly Reply[], wrote: readonly string[] = []) {
  const s = get();
  const open = replies.find((x) => x.component === "open");
  const filter = replies.find((x) => x.component === "filter");
  const lights = replies.filter((x) => x.component === "highlight" || x.component === "scroll");
  const target = open ? openTarget(open, s.dataTypes) : null;
  const filtered = filter ? filterOf(filter, s.dataTypes) : null;
  // What it lights instead of the whole area: the things it names, or the run's step (the map lights it).
  const own = lights.some((r) => litKeys(r).length > 0) || target?.kind === "run";
  if (target) openOnScreen(target, !own);
  // Filtered: its collection opened, with the rules over its view while it is there (§4.7, part five).
  if (filtered) {
    if (target?.kind !== "collection" || target.type.id !== filtered.type.id || target.map)
      openOnScreen({ kind: "collection", type: filtered.type, map: false }, !own);
    set({
      boniFilter: {
        type: filtered.type.id,
        rules: filtered.rules,
        caption: filtered.caption,
        n: ++filterAsks,
      },
    });
  }
  // Together: one light at a time is on the screen, and each reply names its own things.
  lightKeys(
    lights.flatMap(litKeys),
    lights.some((r) => r.component === "scroll" && litKeys(r).length > 0),
    wrote,
  );
}

/**
 * What an «open» reply opens, once (F9): a place, a collection, a record, an automation or a run, on the map if
 * asked; the whole area lit only when nothing in it is (`area`).
 */
export function openOnScreen(target: OpenTarget, area = true) {
  const s = get();
  const fromChat = s.view.kind === "chat";
  // A window over the screen he is on, which stays.
  if (target.kind === "place" && target.place === "views") return askYourViews("");
  if (target.kind === "place") {
    if (target.place === "inbox") showInbox();
    else if (target.place === "flows") showAutomations();
    else if (target.place === "log") showLog();
    else showAllPages();
  } else if (target.kind === "run") showRun(target.run);
  else if (target.kind === "automation")
    target.map ? showMap(`auto:${target.automation}`) : showAutomation(target.automation);
  else if (target.kind === "collection")
    target.map ? showMap(`col:${target.type.id}`) : openCollection(target.type.id);
  else if (target.map && target.type) showMapOf(target.type, target.id);
  else void openRowById(target.id);
  const tab: Tab =
    target.kind === "place" && target.place === "inbox"
      ? "inbox"
      : target.kind === "place" && target.place === "log"
        ? "boni"
        : "pages";
  set({
    ...(area ? { lit: Date.now() } : {}),
    ...(fromChat ? { boniWindow: "float" as const } : {}),
    ...(phoneLayout() ? { tab } : {}),
  });
}

/** A table's chosen rows, for the screen (F9); none when it closes. */
export const setChosenRows = (table: string, ids: readonly string[]) =>
  set((s) => {
    const rest = Object.fromEntries(Object.entries(s.chosenRows).filter(([k]) => k !== table));
    return { chosenRows: ids.length ? { ...rest, [table]: [...ids] } : rest };
  });

/** What a table leaves out without its view keeping it, for the screen (F9); nothing when it closes. */
export const setTableNow = (
  table: string,
  now: { type: string; search: string; rules: FilterItem[] } | null,
) =>
  set((s) => {
    if (!now && !s.tableNow[table]) return s;
    const rest = Object.fromEntries(Object.entries(s.tableNow).filter(([k]) => k !== table));
    return { tableNow: now ? { ...rest, [table]: now } : rest };
  });
/** The run on the screen, for the same; null when it closes. */
export const setRunOpen = (run: string | null) => set({ runOpen: run });
/** «Quitar» of what the conversation goes with: from then on his messages there go without it. */
export const forgetChatAbout = () => set({ chatAbout: null });

/**
 * The conversation over the screen (F9, C4): `Ctrl+E` and the circle open it over what is open, or close it; on the
 * Conversación screen it is already there. Docked to the right it takes the Bandeja's place; another panel there
 * (the Bandeja back, a record) floats it beside until it closes.
 */
export function openBoniWindow(mode: "float" | "right" = "float") {
  const { view, conversationId } = get();
  if (view.kind === "chat") return;
  if (toMain(conversationId ? `conversation:${conversationId}` : "talk")) return;
  set({ boniWindow: mode, ...(mode === "right" ? { inboxOpen: false } : {}) });
}
export const closeBoniWindow = () => set({ boniWindow: "closed" });
/** The floating window dragged by its bar (I-35): it stays there, on every screen and after a restart. */
export const placeBoniWindow = (place: Place) => set({ boniPlace: place });
export const toggleBoniWindow = () =>
  get().boniWindow === "closed" ? openBoniWindow() : closeBoniWindow();
/** «Ampliar»: the conversation on its own screen, the window closed. */
export function widenBoniWindow() {
  set({ boniWindow: "closed" });
  showChat();
}
/**
 * A page's button that runs an action (docs/sistema.md §4.6, D-60): the page is saved first (the server reads the
 * button and what it passes from the saved page), then its turn runs in a new conversation. An action done at once says so where the owner is, with «Deshacer»; a turn that waits on him (a
 * confirmation, a question), answers or fails opens Boni's window on it.
 */
/** `as`: the button and the controls he pressed it with (`pressedAs`): the server runs it with no others. */
export async function pressButton(page: string, block: string, name: string, as?: string) {
  if (get().chatBusy || get().pressing) return;
  set({ pressing: `${page}:${block}` });
  try {
    await pressed(page, block, name, as);
  } finally {
    set({ pressing: null });
  }
}
async function pressed(page: string, block: string, name: string, as?: string) {
  const t = get().t;
  const from = whereNow();
  const mine = era;
  await pageSaved(page);
  if (mine !== era) return;
  const request = `«${name}»`;
  const entry = newId();
  let conversation: string | undefined;
  try {
    const made = await agent.newConversation();
    conversation = made.id;
    // His account left meanwhile: nothing of it goes to the next one's window, nor runs as the next one's.
    if (mine !== era) return;
    set((s) => ({ conversations: [{ ...made, title: request }, ...(s.conversations ?? [])] }));
  } catch {
    if (mine !== era) return;
    conversation = undefined;
  }
  set({
    conversationId: conversation ?? null,
    chat: [{ id: entry, request, result: null, error: null }],
  });
  let changed = false;
  await agentCall(entry, (live) =>
    agent.press(page, block, as, conversation, live).catch((e) => {
      changed = e instanceof ApiError && e.code === "page-changed";
      throw e;
    }),
  );
  if (mine !== era) return;
  if (changed) return pressedOther(page);
  const done = entryOf(entry);
  const r = done?.result;
  if (r && !done?.error && r.status === "done" && !r.pending && !r.replies.length) {
    if (r.changed)
      toast(t("button.done", { label: name }), {
        label: t("toast.undo"),
        run: () => void undoRun(r.run),
      });
    return;
  }
  // Another conversation opened meanwhile: the answer was said there (`sayAnswered`), and that one stays.
  if (conversation && get().conversationId !== conversation) return;
  if (phoneLayout()) answeredOnPhone(from, name);
  else showAnswered();
}
/**
 * The open conversation's answer, in Boni's window. From a window of its own (task 170) the main one opens it; one that
 * failed is nowhere but here, and here it stays, with its «Reintentar».
 */
function showAnswered() {
  if (ownWindow && get().chat.at(-1)?.error) set({ view: { kind: "chat" } });
  else openBoniWindow("float");
}
/** The open conversation on the phone, which has no window: in «Boni», and Back returns to where he was (task 297). */
const inBoni = () => set({ tab: "boni", view: { kind: "chat" } });
/**
 * The same for a turn that took its time (task 301): in front of him if he is still where he pressed (`from`) and is not
 * writing; anywhere else, said, with the way to it. Nothing when he has it in front already.
 */
function answeredOnPhone(from: string, name: string) {
  const { tab, view, chat, conversationId, t } = get();
  if (tab === "boni" && (view.kind === "chat" || view.kind === "home")) return;
  if (whereNow() === from && !isWriting()) return inBoni();
  toast(t(chat.at(-1)?.error ? "chats.notAnswered" : "chats.answered", { name }), {
    label: t("chats.openIt"),
    run: () =>
      conversationId && conversationId !== get().conversationId
        ? void openConversation(conversationId)
        : inBoni(),
  });
}
/** Where he is, to know whether he is still there when something he started ends. */
export const whereNow = (): string => JSON.stringify([get().tab, get().view, get().panel]);
export const isWriting = () =>
  document.activeElement?.matches(
    "textarea, [contenteditable='true'], input:not([type='checkbox'], [type='radio'])",
  ) === true;
/**
 * The server's page is not what he was looking at as he pressed: nothing ran. Said why, and the page read again: a change
 * of his that is not saved, or one made elsewhere (another device, an automation).
 */
export async function pressedOther(page: string) {
  const stored = await pageStored(page);
  toast(get().t(stored ? "button.start.page-changed" : "button.start.not-saved"));
  await pageChanged(page);
}
/** «Parar» (docs/conversacion.md 3.5): the turn stops before its next step, or where it waits. */
export function stopTurn() {
  const l = get().live;
  if (l) void agent.stop(l.id).catch(() => undefined);
}
/**
 * An answer to Boni's question (docs/conversacion.md §3.4), with what the card showed (rule 3a): the server checks
 * the question again first, and a question that changed comes back as it is now («Modificada»), nothing answered.
 */
export async function answerAsk(entryId: string, a: AskAnswer) {
  const e = get().chat.find((x) => x.id === entryId);
  const p = e?.result?.pending;
  if (!e?.result || p?.kind !== "ask") return null;
  const run = e.result.run;
  return agentCall(
    entryId,
    (live) => agent.answer(run, p.id, a, live, p.seen),
    undefined,
    "text" in a ? { request: a.text, pointed: [] } : undefined,
  );
}
/**
 * «Nueva…» among a property's options (§3.4, rule 2): the option added to the property by the owner (his change of the
 * collection, as its column's menu makes one), then it is his answer; the server checks it is one of them now.
 */
export async function answerWithNewOption(entryId: string, title: string) {
  const e = get().chat.find((x) => x.id === entryId);
  const p = e?.result?.pending;
  if (get().chatBusy || p?.kind !== "ask" || !p.field) return;
  const name = await addFieldOption(p.field.type, p.field.field, title);
  return name ? answerAsk(entryId, { option: name }) : null;
}
/**
 * An option added to a property from a question (§3.4, «Nueva…»), as its column's menu adds one: the one of that
 * name when it has it already (whatever its case). Its name, or null when it could not be added.
 */
export async function addFieldOption(
  type: string,
  field: string,
  title: string,
): Promise<string | null> {
  const name = title.replace(/\s+/g, " ").trim().slice(0, 200);
  // A mother's column is changed at the mother.
  const home = columnHome(get().dataTypes ?? [], type, field);
  const def = home?.fields.find((f) => f.id === field);
  if (!name || !home || !def) return null;
  const options = def.options ?? [];
  const had = options.find((o) => o.name.toLocaleLowerCase() === name.toLocaleLowerCase());
  if (had) return had.name;
  return (await changeColumn(home.id, field, { options: [...options, { name }], was: options }))
    ? name
    : null;
}
/**
 * A value typed in a list's cell that the list does not have: added to it, and its id to put in the cell; null when
 * it could not be (said in a toast). The list is read first: another tab may have given it values this one lacks.
 */
export async function addFieldValue(
  type: string,
  field: string,
  title: string,
): Promise<string | null> {
  await loadDataTypes();
  const name = await addFieldOption(type, field, title);
  if (!name) return null;
  const def = get()
    .dataTypes?.find((x) => x.id === type)
    ?.fields.find((f) => f.id === field);
  // Another window may have added it meanwhile, written another way: that one it is.
  const is = (o: { name: string }) => o.name.toLocaleLowerCase() === name.toLocaleLowerCase();
  return (def?.options?.find((o) => o.name === name) ?? def?.options?.find(is))?.id ?? null;
}
/** A row made from a question (§3.4, «Nueva…» among rows), with what the owner wrote as its title: its id, or null. */
export async function addOptionRow(type: string, title: string): Promise<string | null> {
  const name = title.replace(/\s+/g, " ").trim();
  const def = get().dataTypes?.find((x) => x.id === type);
  if (!name || !def) return null;
  const id = (await addRow(type, { [def.titleField]: name }))?.id;
  // The server is to know the row before it is told that it is the answer.
  if (id) await madeHere.settled(id);
  return id ?? null;
}
/** A file of the page's (dropped, or chosen in the page's own dialog) as its host sends one; null where it cannot. */
export function outgoing(file: File): Outgoing | null {
  const up = hostRef.uploadFile;
  return up
    ? {
        name: file.name,
        size: file.size,
        send: (progress, place, name) => up(file, progress, place, name),
      }
    : null;
}
/** The phone's own picker for a card's file (task 114's): the first file chosen, or null when none was. */
export async function chooseOne(): Promise<Outgoing | null> {
  const choose = hostRef.chooseFiles;
  return choose ? ((await choose())[0] ?? null) : null;
}
/**
 * A file as the answer (§3.4): it goes up as a file dropped on the conversation, or attached on the phone, goes (the
 * same upload), and its row of his files is the answer; or the word of one that could not go up. The same file given
 * again to the same `question` is the same row: it did not arrive, or its answer did not.
 */
export async function uploadToAnswer(
  question: string,
  file: Outgoing,
  progress: (sent: number) => void,
): Promise<{ row: string } | { failed: "too-big" | "failed" }> {
  const first = dropped(`a${++uploadKeys}`, file);
  if (first.state === "failed" || first.state === "too-big") return { failed: first.state };
  const end = uploadEnd(
    await sendUp(file, progress, "", question).catch(() => ({ error: "offline" as const })),
  );
  if ("state" in end) return { failed: end.state };
  const { ref } = end.chip;
  return ref.kind === "row" ? { row: ref.id } : { failed: "failed" };
}
/**
 * «Otra…» (docs/conversacion.md §3.4, rule 2): the question ends, kept as text, and what the owner wrote is his next
 * turn, where the planner reads it by the question.
 */
export async function answerInWords(entryId: string, words: string) {
  const text = words.trim();
  const e = get().chat.find((x) => x.id === entryId);
  const p = e?.result?.pending;
  if (!text || get().chatBusy || !e?.result || p?.kind !== "ask") return;
  const run = e.result.run;
  const [mine, who, conversation] = [era, account, get().conversationId];
  const said = { request: text, pointed: [] };
  const failed = await agentCall(
    entryId,
    (live) => agent.answer(run, p.id, { words: text }, live, p.seen),
    conversation,
    said,
  );
  // The question ended, and his account left before the words went on their own.
  if (mine !== era) return failed ? undefined : giveBack(who, { conversation, ...said });
  // Answered already, on another device: the words are not sent on their own, they are in the bar for him to say.
  if (get().chat.find((x) => x.id === entryId)?.result?.error === "nothing-pending")
    return putDraft((d) => ({ ...d, text: d.text ? `${d.text}\n${text}` : text }));
  if (failed || get().chat.find((x) => x.id === entryId)?.result?.status === "waiting") return;
  await turnOf(text, []);
}
/**
 * What is half written in a card, or in a message being corrected (by the id of either), with its entry: the parts of
 * the screen that hold it have nowhere to leave it when his account leaves (`leaveAccount`).
 */
const inCards = new Map<string, { entry: string; words: string }>();
export function writingInCard(entry: string, card: string, words: string) {
  if (words.trim()) inCards.set(card, { entry, words: words.trim() });
  else inCards.delete(card);
}
/** Those words, as messages of their conversations; but what is on its way, which its own answer decides (`agentCall`). */
function wordsInCards(s: State): Said[] {
  const going = entryOf(s.live?.entry ?? "");
  return [...inCards.values()].flatMap(({ entry, words }) => {
    const has = (l: readonly ChatEntry[]) => l.find((e) => e.id === entry);
    const away = Object.entries(s.chatsAway).find(([, l]) => has(l));
    const e = has(s.chat) ?? (away && has(away[1]));
    if (!e || e === going || (!!going?.corrects && going.corrects === e.result?.run)) return [];
    return [{ conversation: away ? away[0] : s.conversationId, request: words, pointed: [] }];
  });
}
/** The cards answered from this window, by their id. */
const answeredHere = new Set<string>();
/** Those that went with their conversation, deleted on another device: their words follow the rest to the new bar. */
const goneCards = new Set<string>();
/**
 * A question's card is gone with words he had half written in it: when it was answered on another device, they go to the
 * bar (task 324). Answered here with something else, he left them.
 */
export function leftInCard(entryId: string, card: string, words: string) {
  const text = words.trim();
  const e = get().chat.find((x) => x.id === entryId);
  const gone = goneCards.delete(card);
  if (!text || answeredHere.has(card) || (!gone && (!e || e.result?.pending?.id === card))) return;
  putDraft((d) => ({ ...d, text: d.text ? `${d.text}\n${text}` : text }));
}
/**
 * «Nueva…» (§3.4, rule 2): a row of the collection the options are rows of, made by the owner with what he wrote (his
 * write, with its Undo in the log), is his answer.
 */
export async function answerWithNew(entryId: string, type: string, title: string) {
  const e = get().chat.find((x) => x.id === entryId);
  const p = e?.result?.pending;
  if (get().chatBusy || !e?.result || p?.kind !== "ask") return;
  const row = await addOptionRow(type, title);
  if (!row) return;
  const run = e.result.run;
  await agentCall(entryId, (live) => agent.answer(run, p.id, { record: row }, live, p.seen));
}
export async function confirmPending(entryId: string, query?: string) {
  const e = get().chat.find((x) => x.id === entryId);
  const p = e?.result?.pending;
  if (!e?.result || p?.kind !== "confirm") return;
  const run = e.result.run;
  await agentCall(entryId, (live) => agent.confirm(run, p.id, live, query));
}

// ------------------------------------------------------------ conversations (docs/conversacion.md 3.1)

export async function loadConversations() {
  try {
    set({ conversations: await agent.conversations() });
    sayLoaded("conversations", null);
  } catch (e) {
    sayAsked("conversations", e);
    if (get().conversations === null) set({ conversations: [] });
  }
}
export async function loadModelChoices(kind: ModelKind) {
  try {
    const c = await agent.modelChoices(kind);
    set({ modelChoices: { ...get().modelChoices, [kind]: c ?? undefined } });
  } catch {
    // An older server, or none: what was there stays; without any, «Modelo» offers «El de la cuenta» alone.
  }
}
/**
 * Reads again the choices of every kind already read (the chat's chip, an open step's «Modelo», a row «De la
 * cuenta»), so a model added, removed or tagged in «Modelos» is offered without remounting what shows them.
 * «Modelos» calls it when its list changes and when it closes; a kind never read stays unread.
 */
export async function reloadModelChoices() {
  await Promise.all(
    (Object.keys(get().modelChoices) as ModelKind[]).map((kind) => loadModelChoices(kind)),
  );
}
/**
 * A conversation of the list, its turns as the server keeps them. `over`: in Boni's window, over what is open. On the
 * phone it is always in «Boni», whichever tab it was opened from.
 */
export async function openConversation(id: string, over = false) {
  if (toMain(`conversation:${id}`) || !canLeaveChat()) return;
  // Left while Boni answered in it: as it goes on, or as it failed; done, the server has it.
  const away = get().chatsAway[id];
  set((s) => ({
    ...leftChat(s, id),
    conversationId: id,
    chat: away ?? (id === s.conversationId && s.chatBusy ? s.chat : []),
    pointing: false,
    ...(phoneLayout() ? { tab: "boni" as const } : {}),
    ...(over && s.view.kind !== "chat" && !phoneLayout()
      ? { boniWindow: s.boniWindow === "right" ? ("right" as const) : ("float" as const) }
      : { view: { kind: "chat" } as const }),
  }));
  const s = get();
  if (s.chatBusy && (s.live?.conversation ?? id) === id) return;
  await loadTurns(id);
}
/** The conversations where `q` was said, with the line of each; null from a server of before. */
export const findTalks = (q: string) => agent.findTalks(q);
/** Whether an entry of the conversation is that place's turn: one sent from here has only its run in common. */
export const isAt = (e: ChatEntry, at: TalkPlace) =>
  e.id === at.turn || (!!at.run && e.result?.run === at.run);
/** The conversation a search found, taken to the message that says it (ChatView moves to `talkAt`). */
export async function openTalkAt(at: TalkPlace, over = false) {
  if (toMain(`conversation:${at.conversation}:${at.turn}:${at.run}`) || !canLeaveChat()) return;
  set({ talkAt: at });
  await openConversation(at.conversation, over);
  // Gone meanwhile, or not read: it is at its end, as any that is opened.
  if (get().talkAt === at && !get().chat.some((e) => isAt(e, at))) set({ talkAt: null });
}
export const talkShown = () => set({ talkAt: null });
/** The first turn of a new conversation has no conversation to come back to until the server makes it (a moment). */
const canLeaveChat = () => !get().chatBusy || !!get().live?.conversation;
/**
 * The open conversation left for `next`: kept as it is while it has a turn going on, messages waiting or one that did
 * not arrive, which only this device has. Of one never made, what did not arrive goes back to the new one's bar.
 */
function leftChat(s: State, next: string | null): Pick<State, "chatsAway" | "chatDrafts"> {
  const { [next ?? ""]: _back, ...away } = s.chatsAway;
  const id = s.conversationId;
  const { chatDrafts } = s;
  if (id === null)
    return { chatsAway: away, chatDrafts: withQueued(chatDrafts, notArrived(null, s.chat)) };
  const going =
    id !== next &&
    (s.chat.some(notHere) ||
      (s.chatBusy && s.chat.some((e) => e.id === s.live?.entry || (!e.result && !e.error))) ||
      s.chatQueue.some((q) => q.conversation === id));
  return { chatsAway: going ? { ...away, [id]: s.chat } : away, chatDrafts };
}
/** Words written in a conversation, with what was pointed at in them. */
type Said = Back;
/** The messages of a conversation that did not arrive (`which`), as what waits to be sent is kept. */
const notArrived = (
  conversation: string | null,
  chat: readonly ChatEntry[],
  which: (e: ChatEntry) => boolean = notHere,
): Said[] =>
  chat.filter(which).map(({ request, pointed = [], sent }) => ({
    conversation,
    request,
    pointed,
    ...(sent ? { sent } : {}),
  }));
/**
 * A conversation's turns, as the server keeps them, into the one shown now (core/talk.ts). `quiet`: the one the device
 * remembered (I-35), which may be gone: then a new one starts, with nothing said.
 * What he sent while they were on their way is not among them: it stays, under them (task 222, problem 120).
 */
async function loadTurns(id: string, quiet = false) {
  const turnsOf = (s: State) => (s.conversationId === id ? s.chat : s.chatsAway[id]);
  const before = new Set(turnsOf(get())?.map((e) => e.id));
  const moved = talkMoved;
  try {
    const r = await agent.conversation(id);
    // A turn of his went or ended meanwhile: this says nothing of it, and the next look reads it whole.
    const old = moved !== talkMoved;
    putTurns(id, r.turns, old);
    if (r.version !== undefined && !old) turnsRead = { id, at: r.version };
  } catch (e) {
    if (!quiet || turnsOf(get())?.some((x) => !before.has(x.id))) {
      if (e instanceof ApiError && e.status === 404) goneElsewhere(id);
      else toast(errorText(get().t, e));
      return;
    }
    // Kept after a restart but not read back (deleted on another device, or the server out of reach): a new
    // conversation, never one whose turns are not shown; what was being written to it goes to the new one.
    const gone = e instanceof ApiError && e.status === 404;
    if (get().conversationId === id)
      set((s) => ({
        conversationId: null,
        chat: [],
        chatDrafts: draftToNew(s.chatDrafts, id, gone),
      }));
  }
}
/** What the server keeps of a conversation, joined with what is shown of it. `part`: not all of it, or not the latest. */
function putTurns(id: string, turns: readonly TurnView[], part: boolean) {
  set((s) => {
    const open = s.conversationId === id;
    const here = open ? s.chat : s.chatsAway[id];
    // Left meanwhile with nothing going on in it: the server has it all.
    if (!here) return {};
    const chat = talkOf(here, turns, { part, live: s.live?.entry ?? null });
    if (chat === here) return {};
    return open ? { chat } : { chatsAway: { ...s.chatsAway, [id]: chat } };
  });
}

// ------------------------------------------------------------ the conversation on several devices (task 324)

/** Every how long the conversation on the screen asks what was said elsewhere. */
const TALK_EVERY_MS = 4000;
/** The store's version the list was read at, and the open conversation's turns. */
let listRead = -1;
let turnsRead: { id: string; at: number } | null = null;
/** Goes up with everything this window does to a conversation: an answer asked for before it is not looked at. */
let talkMoved = 0;
/** The server is from before and says no version: asked again only as the window comes to the front. */
let talkUnknown = false;
let talkSeen = 0;
let talkTimer: ReturnType<typeof setInterval> | null = null;
let askingTalk = false;
const readTalkWhole = () => {
  turnsRead = null;
};

/**
 * The conversation is on the screen: while it is and the window is seen, what other devices and windows did in it, and
 * in the list, is asked every few seconds, and at once as the window comes back. The answer is how to stop.
 */
export function watchTalk(): () => void {
  if (!talkSeen++) {
    talkTimer = setInterval(() => void askTalk(), TALK_EVERY_MS);
    document.addEventListener("visibilitychange", talkBack);
    window.addEventListener("focus", talkBack);
    void askTalk();
  }
  return () => {
    if (--talkSeen || !talkTimer) return;
    clearInterval(talkTimer);
    talkTimer = null;
    document.removeEventListener("visibilitychange", talkBack);
    window.removeEventListener("focus", talkBack);
  };
}
const talkBack = () => {
  talkUnknown = false;
  void askTalk();
};

export async function askTalk(): Promise<void> {
  if (askingTalk || talkUnknown || away || document.visibilityState === "hidden") return;
  if (!configured(get().settings)) return;
  const [id, who, moved] = [get().conversationId, era, talkMoved];
  askingTalk = true;
  try {
    const n = await agent.talk(listRead, id, turnsRead?.id === id ? turnsRead.at : -1);
    if (who !== era) return;
    if (!n) {
      talkUnknown = true;
      return;
    }
    // Something was done here meanwhile: this answer may be from before it.
    if (moved !== talkMoved) return;
    listRead = n.version;
    if (n.conversations) set({ conversations: n.conversations });
    if (!id || get().conversationId !== id) return;
    if (n.gone) return goneElsewhere(id);
    if (n.turns) putTurns(id, n.turns, n.part);
    turnsRead = { id, at: n.version };
  } catch {
    // Without network, or the server busy: the next look says it.
  } finally {
    askingTalk = false;
  }
}

/**
 * A conversation open here was deleted on another device: a new one is opened, with what he was writing and what did
 * not arrive in its bar, and «Restaurar» brings it back with them. A turn going on here ends first.
 */
function goneElsewhere(id: string) {
  const s = get();
  if (s.conversationId !== id || (s.chatBusy && (s.live?.conversation ?? id) === id)) return;
  const t = s.t;
  unqueueOf(id);
  readTalkWhole();
  for (const e of s.chat) if (e.result?.pending) goneCards.add(e.result.pending.id);
  set((x) => {
    const chatDrafts = withQueued(x.chatDrafts, notArrived(id, x.chat));
    return {
      conversationId: null,
      chat: [],
      conversations: x.conversations?.filter((c) => c.id !== id) ?? null,
      // A new one already begun keeps its own words: these wait with the conversation.
      chatDrafts: draftIn(chatDrafts, null).text ? chatDrafts : draftToNew(chatDrafts, id, true),
    };
  });
  toast(t("chats.goneElsewhere"), {
    label: t("obs.trash.restore"),
    run: () =>
      void broughtBack(agent.restoreConversation(id))
        .then(async () => {
          talkMoved++;
          await loadConversations();
          const now = get();
          if (now.conversationId || now.chat.length) return;
          if (!draftIn(now.chatDrafts, id).text)
            set((x) => ({ chatDrafts: madeDraft(x.chatDrafts, id) }));
          await openConversation(id);
        })
        .catch((e) => toast(errorText(t, e))),
  });
}
/**
 * The open conversation read again while a turn of it waits for no answer of his (an hour, another automation: AU-112,
 * AU-119, AU-142): what the run says then comes there, as `chat.runWaits` promises. Nothing is asked with none waiting,
 * nor while a turn goes on: the next minute reads it. `over`: a run that ended or stopped again, whose question may still
 * be on a card here though it was answered elsewhere (its card's id starts with the run's). Only the turns that wait
 * change, so what he is writing in another one stays; what fails is not said.
 */
async function readWaiting(over?: string) {
  if (over) runsOver.add(over);
  const { conversationId: id, chat, chatBusy } = get();
  const stale = ({ result: r }: ChatEntry) =>
    r?.status === "waiting" &&
    (!r.pending || (r.pending.id.includes("/") && runsOver.has(r.pending.id.split("/")[0] ?? "")));
  // A run whose card is not here is nobody's to wait for.
  if (!chatBusy && !chat.some(stale)) runsOver.clear();
  if (!id || chatBusy || !chat.some(stale)) return;
  const read = await agent.conversation(id).catch(() => null);
  if (!read) return;
  const now = new Map(read.turns.map((x) => [x.run, resultOf(x)]));
  set((s) => {
    if (s.conversationId !== id || s.chatBusy) return {};
    const mended = s.chat.map((e) => {
      const result = stale(e) ? now.get(e.result?.run ?? "") : undefined;
      return result ? { ...e, result } : e;
    });
    runsOver.clear();
    return { chat: mended };
  });
}
/** The runs heard to end whose turns are still to be read again. */
const runsOver = new Set<string>();
/** A new conversation: the chat starts empty; the conversation is made with its first message. */
export function newConversation() {
  if (!canLeaveChat()) return;
  set((s) => ({
    ...leftChat(s, null),
    conversationId: null,
    chat: [],
    pointing: false,
    view: { kind: "chat" },
  }));
}
/** Something asked of Boni by a button of another screen, in a conversation of its own, which opens. */
export function askBoni(text: string) {
  openSettings(false);
  if (phoneLayout()) showTab("boni");
  // Kept where he is while a message of the open one is still leaving.
  if (!canLeaveChat()) return;
  newConversation();
  void sendTurn(text);
}
/** False when it could not be saved: what was typed is not in the list. */
export async function renameConversation(id: string, title: string): Promise<boolean> {
  const t = title.trim().slice(0, 120);
  if (!t) return true;
  try {
    const c = await agent.updateConversation(id, { title: t });
    talkMoved++;
    if (c)
      set((s) => ({ conversations: (s.conversations ?? []).map((x) => (x.id === id ? c : x)) }));
    return true;
  } catch (e) {
    toast(errorText(get().t, e));
    return false;
  }
}
/** Pinned on top of the list, or not: in the server's list, so on every device and after a restart. */
export async function pinConversation(id: string, pinned: boolean) {
  try {
    const c = await agent.updateConversation(id, { pinned });
    talkMoved++;
    if (c)
      set((s) => ({
        conversations: (s.conversations ?? [])
          .map((x) => (x.id === id ? c : x))
          .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.last - a.last),
      }));
  } catch (e) {
    toast(errorText(get().t, e));
  }
}
/**
 * To the trash, with its turns and Undo in the toast (task 211, problem 15). What was being written to it stays with
 * the device's drafts, and what waited to be sent joins it, so it is there again when the conversation comes back, by the toast or from «Papelera».
 */
export async function removeConversation(id: string) {
  const t = get().t;
  try {
    const asks = await agent.deleteConversation(id);
    talkMoved++;
    if (asks) void loadInbox();
    set((s) => ({ conversations: (s.conversations ?? []).filter((x) => x.id !== id) }));
    // What waited to be sent to it is not sent to the trash: it is its draft again.
    unqueueOf(id);
    const open = get().conversationId === id;
    if (open) newConversation();
    toast(t(asks ? "chats.deletedAsks" : "chats.deleted"), {
      label: t("toast.undo"),
      run: () =>
        void broughtBack(agent.restoreConversation(id))
          .then(async () => {
            await loadConversations();
            // Open again, if it was and nothing else was opened since.
            const s = get();
            if (open && s.view.kind === "chat" && !s.conversationId && !s.chat.length)
              await openConversation(id);
          })
          .catch((e) => toast(errorText(t, e))),
    });
  } catch (e) {
    toast(errorText(t, e));
  }
}
/** The model the open conversation plans with ("" for the account's); a new one is made to keep it. */
export async function chooseModel(model: string) {
  let id = get().conversationId;
  const mine = era;
  try {
    if (!id) {
      const made = await agent.newConversation();
      if (mine !== era) return;
      id = made.id;
      set((s) => ({
        conversationId: made.id,
        conversations: [made, ...(s.conversations ?? [])],
        chatDrafts: madeDraft(s.chatDrafts, made.id),
      }));
    }
    const c = await agent.updateConversation(id, { model });
    if (mine !== era) return;
    talkMoved++;
    if (c)
      set((s) => ({ conversations: (s.conversations ?? []).map((x) => (x.id === c.id ? c : x)) }));
  } catch (e) {
    if (mine === era) toast(errorText(get().t, e));
  }
}
export async function declinePending(entryId: string) {
  const e = get().chat.find((x) => x.id === entryId);
  const p = e?.result?.pending;
  if (!e?.result || p?.kind !== "confirm") return;
  const run = e.result.run;
  await agentCall(entryId, () => agent.decline(run, p.id));
}

const inboxRead = newest();
export async function loadInbox() {
  const worth = inboxRead();
  try {
    const [inbox, asked] = await Promise.all([
      agent.proposals(),
      // An older server has no questions: the inbox goes on with its proposals.
      agent.asks().catch((e) => {
        if (e instanceof OfflineError) throw e;
        return null;
      }),
    ]);
    if (!worth()) return;
    const requests = asked?.requests ?? get().requests;
    const cellNotices = asked?.learning ?? get().cellNotices;
    const habitNotices = asked?.habits ?? get().habitNotices;
    const instructionNotices = asked?.instructions ?? get().instructionNotices;
    // Something new since the last look (not the first one, when the window opens): the panel comes out.
    const ids = [
      ...inbox.map((p) => p.id),
      ...requests.map((r) => r.id),
      ...instructionNotices.map((n) => n.id),
    ];
    const fresh = inboxSeen !== null && ids.some((id) => !inboxSeen?.has(id));
    inboxSeen = new Set([...(inboxSeen ?? []), ...ids]);
    // A card whose decision failed stays, saying why, until the owner takes it out (the server no longer lists it).
    // One taken for decided that the server has waiting again (it could not be left from another device) is not.
    const errors = Object.fromEntries(
      Object.entries(get().decideErrors).filter(
        ([id, e]) => e.code !== "no-such-proposal" || !inbox.some((p) => p.id === id),
      ),
    );
    // One being decided right now stays too, where it was and with what he corrected: it may come back to wait.
    const under = get().deciding;
    const stay = <T extends { id: string }>(had: T[], now: T[]): T[] => {
      const gone = had.filter((p) => !now.some((x) => x.id === p.id));
      const out = [...gone.filter((p) => errors[p.id]), ...now];
      for (const p of gone)
        if (under[p.id] && !errors[p.id]) out.splice(Math.min(had.indexOf(p), out.length), 0, p);
      return out;
    };
    const cards = stay(get().inbox, inbox);
    keepCorrections(cards.map((p) => p.id));
    set({
      inbox: cards,
      decideErrors: errors,
      requests: stay(get().requests, requests),
      cellNotices,
      habitNotices,
      instructionNotices,
      ...(fresh && !ownWindow ? { inboxOpen: true } : {}),
    });
    sayLoaded("inbox", null);
  } catch (e) {
    // The inbox stays as it was (offline, agent off); one never read says why it shows nothing (problem 363).
    sayAsked("inbox", e);
  }
}
let inboxSeen: Set<string> | null = null;
/** Read once, where nothing has yet (a mail in a window of its own). */
export const firstInbox = () => {
  if (!inboxSeen) void loadInbox();
};
/**
 * «Preparar respuesta» on a mail (D-146): from what he says, a card that waits on the mail and in the Bandeja, which
 * does not come out for it: he has it in front. Why it could not be, in words, or null.
 */
export async function prepareReply(mail: string, say: string): Promise<string | null> {
  const t = get().t;
  try {
    const r = await agent.prepareReply(mail, say);
    if (r.error) return agentErrorText(t, r.error);
    for (const id of r.proposals) inboxSeen?.add(id);
    await loadInbox();
    return get().inbox.some((p) => r.proposals.includes(p.id)) ? null : t("mail.reply.inInbox");
  } catch (e) {
    if (e instanceof ApiError && SHARED_REFUSALS.has(e.code))
      return t("mail.error.personal-device-only");
    return errorText(t, e);
  }
}
/** A pause lifted or a suggestion answered (AU-209, AU-210): its card goes. */
export const dropLearning = (c: { automation: string } & CellName) =>
  set({
    cellNotices: get().cellNotices.filter(
      (x) =>
        !(
          x.automation === c.automation &&
          x.step === c.step &&
          x.collection === c.collection &&
          x.action === c.action
        ),
    ),
  });
/**
 * His answer to what Boni proposes of a situation (D-180): its card goes. Gone already (answered from another device, or
 * changed in Ajustes) it goes too, and that is said.
 */
export async function answerHabit(c: HabitCard, yes: boolean): Promise<boolean> {
  const { t } = get();
  try {
    await agent.answerHabit(c, yes);
  } catch (e) {
    const gone = e instanceof ApiError && e.status === 404;
    if (gone) await loadInbox();
    toast(gone ? t("inbox.habit.gone") : errorText(t, e));
    return false;
  }
  set({
    habitNotices: get().habitNotices.filter(
      (x) => x.situation !== c.situation || x.habit !== c.habit,
    ),
  });
  return true;
}
/** A suggestion of «Revisar instrucciones» taken or turned down (AU-211): its card goes. */
export const dropInstructions = (id: string) =>
  set({ instructionNotices: get().instructionNotices.filter((x) => x.id !== id) });
export const toggleInbox = (open = !get().inboxOpen) => {
  if (open && toMain("inbox")) return;
  // One panel at a time: asked for, it takes the place of a record's History.
  set({
    inboxOpen: open,
    inboxAsked: open,
    cardFocus: null,
    ...(open ? { rowHistory: false } : {}),
  });
  if (open) void loadInbox();
};
export const inboxFocused = () => set({ inboxAsked: false });
/** Accepting one proposal (never all at once: each is looked at, docs/nucleo.md 7.5). */
/**
 * Deciding proposals (decided 2026-10-23: accepting took 10-20 s, gave no sign of it, and blocked the next one):
 * each click marks its card at once (the button turns into a spinner) and joins a queue the server answers in
 * order, so the owner can go on with the next card; a decided card leaves the list as soon as its answer comes, a
 * failed one says why on the card, and the inbox is read again once the queue is empty.
 */
let deciding: Promise<void> = Promise.resolve();
let decided = 0;
function decide(
  id: string,
  kind: "accept" | "done" | "reject",
  run: () => Promise<void>,
): Promise<void> {
  if (get().deciding[id]) return Promise.resolve();
  set((s) => ({
    deciding: { ...s.deciding, [id]: kind },
    decideErrors: Object.fromEntries(Object.entries(s.decideErrors).filter(([k]) => k !== id)),
  }));
  decided++;
  const job = deciding.then(async () => {
    try {
      await run();
    } finally {
      set((s) => ({
        deciding: Object.fromEntries(Object.entries(s.deciding).filter(([k]) => k !== id)),
      }));
      if (--decided === 0) void loadInbox();
    }
  });
  deciding = job.catch(() => {});
  return job;
}
function dropProposal(id: string) {
  setCorrection(id, null);
  set((s) => ({
    inbox: s.inbox.filter((p) => p.id !== id),
    requests: s.requests.filter((r) => r.id !== id),
  }));
}
/** A decision that failed: stale (it changed since) and already decided are not the owner's mistakes. */
function decideFailed(id: string, code: string | { text: string }) {
  const t = get().t;
  const gone =
    code === "stale" ||
    code === "no-such-proposal" ||
    code === "nothing-pending" ||
    code === "run-expired" ||
    code === "run-cancelled";
  const text =
    typeof code !== "string"
      ? code.text
      : code === "stale"
        ? t("inbox.stale")
        : code === "no-such-proposal"
          ? t("inbox.alreadyDecided")
          : code === "run-expired"
            ? t("inbox.requestExpired")
            : code === "run-cancelled"
              ? t("inbox.requestCancelled")
              : code === "nothing-pending"
                ? t("inbox.requestGone")
                : SHARED_REFUSALS.has(code)
                  ? t("mail.error.personal-device-only")
                  : agentErrorText(t, code);
  set((s) => ({
    decideErrors: {
      ...s.decideErrors,
      [id]: { text, gone, ...(typeof code === "string" ? { code } : {}) },
    },
  }));
}
/** A shared device reads the inbox and decides nothing of a run (decision 15): the server's words for it. */
const SHARED_REFUSALS = new Set(["accept-on-a-personal-device", "personal-device-only"]);
/** What the server answers with a 400 and its code when accepting cannot be: said as `decideFailed` says it. */
const DECIDE_CODES = new Set(["stale", "no-such-proposal", "end-before-start", ...SHARED_REFUSALS]);
/** Takes a card that can no longer be decided out of the list. */
export function dismissProposal(id: string) {
  dropProposal(id);
  set((s) => ({
    decideErrors: Object.fromEntries(Object.entries(s.decideErrors).filter(([k]) => k !== id)),
  }));
}

/**
 * `done` ("Marcar como hecha", decided 2026-10-23): the task is made already marked done, and the reading counts as right.
 */
export function acceptProposal(
  id: string,
  edits?: {
    title?: string;
    collection?: string;
    values?: Record<string, DataValue>;
    link?: string;
    into?: string;
    part?: MemoryPart;
  },
  /** `same`: the title of the entry the proposal went into or got linked to («Es el mismo», task 58). */
  opts: { done?: boolean; same?: string } = {},
) {
  return decide(id, opts.done ? "done" : "accept", async () => {
    const t = get().t;
    try {
      // The word the card showed goes with it: the server checks the card again before acting (task 73).
      const seen = get().inbox.find((p) => p.id === id)?.card?.now.state ?? null;
      const card = get().inbox.find((p) => p.id === id);
      const asked = card?.runAsked ?? card?.runRow ?? null;
      const r = await agent.accept(id, opts.done ? { ...edits, done: true } : edits, seen);
      if (!r.error && !r.pending) rowsChanged();
      if (r.pending?.kind === "confirm") {
        // Accepted, but it still needs a confirmation (deleting...): it goes on in the conversation.
        const entry: ChatEntry = {
          id: newId(),
          request: t("inbox.acceptedRequest"),
          result: r,
          error: null,
        };
        dropProposal(id);
        set((s) => ({
          chat: [...s.chat, entry],
          confirmFlip: !s.confirmFlip,
          view: { kind: "chat" },
        }));
      } else if (r.error) decideFailed(id, r.error);
      else if (card?.reply) {
        // It is in his mailbox: nothing here takes it back, so there is no «Deshacer» (IN-26), only the way to it.
        const { mail } = card.reply;
        dropProposal(id);
        const host = await mailboxHost();
        toast(
          t("mail.reply.left"),
          host && webmailOf(host) === "gmail"
            ? { label: t("mail.inWebmail", { name: "Gmail" }), run: () => void openWebmail(mail) }
            : undefined,
        );
      } else if (asked) {
        // What a run asked (AU-193) has no «Deshacer» of its own: it is undone with its run, which the toast opens.
        dropProposal(id);
        toast(
          opts.same
            ? t("inbox.acceptedSame", { title: opts.same })
            : t("inbox.run.accepted", { name: asked.name }),
          {
            label: t("inbox.run.open"),
            run: () => showAutomation(asked.automation, { run: asked.run }),
          },
        );
      } else {
        const his = memoryWords(id);
        dropProposal(id);
        // A while to take it back (decided 2026-11-02): the toast's «Deshacer» undoes what it made and the card returns.
        decidedToast(
          opts.same
            ? t("inbox.acceptedSame", { title: opts.same })
            : t(
                card?.tool === "memory.save"
                  ? "inbox.memory.kept"
                  : opts.done
                    ? "inbox.acceptedDone"
                    : edits
                      ? "inbox.acceptedCorrected"
                      : "inbox.accepted",
              ),
          () => restoreProposal(id, r.run, his),
        );
      }
    } catch (e) {
      // The card changed since the owner saw it (task 73): it says so, and the inbox read again once the queue is
      // empty shows its word; pressed again, it is accepted.
      if (e instanceof ApiError && e.status === 409 && e.code === "changed")
        decideFailed(id, { text: t("inbox.changed") });
      else if (e instanceof ApiError && DECIDE_CODES.has(e.code)) decideFailed(id, e.code);
      else decideFailed(id, { text: errorText(t, e) });
    }
  });
}
/**
 * «Abrir borrador» of an automation a model proposed (AU-140): the server makes the draft from what it stored, every
 * «Sí» lowered, and the canvas opens it; nothing is published, nothing is turned on. A shared device is refused.
 */
export function openProposedAutomation(id: string) {
  return decide(id, "accept", async () => {
    try {
      const made = await agent.acceptAutomation(id);
      dropProposal(id);
      showAutomation(made);
      toast(get().t("inbox.automation.opened"));
    } catch (e) {
      if (e instanceof ApiError && e.code === "stale")
        decideFailed(id, { text: get().t("inbox.automation.staleTag") });
      else if (e instanceof ApiError && DECIDE_CODES.has(e.code)) decideFailed(id, e.code);
      else decideFailed(id, { text: errorText(get().t, e) });
    }
  });
}

/**
 * «Guardar como automatización» (AU-143): what a turn did, as a draft the canvas opens, named after his message;
 * every «Sí» lowered. The error's words, or null once it opened.
 */
export async function saveTurnAsAutomation(run: string, name: string): Promise<string | null> {
  try {
    showAutomation(await agent.saveAsAutomation(run, name));
    return null;
  } catch (e) {
    const t = get().t;
    if (e instanceof ApiError && SHARED_REFUSALS.has(e.code))
      return t("mail.error.personal-device-only");
    if (e instanceof ApiError && e.status === 400) return t("chat.saveAsAutomation.cannot");
    return errorText(t, e);
  }
}

/**
 * Answering a question of background work (decided 2026-10-24): the work goes on with the answer, as background work
 * (what it makes arrives as proposals, read again once the queue is empty).
 */
export function answerRequest(id: string, a: RequestAnswer) {
  const run = get().requests.find((x) => x.id === id)?.run;
  return decide(id, "accept", async () => {
    try {
      const r = await agent.answerRequest(id, a);
      if (r.error) decideFailed(id, r.error);
      else {
        dropProposal(id);
        if (run) heard(run);
        // Its work goes on after the answer came: what it proposes shows as it is made, not at the next minute.
        for (const ms of AFTER_ANSWER_MS) setTimeout(() => void loadInbox(), ms);
      }
    } catch (e) {
      decideFailed(id, { text: errorText(get().t, e) });
    }
  });
}
/** Told each run whose question he answers in the Bandeja: what follows one to its end (automations/pagePress.ts). */
let heard: (run: string) => void = () => {};
export const whenAnswered = (f: typeof heard) => {
  heard = f;
};
/** When the inbox is read again after an answer: a model may be asked before anything is proposed. */
const AFTER_ANSWER_MS = [1500, 5000, 15_000] as const;
/** Putting a question away unanswered: its work ends having done nothing more. */
export function dismissRequest(id: string) {
  return decide(id, "reject", async () => {
    try {
      await agent.dismissRequest(id);
      dropProposal(id);
    } catch (e) {
      decideFailed(id, { text: errorText(get().t, e) });
    }
  });
}

/** A proposal's own page (from its card, its ghost row or the calendar); Esc and the crumb go back. */
export async function openProposal(id: string) {
  const v = get().view;
  set({ view: { kind: "proposal", id, back: v.kind === "proposal" ? v.back : v } });
  if (!get().inbox.some((p) => p.id === id)) {
    set({ inboxLoading: true });
    try {
      await loadInbox();
    } finally {
      set({ inboxLoading: false });
    }
  }
}
export function closeProposal() {
  const v = get().view;
  if (v.kind !== "proposal") return;
  if (v.back.kind === "row") void openRow(v.back.type, v.back.id);
  else if (v.back.kind === "page") void openPage(v.back.id);
  else set({ view: v.back });
}

/**
 * A mail seen without leaving where the owner is (tasks 68 and 74; decided 2026-11-05: it opens as a peek; then, as it
 * opened in the Bandeja and hid every card, as a peek window): in the desktop app,
 * in the peek, its window of its own, as the conversation opens a mail (task 30); elsewhere in the side panel, where
 * «Agrandar» takes it to its page and closing it gives the inbox back.
 */
export async function peekMail(at: { type: string; id: string }) {
  if (!get().dataTypes) await loadDataTypes();
  const peek = hostRef.desktop?.openPeek;
  if (peek && replyType(at.type)?.view === "mail") peek(`note:${at.id}`);
  else set({ panel: { kind: "row", type: at.type, id: at.id }, ...FRESH_PANEL });
}

/** A mail in its webmail (task 68): the address the server gives (Gmail's own, in its account), opened outside. */
export async function openWebmail(id: string) {
  try {
    const url = await agent.mailWebmail(id);
    if (!url || (await openUrl(url)) === "error") toast(get().t("mail.webmailFailed"));
  } catch {
    toast(get().t("mail.webmailFailed"));
  }
}
export function rejectProposal(id: string) {
  return decide(id, "reject", async () => {
    try {
      const asked = get().inbox.find((p) => p.id === id);
      const memory = asked?.tool === "memory.save";
      await agent.reject(id);
      const his = memoryWords(id);
      dropProposal(id);
      decidedToast(
        get().t(
          memory
            ? "inbox.memory.refused"
            : asked?.reply
              ? "mail.reply.discarded"
              : "inbox.rejected",
        ),
        () => restoreProposal(id, undefined, his),
      );
    } catch (e) {
      // Accepted meanwhile on another device: what it made stays, and it says so.
      if (e instanceof ApiError && DECIDE_CODES.has(e.code)) decideFailed(id, e.code);
      else decideFailed(id, { text: errorText(get().t, e) });
    }
  });
}

/** A decision's notice: its «Deshacer», or Ctrl+Z with the inbox in sight. */
export function decidedToast(text: string, undo: () => unknown): () => void {
  const forget = toastUndo(text, undo, INBOX);
  inboxNotice = toastSeq;
  return forget;
}

/** What he wrote in a «¿Lo recuerdo?», or in the answer to a mail, as it is decided: «Deshacer» brings it back with the question (task 157). */
const memoryWords = (id: string): Correction | null => {
  const p = get().inbox.find((x) => x.id === id);
  return p?.tool === "memory.save" || p?.reply ? correctionNow(id) : null;
};

/** A decision taken back: the proposal waits again (its acceptance undone), the inbox reloads and it is said. */
async function restoreProposal(id: string, run?: string, his: Correction | null = null) {
  dismissToast();
  try {
    await agent.restore(id, run);
    rowsChanged();
    await loadInbox();
    if (his && get().inbox.some((p) => p.id === id)) setCorrection(id, his);
    if (stepPlaces().includes(INBOX)) set({ cardFocus: { id, at: 0 } });
    // The notice of the decision before it, which this one covered, is back: it stays.
    if (!get().toast) toast(get().t("audit.undone"));
  } catch (e) {
    toast(errorText(get().t, e));
    // It did not get there: Ctrl+Z tries again. One the server refuses would only be refused again.
    if (!(e instanceof ApiError) || e.status >= 500)
      addStep(INBOX, { undo: () => restoreProposal(id, run, his) });
  }
}

/** Those on their way back to the Bandeja: a second press asks nothing more. */
const comingBack = new Set<string>();
/** «Restaurar» of a refused proposal in the Registro, long after its notice went: it waits in the Bandeja again (task 384). */
export async function restoreRejected(id: string) {
  if (comingBack.has(id)) return;
  comingBack.add(id);
  const t = get().t;
  try {
    await agent.restore(id).catch(async (e) => {
      // Brought back already on another device, it waits there: it is where it was asked to be.
      if (!(e instanceof ApiError && e.status === 404)) throw e;
      await loadInbox();
      if (!get().inbox.some((p) => p.id === id)) throw e;
    });
    set((s) => ({ refusals: s.refusals.filter((r) => r.id !== id) }));
    await loadInbox();
    toast(t("inbox.restored"), {
      label: t("inbox.see"),
      run: () => (phoneLayout() ? showTab("inbox") : toggleInbox(true)),
    });
  } catch (e) {
    // Decided again elsewhere, or gone: the Registro as it is now.
    const closed = e instanceof ApiError && (e.status === 404 || e.status === 409);
    toast(closed ? t("inbox.gone") : errorText(t, e));
    if (closed) void loadRuns();
  } finally {
    comingBack.delete(id);
  }
}

export async function loadRuns() {
  try {
    const [runs, d] = await Promise.all([
      agent.runs(),
      // A server without it: no «Acierto».
      agent.decisions().catch(() => parseDecisions(null)),
    ]);
    set({
      runs: runs.runs,
      refusals: runs.rejected,
      autoAccept: runs.autoAccept,
      ...decisionsRead(d),
    });
    sayLoaded("runs", null);
  } catch (e) {
    // The log stays as it was.
    sayAsked("runs", e);
  }
}
/** What a run did (its request and steps), for the Registro; null when it cannot be read. */
export async function loadRunDetail(id: string): Promise<RunDetail | null> {
  try {
    return await agent.runDetail(id);
  } catch {
    return null;
  }
}
/** "Undo what this request did": every change of that run, newest first, all or nothing. */
/** A change of his made by hand taken back from «Auditoría»; false when the record changed since (it is said). */
export async function undoHand(seqs: number[]): Promise<boolean> {
  const t = get().t;
  try {
    await agent.undoHand(seqs);
    toast(t("audit.undone"));
    rowsChanged();
    return true;
  } catch (e) {
    toast(e instanceof ApiError && e.status === 409 ? t("log.cannotUndo") : errorText(t, e));
    return false;
  }
}
export async function undoRun(id: string) {
  const t = get().t;
  try {
    const n = await agent.undo(id);
    toast(t("log.undone", { n }));
    rowsChanged();
    // Its turn in the conversation has nothing left to undo.
    set((s) => ({
      chat: s.chat.map((e) =>
        e.result?.run === id ? { ...e, result: { ...e.result, changed: false } } : e,
      ),
    }));
  } catch (e) {
    toast(e instanceof ApiError && e.status === 409 ? t("log.cannotUndo") : errorText(t, e));
  }
  // The run of an accepted proposal, undone, brings it back to the inbox (problem 85).
  await Promise.all([loadRuns(), loadInbox(), pagesAfterRun()]);
}

/** After a run or its Undo: the pages again, and the start if the open page is no longer there. */
async function pagesAfterRun() {
  const pages = await loadPages();
  const v = get().view;
  if (pages && v.kind === "page" && !pages.some((p) => p.id === v.id)) await openStart();
  else if (pages && v.kind === "page") await openPage(v.id);
}

/** The owner activates or rejects a proposed version, or goes back to the one before; false when it did not take. */
export async function decideExtension(
  id: string,
  action: "activate" | "reject" | "revert",
): Promise<boolean> {
  try {
    await agent.decideExtension(id, action);
    return true;
  } catch {
    toast(useStore.getState().t("ext.error"));
    return false;
  }
}

/** The owner turns an extension on or off; false when the server did not take it. */
export async function changeExtension(id: string, enabled: boolean): Promise<boolean> {
  try {
    await agent.setExtension(id, enabled);
    return true;
  } catch {
    toast(useStore.getState().t("ext.error"));
    return false;
  }
}

/** The mailbox's host, asked once per session (a mail's webmail link needs it, task 55); null without a mailbox. */
let mailboxView: Promise<MailView | null | undefined> | null = null;
export function mailboxHost(): Promise<string | null> {
  const asked = mailboxView ?? loadMail();
  mailboxView = asked;
  return asked.then((m) => {
    // What could not be read is no answer: it is asked again the next time.
    if (m === undefined && mailboxView === asked) mailboxView = null;
    return m?.host ?? null;
  });
}

/** The account's mailbox: null when none is connected, undefined when it cannot be read (offline, shared device). */
export async function loadMail(): Promise<MailView | null | undefined> {
  try {
    return await agent.mail();
  } catch {
    return undefined;
  }
}

/** Connects or changes the mailbox; the server tries it first. Returns the view, or the error's code. */
export async function saveMail(input: MailInput): Promise<MailView | { error: string }> {
  mailboxView = null;
  try {
    const m = await agent.saveMail(input);
    return m ?? { error: "failed" };
  } catch (e) {
    return { error: e instanceof ApiError ? e.code : "offline" };
  }
}

/** Says why something asked of the mailbox was not done. */
const mailFailed = (e: unknown) =>
  toast(mailError(useStore.getState().t, e instanceof ApiError ? e.code : "offline"));

/** The reviewer now; the mailbox's view with its suggestion (if any). */
export async function reviewMail(): Promise<MailView | null> {
  try {
    return await agent.reviewMail();
  } catch (e) {
    // «Revisar la guía» is off, or there are no models: said as such (D-51).
    if (e instanceof ApiError && e.status === 409) toast(useStore.getState().t("mail.review.off"));
    else mailFailed(e);
    return null;
  }
}

/** The owner's answer to the reviewer's suggestion (yes, no, or in his words): the guide and the mailbox after it. */
export async function answerSuggestion(id: string, accept: boolean, changed = false) {
  try {
    return await agent.answerSuggestion(id, accept, changed);
  } catch (e) {
    mailFailed(e);
    return null;
  }
}

export async function loadMailGuide(): Promise<MailGuide | null> {
  try {
    return await agent.mailGuide();
  } catch {
    return null;
  }
}

/** «Autenticación» of Ajustes › Correo (AU-250); null when the account has no mail or the server cannot be reached. */
export async function loadMailAuthserv(): Promise<MailAuthserv | null> {
  try {
    return await agent.mailAuthserv();
  } catch {
    return null;
  }
}

/** Sets the server he trusts (null: «Ninguno»); the new state, or the error's code. */
export async function saveMailAuthserv(
  id: string | null,
): Promise<MailAuthserv | { error: string }> {
  try {
    return (await agent.setMailAuthserv(id)) ?? { error: "failed" };
  } catch (e) {
    return { error: e instanceof ApiError ? e.code : "offline" };
  }
}

/** Saves part of the reading guide; the new guide, or the error's code. */
export async function saveMailGuide(
  input: Parameters<typeof agent.saveMailGuide>[0],
): Promise<MailGuide | { error: string }> {
  try {
    return (await agent.saveMailGuide(input)) ?? { error: "failed" };
  } catch (e) {
    return { error: e instanceof ApiError ? e.code : "offline" };
  }
}

export async function checkMail(): Promise<MailView | null> {
  try {
    return await agent.checkMail();
  } catch (e) {
    mailFailed(e);
    return null;
  }
}

/** Reads the last `days` days of mail again (its pending proposals are replaced); a toast says how many. */
export async function rereadMail(days: number): Promise<boolean> {
  const t = useStore.getState().t;
  try {
    const r = await agent.rereadMail(days);
    toast(t("mail.reread.done", { n: r.mails }));
    return true;
  } catch (e) {
    mailFailed(e);
    return false;
  }
}

export async function forgetMail(): Promise<boolean> {
  try {
    await agent.forgetMail();
    return true;
  } catch (e) {
    mailFailed(e);
    return false;
  }
}

/** The owner's choice for one collection (a personal device only); true when the server took it. */
export async function changeVisibility(id: string, level: AiLevel | null): Promise<boolean> {
  const t = useStore.getState().t;
  try {
    await agent.setVisibility(id, level);
    // What is open behind says its level too.
    void loadDataTypes();
    return true;
  } catch (e) {
    toast(e instanceof ApiError && e.status === 403 ? t("ai.personal") : t("ai.failed"));
    return false;
  }
}

/**
 * The level of all the collections with none of their own (D-134). `asks`, when it opens some: how many, and the server's
 * word for them, to be sent again once he has read it. Done, its notice takes it back, and says how many that would open
 * if they are not the ones it closed.
 */
export async function changeVisibilityForAll(
  want: LevelForAll,
  asks: (n: number, opens: string) => void,
  done: (level: AiLevel) => void,
  again = false,
): Promise<boolean> {
  const t = useStore.getState().t;
  try {
    const back = await agent.setVisibilityForAll(want.level, want.opens);
    void loadDataTypes();
    done(want.level);
    const said = t("ai.all.changed", { level: t(`ai.level.${want.level}`) });
    if (!back || again) toast(said);
    else {
      const undo = (to: LevelForAll) =>
        void changeVisibilityForAll(
          to,
          (n, opens) =>
            toast(t("ai.opens", { n }), {
              label: t("ai.open"),
              run: () => undo({ level: to.level, opens }),
            }),
          done,
          true,
        );
      toast(said, { label: t("toast.undo"), run: () => undo(back) });
    }
    return true;
  } catch (e) {
    const b =
      e instanceof ApiError && e.code === "opens" ? (e.body as Record<string, unknown>) : null;
    if (typeof b?.opens === "number" && typeof b.which === "string") {
      asks(b.opens, b.which);
      return true;
    }
    toast(e instanceof ApiError && e.status === 403 ? t("ai.personal") : t("ai.failed"));
    return false;
  }
}

/** The same for one of those who reach it: null is everything it does by itself. */
export async function changeAccess(
  id: string,
  actor: string,
  level: AccessLevel | null,
): Promise<boolean> {
  const t = useStore.getState().t;
  try {
    await agent.setAccess(id, actor, level);
    return true;
  } catch (e) {
    toast(e instanceof ApiError && e.status === 403 ? t("ai.personal") : t("ai.failed"));
    return false;
  }
}

/** The same in a part of the collection: who reaches it now, or null when it was not saved, which is said. */
export async function changeAccessPart(
  id: string,
  actor: string,
  part: AccessPartEdit,
): Promise<Reached[] | null> {
  const t = useStore.getState().t;
  try {
    return await agent.setAccessPart(id, actor, part);
  } catch (e) {
    toast(e instanceof ApiError && e.status === 403 ? t("ai.personal") : t("ai.failed"));
    return null;
  }
}

const decisionsRead = (d: DecisionsView) => ({
  accuracy: d.areas,
  learning: d.learning,
  learnedCells: d.cells,
  mayAnswerCells: d.mayDecide,
});
/** The areas Boni decides in, for Settings «Decisiones»; what it cannot read, it throws. */
export async function loadDecisions() {
  const d = await agent.decisions();
  set(decisionsRead(d));
}

/** The owner turns «Aprender» (docs/preferencias.md §5): it flips at once and goes back if the server says no. */
export async function setLearning(on: boolean): Promise<boolean> {
  const { t, learning } = useStore.getState();
  set({ learning: on });
  try {
    const d = await agent.setLearning(on);
    set(decisionsRead(d));
    return true;
  } catch (e) {
    set({ learning });
    toast(e instanceof ApiError && e.status === 403 ? t("ai.personal") : t("decisions.failed"));
    return false;
  }
}

// ------------------------------------------------------------------ pages (docs/extensiones.md 6)

type Block = Page["spec"]["blocks"][number];

/** A new block's id (closed spec: letters, digits, - and _). */
export const blockId = () => Math.random().toString(36).slice(2, 10);

/** The user's pages, kept on the device too. Null when the server has none to give (an older server). */
export async function loadPages(): Promise<PageInfo[] | null> {
  try {
    const pages = await orKept(
      "pages",
      (a) => a.pages(),
      (kept) => !get().pages && set({ pages: withMade(pagesOver(kept)) }),
    );
    // A page still being made on the server stays in the list (task 36), kept or not (task 109).
    set({ pages: withMade(pagesOver(pages)) });
    await keep(FILES.pages, { pages });
    return pages;
  } catch {
    listsMissed = true;
    return get().pages;
  }
}

/**
 * At start and after a reconnection: the pages again, and the start page if none is open. If the owner went somewhere
 * while they came (a new page he is naming, another page), that is where he stays: the list was asked before his
 * page existed, so it is not in it (task 36: the start page took the window from a page being named after a login,
 * and what he typed went nowhere).
 */
async function startPages() {
  tellLanguage();
  let read = false;
  // Said after the lists came, it may count a change they do not have: they are read again the next time (task 267).
  void learnVersion().then(() => {
    if (read) listsMissed = true;
  });
  void loadTree();
  void loadDataTypes();
  void loadShared();
  const before = get().view;
  const pages = await loadPages();
  read = true;
  // A row open since before the connection went, as it is now (task 267): nothing else asks for it.
  const { view: v, side, row } = get();
  if (v.kind === "row" && v.type && row?.id === v.id) void rowAgain(v.type, v.id);
  if (side?.row) void rowAgain(side.type, side.id);
  if (v !== before) {
    // Asked again now that his page may be in: the list asked before it lacks it.
    void loadPages();
    return;
  }
  // On the phone the Boni tab's own screen is the conversation (`view: home` there), and each place has its own:
  // reading everything again (the live connection opening as the app comes back, or as it floats as Android's bubble)
  // never puts the start page under it, with a page's Back and «…» over the conversation (task 115).
  if (v.kind === "home" && phoneLayout() && get().tab !== "home") return;
  // One deleted elsewhere with something typed in it stays under its notice (task 244): it is where that text is. Also
  // what waits for its pause to be sent, or is on its way: it is not among the unsent yet (task 307).
  const written = v.kind === "page" && get().page?.id === v.id && typedIn(v.id);
  if (v.kind === "home" || (v.kind === "page" && !written && !pages?.some((p) => p.id === v.id)))
    await openStart(v);
  else if (v.kind === "page") await openPage(v.id, v);
}

/** Something typed in page `id` waits for its pause, is on its way or has not arrived. */
const typedIn = (id: string) =>
  pending?.id === id || pageSaves.has(id) || unsent.some((w) => w.id === id);

/** The page this window shows as the device kept it, until the server's copy of it is read. */
let keptShown: string | null = null;
let firstRead: ((page: Page) => void) | null = null;
/**
 * `then` is told the server's copy of page `id`, shown as this device kept it, once it is read and before it is on the
 * screen: what it starts as it opens (AU-116) may have been set elsewhere since. The answer takes it back.
 */
export function oncePageRead(id: string, then: (page: Page) => void): () => void {
  if (keptShown !== id) return () => {};
  firstRead = then;
  return () => {
    if (firstRead === then) firstRead = null;
  };
}
function pageRead(page: Page) {
  if (keptShown !== page.id) return;
  keptShown = null;
  const told = firstRead;
  firstRead = null;
  told?.(page);
}

export async function openPage(id: string, from?: View) {
  // What was being written goes, and is not waited for: with a server that does not answer, the page opens all the
  // same. Of this same page, what is on its way is still kept here, and joined with the copy that comes (below).
  flushPage();
  void flushRowBody();
  // Asked for while `from` was open (the start, after a login): somewhere else he went meanwhile is where he stays.
  if (from && get().view !== from) return;
  const before = get().view;
  const same = get().page?.id === id;
  set({ view: { kind: "page", id }, page: same ? get().page : null });
  // Already on the screen: among the recent ones at once, not as a slow server answers, which would move the list then.
  const shown = get().page;
  if (shown) noteRecent({ kind: "page", id, title: shown.title });
  /** The version shown from what this device keeps while the server's came (DT-52). */
  let meanwhile: number | null = null;
  const known = pageBases.has(id);
  try {
    let got = await orKept(
      `page:${id}`,
      (a) => a.page(id),
      (kept) => {
        const v = get().view;
        if (!kept || get().page || v.kind !== "page" || v.id !== id) return;
        // As at the start with the last one open: what is typed on it is joined with the server's.
        const last = pageBases.get(id);
        const newer = last && (last.version ?? 0) > (kept.version ?? 0) ? last : kept;
        meanwhile = newer.version ?? 0;
        keptShown = id;
        const page = overPage(pageSends.arrived(newer), unsent);
        set({ page });
        sayLoaded(`page:${id}`, null);
        noteRecent({ kind: "page", id, title: page.title });
      },
    );
    const v = get().view;
    if (!got || v.kind !== "page" || v.id !== id) return;
    const kept = isKept(`page:${id}`);
    if (kept) {
      // The last one opened here may be newer than the copy.
      const last = pageBases.get(id) ?? (await lastPageKept(id));
      if (last && (last.version ?? 0) > (got.version ?? 0)) got = { ...got, ...last };
      if (get().view !== v) return;
      keptShown = id;
    } else pageRead(got);
    // Typed while it came (the page read again after a reconnection): kept now, on the copy it was made on.
    if (pending?.id === id) flushPage();
    const base = pageBases.get(id);
    // The newest copy here; a change of it kept here is joined with what changed there meanwhile (core/pageSend.ts).
    const now = pageSends.arrived(got);
    // Changed elsewhere since this window had it: Undo would write a version without that.
    if (base && !samePage(sideOf(base), sideOf(now))) forgetHistory(id);
    const page = overPage(now, unsent);
    if (!kept) void backAgain(id);
    set({ page });
    sayLoaded(`page:${id}`, null);
    noteRecent({ kind: "page", id, title: page.title });
    await keepLastPage(id);
  } catch (e) {
    const here = () => {
      const v = get().view;
      return !get().page && v.kind === "page" && v.id === id;
    };
    // A page made here that the server has not made yet (task 109) is what was kept of it.
    if (creating(unsent, id)) {
      if (here()) set({ page: madePage(id) });
      return;
    }
    if (isGone(e)) {
      // Nothing is typed on what was shown meanwhile: it opens as one that is gone, and what was open comes back.
      const open = get().view;
      if (meanwhile !== null && open.kind === "page" && open.id === id && !typedIn(id))
        set({ page: null });
      return pageIsGone(id, before, e);
    }
    // The server is there and does not give it: what this device kept is not what there is, unless he wrote in it.
    if (meanwhile !== null && get().view.kind === "page" && get().page?.id === id) {
      if (typedIn(id) || typingInText() || (pageBases.get(id)?.version ?? 0) > meanwhile)
        return toast(whyNot(e, "page"));
      keptShown = null;
      set({ page: null });
    }
    if (!here()) return;
    // One seen before opens as this device has it (task 220), and is read again once the server is there.
    const seen =
      unreached(e) && (known || meanwhile === null)
        ? (pageBases.get(id) ?? (await lastPageKept(id)))
        : null;
    if (!here()) return;
    if (seen) {
      keptShown = id;
      return set({ page: overPage(pageSends.arrived(seen), unsent) });
    }
    sayLoaded(`page:${id}`, e);
  }
}
/** Page `id` as the device keeps the last one opened; null when it is another. */
const lastPageKept = async (id: string) => {
  const last = await readJson<{ page: Page }>(store, FILES.lastPage).catch(() => null);
  return last?.page?.id === id ? last.page : null;
};

/** Page `id`, asked for from `before`, was deleted in another tab: said, and what was open comes back (task 220). */
async function pageIsGone(id: string, before: View, why: unknown) {
  const showing = () => {
    const v = get().view;
    return v.kind === "page" && v.id === id;
  };
  if (!showing()) return;
  // On the screen with nothing typed kept: it stays, under the notice that says it.
  if (get().page) return showAway("page", id, isPurged(why));
  const pages = await loadPages();
  // Still listed: the server says one thing and the other.
  if (pages?.some((p) => p.id === id)) return toast(orOffline("page.loadError"));
  if (!showing()) return;
  toast(get().t(isPurged(why) ? "trash.purged" : "page.gone"));
  if (before.kind === "page" && pages?.some((p) => p.id === before.id)) await openPage(before.id);
  else if (before.kind === "page" || before.kind === "home") await openStart();
  else set({ view: before });
}

/**
 * The open page on the device, as the server has it: the next start opens on it with what is kept unsent over it, and
 * its first save is made on it (task 209; what was on the screen, kept as the server's, hid what was not saved).
 */
async function keepLastPage(id: string) {
  const page = pageBases.get(id);
  if (page && get().page?.id === id) await keep(FILES.lastPage, { page });
}

/**
 * A page opened by a link that carries values (D-59): opened, then its controls named take them, saved with it (as
 * a change of the person's, undoable) when one changed.
 */
export async function openPageWith(id: string, values: Record<string, string | number | null>) {
  await openPage(id);
  const page = get().page;
  if (page?.id !== id || !Object.keys(values).length) return;
  const { blocks, changed } = withPassed(page.spec.blocks, values);
  if (changed) inDoc(id, () => setPageBlocks(blocks));
}

/**
 * The start screen: the last page opened here if it still exists, else the first; none, the welcome. `from`: the
 * view it was asked over (at start, after a login). A section opened while the last page was read stays: on the
 * desktop that read goes to the app's main process, and a click on «Automatizaciones» as the app connected was put
 * under the start page (CI, 2026-11-16).
 */
export async function openStart(from?: View) {
  const pages = get().pages;
  if (!pages?.length) {
    set({ view: { kind: "home" }, page: null });
    return;
  }
  const last = await readJson<{ page: Page }>(store, FILES.lastPage);
  if (from && get().view !== from) return;
  const id = pages.some((p) => p.id === last?.page?.id)
    ? (last?.page.id as string)
    : (pages.find((p) => !p.parent) ?? pages[0])?.id;
  // The one left open is found as the sidebar was left; the first page of an account is unfolded to.
  if (from && id === last?.page?.id) leftOn = `page:${id}`;
  if (id) await openPage(id, from);
}

/** A new page (as Notion's): untitled, open at once with the caret in its name. It is on screen before the server
 * answers, with the id this device gives it (task 109, D-70): what is typed in it is kept as in any page and goes
 * once the server has made it; closed before then, or without a connection, both are kept and go later, and a create
 * sent again is the same page on the server. */
export async function newPage(parent: string | null = null) {
  flushPage();
  const w = newPageWrite(entityId("e"), parent, Date.now());
  unsent = [...unsent, w];
  const temp = madePage(w.id);
  set({
    pages: [...(get().pages ?? []), temp],
    page: temp,
    view: { kind: "page", id: temp.id },
    pageFocus: { title: true },
  });
  noteRecent({ kind: "page", id: temp.id, title: "" });
  await sendNewPage(w).catch(() => undefined);
}

/** A page made here as the device shows it until the server has it: what was kept of it. */
function madePage(id: string): Page {
  const w = unsent.find((x) => x.kind === "new-page" && x.id === id);
  return overPage(
    {
      id,
      title: "",
      icon: "",
      parent: w?.kind === "new-page" ? w.parent : null,
      position: Number.MAX_SAFE_INTEGER,
      spec: { version: 1, blocks: [] },
    },
    unsent,
  );
}

/** The pages' list with those made here that the server has not made yet, last (task 109). */
function withMade<P extends PageInfo>(list: P[]): (P | Page)[] {
  const mine = unsent.filter((w) => w.kind === "new-page" && !list.some((p) => p.id === w.id));
  return mine.length ? [...list, ...mine.map((w) => madePage(w.id))] : list;
}

/**
 * A page made here goes to the server with its id (task 109, D-70); once it is there, what was typed in it follows
 * (`fresh`: from `newPage`; a resend leaves that to `sendUnsent`, which sends it next). Without a connection or with
 * a failing server it stays kept and goes later; refused, it leaves the screen with what was typed in it, as before.
 */
async function sendNewPage(w: UnsentWrite, fresh = true): Promise<void> {
  if (w.kind !== "new-page") return;
  let page: Page | null;
  try {
    page = await agent.createPage({ id: w.id, title: "", parent: w.parent });
  } catch (e) {
    if (refusesPage(e)) return refusedNewPage(w, e);
    keptLater(w, e, fresh);
    throw e;
  }
  if (!page) return refusedNewPage(w);
  unreachable = false;
  failing.delete(w.path);
  unsent = made(unsent, w.id);
  // Made already, its answer lost, and written elsewhere since: what was typed here is joined with that (task 209).
  pageSends.arrived(page);
  // A server before task 109 gave it an id of its own: what was typed here goes to that one.
  if (page.id !== w.id) pageMadeAs(w.id, page.id);
  const id = page.id;
  const open = get().page?.id === id ? (get().page as Page) : null;
  const shown: Page = open
    ? { ...page, title: open.title, icon: open.icon, spec: open.spec }
    : overPage(page, unsent);
  const list = get().pages ?? [];
  set({
    pages: list.some((p) => p.id === id)
      ? list.map((p) => (p.id === id ? shown : p))
      : [...list, shown],
    ...(open ? { page: shown } : {}),
  });
  if (unsentKept) keepUnsent();
  const kept = unsent.find((x) => x.kind === "page" && x.id === id);
  if (kept && (fresh || id !== w.id)) await sendWrite(kept).catch((e) => sayRefused(kept, e));
  if (open) await keepLastPage(id);
  await keep(FILES.pages, { pages: get().pages });
}

/** The server refused a page made here (not a connection's fault): it is not made, nor what was typed in it. */
async function refusedNewPage(w: UnsentWrite, e?: unknown) {
  letGo(unsent.filter((x) => x.id === w.id && x.kind !== "row"));
  unsent = unsent.filter((x) => !(x.id === w.id && x.kind !== "row"));
  failing.delete(w.path);
  if (unsentKept) keepUnsent();
  set({ pages: (get().pages ?? []).filter((p) => p.id !== w.id) });
  if (get().page?.id === w.id) await openStart();
  toast(whyNot(e, "page"));
}

/** Page `from` is `to` on the server (one before task 109): everywhere this device has it. */
/** The pages made here that a server before task 109 gave an id of its own: the id shown first, and the server's. */
const madeAsIds = new Map<string, string>();
/** Whether `to` is the id a server gave the page shown as `from` (the same page: it rises once, App.tsx). */
export const sameMadePage = (from: string, to: string) => madeAsIds.get(from) === to;

function pageMadeAs(from: string, to: string) {
  madeAsIds.set(from, to);
  unsent = renamed(unsent, from, to);
  if (pending?.id === from) pending.id = to;
  const s = get();
  set({
    pages:
      s.pages?.filter((p) => p.id !== to).map((p) => (p.id === from ? { ...p, id: to } : p)) ??
      null,
    ...(s.page?.id === from ? { page: { ...s.page, id: to } } : {}),
    ...(s.view.kind === "page" && s.view.id === from
      ? { view: { kind: "page" as const, id: to } }
      : {}),
    recent: s.recent.map((r) => (r.id === from ? { ...r, id: to } : r)),
  });
}

// Changes to the open page are kept at once on screen and sent together after a short pause (typing does
// not make a request per key); opening another page or leaving the window sends what is pending.
const SAVE_AFTER_MS = 500;
let pending: {
  id: string;
  patch: { title?: string; icon?: string; spec?: PageSpec };
  timer: ReturnType<typeof setTimeout>;
} | null = null;

function savePage(id: string, patch: { title?: string; icon?: string; spec?: PageSpec }) {
  if (pending && pending.id !== id) flushPage();
  if (pending) clearTimeout(pending.timer);
  pending = {
    id,
    patch: { ...pending?.patch, ...patch },
    timer: setTimeout(flushPage, SAVE_AFTER_MS),
  };
}

/**
 * The «/» that the phone bar's «+» put in block `id` to open the menu, and the page, its steps of Redo and the caret
 * as they were before it. Nobody typed it: it is never saved, so a page loaded again with the menu open is as it was
 * (problem 257).
 */
export interface PutSlash {
  id: string;
  blocks: readonly Block[];
  focus: { block: string; at: number };
  redo: readonly PageStep[];
}
let putSlash: PutSlash | null = null;
export const slashPut = () => putSlash;
export const putSlashIn = (p: PutSlash | null) => {
  putSlash = p;
};
/** What «+» will need to leave everything as it is now, with the caret at `focus`. */
export const beforeSlash = (focus: PutSlash["focus"]): Omit<PutSlash, "id"> => ({
  blocks: editing()?.spec.blocks ?? [],
  focus,
  redo: historyNow().future,
});
/** The blocks without that «/», and without its line when it was made for it; what was typed after it stays. */
export function withoutPut(blocks: Block[]): Block[] {
  const put = putSlash;
  const b = blocks.find((x) => x.id === put?.id);
  if (!put || !b || !isTextBlock(b) || !b.text.startsWith("/")) return blocks;
  const text = b.text.slice(1);
  if (text || put.blocks.some((x) => x.id === b.id))
    return blocks.map((x) => (x === b ? { ...b, text } : x));
  return blocks.filter((x) => x !== b);
}

/** The pages' saves on their way, by page (task 209: each page's go one after another, core/pageSend.ts). */
const pageSaves = new Map<string, Promise<void>>();

/**
 * What is pending of the open page goes now (taken at once: a change made meanwhile waits for the next save). It joins
 * the writes kept to send at once, so a window closing right after keeps it on the device (`pagehide`). Not waited
 * for: what needs a page as it was just written waits for that page's (`pageSaved`).
 */
export function flushPage(): void {
  const p = pending;
  if (!p) return;
  pending = null;
  clearTimeout(p.timer);
  const { spec } = p.patch;
  const patch = spec ? { ...p.patch, spec: { ...spec, blocks: withoutPut(spec.blocks) } } : p.patch;
  const w = pageWrite(p.id, patch, Date.now());
  // With the copy it is made on, kept on the device with it as the window goes (task 209).
  pageSends.add(w);
  const save = savePending(p, w).catch(() => undefined);
  pageSaves.set(p.id, save);
  void save.then(() => pageSaves.get(p.id) === save && pageSaves.delete(p.id));
}

/** Page `id`'s saves only: what needs that page as it was just written waits for them, never for another page's. */
export async function pageSaved(id: string) {
  flushPage();
  await pageSaves.get(id);
}

/**
 * Whether the server has page `id` as it is here, once its saves on their way have come back, also those of what he went
 * on writing meanwhile; false when something did not reach it: refused, past a limit, or with no connection.
 */
export async function pageStored(id: string): Promise<boolean> {
  do await pageSaved(id);
  while (pageSaves.has(id));
  return !unsent.some((w) => w.id === id);
}

/** The saves of each row on their way, by row: each says whether the server took it. */
const rowSaves = new Map<string, Set<Promise<boolean>>>();
/**
 * Whether the server has row `id` as it is here (task 258), once what was written in it has come back, its text too: what
 * reads the row there waits for it, as `pageStored` for a page. False when something did not reach it or was refused.
 */
export async function rowStored(id: string): Promise<boolean> {
  void flushRowBody();
  let taken = true;
  // The last one says it: a save whose answer was lost goes again within the next.
  for (let going = rowSaves.get(id); going; going = rowSaves.get(id))
    taken = (await Promise.all(going)).at(-1) ?? taken;
  const s = get();
  const kept = s.longNotes[id] !== undefined || s.held.some((h) => h.id === id);
  return taken && !kept && !unsent.some((w) => w.id === id);
}

async function savePending(p: { id: string; patch: PagePatch }, w: UnsentWrite) {
  try {
    await sendWrite(w, true, false);
    if (p.patch.title !== undefined || p.patch.icon !== undefined)
      await keep(FILES.pages, { pages: get().pages });
  } catch (e) {
    // Without a connection it is kept on this device and goes later: what is on the screen stays. In the trash
    // (task 211), it stays too, with the notice that offers «Restaurar».
    if (unreached(e) || isGone(e)) return;
    // Too large, sending it again as it is changes nothing: no «Reintentar» (task 223).
    if (e instanceof ApiError && e.status === 413) toast(whyNot(e, "page"));
    else saidNotSaved(whyNot(e, "page"), w);
    // Refused as it is (a page the server does not take): what was written stays on the screen and kept, said not
    // saved (core/pageSend.ts), and goes with the next change (task 209: the server's copy replaced it, and the text
    // was lost).
    if (!(e instanceof ApiError) || refusedPage(e.status) === "held") return;
    // Gone on the server (removed elsewhere): what it has is the truth again.
    if (get().page?.id === p.id) void openPage(p.id);
    void loadPages();
  }
}

export function setPageTitle(title: string) {
  const page = get().page;
  if (!page) return;
  // Never cut: past `PAGE_LIMITS.title` it stays as written and the page says it is not saved (problem 335).
  const clean = titleLine(title);
  set({
    page: { ...page, title: clean },
    pages: get().pages?.map((p) => (p.id === page.id ? { ...p, title: clean } : p)) ?? null,
  });
  savePage(page.id, { title: clean.trim() });
}

/** A page's new name from the sidebar's menu (task 42); the open page's is its title, as when it is typed. */
export function renamePage(id: string, title: string) {
  if (get().page?.id === id) return setPageTitle(title);
  const clean = title.replace(/\s+/g, " ").trim();
  // Kept whole and not sent, as in the page itself; no page is open here to say it.
  if (clean.length > PAGE_LIMITS.title)
    toast(get().t("page.over.title", { max: PAGE_LIMITS.title }));
  set({ pages: get().pages?.map((p) => (p.id === id ? { ...p, title: clean } : p)) ?? null });
  savePage(id, { title: clean });
}

/** The page's icon (an emoji; "" removes it). */
export function setPageIcon(icon: string) {
  const page = get().page;
  if (!page) return;
  set({
    page: { ...page, icon },
    pages: get().pages?.map((p) => (p.id === page.id ? { ...p, icon } : p)) ?? null,
  });
  savePage(page.id, { icon });
}

// Undo on a page (Ctrl+Z, Ctrl+Shift+Z), as Notion's: every change of its blocks can be taken back; typing
// in one block for a moment is one step, and deleting there another.
/** A version of the page to go back to, when the change after it was made, and where the caret was then. */
interface PageStep {
  spec: PageSpec;
  caret: Caret | null;
  at: number;
}
interface PageHistory {
  past: PageStep[];
  future: PageStep[];
  typing: string;
  kind: EditKind;
  at: number;
}
const NO_STEPS = (): PageHistory => ({ past: [], future: [], typing: "", kind: "other", at: 0 });
/** The steps of each document, by its id: the open one's, and those of a row beside it. */
const histories = new Map<string, PageHistory>();
/** The steps of the document being edited; none before its first change. */
const historyNow = (): PageHistory => histories.get(editing()?.id ?? "") ?? NO_STEPS();
const HISTORY_LIMIT = 200;

/** The steps of page `id` go: they are versions without what changed elsewhere. The next change starts them again. */
function forgetHistory(id: string) {
  histories.delete(id);
}

function remember(page: Page, typingIn = "", kind: EditKind = "other") {
  let history = histories.get(page.id);
  if (!history) {
    history = NO_STEPS();
    // A change in a document lets go of the steps of those no longer on the screen.
    for (const id of histories.keys()) if (docSlot(id) === null) histories.delete(id);
    histories.set(page.id, history);
  }
  const now = Date.now();
  const same = sameStep(history, typingIn, kind, now);
  history.typing = typingIn;
  history.kind = goesOnAs(kind);
  history.at = now;
  history.future = [];
  if (same) return;
  history.past.push({ spec: page.spec, caret: textCaret?.() ?? null, at: now });
  if (history.past.length > HISTORY_LIMIT) history.past.shift();
}

/** The page's blocks, changed at once here and kept on the server shortly after. `typingIn` names the
 * block being typed in (letters typed, or deleted, one after another make one undo step: core/undoStep.ts). */
export function setPageBlocks(blocks: Block[], typingIn?: string) {
  const page = editing();
  if (!page) return;
  remember(page, typingIn, typingIn ? editKind(page.spec.blocks, blocks, typingIn) : undefined);
  putSpec(page, { ...page.spec, version: 1, blocks });
}

/** The view of a table of the page changed; a filter, or a rule of it, taken off has its Undo as a collection's. */
export function setBlockView(id: string, view: DatabaseView) {
  const page = editing();
  const block = page?.spec.blocks.find((b) => b.id === id);
  if (!page || block?.type !== "database") return;
  const blocks = page.spec.blocks.map((b) => (b === block ? { ...block, view } : b));
  setPageBlocks(blocks);
  const { filter } = block.view;
  if (!ruleGone(filter, view.filter)) return;
  toastUndo(get().t("db.filterGone"), () =>
    inDoc(page.id, (now) => {
      // Nothing else changed on the page: the removal is what its undo takes back.
      const untouched = now.spec.blocks === blocks;
      if (untouched && historyNow().past.at(-1)?.spec === page.spec && undoPage()) return;
      setPageBlocks(
        now.spec.blocks.map((b) =>
          b.id === id && b.type === "database"
            ? { ...b, view: { ...b.view, filter: filterBack(filter, view.filter, b.view.filter) } }
            : b,
        ),
      );
    }),
  );
}

/** A document's blocks kept: a page on the server; a row's text as Markdown, its row's body. */
function putSpec(page: Page, spec: PageSpec) {
  // Shown empty because it is not read here, not because it is (D-80).
  if (page.unreadable) return;
  if (isNote(page.id)) {
    const doc = { ...page, spec };
    set((s) => (s.side && docSlot(page.id) ? { side: { ...s.side, doc } } : { rowDoc: doc }));
    setRowBlocks(page.id.slice(4), spec.blocks);
    return;
  }
  set({ page: { ...page, spec } });
  savePage(page.id, { spec });
}

/** Where the caret is in the page's text, or was before the change being written; set by the text's editor. */
let textCaret: (() => Caret | null) | null = null;
export const onTextCaret = (f: (() => Caret | null) | null) => {
  textCaret = f;
};

/** The keys go on where the change was (problem 153); from a panel or a bar outside the page they stay there. */
function goToChange(blocks: readonly Block[], { focus, ids }: Changed) {
  const on = document.activeElement;
  if (on && on !== document.body && !on.closest(".doc")) return;
  const sel = selectedBlocks(get().inSide);
  if (sel) {
    const chosen = rangeIds(blocks, sel.anchor, sel.focus);
    if (chosen.some((id) => ids.includes(id))) return;
    set({ blockSel: null });
  }
  const block = focus && blocks.find((b) => b.id === focus.block);
  if (!block) return setPageFocus({ blocks: true });
  if (inRun(block)) return setPageFocus(focus);
  // Outside the text (a chart, a control): a caret in the text stays in it (task 211), and so does the control being used.
  if (on?.closest(".doc-run")) return;
  if (on?.closest<HTMLElement>("[data-block]")?.dataset.block !== block.id)
    selectBlocks(block.id, block.id);
}

export function undoPage(redo = false): boolean {
  const page = editing();
  const history = historyNow();
  if (!page) return false;
  const from = redo ? history.future : history.past;
  const step = from.pop();
  if (!step) return false;
  (redo ? history.past : history.future).push({ spec: page.spec, caret: step.caret, at: step.at });
  history.typing = "";
  const { blocks } = step.spec;
  const at = caretAfter(page.spec.blocks, blocks, step.caret, redo, textCaret?.() ?? null);
  putSpec(page, step.spec);
  goToChange(blocks, at);
  return true;
}

/** Whether the page being edited has a step to undo, or to do again. */
export const canUndoPage = (redo = false): boolean =>
  (redo ? historyNow().future : historyNow().past).length > 0;

/**
 * The page as it was before «+» put its «/», the steps since then gone from Undo too and those of Redo back. False
 * when no step of Undo has those very blocks.
 */
export function pageBackTo({ blocks, redo }: PutSlash): boolean {
  const page = editing();
  const history = historyNow();
  const i = history.past.findLastIndex((s) => s.spec.blocks === blocks);
  const step = history.past[i];
  if (!page || !step) return false;
  history.past.length = i;
  history.future = [...redo];
  history.typing = "";
  putSpec(page, step.spec);
  return true;
}

/** The reading column or the window's whole width. */
export function setPageFull(full: boolean) {
  const page = get().page;
  if (!page || page.unreadable) return;
  // Only the width changes: what else the page keeps (what it starts on opening, the template it came from) stays.
  const { full: _was, ...rest } = page.spec;
  const spec: PageSpec = {
    ...rest,
    ...(full ? { full: true } : {}),
  };
  set({ page: { ...page, spec } });
  savePage(page.id, { spec });
}

/** What the open page starts as it opens (AU-116); null, nothing. Undoable, as any change of the page. */
export function setPageOpening(start: PageEvent | null) {
  const page = get().page;
  if (!page || page.unreadable) return;
  remember(page);
  const { onOpen: _was, ...rest } = page.spec;
  putSpec(page, { ...rest, ...(start ? { onOpen: start } : {}) });
}

/** A collection just made in a page, its name to be written in its block (`null`: it is written). */
export const nameCollection = (naming: string | null) => set({ naming });
export const setPageFocus = (f: State["pageFocus"]) =>
  set({ pageFocus: f && get().inSide ? { ...f, beside: true } : f });
/** Where the caret goes next in one of the documents on the screen: the open page's, or the side panel's row's. */
export const usePageFocus = (beside: boolean) =>
  useStore((s) => (s.pageFocus && !!s.pageFocus.beside === beside ? s.pageFocus : null));

/** Whole blocks selected, from one to another (both in the page being edited). */
export const selectBlocks = (anchor: string, focus: string) =>
  set({
    blockSel: { anchor, focus, ...(get().inSide ? { beside: true as const } : {}) },
    pageFocus: null,
  });
/** The whole blocks selected in one of the documents on the screen (as `usePageFocus`). */
export const selectedBlocks = (beside: boolean, s: Pick<State, "blockSel"> = get()) =>
  s.blockSel && !!s.blockSel.beside === beside ? s.blockSel : null;
export const clearBlockSel = () => {
  if (get().blockSel) set({ blockSel: null });
};

/** A file's bytes as base64: every host's channel to the server carries text. */
const base64Of = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).replace(/^data:[^,]*,/, ""));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
/** The biggest file a page takes pasted or dropped (the server's `MAX_PASTED_BYTES`). */
const MAX_PASTED = 5 * 1024 * 1024;
/**
 * The word for a file over that: the collection that does take it (up to `MAX_DROP_BYTES`), with a way
 * there; over that too, or with no collection of files, only its limit.
 */
async function tooBigToPaste(name: string, size: number) {
  const t = get().t;
  if (size > MAX_DROP_BYTES) return toast(t("file.overMax", { name }));
  if (!get().dataTypes) await loadDataTypes();
  const holders = (get().dataTypes ?? []).filter((d) => takesFiles(d.id));
  holders.sort((a, b) => Number(b.level === "visible") - Number(a.level === "visible"));
  let into = holders[0];
  // Nothing is dragged on a phone: there, only one whose «Nuevo» is a file takes it.
  if (phoneLayout() || !canDrop()) {
    into = undefined;
    for (const d of holders)
      if (await newIsFile(d.id)) {
        into = d;
        break;
      }
  }
  if (!into) return toast(t("file.overPage", { name }));
  toast(t("file.tooBig", { name, where: into.name }), {
    label: t("file.open"),
    run: () => {
      set({ tab: "pages" });
      openCollection(into.id);
    },
  });
}

/**
 * Files kept in Boni one after another, where the account keeps them (asked once when there is more than one
 * collection of files). The ones that could not be are named in one notice, each with its reason (problem 72), and what
 * only the connection stopped, or that question let go (problem 163), can be tried again from it (problem 73): `again`
 * takes those files.
 */
async function keepFiles(files: readonly File[], again: (files: File[]) => void) {
  set((s) => ({ keeping: s.keeping + 1 }));
  try {
    return await keepEach(files, again);
  } finally {
    set((s) => ({ keeping: s.keeping - 1 }));
  }
}
/** Whether a file is on its way to Boni: closed or loaded again now, the app would lose it. */
export const filesGoing = (s: Pick<State, "chatUploads" | "tableUploads" | "keeping">): boolean =>
  s.keeping > 0 ||
  [s.chatUploads, s.tableUploads].some((all) =>
    Object.values(all).some((l) => l.some((u) => u.state === "uploading")),
  );
async function keepEach(files: readonly File[], again: (files: File[]) => void) {
  const t = get().t;
  const kept: { id: string; name: string }[] = [];
  const lost: NotKept[] = [];
  const later: File[] = [];
  let into: string | undefined;
  let unplaced = false;
  const say = () => {
    if (!lost.length) return;
    // One alone over the limit: the notice names the collection that does take it (task 213).
    const big = files.length === 1 && lost[0]?.why === "big" ? files[0] : undefined;
    if (big) return void tooBigToPaste(big.name || t("db.file"), big.size);
    const retry = { label: t("file.again"), run: () => again(later) };
    toast(notKeptText(t, lost), later.length ? retry : undefined);
  };
  for (const file of files) {
    const name = file.name || t("db.file");
    // What the server takes as its name (task 223): the notice says its own.
    const as = acceptedName(name, t("db.file"));
    let why = unsendable(file.size, MAX_PASTED);
    // Asked where they go and not told: the rest are not kept either.
    if (!why && unplaced) why = "unplaced";
    // Without a connection the rest would only wait for the same answer.
    if (!why && !unplaced && later.length) why = "offline";
    if (!why)
      try {
        const data = await base64Of(file);
        const send = (into?: string) =>
          sendFile(
            "kept",
            file,
            (id) => agent.addFile(as, data, id, into),
            (a) => ("taken" in a ? "taken" : "id" in a ? "kept" : "unsure"),
          );
        let r = await send(into);
        if ("choose" in r) {
          const options = r.choose;
          const picked = await new Promise<string | null>((answer) =>
            set({ fileChoice: { options, answer } }),
          );
          set({ fileChoice: null });
          if (picked) {
            into = picked;
            r = await send(into);
          } else unplaced = true;
        }
        if ("choose" in r) why = "unplaced";
        else if ("taken" in r) why = "refused";
        else kept.push({ id: r.id, name: r.name });
      } catch (e) {
        why = whyNotKept(e);
      }
    if (!why) continue;
    lost.push({ name, why });
    if (why === "offline" || why === "slow" || why === "unplaced") later.push(file);
  }
  if (kept.length) rowsChanged(into);
  say();
  return { kept, into, lost: lost.length };
}

/**
 * Files pasted or dropped into the page being edited (decided 2026-10-30): each kept in Boni and put as file blocks
 * after `after`, or in place of the empty text block the caret was in.
 */
export async function addFilesToPage(
  files: File[],
  after: string | null,
  home = editing()?.id,
): Promise<void> {
  const r = await keepFiles(files, (again) => void addFilesToPage(again, after, home));
  if (!r.kept.length) return;
  const made: Block[] = r.kept.map((f) => ({
    id: blockId(),
    type: "file",
    file: f.id,
    name: f.name,
  }));
  // Another page is open by now: what was kept is in its collection, never in a page nobody dropped it on.
  if (!home || docSlot(home) === null) {
    if (!r.lost) toast(get().t("file.kept", { n: r.kept.length }));
    return;
  }
  inDoc(home, (page) => putAfter(page, made, after));
}
/** Blocks put after block `after` of the document being edited (its end without one), in its place when it is empty. */
function putAfter(page: Page, made: Block[], after: string | null) {
  const blocks = page.spec.blocks;
  const i = after ? blocks.findIndex((b) => b.id === after) : blocks.length - 1;
  const here = blocks[i];
  const at = here?.at;
  const out = [...blocks];
  const empty = here?.type === "text" && !here.text;
  // Beside another column they stay in this one.
  const beside = at && blocks.some((b) => b.at?.row === at.row && b.at.col !== at.col);
  const put = at && (empty || beside) ? made.map((b) => ({ ...b, at })) : made;
  if (empty) out.splice(i, 1, ...put);
  else out.splice(i + 1, 0, ...put);
  setPageBlocks(out);
}

/** «Imagen» and «Archivo» of the «/» and «+» menus: the system's chooser, and what is chosen goes as pasted files do. */
export function choosePageFiles(after: string, accept?: string) {
  const home = editing()?.id;
  openChooser((files) => void addFilesToPage(files, after, home), accept);
}

export const openFind = (open = true) => {
  set({ findOpen: open });
  if (!open) offlineCopy.finder.closed();
};

/**
 * A copy of a page right below it, with its subpages (task 221), open at once: the server makes it whole or not at all,
 * and names it («X (1)», «X (2)»). Undone, the pages it made go to the trash, those under the others first.
 */
export async function duplicatePage(id: string) {
  await pageSaved(id);
  const t = get().t;
  // Not saved (past a limit, refused): the copy is made from the server's, which has not what was typed.
  if (get().pageHeld[id]) return toast(t("page.notSaved"));
  try {
    const { page, ids } = await agent.copyPage(id);
    await loadPages();
    await openPage(page);
    toastUndo(t("page.duplicated"), () => uncopyPage(id, page, ids));
  } catch (e) {
    toast(whyNot(e, "page"));
  }
}
async function uncopyPage(source: string, copy: string, ids: readonly string[]) {
  await pageSaved(copy);
  try {
    for (const id of [...ids].reverse()) await agent.deletePage(id);
  } catch (e) {
    toast(whyNot(e, "page"));
  }
  const v = get().view;
  await loadPages();
  if (v.kind === "page" && ids.includes(v.id) && get().view === v) await openPage(source);
}

/** A page moved in the sidebar: under another one (null: to the top), or before / after a sibling. */
export async function movePage(
  id: string,
  target: string | null,
  where: "before" | "after" | "inside",
) {
  const pages = get().pages ?? [];
  const from = pages.find((p) => p.id === id);
  const to = placeAt(pages, id, target, where);
  if (!from || !to || !(await standPage(id, to))) return;
  const t = get().t;
  toastUndo(t("page.moved"), () => standPage(id, { parent: from.parent, position: from.position }));
}
/** Page `id` put there: at once in the tree, then on the server. False when it could not be. */
async function standPage(id: string, to: { parent: string | null; position: number }) {
  const previous = get().pages;
  set({ pages: previous?.map((p) => (p.id === id ? { ...p, ...to } : p)) ?? null });
  try {
    await agent.updatePage(id, to);
    await loadPages();
    // The open one says where it is.
    const page = get().page;
    if (page?.id === id) set({ page: { ...page, ...to } });
    return true;
  } catch (e) {
    set({ pages: previous });
    toast(whyNot(e, "page"));
    return false;
  }
}
/** «Mover a…» of a page's menu: the list of where it may go (null closes it). */
export const askMovePage = (movingPage: string | null) => set({ movingPage });
export const askYourViews = (yourViews: string | null) => set({ yourViews });

/** «Papelera»: its first page of what was deleted. */
export async function loadTrash() {
  try {
    const r = await agent.trash();
    set({ trash: r.items, trashNext: r.next, trashPurge: r.purge });
  } catch {
    toast(orOffline("page.loadError"));
  }
}
/** What of the pages is in the trash, for the links to them (asked once for all that are drawn together). */
let askingTrashed: Promise<void> | null = null;
export const loadTrashedPages = () => {
  askingTrashed ??= agent
    .trashedPages()
    .then((trashedPages) => set({ trashedPages }))
    .catch(() => undefined)
    .finally(() => {
      askingTrashed = null;
    });
  return askingTrashed;
};
/** The next ones, after those already shown. */
export async function moreTrash() {
  const { trash, trashNext } = get();
  if (!trash || !trashNext) return;
  try {
    const r = await agent.trash(trashNext);
    // Closed, or asked twice, meanwhile.
    if (get().trash && get().trashNext === trashNext)
      set({ trash: [...(get().trash ?? []), ...r.items], trashNext: r.next });
  } catch {
    toast(orOffline("page.loadError"));
  }
}
export const closeTrash = () => set({ trash: null, trashNext: null });

/** Something restored (or deleted) that another tab or device restored already: it is where it was asked to be. */
const broughtBack = <R>(asking: Promise<R>) =>
  asking.catch((e): undefined => {
    if (!isGone(e)) throw e;
  });

/** «Restaurar»: each kind back where it was, by the route of its own Undo, and out of the list. */
export async function restoreFromTrash(item: Pick<TrashItem, "kind" | "id"> & Partial<TrashItem>) {
  const t = get().t;
  try {
    if (item.kind === "page") {
      await broughtBack(agent.restorePage(item.id));
      await backAgain(item.id);
      // Asked again, its list too when it is open: other pages may come back with it.
      await Promise.all([loadPages(), get().trash ? loadTrash() : null]);
      toast(t("page.restored"));
      return;
    }
    if (item.kind === "row") {
      const type = item.type ?? "";
      const got = await broughtBack(agent.restoreRow(item.id));
      isBack(item.id);
      await backAgain(item.id);
      if (got?.collection) await afterMyData();
      rowsChanged(type);
      await Promise.all([reloadShown(type), loadTree()]);
      if (got?.collection) {
        set((s) => ({ trash: s.trash?.filter((x) => x.id !== item.id) ?? null }));
        return toast(t("db.restoredWith", { name: got.collection }));
      }
    } else if (item.kind === "automation") {
      // Off, as from «Eliminadas» (AU-191).
      await broughtBack(automationsClient(agent).restore(item.id));
      void loadRows(SYS.automations.id);
      set((s) => ({ trash: s.trash?.filter((x) => x.id !== item.id) ?? null }));
      return toast(t("auto.del.recovered", { name: item.title ?? "" }));
    } else if (item.kind === "view") {
      const name = (await broughtBack(agent.restoreOwnView(item.id)))?.name ?? item.title ?? "";
      set((s) => ({
        trash: s.trash?.filter((x) => x.id !== item.id) ?? null,
        // Where it is used is drawn with it again.
        refreshTick: s.refreshTick + 1,
      }));
      return toast(t("views.restored", { name }));
    } else if (item.kind === "collection") {
      await broughtBack(agent.restoreRow(SYS.data.row + item.id));
      await afterMyData();
      // Asked again: the ones it was in come back with it, and it says the name it has now.
      if (get().trash) await loadTrash();
      const now = get().dataTypes?.find((x) => x.id === item.id)?.name ?? item.title ?? "";
      return toast(t("tree.restored", { name: now }));
    } else {
      await broughtBack(agent.restoreConversation(item.id));
      await loadConversations();
    }
    set((s) => ({ trash: s.trash?.filter((x) => x.id !== item.id) ?? null }));
    toast(t(item.kind === "row" ? "db.restored" : "chats.restored"));
  } catch (e) {
    if (item.kind === "view" && e instanceof ApiError && e.code === "too-many")
      return toast(t("views.err.too-many"));
    toast(whyNot(e, item.kind === "page" || item.kind === "collection" ? item.kind : "row"));
  }
}

/** Why nothing was deleted for good; with no answer or a server that failed, that trying again may work. */
const purgeError = (e: unknown) =>
  isOffline(get()) || (e instanceof ApiError && e.status < 500)
    ? whyNot(e, "row")
    : get().t("trash.failed");
/** «Borrar para siempre», pressed twice: gone with its history, and no «Deshacer» (D-73). */
export async function purgeFromTrash(item: Pick<TrashItem, "kind" | "id">) {
  const t = get().t;
  try {
    // Gone already, from another tab: it is what was asked.
    await broughtBack(agent.purge(item.id));
    set((s) => ({ trash: s.trash?.filter((x) => x.id !== item.id) ?? null }));
    toast(t("trash.purgedNow"));
    if (item.kind === "page" && get().trashedPages) void loadTrashedPages();
  } catch (e) {
    // Restored meanwhile: the list as it is now.
    if (e instanceof ApiError && e.status === 409) {
      toast(t("trash.back"));
      if (get().trash) await loadTrash();
    } else toast(purgeError(e));
  }
}
/** «Vaciar», pressed twice: all that was there when the list was read, also what it has not shown yet. */
export async function emptyTrash() {
  const latest = get().trash?.[0];
  if (!latest) return;
  try {
    await agent.emptyTrash(latest.deleted);
    if (get().trashedPages) void loadTrashedPages();
    // What went in it since. The automations and the collections stay (D-145): with one of them it is not said empty.
    if (get().trash) await loadTrash();
    const kept = get().trash?.some((x) => x.kind === "automation" || x.kind === "collection");
    toast(get().t(kept ? "trash.purgedNow" : "trash.emptied"));
  } catch (e) {
    toast(purgeError(e));
    if (get().trash) await loadTrash();
  }
}

/** A collection's rows read again wherever they are shown now: in its own table and in its mothers'. */
async function reloadShown(type: string) {
  const { dataTypes, rows, tables } = get();
  const seen = new Set<string>();
  for (let at: string | undefined = type; at && !seen.has(at); ) {
    seen.add(at);
    const id: string = at;
    at = dataTypes?.find((x) => x.id === id)?.parent;
  }
  await Promise.all(
    [...seen]
      .filter((x) => rows[x] || Object.values(tables).some((y) => y.type === x))
      .map((x) => loadRows(x)),
  );
}

/** Whether document `id` is a row's note, which is no page: none goes under it and it has no chat (task 234). */
export const isNote = (id: string) => id.startsWith("row:");

/**
 * "/Página": a subpage made at once, linked from this block, and opened with the caret in its name. Written in a row's
 * note, the page goes at the top of the list, and its link in that note (task 234).
 */
export async function newSubpageBlock(block: string) {
  const doc = editing();
  if (!doc) return;
  try {
    const sub = await agent.createPage({ title: "", parent: isNote(doc.id) ? null : doc.id });
    if (!sub) return;
    // The text as it is by now. In its line while that is empty; written in meanwhile, after it, and at the end when it is
    // no longer there (a note read again numbers its lines anew): the link never takes the place of a text.
    const link: Block = { id: blockId(), type: "page", page: sub.id };
    const put = inDoc(doc.id, (now) => {
      putAfter(now, [link], now.spec.blocks.some((b) => b.id === block) ? block : null);
      return true;
    });
    if (!put) {
      // Left for another one: at the top of the list, where nothing says what it was for, an empty page is not kept.
      if (isNote(doc.id)) await agent.deletePage(sub.id);
      return;
    }
    flushPage();
    void flushRowBody();
    set({ pages: [...(get().pages ?? []), sub] });
    set({ page: sub, view: { kind: "page", id: sub.id }, pageFocus: { title: true } });
    pageSends.arrived(sub);
    await keepLastPage(sub.id);
    void loadPages();
  } catch (e) {
    toast(whyNot(e, "page"));
  }
}

/**
 * «/Chat» (D-61): the page's chat, an automation made for this page, put where «/» was typed; the first thing it asks, in
 * its block, is what it is for (task 361). A row's note has none (its menu does not offer it, PageView.tsx).
 */
export async function newChatBlock(block: string) {
  const page = editing();
  if (!page || isNote(page.id)) return;
  try {
    await pageSaved(page.id);
    const c = await agent.newPageChat(page.id);
    set((s) => ({ pageChats: { ...s.pageChats, [c.flow]: c } }));
    const put = inDoc(page.id, (now) => {
      setPageBlocks(
        now.spec.blocks.map((b) =>
          b.id === block
            ? { id: block, type: "chat", flow: c.flow, ...(b.at ? { at: b.at } : {}) }
            : b,
        ),
      );
      return true;
    });
    if (!put) return;
    set({ pageChatAsked: c.flow });
    await pageSaved(page.id);
  } catch (e) {
    toast(errorText(get().t, e));
  }
}
/**
 * Whether something typed for a page's chat is still to save: a reload would lose it. Not of one whose block is no longer
 * on the page that is open: there is nowhere to save it.
 */
export const unsavedPageChat = (s: Pick<State, "pageChats" | "pageChatEdits" | "page">): boolean =>
  Object.entries(s.pageChatEdits).some(([flow, edit]) => {
    const chat = s.pageChats[flow];
    if (!chat || changesOf(chat, edit) === null) return false;
    return (
      s.page?.id !== chat.page ||
      s.page.spec.blocks.some((b) => b.type === "chat" && b.flow === flow)
    );
  });
/** A page's chat's block asks what it is for, or no longer does. */
export const askPageChat = (flow: string | null) => set({ pageChatAsked: flow });
/**
 * Something of a page's chat as it is typed in its block or its panel, over the version it says then; null: what was not
 * saved is let go.
 */
export const editPageChat = (flow: string, edit: PageChatEdit | null) =>
  set((s) => {
    const { [flow]: now, ...rest } = s.pageChatEdits;
    const base = now?.base ?? s.pageChats[flow]?.version;
    return { pageChatEdits: edit ? { ...rest, [flow]: { base, ...now, ...edit } } : rest };
  });
/**
 * «Guardar» of a page's chat (task 361): a new version of its automation with what changed, or with only `keys` of it (its
 * block's question). Null once saved; else why not, and what was typed stays. Changed elsewhere since it was started, that
 * is said with what it says now, and the next «Guardar» goes over it.
 */
export async function savePageChat(
  flow: string,
  keys?: readonly ("name" | "instructions")[],
): Promise<string | null> {
  const chat = get().pageChats[flow];
  const edit = get().pageChatEdits[flow];
  const asked =
    edit && keys
      ? Object.fromEntries(keys.flatMap((k) => (k in edit ? [[k, edit[k]]] : [])))
      : edit;
  const change = chat && changesOf(chat, asked);
  if (!chat || !change) return null;
  // What is typed from now on, or was left out, goes on over `version`.
  const rebase = (version: number, without: readonly string[] = []) =>
    set((s) => {
      const { [flow]: now, ...rest } = s.pageChatEdits;
      if (!now) return s;
      const left = Object.fromEntries(
        Object.entries(now).filter(
          ([k, v]) =>
            k !== "base" && !(without.includes(k) && v === edit?.[k as keyof PageChatEdit]),
        ),
      );
      return {
        pageChatEdits: Object.keys(left).length
          ? { ...rest, [flow]: { ...left, base: version } }
          : rest,
      };
    });
  try {
    const c = await agent.savePageChat(flow, edit?.base ?? chat.version, change);
    set((s) => ({
      pageChats: { ...s.pageChats, [flow]: c },
      // Said, in the block or in the panel, the block no longer asks.
      pageChatAsked: s.pageChatAsked === flow && c.instructions ? null : s.pageChatAsked,
    }));
    rebase(c.version, Object.keys(asked ?? {}));
    return null;
  } catch (e) {
    const code = e instanceof ApiError ? e.code : "";
    if (code === "chat-stale" || code === "chat-in-the-editor" || code === "not-found") {
      const now = await loadPageChat(flow);
      if (now && code === "chat-stale") rebase(now.version);
    }
    const said = ["stale", "in-the-editor", "in-draft", "blocked"] as const;
    const no = said.find((x) => code === `chat-${x}`);
    return no ? get().t(`pagechat.no.${no}`) : whyNot(e, "own");
  }
}
/** A page's chat as the server has it now, kept by its automation (null: it is no chat any more). */
export async function loadPageChat(flow: string): Promise<PageChat | null> {
  try {
    const c = await agent.pageChat(flow);
    set((s) => ({ pageChats: { ...s.pageChats, [flow]: c } }));
    return c;
  } catch (e) {
    if (e instanceof ApiError && e.status === 404)
      set((s) => ({ pageChats: { ...s.pageChats, [flow]: null } }));
    return null;
  }
}
/**
 * A message written in a page's chat (D-61): a new conversation in that chat's mode, opened in Boni's window over
 * the page, where it goes on; the page's values and numbers change as its turn changes them. The phone has no window:
 * the conversation opens in «Boni», and Back returns to the page. False when it could not be sent, and nothing opens.
 */
export async function sendInPageChat(flow: string, text: string): Promise<boolean> {
  const request = text.trim();
  if (!request || get().chatBusy) return false;
  let made: ConversationSummary;
  try {
    made = await agent.newConversation({ flow });
  } catch (e) {
    toast(errorText(get().t, e));
    return false;
  }
  const title = request.length <= 60 ? request : `${request.slice(0, 57).trimEnd()}…`;
  set((s) => ({
    conversationId: made.id,
    conversations: [{ ...made, title }, ...(s.conversations ?? [])],
    chat: [],
    pointing: false,
  }));
  // From a window of its own (task 170) the turn runs here, and the main window opens its conversation as it ends.
  if (ownWindow) toast(get().t("window.asked"));
  else if (phoneLayout()) inBoni();
  else if (get().view.kind !== "chat") openBoniWindow();
  await turnOf(request, []);
  if (ownWindow) showAnswered();
  return true;
}
/** Out of a page's chat's mode («×» on its label): the conversation goes on as an ordinary one. */
export async function leavePageChat(id: string) {
  try {
    const c = await agent.updateConversation(id, { flow: "" });
    if (c)
      set((s) => ({ conversations: (s.conversations ?? []).map((x) => (x.id === id ? c : x)) }));
  } catch (e) {
    toast(errorText(get().t, e));
  }
}

/** A new chart for a block of this page: the editor opens, and saving puts the chart in its place. */
export function newChartForPage(spec: ChartSpec, block: string) {
  const page = editing();
  if (!page) return;
  openEditor(spec, true);
  set({ chartForPage: { page: page.id, block } });
}

/** To the trash, with Undo in the toast (no confirmation: section 1 of the design guide). */
export async function deletePage(id: string, quiet = false) {
  const t = get().t;
  await pageSaved(id);
  const title = get().pages?.find((p) => p.id === id)?.title ?? "";
  const near = neighbourOf(get().pages ?? [], id);
  try {
    // In the trash already, sent there from another tab: here it goes too.
    await broughtBack(agent.deletePage(id));
  } catch (e) {
    toast(whyNot(e, "page"));
    return;
  }
  if (get().page?.id === id) set({ page: null });
  await loadPages();
  const v = get().view;
  if (v.kind === "page" && v.id === id) {
    // Near where the person was (problem 146); with no page of theirs left, never one of Boni's.
    if (near) await openPage(near);
    else if (get().pages?.length) showAllPages();
    else await openStart();
  }
  if (quiet) return;
  // Its place is the one shown now: a page deleted from itself is left for the one beside it.
  toastUndo(t("db.deleted", { title: title.trim() || t("page.untitled") }), () =>
    broughtBack(agent.restorePage(id))
      .then(() => loadPages())
      .then(() => openPage(id))
      .catch((e) => toast(whyNot(e, "page"))),
  );
}

// ------------------------------------------------------------------ databases (plan PR 19)

/** Why something was not saved, in words (core/refusal.ts); with no connection, that and nothing else (problem 363). */
const whyNot = (e: unknown, what: Saving) =>
  !(e instanceof ApiError) && isOffline(get())
    ? noneDone(e)
    : refusalText(get().t, get().settings.language, e, what);
/** «Sin conexión», and that nothing was done unless the server may have it all the same (its answer was lost). */
const noneDone = (e: unknown) =>
  mayHaveArrived(e) ? errorText(get().t, e) : get().t("db.offline");
/** Words `key`, or «Sin conexión» while that is why. */
const orOffline = (key: string) => get().t(isOffline(get()) ? "error.offline" : key);
/** Why a collection was not made or renamed. */
const treeError = (e: unknown) => whyNot(e, "collection");

/** The sidebar's tree, again from the server. */
export async function loadTree(): Promise<Tree | null> {
  try {
    const tree = await orKept(
      "tree",
      (a) => a.tree(),
      (kept) => !get().tree && set({ tree: kept }),
    );
    set({ tree });
    return tree;
  } catch {
    listsMissed = true;
    return get().tree;
  }
}

/**
 * A new collection made from a picker (the inbox's correction, task 53): its id, with the types and the tree
 * reloaded; null when it was not made (a taken name says so).
 */
export async function createCollectionNamed(name: string): Promise<string | null> {
  try {
    const id = await agent.createCollection(name);
    await Promise.all([loadDataTypes(), loadTree()]);
    return id || null;
  } catch (e) {
    toast(treeError(e));
    return null;
  }
}

/** A new collection (at the root or inside `parent`), opened on its page unless `stay`. Whether it was made. */
/**
 * A new collection (inside `parent`), opened unless `stay`; its id, or null when it could not be made. What it changes
 * shows everywhere at once, «Mis datos»'s rows too (task 77: made from the diagram, the table did not show it).
 */
export async function newCollection(
  name: string,
  parent?: string,
  stay = false,
): Promise<string | null> {
  try {
    const id = await agent.createCollection(name, parent);
    await afterMyData();
    if (id && !stay) openCollection(id);
    return id ?? null;
  } catch (e) {
    toast(treeError(e));
    return null;
  }
}

/**
 * One of the sample tables (D-181) added and opened, with its «Deshacer», which takes it to the trash as any other.
 * Whether it was made: an answer that was lost may have made it, so the lists are read again.
 */
export async function addSampleTable(sample: { id: string; name: string }): Promise<boolean> {
  try {
    const id = await agent.addSample(sample.id);
    await afterMyData();
    if (onPhone()) showTab("pages");
    openCollection(id);
    toastUndo(get().t("samples.added", { name: sample.name }), async () => {
      if (!(await deleteCollection(id))) return;
      const { view } = get();
      if (view.kind === "collection" && view.type === id)
        onPhone() ? showTab("pages") : showAllPages();
    });
    return true;
  } catch (e) {
    toast(treeError(e));
    void afterMyData();
    return false;
  }
}

/** A collection's new name from the sidebar's menu (task 42): at once in the tree; a taken name says so. */
export async function renameCollection(type: string, name: string) {
  const tree = get().tree;
  if (tree)
    set({
      tree: {
        ...tree,
        collections: tree.collections.map((c) => (c.id === type ? { ...c, name } : c)),
      },
    });
  try {
    await agent.renameCollection(type, name);
  } catch (e) {
    toast(treeError(e));
  }
  await afterMyData();
}

/** A collection out of the tree: only an empty one (otherwise it says why). Its row of «Mis datos» brings it back. */
export async function deleteCollection(type: string): Promise<boolean> {
  const t = get().t;
  const name = get().dataTypes?.find((x) => x.id === type)?.name ?? "";
  try {
    await agent.deleteCollection(type);
    forgetRecent(type);
    await afterMyData();
    toastUndo(t("tree.deleted", { name }), () =>
      broughtBack(agent.restoreRow(SYS.data.row + type))
        .then(() => afterMyData())
        .catch((e) => toast(treeError(e))),
    );
    return true;
  } catch (e) {
    toast(treeError(e));
    return false;
  }
}

// ---------- a collection's columns (task 40: as Notion's properties) ----------
const columnError = (e: unknown) => whyNot(e, "column");
/** How many, as the language writes it. */
const countText = (n: number) =>
  n.toLocaleString(get().settings.language === "en" ? "en-GB" : "es-ES");

/** A new column with its name and kind; false when the server said no (said in a toast). */
export async function addColumn(type: string, name: string, kind: string): Promise<boolean> {
  try {
    await agent.addColumn(type, { name, type: kind });
    await loadDataTypes();
    return true;
  } catch (e) {
    toast(columnError(e));
    return false;
  }
}

/**
 * A column put beside another (`side`) or a duplicate of one (`copy`, its values with it), from a column's menu (task
 * 76): its id, or "" when the server said no (said in a toast). The toast's «Deshacer» takes it out again.
 */
export async function addColumnBeside(
  type: string,
  col: {
    name: string;
    kind?: string;
    beside?: { field: string; side: "left" | "right" };
    copy?: string;
  },
): Promise<string> {
  try {
    const { kind, ...rest } = col;
    const id = await agent.addColumn(type, { ...rest, ...(kind ? { type: kind } : {}) });
    // A copy brings its values: the rows are read again with them.
    await Promise.all([loadDataTypes(), col.copy ? loadRows(type) : null]);
    const made = get()
      .dataTypes?.find((x) => x.id === type)
      ?.fields.find((f) => f.id === id);
    toastUndo(
      get().t(col.copy ? "db.col.duplicated" : "db.col.added", { name: made?.name ?? col.name }),
      () =>
        agent
          .removeColumn(type, id)
          .then(() => loadDataTypes())
          .catch((e) => toast(columnError(e))),
    );
    return id;
  } catch (e) {
    toast(columnError(e));
    return "";
  }
}

/** A column's name, kind or options changed; false when the server said no (said in a toast). */
export async function changeColumn(
  type: string,
  field: string,
  change: {
    name?: string;
    type?: string;
    options?: { id?: string; name: string; color?: string }[];
    /** The options those were made from (D-150). */
    was?: { id?: string; name: string; color?: string }[];
  },
): Promise<boolean> {
  try {
    await agent.changeColumn(type, field, change);
    await loadDataTypes();
    return true;
  } catch (e) {
    toast(columnError(e));
    return false;
  }
}

/** The columns and the rows of a collection read again: a change of its columns changed its values too. */
const freshColumns = (type: string) => Promise.all([loadDataTypes(), loadRows(type)]);

/** A change of a column's kind or values taken back, by its operation. */
async function undoColumn(type: string, field: string, undo: number) {
  try {
    await agent.restoreColumn(type, field, undo);
    await freshColumns(type);
  } catch (e) {
    // A value of it written since: taking the change back would overwrite or empty it, so it stays, on screen too.
    if (e instanceof ApiError && e.code === "changed") {
      toast(get().t("db.col.undoChanged"));
      await freshColumns(type);
    } else
      toast(columnError(e), {
        label: get().t("toast.undo"),
        run: () => void undoColumn(type, field, undo),
      }); // not done (no network, say): offered again
  }
}

/** A value out of a list, and out of the rows that have it (task 219); the toast's «Deshacer» brings it back to them. */
export async function removeOption(
  type: string,
  field: string,
  name: string,
  options: { id?: string; name: string; color?: string }[],
  was: { id?: string; name: string; color?: string }[],
) {
  const place = placeNow();
  // The server says in how many rows it is, and takes it out when told that number.
  const send = (empty?: number) =>
    agent.changeColumn(type, field, { options, was, ...(empty ? { empty } : {}) });
  try {
    const { undo, emptied } = await send().catch((e) => {
      if (e instanceof ApiError && e.code === "would-empty" && isCount(e.body))
        return send(e.body.count);
      throw e;
    });
    await freshColumns(type);
    const said = get().t(
      !emptied
        ? "db.col.optionGone"
        : emptied === 1
          ? "db.col.optionGone.one"
          : "db.col.optionGone.n",
      { name, n: emptied ?? 0 },
    );
    if (undo === undefined) toast(said);
    else toastUndo(said, () => undoColumn(type, field, undo), place);
  } catch (e) {
    toast(columnError(e));
  }
}

/**
 * A column's kind changed (task 209). When values would be left empty (not valid in the new kind: a text that is no
 * address, as a link) the server changes nothing and says how many: that number is answered, for the menu to ask
 * with a second click, which sends it again with `empty`. Changed, the open tables show their rows as they are now,
 * and the toast's «Deshacer» brings back the kind and every value, as a column's deletion does. "failed": the server
 * said no (said in a toast).
 */
export async function changeColumnKind(
  type: string,
  field: string,
  kind: string,
  empty?: number,
): Promise<"done" | "failed" | number> {
  const t = get().t;
  const place = placeNow();
  const fresh = () => freshColumns(type);
  const kindToast = (n?: number) =>
    n ? t(n === 1 ? "db.col.emptied.one" : "db.col.emptied", { n }) : t("db.col.kindChanged");
  try {
    // The number it asked with: the server asks again if another value would be emptied by now (task 209).
    const { undo, emptied } = await agent.changeColumn(type, field, {
      type: kind,
      ...(empty ? { empty } : {}),
    });
    await fresh();
    if (undo === undefined) toast(kindToast(emptied));
    else toastUndo(kindToast(emptied), () => undoColumn(type, field, undo), place);
    return "done";
  } catch (e) {
    if (e instanceof ApiError && e.code === "would-empty" && isCount(e.body)) return e.body.count;
    // Cut at the hosts' limit: the server may have done it all the same, so its columns say which (with no Undo here:
    // its operation came in the answer that did not arrive).
    if (unreached(e)) {
      const now = (await loadDataTypes())?.find((x) => x.id === type)?.fields;
      if (now?.find((f) => f.id === field)?.type === kind) {
        await loadRows(type);
        toast(kindToast(empty));
        return "done";
      }
    }
    // The one kind the menu offers to change only while it is empty: a column that links.
    toast(e instanceof ApiError && e.code === "in-use" ? t("db.col.hasLinks") : columnError(e));
    return "failed";
  }
}
const isCount = (b: unknown): b is { count: number } =>
  typeof b === "object" &&
  b !== null &&
  typeof (b as { count?: unknown }).count === "number" &&
  (b as { count: number }).count > 0;

/** A column out, its values kept: the toast's «Deshacer» brings it back. */
export async function removeColumn(type: string, field: string, name: string) {
  const place = placeNow();
  try {
    await agent.removeColumn(type, field);
    // Its filter, its order and the rest go from every view with it, and come back with it (task 219).
    const was = get().dataTypes?.find((x) => x.id === type)?.rowUi.views ?? [];
    const without = was.map((v) => withoutField(v, field));
    if (JSON.stringify(without) !== JSON.stringify(was)) keepViews(type, was, without);
    await loadDataTypes();
    toastUndo(
      get().t("db.col.deleted", { name }),
      () =>
        agent
          .restoreColumn(type, field)
          .then(() => {
            // A view changed meanwhile stays as it was left.
            const now = get().dataTypes?.find((x) => x.id === type)?.rowUi.views ?? [];
            const back = now.map((v) => {
              const i = without.findIndex((w) => JSON.stringify(w) === JSON.stringify(v));
              return was[i] ?? v;
            });
            if (JSON.stringify(back) !== JSON.stringify(now)) keepViews(type, now, back);
            return loadDataTypes();
          })
          .catch((e) => toast(columnError(e))),
      place,
    );
  } catch (e) {
    toast(columnError(e));
  }
}

/** The deleted columns, for «Papelera» while it is open (TrashColumns.tsx); its own load, apart from the pages'. */
export async function loadTrashColumns() {
  try {
    set({ trashColumns: await agent.trashedColumns() });
  } catch {
    toast(orOffline("page.loadError"));
  }
}
export const closeTrashColumns = () => set({ trashColumns: null });

/** A deleted column back in its collection with its values; the list is read again also when it could not be. */
export async function restoreTrashedColumn(c: TrashedColumn) {
  try {
    await agent.restoreColumn(c.type, c.id);
    toast(get().t("db.col.restored", { name: c.name }));
    await loadDataTypes();
  } catch (e) {
    toast(columnError(e));
  }
  await loadTrashColumns();
}

/** Who reads and writes each collection (F6): asked when a diagram opens. */
export async function loadDataUsage() {
  try {
    set({ dataUsage: await agent.dataUsage() });
  } catch {
    // the diagram shows without it
  }
}

/**
 * A relation drawn from one collection to another in a diagram (F6): a column of the first named as the second,
 * one record; the toast's «Deshacer» takes it out again.
 */
export async function addRelation(type: string, target: string): Promise<boolean> {
  const types = get().dataTypes ?? [];
  const from = types.find((x) => x.id === type);
  const to = types.find((x) => x.id === target);
  if (!from || !to) return false;
  let name = to.name;
  for (let n = 2; from.fields.some((f) => f.name.toLowerCase() === name.toLowerCase()); n++)
    name = `${to.name} ${n}`;
  try {
    const id = await agent.addRelation(type, { name, target });
    await afterMyData();
    toastUndo(get().t("data.related", { from: from.name, to: to.name }), () =>
      removeColumn(type, id, name),
    );
    return true;
  } catch (e) {
    toast(columnError(e));
    return false;
  }
}

/** A collection moved under another (`null`: the root), or a record to another collection. */
export async function moveInTree(
  what: { collection: string } | { row: string },
  to: string | null,
): Promise<boolean> {
  try {
    if ("collection" in what) await agent.moveCollection(what.collection, to);
    else if (to) await agent.moveRow(what.row, to);
    rowsChanged();
    await afterMyData();
    return true;
  } catch (e) {
    toast(treeError(e));
    return false;
  }
}

/** A record to another collection, from its row's «Mover a» (F10, `entities.move`); its toast's Undo takes it back. */
export async function moveRowTo(from: string, id: string, to: string) {
  const t = get().t;
  const name = get().dataTypes?.find((x) => x.id === to)?.name ?? "";
  const place = placeNow();
  let left: string[];
  try {
    left = await agent.moveRow(id, to);
  } catch (e) {
    return toast(treeError(e));
  }
  dropRows(from, [id]);
  rowsChanged(from);
  rowsChanged(to);
  void loadTree();
  toastUndo(
    left.length
      ? t("db.movedToLeft", { name, columns: left.join(", ") })
      : t("db.movedTo", { name }),
    () =>
      agent
        .moveRow(id, from)
        .then(() => {
          rowsChanged(from);
          rowsChanged(to);
          return Promise.all([loadRows(from), loadTree()]);
        })
        .catch(() => toast(t("tree.failed"))),
    place,
  );
}

/** A note's new title from the sidebar's menu (task 42): its record's title, then the tree again. */
export async function renameNote(type: string, id: string, title: string) {
  const def = get().dataTypes?.find((x) => x.id === type);
  if (!def || def.system || def.readOnly) return;
  await editRowValue(type, id, def.titleField, title);
  // «Recientes» keeps a note's title from when it was opened: this one says the new one.
  const recent = get().recent;
  if (recent.some((r) => r.kind === "row" && r.id === id)) {
    const next = recent.map((r) => (r.kind === "row" && r.id === id ? { ...r, title } : r));
    set({ recent: next });
    void keep(FILES.recent, { items: next });
  }
  await loadTree();
}

/** A note of the tree to the trash (its toast's Undo brings it back). */
export async function trashNote(type: string, id: string) {
  if (!(await deleteRow(type, id))) return;
  forgetRecent(id);
  void loadTree();
}

/** A new note in a collection: a record of it, opened as a page to write in. */
export async function newNoteIn(type: string) {
  if (await newByForm(type)) return;
  const row = await addRow(type);
  if (!row) return;
  void loadTree();
  await openRow(type, row.id);
}

/** Whether a collection's records with a note show in the tree (the account's choice, on every device). */
export async function setNotesInTree(type: string, notes: boolean) {
  const tree = get().tree;
  if (tree)
    set({
      tree: {
        ...tree,
        collections: tree.collections.map((c) => (c.id === type ? { ...c, notes } : c)),
      },
    });
  try {
    await agent.setNotesInTree(type, notes);
  } catch {
    toast(get().t("tree.failed"));
  }
  await loadTree();
}

/**
 * The quick forms being changed: how each is to be, how the server has it, and the last of its writes, which go one
 * after the other.
 */
type Quick = NonNullable<DataType["quick"]>;
const quickWrites = new Map<string, { quick: Quick; saved: Quick; sent: Promise<unknown> }>();
const withQuicks = (types: DataType[]) =>
  quickWrites.size
    ? types.map((d) => {
        const w = quickWrites.get(d.id);
        return w ? { ...d, quick: w.quick } : d;
      })
    : types;
/** «Formulario rápido» of a collection (D-177): what changes of it, on the screen at once. */
export async function setQuick(
  type: DataType,
  change: { on?: boolean; label?: string; skip?: string[] },
): Promise<boolean> {
  const { t } = get();
  const before = quickWrites.get(type.id);
  const was = before?.quick ?? type.quick;
  if (!was) return false;
  const quick = {
    ...was,
    ...(change.on === undefined ? {} : { on: change.on }),
    ...(change.label === undefined ? {} : { label: change.label }),
    ...(change.skip ? { asks: was.may?.filter((f) => !change.skip?.includes(f)) } : {}),
  };
  const put = (q: Quick) =>
    set({ dataTypes: get().dataTypes?.map((d) => (d.id === type.id ? { ...d, quick: q } : d)) });
  // A list asked for before this is saved does not say it: until its last write is in, this stands.
  const write = (before?.sent ?? Promise.resolve()).then(() => agent.setQuick(type.id, change));
  const mine = { quick, saved: before?.saved ?? was, sent: write.catch(() => undefined) };
  quickWrites.set(type.id, mine);
  const last = () => quickWrites.get(type.id) === mine && quickWrites.delete(type.id);
  put(quick);
  try {
    await write;
  } catch (e) {
    if (last()) put(mine.saved);
    toast((await notDone(e)) ?? t("quick.failed"));
    return false;
  }
  if (last()) await loadDataTypes();
  else {
    const next = quickWrites.get(type.id);
    if (next) next.saved = quick;
  }
  return true;
}

/**
 * A collection's roles given or taken away (docs/clases.md §6): `roles` names only what changes; the toast's
 * «Deshacer» puts back what it had of its own.
 */
export async function setRoles(type: DataType, edit: RolesEdit) {
  const t = get().t;
  const given = new Set(type.givenRoles ?? []);
  const { roles, ticks } = edit;
  const before: RolesEdit = {
    ...(roles && {
      roles: Object.fromEntries(
        Object.keys(roles).map((r) => [r, given.has(r) ? null : (type.roles?.[r] ?? null)]),
      ),
    }),
    ...(ticks && {
      ticks: {
        ...("all" in ticks ? { all: type.ticks?.all ?? null } : {}),
        ...("look" in ticks ? { look: type.ticks?.look ?? null } : {}),
      },
    }),
  };
  const made = typeof roles?.done === "object" && roles.done !== null;
  try {
    const now = await agent.setRoles(type.id, edit);
    await loadDataTypes();
    toastUndo(t("roles.changed"), async () => {
      try {
        await agent.setRoles(type.id, before);
        // The column made for it goes too, to the trash: a tick given meanwhile is not lost.
        if (made && now.done) await agent.removeColumn(type.id, now.done);
        await loadDataTypes();
      } catch (e) {
        toast(errorText(t, e));
      }
    });
  } catch (e) {
    toast(errorText(t, e));
  }
}

export async function loadDataTypes(): Promise<DataType[] | null> {
  // A collection's views changed here and not yet in the account stay as they are here (task 69).
  const withViews = (types: DataType[]) =>
    pendingViews.size
      ? types.map((x) => {
          const views = pendingViews.get(x.id);
          return views ? { ...x, rowUi: { ...x.rowUi, views } } : x;
        })
      : types;
  try {
    let fresh = await orKept(
      "types",
      (a) => a.dataTypes(),
      (kept) => !get().dataTypes && set({ dataTypes: withViews(kept) }),
    );
    // Boni's own records are not in the device's copy: those known here stay, and say themselves they cannot be read.
    if (isKept("types")) fresh = [...fresh, ...(get().dataTypes ?? []).filter((x) => x.system)];
    for (const type of viewsWere.keys()) if (!pendingViews.has(type)) viewsWere.delete(type);
    const dataTypes = withQuicks(withViews(fresh));
    set({ dataTypes });
    formsIn(dataTypes);
    sayLoaded("types", null);
    return dataTypes;
  } catch (e) {
    listsMissed = true;
    if (!get().dataTypes) sayLoaded("types", e);
    return get().dataTypes;
  }
}

/**
 * «Restaurar la de Boni» on a page made from one of Boni's templates: its blocks as the template has them again,
 * with Undo (in the toast and Ctrl+Z) bringing the user's back.
 */
export function restoreTemplate() {
  const page = get().page;
  const name = page?.spec.template;
  if (!page || !name) return;
  const before = page.spec;
  remember(page);
  putSpec(page, resolveTemplateLinks(templatePage(name).spec, get().pages ?? []));
  toast(get().t("system.restored", { name: page.title || get().t("page.untitled") }), {
    label: get().t("toast.undo"),
    run: () => {
      const now = get().page;
      if (now?.id === page.id) putSpec(now, before);
    },
  });
}
/** «Todas las páginas»: the whole tree, with what manages it. */
export const showAllPages = () => {
  set({ view: { kind: "allPages" }, panel: null });
  void loadDataTypes();
  void loadTree();
};
/** «Hoy»: it asks for its list by itself (TodayView.tsx). */
export const showToday = () => set({ view: { kind: "today" }, panel: null });
/** «Automatizaciones»: its views, as last left on this device. */
export const showAutomations = () => set({ view: { kind: "flows" }, panel: null });
/** «Paquetes», over «Automatizaciones»' list (AU-145): from its «⋯» and from «Buscar». */
export const showPackages = () => {
  const { view } = get();
  const there = view.kind === "flows" && view.automation === undefined;
  set({
    ...(phoneLayout() ? { tab: "pages" as const } : {}),
    ...(there ? {} : { view: { kind: "flows" as const }, panel: null }),
    packagesOpen: true,
  });
};
let runStarts = 0;
/** An automation's screen, on its «Ejecuciones» with `runs`, or on the cell `cell`. */
const automationView = (
  id: string | null,
  runs?: { run?: string; start?: boolean },
  cell?: CellName,
): View => ({
  kind: "flows",
  automation: id,
  ...(runs
    ? {
        runs: {
          ...(runs.run ? { run: runs.run } : {}),
          ...(runs.start ? { start: ++runStarts } : {}),
        },
      }
    : {}),
  ...(cell ? { cell } : {}),
});
/** An automation in its editor; null: «Nueva», the empty canvas, with nothing saved (AU-61). */
export const showAutomation = (
  id: string | null,
  runs?: { run?: string; start?: boolean },
  cell?: CellName,
) =>
  set({
    // On the phone it is seen in «Páginas», whichever tab it was opened from.
    ...(phoneLayout() ? { tab: "pages" as const } : {}),
    view: automationView(id, runs, cell),
    panel: null,
  });
let mapAsks = 0;
/**
 * «Ver en el mapa» of a row: an automation's that one, a row of «Mis datos» what it is (Boni's own
 * records are on no map), any other its collection.
 */
export function showMapOf(type: string, row: string) {
  if (type === SYS.automations.id) {
    // An automation not published yet is on no map (AU-47): the map opens and says so.
    return showMap(mapNodeOfRow(row));
  }
  if (type === SYS.data.id) {
    const id = dataRowTarget(row);
    if (!id) return showMap(null);
    const def = get().dataTypes?.find((x) => x.id === id);
    if (def?.system) return showMap(null);
    return def ? showMap(`col:${id}`) : showMap(`page:${id}`, { pages: true });
  }
  showMap(`col:${type}`);
}
/**
 * «Ver en el mapa» (docs/sistema.md §4.4; I-25): «Automatizaciones» on its map, with this in the centre (a map node's
 * id: `col:<collection>`, `auto:<id>`, `page:<id>`, `boni:chat`…); `pages`: with the pages shown while it is there (a
 * page); `run`: that run drawn on it, of `automation` when it is an automation's.
 */
export const showMap = (
  center: string | null,
  o: {
    pages?: boolean;
    run?: string;
    automation?: string;
    origin?: { title: string; origin: Origin };
  } = {},
) => {
  const s = get();
  // On the phone «Automatizaciones» lives in «Páginas»: the map opens there, and Back returns to where it was asked
  // from (a run's «Recorrido» in the Registro or the Bandeja, task 90).
  const away = phoneLayout() && s.tab !== "pages";
  set({
    ...(away ? { tab: "pages" as const } : {}),
    view: {
      kind: "flows",
      map: {
        center,
        ...(o.pages ? { pages: true } : {}),
        // A run drawn on it (§4.4, «una ejecución encima»): the way it went.
        ...(o.run ? { run: o.run } : {}),
        ...(o.automation ? { automation: o.automation } : {}),
        ...(o.origin ? { origin: o.origin } : {}),
        ...(away || (o.run && s.view.kind !== "flows")
          ? { back: { tab: s.tab, view: s.view } }
          : {}),
        n: ++mapAsks,
      },
    },
    panel: null,
    settingsOpen: false,
  });
};

/**
 * A run's «Recorrido» (task 90; decided 2026-11-06: with the map, a separate run view has no purpose): the
 * map with that run drawn on it, centred on where it belongs (its automation, the conversation, the reviewer, the Bandeja),
 * its words in its card. The Registro keeps the list of runs and each one's words.
 */
export const showRun = (run: string) => showMap(null, { run });
/** Back to where a run's «Recorrido» was asked from; false when the map was opened by itself. */
export function leaveRun(): boolean {
  const v = get().view;
  const back = v.kind === "flows" ? v.map?.back : undefined;
  if (back) set(back);
  return !!back;
}

/**
 * «¿De dónde viene?» of a record (docs/sistema.md §4.4): what an automation or the conversation proposed or wrote, on the map
 * with that run drawn on it and the way it came told in words; what someone wrote, said in a notice.
 */
export async function showOrigin(id: string, title: string) {
  const t = get().t;
  let o: Origin | null = null;
  try {
    o = await agentApi.origin(id);
  } catch (e) {
    return toast(errorText(t, e));
  }
  if (!o) return toast(t("origin.none"));
  if (o.run)
    return showMap(o.run.owner ?? (o.run.flow ? `auto:${o.run.flow}` : "boni:chat"), {
      run: o.run.id,
      origin: { title, origin: o },
    });
  const a = o.automation;
  if (a?.drawn)
    return showMap(`auto:${a.id}`, {
      run: a.run,
      automation: a.id,
      origin: { title, origin: o },
    });
  toast(originText(t, o));
}

/** Who wrote a record no run made, in words («Lo escribiste tú, en portatil, el 5 nov 12:10»). */
export function originText(t: T, o: Origin): string {
  const locale = localeOf(get().settings.language);
  const when = moment(o.at, locale);
  // Made from a stretch of what Boni records: that says more than who pressed.
  if (o.series)
    return t(o.series.id === "location" ? "origin.location" : "origin.series", {
      from: moment(o.series.from, locale),
      to: moment(o.series.to, locale),
    });
  // An automation's (one that the map does not have, not published now): it says which, whoever it writes as.
  if (o.automation) return t("origin.automation", { name: o.automation.name, when });
  if (o.by === "user")
    return o.device ? t("origin.user.on", { device: o.device, when }) : t("origin.user", { when });
  if (o.by === "assistant") return t("origin.assistant", { name: o.device ?? "", when });
  if (o.by === "guest") return t("origin.guest", { name: o.device ?? "", when });
  return t(`origin.${o.by}`, { when });
}

/**
 * The sidebar's folding, kept on this device: `sections` lists the folded sections, `branches` the unfolded
 * branches of the tree, `pages` the pages folded over their subpages. Flips `id` in its list, or sets it (`on`: in
 * the list).
 */
export function toggleFold(kind: keyof Fold, id: string, on?: boolean) {
  const cur = get().fold[kind];
  const want = on ?? !cur.includes(id);
  if (want === cur.includes(id)) return;
  const fold = { ...get().fold, [kind]: want ? [...cur, id] : cur.filter((x) => x !== id) };
  set({ fold });
  void keep(FILES.sidebar, fold);
}

/** What the window opened on by itself, by its `openKey`, until something else is opened (problems 373 and 447). */
let leftOn = "";
/** Which thing is open, whatever else its view says (where it was opened from, a title). */
const openKey = (v: State["view"]) =>
  v.kind === "row"
    ? `row:${v.id}`
    : v.kind === "page"
      ? `page:${v.id}`
      : v.kind === "collection"
        ? `collection:${v.type}`
        : v.kind;

/**
 * What is open shows lit in the sidebar's «Páginas» (decided 2026-10-30): the section unfolded, and the collections
 * above it, a record's own collection when its notes show there, and the pages above a page. Only when something else
 * is opened (or the tree arrives), so a branch folded by hand stays folded; what the window opens on as it was left
 * unfolds nothing (`leftOn`).
 */
function revealInTree() {
  const { view, tree, pages, dataTypes, fold } = get();
  const want: string[] = [];
  const above = new Set<string>();
  if (view.kind === "row" || view.kind === "collection") {
    const byId = new Map((tree?.collections ?? []).map((c) => [c.id, c]));
    let c = byId.get(view.type);
    if (!c && dataTypes?.some((x) => x.id === view.type && x.system)) want.push("boni");
    if (view.kind === "row" && c?.notes && tree?.notes.some((n) => n.id === view.id))
      want.push(c.id);
    for (let i = 0; c?.parent && i < 20; i++) {
      want.push(c.parent);
      c = byId.get(c.parent);
    }
  } else if (view.kind === "page") {
    if (pages?.some((p) => p.id === view.id && p.template)) want.push("boni");
    for (let at = pages?.find((p) => p.id === view.id)?.parent; at && !above.has(at); ) {
      above.add(at);
      at = pages?.find((p) => p.id === at)?.parent;
    }
  } else return;
  const branches = [...new Set([...fold.branches, ...want])];
  const sections = fold.sections.filter((x) => x !== "pages");
  const folded = fold.pages.filter((x) => !above.has(x));
  if (
    branches.length === fold.branches.length &&
    sections.length === fold.sections.length &&
    folded.length === fold.pages.length
  )
    return;
  const next = { sections, branches, pages: folded };
  set({ fold: next });
  void keep(FILES.sidebar, next);
}
useStore.subscribe((s, prev) => {
  // The open collection was deleted, here or elsewhere: up to her mother, or to all of them (problem 147).
  const { view } = s;
  if (view.kind === "collection" && s.dataTypes && s.dataTypes !== prev.dataTypes) {
    const was = prev.dataTypes?.find((x) => x.id === view.type);
    if (was && !s.dataTypes.some((x) => x.id === view.type)) {
      if (was.parent && s.dataTypes.some((x) => x.id === was.parent)) openCollection(was.parent);
      else showAllPages();
      return;
    }
  }
  const key = openKey(s.view);
  if (key !== leftOn) {
    if (key !== openKey(prev.view)) leftOn = "";
    if (key !== openKey(prev.view) || (s.tree && !prev.tree) || (s.pages && !prev.pages))
      revealInTree();
  }
  // Boni's filter lasts while its collection is on screen: going elsewhere takes it away. On the phone a record opens
  // over its list, where the computer has it beside: the way back finds the list as it was.
  const f = s.boniFilter;
  if (f && s.view !== prev.view) {
    const there = s.view.kind === "collection" && s.view.type === f.type;
    if (!there && !(s.view.kind === "row" && onPhone())) set({ boniFilter: null });
  }
});

/**
 * Boni's window as the device kept it (I-35): where it was, how (closed, floating, docked), the last conversation with
 * its turns, and the drafts. From then on each change is kept, a moment after the last (one write for a burst of
 * typing or a drag), and at once when the window goes.
 */
let keepingWindow = false;
let windowTimer: ReturnType<typeof setTimeout> | undefined;
async function restoreBoniWindow() {
  const k = readKept(await readJson<unknown>(store, FILES.boniWindow));
  const s = get();
  const now = {
    mode: s.boniWindow,
    place: s.boniPlace,
    conversation: s.conversationId,
    drafts: s.chatDrafts,
  };
  const r = restored(now, k, s.view.kind === "chat");
  set({
    boniWindow: r.mode,
    boniPlace: r.place,
    conversationId: r.conversation,
    chatDrafts: r.drafts,
    ...(r.mode === "right" && s.boniWindow === "closed" ? { inboxOpen: false } : {}),
  });
  keepingWindow = true;
  const id = get().conversationId;
  if (id && id === k.conversation && !s.conversationId) await loadTurns(id, true);
}
/** The bars as they are kept: with what waits to be sent and what did not arrive, which only this window has. */
const draftsToKeep = (s: State, which = notHere) =>
  withQueued(s.chatDrafts, [
    ...notArrived(s.conversationId, s.chat, which),
    ...Object.entries(s.chatsAway).flatMap(([id, chat]) => notArrived(id, chat, which)),
    ...s.chatQueue.map(waited),
  ]);
/** Not at the server as far as is known, or on its way there: closed now, nobody hears whether it arrives. */
const maybeNotHere = (e: ChatEntry) => notHere(e) || (!!e.sent && !e.result && !e.error);
// What was not heard of and is in its conversation after all leaves the bar, whichever of the two is read first.
useStore.subscribe((s, prev) => {
  if (s.chat === prev.chat && s.chatsAway === prev.chatsAway && s.chatDrafts === prev.chatDrafts)
    return;
  if (!Object.values(s.chatDrafts).some((d) => d.unheard)) return;
  const there = new Set(
    [s.chat, ...Object.values(s.chatsAway)]
      .flat()
      .flatMap((e) => (e.result?.run ? (e.sent ?? []) : [])),
  );
  const chatDrafts = withoutHeard(s.chatDrafts, (sent) => there.has(sent));
  if (chatDrafts !== s.chatDrafts) set({ chatDrafts });
});
function keepBoniWindow() {
  windowTimer = undefined;
  const s = get();
  void keep(
    FILES.boniWindow,
    toKept({
      mode: s.boniWindow,
      place: s.boniPlace,
      conversation: s.conversationId,
      // A message that waits is not sent yet: closed now, it comes back to the bar.
      drafts: draftsToKeep(s, maybeNotHere),
    }),
  );
}
function flushBoniWindow() {
  if (!windowTimer) return;
  clearTimeout(windowTimer);
  keepBoniWindow();
}
useStore.subscribe((s, prev) => {
  if (
    !keepingWindow ||
    (s.boniWindow === prev.boniWindow &&
      s.boniPlace === prev.boniPlace &&
      s.conversationId === prev.conversationId &&
      s.chatDrafts === prev.chatDrafts &&
      s.chat === prev.chat &&
      s.chatsAway === prev.chatsAway &&
      s.chatQueue === prev.chatQueue)
  )
    return;
  clearTimeout(windowTimer);
  windowTimer = setTimeout(keepBoniWindow, 300);
});

/** Something gone out of «Recientes». */
function forgetRecent(...ids: string[]) {
  const recent = get().recent.filter((r) => !ids.includes(r.id));
  if (recent.length === get().recent.length) return;
  set({ recent });
  void keep(FILES.recent, { items: recent });
}
/** What «Recientes» had before something was deleted, back once it is undone; what was opened since stays first. */
function recentBack(before: readonly Recent[]) {
  const now = get().recent;
  const back = before.filter((r) => !now.some((n) => n.kind === r.kind && n.id === r.id));
  if (!back.length) return;
  const recent = [...now, ...back].slice(0, RECENT_MAX);
  set({ recent });
  void keep(FILES.recent, { items: recent });
}

/** Something opened: first in «Recientes» (on this device). */
export function noteRecent(item: Recent) {
  const recent = [
    item,
    ...get().recent.filter((r) => !(r.kind === item.kind && r.id === item.id)),
  ].slice(0, RECENT_MAX);
  set({ recent });
  void keep(FILES.recent, { items: recent });
}
/** The title a row of «Recientes» has in `s`, where this device holds the row: open, in its table or in the tree. */
function rowTitleIn(s: State, r: Extract<Recent, { kind: "row" }>, where: "row" | "rows" | "tree") {
  const field = s.dataTypes?.find((x) => x.id === r.type)?.titleField ?? "";
  const v =
    where === "tree"
      ? s.tree?.notes.find((n) => n.id === r.id)?.title
      : (where === "row"
          ? s.row?.id === r.id && s.row
          : s.rows[r.type]?.rows.find((x) => x.id === r.id)) || undefined;
  return typeof v === "object" ? v.values[field] : v;
}
// A row renamed, wherever it was, is said by its new name there (problem 530).
useStore.subscribe((s, prev) => {
  const moved = (["row", "rows", "tree"] as const).filter((k) => s[k] !== prev[k]);
  if (!moved.length || !s.recent.some((r) => r.kind === "row")) return;
  const recent = s.recent.map((r) => {
    if (r.kind !== "row") return r;
    for (const k of moved) {
      const title = rowTitleIn(s, r, k);
      if (typeof title === "string" && title !== r.title && title !== rowTitleIn(prev, r, k))
        return { ...r, title };
    }
    return r;
  });
  if (recent.every((r, i) => r === s.recent[i])) return;
  set({ recent });
  void keep(FILES.recent, { items: recent });
});
/** What «Auditoría» shows: an actor's kind (`who`, a prefix) or one actor (`by`), a collection, a run. */
export interface AuditFilter {
  who?: string;
  by?: string;
  type?: string;
  run?: string;
}
export const showAudit = (filter: AuditFilter) => {
  set({ view: { kind: "audit", filter }, panel: null });
  void loadDataTypes();
};
/** The row whose page was just left for its collection: its view gives it the focus back, once (task 219). */
let rowLeft: string | null = null;
export const rowJustLeft = () => rowLeft;
export const forgetRowLeft = () => {
  rowLeft = null;
};
export const openCollection = (type: string) => {
  // «Automatizaciones» is a section of its own (its row in «Mis datos» opens it there).
  if (type === SYS.automations.id) return showAutomations();
  const from = get().view;
  rowLeft = from.kind === "row" && from.type === type ? from.id : null;
  set({ view: { kind: "collection", type }, panel: null });
  offlineCopy.opened(type);
  const name = get().dataTypes?.find((x) => x.id === type)?.name;
  if (name) noteRecent({ kind: "collection", id: type, title: name });
};

// ---------- a collection's views (task 69; decided 2026-11-05: Notion's views as tabs, with «+») ----------
function readActiveViews(): Record<string, string> {
  try {
    const v = JSON.parse(localStorage.getItem(ACTIVE_VIEWS) ?? "{}") as unknown;
    return v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(
          Object.entries(v as Record<string, unknown>).filter(
            (e): e is [string, string] => typeof e[1] === "string",
          ),
        )
      : {};
  } catch {
    return {};
  }
}
/** The first view of a collection that keeps none yet: its table, or what its page gives (`first`). */
const FIRST_VIEW = "v_inicio";
const saveTimers = new Map<string, ReturnType<typeof setTimeout>>();
const pendingViews = new Map<string, SavedView[]>();
/** What those were made from: the views as the account had them, for it to keep what another tab changed since. */
const viewsWere = new Map<string, SavedView[]>();
const putViews = (type: string, views: SavedView[]) =>
  set({
    dataTypes:
      get().dataTypes?.map((x) => (x.id === type ? { ...x, rowUi: { ...x.rowUi, views } } : x)) ??
      null,
  });
/**
 * A collection's views as they are now (`was`: before the change): here at once, in the account a moment later (one
 * request for a burst), which answers with them and those of other tabs (problem 89).
 */
function keepViews(type: string, was: SavedView[], views: SavedView[]) {
  putViews(type, views);
  if (!viewsWere.has(type)) viewsWere.set(type, was);
  pendingViews.set(type, views);
  clearTimeout(saveTimers.get(type));
  saveTimers.set(
    type,
    setTimeout(() => void sendViews(type), 300),
  );
}
const sendingViews = new Set<string>();
/**
 * One request at a time: the next one goes from what this one took, or a filter put on and taken off while it was on
 * its way would come back as if another tab had put it.
 */
async function sendViews(type: string): Promise<void> {
  const views = pendingViews.get(type);
  if (!views || sendingViews.has(type)) return;
  sendingViews.add(type);
  let more = false;
  try {
    const now = await agent.setRowUi(type, { views, was: viewsWere.get(type) ?? views });
    more = pendingViews.get(type) !== views;
    if (more) viewsWere.set(type, views);
    else {
      viewsWere.delete(type);
      if (now.length) putViews(type, now);
    }
  } catch (e) {
    // The next change goes from where these were made.
    more = pendingViews.get(type) !== views;
    toast(whyNot(e, "own"));
  }
  sendingViews.delete(type);
  if (more) return sendViews(type);
  pendingViews.delete(type);
}
/** Opens one of a collection's views on this device. */
export function chooseView(type: string, id: string) {
  const activeViews = { ...get().activeViews, [type]: id };
  set({ activeViews });
  try {
    localStorage.setItem(ACTIVE_VIEWS, JSON.stringify(activeViews));
  } catch {}
}
/** A view changed (its layout, filter, sort, columns…): kept with its id and its name, or the one given. */
export function changeView(
  type: string,
  views: SavedView[],
  id: string,
  v: DatabaseView,
  name?: string,
) {
  keepViews(
    type,
    views,
    views.map((x) => (x.id === id ? { ...v, id: x.id, name: name ?? x.name } : x)),
  );
}
const tooManyViews = () => toast(get().t("db.view.tooMany", { n: MAX_VIEWS }));
const newViewId = () => `v_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
/** «+»: a new view with this layout, named by it, opened. */
export function addView(type: string, views: SavedView[], view: DatabaseView, name: string) {
  if (views.length >= MAX_VIEWS) return tooManyViews();
  const id = newViewId();
  keepViews(type, views, [...views, { ...view, id, name }]);
  chooseView(type, id);
}
export function renameView(type: string, views: SavedView[], id: string, name: string) {
  const n = name.trim().slice(0, 60);
  if (n && n !== views.find((x) => x.id === id)?.name)
    keepViews(
      type,
      views,
      views.map((x) => (x.id === id ? { ...x, name: n } : x)),
    );
}
export function duplicateView(type: string, views: SavedView[], id: string, name: string) {
  const v = views.find((x) => x.id === id);
  if (!v) return;
  if (views.length >= MAX_VIEWS) return tooManyViews();
  const copy = { ...v, id: newViewId(), name };
  const at = views.indexOf(v) + 1;
  keepViews(type, views, [...views.slice(0, at), copy, ...views.slice(at)]);
  chooseView(type, copy.id);
}
/**
 * A collection's views for its page (task 69): those kept or its first, the one open, and what the head's tabs do. The
 * first one is named after its layout; a new one too; a copy says it is one.
 */
export function useViews(
  type: string,
  first: DatabaseView,
  /** More views a collection starts with besides the first («Automatizaciones»: its «Mapa»), each with its name. */
  more: readonly { view: DatabaseView; name: string }[] = [],
  /** A layout's name where the collection says it its own way («Automatizaciones»: the diagram is its «Mapa»). */
  layoutName?: (layout: DatabaseView["layout"]) => string | undefined,
) {
  const t = useStore((s) => s.t);
  const nameOf = (l: DatabaseView["layout"]) => layoutName?.(l) ?? t(`db.layouts.${l}`);
  const kept = useStore((s) => s.dataTypes?.find((x) => x.id === type)?.rowUi.views);
  const chosen = useStore((s) => s.activeViews[type]);
  const views: SavedView[] = kept?.length
    ? kept
    : [
        { ...first, id: FIRST_VIEW, name: nameOf(first.layout) },
        ...more.map((m, i) => ({ ...m.view, id: `${FIRST_VIEW}${i + 1}`, name: m.name })),
      ];
  const active = views.find((v) => v.id === chosen) ?? (views[0] as SavedView);
  return {
    view: active as DatabaseView,
    // A view still named after its layout takes the new one's name with it (Notion's).
    onView: (v: DatabaseView, name?: string) => {
      changeView(
        type,
        views,
        active.id,
        v,
        v.layout !== active.layout && active.name === nameOf(active.layout)
          ? (name ?? nameOf(v.layout))
          : undefined,
      );
      if (ruleGone(active.filter, v.filter)) filterGone(type, active.id, active.filter, v.filter);
    },
    control: {
      list: views,
      active: active.id,
      onSwitch: (id: string) => chooseView(type, id),
      onAdd: (view: DatabaseView, name?: string) => {
        const def = get().dataTypes?.find((x) => x.id === type);
        addView(type, views, asList(def, view), name ?? nameOf(view.layout));
      },
      onRename: (id: string, name: string) => renameView(type, views, id, name),
      onDuplicate: (id: string) =>
        duplicateView(
          type,
          views,
          id,
          t("db.view.copyOf", { name: views.find((v) => v.id === id)?.name ?? "" }),
        ),
      onDelete: (id: string) => deleteView(type, views, id, active.id),
      onMove: (id: string, to: string) => moveView(type, views, id, to),
    },
  };
}

/**
 * A rule that filtered was taken off: one waiting for its value is nothing to bring back, and one changed (another
 * field, its value emptied to write another) is still there.
 */
const ruleGone = (was: readonly FilterItem[] = [], left: readonly FilterItem[] = []) =>
  filterRulesOf(left).length < filterRulesOf(was).length &&
  filterRulesOf(liveRules(left)).length < filterRulesOf(liveRules(was)).length;
/** A view's filter, or a rule of it, taken off: «Deshacer» or Ctrl+Z puts it back in the view as it is by then. */
function filterGone(type: string, id: string, was?: FilterItem[], left?: FilterItem[]) {
  toastUndo(get().t("db.filterGone"), () => {
    const views = get().dataTypes?.find((x) => x.id === type)?.rowUi.views ?? [];
    const v = views.find((x) => x.id === id);
    if (v) changeView(type, views, id, { ...v, filter: filterBack(was, left, v.filter) });
  });
}

/** A view put in the place of another, the rest in their order (task 219); it stays the one open if it was. */
export function moveView(type: string, views: SavedView[], id: string, to: string) {
  const next = movedTo(views, id, to);
  if (next !== views) keepViews(type, views, next);
}

/**
 * A view gone (never the last one); if it was the one open, its neighbour opens. «Deshacer» puts it back where it was,
 * with its filter, its order and its columns, among the views as they are by then (task 219).
 */
export function deleteView(type: string, views: SavedView[], id: string, open: string) {
  const at = views.findIndex((x) => x.id === id);
  const gone = views[at];
  if (views.length <= 1 || !gone) return;
  const rest = views.filter((x) => x.id !== id);
  keepViews(type, views, rest);
  if (open === id) chooseView(type, (rest[Math.max(0, at - 1)] as SavedView).id);
  toastUndo(get().t("db.view.deleted", { name: gone.name }), () => {
    const now = get().dataTypes?.find((x) => x.id === type)?.rowUi.views ?? rest;
    if (now.some((x) => x.id === id)) return;
    if (now.length >= MAX_VIEWS) return tooManyViews();
    keepViews(type, now, [...now.slice(0, at), gone, ...now.slice(at)]);
    chooseView(type, id);
  });
}

/**
 * How much the models may see of a collection, the owner's choice (at once here, then on the server). A private one
 * is lowered only with `unlock`, which only the collection's own page sends, after he confirms.
 */
export async function changeProtection(
  type: string,
  /** Null: none of its own, as the rest or the collection it is in. */
  to: AiLevel | null,
  unlock = false,
  undoable = true,
) {
  const before = get().dataTypes;
  const one = before?.find((x) => x.id === type);
  const was = one?.level;
  const level = to ?? one?.rest ?? "visible";
  const put = (l: AiLevel, own: AiLevel | null | undefined) =>
    set({
      dataTypes:
        get().dataTypes?.map((x) =>
          x.id === type ? { ...x, level: l, ...(own !== undefined ? { own } : {}) } : x,
        ) ?? null,
    });
  put(level, to);
  try {
    await agent.setProtection(type, to, unlock);
    // Those inside follow it, and one inside another may stay more closed than was asked.
    void loadDataTypes();
    if (get().rows[SYS.data.id]) void loadRows(SYS.data.id);
    // Only from its notice, never by Ctrl+Z. Private, not even there: that is undone on its own page (A-04).
    if (was && was !== level && undoable) {
      const name = before?.find((x) => x.id === type)?.name ?? "";
      const said = { name, level: get().t(`ai.level.${level}`) };
      if (level === "private") toast(get().t("protect.changed.private", said));
      else
        toast(get().t("protect.changed", said), {
          label: get().t("toast.undo"),
          // One that had none of its own goes back to follow the rest, not to a level it did not have.
          run: () =>
            void changeProtection(type, one?.own === undefined ? was : one.own, false, false),
        });
    }
    return true;
  } catch (e) {
    if (was) put(was, one?.own);
    toast(
      e instanceof ApiError && e.code === "locked" ? get().t("protect.locked") : whyNot(e, "own"),
    );
    return false;
  }
}

/** Saves a rule of a collection's protection (or removes it), then reads the collections again. */
export async function saveRule(
  type: string,
  rule: { id?: string; filter: DatabaseFilter[]; level: AiLevel } | { id: string; remove: true },
  unlock = false,
) {
  try {
    if ("remove" in rule) await agent.removeRule(rule.id, unlock);
    else await agent.saveRule(type, rule, unlock);
    await loadDataTypes();
    return true;
  } catch (e) {
    toast(
      e instanceof ApiError && e.code === "locked" ? get().t("protect.locked") : whyNot(e, "own"),
    );
    return false;
  }
}

/** A ghost row (a pending proposal) accepted or rejected where it is shown; its collection and the inbox again. */
export async function decideGhost(type: string, proposal: string, accept: boolean) {
  if (accept) await acceptProposal(proposal);
  else await rejectProposal(proposal);
  await loadRows(type);
}

/** The collections a table shows: read whole, part by part. Elsewhere (the phone's lists) the first part is enough. */
const readWhole = new Set<string>();
/** The reading of each collection under way or stopped halfway; a newer one takes its place. */
const readings = new Map<string, Reading>();
/** The rows of a collection's first part, as the server gives them. */
const FIRST_PART = 2000;
/** So many parts after the first (10,000 rows with it); past them, «Cargar el resto» brings as many more (A-15). */
const PARTS = 4;

/** A collection's rows: resolved with the first part here. `whole`, and from then on, the rest come behind it. */
export async function loadRows(type: string, whole = false) {
  if (whole) readWhole.add(type);
  const mine = era;
  const was = readings.get(type);
  const reading = newReading(get().rows[type]?.rows);
  // Asked again with what this device keeps still on the screen: it goes on being that, with what was done in it.
  if (was?.kept !== undefined && get().rows[type]) {
    reading.kept = was.kept;
    for (const id of was.written) reading.written.add(id);
    for (const id of was.gone) reading.gone.add(id);
  }
  readings.set(type, reading);
  /** Shown from what this device keeps while the server's came (DT-52). */
  let meanwhile = reading.kept !== undefined;
  try {
    const { version, names, total, next, ...got } = await orKept(
      `rows:${type}`,
      (a) => a.dataRows(type),
      ({ version, names: _names, total, next, ...kept }) => {
        // Never older than what this window has seen of it.
        const seen = readVersions.get(type) ?? 0;
        if (get().rows[type] || readings.get(type) !== reading || seen > (version ?? 0)) return;
        const all = withTyped(kept.rows, type);
        const rows = readWhole.has(type) ? all : all.slice(0, FIRST_PART);
        for (const r of rows) reading.before.add(r.id);
        reading.kept = all.length;
        const n = all.length - rows.length;
        const left = n ? { n, next: null, loading: true } : undefined;
        meanwhile = true;
        set({ rows: { ...get().rows, [type]: { ...kept, rows, left } } });
        sayLoaded(`rows:${type}`, null);
      },
    );
    if (meanwhile) await cellLeft();
    // The rows here were read after the copy was last brought: they stay.
    if (
      isKept(`rows:${type}`) &&
      was &&
      get().rows[type] &&
      (readVersions.get(type) ?? 0) > (version ?? 0)
    )
      return void (readings.get(type) === reading && readings.set(type, was));
    const r = { ...got, rows: withTyped(got.rows, type) };
    partGot(r.rows, reading);
    // Asked again meanwhile: that answer is the one that counts.
    if (readings.get(type) !== reading) return;
    // What changes while the other parts come is asked for from this one on.
    readAt(type, version, names);
    const more = next !== null && readWhole.has(type);
    if (meanwhile) reading.kept = total;
    // Rows that were here and are not in this part stay while the rest come: a table never shrinks and grows again.
    const here = more || meanwhile ? get().rows[type] : undefined;
    const rows =
      meanwhile && !more
        ? overKept(here?.rows ?? [], r.rows, reading)
        : withPart(here?.rows ?? [], r.rows, reading);
    const titles = { ...here?.titles, ...r.titles };
    const columns = { ...here?.columns, ...r.columns };
    const left = next ? { n: Math.max(0, total - rows.length), next, loading: more } : undefined;
    set({ rows: { ...get().rows, [type]: { ...r, rows, titles, columns, left } } });
    sayLoaded(`rows:${type}`, null);
    if (more) void loadRest(type);
    else reading.kept = undefined;
  } catch (e) {
    // The server is there and does not give them: what this device kept is not what there is.
    if (meanwhile) await cellLeft();
    if (mine !== era) return;
    if (meanwhile && readings.get(type) === reading) {
      const { [type]: _, ...rest } = get().rows;
      set({ rows: rest });
    }
    // The rows it had stay, and what was missing of them can still be asked for.
    const cur = get().rows[type];
    if (was && cur?.left && readings.get(type) === reading) {
      readings.set(type, was);
      set({ rows: { ...get().rows, [type]: { ...cur, left: { ...cur.left, loading: false } } } });
    }
    if (!cur) sayLoaded(`rows:${type}`, e);
    // With nothing of it here, its table says it in its place (task 220).
    if (cur || !watched.has(type)) toast(orOffline("db.loadError"));
  }
  // A page's tables of the collection are asked again too (a proposal accepted, an Undo, a column copied).
  reloadTables(type);
}

/** The rows of a collection that are not here yet, part by part; stopped (no connection), it goes on from there. */
export async function loadRest(type: string) {
  const reading = readings.get(type);
  const left = get().rows[type]?.left;
  if (!reading || !left?.next) return;
  // Asked for once, it is kept whole: read again on the way back to it, a list never shrinks to its first part.
  readWhole.add(type);
  let next: string | null = left.next;
  // The parts not put on the screen yet: read again with every row here, they go at once at the end, since each one
  // paints the whole table again.
  let kept: Awaited<ReturnType<typeof agent.dataRows>>[] = [];
  const put = (how: "loading" | "stopped" | "whole") => {
    const cur = get().rows[type];
    if (!cur || readings.get(type) !== reading) return;
    const now = { ...cur, titles: { ...cur.titles }, columns: { ...cur.columns } };
    let total = reading.kept ?? cur.rows.length + (cur.left?.n ?? 0);
    for (const r of kept) {
      now.rows = withPart(now.rows, withTyped(r.rows), reading);
      Object.assign(now.titles, r.titles);
      Object.assign(now.columns, r.columns);
      total = r.total;
    }
    kept = [];
    // Those of the device's copy that no part brought may not be there any more: they count as missing (DT-52).
    if (how === "whole" || (how === "stopped" && reading.kept !== undefined))
      now.rows = whenWhole(now.rows, reading);
    // What is here from now on is the server's.
    if (how !== "loading") reading.kept = undefined;
    const n = Math.max(0, total - now.rows.length);
    now.left = how === "whole" ? undefined : { n, next, loading: how === "loading" };
    set({ rows: { ...get().rows, [type]: now } });
  };
  const ask = async (after?: string) => {
    const r = await agent.dataRows(type, after);
    partGot(r.rows, reading);
    kept.push(r);
    return r;
  };
  if (!left.loading) put("loading");
  try {
    for (let i = 1; next && i <= PARTS; i++) {
      const r = await ask(next);
      if (readings.get(type) !== reading) return;
      // A row changed elsewhere while they came is now among the first: they are read once more.
      if (!r.next && someMoved(reading, r.total)) await ask();
      next = r.next;
      if (next && left.n && i < PARTS) put("loading");
    }
    if (reading.kept !== undefined) await cellLeft();
    put(next ? "stopped" : "whole");
  } catch {
    // What is here stays, and the table says how many are missing, with «Cargar el resto».
    if (reading.kept !== undefined) await cellLeft();
    put("stopped");
  }
}

/** A page's table: its rows as the server picked them, and what it asked to get them (task 102). */
export interface PageTable {
  type: string;
  ask: string;
  filter: readonly FilterItem[];
  controls: readonly ControlBlock[];
  rows: DataRow[];
  titles: Record<string, string>;
  ghosts: DataRow[];
  columns: Record<string, SystemColumns>;
  total: number;
  /** The rows its rules pick that the server did not send (it sends the latest 2,000). */
  left?: RowsLeft;
  /** The rows added from it since it asks this: they stay, whatever its rules say, until what it asks changes. */
  added?: string[];
  /** Asking the server now; `got`, it has answered once (its rows are the table's, not «Cargando…»). */
  loading: boolean;
  got: boolean;
}

/** What a page's table asks: its collection and its rules as they filter now (the page's values in them). */
export const tableAsk = (
  source: string,
  filter: readonly FilterItem[] | undefined,
  controls: readonly ControlBlock[],
) => JSON.stringify([source, tableRules(filter, controls)]);

/** What was written and deleted here in a page's table since it shows what this device keeps (DT-52), by the table. */
const tableReadings = new Map<string, Reading>();
const tablesOf = (type: string) =>
  [...tableReadings].flatMap(([key, r]) => (get().tables[key]?.type === type ? [r] : []));

const putTable = (key: string, next: PageTable | ((t: PageTable) => PageTable)) => {
  const cur = get().tables[key];
  const t = typeof next === "function" ? (cur ? next(cur) : null) : next;
  if (t) set({ tables: { ...get().tables, [key]: t } });
};

/**
 * A page's table's rows, asked to the server with its rules and what the page's controls hold (it filters every
 * record of the collection, never the app: A-15). Asked again only when what it asks changes; while it does, the
 * rows it had stay, said as waiting (I-15). An answer to an older ask is dropped.
 */
export async function loadTableRows(
  key: string,
  source: string,
  filter: readonly FilterItem[] | undefined,
  controls: readonly ControlBlock[],
  again = false,
) {
  const ask = tableAsk(source, filter, controls);
  const cur = get().tables[key];
  if (cur?.ask === ask && !again) return;
  putTable(key, {
    ...(cur ?? { rows: [], titles: {}, ghosts: [], columns: {}, total: 0, got: false }),
    type: source,
    ask,
    filter: filter ?? [],
    controls,
    added: cur?.ask === ask ? cur.added : undefined,
    loading: true,
  } as PageTable);
  try {
    const { version, names, ...got } = await orKept(
      `table:${key}`,
      (a) => a.tableRows({ id: key, source, filter: filter ?? [] }, controls),
      ({ version, names: _names, ...kept }) => {
        const t = get().tables[key];
        if (!t || t.ask !== ask || t.got || (readVersions.get(source) ?? 0) > (version ?? 0))
          return;
        const rows = withTyped(kept.rows);
        tableReadings.set(key, newReading(rows));
        putTable(key, { ...t, ...kept, rows, got: true });
        sayLoaded(`table:${key}`, null);
      },
    );
    const since = tableReadings.get(key);
    if (since) await cellLeft();
    readAt(source, version, names);
    const r = { ...got, rows: withTyped(got.rows) };
    const missing = got.total - got.rows.length;
    const left = missing > 0 ? { n: missing, next: null, loading: false } : undefined;
    putTable(key, (t) => {
      if (t.ask !== ask) return t;
      if (since) r.rows = overKept(t.rows, r.rows, since);
      const kept = t.rows.filter(
        (x) => t.added?.includes(x.id) && !r.rows.some((y) => y.id === x.id),
      );
      return { ...t, ...r, left, rows: [...kept, ...r.rows], loading: false, got: true };
    });
    sayLoaded(`table:${key}`, null);
    if (get().tables[key]?.ask === ask) tableReadings.delete(key);
  } catch (e) {
    // The server is there and does not give them: what this device kept is not what there is (DT-52).
    if (tableReadings.has(key)) await cellLeft();
    const kept = get().tables[key]?.ask === ask && tableReadings.delete(key);
    putTable(key, (t) =>
      t.ask === ask ? { ...t, loading: false, ...(kept ? { rows: [], got: false } : {}) } : t,
    );
    if (get().tables[key]?.got) toast(orOffline("db.loadError"));
    else sayLoaded(`table:${key}`, e);
  }
}

/** Every page's table of a collection asked again, as it asked last. */
function reloadTables(type: string) {
  for (const [key, t] of Object.entries(get().tables))
    if (t.type === type) void loadTableRows(key, t.type, t.filter, t.controls, true);
}

/** A row of a collection, from its loaded rows or a page's table that has it. */
const rowOf = (type: string, id: string): DataRow | undefined =>
  get().rows[type]?.rows.find((r) => r.id === id) ??
  Object.values(get().tables)
    .find((t) => t.type === type && t.rows.some((r) => r.id === id))
    ?.rows.find((r) => r.id === id);

/** The collection of a row that is open or loaded here; undefined, not known. */
/** What was written in a row shown in `type`, with its columns as they are on the screen. */
const asSeen = (type: string, w: RowWrite) =>
  seenAs(
    w,
    get().dataTypes?.find((x) => x.id === type),
  );
const typeOfRow = (id: string): string | undefined => {
  const { row, rows, tables } = get();
  const open = row?.id === id ? row.type : undefined;
  return (
    open ??
    Object.keys(rows).find((type) => rows[type]?.rows.some((r) => r.id === id)) ??
    Object.values(tables).find((t) => t.rows.some((r) => r.id === id))?.type
  );
};

/** Rows gone from a collection: out of its loaded rows and of every page's table of it. */
const dropRows = (type: string, gone: readonly string[]) => {
  for (const id of gone) for (const r of [readings.get(type), ...tablesOf(type)]) r?.gone.add(id);
  const now = get().rows[type];
  const tables = Object.fromEntries(
    Object.entries(get().tables).map(([k, t]) =>
      t.type === type ? [k, { ...t, rows: t.rows.filter((r) => !gone.includes(r.id)) }] : [k, t],
    ),
  );
  set({
    tables,
    ...(now
      ? {
          rows: {
            ...get().rows,
            [type]: { ...now, rows: now.rows.filter((r) => !gone.includes(r.id)) },
          },
        }
      : {}),
  });
};

/** Back from the trash: an answer on its way that has it is right. */
const isBack = (id: string) => {
  for (const r of [...readings.values(), ...tableReadings.values()]) r.gone.delete(id);
};

const putRow = (type: string, row: DataRow) => {
  isBack(row.id);
  for (const r of [readings.get(type), ...tablesOf(type)]) r?.written.add(row.id);
  // A page's table of the collection takes it too: a new row first; the table's rules, read in the app over what
  // it holds, leave out one that does not match (as before, with the rows of the whole collection).
  const put = (rows: DataRow[]) =>
    rows.some((r) => r.id === row.id)
      ? rows.map((r) => (r.id === row.id ? row : r))
      : [row, ...rows];
  const tables = Object.fromEntries(
    Object.entries(get().tables).map(([k, t]) =>
      t.type === type ? [k, { ...t, rows: put(t.rows) }] : [k, t],
    ),
  );
  const cur = get().rows[type];
  set({
    tables,
    ...(cur ? { rows: { ...get().rows, [type]: { ...cur, rows: put(cur.rows) } } } : {}),
  });
};

/**
 * Boni's own records (calls to models, its activity): read only, so nothing here changes or opens them. «Mis datos»
 * is the one Boni's collection a person changes (its rows are his collections and pages).
 */
const readOnly = (type: string) => {
  const def = get().dataTypes?.find((x) => x.id === type);
  return def?.system === true && !def.editable;
};
const MY_DATA = SYS.data.id;
/** Boni's own collections a person changes: their rows are what they stand for (a collection, a page, a flow). */
const OWN = (type: string) => type === MY_DATA || type === SYS.automations.id;

/**
 * After a change in «Mis datos»: what it changed shows everywhere (the sidebar's tree and pages, the collections) and
 * its rows again (a mother renamed is her daughters' «Padre» too).
 */
const afterMyData = () =>
  Promise.all([loadDataTypes(), loadTree(), loadPages(), loadRows(SYS.data.id)]).catch(
    () => undefined,
  );
/** Why a change in «Mis datos» was refused, in words; the general one for the rest. */
const myDataError = (e: unknown) => whyNot(e, "own");

/**
 * A value changed, for Ctrl+Z where it was: the one it had goes back over the one it was given, with what went with it
 * (an end with its start).
 */
const cellStep = (
  type: string,
  id: string,
  field: string,
  had: (field: string) => DataValue,
  now: Record<string, DataValue>,
) => {
  const was = Object.fromEntries(Object.keys(now).map((f) => [f, had(f)]));
  const put = (to: Record<string, DataValue>, over: Record<string, DataValue>) =>
    editRowValue(type, id, field, to[field] ?? null, over[field] ?? null, to, over);
  // A collection's level: undone, it is again without one of its own if it had none, not with the one it showed (D-134).
  const at = type === MY_DATA && field === SYS.data.level ? dataRowTarget(id) : null;
  const own = at ? get().dataTypes?.find((x) => x.id === at)?.own : undefined;
  return addStep(placeNow(), {
    undo: () => (at && own !== undefined ? changeProtection(at, own, false, false) : put(was, now)),
    redo: () => put(now, was),
    value: true,
  });
};

/**
 * A cell changed in a view: at once here, then on the server (its answer is the truth). `from`: the value its editor
 * started from, when it is not the one on the screen now; the server writes only over it (task 211), and a cell that
 * changed elsewhere shows its new value with what was typed kept in the notice (`holdChanged`).
 */
export async function editCell(
  type: string,
  id: string,
  field: string,
  value: DataValue,
  from?: DataValue,
  /** Undone or done again (Ctrl+Z), no new change: all it puts back, as it was. */
  again?: Record<string, DataValue>,
  /** One day of a repeated event, and he said it is for that one. */
  alone = false,
) {
  const knew = get().dataTypes ?? [];
  const def = knew.find((x) => x.id === type);
  if (readOnly(type) || (def && !fieldEditable(def, field))) return;
  const before = rowOf(type, id);
  if (!before) return;
  // A page or a collection keeps the name it had: left empty, no server takes it (task 219: it said to try again).
  if (type === MY_DATA && field === SYS.data.title && !String(value ?? "").trim())
    return toast(get().t("tree.nameNeeded"));
  const start = from !== undefined ? from : (before.values[field] ?? null);
  // A start takes its end with it, and an end before its start is not taken (task 222).
  const values =
    again ??
    (def
      ? withItsEnd(def, { ...before.values, [field]: start }, field, value, deviceZone())
      : { [field]: value });
  if (!values) {
    openRowBack(id, field, value, start);
    toast(get().t("inbox.endBeforeStart"));
    return;
  }
  const had = (f: string) => (f === field ? start : (before.values[f] ?? null));
  if (!again && !alone && asksSeries(type, before, Object.keys(values))) {
    if (await changeOfSeries(type, before, field, values, had))
      await editCell(type, id, field, value, start, undefined, true);
    return;
  }
  const forget = again ? undefined : cellStep(type, id, field, had, values);
  const was = OWN(type)
    ? undefined
    : Object.fromEntries(Object.keys(values).map((f) => [f, [had(f)]]));
  putRow(type, { ...before, values: { ...before.values, ...values } });
  openRowTakes(id, values);
  try {
    const saved = (await sendWrite(
      asSeen(type, rowWrite(id, values, undefined, Date.now(), was)),
    )) as DataRow | undefined;
    // What was typed meanwhile and is on its way stays on the screen.
    if (saved) putRow(type, overRow(before.type ? { ...saved, type: before.type } : saved, unsent));
    if (type === MY_DATA) await afterMyData();
    if (type === MY_DATA && field === SYS.data.mother && !again) {
      // As the diagram says it (task 223): where it is now, with «Deshacer».
      const t = get().t;
      const nameOf = (r: DataValue) =>
        String(
          (typeof r === "string" && rowOf(MY_DATA, r)?.values[SYS.data.title]) ||
            t("page.untitled"),
        );
      const name = nameOf(id);
      toast(
        value
          ? t("data.movedInto", { name, into: nameOf(value) })
          : t("data.movedOut", { name, from: nameOf(start) }),
        {
          label: t("toast.undo"),
          run: () => {
            forget?.();
            // Moved again since, here or in another tab: that place stays.
            const now = rowOf(type, id);
            if (now && (now.values[field] ?? null) !== (value ?? null))
              return toast(t("data.movedSince", { name }));
            void editCell(type, id, field, start, value, { [field]: start });
          },
        },
      );
    }
  } catch (e) {
    if (unreached(e) || (isGone(e) && !OWN(type))) return;
    forget?.();
    putRow(type, before);
    for (const [f, v] of Object.entries(values)) openRowBack(id, f, v, had(f));
    if (!OWN(type) && (await holdColumns(id, { [field]: value }, e, knew))) return;
    toast(OWN(type) ? myDataError(e) : whyNot(e, "row"));
  }
}

/** `null` for what the server says is not there; any other failure is thrown: it says nothing of the thing (problem 164). */
const orGone = (e: unknown): null => {
  if (e instanceof ApiError && e.status === 404) return null;
  throw e;
};
/**
 * The file a row holds (a file block names the row): its bytes' hash and its name; null when it is gone. When it could
 * not be asked, it throws.
 */
export async function fileOfRow(id: string): Promise<{ sha: string; name: string } | null> {
  const row = await agent.dataRow(id).catch(orGone);
  if (!row?.type) return null;
  if (!get().dataTypes && !(await loadDataTypes())) throw new OfflineError("the collections");
  const def = get().dataTypes?.find((x) => x.id === row.type);
  const field = def?.fields.find((f) => f.type === "file");
  const sha = field ? row.values[field.id] : undefined;
  if (typeof sha !== "string") return null;
  const title = def ? row.values[def.titleField] : undefined;
  return { sha, name: typeof title === "string" ? title : "" };
}
/** An image of the user's to paint in a note's text (a data: address); null when it cannot be shown in place. */
export const fileInline = (sha: string) => agent.fileInline(sha).catch(orGone);

/** An attachment of a row, opened where the host can (the desktop app: with the system's app). */
export async function openFile(sha256: string, name: string) {
  const r = (await hostRef.openFile?.(sha256, name)) ?? "error";
  if (r === "shown") toast(get().t("db.fileShown"));
  else if (r !== "opened") toast(get().t(r === "offline" ? "db.fileOffline" : "db.fileError"));
}

/** A record's title for a filter that names it, when its collection's rows are not on the screen. */
export async function loadRecordTitle(id: string, again = false) {
  const s = get();
  if (
    !again &&
    (s.recordTitles[id] || Object.values(s.rows).some((r) => r.rows.some((x) => x.id === id)))
  )
    return;
  const row = await orKept(`title:${id}`, (a) => a.dataRow(id)).catch(() => null);
  const field = get().dataTypes?.find((d) => d.id === row?.type)?.titleField;
  const title = field && row?.values[field];
  if (typeof title === "string" && title)
    set((now) => ({ recordTitles: { ...now.recordTitles, [id]: title } }));
}

/** Ctrl+Z after «Nuevo»: the row goes to the trash, and Ctrl+Shift+Z brings it back. */
const addedStep = (type: string, id: string, place: string) =>
  addStep(place, {
    undo: () =>
      removeRow(type, id)
        .then(() => {
          forgetRecent(id);
          dropRows(type, [id]);
          rowsChanged(type);
          void loadTree();
        })
        .catch((e) => toast(whyNot(e, "row"))),
    redo: () =>
      bringRowBack(id)
        .then(() => {
          rowsChanged(type);
          return Promise.all([loadRows(type), loadTree()]);
        })
        .catch((e) => toast(whyNot(e, "row"))),
  });

// ---------- a row made or deleted without network (docs/datos.md §11.6, offline/made.ts) ----------

/** Whether rows of `type` are made and deleted here also without network: his own collections, on a device with a copy. */
const keepsRows = (type: string) =>
  !OWN(type) &&
  offlineCopy.makes() &&
  !!hostRef.changeMade &&
  get().dataTypes?.some((x) => x.id === type && !x.system) === true;

/** It waits on this device: said the first time, as what is typed. */
function madeLater() {
  if (!unreachable) toast(get().t("save.offline"));
  unreachable = true;
  wasOut = true;
}

/** A new row is on the screen this long (ms) after it was asked for, whether or not the server has answered. */
const ROW_WAITS_MS = 500;
/**
 * A new row: with its id from the start and on this device before it is sent, so that with no answer it stays and is
 * made once all the same (DT-47).
 */
async function makeRow(type: string, values: Record<string, DataValue>): Promise<DataRow | null> {
  const e = keepsRows(type) ? madeHere.add(type, values) : null;
  if (!e) return agent.createRow(type, values);
  if (!get().lost)
    try {
      const sending = madeHere.send(e.id);
      const late = Symbol();
      const row = await Promise.race([
        sending,
        new Promise<typeof late>((ok) => setTimeout(ok, ROW_WAITS_MS, late)),
      ]);
      if (row === late) {
        const waits = madeHere.row(e.id);
        // Shown as it waits (task 353): what becomes of it is said as of any other that waits.
        if (waits) {
          sending.catch((no) => {
            if (!unreached(no)) return void sendUnsent();
            madeLater();
            // The network may be back since it left: then nothing else would send it before the next minute.
            void reach.settled().then(() => {
              if (!get().lost) void sendUnsent();
            });
          });
          return rowOfMade(waits);
        }
      }
      // Gone from the list with no answer here: another window sent it.
      return (await sending) ?? (await agent.dataRow(e.id));
    } catch (no) {
      if (!unreached(no)) {
        madeHere.forget(e.id);
        // A server that went back to one of before since the copy last asked: as with it, on the server alone.
        const old = isGone(no) && !(await agent.offlineCan().catch(() => ["id"])).includes("id");
        if (old) return agent.createRow(type, values);
        throw no;
      }
    }
  madeLater();
  return rowOfMade(madeHere.row(e.id) ?? e);
}

/** The rows made and deleted here before the server said it had them, for «Deshacer»: they may be nowhere else. */
const neverSent = new Map<string, NewRow>();
/** The name of the last deletion of each row from here (D-119): what «Deshacer» takes back. */
const dropNames = new Map<string, string>();
/** A row to the trash; out of reach, it leaves the screens and goes when the server is there (DT-48). */
async function removeRow(type: string, id: string): Promise<void> {
  await madeHere.settled(id);
  let no: unknown = null;
  const entry = newId();
  if (!madeHere.row(id)) {
    const keeps = keepsRows(type);
    if (!keeps || !get().lost)
      try {
        dropNames.set(id, entry);
        return await agent.deleteRow(id, keeps ? entry : undefined);
      } catch (e) {
        if (!keeps || !unreached(e)) throw e;
        no = e;
      }
  }
  await removeLater(type, id, entry, no);
  if (!get().lost && !unreachable) void sendUnsent();
  else madeLater();
}
/** That deletion, called `entry`, waits on this device; `no`: why it did not go now, if it was sent. */
async function removeLater(type: string, id: string, entry: string, no: unknown): Promise<void> {
  dropNames.set(id, entry);
  const made = madeHere.row(id);
  const at = (await offlineCopy.point(id)) ?? (made ? { seen: 0, mark: "", own: [] } : null);
  const what = { type: made?.type ?? type, title: titleHere(type, id), entry };
  if (!at || !madeHere.delete(id, what, at)) throw no ?? new OfflineError("not kept");
  // The server may have it: «Deshacer» has to ask it for the row back.
  if (mayHaveArrived(no)) madeHere.wasSent(id);
  // Answered while that was being read: a change of this device's all the same.
  void offlineCopy.point(id).then((now) => now && madeHere.own(id, now.own));
  if (made) neverSent.set(id, made);
}
/** Back from the trash, or from among what waits to be deleted. */
async function bringRowBack(id: string): Promise<void> {
  if (!(await madeHere.undelete(id))) {
    const drop = madeHere.gone(id);
    const made = drop?.row ?? neverSent.get(id);
    // Sent, with no answer: whether or not the server had deleted it, it is there now, and if that request is still on
    // its way it does nothing when it comes (D-119).
    if (!made || made.tried)
      await broughtBack(agent.restoreRow(id, drop?.entry ?? dropNames.get(id)));
    // Made here, it goes again as it is: whole if it never got there, or what of it did not.
    const kept = made ? madeHere.again(made) : !madeHere.gone(id) || madeHere.forget(id);
    if (!kept) throw new OfflineError("not kept");
  }
  neverSent.delete(id);
  dropNames.delete(id);
  isBack(id);
  if (!get().lost) void sendUnsent();
}

/** A new row of a collection. `table`: the page's table it was added from, which keeps it on the screen (109). */
export async function addRow(type: string, values: Record<string, DataValue> = {}, table?: string) {
  if (readOnly(type)) return null;
  const place = placeNow();
  try {
    const row = await makeRow(type, values);
    if (row && table) putTable(table, (t) => ({ ...t, added: [...(t.added ?? []), row.id] }));
    if (row) putRow(type, row);
    rowsChanged(type);
    if (row && type !== MY_DATA) addedStep(type, row.id, place);
    if (type === MY_DATA) await afterMyData();
    return row;
  } catch (e) {
    toast((await notDone(e)) ?? (OWN(type) ? myDataError(e) : whyNot(e, "row")));
    return null;
  }
}
/**
 * «Nuevo» in a collection whose records a form of the server makes (D-144): that form, with what the row would start
 * with (`values`) and the names of the records in it (`titles`). False where a new row is an empty one: the caller
 * makes it. A form of it with something typed in it already stays as it is.
 */
export async function newByForm(
  type: string,
  values: Record<string, DataValue> = {},
  titles: Readonly<Record<string, string>> = {},
): Promise<boolean> {
  // Asked for from the tree, the collections may not be here yet.
  if (!get().dataTypes) await loadDataTypes();
  const def = get().dataTypes?.find((x) => x.id === type);
  const id = def?.form;
  if (!def || !id) return false;
  const typed = () => {
    const { panel, panelEdited } = get();
    return panel?.kind === "screen" && panel.id === id && panelEdited;
  };
  if (typed()) return true;
  const screen =
    get().screens[id] ??
    (await loadScreen(id).catch(async (e) => {
      // Never an empty row instead: what is written in it would be kept with the wrong sign.
      toast((await notDone(e)) ?? whyNot(e, "row"));
      return null;
    }));
  const form = formOf(screen);
  if (!form || typed()) return true;
  const { options, recordTitles } = get();
  const start = formStart(form, def, values, options, (x) => titles[x] || recordTitles[x]);
  openScreen(id, Object.keys(start).length ? start : undefined);
  return true;
}
/**
 * «Duplicar» of a row's menu (390): another one with its values and its text, its name said as a copy;
 * with Undo. `shown`: the collection whose table it was asked in, a mother's when it is a daughter's row.
 */
export async function duplicateRow(type: string, id: string, title: string, shown = type) {
  const t = get().t;
  const place = placeNow();
  // The text being written on its page goes with it.
  await flushRowBody();
  try {
    const row = await agent.copyRow(type, id, title && t("db.view.copyOf", { name: title }));
    if (!row) return;
    putRow(type, row);
    if (shown !== type) void loadRows(shown);
    rowsChanged(type);
    void loadTree();
    toastUndo(
      t("db.duplicated"),
      () =>
        removeRow(type, row.id)
          .then(() => {
            forgetRecent(row.id);
            for (const x of new Set([type, shown])) dropRows(x, [row.id]);
            rowsChanged(type);
            void loadTree();
          })
          .catch((e) => toast(whyNot(e, "row"))),
      place,
    );
  } catch (e) {
    toast((await notDone(e)) ?? whyNot(e, "row"));
  }
}
/**
 * What this device cannot keep for later (a browser, a server of before, a file, a duplicate): out of reach, that and
 * that nothing was done (problem 294). A request that got lost with the server there may have been done: that is not
 * said of it.
 */
const notDone = async (e: unknown): Promise<string | null> => {
  if (e instanceof TimeoutError) return errorText(get().t, e);
  if (!(e instanceof OfflineError)) return null;
  // Its failure has just asked whether the server is there: the answer, or two seconds at most.
  if (!isOffline(get()))
    await Promise.race([reach.settled(), new Promise((ok) => setTimeout(ok, 2000))]);
  return isOffline(get()) ? noneDone(e) : null;
};

/**
 * A row just made that its view does not show, or made on the phone: its page, the caret in its title and its empty days
 * in sight to fill them (327).
 */
export async function openNewRow(type: string, id: string, known?: DataRow) {
  set({ rowNew: id });
  await openRow(type, id, known, true);
  if (get().view.kind === "row") set({ pageFocus: { title: true } });
}
/** The same of a row that its table does not show: beside it (task 231). */
export async function openNewRowBeside(type: string, id: string) {
  set({ rowNew: id });
  await openRowBeside(type, id);
  const { side, view } = get();
  if (side?.id === id && side.row) set({ pageFocus: { title: true, beside: true } });
  else if (view.kind === "row" && view.id === id) set({ pageFocus: { title: true } });
}

/** Whether files can be added to this collection (it keeps them as rows, and this device can send one). */
export const takesFiles = (type: string) =>
  canAttach() && holdsFiles(get().dataTypes?.find((x) => x.id === type));

/** Whether a new row of this collection is a file chosen: it takes them, and all of its rows are files. */
async function newIsFile(type: string): Promise<boolean> {
  if (!takesFiles(type)) return false;
  // Asked for here when no table has them: `loadRows` leaves nothing behind when another reading takes its place.
  const rows =
    get().rows[type]?.rows ??
    Object.values(get().tables).find((x) => x.type === type && x.got)?.rows ??
    (await agent.dataRows(type).catch(() => null))?.rows;
  if (!rows) {
    toast(orOffline("db.loadError"));
    return false;
  }
  return rowsAreFiles(get().dataTypes?.find((x) => x.id === type)?.titleField ?? "", rows);
}

/** The chooser on screen, held until it answers (one closed without choosing never does). */
let chooser: HTMLInputElement | null = null;
/**
 * «Nuevo» in a collection whose rows are files: the system's chooser (the phone's own on Android), several files at
 * once; each chosen is a row already filled, with `values`. Closed without choosing, nothing is made. False where a
 * new row is not a file: the caller makes it.
 */
export async function newFiles(
  type: string,
  values: Record<string, DataValue> = {},
): Promise<boolean> {
  if (!(await newIsFile(type))) return false;
  if (hostRef.chooseFiles) {
    void addFilesTo(type, await hostRef.chooseFiles(), values);
    return true;
  }
  openChooser(
    (files) =>
      void addFilesTo(
        type,
        files.flatMap((f) => outgoing(f) ?? []),
        values,
      ),
  );
  return true;
}
/** The system's chooser, opened by the owner's own click (I-32), for the page to have the files; `accept`: which. */
function openChooser(then: (files: File[]) => void, accept = "") {
  const input = document.createElement("input");
  chooser = input;
  input.type = "file";
  input.multiple = true;
  input.accept = accept;
  input.onchange = () => {
    chooser = null;
    then([...(input.files ?? [])]);
  };
  chooser.showPicker();
}
/**
 * Files added to a collection (task 213): each goes up streamed, one after another in the order given, and is a row
 * of it the moment the server has it; one that cannot go in says why in its line, and the rest go on.
 */
export async function addFilesTo(
  type: string,
  files: readonly Outgoing[],
  values: Record<string, DataValue> = {},
) {
  if (!files.length) return;
  const change = (f: (l: readonly Upload[]) => readonly Upload[]) =>
    set((s) => ({ tableUploads: withUploads(s.tableUploads, type, f) }));
  const put = (key: string, u: Partial<Upload>) =>
    change((l) => l.map((x) => (x.key === key ? { ...x, ...u } : x)));
  const going = files.map((file) => ({ file, u: added(`t${++uploadKeys}`, file) }));
  // What failed before is let go when more are added: most often, the same ones again.
  change((l) => [...l.filter((x) => x.state === "uploading"), ...going.map((g) => g.u)]);
  const place = uploadPlace(type, values);
  for (const { file, u } of going) {
    if (u.state !== "uploading") continue;
    let shown = 0;
    const end = addedEnd(
      await sendUp(
        file,
        (sent) => {
          const now = Date.now();
          if (now - shown < 120) return;
          shown = now;
          put(u.key, { sent });
        },
        place,
      ).catch(() => ({ error: "offline" as const })),
    );
    if ("why" in end) {
      put(u.key, { state: end.why === "too-big" ? "too-big" : "failed", why: end.why });
      continue;
    }
    change((l) => l.filter((x) => x.key !== u.key));
    putRow(type, end.row);
    rowsChanged(type);
  }
}
/** Takes the line of a file that could not be added off its table. */
export const forgetAdded = (type: string, key: string) =>
  set((s) => ({
    tableUploads: withUploads(s.tableUploads, type, (l) => l.filter((u) => u.key !== key)),
  }));

/** Whether a collection's rows, or its daughters', hold files. */
function filesUnder(type: string): boolean {
  const all = get().dataTypes ?? [];
  const under = (id: string | undefined, seen = 0): boolean =>
    id === type || (!!id && seen < 20 && under(all.find((x) => x.id === id)?.parent, seen + 1));
  return all.some((x) => x.fields.some((f) => f.type === "file") && under(x.id));
}
/**
 * Files that pages show are asked about before they go (problem 9): how many pages, and the owner's word. True to go
 * on: they are no files, no page shows them, or he said so.
 */
async function mayDeleteFiles(type: string, ids: string[]): Promise<boolean> {
  if (!get().dataTypes) await loadDataTypes();
  if (!filesUnder(type)) return true;
  let pages = 0;
  try {
    // What was just put in the open page or note counts too.
    await Promise.all([flushPage(), flushRowBody()]);
    pages = await agent.fileUses(ids);
  } catch (e) {
    // A server that does not count them yet deletes as it did; one out of reach would not delete either.
    if (e instanceof ApiError && e.status === 404) return true;
    toast((await notDone(e)) ?? whyNot(e, "row"));
    return false;
  }
  if (!pages) return true;
  get().fileUse?.answer(false);
  return new Promise((done) =>
    set({
      fileUse: {
        files: ids.length,
        pages,
        answer: (remove) => {
          set({ fileUse: null });
          done(remove);
        },
      },
    }),
  );
}

/**
 * Several rows to the trash at once (a table's selection), with one Undo for all of them. False when none went (the
 * owner kept files his pages show, or it failed).
 */
export async function deleteRows(
  type: string,
  ids: string[],
  quiet = false,
  /** Once nothing else is asked, before they go (the phone leaves the row's page). */
  going?: () => void,
): Promise<boolean> {
  if (readOnly(type) || !ids.length) return false;
  // One day of a repeated event: which ones go (D-143). What Boni takes back of its own asks nothing.
  const days = new Map(ids.map((id) => [id, dayOpened(id)]));
  const its = quiet ? [] : await repeatedOf(type, ids);
  const scope = its.length ? await askSeries("delete", type, its, ids.length, days) : null;
  if (its.length && !scope) return false;
  if (!(await mayDeleteFiles(type, ids))) return false;
  going?.();
  const series = scope && (scope !== "this" || its.some((r) => repeatsHere(type, r) === "one"));
  const t = get().t;
  // What was typed in the open one goes first, to come back with it.
  const v = get().view;
  const beside = get().side;
  if ((v.kind === "row" && ids.includes(v.id)) || (beside && ids.includes(beside.id)))
    await flushRowBody();
  const asked = placeNow();
  const was = get().rows[type]?.rows ?? [];
  const gone: string[] = [];
  // It is said by its name (task 225, problem 521), as the editor's «Eliminar» says an automation's (task 222).
  const name = titleHere(type, ids[0] as string);
  // Several at once, each lot off the screen as it goes; Boni's own one by one (a mother goes after her daughters).
  const lot = OWN(type) ? 1 : 10;
  let failed = "";
  let done: SeriesHere | null = null;
  const from = get().view;
  if (series) {
    const of = ids.map((id) => ({ id, ...(days.get(id) ? { day: days.get(id) } : {}) }));
    try {
      done = await sendSeries(type, { of, scope });
      gone.push(...done.gone);
    } catch (e) {
      toast(await seriesNot(type, e, from));
      return false;
    }
  }
  for (let i = 0; i < ids.length && !failed && !series; i += lot) {
    const now = ids.slice(i, i + lot);
    const done = await Promise.allSettled(
      // One in the trash already, sent there from another tab, goes from here too.
      now.map((id) => (OWN(type) ? agent.deleteRow(id) : broughtBack(removeRow(type, id)))),
    );
    const went = now.filter((_, k) => done[k]?.status === "fulfilled");
    gone.push(...went);
    if (ids.length > lot) dropRows(type, went);
    const no = done.find((d) => d.status === "rejected")?.reason;
    if (no) failed = (await notDone(no)) ?? (OWN(type) ? myDataError(no) : whyNot(no, "row"));
  }
  if (!gone.length && !done) {
    toast(failed);
    return false;
  }
  // What went is no longer in «Recientes» (a collection's or a page's row, what it stands for); undone, it is again.
  const recent = get().recent;
  const shownAs = (id: string) => (type === MY_DATA ? (dataRowTarget(id) ?? id) : id);
  forgetRecent(...gone.map(shownAs));
  if (type === MY_DATA) void afterMyData();
  dropRows(type, gone);
  set({ trail: withoutRows(get().trail, gone), ahead: withoutRows(get().ahead, gone) });
  // Deleted from its own page: its collection, or where it was opened from (problem 311).
  const at = get().view;
  const open = at.kind === "row" && gone.includes(at.id) ? at : null;
  if (open) leaveRow(open);
  const wasBeside = beside && gone.includes(beside.id) && get().side?.id === beside.id;
  if (wasBeside) closePanel();
  if (done) void seriesShown(type, from);
  else rowsChanged(type);
  void loadTree();
  // From its own page, the place left for: Ctrl+Z is pressed there now.
  const place = open ? placeNow() : asked;
  const back = async (ids: string[]) => {
    const left: string[] = [];
    const again: string[] = [];
    let why: unknown = null;
    const from = get().view;
    if (done)
      try {
        await done.undo();
        for (const id of ids) isBack(id);
        void seriesShown(type, from);
      } catch (e) {
        // Out of reach it can be asked for again; changed since, it is said once.
        if (unreached(e)) addStep(place, { undo: () => back(ids) });
        toast(e instanceof ApiError && e.status === 409 ? t("log.cannotUndo") : whyNot(e, "row"));
        return;
      }
    for (let i = 0; i < ids.length && !done; i += lot) {
      const now = ids.slice(i, i + lot);
      const done = await Promise.allSettled(now.map((id) => bringRowBack(id)));
      for (const [k, d] of done.entries()) {
        if (d.status === "fulfilled") continue;
        left.push(now[k] as string);
        // Why the ones that can come back did not, before what is gone for good.
        if (!isPurged(d.reason)) again.push(now[k] as string);
        if (!why || (isPurged(why) && !isPurged(d.reason))) why = d.reason;
      }
    }
    if (left.length) toast(whyNot(why, "row"));
    // What did not come back can be asked for again; deleted for good, it is said once and the keys go on to the
    // change before it (task 244).
    if (again.length) addStep(place, { undo: () => back(again) });
    if (left.length === ids.length && !done) return;
    // In one read in parts, where they were on the screen: the parts are put together with what is there.
    const cur = get().rows[type];
    if (cur && was.length > FIRST_PART) {
      const came = ids.filter((id) => !left.includes(id));
      set({ rows: { ...get().rows, [type]: { ...cur, rows: backInPlace(cur.rows, was, came) } } });
    }
    rowsChanged(type);
    const still = left.map(shownAs);
    recentBack(recent.filter((r) => !still.includes(r.id)));
    if (type === MY_DATA) await afterMyData();
    else await Promise.all([loadRows(type), loadTree()]);
    if (open && !left.includes(open.id)) await openRow(open.type, open.id);
    if (wasBeside && !left.includes(beside.id) && !get().panel && placeNow() === place)
      await openRowBeside(beside.type, beside.id);
  };
  // One notice at a time: what stays is said in the same one, with why.
  const said = failed
    ? `${t("db.deletedSome", { n: gone.length, of: ids.length })} ${failed}`
    : scope && scope !== "this"
      ? t(
          ids.length > 1
            ? "series.deletedSeveral"
            : scope === "all"
              ? "series.deleted"
              : "series.deletedFrom",
        )
      : ids.length === 1
        ? type === SYS.automations.id && name
          ? t("auto.removed", { name })
          : t("db.deleted", { title: name || t("page.untitled") })
        : t("db.deletedN", { n: series ? ids.length : gone.length });
  if (!quiet || failed) toastUndo(said, () => back(gone), place);
  return true;
}

/** The title of row `id` where this device has it: open, in its collection or in a page's table. */
function titleHere(type: string, id: string): string {
  const { row, rows, tables, dataTypes } = get();
  const at =
    (row?.id === id ? row : null) ??
    rows[type]?.rows.find((r) => r.id === id) ??
    Object.values(tables)
      .find((x) => x.type === type && x.rows.some((r) => r.id === id))
      ?.rows.find((r) => r.id === id);
  const field = dataTypes?.find((x) => x.id === type)?.titleField;
  const title = field ? at?.values[field] : null;
  return typeof title === "string" ? title.trim() : "";
}

// ---------- what the phone's «+» made, left with nothing written (task 225, problem 358) ----------
type Made =
  | { kind: "page"; id: string }
  | { kind: "row"; id: string; type: string; first: DataRow };
/** The page or row the phone's «+» made in this visit; none once it is left. */
let madeByPlus: { it: Made; sent: Promise<unknown> } | null = null;
const onScreen = (it: Made, v: View) => v.kind === it.kind && v.id === it.id;
/** «+» › «Página» on the phone. */
export function newPageByPlus() {
  const sent = newPage();
  const v = get().view;
  if (v.kind === "page") madeByPlus = { it: { kind: "page", id: v.id }, sent };
}
/** A row «+» just made on the phone, open with the caret in its title. */
export async function openRowByPlus(type: string, row: DataRow) {
  const it: Made = { kind: "row", id: row.id, type, first: row };
  const { view } = get();
  // Gone elsewhere while the server made it: he is not taken away from there, and no empty row is left (task 332).
  if (view.kind !== "collection" || view.type !== type) return dropIfEmpty(it, Promise.resolve());
  await openNewRow(type, row.id, row);
  if (onScreen(it, get().view)) madeByPlus = { it, sent: Promise.resolve() };
}
useStore.subscribe((s, prev) => {
  if ((s.view === prev.view && s.tab === prev.tab) || !madeByPlus) return;
  const { it, sent } = madeByPlus;
  // The same page with the id the server gave it.
  if (s.view.kind === "page" && sameMadePage(it.id, s.view.id)) {
    madeByPlus = { it: { kind: "page", id: s.view.id }, sent };
    return;
  }
  if (s.tab === prev.tab && onScreen(it, s.view)) return;
  madeByPlus = null;
  void dropIfEmpty(it, sent);
});
/**
 * To the trash, by the way of any other, only if it is as it was made in the server's copy too, and nothing of it is
 * on its way, kept or failed: what the person wrote is never what goes.
 */
async function dropIfEmpty(it: Made, sent: Promise<unknown>) {
  try {
    await sent;
    // What a field saves as it goes off the screen is among the unsent by then.
    await new Promise((ok) => setTimeout(ok));
    await (it.kind === "page" ? pageSaved(it.id) : flushRowBody());
    const kept = () =>
      unsent.some((w) => w.id === it.id) ||
      get().held.some((h) => h.id === it.id) ||
      hasUnread(it.id) ||
      onScreen(it, get().view);
    if (kept()) return;
    if (!(await stillEmpty(it))) {
      // Another tab may have written it: the list says so.
      if (it.kind === "page") await loadPages();
      return;
    }
    if (kept()) return;
    if (it.kind === "page") await deletePage(it.id, true);
    else await deleteRows(it.type, [it.id], true);
    forgetRecent(it.id);
  } catch {
    // It cannot be asked: it stays.
  }
}
async function stillEmpty(it: Made): Promise<boolean> {
  if (it.kind === "page") {
    if (get().pages?.some((p) => p.parent === it.id) || get().pageChats[it.id]) return false;
    const page = await agent.page(it.id);
    return (
      !!page &&
      !page.unreadable &&
      !page.title.trim() &&
      !page.icon &&
      page.spec.blocks.every((b) => b.type === "text" && !b.text)
    );
  }
  if (get().longNotes[it.id] !== undefined) return false;
  const made = madeHere.row(it.id);
  const row = made ? rowOfMade(made) : await agent.dataRow(it.id);
  return !!row && !row.body?.trim() && same(filled(row.values), filled(it.first.values));
}
/** A row's values that say something. */
const filled = (values: DataRow["values"]) =>
  Object.fromEntries(
    Object.entries(values).filter(
      ([, v]) => v !== null && v !== "" && !(Array.isArray(v) && !v.length),
    ),
  );

/** A row's page left because the row is in the trash: where it was opened from, else its collection. */
function leaveRow(v: Extract<View, { kind: "row" }>) {
  const page = get().page;
  if (v.from === "page" && page) void openPage(page.id);
  else if (v.from === "allPages") showAllPages();
  else if (v.from === "today") showToday();
  else if (v.type) openCollection(v.type);
  else showStart();
}

export const deleteRow = (type: string, id: string, going?: () => void) =>
  deleteRows(type, [id], false, going);

// ---------- one day of a repeated event (task 390, D-143; core/series.ts) ----------

/** How `row`, of a table of `type`, repeats; null: it does not, and nothing is asked. */
function repeatsHere(type: string, row: DataRow): "each" | "one" | null {
  if (OWN(type)) return null;
  const its = get().rows[type];
  const kinds = kindsOf(get().dataTypes ?? []);
  return repeating(kinds, row.type ?? type, row, its && !its.left ? its.rows : undefined);
}
/** Which day was opened of a series kept in one record («Hoy»). */
const dayOpened = (id: string): string | undefined => {
  const { view } = get();
  return view.kind === "row" && view.id === id ? view.day : undefined;
};
/** Row `id` as it is on the screen; read, when its events may repeat and it is not here. */
async function rowToAsk(type: string, id: string): Promise<DataRow | null> {
  const here = rowOf(type, id) ?? openedRow(id);
  if (here || OWN(type) || !get().dataTypes?.find((x) => x.id === type)?.repeats) return here;
  return orKept(null, (a) => a.dataRow(id)).catch(() => null);
}
async function repeatedOf(type: string, ids: readonly string[]): Promise<DataRow[]> {
  const rows = await Promise.all(ids.map((id) => rowToAsk(type, id)));
  return rows.flatMap((r) => (r && repeatsHere(type, r) ? [r] : []));
}

/**
 * Which ones it is for, asked as Boni Calendar does; null: it was let go. `its`: of the `n`, those that repeat; `days`:
 * the day opened of each, the same that is sent.
 */
function askSeries(
  kind: "edit" | "delete",
  type: string,
  its: readonly DataRow[],
  n: number,
  days: ReadonlyMap<string, string | undefined>,
): Promise<Scope | null> {
  const [one] = its;
  const def = get().dataTypes?.find((x) => x.id === (one?.type ?? type));
  const alone = n === 1 && one && def?.repeats;
  const first = alone ? recordDay(alone, one.values) : null;
  const day = alone ? (days.get(one.id) ?? (first === null ? null : dayToIso(first))) : null;
  const title = alone ? String(one.values[def.titleField] ?? "") : "";
  const past = kind === "delete" && its.some((r) => repeatsHere(type, r) === "each");
  get().seriesAsk?.answer(null);
  return new Promise((done) =>
    set({
      seriesAsk: {
        kind,
        n,
        past,
        title,
        day,
        answer: (scope) => {
          set({ seriesAsk: null });
          done(scope);
        },
      },
    }),
  );
}

/** What a change of a series did, here or on the server. */
interface SeriesHere {
  gone: string[];
  made: string[];
  /** How many events it reached. */
  n: number;
  undo: () => Promise<unknown>;
}
interface SeriesPart {
  of: { id: string; day?: string | undefined }[];
  scope: Scope;
  values?: Record<string, DataValue>;
  /** What each of `values` was written over. */
  was?: Record<string, DataValue[]>;
}
/**
 * Done on the server, all of it at once; out of its reach, on this device, each row as any that is changed or deleted
 * here (DT-47, DT-48). Its answer lost, it is asked again by its name before anything else.
 */
async function sendSeries(type: string, part: SeriesPart): Promise<SeriesHere> {
  const ids = part.of.map((x) => x.id);
  // What was written in them a moment ago is there first.
  await Promise.all(
    ids.flatMap((id): Promise<unknown>[] => [madeHere.settled(id), ...(rowSaves.get(id) ?? [])]),
  );
  const { of, ...what } = part;
  const ask: SeriesAsked = { ...what, rows: of, entry: newId(), make: entityId("e") };
  const keeps = keepsRows(type);
  let no: unknown = null;
  if (!keeps || !(get().lost || ids.some((id) => madeHere.row(id)))) {
    for (const again of [false, true]) {
      try {
        const r = await agent.changeSeries(ask, deviceZone());
        return { ...r, undo: async () => agent.undoHand(r.undo, true) };
      } catch (e) {
        if (!unanswered(e)) throw e;
        no = e;
      }
      await reach.settled();
      if (again || get().lost) break;
    }
    if (!keeps || !get().lost) throw no;
  }
  return seriesLater(ask, no);
}

/** The rows of the collections whose events repeat one to a record, as this device has them, and those asked about. */
async function seriesRows(kinds: ReturnType<typeof kindsOf>, ids: readonly string[]) {
  const all = new Map<string, SeriesRecord>();
  const take = (type: string, r: DataRow) => {
    if (!r.type || !all.has(r.id))
      all.set(r.id, { id: r.id, type: r.type ?? type, values: r.values });
  };
  for (const id of ids) {
    const r = await keptAgent.dataRow(id);
    if (r?.type) take(r.type, r);
  }
  if ([...all.values()].some((r) => repeating(kinds, r.type, r as DataRow) === "each"))
    for (const [type, k] of Object.entries(kinds))
      for (let after: string | undefined, more = !!k.series; more; ) {
        const part = await keptAgent.dataRows(type, after);
        for (const r of part.rows) take(type, r);
        after = part.next ?? undefined;
        more = !!after;
      }
  return all;
}
/** `ask` done on this device, worked out as the server does; `no`: why it was not done there, if it was sent. */
async function seriesLater(ask: SeriesAsked, no: unknown): Promise<SeriesHere> {
  const kinds = kindsOf(get().dataTypes ?? []);
  const { scope, values, entry } = ask;
  const all = await seriesRows(
    kinds,
    ask.rows.map((r) => r.id),
  );
  const records = [...all.values()];
  const of = ask.rows.map(({ id, day }) => ({ id, ...(day ? { day: isoToDay(day) ?? 0 } : {}) }));
  const [tz, now] = [deviceZone(), Date.now()];
  let make: string | null = ask.make;
  const nextId = () => {
    const id = make ?? entityId("e");
    make = null;
    return id;
  };
  const ctx = { newId: nextId, now, today: todayIn(tz, now), tz };
  const done: SeriesDone = changeRecords(
    kinds,
    records,
    { of, scope, ...(values ? { values } : {}) },
    ctx,
  );
  const [one] = ask.rows;
  const columns = (id: string | undefined) =>
    get().dataTypes?.find((x) => x.id === all.get(id ?? "")?.type);
  for (const s of done.set) s.values = inColumns(columns(one?.id), columns(s.id), s.values);
  // One in another collection may have no place for it.
  done.set = done.set.filter((s) => Object.keys(s.values).length);
  const n = done.gone.length + done.set.length + done.made.length;
  if (!n) throw new ApiError(409, "changed", "changed");
  const last = scope === "this" ? new Set<string>() : lastKnown(kinds, records, done);
  const typeOf = (id: string) => (all.get(id) as SeriesRecord).type;
  const back: (() => unknown)[] = [];
  const undo = async () => {
    // One by one: what fails can be asked for again, and it goes on from there.
    for (let f = back.at(-1); f; f = back.at(-1)) {
      await f();
      back.pop();
    }
    goesLater();
  };
  try {
    for (const m of done.made) {
      const from = all.get(m.from);
      if (!from) continue;
      const row = filled({ ...(from.values as DataRow["values"]), ...m.values });
      const { body } = (await keptAgent.dataRow(m.from)) ?? {};
      if (!madeHere.add(from.type, row, body, m.id)) throw new OfflineError("not kept");
      back.push(() => removeRow(from.type, m.id).then(() => dropRows(from.type, [m.id])));
    }
    for (const s of done.set) {
      const r = all.get(s.id);
      if (!r) continue;
      const had = Object.fromEntries(
        Object.keys(s.values).map((f) => [f, (r.values[f] ?? null) as DataValue]),
      );
      rowLater(r, s.values, had, last.has(s.id));
      back.push(() =>
        rowLater({ ...r, values: { ...r.values, ...s.values } }, had, s.values, last.has(s.id)),
      );
    }
    // Off the screen together: there may be years of them, and each takes a moment to be kept as deleted.
    for (const type of new Set(done.gone.map(typeOf)))
      dropRows(
        type,
        done.gone.filter((id) => typeOf(id) === type),
      );
    for (const id of done.gone) {
      await removeLater(typeOf(id), id, `${entry}:${id}${last.has(id) ? LAST_KNOWN : ""}`, no);
      back.push(() => bringRowBack(id));
    }
  } catch (e) {
    await undo();
    await Promise.all([...new Set(done.gone.map(typeOf))].map((type) => loadRows(type)));
    throw e;
  }
  goesLater();
  return { gone: done.gone, made: done.made.map((m) => m.id), n, undo };
}
/** What was just left waiting on this device goes, or is said to wait. */
function goesLater() {
  keepUnsent();
  if (!get().lost && !unreachable) void sendUnsent();
  else madeLater();
}
/** `values` written in a row over `had`, to go with what waits; `last`: `LAST_KNOWN`. */
function rowLater(
  r: SeriesRecord,
  values: Record<string, DataValue>,
  had: Record<string, DataValue>,
  last = false,
) {
  const was = Object.fromEntries(Object.entries(had).map(([f, v]) => [f, [v]]));
  if (!madeHere.edit(r.id, values)) {
    const w = asSeen(r.type, rowWrite(r.id, values, undefined, Date.now(), was));
    unsent = merged(unsent, lateWrite(named(w, () => newId() + (last ? LAST_KNOWN : ""))));
  }
  const row = { id: r.id, values: { ...(r.values as DataRow["values"]), ...values } };
  rowEverywhere({ ...row, updated: Date.now() }, Object.keys(values));
}

/** After a change of a series: what shows any of its events is read again. `from`: what was open when it was asked. */
async function seriesShown(type: string, from: View) {
  // The day opened of one in a single record may be another record now, or none: from here on it is its next one. One
  // opened while the answer came is the one the person is looking at, and stays.
  const { view: open } = get();
  if (open === from && open.kind === "row" && open.day) set({ view: { ...open, day: undefined } });
  // One of them may be in another collection than the one on the screen.
  rowsChanged();
  await Promise.all([loadRows(type), loadTree()]);
  const { view, side } = get();
  for (const v of [view.kind === "row" ? view : null, side])
    if (v?.type) void rowAgain(v.type, v.id);
}
/** Why it was not done, in words. */
async function seriesNot(type: string, e: unknown, from: View): Promise<string> {
  if (!(e instanceof ApiError && e.code === "changed"))
    return (await notDone(e)) ?? whyNot(e, "row");
  void seriesShown(type, from);
  return get().t("series.moved");
}

/** Whether a change of these fields of `row` is asked about: its box and its rule are that one's alone. */
function asksSeries(type: string, row: DataRow, fields: readonly string[]): boolean {
  const { repeats } = get().dataTypes?.find((x) => x.id === (row.type ?? type)) ?? {};
  return !!repeats && sharedChange(repeats, fields) && repeatsHere(type, row) !== null;
}
/** The last value whose change was answered to be for that day alone, `<row>/<field>`: it goes on as any other. */
let onlyThat = "";
const aloneHere = (id: string, field: string) => {
  const it = onlyThat === `${id}/${field}`;
  if (it) onlyThat = "";
  return it;
};
/**
 * `values` were written in a day of a repeated event, `row`: they show, and which ones they are for is asked. True: for
 * that one, a row of its own, which changes as any other; false: it was let go, or it is done here.
 */
async function changeOfSeries(
  type: string,
  row: DataRow,
  field: string,
  values: Record<string, DataValue>,
  had: (field: string) => DataValue,
): Promise<boolean> {
  const { id } = row;
  const fields = Object.keys(values);
  const was = Object.fromEntries(fields.map((f) => [f, had(f)]));
  const [place, day] = [placeNow(), dayOpened(id)];
  const shown = (now: Record<string, DataValue>, over: Record<string, DataValue>) => {
    const here = rowOf(type, id);
    // Changed elsewhere meanwhile, that is what it shows.
    const its = fields.filter((f) => same(here?.values[f] ?? null, over[f] ?? null));
    if (here) putRow(type, { ...here, values: { ...here.values, ...picked(now, its) } });
    for (const f of fields) openRowBack(id, f, over[f] ?? null, now[f] ?? null);
  };
  // Put back where it was (a card in its own column), nothing is changed.
  if (same(values, was)) return false;
  shown(values, was);
  const scope = await askSeries("edit", type, [row], 1, new Map([[id, day]]));
  const one = repeatsHere(type, row) === "one";
  if (!scope || (scope === "this" && !one)) {
    shown(was, values);
    if (scope) onlyThat = `${id}/${field}`;
    return scope !== null;
  }
  const over = Object.fromEntries(fields.map((f) => [f, [had(f)]]));
  let done: SeriesHere;
  const from = get().view;
  try {
    done = await sendSeries(type, {
      of: [{ id, ...(day ? { day } : {}) }],
      scope,
      values,
      was: over,
    });
  } catch (e) {
    shown(was, values);
    const changed = changedIn(e);
    if (changed) {
      const w = rowWrite(id, values, undefined, Date.now(), over);
      showChanged(w, changed, w.at, leaving(w));
    } else if (
      !(await holdColumns(id, { [field]: values[field] ?? null }, e, get().dataTypes ?? []))
    )
      toast(await seriesNot(type, e, from));
    return false;
  }
  // Its record goes on with the others: what was written is in another now.
  if (one && done.made.length) shown(was, values);
  await seriesShown(type, from);
  const name = get()
    .dataTypes?.find((x) => x.id === (row.type ?? type))
    ?.fields.find((f) => f.id === field)?.name;
  const t = get().t;
  const back = async () => {
    const from = get().view;
    try {
      await done.undo();
    } catch (e) {
      if (unreached(e)) addStep(place, { undo: back });
      toast(e instanceof ApiError && e.status === 409 ? t("log.cannotUndo") : whyNot(e, "row"));
    }
    await seriesShown(type, from);
  };
  toastUndo(
    // Of one in a single record, how many it reached is not known: it may have no end.
    one || done.n < 2
      ? t("row.changed", { name: name ?? "" })
      : t("series.changed", { name: name ?? "", n: done.n }),
    back,
    place,
  );
  return false;
}

/**
 * A record opened from another app (Boni Calendar's "Abrir en Boni", by its id), as its page. Its place shows it
 * loading at once (task 169: the page that was open stayed until the record came, as if the link had done nothing);
 * when it cannot open, what was open comes back.
 */
export async function openNoteAt(id: string, day?: string) {
  // On the phone the page shows in Boni's tab (not over the capture form).
  set({ openedNote: id, row: null, rowDoc: null, tab: "boni" });
  // Not logged in yet (Boni Calendar's peek, the first time): it opens once the login is done.
  if (!configured(get().settings)) return;
  // His tab changed first: not a screen he was on.
  through = placeKey(screenOf(get(), onPhone()));
  const before = get().view;
  // What was typed where the owner was goes first (its write is under way before anything else is read).
  flushPage();
  const flushed = flushRowBody();
  const loading: View =
    before.kind === "row" && !before.type && before.id === id && before.day === day
      ? before
      : {
          kind: "row",
          type: "",
          id,
          ...(day ? { day } : {}),
        };
  set({ view: loading, related: null, panel: null, rowHistory: false });
  through = null;
  const back = () => {
    if (get().view !== loading) return;
    if (before.kind === "row" && before.type)
      void openRow(before.type, before.id, undefined, false, undefined, before.day);
    else if (before.kind === "page") void openPage(before.id);
    else set({ view: before.kind === "row" ? { kind: "home" } : before });
  };
  try {
    await flushed;
    const row = await orKept(
      `row:${id}`,
      (a) => a.dataRow(id),
      // Of which collection it is: opened as any other row, which shows it the same way.
      (kept) =>
        kept?.type &&
        get().view === loading &&
        void openRow(kept.type, id, undefined, false, before),
    );
    // Something else was opened meanwhile: it stays.
    if (get().view !== loading) return;
    if (row?.type) {
      await openRow(row.type, id, row);
      // A record that does not open as a page (a collection's of the system): what was open comes back.
      return back();
    }
    back();
    toast(get().t("note.notFound"));
  } catch (e) {
    // It was opened from what this device keeps, and says itself what there is of it.
    if (get().view !== loading) return;
    back();
    if (e instanceof NotHereError) toast(get().t("offline.notHere"));
    else
      toast(get().t(e instanceof ApiError && e.status === 404 ? "note.notFound" : "note.offline"));
  }
}

/** What came of opening a mention `[[Título]]` (task 110): opened, none of that title, several to choose, offline. */
export type MentionFound =
  | { kind: "opened" }
  | { kind: "none" }
  | ({ kind: "many" } & TitledFound)
  | { kind: "offline" };

/**
 * What was asked of the titles the notes opened here mention, known with no network too: the record that had each, or
 * `null` for one that may be of two.
 */
const namedBefore = new Map<string, Named | null>();
/** What the record a mention names is called now, when it is no longer what the mention says. */
export const namedNow = (title: string): string | undefined => namedBefore.get(title)?.title;
/** Asks what the records that had these titles are called now (task 341); `made`: what the answer was made of. */
export async function askNamed(titles: readonly string[]): Promise<NamedFound> {
  const mine = era;
  const got = await agent.dataNamed(titles);
  if (mine !== era) return { now: new Map(), either: [], made: null };
  for (const title of titles) namedBefore.delete(title);
  for (const [title, is] of got.now) namedBefore.set(title, is);
  for (const title of got.either) namedBefore.set(title, null);
  return got;
}

const titledBefore = (is: Named): Titled => ({
  ...is,
  collection: useStore.getState().dataTypes?.find((t) => t.id === is.type)?.name ?? "",
  updated: 0,
  was: true,
});

/**
 * Opens the record a mention names, found by its whole title on the server (D-71): only when one record has it, or none
 * has it now and one had it before it was renamed (task 341); none, or several, are said where the mention is and
 * nothing is opened.
 */
export async function openMention(title: string): Promise<MentionFound> {
  const known = namedBefore.get(title);
  let r: TitledFound | null = null;
  try {
    r = await orKept(null, (a) => a.dataTitled(title));
  } catch {
    // Not in this device's copy, which may not have every collection.
  }
  // Nobody has it in the copy: it may have been renamed, and only what was asked before says to what.
  if (!r || (r.here && !r.rows.length)) {
    if (!known) return { kind: "offline" };
    await openTitled(titledBefore(known), true);
    return { kind: "opened" };
  }
  // One here has it now, and what was asked before says another had it: either, as the server would say.
  if (r.here && known && !r.rows.some((x) => x.id === known.id))
    r = { ...r, rows: [...r.rows, titledBefore(known)], count: r.count + 1 };
  // The only one on this device may not be the only one: it is chosen, not opened as if it were (DT-46).
  const perhaps = r.perhaps || (r.here && known === null && r.count === 1);
  const only = r.count === 1 && !r.missing && !r.unsure && !perhaps ? r.rows[0] : undefined;
  if (only) {
    await openTitled(only, true);
    return { kind: "opened" };
  }
  return r.rows.length
    ? { kind: "many", ...r, ...(perhaps ? { perhaps: true } : {}) }
    : { kind: "none" };
}

/** One of the records a mention names, opened as its own page (a page, a mail as a mail, a note as its page). */
export const openTitled = (r: Titled, inside = false) =>
  r.type === "page" ? openPage(r.id) : openRecord(r.type, r.id, inside);

/** The screens a row's way back returns to, when it is opened from inside one. */
const openedIn = (kind: View["kind"]) =>
  kind === "collection" || kind === "allPages" || kind === "page" || kind === "today"
    ? kind
    : undefined;

/** A row opened from a table or a list of the screen that is on (problem 104). */
export const openRowHere = (type: string, id: string, known?: DataRow, day?: string | null) =>
  openRow(type, id, known, true, undefined, day);

/** A row opened as a page: its properties and its text (a note's body); `known`: the row, already read. */
export async function openRow(
  type: string,
  id: string,
  known?: DataRow,
  /** Opened from something of the screen that is on (a table, a mention): its way back starts there (problem 104). */
  inside = false,
  /** What was open before it, when it is not what is on the screen (a link's, that was finding out what it is). */
  before?: View,
  /** Which day of it, where one record is a whole series. */
  day?: string | null,
) {
  // A row of «Automatizaciones» opens its editor.
  if (type === SYS.automations.id) {
    const automation = automationRowTarget(id);
    if (automation) showAutomation(automation);
    return;
  }
  // A run of «Ejecuciones» opens what it did: an automation's in its editor, any other on the map («Recorrido»).
  if (type === SYS.runs.id) {
    const ran = runRowTarget(id);
    if (ran) ran.automation ? showAutomation(ran.automation, { run: ran.run }) : showRun(ran.run);
    return;
  }
  // A row of «Mis datos» opens what it is: its collection's page, or the page.
  if (type === MY_DATA) {
    const target = dataRowTarget(id);
    if (!target) return;
    if (get().dataTypes?.some((x) => x.id === target)) return openCollection(target);
    return openPage(target);
  }
  if (readOnly(type)) return;
  flushPage();
  await flushRowBody();
  const now = get().view;
  const kind = now.kind;
  // From a link, where the owner was when it came (the note was loading in its place).
  // Of the one on the screen (a link's, one come back to), where it was opened from.
  const same = now.kind === "row" && now.id === id;
  const from = same ? now.from : inside ? openedIn(kind) : undefined;
  const its = day ?? (same ? now.day : undefined);
  set({
    view: { kind: "row", type, id, ...(from ? { from } : {}), ...(its ? { day: its } : {}) },
    row: null,
    rowDoc: null,
    related: null,
    // The same row read again (its account is back): what is being filled in over it stays.
    ...(same && get().panelEdited ? {} : { panel: null }),
    rowHistory: false,
  });
  void askRelated(id);
  if (!get().dataTypes) void loadDataTypes();
  await readRow(type, id, known, before ?? now);
}

/** How many of a group of «Relacionado» were asked for, by the row: each answer brings them, and coming back too. */
const relatedShow = new Map<string, Record<string, number>>();
/** So many times as many each time: a group of thousands is all there in a few presses. */
const MORE_RELATED = 4;
export const relatedAsked = (id: string, group: string) => relatedShow.get(id)?.[group] ?? 0;
/** More of one of its groups (`type:field`), after the `had` on the screen (task 344). */
export function moreRelated(id: string, group: string, had: number) {
  // One after another: each asks for what the ones before it brought, and none is dropped for coming late.
  const mine = era;
  const asked = moreAsked.then(() => (mine === era ? askMore(id, group, had) : undefined));
  moreAsked = asked;
  return asked;
}
let moreAsked: Promise<void> = Promise.resolve();
async function askMore(id: string, group: string, had: number) {
  const was = relatedShow.get(id);
  const now = { ...was, [group]: had * MORE_RELATED };
  relatedShow.set(id, now);
  const n = ++relatedN;
  const mine = era;
  try {
    const got = await orKept(null, (a) => a.dataRelated(id, now));
    if (mine !== era) return;
    // With no network, this device may not have the collection they are of: what is on the screen is more.
    const its = got.groups.find((g) => `${g.type}:${g.field}` === group);
    if (got.missing?.length && (its?.rows.length ?? 0) <= had) throw new NotHereError(got.missing);
    // The copy's answer gives this group and no more: the others, and what the row is made of, are the server's.
    const shown = relatedOf(id);
    putRelated(
      id,
      got.made || !shown
        ? got
        : {
            ...shown,
            titles: { ...shown.titles, ...got.titles },
            groups: shown.groups.map((g) => (its && `${g.type}:${g.field}` === group ? its : g)),
          },
      n,
    );
  } catch (e) {
    if (mine !== era) return;
    relatedShow.set(id, was ?? {});
    toast(e instanceof NotHereError ? get().t("offline.notHere") : orOffline("load.error"));
  }
}
/** Which question the shown answer is of, by the row: one that comes late never takes the place of a newer one. */
const relatedShown = new Map<string, number>();
let relatedN = 0;
const relatedOf = (id: string) => {
  const { side, view: v, related } = get();
  return side?.id === id ? side.related : v.kind === "row" && v.id === id ? related : null;
};
function putRelated(id: string, related: Related | null, n: number) {
  if (n < (relatedShown.get(id) ?? 0)) return;
  relatedShown.set(id, n);
  const { view: v, side } = get();
  if (side?.id === id) set({ side: { ...side, related } });
  else if (v.kind === "row" && v.id === id) set({ related });
}
/**
 * What points to an open row, asked again because something it is made of changed (task 334), without a word on the
 * screen: what puts it there. The titles it had stay under the new ones, for a record chosen here and still on its way.
 */
export async function relatedAgain(id: string): Promise<() => void> {
  const n = ++relatedN;
  const got = await agent.dataRelated(id, relatedShow.get(id));
  return () => putRelated(id, { ...got, titles: { ...relatedOf(id)?.titles, ...got.titles } }, n);
}
/** What points to a row that is open, or beside its table. */
export async function askRelated(id: string) {
  const n = ++relatedN;
  /** What this device keeps of it, shown while the server's comes (DT-52). */
  let first: Related | null = null;
  const has = () => relatedOf(id);
  const put = (related: Related | null) => putRelated(id, related, n);
  const related = await orKept(
    `related:${id}`,
    (a) => a.dataRelated(id, relatedShow.get(id)),
    (kept) => {
      if (!kept || has()) return;
      first = kept;
      put(kept);
    },
  ).catch(() => null);
  if (related || (first && has() === first)) put(related);
}

/** Collections whose rows open what they stand for, or nothing: never as a row of their own. */
const opensElse = (type: string) =>
  type === SYS.automations.id || type === SYS.runs.id || type === MY_DATA || readOnly(type);
/** Whether this collection's rows open beside their table here; otherwise, in full. */
export const opensBeside = (type: string) => !opensElse(type) && mainWindow && !onPhone();
/**
 * A row opened from a table, in the side panel with the table still in sight (task 231, problem 390): the next one
 * pressed takes its place there. Where there is no panel (the phone, a note's own window) it opens as its page.
 */
export async function openRowBeside(type: string, id: string) {
  if (!opensBeside(type)) return openRow(type, id, undefined, true);
  const { view, side } = get();
  if (side?.id === id) return;
  // The page that is open already.
  if (view.kind === "row" && view.id === id) return closePanel();
  flushPage();
  void flushRowBody();
  set({
    side: { type, id, row: null, doc: null, related: null },
    inSide: false,
    panel: { kind: "row", type, id },
    rowHistory: false,
    chartForPage: null,
    ...FRESH_PANEL,
  });
  void askRelated(id);
  if (!get().dataTypes) void loadDataTypes();
  await readRow(type, id);
}
/** The last record of a relation pressed: one that answers late does not take the screen from what came after. */
let linkedN = 0;
/**
 * A record a relation names, opened (task 344): in the collection it is in now, which its relation does not say (a
 * daughter of the one it is to, or another since it was moved). `beside`: in the side panel, the table in sight.
 * One that is gone says so, and what is open stays.
 */
export async function openLinked(
  id: string,
  target: string,
  beside: boolean,
  /** Right before it opens: what is over it goes then, and stays when it does not. */
  opening?: () => void,
) {
  const open = (type: string, row: string) => {
    opening?.();
    return beside ? openRowBeside(type, row) : openRow(type, row);
  };
  // «Padre», in «Mis datos»: its rows are collections and pages.
  if (target === MY_DATA) return open(target, id);
  const n = ++linkedN;
  const { view, side } = get();
  const t = get().t;
  const still = () => n === linkedN && get().view === view && get().side?.id === side?.id;
  try {
    // One deleted here is in the trash, though the server and the copy still have it.
    if (madeHere.gone(id)) throw new ApiError(404, "not-found", "not-found");
    // One made here that the server does not have yet is not gone.
    const type = madeHere.row(id)?.type ?? (await orKept(null, (a) => a.dataRow(id)))?.type;
    if (!still()) return;
    await open(type ?? target, id);
  } catch (e) {
    if (!still()) return;
    if (e instanceof NotHereError) return void toast(t("offline.notHere"));
    if (!(e instanceof ApiError && e.status === 404)) return void toast(orOffline("load.error"));
    if (isPurged(e)) return void toast(t("db.rel.purged"));
    toast(t("db.rowTrashed"), { label: t("page.trash"), run: () => void loadTrash() });
  }
}
/**
 * The row of the side panel in full, as it is there: what is typed in it goes on. `history`: with its History. Back
 * returns to its table. Null with no row there.
 */
export function sideWhole(history = false): Partial<State> | null {
  const { side, view } = get();
  if (!side) return null;
  void flushRowBody();
  const { kind } = view;
  const from = openedIn(kind);
  const { type, id } = side;
  return {
    view: { kind: "row", type, id, ...(from ? { from } : {}) },
    // As the flush left it.
    row: get().side?.row ?? null,
    rowDoc: side.doc,
    related: side.related,
    side: null,
    inSide: false,
    panel: null,
    rowHistory: history,
    trail: leftPlace(get().trail, screenOf(get(), false)),
    ahead: [],
    ...FRESH_PANEL,
  };
}
export const openSideWhole = (history = false) => set(sideWhole(history) ?? {});
/** Another panel asked for from the row beside its table (a block's settings, what a number counts) needs that row in
 * sight: it takes the page. Asked for from anywhere else, it takes the row's place. */
function sideGivesWay() {
  if (get().inSide) openSideWhole();
  else if (get().side) closePanel();
}
// The row beside its table is there while its panel is, and on the screen it was opened from.
useStore.subscribe((s, prev) => {
  if (!s.side) return;
  const shown = s.panel?.kind === "row" && s.panel.id === s.side.id;
  const [a, b] = [prev.view, s.view];
  const same =
    openKey(a) === openKey(b) ||
    (a.kind === "page" && b.kind === "page" && sameMadePage(a.id, b.id));
  if (shown && same) return;
  void flushRowBody();
  set({ side: null, inSide: false, ...(shown ? { panel: null } : {}) });
});

/** Row `id` as it was read put on the screen, if it is the one being opened: whether it was. */
function showRow(type: string, id: string, got: DataRow): boolean {
  const long = get().longNotes[id];
  const row = { ...overRow(got, unsent), ...(long !== undefined ? { body: long } : {}) };
  // What shows is not always the server's text: one too long to be sent goes on being what it was made on, until it
  // fits, and one kept here to be sent too: the text the server has now is joined with it as it goes.
  const waiting = unsent.find((w): w is RowWrite => w.kind === "row" && w.id === id);
  if (long === undefined || !noteMade.has(id)) {
    if (waiting?.body !== undefined && waiting.bodyMade) noteMade.set(id, waiting.bodyMade);
    else noteIs(id, got.body ?? "");
  }
  const { side, view: v } = get();
  const beside = side?.id === id;
  if (!beside && !(v.kind === "row" && v.id === id)) return false;
  if (beside) set({ side: { ...side, row, doc: rowDocOf(row) } });
  else set({ row, rowDoc: rowDocOf(row) });
  sayLoaded(`row:${id}`, null);
  const def = get().dataTypes?.find((x) => x.id === type);
  const title = def ? row.values[def.titleField] : null;
  noteRecent({ kind: "row", id, type, title: typeof title === "string" ? title : "" });
  return true;
}

/** Of when each row opened in this window is, as the server last gave it. */
const rowSeen = new Map<string, number>();
const seenRow = (got: DataRow) => void rowSeen.set(got.id, got.updated);

/** The last reading of each row being opened: pressed one after another, one that answers late is not the row's now. */
const rowReads = new Map<string, number>();
let rowReadN = 0;
/** The row being opened read, or read again when it could not be. */
export async function readRow(type: string, id: string, known?: DataRow, before?: View) {
  const n = ++rowReadN;
  rowReads.set(id, n);
  const late = () => rowReads.get(id) !== n;
  /** Shown from what this device keeps while the server's came (DT-52). */
  let meanwhile = false;
  let asked: ReturnType<typeof rowAsked> | null = null;
  try {
    // What was typed in it a moment ago is on its way: read after it, never the text of before. Also what was typed
    // while that was waited for (task 267): shown without it, the next change was made on it and took it out.
    if (!known) {
      if (bodiesPending.has(id)) void flushRowBody();
      await bodySends.get(id);
    }
    asked = rowAsked(id);
    const got =
      known ??
      (await orKept(
        `row:${id}`,
        (a) => a.dataRow(id),
        (kept) => {
          // One this window has seen newer, in its table or open before, waits for the server's.
          if (!kept || late() || openedRow(id) || (rowOf(type, id)?.updated ?? 0) > kept.updated)
            return;
          if ((rowSeen.get(id) ?? 0) > (kept.given ?? kept.updated)) return;
          meanwhile = showRow(type, id, kept);
        },
      ));
    if (late()) return;
    // What is on the screen may have been written in by now: joined with it, as one that changed elsewhere.
    if (meanwhile && got && openedRow(id)) {
      // It did not answer in the end: what is shown is what there is.
      if (isKept(`row:${id}`)) return;
      seenRow(got);
      return await rowCame(type, id, got, asked, true);
    }
    if (got && !isKept(`row:${id}`)) {
      void backAgain(id);
      seenRow(got);
    }
    if (got) showRow(type, id, got);
  } catch (e) {
    if (late()) return;
    // Shown meanwhile, and gone on the server: what was typed on it stays, under its notice.
    if (meanwhile) await cellLeft();
    if (late()) return;
    const gone = e instanceof ApiError && e.status === 404;
    if (meanwhile && openedRow(id)) {
      if (gone && writingIn(id)) return showAway("row", id, isPurged(e));
      if (!gone && (writingIn(id) || asked?.text() || asked?.values() || typingInText()))
        return toast(whyNot(e, "row"));
      // The server is there and does not give it: what this device kept is not what there is.
      const { side } = get();
      if (!gone && side?.id === id) set({ side: { ...side, row: null, doc: null } });
      else if (!gone) set({ row: null, rowDoc: null });
    }
    const v = get().view;
    if (!gone) return sayLoaded(`row:${id}`, e);
    // Gone since (in the trash): out of «Recientes» too, and what was open comes back (task 220), and it says where to look.
    forgetRecent(id);
    toast(get().t("db.rowTrashed"), { label: get().t("page.trash"), run: () => void loadTrash() });
    if (get().side?.id === id) return closePanel();
    if (v.kind !== "row" || v.id !== id) return;
    if (before?.kind === "row" && before.type && before.id !== id)
      void openRow(before.type, before.id);
    else if (!before || before.kind === "row") leaveRow(v);
    else set({ view: before });
  } finally {
    if (!late()) rowReads.delete(id);
  }
}

/**
 * How a collection's rows open (decided 2026-10-22): its properties folded (the default) or not, and some hidden one
 * by one. The account keeps it, so Boni, Boni Calendar's peek and every device show the same.
 */
function changeRowUi(
  type: string,
  patch: {
    open?: boolean;
    hidden?: string[];
    related?: boolean;
    folded?: string[];
    widths?: Record<string, number>;
    views?: SavedView[];
  },
) {
  set({
    dataTypes:
      get().dataTypes?.map((x) =>
        x.id === type ? { ...x, rowUi: { ...x.rowUi, ...patch } } : x,
      ) ?? null,
  });
  void agent.setRowUi(type, patch).catch((e) => toast(whyNot(e, "own")));
}
export interface HistoryMarks {
  blocks: Record<string, HistoryMark>;
  fields: Record<string, HistoryMark>;
  /** Only this one's parts lit (a click on it in the legend). */
  focus: string | null;
}
/** The page in the colours of who wrote it, while its History is open (decided 2026-10-30). */
export function setHistoryMarks(m: Omit<HistoryMarks, "focus"> | null) {
  set({ historyMarks: m ? { ...m, focus: null } : null });
}
export function focusHistory(by: string | null) {
  const m = get().historyMarks;
  if (m) set({ historyMarks: { ...m, focus: m.focus === by ? null : by } });
}
export function toggleRowProps(type: string) {
  const ui = get().dataTypes?.find((x) => x.id === type)?.rowUi;
  changeRowUi(type, { open: !ui?.open });
}
/** A column of the collection's table as wide as the user left it (decided 2026-10-30), kept for the account. */
export function setColumnWidth(type: string, column: string, width: number) {
  const now = get().dataTypes?.find((x) => x.id === type)?.rowUi.widths ?? {};
  changeRowUi(type, {
    widths: { ...now, [column]: Math.round(Math.max(40, Math.min(1600, width))) },
  });
}
/** A column back to the width its kind of value has by itself. */
export function resetColumnWidth(type: string, column: string) {
  const { [column]: _, ...rest } = get().dataTypes?.find((x) => x.id === type)?.rowUi.widths ?? {};
  changeRowUi(type, { widths: rest });
}
/** Its rows' «Relacionado» unfolded or not, for the collection (the account's, as the properties). */
export function toggleRelated(type: string) {
  const ui = get().dataTypes?.find((x) => x.id === type)?.rowUi;
  changeRowUi(type, { related: !ui?.related });
}
/** One group of it (`<collection>:<field>`) folded or not, for the collection. */
export function toggleRelatedGroup(type: string, group: string) {
  const now = get().dataTypes?.find((x) => x.id === type)?.rowUi.folded ?? [];
  changeRowUi(type, {
    folded: now.includes(group) ? now.filter((x) => x !== group) : [...now, group],
  });
}
export function setPropHidden(type: string, field: string, hidden: boolean) {
  const now = get().dataTypes?.find((x) => x.id === type)?.rowUi.hidden ?? [];
  changeRowUi(type, {
    hidden: hidden ? [...new Set([...now, field])] : now.filter((x) => x !== field),
  });
}

/** A property of the open row changed: here, in the collection's loaded rows, then on the server. */
export async function editRowValue(
  type: string,
  id: string,
  field: string,
  value: DataValue,
  /** The value it was changed from, when it is not the open row's (task 211). */
  base?: DataValue,
  /** Undone or done again (Ctrl+Z), no new change: all it puts back, as it was. */
  again?: Record<string, DataValue>,
  /** With `again`, what it was given then, all of it: a row not on the screen any more says nothing (task 354). */
  over?: Record<string, DataValue>,
  /** One day of a repeated event, and he said it is for that one. */
  alone = false,
) {
  const its = get().dataTypes?.find((x) => x.id === type)?.repeats;
  // Changed from a list that has only its name (the sidebar): read, to know whether it is a day of several.
  const away = !!its && !again && !rowOf(type, id) && !openedRow(id);
  const row = away ? await rowToAsk(type, id) : openedRow(id);
  const from = base !== undefined ? base : row ? (row.values[field] ?? null) : undefined;
  openRowTakes(id, { [field]: value });
  if (rowOf(type, id)) await editCell(type, id, field, value, from, again, alone);
  else {
    const knew = get().dataTypes ?? [];
    const def = knew.find((x) => x.id === type);
    const before = row ? { ...row.values, [field]: from ?? null } : null;
    const values =
      again ??
      (def && before ? withItsEnd(def, before, field, value, deviceZone()) : { [field]: value });
    if (!values) {
      openRowBack(id, field, value, from ?? null);
      toast(get().t("inbox.endBeforeStart"));
      return;
    }
    const had = (f: string) => (f === field ? (from ?? null) : ((before ?? over)?.[f] ?? null));
    if (!again && !alone && row && asksSeries(type, row, Object.keys(values))) {
      if (await changeOfSeries(type, row, field, values, had))
        await editRowValue(type, id, field, value, from, undefined, undefined, true);
      return;
    }
    const forget = again ? undefined : cellStep(type, id, field, had, values);
    openRowTakes(id, values);
    try {
      const was =
        from !== undefined
          ? Object.fromEntries(Object.keys(values).map((f) => [f, [had(f)]]))
          : undefined;
      await sendWrite(asSeen(type, rowWrite(id, values, undefined, Date.now(), was)));
    } catch (e) {
      if (unreached(e) || isGone(e)) return;
      forget?.();
      for (const [f, v] of Object.entries(values)) openRowBack(id, f, v, had(f));
      if (await holdColumns(id, { [field]: value }, e, knew)) return;
      toast(whyNot(e, "row"));
    }
  }
}

/**
 * Several values of a row changed together (a button of a view he built, D-170): in one write, so that what the server
 * refuses leaves none of them, with one «Deshacer» for all and for the end that goes with its start. `done`: what it says.
 */
export async function editRowValues(
  type: string,
  id: string,
  puts: Record<string, DataValue>,
  done: string,
) {
  const def = get().dataTypes?.find((x) => x.id === type);
  const row = rowOf(type, id);
  if (!def || !row) return;
  const values = withTheirEnds(def, row.values, puts, deviceZone());
  if (!values) return toast(get().t("inbox.endBeforeStart"));
  const [first = ""] = Object.keys(values);
  const had = (f: string) => row.values[f] ?? null;
  const was = Object.fromEntries(Object.keys(values).map((f) => [f, had(f)]));
  if (asksSeries(type, row, Object.keys(values))) {
    // For more days than this one, it is done, said and taken back as a change of a series.
    if (!(await changeOfSeries(type, row, first, values, had))) return;
    aloneHere(id, first);
  }
  const place = placeNow();
  const back = (of: Record<string, DataValue>) => () =>
    writeRow(type, id, picked(was, Object.keys(of)), of);
  const how = await writeRow(type, id, values, was);
  if (how === "done") return toastUndo(done, back(values), place);
  if (how === "no") return;
  // Kept on this device until there is a server, or changed elsewhere in part: another notice says so, and what did
  // change is taken back by Ctrl+Z.
  const now = rowOf(type, id)?.values ?? {};
  const made = Object.keys(values).filter((f) => same(now[f] ?? null, values[f] ?? null));
  if (made.length) addStep(place, { undo: back(picked(values, made)) });
}
/**
 * `values` over `was` in a row on the screen, in one write that is refused whole. "waits": no server took it yet; "part":
 * some of it had changed elsewhere, which the row shows; "no": nothing of it was made, and it is said.
 */
async function writeRow(
  type: string,
  id: string,
  values: Record<string, DataValue>,
  was: Record<string, DataValue>,
): Promise<"done" | "part" | "waits" | "no"> {
  const knew = get().dataTypes ?? [];
  const before = rowOf(type, id);
  if (before) putRow(type, { ...before, values: { ...before.values, ...values } });
  openRowTakes(id, values);
  const over = Object.fromEntries(Object.entries(was).map(([f, v]) => [f, [v]]));
  const write = rowWrite(id, values, undefined, Date.now(), over);
  try {
    const saved = (await sendWrite(asSeen(type, { ...write, whole: true }))) as DataRow | undefined;
    if (before && saved)
      putRow(type, overRow(before.type ? { ...saved, type: before.type } : saved, unsent));
    const now = rowOf(type, id)?.values;
    const all = !now || Object.keys(values).every((f) => same(now[f] ?? null, values[f] ?? null));
    return all ? "done" : "part";
  } catch (e) {
    if (unreached(e)) return "waits";
    if (isGone(e)) return "no";
    if (before) putRow(type, before);
    for (const [f, v] of Object.entries(values)) openRowBack(id, f, v, was[f] ?? null);
    if (!(await holdColumns(id, values, e, knew))) toast(whyNot(e, "row"));
    return "no";
  }
}

/** `editRowValue` by a tap on the value itself, with Undo in the notice: a tap is easy to make by mistake (task 354). */
export function changeProp(
  type: string,
  id: string,
  field: DataField,
  value: DataValue,
  from?: DataValue,
) {
  const row = openedRow(id);
  const before = row?.values;
  const sent = editRowValue(type, id, field.id, value, from);
  // Which ones it is for is asked first, and it says what it did itself.
  if (row && before && asksSeries(type, row, [field.id])) {
    void sent.then(
      () => aloneHere(id, field.id) && propChanged(type, id, field, value, before, sent),
    );
    return;
  }
  propChanged(type, id, field, value, before, sent);
}
function propChanged(
  type: string,
  id: string,
  field: DataField,
  value: DataValue,
  before: DataRow["values"] | undefined,
  sent: Promise<unknown>,
) {
  const now = openedRow(id)?.values;
  // Not taken (an end before its start), which has said so; or the same it had.
  if (!before || !now || now[field.id] !== value || before[field.id] === value) return;
  // Several to choose: the list is still open, and the same tap takes it back.
  if (field.type === "multiselect" || field.relation?.many) return;
  // With what went with it (an end with its start).
  const all = Object.keys(now).filter((f) => now[f] !== before[f]);
  const was = Object.fromEntries(all.map((f) => [f, before[f] ?? null]));
  const given = Object.fromEntries(all.map((f) => [f, now[f] ?? null]));
  const { t } = get();
  toast(t("row.changed", { name: field.name }), {
    label: t("toast.undo"),
    run: () => void editRowValue(type, id, field.id, was[field.id] ?? null, value, was, given),
  });
  const notice = toastSeq;
  const key = `${id}/${field.id}`;
  lastTap.set(key, notice);
  // Refused, or changed elsewhere meanwhile, it was not made: another notice says so, and there is nothing to undo.
  void sent.then(() => {
    if (lastTap.get(key) !== notice) return;
    lastTap.delete(key);
    const row = openedRow(id);
    if (!row || JSON.stringify(row.values[field.id] ?? null) === JSON.stringify(value)) return;
    undos = undos.filter((u) => u.toast.id !== notice);
    if (get().toast?.id === notice) dismissToast();
  });
}
/** The notice of the last tap on each value, until the server answers: only that one's answer says if it was made. */
const lastTap = new Map<string, number>();

/** Titles of records just chosen in a relation: the open row's and its table's names of what they point to (249). */
export function knowTitles(type: string, titles: Record<string, string>) {
  const { related, side, rows } = get();
  const table = rows[type];
  const known = (r: Related) => ({ ...r, titles: { ...r.titles, ...titles } });
  set({
    ...(related ? { related: known(related) } : {}),
    ...(side?.related ? { side: { ...side, related: known(side.related) } } : {}),
    ...(table
      ? { rows: { ...rows, [type]: { ...table, titles: { ...table.titles, ...titles } } } }
      : {}),
  });
}
/** The open row shows what a change in it, or in its table, writes beside the changed value (an end with its start). */
function openRowTakes(id: string, values: Record<string, DataValue>) {
  patchOpenRow(id, (row) => ({ ...row, values: { ...row.values, ...values } }));
}
/** Row `id` as it is open, as a page or beside its table; null when it is not. */
const openedRow = (id: string): DataRow | null => {
  const { row, side } = get();
  return row?.id === id ? row : side?.row?.id === id ? side.row : null;
};
function patchOpenRow(id: string, patch: (row: DataRow) => DataRow) {
  const { row, side } = get();
  if (row?.id === id) set({ row: patch(row) });
  if (side?.row?.id === id) set({ side: { ...side, row: patch(side.row) } });
}

/** The server refused `value`: the open row shows again what it has, unless it was changed again meanwhile. */
function openRowBack(id: string, field: string, value: DataValue, was: DataValue) {
  patchOpenRow(id, (row) =>
    JSON.stringify(row.values[field] ?? null) === JSON.stringify(value)
      ? { ...row, values: { ...row.values, [field]: was } }
      : row,
  );
}

/**
 * A row's text (Markdown) as a page the block editor edits (decided 2026-10-22: notes as pages). The text as it was read
 * is kept with where each block came from, so it is written back with the same bytes where it was not edited (task
 * 2g, `writeMarkdown`).
 */
function rowDocOf(row: DataRow): Page {
  const { blocks, source } = readMarkdown(row.body ?? "");
  const id = `row:${row.id}`;
  // Not the one being opened again: what it is made on was just read.
  for (const old of rowSources.keys())
    if (old !== id && docSlot(old) === null && !bodiesPending.has(old.slice(4))) {
      rowSources.delete(old);
      // One too long to be sent goes on being what it was made on, until it fits.
      if (!(old.slice(4) in get().longNotes)) noteMade.delete(old.slice(4));
    }
  rowSources.set(id, source);
  return {
    id,
    title: "",
    icon: "",
    parent: null,
    position: 0,
    spec: { version: 1, blocks },
  };
}
/** The text of each open row as it was read, by its document's id: what its blocks are written over. */
const rowSources = new Map<string, MarkdownSource>();
/** The server's text that each open row's is made on, and the marks of those sent from here since (task 245). */
const noteMade = new Map<string, BodyMade>();
const noteIs = (id: string, text: string) =>
  noteMade.set(id, { base: text, was: [textMark(text)] });

/**
 * What the open row held before change `seq` of its history, put back (task 220): a property (`field`) or its whole
 * text (null), as an edit of the person's, with «Deshacer» in its notice (the text's, Ctrl+Z too). False when it was
 * not: said, or the notice of a tab behind has it.
 */
export async function putBack(
  type: string,
  id: string,
  seq: number,
  field: string | null,
): Promise<boolean> {
  const t = get().t;
  let was: Awaited<ReturnType<typeof agent.rowWas>>;
  try {
    was = await agent.rowWas(id, seq);
  } catch (e) {
    toast(errorText(t, e));
    return false;
  }
  // Gone somewhere else while it was asked: nothing of this row is written over what is open now.
  const here = () => {
    const v = get().view;
    return v.kind === "row" && v.id === id && get().row?.id === id;
  };
  const { row, rowDoc } = get();
  if (!here() || !row) return false;
  const notBack = () => {
    toast(t("db.saveError"));
    return false;
  };
  if (field === null) {
    if (was?.body === undefined || !rowDoc) return notBack();
    const text = row.body ?? "";
    setPageBlocks(readMarkdown(was.body).blocks);
    const source = rowSources.get(rowDoc.id) ?? null;
    const now = get().rowDoc?.spec.blocks ?? [];
    const put = writeMarkdown(withoutPut([...now]), source);
    // Refused, it stays on the screen as what is typed does, and nothing says that it was put back.
    if (!(await flushRowBody())) return false;
    toast(t("history.putBackDone"), {
      label: t("toast.undo"),
      run: () => {
        // Only what this put back is undone: what was written here or elsewhere since stays (task 245).
        const there = here() ? get().row?.body : undefined;
        if (there !== undefined)
          return setPageBlocks(mergeNote(put, readMarkdown(text).blocks, there, blockId).blocks);
        // Elsewhere by now: the row's text alone, never the open page's.
        const made = { base: put, was: [textMark(put)] };
        void sendWrite(rowWrite(id, {}, text, Date.now(), undefined, made)).catch((e) => {
          if (!unreached(e) && !isGone(e)) toast(whyNot(e, "row"));
        });
      },
    });
    return true;
  }
  // The column changed or went since the history was read: nothing of before fits in it.
  if (!was || !(field in was.values)) return notBack();
  const had = row.values;
  const value = was.values[field] ?? null;
  const asks = asksSeries(type, row, [field]);
  await editRowValue(type, id, field, value);
  // Refused, or changed elsewhere: the row shows what it has.
  if (JSON.stringify(get().row?.values[field] ?? null) !== JSON.stringify(value)) return false;
  // For more days than this one, what was done is said, and taken back, as a change of a series.
  if (asks && !aloneHere(id, field)) return true;
  const now = get().row?.values ?? {};
  const all = [...new Set([...Object.keys(had), ...Object.keys(now)])].filter(
    (f) => !same(now[f] ?? null, had[f] ?? null),
  );
  const over = Object.fromEntries(all.map((f) => [f, now[f] ?? null]));
  const back = Object.fromEntries(all.map((f) => [f, had[f] ?? null]));
  toast(t("history.putBackDone"), {
    label: t("toast.undo"),
    run: () => void editRowValue(type, id, field, had[field] ?? null, value, back, over),
  });
  return true;
}

/** The document of the main area: the open row's text on a row, else the open page. */
const mainDoc = (s: State): Page | null => (s.view.kind === "row" ? s.rowDoc : s.page);
/**
 * The document being edited (a page, a row's text), for the panels that show one of its blocks; with `beside`, the one of
 * the side panel or of the main area, wherever the focus is.
 */
export const useEditing = (beside?: boolean) =>
  useStore((s) => ((beside ?? s.inSide) ? (s.side?.doc ?? null) : mainDoc(s)));
/** The document being edited, as it is now (the text editor writes its blocks into it, TextRun.tsx). */
export const editingDoc = (): Page | null => {
  const s = get();
  return s.inSide ? (s.side?.doc ?? null) : mainDoc(s);
};
const editing = editingDoc;
/** Whether document `id` is the side panel's (true) or the main area's (false); null when it is not on the screen. */
function docSlot(id: string): boolean | null {
  const s = get();
  return s.side?.doc?.id === id ? true : mainDoc(s)?.id === id ? false : null;
}
/** The document written in from now on: the side panel's, or the main area's. */
export function writeInSide(inSide: boolean) {
  if (get().inSide !== inSide && (!inSide || get().side)) set({ inSide });
}
/** `run` with document `id` as the one being edited, whichever is being written in; null when it is not on the screen. */
export function inDoc<R>(id: string, run: (doc: Page) => R): R | null {
  const slot = docSlot(id);
  if (slot === null) return null;
  const was = get().inSide;
  writeInSide(slot);
  try {
    return run(editing() as Page);
  } finally {
    writeInSide(was);
  }
}
/** Whether what is being edited shows a text of its own: not a collection's page, with a row beside it or without. */
export const writesText = () => {
  const { inSide, view } = get();
  return inSide || view.kind === "page" || view.kind === "row";
};

// The text of the open row is sent after a pause in typing, and before leaving it.
let bodyTimer: ReturnType<typeof setTimeout> | null = null;
/**
 * What is to be sent of each row, by its id: its blocks as they are now. Their Markdown is written only when they are
 * sent, never on every key: a long note is not written whole as each letter is typed (A-15).
 */
const bodiesPending = new Map<string, readonly Block[]>();
/** What is being sent of each row right now. */
const bodySends = new Map<string, Promise<boolean>>();
/** The open rows whose text the server has newer, not put on the screen because he was writing: their collections. */
const heldBack = new Map<string, string>();

/** An open row's blocks changed in its editor: its text is written from them when it is sent. */
function setRowBlocks(id: string, blocks: readonly Block[]) {
  if (!openedRow(id)) return;
  bodiesPending.set(id, blocks);
  if (bodyTimer) clearTimeout(bodyTimer);
  bodyTimer = setTimeout(() => void flushRowBody(), 600);
}

/** False when it was not kept: refused, or longer than a note may be (both said). */
export async function flushRowBody(): Promise<boolean> {
  if (bodyTimer) clearTimeout(bodyTimer);
  bodyTimer = null;
  const all = [...bodiesPending];
  bodiesPending.clear();
  const kept = await Promise.all(
    all.map(([id, blocks]) => {
      const sending = sendBody({ id, blocks }).finally(() => {
        if (bodySends.get(id) === sending) bodySends.delete(id);
      });
      bodySends.set(id, sending);
      return sending;
    }),
  );
  return kept.every(Boolean);
}
async function sendBody(pending: { id: string; blocks: readonly Block[] }): Promise<boolean> {
  const row = openedRow(pending.id);
  const source = rowSources.get(`row:${pending.id}`) ?? null;
  const body = writeMarkdown(withoutPut([...pending.blocks]), source);
  if (row) {
    // Blocks changed and changed back say the same text: nothing is written.
    if ((row.body ?? "") === body) {
      const type = heldBack.get(pending.id);
      if (type && heldBack.delete(pending.id)) void rowAgain(type, pending.id, true);
      return true;
    }
    patchOpenRow(pending.id, (r) => ({ ...r, body }));
  }
  // Longer than a note may be (task 217): the server would refuse it. It stays here, said on the note, until it fits.
  const { [pending.id]: long, ...rest } = get().longNotes;
  if (body.length > MAX_LONGTEXT) {
    set({ longNotes: { ...rest, [pending.id]: body } });
    return false;
  }
  if (long !== undefined) set({ longNotes: rest });
  // What was kept to be joined again is in it, and what it takes out is out.
  if (longJoined.delete(pending.id))
    unsent = unsent.flatMap((w) => {
      if (w.kind !== "row" || w.id !== pending.id) return [w];
      const rest = { ...rowWrite(w.id, w.values, undefined, w.at, w.was), ...lateOf(w) };
      return Object.keys(w.values).length ? [rest] : [];
    });
  const p = { id: pending.id, body };
  try {
    await sendWrite(rowWrite(p.id, {}, p.body, Date.now(), undefined, noteMade.get(p.id)));
  } catch (e) {
    if (unreached(e)) return true;
    if (!isGone(e)) toast(whyNot(e, "row"));
    return false;
  }
  // Joined with what was written elsewhere, it may be too long to go.
  return get().longNotes[p.id] === undefined;
}

// ---------- what was typed and has no answer yet (task 100, D-65, core/unsent.ts) ----------
const UNSENT_FILE = "unsent.json";
/** The writes of what was typed that the server has not answered: in flight, or kept when it could not be reached. */
let unsent: UnsentWrite[] = [];
/** The device's copy holds some: it is written again as they are answered. */
let unsentKept = false;
/** When the page last kept the list on the device (epoch ms), and what it kept then. */
let keptAt = 0;
/** How many times it has. */
let keptN = 0;
let keptThen: readonly UnsentWrite[] = [];
/** The writes this window has kept or read there, by path and time: any other was left by another window. */
const seen = new Set<string>();
const keyOf = (w: UnsentWrite) => `${w.path}@${w.at}`;
/** The last save that left did not reach the server: said once, until one does. */
let unreachable = false;
/** The account `unsent` was typed in (the last one signed in here), and what other accounts left on this device. */
let account = "";
let others: KeptWrite[] = [];
/**
 * Texts other windows left on the device (a tab closed before its answer) of notes this one has open or with something
 * of its own waiting: sent apart, as that window would have (`sendLeft`), never over this one's nor it over them.
 */
let leftNotes: RowWrite[] = [];

/**
 * The device's list: this account's, the others' put apart; but for what is still in a gone window's file (`leftIn`).
 * What was kept there did not arrive as it was written (`lateWrite`).
 */
function fromDevice(text: string | null): UnsentWrite[] {
  const list = ofAccount(
    parseUnsent(text).filter((w) => !("left" in w)),
    account,
  );
  others = list.others;
  return list.mine.map(lateWrite);
}

// What windows of their own that have gone left (task 170, D-83; `give` in apps/boni-desktop/unsent.cjs), each window's
// in its file: one thing written in two windows is there twice, and never joined on the device. The main window takes a
// write when nothing of its own waits for the same page or note, and one at a time, so each goes to the server as its
// window would have sent it, and what both wrote is joined, or said, by the rules for two devices.
type LeftWrite = UnsentWrite & { left: string };
/** Those of this account; another's wait in their files until it signs in. */
const leftIn = (text: string | null) =>
  ofAccount(
    parseUnsent(text).filter((w) => "left" in w && typeof w.left === "string"),
    account,
  ).mine.map(lateWrite) as LeftWrite[];
const waitsHere = (path: string) => [...unsent, ...leftNotes].some((x) => x.path === path);
/** Or a value of its is in the notice, not decided yet: a second one of the same column would take its place there. */
const waitsItsTurn = (w: UnsentWrite) =>
  waitsHere(w.path) ||
  (w.kind === "row" && cellsOf(get().held).some((h) => h.path === w.path && h.field in w.values));
/** The texts of notes open here, sent apart (`sendLeft`), with their file, where they stay until the server has them. */
let leftTexts: { file: string; w: RowWrite }[] = [];
const tookLeft = (file: string, { path }: UnsentWrite, but?: "body") =>
  hostRef.desktop?.tookUnsent?.({ file, path, ...(but ? { but } : {}) });

/** What can be this window's now is: kept in its list first, then out of the file. */
function takeLeft(text: string | null) {
  leftTexts = [];
  for (const { left: file, ...rest } of leftIn(text)) {
    let w = rest as UnsentWrite;
    if (waitsItsTurn(w) || leftTexts.some((x) => x.w.path === w.path)) continue;
    let but: "body" | undefined;
    if (w.kind === "row" && w.body !== undefined && w.bodyMade && !w.gone && openNote(w.id)) {
      const text = rowWrite(w.id, {}, w.body, w.at, undefined, w.bodyMade);
      leftTexts.push({ file, w: { ...text, ...lateOf(w) } });
      if (!Object.keys(w.values).length) continue;
      w = { ...rowWrite(w.id, w.values, undefined, w.at, w.was), ...lateOf(w) };
      but = "body";
    }
    takeUnsent([w]);
    keepUnsent();
    tookLeft(file, w, but);
  }
}

/** The texts apart go; the paths of those that did not. */
async function sendLeftTexts(): Promise<Set<string>> {
  const not = new Set<string>();
  for (const { file, w } of leftTexts) {
    // Written here meanwhile: this window's goes first.
    if (unsent.some((x) => x.path === w.path && x.kind === "row" && x.body !== undefined)) continue;
    let sent = false;
    try {
      // The main process takes it out of its file as the server answers, also with this window gone meanwhile.
      sent = await sendLeft(w, (body) =>
        hostRef.desktop?.tookUnsent?.({ file, path: w.path, sent: body }),
      );
    } catch (e) {
      // Refused for good (the note is in the trash): as a write of this window, which says so.
      if (!unreached(e) && !waitsHere(w.path)) {
        unsent = merged(unsent, w);
        keepUnsent();
        tookLeft(file, w);
      }
    }
    if (sent) void catchUp();
    else not.add(w.path);
  }
  leftTexts = [];
  return not;
}

/**
 * What was refused as its column is gone, on its way to the notice: out of this window's list, and in the device's until
 * the notice's cells are on it, as a window gone in between has one of the two (D-131). Sent again by the next one, it
 * is refused again, or written if the column is back.
 */
type Leaving = { w: RowWrite; sent: number; taken: boolean };
let toNotice: Leaving[] = [];
/** Once the refusal is thrown, what nobody takes to the notice was said, and that is all. */
function unlessTaken(its: readonly Leaving[]) {
  if (its.length) setTimeout(() => inNotice(its.filter((x) => !x.taken)), 0);
}
/** Of the row at `path`, what of `values` is on its way to the notice, for the caller to end (`inNotice`). */
function takeToNotice(path: string, values: Record<string, DataValue>) {
  const its = toNotice.filter(
    (x) => x.w.path === path && !x.taken && Object.keys(x.w.values).some((f) => f in values),
  );
  for (const x of its) x.taken = true;
  return its;
}
/** On the device's notice, or said: out of its list. */
function inNotice(its: readonly Leaving[]) {
  const mine = its.filter((x) => toNotice.includes(x));
  if (!mine.length) return;
  toNotice = toNotice.filter((x) => !mine.includes(x));
  for (const { w, sent } of mine) letGo([w], sent);
  if (unsentKept) keepUnsent();
}
/** Their account went meanwhile: they wait for it, as anything else. With another in, they are apart already. */
function waitAgain(its: readonly Leaving[]) {
  const mine = its.filter((x) => toNotice.includes(x));
  toNotice = toNotice.filter((x) => !mine.includes(x));
  // What was typed since goes over it.
  unsent = [...mine.map((x) => lateWrite(x.w)), ...unsent].reduce<UnsentWrite[]>(merged, []);
  if (mine.length) unsentKept = true;
}

/** The whole list, each write with its account. */
const forDevice = (): KeptWrite[] => [
  // The desktop's main process has what other windows left already, and joins what it is given by its path.
  ...[
    // One entry for each row, as the page reads it at its start: what was typed since over what was refused.
    ...(hostRef.desktop || !toNotice.length
      ? unsent
      : [...toNotice.map((x) => x.w), ...unsent].reduce<UnsentWrite[]>(merged, [])),
    ...(hostRef.desktop ? [] : leftNotes),
  ].map((w) => (account ? { ...w, by: account } : w)),
  ...others,
];

/**
 * `user` signed in (nobody, on signing out, changes nothing: what is kept waits for its account). Another account's
 * writes and cells are put apart, never shown nor sent as this one's, and this one's are back.
 */
function accountIs(user: string) {
  if (!user || user === account) return;
  const all = forDevice();
  account = user;
  const list = ofAccount(all, account);
  unsent = [];
  leftNotes = [];
  leftTexts = [];
  toNotice = [];
  // Sent as what waited, as the ones of the start: what has no place says what its column was.
  takeUnsent(list.mine.map(lateWrite));
  others = list.others;
  failing.clear();
  readVersions.clear();
  readNames.clear();
  neverSent.clear();
  set({ held: [] });
  madeHere.read();
  keepUnsent();
  showGone();
  if (holdsCells) void heldKept().then((cells) => account === user && addHeld(cells));
}

/** The last list did not fit on the device (a browser with no room left, task 267), and whether that is said. */
let noRoom = false;
let noRoomSaid = false;
/** The list on the device: at once where the host can (the desktop's main process, a browser's localStorage). */
function keepUnsent() {
  if (!unsent.length && !others.length && !unsentKept) return;
  const list = forDevice();
  const text = JSON.stringify(list);
  if (hostRef.keepUnsent) {
    noRoom = hostRef.keepUnsent(text) === false;
  } else if (list.length) void store.write(UNSENT_FILE, text).catch(() => undefined);
  else void store.remove(UNSENT_FILE).catch(() => undefined);
  unsentKept = unsent.length + leftNotes.length + toNotice.length > 0;
  hostRef.embed?.waits?.(unsentKept);
  sayWaiting();
  keptAt = Date.now();
  keptN++;
  keptThen = unsent;
  for (const w of unsent) seen.add(keyOf(w));
}

/** What the device holds and this window does not have: its own from now on (a page's joined with what it has). */
function takeUnsent(list: readonly UnsentWrite[]) {
  for (let w of list) {
    seen.add(keyOf(w));
    if (w.kind === "row" && w.body !== undefined && w.bodyMade && !w.gone) {
      const { path, id, at, body, bodyMade } = w;
      if (openNote(id) || unsent.some((x) => x.path === path)) {
        const late = lateOf(w);
        leftNotes.push({ ...rowWrite(id, {}, body, at, undefined, bodyMade), ...late });
        w = { ...rowWrite(id, w.values, undefined, at, w.was), ...late };
        if (!Object.keys(w.values).length) continue;
      }
    }
    if (w.kind === "page") pageSends.adopt(w);
    else if (!unsent.some((x) => x.path === w.path && x.at >= w.at)) unsent = merged(unsent, w);
  }
}

const saidLong = new Set<string>();
/**
 * The names of what went of each text another window left, joined or not, while it has no answer (D-119): read again
 * from its file, or sent again, it takes the place of all of it.
 */
const leftNames = new Map<string, string[]>();
/** A text another window left, sent as that window would: joined with what the server has if it changed since. */
async function sendLeft(w: RowWrite, sending?: (body: string) => void): Promise<boolean> {
  let { body = "", bodyMade: made } = w;
  for (let i = 0; made && i < JOIN_TRIES && body.length <= MAX_LONGTEXT; i++)
    try {
      sending?.(body);
      const before = leftNames.get(w.path) ?? w.ids?.body ?? [];
      const { ids } = named({ ...w, body, ids: { body: before } }, newId);
      leftNames.set(w.path, ids?.body ?? []);
      await agent.updateRow(w.id, {}, body, undefined, made.was, undefined, ids);
      leftNames.delete(w.path);
      return true;
    } catch (e) {
      const theirs = textChangedIn(e);
      if (theirs === null) throw e;
      body = mergeNote(made.base, readMarkdown(body).blocks, theirs, blockId, made.own).text;
      made = { base: theirs, was: [textMark(theirs)] };
    }
  // It waits on the device, tried every minute: said once.
  if (body.length > MAX_LONGTEXT && !saidLong.has(w.path)) {
    saidLong.add(w.path);
    const { t } = get();
    toast(t("note.tooLong", { n: countText(body.length), max: countText(MAX_LONGTEXT) }));
  }
  return false;
}

/** What other windows left goes, before this one's own; what is open shows it once the server has it. */
async function sendLeftNotes() {
  for (const w of [...leftNotes]) {
    let sent = false;
    let no: unknown = null;
    try {
      sent = await sendLeft(w);
    } catch (e) {
      no = e;
    }
    // Refused for good (the note is in the trash): as a write of this window, which says so.
    const own = no !== null && !unreached(no) && !unsent.some((x) => x.path === w.path);
    if (!sent && !own) continue;
    leftNotes = leftNotes.filter((x) => x !== w);
    if (own) unsent = merged(unsent, w);
    else letGo([w], w.at);
    keepUnsent();
    if (sent) void catchUp();
  }
}

/**
 * The page is back on a phone: what Boni Android's worker sent while it was hidden (task 109) has left the device's
 * list, and leaves the page's (`stillKept`), so it is not sent again over what another device changed since. A page's
 * next save knows it by its mark, so its text is not taken for one written elsewhere (task 209).
 */
async function forgetSent() {
  // Also the rows made and deleted here that it sent.
  madeHere.read();
  if (resending || !unsentKept) return;
  resending = true;
  try {
    let kept: UnsentWrite[];
    let n: number;
    // Kept here while it was read: what that list does not have was not sent, it is newer.
    do {
      n = keptN;
      kept = fromDevice(await store.read(UNSENT_FILE).catch(() => null));
    } while (n !== keptN);
    const before = unsent;
    unsent = stillKept(unsent, kept, keptAt);
    for (const w of before) if (!unsent.some((x) => x.path === w.path)) failing.delete(w.path);
    unsentKept = kept.length > 0;
    for (const w of keptThen) {
      if (w.kind !== "page") continue;
      const there = kept.find((x) => x.path === w.path);
      const sent = { ...w.patch };
      if (there?.kind === "page")
        for (const k of Object.keys(there.patch) as (keyof PagePatch)[]) delete sent[k];
      if (Object.keys(sent).length) pageSends.sentFor(w.id, sent);
    }
  } finally {
    resending = false;
  }
}

/** A title or a property being typed in is saved when it is left: the window going leaves it. */
export function leaveTyping() {
  const el = document.activeElement;
  // A page's or a note's text (its editor, contenteditable) first takes what the screen shows and it has not read yet
  // (a word being composed on a phone's keyboard), then is left as a field is.
  if (el instanceof HTMLElement && el.isContentEditable) editorLeaving?.();
  if (
    el instanceof HTMLInputElement ||
    el instanceof HTMLTextAreaElement ||
    (el instanceof HTMLElement && el.isContentEditable)
  )
    el.blur();
}
/** What the text editor with the caret does when the window goes (TextRun.tsx): what is on its screen is read. */
let editorLeaving: (() => void) | null = null;
export const onEditorLeaving = (f: (() => void) | null) => {
  editorLeaving = f;
};

/** The server refused the write itself (`refused`): a page with a bad id is not made, a bad value is not saved. */
const refusesPage = (e: unknown) => e instanceof ApiError && refused(e.status);
/**
 * The write did not reach the server or was not taken (it failed, the session is over): it stays kept, and what is on
 * the screen too.
 */
const unreached = (e: unknown) =>
  e instanceof OfflineError ||
  e instanceof NotConfiguredError ||
  (e instanceof ApiError && !refused(e.status));
const noSession = (e: unknown) =>
  e instanceof NotConfiguredError || (e instanceof ApiError && e.status === 401);

/**
 * A write that was not taken is kept on the device; the first since one got through, a notice says so (the session's
 * end has its own).
 */
function keptLater(w: UnsentWrite, e: unknown, fresh: boolean) {
  unsent = unsent.map((x) => (x.path === w.path ? lateWrite(x) : x));
  wasOut = true;
  keepUnsent();
  if (noSession(e)) return;
  // Without a connection it goes by itself once the server is there; one that failed can be asked again now.
  if (noRoom) {
    // Never «queda en este equipo»: closing the browser would lose it.
    if (!unreachable || !noRoomSaid) toast(get().t("save.noRoom"));
  } else if (!unreachable) {
    const there = e instanceof ApiError || e instanceof TimeoutError;
    if (there) saidNotSaved(get().t("save.offline"), w);
    else toast(get().t("save.offline"));
  }
  noRoomSaid = noRoom;
  unreachable = true;
  if (e instanceof ApiError && !fresh) serverFailed(w);
}

/** A write kept here that the server did not take, said with «Reintentar» (problem 273) while it is still kept. */
function saidNotSaved(text: string, w: UnsentWrite) {
  const kept = unsent.some((x) => x.path === w.path && !x.gone);
  toast(
    text,
    kept ? { label: get().t("load.again"), run: () => void saveAgain(text, w) } : undefined,
  );
}
/** «Reintentar»: everything kept goes now; `w`, still not taken, is said again. */
async function saveAgain(text: string, w: UnsentWrite) {
  failing.clear();
  await sendUnsent();
  if (unsent.some((x) => x.path === w.path && !x.gone)) saidNotSaved(text, w);
}
/** The same from the line under the name of a page that is not saved. */
export async function savePageAgain(id: string) {
  flushPage();
  const w = unsent.find((x) => x.kind === "page" && x.id === id);
  if (w) await saveAgain(get().t("page.error"), w);
}

/** A refusal nobody else says: what was typed was not saved. Something in the trash has its own notice. */
function sayRefused(w: UnsentWrite, e: unknown) {
  if (!refusesPage(e) || unsent.some((x) => x.path === w.path && x.gone)) return;
  if (w.kind !== "row") {
    if (e instanceof ApiError && e.status === 413) return toast(whyNot(e, "page"));
    return saidNotSaved(whyNot(e, "page"), w);
  }
  // Of no column the app knows, there is none to look for.
  const known = (get().dataTypes ?? []).some((d) => d.fields.some((f) => f.id in w.values));
  if (!known) return toast(whyNot(e, "row"));
  void holdColumns(w.id, w.values, e).then((held) => {
    if (!held) toast(whyNot(e, "row"));
  });
}

/**
 * What the page settled itself (refused, held in the notice, let go of), out of the desktop's list, which joins the
 * ones its windows keep and only takes out by itself what the server took (unsent.cjs). `at`: when it was sent; with
 * none, all of each, whatever hour its device had then (a clock put back would leave it there).
 */
function letGo(list: readonly UnsentWrite[], at?: number) {
  const until = (w: UnsentWrite) => at ?? Math.max(w.at, Date.now());
  if (hostRef.desktop && list.length)
    hostRef.keepUnsent?.(JSON.stringify(list.map((w) => ({ ...w, at: until(w), dropped: true }))));
}

/**
 * The last write sent of each field (`<path> <field>`), by its turn: a refusal of an older one, whose answer came
 * late, says nothing of the value it has now.
 */
const lastSent = new Map<string, number>();
let turns = 0;
function leaving(w: UnsentWrite): number {
  turns++;
  if (w.kind !== "row") return turns;
  for (const f of Object.keys(w.values)) lastSent.set(`${w.path} ${f}`, turns);
  // The server may have this text from now on, whether or not its answer comes.
  if (w.body !== undefined && w.bodyMade) {
    const { body } = w;
    lastSent.set(`${w.path} body`, turns);
    madeOn(w.id, (made) => alsoSent(made, body));
  }
  return turns;
}

/** What the text of note `id` is made on, here and in its kept write, once something is learnt of it. */
function madeOn(id: string, next: (made: BodyMade) => BodyMade) {
  const known = noteMade.get(id);
  if (known) noteMade.set(id, next(known));
  unsent = unsent.map((x) =>
    x.kind === "row" && x.id === id && x.bodyMade ? { ...x, bodyMade: next(x.bodyMade) } : x,
  );
}

/** The answer to a text of `w` sent in `turn` is about one of before: a newer one of the same note left after it. */
const olderText = (w: UnsentWrite, turn: number) => lastSent.get(`${w.path} body`) !== turn;

/**
 * The server took the text of `w`, sent in `turn`: what is written from now on is made on it, and on none of before
 * (one that another window puts back is that window's change, not to be written over: task 248).
 */
function bodyTaken(w: UnsentWrite, turn: number) {
  joinTries.delete(w.id);
  if (w.kind !== "row" || w.body === undefined || olderText(w, turn)) return;
  const base = w.body;
  madeOn(w.id, () => ({ base, was: [textMark(base)] }));
}

/** The server had taken the text of `w` before, and has another since: what is open of the note shows that one. */
function otherText(w: UnsentWrite, now: unknown, turn: number) {
  const { body } = (now ?? {}) as Partial<DataRow>;
  if (w.kind !== "row" || w.body === undefined || body === undefined || body === w.body) return;
  // Written in since, that goes joined with what the server has.
  const type = typeOfRow(w.id);
  if (type && openNote(w.id) && !olderText(w, turn)) void rowAgain(type, w.id, true);
}

/** The notes whose text, joined, does not fit: what is kept of them is not sent until the person makes it fit. */
const longJoined = new Set<string>();
/** How many times in a row each note's text was joined and refused again. */
const joinTries = new Map<string, number>();
const JOIN_TRIES = 5;

/** What is open of note `id`, in the main area or beside it. */
function openNote(id: string) {
  const slot = docSlot(`row:${id}`);
  const s = get();
  const doc = slot === null ? null : slot ? (s.side?.doc ?? null) : s.rowDoc;
  return doc && { beside: !!slot, doc };
}

/** A note's blocks as they are written here: on the screen, waiting for their pause, or `body`, its kept text. */
function noteHere(id: string, body: string): readonly Block[] {
  const open = openNote(id);
  const mine =
    (open && withoutPut([...open.doc.spec.blocks])) ??
    bodiesPending.get(id) ??
    readMarkdown(body).blocks;
  // What waited for its pause is in it: sent with it, never again over it.
  bodiesPending.delete(id);
  return mine;
}

/** The joined text of note `id` where it is open, and said. */
function showJoined(id: string, r: NoteMerged) {
  const open = openNote(id);
  if (open) {
    rowSources.set(`row:${id}`, r.source);
    // Undo would bring back a version without the other text: its steps start again here.
    if (r.merged) forgetHistory(`row:${id}`);
    const doc = { ...open.doc, spec: { ...open.doc.spec, blocks: r.blocks } };
    if (open.beside) set((now) => (now.side ? { side: { ...now.side, doc } } : {}));
    else set({ rowDoc: doc });
    patchOpenRow(id, (row) => ({ ...row, body: r.text }));
  }
  if (r.merged) toast(get().t("note.merged"));
}

/**
 * The server refused a note's text because it changed elsewhere since it was read (task 245; the last one to save won,
 * in silence): `theirs`, the text it has, and what is written here are joined (core/noteMerge.ts), shown, said and sent.
 * Too long together for a note, the text stays here, said on the note, until it fits (`longNotes`), and what was written
 * here stays on the device, to be joined again if this window goes (`"held"`, `longJoined`). Null when there is nothing to join (it was already), or when it was
 * refused time after time.
 */
function joinNote(id: string, theirs: string): UnsentWrite | "held" | null {
  const w = unsent.find((x): x is RowWrite => x.kind === "row" && x.id === id);
  if (w?.body === undefined || !w.bodyMade) return null;
  // Answered to a request older than one that joined it.
  if (w.bodyMade.was.includes(textMark(theirs))) return null;
  const tries = (joinTries.get(id) ?? 0) + 1;
  joinTries.set(id, tries);
  if (tries > JOIN_TRIES) return null;
  const { base, own } = w.bodyMade;
  const r = mergeNote(base, noteHere(id, w.body), theirs, blockId, own);
  noteIs(id, theirs);
  const long = r.text.length > MAX_LONGTEXT;
  const next = rowWrite(id, w.values, r.text, Date.now(), w.was, noteMade.get(id));
  const made = { ...next, ...lateOf(w) };
  if (long) {
    longJoined.add(id);
    set({ longNotes: { ...get().longNotes, [id]: r.text } });
    keepUnsent();
  } else {
    unsent = unsent.map((x) => (x === w ? made : x));
    if (unsentKept) keepUnsent();
  }
  const closed = !openNote(id);
  if (closed && !long) noteMade.delete(id);
  showJoined(id, r);
  // Nothing on the screen says it otherwise.
  if (closed && long)
    toast(
      get().t("note.tooLong", {
        n: countText(r.text.length),
        max: countText(MAX_LONGTEXT),
      }),
    );
  return long ? "held" : made;
}

/** A row's write to the server (a page's goes through its sender, `pageSends`). */
const put = (w: UnsentWrite): Promise<unknown> =>
  w.kind === "row"
    ? agent.updateRow(w.id, w.values, w.body, w.was, w.bodyMade?.was, w.seen, w.ids)
    : Promise.resolve(null);

/** With no answer after this long (ms), what was typed is on the device too, whatever becomes of the app. */
const KEPT_AFTER = 2_000;
/**
 * Sends a write of what was typed, kept in `unsent` until the server answers it. What goes is the page's or row's
 * whole kept write, `w` merged in: its answer takes the entry out, so a field kept from before goes with it. Without
 * a connection it stays, on the device too, and goes later (`sendUnsent`); the first time, a notice says so.
 * `fresh`: `w` is newer than what the list holds for its page or row (a write sent again is not). `merge`: it is not
 * in the list yet (a page's save puts it there as it is taken, `flushPage`).
 */
function sendWrite(w: UnsentWrite, fresh = true, merge = fresh): Promise<unknown> {
  const sending = sendNow(w, fresh, merge);
  // A server that takes the request and does not answer: the app may be killed before it is given up (task 267).
  const late = setTimeout(() => {
    if (unsent.some((x) => x.path === w.path)) keepUnsent();
  }, KEPT_AFTER);
  const answered = () => clearTimeout(late);
  void sending.then(answered, answered);
  if (w.kind === "row") {
    const all = rowSaves.get(w.id) ?? new Set();
    rowSaves.set(w.id, all);
    const save = sending.then(
      () => true,
      () => false,
    );
    all.add(save);
    void save.then(() => {
      all.delete(save);
      if (!all.size) rowSaves.delete(w.id);
    });
  }
  return sending;
}
/** `w`, about to go, with the names of what it writes (D-119), kept with it for when it goes again. */
function namedHere<W extends UnsentWrite>(w: W): W | RowWrite {
  if (w.kind !== "row") return w;
  const now = named(w, newId);
  if (now !== w) unsent = unsent.map((x) => (x === w ? now : x));
  return now;
}
async function sendNow(w: UnsentWrite, fresh: boolean, merge: boolean): Promise<unknown> {
  if (fresh) forgetStarts();
  if (w.kind === "row" && madeHere.row(w.id)) {
    const made = inMadeRow(w);
    if (made) return made;
    // The server has it since: its text is made on the one that went (`madeChanged`).
    if (w.body !== undefined)
      w = {
        ...rowWrite(w.id, w.values, w.body, w.at, w.was, noteMade.get(w.id) ?? w.bodyMade),
        ...lateOf(w),
      };
  }
  // Written now, it is another write than one of before that said the same and has no answer yet.
  if (merge && w.kind === "row") w = named(w, newId);
  if (merge) pageSends.add(w);
  // A page the server has not made yet: what was typed in it waits, kept, and goes once it is (sendNewPage).
  const kept = namedHere(unsent.find((x) => x.path === w.path) ?? w);
  // Its text waits to be made to fit: only its values go.
  const held = kept.kind === "row" && kept.body !== undefined && longJoined.has(kept.id);
  const all = held
    ? { ...rowWrite(kept.id, kept.values, undefined, kept.at, kept.was), ...lateOf(kept) }
    : kept;
  if (held && !Object.keys(kept.values).length) return null;
  // It names a row that is not on the server yet: after it.
  const waitsForRow = all.kind === "row" && madeHere.namesOne(all.values);
  if (waitsForRow) {
    unsent = unsent.map((x) => (x.path === w.path ? lateWrite(x) : x));
    keepUnsent();
    if (!resending)
      void madeHere.sendRows().then((how) => {
        if (how === "done" && !madeHere.namesOne(all.values))
          void sendWrite(w, false).catch((e) => sayRefused(w, e));
      });
    return null;
  }
  if (creating(unsent, w.id) || all.kind === "new-page") {
    // The device holds the list already (no connection): this goes into it at once, not only as the window goes.
    if (unsentKept) keepUnsent();
    return null;
  }
  const sent = Date.now();
  const turn = leaving(all);
  const listed = unsent.some((x) => x.path === w.path);
  try {
    // A page's goes as its kept write is when its turn comes, and is taken out there (core/pageSend.ts).
    if (all.kind === "page") {
      const r = await pageSends.send(all.id);
      failing.delete(w.path);
      // Null: held here, nothing went.
      if (r) {
        unreachable = false;
        notHeld(all);
        await keepLastPage(all.id);
      }
      return r;
    }
    if (all.kind === "row" && all.late) return await sendLate(all, sent, turn);
    const r = await put(all);
    unreachable = false;
    bodyTaken(all, turn);
    settleUnsent(w.path, sent, held ? all : undefined);
    notHeld(all);
    otherText(all, r, turn);
    if (all.kind === "row" && Object.keys(all.values).length) rowsChanged(typeOfRow(all.id));
    return r;
  } catch (e) {
    if (unreached(e)) {
      keptLater(all, e, fresh);
      throw e;
    }
    unreachable = false;
    // Answered and not on the server: until it is, joined and sent again maybe, it is nowhere but here. The app killed
    // before that answer would lose it (task 320); what is let go of below leaves the device then.
    if (all.kind === "row" && unsent.some((x) => x.path === w.path)) keepUnsent();
    if (isGone(e) && holdGone(all, e)) throw e;
    if (all.kind === "page") {
      // Kept and said on the page (core/pageSend.ts), unless there is no such page: then it went.
      if (!unsent.some((x) => x.path === all.path)) letGo([all], sent);
      throw e;
    }
    // Its column is another since (`seen`): it goes to be joined, by what it said.
    if (e instanceof ApiError && e.code === "columns-changed") {
      void loadDataTypes();
      // Sent twice at once (as it was written, and by the minute's turn), the other one was answered first: what became
      // of it is decided and said, and sent again as it is it would be refused with no end (task 340).
      if (listed && !unsent.some((x) => x.path === w.path)) return null;
      unsent = unsent.map((x) => (x.path === w.path ? lateWrite(x) : x));
      return sendWrite(lateWrite(w), false);
    }
    const changed = changedIn(e);
    if (changed) return holdChanged(all, changed, sent, turn);
    const theirs = textChangedIn(e);
    if (theirs !== null) {
      // The newer text has its own answer: joined with what the server had then, what came since would be lost.
      if (olderText(all, turn)) return null;
      const joined = joinNote(all.id, theirs);
      if (joined === "held") {
        failing.delete(w.path);
        return sendWrite(w, false);
      }
      if (joined) return sendWrite(joined, false);
      // Joined already, and on its way.
      if (!joinTries.has(all.id) || (joinTries.get(all.id) ?? 0) <= JOIN_TRIES) return null;
      joinTries.delete(all.id);
      keptLater(all, e, fresh);
      throw e;
    }
    const parts = partsOf(all);
    if (parts.length > 1) return sendParts(parts, w, sent, fresh);
    unlessTaken(goesRefused(all, sent, e));
    settleUnsent(w.path, sent);
    throw e;
  }
}

/**
 * Written in a row the server does not have yet: it goes in that row's own entry (DT-47), and with it. The row as it
 * is then; null when the server has it, and this is a change of it as any other.
 */
function inMadeRow(w: RowWrite): DataRow | null {
  if (!madeHere.row(w.id)) return null;
  let { body } = w;
  // Another window may have written in it, or sent it, since this one last looked.
  madeHere.read();
  const there = madeHere.row(w.id)?.body;
  const base = w.bodyMade?.base;
  if (body !== undefined && there !== undefined && base !== undefined && there !== base) {
    const joined = mergeNote(base, readMarkdown(body).blocks, there, blockId, w.bodyMade?.own);
    if (joined.text !== body && joined.text.length <= MAX_LONGTEXT) {
      body = joined.text;
      showJoined(w.id, joined);
    }
  }
  if (!madeHere.edit(w.id, w.values, body)) return null;
  const e = madeHere.row(w.id);
  if (!e) return null;
  if (body !== undefined) noteIs(w.id, body);
  if (get().lost) madeLater();
  else void madeHere.sendRows().then((how) => how === "out" && madeLater());
  return rowOfMade(e);
}

/** The values of `w` in these fields, or in the rest. */
const picked = (values: Record<string, DataValue>, fields: readonly string[], rest = false) =>
  Object.fromEntries(Object.entries(values).filter(([f]) => fields.includes(f) !== rest));

/**
 * What did not arrive as it was written goes to be joined with what the row is now (DT-48): what goes in, what waits
 * in the Bandeja, and what stays here, each said by the answer.
 */
async function sendLate(w: RowWrite, sent: number, turn: number): Promise<unknown> {
  const whose = account;
  const a = await agent.offerRow(w.id, w, w.entry ?? w.path, w.bodyMade?.was);
  // Answered with another account in: it waits for its own, and sent again it does nothing more.
  if (account !== whose) return null;
  unreachable = false;
  failing.delete(w.path);
  arrived(1, a.clashed);
  const went = rowWrite(w.id, picked(w.values, a.not, true), a.text ? undefined : w.body, w.at);
  bodyTaken(went, turn);
  settleUnsent(w.path, sent, went);
  notHeld(went);
  if (a.not.length) await holdNot(w.id, picked(w.values, a.not), a, sent);
  if (Object.keys(w.values).length) rowsChanged(typeOfRow(w.id));
  if (a.row) rowEverywhere(a.row, Object.keys(w.values));
  otherText(went, a.row, turn);
  if (a.text && !olderText(w, turn)) {
    const joined = joinNote(w.id, a.text.now);
    if (joined && joined !== "held") return sendWrite(joined, false);
  }
  return a.row && overRow(a.row, unsent);
}

/** Row `now` of the server's wherever it is on the screen, with what is still on its way over it. */
function rowEverywhere(now: DataRow, fields: readonly string[]) {
  const row = overRow(now, unsent);
  for (const type of new Set([
    ...Object.keys(get().rows),
    ...Object.values(get().tables).map((t) => t.type),
  ])) {
    const here = rowOf(type, row.id);
    if (here) putRow(type, here.type ? { ...row, type: here.type } : row);
  }
  openRowTakes(row.id, Object.fromEntries(fields.map((f) => [f, row.values[f] ?? null])));
}

/**
 * What the row has no place for (moved to another collection, a column that is gone, a record that is no more) waits in
 * the notice with its reason (DT-49), and is not sent again.
 */
async function holdNot(
  id: string,
  values: Record<string, DataValue>,
  a: Pick<Offered, "row" | "name" | "columns">,
  sent: number,
) {
  const path = rowWrite(id, {}, undefined, 0).path;
  const noColumn: Offered["columns"][string] = { type: "", name: "", gone: false };
  const cells = Object.entries(values).map(([field, typed]): Held => {
    const cell = { kind: "cell" as const, path, id, field, typed, now: null };
    const { gone, said, ...column } = a.columns[field] ?? noColumn;
    if (gone) return { ...cell, column };
    // Its column is there, and does not take that value; or it is one of another collection than the row's.
    const same = get().dataTypes?.find((d) => d.id === a.row?.type)?.fields;
    return {
      ...cell,
      typed: said ?? typed,
      moved: same?.some((f) => f.id === field && (!column.name || f.name === column.name))
        ? ""
        : a.name,
      name: column.name,
    };
  });
  const other = (h: Held) => h.path !== path || h.kind !== "cell" || !(h.field in values);
  set((s) => ({ held: [...s.held.filter(other), ...cells] }));
  if (cells.some((c) => c.kind === "cell" && c.column)) void loadDataTypes();
  unsent = unsent.flatMap((x) =>
    x.path === path && x.at <= sent ? (withoutFields(x, Object.keys(values)) ?? []) : x,
  );
  // Out of the device's list once the notice's cells are on it: a window gone in between has one of the two.
  await heldSaved;
  letGo([rowWrite(id, values, undefined, sent)], sent);
  if (unsentKept) keepUnsent();
  sayWaiting();
}

/** A row made here is on the server (`more`: written in since, it goes again). */
async function rowArrived(e: NewRow, a: Offered, more: boolean) {
  unreachable = false;
  if (more) return;
  arrived(1, a.clashed);
  const now = a.row;
  if (!now) {
    // In the trash already, from another device: as any that goes there.
    dropRows(e.type, [e.id]);
    rowsChanged(e.type);
    return;
  }
  const at = Date.now();
  // A relation to another that was not made yet goes after it, as a change; anything else has no place there.
  const not = picked(e.values, a.not);
  const later = Object.keys(not).filter((f) => madeHere.namesOne({ [f]: not[f] ?? null }));
  if (later.length) {
    const was = Object.fromEntries(later.map((f) => [f, [now.values[f] ?? null]]));
    unsent = merged(
      unsent,
      lateWrite(asSeen(e.type, rowWrite(e.id, picked(not, later), undefined, at, was))),
    );
  }
  if (a.text) {
    const base = a.text.base ?? "";
    const made = { base, was: [textMark(base)] };
    unsent = merged(unsent, lateWrite(rowWrite(e.id, {}, e.body, at, undefined, made)));
  }
  if (later.length || a.text) keepUnsent();
  const no = picked(not, later, true);
  if (Object.keys(no).length) await holdNot(e.id, no, a, at);
  rowEverywhere(now, Object.keys(e.values));
  rowsChanged(e.type);
  if (openNote(e.id)) {
    void askRelated(e.id);
    // What was written in it elsewhere meanwhile was not put on the screen (`rowCame`).
    if (!a.text) void rowAgain(e.type, e.id);
  }
  if (a.text) {
    const joined = joinNote(e.id, a.text.now);
    if (joined && joined !== "held") void sendWrite(joined, false).catch(() => undefined);
  }
}

/**
 * A row deleted here is in the trash of the server; or it is not, and the Bandeja asks (`asked`), or it was brought back
 * before this came (`back`).
 */
function dropArrived(e: DropRow, { asked, back }: { asked: boolean; back: boolean }) {
  unreachable = false;
  neverSent.delete(e.id);
  arrived(1, asked ? 1 : 0);
  if (!asked) {
    const path = rowWrite(e.id, {}, undefined, 0).path;
    letGo(unsent.filter((w) => w.path === path));
    unsent = unsent.filter((w) => w.path !== path);
    keepUnsent();
  }
  rowsChanged(e.type);
  if ((asked || back) && get().rows[e.type]) void loadRows(e.type);
  void loadTree();
}

/** Why the server did not take a row made or deleted here, to be said with it. */
function whyRefused(e: unknown): Refused {
  if (!(e instanceof ApiError)) return { code: "" };
  const { type, collection, purged } = (e.body ?? {}) as Record<string, unknown>;
  return {
    code: purged === true ? "purged" : e.code,
    ...(typeof type === "string" ? { type } : {}),
    ...(typeof collection === "string" ? { collection } : {}),
  };
}

/** The list of what was made here is another (`was`, before). */
function madeChanged(was: readonly MadeEntry[]) {
  for (const e of was)
    if (e.kind === "new-row" && !madeHere.row(e.id) && noteMade.has(e.id))
      // It went to the server with this text, from here, another window or the app: what is written now is made on it.
      noteIs(e.id, e.body);
  sayWaiting();
}

/** What waits to be sent, for the bar and its list. */
function sayWaiting() {
  const { waits } = get();
  if (waits.unsent !== unsent || waits.made !== madeHere.entries)
    set({ waits: { unsent, made: madeHere.entries } });
}

/** Something waited for the network since the last time all of it went. */
let wasOut = false;
/** How much of what waited has arrived in this sending, and how much of it waits in the Bandeja. */
let tally: { sent: number; asked: number } | null = null;
function arrived(sent: number, asked: number) {
  if (!tally) return;
  tally.sent += sent;
  tally.asked += asked;
}
/** All that waited has gone: said once, with what clashed (§11.2). */
function sayArrived() {
  const { t } = get();
  const n = tally?.sent ?? 0;
  const asked = tally?.asked ?? 0;
  if (!n || !wasOut) return;
  const said = n === 1 ? t("waits.sent.one") : t("waits.sent", { n });
  if (!asked) return toast(said);
  toast(`${said} · ${t("waits.asked", { n: asked })}`, { label: t("waits.see"), run: showInbox });
}

/** The server's copy of each page as this window last had it: what a page with no kept write is changed on (task 209). */
const pageBases = new Map<string, Page>();

/**
 * The pages' saves (core/pageSend.ts): one at a time, each on the version the last left, merged with what changed
 * elsewhere when the server refuses it as stale; held when past a limit or refused, said on the page.
 */
const pageSends = pageSender({
  list: () => unsent,
  put: (list) => {
    unsent = list;
    if (unsentKept) keepUnsent();
  },
  bases: pageBases,
  update: (id, body) => agent.updatePage(id, body),
  stale: stalePage,
  // Not reached, or the server failing: kept as it is; in the trash too, for its notice (`holdGone`, task 211). Any
  // other error is a refusal (none of the page's own: 0).
  refused: (e) => (unreached(e) || isGone(e) ? null : e instanceof ApiError ? e.status : 0),
  open: (id) => {
    const page = get().page;
    return page?.id === id ? sideOf(page) : null;
  },
  pending: (id) => (pending?.id === id ? pending.patch : null),
  keep: () => keepUnsent(),
  merged: (id, got, changed) => {
    // What waited for its pause is in the merge: sent with it, never again over it.
    if (pending?.id === id) {
      clearTimeout(pending.timer);
      pending = null;
    }
    const s = get();
    const open = s.page?.id === id ? s.page : null;
    if (open) {
      // Undo would bring back a version without the other window's text: its steps start again here.
      if (changed) forgetHistory(id);
      set({ page: { ...open, ...got } });
    }
    set({
      pages:
        s.pages?.map((p) => (p.id === id ? { ...p, title: got.title, icon: got.icon } : p)) ?? null,
    });
    if (changed) toast(s.t("page.merged"));
  },
  held: (pageHeld) => {
    set({ pageHeld });
    // Not sent until it is changed, maybe hours: on the device from now on, with every change of it (task 209).
    if (!unsentKept && Object.keys(pageHeld).length) keepUnsent();
  },
  newId: blockId,
  now: Date.now,
});

/**
 * The server refused a write that held more than one thing (a cell of a column deleted elsewhere, kept with the
 * note's text): each part goes alone, once, so only what it refuses is lost, and that is said. `w`: what the caller
 * sent; a refusal of it is thrown, as of any write, for the caller to say; of something kept from before, said here.
 */
async function sendParts(
  parts: readonly UnsentWrite[],
  w: UnsentWrite,
  sent: number,
  fresh: boolean,
): Promise<unknown> {
  let last: unknown = null;
  let own: unknown = null;
  let older: { part: UnsentWrite; e: unknown } | null = null;
  let stopped: unknown = null;
  const leaves: Leaving[] = [];
  for (const part of parts) {
    // Changed here again meanwhile: that write holds what is left of this one.
    if (unsent.some((x) => x.path === part.path && x.at > sent)) break;
    const turn = leaving(part);
    try {
      last = await put(part);
      bodyTaken(part, turn);
      settleUnsent(part.path, sent, part);
      notHeld(part);
      if (part.kind === "row" && Object.keys(part.values).length) rowsChanged(typeOfRow(part.id));
    } catch (e) {
      const changed = part.kind === "row" ? changedIn(e) : null;
      const theirs = textChangedIn(e);
      if (theirs !== null) {
        // The text goes joined, with whatever else is still kept of the row.
        const joined = olderText(part, turn) ? null : joinNote(part.id, theirs);
        if (joined && joined !== "held") last = await sendWrite(joined, false);
      } else if (changed) {
        showChanged(part, changed, sent, turn);
        last = changed.row;
      } else if (isGone(e) && holdGone(part, e)) {
        stopped = e;
        break;
      } else if (unreached(e)) {
        keptLater(part, e, fresh);
        stopped = e;
        break;
      } else {
        leaves.push(...goesRefused(part, sent, e));
        settleUnsent(part.path, sent, part);
        if (carries(w, part)) own ??= e;
        else older ??= { part, e };
      }
    }
  }
  if (!stopped) failing.delete(w.path);
  unlessTaken(leaves);
  if (older) sayRefused(older.part, older.e);
  if (own) throw own;
  if (stopped) throw stopped;
  return last;
}

/** The server took nothing of `w`, and it is not sent again: out of the device's list, now or once the notice has it. */
function goesRefused(w: UnsentWrite, sent: number, e: unknown): Leaving[] {
  if (w.kind !== "row" || !(e instanceof ApiError) || e.code !== "bad-field") {
    letGo([w], sent);
    return [];
  }
  const it = { w, sent, taken: false };
  toNotice.push(it);
  return [it];
}

/**
 * The answer to a write of `path` that left at `sent`. `carried`: what it held, when it was not the whole kept write
 * (another part of the app writing the same note): only that is taken out of the list (task 106).
 */
function settleUnsent(path: string, sent: number, carried?: UnsentWrite) {
  const before = JSON.stringify(unsent);
  unsent = answered(unsent, path, sent, carried);
  // Another part of the app's answer says nothing of the kept write itself, which may still fail.
  if (!carried) failing.delete(path);
  if (unsentKept && JSON.stringify(unsent) !== before) keepUnsent();
  else sayWaiting();
}

// ---------- a tab that is behind (task 211): what was typed over something deleted or changed elsewhere ----------

/** The rows in the trash that went there with their collection, and its name, as the server last said. */
const goneWith = new Map<string, string>();
/** The notice says what is in the trash with something typed kept for it (`gone` in the list). */
function showGone() {
  const s = get();
  const titleOf = (w: UnsentWrite) => {
    const known = s.held.find((h) => h.kind !== "cell" && h.path === w.path);
    if (known && known.kind !== "cell" && known.title) return known.title;
    if (w.kind !== "row")
      return (
        (w.kind === "page" ? w.patch.title : "") ||
        (s.page?.id === w.id ? s.page.title : s.pages?.find((p) => p.id === w.id)?.title) ||
        // Out of the list, and the window loaded again: the name of the copy it was written on.
        (w.kind === "page" ? w.base?.title : "") ||
        ""
      );
    for (const def of s.dataTypes ?? []) {
      const row = rowOf(def.id, w.id) ?? openedRow(w.id) ?? undefined;
      const title = row?.values[def.titleField];
      if (typeof title === "string" && title) return title;
    }
    return s.recent.find((r) => r.id === w.id)?.title ?? "";
  };
  const gone = unsent.flatMap((w): Held[] =>
    w.gone && w.kind !== "new-page"
      ? [
          {
            kind: w.kind,
            path: w.path,
            id: w.id,
            title: titleOf(w),
            ...(w.purged ? { purged: true as const } : {}),
            ...(goneWith.has(w.id) ? { collection: goneWith.get(w.id) as string } : {}),
          },
        ]
      : [],
  );
  const stays = (h: Held) =>
    h.kind === "cell" || (h.away === true && !gone.some((g) => g.path === h.path));
  if (!gone.length && s.held.every(stays)) return;
  set({ held: [...gone, ...s.held.filter(stays)] });
}

/**
 * The server answered that what was written to is in the trash (problem 10): what was typed stays on the screen and
 * kept, it is not sent again by itself, and the notice offers «Restaurar»; deleted for good (task 244), it offers to
 * keep what was typed. False for a row that stands for something else (of «Mis datos», of «Automatizaciones»): refused
 * as before.
 */
function holdGone(w: UnsentWrite, why: unknown): boolean {
  if (w.kind === "row" && (dataRowTarget(w.id) ?? automationRowTarget(w.id))) return false;
  // Deleted here too: there is nothing to say of what was written in it before.
  if (madeHere.gone(w.id)) {
    letGo([w]);
    unsent = unsent.filter((x) => x.path !== w.path);
    keepUnsent();
    return true;
  }
  // Later than the request the server just answered: a list the desktop has from before does not take the mark out.
  // In the trash is a 410 of every server since 0.8.131: a 404 is something no «Restaurar» finds, whether or not it
  // says that it was deleted for good (0.8.134 does not).
  const purged = why instanceof ApiError && why.status === 404;
  const { collection } = whyRefused(why);
  if (collection) goneWith.set(w.id, collection);
  else goneWith.delete(w.id);
  unsent = unsent.map((x) => {
    if (x.path !== w.path) return x;
    const { purged: _, ...rest } = x;
    const at = Math.max(x.at, Date.now());
    return { ...rest, gone: true, ...(purged ? { purged } : {}), at } as UnsentWrite;
  });
  failing.delete(w.path);
  keepUnsent();
  showGone();
  return true;
}

/** What the notice took to be in the trash was deleted for good: it says so and no longer offers «Restaurar». */
function markPurged(id: string) {
  unsent = unsent.map((x) => (x.id === id && x.gone ? { ...x, purged: true } : x));
  if (unsent.some((x) => x.id === id)) keepUnsent();
  set({
    held: get().held.map((h) => (h.id === id && h.kind !== "cell" ? { ...h, purged: true } : h)),
  });
}

/** The write goes again as any other: «Restaurar», or what it was for is back (restored in another tab). */
function notGone(id: string): UnsentWrite | undefined {
  unsent = unsent.map((x) => {
    if (x.id !== id) return x;
    const { gone: _, purged: _p, ...rest } = x;
    return rest as UnsentWrite;
  });
  showGone();
  return unsent.find((x) => x.id === id);
}

/**
 * A page or a row just read from the server, or restored in «Papelera», had something typed kept while it was in the
 * trash: it goes now, and its notice with it.
 */
async function backAgain(id: string) {
  notAway(id);
  if (!unsent.some((w) => w.gone && w.id === id)) return;
  const w = notGone(id);
  if (w) await sendWrite(w, false).catch((e) => sayRefused(w, e));
}

/**
 * The server refused a row's write because some of its fields changed since they were read (problem 22): they are
 * held (`showChanged`), and the rest of the write goes.
 */
async function holdChanged(
  w: UnsentWrite,
  changed: { fields: string[]; row: DataRow },
  sent: number,
  turn: number,
): Promise<unknown> {
  if (!showChanged(w, changed, sent, turn)) return changed.row;
  const rest = unsent.find((x) => x.path === w.path);
  if (!rest) return changed.row;
  try {
    return await sendWrite(rest, false);
  } catch (e) {
    if (unreached(e) || isGone(e)) throw e;
    sayRefused(rest, e);
    return changed.row;
  }
}

/**
 * The fields that changed elsewhere show their new values, and what was typed in them waits in the notice (and in the
 * cell's editor). False, and nothing done, when what was refused is older than what was sent of them since.
 */
function showChanged(
  w: UnsentWrite,
  changed: { fields: string[]; row: DataRow },
  sent: number,
  turn: number,
): boolean {
  // Changed here again since the request left: that write says it, with what it knows. The same if that one went and
  // was answered before this one.
  const later = unsent.some((x) => x.path === w.path && x.at > sent);
  const fields = changed.fields.filter((f) => lastSent.get(`${w.path} ${f}`) === turn);
  if (later || !fields.length || w.kind !== "row") return false;
  unsent = unsent.flatMap((x) => (x.path === w.path ? (withoutFields(x, fields) ?? []) : x));
  const cells = fields.map(
    (field): Held => ({
      kind: "cell",
      path: w.path,
      id: w.id,
      field,
      typed: w.values[field] ?? null,
      now: changed.row.values[field] ?? null,
    }),
  );
  notHeld(w);
  set({ held: [...get().held, ...cells] });
  // Out of the device's list once the notice's cells are on it: a window gone in between has one of the two.
  const typed = Object.fromEntries(cells.map((c) => [c.kind === "cell" ? c.field : "", null]));
  void heldSaved.then(() => {
    letGo([rowWrite(w.id, typed, undefined, sent)], sent);
    if (unsentKept) keepUnsent();
  });
  rowEverywhere(changed.row, fields);
  return true;
}

/**
 * The server refused what was written in a row's fields: the collections are read again, and what was typed in a column
 * deleted elsewhere waits in the notice, which can bring the column back (problem 90); its table no longer has it.
 * False when no column of these is gone: the refusal is another. `before`: the collections as they were when it was
 * written, for a column the app has since learnt is gone. When they cannot be read, the refusal `e` says it of the only
 * one there is (task 343: with the network cut just then, what was typed was dropped).
 */
async function holdColumns(
  id: string,
  values: Record<string, DataValue>,
  e: unknown,
  before = get().dataTypes ?? [],
): Promise<boolean> {
  const path = rowWrite(id, {}, undefined, 0).path;
  const leaves = takeToNotice(path, values);
  const here = sessionHere();
  const held = await columnsHeld(path, id, values, e, before, here);
  if (held) await heldSaved;
  // The account went as this was being asked: nothing of it is said to another, and it waits for its own.
  if (!here()) waitAgain(leaves);
  else inNotice(leaves);
  return held || !here();
}
async function columnsHeld(
  path: string,
  id: string,
  values: Record<string, DataValue>,
  e: unknown,
  before: readonly DataType[],
  here: () => boolean,
): Promise<boolean> {
  const read = await loadDataTypes();
  if (!here()) return false;
  const now = read && !isKept("types") ? read : null;
  const noField =
    e instanceof ApiError && e.code === "bad-field" && Object.keys(values).length === 1;
  const gone = (field: string) =>
    now ? !now.some((d) => d.fields.some((f) => f.id === field)) : noField;
  const cells = Object.entries(values).flatMap(([field, typed]): Held[] => {
    // The collection the column was of, not a daughter that had it from her.
    const had = before.filter((d) => d.fields.some((f) => f.id === field));
    const home = had.find((d) => d.fields.some((f) => f.id === field && !f.inherited)) ?? had[0];
    const name = home?.fields.find((f) => f.id === field)?.name;
    if (!home || !name || !gone(field)) return [];
    return [{ kind: "cell", path, id, field, typed, now: null, column: { type: home.id, name } }];
  });
  if (!cells.length) return false;
  set((s) => ({
    held: [
      ...s.held.filter((h) => h.path !== path || h.kind !== "cell" || !(h.field in values)),
      ...cells,
    ],
  }));
  return true;
}

/** What a write that arrived (or a newer refusal) says of leaves the notice. */
function notHeld(w: UnsentWrite) {
  const held = get().held.filter(
    (h) => h.path !== w.path || (h.kind === "cell" && !(w.kind === "row" && h.field in w.values)),
  );
  if (held.length !== get().held.length) set({ held });
}

/** The notice's «Restaurar»: back from the trash on the server, then what was typed is saved in it. */
export async function restoreHeld(h: Held) {
  if (h.kind === "cell") return;
  const t = get().t;
  const failed = (e: unknown) => toast(whyNot(e, h.kind === "page" ? "page" : "row"));
  let collection: string | undefined;
  try {
    if (h.kind === "page") await agent.restorePage(h.id);
    else collection = (await agent.restoreRow(h.id))?.collection;
  } catch (e) {
    if (isPurged(e)) {
      markPurged(h.id);
      return toast(t("trash.purged"));
    }
    // Not in the trash any more: restored in another tab.
    if (!isGone(e)) return failed(e);
  }
  notAway(h.id);
  const w = notGone(h.id);
  try {
    if (w) await sendWrite(w, false);
  } catch (e) {
    if (!unreached(e)) return failed(e);
  }
  if (h.kind === "page") await loadPages();
  else {
    if (collection) await afterMyData();
    void loadTree();
    rowsChanged();
    for (const [type, r] of Object.entries(get().rows))
      if (r.rows.some((x) => x.id === h.id)) void loadRows(type);
  }
  if (collection) toast(t("db.restoredWith", { name: collection }));
  else toast(t(h.kind === "page" ? "page.restored" : "db.restored"));
}

/** What was typed in a row and is kept: its values and its text; null when nothing is. */
export function typedInRow(h: Held) {
  const w = unsent.find((x) => x.path === h.path);
  return w?.kind === "row" ? { values: w.values, body: w.body } : null;
}

/** What was typed in a page deleted for good, or the page as this window has it: a page of its own from now on. */
export async function keepAsNewPage(h: Held) {
  if (h.kind !== "page") return;
  if (pending?.id === h.id) flushPage();
  const old = unsent.filter((w) => w.path === h.path);
  const w = old.find((x): x is PageWrite => x.kind === "page");
  const known = w?.base ?? pageBases.get(h.id);
  const { page } = get();
  const was = page?.id === h.id ? sideOf(page) : { ...(known ? sideOf(known) : {}), ...w?.patch };
  const { title = "", icon = "", spec } = was;
  const made = newPageWrite(entityId("e"), null, Date.now());
  // Both in one step, on the device before the old one leaves it: the text is never in neither.
  unsent = [...unsent.filter((x) => x.path !== h.path), made];
  pageSends.add(
    pageWrite(
      made.id,
      { ...(title ? { title } : {}), ...(icon ? { icon } : {}), ...(spec ? { spec } : {}) },
      Date.now(),
    ),
  );
  keepUnsent();
  letGo(old);
  const shown = madePage(made.id);
  forgetRecent(h.id);
  set((s) => ({
    held: s.held.filter((x) => x.path !== h.path),
    pages: [...(s.pages ?? []).filter((p) => p.id !== h.id), shown],
    ...(mainWindow ? { page: shown, view: { kind: "page" as const, id: made.id } } : {}),
  }));
  noteRecent({ kind: "page", id: made.id, title });
  toast(get().t("stale.savedPage"));
  await sendNewPage(made).catch(() => undefined);
}

/**
 * The notice's «Sobrescribir»: what was typed in a cell written over the value it was shown to have now; or
 * «Restaurar», when its column was deleted.
 */
export async function replaceHeld(h: Held) {
  if (h.kind !== "cell") return;
  // Its column back first (in another tab it may be already), with the values it had.
  if (h.column) {
    try {
      await agent.restoreColumn(h.column.type, h.field);
    } catch (e) {
      if (!isGone(e) && !(e instanceof ApiError && e.status === 404)) return toast(columnError(e));
    }
    await loadDataTypes();
  }
  const type =
    Object.entries(get().rows).find(([, r]) => r.rows.some((x) => x.id === h.id))?.[0] ??
    Object.values(get().tables).find((t) => t.rows.some((x) => x.id === h.id))?.type ??
    "";
  await editRowValue(type, h.id, h.field, h.typed, h.column ? undefined : h.now);
  // Arrived, it left the notice (`notHeld`); with no connection the write is kept and goes later. Refused, it stays
  // in the notice: nowhere else has what was typed.
  if (unsent.some((w) => w.path === h.path && w.kind === "row" && h.field in w.values))
    set({ held: get().held.filter((x) => x !== h) });
}

/** The cells of the notice on the device, so a window closed or loaded again before the person decides has them. */
const HELD_FILE = "held-cells.json";
type HeldCell = Extract<Held, { kind: "cell" }>;
const cellsOf = (held: readonly Held[]) => held.filter((h): h is HeldCell => h.kind === "cell");
/** A cell as the device keeps it: `by`, the account it was typed in, the only one it is shown to. */
type KeptCell = HeldCell & { by?: string };
const cellOf = (k: KeptCell, user: string) => !k.by || k.by === user;
/** Two windows may each have another value of one column there: both are asked about. */
const sameCell = (a: HeldCell, b: HeldCell) =>
  a.path === b.path && a.field === b.field && JSON.stringify(a.typed) === JSON.stringify(b.typed);
/** One window at a time, where the page can say so: read, changed and written back, two at once would lose a cell. */
const oneAtATime = (job: () => Promise<void>): Promise<void> => alone(HELD_FILE, job);
/** `job` with no other window doing its own of that name at the same time. */
function alone<T>(name: string, job: () => Promise<T>): Promise<T> {
  // The types of the lib say it gives back what `job` does.
  const locked = (navigator as Partial<Navigator>).locks?.request(name, job);
  return (locked as Promise<T> | undefined) ?? job();
}
/** This window shows what others left undecided (the main one; the peek shows only its own). */
let holdsCells = false;
/** The device has every cell the notice has had. */
let heldSaved: Promise<void> = Promise.resolve();
async function heldKept(): Promise<KeptCell[]> {
  const list = await readJson<unknown>(store, HELD_FILE).catch(() => null);
  const ok = (x: unknown): x is KeptCell => {
    const h = x as Partial<Record<string, unknown>> | null;
    return (
      h?.kind === "cell" &&
      [h.path, h.id, h.field].every((v) => typeof v === "string") &&
      h.typed !== undefined &&
      h.now !== undefined
    );
  };
  return Array.isArray(list) ? list.filter(ok) : [];
}

/** This account's cells of the device's in the notice, but for those it has already. */
function addHeld(cells: readonly KeptCell[]) {
  const news = cells
    .filter((k) => cellOf(k, account) && !cellsOf(get().held).some((h) => sameCell(h, k)))
    .map(({ by: _, ...k }) => k);
  if (news.length) set((s) => ({ held: [...s.held, ...news] }));
}

/**
 * Each change of the notice's cells is written, beside what another window, tab or account left there. `show`: what
 * the last window left undecided (`cells`) is back in the notice.
 */
function keepHeld(show: boolean, cells: readonly KeptCell[]) {
  holdsCells = show;
  addHeld(cells);
  useStore.subscribe((s, before) => {
    // The account left with them: they wait on the device.
    if (s.held === before.held || away) return;
    const [now, was] = [cellsOf(s.held), cellsOf(before.held)];
    if (JSON.stringify(now) === JSON.stringify(was)) return;
    const by = account;
    heldSaved = heldSaved.then(() =>
      oneAtATime(async () => {
        const left = (await heldKept()).filter(
          (k) => !cellOf(k, by) || ![...now, ...was].some((h) => sameCell(h, k)),
        );
        await keep(HELD_FILE, [...left, ...now.map((h) => (by ? { ...h, by } : h))]);
      }),
    );
  });
}

/** What a page or row that waits is called, as the screens have it. */
export function waitingTitle(w: Waiting): string {
  if (w.drop) return w.drop.title;
  const s = get();
  if (w.kind === "page")
    return (
      w.page?.patch.title ??
      s.pages?.find((p) => p.id === w.id)?.title ??
      w.page?.base?.title ??
      s.recent.find((r) => r.id === w.id)?.title ??
      ""
    );
  for (const def of s.dataTypes ?? []) {
    const v = w.made?.type === def.id ? w.made.values : null;
    const title = { ...(v ?? rowOf(def.id, w.id)?.values), ...w.row?.values }[def.titleField];
    if (typeof title === "string" && title) return title;
  }
  // Of a collection that is not here any more: the first thing written in it.
  const some = Object.values(w.made?.values ?? {}).find((v) => typeof v === "string" && v);
  return s.recent.find((r) => r.id === w.id)?.title || (some as string | undefined) || "";
}

/** «Restaurar» of that list: what is in the trash and stopped it is back, and it goes. */
export async function restoreWaiting(w: Waiting) {
  if (!w.made) {
    const path = w.row?.path ?? w.page?.path;
    if (path) await restoreHeld({ kind: w.kind, path, id: w.id, title: waitingTitle(w) });
    return;
  }
  const type = w.why?.type;
  try {
    await broughtBack(agent.restoreRow(type ? SYS.data.row + type : w.id));
  } catch (e) {
    return toast(type ? treeError(e) : whyNot(e, "row"));
  }
  madeHere.retry(w.id);
  if (type) await afterMyData();
  await sendUnsent();
}

/**
 * «Descartar» of the list of what waits (DT-49): it is not sent, and the screens have again what the server said last.
 * A deletion, discarded, brings the row back; a row the server may have already goes to the trash there.
 */
export async function discardWaiting(w: Waiting) {
  const { id } = w;
  const path = w.row?.path;
  const its = unsent.filter((x) => (path ? x.path === path : x.kind !== "row" && x.id === id));
  letGo(its);
  unsent = unsent.filter((x) => !its.includes(x));
  bodiesPending.delete(id);
  keepUnsent();
  set({ held: get().held.filter((h) => h.kind === "cell" || !its.some((x) => x.path === h.path)) });
  if (w.drop) {
    const { type } = w.drop;
    await bringRowBack(id).catch((e) => toast(whyNot(e, "row")));
    rowsChanged(type);
    if (get().rows[type]) await loadRows(type);
    return;
  }
  if (w.made) {
    if (w.made.tried && !w.why) await removeRow(w.made.type, id);
    else madeHere.forget(id);
    forgetRecent(id);
    dropRows(w.made.type, [id]);
    return rowsChanged(w.made.type);
  }
  if (w.kind === "page") {
    const v = get().view;
    const open = v.kind === "page" && v.id === id;
    if (open) set({ page: null });
    await loadPages();
    if (open) await (get().pages?.some((p) => p.id === id) ? openPage(id) : openStart(v));
    return;
  }
  // As it is without what was let go.
  const row = await orKept(null, (a) => a.dataRow(id)).catch(() => null);
  if (!row) return rowsChanged();
  if (w.row?.body !== undefined) {
    noteIs(id, row.body ?? "");
    const { blocks, source } = readMarkdown(row.body ?? "");
    showJoined(id, { text: row.body ?? "", blocks, source, merged: false });
  }
  rowEverywhere(row, Object.keys(w.row?.values ?? {}));
  rowsChanged(typeOfRow(id));
}

/** The notice's «×»: what was typed is let go; a page or a row in the trash leaves the screen. */
export function dropHeld(h: Held) {
  set({ held: get().held.filter((x) => x !== h) });
  if (h.kind === "cell") return;
  letGo(unsent.filter((w) => w.path === h.path));
  unsent = unsent.filter((w) => w.path !== h.path);
  keepUnsent();
  const v = get().view;
  if (h.kind === "page") {
    if (get().page?.id === h.id) set({ page: null });
    void loadPages().then(() => (v.kind === "page" && v.id === h.id ? openStart(v) : undefined));
  } else {
    for (const type of Object.keys(get().rows)) dropRows(type, [h.id]);
    if (v.kind === "row" && v.id === h.id) showStart();
    if (get().side?.id === h.id) closePanel();
  }
}

// ---------- an open table learns of what changes elsewhere (task 211, problem 22) ----------

/** How often an open table asks what changed; the server answers from its log, never reading the collection (A-15). */
const CHANGES_EVERY_MS = 4000;
/** The collections on the screen (a page may show one several times), and the version each one's rows were read at. */
const watched = new Map<string, number>();
const readVersions = new Map<string, number>();
/** The names of automations those rows' columns say, as the server marks them (task 335). */
const readNames = new Map<string, number>();
/** What else on the screen is made of collections' rows (task 279), and what each was made of. */
const screenReads = new ScreenReads();
let screenParts = 0;
let changesTimer: ReturnType<typeof setInterval> | null = null;
let askingChanges = false;
let askChangesAgain = false;

/** A collection's rows were read at `version`; with two reads (a page's two tables), the older one counts. */
function readAt(type: string, version: number | undefined, names: number | undefined) {
  if (version !== undefined)
    readVersions.set(type, Math.min(readVersions.get(type) ?? version, version));
  if (names !== undefined) readNames.set(type, Math.min(readNames.get(type) ?? names, names));
}

/** Whether what is shown of a collection names an automation («Creado por»). */
const namesOne = (type: string) =>
  [get().rows[type], ...Object.values(get().tables).filter((t) => t.type === type)].some((t) =>
    Object.values(t?.columns ?? {}).some((c) => c.automations),
  );
/** A collection's rows on the screen, read again whole. */
function readAgain(type: string) {
  if (get().rows[type]) void loadRows(type);
  else reloadTables(type);
}

/**
 * Rows as the server gave them, with what was typed here and has not reached it, and without those deleted here. All of
 * collection `type`: with those made here in it and in the ones inside it.
 */
const withTyped = (got: DataRow[], type?: string) => {
  const rows = madeHere.over(got, type === undefined ? [] : withDaughters(type));
  return unsent.length ? rows.map((r) => overRow(r, unsent)) : rows;
};
/** A collection and those inside it, at any depth. */
function withDaughters(type: string): string[] {
  const all = get().dataTypes ?? [];
  const out = [type];
  for (const id of out)
    for (const d of all) if (d.parent === id && !out.includes(d.id)) out.push(d.id);
  return out;
}

const askNow = () => void askChanges();
/** A turn wrote: asked at once, and one already on its way, from before it, is followed by another. */
const askAfterTurn = () => {
  if (askingChanges) askChangesAgain = true;
  else askNow();
};

/**
 * A collection's rows are on the screen: while they are and the window is seen, what changed elsewhere is asked every
 * few seconds, and at once as the window comes back. The answer is how to stop (an effect's cleanup).
 */
export function watchRows(type: string): () => void {
  // Shown again: what changed since it was last asked comes at once (a page's table does not read its rows again).
  const again = !watched.has(type) && readVersions.has(type);
  watched.set(type, (watched.get(type) ?? 0) + 1);
  if (again) askNow();
  startAsking();
  return () => {
    const n = (watched.get(type) ?? 1) - 1;
    if (n > 0) watched.set(type, n);
    else watched.delete(type);
    stopAsking();
  };
}

function startAsking() {
  if (changesTimer) return;
  changesTimer = setInterval(askNow, CHANGES_EVERY_MS);
  document.addEventListener("visibilitychange", askNow);
  window.addEventListener("focus", askNow);
}
function stopAsking() {
  if (watched.size || screenParts || !changesTimer) return;
  clearInterval(changesTimer);
  changesTimer = null;
  document.removeEventListener("visibilitychange", askNow);
  window.removeEventListener("focus", askNow);
}

/**
 * Figures, charts, fed blocks or a list of what one counts are on the screen (core/screenReads.ts): what changes elsewhere in the
 * collections they are made of asks for them again, by the same question as the tables', and only for those it changes.
 * Not in a widget: it is always in sight, and the live connection tells it. The answer is how to stop.
 */
export function watchScreen(s: OnScreen): () => void {
  if (pageRole !== "main") return () => undefined;
  const off = screenReads.add(s);
  screenParts++;
  startAsking();
  return () => {
    off();
    screenParts--;
    stopAsking();
  };
}

/** What those are drawn in. */
const DRAWN = ".kpi, .data-blk-bars, .chart-card, .blk-shown, .rows-panel";
/** Some of their words are being selected: nothing changes under the selection, it comes once that is let go. */
export function selectingDrawn(): boolean {
  const s = document.getSelection();
  if (!s || s.isCollapsed) return false;
  return [s.anchorNode, s.focusNode].some(
    (n) => !!(n instanceof Element ? n : n?.parentElement)?.closest(DRAWN),
  );
}

/**
 * «Hoy» is on the screen: any change of the account's data asks for its list again (`changed`), since a day's items are
 * of many collections. What is asked every few seconds is the version alone, which reads nothing (A-15); a server from
 * before says none. The answer is how to stop.
 */
export function watchDay(changed: () => unknown): () => void {
  // A widget is told (`records`), by the one connection of the app.
  if (pageRole === "widget")
    return useStore.subscribe((s, was) => {
      if (s.recordsTick !== was.recordsTick || s.refreshTick !== was.refreshTick) changed();
    });
  let at: number | null = null;
  let asking = false;
  let on = true;
  const ask = async () => {
    if (asking || document.visibilityState === "hidden" || !configured(get().settings)) return;
    asking = true;
    const got = await agent.dataChanges([], Number.MAX_SAFE_INTEGER).catch(() => null);
    asking = false;
    if (!on || !got) return;
    if (at !== null && at !== got.version) changed();
    at = got.version;
  };
  void ask();
  const timer = setInterval(ask, CHANGES_EVERY_MS);
  return () => {
    on = false;
    clearInterval(timer);
  };
}

/** A cell is being written in: nothing moves under it, what changed comes once it is left. */
const typingInCell = () => document.activeElement?.matches(".db-input") ?? false;

/** The person is in the text of a page or a note, or in its title. */
const typingInText = () => !!document.activeElement?.closest(".ProseMirror, .doc-title");
/** What replaces the device's copy under a cell being written in waits until it is left (DT-52). */
async function cellLeft() {
  while (typingInCell()) await new Promise((done) => setTimeout(done, 200));
}

async function askChanges() {
  if (askingChanges || document.visibilityState === "hidden" || typingInCell()) return;
  if (!configured(get().settings)) return;
  // A server from before says no version, and Boni's own collections have none: nothing is asked for them.
  const types = [...watched.keys()].filter((x) => readVersions.has(x));
  const drawn = screenReads.since();
  if (!types.length && drawn === null) return;
  askingChanges = true;
  try {
    const since = Math.min(
      ...types.map((x) => readVersions.get(x) as number),
      ...(drawn === null ? [] : [drawn]),
    );
    const got = await agent.dataChanges(types, since);
    if (!got || typingInCell()) return;
    for (const type of types) if (watched.has(type)) readVersions.set(type, got.version);
    // An automation renamed changes no row: what names one is read again, its rows as they are.
    const { names } = got;
    const renamed =
      names === undefined ? [] : types.filter((x) => (readNames.get(x) ?? names) < names);
    if (names !== undefined)
      for (const type of types) if (watched.has(type)) readNames.set(type, names);
    screenReads.heard(got);
    if (!selectingDrawn()) screenReads.ask();
    if (drawn !== null) shownIn(got);
    if (got.full) {
      await loadDataTypes();
      for (const type of types) readAgain(type);
      const { side, view: v } = get();
      if (side) await rowAgain(side.type, side.id);
      else if (v.kind === "row" && v.type) await rowAgain(v.type, v.id);
      return;
    }
    if (
      Object.keys(got.touched ?? {}).length ||
      Object.values(got.types).some((c) => c.rows.length + c.gone.length)
    )
      offlineCopy.wake();
    for (const [type, c] of Object.entries(got.types))
      takeChanges(type, c, got.touched === undefined);
    // The row beside its table says what the table does; and one in full, or of another collection than the tables on
    // the screen, what changed in it elsewhere (task 334).
    const { side, view: v } = get();
    const c = side && got.types[side.type];
    const its = side && types.includes(side.type);
    if (
      side &&
      (its
        ? c?.gone.includes(side.id) || c?.rows.some((r) => r.id === side.id)
        : got.touched?.[side.type])
    )
      await rowAgain(side.type, side.id);
    else if (!side && v.kind === "row" && v.type && got.touched?.[v.type])
      await rowAgain(v.type, v.id);
    for (const type of renamed) if (namesOne(type)) readAgain(type);
  } catch {
    // No connection, or a server that failed: the next one asks for the same.
  } finally {
    askingChanges = false;
    if (askChangesAgain) {
      askChangesAgain = false;
      askNow();
    }
  }
}

/**
 * What changed in a collection put in its loaded rows; a page's tables of it are asked again, filtered there. `all`: a
 * server from before does not say what else is made of it, and the numbers and charts are all asked again.
 */
function takeChanges(type: string, c: RowChanges["types"][string], all: boolean) {
  // This tab's own writes come back too: it has them already.
  const news = c.rows.filter((r) => {
    const mine = rowOf(type, r.id);
    return !mine || mine.updated < r.updated;
  });
  // A row with something typed kept for it stays on the screen: the notice says where it is.
  const gone = c.gone.filter((id) => rowOf(type, id) && !unsent.some((w) => w.id === id));
  // Nor does a part of the collection still to come bring back what was deleted meanwhile.
  for (const id of c.gone) readings.get(type)?.gone.add(id);
  // Nor does its end take away one changed elsewhere, which moved to the front as the parts came.
  for (const r of news) {
    isBack(r.id);
    readings.get(type)?.written.add(r.id);
  }
  if (!news.length && !gone.length) return titlesCame(type, c.titles);
  const cur = get().rows[type];
  if (cur) {
    const by = new Map(withTyped(news).map((r) => [r.id, r]));
    const had = new Set(cur.rows.map((r) => r.id));
    set({
      rows: {
        ...get().rows,
        [type]: {
          ...cur,
          rows: [
            ...[...by.values()].filter((r) => !had.has(r.id)),
            ...cur.rows.map((r) => by.get(r.id) ?? r),
          ],
          titles: { ...cur.titles, ...c.titles },
          columns: { ...cur.columns, ...c.columns },
        },
      },
    });
  }
  if (gone.length) {
    dropRows(type, gone);
    set({ trail: withoutRows(get().trail, gone), ahead: withoutRows(get().ahead, gone) });
  }
  reloadTables(type);
  // The numbers and charts beside the table say the same as it.
  if (all) rowsChanged(type);
}

/**
 * The titles of what a collection's rows point to, changed with none of the rows: its tables say them (task 334). Only
 * of what they name: those of a part still to come arrive with it.
 */
function titlesCame(type: string, titles: Record<string, string>) {
  const over = (had: Record<string, string>) => {
    const news = Object.entries(titles).filter(([id, x]) => id in had && had[id] !== x);
    return news.length ? { ...had, ...Object.fromEntries(news) } : null;
  };
  const { rows, tables } = get();
  const cur = rows[type];
  const now = cur && over(cur.titles);
  if (now) set({ rows: { ...rows, [type]: { ...cur, titles: now } } });
  const its = Object.entries(tables).flatMap(([key, x]) => {
    const said = x.type === type ? over(x.titles) : null;
    return said ? [[key, { ...x, titles: said }] as const] : [];
  });
  if (its.length) set({ tables: { ...tables, ...Object.fromEntries(its) } });
}

// ---------- a tab that comes back learns of what changed elsewhere (task 220, problem 105) ----------

/** The server's version this window's lists were read at; null until it said one. */
let listsAt: number | null = null;
/** The mark of what the automations show in the pages, as that answer said it (AU-134). */
let shownMark: string | undefined;
/** The mark of how his collections look (views, widths, what is hidden), which is not in the version either (D-150). */
let looksMark: string | undefined;
/** Some of the lists could not be read since then: the next time reads them all again, whatever the version says. */
let listsMissed = false;
let catchingUp = false;
/** It came to the front once more while it was catching up. */
let frontAgain = false;

/** What the automations show in the pages changed (AU-134): the open one asks for its own again. */
function shownIn(got: RowChanges) {
  if (got.shown === shownMark) return;
  shownMark = got.shown;
  set((s) => ({ shownTick: s.shownTick + 1 }));
}

/** What others share with this account, which is in their stores and not in this one's version (D-139). */
let sharedMark: string | undefined;
function sharedIn(got: RowChanges) {
  if (got.shared === sharedMark) return;
  sharedMark = got.shared;
  void loadShared();
}

/** The version as the lists are about to be read, for what changes from then on. A server from before says none. */
async function learnVersion() {
  // Past any version: it answers its own and reads nothing.
  const got = await agent.dataChanges([], Number.MAX_SAFE_INTEGER).catch(() => null);
  listsAt = got?.version ?? null;
  shownMark = got?.shown;
  looksMark = got?.looks;
  sharedMark = got?.shared;
}

/**
 * The window comes back to the front: one short question says whether anything changed since its lists were read
 * (A-15), and only then the pages, the tree and the collections are read again, with what is open and «Recientes».
 * Never over what is being typed: what is kept here goes over the lists, and an open page is joined by its blocks.
 */
async function catchUp() {
  if (listsAt === null || document.visibilityState === "hidden") return;
  if (!configured(get().settings) || typingInCell()) return;
  if (catchingUp) {
    frontAgain = true;
    return;
  }
  catchingUp = true;
  try {
    const rows = get().recent.filter((r) => r.kind === "row");
    const got = await agent.dataChanges([...new Set(rows.map((r) => r.type))], listsAt);
    if (got) {
      shownIn(got);
      sharedIn(got);
    }
    if (!got) return;
    if (got.version === listsAt && !listsMissed) {
      // Only how his collections look: a view made in another window (D-150).
      if (got.looks === looksMark || typingInCell()) return;
      looksMark = got.looks;
      await Promise.all([loadTree(), loadDataTypes()]);
      return;
    }
    listsAt = got.version;
    listsMissed = false;
    flushPage();
    const typing = typingInCell();
    // Not read under a cell being typed in: the next time.
    if (!typing) looksMark = got.looks;
    await Promise.all([loadPages(), loadTree(), typing ? undefined : loadDataTypes()]);
    await recentAgain(got);
    const v = get().view;
    if (v.kind === "page") await pageAgain(v);
    else if (v.kind === "row" && v.type) await rowAgain(v.type, v.id);
    else if (v.kind === "allPages") await loadRows(MY_DATA);
    else if (v.kind === "today") await loadToday();
    else if (v.kind === "memory") await loadMemories();
    else if (v.kind === "collection" && get().dataTypes?.every((d) => d.id !== v.type))
      showAllPages();
    const { side } = get();
    if (side) await rowAgain(side.type, side.id);
    // «Papelera», open meanwhile; with more than its first ones on the screen it stays as it is.
    if (get().trash && !get().trashNext) await Promise.all([loadTrash(), loadTrashColumns()]);
  } catch {
    // No connection, or a server that failed: the next time asks for the same.
  } finally {
    catchingUp = false;
    if (frontAgain) {
      frontAgain = false;
      void catchUp();
    }
  }
}

/** The rows of «Recientes» with the names they have now, without those that are in the trash. */
async function recentAgain(got: RowChanges) {
  for (const r of get().recent) {
    if (r.kind !== "row") continue;
    const c = got.types[r.type];
    const titleField = get().dataTypes?.find((d) => d.id === r.type)?.titleField ?? "";
    let row = c?.rows.find((x) => x.id === r.id);
    let type = r.type;
    if (c?.gone.includes(r.id) || got.full) {
      // In the trash, or in another collection.
      try {
        const now = await agent.dataRow(r.id);
        if (!now) continue;
        row = now;
        type = now.type ?? type;
      } catch (e) {
        if (e instanceof ApiError && e.status === 404) forgetRecent(r.id);
        else listsMissed = true;
        continue;
      }
    }
    const title = row?.values[titleField];
    if (!row || (typeof title !== "string" && type === r.type)) continue;
    const recent = get().recent.map((x) =>
      x.kind === "row" && x.id === r.id
        ? { ...x, type, title: typeof title === "string" ? title : x.title }
        : x,
    );
    // The last row open says its own title there (`RecentSection`); on the screen, `rowAgain` brings it.
    const { row: last, view } = get();
    const kept = last?.id === r.id && !(view.kind === "row" && view.id === r.id) ? last : null;
    set({
      recent,
      ...(kept
        ? { row: overRow({ ...kept, values: row.values, updated: row.updated }, unsent) }
        : {}),
    });
    void keep(FILES.recent, { items: recent });
  }
}

/** The open page again, when it is not the one this window has. */
async function pageAgain(v: Extract<View, { kind: "page" }>) {
  if (creating(unsent, v.id)) return;
  try {
    const got = await agent.page(v.id);
    if (get().view !== v || !got) return;
    pageRead(got);
    notAway(v.id);
    if (got.version === undefined || got.version !== pageBases.get(v.id)?.version)
      await openPage(v.id, v);
  } catch (e) {
    if (!isGone(e)) listsMissed = true;
    else if (get().view === v) await pageIsGone(v.id, v, e);
  }
}

/** Page `id` again, if it is the open one: an automation has just changed what its controls hold (AU-134). */
export async function pageChanged(id: string) {
  const v = get().view;
  if (v.kind === "page" && v.id === id) await pageAgain(v);
}

/** The open row again, or the one beside its table: its values, and its text unless something of it is being written here. */
async function rowAgain(type: string, id: string, meanwhile = false) {
  const asked = rowAsked(id);
  let got: DataRow | null;
  try {
    got = await agent.dataRow(id);
  } catch (e) {
    if (!(e instanceof ApiError && e.status === 404)) listsMissed = true;
    else {
      sayFromCopy(`row:${id}`, null);
      if (asked.open()) showAway("row", id, isPurged(e));
    }
    return;
  }
  if (got) seenRow(got);
  // Of one on the screen as this device kept it, whose own reading has not come: this one is newer, and takes its place.
  const first = !!got && asked.open() && !!openedRow(id) && rowReads.delete(id);
  await rowCame(type, id, got, asked, meanwhile || first);
}

/** Something typed in row `id` waits for its pause or has not arrived. */
const writingIn = (id: string) =>
  bodiesPending.has(id) || id in get().longNotes || unsent.some((w) => w.id === id);

/** What to know, as row `id` is asked for, of when its answer comes: what was sent from here, and what is open. */
function rowAsked(id: string) {
  const { path } = rowWrite(id, {}, undefined, 0);
  const text = `${path} body`;
  const last = lastSent.get(text);
  const onItsWay = bodySends.has(id);
  const turn = turns;
  const waiting = () => unsent.some((w) => w.id === id);
  const waited = waiting();
  const made = !!madeHere.row(id);
  const v = get().view;
  const wasBeside = get().side?.id === id;
  /** Put in full since, from beside its table: it is the same one. */
  const whole = () => {
    const now = get().view;
    return wasBeside && now.kind === "row" && now.id === id;
  };
  return {
    /** A text of here may have got there after it was read. */
    text: () => onItsWay || made || lastSent.get(text) !== last,
    /** Some value of here got there after it was read: what is still on its way is over any answer. */
    values: () =>
      !waiting() &&
      (waited || [...lastSent].some(([key, n]) => n > turn && key.startsWith(`${path} `))),
    open: () => get().side?.id === id || get().view === v || whole(),
  };
}

/**
 * The server's copy of the open row, asked for when `asked` says, put where it is without taking what is being written.
 * `meanwhile`: what is on the screen is what this device kept, whose dates say nothing (DT-52).
 */
async function rowCame(
  type: string,
  id: string,
  got: DataRow | null,
  asked: ReturnType<typeof rowAsked>,
  meanwhile = false,
): Promise<void> {
  if (meanwhile) await cellLeft();
  const beside = () => get().side?.id === id;
  const row = openedRow(id);
  if (!asked.open() || !got || !row) return sayFromCopy(`row:${id}`, null);
  // Made here, and on the server with its answer lost: what is written in it waits in its own entry, not in `unsent`,
  // and is on the screen. Taken off it, it was not sent either (task 340): it is joined as it arrives (`rowArrived`).
  if (madeHere.row(id)) return;
  // Restored elsewhere: what was typed while it was in the trash goes, as when it is opened again.
  void backAgain(id);
  // Moved to another collection. With the caret in its text it is the same page still: opened again, it would lose the
  // caret and the next letters (task 334).
  if (got.type && got.type !== type) {
    if (!typingInText()) return beside() ? closePanel() : openRow(got.type, id);
    const { side, view: v } = get();
    if (side && beside())
      set({ side: { ...side, type: got.type }, panel: { kind: "row", type: got.type, id } });
    else if (v.kind === "row" && v.id === id) set({ view: { ...v, type: got.type } });
  }
  // From this device's copy (DT-45): its notice stays until what is there is the server's, whatever their dates say.
  if (typingInCell()) return;
  if (got.updated === row.updated && !meanwhile && !isKept(`row:${id}`)) return;
  // Its text: a value on its way is over any answer by itself, and holds nothing back.
  const writing =
    bodiesPending.has(id) ||
    id in get().longNotes ||
    unsent.some((w) => w.kind === "row" && w.id === id && w.body !== undefined);
  // Read before a text of here got there: it is not what the server has now (task 248: the words just typed left the
  // screen, and Undo with them).
  if ((!writing && asked.text()) || (meanwhile && asked.values())) {
    await bodySends.get(id);
    return rowAgain(type, id, meanwhile);
  }
  const body = !writing && (got.body ?? "") !== (row.body ?? "");
  if (body) forgetHistory(`row:${id}`);
  // What is typed from now on is made on this one.
  if (!writing) noteIs(id, got.body ?? "");
  // Sent, what is typed is joined with it; and if in the end nothing is, it is read again.
  if (writing && (got.body ?? "") !== (row.body ?? "")) heldBack.set(id, type);
  else heldBack.delete(id);
  const now = { ...overRow(got, unsent), body: body ? got.body : row.body };
  const doc = body ? rowDocOf(got) : null;
  const { side } = get();
  if (side && beside()) set({ side: { ...side, row: now, ...(doc ? { doc } : {}) } });
  else set({ row: now, ...(doc ? { rowDoc: doc } : {}) });
  sayFromCopy(`row:${id}`, null);
}

/** What is open here is in the trash, and nothing typed is kept for it: the notice says so while it is open. */
function showAway(kind: "page" | "row", id: string, purged = false) {
  if (purged && get().held.some((h) => h.id === id && h.kind !== "cell")) return markPurged(id);
  const s = get();
  if (s.held.some((h) => h.id === id && h.kind !== "cell")) return;
  const at = s.side?.id === id ? s.side : s.view.kind === "row" ? s.view : null;
  const def = s.dataTypes?.find((d) => d.id === at?.type);
  const title = kind === "page" ? s.page?.title : def && openedRow(id)?.values[def.titleField];
  const path = kind === "page" ? pageWrite(id, {}, 0).path : rowWrite(id, {}, undefined, 0).path;
  set({
    held: [
      ...s.held,
      {
        kind,
        path,
        id,
        title: typeof title === "string" ? title : "",
        away: true,
        ...(purged ? { purged: true as const } : {}),
      },
    ],
  });
}
const notAway = (id: string) => {
  const held = get().held.filter((h) => h.kind === "cell" || !h.away || h.id !== id);
  if (held.length !== get().held.length) set({ held });
};
useStore.subscribe((s, prev) => {
  if (s.view === prev.view && s.side?.id === prev.side?.id) return;
  const v = s.view;
  const left = s.held.find(
    (h) =>
      h.kind !== "cell" && h.away && !(v.kind === h.kind && v.id === h.id) && s.side?.id !== h.id,
  );
  if (left) notAway(left.id);
});

/** Each kept write's 5xx answers in a row to its resends in this run (core/unsent.ts `failedAgain`). */
const failing = new Map<string, Failing>();

function serverFailed(w: UnsentWrite) {
  const { failing: f, say } = failedAgain(failing.get(w.path), Date.now());
  failing.set(w.path, f);
  if (!say) return;
  const s = get();
  if (noRoom) return saidNotSaved(s.t("save.noRoom"), w);
  const title =
    w.kind !== "row"
      ? s.pages?.find((p) => p.id === w.id)?.title ||
        (w.kind === "page" ? w.patch.title : undefined)
      : s.rowDoc?.id === w.id
        ? s.rowDoc.title
        : s.recent.find((r) => r.id === w.id)?.title;
  saidNotSaved(title ? s.t("save.failing", { title }) : s.t("save.failingAny"), w);
}

/** The pages' list with the names typed here that have not reached the server, the one being typed too. */
const pagesOver = <P extends PageInfo>(list: P[]): P[] => {
  const typed = new Map(
    unsent.flatMap((w) =>
      w.kind === "page" && w.patch.title !== undefined ? [[w.id, w.patch.title] as const] : [],
    ),
  );
  if (pending?.patch.title !== undefined) typed.set(pending.id, pending.patch.title);
  return typed.size ? list.map((p) => ({ ...p, title: typed.get(p.id) ?? p.title })) : list;
};

let resending = false;
/** What was kept on the device goes to the server, in order, at the start and every minute; offline it waits. */
async function sendUnsent() {
  if (resending) sendAgain = true;
  if (resending || away || !configured(get().settings)) return;
  resending = true;
  sendAgain = false;
  tally ??= { sent: 0, asked: 0 };
  let no: { w: UnsentWrite; e: unknown } | null = null;
  let more = false;
  /** The server was not reached: what is left waits. */
  let out = false;
  try {
    // Another window of the app (the note's peek, a browser's tab that closed) may have left some too. Not while this
    // one's own do not get through: two windows with no connection would each join the other's every minute.
    const text = await store.read(UNSENT_FILE).catch(() => null);
    if (!unreachable || !unsent.length) {
      const left = fromDevice(text).filter((w) => !seen.has(keyOf(w)));
      takeUnsent(left);
      if (left.length) keepUnsent();
      showGone();
    }
    takeLeft(text);
    // The pages made here first: what was typed in them goes once they are.
    const paths = [
      ...unsent.filter((w) => w.kind === "new-page"),
      ...unsent.filter((w) => w.kind !== "new-page"),
    ].map((w) => w.path);
    // The rows made here first of all: what else waits may name them.
    const rows = await madeHere.sendRows();
    out = rows === "out";
    if (out) return;
    // After the list is made: what is typed meanwhile sends itself.
    if (leftNotes.length) await sendLeftNotes();
    const waits = await sendLeftTexts();
    for (const path of paths) {
      const w = unsent.find((x) => x.path === path);
      if (!w || w.gone || (failing.get(path)?.next ?? 0) > Date.now()) continue;
      // A page refused before says so under its name already.
      const said = w.kind === "page" && w.id in get().pageHeld;
      try {
        if (w.kind === "new-page") await sendNewPage(w, false);
        else await sendWrite(w, false);
        if (w.kind === "page") arrived(1, 0);
      } catch (e) {
        // No connection or no session: the rest wait too. A server that fails one write still gets the others.
        out = e instanceof OfflineError || noSession(e);
        if (out) break;
        if (refusesPage(e) && !said && !unsent.some((x) => x.path === path && x.gone))
          no ??= { w, e };
      }
    }
    // What was deleted, once nothing written in it is on its way.
    const still = (id: string) =>
      unsent.some((w) => w.id === id && !w.gone && !longJoined.has(id)) || rowSaves.has(id);
    if (!out) {
      const drops = await madeHere.sendDrops((id) => !still(id));
      out = drops === "out";
      set({ waitsOld: rows === "old" || drops === "old" });
    }
    // Said once, however many were refused.
    if (no) sayRefused(no.w, no.e);
    // What another window left of something that waited here, or a second one of the same: now it can go.
    const now =
      mainWindow && !ownWindow && hostRef.desktop
        ? await store.read(UNSENT_FILE).catch(() => null)
        : null;
    more = !unreachable && leftIn(now).some((w) => !waitsItsTurn(w) && !waits.has(w.path));
  } finally {
    resending = false;
    if (!out) {
      if (!no) sayArrived();
      tally = null;
      wasOut = false;
    }
    sayWaiting();
  }
  if (more || (sendAgain && !out)) await sendUnsent();
}
/** Asked for while it was going: what came in meanwhile goes in another round. */
let sendAgain = false;

/** The phone's list of conversations, opened and closed from its top bar (Back closes it too). */
export const toggleChatList = (open = !get().chatList) => set({ chatList: open });

/**
 * «Hoy», Inicio's and the computer's: what the calendars hold today in this device's timezone; offline it keeps what it
 * had of the day. Why it could not be read, or null.
 */
export async function loadToday(): Promise<NotLoaded | null> {
  if (!configured(get().settings)) return null;
  const day = today();
  const of = memoriesKey(get());
  const asked = ++todayAsked;
  // Asked before midnight and answered after: that list is yesterday's, and another is on its way. So is one asked
  // for before a task was taken out of it or ticked, or by an account that is not in any more.
  const late = () => day !== today() || asked < todayFrom || of !== memoriesKey(get());
  try {
    const got = await agent.today(deviceZone());
    if (late()) return null;
    const at = Date.now();
    if (pageRole === "widget" && got)
      await keep(FILES.today, {
        ...{ of, day, at, zone: deviceZone() },
        today: saidToday(got),
      } satisfies KeptToday);
    await showDay(day, at, got, late);
    set({ todayMissed: null, todayKept: false });
    return null;
  } catch (e) {
    // Offline or a server that failed: the last list stays.
    const failed = failedOf(e);
    if (!late()) set({ todayMissed: failed });
    return failed;
  }
}
/** The day's list on the screen, with what was ticked here and waits for the server as it was left. */
async function showDay(day: string, at: number, got: Today | null, late: () => boolean) {
  const waits = await ticksKept();
  if (late()) return;
  const now = got && withTicks(got, waits);
  set({
    today: now?.items ?? null,
    todayTotal: now?.total ?? 0,
    todayDay: day,
    todayAt: at,
    todayLeft: now?.left ?? [],
    todayLeftTotal: now?.leftTotal ?? 0,
    todayMissing: now?.missing ?? null,
  });
}
/** An event of an external calendar, opened where it lives: Boni Calendar (task 386). */
export async function openOutside(event: string) {
  const got = await (hostRef.openCalendar?.(event).catch(() => "error" as const) ?? "none");
  if (got !== "opened") toast(get().t(got === "none" ? "outside.noCalendar" : "outside.failed"));
}
/** The last list the server said, on the device for a widget to open on it (task 325): whose, of which day and when. */
interface KeptToday {
  of: string;
  day: string;
  at: number;
  /** The timezone its hours are of. */
  zone: string;
  today: unknown;
}
/** A widget of the day opens on the list it kept, if it is of this day, zone and account. It says its hour until another comes. */
export async function openToday() {
  const kept = await readJson<Partial<KeptToday>>(store, FILES.today);
  const day = today();
  if (kept?.of !== memoriesKey(get()) || kept.day !== day || kept.zone !== deviceZone()) return;
  if (typeof kept.at !== "number") return;
  const asked = todayAsked;
  set({ todayKept: true });
  await showDay(day, kept.at, parseToday(kept.today), () => asked !== todayAsked);
}

/**
 * What was written here and has not reached the server. A widget's page sends nothing of what it keeps: the main window
 * does, and takes it out of the device's list, which is read again for it.
 */
async function ticksKept(): Promise<readonly UnsentWrite[]> {
  if (pageRole !== "widget" || !hostRef.desktop) return unsent;
  const n = keptN;
  const kept = fromDevice(await store.read(UNSENT_FILE).catch(() => null));
  if (n === keptN) unsent = stillKept(unsent, kept, keptAt);
  return [...kept, ...unsent];
}
/** `got` with the boxes as they were left here: one not ticked any more before today is out of its list. */
function withTicks(got: Today, waits: readonly UnsentWrite[]): Today {
  const box = (id: string, field: string | null) => {
    let last: RowWrite | null = null;
    for (const w of waits)
      if (field && w.kind === "row" && w.id === id && !w.gone && field in w.values)
        if (!last || w.at >= last.at) last = w;
    return field && last ? last.values[field] === true : null;
  };
  const left = got.left.filter((x) => x.time !== null || !box(x.id, x.doneField));
  return {
    ...got,
    items: got.items.map((x) =>
      x.time === null ? { ...x, done: box(x.id, x.doneField) ?? x.done } : x,
    ),
    left,
    leftTotal: got.leftTotal - (got.left.length - left.length),
  };
}

/** The times «Hoy» was asked for, and the first of them whose answer still says how it is. */
let todayAsked = 0;
let todayFrom = 0;

/** Whose what Boni remembers is, so another account's never shows. */
export const memoriesKey = (s: Pick<State, "settings">) =>
  `${s.settings.serverUrl}|${s.settings.user}`;
export const showMemory = () => set({ view: { kind: "memory" }, panel: null });
export const showShared = (c: Pick<SharedCollection, "owner" | "id">) =>
  set({ view: { kind: "shared", owner: c.owner.id, type: c.id }, panel: null });
/** What others share with this account, for the sidebar; a server from before has none. Not reached, what there was stays. */
export async function loadShared() {
  if (!configured(get().settings)) return;
  const of = memoriesKey(get());
  try {
    const list = await agent.sharedWithMe();
    if (of === memoriesKey(get())) set({ shared: { of, list } });
  } catch {
    // Asked again as the window comes back to the front.
  }
}
export const askShare = (type: string | null) => set({ sharing: type });
/** What it shares with others; null when it could not be read. */
export async function loadShares(): Promise<OwnShares | null> {
  if (!configured(get().settings)) return null;
  const of = memoriesKey(get());
  try {
    const shares = await agent.shares();
    sharesNow(of, shares);
    return shares;
  } catch {
    return null;
  }
}
export function sharesNow(of: string, shares: OwnShares) {
  if (of === memoriesKey(get())) set({ shares: { of, ...shares } });
}
/**
 * «Memoria»: what Boni remembers. Why it could not be read («old»: a server from before it), or null. What was read
 * stays while it cannot be read again.
 */
export async function loadMemories(): Promise<NotLoaded | "old" | null> {
  if (!configured(get().settings)) return null;
  const of = memoriesKey(get());
  const asked = ++memoriesAsked;
  // Read or changed here after this was asked, or of another account: what comes is not what there is.
  const late = () => asked < memoriesShown || of !== memoriesKey(get());
  try {
    const list = await agent.memories();
    if (late()) return null;
    const { memories } = get();
    const had = memories?.of === of ? [...memories.list, ...memories.gone] : [];
    // Taken out elsewhere while he writes on it: it stays on the screen with his words until he puts it away.
    const gone = had.filter((m) => !list.some((x) => x.id === m.id) && wordsTouched(m.id));
    memoriesShown = asked;
    set({ memories: { of, list, gone } });
    keepWords([...list, ...gone].map((m) => m.id));
    return null;
  } catch (e) {
    if (late()) return null;
    return e instanceof ApiError && e.status === 404 ? "old" : failedOf(e);
  }
}
/** The times «Memoria» was asked for or changed, and which of them its list shows: an answer from before it is late. */
let memoriesAsked = 0;
let memoriesShown = 0;
/** What a change of «Memoria» made here leaves in the list of the account that made it. */
function memoriesNow(of: string, change: (list: MemoryItem[]) => MemoryItem[]) {
  if (of !== memoriesKey(get())) return;
  memoriesShown = ++memoriesAsked;
  set((s) => ({ memories: s.memories && { ...s.memories, list: change(s.memories.list) } }));
}
/** A change's notice with its «Deshacer», for the account that made it. */
function memoryDone(of: string, said: string, m: MemoryItem, undo: number | null, place: string) {
  if (of !== memoriesKey(get())) return;
  if (undo === null) toast(said);
  else toastUndo(said, () => undoMemory(of, undo, m.id, place), place);
}
/** A change of «Memoria» taken back, and the list as it is then; not reached, its «Deshacer» is still there. */
async function undoMemory(of: string, seq: number, id: string, place: string) {
  // The notice outlives a change of account: another's store has another change under that number.
  if (of !== memoriesKey(get())) return;
  const t = get().t;
  try {
    await agent.undoHand([seq]);
    if (of !== memoriesKey(get())) return;
    toast(t("audit.undone"));
  } catch (e) {
    if (of !== memoriesKey(get())) return;
    if (e instanceof ApiError && e.status < 500)
      toast(e.status === 409 ? t("log.cannotUndo") : errorText(t, e));
    else toastUndo(errorText(t, e), () => undoMemory(of, seq, id, place), place);
    return;
  }
  await loadMemories();
  focusMemory(id);
}
/** Why a change of «Memoria» was not made, in words. Changed or taken out elsewhere: the list is read again. */
async function memoryRefused(of: string, e: unknown, id: string): Promise<string> {
  const t = get().t;
  if (!(e instanceof ApiError) || of !== memoriesKey(get())) return errorText(t, e);
  if (e.status === 409 || e.status === 404) {
    await loadMemories();
    // Gone from the screen too, unless he was writing on it: then it says so itself.
    if (e.status === 404 && !wordsTouched(id) && of === memoriesKey(get())) toast(t("memory.gone"));
    return t(e.status === 409 ? "memory.changed" : "memory.gone");
  }
  if (SHARED_REFUSALS.has(e.code)) return t("mail.error.personal-device-only");
  return e.status === 401 ? errorText(t, e) : t("memory.failed");
}
/** His words for one, the part it goes to, or his «Sí» (its own words again); why not, in words, or null once done. */
export async function changeMemory(
  m: MemoryItem,
  to: { text?: string; part?: MemoryPart },
): Promise<string | null> {
  const place = placeNow();
  const of = memoriesKey(get());
  try {
    const { memory, undo } = await agent.changeMemory(m, to);
    if (memory) memoriesNow(of, (list) => list.map((x) => (x.id === memory.id ? memory : x)));
    else await loadMemories();
    const t = get().t;
    const said =
      to.part !== undefined
        ? t("memory.moved", { part: t(`memory.part.${to.part}`) })
        : t(m.state === "asks" ? "inbox.memory.kept" : "memory.corrected");
    memoryDone(of, said, m, undo, place);
    return null;
  } catch (e) {
    return memoryRefused(of, e, m.id);
  }
}
/** One out of what Boni remembers, with «Deshacer»; why not, in words, or null once done. */
export async function forgetMemory(m: MemoryItem): Promise<string | null> {
  const place = placeNow();
  const of = memoriesKey(get());
  try {
    const undo = await agent.forgetMemory(m);
    memoriesNow(of, (list) => list.filter((x) => x.id !== m.id));
    memoryDone(of, get().t("memory.removed"), m, undo, place);
    return null;
  } catch (e) {
    return memoryRefused(of, e, m.id);
  }
}

/**
 * A task of «Hoy» ticked or unticked: at once on the screen, then on the server («Deshacer» in the notice). Not reached,
 * it stays as it was left and goes later, once, as what is written in a cell does (task 325); refused, it goes back.
 */
export async function tickToday(item: TodayItem, undo = false) {
  const { doneField: field, id, type } = item;
  if (!field) return;
  const of = memoriesKey(get());
  const t = get().t;
  const title = item.title || t("page.untitled");
  const done = !item.done;
  const flip = (on: boolean) =>
    set((s) => ({
      today:
        s.today?.map((x) => (x.id === id && x.time === item.time ? { ...x, done: on } : x)) ?? null,
    }));
  const back = {
    label: t("toast.undo"),
    run: () => void tickToday({ ...item, done }, true),
  };
  flip(done);
  // Of a series kept in one record, that day's alone: the calendar takes it out of the rest, with the server there.
  if (item.time && item.day && done) {
    const one = { id, day: item.day, time: item.time };
    if (!(await dealWith(one, type, title, "done"))) flip(false);
    return;
  }
  try {
    const saved = (await tick(id, field, done)) as DataRow | null | undefined;
    if (of !== memoriesKey(get())) return;
    if (saved && get().rows[type]) putRow(type, saved);
    todayFrom = todayAsked + 1;
    rowsChanged(type);
    if (!undo) toast(t(done ? "today.done" : "today.undone", { title }), back);
    void loadToday();
  } catch (e) {
    if (of !== memoriesKey(get())) return;
    // One that did not fit on the device has said so.
    if (unreached(e))
      return noRoom
        ? undefined
        : toast(t(done ? "today.kept" : "today.keptUndone", { title }), back);
    flip(item.done);
    toast(whyNot(e, "row"));
  }
}
/** A task's box, over the other value or none: kept on the device until the server has it (`sendWrite`). */
async function tick(id: string, field: string, done: boolean): Promise<unknown> {
  await ticksKept();
  const was = { [field]: done ? [false, null] : [true] };
  return await sendWrite(rowWrite(id, { [field]: done }, undefined, Date.now(), was));
}

/** What tells one left undone from another: a series kept in one record has its times apart. */
export const leftKey = (x: Pick<LeftTask, "id" | "time">) => `${x.id} ${x.time ?? ""}`;
/**
 * One left undone, ticked or put on today (task 323): out of its list once the server has it, with «Deshacer». Refused
 * or not reached it stays, and it says why; one that changed elsewhere is read again. Whether it was done.
 */
export async function changeLeft(x: LeftTask, to: "done" | "today"): Promise<boolean> {
  return await dealWith(x, x.type, x.title || get().t("page.untitled"), to, x);
}
/** One left undone out of the list, on the screen. */
function outOfLeft(x: Pick<LeftTask, "id" | "time">) {
  const rest = get().todayLeft.filter((y) => leftKey(y) !== leftKey(x));
  const gone = get().todayLeft.length - rest.length;
  set((s) => ({ todayLeft: rest, todayLeftTotal: s.todayLeftTotal - gone }));
}
/** The change itself, of one left undone (`left`) or of today's time of a series kept in one record. */
async function dealWith(
  x: Pick<LeftTask, "id" | "day" | "time">,
  type: string,
  title: string,
  to: "done" | "today",
  left?: LeftTask,
): Promise<boolean> {
  const of = memoriesKey(get());
  const place = placeNow();
  const t = get().t;
  try {
    const undo = await agent.changeLeft(x, to, deviceZone());
    if (of !== memoriesKey(get())) return false;
    todayFrom = todayAsked + 1;
    if (left) outOfLeft(left);
    rowsChanged(type);
    toastUndo(
      t(to === "done" ? "today.done" : "today.moved", { title }),
      () => undoLeft(of, undo, type, place),
      place,
    );
    void loadToday();
    return true;
  } catch (e) {
    if (of !== memoriesKey(get())) return false;
    // Not reached: ticked as any row's box is, which waits here. The one of a series in one record cannot.
    if (left && to === "done" && left.doneField && left.time === null && unreached(e))
      return await tickLeft(left, left.doneField, title);
    const changed = e instanceof ApiError && e.status === 409;
    toast(changed ? t("memory.changed") : whyNot(e, "row"));
    if (changed) void loadToday();
    return false;
  }
}
/** One left undone ticked with no connection: out of its list, and back in it with «Deshacer». */
async function tickLeft(x: LeftTask, field: string, title: string): Promise<boolean> {
  const of = memoriesKey(get());
  const t = get().t;
  let waits = false;
  try {
    await tick(x.id, field, true);
  } catch (e) {
    if (of !== memoriesKey(get())) return false;
    waits = unreached(e);
    if (!waits) {
      toast(whyNot(e, "row"));
      return false;
    }
  }
  if (of !== memoriesKey(get())) return false;
  todayFrom = todayAsked + 1;
  const at = get().todayLeft.findIndex((y) => leftKey(y) === leftKey(x));
  outOfLeft(x);
  if (waits && noRoom) return true;
  toastUndo(t(waits ? "today.kept" : "today.done", { title }), async () => {
    if (of !== memoriesKey(get())) return;
    await tick(x.id, field, false).catch((e) => unreached(e) || toast(whyNot(e, "row")));
    if (of !== memoriesKey(get())) return;
    todayFrom = todayAsked + 1;
    const list = get().todayLeft;
    if (at >= 0 && !list.some((y) => leftKey(y) === leftKey(x)))
      set((s) => ({
        todayLeft: [...list.slice(0, at), x, ...list.slice(at)],
        todayLeftTotal: s.todayLeftTotal + 1,
      }));
    void loadToday();
  });
  return true;
}
/** Back undone on the day it was; not reached, its «Deshacer» is still there. */
async function undoLeft(of: string, seqs: number[], type: string, place: string) {
  // The notice outlives a change of account: another's store has another change under that number.
  if (of !== memoriesKey(get())) return;
  const t = get().t;
  try {
    await agent.undoHand(seqs);
  } catch (e) {
    if (of !== memoriesKey(get())) return;
    if (e instanceof ApiError && e.status < 500)
      toast(e.status === 409 ? t("log.cannotUndo") : errorText(t, e));
    else toastUndo(errorText(t, e), () => undoLeft(of, seqs, type, place), place);
    return;
  }
  if (of !== memoriesKey(get())) return;
  todayFrom = todayAsked + 1;
  rowsChanged(type);
  await loadToday();
}

/** A record by its id alone (a file just kept, something of «Hoy»): its page in «Páginas». */
export async function openRowById(id: string, type?: string, day?: string | null) {
  try {
    const kind = type ?? (await orKept(null, (a) => a.dataRow(id)))?.type;
    if (!kind) return void toast(get().t("note.notFound"));
    if (!get().dataTypes) await loadDataTypes();
    await inPages(() => openRow(kind, id, undefined, false, undefined, day));
  } catch (e) {
    if (e instanceof NotHereError) return void toast(get().t("offline.notHere"));
    toast(get().t(e instanceof ApiError && e.status === 404 ? "note.notFound" : "note.offline"));
  }
}

/**
 * Files chosen on the phone (the + button's «Subir un archivo»): each kept in Boni where the account keeps files
 * (asked once when there is more than one collection of them), as a page drop does; one file opens as its record.
 */
export async function uploadFiles(files: File[]) {
  const t = get().t;
  const r = await keepFiles(files, (again) => void uploadFiles(again));
  const { kept, into } = r;
  if (kept.length === 1) await openRowById((kept[0] as { id: string }).id, into);
  else if (kept.length && !r.lost) toast(t("file.kept", { n: kept.length }));
}

export function setRowHistory(open: boolean) {
  // There is one place at the right: a row beside gives it up, in full when it is its own History.
  if (open && get().inSide) return openSideWhole(true);
  if (open && get().side) closePanel();
  set({ rowHistory: open });
}
/** A record's History is on the screen: a side panel like the others. */
export const historyOpen = (s: Pick<State, "rowHistory" | "view">) =>
  s.rowHistory && s.view.kind === "row";
