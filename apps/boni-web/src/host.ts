import { openTab } from "@boni/calendar/tabs";
import { type AndroidNative, androidHost } from "./android.ts";
import type { Transport, TransportAnswer } from "./core/api.ts";
import type { Widget } from "./core/contract.ts";
import { opensOutside } from "./core/inline.ts";
import type { MadeOp } from "./core/made.ts";
import type { TextStore } from "./core/storage.ts";
import { MAX_DROP_BYTES, type UploadAnswer, uploadPath } from "./core/uploads.ts";
import type { Lang } from "./i18n.ts";

/**
 * Everything the interface needs from where it runs (as `host.ts` in Boni Calendar). The desktop app (Electron)
 * provides it through `window.boniDesktop` (preload.cjs): the login, every request and the live changes go through
 * the main process (the server has no CORS, and the password and the token never reach the page), files live in the
 * user's folders. The Android app does the same through `window.boniAndroid` (android.ts). A plain browser
 * (development, e2e tests) talks to the same origin and keeps everything in localStorage.
 */

/**
 * How long a request may take: a turn of the agent's conversation runs plans and model calls (minutes at worst), and
 * the server's measures and «Comprobar registro» read the whole store or its log; anything else answers in seconds. Cut sooner, a slow answer looked like "no connection" (decided 2026-10-23).
 * The same in apps/boni-desktop/paths.cjs and apps/boni-android's Net.kt.
 */
/**
 * The app uses its phone layout (MobileApp) below this width (CSS px), as Boni Calendar, and on a phone held sideways
 * (328): a touch screen that short. The screen's own height, which a tablet's keyboard does not change. The rules of
 * styles.css for the phone say the same (core/phoneQuery.test.ts).
 */
export const PHONE_QUERY = "(max-width: 639px), (max-device-height: 500px) and (pointer: coarse)";
/** A file kept by the system's own way: the browser's downloads, or the desktop app's «Guardar como». */
export function keepBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
/** Whether the phone's layout is the one in use now. */
export const phoneLayout = () => window.matchMedia?.(PHONE_QUERY).matches ?? false;

export const requestTimeout = (path: string) =>
  /^api\/(agent\/(turn|answer|confirm|decline|automations\/[^/]+\/ask)|data\/(files|server\/measures|audit\/verify))$/.test(
    path,
  )
    ? 180_000
    : 30_000;

export type Theme = "system" | "dark" | "light";

/** What the page may know of the settings: never the token itself. */
export interface ClientSettings {
  serverUrl: string;
  hasToken: boolean;
  /** Who is logged in, and this device's name (widgets and preferences are per device). */
  user: string;
  device: string;
  /** A device token of the first clients (from before accounts): it works, but the page asks to log in. */
  legacyToken: boolean;
  /** The server said the session is over (90 idle days, a new password): log in again. */
  sessionEnded: boolean;
  /** The live connection to the server is open (changes arrive at once; no polling). */
  live: boolean;
  /** The server is from before live changes: no live connection, but not offline either. */
  liveUnsupported?: boolean;
  theme: Theme;
  language: Lang;
  showWidgets: boolean;
  /** Widgets hidden on this computer (they stay on the server for the others). */
  hiddenWidgets: string[];
  autostart: boolean;
  /** The desktop's zoom of its windows (1 = the page's own size); the browser and the phone have their own. */
  zoom?: number;
  /** Desktop only: whether widgets can be kept below the windows (X11 with wmctrl). */
  layerAvailable: boolean;
  /**
   * Desktop only: the daily copy of everything into a folder of this computer (boni-desktop's backup.cjs).
   * `last` is when the last good copy was made, `error` why the last try failed (a code).
   */
  backup?: {
    on: boolean;
    dir: string;
    keep: number;
    last: number | null;
    bytes: number;
    error: string | null;
    running: boolean;
  };
  /**
   * Desktop only: the server's sealed copies kept in a folder of this computer (boni-desktop's mirror.cjs). `last` is
   * when they were last up to date, `day` the newest daily one here, `held` old ones kept for being far bigger.
   */
  mirror?: {
    on: boolean;
    dir: string;
    keep: number;
    last: number | null;
    day: string | null;
    bytes: number;
    held: number;
    error: string | null;
    running: boolean;
    /** Bytes brought of those there are to bring; `total` 0 before it is known. */
    done: number;
    total: number;
  };
}

export interface SettingsPatch {
  theme?: Theme;
  language?: Lang;
  showWidgets?: boolean;
  autostart?: boolean;
  /** Hide or show one widget on this computer. */
  widgetHidden?: { id: string; hidden: boolean };
  /** Forget where the widgets were moved and show the hidden ones again. */
  resetWidgets?: boolean;
  /** Desktop only: the daily copy on or off, its folder, or one copy now. */
  backupOn?: boolean;
  backupDir?: string;
  backupNow?: boolean;
  /** Desktop only: the server's copies kept here on or off, their folder, or brought now. */
  mirrorOn?: boolean;
  mirrorDir?: string;
  mirrorNow?: boolean;
  zoom?: number;
}

export interface LoginForm {
  serverUrl: string;
  user: string;
  password: string;
  device: string;
}

export type LoginAnswer =
  | { ok: true; settings: ClientSettings }
  | {
      ok: false;
      code: "bad-url" | "missing" | "offline" | "bad-login" | "too-many" | "old-server" | "server";
    };

/** Messages the desktop shell sends to a page. */
export type ShellEvent =
  /** Every minute to one page (the coordinator): send the offline queue; reload when there is no live connection. */
  /** `queue` false: only what was typed in this window; the coordinator sends the queue they share (task 170). */
  | { type: "tick"; minute: number; queue?: boolean }
  /**
   * Another window of the desktop app wrote something (task 170): this one looks at what changed. `left`: it closed,
   * and what it could not send is the main one's.
   */
  | { type: "elsewhere"; left?: boolean }
  /** A network of the phone's came or went (Networks.kt): behind a VPN the page's own events do not say it. */
  | { type: "network" }
  /** The server changed something (live): load that again. "all" after a (re)connection or a login. */
  | { type: "changed"; what: "charts" | "widgets" | "data" | "shortcuts" | "records" | "all" }
  /** Reload charts and lists (tray "Refresh", a change made in another window). */
  | { type: "refresh" }
  /**
   * Open something in the main window (tray, widget menu): "capture", "settings", "chart:<id>", "edit:<id>"; and what a
   * window of its own leaves to it (task 170): "page:<id>", "collection:<id>", "talk", "conversation:<id>" (and ":<turn>:<run>", at that message), "inbox".
   */
  | { type: "navigate"; screen: string }
  /** The settings changed (another window, the live connection, a login). */
  | { type: "settings"; settings: ClientSettings }
  /** How much of a file chosen on the phone has gone (Android, task 114): its key, as `chooseFiles` gave it. */
  | { type: "upload"; key: string; sent: number }
  /** How the update of the desktop apps goes (A-52), for every window. */
  | { type: "apps"; state: AppsState }
  /** How much of the dictation's recogniser has been downloaded (D-124): the host's `voice.get` takes it. */
  | { type: "voice"; have: number; bytes: number }
  /** «Oye Boni» listens again, or no longer: Ajustes reads its state. */
  | { type: "wake" }
  /** The same of its voice: `speech.get` takes it. */
  | { type: "speech"; have: number; bytes: number }
  /**
   * An automation's run as it goes (F14d P2, AU-97, AU-99): the desktop passes on the server's `run` events. Its
   * state, the step that ended and its counts by output; never its rows, which «Ejecuciones» asks for apart.
   */
  | {
      type: "run";
      automation: string;
      run: string;
      state: string;
      step?: string;
      out?: Record<string, number>;
    };

/**
 * An update of the desktop apps (A-52): its `phase`, "downloading" (with its `percent`), "installing", "again"
 * (the password's window did not show and is asked for again), "restart"
 * (installed: Boni has to start again), null for none; and why the last one failed.
 */
export interface AppsState {
  phase: string | null;
  percent: number;
  error: string | null;
  /** The pages and collections in windows of their own (task 170), which starting again closes and opens. */
  windows?: number;
}

/** What the tray says, and the forms it opens (D-177); a shell from before 0.4.121 takes only the words. */
export type TrayLabels = Record<string, string | { label: string; screen: string }[]>;

export interface DesktopHost {
  /** This device's widget list changed (from the server): the shell opens, closes and resizes their windows. */
  setWidgets(widgets: Widget[]): void;
  /** Ask the other windows to reload (after a change made here). */
  broadcastRefresh(): void;
  /** Bring up the main window, optionally on something (see ShellEvent "navigate"). */
  openMain(screen?: string): void;
  /** The tray menu speaks the app's language. */
  setLabels(labels: TrayLabels): void;
  /** The peek window (a note opened from another app) goes away. */
  peekHide?(): void;
  /** A note in the peek window, a window of its own (task 30: a mail from the conversation): "note:<id>". */
  openPeek?(screen: string): void;
  /** A page or a collection in a window of its own (task 170): "page:<id>", "collection:<id>". None: an older shell. */
  openWindow?(screen: string): void;
  /** That window closes: what it shows went to the main one. */
  closeWindow?(): void;
  /** What a window of its own shows now, so asking for the same brings it up instead of another. */
  windowShows?(screen: string): void;
  /**
   * What a window that has gone left typed (`left`, its file, in `unsent.json`) is this one's now;
   * `but` "body", all but its text. `sent`: that text as it is about to go, out of its file once the server has it.
   */
  tookUnsent?(done: { file: string; path: string; but?: "body"; sent?: string }): void;
  /** The page (the main window's or the peek's) listens now: the shell may send it a note to open. */
  pageReady?(): void;
  /**
   * What a window opens on (once): what a link asked of the main one while it was being made (task 169), "note:<id>",
   * "proposal:<id>"; or the page or collection of a window of its own (task 170).
   */
  takeLaunch?(): Promise<string | null>;
  /**
   * The desktop apps installed on this computer (A-52): their versions (null: that one is not here; "0.0.0": an
   * installation left it half done), and their update to those versions, with the password asked by the system. How it
   * goes comes in "apps" events, and `state` for a window that opens meanwhile; `restart` once it is installed. None: nothing to update so (an
   * older shell, one run from the source).
   */
  apps?: {
    installed(): Promise<{ boni: string | null; calendar: string | null } | null>;
    update(wanted: { boni: string; calendar: string }): Promise<void>;
    state(): Promise<AppsState>;
    restart(): void;
  };
  /** Widget windows: moved or resized by the user (the shell follows the real pointer), hidden from the menu. */
  widget: {
    dragStart(kind: "move" | "resize"): void;
    dragMove(): void;
    dragEnd(): void;
    hide(): void;
  };
}

/** A launcher entry: what it opens ("shortcut:<id>", "chart:<id>"), its name and colour. */
export interface LaunchTarget {
  target: string;
  label: string;
  color: string | null;
}

/** What only a phone has (the Android app): home-screen shortcuts. */
export interface PhoneHost {
  /** Asks the launcher to pin a shortcut to `target` on the home screen; false if it cannot. */
  pin(entry: LaunchTarget): Promise<boolean>;
  /**
   * Every shortcut and chart, so pinned entries keep their names and those whose target is gone stop working;
   * the first `menu` of them also show when the app's icon is held.
   */
  setTargets(entries: LaunchTarget[], menu: number): void;
  /** What a launcher entry opened when it started the app (once). Later ones arrive as "navigate" events. */
  takeLaunch(): Promise<string | null>;
  /**
   * A picture page (a home-screen widget) has drawn its chart: the app takes the picture now. `of`: when its numbers
   * are from (epoch ms); null when it has none, and the last picture with them is worth more. `drawn`: of a list's cards.
   */
  pictureReady(of: number | null, drawn?: DrawnCards): void;
}
/** The picture of a view of his own: where each card is, for the phone to make a button of each (ListCards.kt). */
export interface DrawnCards {
  /** Of the list it was drawn from (`ViewFirst`). */
  mark: string;
  /** Nothing is missing in it: if not, it is drawn again at the next round. */
  whole: boolean;
  /** In the order of the rows, in CSS px. None: this app does not know how to draw it, and its lines are shown. */
  cards: { id: string; x: number; y: number; w: number; h: number }[];
}

export interface Host {
  transport: Transport;
  store: TextStore;
  getSettings(): Promise<ClientSettings>;
  setSettings(patch: SettingsPatch): Promise<ClientSettings>;
  login(form: LoginForm): Promise<LoginAnswer>;
  logout(): Promise<ClientSettings>;
  /** The device name offered at the first login (an old token's device, or the computer's name). */
  suggestedDevice(): Promise<string>;
  onEvent(cb: (e: ShellEvent) => void): () => void;
  desktop: DesktopHost | null;
  phone: PhoneHost | null;
  /** The page's own server is the only one it can reach (a browser): its address is not asked for. */
  ownServer?: boolean;
  /** Boni Calendar's page on the same server (a browser; problem 425): the installed apps have their own icon. */
  calendarPage?: string;
  /** The host holds a live connection to the server (desktop, Android): without it, "offline" means nothing. */
  live: boolean;
  /**
   * Downloads everything of the account as one zip (`GET /api/export`, docs/nucleo.md 9.3) and saves it where
   * the user's downloads go. Only where a host can save a file (the browser, for now).
   */
  saveExport?: () => Promise<"saved" | "offline" | "forbidden" | "error">;
  /**
   * Opens an attachment (`GET /api/data/files/<sha256>`): the desktop app saves it in a private temporary
   * folder and opens it with the system's app; a browser downloads it.
   */
  openFile?: (sha256: string, name: string) => Promise<"opened" | "shown" | "offline" | "error">;
  /**
   * Opens an outside http(s) address where the host can (task 55: a mail in its webmail): the desktop's system
   * browser, Android's intent; none: a browser's new tab. The app itself never navigates away.
   */
  openUrl?: (url: string) => Promise<"opened" | "error">;
  /**
   * Opens Boni Calendar on an event of it, by its id there (task 386): the app on the computer or the phone, its page in
   * a browser. "none": that app is not on this device.
   */
  openCalendar?: (event: string) => Promise<"opened" | "none" | "error">;
  /** Hands a text to another app through the system's own list of them (Android's «Compartir»); none elsewhere. */
  shareText?: (text: string) => Promise<"shown" | "error">;
  /**
   * Sends a file dropped on Boni's window, or chosen with «Adjuntar», to `POST /api/data/files/upload` (A-24), saying
   * how much has gone: the desktop app streams it from disk (its uploads.cjs), a browser with its own request. None on
   * the phone: there the page never has the file (`chooseFiles`). `place`: the collection it is added to, as the end
   * of the path (`uploadPlace`). `name`: the one it goes with, when its own is none the server takes (`acceptedName`).
   */
  uploadFile?: (
    file: File,
    progress: (sent: number, size: number) => void,
    place?: string,
    name?: string,
  ) => Promise<UploadAnswer>;
  /**
   * The phone's own picker for «Adjuntar» in the conversation (Android, task 114): what was chosen (none if
   * cancelled), each sent by the app from where it is on the phone, a part at a time, as the desktop sends a dropped
   * file; the page gets a name and a size, never the file or its place.
   */
  chooseFiles?: () => Promise<readonly ChosenFile[]>;
  /**
   * The page inside another app's window (Boni Calendar's note peek, decided 2026-10-22): it says when it listens,
   * asks to be put away and to open a note in Boni. The notes to show arrive as `navigate` events.
   */
  embed?: EmbedHost;
  /**
   * Keeps the list of what was typed and has no answer yet (`core/unsent.ts`), at once: called as the window goes,
   * it is on the device before the page is gone (task 100). The desktop's main process writes it synchronously; a
   * browser, its localStorage. None: the store's write, which may not finish (Android's is a native call). `false`:
   * it did not fit there.
   */
  keepUnsent?: (text: string) => unknown;
  /** What every window or tab of Boni on this device keeps that way, open or gone (none: this is the only one). */
  everyUnsent?: () => Promise<string | null>;
  /**
   * Changes the list of what was made and deleted without network (docs/datos.md §11.6), at once and one window's after
   * another's: the list as it stays, or null when it could not be written. Only the installed apps have it.
   */
  changeMade?: (ops: readonly MadeOp[]) => readonly unknown[] | null;
  /**
   * The page the app opens unseen to bring this device's copy up to date (docs/datos.md DT-51) has ended, and how: the
   * app closes it. Only the installed apps have it.
   */
  copied?: (ended: string) => void;
  /**
   * The files of the page's databases, off the device: a database that is emptied or deleted leaves what it had in
   * them, to be read by whoever opens them (docs/datos.md DT-44). None in a browser, which keeps no copy.
   */
  dropDatabases?: () => Promise<void>;
  /** Dictation (docs/conversacion.md §3.7, D-124): the installed apps have it, unless built before it. */
  voice?: VoiceHost;
  /** Boni's voice, to talk with him: an app from before has none, and dictates only. */
  speech?: SpeechHost;
  /** What this device records by itself for Boni (docs/datos.md §6.5): where the phone is. Only Android has it. */
  recorder?: Recorder;
  /** «Oye Boni»: only an Android app that can listen for it has it. */
  wake?: WakeHost;
  /** Boni's calls: only an Android app that can ring has it. */
  calls?: CallsHost;
  /** What this phone notices of his situations: only an Android app with Bluetooth has it. */
  signs?: SignsHost;
  /** The places that begin them: only an Android app has it. */
  places?: PlacesHost;
  /** Who brings Boni's notices to this device (D-114). Only Android chooses: the desktop's come with its live connection. */
  notices?: PhoneNotices;
}

/** How this phone receives Boni's notices: with its own connection to the notices server, or through another app. */
export interface PhoneNoticesState {
  /** The server gives what the connection needs. */
  offered: boolean;
  /** It receives them by itself. */
  own: boolean;
  /** There is another app of the phone that can bring them (ntfy's). */
  otherApp: boolean;
  /** Its own connection; `refused`, the notices server does not take the key it was given. */
  state: "up" | "down" | "refused";
  /** Since when it is not up (epoch ms); 0, it has only just started to connect. */
  since: number;
  /** The phone's battery saving leaves the connection alone. */
  unlimited: boolean;
  /** What arrives is seen; `no`, the phone hides it and it is lost; `muted`, with no sound. An app from before says nothing. */
  seen?: "yes" | "muted" | "no";
  /** When the last one arrived, seen or not (epoch ms); 0, none yet. */
  last?: number;
}
export interface PhoneNotices {
  /** Null, in the copy of the app the tests use, which receives none. */
  state(): Promise<PhoneNoticesState | null>;
  /** The same, once the phone has asked the server what it gives now. */
  ask(): Promise<PhoneNoticesState | null>;
  set(own: boolean): Promise<PhoneNoticesState | null>;
  /** The phone's own question about the battery saving. */
  openBattery(): void;
  /** The phone's own page where Boni's notices are let be seen and heard. */
  openSeen(): void;
}

/** How the recogniser's download ended: "space", it does not fit on this device. */
export type VoiceGot = "ready" | "cancelled" | "offline" | "space" | "error";
export interface VoiceFiles {
  ready: boolean;
  bytes: number;
  have: number;
  /** Its download goes on, whoever asked for it: this window, another, or this one before it was loaded again. */
  coming?: boolean;
}
/** What an app downloads once and then has: the recogniser, and the voice. */
export interface Downloaded {
  /** Whether it is here, how big its download is and how much of it has come. */
  state(): Promise<VoiceFiles>;
  /** Downloads it, from where it was left. */
  get(progress: (have: number, bytes: number) => void): Promise<VoiceGot>;
  cancel(): void;
  /** It will be needed in a moment: loading it takes some seconds. */
  warm(): void;
}
/** A sentence said aloud: one channel of 16-bit samples, `rate` a second. */
export interface Sound {
  pcm: Int16Array<ArrayBuffer>;
  rate: number;
}
/** What says Boni's words on this very device, a sentence at a time. */
export interface SpeechHost extends Downloaded {
  /** `speaker`: another of its voices than the one he chose, to hear it before he does. */
  speak(text: string, lang: "es" | "en", speaker?: number): Promise<Sound>;
  /** Its voices, from 0, and the one he chose (D-187); an app from before has one alone. */
  speakers?: {
    state(): Promise<{ used: number; of: number }>;
    use(speaker: number): Promise<unknown>;
  };
}
/** One of those that can hear him on this device (D-187), by the name it is packed under (core/voiceModels.ts). */
export interface VoiceModel extends VoiceFiles {
  id: string;
  used: boolean;
}
export interface VoiceModels {
  /** In the order they are shown. */
  all(): Promise<VoiceModel[]>;
  /** Downloads it; once here, it is the one that hears him. */
  get(id: string, progress: (have: number, bytes: number) => void): Promise<VoiceGot>;
  /** Stops its download, and no other. */
  cancel(id: string): void;
  /** False: it is not here. */
  use(id: string): Promise<boolean>;
  /** Takes its files off the device; false for the one in use. */
  remove(id: string): Promise<boolean>;
}
/**
 * What turns speech into words on this very device (D-124): a recogniser it downloads once. The page listens and cuts
 * what it hears into pieces (src/voice.ts), and the host says what each one says; no sound goes to any server.
 */
export interface VoiceHost extends Downloaded {
  /**
   * `lang`, here and in `recognise`: the person's. The recogniser cannot be told it, and takes a lone «sí» for an English
   * «see»: with Boni's voice here too, the app has it hear a Spanish phrase first. An older app ignores it.
   */
  warm(lang?: "es" | "en"): void;
  /** One channel, 16,000 samples a second. */
  recognise(pcm: Int16Array<ArrayBuffer>, lang?: "es" | "en"): Promise<string>;
  /** The page opens its microphone, or has closed it: «Oye Boni» lets it go meanwhile. */
  microphone?(open: boolean): Promise<unknown>;
  /** What he can choose to be heard by; `state` and `get` are of the one in use. An app from before has one alone. */
  models?: VoiceModels;
}

/** «Oye Boni» on this phone (docs/conversacion.md §3.7, D-124). */
export interface WakeState {
  on: boolean;
  /** Boni is the phone's assistant: Android lets no other app listen with its window closed. */
  assistant: boolean;
  /** The phone's own permission for the microphone. */
  allowed: boolean;
  /** Its notice can be seen: without it, it does not listen. */
  seen: boolean;
  /** Its microphone is open now: not during a call, nor with the battery saver. */
  hears: boolean;
  /** When it was heard, the newest first (epoch ms). */
  times: number[];
}
export interface WakeHost {
  state(): Promise<WakeState>;
  /** On, it asks for the microphone if it is missing. */
  set(on: boolean): Promise<WakeState>;
  /** The phone's own screen where its assistant is chosen. */
  choose(): void;
  /** Boni was called just now, and there is something to take. */
  waits(): Promise<boolean>;
  /** What he said after the phrase (16,000 samples a second), given once; null when it was not said just now. */
  take(): Promise<Int16Array | null>;
}

/** What this phone lets Boni do to ring and ask something aloud (docs/llamadas.md, D-127). */
export interface CallsPhone {
  /** The microphone. */
  allowed: boolean;
  /** Its notices, the call's among them, can be seen. */
  seen: boolean;
  /** It shows itself over the lock; without it, only its notice does. */
  screen: boolean;
  /** What hears and what speaks are downloaded. */
  voices: boolean;
}
export interface CallsHost {
  state(): Promise<CallsPhone>;
  /** Asks the phone for what is missing and it can be asked for. */
  ready(): Promise<CallsPhone>;
  /** The phone's own screen where an app is let show itself over the lock. */
  openScreen(): void;
  /** Rings in a few seconds, to hear how it goes; "" or why it cannot. */
  try(language: string): Promise<string>;
  /** Those he tried, which the phone keeps for a week (D-186); an app from before keeps none. */
  trials?: CallTrialsHost;
}

/** How he says a call he tried went. */
export const CALL_MARKS = ["good", "fair", "bad"] as const;
export type CallMark = (typeof CALL_MARKS)[number];
/** What the phone kept of one (CallTrials.kt), as far as it is shown. */
export interface CallTrial {
  id: string;
  began: number;
  ms: number;
  mark?: CallMark;
  /** Its sound is in his server too, as he sent it. */
  sent?: boolean;
  /** What heard him, and which of Boni's voices spoke, from 0; one kept by an app from before says no voice. */
  ears?: string;
  speaker?: number;
  /** Each wait of his for an answer, in ms. */
  replies?: { rest: number; read: number; voice: number }[];
  events?: { what: string; text?: string }[];
}
export interface CallTrialsHost {
  /** The newest first. */
  all(): Promise<CallTrial[]>;
  mark(id: string, mark: CallMark | null): Promise<unknown>;
  /** One, or all; here and in the server. */
  remove(id: string | null): Promise<unknown>;
  /** What the microphone heard, at 16,000 samples a second; null when it is not here any more. */
  sound(id: string): Promise<Int16Array<ArrayBuffer> | null>;
  /** Gives that one's sound to the server; "" or why not: `gone`, `offline`, `refused`. */
  send(id: string): Promise<string>;
}

/** The Bluetooth devices that begin his situations on this phone (docs/llamadas.md §12, D-127). No address ever comes here. */
export interface BluetoothSigns {
  /** The phone lets Boni see its paired devices. */
  allowed: boolean;
  /** Its Bluetooth is on. */
  on: boolean;
  /** Those he chose for each sign, by its id, as the phone calls them. */
  names: Record<string, string[]>;
}
/** A paired device to choose from: `id` is good only for the list it came in; `mine`, chosen already for that sign. */
export interface BluetoothDevice {
  id: string;
  name: string;
  mine: boolean;
}
export interface SignsHost {
  state(): Promise<BluetoothSigns>;
  /** The paired devices, asking the phone's permission if it is missing; none without it or with Bluetooth off. */
  paired(sign: string | null): Promise<BluetoothSigns & { paired: BluetoothDevice[] }>;
  /** Those of the list are what begins that sign, and no other; none, it is forgotten. */
  choose(sign: string, ids: string[]): Promise<BluetoothSigns>;
}

/** What the phone lets Boni see of where it is, and the signs whose place it looks at (D-179). */
export interface PlacesState {
  allowed: RecorderState["allowed"];
  signs: string[];
}
export interface PlacesHost {
  state(): Promise<PlacesState>;
  /** Asks for the phone's permission if it is missing. */
  ready(): Promise<PlacesState>;
  /** Where the phone is now, asking for its permission too; null when it cannot be told. */
  here(): Promise<{ lat: number; lon: number; accuracy: number | null } | null>;
  /** That sign is of that place; null, of none any more. */
  watch(sign: string, at: { lat: number; lon: number } | null): Promise<PlacesState>;
}

/** How this phone stands with recording where it is. */
export interface RecorderState {
  on: boolean;
  /** What the phone lets Boni see: always, only with Boni on the screen, or not at all. */
  allowed: "always" | "in-use" | "no";
  /** What is recorded and has not reached the server yet. */
  waiting: number;
}
export interface Recorder {
  state(): Promise<RecorderState>;
  /** On, it asks for the phone's permission if it is missing. */
  set(on: boolean): Promise<RecorderState>;
  /** The phone's own screen of Boni's permissions. */
  openPermissions(): void;
}

/** A file chosen with the phone's picker: its name and size, and how the app sends it (`send`, once). */
export interface ChosenFile {
  name: string;
  size: number;
  send(
    progress: (sent: number, size: number) => void,
    place?: string,
    name?: string,
  ): Promise<UploadAnswer>;
}

export interface EmbedHost {
  ready(): void;
  hide(): void;
  openInBoni(id: string): void;
  /**
   * Whether something typed there waits for the server: the calendar then loads this page by itself, unseen, until it
   * has gone (task 280). None: a calendar from before 0.8.37.
   */
  waits?(yes: boolean): void;
}

declare global {
  interface Window {
    /** Given by Boni Calendar's peek window (its preload) to the page it loads from the server. */
    boniEmbed?: EmbedHost & {
      onNote(cb: (id: string | null) => void): void;
      /** A proposal of the inbox to show (one drawn in Boni Calendar); older calendars do not send them. */
      onProposal?(cb: (id: string) => void): void;
    };
    boniAndroid?: AndroidNative;
    boniDesktop?: {
      request(method: string, path: string, body?: unknown): Promise<TransportAnswer>;
      storeRead(name: string): Promise<string | null>;
      storeWrite(name: string, text: string): Promise<void>;
      storeRemove(name: string): Promise<void>;
      storeNames?(): Promise<string[]>;
      dropDatabases?(): Promise<void>;
      getSettings(): Promise<ClientSettings>;
      setSettings(patch: SettingsPatch): Promise<ClientSettings>;
      login(form: LoginForm): Promise<LoginAnswer>;
      logout(): Promise<ClientSettings>;
      suggestedDevice(): Promise<string>;
      onEvent(cb: (e: ShellEvent) => void): () => void;
      setWidgets(widgets: Widget[]): void;
      broadcastRefresh(): void;
      openMain(screen?: string): void;
      setLabels(labels: TrayLabels): void;
      widgetDragStart(kind: "move" | "resize"): void;
      widgetDragMove(): void;
      widgetDragEnd(): void;
      widgetHide(): void;
      peekHide?(): void;
      openPeek?(screen: string): void;
      openWindow?(screen: string): void;
      closeWindow?(): void;
      windowShows?(screen: string): void;
      tookUnsent?(done: { file: string; path: string; but?: "body"; sent?: string }): void;
      pageReady?(): void;
      takeLaunch?(): Promise<string | null>;
      appsInstalled?(): Promise<{ boni: string | null; calendar: string | null } | null>;
      appsUpdate?(wanted: { boni: string; calendar: string }): Promise<void>;
      appsState?(): Promise<AppsState>;
      appsRestart?(): Promise<void>;
      openFile?(sha256: string, name: string): Promise<"opened" | "shown" | "offline" | "error">;
      openUrl?(url: string): Promise<"opened" | "error">;
      openCalendar?(event: string): Promise<"opened" | "none" | "error">;
      uploadFile?(
        file: File,
        progress: (sent: number, size: number) => void,
        place?: string,
        name?: string,
      ): Promise<UploadAnswer>;
      keepUnsent?(text: string): void;
      everyUnsent?(): Promise<string | null>;
      changeMade?(ops: readonly MadeOp[]): readonly unknown[] | null;
      copied?(ended: string): void;
      voiceState?(): Promise<VoiceFiles>;
      voiceGet?(id?: string): Promise<VoiceGot>;
      voiceCancel?(id?: string): void;
      voiceWarm?(lang?: string): void;
      voiceRecognise?(pcm: ArrayBuffer, lang?: string): Promise<string>;
      speechState?(): Promise<VoiceFiles>;
      speechGet?(): Promise<VoiceGot>;
      speechCancel?(): void;
      speechWarm?(): void;
      speechSpeak?(
        text: string,
        lang: string,
        speaker?: number,
      ): Promise<{ pcm: ArrayBuffer; rate: number }>;
      voiceModels?(): Promise<VoiceModel[]>;
      useVoice?(id: string): Promise<boolean>;
      removeVoice?(id: string): Promise<boolean>;
      speaker?(): Promise<{ used: number; of: number }>;
      useSpeaker?(speaker: number): Promise<unknown>;
    };
  }
}

const desktopGet =
  (
    b: NonNullable<Window["boniDesktop"]>,
    type: "voice" | "speech",
    get: (id?: string) => Promise<VoiceGot>,
  ) =>
  async (progress: (have: number, bytes: number) => void, id?: string) => {
    const off = b.onEvent((e) => e.type === type && progress(e.have, e.bytes));
    try {
      return await get(id);
    } finally {
      off();
    }
  };
/** A shell from before dictation has none of it. */
function desktopVoice(b: NonNullable<Window["boniDesktop"]>): VoiceHost | undefined {
  const { voiceState, voiceGet, voiceRecognise, voiceModels, useVoice, removeVoice } = b;
  if (!voiceState || !voiceGet || !voiceRecognise) return undefined;
  const get = desktopGet(b, "voice", voiceGet);
  return {
    ...(voiceModels && useVoice && removeVoice
      ? {
          models: {
            all: () => voiceModels(),
            get: (id, progress) => get(progress, id),
            cancel: (id) => b.voiceCancel?.(id),
            use: (id) => useVoice(id),
            remove: (id) => removeVoice(id),
          },
        }
      : {}),
    state: () => voiceState(),
    get: (progress) => get(progress),
    cancel: () => b.voiceCancel?.(),
    warm: (lang) => b.voiceWarm?.(lang),
    recognise: (pcm, lang) => voiceRecognise(pcm.buffer, lang),
  };
}
function desktopSpeech(b: NonNullable<Window["boniDesktop"]>): SpeechHost | undefined {
  const { speechState, speechGet, speechSpeak, speaker, useSpeaker } = b;
  if (!speechState || !speechGet || !speechSpeak) return undefined;
  const get = desktopGet(b, "speech", speechGet);
  return {
    ...(speaker && useSpeaker
      ? { speakers: { state: () => speaker(), use: (n) => useSpeaker(n) } }
      : {}),
    state: () => speechState(),
    get: (progress) => get(progress),
    cancel: () => b.speechCancel?.(),
    warm: () => b.speechWarm?.(),
    async speak(text, lang, of) {
      const { pcm, rate } = await speechSpeak(text, lang, of);
      return { pcm: new Int16Array(pcm), rate };
    },
  };
}

function desktopHost(b: NonNullable<Window["boniDesktop"]>): Host {
  return {
    transport: { request: (method, path, body) => b.request(method, path, body) },
    store: {
      read: (name) => b.storeRead(name),
      write: (name, text) => b.storeWrite(name, text),
      remove: (name) => b.storeRemove(name),
      names: async () => (await b.storeNames?.()) ?? [],
    },
    ...(b.dropDatabases ? { dropDatabases: () => b.dropDatabases?.() ?? Promise.resolve() } : {}),
    getSettings: () => b.getSettings(),
    setSettings: (patch) => b.setSettings(patch),
    login: (form) => b.login(form),
    logout: () => b.logout(),
    suggestedDevice: () => b.suggestedDevice(),
    onEvent: (cb) => b.onEvent(cb),
    desktop: {
      setWidgets: (w) => b.setWidgets(w),
      broadcastRefresh: () => b.broadcastRefresh(),
      openMain: (screen) => b.openMain(screen),
      setLabels: (labels) => b.setLabels(labels),
      peekHide: () => b.peekHide?.(),
      // A shell from before 0.4.65 has none: the mail opens in the side panel then.
      ...(b.openPeek ? { openPeek: (screen: string) => b.openPeek?.(screen) } : {}),
      // A shell from before 0.4.104 has none: a page and a collection open only in the main window.
      ...(b.openWindow ? { openWindow: (screen: string) => b.openWindow?.(screen) } : {}),
      closeWindow: () => b.closeWindow?.(),
      windowShows: (screen) => b.windowShows?.(screen),
      tookUnsent: (done) => b.tookUnsent?.(done),
      pageReady: () => b.pageReady?.(),
      // A shell from before 0.4.92 has none: the link's note comes after the page, as a "navigate" event.
      takeLaunch: () => b.takeLaunch?.().catch(() => null) ?? Promise.resolve(null),
      ...(b.appsInstalled && b.appsUpdate
        ? {
            apps: {
              installed: () => b.appsInstalled?.() ?? Promise.resolve(null),
              update: (wanted) => b.appsUpdate?.(wanted) ?? Promise.resolve(),
              state: () =>
                b.appsState?.() ?? Promise.resolve({ phase: null, percent: 0, error: null }),
              restart: () => void b.appsRestart?.(),
            },
          }
        : {}),
      widget: {
        dragStart: (kind) => b.widgetDragStart(kind),
        dragMove: () => b.widgetDragMove(),
        dragEnd: () => b.widgetDragEnd(),
        hide: () => b.widgetHide(),
      },
    },
    phone: null,
    live: true,
    ...(b.openFile
      ? {
          openFile: (sha: string, name: string) =>
            b.openFile?.(sha, name) ?? Promise.resolve("error" as const),
        }
      : {}),
    ...(b.openUrl
      ? { openUrl: (url: string) => b.openUrl?.(url) ?? Promise.resolve("error" as const) }
      : {}),
    ...(b.openCalendar
      ? {
          openCalendar: (event: string) =>
            b.openCalendar?.(event) ?? Promise.resolve("error" as const),
        }
      : {}),
    // A shell from before 0.4.86 has none: nothing can be dropped there.
    ...(b.uploadFile
      ? {
          uploadFile: (
            file: File,
            progress: (sent: number, size: number) => void,
            place?: string,
            name?: string,
          ) =>
            b.uploadFile?.(file, progress, place, name) ??
            Promise.resolve({ error: "offline" as const }),
        }
      : {}),
    // A shell from before 0.4.88 has none: the store's own write keeps the list then.
    ...(b.keepUnsent ? { keepUnsent: (text: string) => b.keepUnsent?.(text) } : {}),
    ...(b.everyUnsent ? { everyUnsent: () => b.everyUnsent?.() ?? Promise.resolve(null) } : {}),
    ...(b.changeMade
      ? { changeMade: (ops: readonly MadeOp[]) => b.changeMade?.(ops) ?? null }
      : {}),
    ...(b.copied ? { copied: (ended: string) => b.copied?.(ended) } : {}),
    voice: desktopVoice(b),
    speech: desktopSpeech(b),
  };
}

const PREFIX = "boni:";
const UNSENT_KEY = `${PREFIX}store:unsent.json`;
const SETTINGS_KEY = `${PREFIX}settings`;
const TOKEN_KEY = `${PREFIX}token`;

function safeGet(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function safeSet(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // private window: nothing is kept
  }
}

/** What follows `head` in the keys that start with it: the names of the small files kept (`TextStore`). */
function storedNames(head = `${PREFIX}store:`): string[] {
  try {
    return Object.keys(localStorage).flatMap((k) =>
      k.startsWith(head) ? k.slice(head.length) : [],
    );
  } catch {
    return [];
  }
}

/**
 * The writes kept with no answer (core/unsent.ts) of a browser, each tab's under a key of its own (`openTab`, tasks 209
 * and 246). It reads what is its own or was left by a tab that is gone, never what an open one is still writing: that
 * one sends it, and a copy taken meanwhile would go to the server later, older, over it.
 */
function tabsUnsent() {
  const tab = openTab(PREFIX, Math.random().toString(36).slice(2));
  tab.mark();
  const kept = `${PREFIX}unsent:`;
  const mine = kept + tab.id;
  /** What was read of the others', by its key: it leaves the device once this tab has kept its own list, with it. */
  const read = new Map<string, string>();
  const listOf = (text: string | null): { tab?: unknown }[] => {
    try {
      const list: unknown = JSON.parse(text ?? "[]");
      return Array.isArray(list) ? list : [];
    } catch {
      return [];
    }
  };
  return {
    async read() {
      const others = storedNames(kept).filter((id) => id !== tab.id);
      // The one list of all, from before task 246: a tab open since then goes on writing it.
      const before = listOf(safeGet(UNSENT_KEY)).flatMap((w) =>
        typeof w?.tab === "string" ? [w.tab] : [],
      );
      const gone = await tab.gone([...new Set([...others, ...before])]);
      const keys = [
        ...(before.every((id) => gone.has(id)) ? [UNSENT_KEY] : []),
        ...others.filter((id) => gone.has(id)).map((id) => kept + id),
      ];
      const list = [...keys, mine].flatMap((key) => {
        const text = safeGet(key);
        if (key !== mine && text !== null) read.set(key, text);
        return listOf(text);
      });
      return list.length ? JSON.stringify(list) : null;
    },
    /** What every tab keeps, open or gone. */
    every(): string | null {
      const list = [UNSENT_KEY, ...storedNames(kept).map((id) => kept + id)].flatMap((key) =>
        listOf(safeGet(key)),
      );
      return list.length ? JSON.stringify(list) : null;
    },
    /** False when it did not fit, or the browser keeps nothing. */
    keep(text: string): boolean {
      // Also a tab that was taken for gone while the phone had it frozen: it is here again.
      tab.mark();
      const now = listOf(text).length ? text : null;
      safeSet(mine, now);
      // It did not fit: the others' stay where they are.
      if (safeGet(mine) !== now) return false;
      for (const [key, was] of read) if (safeGet(key) === was) safeSet(key, null);
      read.clear();
      return true;
    },
  };
}

const DEFAULTS: ClientSettings = {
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
};

/** Boni Calendar's page, on the same server. */
const CALENDAR_PAGE = "/calendar/";

/**
 * A plain browser (development with `make dev`, which proxies /api to BONI_SERVER): same-origin requests,
 * localStorage for the rest, no live connection (the minute ticks reload).
 */
export function browserHost(): Host {
  const listeners = new Set<(e: ShellEvent) => void>();
  const unsent = tabsUnsent();
  const embed = typeof window === "undefined" ? undefined : window.boniEmbed;
  // Every request goes to the server that serves this page: its address is this page's, whatever was kept before.
  const serverUrl = typeof location === "undefined" ? "" : location.origin;
  embed?.onNote((id) => {
    for (const l of listeners) l({ type: "navigate", screen: id ? `note:${id}` : "blank" });
  });
  embed?.onProposal?.((id) => {
    for (const l of listeners) l({ type: "navigate", screen: `proposal:${id}` });
  });
  const read = (): ClientSettings => {
    let saved: Partial<ClientSettings> = {};
    try {
      saved = JSON.parse(safeGet(SETTINGS_KEY) ?? "{}");
    } catch {
      saved = {};
    }
    return { ...DEFAULTS, ...saved, serverUrl, hasToken: Boolean(safeGet(TOKEN_KEY)) };
  };
  const write = (next: Partial<ClientSettings>) => {
    const { hasToken: _h, ...current } = read();
    safeSet(SETTINGS_KEY, JSON.stringify({ ...current, ...next }));
    const s = read();
    told(s);
    return s;
  };
  // Another tab signed out or in, or found the session over: this one is told at once (problem 230). The theme and the
  // language are the browser's, so it follows them too (problem 524).
  const sessionOf = (s: ClientSettings) =>
    JSON.stringify([s.serverUrl, s.user, s.hasToken, s.sessionEnded, s.theme, s.language]);
  let session = sessionOf(read());
  const told = (s: ClientSettings) => {
    session = sessionOf(s);
    for (const l of listeners) l({ type: "settings", settings: s });
  };
  if (typeof window !== "undefined")
    window.addEventListener("storage", (e) => {
      if (e.key !== TOKEN_KEY && e.key !== SETTINGS_KEY && e.key !== null) return;
      const s = read();
      if (sessionOf(s) !== session) told(s);
    });
  return {
    transport: {
      async request(method, path, body): Promise<TransportAnswer> {
        const s = read();
        const token = safeGet(TOKEN_KEY);
        if (!s.serverUrl || !token) return { ok: false, offline: false, notConfigured: true };
        try {
          const r = await fetch(`/${path}`, {
            method,
            headers: {
              Authorization: `Bearer ${token}`,
              "X-Boni-Client": "boni-web",
              ...(body === undefined ? {} : { "Content-Type": "application/json" }),
            },
            body: body === undefined ? undefined : JSON.stringify(body),
            signal: AbortSignal.timeout(requestTimeout(path)),
          });
          // Refused because this browser signed out meanwhile: the request did not get there, so what it wrote stays
          // kept for the next sign-in (`unsent`, the queue), and the session did not end by itself.
          if (r.status === 401 && safeGet(TOKEN_KEY) !== token)
            return { ok: false, offline: true, message: "signed out" };
          // The server no longer takes the token (revoked, or a server made anew): said once, as the desktop
          // and Android hosts do, until a new sign-in.
          if (r.status === 401 && !s.sessionEnded) write({ sessionEnded: true });
          return { ok: true, status: r.status, body: await r.text() };
        } catch (e) {
          return { ok: false, offline: true, message: String((e as Error).message ?? e) };
        }
      },
    },
    uploadFile(file, progress, place, name = file.name) {
      const token = safeGet(TOKEN_KEY);
      const path = uploadPath(name, place);
      if (!token || !path) return Promise.resolve({ error: path ? "offline" : "bad-name" });
      if (file.size > MAX_DROP_BYTES) return Promise.resolve({ error: "too-big" });
      // XMLHttpRequest says how much of the body has gone; fetch does not.
      return new Promise<UploadAnswer>((resolve) => {
        const x = new XMLHttpRequest();
        x.open("POST", `/${path}`);
        x.setRequestHeader("Authorization", `Bearer ${token}`);
        x.setRequestHeader("X-Boni-Client", "boni-web");
        x.upload.onprogress = (e) => progress(e.loaded, file.size);
        x.onload = () => resolve({ status: x.status, body: x.responseText });
        // A folder dropped, or a file that went, fails as the network does: whether it can be read tells them apart.
        x.onerror = () =>
          void file
            .slice(0, 1)
            .arrayBuffer()
            .then(
              () => resolve({ error: "offline" }),
              () => resolve({ error: "unreadable" }),
            );
        x.onabort = () => resolve({ error: "offline" });
        x.send(file);
      });
    },
    async openFile(sha, name) {
      const token = safeGet(TOKEN_KEY);
      if (!token || !/^[0-9a-f]{64}$/.test(sha)) return "error";
      try {
        const r = await fetch(`/api/data/files/${sha}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!r.ok) return "error";
        keepBlob(await r.blob(), name);
        return "opened";
      } catch {
        return "offline";
      }
    },
    async saveExport() {
      const token = safeGet(TOKEN_KEY);
      if (!token) return "error";
      try {
        const r = await fetch("/api/export", { headers: { Authorization: `Bearer ${token}` } });
        if (r.status === 403) return "forbidden";
        if (!r.ok) return "error";
        const name =
          /filename="([\w.-]+)"/.exec(r.headers.get("content-disposition") ?? "")?.[1] ??
          "boni.zip";
        keepBlob(await r.blob(), name);
        return "saved";
      } catch {
        return "offline";
      }
    },
    store: {
      read: async (name) =>
        name === "unsent.json" ? unsent.read() : safeGet(`${PREFIX}store:${name}`),
      write: async (name, text) => safeSet(`${PREFIX}store:${name}`, text),
      remove: async (name) => safeSet(`${PREFIX}store:${name}`, null),
      names: async () => storedNames(),
    },
    keepUnsent: unsent.keep,
    everyUnsent: async () => unsent.every(),
    getSettings: async () => read(),
    async setSettings(patch) {
      const { resetWidgets: _reset, widgetHidden, ...rest } = patch;
      const hidden = new Set(read().hiddenWidgets);
      if (widgetHidden) {
        if (widgetHidden.hidden) hidden.add(widgetHidden.id);
        else hidden.delete(widgetHidden.id);
      }
      return write({ ...rest, hiddenWidgets: [...hidden] });
    },
    async login(form) {
      try {
        const r = await fetch("/api/v1/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ user: form.user, password: form.password, device: form.device }),
        });
        if (r.status === 401) return { ok: false, code: "bad-login" };
        if (r.status === 429) return { ok: false, code: "too-many" };
        if (!r.ok) return { ok: false, code: "server" };
        const j = await r.json();
        safeSet(TOKEN_KEY, j.token);
        return {
          ok: true,
          settings: write({
            user: j.user,
            device: j.device,
            sessionEnded: false,
          }),
        };
      } catch {
        return { ok: false, code: "offline" };
      }
    },
    async logout() {
      const token = safeGet(TOKEN_KEY);
      safeSet(TOKEN_KEY, null);
      // The server ends this session too, as for the desktop app; signed out here at once, whatever it answers.
      if (token)
        void fetch("/api/v1/logout", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
            "X-Boni-Client": "boni-web",
          },
          body: "{}",
          // It arrives even if the tab is closed right after.
          keepalive: true,
          signal: AbortSignal.timeout(requestTimeout("api/v1/logout")),
        }).catch(() => undefined); // offline: the session ends by itself after 90 idle days
      return write({ user: "" });
    },
    suggestedDevice: async () => (embed ? "Boni Calendar (notas)" : "navegador"),
    onEvent(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    desktop: null,
    phone: null,
    ownServer: true,
    // Beside Boni's own (`/boni/`; apps/server/src/http.ts). The peek is inside Boni Calendar already.
    ...(embed
      ? {}
      : {
          calendarPage: CALENDAR_PAGE,
          openCalendar: async (event: string) => {
            window.location.href = `${CALENDAR_PAGE}?event=${encodeURIComponent(event)}`;
            return "opened" as const;
          },
        }),
    live: false,
    ...(embed
      ? {
          embed: {
            ready: () => embed.ready(),
            hide: () => embed.hide(),
            openInBoni: (id: string) => embed.openInBoni(id),
            waits: (yes: boolean) => embed.waits?.(yes),
          },
        }
      : {}),
  };
}

export const host: Host =
  typeof window === "undefined"
    ? browserHost()
    : window.boniDesktop
      ? desktopHost(window.boniDesktop)
      : window.boniAndroid
        ? androidHost(window.boniAndroid)
        : browserHost();

/** What calls, or writes to, someone («tel:», «mailto:»); null when the value is no number or address. */
export const contactLink = (kind: string, value: string): string | null => {
  const v = value.trim();
  if (kind === "phone")
    return /^\+?[\d\s().-]{3,30}$/.test(v) ? `tel:${v.replace(/[^\d+]/g, "")}` : null;
  return /^[^\s@?&]{1,200}@[^\s@?&]{1,200}$/.test(v) ? `mailto:${v}` : null;
};
/** Hands it to the phone's app for it. */
export async function openContact(link: string): Promise<"opened" | "error"> {
  if (host.openUrl) return host.openUrl(link);
  window.location.href = link;
  return "opened";
}

/** The site of an outside address, as the browser reads it (never as a text says it); "" when it is not one. */
export function siteOf(url: string): string {
  return opensOutside(url) && URL.canParse(url) ? new URL(url).hostname.replace(/^www\./, "") : "";
}

/** An outside http(s) address, opened where the host can; only http(s), at most 2000 characters (task 55). */
export async function openUrl(url: string): Promise<"opened" | "error"> {
  if (!opensOutside(url)) return "error";
  if (host.openUrl) return host.openUrl(url);
  window.open(url, "_blank", "noopener,noreferrer");
  return "opened";
}
