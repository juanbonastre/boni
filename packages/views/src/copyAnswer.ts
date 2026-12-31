/**
 * What `GET /api/data/copy` answers (docs/datos.md §11.4, DT-43 and DT-44): made by the server, read by the apps that
 * keep a copy of the collections to open and search them without network.
 */
import type { TypeDef, Value } from "@boni/entities";

/** A record as a copy keeps it. */
export interface CopyRow {
  id: string;
  type: string;
  values: Record<string, Value>;
  body?: string;
  created: number;
  updated: number;
  version: number;
}

export interface CopyTitle {
  type: string;
  title: string;
  /** It is in the trash. */
  trashed?: true;
}

/** The names, columns, views and tree: what changes without a change of any record. `T`: a collection as the app has it. */
export interface CopyNames<T = unknown> {
  /** The collections, as «GET /api/data/types» says them, without their counts. */
  types: T[];
  /** Their definitions (the pages' too), for what is worked out over the records. */
  defs: readonly TypeDef[];
  /** Those whose notes show in the tree. */
  notes: string[];
  /** The zone the server counts the days in. */
  zone: string;
  /** His external calendars, by name: their events are not in the copy, and what searches it says so (task 386). */
  external?: readonly string[];
}

export interface CopyAnswer<T = unknown> {
  /** Until which change this answer brings the device, and the print of that change. */
  version: number;
  mark: string;
  /** The number the device said is of another history: what it has is thrown away. */
  reset?: true;
  /** Each collection the device may read, with its mark: what is not here leaves the copy, and with another mark is asked whole. */
  scope: Record<string, string>;
  /** The collections it may read that were deleted: of their rows, in the trash, only how they are called stays. */
  deleted?: string[];
  /** The print of `names`, which come only when it is not the one the device said. */
  look: string;
  names?: CopyNames<T>;
  /** What this server does with what was written without network (part 2 of D7). */
  can: string[];
  /** How much the collection asked whole takes: with its first part. */
  size?: { records: number; bytes: number };
  rows: CopyRow[];
  /** How the records of collections the device does not keep, or in the trash, are called, with their collection. */
  titles: Record<string, CopyTitle>;
  /** What is not in the copy any more, or never was. */
  gone: string[];
  /** There is more: of a collection whole, the last record given; of what changed, that the number is not the last. */
  next: string | null;
}
