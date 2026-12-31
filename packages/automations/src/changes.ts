/**
 * The triggers that hear his own data (docs/automatizaciones.md §5.9, AU-113, AU-117, phase F18): «Cuando cambia una
 * colección» and «Al subir un archivo». Their keys, what the row of each gives beside the collection's own fields, and
 * the limits of what a change may start. What starts them is the server's (apps/server changes.ts): the engine takes a
 * row and never looks for one.
 *
 * - **The row** is the saved one, with its origin, so a later step changes it without looking for it again (AU-04).
 *   «Cuando cambia una colección» adds what happened (`CHANGED`) and, with «Se modifica», what each field it watches held
 *   before (`beforeOf`); «Al subir un archivo», the file's kind and the text Boni read in it (`FILE_ROW`), from outside.
 *   A collection's own keys start with a letter, so none can be one of these.
 * - **A chain** counts the automations a change comes through, the first included: three at most, none of them twice
 *   (D-04). It is kept with the run each change starts, so it holds after a restart, a wait or «Reintentar».
 */

import type { CollectionShape, FieldShape } from "./effects.ts";
import type { Step } from "./format.ts";
import { isExpr, type ParamValue } from "./paramValue.ts";

export const CHANGE_TYPE = "change";
export const UPLOAD_TYPE = "upload";
/** Whether a step of this type starts by what changes in a collection. */
export const isChangeType = (type: string | undefined): boolean =>
  type === CHANGE_TYPE || type === UPLOAD_TYPE;

/** «Cuando cambia una colección»: which one, what happens in it, which fields, and «Solo estas filas». */
export const CHANGE_PARAMS = {
  collection: "collection",
  on: "on",
  fields: "fields",
  where: "where",
} as const;
export const CHANGE_ON = ["created", "updated", "trashed"] as const;
export type ChangeOn = (typeof CHANGE_ON)[number];
/** «Al subir un archivo»: the collection, and the kind of file. */
export const UPLOAD_PARAMS = { collection: "collection", kind: "kind" } as const;
export const FILE_KINDS = ["pdf", "image", "sheet", "text", "other"] as const;
export type FileKind = (typeof FILE_KINDS)[number];
export const ANY_KIND = "any";

/** What happened to the row, one of `CHANGE_ON`. */
export const CHANGED = "_change";
/** What a field held before it was changed. */
export const beforeOf = (field: string): string => `_before_${field}`;
/** What «Al subir un archivo» says of the file: its kind, and its text when Boni can read it. */
export const FILE_ROW = { kind: "_kind", text: "_text" } as const;

export const CHANGE_LIMITS = {
  /** Automations in a chain, the first included. */
  links: 3,
  /** Starts of one automation in a minute; the rest wait their turn. */
  perMinute: 10,
  /** Rows of one automation that wait their turn; past them, the ones that change are left out and it is said. */
  waiting: 100,
  /** A row's changes are one when none is further from the next than this; for a new row, while it is filled in. */
  quietMs: 3_000,
  newMs: 10_000,
  /** A row that never stops changing is not waited for longer than this. */
  longestMs: 60_000,
  /** How long a new row that is empty, or outside «Solo estas filas», goes on being new. */
  freshMs: 3_600_000,
} as const;

const SHEETS = /\.(csv|xlsx?|ods|numbers)$/i;
const TEXTS = /\.(txt|md|rtf|docx?|odt|html?)$/i;
/** The kind of a file, by its type and its name's end. */
export function fileKind(mime: string, name = ""): FileKind {
  if (mime.startsWith("image/")) return "image";
  if (mime === "application/pdf" || /\.pdf$/i.test(name)) return "pdf";
  if (SHEETS.test(name) || /csv|spreadsheet|ms-excel/.test(mime)) return "sheet";
  if (TEXTS.test(name) || mime.startsWith("text/") || /wordprocessing|msword/.test(mime))
    return "text";
  return "other";
}

/** What one of these triggers hears, as its parameters say it. */
export interface Watch {
  /** The trigger's step. */
  step: string;
  type: typeof CHANGE_TYPE | typeof UPLOAD_TYPE;
  collection: string;
  on: readonly ChangeOn[];
  /** The fields that count as a change; empty, any of them. */
  fields: readonly string[];
  /** «Solo estas filas», as a filter of the views. */
  where: readonly ParamValue[];
  /** The kind of file, or null for any. */
  kind: FileKind | null;
}

const text = (v: ParamValue | undefined) => (typeof v === "string" && v ? v : undefined);

/** The fields «Se modifica» looks at; empty when any does, and null when the trigger does not hear it. */
export function watchedFields(step: Step): readonly string[] | null {
  if (step.type !== CHANGE_TYPE || !heard(step).includes("updated")) return null;
  const rows = step.params[CHANGE_PARAMS.fields];
  return (Array.isArray(rows) ? rows : []).flatMap((r) => {
    const field = typeof r === "object" && r !== null && !Array.isArray(r) && !isExpr(r) && r.field;
    return typeof field === "string" && field ? [field] : [];
  });
}
/** What it hears: a new row when the step says nothing. */
function heard(step: Step): readonly ChangeOn[] {
  const on = step.params[CHANGE_PARAMS.on];
  if (on === undefined || on === null) return ["created"];
  return CHANGE_ON.filter((x) => Array.isArray(on) && on.includes(x));
}

/** What a step hears of the collections, or null: it is no such trigger, or it has no collection yet. */
export function watchOf(step: Step): Watch | null {
  const collection = text(step.params[CHANGE_PARAMS.collection]);
  if (!collection || !isChangeType(step.type)) return null;
  const where = step.params[CHANGE_PARAMS.where];
  const kind = FILE_KINDS.find((k) => k === step.params[UPLOAD_PARAMS.kind]);
  const change = step.type === CHANGE_TYPE;
  return {
    step: step.id,
    type: change ? CHANGE_TYPE : UPLOAD_TYPE,
    collection,
    on: change ? heard(step) : [],
    fields: watchedFields(step) ?? [],
    where: change && Array.isArray(where) ? where : [],
    kind: change ? null : (kind ?? null),
  };
}

/** The fields the trigger gives beside the collection's own; null for one that is no field of it. */
export function givenBeside(step: Step, shape: CollectionShape): Map<string, FieldShape | null> {
  if (step.type === UPLOAD_TYPE)
    return new Map(Object.values(FILE_ROW).map((k) => [k, null] as const));
  const out = new Map<string, FieldShape | null>([[CHANGED, null]]);
  const watched = watchedFields(step);
  if (watched)
    for (const f of shape.fields)
      if (!watched.length || watched.includes(f.key))
        out.set(beforeOf(f.key), { ...f, key: beforeOf(f.key) });
  return out;
}

/**
 * Whether a change that comes through `chain` (the automations before it, the first one first) may start `automation`:
 * never one of them again, and three at most.
 */
export const mayFollow = (chain: readonly string[], automation: string): boolean =>
  chain.length < CHANGE_LIMITS.links && !chain.includes(automation);
