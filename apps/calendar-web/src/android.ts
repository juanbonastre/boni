import { type Host, type HostStorage, SERVER_TOKEN_KEY } from "./host.ts";
import type { NotesBridge, NotesResult } from "./notesBridge.ts";

/**
 * The Android app's side of the page (`window.boniAndroid`, apps/calendar-android/AndroidBridge.kt). A call
 * starts work on the phone and returns at once; when the answer is ready the app calls
 * `window.__boniReply(id)` and the page fetches it with `take(id)` (a JSON text). The session is answered at once.
 */
export interface AndroidNative {
  call(id: string, method: string, args: string): void;
  take(id: string): string;
  /** The text of the session that the phone keeps sealed, or none. */
  session(): string | null | undefined;
  /** Another session, or "" for none. */
  keepSession(text: string): void;
  /** One the page kept in its own storage. False: the phone could not seal it. */
  moveSession(text: string): boolean;
}

type Answer = NotesResult<unknown>;

/** In the page's storage, instead of the token: which of the phone's sealed sessions is this page's. */
const SEALED = "sealed:";

/**
 * The page's storage on the phone: `local`, but for the session's token, which the app keeps sealed with a key of the
 * phone (D-147). `local` keeps only a mark in its place, sealed with the token too: `local` reaches the disk some seconds
 * later, all at once, and an app that ends before would find the token of one account beside the name of another. A token
 * that a version from before left in `local` is sealed the first time it is asked for, and stays as it was when the
 * phone cannot seal it: an update signs nobody out.
 */
export function androidStorage(native: AndroidNative, local: HostStorage): HostStorage {
  let tried = false;
  const marked = (token: string) => {
    // Not `randomUUID`: a phone's old WebView has none.
    const mark = SEALED + crypto.getRandomValues(new Uint32Array(4)).join("-");
    return { mark, text: `${mark} ${token}` };
  };
  return {
    get(key) {
      const has = local.get(key);
      if (key !== SERVER_TOKEN_KEY || !has) return has;
      if (has.startsWith(SEALED)) {
        const text = native.session();
        return text?.startsWith(`${has} `) ? text.slice(has.length + 1) : "";
      }
      // Once each time the app opens: this is asked before every request.
      if (!tried) {
        tried = true;
        const { mark, text } = marked(has);
        if (native.moveSession(text)) local.set(key, mark);
      }
      return has;
    },
    set(key, value) {
      if (key !== SERVER_TOKEN_KEY) return local.set(key, value);
      const { mark, text } = marked(value);
      native.keepSession(value ? text : "");
      local.set(key, value ? mark : "");
    },
  };
}

/**
 * The downloader, the network, the reminders and «Abrir en Boni» over the Android app: a record opens in Boni's own
 * Android app (a `boni://note?id=` link; no peek on a phone).
 */
export function androidHost(native: AndroidNative): {
  notes: NotesBridge | null;
  fetchText: NonNullable<Host["fetchText"]>;
  network: NonNullable<Host["network"]>;
  deviceName: NonNullable<Host["deviceName"]>;
  notify: NonNullable<Host["notify"]>;
  openUrl: NonNullable<Host["openUrl"]>;
} {
  let seq = 0;
  const pending = new Map<string, (a: Answer) => void>();
  (window as unknown as { __boniReply: (id: string) => void }).__boniReply = (id) => {
    const done = pending.get(id);
    if (!done) return;
    pending.delete(id);
    let answer: Answer;
    try {
      answer = JSON.parse(native.take(id)) as Answer;
    } catch (e) {
      answer = { ok: false, code: "bad-answer", message: String(e) };
    }
    done(answer);
  };
  const call = <T>(method: string, ...args: unknown[]): Promise<NotesResult<T>> =>
    new Promise((resolve) => {
      const id = String(++seq);
      pending.set(id, resolve as (a: Answer) => void);
      native.call(id, method, JSON.stringify(args));
    });

  return {
    notes: {
      noteApp: "boni",
      peek: false,
      openNote: (id) => call<null>("openBoniNote", id),
    },
    fetchText: (url) => call<string>("fetchText", url),
    // An event's video call, in the phone's browser (task 49).
    openUrl: (url) => call<null>("openUrl", url),
    deviceName: async () => {
      const r = await call<string>("deviceName");
      return (r.ok && r.value) || "";
    },
    network: {
      allowed: async () => {
        const r = await call<boolean>("networkAllowed");
        return !r.ok || r.value !== false;
      },
      openSettings: () => void call("openAppSettings"),
    },
    // Reminders become system alarms and notifications, also with the app closed.
    notify: {
      schedule: (list) => void call("scheduleNotices", JSON.stringify(list)),
      // The app forgets how to ask the server, and what it had from it.
      clear: () => void call("serverSync", null),
      server: (cfg) => void call("serverSync", cfg ? JSON.stringify(cfg) : null),
      onOpen: (cb) => {
        // A tapped notification: now (the app was running) or the one that started the app.
        (window as unknown as { __boniOpenNotice: (id: string) => void }).__boniOpenNotice = cb;
        void call<string | null>("takeOpenEvent").then((r) => {
          if (r.ok && r.value) cb(r.value);
        });
      },
    },
  };
}
