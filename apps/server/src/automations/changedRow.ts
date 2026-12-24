/**
 * The row «Cuando cambia una colección» and «Al subir un archivo» give (docs/automatizaciones.md §5.9, AU-113, AU-117):
 * the saved row as it is when its run's turn comes, what each field held before, and the text of the file. A run keeps
 * only which row and which changes (`ChangeStart`), so the values are read here, for the run, for «Reintentar» and for
 * «Probar» alike. A file that imports none of the runs' (runs.ts uses it, and changes.ts, which starts them).
 */
import { codeLabel } from "@boni/agent";
import {
  type Automation,
  beforeOf,
  type Cell,
  CHANGED,
  type ChangeOn,
  Denied,
  FILE_ROW,
  type FieldLabel,
  type FileKind,
  fileKind,
  isChangeType,
  type RunInput,
  type Step,
  UPLOAD_TYPE,
  type Watch,
  watchedFields,
  watchOf,
} from "@boni/automations";
import { type FieldDef, join, type Label, label, type TypeDef } from "@boni/entities";
import { reaches, type StoredEntity, type UserStore } from "@boni/store";
import { type FilterItem, filterRulesOf } from "@boni/views";
import { READ_MAX, readFile } from "../fileReading.ts";
import { actorOfAutomation, type ChangeStart } from "./calls.ts";
import { closedLabel } from "./closed.ts";
import { storeCollections } from "./collections.ts";

type Given = RunInput["fields"];
const OWN = codeLabel("change");

/** Reads the collections for a trigger: it writes nothing, so it needs no hand. */
export const readsFor = (store: UserStore, zone: string) =>
  storeCollections(store, { actor: "user", device: null, zone, own: OWN });

/** A collection's definition by its key, when an automation may reach it. */
export const typeOfKey = (store: UserStore, key: string): TypeDef | undefined =>
  Object.values(store.schema().types).find((t) => t.key === key && !t.archived && !t.system);

export const liveFields = (t: TypeDef): FieldDef[] => t.fields.filter((f) => !f.archived);

/**
 * Whether a record is one a trigger hears. One whose filter goes by a field its automation may not know of (§6.5) hears
 * none: that field left out, it would hear them all.
 */
export function passesOf(store: UserStore, w: Watch, zone: string): (e: StoredEntity) => boolean {
  try {
    return readsFor(store, zone).meets(w.collection, w.where as unknown as FilterItem[]);
  } catch (e) {
    if (e instanceof Denied) return () => false;
    throw e;
  }
}

/** What a field held before a change, with its label; null when nothing, or when the history no longer says. */
export function heldBefore(
  store: UserStore,
  seq: number,
  field: string,
): { value: Cell; label: Label | null } {
  const op = store.logPage(seq - 1, 1)[0];
  const was = op?.seq === seq ? (op.before as Partial<Record<"values" | "labels", object>>) : null;
  const of = (part: object | undefined) => (part as Record<string, unknown> | undefined)?.[field];
  return {
    value: (of(was?.values) ?? null) as Cell,
    label: (of(was?.labels) ?? null) as Label | null,
  };
}

/** The new file a record has in one of these fields (all its files, with none), of the kind asked for. */
export function fileIn(
  store: UserStore,
  t: TypeDef,
  e: StoredEntity,
  kind: FileKind | null,
  fields?: ReadonlySet<string>,
): { field: string; sha: string; kind: FileKind; mime: string; size: number; name: string } | null {
  const name = String(e.entity.values[t.titleField] ?? "");
  for (const f of liveFields(t)) {
    const sha = e.entity.values[f.id];
    if (f.type !== "file" || typeof sha !== "string" || (fields && !fields.has(f.id))) continue;
    const info = store.fileInfo(sha);
    if (!info) continue;
    const is = fileKind(info.mime, name);
    if (!kind || kind === is)
      return { field: f.id, sha, kind: is, mime: info.mime, size: info.size, name };
  }
  return null;
}

/** The text Boni reads in a file; null when there is none, or it is too big. */
function textIn(store: UserStore, f: { sha: string; mime: string; size: number; name: string }) {
  const data = f.size <= READ_MAX ? store.getFile(f.sha)?.data : undefined;
  return (data && readFile(f.name, f.mime, data).text) || null;
}

/**
 * The row a change gives `step`, as it is now; null when it is no longer there: of another collection, deleted for good,
 * or in the trash, when that is not what happened to it.
 */
export function changedRow(
  store: UserStore,
  step: Step,
  start: Pick<ChangeStart, "collection" | "row" | "what" | "was" | "decided">,
  zone: string,
): Given | null {
  const e = store.get(start.row);
  const row = e && readsFor(store, zone).rowOf(e);
  if (!e || row?.origin.collection !== start.collection) return null;
  if (e.entity.deleted !== undefined && start.what !== "trashed") return null;
  const t = store.schema().types[e.entity.type] as TypeDef;
  const byId = new Map(liveFields(t).map((f) => [f.id, f.key]));
  const json: Record<string, Cell> = { ...row.json };
  const fields: Record<string, FieldLabel> = { ...row.fields };
  const labelOf = (key: string) => fields[key]?.label ?? row.label;
  const decided = start.decided.flatMap((id) => byId.get(id) ?? []).map(labelOf);
  if (step.type === UPLOAD_TYPE) {
    const file = fileIn(store, t, e, null, new Set(Object.keys(start.was)));
    json[FILE_ROW.kind] = file?.kind ?? null;
    json[FILE_ROW.text] = file ? textIn(store, file) : null;
    fields[FILE_ROW.kind] = { label: OWN, derived: false };
    // What a file says is from outside, whoever uploaded it (AU-117), and as private as its row.
    const { sensitivity } = row.label;
    const outside = label("external", sensitivity === "public" ? "personal" : sensitivity, [
      ...(file ? [{ kind: "file" as const, id: file.sha }] : []),
    ]);
    fields[FILE_ROW.text] = { label: join(row.label, outside), derived: false };
  } else {
    json[CHANGED] = start.what;
    fields[CHANGED] = { label: OWN, derived: false };
    const watched = watchedFields(step);
    for (const [id, key] of byId) {
      if (!watched || (watched.length && !watched.includes(key))) continue;
      const seq = start.what === "updated" ? start.was[id] : undefined;
      // One that was not changed held what it holds.
      const was =
        seq === undefined
          ? { value: start.what === "updated" ? (row.json[key] ?? null) : null, label: null }
          : heldBefore(store, seq, id);
      const own = was.label ?? labelOf(key);
      json[beforeOf(key)] = was.value;
      fields[beforeOf(key)] = {
        label: labelOf(key).noModel ? closedLabel(own) : own,
        derived: false,
      };
    }
  }
  return {
    json,
    label: row.label,
    fields,
    // In the trash it is no row a step may change.
    ...(e.entity.deleted === undefined ? { origin: row.origin } : {}),
    path: decided.length ? join(decided[0] as Label, ...decided.slice(1)) : null,
  };
}

/** The ids of the fields «Solo estas filas» names. */
export function filterFields(t: TypeDef, where: Watch["where"]): string[] {
  const named = filterRulesOf(where as unknown as FilterItem[]).map((r) => r.field);
  return liveFields(t)
    .filter((f) => named.includes(f.key))
    .map((f) => f.id);
}

/** The latest change of a row in one of the watched fields, as a start says it: what «Probar» compares with. */
function lastChange(store: UserStore, row: string, fields: ReadonlySet<string>) {
  for (const c of store.log({ target: row }).reverse()) {
    if (c.kind !== "update") continue;
    const changed = Object.keys((c.after as { values?: object } | null)?.values ?? {});
    const mine = changed.filter((f) => fields.has(f));
    if (mine.length) return Object.fromEntries(mine.map((f) => [f, c.seq]));
  }
  return {};
}

/**
 * What `trigger` of `a` is tried with, when it is one of these; null for any other. The row the screen chose (`id`), else
 * the latest that it would hear, else one with nothing in it.
 */
export function changeTestRow(
  store: UserStore,
  a: Automation,
  trigger: string,
  given: Record<string, unknown>,
  { zone, as = [] }: { zone: string; as?: readonly string[] },
): Given | null {
  const step = a.steps.find((s) => s.id === trigger);
  if (!step || !isChangeType(step.type)) return null;
  const watch = watchOf(step);
  const t = watch && typeOfKey(store, watch.collection);
  const actors = [actorOfAutomation(a.id), ...as];
  if (!watch || !t || !reaches(store.access.granted(actors, t.id), "read"))
    return { json: {}, label: OWN };
  const passes = passesOf(store, watch, zone);
  const hears = (e: StoredEntity) =>
    watch.type === UPLOAD_TYPE ? !!fileIn(store, t, e, watch.kind) : passes(e);
  const chosen = typeof given.id === "string" ? store.get(given.id) : null;
  const e =
    chosen?.entity.type === t.id && chosen.entity.deleted === undefined
      ? chosen
      : store
          .list(t.id, { body: false })
          .sort((x, y) => y.entity.updated - x.entity.updated)
          .find(hears);
  const watched = watchedFields(step);
  const live = liveFields(t);
  if (!e) {
    const none = [
      ...live.map((f) => f.key),
      ...(watch.type === UPLOAD_TYPE ? Object.values(FILE_ROW) : []),
      ...(watched
        ? live.map((f) => f.key).filter((k) => !watched.length || watched.includes(k))
        : []
      ).map(beforeOf),
    ];
    return {
      json: {
        ...Object.fromEntries(none.map((k) => [k, null])),
        ...(watch.type === UPLOAD_TYPE ? {} : { [CHANGED]: watch.on[0] ?? "created" }),
      },
      label: OWN,
    };
  }
  const what: ChangeStart["what"] =
    watch.type === UPLOAD_TYPE ? "file" : ((watch.on[0] ?? "created") as ChangeOn);
  const ids = new Set(
    live.filter((f) => !watched?.length || watched.includes(f.key)).map((f) => f.id),
  );
  const file = watch.type === UPLOAD_TYPE ? fileIn(store, t, e, watch.kind) : null;
  return changedRow(
    store,
    step,
    {
      collection: t.key,
      row: e.entity.id,
      what,
      was: file
        ? { [file.field]: 0 }
        : what === "updated"
          ? lastChange(store, e.entity.id, ids)
          : {},
      decided: filterFields(t, watch.where),
    },
    zone,
  );
}
