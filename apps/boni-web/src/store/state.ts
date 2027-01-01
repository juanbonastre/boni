/**
 * The state of the app on this device and what every part of the store builds on: its types, the host, the store
 * itself, who is signed in and what was typed and has not arrived.
 */

import type { Scope } from "@boni/calendar";
import type { ControlBlock, FilterItem, PageBlock, PageLimitPassed, PageSpec } from "@boni/views";
import { create } from "zustand";
import type { FunctionView } from "../automations/functions.ts";
import type { InstalledPackage } from "../automations/packages.ts";
import type {
  AreaAccuracy,
  AutoAccept,
  CellName,
  ConversationSummary,
  DataRow,
  DataType,
  DataUsage,
  DataValue,
  DecisionsView,
  HabitCard,
  InboxRequest,
  InstructionsCard,
  LearnedCell,
  LearningCard,
  LeftTask,
  ModelChoices,
  ModelKind,
  Origin,
  Page,
  PageChat,
  PageInfo,
  Proposal,
  Rejection,
  Related,
  Reply,
  RunSummary,
  ScreenRefs,
  StepWords,
  TodayItem,
  TrashedColumn,
  TrashItem,
  Tree,
  TurnResult,
} from "../core/agent.ts";
import {
  ApiError,
  NotConfiguredError,
  NotHereError,
  OfflineError,
  TimeoutError,
} from "../core/api.ts";
import type { SystemColumns } from "../core/audit.ts";
import type { HistoryMark } from "../core/blame.ts";
import { type Place, WINDOW_FILE, type WindowMode } from "../core/boniWindow.ts";
import { type ChartState, isChartGone } from "../core/charts.ts";
import { newId } from "../core/clock.ts";
import type {
  ChartCatalog,
  ChartSpec,
  Option,
  Screen,
  Shortcut,
  Widget,
} from "../core/contract.ts";
import type { Back, Drafts, Unheard } from "../core/drafts.ts";
import type * as F from "../core/formLogic.ts";
import type { MemoryItem } from "../core/memories.ts";
import { newest } from "../core/newest.ts";
import type { NotLoaded } from "../core/notLoaded.ts";
import type { PageChatEdit } from "../core/pageChatEdit.ts";
import type { PageLinks } from "../core/pageLinks.ts";
import type { Place as Visited } from "../core/places.ts";
import type { Pointed } from "../core/pointing.ts";
import { isUnsent, OfflineQueue, type QueuedAction } from "../core/queue.ts";
import type { RowsLeft } from "../core/rowParts.ts";
import type { OwnShares, SharedCollection } from "../core/shared.ts";
import { formOf } from "../core/shortcuts.ts";
import type { TextStore } from "../core/storage.ts";
import type { Caret } from "../core/undoStep.ts";
import type { RowWrite, UnsentWrite } from "../core/unsent.ts";
import { holdsFiles, type UploadAnswer, type Uploads } from "../core/uploads.ts";
import type { Waits } from "../core/waits.ts";
import { type AppsState, type ClientSettings, host as defaultHost, type Host } from "../host.ts";
import { type T, translator } from "../i18n.ts";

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
export const formIdOf = (item: QueuedAction, screens: Readonly<Record<string, Screen>>): string => {
  const { action } = item.request;
  return (
    Object.keys(screens).find((id) => formOf(screens[id])?.submit.action === action) ??
    (action.startsWith("capture-") ? action : EXPENSE_SCREEN)
  );
};
/** The form of a refused one, for its fields' names; null when this device has not got it. */
export const formOfCapture = (item: QueuedAction, screens: Readonly<Record<string, Screen>>) =>
  formOf(screens[formIdOf(item, screens)]);
export const FILES = {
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
export const RECENT_MAX = 5;
/** Options a source gives at once, the most the server takes (`limit`). */
export const OPTION_LIST_LIMIT = 500;
export const RELOAD_EVERY_MINUTES = 15;
export const DELETE_AFTER_MS = 6000;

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

export let hostRef: Host = defaultHost;
export const setHostRef = (to: Host) => {
  hostRef = to;
};
export const store: TextStore = {
  read: (n) => hostRef.store.read(n),
  write: (n, t) => hostRef.store.write(n, t),
  remove: (n) => hostRef.store.remove(n),
  names: async () => (await hostRef.store.names?.()) ?? Object.values(FILES),
};
/** The same files, for a part of the app with a file of its own (viewShown.ts). */
export const deviceFiles = store;
/** Each account that is in, or nobody, is another time: what was read in one is never shown in the next. */
export let era = 0;
export const setEra = (to: typeof era) => {
  era = to;
};

/** This page's conversation (the server keeps its history per conversation). */
export const CONVERSATION = newId();
export const queue = new OfflineQueue(store);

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
export const ACTIVE_VIEWS = "boni:activeViews";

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

export const set = useStore.setState;
export const get = useStore.getState;
/** The desktop's tray: its words in the app's language, and an entry for each form there is (D-177). */
export function sayTray() {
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

export async function countQueue() {
  const items = await queue.items();
  set({
    pending: items.filter((i) => isUnsent(i)).length,
    rejected: items.filter((i) => i.error),
  });
}

/** This is the app's own window: a widget and the peek keep what they show. */
export let mainWindow = false;
export const setMainWindow = (to: typeof mainWindow) => {
  mainWindow = to;
};

/** A screen only on the way to another («Páginas», as something of Inicio opens in it), by its key. */
export let through: string | null = null;
export const setThrough = (to: string | null) => {
  through = to;
};
export const FRESH_PANEL = { editPreview: null, panelEdited: false, discardAsk: false };
/**
 * The collection a reply names. The planner names a type by its key ("correo"); its table's id is another thing
 * (`t_01…`, decided 2026-11-02: the mail's lines opened nothing). A name or an id work too.
 */
export const replyType = (typeName: string) =>
  get().dataTypes?.find((x) => x.key === typeName || x.id === typeName || x.name === typeName);
/** Whether the bar has «Adjuntar»: a host that sends files, or the phone's own picker (task 114). */
export const canAttach = () => !!hostRef.uploadFile || !!hostRef.chooseFiles;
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
/** Words written in a conversation, with what was pointed at in them. */
export type Said = Back;

export const inboxRead = newest();
export let inboxSeen: Set<string> | null = null;
export const setInboxSeen = (to: Set<string> | null) => {
  inboxSeen = to;
};

export const decisionsRead = (d: DecisionsView) => ({
  accuracy: d.areas,
  learning: d.learning,
  learnedCells: d.cells,
  mayAnswerCells: d.mayDecide,
});

export type Block = Page["spec"]["blocks"][number];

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

// Undo on a page (Ctrl+Z, Ctrl+Shift+Z), as Notion's: every change of its blocks can be taken back; typing
// in one block for a moment is one step, and deleting there another.
/** A version of the page to go back to, when the change after it was made, and where the caret was then. */
export interface PageStep {
  spec: PageSpec;
  caret: Caret | null;
  at: number;
}
/** How many, as the language writes it. */
export const countText = (n: number) =>
  n.toLocaleString(get().settings.language === "en" ? "en-GB" : "es-ES");

/**
 * The quick forms being changed: how each is to be, how the server has it, and the last of its writes, which go one
 * after the other.
 */
export type Quick = NonNullable<DataType["quick"]>;
/** What «Auditoría» shows: an actor's kind (`who`, a prefix) or one actor (`by`), a collection, a run. */
export interface AuditFilter {
  who?: string;
  by?: string;
  type?: string;
  run?: string;
}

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

/** Whether files can be added to this collection (it keeps them as rows, and this device can send one). */
export const takesFiles = (type: string) =>
  canAttach() && holdsFiles(get().dataTypes?.find((x) => x.id === type));

/** What a change of a series did, here or on the server. */
export interface SeriesHere {
  gone: string[];
  made: string[];
  /** How many events it reached. */
  n: number;
  undo: () => Promise<unknown>;
}
export interface HistoryMarks {
  blocks: Record<string, HistoryMark>;
  fields: Record<string, HistoryMark>;
  /** Only this one's parts lit (a click on it in the legend). */
  focus: string | null;
}
/** The writes of what was typed that the server has not answered: in flight, or kept when it could not be reached. */
export let unsent: UnsentWrite[] = [];
export const setUnsent = (to: UnsentWrite[]) => {
  unsent = to;
};
/** The account `unsent` was typed in (the last one signed in here). */
export let account = "";
export const setAccount = (to: typeof account) => {
  account = to;
};

/**
 * What was refused as its column is gone, on its way to the notice: out of this window's list, and in the device's until
 * the notice's cells are on it, as a window gone in between has one of the two (D-131). Sent again by the next one, it
 * is refused again, or written if the column is back.
 */
export type Leaving = { w: RowWrite; sent: number; taken: boolean };
