/**
 * What the server answers, answered from this device's copy when the server does not (docs/datos.md §11.5): a
 * collection's rows, a row, a page, the tree, what points to a row, a page's numbers and tables. With the same words
 * and the same code as the server's (packages/views), so the app reads both alike. Over the copy goes what was written
 * here (DT-45); what is not on the device is said, never taken for «there is none» (DT-46).
 */
import { branch, type Entity, plainTitle, type Schema, type TypeDef } from "@boni/entities";
import {
  type BlockResult,
  blockRows,
  type ControlBlock,
  computeBlock,
  type DataBlock,
  type DayClock,
  type FilterItem,
  hasNote,
  hasRelations,
  inPageOrder,
  ownTypes,
  pageInfoOf,
  pageOfRecord,
  pointsTo,
  type RelatedShow,
  readShow,
  relatedGroups,
  sayer,
  shownRows,
  startOfText,
  tableRows,
} from "@boni/views";
import {
  type CopyRead,
  copyNow,
  type RowKept,
  rowsById,
  rowsKept,
  type Sent,
  textsById,
  titlesById,
} from "./keep.ts";
import type { Tables } from "./tables.ts";

/** Something written here that the copy does not have: `Sent`, or still waiting to be sent. */
export type Wrote = Omit<Sent, "id" | "seq">;

/** Not in this device's copy: `types`, the collections that are not, by their names. */
export class NotHere extends Error {
  readonly types: string[];
  constructor(types: string[] = []) {
    super("not-here");
    this.types = types;
  }
}

/** A record of the copy, with what was written here over it. */
type Shown = Entity & { note: boolean; bytes: number };

function over(r: Shown | undefined, w: Wrote): Shown | undefined {
  if (w.gone) return undefined;
  const base: Shown | undefined =
    r ??
    (w.made
      ? {
          id: w.row,
          type: w.made,
          values: {},
          created: w.created ?? w.updated ?? 0,
          updated: 0,
          version: 0,
          note: false,
          bytes: 0,
        }
      : undefined);
  if (!base) return undefined;
  const values = { ...base.values };
  for (const [f, v] of Object.entries(w.values ?? {}))
    if (v === null) delete values[f];
    else values[f] = v as Entity["values"][string];
  return {
    ...base,
    values,
    updated: Math.max(base.updated, w.updated ?? 0),
    ...(w.version !== undefined ? { version: w.version } : {}),
    ...(w.text !== undefined ? { note: hasNote(w.text) } : {}),
  };
}

const shownOf = (r: RowKept): Shown => ({
  id: r.id,
  type: r.type,
  values: r.values as Entity["values"],
  created: r.created,
  updated: r.updated,
  version: r.version,
  note: r.note,
  bytes: r.bytes,
});

/** The copy as it is at one moment, with what was written here over it: each collection read once. */
export class Look {
  readonly read: CopyRead;
  readonly schema: Schema;
  private readonly tables: Tables;
  private readonly wrote: readonly Wrote[];
  /** The records written here, as they are with it; undefined: gone, or of a collection that is not here. */
  private touched: Promise<Map<string, Shown | undefined>> | null = null;
  private readonly rows = new Map<string, Promise<Shown[]>>();
  private readonly byId = new Map<string, Shown>();

  constructor(tables: Tables, read: CopyRead, wrote: readonly Wrote[]) {
    this.tables = tables;
    this.read = read;
    this.wrote = [...read.sent, ...wrote];
    this.schema = { types: Object.fromEntries(read.names.defs.map((d) => [d.id, d])) };
  }

  whole(type: string): boolean {
    return this.read.state.types[type]?.whole === true;
  }
  /** Those of these collections that are not here, by their names. */
  missing(types: readonly string[]): string[] {
    return types
      .filter((t) => !this.whole(t))
      .map((t) => this.schema.types[t]?.name ?? "")
      .filter((n, i, all) => n && all.indexOf(n) === i);
  }
  /** A collection and those inside it: her table has their rows too (D-11). */
  branch(type: string): readonly string[] {
    if (!this.schema.types[type]) throw new NotHere();
    return branch(this.schema, type);
  }

  private written() {
    this.touched ??= (async () => {
      const ids = [...new Set(this.wrote.map((w) => w.row))];
      const found = await rowsById(this.tables, ids);
      const now = new Map<string, Shown | undefined>(
        ids.map((id, i) => [id, found[i] && shownOf(found[i])]),
      );
      for (const w of this.wrote) now.set(w.row, over(now.get(w.row), w));
      return now;
    })();
    return this.touched;
  }

  /** The records of one collection, without their texts; all of them, or `NotHere`. */
  own(type: string): Promise<Shown[]> {
    const def = this.schema.types[type];
    if (!def || !this.whole(type)) return Promise.reject(new NotHere(def ? [def.name] : []));
    let p = this.rows.get(type);
    if (!p) {
      p = (async () => {
        const [kept, now] = await Promise.all([rowsKept(this.tables, type), this.written()]);
        const out = kept.filter((r) => !now.has(r.id)).map(shownOf);
        for (const r of now.values()) if (r?.type === type) out.push(r);
        for (const r of out) this.byId.set(r.id, r);
        return out;
      })();
      this.rows.set(type, p);
    }
    return p;
  }
  /** Hers and those of the collections inside her. */
  async deep(type: string): Promise<Shown[]> {
    const types = this.branch(type);
    const missing = this.missing(types);
    if (missing.length) throw new NotHere(missing);
    return (await Promise.all(types.map((t) => this.own(t)))).flat();
  }
  async one(id: string): Promise<Shown | undefined> {
    const now = await this.written();
    if (now.has(id)) return now.get(id);
    const known = this.byId.get(id);
    if (known) return known;
    const [r] = await rowsById(this.tables, [id]);
    return r && shownOf(r);
  }
  /** Of when the copy's own of a record is, without what was written here over it. */
  async given(id: string): Promise<number | undefined> {
    return (await rowsById(this.tables, [id]))[0]?.updated;
  }
  async texts(ids: readonly string[]): Promise<string[]> {
    const said = new Map<string, string>();
    for (const w of this.wrote) if (w.text !== undefined) said.set(w.row, w.text);
    const kept = await textsById(this.tables, ids);
    return ids.map((id, i) => said.get(id) ?? kept[i] ?? "");
  }

  /** The values these relations point to, brought for the functions that ask for them one at a time. */
  async named(records: readonly Entity[], fields?: (def: TypeDef) => readonly string[]) {
    const ids = new Set<string>();
    const targets = new Set<string>();
    for (const r of records)
      for (const f of this.schema.types[r.type]?.fields ?? []) {
        if (f.type !== "relation") continue;
        const def = this.schema.types[r.type] as TypeDef;
        if (fields && !fields(def).includes(f.id)) continue;
        const v = r.values[f.id];
        for (const id of Array.isArray(v) ? v : typeof v === "string" ? [v] : []) ids.add(id);
        if (f.relation?.target) targets.add(f.relation.target);
      }
    const now = await this.written();
    let left = [...ids].filter((id) => !this.byId.has(id) && !now.has(id));
    // Many: their whole collections at once costs less than one by one.
    if (left.length > 200) {
      for (const t of targets)
        if (this.schema.types[t])
          await Promise.all(
            branch(this.schema, t)
              .filter((x) => this.whole(x))
              .map((x) => this.own(x)),
          );
      left = left.filter((id) => !this.byId.has(id));
    }
    for (const r of await rowsById(this.tables, left)) if (r) this.byId.set(r.id, shownOf(r));
    left = [...ids].filter((id) => !this.byId.has(id) && !now.get(id));
    const titles = new Map<string, Pick<Entity, "type" | "values"> & { deleted?: number }>();
    for (const t of await titlesById(this.tables, left)) {
      // Of a collection that was deleted: as one of another that has a title, which is all there is of it.
      const def = t && (this.schema.types[t.type] ?? Object.values(this.schema.types)[0]);
      if (t && def)
        titles.set(t.id, {
          type: def.id,
          values: { [def.titleField]: t.title },
          ...(t.trashed ? { deleted: 1 } : {}),
        });
    }
    return (id: string) => now.get(id) ?? this.byId.get(id) ?? titles.get(id) ?? null;
  }
}

/** The last look at the copy, kept while neither it nor what waits to be sent changes. */
export class Reader {
  private readonly tables: Tables;
  private readonly waiting: () => Wrote[];
  private last: { rev: number; epoch: string; waiting: string; look: Look } | null = null;

  constructor(tables: Tables, waiting: () => Wrote[]) {
    this.tables = tables;
    this.waiting = waiting;
  }
  /** `raw`: without what waits to be sent, which the app puts over a row and a page itself. */
  async look(raw = false): Promise<Look> {
    const read = await copyNow(this.tables);
    if (!read) throw new NotHere();
    if (raw) return new Look(this.tables, read, []);
    const wrote = this.waiting();
    const waiting = JSON.stringify(wrote);
    const { rev, epoch } = read.state;
    if (this.last?.rev !== rev || this.last.epoch !== epoch || this.last.waiting !== waiting)
      this.last = { rev, epoch, waiting, look: new Look(this.tables, read, wrote) };
    return this.last.look;
  }
  /** With the server there again nothing is read from here: the memory it took is given back. */
  forget() {
    this.last = null;
  }
}

// ------------------------------------------------------------------ the server's routes

const columnsOf = (rows: readonly Shown[]) =>
  Object.fromEntries(
    rows.map((r) => [
      r.id,
      { created: r.created, updated: r.updated, version: r.version, size: r.bytes },
    ]),
  );
const newest = (a: Entity, b: Entity) => b.updated - a.updated;

/** Rows as a table shows them, with the titles of what they point to. */
async function listed(l: Look, def: TypeDef, rows: readonly Shown[]) {
  const shown = shownRows(l.schema.types, def, rows, await l.named(rows));
  // Deleted for good only where all it could be is on the device: another may be of a collection that is not.
  const sure = def.fields.every(
    (f) =>
      f.type !== "relation" ||
      (!!l.schema.types[f.relation?.target ?? ""] &&
        branch(l.schema, f.relation?.target ?? "").every((t) => l.whole(t))),
  );
  const { purged, ...rest } = shown;
  if (!sure) for (const id of purged ?? []) delete rest.titles[id];
  return { ...rest, ...(sure && purged ? { purged } : {}), columns: columnsOf(rows) };
}

/** How many records it has, hers and of those inside her: nothing when it is not known of one that is not here. */
const count = async (l: Look, type: string): Promise<{ count?: number }> => {
  let n = 0;
  for (const t of branch(l.schema, type)) {
    const of = l.whole(t) ? (await l.own(t)).length : l.read.state.sizes[t]?.records;
    if (of === undefined) return {};
    n += of;
  }
  return { count: n };
};

async function types(l: Look) {
  const out = [];
  for (const t of l.read.names.types) out.push({ ...t, ...(await count(l, t.id)) });
  return { types: out, seq: l.read.state.since };
}

async function tree(l: Look) {
  const notes = new Set(l.read.names.notes);
  const collections = [];
  const shown: { id: string; type: string; title: string }[] = [];
  // In the order the server has them, which is not that of the list of collections.
  for (const def of l.read.names.defs.filter((t) => !t.system)) {
    collections.push({
      id: def.id,
      ...(def.parent ? { parent: def.parent } : {}),
      name: def.name,
      icon: def.icon ?? "",
      ...(await count(l, def.id)),
      notes: notes.has(def.id),
    });
    if (notes.has(def.id) && l.whole(def.id)) shown.push(...(await notesOf(l, def)));
  }
  return { collections, notes: shown };
}
const notesOf = async (l: Look, def: TypeDef) =>
  (await l.own(def.id))
    .filter((r) => r.note)
    .map((r) => ({ id: r.id, type: def.id, title: String(r.values[def.titleField] ?? "") }));

async function rows(l: Look, type: string) {
  const def = l.schema.types[type];
  if (!def) throw new NotHere();
  const all = [...(await l.deep(type))].sort(newest);
  return {
    ...(await listed(l, def, all)),
    total: all.length,
    next: null,
    ghosts: [],
    version: l.read.state.since,
  };
}

async function row(l: Look, id: string) {
  const r = await l.one(id);
  if (!r || r.type === "page" || !l.schema.types[r.type]) throw new NotHere();
  const [[body], given] = await Promise.all([l.texts([id]), l.given(id)]);
  return {
    row: { id, type: r.type, values: r.values, updated: r.updated, body: body ?? "" },
    given,
    columns: columnsOf([r])[id],
  };
}

async function related(l: Look, id: string, show: RelatedShow) {
  const r = await l.one(id);
  const def = r && l.schema.types[r.type];
  if (!r || !def || r.type === "page") throw new NotHere();
  const from = ownTypes(l.schema).filter(hasRelations);
  const here = new Map<string, Shown[]>();
  for (const t of from) if (l.whole(t.id)) here.set(t.id, await l.own(t.id));
  const { rows: _r, columns: _c, ...named } = await listed(l, def, [r]);
  return {
    groups: relatedGroups(l.schema, r, (t) => here.get(t) ?? [], show),
    ...named,
    missing: l.missing(
      from.filter((t) => pointsTo(l.schema, t, r.type).length > 0).map((t) => t.id),
    ),
  };
}

const page = async (l: Look, id: string) => {
  const r = await l.one(id);
  if (r?.type !== "page") throw new NotHere();
  return { page: pageOfRecord(r) };
};
const pages = async (l: Look) => ({
  pages: inPageOrder((await l.own("page")).map((r) => pageInfoOf(pageOfRecord(r)))),
});

/** What a mention names: by its whole title, the oldest first (the server's `titledRows`). */
async function titled(l: Look, title: string) {
  const want = plainTitle(title);
  const defs = Object.values(l.schema.types).filter((t) => !t.system || t.id === "page");
  const hits: Shown[] = [];
  for (const def of defs)
    if (l.whole(def.id))
      for (const r of await l.own(def.id))
        if (want && plainTitle(String(r.values[def.titleField] ?? "")) === want) hits.push(r);
  const missing = l.missing(defs.map((d) => d.id));
  if (!hits.length && missing.length) throw new NotHere(missing);
  hits.sort((a, b) => a.created - b.created);
  const first = hits.slice(0, 20);
  const says = sayer(l.schema, await l.named(first));
  const texts = await l.texts(first.map((r) => r.id));
  return {
    count: hits.length,
    // Another of that title may be in one of these: the only one here is not opened as if it were the only one.
    ...(missing.length ? { missing } : {}),
    // The copy has what each is called now, not what it was called before (task 341).
    here: true,
    rows: first.map((r, i) => {
      const def = l.schema.types[r.type] as TypeDef;
      const name = String(r.values[def.titleField] ?? "");
      const start = hits.length > 1 && r.type !== "page" ? startOfText(texts[i], name) : "";
      return {
        id: r.id,
        type: r.type,
        collection: def.name,
        ...(def.icon ? { icon: def.icon } : {}),
        title: name,
        updated: r.updated,
        ...(hits.length > 1 ? says(r.type, r.values) : {}),
        ...(start ? { start } : {}),
      };
    }),
  };
}

type Asked = { controls?: ControlBlock[]; lang?: "es" | "en" };

/** A block's records and the names of what it groups or filters by: the whole of its collection, or `NotHere`. */
async function read(l: Look, block: Pick<DataBlock, "collection">) {
  const rows = await l.deep(block.collection ?? "");
  const find = await l.named(rows);
  const titleOf = (id: string) => {
    const e = find(id);
    const def = e && l.schema.types[e.type];
    return e ? (def ? String(e.values[def.titleField] ?? "") : "") : null;
  };
  return { rows, titleOf };
}

/** A page's numbers and charts. One of a collection that is not here is not among the answers: `missing` names it. */
async function blocks(l: Look, body: Asked & { blocks: DataBlock[] }, o: DayClock) {
  const results: Record<string, BlockResult> = {};
  const missing: Record<string, string[]> = {};
  for (const b of body.blocks) {
    try {
      const { rows, titleOf } = await read(l, b);
      const out = computeBlock(b, l.schema.types, () => rows, {
        ...o,
        titleOf,
        controls: body.controls ?? [],
        ...(body.lang ? { lang: body.lang } : {}),
      });
      // The numbers are the copy's: of when the server last said it had everything.
      const computed_at = new Date(l.read.state.at).toISOString();
      results[b.id] = "data" in out ? { data: { ...out.data, computed_at } as never } : out;
    } catch (e) {
      if (!(e instanceof NotHere)) throw e;
      missing[b.id] = e.types;
    }
  }
  if (body.blocks.length && !Object.keys(results).length)
    throw new NotHere([...new Set(Object.values(missing).flat())]);
  return { results, missing };
}

async function picked(
  l: Look,
  body: Asked & { block: Record<string, unknown>; drill?: string },
  o: DayClock,
) {
  const controls = body.controls ?? [];
  const { block } = body;
  const table = block.type === "database";
  const type = String((table ? block.source : block.collection) ?? "");
  const { rows, titleOf } = await read(l, { collection: type });
  const def = l.schema.types[type] as TypeDef;
  const got = table
    ? {
        rows: tableRows(rows, def, (block.view as { filter?: FilterItem[] })?.filter, {
          ...o,
          controls,
        }),
      }
    : blockRows(block as unknown as DataBlock, l.schema.types, () => rows, {
        ...o,
        titleOf,
        drill: body.drill ?? null,
        controls,
      });
  if ("problems" in got) return { problems: got.problems };
  const all = [...(got.rows as Shown[])].sort(newest);
  return {
    type,
    ...(await listed(l, def, table ? all.slice(0, 5000) : all.slice(0, 2000))),
    total: all.length,
    ghosts: [],
    version: l.read.state.since,
  };
}

const ROWS = /^api\/data\/types\/([^/?]+)\/rows(?:\?|$)/;
const ONE = /^api\/data\/rows\/([^/?]+)$/;
const RELATED = /^api\/data\/rows\/([^/?]+)\/related(?:\?|$)/;
const PAGE = /^api\/pages\/([^/?]+)$/;

/** The day in the zone the server counts them in. */
const todayIn = (zone: string, now: number) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);

/** A request the app makes to read, answered from the copy. `NotHere` for what the copy does not have. */
export async function fromCopy(
  reader: Reader,
  method: string,
  path: string,
  body: unknown,
  now: number,
): Promise<{ body: unknown; at: number }> {
  const answer = async (raw: boolean, fn: (l: Look) => Promise<unknown>) => {
    const l = await reader.look(raw);
    return { body: await fn(l), at: l.read.state.at };
  };
  const id = (m: RegExpExecArray) => decodeURIComponent(m[1] as string);
  const clock = (l: Look): DayClock => ({
    today: todayIn(l.read.names.zone, now),
    zone: l.read.names.zone,
  });
  const at = path.indexOf("?");
  const route = `${method} ${at < 0 ? path : path.slice(0, at)}`;
  const query = new URLSearchParams(at < 0 ? "" : path.slice(at + 1));
  if (route === "GET api/data/types") return answer(false, types);
  if (route === "GET api/data/tree") {
    const type = query.get("type");
    if (type === null) return answer(false, tree);
    return answer(false, async (l) => {
      const def = l.schema.types[type];
      if (!def) throw new NotHere();
      return { notes: await notesOf(l, def) };
    });
  }
  if (route === "GET api/data/titled")
    return answer(false, (l) => titled(l, query.get("title") ?? ""));
  if (route === "GET api/pages") return answer(false, pages);
  if (route === "POST api/data/blocks")
    return answer(false, (l) => blocks(l, body as never, clock(l)));
  if (route === "POST api/data/blocks/rows")
    return answer(false, (l) => picked(l, body as never, clock(l)));
  let m = method === "GET" ? ROWS.exec(path) : null;
  if (m) return answer(false, (l) => rows(l, id(m as RegExpExecArray)));
  m = method === "GET" ? RELATED.exec(path) : null;
  if (m)
    return answer(false, (l) => related(l, id(m as RegExpExecArray), readShow(query.get("show"))));
  // Without what waits to be sent: the app puts it over them, and joins texts from what the server has.
  m = method === "GET" ? ONE.exec(path) : null;
  if (m) return answer(true, (l) => row(l, id(m as RegExpExecArray)));
  m = method === "GET" ? PAGE.exec(path) : null;
  if (m) return answer(true, (l) => page(l, id(m as RegExpExecArray)));
  throw new NotHere();
}
