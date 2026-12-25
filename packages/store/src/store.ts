import { createHmac } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join as joinPath } from "node:path";
import { constants, DatabaseSync } from "node:sqlite";
import {
  ancestors,
  applySchemaOp,
  branch,
  checkValue,
  convertValue,
  type Entity,
  type EntityId,
  type FieldDef,
  join,
  type Label,
  newId,
  plainTitle,
  raiseSensitivity,
  type Schema,
  type SchemaOp,
  searchText,
  type TypeDef,
  type TypeId,
  type Value,
  type ValueResult,
} from "@boni/entities";
import { type Access, openAccess } from "./access.ts";
import {
  type Audit,
  auditWriter,
  type By,
  byOf,
  editedDigest,
  openAudit,
  type PurgeNote,
  purgedDigest,
} from "./audit.ts";
import type { BlameVersion } from "./blame.ts";
import { type ChangesStore, changesOf } from "./changes.ts";
import { walBytes } from "./checkpoint.ts";
import { type CopyStore, copyOf } from "./copy.ts";
import { StoreError } from "./errors.ts";
import {
  FILE_PART_BYTES,
  type FileStore,
  type FilesMode,
  type FileWriter,
  filesDirOf,
  hashOnDisk,
  MAX_FILE_BYTES,
  MAX_UPLOAD_BYTES,
  openFiles,
  SHA_IN_TEXT,
  type StoredFile,
  syncDir,
  UNCITED_KEEP_MS,
} from "./files.ts";
import { type Content, type HistoryMode, type HistoryStore, openHistory } from "./history.ts";
import { type Journal, openJournal } from "./journal.ts";
import { openFile, sealedHash, sealFile } from "./keys.ts";
import { type Merger, openMerger } from "./merge.ts";
import { migrate, migrated } from "./migrations.ts";
import { type ObservationStore, openObservations } from "./observations.ts";
import { withoutChange } from "./options.ts";
import { fillKinds, type Kinds, kindsOver, markKinds } from "./parts.ts";
import { searchTerms } from "./searchText.ts";
import { openUndoBy, type UndoBy } from "./undoBy.ts";

/**
 * One user's store (docs/nucleo.md, 5): entities, their schema and links, the label of every field,
 * and an operation log with the before and after of every change, kept as facts (history.ts). Undo applies the inverse of an
 * operation as a new operation, so the history is never rewritten; a whole run (one request to the
 * agent) can be undone at once. Every method is one transaction. node:sqlite is synchronous, so the
 * calls of one process never interleave.
 */

export { StoreError };

export type Actor = "user" | "agent" | "import" | "connector" | "system";

export interface OpMeta {
  actor: Actor;
  device?: string;
  /** The agent run (or import) this change belongs to: `undoRun` undoes all of them. */
  run?: string;
  /** Who made it, for the audit (`model:planner:<provider>/<model>`, `mcp:<device>`…); by default from the actor
   * and device. Set by code, never by a model. */
  by?: By;
  /** The audit action this change was made in. */
  action?: number;
  /** Accepted by hand in the Bandeja: the owner's change, whatever the permission of who proposed it (access.ts). Set by code. */
  accepted?: true;
}

/** A value to write, with where it came from. `$body` is the entity's free text. */
export interface Write {
  value: unknown;
  label: Label;
}
export type Writes = Record<string, Write>;
export const BODY = "$body";

/**
 * How much of a collection the models may see (the owner's choice; docs/nucleo.md 7.3): `visible`; `opaque` (the
 * planner knows it, code computes with it, no model reads its values); `restricted` (closed to them as if it did
 * not exist; one conversation may open it when the owner says so); `private` (closed, and locked: only an explicit
 * unlock lowers it, so it is not undone by a slip).
 */
export type AiLevel = "visible" | "opaque" | "restricted" | "private";
export const AI_LEVELS: readonly AiLevel[] = ["visible", "opaque", "restricted", "private"];
const LEVEL_RANK: Record<AiLevel, number> = { visible: 0, opaque: 1, restricted: 2, private: 3 };
/** Whether no model may see a collection at this level. */
export const closedToAi = (level: AiLevel | undefined) =>
  level === "restricted" || level === "private";

/** A part of a collection with its own level: the rows that match `filter` (Notion's rules, every one). */
export interface AiRule {
  id: string;
  type: TypeId;
  /** DatabaseFilter[] (checked by the caller with @boni/views' `filterErrors`). */
  filter: unknown[];
  level: AiLevel;
  /** The kind each of its columns had when its filter was set (`filterReads`). */
  kinds: Kinds | null;
}
export const levelRank = (l: AiLevel | undefined) => LEVEL_RANK[l ?? "visible"];

/** The vault's zones, where a collection came from; each starts at the level of the same name. */
export type Zone = "restricted" | "private";
const ZONE_RANK: Record<Zone, number> = { restricted: 1, private: 2 };

export { FILE_PART_BYTES, type FileWriter, MAX_FILE_BYTES, MAX_UPLOAD_BYTES, type StoredFile };

/** One operation of the log, as stored (`before` / `after` / `label` parsed). */
export interface LogRow {
  seq: number;
  at: number;
  actor: string;
  device: string | null;
  run: string | null;
  kind: string;
  target: string;
  before: unknown;
  after: unknown;
  label: unknown;
  undoes: number | null;
  /** Who made it (the audit's `by`). */
  by: string;
}

/** An operation without what it changed: who, what kind, on what, when (cheap at any size of the log). */
export type RecentOp = Omit<LogRow, "before" | "after" | "label">;

/** One change of a person's by hand, as a list of them says it. */
export interface HandOp extends RecentOp {
  /** The fields it wrote, by id. */
  fields: string[];
  body: boolean;
  /** For a change of a collection (kind «schema»), which one: `create_type`, `rename_type`… */
  schema?: string;
  undone: boolean;
  /** A person's, by hand. */
  hand: boolean;
  /** The operation that changed the same record after it; null for its latest change, the one that can be undone alone. */
  next: number | null;
}

export interface StoredEntity {
  entity: Entity;
  /** By field id (and `$body`). */
  labels: Record<string, Label>;
}

/** `purge`: a record in the trash deleted for good (`purge`): what it held is gone from its earlier operations too. */
type OpKind = "schema" | "create" | "update" | "delete" | "restore" | "purge";

interface FieldState {
  values: Record<string, Value>;
  labels: Record<string, Label | null>;
  body?: string | null;
  /** The record's collection, when the operation moved it (`retype`). */
  type?: TypeId;
}

interface OpRow {
  seq: number;
  kind: OpKind;
  target: string;
  run: string | null;
  undoes: number | null;
}

/** What a schema operation keeps of before: the one that takes it back, and the values it changed (by record). */
interface SchemaBefore {
  op: SchemaOp;
  values: Record<string, Record<string, Value>>;
}

/** Whether a change only puts options after those a list has: what writing a value of a new option does. */
const addsOptions = (schema: Schema, op: SchemaOp, undoes = false): boolean => {
  if (op.op !== "set_options") return false;
  const had = schema.types[op.type]?.fields.find((f) => f.id === op.field)?.options ?? [];
  // Its Undo takes them out again.
  const [less, more] = undoes ? [op.options, had] : [had, op.options];
  return less.every((o, i) => o.id === more[i]?.id && o.name === more[i]?.name);
};
/** The options of a list that one schema has and the next does not. */
const optionsLost = (prev: Schema, next: Schema, type: string, field: string): string[] => {
  const at = (s: Schema) => s.types[type]?.fields.find((f) => f.id === field)?.options ?? [];
  const kept = new Set(at(next).map((o) => o.id));
  return at(prev).flatMap((o) => (kept.has(o.id) ? [] : o.id));
};
const holdsAny = (v: Value, options: readonly string[]) =>
  (Array.isArray(v) ? v : [v]).some((x) => typeof x === "string" && options.includes(x));
/** A list's value without those options; null when none is left. */
const without = (v: Value, options: readonly string[]): Value => {
  if (!Array.isArray(v)) return holdsAny(v, options) ? null : v;
  const left = (v as string[]).filter((x) => !options.includes(x));
  return left.length ? left : null;
};

/** The options of a list's value that are not among `ids`. */
const unknownIn = (v: Value, ids: readonly string[]): string[] =>
  [v].flat().filter((x): x is string => typeof x === "string" && !ids.includes(x));

/** Whether a schema operation is about that field (a role it plays counts; the collection's name does not). */
const touches = (op: SchemaOp, field: string): boolean =>
  op.op === "add_field"
    ? op.field.id === field
    : op.op === "set_roles"
      ? Object.values(op.roles).includes(field)
      : "field" in op && op.field === field;

/** Tables the read-only query API may read (views compile to SELECTs over them). */
/** Not `field_prov`: it is a view (DT-11), and what reads through it could be called that by a query's own `WITH`. */
const READABLE = new Set(["entities", "links", "types", "entities_fts"]);

export interface UserStore extends ChangesStore, CopyStore, Merger, UndoBy {
  /**
   * The IANA zone the account's days are in: whoever reads the store and needs «hoy» (a protection rule by date,
   * `readStore`; the export) takes it from here, so none can forget it.
   */
  readonly zone: string;
  schema(): Schema;
  applySchema(op: SchemaOp, meta: OpMeta): number;
  create(type: TypeId, writes: Writes, meta: OpMeta, id?: EntityId): StoredEntity;
  /**
   * Why `create`, or `update` of the record `id`, would refuse this value in this field; null when it takes it. Writes
   * nothing: what is asked of the owner is checked before it is asked (AU-173).
   */
  misfit(type: TypeId, field: string, value: unknown, id?: EntityId): string | null;
  update(id: EntityId, writes: Writes, meta: OpMeta, expectedVersion?: number): StoredEntity;
  remove(id: EntityId, meta: OpMeta): void;
  restore(id: EntityId, meta: OpMeta): void;
  /**
   * Records in the trash deleted for good, with no Undo (task 238, D-73): the record, its links and labels, and what
   * every earlier operation says it held; the log keeps that each operation happened, when and by whom, and its chain
   * goes on (`audit.verify`). One that is not in the trash is left alone. Gives the ids that went.
   */
  purge(ids: readonly EntityId[], meta: OpMeta): EntityId[];
  /** `body: false`: without its text, which is not read (a caller that only needs its values; task 173, A-49). */
  get(id: EntityId, opts?: { body?: boolean }): StoredEntity | null;
  /**
   * A type's entities, the oldest first and those made at one instant in the order they were written (their row's
   * order, never their id's random tail: A-48); `deep`: its whole branch's too (docs/clases.md §2.3), the type's first.
   * `body: false`: without their texts, which are not read: a caller that filters, counts or shows values reads the
   * values alone (task 173, A-49: a collection of mails read with their texts held the owner's server seconds).
   */
  list(
    type: TypeId,
    opts?: { includeDeleted?: boolean; deep?: boolean; body?: boolean },
  ): StoredEntity[];
  /** A type's entities (not in the trash) without their labels, in one query: for a view's rows. `body` as `list`. */
  entities(type: TypeId, opts?: { deep?: boolean; body?: boolean }): Entity[];
  /**
   * Moves a record to another collection keeping its id and its history (docs/clases.md §2.5): the values of the
   * fields both share (the same id) stay; the others leave the record, kept in the operation's log (undo puts them
   * back).
   */
  /** With `writes`, values given in the same operation (checked against the new collection). */
  retype(id: EntityId, type: TypeId, meta: OpMeta, writes?: Writes): StoredEntity;
  /**
   * What `fn` reads is the store as it is at one moment, whatever another connection writes meanwhile: for a thread
   * that reads a collection, its labels and its schema one after another (DT-36). It writes nothing.
   */
  still<T>(fn: () => T): T;
  /**
   * Many changes as one transaction: other connections see all of them or none, and an error takes all of them back
   * (a reshape of the whole tree, `apps/server/src/reshape.ts`).
   */
  batch<T>(fn: () => T): T;
  /** The last operation on an entity (its number and the device that made it), or null. */
  lastChange(id: EntityId): { seq: number; device: string | null } | null;
  /** How many entities a type has (not in the trash), without reading them. */
  count(type: TypeId): number;
  /**
   * How many entities a type has (not in the trash) and when the last one changed or went, without reading them: a
   * fingerprint that changes when one is added, changed, removed or brought back.
   */
  stamp(type: TypeId): { count: number; updated: number };
  /** The entities (not in the trash) whose `field` holds exactly `value` (a text), by one query, in `list`'s order. */
  findByValue(field: string, value: string): { id: EntityId; type: TypeId }[];
  /**
   * The entities (not in the trash) whose title is `title`, case and outer spaces aside, the oldest first: found by
   * the search index's titles, never by reading every record (a mention `[[Título]]`, task 110).
   */
  findByTitle(title: string): { id: EntityId; type: TypeId; title: string }[];
  linksTo(id: EntityId): { src: EntityId; field: string; type: TypeId }[];
  /**
   * The entities (not in the trash) with every word of `text` as the start of a word of theirs, accents and case
   * aside: those with them all in the title first (task 169: a title with the words in its middle came after notes
   * that only mentioned them), then those with them in the text; `in: "title"`, the first alone.
   */
  search(
    text: string,
    opts?: { type?: TypeId; types?: readonly TypeId[]; limit?: number; in?: "title" },
  ): EntityId[];
  /** The last operation's number: the version devices sync from. */
  version(): number;
  changesSince(version: number): {
    version: number;
    entities: StoredEntity[];
    schemaChanged: boolean;
  };
  /**
   * The collections whose records changed after `version`, each with its last such operation: made, changed, deleted,
   * restored, or moved in or out. Only the operations since are read, never a record (A-15).
   */
  touchedSince(version: number): Record<TypeId, number>;
  undo(seq: number, meta: OpMeta): number;
  /** Whether a later change of the same record is still in effect, by the rule `undo` refuses with (a redo counts). */
  changedSince(seq: number): boolean;
  undoRun(run: string | readonly string[], meta: OpMeta): number[];
  /** Whether `undoRun` has something left to undo: a change of the run (its schema's too) not undone since. */
  runUndoable(run: string | readonly string[]): boolean;
  /** What a run changed, oldest first (schema changes left out), and whether each was undone since (the Registro). */
  runOps(
    run: string,
  ): { kind: Exclude<OpKind, "schema" | "purge">; target: EntityId; undone: boolean }[];
  /** The runs with an operation somebody undid, once or more (`runOps` says which are undone now). */
  runsTouched(): string[];
  /** Every version of an entity's text with who wrote it, oldest first (for `blame`). */
  bodyVersions(id: EntityId): BlameVersion[];
  /** A SELECT over the readable tables only (an authorizer refuses anything else). */
  readQuery(sql: string, params?: (string | number | null)[]): Record<string, unknown>[];
  /** The operation log, oldest first; never the agent's journal. With `target`, `run` or `action`, only that entity's,
   * run's or action's operations (by their indexes). Without one it is the whole log with every before and after:
   * read it with `logPage` or `recentOps` instead, never whole (a big store's log is more than the server's memory). */
  log(q?: { target?: string; run?: string; action?: number }): LogRow[];
  /**
   * What a person's hand (actor «user», no run) did after `from` and up to `to` (instants) to the rows a run wrote,
   * oldest first, in one query by the indexes of the run and of each row: what changed them in a few days without
   * reading the rest of their history, nor another run's (AU-207: a run that saved thousands of rows, a row an
   * automation changes every hour for a year).
   */
  handOpsOnRun(run: string, from: number, to: number): LogRow[];
  /**
   * What persons changed by hand (no run, no import), newest first, before operation `before` and, with `type`, of
   * that collection: their records (which fields, whether the text), their collections (kind «schema») and their pages,
   * which code writes for a device. Whether each was undone, and what changed the same thing after it. «Auditoría»
   * shows them (task 222).
   */
  handOps(q: {
    before?: number;
    type?: TypeId;
    /** Who (`by` whole, or how it starts), and only what one run wrote. */
    by?: string;
    byPrefix?: string;
    run?: string;
    /**
     * Of these collections, also what no person did and no action tells of (an import, an automation's run, whose
     * `by` is `automation:<id>`; `hand` false).
     */
    records?: readonly TypeId[];
    limit: number;
  }): HandOp[];
  /** The types of these rows, trashed too, in one query by the entities' key (a run's rows, AU-207). */
  typesOf(ids: readonly string[]): Map<EntityId, TypeId>;
  /** The operations after `afterSeq`, oldest first, at most `limit`: the whole log a page at a time (an export). */
  logPage(afterSeq: number, limit: number): LogRow[];
  /**
   * The latest operations, newest first, without what each changed (what changed lately, at any size); with `after`,
   * those that came after that one, oldest first: the changes since N, a part at a time (DT-18).
   */
  recentOps(limit: number, after?: number): RecentOp[];
  /**
   * What the models may see of each type: `visible` (the default), `opaque` (the planner knows the type and
   * code works with its values, but no model reads them) or `hidden` (as if it did not exist). The owner sets it
   * (a personal device, `setAiAccess`); no tool of the agent can.
   */
  aiAccess(): Record<TypeId, AiLevel>;
  /**
   * What `aiAccess` and no rule of a part of a collection may open: the levels of the assistant this store is for
   * (`access.as`, DT-22). Nothing in the owner's own store.
   */
  aiFloor(): Record<TypeId, AiLevel>;
  /** Who reaches what: the actors and their permissions (access.ts, DT-19 to DT-22). */
  readonly access: Access;
  /** What Boni records by itself, in series (observations.ts, docs/datos.md §4.6). */
  readonly observations: ObservationStore;
  /**
   * When the owner last closed something of each type to the models: its level, its mother's, or a rule on either
   * (epoch ms). Only the types with something closed now: what was read before that instant was read open.
   */
  aiClosedAt(): Map<TypeId, number>;
  /** Lowering a `private` type needs `unlock` (StoreError "locked" otherwise). */
  setAiAccess(type: TypeId, level: AiLevel, by: string, opts?: { unlock?: boolean }): void;
  /** The rules that give a part of a collection its own level, oldest first. */
  aiRules(): AiRule[];
  /**
   * Adds (no `id`) or changes a rule. Needs `unlock` when it would lower something private: a private rule made
   * less closed, or a rule that opens part of a private collection.
   */
  setAiRule(
    /** `kinds`: of one brought from another collection as it was set; else, those of now, or its own while its filter stays. */
    rule: Omit<AiRule, "id" | "kinds"> & { id?: string; kinds?: Kinds | null },
    by: string,
    opts?: { unlock?: boolean },
  ): string;
  /** Removes a rule; a private one only with `unlock`. */
  removeAiRule(id: string, by: string, opts?: { unlock?: boolean }): void;
  /** The types that came from a vault zone. */
  zones(): Record<TypeId, Zone>;
  /** Marks a type as from a zone (only the import the owner runs) and raises its level to the zone's, never lowers it. */
  setZone(type: TypeId, zone: Zone, by: string): void;
  /** Keeps an attachment (by content: the same bytes are kept once) and gives its sha256. */
  putFile(data: Uint8Array, mime: string): string;
  getFile(sha256: string): StoredFile | null;
  /** An attachment's type and size without its bytes (the export lists them before reading each one). */
  fileInfo(sha256: string): { mime: string; size: number } | null;
  /** Keeps a file as it arrives, a part at a time, up to `max` bytes (A-24). */
  fileWriter(mime: string, max?: number): FileWriter;
  /** A file's bytes a part at a time (one part in memory at once), whole or in parts; nothing when absent. */
  fileChunks(sha256: string): Generator<Uint8Array>;
  /**
   * A setting or working state of the user's extensions (docs/extensiones.md 4), outside the operation log
   * and out of readQuery's reach; null when absent. Writing null removes it. Secrets go in sealed by the
   * caller with the user's data key.
   */
  setting(key: string): string | null;
  setSetting(key: string, value: string | null): void;
  /**
   * An encrypted copy of the whole store, coherent while it is in use. Its files on disk are sealed into `filesTo`,
   * only those it lacks (DT-04), and the copy's list of them goes beside it (`<path>.files`, for `pruneBackupFiles`).
   * The plain copy it is made from is beside the store, never in the copies' folder, which leaves the machine.
   */
  backupTo(path: string, key: Buffer, filesTo?: string): BackupFiles;
  /**
   * A plain copy at `path` (never over a file), as the store is now, without stopping its writers (a dry run); its
   * files on disk are linked into the copy's own folder (`filesDirOf(path)`).
   */
  copyTo(path: string): void;
  /** Its files: where they are kept, the move of §6.1 and the sweep (files.ts). */
  files: FileStore;
  /** Its history: the facts what happened is kept as, and the move to them of §6.2 (history.ts). */
  history: HistoryStore;
  /** The agent's runs, proposals and confirmations, in this same database. */
  journal: Journal;
  /** Who did and saw what (audit.ts): never readable by `readQuery` nor by any tool of a model. */
  audit: Audit;
  /**
   * Runs `fn` when the store closes, before its database does: whatever watches the store on a timer (the calendar's
   * poll) stops there, so no timer finds the store closed (task 123). Returns a function that takes `fn` back. On a
   * store already closed nothing is kept: there is no close left for `fn` to run at.
   */
  onClose(fn: () => void): () => void;
  /**
   * Runs every `onClose` callback, then closes the database. A callback that throws stops neither the others nor the
   * close: its error is thrown once the database is closed (several: an AggregateError). Closing twice throws.
   */
  close(): void;
}

/** An operation's row without what it changed. */
const opHead = (r: Record<string, unknown>): RecentOp => ({
  seq: Number(r.seq),
  at: Number(r.at),
  actor: r.actor as string,
  device: (r.device as string | null) ?? null,
  run: (r.run as string | null) ?? null,
  kind: r.kind as string,
  target: r.target as string,
  undoes: r.undoes === null ? null : Number(r.undoes),
  by: (r.by as string | null) ?? byOf(r.actor as string, r.device as string | null),
});
/** An operation's row with what it changed (keys in the order an export has always written them). */
const logRow = ({ row, content }: { row: Record<string, unknown>; content: Content }): LogRow => {
  const { undoes, by, ...head } = opHead(row);
  return { ...head, ...content, undoes, by };
};

export interface StoreOptions {
  now?: () => number;
  /** The IANA zone the account's days are in (`UserStore.zone`); the server gives its own (BONI_TZ). */
  zone?: string;
  /**
   * `false`: SQLite's automatic checkpoint is off, for a server that checkpoints from a thread of its own
   * (checkpoint.ts; task 43): with it on, the commit that crosses a thousand pages pays the checkpoint.
   */
  autoCheckpoint?: boolean;
  /** Told of a commit that took more than `slowCommitMs` (250 by default), with the WAL's size then. */
  onSlowCommit?: (ms: number, walBytes: number) => void;
  slowCommitMs?: number;
  /** Where its files go (`disk` by default; `db` takes them back into SQLite: docs/datos.md §6.1, DT-05). */
  files?: FilesMode;
  /** How its history is kept (`facts` by default; `ops`, the way back of docs/datos.md §6.2, DT-13). */
  history?: HistoryMode;
  /** Its files' folder; `filesDirOf(path)` by default, a temporary one for a store in memory. */
  filesDir?: string;
  /**
   * The most SQLite's page cache may take for this store, in bytes (DT-07: a fifth of the memory the server sees): it
   * takes the database's size up to it, never less than SQLite's own 2 MB. SQLite's own without it.
   */
  cacheBytes?: number;
  /**
   * A connection that can only read, for a thread that reads for long beside the one that writes (DT-36): SQLite
   * itself refuses any write of it. The database has to be there and not older than this code (nothing is migrated),
   * and `audit.storage()` gives the kept sums as the last catching up left them.
   */
  readOnly?: boolean;
}

/** The page cache in KiB: the database's size, up to `cap` bytes, at least SQLite's own 2 MB (DT-07). */
export function cacheKiB(db: DatabaseSync, cap: number): number {
  const pages = Number(
    (db.prepare("PRAGMA page_count").get() as { page_count: number }).page_count,
  );
  const size = Number((db.prepare("PRAGMA page_size").get() as { page_size: number }).page_size);
  return Math.max(2000, Math.floor(Math.min(pages * size, cap) / 1024));
}

/** The id of the field a change of columns is about: `add_field` brings it whole. */
const fieldIdOf = (f: string | FieldDef): string => (typeof f === "string" ? f : f.id);

/** What `backupTo` did with the store's files. */
export interface BackupFiles {
  /** Files the copy names whose bytes are on disk. */
  files: number;
  /** Of them, sealed now (the rest were there from an earlier copy). */
  added: number;
  /** Named by the copy but gone from disk, or no longer the bytes their hash says. */
  missing: number;
}

export function openUserStore(path: string, opts: StoreOptions = {}): UserStore {
  const now = opts.now ?? Date.now;
  const readOnly = opts.readOnly === true;
  const db = new DatabaseSync(path, { readOnly });
  /** What runs when the store closes, before its database does (`onClose`). */
  const closers = new Set<() => void>();
  let closing = false;
  // Another process (the import, a command) may be writing: wait for it instead of failing at once.
  // WAL with synchronous NORMAL: never corrupt, and a commit does not wait for the disk (on the NAS's
  // encrypted volume FULL made the vault import take most of an hour); a power cut can lose the last
  // commits: on the server, those of the seconds since checkpoint.ts last synced the WAL.
  db.exec(
    readOnly
      ? "PRAGMA busy_timeout = 15000"
      : "PRAGMA busy_timeout = 15000; PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON;",
  );
  if (opts.autoCheckpoint === false) db.exec("PRAGMA wal_autocheckpoint = 0");
  if (opts.cacheBytes && opts.cacheBytes > 0)
    db.exec(`PRAGMA cache_size = -${cacheKiB(db, opts.cacheBytes)}`);
  const slowCommit = opts.onSlowCommit;
  const slowCommitMs = opts.slowCommitMs ?? 250;
  db.enableDefensive(true);
  if (!readOnly) migrate(db);
  else if (!migrated(db)) {
    db.close();
    throw new Error("a store of an earlier version cannot be opened only to read");
  }
  const audited = auditWriter(db);

  let schema: Schema = loadSchema();
  if (!readOnly) fillKinds(db, schema);
  // Another connection to this file (the vault import, `cli.ts mirror`, a second server process) may have
  // changed the schema: SQLite's data_version moves when someone else commits, and then it is read again.
  const versionQuery = db.prepare("PRAGMA data_version");
  const dataVersion = () => Number((versionQuery.get() as { data_version: number }).data_version);
  const files = openFiles(db, path === ":memory:" ? null : (opts.filesDir ?? filesDirOf(path)), {
    now,
    mode: opts.files,
    readOnly,
  });
  let seen = dataVersion();
  function fresh(): Schema {
    const v = dataVersion();
    if (v !== seen) {
      seen = v;
      schema = loadSchema();
    }
    return schema;
  }

  function loadSchema(): Schema {
    const rows = db.prepare("SELECT def FROM types").all() as { def: string }[];
    const types: Record<TypeId, TypeDef> = {};
    for (const r of rows) {
      const def = JSON.parse(r.def) as TypeDef;
      types[def.id] = def;
    }
    return { types };
  }

  // How deep in `batch` we are: inside one, every method's transaction is part of it (all or nothing).
  let depth = 0;
  /** What a server from before the facts wrote meanwhile (history.ts): it makes none, so it is converted first. */
  let catchUp = () => {};
  function tx<T>(fn: () => T): T {
    if (depth > 0) return fn();
    db.exec("BEGIN IMMEDIATE");
    depth++;
    fresh(); // with the write lock held: nobody else can change it now
    try {
      catchUp(); // looked at in every one: a read may already have taken note that another connection wrote
      const out = fn();
      const t0 = slowCommit ? performance.now() : 0;
      db.exec("COMMIT");
      if (slowCommit) {
        const ms = performance.now() - t0;
        if (ms > slowCommitMs) slowCommit(Math.round(ms), walBytes(path));
      }
      return out;
    } catch (e) {
      if (db.isTransaction) db.exec("ROLLBACK"); // on a full disk SQLite has already gone back by itself
      schema = loadSchema(); // a failed schema change must not linger in memory
      access.forget();
      throw e;
    } finally {
      depth--;
    }
  }

  const history = openHistory(db, { now, tx, mode: opts.history, readOnly });
  catchUp = history.catchUp;
  const observations = openObservations(db, { now, tx, files });
  const access = openAccess(db, {
    now,
    tx,
    schema: fresh,
    readOnly,
    store: () => store,
    observations,
  });

  /** `left`: for a collection's change, the values it left in its records (`before` says those they had). */
  function logOp(
    kind: OpKind,
    target: string,
    meta: OpMeta,
    before: unknown,
    after: unknown,
    l: Label | null,
    undoes?: number,
    left?: Record<string, Record<string, Value>>,
  ): number {
    // A record's values are its facts; a collection's own changes, few and small, stay whole here (DT-08).
    const here = kind === "schema" || kind === "purge" || history.keepsOps();
    access.cite(meta);
    const r = db
      .prepare(
        "INSERT INTO ops (at, actor, device, run, by, action, kind, target, before, after, label, undoes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      )
      .run(
        now(),
        meta.actor,
        meta.device ?? null,
        meta.run ?? null,
        meta.by ?? byOf(meta.actor, meta.device),
        meta.action ?? null,
        kind,
        target,
        !here || before === null ? null : JSON.stringify(before),
        !here || after === null ? null : JSON.stringify(after),
        here && l ? JSON.stringify(l) : null,
        undoes ?? null,
      );
    const seq = Number(r.lastInsertRowid);
    audited.op(seq, kind, target, meta.by ?? byOf(meta.actor, meta.device));
    history.write(seq, before, after, l, left);
    return seq;
  }

  // ------------------------------------------------------------ reading

  interface EntityRow {
    id: string;
    type: string;
    vals: string;
    body: string | null;
    created: number;
    updated: number;
    version: number;
    deleted: number | null;
  }
  const toEntity = (row: EntityRow): Entity => ({
    id: row.id,
    type: row.type,
    values: JSON.parse(row.vals) as Record<string, Value>,
    created: row.created,
    updated: row.updated,
    version: row.version,
    ...(row.body !== null ? { body: row.body } : {}),
    ...(row.deleted !== null ? { deleted: row.deleted } : {}),
  });

  /**
   * What a record's row is read as: every column, or every one but its text (the row's last column, so nothing before
   * it walks the text's pages: A-49).
   */
  const columns = (body: boolean) =>
    body ? "*" : "id, type, created, updated, version, deleted, vals, NULL AS body";

  /**
   * A whole type in two queries (its entities, then their labels by their ids), not one per entity; in its index's
   * order (`entities_type` holds the trash mark and the creation instant, and the rowid after them), never sorted with
   * its values.
   */
  function readType(type: TypeId, includeDeleted: boolean, body = true): StoredEntity[] {
    const alive = includeDeleted ? "" : " AND deleted IS NULL";
    const rows = db
      .prepare(
        `SELECT ${columns(body)} FROM entities WHERE type = ?${alive} ORDER BY created, rowid`,
      )
      .all(type) as unknown as EntityRow[];
    const labels = new Map<string, Record<string, Label>>();
    // Most labels of a type are the same text (one import, one source): each is parsed once (shared, and
    // labels are never changed in place).
    const parsed = new Map<string, Label>();
    // By the ids just read, never by joining the records again: a second pass over them read each row's page once more
    // (A-49).
    for (const p of db
      .prepare(
        "SELECT entity, field, label FROM field_prov WHERE entity IN (SELECT value FROM json_each(?))",
      )
      .all(JSON.stringify(rows.map((r) => r.id))) as {
      entity: string;
      field: string;
      label: string;
    }[]) {
      let m = labels.get(p.entity);
      if (!m) {
        m = {};
        labels.set(p.entity, m);
      }
      let l = parsed.get(p.label);
      if (!l) {
        l = JSON.parse(p.label) as Label;
        parsed.set(p.label, l);
      }
      m[p.field] = l;
    }
    return rows.map((r) => ({ entity: toEntity(r), labels: labels.get(r.id) ?? {} }));
  }

  function readEntity(id: EntityId, body = true): StoredEntity | null {
    const row = db.prepare(`SELECT ${columns(body)} FROM entities WHERE id = ?`).get(id) as
      | EntityRow
      | undefined;
    if (!row) return null;
    const entity: Entity = {
      id: row.id,
      type: row.type,
      values: JSON.parse(row.vals) as Record<string, Value>,
      created: row.created,
      updated: row.updated,
      version: row.version,
      ...(row.body !== null ? { body: row.body } : {}),
      ...(row.deleted !== null ? { deleted: row.deleted } : {}),
    };
    const labels: Record<string, Label> = {};
    for (const p of db.prepare("SELECT field, label FROM field_prov WHERE entity = ?").all(id) as {
      field: string;
      label: string;
    }[])
      labels[p.field] = JSON.parse(p.label) as Label;
    return { entity, labels };
  }

  function typeOf(id: TypeId): TypeDef {
    const def = schema.types[id];
    if (!def) throw new StoreError("not-found", `unknown type "${id}"`);
    return def;
  }

  // ------------------------------------------------------------ writing

  /** The label as stored: at least as sensitive as its field and type say, third party if the type is. */
  function storedLabel(def: TypeDef, field: FieldDef | null, l: Label): Label {
    let out = raiseSensitivity(l, def.sensitivity);
    if (field?.sensitivity) out = raiseSensitivity(out, field.sensitivity);
    if (def.thirdParty && !out.thirdParty) out = { ...out, thirdParty: true };
    return out;
  }

  /** `raw` as `field` keeps it, or why it does not: its type, and for a relation, records that are there. */
  function fitting(field: FieldDef, raw: unknown, old: Value | undefined): ValueResult {
    const checked = checkValue(field, raw);
    if (!checked.ok || field.type !== "relation" || checked.value === null) return checked;
    const ids = Array.isArray(checked.value) ? checked.value : [checked.value as string];
    // A relation to a mother takes any record of her branch, as a reference to a class takes its subclasses.
    const kinds = branch(schema, field.relation?.target ?? "");
    const before = Array.isArray(old) ? old : [old];
    for (const target of ids) {
      if (before.includes(target)) continue;
      const t = readEntity(target, false);
      if (!t || t.entity.deleted !== undefined || !kinds.includes(t.entity.type))
        return { ok: false, error: `no ${field.relation?.target} "${target}"` };
    }
    return checked;
  }

  /**
   * Checks `writes` against the type and returns what they change, or throws without writing. `had`: the record's
   * values as they are: a record its relation names already may be in the trash or gone for good (task 244).
   */
  function prepare(
    def: TypeDef,
    writes: Writes,
    meta: OpMeta,
    had: Readonly<Record<string, Value>> = {},
  ) {
    if (def.system && meta.actor !== "system")
      throw new StoreError("invalid", `"${def.id}" is one of Boni's own types`);
    if (def.archived) throw new StoreError("invalid", `"${def.id}" is archived`);
    const values: Record<string, Value> = {};
    const labels: Record<string, Label> = {};
    let body: string | null | undefined;
    for (const [fid, w] of Object.entries(writes)) {
      if (fid === BODY) {
        if (w.value !== null && typeof w.value !== "string")
          throw new StoreError("invalid", "the body is text");
        body = (w.value as string | null) ?? null;
        labels[BODY] = storedLabel(def, null, w.label);
        continue;
      }
      const field = def.fields.find((f) => f.id === fid);
      if (!field || field.archived)
        throw new StoreError("invalid", `no field "${fid}" in "${def.id}"`);
      const checked = fitting(field, w.value, had[fid]);
      if (!checked.ok) throw new StoreError("invalid", `${field.key}: ${checked.error}`);
      values[fid] = checked.value;
      labels[fid] = storedLabel(def, field, w.label);
    }
    return { values, labels, body };
  }

  function writeRow(raw: Entity): void {
    // `null` and a missing key mean the same ("not set"): only set values are stored.
    const e: Entity = {
      ...raw,
      values: Object.fromEntries(Object.entries(raw.values).filter(([, v]) => v !== null)),
    };
    db.prepare(
      `INSERT INTO entities (id, type, vals, body, created, updated, version, deleted) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET type = excluded.type, vals = excluded.vals, body = excluded.body, updated = excluded.updated,
       version = excluded.version, deleted = excluded.deleted`,
    ).run(
      e.id,
      e.type,
      JSON.stringify(e.values),
      e.body ?? null,
      e.created,
      e.updated,
      e.version,
      e.deleted ?? null,
    );
    const def = schema.types[e.type];
    // Links of relation fields, kept in step with the values.
    db.prepare("DELETE FROM links WHERE src = ?").run(e.id);
    for (const f of def?.fields ?? []) {
      if (f.type !== "relation") continue;
      const v = e.values[f.id];
      const ids = v === null || v === undefined ? [] : Array.isArray(v) ? v : [v as string];
      const insert = db.prepare("INSERT INTO links (src, field, dst, pos) VALUES (?, ?, ?, ?)");
      for (const [pos, dst] of ids.entries()) insert.run(e.id, f.id, dst, pos);
    }
    // The search index: title and what it says (`searchText`), nothing of deleted entities. A record's entry is found by its rowid
    // (`fts_rows`, migration 31): FTS5 does not key `entity`, so finding it by that column read the whole index and a
    // write cost more the more records the store had (task 137). The entry keeps its rowid when it is rewritten.
    const at = db.prepare("SELECT rid FROM fts_rows WHERE entity = ?").get(e.id) as
      | { rid: number }
      | undefined;
    if (at) db.prepare("DELETE FROM entities_fts WHERE rowid = ?").run(at.rid);
    if (e.deleted === undefined && def) {
      const title = e.values[def.titleField];
      const put = db
        .prepare("INSERT INTO entities_fts (rowid, entity, title, text) VALUES (?, ?, ?, ?)")
        .run(
          at?.rid ?? null,
          e.id,
          typeof title === "string" ? title : "",
          searchText(def, e.values, e.body),
        );
      if (!at)
        db.prepare("INSERT INTO fts_rows (entity, rid) VALUES (?, ?)").run(
          e.id,
          put.lastInsertRowid,
        );
    } else if (at) db.prepare("DELETE FROM fts_rows WHERE entity = ?").run(e.id);
  }

  function writeLabels(id: EntityId, labels: Record<string, Label | null>, seq: number): void {
    for (const [field, l] of Object.entries(labels)) history.label(id, field, l, seq);
  }

  const labelOf = (labels: Record<string, Label>): Label | null => {
    const ls = Object.values(labels);
    return ls.length ? join(ls[0] as Label, ...ls.slice(1)) : null;
  };

  function doCreate(
    type: TypeId,
    writes: Writes,
    meta: OpMeta,
    id: EntityId,
    undoes?: number,
  ): StoredEntity {
    const def = typeOf(type);
    access.guard(meta, type, "write", { fields: Object.keys(writes) });
    if (readEntity(id, false)) throw new StoreError("conflict", `"${id}" already exists`);
    const p = prepare(def, writes, meta);
    access.guard(meta, type, "write", { after: p });
    const t = now();
    const entity: Entity = {
      id,
      type,
      values: p.values,
      created: t,
      updated: t,
      version: 1,
      ...(typeof p.body === "string" ? { body: p.body } : {}),
    };
    writeRow(entity);
    const seq = logOp(
      "create",
      id,
      meta,
      null,
      { entity, labels: p.labels },
      labelOf(p.labels),
      undoes,
    );
    writeLabels(id, p.labels, seq);
    return { entity, labels: p.labels };
  }

  function doUpdate(
    id: EntityId,
    state: FieldState,
    meta: OpMeta,
    expected: number | undefined,
    undoes?: number,
    rawLabels = false,
  ): StoredEntity {
    const cur = readEntity(id);
    if (!cur) throw new StoreError("not-found", `no entity "${id}"`);
    if (expected !== undefined && cur.entity.version !== expected)
      throw new StoreError("conflict", `"${id}" changed since version ${expected}`);
    const def = typeOf(cur.entity.type);
    const fields = [...Object.keys(state.values), ...(state.body !== undefined ? [BODY] : [])];
    access.guard(meta, def.id, "write", { before: cur.entity, fields });
    if (state.type !== undefined && state.type !== def.id) {
      access.guard(meta, state.type, "write", { fields });
      access.guardMove(meta, def.id, state.type);
    }
    let values = state.values;
    let labels: Record<string, Label | null> = state.labels;
    let body = state.body;
    if (!rawLabels) {
      const writes: Writes = {};
      for (const [f, v] of Object.entries(state.values))
        writes[f] = { value: v, label: state.labels[f] as Label };
      if (state.body !== undefined)
        writes[BODY] = { value: state.body, label: state.labels[BODY] as Label };
      const p = prepare(def, writes, meta, cur.entity.values);
      values = p.values;
      labels = p.labels;
      body = p.body;
    }
    const before: FieldState = { values: {}, labels: {} };
    if (state.type !== undefined && state.type !== cur.entity.type) before.type = cur.entity.type;
    for (const f of Object.keys(values)) {
      before.values[f] = cur.entity.values[f] ?? null;
      before.labels[f] = cur.labels[f] ?? null;
    }
    if (body !== undefined) {
      before.body = cur.entity.body ?? null;
      before.labels[BODY] = cur.labels[BODY] ?? null;
    }
    const entity: Entity = {
      ...cur.entity,
      ...(state.type !== undefined ? { type: state.type } : {}),
      values: { ...cur.entity.values, ...values },
      updated: now(),
      version: cur.entity.version + 1,
    };
    if (body !== undefined) {
      if (body === null) delete entity.body;
      else entity.body = body;
    }
    access.guard(meta, entity.type, "write", { after: entity });
    writeRow(entity);
    const after: FieldState & { version: number } = {
      values,
      labels,
      version: entity.version,
      ...(body !== undefined ? { body } : {}),
      ...(before.type !== undefined ? { type: entity.type } : {}),
    };
    const real = Object.values(labels).filter((l): l is Label => l !== null);
    const seq = logOp(
      "update",
      id,
      meta,
      { ...before, version: cur.entity.version },
      after,
      real.length ? join(real[0] as Label, ...real.slice(1)) : null,
      undoes,
    );
    writeLabels(id, labels, seq);
    return readEntity(id) as StoredEntity;
  }

  function doDelete(id: EntityId, meta: OpMeta, deleted: boolean, undoes?: number): number {
    const cur = readEntity(id);
    if (!cur) throw new StoreError("not-found", `no entity "${id}"`);
    if ((cur.entity.deleted !== undefined) === deleted)
      throw new StoreError(
        "conflict",
        `"${id}" is already ${deleted ? "in the trash" : "restored"}`,
      );
    access.guard(meta, cur.entity.type, "write", { before: cur.entity });
    // Its date of last change stays: brought back, it is where it was among the rest (task 223).
    const entity: Entity = { ...cur.entity, version: cur.entity.version + 1 };
    if (deleted) entity.deleted = now();
    else delete entity.deleted;
    writeRow(entity);
    return logOp(
      deleted ? "delete" : "restore",
      id,
      meta,
      { version: cur.entity.version },
      { version: entity.version },
      null,
      undoes,
    );
  }

  /** What the models do not see of a collection, not seen either of one that leaves it: its level and closing rules. */
  function carryAi(from: TypeId, to: TypeId, by: string): void {
    const level = (type: TypeId) =>
      (
        db.prepare("SELECT level FROM ai_access WHERE type = ?").get(type) as
          | { level: AiLevel }
          | undefined
      )?.level;
    const was = level(from);
    if (was && levelRank(was) > levelRank(level(to)))
      db.prepare(
        "INSERT INTO ai_access (type, level, at, by) VALUES (?, ?, ?, ?) " +
          "ON CONFLICT (type) DO UPDATE SET level = excluded.level, at = excluded.at, by = excluded.by",
      ).run(to, was, now(), by);
    const rules = db.prepare(
      "SELECT filter, level, kinds FROM ai_rules WHERE type = ? AND level <> 'visible'",
    );
    const said = (r: Record<string, unknown>) => `${r.level} ${r.filter} ${r.kinds}`;
    const had = new Set(rules.all(to).map(said));
    for (const r of rules.all(from))
      if (!had.has(said(r)))
        db.prepare(
          "INSERT INTO ai_rules (id, type, filter, level, at, by, kinds) VALUES (?, ?, ?, ?, ?, ?, ?)",
        ).run(
          `r${newId("o", now()).slice(1)}`,
          to,
          r.filter as string,
          r.level as string,
          now(),
          by,
          r.kinds as string | null,
        );
  }

  function doSchema(
    op: SchemaOp,
    meta: OpMeta,
    undoes?: number,
    restoreValues?: Record<string, Record<string, Value>>,
  ): number {
    const r = applySchemaOp(schema, op, { system: meta.actor === "system" });
    if (!r.ok) throw new StoreError("invalid", r.error);
    const changed: Record<string, Record<string, Value>> = {}; // values as they were, for undo
    const left: Record<string, Record<string, Value>> = {}; // and as it left them
    const typeId = op.op === "create_type" ? op.type.id : op.type;
    // One more option is part of writing a value that needs it; the rest changes the collection.
    const at = op.op === "create_type" ? op.type.parent : op.type;
    if (
      at !== undefined &&
      op.op === "set_options" &&
      addsOptions(schema, op, undoes !== undefined)
    )
      access.guard(meta, at, "write", { fields: [op.field] });
    else if (at !== undefined) access.guard(meta, at, "admin");
    if (op.op === "remove_type") {
      const n = (
        db.prepare("SELECT count(*) AS n FROM entities WHERE type = ?").get(op.type) as {
          n: number;
        }
      ).n;
      if (n > 0) throw new StoreError("invalid", `"${op.type}" still has ${n} entities`);
      db.prepare("DELETE FROM types WHERE id = ?").run(op.type);
    }
    // The type and, when it is a mother, every collection of its branch that changed with it.
    for (const [id, next] of Object.entries(r.schema.types))
      if (JSON.stringify(schema.types[id]) !== JSON.stringify(next))
        db.prepare(
          "INSERT INTO types (id, def) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET def = excluded.def",
        ).run(id, JSON.stringify(next));
    const prev = schema;
    schema = r.schema;
    // Out of a collection, it stays as closed as it was inside it: moving opens nothing by itself (DT-20).
    if (op.op === "set_parent") {
      const line = ancestors(schema, op.type);
      for (const lost of ancestors(prev, op.type))
        if (!line.includes(lost)) {
          access.api.carry(lost, op.type, meta.by ?? byOf(meta.actor, meta.device));
          carryAi(lost, op.type, meta.by ?? byOf(meta.actor, meta.device));
        }
    }
    // A field that changes type converts its values; what does not convert is left empty (and kept in the log). An
    // option taken out of a list goes from the values that had it (task 219).
    const lost = op.op === "set_options" ? optionsLost(prev, schema, typeId, op.field) : [];
    if (op.op === "change_field_type" || lost.length || restoreValues) {
      const oldField = prev.types[typeId]?.fields.find((f) => "field" in op && f.id === op.field);
      const newField = schema.types[typeId]?.fields.find((f) => "field" in op && f.id === op.field);
      // The field is the same (by id) in every collection of the branch: their values change too.
      const rows = branch(schema, typeId).flatMap(
        (t) => db.prepare("SELECT id FROM entities WHERE type = ?").all(t) as { id: string }[],
      );
      for (const row of rows) {
        const e = readEntity(row.id) as StoredEntity;
        const fid = (op as { field: string }).field;
        const old = e.entity.values[fid];
        if (old === undefined && !restoreValues?.[row.id]) continue;
        let next: Value;
        if (restoreValues?.[row.id] && fid in (restoreValues[row.id] ?? {}))
          next = restoreValues[row.id]?.[fid] ?? null;
        else if (op.op === "set_options") {
          if (old === undefined || !holdsAny(old, lost)) continue;
          next = without(old, lost);
        } else if (oldField && newField && old !== undefined) {
          const c = convertValue(oldField, newField, old);
          next = c.ok ? c.value : null;
        } else continue;
        changed[row.id] = { [fid]: old ?? null };
        left[row.id] = { [fid]: next };
        writeRow({
          ...e.entity,
          values: { ...e.entity.values, [fid]: next },
          // An option taken out of a list is a change of the list, not of the record.
          updated: op.op === "set_options" ? e.entity.updated : now(),
          version: e.entity.version + 1,
        });
      }
    }
    const seq = logOp(
      "schema",
      typeId,
      meta,
      { op: r.inverse, values: changed },
      { op },
      null,
      undoes,
      left,
    );
    const field = "field" in op ? op.field : undefined;
    if (field !== undefined)
      markKinds(db, [...ancestors(schema, typeId), ...branch(schema, typeId)], fieldIdOf(field), {
        seq,
        ...(undoes !== undefined ? { undoes } : {}),
        changed:
          op.op === "remove_field" ||
          Object.keys(changed).some(
            (id) => JSON.stringify(changed[id]) !== JSON.stringify(left[id]),
          ),
      });
    return seq;
  }

  // ------------------------------------------------------------ undo

  /** Whether an operation's effect is in place: not undone, or undone and that undo itself undone (a redo). */
  function active(seq: number): boolean {
    return inPlace(seq) !== null;
  }

  let undoneByStatement: ReturnType<typeof db.prepare> | null = null;
  /**
   * The operation to undo to take an operation's effect away, or null when it is not in place: the operation itself
   * when nothing undid it, else the last of its chain of undos (an op is undone once: `ops_undoes`), when that chain
   * is even (undone, then that undo undone: a redo). A run whose undo was itself undone (task 120: a correction
   * brought back) is undone again through the redo's own undo.
   */
  function inPlace(seq: number): number | null {
    if (!undoneByStatement) undoneByStatement = db.prepare("SELECT seq FROM ops WHERE undoes = ?");
    let tip = seq;
    let links = 0;
    for (;;) {
      const by = undoneByStatement.get(tip) as { seq: number } | undefined;
      if (!by) break;
      tip = Number(by.seq);
      links++;
    }
    return links % 2 === 0 ? tip : null;
  }

  /**
   * An operation can be undone while nothing later on the same entity (or type) is still in effect:
   * later changes that were undone again do not count, so a run undone newest first never conflicts
   * with itself, and an undo never silently throws away a change made after it. A field's change of kind, or of its
   * options, is only in the way of later ones of that field (`kindOf`), not of another's (tasks 209 and 219).
   */
  function laterInEffect(
    op: OpRow,
    kindOf: string | null,
    but: (later: SchemaOp) => boolean = () => false,
  ): boolean {
    const later = db
      .prepare("SELECT seq FROM ops WHERE target = ? AND seq > ? AND undoes IS NULL")
      .all(op.target, op.seq) as { seq: number }[];
    return later.some((l) => {
      if (!active(l.seq)) return false;
      if (kindOf === null) return true;
      const by = schemaOp(l.seq);
      return touches(by, kindOf) && !but(by);
    });
  }

  const schemaOp = (seq: number): SchemaOp =>
    JSON.parse(
      (db.prepare("SELECT after FROM ops WHERE seq = ?").get(seq) as { after: string }).after,
    ).op;

  /** Whether a record is in the trash because its making was undone. */
  function undoneMaking(e: Entity): boolean {
    if (e.deleted === undefined) return false;
    const made = db.prepare("SELECT seq FROM ops WHERE target = ? AND kind = 'create'").get(e.id) as
      | { seq: number }
      | undefined;
    return made !== undefined && !active(Number(made.seq));
  }

  /**
   * A change of a list's options taken back (task 219): the value each record it touched goes back to, or the record in
   * its way, which chose since an option that goes with it. One written since is not in the way (task 277): it stays as
   * it is, and in a list of several the options that come back join it. What the list was changed in since stays too (task
   * 285), unless both changed the same.
   */
  function optionsBack(
    op: OpRow,
    before: SchemaBefore,
  ): { way: string } | { op: SchemaOp; values: SchemaBefore["values"] } {
    const then = before.op as Extract<SchemaOp, { op: "set_options" }>;
    const field = schema.types[then.type]?.fields.find((f) => f.id === then.field);
    if (!field) return before;
    const made = schemaOp(op.seq) as typeof then;
    const options = withoutChange(then.options, made.options, field.options ?? []);
    if (!options) return { way: op.target };
    const back = { ...then, options };
    const ids = (o: readonly { id: string }[] | undefined) => (o ?? []).map((x) => x.id);
    const [had, has, left] = [ids(back.options), ids(field.options), ids(made.options)];
    // Those it took from the rows, also one made again since: the rows are still without it.
    const coming = ids(then.options).filter((id) => !left.includes(id) && had.includes(id));
    const going = has.filter((id) => !had.includes(id));
    if (!going.length && !Object.keys(before.values).length)
      return { op: back, values: before.values };
    // An undo itself: the values it put back are what the change it undid had kept.
    const undid =
      op.undoes === null
        ? undefined
        : (history.read("WHERE seq = ?", [op.undoes])[0]?.content.before as unknown as
            | SchemaBefore
            | undefined);
    const out: SchemaBefore["values"] = {};
    for (const t of branch(schema, back.type))
      for (const { entity: e } of readType(t, true, false)) {
        const v = e.values[field.id] ?? null;
        const was = before.values[e.id]?.[field.id];
        // One an undo gave back its options holds them because of it.
        const put = undid?.values[e.id]?.[field.id];
        if ((put === undefined || was === undefined) && holdsAny(v, going) && !undoneMaking(e))
          return { way: e.id };
        if (was === undefined) continue;
        const mine = put !== undefined && JSON.stringify(v) === JSON.stringify(put);
        if (mine || JSON.stringify(v) === JSON.stringify(without(was, coming)))
          // Not one that a later change took out of the list.
          out[e.id] = { [field.id]: without(was, unknownIn(was, had)) };
        else if (Array.isArray(was)) {
          const now = Array.isArray(v) ? (v as string[]) : [];
          const more = (was as string[]).filter((x) => coming.includes(x) && !now.includes(x));
          if (more.length) out[e.id] = { [field.id]: [...now, ...more] };
        }
      }
    return { op: back, values: out };
  }

  /**
   * A record whose value of a field was written after that field's change of kind (task 209), or null: one the change
   * touched holds something else than what it left there, or another holds a value. Taking the change back would
   * overwrite or empty it. Not one made later whose making was undone (a run's own, undone newest first).
   */
  function writtenSince(op: OpRow, before: SchemaBefore): string | null {
    const back = before.op;
    if (back.op !== "change_field_type") return null;
    const now = schema.types[back.type]?.fields.find((f) => f.id === back.field);
    if (!now) return null;
    const { options: _o, ...rest } = now;
    const was = {
      ...rest,
      type: back.to,
      ...(back.options ? { options: back.options } : {}),
    } as FieldDef;
    // When it was an undo itself, it put back the values the change it undid had kept; the rest it converted.
    const undid =
      op.undoes === null
        ? undefined
        : (db.prepare("SELECT before FROM ops WHERE seq = ?").get(op.undoes) as { before: string });
    const put = undid ? (JSON.parse(undid.before) as SchemaBefore).values : {};
    const left = (id: string): Value => {
      if (put[id] && now.id in put[id]) return put[id][now.id] ?? null;
      const c = convertValue(was, now, before.values[id]?.[now.id] ?? null);
      return c.ok ? c.value : null;
    };
    for (const t of branch(schema, back.type))
      for (const { entity: e } of readType(t, true, false)) {
        const v = e.values[now.id] ?? null;
        const same = before.values[e.id]
          ? JSON.stringify(v) === JSON.stringify(left(e.id))
          : v === null || v === "" || (Array.isArray(v) && !v.length);
        if (!same && !undoneMaking(e)) return e.id;
      }
    return null;
  }

  /** Whether an operation was on a record since deleted for good (`purge`): there is nothing of it to put back. */
  const onPurged = (seq: number): boolean =>
    db
      .prepare(
        "SELECT 1 FROM ops o WHERE o.seq = ? AND o.kind <> 'schema' AND NOT EXISTS (SELECT 1 FROM entities e WHERE e.id = o.target)",
      )
      .get(seq) !== undefined;

  /**
   * A change's values from before as their columns are now (task 245): one that changed kind, or lost options, since
   * operation `seq` takes them as that change took every other value, converted, or empty when they do not convert.
   */
  function asColumnsAre(seq: number, type: string, values: FieldState["values"]) {
    const chain: string[] = [];
    for (let t: string | undefined = type; t && !chain.includes(t); t = schema.types[t]?.parent)
      chain.push(t);
    const later = chain
      .flatMap(
        (t) =>
          db
            .prepare(
              "SELECT seq, before FROM ops WHERE target = ? AND kind = 'schema' AND seq > ? ORDER BY seq",
            )
            .all(t, seq) as { seq: number; before: string }[],
      )
      .sort((a, b) => a.seq - b.seq)
      .map((o) => (JSON.parse(o.before) as SchemaBefore).op);
    if (!later.length) return values;
    const out = { ...values };
    for (const [id, v] of Object.entries(values)) {
      const is = schema.types[type]?.fields.find((f) => f.id === id);
      const backs = later.filter(
        (o) => (o.op === "change_field_type" || o.op === "set_options") && o.field === id,
      );
      if (!is || v === null || !backs.length) continue;
      // The column as it was then: its kind and its options, as the first change since says to put them back.
      const kind = backs.find((o) => o.op === "change_field_type");
      const [first] = backs;
      const { options: _, ...rest } = is;
      const options = first && "options" in first ? first.options : undefined;
      const was = {
        ...rest,
        ...(kind ? { type: kind.to } : {}),
        ...(options ? { options } : {}),
      } as FieldDef;
      if (was.type === is.type) {
        const has = new Set((is.options ?? []).map((o) => o.id));
        out[id] = without(
          v,
          (was.options ?? []).flatMap((o) => (has.has(o.id) ? [] : [o.id])),
        );
      } else {
        const c = convertValue(was, is, v);
        out[id] = c.ok ? c.value : null;
      }
    }
    return out;
  }

  const opRow = (seq: number) =>
    db.prepare("SELECT seq, kind, target, run, undoes FROM ops WHERE seq = ?").get(seq) as
      | OpRow
      | undefined;

  function undoOne(seq: number, meta: OpMeta): number {
    const op = opRow(seq);
    if (!op) throw new StoreError("not-found", `no operation ${seq}`);
    if (db.prepare("SELECT 1 FROM ops WHERE undoes = ?").get(seq))
      throw new StoreError("undo", `operation ${seq} is already undone`);
    const before = history.read("WHERE seq = ?", [seq])[0]?.content.before ?? null;
    const back = op.kind === "schema" ? (before as unknown as SchemaBefore).op : null;
    const kindOf =
      back?.op === "change_field_type" || back?.op === "set_options" ? back.field : null;
    const later = laterInEffect(
      op,
      kindOf,
      (by) => back?.op === "set_options" && by.op === "set_options",
    );
    const options =
      !later && back?.op === "set_options"
        ? optionsBack(op, before as unknown as SchemaBefore)
        : null;
    const changed = later
      ? op.target
      : options && "way" in options
        ? options.way
        : kindOf !== null && writtenSince(op, before as unknown as SchemaBefore);
    if (changed)
      throw new StoreError("conflict", `"${changed}" changed since operation ${seq}`, changed);
    const put = options && "op" in options ? options : null;
    switch (op.kind) {
      case "create":
        return doDelete(op.target, meta, true, seq);
      case "delete":
      case "restore":
        return doDelete(op.target, meta, op.kind === "restore", seq);
      case "update": {
        const state = before as unknown as FieldState;
        const type = state.type ?? readEntity(op.target)?.entity.type;
        const values = type ? asColumnsAre(seq, type, state.values) : state.values;
        doUpdate(op.target, { ...state, values }, meta, undefined, seq, true);
        return version();
      }
      case "schema":
        return doSchema(
          (put ?? (before as unknown as SchemaBefore)).op,
          meta,
          seq,
          (put ?? (before as unknown as SchemaBefore)).values,
        );
      case "purge":
        throw new StoreError("undo", `"${op.target}" was deleted for good`, op.target);
    }
  }

  /** Records in the trash deleted for good: see `UserStore.purge`. */
  function doPurge(ids: readonly EntityId[], meta: OpMeta): EntityId[] {
    const going = [...new Set(ids)].flatMap((id) => {
      const e = readEntity(id);
      return e && e.entity.deleted !== undefined ? [e.entity] : [];
    });
    if (!going.length) return [];
    const gone = new Set(going.map((e) => e.id));
    // What a change of a collection kept of their values, to take it back with.
    const edited = emptySchemaOps(gone);
    const facts = history.purge([...gone]);
    const earlier = db.prepare("SELECT * FROM ops WHERE target = ? ORDER BY seq");
    const empty = db.prepare(
      // One brought back by an import and deleted again: that it was before stays said.
      "UPDATE ops SET before = NULL, after = NULL, label = NULL WHERE target = ? AND kind <> 'purge'",
    );
    const drop = [
      "DELETE FROM entities WHERE id = ?",
      "DELETE FROM links WHERE src = ?",
      "DELETE FROM storage_history WHERE target = ?",
      // What automations showed in a page goes with it (AU-134).
      "DELETE FROM page_shown WHERE page = ?",
    ].map((sql) => db.prepare(sql));
    const dropMeta = db.prepare("DELETE FROM entity_meta WHERE entity = ?");
    for (const [i, e] of going.entries()) {
      empty.run(e.id);
      const kept = earlier.all(e.id) as Record<string, unknown>[];
      for (const q of drop) q.run(e.id);
      history.unlabel(e.id);
      logOp(
        "purge",
        e.id,
        meta,
        null,
        {
          type: e.type,
          gone: purgedDigest(kept),
          ...(i === 0 && Object.keys(edited).length ? { edited } : {}),
          ...(i === 0 && Object.keys(facts).length ? { facts } : {}),
        } satisfies PurgeNote,
        null,
      );
      dropMeta.run(e.id);
    }
    letGoOfFiles(going);
    return going.map((e) => e.id);
  }
  /** The last operation the storage figures counted (migration 23): what is emptied up to it leaves its sum (A-28). */
  const historyCounted = () =>
    Number(
      (
        db.prepare("SELECT upto FROM storage_sums WHERE part = 'ops'").get() as
          | { upto: number }
          | undefined
      )?.upto ?? 0,
    );
  /** Their values out of the operations on collections, each with what it says now (`PurgeNote.edited`). */
  function emptySchemaOps(gone: ReadonlySet<EntityId>): Record<string, string> {
    const edited: Record<string, string> = {};
    const set = db.prepare("UPDATE ops SET before = ? WHERE seq = ?");
    const less = db.prepare("UPDATE storage_history SET bytes = bytes - ? WHERE target = ?");
    const upto = historyCounted();
    const rows = db
      .prepare(`SELECT * FROM ops WHERE kind = 'schema' AND before LIKE '%"values":{"%'`)
      .all() as Record<string, unknown>[];
    for (const r of rows) {
      const before = JSON.parse(r.before as string) as SchemaBefore;
      const left = Object.entries(before.values).filter(([id]) => !gone.has(id));
      if (left.length === Object.keys(before.values).length) continue;
      const text = JSON.stringify({ ...before, values: Object.fromEntries(left) });
      set.run(text, r.seq as number);
      if (Number(r.seq) <= upto) {
        const freed = Buffer.byteLength(r.before as string) - Buffer.byteLength(text);
        less.run(freed, r.target as string);
      }
      edited[String(r.seq)] = editedDigest({ ...r, before: text });
    }
    return edited;
  }
  /**
   * The files they named go at the next sweep (`files.sweep`, which spares what a live record cites), not after the
   * days the trash gives; but for those another record in the trash names too, or a change of those days that can be
   * undone (DT-03).
   */
  function letGoOfFiles(going: readonly Entity[]): void {
    const named = (vals: string, body: string | null | undefined) =>
      new Set(
        [...vals.matchAll(SHA_IN_TEXT), ...(body ?? "").matchAll(SHA_IN_TEXT)].map((m) => m[0]),
      );
    const shas = new Set(going.flatMap((e) => [...named(JSON.stringify(e.values), e.body)]));
    if (!shas.size) return;
    for (const r of db
      .prepare("SELECT vals, body FROM entities WHERE deleted IS NOT NULL")
      .iterate() as Iterable<{ vals: string; body: string | null }>)
      for (const sha of named(r.vals, r.body)) shas.delete(sha);
    try {
      for (const said of history.saidSince(now() - UNCITED_KEEP_MS)) {
        if (!shas.size) return;
        for (const sha of named(said, null)) shas.delete(sha);
      }
    } catch (e) {
      // A text whose history does not hold may have named them: they wait as any other file nothing cites.
      if (e instanceof StoreError && e.code === "broken") return;
      throw e;
    }
    const now0 = db.prepare("UPDATE files SET unref = 0 WHERE sha256 = ?");
    for (const sha of shas) now0.run(sha);
  }

  function doWrites(id: EntityId, writes: Writes, meta: OpMeta, expected?: number): StoredEntity {
    const state: FieldState = { values: {}, labels: {} };
    for (const [f, w] of Object.entries(writes)) {
      if (f === BODY) state.body = (w.value as string | null) ?? null;
      else state.values[f] = w.value as Value;
      state.labels[f] = w.label;
    }
    return doUpdate(id, state, meta, expected);
  }
  const merger = openMerger({
    db,
    history,
    tx,
    readEntity,
    chain: (type) => [typeOf(type), ...ancestors(schema, type).map(typeOf)],
    prepare,
    update: doWrites,
  });
  const undoer = openUndoBy({
    db,
    history,
    tx,
    busy: () => depth > 0,
    readEntity,
    active,
    inPlace,
    onPurged,
    undoOne,
    asColumnsAre,
    fits: (type, field, value) => {
      const f = schema.types[type]?.fields.find((x) => x.id === field && !x.archived);
      return !!f && (value === null || fitting(f, value, value).ok);
    },
    update: (id, state, meta) => doUpdate(id, state, meta, undefined, undefined, true),
    trash: doDelete,
    hides(seq) {
      const [had] = history.read("WHERE seq = ?", [seq]);
      if (!had) return [];
      const { op } = had.content.before as unknown as SchemaBefore;
      const r = applySchemaOp(schema, op, { system: true });
      if (!r.ok) return [];
      return Object.entries(schema.types).flatMap(([type, now]) => {
        const next = r.schema.types[type];
        if (now === next) return [];
        if (!next || (next.archived && !now.archived)) return [{ type }];
        const shown = new Set(next.fields.filter((f) => !f.archived).map((f) => f.id));
        return now.fields
          .filter((f) => !f.archived && !shown.has(f.id))
          .map((f) => ({ type, field: f.id }));
      });
    },
    records: (type) => readType(type, true, false),
    isText: (type, field) =>
      schema.types[type]?.fields.find((x) => x.id === field)?.type === "longtext",
  });

  let runOpsStatement: ReturnType<typeof db.prepare> | null = null;

  function version(): number {
    return Number(
      (db.prepare("SELECT coalesce(max(seq), 0) AS s FROM ops").get() as { s: number }).s,
    );
  }

  // ------------------------------------------------------------ the API

  const store: UserStore = {
    ...merger,
    ...undoer,
    zone: opts.zone ?? "Europe/Madrid",
    schema: () => fresh(),
    applySchema: (op, meta) => tx(() => doSchema(op, meta)),
    misfit(type, field, value, id) {
      const f = typeOf(type).fields.find((x) => x.id === field && !x.archived);
      if (!f) return `no field "${field}" in "${type}"`;
      // Only a relation looks at what the record had: one it already pointed to stays, gone or not.
      const old =
        f.type === "relation" && id !== undefined
          ? readEntity(id, false)?.entity.values[f.id]
          : null;
      const checked = fitting(f, value, old ?? undefined);
      return checked.ok ? null : checked.error;
    },
    create: (type, writes, meta, id = newId("e")) => tx(() => doCreate(type, writes, meta, id)),
    update: (id, writes, meta, expectedVersion) =>
      tx(() => doWrites(id, writes, meta, expectedVersion)),
    remove: (id, meta) => void tx(() => doDelete(id, meta, true)),
    restore: (id, meta) => void tx(() => doDelete(id, meta, false)),
    purge: (ids, meta) => tx(() => doPurge(ids, meta)),
    get: (id, o = {}) => readEntity(id, o.body !== false),
    list: (type, o = {}) =>
      (o.deep ? branch(schema, type) : [type]).flatMap((t) =>
        readType(t, !!o.includeDeleted, o.body !== false),
      ),
    entities: (type, o = {}) =>
      (o.deep ? branch(schema, type) : [type]).flatMap((t) =>
        (
          db
            .prepare(
              `SELECT ${columns(o.body !== false)} FROM entities WHERE type = ? AND deleted IS NULL ORDER BY created, rowid`,
            )
            .all(t) as unknown as EntityRow[]
        ).map(toEntity),
      ),
    still: (fn) => {
      if (db.isTransaction) return fn();
      db.exec("BEGIN");
      try {
        fresh(); // the first read: the moment is this one, and the schema is its own
        return fn();
      } finally {
        db.exec("COMMIT");
      }
    },
    batch: (fn) => tx(fn),
    retype: (id, type, meta, writes) =>
      tx(() => {
        const cur = readEntity(id);
        if (!cur) throw new StoreError("not-found", `no entity "${id}"`);
        if (cur.entity.deleted !== undefined)
          throw new StoreError("invalid", `"${id}" is in the trash`);
        const from = typeOf(cur.entity.type);
        const to = typeOf(type);
        if (!!from.system !== !!to.system || to.archived)
          throw new StoreError("invalid", `"${id}" cannot move to "${type}"`);
        const state: FieldState = { values: {}, labels: {}, type };
        for (const [f, v] of Object.entries(cur.entity.values)) {
          const field = to.fields.find((x) => x.id === f);
          if (field && checkValue(field, v).ok) continue;
          state.values[f] = null;
          state.labels[f] = null;
        }
        if (writes && Object.keys(writes).length) {
          const p = prepare(to, writes, meta);
          Object.assign(state.values, p.values);
          Object.assign(state.labels, p.labels);
          if (p.body !== undefined) state.body = p.body;
        }
        return doUpdate(id, state, meta, undefined, undefined, true);
      }),
    lastChange: (id) => {
      const r = db
        .prepare("SELECT seq, device FROM ops WHERE target = ? ORDER BY seq DESC LIMIT 1")
        .get(id) as { seq: number; device: string | null } | undefined;
      return r ? { seq: Number(r.seq), device: r.device ?? null } : null;
    },
    count: (type) =>
      Number(
        (
          db
            .prepare("SELECT COUNT(*) AS n FROM entities WHERE type = ? AND deleted IS NULL")
            .get(type) as { n: number }
        ).n,
      ),
    stamp: (type) => {
      const r = db
        .prepare(
          "SELECT COUNT(*) FILTER (WHERE deleted IS NULL) AS n, COALESCE(MAX(MAX(updated, COALESCE(deleted, 0))), 0) AS u FROM entities WHERE type = ?",
        )
        .get(type) as { n: number; u: number };
      return { count: Number(r.n), updated: Number(r.u) };
    },
    findByValue: (field, value) =>
      db
        .prepare(
          "SELECT id, type FROM entities WHERE deleted IS NULL AND json_extract(vals, ?) = ? ORDER BY created, rowid",
        )
        .all(`$."${field.replace(/"/g, "")}"`, value) as { id: string; type: string }[],
    findByTitle(title) {
      // Accents composed (NFC) on both sides: a title typed or pasted with them apart is the same title.
      const want = plainTitle(title);
      if (!want) return [];
      // Every word of it in the title column, each as a quoted prefix (never FTS syntax); then the whole title
      // compared. A title with no word (signs alone) is compared as it is: nothing in it has a case.
      const words = want.match(/[\p{L}\p{N}\p{M}]+/gu) ?? [];
      const rows = db
        .prepare(
          `SELECT f.entity AS id, e.type AS type, f.title AS title FROM entities_fts f JOIN entities e ON e.id = f.entity
           WHERE ${words.length ? "entities_fts MATCH ?" : "trim(f.title) = ?"} AND e.deleted IS NULL
           ORDER BY e.created, e.rowid`,
        )
        .all(words.length ? words.map((w) => `title : "${w}"*`).join(" AND ") : want) as {
        id: string;
        type: string;
        title: string;
      }[];
      return rows
        .filter((r) => plainTitle(String(r.title)) === want)
        .map((r) => ({ id: r.id, type: r.type, title: String(r.title) }));
    },
    linksTo: (id) =>
      db
        .prepare(
          "SELECT l.src, l.field, e.type FROM links l JOIN entities e ON e.id = l.src WHERE l.dst = ? AND e.deleted IS NULL ORDER BY l.src, l.pos",
        )
        .all(id) as { src: string; field: string; type: string }[],
    search(text, o = {}) {
      const terms = searchTerms(text);
      if (terms === null) return [];
      const limit = o.limit ?? 50;
      const of = o.type ? [o.type] : (o.types ?? null);
      const found = (q: string) =>
        (
          db
            .prepare(
              `SELECT f.entity AS id FROM entities_fts f JOIN entities e ON e.id = f.entity
               WHERE entities_fts MATCH ? AND e.deleted IS NULL ${of ? `AND e.type IN (${of.map(() => "?").join(", ")})` : ""} ORDER BY rank LIMIT ?`,
            )
            .all(...([q, ...(of ?? []), limit] as (string | number)[])) as {
            id: string;
          }[]
        ).map((r) => r.id);
      // The title's matches first, then the rest by rank (two lookups of the index, never a read of every record).
      const inTitle = found(`title : (${terms})`);
      if (o.in === "title" || inTitle.length >= limit) return inTitle;
      return [...new Set([...inTitle, ...found(terms)])].slice(0, limit);
    },
    version,
    changesSince(since) {
      const ops = db.prepare("SELECT DISTINCT kind, target FROM ops WHERE seq > ?").all(since) as {
        kind: OpKind;
        target: string;
      }[];
      // One deleted for good is told as one in the trash: whoever kept it (a calendar, a table) lets go of it.
      const purged = db.prepare(
        "SELECT at, after FROM ops WHERE target = ? AND kind = 'purge' AND after IS NOT NULL ORDER BY seq DESC LIMIT 1",
      );
      const trashed = (id: EntityId): StoredEntity | null => {
        const p = purged.get(id) as { at: number; after: string } | undefined;
        if (!p) return null;
        const { type } = JSON.parse(p.after) as PurgeNote;
        const at = Number(p.at);
        return {
          entity: { id, type, values: {}, created: at, updated: at, version: 0, deleted: at },
          labels: {},
        };
      };
      const ids = [...new Set(ops.filter((o) => o.kind !== "schema").map((o) => o.target))];
      return {
        version: version(),
        schemaChanged: ops.some((o) => o.kind === "schema"),
        entities: ids
          .map((id) => readEntity(id) ?? trashed(id))
          .filter((e): e is StoredEntity => e !== null),
      };
    },
    touchedSince(since) {
      const out: Record<TypeId, number> = {};
      const put = (type: TypeId | undefined, seq: number) => {
        if (type) out[type] = Math.max(out[type] ?? 0, seq);
      };
      for (const r of db
        .prepare(
          `SELECT e.type AS type, MAX(o.seq) AS seq FROM ops o JOIN entities e ON e.id = o.target
           WHERE o.seq > ? AND o.kind <> 'schema' GROUP BY e.type`,
        )
        .all(since) as { type: string; seq: number }[])
        put(r.type, Number(r.seq));
      // One deleted for good says its collection in its note; one moved also left the one it was in.
      for (const r of db
        .prepare(
          "SELECT seq, kind, target, after FROM ops WHERE seq > ? AND kind IN ('update', 'purge')",
        )
        .all(since) as { seq: number; kind: OpKind; target: string; after: string | null }[])
        if (r.kind === "purge") {
          if (r.after) put((JSON.parse(r.after) as PurgeNote).type, r.seq);
        } else if (history.fieldsOf({ seq: r.seq, kind: r.kind, target: r.target }).moved) {
          const before = history.read("WHERE seq = ?", [r.seq])[0]?.content.before;
          put((before as FieldState | null)?.type, r.seq);
        }
      return out;
    },
    undo: (seq, meta) => tx(() => undoOne(seq, meta)),
    // Every operation of the run whose effect is in place, newest first, each through the end of its chain (`inPlace`):
    // its own changes and the undos it made of another run's (task 120: a correction's, whose undo brings that run
    // back). Each is looked at when its turn comes, as undoing a newer one may put an older one back in place.
    changedSince(seq) {
      const op = opRow(seq);
      return op !== undefined && laterInEffect(op, null);
    },
    undoRun: (run, meta) =>
      tx(() => {
        const seqs = (
          db
            .prepare(
              "SELECT seq FROM ops WHERE run IN (SELECT value FROM json_each(?)) ORDER BY seq DESC",
            )
            .all(JSON.stringify([run].flat())) as { seq: number }[]
        ).map((r) => Number(r.seq));
        const done: number[] = [];
        for (const s of seqs) {
          const tip = inPlace(s);
          // Any conflict rolls all of it back. A record deleted for good is not one: the rest is undone without it.
          if (tip !== null && !onPurged(tip)) done.push(undoOne(tip, meta));
        }
        if (!done.length)
          throw new StoreError("undo", `nothing to undo in run "${[run].flat()[0]}"`);
        return done;
      }),
    // One that nothing undid, by one query; else one undone and brought back (rare: a redo, task 120).
    runUndoable: (runs) =>
      [runs].flat().some(
        (run) =>
          db
            .prepare(
              `SELECT 1 FROM ops o WHERE o.run = ? AND NOT EXISTS (SELECT 1 FROM ops u WHERE u.undoes = o.seq)
           AND (o.kind = 'schema' OR EXISTS (SELECT 1 FROM entities e WHERE e.id = o.target)) LIMIT 1`,
            )
            .get(run) !== undefined ||
          (
            db
              .prepare(
                "SELECT o.seq FROM ops o JOIN ops u ON u.undoes = o.seq JOIN ops r ON r.undoes = u.seq WHERE o.run = ?",
              )
              .all(run) as { seq: number }[]
          ).some((r) => active(Number(r.seq)) && !onPurged(Number(r.seq))),
      ),
    // Prepared once: Boni's «Ejecuciones» asks it for every run of the year (thousands; task 35).
    runOps: (run) => {
      if (!runOpsStatement)
        runOpsStatement = db.prepare(
          `SELECT o.seq, o.kind, o.target, EXISTS (SELECT 1 FROM ops u WHERE u.undoes = o.seq) AS undone,
             EXISTS (SELECT 1 FROM ops u JOIN ops r ON r.undoes = u.seq WHERE u.undoes = o.seq) AS redone
           FROM ops o WHERE o.run = ? AND o.undoes IS NULL AND o.kind NOT IN ('schema', 'purge') ORDER BY o.seq`,
        );
      return (
        runOpsStatement.all(run) as {
          seq: number;
          kind: Exclude<OpKind, "schema" | "purge">;
          target: string;
          undone: number;
          redone: number;
        }[]
      ).map((r) => ({
        kind: r.kind,
        target: r.target,
        // Undone, unless that undo was undone too (a redo, task 120): only those are looked at again.
        undone: r.undone === 1 && !(r.redone === 1 && active(Number(r.seq))),
      }));
    },
    runsTouched: () =>
      db
        .prepare(
          "SELECT DISTINCT o.run AS run FROM ops u JOIN ops o ON o.seq = u.undoes WHERE u.undoes IS NOT NULL AND o.run IS NOT NULL",
        )
        .all()
        .map((r) => r.run as string),
    aiAccess() {
      const own: Record<TypeId, AiLevel> = {};
      for (const r of db.prepare("SELECT type, level FROM ai_access").all())
        own[r.type as string] = r.level as AiLevel;
      // A collection is at least as closed to the AI as its mother (docs/clases.md §2.8; A-06).
      const out: Record<TypeId, AiLevel> = { ...own };
      for (const id of Object.keys(schema.types)) {
        let level = own[id];
        for (const a of ancestors(schema, id))
          if (levelRank(own[a]) > levelRank(level)) level = own[a];
        if (level && level !== "visible") out[id] = level;
      }
      return out;
    },
    aiClosedAt() {
      const at = new Map(
        db
          .prepare(
            `SELECT type, max(at) AS at FROM (
               SELECT type, at FROM ai_access WHERE level != 'visible'
               UNION ALL SELECT type, at FROM ai_rules WHERE level != 'visible') GROUP BY type`,
          )
          .all()
          .map((r) => [r.type as string, r.at as number]),
      );
      const out = new Map<TypeId, number>();
      if (!at.size) return out;
      for (const id of Object.keys(schema.types)) {
        const line = [id, ...ancestors(schema, id)].flatMap((t) => at.get(t) ?? []);
        if (line.length) out.set(id, Math.max(...line));
      }
      return out;
    },
    aiFloor: () => ({}),
    access: access.api,
    aiRules() {
      return db
        .prepare("SELECT id, type, filter, level, kinds FROM ai_rules ORDER BY at, id")
        .all()
        .map((r) => ({
          id: r.id as string,
          type: r.type as string,
          filter: JSON.parse(r.filter as string) as unknown[],
          level: r.level as AiLevel,
          kinds: r.kinds === null ? null : (JSON.parse(r.kinds as string) as Kinds),
        }));
    },
    setAiRule(rule, by, opts = {}) {
      if (!AI_LEVELS.includes(rule.level))
        throw new StoreError("invalid", `bad level ${rule.level}`);
      if (!Array.isArray(rule.filter) || !rule.filter.length || rule.filter.length > 20)
        throw new StoreError("invalid", "a rule needs 1 to 20 conditions");
      const def = fresh().types[rule.type];
      if (!def) throw new StoreError("not-found", `no type ${rule.type}`);
      const was = rule.id
        ? (db
            .prepare("SELECT type, level, filter, kinds FROM ai_rules WHERE id = ?")
            .get(rule.id) as
            | { type: string; level: AiLevel; filter: string; kinds: string | null }
            | undefined)
        : undefined;
      if (rule.id && (!was || was.type !== rule.type))
        throw new StoreError("not-found", `no rule ${rule.id}`);
      const typeLevel = (
        db.prepare("SELECT level FROM ai_access WHERE type = ?").get(rule.type) as
          | { level: AiLevel }
          | undefined
      )?.level;
      const filter = JSON.stringify(rule.filter);
      // Other conditions on a private rule leave out records that it closed: no less than another level.
      const lowers =
        (was?.level === "private" && (rule.level !== "private" || was.filter !== filter)) ||
        (typeLevel === "private" && rule.level !== "private");
      if (lowers && !opts.unlock)
        throw new StoreError("locked", "it would lower something private: only an unlock does");
      const id = rule.id ?? `r${newId("o", now()).slice(1)}`;
      // Another level is no other filter, nor is another condition: a column that changed goes on closing until what is
      // asked of it is changed.
      const over = was && {
        filter: JSON.parse(was.filter) as unknown[],
        kinds: was.kinds === null ? null : (JSON.parse(was.kinds) as Kinds),
      };
      const kinds = JSON.stringify(rule.kinds ?? kindsOver(rule.filter, def, over));
      db.prepare(
        "INSERT INTO ai_rules (id, type, filter, level, at, by, kinds) VALUES (?, ?, ?, ?, ?, ?, ?) " +
          "ON CONFLICT (id) DO UPDATE SET filter = excluded.filter, level = excluded.level, by = excluded.by, " +
          "kinds = excluded.kinds",
      ).run(id, rule.type, filter, rule.level, now(), by, kinds);
      return id;
    },
    removeAiRule(id, _by, opts = {}) {
      const was = db.prepare("SELECT level FROM ai_rules WHERE id = ?").get(id) as
        | { level: AiLevel }
        | undefined;
      if (!was) throw new StoreError("not-found", `no rule ${id}`);
      if (was.level === "private" && !opts.unlock)
        throw new StoreError("locked", "a private rule: only an unlock removes it");
      db.prepare("DELETE FROM ai_rules WHERE id = ?").run(id);
    },
    zones() {
      const out: Record<TypeId, Zone> = {};
      for (const r of db.prepare("SELECT type, zone FROM zones").all())
        out[r.type as string] = r.zone as Zone;
      return out;
    },
    setZone(type, zone, by) {
      if (!(zone in ZONE_RANK)) throw new StoreError("invalid", `bad zone ${zone}`);
      if (!fresh().types[type]) throw new StoreError("not-found", `no type ${type}`);
      const was = db.prepare("SELECT zone FROM zones WHERE type = ?").get(type) as
        | { zone: Zone }
        | undefined;
      if (!was || ZONE_RANK[was.zone] < ZONE_RANK[zone])
        db.prepare(
          "INSERT INTO zones (type, zone, at, by) VALUES (?, ?, ?, ?) " +
            "ON CONFLICT (type) DO UPDATE SET zone = excluded.zone, at = excluded.at, by = excluded.by",
        ).run(type, zone, now(), by);
      const level = db.prepare("SELECT level FROM ai_access WHERE type = ?").get(type) as
        | { level: AiLevel }
        | undefined;
      if (LEVEL_RANK[level?.level ?? "visible"] < LEVEL_RANK[zone])
        db.prepare(
          "INSERT INTO ai_access (type, level, at, by) VALUES (?, ?, ?, ?) " +
            "ON CONFLICT (type) DO UPDATE SET level = excluded.level, at = excluded.at, by = excluded.by",
        ).run(type, zone, now(), by);
    },
    putFile: (data, mime) => files.put(data, mime),
    getFile: (sha256) => files.get(sha256),
    fileWriter: (mime, max) => files.writer(mime, max),
    fileChunks: (sha256) => files.chunks(sha256),
    fileInfo: (sha256) => files.info(sha256),
    files,
    history,
    setting(key) {
      const r = db.prepare("SELECT value FROM settings WHERE key = ?").get(key) as
        | { value: string }
        | undefined;
      return r?.value ?? null;
    },
    setSetting(key, value) {
      if (value === null) db.prepare("DELETE FROM settings WHERE key = ?").run(key);
      else
        db.prepare(
          "INSERT INTO settings (key, value, updated) VALUES (?, ?, ?) " +
            "ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated = excluded.updated",
        ).run(key, value, now());
    },
    setAiAccess(type, level, by, opts = {}) {
      if (!AI_LEVELS.includes(level)) throw new StoreError("invalid", `bad level ${level}`);
      if (!fresh().types[type]) throw new StoreError("not-found", `no type ${type}`);
      const was = db.prepare("SELECT level FROM ai_access WHERE type = ?").get(type) as
        | { level: AiLevel }
        | undefined;
      if (was?.level === "private" && level !== "private" && !opts.unlock)
        throw new StoreError("locked", `type ${type} is private: only an unlock lowers it`);
      db.prepare(
        "INSERT INTO ai_access (type, level, at, by) VALUES (?, ?, ?, ?) " +
          "ON CONFLICT (type) DO UPDATE SET level = excluded.level, at = excluded.at, by = excluded.by",
      ).run(type, level, now(), by);
    },
    log(q = {}) {
      const [where, value] =
        q.target !== undefined
          ? ["target = ?", q.target]
          : q.run !== undefined
            ? ["run = ?", q.run]
            : q.action !== undefined
              ? ["action = ?", q.action]
              : ["seq > ?", 0];
      return history.read(`WHERE ${where} ORDER BY seq`, [value]).map(logRow);
    },
    handOpsOnRun(run, from, to) {
      return history
        .read(
          `WHERE target IN (SELECT target FROM ops WHERE run = ?)
             AND run IS NULL AND actor = 'user' AND at > ? AND at <= ? ORDER BY seq`,
          [run, from, to],
        )
        .map(logRow);
    },
    handOps({ before, type, by, byPrefix, run, records, limit }) {
      // A page, or what Boni remembers, is written by code for the device that asked (apps/server/src/pages.ts,
      // memories.ts): that person's.
      const paged =
        "(o.actor = 'system' AND o.by = 'system' AND o.device IS NOT NULL AND e.type IN ('page', 'memory'))";
      // Older rows say who only by the actor and the device (`byOf`).
      // What an automation's run wrote is the automation's, whatever name its row keeps (DT-19).
      const who = `CASE WHEN r.automation IS NOT NULL THEN 'automation:' || r.automation WHEN ${paged} THEN 'user:' || o.device
        ELSE coalesce(o.by, CASE o.actor WHEN 'user' THEN 'user:' || coalesce(o.device, '?') ELSE o.actor END) END`;
      const hand = `(o.run IS NULL
        AND ((o.actor = 'user' AND (o.by IS NULL OR o.by LIKE 'user:%')) OR ${paged}))`;
      // What a record deleted for good had done to it says nothing any more: only that it was.
      const where = ["o.seq < ?", `NOT ${history.goneSql}`];
      const args: (string | number)[] = [before ?? Number.MAX_SAFE_INTEGER];
      const add = (sql: string, ...v: (string | number)[]) => {
        where.push(sql);
        args.push(...v);
      };
      if (records)
        // What an MCP call wrote is said by the call, through its run.
        add(
          `(${hand} OR (o.action IS NULL AND o.kind != 'schema'
             AND e.type IN (SELECT value FROM json_each(?))
             AND (o.run IS NULL OR NOT EXISTS (SELECT 1 FROM actions a WHERE a.run = o.run))))`,
          JSON.stringify(records),
        );
      else add(hand);
      if (type !== undefined)
        add(
          "(e.type = ? OR (o.kind = 'schema' AND o.target = ?) OR (o.kind = 'purge' AND json_extract(o.after, '$.type') = ?))",
          type,
          type,
          type,
        );
      if (by) add(`${who} = ?`, by);
      if (byPrefix) add(`substr(${who}, 1, ?) = ?`, byPrefix.length, byPrefix);
      if (run) add("o.run = ?", run);
      const rows = db
        .prepare(
          `SELECT o.seq, o.at, o.actor, o.device, o.run, o.by, o.kind, o.target, o.undoes,
             r.automation, CASE WHEN o.kind = 'schema' THEN json_extract(o.after, '$.op.op') END AS schema, ${hand} AS hand, EXISTS (SELECT 1 FROM ops u WHERE u.undoes = o.seq) AS undone,
             (SELECT min(l.seq) FROM ops l WHERE l.target = o.target AND l.seq > o.seq) AS next
           FROM ops o LEFT JOIN entities e ON e.id = o.target LEFT JOIN automation_runs r ON r.id = o.run
           WHERE ${where.join(" AND ")}
           ORDER BY o.seq DESC LIMIT ?`,
        )
        .all(...args, Math.max(1, Math.min(1000, Math.floor(limit)))) as Record<string, unknown>[];
      return rows.map((r) => {
        const { fields, body } = history.fieldsOf(r);
        return {
          ...opHead(r),
          ...(r.schema ? { schema: r.schema as string } : {}),
          hand: !!r.hand,
          by: r.automation
            ? `automation:${r.automation}`
            : r.hand && r.actor === "system"
              ? byOf("user", r.device as string)
              : opHead(r).by,
          fields,
          body,
          undone: !!r.undone,
          next: r.next === null ? null : Number(r.next),
        };
      });
    },
    typesOf(ids) {
      // One deleted for good was of the collection its last operation says.
      const rows = db
        .prepare(
          `SELECT id, type FROM entities WHERE id IN (SELECT value FROM json_each(?1))
           UNION ALL SELECT target, json_extract(after, '$.type') FROM ops
             WHERE target IN (SELECT value FROM json_each(?1)) AND kind = 'purge'`,
        )
        .all(JSON.stringify(ids)) as { id: string; type: string }[];
      return new Map(rows.map((r) => [r.id as EntityId, r.type as TypeId]));
    },
    logPage(afterSeq, limit) {
      return history
        .read("WHERE seq > ? ORDER BY seq LIMIT ?", [
          afterSeq,
          Math.max(1, Math.min(10_000, Math.floor(limit))),
        ])
        .map(logRow);
    },
    recentOps(limit, after) {
      const n = Math.max(1, Math.min(10_000, Math.floor(limit)));
      const head = "SELECT seq, at, actor, device, run, kind, target, undoes, by FROM ops";
      const rows =
        after === undefined
          ? db.prepare(`${head} ORDER BY seq DESC LIMIT ?`).all(n)
          : db.prepare(`${head} WHERE seq > ? ORDER BY seq LIMIT ?`).all(after, n);
      return rows.map(opHead);
    },
    readQuery(sql, params = []) {
      db.setAuthorizer((action, a1, a2) => {
        if (action === constants.SQLITE_SELECT) return constants.SQLITE_OK;
        // FTS5 reads its own shadow tables (entities_fts_data, _idx…) when a query uses entities_fts.
        if (action === constants.SQLITE_READ)
          return a1 && (READABLE.has(a1) || a1.startsWith("entities_fts_"))
            ? constants.SQLITE_OK
            : constants.SQLITE_DENY;
        // For a function the name is the second argument.
        if (action === constants.SQLITE_FUNCTION)
          return a2 === "load_extension" ? constants.SQLITE_DENY : constants.SQLITE_OK;
        // FTS5 asks for this read-only pragma to read its config; every other pragma stays refused.
        if (action === constants.SQLITE_PRAGMA)
          return a1 === "data_version" && a2 === null ? constants.SQLITE_OK : constants.SQLITE_DENY;
        return constants.SQLITE_DENY;
      });
      try {
        return db.prepare(sql).all(...params) as Record<string, unknown>[];
      } finally {
        db.setAuthorizer(null);
      }
    },
    copyTo(dest) {
      if (existsSync(dest)) throw new StoreError("invalid", `${dest} exists`);
      db.prepare("VACUUM INTO ?").run(dest);
      files.linkInto(filesDirOf(dest));
    },
    backupTo(dest, key, filesTo) {
      const tmp = path === ":memory:" ? `${dest}.tmp-${process.pid}` : copyingPath(path);
      const partial = `${dest}.partial`;
      const list = `${dest}.files`;
      rmSync(tmp, { force: true });
      const out: BackupFiles = { files: 0, added: 0, missing: 0 };
      try {
        db.prepare("VACUUM INTO ?").run(tmp);
        // The files the copy names whose bytes are on disk only, from the copy itself: what restoring it needs.
        const names: string[] = [];
        if (filesTo) {
          for (const { sha256 } of diskOnly(tmp)) {
            out.files++;
            const name = sealedName(key, sha256);
            names.push(name);
            const to = joinPath(filesTo, name);
            if (existsSync(to)) continue;
            const from = joinPath(files.dir, sha256.slice(0, 2), sha256);
            // Bytes that are not its hash's are not sealed as if they were: the check would find them out for ever.
            if (hashOnDisk(from)?.sha256 !== sha256) {
              out.missing++;
              continue;
            }
            mkdirSync(filesTo, { recursive: true, mode: 0o700 });
            sealFile(key, from, `${to}.partial`, `boni-file:${sha256}`);
            renameSync(`${to}.partial`, to);
            out.added++;
          }
        }
        sealFile(key, tmp, partial, "boni-backup");
        // Its list first, and only then its name (A-58): a copy cut at any point never looks done, and one that looks
        // done always has the list that keeps its files (`pruneBackupFiles`).
        if (filesTo) {
          writeFileSync(`${list}.partial`, names.join("\n"), { mode: 0o600, flush: true });
          renameSync(`${list}.partial`, list);
        }
        renameSync(partial, dest);
        if (filesTo && existsSync(filesTo)) syncDir(filesTo);
        syncDir(dirname(dest));
      } finally {
        for (const f of [tmp, partial, `${list}.partial`]) rmSync(f, { force: true });
      }
      return out;
    },
    bodyVersions: (id) =>
      history
        .read("WHERE target = ? AND kind IN ('create', 'update') ORDER BY seq", [id])
        .flatMap(({ row, content: { after } }) => {
          const said = (after?.entity ?? after ?? {}) as { body?: string | null };
          if (said.body === undefined) return [];
          const { by, at, seq } = opHead(row);
          return [{ text: said.body, by, at, seq }];
        }),
    ...changesOf(db, history, version),
    ...copyOf(db, version),
    journal: openJournal(db),
    observations,
    audit: openAudit(db, tx, history, readOnly, observations.storage),
    onClose: (fn) => {
      if (closing) return () => false;
      closers.add(fn);
      return () => closers.delete(fn);
    },
    close: () => {
      closing = true;
      const errors: unknown[] = [];
      for (const fn of [...closers]) {
        try {
          fn();
        } catch (e) {
          errors.push(e); // thrown below, once the database is closed
        }
      }
      closers.clear();
      db.close();
      files.close();
      if (errors.length === 1) throw errors[0];
      if (errors.length > 1) throw new AggregateError(errors, "store close: callbacks failed");
    },
  };
  return store;
}

/** A sealed file's name in a copy's files folder: keyed, so the folder does not tell which files the store has. */
const sealedName = (key: Buffer, sha256: string) =>
  createHmac("sha256", key).update(`boni-file:${sha256}`).digest("hex");

/** The files a database names whose bytes are not inside it (on disk only). */
function diskOnly(dbPath: string): { sha256: string }[] {
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    const cols = db.prepare("SELECT name FROM pragma_table_info('files')").all() as {
      name: string;
    }[];
    if (!cols.some((c) => c.name === "inside")) return [];
    return db.prepare("SELECT sha256 FROM files WHERE inside = 0 ORDER BY sha256").all() as {
      sha256: string;
    }[];
  } finally {
    db.close();
  }
}

/** The plain copy a store's sealed one is made from, and the one a sealed copy is opened at to check it, beside the store. */
export const copyingPath = (storePath: string) => `${storePath}.copying`;
export const checkingPath = (storePath: string) => `${storePath}.checking`;
/** The same for a copy made before a move (fileMoves.ts), which may be opened while the day's is being checked. */
export const beforePath = (storePath: string) => `${storePath}.before`;

/** Whether an error is the disk's own (full, read-only, not allowed): it says nothing of the copy that was being read. */
export const noRoom = (e: unknown): boolean => {
  const x = e as { code?: unknown; errcode?: unknown } | null;
  // Node's codes, and SQLite's SQLITE_FULL.
  return ["ENOSPC", "EDQUOT", "EROFS", "EACCES"].includes(String(x?.code)) || x?.errcode === 13;
};

/**
 * A sealed copy back into a database file, a megabyte at a time (`openFile`); nothing is written on a bad key. With
 * `filesFrom` (the folder `backupTo` sealed its files into), every file the copy names on disk is opened into the
 * restored store's folder (`filesDirOf(dest)`) and its hash checked, so the copy gives the whole store (DT-04). A file
 * that is not there or is damaged is listed in `missing` and the rest still come back (A-58); without `filesFrom`, all are.
 * The database gets its name last: one cut short (a full disk) leaves no store that looks finished, and is asked for again.
 */
export function restoreBackup(
  src: string,
  key: Buffer,
  dest: string,
  filesFrom?: string,
): { files: number; missing: string[] } {
  const restoring = `${dest}.restoring`;
  const out = { files: 0, missing: [] as string[] };
  try {
    openFile(key, src, restoring, "boni-backup");
    const dir = filesDirOf(dest);
    for (const { sha256 } of diskOnly(restoring)) {
      const to = joinPath(dir, sha256.slice(0, 2), sha256);
      const from = filesFrom ? joinPath(filesFrom, sealedName(key, sha256)) : null;
      if (hashOnDisk(to)?.sha256 === sha256) {
        out.files++;
        continue;
      }
      if (from && existsSync(from)) {
        mkdirSync(dirname(to), { recursive: true, mode: 0o700 });
        try {
          openFile(key, from, to, `boni-file:${sha256}`);
        } catch (e) {
          // A disk that cannot read this file is as a damaged one; any other refusal of the disk (full, not allowed) is
          // not the file's fault, and whoever restores has to hear it.
          const x = e as NodeJS.ErrnoException;
          if (x.syscall && x.code !== "EIO") throw e;
        }
      }
      if (hashOnDisk(to)?.sha256 === sha256) out.files++;
      else {
        rmSync(to, { force: true });
        out.missing.push(sha256);
      }
    }
    renameSync(restoring, dest);
    syncDir(dirname(dest));
  } finally {
    rmSync(restoring, { force: true });
  }
  return out;
}

/** What a sealed copy gives back, looked at without restoring it (`checkBackup`). */
export interface BackupCheck {
  records: number;
  /** Files it names whose bytes are in the copies' files folder, not inside it. */
  files: number;
  /** Of them, those that would not come back, by their sha256, and their path in that folder when a damaged one is there. */
  missing: { sha256: string; damaged: string | null }[];
}

/**
 * Opens a sealed copy the way a restore does, into `tmp` (removed at the end), and checks its database; it throws when it
 * does not open or does not check. Each of its files is opened and hashed too, with nothing of it written (once for all
 * the copies that name it, with the same `known`).
 */
export function checkBackup(
  src: string,
  key: Buffer,
  filesFrom: string,
  tmp: string,
  known: Map<string, boolean> = new Map(),
): BackupCheck {
  const whole = (from: string, sha256: string): boolean => {
    try {
      return sealedHash(key, from, `boni-file:${sha256}`) === sha256;
    } catch (e) {
      if (noRoom(e)) throw e; // not allowed to read it: that is not damage
      return false;
    }
  };
  try {
    openFile(key, src, tmp, "boni-backup");
    const db = new DatabaseSync(tmp, { readOnly: true });
    let records: number;
    try {
      const ok = (db.prepare("PRAGMA quick_check").get() as { quick_check: string }).quick_check;
      if (ok !== "ok") throw new Error(`the copy does not check: ${ok}`);
      records = Number((db.prepare("SELECT count(*) AS n FROM entities").get() as { n: number }).n);
    } finally {
      db.close();
    }
    const named = diskOnly(tmp);
    rmSync(tmp, { force: true });
    const out: BackupCheck = { records, files: named.length, missing: [] };
    for (const { sha256 } of named) {
      const from = joinPath(filesFrom, sealedName(key, sha256));
      const there = existsSync(from);
      const ok = there && (known.get(from) ?? whole(from, sha256));
      known.set(from, ok);
      if (!ok) out.missing.push({ sha256, damaged: there ? from : null });
    }
    return out;
  } finally {
    for (const f of [tmp, `${tmp}.partial`, `${tmp}-wal`, `${tmp}-shm`]) rmSync(f, { force: true });
  }
}

/**
 * Removes from a copies folder's files those no kept copy names (each copy's list is `<copy>.files`): run after the
 * copies themselves are pruned. A copy without its list may name any of them, so then nothing goes. Gives how many went.
 */
export function pruneBackupFiles(filesDir: string, copies: string[]): number {
  if (!existsSync(filesDir)) return 0;
  const kept = new Set<string>();
  for (const c of copies) {
    const list = `${c}.files`;
    if (!existsSync(list)) return 0;
    for (const n of readFileSync(list, "utf8").split("\n")) if (n) kept.add(n);
  }
  let n = 0;
  for (const name of readdirSync(filesDir)) {
    if (kept.has(name)) continue;
    rmSync(joinPath(filesDir, name), { force: true });
    n++;
  }
  return n;
}

/** The label of a whole entity: all its fields and body joined (null when nothing is set). */
export function entityLabel(e: StoredEntity): Label | null {
  const ls = Object.values(e.labels);
  return ls.length ? join(ls[0] as Label, ...ls.slice(1)) : null;
}
