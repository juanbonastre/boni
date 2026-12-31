import {
  type CollectionSnapshot,
  type ReminderKind,
  type ReminderTexts,
  type Row,
  type RowChange,
  RULES_READ,
} from "@boni/calendar";
import { openTab } from "@boni/calendar/tabs";
import type { DefinitionEdit } from "./definitionEdits.ts";
import { type ExternalCal, ownExternal } from "./external.ts";
import { kvStore } from "./idb.ts";
import { begin } from "./wait.ts";

/**
 * The client side of Boni Calendar Server (apps/server, docs/servidor.md): log in, take a snapshot,
 * follow its changes live (and catch up after a gap), keep the last snapshot on the device so the
 * calendar opens without a connection.
 */
export interface RemoteSnapshot extends CollectionSnapshot {
  version: number;
  ignored: { path: string; reason: string }[];
  problems: string[];
}

export interface RemoteChanges {
  version: number;
  full?: boolean;
  upserts: Row[];
  removes: string[];
}

/** A value of a row (`id`, as the device sent it) that its field cannot keep; with no `prop`, its calendar is gone. */
export interface LeftOut {
  id: string;
  prop?: string;
}

/** A connection that follows the server (`Remote.follow`). */
export interface Following {
  stop: () => void;
  /** Lets go of the connection there is, which a cut may have left dead though it looks open, and connects now. */
  again: () => void;
}

/** What the account shares among its devices (phase 4): preferences and external calendars. */
export interface RemoteAccount {
  prefs: Record<string, string | number | boolean | null>;
  externals: ExternalCal[];
  /** 0 when the account never stored anything. */
  updated: number;
}

export class RemoteError extends Error {
  constructor(
    readonly kind: "unauthorized" | "network" | "server" | "conflict" | "too-many",
    message: string,
    /** The HTTP status for a server error: 502, 503 and 504 are a server on its way (a deploy, a proxy). */
    readonly status?: number,
    /** Why the server refused it, by its code («name-taken»). */
    readonly reason?: string,
  ) {
    super(message);
  }
  /** The account's calendars have no date column left (one deleted in Boni): there is nothing to show, nor a fault. */
  get undated(): boolean {
    return this.reason === "no-calendar";
  }
  /** Whether trying again later makes sense: no connection, a server on its way, too many at once. */
  get transient(): boolean {
    return (
      this.kind === "network" ||
      this.kind === "too-many" ||
      (this.kind === "server" &&
        (this.status === 502 || this.status === 503 || this.status === 504))
    );
  }
}

/** A change of a definition with no answer by then fails, as with no connection: its screen says «Guardando…» no more. */
const inTime = (ms = 15_000): AbortSignal => {
  const ctrl = new AbortController();
  setTimeout(() => ctrl.abort(), ms);
  return ctrl.signal;
};

const clean = (url: string) => url.trim().replace(/\/+$/, "");

async function request<T>(url: string, init: RequestInit = {}): Promise<T> {
  const end = begin();
  try {
    return await answer<T>(url, init);
  } finally {
    end();
  }
}
/** The server says why when it can (e.g. an external calendar it could not download). */
async function refused(r: Response): Promise<RemoteError> {
  const why = (await r.json().catch(() => ({}))) as { message?: string; error?: string };
  return new RemoteError("server", why.message ?? `HTTP ${r.status}`, r.status, why.error);
}

async function answer<T>(url: string, init: RequestInit = {}): Promise<T> {
  let r: Response;
  try {
    r = await fetch(url, init);
  } catch (e) {
    throw new RemoteError("network", e instanceof Error ? e.message : String(e));
  }
  if (r.status === 401) throw new RemoteError("unauthorized", "unauthorized");
  // Too many failed logins: the server makes new ones wait a while (phase 6).
  if (r.status === 429) throw new RemoteError("too-many", "too-many");
  if (r.status === 409)
    throw new RemoteError(
      "conflict",
      ((await r.json().catch(() => ({}))) as { conflict?: string[] }).conflict?.join(", ") ??
        "conflict",
    );
  if (!r.ok) throw await refused(r);
  // Cut half-way it is no answer; one that is not JSON is not Boni's.
  const text = await r.text().catch((e: unknown) => {
    throw new RemoteError("network", e instanceof Error ? e.message : String(e));
  });
  return JSON.parse(text) as T;
}

/** A new session on this device, and the account's name as the server has it (typed with other capitals, it is that one). */
export async function login(
  server: string,
  user: string,
  password: string,
  device: string,
): Promise<{ token: string; user: string }> {
  const r = await request<{ token: string; user?: { name?: string } }>(
    `${clean(server)}/api/login`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ user, password, device }),
    },
  );
  return { token: r.token, user: r.user?.name || user };
}

/** A collection of the server that could be a calendar (docs/clases.md §6, step 4). */
export interface CalendarCandidate {
  type: string;
  name: string;
  icon: string;
  count: number;
  /** It has tasks, so it is offered by itself (a server before task 236 does not say). */
  tasks?: boolean;
}

/** One with no day chosen yet; `days`, its fields that could be (a server before task 421 does not say). */
export interface UndatedCandidate extends Omit<CalendarCandidate, "count"> {
  days?: { id: string; name: string }[];
}

/** What is chosen of the box that marks a calendar's entries done: only what is said changes (D-173). */
export interface DoneEdit {
  /** A checkbox of the collection by its id, one made now, or null: they are not marked. */
  box?: string | null | { new: string };
  all?: boolean;
  look?: "strike" | "dim" | "plain";
}

export interface CalendarCandidates {
  candidates: CalendarCandidate[];
  /** Those with a field for a date and none chosen as their day (a server before task 218 does not say). */
  undated?: UndatedCandidate[];
}

export class Remote {
  readonly url: string;
  constructor(
    server: string,
    /** This session's (the one the device keeps, while this session is still the device's). */
    readonly token: string,
  ) {
    this.url = clean(server);
  }

  private auth(): HeadersInit {
    return { authorization: `Bearer ${this.token}` };
  }

  snapshot(): Promise<RemoteSnapshot> {
    return request(`${this.url}/api/snapshot`, { headers: this.auth() });
  }

  changes(since: number): Promise<RemoteChanges> {
    return request(`${this.url}/api/changes?since=${since}`, { headers: this.auth() });
  }

  /**
   * Writes row changes; `base` is the version this device had. New rows come back with their path, and what the server
   * could not keep of a row it took comes in `left` (a server before task 215 does not say). `by`: the windows that made
   * them; to a server before task 245, every window of the session is the same one. `over`: those whose changes were
   * under these (`Outbox`). `rules`: the repetitions the app that made them reads (D-107).
   */
  apply(
    base: number,
    changes: readonly RowChange[],
    signal?: AbortSignal,
    by: readonly string[] = [WINDOW],
    over: readonly string[] = [],
    rules = RULES_READ,
  ): Promise<{ version: number; aliases: Record<string, string>; left?: LeftOut[] }> {
    const body = JSON.stringify({ base, changes, by, rules, ...(over.length ? { over } : {}) });
    const sent = request<Awaited<ReturnType<Remote["apply"]>>>(`${this.url}/api/apply`, {
      method: "POST",
      headers: { ...this.auth(), "content-type": "application/json" },
      body,
      // A change sent as the window closes still arrives (keepalive outlives the page; only for the small
      // bodies the browser allows it, 64 KB: a long batch goes as before, kept on the device anyway).
      ...(body.length < 60_000 ? { keepalive: true } : {}),
      ...(signal ? { signal } : {}),
    });
    // Another's page in the server's place (the sign-in of a public network) refuses nothing: sent again later.
    return sent.catch((e: unknown) => {
      throw e instanceof SyntaxError ? new RemoteError("network", e.message) : e;
    });
  }

  async account(): Promise<RemoteAccount> {
    const a = await request<RemoteAccount>(`${this.url}/api/account`, { headers: this.auth() });
    return { ...a, externals: a.externals.map(ownExternal) };
  }

  putPrefs(prefs: RemoteAccount["prefs"]): Promise<{ updated: number }> {
    return this.put("/api/account/prefs", { prefs });
  }

  putExternals(externals: readonly ExternalCal[]): Promise<{ updated: number }> {
    return this.put("/api/account/externals", { externals });
  }

  /** An external calendar of the account, downloaded by the server (`fresh`: not its recent copy). */
  feed(id: string, fresh = false): Promise<{ text: string; at: number }> {
    const q = `id=${encodeURIComponent(id)}${fresh ? "&fresh=1" : ""}`;
    return request(`${this.url}/api/external?${q}`, { headers: this.auth() });
  }

  /** A calendar's own reminders, written by the server in its definition (phase 5). */
  setCollectionReminders(
    collectionId: string,
    edit: {
      /** Its own, and which lists follow the rest; null: none of its own (a server from before those for all). */
      reminders?: (ReminderTexts & { follows: readonly ReminderKind[] }) | null;
      eventColumn?: boolean;
    },
  ): Promise<unknown> {
    return this.put("/api/collections/reminders", { collectionId, ...edit });
  }

  /** The collections with a day and no calendar yet, and adding one as a calendar or taking a calendar away. */
  candidates(): Promise<CalendarCandidates> {
    return request(`${this.url}/api/collections/candidates`, { headers: this.auth() });
  }

  /** `day`: the field it goes by, when its collection has none chosen yet. */
  addCalendar(type: string, day?: string): Promise<{ id: string }> {
    return this.post("/api/collections/add", { type, day });
  }

  /** Says the collection it was of: adding it again brings the calendar back as it was. */
  removeCalendar(id: string): Promise<{ type?: string }> {
    return this.post("/api/collections/remove", { id });
  }

  /** A definition split by a field (null: whole again), and a calendar's colour kept in its definition (D-24). */
  setSplit(id: string, field: string | null): Promise<{ version: number }> {
    return this.post("/api/collections/split", { id, field });
  }

  /** What marks its entries done, kept in its collection (D-173). */
  setDone(id: string, edit: DoneEdit): Promise<{ version: number }> {
    return this.post("/api/collections/done", { id, ...edit }, inTime());
  }

  setColor(id: string, color: string): Promise<{ version: number; over?: string }> {
    return this.post("/api/collections/color", { id, color }, inTime());
  }

  /**
   * «Propiedades del calendario»: its name, its properties and its link column, saved in its definition or refused with
   * a reason (task 210). `version` is the server's first with the change; `over`, the name it replaced when that is not
   * the one this device knew (`was`): another tab or device had given it.
   */
  editDefinition(
    id: string,
    edit: Omit<DefinitionEdit, "color">,
    was?: string,
  ): Promise<{ version: number; over?: string }> {
    const known = was === undefined ? {} : { was };
    return this.post("/api/collections/definition", { id, ...edit, ...known }, inTime());
  }

  /** The column that links a collection's records to external events, added to its definition if missing (task 50). */
  ensureLinkColumn(collectionId: string): Promise<{ column: string | null }> {
    return this.post("/api/collections/link-column", { collectionId });
  }

  /** The column its events say their own time zone in, added to its definition if missing (D-141). */
  ensureZoneColumn(collectionId: string): Promise<{ column: string | null }> {
    return this.post("/api/collections/zone-column", { collectionId }, inTime());
  }

  /**
   * What Boni records by itself, for the days shown (docs/datos.md §6.5). Asked by the app every few minutes: no line at
   * the top for it (I-15).
   */
  segments(from: number, to: number): Promise<{ series: unknown }> {
    return answer(`${this.url}/api/observations/segments?from=${from}&to=${to}`, {
      headers: this.auth(),
    });
  }

  /** Names the place of a stay (empty: forgets its name). */
  namePlace(series: string, at: { lat: number; lon: number }, name: string): Promise<unknown> {
    return this.put(`/api/observations/${encodeURIComponent(series)}/place`, { ...at, name });
  }

  /** An event made of a stay or a trip, in one of the calendars: its id. */
  promote(
    series: string,
    what: { from: number; to: number; title: string; calendar: string },
  ): Promise<{ id: string }> {
    return this.post(`/api/observations/${encodeURIComponent(series)}/promote`, what);
  }

  private post<T>(path: string, body: unknown, signal?: AbortSignal): Promise<T> {
    return request(`${this.url}${path}`, {
      method: "POST",
      headers: { ...this.auth(), "content-type": "application/json" },
      body: JSON.stringify(body),
      ...(signal ? { signal } : {}),
    });
  }

  private put<T>(path: string, body: unknown): Promise<T> {
    return request(`${this.url}${path}`, {
      method: "PUT",
      headers: { ...this.auth(), "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  }

  async logout(): Promise<void> {
    await request(`${this.url}/api/logout`, { method: "POST", headers: this.auth() }).catch(
      () => {},
    );
  }

  /** The stream says something every 25 s at most (`: ping`): silent for this long, nobody is there (task 280). */
  static readonly SILENT_MS = 70_000;
  /**
   * Follows the live stream until `stop` is called: `onChanges` for every new version. When the
   * connection drops it waits (longer each time, up to a minute, or until `again`) and connects again;
   * `onState` says whether it is live.
   */
  follow(
    onChanges: (c: RemoteChanges) => void,
    onState: (live: boolean, error?: RemoteError) => void,
    onAccount: () => void = () => {},
  ): Following {
    let stopped = false;
    let ctrl: AbortController | null = null;
    let wait = 1000;
    /** Asked to connect now: the next wait is skipped, or the one there is ends. */
    let now = false;
    let wake = () => {};
    const run = async () => {
      while (!stopped) {
        const mine = new AbortController();
        ctrl = mine;
        let silence: ReturnType<typeof setTimeout> | undefined;
        try {
          const r = await fetch(`${this.url}/api/stream`, {
            headers: this.auth(),
            signal: mine.signal,
          });
          if (r.status === 401) {
            onState(false, new RemoteError("unauthorized", "unauthorized"));
            return;
          }
          const why = r.status === 403 ? await refused(r) : null;
          if (why?.undated) throw why;
          if (!r.ok || !r.body) throw new Error(`HTTP ${r.status}`);
          onState(true);
          wait = 1000;
          const reader = r.body.getReader();
          const decoder = new TextDecoder();
          let buf = "";
          for (;;) {
            clearTimeout(silence);
            silence = setTimeout(() => mine.abort(), Remote.SILENT_MS);
            const { value, done } = await reader.read();
            if (done) break;
            buf += decoder.decode(value, { stream: true });
            let cut = buf.indexOf("\n\n");
            while (cut >= 0) {
              const block = buf.slice(0, cut);
              buf = buf.slice(cut + 2);
              const data = block
                .split("\n")
                .filter((l) => l.startsWith("data: "))
                .map((l) => l.slice(6))
                .join("\n");
              if (data && /^event: changes$/m.test(block))
                onChanges(JSON.parse(data) as RemoteChanges);
              else if (/^event: account$/m.test(block)) onAccount();
              cut = buf.indexOf("\n\n");
            }
          }
        } catch (e) {
          if (stopped) return;
          onState(
            false,
            e instanceof RemoteError
              ? e
              : new RemoteError("network", e instanceof Error ? e.message : String(e)),
          );
        } finally {
          clearTimeout(silence);
        }
        if (stopped) return;
        onState(false);
        if (stopped) return;
        if (!now)
          await new Promise<void>((r) => {
            wake = r;
            setTimeout(r, wait);
          });
        wait = now ? 1000 : Math.min(60_000, wait * 2);
        now = false;
      }
    };
    void run();
    return {
      stop: () => {
        stopped = true;
        ctrl?.abort();
      },
      again: () => {
        now = true;
        ctrl?.abort();
        wake();
      },
    };
  }
}

/** The last snapshot of each server and account, on this device. */
const saved = kvStore<RemoteSnapshot>("boni-calendar-server", "snapshots");
export const savedSnapshot = (key: string) => saved.get(key);
export const saveSnapshot = (key: string, s: RemoteSnapshot) => saved.put(key, s);
export const forgetSnapshot = (key: string) => saved.delete(key);

/** Changes this device made that the server has not taken yet (sent in order when it can). */
export interface Outbox {
  base: number;
  changes: RowChange[];
  /** The window that made them (`WINDOW`); none in a queue from before task 245. */
  by?: string;
  /** The other windows whose changes, not in `base`, were under them: made knowing those, they are no conflict with them. */
  over?: string[];
  /** The repetitions the app that made them reads (`RULES_READ`); none in a queue from before task 306. */
  rules?: number;
}
const WINDOW_KEY = "boni-calendar:window";
/** With it, this window had changes waiting as it went. */
const WAITING_KEY = "boni-calendar:window-waiting";
/** Where each window's queue is, by its id (`saveOutbox`). */
const LOCAL = "boni-calendar-server-outbox:";
/** Whether the device still has changes waiting of window `id`: none, another window took them (or they were sent). */
const waits = (id: string): boolean =>
  Object.keys(localStorage).some(
    (k) => k.startsWith(`${LOCAL}${id}:`) && localStorage.getItem(k) !== "[]",
  );
/**
 * This window, as the server tells it from the session's others (task 245: one tab wrote over another's change). The
 * same after a reload: what it sent just before may be newer than the copy it opens with. It is written down only as
 * the window goes, so a tab duplicated from this one, which takes its session storage, is another. So is one opened
 * again (the browser's tabs restored) after another window took what it had waiting: the copy it opens with may lack
 * that, and what it writes then must be told from it (task 246).
 */
export const WINDOW = (() => {
  const fresh = Array.from(crypto.getRandomValues(new Uint32Array(3)), (n) => n.toString(36));
  let id = fresh.join("");
  if (typeof window === "undefined") return id;
  const forget = () => {
    sessionStorage.removeItem(WINDOW_KEY);
    sessionStorage.removeItem(WAITING_KEY);
  };
  try {
    const before = sessionStorage.getItem(WINDOW_KEY);
    if (before && (!sessionStorage.getItem(WAITING_KEY) || waits(before))) id = before;
    forget();
    window.addEventListener("pagehide", () => {
      sessionStorage.setItem(WINDOW_KEY, id);
      if (waits(id)) sessionStorage.setItem(WAITING_KEY, "1");
    });
    window.addEventListener("pageshow", forget);
  } catch {
    // No storage: another window after each reload.
  }
  return id;
})();
const outboxes = kvStore<Outbox[]>("boni-calendar-server-outbox", "outbox");
const TAB = openTab("boni-calendar:", WINDOW);
/**
 * Each window keeps a queue of its own (task 246): in one they shared, the last to write took the others' changes out,
 * and two closed without a connection lost what the first had waiting. What a window that is gone left is taken by
 * another (`leftOutboxes`).
 *
 * The queue is also written at once, in localStorage (synchronous): IndexedDB writes it only after its database
 * opens, a few milliseconds later, and a change made while an earlier one waited for its answer is not sent until
 * that answer comes, so a window closed in between lost it (task 98: an event made and titled, the app closed at
 * once, was gone when it opened again). localStorage holds the latest queue or nothing (a write it refused takes its
 * copy away): what it holds wins, and IndexedDB is the copy of a queue too big for it.
 */
/** The queue of a window for a server and account, in both; without its window, the shared one from before task 246. */
const queueOf = (key: string, id: string = WINDOW) => `${id}:${key}`;

async function read(queue: string): Promise<Outbox[]> {
  try {
    const now = localStorage.getItem(LOCAL + queue);
    const o: unknown = now === null ? null : JSON.parse(now);
    if (Array.isArray(o)) return o as Outbox[];
  } catch {
    // No localStorage here (or not a queue): the copy in IndexedDB.
  }
  return (await outboxes.get(queue)) ?? [];
}

const inLocal = (queue: string): string | null => {
  try {
    return localStorage.getItem(LOCAL + queue);
  } catch {
    return null;
  }
};

/** An empty queue leaves nothing: localStorage says that it is empty until IndexedDB's copy, maybe older, is gone. */
async function write(queue: string, o: Outbox[]): Promise<void> {
  const text = JSON.stringify(o);
  const drop = () => {
    try {
      localStorage.removeItem(LOCAL + queue);
    } catch {
      // No localStorage at all: IndexedDB alone.
    }
  };
  try {
    localStorage.setItem(LOCAL + queue, text);
  } catch {
    drop();
  }
  if (o.length) return outboxes.put(queue, o);
  await outboxes.delete(queue);
  if (inLocal(queue) === text) drop();
}

/** This window's queue: the same after a reload. */
export async function savedOutbox(key: string): Promise<Outbox[]> {
  const o = await read(queueOf(key));
  if (o.length) TAB.mark();
  kept = o.length && inLocal(queueOf(key)) !== null ? queueOf(key) : "";
  return o;
}

export function saveOutbox(key: string, o: Outbox[]): Promise<void> {
  if (o.length) TAB.mark();
  const written = write(queueOf(key), o);
  kept = o.length && inLocal(queueOf(key)) !== null ? queueOf(key) : "";
  if (!o.length) TAB.unmark();
  return written;
}

/**
 * Whether another window took this one's queue, `o` as it was last kept: the phone had it frozen, or it was left and
 * come back to, and it did not answer. What it had is that one's to send, and may be sent, changed again or deleted.
 */
export const outboxTaken = (key: string, o: Outbox[]): boolean =>
  o.length > 0 && kept === queueOf(key) && [null, "[]"].includes(inLocal(kept));
/** The queue of this window that localStorage holds, if it does. */
let kept = "";

/** This window sends no more (no session): what it has waiting is for whichever has one. */
export const releaseOutbox = () => TAB.unmark();

/**
 * What the windows that are gone left waiting for this server and account, and what an app from before task 246 did.
 * `taken`: once this window has it in its own queue. Another one may take it at the same moment: the server takes
 * twice what one window sent as once.
 */
export async function leftOutboxes(
  key: string,
): Promise<{ left: Outbox[]; taken: () => Promise<void> }> {
  const names = new Set(await outboxes.keys());
  try {
    for (const k of Object.keys(localStorage))
      if (k.startsWith(LOCAL)) names.add(k.slice(LOCAL.length));
  } catch {
    // No localStorage here.
  }
  const ids = [...names].flatMap((n) => {
    const id = n.slice(0, n.indexOf(":"));
    return id !== WINDOW && n === queueOf(key, id) ? [id] : [];
  });
  const gone = await TAB.gone(ids);
  const queues = [
    ...(names.has(key) ? [key] : []),
    ...ids.filter((id) => gone.has(id)).map((id) => queueOf(key, id)),
  ];
  const was = queues.map(inLocal);
  const left = (await Promise.all(queues.map(read))).flat();
  return {
    left,
    taken: async () => {
      // One that its window has written since, back, is its own again.
      await Promise.all(queues.map((q, i) => inLocal(q) === was[i] && write(q, [])));
    },
  };
}

/** Applies a set of changes to rows: changed and new rows replace theirs, removed ones go. */
export function applyChanges(rows: readonly Row[], c: RemoteChanges): Row[] {
  const up = new Map(c.upserts.map((r) => [r.id, r]));
  const gone = new Set(c.removes);
  const out: Row[] = [];
  for (const r of rows) {
    if (gone.has(r.id)) continue;
    const next = up.get(r.id);
    out.push(next ?? r);
    up.delete(r.id);
  }
  out.push(...up.values());
  return out;
}
