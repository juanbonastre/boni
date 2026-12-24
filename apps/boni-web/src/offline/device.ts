/**
 * The copy this device keeps to open and search its collections without network (docs/datos.md §11), for the store:
 * whether it keeps one, when it is brought up to date, the server's routes answered from it, and its leaving the
 * device with the account.
 */
import { textMark } from "@boni/views";
import type { Transport, TransportAnswer } from "../core/api.ts";
import { type CopyState, cleared, keepSent, noteOpened, stateOf } from "./keep.ts";
import { fromCopy, NotHere, Reader, type Wrote } from "./reader.ts";
import { CopySearch, type FoundHere } from "./search.ts";
import { sentBy } from "./sent.ts";
import { type Ended, Sync, toKeep } from "./sync.ts";
import { deviceTables, type Tables } from "./tables.ts";

/** What he chose on this device: a file that stays when the account leaves, so what he took out does not come back. */
export const OFFLINE_FILE = "offline.json";
/** What the app sent with no page to note it (the desktop's unsent.cjs, Android's `UnsentLogic.withSent`). */
const MADE_FILE = "made-offline.json";
/** A change is asked for after this pause: there may be more (§11.4). */
const SOON_MS = 2_000;
/** And with nothing to say so, this often. */
const EVERY_MS = 300_000;
/** With no room on the device, or no route on the server, it is tried again this seldom. */
const LATER_MS = 3_600_000;

export interface DeviceCopy {
  /** Whether this device keeps a copy at all: the installed apps, with an account in (DT-42). */
  able: boolean;
  /** The switch in Ajustes. */
  on: boolean;
  /** This device may keep nothing: it is shared. */
  shared: boolean;
  state: CopyState | null;
  /** Bringing it: how many collections are whole. */
  part: { done: number; total: number } | null;
  ended: Ended | null;
}

export interface DeviceOver {
  transport: Transport;
  /** Whose copy it is (its server, its account and its space); null while this window keeps none. */
  whose(): string | null;
  /** The account that is in, as the app's own process names it. */
  user(): string;
  read(name: string): Promise<string | null>;
  write(name: string, text: string): Promise<void>;
  /** What is typed here and waits to be sent. */
  waiting(): Wrote[];
  /** The page can be seen; hidden on a phone, nothing is brought. */
  seen(): boolean;
  /** A pass ended with everything here: what was shown from the copy can be read from the server again. */
  upToDate(): void;
  tables?: Tables;
}

const NONE: DeviceCopy = {
  able: false,
  on: true,
  shared: false,
  state: null,
  part: null,
  ended: null,
};

export class OfflineCopy {
  private readonly o: DeviceOver;
  private readonly tables: Tables;
  readonly reader: Reader;
  readonly finder: CopySearch;
  private readonly sync: Sync;
  private now: DeviceCopy = NONE;
  private readonly listeners = new Set<() => void>();
  /** The collections taken out here, by a mark that says nothing of them. */
  private out = new Set<string>();
  private chosen: Promise<void> | null = null;
  private soon: ReturnType<typeof setTimeout> | null = null;
  private notBefore = 0;
  /** Goes up as the account leaves: a pass of before does nothing more. */
  private turn = 0;
  /** What was written goes in one after another. */
  private writes: Promise<unknown> = Promise.resolve();
  private at = 0;

  constructor(o: DeviceOver) {
    this.o = o;
    this.tables = o.tables ?? deviceTables(() => o.whose() ?? "");
    this.reader = new Reader(this.tables, o.waiting);
    this.finder = new CopySearch(this.reader);
    this.sync = new Sync({
      tables: this.tables,
      ask: (query) => this.ask(query),
      may: () => this.may(),
      out: (type) => this.isOut(type),
      now: () => Date.now(),
      alone: (fn) =>
        // The types of the lib say it gives back what `fn` does.
        ((navigator as Partial<Navigator>).locks?.request("boni-copy", fn) ?? fn()) as ReturnType<
          typeof fn
        >,
      told: (state, part) => this.set({ state, part: part.done < part.total ? part : null }),
    });
  }

  // ---------------------------------------------------------------- what Ajustes shows
  get = (): DeviceCopy => this.now;
  subscribe = (f: () => void) => {
    this.listeners.add(f);
    return () => void this.listeners.delete(f);
  };
  private set(patch: Partial<DeviceCopy>) {
    this.now = { ...this.now, ...patch };
    for (const f of this.listeners) f();
  }
  /** Another window may have brought it: what there is now. */
  async look() {
    await this.choice();
    const state = this.able() ? await stateOf(this.tables).catch(() => null) : null;
    this.set({ able: this.able(), state });
  }

  // ---------------------------------------------------------------- his choice on this device
  private mark = (type: string) => textMark(`${this.o.whose()}|${type}`);
  isOut = (type: string) => this.out.has(this.mark(type));
  private choice() {
    this.chosen ??= (async () => {
      const kept: unknown = await this.o
        .read(OFFLINE_FILE)
        .then((t) => (t ? JSON.parse(t) : null))
        .catch(() => null);
      const c = (kept ?? {}) as { on?: unknown; out?: unknown };
      if (Array.isArray(c.out)) this.out = new Set(c.out.filter((x) => typeof x === "string"));
      this.set({ on: c.on !== false });
    })();
    return this.chosen;
  }
  private save = () =>
    this.o.write(OFFLINE_FILE, JSON.stringify({ on: this.now.on, out: [...this.out] }));
  async switchOn(on: boolean) {
    await this.choice();
    this.set({ on, part: null, ended: null });
    await this.save().catch(() => undefined);
    if (on) return this.wake(0);
    await this.clear();
  }
  /** One collection in or out of this device: out, it leaves it at once (DT-42). */
  async keepType(type: string, on: boolean) {
    await this.choice();
    if (on) this.out.delete(this.mark(type));
    else this.out.add(this.mark(type));
    this.sync.reorder();
    this.set({});
    await this.save().catch(() => undefined);
    this.wake(0);
  }
  /** Those that do not fit, by the same rule that leaves them out. */
  leftOut(name: (type: string) => string): string[] {
    const { state } = this.now;
    return state ? toKeep(state, { out: this.isOut, name, now: Date.now() }).over : [];
  }

  // ---------------------------------------------------------------- keeping it up to date
  private able = () => this.o.whose() !== null;
  private may = () => this.able() && this.now.on && !this.now.shared && this.o.seen();

  /** The app opens, or an account came in: what there is, and what changed since. */
  async start() {
    await this.choice();
    if (this.able() && !this.now.on) await this.clear();
    this.takeSent();
    await this.look();
    this.wake(0);
    setInterval(() => this.wake(0), EVERY_MS);
  }
  /** Something may have changed: asked for after a pause. */
  wake(after = SOON_MS) {
    if (!this.may() || Date.now() < this.notBefore) return;
    if (this.soon) clearTimeout(this.soon);
    this.soon = setTimeout(() => {
      this.soon = null;
      void this.pass();
    }, after);
  }
  private async pass() {
    const { turn } = this;
    const ended = await this.sync.run();
    if (turn !== this.turn) return;
    this.set({
      ended,
      part: null,
      ...(ended === "out" ? { state: null, shared: true } : {}),
    });
    if (ended === "full" || ended === "old") this.notBefore = Date.now() + LATER_MS;
    if (ended === "done") this.o.upToDate();
  }
  /** «Volver a intentar» in Ajustes. */
  again() {
    this.notBefore = 0;
    this.set({ ended: null });
    this.wake(0);
  }
  private async ask(query: string) {
    const r = await this.o.transport.request("GET", query);
    if (!r.ok) return null;
    // A proxy before a server that is off: it was not reached.
    if (r.status >= 502 && r.status <= 504) return null;
    let body: unknown = null;
    try {
      body = JSON.parse(r.body);
    } catch {
      // Not an answer of Boni's: the pass says it failed.
    }
    return { status: r.status, body };
  }

  /** Nothing of it on the device any more: the account left, or he switched it off (DT-44). */
  async clear() {
    this.turn++;
    if (this.soon) clearTimeout(this.soon);
    this.soon = null;
    this.notBefore = 0;
    this.reader.forget();
    this.finder.forget();
    this.set({ state: null, part: null, ended: null, shared: false });
    await cleared(this.tables).catch(() => undefined);
  }

  // ---------------------------------------------------------------- what is written here
  /** A write the server took: it shows over the copy until the copy has it (DT-45). */
  wrote(method: string, path: string, body: unknown, whole: string | undefined, answer: string) {
    if (!this.able() || !this.now.on || this.now.shared) return;
    this.wake();
    if (!answer.includes('"seq":')) return;
    this.writes = this.writes
      .then(async () => {
        const list = sentBy(method, path, body, JSON.parse(answer));
        // A long text goes as what changed in it: here it is needed whole.
        const [first] = list;
        if (first && whole !== undefined) first.text = whole;
        if (list.length) await keepSent(this.tables, list);
      })
      .catch(() => undefined);
  }
  /** What the app sent with its page gone goes over the copy too, and leaves its file. */
  takeSent() {
    if (!this.able()) return;
    const { turn } = this;
    this.writes = this.writes
      .then(async () => {
        const text = await this.o.read(MADE_FILE);
        if (!text || turn !== this.turn) return;
        const list: unknown = JSON.parse(text);
        const all = Array.isArray(list) ? list : [];
        const sent = all
          .filter((x) => x?.kind === "sent" && x.by === this.o.user())
          .flatMap((x) => sentBy(String(x.method), String(x.path), x.body, x.answer));
        if (sent.length && this.now.on) await keepSent(this.tables, sent);
        const rest = all.filter((x) => x?.kind !== "sent");
        if (rest.length !== all.length) await this.o.write(MADE_FILE, JSON.stringify(rest));
      })
      .catch(() => undefined);
  }
  opened(type: string) {
    if (this.may() && type) void noteOpened(this.tables, type, Date.now()).catch(() => undefined);
  }

  // ---------------------------------------------------------------- reading it
  /** When the server last said that this is what it had: of the last answer given from here. */
  get lastAt() {
    return this.at;
  }
  /** Whether there is something to answer from. */
  readonly transport: Transport = {
    request: async (method, path, body): Promise<TransportAnswer> => {
      const { turn } = this;
      try {
        await this.choice();
        if (!this.able() || !this.now.on) throw new NotHere();
        await this.writes;
        const { body: json, at } = await fromCopy(this.reader, method, path, body, Date.now());
        // The account left while it was read: nothing of it is given.
        if (turn !== this.turn) throw new NotHere();
        this.at = at;
        return { ok: true, status: 200, body: "", json };
      } catch (e) {
        const none = !(e instanceof NotHere) || !(await this.any());
        return {
          ok: false,
          offline: true,
          message: "not here",
          ...(none ? {} : { notHere: e.types }),
        };
      }
    },
  };
  /** There is a copy, whatever it has. */
  private any = async () => this.able() && !!(await stateOf(this.tables).catch(() => null))?.since;

  async find(q: string, told: (f: FoundHere & { at: number }) => void, still: () => boolean) {
    const { turn } = this;
    await this.choice();
    if (!this.able() || !this.now.on) throw new NotHere();
    await this.writes;
    const at = (await stateOf(this.tables))?.at ?? 0;
    await this.finder.search(
      q,
      (f) => told({ ...f, at }),
      () => still() && turn === this.turn,
    );
  }
}
