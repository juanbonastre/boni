/**
 * The copy this device keeps to open and search its collections without network (docs/datos.md §11), for the store:
 * whether it keeps one, when it is brought up to date, the server's routes answered from it, and its leaving the
 * device with the account.
 */
import { textMark } from "@boni/views";
import type { Transport, TransportAnswer } from "../core/api.ts";
import { type CopyState, cleared, keepSent, leaveOut, noteOpened, stateOf } from "./keep.ts";
import { fromCopy, NotHere, Reader, type Wrote } from "./reader.ts";
import { CopySearch, type FoundHere } from "./search.ts";
import { sentBy } from "./sent.ts";
import { type Ended, Sync, toKeep } from "./sync.ts";
import { deviceTables, type Tables, within } from "./tables.ts";

/** What he chose on this device: a file that stays when the account leaves, so what he took out does not come back. */
export const OFFLINE_FILE = "offline.json";
/** What the app sent with no page to note it (the desktop's unsent.cjs, Android's `UnsentLogic.withSent`). */
export const MADE_FILE = "made-offline.json";
/** A change is asked for after this pause: there may be more (§11.4). */
const SOON_MS = 2_000;
/** And with nothing to say so, this often. */
const EVERY_MS = 300_000;
/** With no room on the device, or no route on the server, it is tried again this seldom. */
const LATER_MS = 3_600_000;
/** The copy is emptied in this long (ms), or its files are taken away as they are. */
const CLEAR_MS = 3_000;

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
  /** What the page's database left on the disk goes too: emptied, its files still have the texts (DT-44). */
  wipe?(): Promise<unknown>;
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
  /** His choices go in and out of their file one after another. */
  private choices: Promise<void> = Promise.resolve();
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
      chosen: () => this.choose(),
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
    await this.choose();
    const state = this.able() ? await stateOf(this.tables).catch(() => null) : null;
    this.set({ able: this.able(), state });
  }

  // ---------------------------------------------------------------- his choice on this device
  private mark = (type: string) => textMark(`${this.o.whose()}|${type}`);
  isOut = (type: string) => this.out.has(this.mark(type));
  /** What he chose, for what cannot wait to read it again. */
  private choice() {
    this.chosen ??= this.choose();
    return this.chosen;
  }
  /**
   * What the file says now, as another window may have left it, with what he changes here (`change`) over it and saved.
   * What could not be read or saved stays as it was in this window.
   */
  private choose(change?: () => void): Promise<void> {
    this.choices = this.choices.then(async () => {
      const text = await this.o.read(OFFLINE_FILE).catch(() => null);
      let kept: { on?: unknown; out?: unknown } | null = null;
      try {
        kept = text ? JSON.parse(text) : null;
      } catch {
        // Broken: this window's stands.
      }
      if (kept) {
        const out = Array.isArray(kept.out) ? kept.out : [];
        this.out = new Set(out.filter((x) => typeof x === "string"));
        this.set({ on: kept.on !== false });
      }
      if (!change) return;
      change();
      this.set({});
      const now = JSON.stringify({ on: this.now.on, out: [...this.out] });
      await this.o.write(OFFLINE_FILE, now).catch(() => undefined);
    });
    return this.choices;
  }
  async switchOn(on: boolean) {
    await this.choose(() => this.set({ on, part: null, ended: null }));
    this.notBefore = 0;
    if (on) return this.wake(0);
    await this.clear();
  }
  /** One collection in or out of this device: out, it leaves it at once, also without network (DT-42). */
  async keepType(type: string, on: boolean) {
    await this.choose(() => {
      if (on) this.out.delete(this.mark(type));
      else this.out.add(this.mark(type));
    });
    this.sync.reorder();
    this.notBefore = 0;
    if (!on) {
      const { turn } = this;
      const was = await stateOf(this.tables).catch(() => null);
      const state =
        was?.types[type] &&
        (await leaveOut(this.tables, was.epoch, [type], Date.now()).catch(() => null));
      if (state && turn === this.turn) this.set({ state });
    }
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
    // What another window sent and could not put over the copy itself: before what it waits for is asked.
    await this.takeSent();
    if (turn !== this.turn) return;
    const ended = await this.sync.run();
    if (turn !== this.turn) return;
    // Emptied in the pass itself: the files it was in go too.
    if (ended === "out") await this.o.wipe?.().catch(() => undefined);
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
    // What the app noted for it (`takeSent`), which needs nothing of the copy.
    const noted = this.made((sent) => sent.length > 0).catch(() => undefined);
    // Also what is on its way in. It may never be answered (tables.ts): the last thing, which leaves the texts nowhere,
    // is done whatever became of what was before it.
    const before = this.writes.then(() => cleared(this.tables));
    this.writes = within(before, CLEAR_MS)
      .catch(() => undefined)
      .then(() => noted)
      .then(() => this.o.wipe?.())
      .catch(() => undefined);
    await this.writes;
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
        await this.made(async (all) => {
          if (turn !== this.turn) return false;
          const sent = all
            .filter((x) => x.by === this.o.user())
            .flatMap((x) => sentBy(String(x.method), String(x.path), x.body, x.answer));
          if (sent.length && this.now.on) await keepSent(this.tables, sent);
          return true;
        });
      })
      .catch(() => undefined);
    return this.writes;
  }
  /** What the app noted as sent; `fn` says whether it leaves the file, whose other kinds stay. */
  private async made(fn: (sent: Record<string, unknown>[]) => boolean | Promise<boolean>) {
    const text = await this.o.read(MADE_FILE);
    let list: unknown = [];
    try {
      list = JSON.parse(text || "[]");
    } catch {
      // Cut halfway by whoever wrote it: nothing in it can be taken, and it may have texts of the account (DT-44).
      await this.o.write(MADE_FILE, "[]");
    }
    const all = Array.isArray(list) ? list : [];
    const sent = all.filter((x) => x?.kind === "sent");
    if (sent.length && (await fn(sent)))
      await this.o.write(MADE_FILE, JSON.stringify(all.filter((x) => !sent.includes(x))));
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
        // Also before the first copy: it is this device that has nothing yet. Where none is kept, or the server is one of
        // before that gives none, it is only offline.
        const never =
          !this.able() || !this.now.on || (this.now.ended === "old" && !this.now.state?.since);
        const none = !(e instanceof NotHere) || never;
        return {
          ok: false,
          offline: true,
          message: "not here",
          ...(none ? {} : { notHere: e.types }),
        };
      }
    },
  };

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
