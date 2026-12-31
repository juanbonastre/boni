import type { NotesBridge } from "./notesBridge.ts";
import type { Notice } from "./notifications.ts";
import type { Settings } from "./store.ts";

/** What a host needs to ask Boni Calendar Server for this device's reminders (`GET /api/reminders`). */
export interface ServerSync {
  url: string;
  token: string;
  tz: string;
  locale: "es" | "en";
  h24: boolean;
}

export interface DesktopPrefs {
  background: boolean;
  autostart: boolean;
  /** Boni's address (its server on the tailnet): a double click on an event shows its note in a small window. */
  boniUrl: string;
}

/** Small per-device key-value storage for settings and UI state. */
export interface HostStorage {
  get(key: string): string | null;
  set(key: string, value: string): void;
}

/**
 * The session token of this device on the server: in the device's storage, never in the settings. On Android that storage
 * keeps it sealed (`androidStorage`, D-147).
 */
export const SERVER_TOKEN_KEY = "boni-calendar:server-token";

/**
 * What the app needs from the place it runs in. The standalone app (a browser tab or the desktop
 * shell) owns the whole window, keeps its settings in localStorage and finds where notes open on
 * `window.boniNotes`. Another host (a page that embeds it, like the e2e's) mounts it inside one of its own
 * elements and hands over its own bridge and storage.
 */
export interface Host {
  /** Where events' notes open (the desktop shell), or null (a plain browser, Android). */
  notes: NotesBridge | null;
  storage: HostStorage;
  /**
   * "window": the app is the whole page and its shortcuts work wherever the focus is. "root": the
   * app shares the window with others, so shortcuts work only while the focus is inside the app.
   */
  keys: "window" | "root";
  /** Settings the app starts with until the user changes them. */
  settings?: Partial<Settings>;
  /**
   * Downloads a text over the network (external calendars). The desktop shell and Obsidian do it
   * outside the page, so the browser's cross-origin rules do not apply; without it, `fetch`.
   */
  fetchText?: (
    url: string,
  ) => Promise<{ ok: true; value: string } | { ok: false; code: string; message: string }>;
  /**
   * Network access that the user can switch off per app (GrapheneOS's "Network" permission, which no
   * dialog can ask for): whether the app has it, and the settings page where it is turned on.
   */
  network?: { allowed(): Promise<boolean>; openSettings(): void };
  /** What to call this device at the login where the host knows (a phone's model); "" or none: `suggestedDevice`. */
  deviceName?: () => Promise<string>;
  /** Opens an outside http(s) address where the host can (the system's browser); none: a new browser tab. */
  openUrl?: (url: string) => void | Promise<unknown>;
  /**
   * Shows reminders as the system's notifications (phase 5): the host keeps the list and shows each at
   * its time, even with the calendar in the background; a new list replaces the previous one. `onOpen`
   * tells which event's notification was clicked.
   */
  notify?: {
    schedule(list: Notice[]): void;
    /** The account left: those on the screen go, and those set for later (A-61). */
    clear?(): void;
    onOpen?(cb: (eventId: string) => void): void;
    /**
     * A host that can ask the server for the reminders itself, also with the app closed (Android, by
     * UnifiedPush and now and then): how to reach it, or null without a server. In server mode such a
     * host gets no lists from the page.
     */
    server?(cfg: ServerSync | null): void;
  };
  /**
   * The desktop app only: keep running in the system tray when the window closes, and start with the
   * session (hidden), so its reminders always arrive. `setLabels` gives the tray menu the app's words.
   */
  desktop?: {
    getPrefs(): Promise<DesktopPrefs>;
    setPrefs(
      patch: Partial<DesktopPrefs>,
    ): Promise<{ ok: true; value: DesktopPrefs } | { ok: false; message: string }>;
    setLabels(labels: { open: string; quit: string }): void;
  };
}

/** False only when the host says this app may not use the network (the user must allow it). */
export async function networkAllowed(): Promise<boolean> {
  return (await host.network?.allowed().catch(() => true)) ?? true;
}

export const localStorageStore: HostStorage = {
  get(key) {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem(key, value);
    } catch {
      // Storage can be unavailable (private windows, previews); the app works without it.
    }
  },
};

let host: Host = { notes: null, storage: localStorageStore, keys: "window" };
let root: HTMLElement | null = null;

/** Set before the store is first imported: the store reads the host when it is created. */
export function setHost(next: Host): void {
  host = next;
}

export const getHost = (): Host => host;

/**
 * An event's outside link (its video call), opened where the host says (task 49): the desktop's system browser,
 * Android's intent; a plain browser tab opens a new tab. Only http(s); the app itself never navigates away.
 */
export function openUrl(url: string): void {
  if (!/^https?:\/\/\S{1,2000}$/.test(url)) return;
  if (host.openUrl) void host.openUrl(url);
  else window.open(url, "_blank", "noopener,noreferrer");
}

/** The element the app is mounted in (it carries the theme and scopes the CSS). */
export function setAppRoot(el: HTMLElement | null): void {
  root = el;
}

export const appRoot = (): HTMLElement | null => root;

/** The first element inside the app that matches `selector`. */
export function findInApp<T extends Element = HTMLElement>(selector: string): T | null {
  return (root ?? document).querySelector<T>(selector);
}

/** The app's box in viewport coordinates: overlays are placed and kept inside it. */
export function appRect(): { left: number; top: number; right: number; bottom: number } {
  if (root) return root.getBoundingClientRect();
  return { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight };
}

/** Elements under a viewport point, topmost first (also when the app lives in a shadow root). */
export function elementsAt(x: number, y: number): Element[] {
  const node = root?.getRootNode();
  return (node instanceof ShadowRoot ? node : document).elementsFromPoint(x, y);
}

/**
 * The element an event started on. Inside a shadow root `event.target` is the shadow host for
 * listeners outside it (on the window), so read the composed path instead.
 */
export function eventTarget(e: Event): HTMLElement | null {
  const t = e.composedPath()[0] ?? e.target;
  if (t instanceof Element) return t as HTMLElement;
  return t instanceof Node ? t.parentElement : null;
}

/** Where keyboard listeners go: the window, or the app's root when it shares the window. */
export function keyTarget(): HTMLElement | Window {
  return host.keys === "root" && root ? root : window;
}

/** Listens for key presses where the app's shortcuts live; returns the function that stops it. */
export function onKeys(handler: (e: KeyboardEvent) => void, capture = false): () => void {
  const target = keyTarget();
  const h = handler as EventListener;
  target.addEventListener("keydown", h, capture);
  return () => target.removeEventListener("keydown", h, capture);
}

/** What has the focus, seen from inside the app (in a shadow root the document only knows its host). */
export function focusedInApp(): HTMLElement | null {
  const node = root?.getRootNode() as Document | ShadowRoot | undefined;
  return (node ?? document).activeElement as HTMLElement | null;
}

/** Nothing has the focus: only the page itself, or the app's root. */
export function focusIsNowhere(): boolean {
  const now = focusedInApp();
  return !now || now === document.body || now === root;
}

/**
 * Takes the focus off whatever control has it. When the app shares the window the focus stays in
 * the app (on its root), so its shortcuts keep working.
 */
export function releaseFocus(): void {
  focusedInApp()?.blur?.();
  if (host.keys === "root") root?.focus({ preventScroll: true });
}
