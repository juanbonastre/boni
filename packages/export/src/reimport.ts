import { ensureSystemTypes } from "@boni/agent";
import {
  ancestors,
  branch,
  type FieldDef,
  INTEGRITY_ORDER,
  join,
  type Label,
  label,
  ownFields,
  SENSITIVITY_ORDER,
  type TypeDef,
} from "@boni/entities";
import {
  AI_LEVELS,
  type AiLevel,
  BODY,
  canLimit,
  type FileWriter,
  LEVELS,
  type Level,
  least,
  levelRank,
  type OpMeta,
  PART_LEVELS,
  type PartLevel,
  StoreError,
  seriesOf,
  type UserStore,
  type Writes,
} from "@boni/store";
import { isPageTemplate, type PageTemplate, templatePage } from "@boni/views";
import { type ExportRecord, FORMAT } from "./export.ts";
import { notDevice } from "./markdown.ts";
import { importObservations } from "./observations.ts";
import { type ZipArchive, ZipError } from "./zip.ts";

/**
 * An export back into a store (`json/` and `schema.json`; the Markdown and CSV are for people). Types that
 * are missing are created (first without relations, then the relations, as the vault import does); an
 * entity whose id is already there is left as it is and reported. A dry run (the default) only reports.
 *
 * The labels in the file are what the file says, and a file can be edited: by default each value is
 * at most `imported`, with the export as a source (what came from outside stays `external`). Only for an
 * export of one's own that never left (moving to another server) does `trustLabels` keep them as they are.
 *
 * The export is read from disk a part at a time (`openZipFile`), and each attachment goes into the store as it
 * is read, under the hash it had (task 101: files of up to 1 GB, backups past 4 GB, a container of 384 MB). The
 * attachments come back first, each on its own; then everything else in one transaction, so an import that stops
 * there (a damaged record file, a full disk) leaves the store's records as they were. An attachment that cannot
 * come back (missing from the zip, damaged) does not stop the rest: the report names it, with the records that
 * point at it. Boni's own records (pages, conversations and their turns, memories, extensions) come back too, written
 * by the code as they always are (`comesBack`, task 274). The attachments already back stay: kept by content, unseen
 * until a record names them, and taken as they are by the next try.
 */
export interface ReimportOptions {
  apply?: boolean;
  trustLabels?: boolean;
  /** Names the export in the labels' source ("export:<name>"). */
  name?: string;
  run?: string;
}

export interface ReimportReport {
  applied: boolean;
  types: { key: string; name: string; created: boolean; entities: number }[];
  created: number;
  /** Ids already in the store (left as they are). */
  existing: string[];
  /** Records that could not be written, with why. */
  failed: { id: string; error: string }[];
  /**
   * The limits of the export (what the models see, what each assistant may do) that this store does not have after the
   * import, with why; one it has more closed is not here. A dry run says only what the file itself tells.
   */
  limits: { id: string; why: string }[];
  /** The attachments: brought back (in a dry run, to bring), already here, and those that do not come back. */
  files: { added: number; present: number; missing: MissingFile[] };
  /** What Boni records by itself: each series of the export, and how many rows came. */
  series: { id: string; rows: number; state: "created" | "existing" }[];
}

/** An attachment of the export that does not come back, and the records whose values name it. */
export interface MissingFile {
  sha256: string;
  mime: string;
  error: string;
  records: string[];
}

/** Where an import reads the export from: a zip opened from disk (`openZipFile`), or its entries in memory. */
export type ExportSource = Map<string, Buffer> | ZipArchive;
type Reader = Pick<ZipArchive, "read" | "size" | "chunks">;

const readerOf = (s: ExportSource): Reader =>
  s instanceof Map
    ? {
        read: (n) => s.get(n) ?? null,
        size: (n) => s.get(n)?.length ?? null,
        *chunks(n) {
          const b = s.get(n);
          if (b) yield b;
        },
      }
    : s;

export class ExportFormatError extends Error {}

const isLabel = (l: unknown): l is Label => {
  const x = l as Label;
  return (
    !!x &&
    INTEGRITY_ORDER.includes(x.integrity) &&
    SENSITIVITY_ORDER.includes(x.sensitivity) &&
    typeof x.thirdParty === "boolean" &&
    Array.isArray(x.sources) &&
    x.sources.every((s) => typeof s?.kind === "string" && typeof s?.id === "string")
  );
};

interface Schema {
  format?: string;
  version?: number;
  types: TypeDef[];
  aiAccess?: Record<string, string>;
  /** The level of those with none of their own (D-134), and the ones that have it. */
  aiAll?: string;
  aiOwn?: Record<string, string>;
  /** The levels of a part of a type; an export from before it had them has none, whatever there was. */
  aiRules?: {
    type: string;
    filter: unknown[];
    kinds?: Record<string, string> | null;
    level: string;
  }[];
  access?: { actor: string; name: string | null; type: string; level: string }[];
  accessParts?: {
    actor: string;
    name: string | null;
    type: string;
    field: string | null;
    filter: unknown[] | null;
    /** The kind of each column of the filter when it was set. */
    kinds?: Record<string, string> | null;
    level: string;
  }[];
  zones?: Record<string, string>;
  files?: Record<string, string>;
}

/** A changed column's marks name operations of the store it comes from: here it stays changed, and no undo clears it. */
const brought = (kinds: Record<string, string> | null | undefined) =>
  kinds && Object.fromEntries(Object.entries(kinds).map(([f, k]) => [f, k.replace(/#.*/, "#0")]));

export function importExport(
  source: ExportSource,
  store: UserStore,
  o: ReimportOptions = {},
): ReimportReport {
  const zip = readerOf(source);
  const raw = zip.read("schema.json");
  if (!raw) throw new ExportFormatError("no schema.json: not a Boni export");
  const schema = JSON.parse(raw.toString("utf8")) as Schema;
  if (schema.format !== FORMAT || schema.version !== 1 || !Array.isArray(schema.types))
    throw new ExportFormatError("not a Boni export (version 1)");
  const report: ReimportReport = {
    applied: !!o.apply,
    types: [],
    created: 0,
    existing: [],
    failed: [],
    limits: [],
    files: { added: 0, present: 0, missing: [] },
    series: [],
  };
  const missing = importFiles(schema, zip, store, !!o.apply, report);
  // Before the records, so that what was chosen for the assistants finds them; each series on its own.
  importObservations(
    zip,
    store,
    {
      apply: !!o.apply,
      labelOf: (l) => (o.trustLabels ? l : join(l, label("imported", l.sensitivity, []))),
    },
    report,
  );
  if (o.apply) store.batch(() => importRecords(schema, zip, store, o, report, missing));
  else importRecords(schema, zip, store, o, report, missing);
  report.files.missing = [...missing.values()];
  return report;
}

/**
 * The attachments, by content (a `file` value is their sha256), each streamed into the store on its own and kept
 * only under the hash it had. Gives the ones that do not come back.
 */
function importFiles(
  schema: Schema,
  zip: Reader,
  store: UserStore,
  apply: boolean,
  report: ReimportReport,
): Map<string, MissingFile> {
  const missing = new Map<string, MissingFile>();
  for (const [sha, mime] of Object.entries(schema.files ?? {})) {
    const lost = (error: string) => missing.set(sha, { sha256: sha, mime, error, records: [] });
    if (!/^[0-9a-f]{64}$/.test(sha)) {
      lost("bad name");
      continue;
    }
    if (store.fileInfo(sha)) {
      report.files.present++;
      continue;
    }
    const name = `files/${sha}`;
    const size = zip.size(name);
    if (size === null) {
      lost("not in the export");
      continue;
    }
    if (!apply) {
      report.files.added++;
      continue;
    }
    let w: FileWriter | undefined;
    try {
      w = store.fileWriter(mime, size);
      for (const part of zip.chunks(name)) w.write(part);
      w.finish(sha);
      report.files.added++;
    } catch (e) {
      w?.abort();
      // This one is damaged or odd: the others still come. Anything else (a full disk) stops the import here,
      // before any record is written.
      if (!(e instanceof ZipError || e instanceof StoreError)) throw e;
      lost(e.message);
    }
  }
  return missing;
}

/** Each collection after the one it is inside: it is made with her fields. */
function mothersFirst(types: readonly TypeDef[]): TypeDef[] {
  const out: TypeDef[] = [];
  const put = (t: TypeDef, above: readonly TypeDef[]) => {
    if (out.includes(t) || above.includes(t)) return;
    const mother = types.find((x) => x.id === t.parent);
    if (mother) put(mother, [...above, t]);
    out.push(t);
  };
  for (const t of types) put(t, []);
  return out;
}

/** Boni's own types whose records an export brings back; one of an older Boni that is no more stays out, and is named. */
const OWN = new Set(["page", "conversation", "turn", "memory", "extension", "view"]);

/** Where one of Boni's own records goes: a new one, the one here that it already is, or over one Boni made by itself. */
type Place = { is: string } | { over: string } | null;

/**
 * How Boni's own records come back, once what the store already has of them is known. A template page or an extension
 * that this server made by itself, and nobody changed, takes what comes (what names the page names the one here); one
 * changed here stays, and the page that comes is another. Of a file that may have been edited (`trust` false): every
 * label inside a turn is lowered as those outside are, an extension comes off and never over one that is here, and no
 * page has the owner's word to start what writes or tells something (AU-116). A turn's question is not asked again: what
 * it waited for ran on the other server.
 */
function comesBack(
  store: UserStore,
  records: (type: string) => ExportRecord[],
  trust: boolean,
  lower: (l?: Label) => Label,
): (type: string, r: ExportRecord) => Place {
  const text = (v: unknown) => (typeof v === "string" ? v : "");
  const isObj = (v: unknown): v is Record<string, unknown> =>
    typeof v === "object" && v !== null && !Array.isArray(v);
  const here = (type: string) => (store.schema().types[type] ? store.entities(type) : []);
  /** A template page's blocks, or null when it is none; two of one template name other pages in their links. */
  const templateIn = (v: Record<string, unknown>): { name: PageTemplate; said: string } | null => {
    let spec: unknown;
    try {
      spec = JSON.parse(text(v.spec));
    } catch {
      return null; // not to be read here: it comes as it is
    }
    if (!isObj(spec) || !isPageTemplate(spec.template) || !Array.isArray(spec.blocks)) return null;
    const blocks = spec.blocks.map((b) => (isObj(b) && b.type === "link" ? { ...b, to: "" } : b));
    return { name: spec.template, said: JSON.stringify([text(v.title), { ...spec, blocks }]) };
  };
  const templates = here("page").flatMap((e) => {
    const v = { title: e.values.f_title, spec: e.values.f_spec };
    const t = templateIn(v);
    if (!t) return [];
    const made = templatePage(t.name);
    const own = templateIn({ title: made.title, spec: JSON.stringify(made.spec) })?.said;
    const asMade = own === t.said && text(e.values.f_icon) === made.icon && !e.values.f_parent;
    return [{ id: e.id, ...t, asMade }];
  });
  const places = new Map<string, NonNullable<Place>>();
  for (const r of records("page")) {
    const t = templateIn(r.values ?? {});
    const mine = t ? templates.filter((x) => x.name === t.name && x.id !== r.id) : [];
    const over = mine.find(
      (x) => x.asMade && ![...places.values()].some((p) => "over" in p && p.over === x.id),
    );
    const is = mine.find((x) => x.said === t?.said);
    if (over) places.set(r.id, { over: over.id });
    else if (is) places.set(r.id, { is: is.id });
  }
  const names = new Map([...places].map(([id, p]) => [id, "is" in p ? p.is : p.over]));
  const extensions = new Map(here("extension").map((e) => [text(e.values.f_key), e]));
  /** Changes what comes where it must, and says where it goes. */
  return (type, r) => {
    const v = r.values;
    if (type === "page") {
      const above = names.get(text(v.parent));
      if (above) v.parent = above;
      if (typeof v.spec === "string") {
        for (const [a, b] of names) v.spec = v.spec.replaceAll(`"${a}"`, () => `"${b}"`);
        if (!trust) v.spec = withoutWord(v.spec);
      }
      return places.get(r.id) ?? null;
    }
    if (type === "turn") {
      delete v.pending;
      if (v.status === "waiting") v.status = "stopped";
      const replies = repliesOf(v.replies, trust ? null : lower);
      if (replies === null) delete v.replies;
      else v.replies = replies;
    } else if (type === "extension") {
      const mine = extensions.get(text(v.key));
      const preset = (x: unknown) => Number(x) > 0;
      if (mine && preset(v.preset)) {
        // As Boni gives it on both sides: this server's version of it, which may be newer.
        const { f_manifest, f_name, f_preset } = mine.values;
        Object.assign(v, { manifest: f_manifest, name: f_name, preset: f_preset });
      }
      if (mine) return trust && preset(mine.values.f_preset) ? { over: mine.id } : { is: mine.id };
      if (!trust) v.state = "off";
    }
    return null;
  };
}

/** A page as kept, with no word of the owner's (AU-116), read by this version or not: a later one may read it. */
function withoutWord(spec: string): string {
  try {
    return JSON.stringify(
      JSON.parse(spec, (k, x) => {
        if ((k !== "onOpen" && k !== "onChange") || typeof x !== "object" || !x) return x;
        const { acts: _word, ...rest } = x;
        return rest;
      }),
    );
  } catch {
    return spec; // not JSON: no version reads anything in it
  }
}

/** A turn's replies as they are kept, each value's label lowered or given (`lower`); null when they are not replies. */
function repliesOf(kept: unknown, lower: ((l?: Label) => Label) | null): string | null {
  if (typeof kept !== "string") return null;
  try {
    const all: unknown = JSON.parse(kept, (_, x) => {
      if (!lower || typeof x !== "object" || x === null) return x;
      if (isLabel(x)) return lower(x);
      return ["v", "list", "rec"].includes(x.t) && !isLabel(x.label) ? { ...x, label: lower() } : x;
    });
    const ok =
      Array.isArray(all) &&
      all.every((r) => typeof r?.component === "string" && typeof r.data === "object" && !!r.data);
    return ok ? JSON.stringify(all) : null;
  } catch {
    return null;
  }
}

/**
 * The levels of parts of the types, before their records. One that closes always comes, beside what was chosen here. One
 * that opens part of a type more closed than it comes only over a level the import itself brought, never over a choice
 * made here (`chose`): that one is said, for he has to set it again.
 */
function importRules(
  schema: Schema,
  store: UserStore,
  chose: ReadonlySet<string>,
  /** The level for all here, before the import. */
  allHere: AiLevel,
  lacks: (id: string, why: string) => void,
): void {
  const has = store.schema();
  const key = (r: { type: string; filter: unknown; level: string }) =>
    JSON.stringify([r.type, r.filter, r.level]);
  const here = store.aiRules();
  const already = new Set(here.map(key));
  const levels = store.aiAccess();
  // The level for all here, more closed than the one it had there, is a choice of his too for those that follow it.
  const there = AI_LEVELS.find((l) => l === (schema.aiAll ?? "visible"));
  const closer = levelRank(allHere) > levelRank(there);
  const own = store.aiOwn();
  const mine = (t: string) => {
    const line = [t, ...ancestors(has, t)];
    return line.some((x) => chose.has(x)) || (closer && !line.some((x) => own[x]));
  };
  for (const r of schema.aiRules ?? []) {
    const type = has.types[r.type];
    if (!type || already.has(key(r))) continue;
    const id = `${type.key} (${r.level})`;
    const level = r.level as AiLevel;
    if (!AI_LEVELS.includes(level)) {
      lacks(id, `no level ${r.level}`);
      continue;
    }
    const opens = branch(has, r.type).filter((t) => levelRank(levels[t]) > levelRank(level));
    if (opens.some(mine)) {
      lacks(
        id,
        "it opens a part of what was already more closed here: set it again if it is wanted",
      );
      continue;
    }
    try {
      const rule = { type: r.type, filter: r.filter, kinds: brought(r.kinds), level };
      store.setAiRule(rule, "import", { unlock: true });
    } catch (e) {
      if (!(e instanceof StoreError)) throw e;
      lacks(id, e.message);
    }
  }
  // And one that was here opens a part of what the export kept closed: it stays, for he set it.
  const came = new Set((schema.aiRules ?? []).map(key));
  const was = (t: string) => {
    const level = schema.aiAccess?.[t];
    return levelRank(level === "hidden" ? "restricted" : (level as AiLevel | undefined));
  };
  for (const r of here) {
    if (came.has(key(r))) continue;
    const opens = branch(has, r.type).filter((t) => was(t) > levelRank(r.level));
    for (const t of opens)
      lacks(has.types[t]?.key ?? t, `a rule that was already here makes a part of it ${r.level}`);
  }
}

/** The types, zones, choices and records of an export (one transaction when applied). */
function importRecords(
  schema: Schema,
  zip: Reader,
  store: UserStore,
  o: ReimportOptions,
  report: ReimportReport,
  missing: Map<string, MissingFile>,
): void {
  const apply = !!o.apply;
  const meta: OpMeta = { actor: "import", run: o.run ?? `reimport-${Date.now()}` };
  const from = label("imported", "public", [{ kind: "export", id: o.name ?? "export" }]);
  const labelOf = (l: unknown, t: TypeDef): Label => {
    const base = isLabel(l) ? l : from;
    return o.trustLabels && isLabel(l) ? base : join(base, { ...from, sensitivity: t.sensitivity });
  };

  // Before what the import itself makes or sets: the owner's own choices here, for itself or for one it is inside of.
  const ownHere = store.aiOwn();
  const wasHere = store.schema();
  const chose = new Set(
    Object.keys(wasHere.types).filter((t) => [t, ...ancestors(wasHere, t)].some((x) => ownHere[x])),
  );
  const allHere = store.aiDefault();

  // Types: what is missing, first without relations (a target always exists by then).
  const have = () => store.schema().types;
  const own = schema.types.filter((t) => t.system && OWN.has(t.id));
  if (apply && own.length) ensureSystemTypes(store);
  const wanted = mothersFirst(schema.types.filter((t) => !t.system)).map((t) => {
    // Her daughters take a mother's fields from her. One whose mother does not come (deleted) keeps them as its own.
    const { parent, ...alone } = t;
    if (parent && (have()[parent] || schema.types.some((x) => x.id === parent)))
      return { ...t, fields: ownFields(t) };
    return { ...alone, fields: t.fields.map(({ from: _, ...f }) => f) };
  });
  const made = new Set<string>();
  for (const t of wanted) {
    const exists = !!have()[t.id];
    if (!exists) made.add(t.id);
    report.types.push({ key: t.key, name: t.name, created: !exists, entities: 0 });
    if (!exists && apply)
      store.applySchema(
        {
          op: "create_type",
          type: { ...t, fields: t.fields.filter((f) => f.type !== "relation") },
        },
        meta,
      );
  }
  if (apply)
    for (const t of wanted) {
      const current = have()[t.id] as TypeDef;
      for (const f of t.fields)
        if (!current.fields.some((x) => x.id === f.id))
          try {
            store.applySchema({ op: "add_field", type: t.id, field: f }, meta);
          } catch (e) {
            // A relation to a collection deleted before the export has nothing to point to: the rest still comes.
            if (!(e instanceof StoreError)) throw e;
            report.failed.push({ id: `${t.key}.${f.key}`, error: e.message });
          }
    }

  for (const t of own) report.types.push({ key: t.key, name: t.name, created: false, entities: 0 });

  const lacks = (id: string, why: string) => report.limits.push({ id, why });
  const nameOf = (type: string) => have()[type]?.key ?? type;
  if (!schema.aiRules)
    lacks("*", "this export is from before it said which parts of a collection have another level");

  // A zone comes back before anything else of it, so no model sees it even for a moment.
  if (apply)
    for (const [type, zone] of Object.entries(schema.zones ?? {}))
      if (have()[type] && (zone === "restricted" || zone === "private"))
        store.setZone(type, zone, "import");
  // The level for all, when it closes more than the one here: what is here follows it too, and nothing opens.
  if (apply && schema.aiAll !== undefined) {
    const known = AI_LEVELS.find((l) => l === schema.aiAll && l !== "private");
    if (!known) lacks("*", `no level for all ${schema.aiAll}`);
    const all = known ?? "restricted";
    if (levelRank(all) > levelRank(store.aiDefault())) store.setAiDefault(all);
    // A collection the import has just made has the one it had, also more open than the rest.
    if (known === store.aiDefault())
      for (const [type, level] of Object.entries(schema.aiOwn ?? {}))
        if (made.has(type) && have()[type] && !store.aiOwn()[type])
          if ((AI_LEVELS as readonly string[]).includes(level))
            store.setAiAccess(type, level as AiLevel, "import");
  }
  // What the models may see comes back too (never changing a choice already made here).
  if (apply)
    for (const [type, raw] of Object.entries(schema.aiAccess ?? {})) {
      const level = raw === "hidden" ? "restricted" : raw; // an export from before the four levels
      if (!have()[type]) continue;
      if (!(AI_LEVELS as readonly string[]).includes(level)) lacks(nameOf(type), `no level ${raw}`);
      else {
        // One it takes from its mother, come just before, is not its own: hers may be less closed.
        const now = store.aiAccess()[type];
        if (levelRank(now) >= levelRank(level as AiLevel)) continue;
        if (chose.has(type)) lacks(nameOf(type), `it was ${level}; here it was already ${now}`);
        else store.setAiAccess(type, level as AiLevel, "import");
      }
    }
  if (apply) importRules(schema, store, chose, allHere, lacks);
  // And what each assistant, automation and extension may do, the same way: before the records, which none of them
  // reads more open than they were.
  if (apply) {
    const chosen = new Set(store.access.grants().map((g) => `${g.type} ${g.actor}`));
    for (const { actor, name, type, level } of schema.access ?? []) {
      const series = seriesOf(type);
      const here = series === null ? have()[type] : store.observations.one(series);
      if (!here) continue;
      const id = `${nameOf(type)} ${name ?? actor}`;
      if (!canLimit(actor) || !(LEVELS as readonly string[]).includes(level)) {
        lacks(id, `no level ${level}`);
        continue;
      }
      if (chosen.has(`${type} ${actor}`)) {
        const now = store.access.grants().find((g) => g.type === type && g.actor === actor)?.level;
        if (now && now !== level && least(now, level as Level) === level)
          lacks(id, `it was ${level}; here it was already ${now}`);
        continue;
      }
      store.access.setGrant(actor, type, level as Level, "import");
      if (name) store.access.nameActor(actor, name);
    }
    // The parts only take away, so they come beside what was chosen here.
    const parts = new Map(
      store.access
        .parts()
        .map((p) => [JSON.stringify([p.type, p.actor, p.field, p.filter]), p.level]),
    );
    for (const { actor, name, type, field, filter, kinds, level } of schema.accessParts ?? []) {
      if (!have()[type]) continue;
      const id = `${nameOf(type)}.${field ?? "filter"} ${name ?? actor}`;
      if (!canLimit(actor) || !(PART_LEVELS as readonly string[]).includes(level)) {
        lacks(id, `no level ${level}`);
        continue;
      }
      const now = parts.get(JSON.stringify([type, actor, field, filter]));
      if (now) {
        if (now !== level && least(now, level as PartLevel) === level)
          lacks(id, `it was ${level}; here it was already ${now}`);
        continue;
      }
      try {
        store.access.setPart(
          field !== null
            ? { actor, type, field, level: level as PartLevel }
            : {
                actor,
                type,
                filter: filter ?? [],
                kinds: brought(kinds),
                level: level as PartLevel,
              },
          "import",
        );
        if (name) store.access.nameActor(actor, name);
      } catch (e) {
        // Its field did not come: said, and the rest still comes.
        if (!(e instanceof StoreError)) throw e;
        lacks(id, e.message);
      }
    }
  }

  // Entities: first without relations, then the relations.
  const later: { id: string; writes: Writes }[] = [];
  const linesOf = (key: string): string[] => {
    // One called as a device of Windows (`con`) has «_» before it; the exports from before that, its key alone.
    const kept = zip.read(`json/${notDevice(key)}.ndjson`) ?? zip.read(`json/${key}.ndjson`);
    return (kept?.toString("utf8") ?? "").split("\n").filter((l) => l.trim());
  };
  const recordsOf = (type: string) => {
    const t = own.find((x) => x.id === type);
    return t ? linesOf(t.key).map((l) => JSON.parse(l) as ExportRecord) : [];
  };
  /** Whether the extension here says what the one that comes says, on or off aside. */
  const here = (place: NonNullable<Place>, r: ExportRecord) =>
    "is" in place && store.get(place.is)?.entity.values.f_manifest === r.values.manifest;
  const back = comesBack(store, recordsOf, !!o.trustLabels, (l) => (l ? join(l, from) : from));
  for (const t of schema.types) {
    const ours = own.includes(t);
    const target = have()[t.id] ?? (t.system && !ours ? undefined : t);
    const entry = report.types.find((x) => x.key === t.key);
    // Boni's own records are written by its code alone (the store's rule); the log says an import asked for it.
    const by: OpMeta = ours ? { ...meta, actor: "system", by: "import" } : meta;
    for (const line of linesOf(t.key)) {
      const r = JSON.parse(line) as ExportRecord;
      if (entry) entry.entities++;
      if (!target) {
        report.failed.push({ id: r.id, error: `no type ${t.key} here` });
        continue;
      }
      if (store.get(r.id)) {
        report.existing.push(r.id);
        continue;
      }
      if (typeof r.values !== "object" || !r.values) {
        report.failed.push({ id: r.id, error: "no values" });
        continue;
      }
      const place = ours ? back(t.id, r) : null;
      const over = place && "over" in place ? store.get(place.over) : null;
      // What it already is here, or says the same as.
      const same = target.fields.every(
        (f) => (r.values[f.key] ?? "") === (over?.entity.values[f.id] ?? ""),
      );
      if (place && (!over || same)) {
        if (t.id === "extension" && !over && !here(place, r))
          report.failed.push({
            id: r.id,
            error: `the extension "${r.values.key}" here is another: it stays`,
          });
        else report.existing.push(r.id);
        continue;
      }
      const byKey = new Map<string, FieldDef>(target.fields.map((f) => [f.key, f]));
      const writes: Writes = {};
      const rel: Writes = {};
      for (const [k, v] of Object.entries(r.values ?? {})) {
        const f = byKey.get(k);
        if (!f) {
          report.failed.push({ id: r.id, error: `unknown field ${k}` });
          continue;
        }
        if (f.type === "file" && typeof v === "string") missing.get(v)?.records.push(r.id);
        (f.type === "relation" ? rel : writes)[f.id] = {
          value: v,
          label: labelOf(r.labels?.[k], target),
        };
      }
      if (r.body) writes[BODY] = { value: r.body, label: labelOf(r.labels?.$body, target) };
      try {
        // Over Boni's own, whole: what it had and this one has not goes (a preset's version, once it was changed).
        for (const f of over ? target.fields : [])
          writes[f.id] ??= { value: "", label: labelOf(undefined, target) };
        if (apply && over) store.update(over.entity.id, writes, by);
        else if (apply) store.create(target.id, writes, by, r.id);
        report.created++;
        if (Object.keys(rel).length) later.push({ id: r.id, writes: rel });
      } catch (e) {
        report.failed.push({ id: r.id, error: e instanceof Error ? e.message : String(e) });
      }
    }
  }
  if (apply)
    for (const r of later)
      try {
        // A record deleted before the export is not in it, and one moved to a collection the relation is not to is no
        // longer taken: what else its row points to comes back all the same.
        const type = store.get(r.id, { body: false })?.entity.type ?? "";
        for (const [field, w] of Object.entries(r.writes)) {
          const ids = Array.isArray(w.value) ? w.value.map(String) : [String(w.value)];
          const one = (id: string) => (Array.isArray(w.value) ? [id] : id);
          const gone = ids.filter((id) => store.misfit(type, field, one(id)) !== null);
          if (!gone.length) continue;
          w.value = Array.isArray(w.value) ? ids.filter((id) => !gone.includes(id)) : null;
          report.failed.push({ id: r.id, error: `it points to ${gone.join(", ")}, not here` });
        }
        store.update(r.id, r.writes, meta);
      } catch (e) {
        report.failed.push({ id: r.id, error: e instanceof Error ? e.message : String(e) });
      }
}
