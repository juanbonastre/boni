/**
 * A file the owner drops on Boni's window (docs/sistema.md §4.7, A-24): taken as it arrives, a part at a time, into his
 * store (never whole in memory: a file may be 1 GB and the server has 384 MB), and kept as a row of his files in a
 * folder by month, whether or not the message it was dropped on is sent. One added to a collection of files (its
 * «Nuevo», or dropped on its table) comes the same way and is a row of that collection, with the values it was asked with.
 */

import type { IncomingMessage } from "node:http";
import type { Entity } from "@boni/entities";
import { MAX_UPLOAD_BYTES, StoreError, type UserStore } from "@boni/store";
import { createRow, type DataRow, fileMade, freeFileName, ROW_ID, userTypes } from "./data.ts";
import { type FileState, fileState } from "./fileReading.ts";
import { filesType } from "./filesCollection.ts";
import { FILE_FIELD, FOLDER_FIELD, mimeOf } from "./paths.ts";
import { stillStands } from "./reply.ts";

/** The folder of the files dropped in a conversation, by month (as a mail's are under «correo/»). */
export const DROP_FOLDER = "conversación";

export interface Dropped {
  /** The row of his files the drop made. */
  id: string;
  name: string;
  type: string;
  mime: string;
  size: number;
  folder: string;
  /** What a reader will get of it, the chip's word. */
  state: FileState;
  /** The row's values, as `createRow` gives them: the table it was added to shows it with no other question. */
  values: DataRow["values"];
  updated: number;
}
/** The collection a file is added to, and the values its row starts with (JSON), as the upload's query says them. */
export interface DropPlace {
  into: string | null;
  values: string | null;
  /** The id its device gave its row, so that sent again it is kept once (`fileMade`); none from an app of before. */
  id?: string | null;
}
export type DropRefused = { status: number; error: string };

/** Whether a reader may be given the files of this collection: only when it is open to the AI whole (A-24). */
export function dropsReadable(store: UserStore, type: string): boolean {
  return (store.aiAccess()[type] ?? "visible") === "visible";
}

/** A name a file may have: one name, no folder, not hidden. */
export function dropName(raw: string | null): string | null {
  const name = (raw ?? "").trim();
  if (!name || name.length > 200 || /[/\\\0]/.test(name) || name.startsWith(".")) return null;
  return name;
}

/** The values of the query, an object of field ids; null when they are not one. */
function placeValues(raw: string | null): Record<string, unknown> | null {
  if (raw === null) return {};
  try {
    const v: unknown = JSON.parse(raw);
    return typeof v === "object" && v !== null && !Array.isArray(v)
      ? (v as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/**
 * Takes the request's body as the file `name`, streamed into the store; refused before anything is read when it
 * says it is bigger than the cap, and stopped (what came dropped) when it grows past it. Without a `place` it is a
 * file of the conversation, in the month's folder.
 */
export async function receiveDrop(
  store: UserStore,
  req: IncomingMessage,
  rawName: string | null,
  device: string | undefined,
  now: number,
  place: DropPlace = { into: null, values: null },
): Promise<Dropped | DropRefused> {
  const name = dropName(rawName);
  if (!name) return { status: 400, error: "bad-name" };
  const def =
    place.into === null ? filesType(store) : userTypes(store).find((t) => t.id === place.into);
  const holders = def?.fields.filter((f) => f.type === "file" && !f.archived) ?? [];
  const field = (holders.find((f) => f.id === FILE_FIELD) ?? holders[0])?.id;
  if (!def || !field)
    return place.into === null
      ? { status: 409, error: "no-files" }
      : { status: 400, error: "bad-into" };
  const given = placeValues(place.into === null ? null : place.values);
  if (!given) return { status: 400, error: "bad-values" };
  const own = place.id ?? undefined;
  if (own !== undefined && !ROW_ID.test(own)) return { status: 400, error: "bad-id" };
  const declared = Number(req.headers["content-length"]);
  if (Number.isFinite(declared) && declared > MAX_UPLOAD_BYTES)
    return { status: 413, error: "too-big" };
  const mime = mimeOf(name);
  const w = store.fileWriter(mime, MAX_UPLOAD_BYTES);
  try {
    for await (const chunk of req) w.write(chunk as Buffer);
  } catch (e) {
    w.abort();
    if (e instanceof StoreError && e.code === "too-big") return { status: 413, error: "too-big" };
    // The device went away mid-file: nothing of it is kept.
    if (req.destroyed || (e as { code?: string }).code === "ECONNRESET")
      return { status: 400, error: "aborted" };
    throw e;
  }
  if (!stillStands(req)) {
    w.abort();
    return { status: 401, error: "unauthorized" };
  }
  if (!w.size) {
    w.abort();
    return { status: 400, error: "empty" };
  }
  const size = w.size;
  const sha = w.finish();
  const made = own === undefined ? null : fileMade(store, own, sha, device);
  // One moved since to another collection is not in the one it is added to now.
  if (made === "taken" || (made && place.into !== null && made.type !== def.id))
    return { status: 409, error: "taken" };
  if (made) return answer(store, made, name, mime, size);
  const values =
    place.into === null
      ? { [FOLDER_FIELD]: `${DROP_FOLDER}/${new Date(now).toISOString().slice(0, 7)}` }
      : given;
  const unique = freeFileName(store, def, name, values[FOLDER_FIELD]);
  const row = createRow(
    store,
    def.id,
    { ...values, [def.titleField]: unique, [field]: sha },
    device,
    own,
  );
  return answer(store, { ...row, type: def.id }, unique, mime, size);
}

/** What the upload is answered: the file's row as it is, and what a reader will get of it. */
function answer(
  store: UserStore,
  row: Pick<Entity, "id" | "type" | "values" | "updated">,
  sentAs: string,
  mime: string,
  size: number,
): Dropped {
  const def = userTypes(store).find((t) => t.id === row.type);
  const name = String(row.values[def?.titleField ?? ""] ?? sentAs);
  const folder = row.values[FOLDER_FIELD];
  return {
    id: row.id,
    name,
    type: row.type,
    mime,
    size,
    folder: typeof folder === "string" ? folder : "",
    // A collection not open to the AI whole keeps the file; no reader is given it (files.read refuses it too).
    state: dropsReadable(store, row.type) ? fileState(name, mime, size) : "unreadable",
    values: row.values as DataRow["values"],
    updated: row.updated,
  };
}
