import { MS_DAY, toLocal } from "@boni/calendar";
import { newId } from "@boni/entities";
import { StoreError } from "@boni/store";
import {
  type ChartLang,
  chartRecords,
  computeChart,
  fold,
  isSpending,
  type KindOf,
  kindByName,
  kindFrom,
  moneyProfile,
  moneyRecords,
  monthsWithData,
  SpecError,
  shiftMonths,
  validate,
} from "@boni/views";
import type { AnyCharts } from "../anyCharts.ts";
import type { ListedRows } from "../blocks.ts";
import type { ByName } from "../byName.ts";
import { DataError } from "../data.ts";
import { timed } from "../perf.ts";
import { type Noted, QuickForms } from "../quickForm.ts";
import {
  ACTION,
  type CaptureContext,
  captureScreen,
  LINK_SOURCE,
  SCREEN_ID,
  validateCapture,
} from "./capture.ts";
import { CATALOG, Invalid, isOfCollection, PALETTE, type V1ChartSpec } from "./contract.ts";
import { asciiText, movementRecord, saidMovement, slug } from "./movement.ts";
import type { DeletedChart, Shortcut, V1Store, Widget } from "./store.ts";
import { inGroup, type MoneyAsks, type MoneyLink, type MoneySource } from "./storeMoney.ts";

/**
 * The Boni API v1's logic between HTTP and the account's money in Boni, ported from the first Boni's service.py:
 * screens, options, charts, widgets, shortcuts and captures (each sent once, by its client id). Per account: its
 * charts and shortcuts, its devices' widgets and preferences, its movements and debts.
 */
/** Each category's kind as the account keeps it (Categorías), else by its name. */
const kindsOf = (f: MoneySource): KindOf => {
  const kinds = f.categoryKinds?.();
  const said = f.kindsSaid?.() ?? true;
  return kinds?.size || !said ? kindFrom(kinds ?? new Map(), said) : kindByName;
};

/** Where a chart's filter asks for the records a column of its collection may name: `of-<collection>.<column>`. */
const OF = "of-";

/** The categories a chart's filter names (one that looks for some words names none). */
const categoriesIn = (f: { field: string; op: string; values?: (string | number)[] }) =>
  f.field === "category" && ["in", "not_in", "prefix", "not_prefix"].includes(f.op)
    ? (f.values ?? [])
    : [];

export class NotFound extends Error {}
export class Unavailable extends Error {}
export { Invalid };

/** What the store never takes however often it is asked: the rest (a full disk, a file in use) may pass. */
const FOR_GOOD: readonly StoreError["code"][] = [
  "invalid",
  "forbidden",
  "not-found",
  "locked",
  "too-big",
];
/** One refused after it was told as kept is said on the device that sent it; not seen there by then, on any. */
export const ANY_DEVICE_MS = MS_DAY;
/** How long a saved capture can be undone from its notice. */
export const UNDO_MS = 10 * 60_000;
export const QUEUED_MESSAGE = "Guardado en Boni: se escribira en cuanto vuelva la conexion";
const VALUES_MONTHS = 24; // option lists made from movements look at the last 24 months
const STATUSES: Record<string, string> = { pendiente: "Pendiente", conciliado: "Conciliado" };
const SOURCES: Record<string, string> = { manual: "Manual", banco: "Banco", boni: "Boni" };

/** `captures`: one told as kept was refused since; an app from before reloads everything for it. */
export type Change = "charts" | "widgets" | "data" | "shortcuts" | "captures";
/** What a listener is told: a change of these, or that some record or another did, of any collection. */
export type Heard = Change | "records";
/** What a widget shows in a chart's place: the day («Hoy»), or a view he saved. No chart's id begins so. */
export const TODAY = "@today";
/** `@view:<collection>:<view>` (task 336). */
const VIEW = /^@view:([A-Za-z0-9_-]{1,80}):(v_[a-z0-9]{1,24})$/;
export interface Option {
  value: string;
  label: string;
  hint: string | null;
}
export interface ActionResult {
  status: "ok" | "queued" | "invalid" | "error";
  message: string | null;
  field_errors: Record<string, string>;
  navigate: string | null;
}
const result = (
  status: ActionResult["status"],
  message: string | null,
  extra: Partial<ActionResult> = {},
): ActionResult => ({
  status,
  message,
  field_errors: {},
  navigate: null,
  ...extra,
});

/** Who asks: the account and the device (widgets and preferences are per device). */
export interface Caller {
  account: number;
  device: string;
  /** A device of others' too reaches the money's form alone, as before; none said, the server's own work. */
  trust?: "personal" | "shared" | "ambient";
}

const mine = (c: Caller) => c.trust === undefined || c.trust === "personal";

/** What a capture sent, read: what is wrong with it, or how it is written (`account`: an expense's, for the next one). */
interface Read {
  /** Whether what it is judged by could be read at all. */
  readable: boolean;
  wrong?: ActionResult;
  noted?: Noted & { account?: string };
}

/** The states of a capture that is not saved and nobody goes on trying (`invalid` and `failed`: from before task 332). */
const REFUSED = new Set(["refused", "invalid", "failed"]);
/** The action of one undone before it came, of which there is only the name. */
const NEVER = "";

const nice = (s: string) => {
  const t = s.replaceAll("-", " ").trim();
  return (t[0]?.toUpperCase() ?? "") + t.slice(1);
};
/** Whether two charts of a collection count the same: all but how they look and where they are. */
function sameCount(a: V1ChartSpec, b: V1ChartSpec): boolean {
  const of = ({ title: _t, home: _h, color: _c, style: _s, id: _i, ...rest }: V1ChartSpec) =>
    JSON.stringify(Object.entries(rest).sort(([x], [y]) => (x < y ? -1 : 1)));
  return isOfCollection(b) && !!b.title.trim() && of(a) === of(b);
}
/** What a chart of a collection is refused for, as v1 says it. */
function said<T>(f: () => T): T {
  try {
    return f();
  } catch (e) {
    if (e instanceof SpecError) throw new Invalid(e.message);
    throw e;
  }
}
const byCodePoint = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const pad = (n: number, w = 2) => String(n).padStart(w, "0");
function civil(day: number): string {
  return new Date(day * 86_400_000).toISOString().slice(0, 10);
}

export interface V1Options {
  store: V1Store;
  /** The server's time zone (BONI_TZ): "today" and the time a capture was saved. */
  tz: string;
  /** Whether the server may write (BONI_WRITE). */
  writable: boolean;
  now?: () => number;
  /**
   * Takes a captured movement as a record of the account's Movimiento, with the id given, and returns its id; null when
   * the account has no movements in Boni. One that is there already, written as the server stopped, is that one. Never a
   * proposal: the owner's own capture.
   */
  intoBoni?: (account: number, movement: ByName, device: string, id?: string) => string | null;
  /** The movement a capture made (its id), to the trash again (Undo); false when it is not there. */
  outOfBoni?: (account: number, record: string, device: string) => boolean;
  /** The account's money in Boni (charts, lists, captures); null when it has no movements there. */
  moneyOf?: (account: number) => MoneySource | null;
  /** What tells the last change of the account's store, whatever it keeps there; undefined when it has none. */
  versionOf?: (account: number) => string | undefined;
  /** Whether the account keeps that view of that collection. */
  hasView?: (account: number, type: string, view: string) => boolean;
  /** The account's quick forms (D-177), the money's alone with `moneyOnly`; null when it has no data in Boni. */
  quickOf?: (account: number, moneyOnly: boolean) => QuickForms | null;
  /** The account's charts of any of its collections (D-178); null when it has no data in Boni. */
  chartsOf?: (account: number) => AnyCharts | null;
  /** Movements by their ids, as the collection's table shows them (a chart's rows). */
  rowsOf?: (account: number, ids: readonly string[], device: string) => ListedRows | null;
}

export class V1Service {
  readonly store: V1Store;
  private tz: string;
  private writable: boolean;
  private nowMs: () => number;
  private listeners = new Map<number, Set<(what: Heard) => void>>();
  /** Each account's money as it was last seen, and the store's last change then. */
  private prints = new Map<number, { print: string; version: string | undefined }>();
  /** Each account's store as its listeners were last told of it: its last change's number. */
  private told = new Map<number, string | undefined>();
  private intoBoni: V1Options["intoBoni"];
  private outOfBoni: V1Options["outOfBoni"];
  private moneyOf: V1Options["moneyOf"];
  private storeVersion: V1Options["versionOf"];
  private hasView: V1Options["hasView"];
  private rowsOf: V1Options["rowsOf"];
  private quickOf: V1Options["quickOf"];
  private chartsOf: V1Options["chartsOf"];
  /** The last change of each account's store when its collections' charts were last looked at. */
  private counted = new Map<number, number>();

  constructor(o: V1Options) {
    this.store = o.store;
    this.tz = o.tz;
    this.writable = o.writable;
    this.intoBoni = o.intoBoni;
    this.outOfBoni = o.outOfBoni;
    this.moneyOf = o.moneyOf;
    this.storeVersion = o.versionOf;
    this.hasView = o.hasView;
    this.rowsOf = o.rowsOf;
    this.quickOf = o.quickOf;
    this.chartsOf = o.chartsOf;
    this.nowMs = o.now ?? Date.now;
  }

  today(): string {
    return civil(toLocal(this.nowMs(), this.tz).day);
  }
  /** Now in the server's zone as Python's isoformat() with an offset ("2026-10-19T12:00:00.000+02:00"). */
  nowIso(): string {
    const ms = this.nowMs();
    const local = toLocal(ms, this.tz);
    const off = Math.round(local.day * 1440 + local.minute - ms / 60_000);
    const sign = off < 0 ? "-" : "+";
    const wall = new Date(ms + off * 60_000).toISOString().slice(0, 23);
    return `${wall}${sign}${pad(Math.floor(Math.abs(off) / 60))}:${pad(Math.abs(off) % 60)}`;
  }

  private fin(c: Caller): MoneySource {
    const own = this.moneyOf?.(c.account);
    if (!own) throw new Unavailable("this account has no movements in Boni");
    return own;
  }
  /** The money's lists, or Unavailable when they cannot be read. */
  private read<T>(c: Caller, f: (fin: MoneySource) => T): T {
    try {
      return f(this.fin(c));
    } catch (e) {
      throw new Unavailable(e instanceof Error ? e.message : String(e));
    }
  }

  // ----- live changes -----
  subscribe(account: number, l: (what: Heard) => void): () => void {
    const set = this.listeners.get(account) ?? new Set();
    this.listeners.set(account, set);
    set.add(l);
    // What it hears of is what changes from now on.
    if (!this.prints.has(account)) this.look(account);
    if (!this.counted.has(account)) this.movedCharts(account);
    if (set.size === 1) this.told.set(account, this.versionOf(account));
    return () => set.delete(l);
  }
  publish(account: number, what: Heard): void {
    for (const l of this.listeners.get(account) ?? []) l(what);
  }
  /**
   * Tells the listening accounts when any record changed («Hoy» in a widget, task 325), and when their money did
   * (another device, the reconciliation) or what one of their charts counts (D-178). Asked every few seconds, so that a widget hears as soon as an open page does
   * (A-63): with nothing written in the store since the last time, it reads its last change's number and nothing else
   * (A-15).
   */
  checkData(): void {
    for (const [account, set] of this.listeners) {
      if (!set.size) continue;
      const version = this.versionOf(account);
      if (version !== undefined && version !== this.told.get(account)) {
        this.told.set(account, version);
        this.publish(account, "records");
      }
      const moved = this.movedCharts(account);
      const before = this.prints.get(account)?.print;
      const now = this.look(account);
      // With none before (it could not be read when they began to listen), it may have changed since.
      if (moved || (now !== undefined && before !== now)) this.publish(account, "data");
    }
  }
  /** What tells the last change of the account's store; undefined when it cannot be read. */
  private versionOf(account: number): string | undefined {
    try {
      return this.storeVersion?.(account);
    } catch {
      return undefined;
    }
  }
  /** Whether what the account's charts of its collections count changed since the last look. */
  private movedCharts(account: number): boolean {
    try {
      const own = this.chartsOf?.(account);
      if (!own) return false;
      const [was, now] = [this.counted.get(account), own.version()];
      this.counted.set(account, now);
      return was !== undefined && was !== now && own.changedSince(was);
    } catch {
      return false;
    }
  }
  /** The money's fingerprint now, kept for the next look; undefined when it cannot be read. */
  private look(account: number): string | undefined {
    try {
      const fin = this.fin({ account, device: "" });
      const version = fin.version?.();
      const was = this.prints.get(account);
      if (was && version !== undefined && was.version === version) return was.print;
      const print = timed("the money's fingerprint", 200, () => fin.fingerprint());
      this.prints.set(account, { print, version });
      return print;
    } catch {
      return undefined;
    }
  }

  /** What an account notes down in, as far as this device reaches (`/api/data`: a personal one alone). */
  private forms(c: Caller): QuickForms | null {
    return this.quickOf?.(c.account, !mine(c)) ?? null;
  }

  /** Those of his collections, on a personal device alone, as `/api/data`. */
  private any(c: Caller): AnyCharts {
    const own = mine(c) ? this.chartsOf?.(c.account) : null;
    if (!own) throw new Unavailable("this account has no collections in Boni");
    return own;
  }
  /** The charts this device reaches: one of others' too, the money's alone, as before D-178. */
  charts(c: Caller): V1ChartSpec[] {
    const all = this.store.charts(c.account);
    return mine(c) ? all : all.filter((s) => !isOfCollection(s));
  }
  chart(c: Caller, id: string): V1ChartSpec {
    const spec = this.store.chart(c.account, id);
    if (!spec || (isOfCollection(spec) && !mine(c))) throw new NotFound(id);
    return spec;
  }

  // ----- screens -----
  home(c: Caller) {
    // One for each collection he noted down in with a form (D-177): none, until he switches one on.
    const comps: unknown[] = (this.forms(c)?.list() ?? []).map((q) => ({
      type: "button",
      ...q,
      icon: "add",
      style: "primary",
    }));
    for (const ch of this.charts(c))
      if (ch.home)
        comps.push({
          type: "chart_card",
          chart_id: ch.id,
          title: ch.title,
          size:
            ch.kind === "hbar" || ch.kind === "table"
              ? "wide"
              : ch.kind === "number"
                ? "small"
                : "medium",
        });
    return { api_version: "1", id: "home", title: "Boni", components: comps };
  }

  screen(c: Caller, id: string) {
    if (id === "home") return this.home(c);
    if (id === SCREEN_ID || this.forms(c)?.isMoney(id))
      return captureScreen(
        this.store.pref(c.account, c.device, "last_account"),
        this.moneyOf?.(c.account)?.links?.() ?? [],
        this.moneyOf?.(c.account)?.asks?.(),
        this.forms(c)?.moneyName(),
      );
    const screen = this.forms(c)?.screen(id);
    if (screen) return screen;
    throw new NotFound(id);
  }

  // ----- options -----
  options(c: Caller, source: string, q = "", limit = 50): Option[] {
    const key = asciiText(q).toLowerCase().trim();
    const opt = (value: string, label: string, hint: string | null = null): Option => ({
      value,
      label,
      hint,
    });
    let opts: Option[];
    if (source === "categories") {
      const [cats, kindOf] = this.read(c, (f) => [f.categories(), kindsOf(f)] as const);
      // Spending categories first: the form is mostly used for expenses.
      const order = cats.map((cat, i) => ({ cat, i, later: !isSpending(cat, kindOf) }));
      order.sort((a, b) => Number(a.later) - Number(b.later) || a.i - b.i);
      opts = order.map((o) => opt(o.cat, o.cat));
    } else if (source === "people")
      opts = this.read(c, (f) => f.people()).map((p) => opt(p.id, p.label, p.hint));
    else if (source.startsWith(LINK_SOURCE)) {
      const field = source.slice(LINK_SOURCE.length);
      const fin = this.read(c, (f) => f);
      if (!fin.links?.().some((l) => l.id === field)) throw new NotFound(source);
      opts = (fin.linked?.(field) ?? []).map((p) => opt(p.id, p.label, p.hint));
    } else if (source === "groups")
      opts = [
        ...new Set(this.read(c, (f) => f.categories()).map((cat) => cat.split("/", 1)[0] ?? "")),
      ].map((g) => opt(g, nice(g)));
    else if (source === "accounts")
      opts = (this.read(c, (f) => f.asks?.())?.accounts ?? []).map((a) => opt(a.value, a.label));
    else if (
      source === "merchants" ||
      source === "related" ||
      source === "statuses" ||
      source === "sources"
    )
      opts = this.valuesFromMovements(c, source);
    else {
      const [type = "", field = ""] = source.startsWith(OF)
        ? source.slice(OF.length).split(".")
        : [];
      const rows = type ? this.any(c).options(type, field) : this.forms(c)?.options(source);
      if (!rows) throw new NotFound(source);
      opts = rows.map((r) => opt(r.id, r.label));
    }
    if (key) {
      const words = key.split(/\s+/);
      opts = opts.filter((o) =>
        words.every((w) => asciiText(`${o.label} ${o.value}`).toLowerCase().includes(w)),
      );
    }
    return opts.slice(0, limit);
  }

  /** Distinct values seen in recent movements, most used first. */
  private valuesFromMovements(
    c: Caller,
    source: "merchants" | "related" | "statuses" | "sources",
  ): Option[] {
    const field = (
      { merchants: "merchant", related: "related", statuses: "status", sources: "source" } as const
    )[source];
    const today = this.today();
    const from = shiftMonths(`${today.slice(0, 7)}-01`, -(VALUES_MONTHS - 1)).slice(0, 7);
    const counts = new Map<string, number>();
    const labels = new Map<string, string>();
    const fin = this.read(c, (f) => f);
    const named = new Map<string, string>();
    /** A record a chart filters by, by its id: renamed, it is the same one (task 244). */
    const record = (id: string) => {
      const label = fin.title?.(id);
      if (label) named.set(id, label);
      return !!label;
    };
    for (const m of this.read(c, () => fin.movements())) {
      const ym = m.date.slice(0, 7);
      if (ym < from || ym > today.slice(0, 7)) continue;
      let vals: string[] = [];
      if (field === "related") {
        const ids = (m.ids?.related ?? []).filter(record);
        const titles = new Set(ids.map((id) => named.get(id)));
        vals = [...ids, ...(m.related ?? []).filter((x) => !titles.has(x))];
      } else vals = [m[field] ?? ""];
      for (const v of vals) {
        if (!v) continue;
        const k = field === "related" ? v : fold(v);
        counts.set(k, (counts.get(k) ?? 0) + 1);
        if (!labels.has(k)) labels.set(k, v);
      }
    }
    const known = source === "statuses" ? STATUSES : source === "sources" ? SOURCES : {};
    for (const k of Object.keys(known)) if (!counts.has(k)) counts.set(k, 0);
    // One a saved chart asks for has its name in the editor, though no recent movement names it.
    if (field === "related")
      for (const v of this.store
        .charts(c.account)
        .flatMap((s) => (isOfCollection(s) ? [] : (s.filters ?? [])))
        .flatMap((f) => (f.field === "related" ? (f.values ?? []) : [])))
        if (!counts.has(String(v)) && record(String(v))) counts.set(String(v), 0);
    const keys = [...counts.keys()].sort(
      (a, b) =>
        (counts.get(b) ?? 0) - (counts.get(a) ?? 0) ||
        byCodePoint(named.get(a) ?? a, named.get(b) ?? b),
    );
    return keys.map((k) => ({
      value: labels.get(k) ?? k,
      label: named.get(k) ?? (known[k] || nice(labels.get(k) ?? k)),
      hint: null,
    }));
  }

  // ----- charts -----
  compute(c: Caller, spec: V1ChartSpec, drill: string | null = null, lang?: ChartLang) {
    if (isOfCollection(spec)) {
      const { data, made } = said(() => this.any(c).data(spec, c.device, lang));
      return { ...data, computed_at: this.nowIso(), ...made };
    }
    try {
      validate(moneyProfile, spec);
    } catch (e) {
      if (e instanceof SpecError) throw new Invalid(e.message);
      throw e;
    }
    const data = this.computeOver(
      this.read(c, (f) => f),
      spec,
      drill,
      lang,
    );
    const { stale, ...rest } = data;
    return { ...rest, computed_at: this.nowIso(), stale };
  }

  /**
   * A chart's numbers over the money a source gives: the account's own (`compute`), or what the models may see of
   * it (a chart pointed at on the screen, F9). One definition, so both give the same numbers from the same rows.
   */
  computeOver(fin: MoneySource, spec: V1ChartSpec, drill: string | null = null, lang?: ChartLang) {
    let movements: ReturnType<MoneySource["movements"]>;
    let debts: ReturnType<MoneySource["debts"]>;
    let kindOf: KindOf;
    try {
      [movements, debts, kindOf] = [fin.movements(), fin.debts(), kindsOf(fin)];
    } catch (e) {
      throw new Unavailable(e instanceof Error ? e.message : String(e));
    }
    try {
      return computeChart(moneyProfile, spec, moneyRecords(movements, debts, kindOf), {
        today: this.today(),
        monthsWithData: monthsWithData(movements),
        drill,
        stale: false,
        ...(lang ? { lang } : {}),
      });
    } catch (e) {
      if (e instanceof SpecError) throw new Invalid(e.message);
      throw e;
    }
  }

  /** A saved chart of the account (its spec), for the screen (F9): null when there is none by that id. */
  savedChart(account: number, id: string): V1ChartSpec | null {
    return this.store.chart(account, id);
  }

  chartData(c: Caller, id: string, drill: string | null, lang?: ChartLang) {
    const spec = this.chart(c, id);
    const data = this.compute(c, spec, drill, lang);
    return isOfCollection(spec) ? data : { ...data, ...this.madeOf(c) };
  }

  /** What the account's charts are made of (task 279); nothing when its money does not say. */
  private madeOf(c: Caller): { version?: number; reads?: string[] } {
    return this.read(c, (fin) => fin.madeOf?.()) ?? {};
  }

  /**
   * The rows one point counts, the latest first: they add up to it (problem 459). Of the money's, a point of a chart's
   * detail; of a collection's, which has no detail, a point of the chart.
   */
  chartRows(c: Caller, id: string, drill: string | null, point: string | null) {
    const spec = this.chart(c, id);
    if (isOfCollection(spec)) return said(() => this.any(c).rows(spec, point, c.device));
    const [movements, debts, kindOf] = this.read(
      c,
      (fin) => [fin.movements(), fin.debts(), kindsOf(fin)] as const,
    );
    const counted = chartRecords(moneyProfile, spec, moneyRecords(movements, debts, kindOf), {
      today: this.today(),
      monthsWithData: new Set(),
      drill,
      point,
    });
    const ids = [...new Set(counted.reverse().map((r) => r.name))];
    const rows = this.rowsOf?.(c.account, ids, c.device);
    if (!rows) throw new NotFound(id);
    return { ...rows, ...this.madeOf(c) };
  }

  /**
   * A chart as it is kept. A project its filter names by its title (an app or a chart from before task 244) is kept by
   * its id, so a rename does not empty the chart; a title two of them have, or none, stays as it is.
   */
  private kept(c: Caller, spec: V1ChartSpec): V1ChartSpec {
    const ok = this.checked(c, spec);
    if (isOfCollection(ok)) return ok;
    const byTitle = (f: { field: string; op: string }) =>
      f.field === "related" && (f.op === "in" || f.op === "not_in");
    if (!ok.filters?.some(byTitle)) return ok;
    let all: { id: string; label: string }[];
    try {
      const fin = this.fin(c);
      all = (fin.links?.() ?? []).flatMap((l) => fin.linked?.(l.id) ?? []);
    } catch {
      return ok; // no money in Boni to ask
    }
    const idOf = (v: string | number) => {
      const same = [...new Set(all.filter((x) => x.label === String(v).trim()).map((x) => x.id))];
      return same.length === 1 ? (same[0] as string) : v;
    };
    return {
      ...ok,
      filters: ok.filters.map((f) =>
        byTitle(f) ? { ...f, values: [...new Set((f.values ?? []).map(idOf))] } : f,
      ),
    };
  }
  /** The accounts whose charts were looked at since the server started (`chartsById`). */
  private readonly looked = new Set<number>();
  /**
   * The charts kept by a project's title, from before task 244, by its id from now on: once in each run of the server,
   * before anything reads them, so that a rename no longer empties one nobody saved again (task 245).
   */
  chartsById(c: Caller): void {
    if (this.looked.has(c.account)) return;
    try {
      this.fin(c);
    } catch {
      return; // no money in Boni yet: looked at when there is
    }
    this.looked.add(c.account);
    for (const spec of this.store.charts(c.account)) {
      if (isOfCollection(spec) || !spec.filters?.some((f) => f.field === "related")) continue;
      try {
        const kept = this.kept(c, spec);
        if (JSON.stringify(kept.filters) !== JSON.stringify(spec.filters))
          this.store.updateChart(c.account, spec.id, { ...spec, filters: kept.filters });
      } catch (e) {
        if (!(e instanceof Invalid)) throw e; // one its catalogue no longer takes: left as it is
      }
    }
  }
  /** Each account's categories as they were when its charts and shortcuts were last seen to name them. */
  private readonly categories = new Map<number, string>();
  /**
   * The charts and shortcuts that name a category by a name it no longer has follow it (task 257): renamed, a chart
   * of it said 0 and a shortcut was refused. Looked at when a category changed, before anything reads them.
   */
  followCategories(c: Caller): void {
    const fin = this.moneyOf?.(c.account);
    const stamp = fin?.categoriesStamp?.();
    if (!fin || !stamp || this.categories.get(c.account) === stamp) return;
    this.categories.set(c.account, stamp);
    // One in the trash still has its name: what names it is not another's that was once called so.
    const held = [...fin.categories(), ...(fin.categoryKinds?.() ?? new Map()).keys()].map(fold);
    // Only a filter by group is right with the categories under a name; the rest want that very name.
    const known = (v: unknown, group = false) =>
      held.some((x) => x === fold(v) || (group && x.startsWith(`${fold(v)}/`)));
    const byGroup = (f: { op: string }) => f.op === "prefix" || f.op === "not_prefix";
    const charts = this.store.charts(c.account).filter((s) => !isOfCollection(s));
    const shortcuts = this.store.shortcuts(c.account);
    // A group is one of the categories not in the trash: with those alone in it, it may have another name (task 277).
    const live = fin.categories();
    const asGroup = (v: unknown) => {
      const name = String(v);
      return name.endsWith("/") ? name.slice(0, -1) : name;
    };
    const groups = new Set(
      charts
        .flatMap((s) => (s.filters ?? []).filter(byGroup).flatMap(categoriesIn))
        .map(asGroup)
        .filter((g) => g && !live.some((x) => inGroup(x, g))),
    );
    const moved = fin.renamedGroups?.([...groups]) ?? new Map<string, string>();
    const missing = [
      ...charts.flatMap((s) =>
        (s.filters ?? []).flatMap((f) => categoriesIn(f).filter((v) => !known(v, byGroup(f)))),
      ),
      ...shortcuts.map((s) => s.values.category).filter((v) => !known(v)),
    ].filter((v): v is string => typeof v === "string" && v !== "");
    if (!missing.length && !moved.size) return;
    const now = missing.length
      ? (fin.renamedCategories?.(missing) ?? new Map<string, string>())
      : new Map<string, string>();
    if (!now.size && !moved.size) return;
    const named = <V>(v: V, group = false) =>
      typeof v === "string" && !known(v, group) ? (now.get(v) ?? v) : v;
    /** A group by its new name, and by the one it had too while a category in the trash is still called so. */
    const grouped = (v: string | number) => {
      const to = moved.get(asGroup(v));
      return to === undefined ? [named(v, true)] : known(v, true) ? [to, v] : [to];
    };
    for (const s of charts) {
      const filters = s.filters?.map((f) => {
        if (!categoriesIn(f).length) return f;
        const values = f.values ?? [];
        return {
          ...f,
          values: byGroup(f) ? [...new Set(values.flatMap(grouped))] : values.map((v) => named(v)),
        };
      });
      if (filters && JSON.stringify(filters) !== JSON.stringify(s.filters))
        this.store.updateChart(c.account, s.id, { ...s, filters });
    }
    for (const s of shortcuts)
      if (now.has(String(s.values.category)))
        this.store.updateShortcut(c.account, s.id, {
          ...s,
          values: { ...s.values, category: named(s.values.category) },
        });
    this.publish(c.account, "charts");
    this.publish(c.account, "shortcuts");
  }
  private checked(c: Caller, spec: V1ChartSpec): V1ChartSpec {
    if (isOfCollection(spec)) {
      said(() => this.any(c).check(spec));
      return { ...spec, title: spec.title.trim() };
    }
    try {
      validate(moneyProfile, spec);
    } catch (e) {
      if (e instanceof SpecError) throw new Invalid(e.message);
      throw e;
    }
    return { ...spec, title: spec.title.trim() };
  }
  createChart(c: Caller, spec: V1ChartSpec): V1ChartSpec {
    const saved = this.store.createChart(c.account, this.kept(c, spec));
    this.publish(c.account, "charts");
    return saved;
  }
  updateChart(c: Caller, id: string, spec: V1ChartSpec): V1ChartSpec {
    const was = this.chart(c, id);
    // One whose collection or column went may still be taken off Inicio, or be called otherwise.
    const next = sameCount(was, spec) ? { ...spec, title: spec.title.trim() } : this.kept(c, spec);
    const saved = this.store.updateChart(c.account, id, next);
    if (!saved) throw new NotFound(id);
    this.publish(c.account, "charts");
    return saved;
  }
  /** Answers what `restoreChart` needs, so an app can take the deletion back (task 219). */
  deleteChart(c: Caller, id: string): DeletedChart {
    this.chart(c, id);
    const gone = this.store.deleteChart(c.account, id);
    if (!gone) throw new NotFound(id);
    this.publish(c.account, "charts");
    this.publish(c.account, "widgets");
    return gone;
  }
  restoreChart(c: Caller, gone: DeletedChart): V1ChartSpec {
    // Put back as it was, though a column it named went meanwhile: its card says so.
    if (isOfCollection(gone.chart)) this.any(c);
    // With the id of one this device does not reach, it would be answered that one.
    if (this.store.chart(c.account, gone.chart.id)) this.chart(c, gone.chart.id);
    const chart = isOfCollection(gone.chart) ? gone.chart : this.checked(c, gone.chart);
    const saved = this.store.restoreChart(c.account, { ...gone, chart });
    this.publish(c.account, "charts");
    this.publish(c.account, "widgets");
    return saved;
  }
  orderCharts(c: Caller, ids: string[]): void {
    // Those this device is not told of stay in the place they had among the others.
    const seen = new Set(this.charts(c).map((s) => s.id));
    const given = [...new Set([...ids.filter((id) => seen.has(id)), ...seen])];
    const all = this.store.charts(c.account).map((s) => (seen.has(s.id) ? given.shift() : s.id));
    this.store.orderCharts(
      c.account,
      all.filter((id) => id !== undefined),
    );
    this.publish(c.account, "charts");
  }
  /** `any`: a chart may be of any collection, whose columns the app knows; `money`: the one of the money, if there is. */
  catalog(c: Caller) {
    const own = mine(c) ? this.chartsOf?.(c.account) : null;
    return own ? { ...CATALOG, any: true, money: own.money() } : CATALOG;
  }

  // ----- widgets -----
  private knownChart(c: Caller, id: string): void {
    const [, type, view] = VIEW.exec(id) ?? [];
    if (type && view) {
      if (!this.hasView?.(c.account, type, view)) throw new Invalid("Esa vista ya no existe");
    } else if (id !== TODAY && !this.charts(c).some((s) => s.id === id))
      throw new Invalid(`No existe la gráfica ${id}`);
  }
  addWidget(c: Caller, chartId: string, size: Widget["size"]): Widget {
    this.knownChart(c, chartId);
    const w = this.store.addWidget(c.account, c.device, chartId, size);
    this.publish(c.account, "widgets");
    return w;
  }
  updateWidget(c: Caller, id: string, chartId: string, size: Widget["size"]): Widget {
    this.knownChart(c, chartId);
    const w = this.store.updateWidget(c.account, c.device, id, chartId, size);
    if (!w) throw new NotFound(id);
    this.publish(c.account, "widgets");
    return w;
  }
  deleteWidget(c: Caller, id: string): void {
    if (!this.store.deleteWidget(c.account, c.device, id)) throw new NotFound(id);
    this.publish(c.account, "widgets");
  }

  // ----- shortcuts -----
  /** A shortcut fills the form of a screen this server has: its values must be fields of that form. */
  private checkedShortcut(c: Caller, sc: Shortcut): Shortcut {
    const label = sc.label.trim();
    if (!label) throw new Invalid("El atajo necesita un nombre");
    let screen: { components: unknown[] };
    try {
      screen = this.screen(c, sc.screen);
    } catch (e) {
      if (e instanceof NotFound) throw new Invalid(`No existe la pantalla ${sc.screen}`);
      throw e;
    }
    const form = screen.components.find((x) => (x as { type: string }).type === "form");
    if (!form) throw new Invalid(`La pantalla ${sc.screen} no tiene formulario`);
    const has = new Set((form as { fields: { id: string }[] }).fields.map((f) => f.id));
    const unknown = Object.keys(sc.values)
      .filter((k) => !has.has(k))
      .sort(byCodePoint);
    if (unknown.length)
      throw new Invalid(`Campos que el formulario no tiene: ${unknown.join(", ")}`);
    if (sc.color !== null && !PALETTE.includes(sc.color))
      throw new Invalid(`Color desconocido: ${sc.color}`);
    return { ...sc, label };
  }
  createShortcut(c: Caller, sc: Shortcut): Shortcut {
    const saved = this.store.createShortcut(c.account, this.checkedShortcut(c, sc));
    this.publish(c.account, "shortcuts");
    return saved;
  }
  updateShortcut(c: Caller, id: string, sc: Shortcut): Shortcut {
    const saved = this.store.updateShortcut(c.account, id, this.checkedShortcut(c, sc));
    if (!saved) throw new NotFound(id);
    this.publish(c.account, "shortcuts");
    return saved;
  }
  deleteShortcut(c: Caller, id: string): void {
    if (!this.store.deleteShortcut(c.account, id)) throw new NotFound(id);
    this.publish(c.account, "shortcuts");
  }
  orderShortcuts(c: Caller, ids: string[]): void {
    this.store.orderShortcuts(c.account, ids);
    this.publish(c.account, "shortcuts");
  }

  // ----- actions -----
  /**
   * `req` is already checked (http.ts): action, client_id (canonical), values, created_at (ms or null). `replaces`:
   * the ones it corrects, whose device was answered with a failure and does not know whether they are here (task 346).
   */
  action(
    c: Caller,
    req: {
      action: string;
      client_id: string;
      values: Record<string, unknown>;
      created_at: string | null;
      replaces?: string[];
    },
  ): ActionResult {
    const sends = QuickForms.sends(req.action);
    if (req.action !== ACTION && !sends)
      return result("error", `Accion desconocida: ${req.action}`);
    if (sends && !mine(c)) return result("error", "Solo se puede desde un dispositivo personal");
    const prev = this.store.capture(c.account, req.client_id);
    // Refused and sent again, corrected: it is judged by what it says now (task 332).
    if (prev && REFUSED.has(prev.status)) this.store.discardCapture(c.account, req.client_id);
    // Before it is kept: stopped in between, its device sends it again, and they are out already.
    for (const id of req.replaces ?? []) if (id !== req.client_id) this.takeOut(c, id);
    if (
      !this.store.insertCapture(c.account, req.client_id, c.device, req.action, req, newId("e"))
    ) {
      if (prev?.result) return prev.result as unknown as ActionResult;
      return result("queued", QUEUED_MESSAGE);
    }
    return this.process(c, req.client_id, true);
  }

  /**
   * Undo of a capture just saved (a shortcut that saves at once, decided 2026-10-25: counted at once, Undo takes it
   * out): only the device that sent it, within `UNDO_MS`, and only a movement kept in Boni (to its trash).
   */
  undoAction(c: Caller, clientId: string): ActionResult {
    const cap = this.store.capture(c.account, clientId);
    // Never here, which is what is answered; and if it is still on its way, it does not count when it comes (D-119).
    if (!cap) this.neverComes(c, clientId);
    if (!cap || cap.device !== c.device || cap.action === NEVER) throw new NotFound(clientId);
    // Refused since, there is nothing to take out.
    if (cap.status === "refused") return this.letGo(c, clientId);
    // One still waiting to be written has no movement to take out: it is never written.
    const waits = cap.status === "queued";
    if (!waits && (cap.status !== "written" || !cap.record))
      throw new Invalid("Esta captura no se puede deshacer");
    if (this.nowMs() - cap.created > UNDO_MS) throw new Invalid("Ya no se puede deshacer");
    // Asked of one that waits too: the server may have stopped just after writing it.
    const out = cap.record ? this.outOfBoni?.(c.account, cap.record, c.device) : false;
    if (!waits && !out) throw new Invalid("Esta captura no se puede deshacer");
    return this.isUndone(c, clientId);
  }

  /** One that another corrects, out if it is here: written, waiting, or neither, as one he deleted since. */
  private takeOut(c: Caller, clientId: string): void {
    const cap = this.store.capture(c.account, clientId);
    if (!cap) {
      this.neverComes(c, clientId);
      return;
    }
    if (cap.status !== "queued" && cap.status !== "written") return;
    if (cap.record) this.outOfBoni?.(c.account, cap.record, c.device);
    this.isUndone(c, clientId);
    this.publish(c.account, "data");
  }
  /** One this server does not have, undone already: only its name is kept, for its request to be answered so. */
  private neverComes(c: Caller, clientId: string): void {
    if (this.store.insertCapture(c.account, clientId, c.device, NEVER, {}))
      this.isUndone(c, clientId);
  }
  private isUndone(c: Caller, clientId: string): ActionResult {
    const done = result("ok", "Deshecho");
    this.store.finishCapture(
      c.account,
      clientId,
      "undone",
      done as unknown as Record<string, unknown>,
      null,
      null,
    );
    return done;
  }

  private toldTo(c: Caller, cap: { device: string; updated: number }): boolean {
    return cap.device === c.device || this.nowMs() - cap.updated > ANY_DEVICE_MS;
  }
  /**
   * The captures told as kept and refused since, with why: the app had let go of its copy (task 332). A device keeps
   * them among its own refused ones, to correct them, and then takes them from here (`letGo`).
   */
  refused(c: Caller) {
    return this.store
      .refusedCaptures(c.account)
      .filter((cap) => this.toldTo(c, cap))
      .map((cap) => {
        const said = cap.result as unknown as ActionResult;
        return { request: cap.request, error: said.message, field_errors: said.field_errors };
      });
  }

  /** A refused one that a device has now: gone from here. Corrected and sent meanwhile, it is not refused: it stays. */
  letGo(c: Caller, clientId: string): ActionResult {
    const cap = this.store.capture(c.account, clientId);
    if (cap?.status === "refused" && this.toldTo(c, cap))
      this.store.discardCapture(c.account, clientId);
    return result("ok", "Deshecho");
  }

  /** A category by the name it has now, when nothing has that one any more, not even in the trash (`followCategories`). */
  private categoryNow(fin: MoneySource, name: unknown): unknown {
    if (typeof name !== "string") return name;
    const was = name.trim();
    const held = [...fin.categories(), ...(fin.categoryKinds?.() ?? new Map()).keys()].map(fold);
    if (!was || held.includes(fold(was))) return name;
    return fin.renamedCategories?.([was]).get(was) ?? name;
  }

  /** Writes the queued captures again (they could not be written when sent). Returns how many were written. */
  flushOutbox(): number {
    let written = 0;
    for (const q of this.store.queuedCaptures()) {
      const cap = this.store.capture(q.account, q.clientId);
      if (!cap) continue;
      const r = this.process({ account: q.account, device: cap.device }, q.clientId, false);
      if (r.status === "ok") written++;
    }
    return written;
  }

  private process(c: Caller, clientId: string, first: boolean): ActionResult {
    const cap = this.store.capture(c.account, clientId);
    if (cap?.status !== "queued")
      return (cap?.result as unknown as ActionResult) ?? result("error", "Captura no encontrada");
    const req = cap.request as { values: Record<string, unknown>; created_at: string | null };
    const createdMs = req.created_at ? Date.parse(req.created_at) : null;
    const created = createdMs === null ? null : toLocal(createdMs, this.tz);
    const createdAt = created
      ? {
          date: civil(created.day),
          time: `${pad(Math.floor(created.minute / 60))}:${pad(Math.floor(created.minute % 60))}`,
        }
      : null;
    // The day the user saved it, not the day the queue was written.
    const when = { createdAt, today: createdAt ? createdAt.date : this.today() };
    const read = QuickForms.sends(cap.action)
      ? this.readRecord(c, cap.action, req.values, when.today)
      : this.readExpense(c, req.values, when);
    // Sent before and told it was kept: the app has let go of its copy, so while it cannot be read (or this server does
    // not write) it goes on waiting, never dropped nor judged without its lists (task 287).
    if (!first && (!read.readable || !this.writable))
      return result("queued", QUEUED_MESSAGE, { navigate: "home" });
    if (read.wrong) return this.refuse(c, clientId, first, read.wrong);
    if (!this.writable) {
      this.store.discardCapture(c.account, clientId);
      return result("error", "Este servidor no escribe notas (BONI_WRITE)");
    }
    const { noted } = read;
    if (!noted) {
      // Nowhere in Boni to write it to: nothing kept, so the app may send it again.
      this.store.discardCapture(c.account, clientId);
      return result(
        "error",
        QuickForms.sends(cap.action)
          ? "Esta cuenta no tiene datos en Boni"
          : "Esta cuenta no tiene movimientos en Boni",
      );
    }
    const queued = result("queued", QUEUED_MESSAGE, { navigate: "home" });
    let record: string;
    try {
      record = noted.write(cap.device, cap.record ?? undefined);
    } catch (e) {
      const msg = (e instanceof Error ? e.message : String(e)).slice(0, 500);
      if (e instanceof DataError || (e instanceof StoreError && FOR_GOOD.includes(e.code)))
        return this.refuse(c, clientId, first, result("error", `No se pudo escribir: ${msg}`));
      // It could not be written now: written later by the outbox.
      this.store.finishCapture(
        c.account,
        clientId,
        "queued",
        queued as unknown as Record<string, unknown>,
        null,
        msg,
      );
      return queued;
    }
    const res = result("ok", `Guardado: ${noted.said}`, { navigate: "home" });
    this.store.finishCapture(
      c.account,
      clientId,
      "written",
      res as unknown as Record<string, unknown>,
      record,
      null,
    );
    if (noted.account !== undefined)
      this.store.setPref(c.account, cap.device, "last_account", noted.account);
    console.log(`v1: capture ${clientId} written`);
    this.publish(c.account, noted.account === undefined ? "records" : "data");
    return res;
  }

  /** One of a collection's quick form (D-177), read; what is wrong with it; or that it cannot be read now. */
  private readRecord(
    c: Caller,
    action: string,
    values: Record<string, unknown>,
    today: string,
  ): Read {
    let forms: QuickForms | null = null;
    try {
      forms = this.forms(c) ?? null;
    } catch {
      // Not now: it is not known what it has.
    }
    if (!forms) return { readable: false };
    const read = forms.read(action, values, today);
    if (!read)
      return { readable: true, wrong: result("error", "Esa colección ya no está en Boni") };
    return "errors" in read
      ? {
          readable: true,
          wrong: result("invalid", "Revisa los campos marcados", { field_errors: read.errors }),
        }
      : { readable: true, noted: read };
  }

  private readExpense(
    c: Caller,
    sent: Record<string, unknown>,
    { createdAt, today }: Pick<CaptureContext, "createdAt" | "today">,
  ): Read {
    let cats: string[] | null = null;
    let people: Map<string, string> | null = null;
    let links: (MoneyLink & { ids: Set<string> })[] | null = null;
    let asks: MoneyAsks | null = null;
    let values = sent;
    try {
      const fin = this.fin(c);
      // Renamed while it waited, on a device or here: it is the same one (task 332).
      values = { ...values, category: this.categoryNow(fin, values.category) };
      cats = fin.categories();
      asks = fin.asks?.() ?? null;
      people = new Map(
        fin.people().flatMap((p): [string, string][] => [
          [slug(p.label), p.id],
          [p.id, p.id],
        ]),
      );
      // Only those the capture fills: a list may be long, and most name none.
      links = (fin.links?.() ?? [])
        .filter((l) => l.id in sent)
        .map((l) => ({ ...l, ids: new Set(fin.linked?.(l.id).map((x) => x.id)) }));
    } catch {
      cats = people = links = asks = null;
    }
    const { draft, errors } = validateCapture(values, {
      categories: cats,
      people,
      links,
      asks,
      createdAt,
      today,
    });
    const readable = cats !== null;
    if (!draft)
      return {
        readable,
        wrong: result("invalid", "Revisa los campos marcados", { field_errors: errors }),
      };
    if (!readable) return { readable };
    return {
      readable,
      noted: {
        account: draft.account,
        said: saidMovement(draft),
        write: (device, id) => {
          const made = this.intoBoni?.(c.account, movementRecord(draft, today), device, id);
          if (!made) throw new Error("this account has no movements in Boni");
          return made;
        },
      },
    };
  }

  /**
   * Not saved, nor tried again as it is. Answering the app (`first`), it is the app's to correct and nothing is kept, so
   * the same one may be sent again. Told as kept before, it is kept with why for the app to say it (`refused`).
   */
  private refuse(c: Caller, clientId: string, first: boolean, res: ActionResult): ActionResult {
    const why = Object.entries(res.field_errors)
      .map(([k, v]) => `${k}: ${v}`)
      .join("; ");
    if (first) {
      this.store.discardCapture(c.account, clientId);
      return res;
    }
    this.store.finishCapture(
      c.account,
      clientId,
      "refused",
      res as unknown as Record<string, unknown>,
      null,
      why || res.message,
    );
    console.warn(`v1: queued capture ${clientId} was refused: ${why || res.message}`);
    this.publish(c.account, "captures");
    return res;
  }
}
