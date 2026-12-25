/**
 * Files dropped on Boni's window (docs/sistema.md §4.7, A-24): each goes up the moment it is dropped, its chip showing
 * how much has gone, and once the server has it, it is a chip of the draft like anything pointed at (a row of his
 * files, `{kind: "row"}`), with a word when a reader will not get its contents. One list per conversation, as drafts.
 * A file past the cap is never sent: its chip says so.
 *
 * The files added to a collection of files (its «Nuevo», or dropped on its table) go up the same way, by the
 * collection's id, each a row of it once the server has it; one that did not go in says why (`UploadWhy`).
 */
import type { DataRow, DataType, DataValue } from "./agent.ts";
import type { Heard } from "./fileSends.ts";
import type { Pointed } from "./pointing.ts";

/** The most a dropped file may weigh (the server's MAX_UPLOAD_BYTES; the desktop's uploads.cjs). */
export const MAX_DROP_BYTES = 1_000_000_000;

/** A file going up, or one that could not: "too-big" (refused here or by the server), "failed" (anything else). */
export interface Upload {
  key: string;
  name: string;
  size: number;
  sent: number;
  state: "uploading" | "too-big" | "failed";
  /** Why a file added to a collection did not go in. */
  why?: UploadWhy;
}
/**
 * Why a file did not go in: past the cap, empty, a name no file may have, not readable here (a folder, a file that
 * went), no connection, or the server said no.
 */
export type UploadWhy = "too-big" | "empty" | "bad-name" | "unreadable" | "offline" | "refused";
/** The uploads, by conversation id (`"new"` for the one not made yet, as drafts). */
export type Uploads = Readonly<Record<string, readonly Upload[]>>;

/** What a host answers to an upload: the server's answer, or why it never got one. */
export type UploadAnswer =
  | { status: number; body: string }
  | { error: "too-big" | "unreadable" | "bad-name" | "offline" };

const keyOf = (conversation: string | null) => conversation ?? "new";

/** The same empty list for every conversation without uploads (a selector must not make a new one each time). */
const NONE: readonly Upload[] = Object.freeze([]);
export const uploadsIn = (u: Uploads, conversation: string | null): readonly Upload[] =>
  u[keyOf(conversation)] ?? NONE;

/** The uploads with one conversation's changed; an empty list is none. */
export function withUploads(
  u: Uploads,
  conversation: string | null,
  change: (l: readonly Upload[]) => readonly Upload[],
): Uploads {
  const k = keyOf(conversation);
  const next = change(u[k] ?? []);
  const { [k]: _was, ...rest } = u;
  return next.length ? { ...rest, [k]: next } : rest;
}

/** A file just dropped: going up, or refused at once when it is past the cap or empty. */
export function dropped(key: string, file: { name: string; size: number }): Upload {
  return {
    key,
    name: file.name,
    size: file.size,
    sent: 0,
    state: file.size > MAX_DROP_BYTES ? "too-big" : file.size === 0 ? "failed" : "uploading",
  };
}

/** How much has gone, in whole percent (never 100 until the server has answered). */
export const percent = (u: Upload): number =>
  u.size ? Math.min(99, Math.floor((u.sent * 100) / u.size)) : 0;

/** A file's name as the upload's query: every character but letters, digits and `-_.` escaped (the shells allow these). */
export const queryName = (name: string): string =>
  encodeURIComponent(name).replace(
    /[!'()*~]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );

/** The field that is a row's own file (the server's FILE_FIELD). */
const FILE_FIELD = "f_boni_file";
/** Whether a collection keeps files as rows: its table takes those dropped on it. */
export const holdsFiles = (
  type: Pick<DataType, "system" | "readOnly" | "fields"> | undefined,
): boolean =>
  !!type && !type.system && !type.readOnly && type.fields.some((f) => f.id === FILE_FIELD);

/**
 * Whether all of its rows are files, so a new one is a file chosen: a folder brought whole keeps notes beside its
 * files, and there a new row is a note as ever. A row with neither a file nor a title says nothing (one left empty).
 */
export const rowsAreFiles = (titleField: string, rows: readonly DataRow[]): boolean =>
  rows.every((r) => !!r.values[FILE_FIELD] || !r.values[titleField]);

/** The collection a file is added to and the values its row starts with, as the end of the upload's path. */
export const uploadPlace = (type: string, values: Record<string, DataValue> = {}): string =>
  `&into=${queryName(type)}${
    Object.keys(values).length ? `&values=${queryName(JSON.stringify(values))}` : ""
  }`;

/** The end of the upload's path with the id its row will have (`fileSends.ts`), after the collection's, if any. */
export const withId = (place: string, id: string): string => `${place}&id=${id}`;

/** What an upload's answer says of the file it sent (`fileSends.ts`). */
export function uploadHeard(a: UploadAnswer): Heard {
  if ("error" in a) return "unsure";
  try {
    const x = JSON.parse(a.body) as { id?: unknown; error?: unknown } | null;
    if (a.status === 200 && typeof x?.id === "string") return "kept";
    if (a.status === 409 && x?.error === "taken") return "taken";
  } catch {
    // Not the server's answer (a proxy's page).
  }
  return "unsure";
}

/**
 * The path the browser's upload goes to, or null when the name is not one a file may have (as the server says);
 * `place`: the collection it is added to (`uploadPlace`) and its row's id (`withId`).
 */
export function uploadPath(name: string, place = ""): string | null {
  const n = name.trim();
  if (!n || n.length > 200 || /[/\\\0]/.test(n) || n.startsWith(".")) return null;
  return `api/data/files/upload?name=${queryName(n)}${place}`;
}

/** A file about to be added to a collection: going up, or refused at once with why. */
export function added(key: string, file: { name: string; size: number }): Upload {
  const u = dropped(key, file);
  if (u.state === "too-big") return { ...u, why: "too-big" };
  if (u.state === "failed") return { ...u, why: "empty" };
  return u;
}

/** What adding a file to a collection ended in: its row there, or why it did not go in. */
export function addedEnd(a: UploadAnswer): { row: DataRow } | { why: UploadWhy } {
  if ("error" in a) return { why: a.error };
  let x: Record<string, unknown> | null = null;
  try {
    x = JSON.parse(a.body) as Record<string, unknown> | null;
  } catch {
    // Not the server's answer (a proxy's page): refused, below.
  }
  if (a.status === 413) return { why: "too-big" };
  if (a.status !== 200)
    return { why: x?.error === "empty" || x?.error === "bad-name" ? x.error : "refused" };
  if (typeof x?.id !== "string" || typeof x.values !== "object" || !x.values)
    return { why: "refused" };
  return {
    row: {
      id: x.id,
      values: x.values as DataRow["values"],
      updated: Number(x.updated) || 0,
    },
  };
}

/** What an upload ended in: the chip of the draft (the row the server made), or the word of a failed one. */
export function uploadEnd(a: UploadAnswer): { chip: Pointed } | { state: "too-big" | "failed" } {
  if ("error" in a) return { state: a.error === "too-big" ? "too-big" : "failed" };
  if (a.status === 413) return { state: "too-big" };
  if (a.status !== 200) return { state: "failed" };
  let x: unknown;
  try {
    x = JSON.parse(a.body);
  } catch {
    return { state: "failed" };
  }
  const r = x as { id?: unknown; name?: unknown; state?: unknown } | null;
  if (!r || typeof r.id !== "string" || !r.id || r.id.length > 80 || typeof r.name !== "string")
    return { state: "failed" };
  const word = r.state === "too-big" || r.state === "unreadable" ? r.state : undefined;
  return {
    chip: {
      ref: { kind: "row", id: r.id },
      title: r.name.slice(0, 120),
      ...(word ? { file: word } : { file: "read" }),
    },
  };
}
