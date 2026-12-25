/**
 * A device's copy of the collections kept in its tables (docs/datos.md §11.3 to §11.5): each answer of the server goes
 * in with its number in one transaction (DT-43), what the device may no longer read leaves with it (DT-44), and what
 * was written here stays apart until the copy has it (DT-45). Pure over `Tables`: who asks, and when, is sync.ts.
 */
import type { CopyAnswer, CopyNames, CopyRow, CopyTitle } from "@boni/views";
import type { DataType, DataValue } from "../core/agent.ts";
import { type Kept, TABLES, type Tables, type Tx } from "./tables.ts";

export type Names = CopyNames<Omit<DataType, "count">>;
export type Answer = CopyAnswer<Omit<DataType, "count">>;

/** What the device has of a collection. */
export interface TypeKept {
  /** All of it: until then it is not shown at all (DT-46). */
  whole: boolean;
  /** Halfway: the last record that came. */
  after: string | null;
  records: number;
  /** Characters of its values and texts. */
  bytes: number;
}
/** `at`: when it was said (epoch ms). */
export interface Size {
  records: number;
  bytes: number;
  at: number;
}
export interface CopyState extends Kept {
  id: "state";
  /** Another one each time the copy is begun: an answer asked for another is not put in this one. */
  epoch: string;
  /** Until which change it has everything, and that change's print; null before the first answer. */
  since: number | null;
  mark: string;
  look: string;
  /** What the device may read, by collection, with the mark each had. */
  scope: Record<string, string>;
  /** Those that were deleted: what their rows are called stays, and nothing else. */
  deleted?: string[];
  types: Record<string, TypeKept>;
  /** How much each collection takes, also those not kept, as the server said it. */
  sizes: Record<string, Size>;
  /** When each collection was last opened here (epoch ms): with no room for all, the last ones stay (DT-42). */
  opened: Record<string, number>;
  /**
   * `opened` as it was when a window last took it: what is kept goes by it. Every window by the same one, or two that
   * do not fit would be brought in turns.
   */
  order: Record<string, number>;
  /** What the server said it does with what is written without network (§11.6); none, of one of before. */
  can?: string[];
  /** When the server last said that this is what it has (epoch ms). */
  at: number;
  /** Goes up with each change: what was read before it is read again. */
  rev: number;
}
interface NamesKept extends Kept {
  id: "names";
  names: Names;
}

/** A record's values; `note`: its text says something (the tree lists it). */
export interface RowKept extends Kept {
  type: string;
  values: Record<string, DataValue>;
  created: number;
  updated: number;
  version: number;
  note: boolean;
  bytes: number;
}
interface TextKept extends Kept {
  text: string;
}
export type TitleKept = Kept & CopyTitle;

/** Something written here that the server took as change `seq`, shown over the copy until the copy gets there (DT-45). */
export interface Sent extends Kept {
  seq: number;
  /** The record. */
  row: string;
  values?: Record<string, DataValue>;
  /** Its version, when the answer says it (a page's). */
  version?: number;
  updated?: number;
  text?: string;
  /** The changes of the log that are it: this device's own, for a deletion made here after (DT-48). */
  own?: number[];
  /** It went to the trash. */
  gone?: true;
  /** It was made, or came back from the trash: in which collection. */
  made?: string;
  created?: number;
}

const blank = (epoch: string): CopyState => ({
  id: "state",
  epoch,
  since: null,
  mark: "",
  look: "",
  scope: {},
  types: {},
  sizes: {},
  opened: {},
  order: {},
  at: 0,
  rev: 0,
});

/** The copy as it is, begun when there is none. */
export const begun = (tables: Tables): Promise<CopyState> =>
  tables.write(async (tx) => {
    const now = await tx.get<CopyState>("state", "state");
    if (now) return now;
    // Another account's, left by a window that closed before it was taken away: never two on one device.
    for (const t of TABLES) tx.empty(t);
    const s = blank(crypto.randomUUID());
    tx.put("state", s);
    return s;
  });

export const stateOf = (tables: Tables): Promise<CopyState | null> =>
  tables.read(["state"], async (tx) => (await tx.get<CopyState>("state", "state")) ?? null);

/** The collections the copy knows, with their names. */
export const namesOf = (tables: Tables): Promise<Names["types"]> =>
  tables.read(
    ["state"],
    async (tx) => (await tx.get<NamesKept>("state", "names"))?.names.types ?? [],
  );

/** All of it off the device: signed out, the session over, or the device no longer a personal one (DT-44). */
export const cleared = (tables: Tables): Promise<void> =>
  tables.write(async (tx) => {
    for (const t of TABLES) tx.empty(t);
  });

async function change<T>(
  tables: Tables,
  epoch: string,
  fn: (s: CopyState, tx: Tx) => Promise<T>,
): Promise<{ state: CopyState; out: T } | null> {
  return tables.write(async (tx) => {
    const s = await tx.get<CopyState>("state", "state");
    if (s?.epoch !== epoch) return null;
    const out = await fn(s, tx);
    tx.put("state", s);
    return { state: s, out };
  });
}

/** What a collection's records are called here from now on, when they leave the device but something points to them. */
type Named = (r: RowKept) => string | null;
/** As the columns the device has say it. */
const namedIn = async (tx: Tx): Promise<Named> => {
  const defs = (await tx.get<NamesKept>("state", "names"))?.names.defs ?? [];
  const field = new Map(defs.map((d) => [d.id, d.titleField]));
  return (r) => String(r.values[field.get(r.type) ?? ""] ?? "");
};

async function dropType(tx: Tx, s: CopyState, type: string, named?: Named) {
  for (const r of await tx.ofType<RowKept>("rows", type)) {
    tx.drop("rows", r.id);
    tx.drop("texts", r.id);
    const title = named?.(r);
    if (typeof title === "string") tx.put("titles", { id: r.id, type, title } as TitleKept);
  }
  if (!named) for (const t of await tx.ofType<TitleKept>("titles", type)) tx.drop("titles", t.id);
  delete s.types[type];
}

/** What was asked of the server, for its answer. */
export interface Asked {
  epoch: string;
  since: number | null;
  whole: string | null;
  /** The last record of `whole` it had. */
  after: string | null;
}

/**
 * An answer put in the copy, all of it or nothing; null when it is of a copy that is no more (cleared or begun again
 * meanwhile, or brought further by another window): it says nothing of this one.
 */
export async function keepAnswer(
  tables: Tables,
  asked: Asked,
  a: Answer,
  now: number,
): Promise<CopyState | null> {
  const got = await change(tables, asked.epoch, async (s, tx) => {
    const { whole } = asked;
    const from = (whole !== null && s.types[whole]?.after) || null;
    if (s.since !== asked.since || from !== asked.after) return false;
    let changed = !!(a.reset || a.names || whole || a.rows.length || a.gone.length);
    changed ||= Object.keys(a.titles).length > 0;
    if (a.reset) {
      for (const t of ["rows", "texts", "titles", "sent"] as const) tx.empty(t);
      s.types = {};
      s.sizes = {};
    }
    // Everything the device may have is said each time: what is not there leaves, also how its records were called. One
    // whose mark is another is brought again from the first, and what points to it goes on saying how they are called;
    // so does what points to one that was deleted, its rows in the trash: not deleted for good.
    const named = await namedIn(tx);
    const deleted = s.deleted ?? [];
    const calls = (type: string) => a.scope[type] !== undefined || !!a.deleted?.includes(type);
    for (const type of new Set([...Object.keys(s.scope), ...Object.keys(s.types), ...deleted]))
      if (a.scope[type] !== s.scope[type] || !calls(type)) {
        changed = true;
        await dropType(tx, s, type, calls(type) ? named : undefined);
      }
    s.scope = a.scope;
    s.deleted = a.deleted ?? [];
    s.can = a.can ?? [];
    s.since = a.version;
    s.mark = a.mark;
    s.look = a.look;
    if (a.names) tx.put("state", { id: "names", names: a.names } as NamesKept);

    // Its columns changed halfway: what came before is gone, and it is asked for from the first record.
    const goesOn = whole !== null && (asked.after === null || !!s.types[whole]);
    if (whole && goesOn && !a.reset && a.scope[whole]) {
      s.types[whole] ??= { whole: false, after: null, records: 0, bytes: 0 };
      if (a.size) s.sizes[whole] = { ...a.size, at: now };
    }
    const out = async (id: string) => {
      const was = await tx.get<RowKept>("rows", id);
      const t = was && s.types[was.type];
      if (t) {
        t.records--;
        t.bytes -= was.bytes;
      }
      if (was) {
        tx.drop("rows", id);
        tx.drop("texts", id);
      }
    };
    for (const id of a.gone) {
      await out(id);
      tx.drop("titles", id);
    }
    for (const [id, title] of Object.entries(a.titles)) tx.put("titles", { id, ...title });
    for (const r of a.rows) {
      const t = s.types[r.type];
      if (!t) {
        // Taken out of the device since it was asked for: only how it is called.
        if (a.scope[r.type])
          tx.put("titles", { id: r.id, type: r.type, title: named(rowKept(r)) } as TitleKept);
        continue;
      }
      await out(r.id);
      const row = rowKept(r);
      tx.put("rows", row);
      if (r.body) tx.put("texts", { id: r.id, text: r.body } as TextKept);
      tx.drop("titles", r.id);
      t.records++;
      t.bytes += row.bytes;
    }
    const t = whole && goesOn && !a.reset ? s.types[whole] : undefined;
    if (t) {
      t.after = a.next;
      t.whole = a.next === null;
    }
    // Only with nothing more to come: a record changed twice comes with its last change, which may be in a later part.
    if (whole === null && a.next === null) {
      for (const x of await tx.all<Sent>("sent"))
        if (x.seq <= a.version) {
          tx.drop("sent", x.id);
          changed = true;
        }
      s.at = now;
    }
    if (changed) s.rev++;
    return true;
  });
  return got?.out ? got.state : null;
}

const NOTE = /[^\s#]/;
function rowKept(r: CopyRow): RowKept {
  return {
    id: r.id,
    type: r.type,
    values: r.values as RowKept["values"],
    created: r.created,
    updated: r.updated,
    version: r.version,
    // The server's `hasNote`: more than an empty template.
    note: !!r.body && NOTE.test(r.body.replace(/^#+.*$/gm, "")),
    bytes: JSON.stringify(r.values).length + (r.body?.length ?? 0),
  };
}

/** A collection's size as the server says it, when it is not brought: it does not fit (DT-42). */
export const keepSize = (tables: Tables, epoch: string, type: string, size: Size) =>
  change(tables, epoch, async (s) => {
    s.sizes[type] = size;
  }).then((x) => x?.state ?? null);

/** Collections off this device, because he took them out or they do not fit: what points to them still says how they are called. */
export const leaveOut = (tables: Tables, epoch: string, types: readonly string[], now: number) =>
  change(tables, epoch, async (s, tx) => {
    const named = await namedIn(tx);
    for (const type of types) {
      const had = s.types[type];
      if (had?.whole) s.sizes[type] = { records: had.records, bytes: had.bytes, at: now };
      await dropType(tx, s, type, named);
    }
    s.rev++;
  }).then((x) => x?.state ?? null);

/** He opened a collection: with no room for all, it is among those that stay. */
export const noteOpened = (tables: Tables, type: string, now: number) =>
  tables.write(async (tx) => {
    const s = await tx.get<CopyState>("state", "state");
    if (s) tx.put("state", { ...s, opened: { ...s.opened, [type]: now } } as CopyState);
  });

/** What is kept goes by his last openings from now on. */
export const noteOrder = (tables: Tables, epoch: string) =>
  change(tables, epoch, async (s) => {
    s.order = s.opened;
  }).then((x) => x?.state ?? null);

let sentN = 0;
/** What was just written here, until the copy has it. With no copy there is nothing to show it over. */
export const keepSent = (tables: Tables, list: readonly Omit<Sent, "id">[]) =>
  tables.write(async (tx) => {
    const s = await tx.get<CopyState>("state", "state");
    if (!s || s.since === null) return;
    let kept = false;
    for (const x of list) {
      if (x.seq <= s.since) continue;
      kept = true;
      tx.put("sent", {
        ...x,
        // In the order they were written, also those of one change.
        id: `${String(x.seq).padStart(15, "0")}-${String(Date.now())}-${sentN++}`,
      } as Sent);
    }
    if (kept) tx.put("state", { ...s, rev: s.rev + 1 } as CopyState);
  });

// ------------------------------------------------------------------ reading it

export interface CopyRead {
  state: CopyState;
  names: Names;
  sent: Sent[];
}
/** What the copy is, with its names and what is still on its way to it; null with none. */
export const copyNow = (tables: Tables): Promise<CopyRead | null> =>
  tables.read(["state", "sent"], async (tx) => {
    const [state, names, sent] = await Promise.all([
      tx.get<CopyState>("state", "state"),
      tx.get<NamesKept>("state", "names"),
      tx.all<Sent>("sent"),
    ]);
    if (!state || state.since === null || !names) return null;
    return { state, names: names.names, sent: sent.sort((a, b) => (a.id < b.id ? -1 : 1)) };
  });

export const rowsKept = (tables: Tables, type: string): Promise<RowKept[]> =>
  tables.read(["rows"], (tx) => tx.ofType<RowKept>("rows", type));

/** Records by their ids: undefined for one that is not here. */
export const rowsById = (tables: Tables, ids: readonly string[]) =>
  tables.read(["rows"], (tx) => Promise.all(ids.map((id) => tx.get<RowKept>("rows", id))));
export const textsById = (tables: Tables, ids: readonly string[]) =>
  tables.read(["texts"], (tx) =>
    Promise.all(ids.map((id) => tx.get<TextKept>("texts", id).then((x) => x?.text))),
  );
export const titlesById = (tables: Tables, ids: readonly string[]) =>
  tables.read(["titles"], (tx) => Promise.all(ids.map((id) => tx.get<TitleKept>("titles", id))));
