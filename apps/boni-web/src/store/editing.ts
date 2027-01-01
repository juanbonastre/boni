/**
 * What is being written in the open page or row: the steps of its history, the saves under way and where the caret
 * is.
 */

import { isTextBlock, type MarkdownSource } from "@boni/views";
import {
  type DataRow,
  type DataType,
  type DataValue,
  isGone,
  type Page,
  type PageInfo,
} from "../core/agent.ts";
import { mayHaveArrived, OfflineError } from "../core/api.ts";
import type { EditKind } from "../core/undoStep.ts";
import { overPage } from "../core/unsent.ts";
import { offlineCopy } from "./connection.ts";
import { madeHere, neverSent } from "./kept.ts";
import {
  type Block,
  get,
  type PageStep,
  type PutSlash,
  type Quick,
  type State,
  set,
  unsent,
} from "./state.ts";

/** A new block's id (closed spec: letters, digits, - and _). */
export const blockId = () => Math.random().toString(36).slice(2, 10);

/** A page made here as the device shows it until the server has it: what was kept of it. */
export function madePage(id: string): Page {
  const w = unsent.find((x) => x.kind === "new-page" && x.id === id);
  return overPage(
    {
      id,
      title: "",
      icon: "",
      parent: w?.kind === "new-page" ? w.parent : null,
      position: Number.MAX_SAFE_INTEGER,
      spec: { version: 1, blocks: [] },
    },
    unsent,
  );
}

/** The pages' list with those made here that the server has not made yet, last (task 109). */
export function withMade<P extends PageInfo>(list: P[]): (P | Page)[] {
  const mine = unsent.filter((w) => w.kind === "new-page" && !list.some((p) => p.id === w.id));
  return mine.length ? [...list, ...mine.map((w) => madePage(w.id))] : list;
}
export let putSlash: PutSlash | null = null;
export const setPutSlash = (to: PutSlash | null) => {
  putSlash = to;
};
/** The blocks without that «/», and without its line when it was made for it; what was typed after it stays. */
export function withoutPut(blocks: Block[]): Block[] {
  const put = putSlash;
  const b = blocks.find((x) => x.id === put?.id);
  if (!put || !b || !isTextBlock(b) || !b.text.startsWith("/")) return blocks;
  const text = b.text.slice(1);
  if (text || put.blocks.some((x) => x.id === b.id))
    return blocks.map((x) => (x === b ? { ...b, text } : x));
  return blocks.filter((x) => x !== b);
}

/** The saves of each row on their way, by row: each says whether the server took it. */
export const rowSaves = new Map<string, Set<Promise<boolean>>>();
interface PageHistory {
  past: PageStep[];
  future: PageStep[];
  typing: string;
  kind: EditKind;
  at: number;
}
export const NO_STEPS = (): PageHistory => ({
  past: [],
  future: [],
  typing: "",
  kind: "other",
  at: 0,
});
/** The steps of each document, by its id: the open one's, and those of a row beside it. */
export const histories = new Map<string, PageHistory>();
/** The steps of the document being edited; none before its first change. */
export const historyNow = (): PageHistory => histories.get(editing()?.id ?? "") ?? NO_STEPS();

/** The steps of page `id` go: they are versions without what changed elsewhere. The next change starts them again. */
export function forgetHistory(id: string) {
  histories.delete(id);
}

/** Something restored (or deleted) that another tab or device restored already: it is where it was asked to be. */
export const broughtBack = <R>(asking: Promise<R>) =>
  asking.catch((e): undefined => {
    if (!isGone(e)) throw e;
  });
export const quickWrites = new Map<
  string,
  { quick: Quick; saved: Quick; sent: Promise<unknown> }
>();
export const withQuicks = (types: DataType[]) =>
  quickWrites.size
    ? types.map((d) => {
        const w = quickWrites.get(d.id);
        return w ? { ...d, quick: w.quick } : d;
      })
    : types;
/** The name of the last deletion of each row from here (D-119): what «Deshacer» takes back. */
export const dropNames = new Map<string, string>();
/** The deletion of a row (`removeRow`), called `entry`, waits on this device; `no`: why it did not go now, if it was sent. */
export async function removeLater(
  type: string,
  id: string,
  entry: string,
  no: unknown,
): Promise<void> {
  dropNames.set(id, entry);
  const made = madeHere.row(id);
  const at = (await offlineCopy.point(id)) ?? (made ? { seen: 0, mark: "", own: [] } : null);
  const what = { type: made?.type ?? type, title: titleHere(type, id), entry };
  if (!at || !madeHere.delete(id, what, at)) throw no ?? new OfflineError("not kept");
  // The server may have it: «Deshacer» has to ask it for the row back.
  if (mayHaveArrived(no)) madeHere.wasSent(id);
  // Answered while that was being read: a change of this device's all the same.
  void offlineCopy.point(id).then((now) => now && madeHere.own(id, now.own));
  if (made) neverSent.set(id, made);
}

/** The title of row `id` where this device has it: open, in its collection or in a page's table. */
export function titleHere(type: string, id: string): string {
  const { row, rows, tables, dataTypes } = get();
  const at =
    (row?.id === id ? row : null) ??
    rows[type]?.rows.find((r) => r.id === id) ??
    Object.values(tables)
      .find((x) => x.type === type && x.rows.some((r) => r.id === id))
      ?.rows.find((r) => r.id === id);
  const field = dataTypes?.find((x) => x.id === type)?.titleField;
  const title = field ? at?.values[field] : null;
  return typeof title === "string" ? title.trim() : "";
}
/** A row's values that say something. */
export const filled = (values: DataRow["values"]) =>
  Object.fromEntries(
    Object.entries(values).filter(
      ([, v]) => v !== null && v !== "" && !(Array.isArray(v) && !v.length),
    ),
  );

/** Of when each row opened in this window is, as the server last gave it. */
export const rowSeen = new Map<string, number>();
export const seenRow = (got: DataRow) => void rowSeen.set(got.id, got.updated);

/** The last reading of each row being opened: pressed one after another, one that answers late is not the row's now. */
export const rowReads = new Map<string, number>();
/** The open row shows what a change in it, or in its table, writes beside the changed value (an end with its start). */
export function openRowTakes(id: string, values: Record<string, DataValue>) {
  patchOpenRow(id, (row) => ({ ...row, values: { ...row.values, ...values } }));
}
/** Row `id` as it is open, as a page or beside its table; null when it is not. */
export const openedRow = (id: string): DataRow | null => {
  const { row, side } = get();
  return row?.id === id ? row : side?.row?.id === id ? side.row : null;
};
export function patchOpenRow(id: string, patch: (row: DataRow) => DataRow) {
  const { row, side } = get();
  if (row?.id === id) set({ row: patch(row) });
  if (side?.row?.id === id) set({ side: { ...side, row: patch(side.row) } });
}
/** The text of each open row as it was read, by its document's id: what its blocks are written over. */
export const rowSources = new Map<string, MarkdownSource>();

/** The document of the main area: the open row's text on a row, else the open page. */
export const mainDoc = (s: State): Page | null => (s.view.kind === "row" ? s.rowDoc : s.page);
/** The document being edited, as it is now (the text editor writes its blocks into it, TextRun.tsx). */
export const editingDoc = (): Page | null => {
  const s = get();
  return s.inSide ? (s.side?.doc ?? null) : mainDoc(s);
};
export const editing = editingDoc;
/** Whether document `id` is the side panel's (true) or the main area's (false); null when it is not on the screen. */
export function docSlot(id: string): boolean | null {
  const s = get();
  return s.side?.doc?.id === id ? true : mainDoc(s)?.id === id ? false : null;
}
/** The document written in from now on: the side panel's, or the main area's. */
export function writeInSide(inSide: boolean) {
  if (get().inSide !== inSide && (!inSide || get().side)) set({ inSide });
}
/** `run` with document `id` as the one being edited, whichever is being written in; null when it is not on the screen. */
export function inDoc<R>(id: string, run: (doc: Page) => R): R | null {
  const slot = docSlot(id);
  if (slot === null) return null;
  const was = get().inSide;
  writeInSide(slot);
  try {
    return run(editing() as Page);
  } finally {
    writeInSide(was);
  }
}

// The text of the open row is sent after a pause in typing, and before leaving it.
export let bodyTimer: ReturnType<typeof setTimeout> | null = null;
export const setBodyTimer = (to: ReturnType<typeof setTimeout> | null) => {
  bodyTimer = to;
};
/**
 * What is to be sent of each row, by its id: its blocks as they are now. Their Markdown is written only when they are
 * sent, never on every key: a long note is not written whole as each letter is typed (A-15).
 */
export const bodiesPending = new Map<string, readonly Block[]>();
/** What is being sent of each row right now. */
export const bodySends = new Map<string, Promise<boolean>>();
/** The open rows whose text the server has newer, not put on the screen because he was writing: their collections. */
export const heldBack = new Map<string, string>();
/** The collections on the screen (a page may show one several times), and the version each one's rows were read at. */
export const watched = new Map<string, number>();
export const readVersions = new Map<string, number>();
/** The names of automations those rows' columns say, as the server marks them (task 335). */
export const readNames = new Map<string, number>();

/** A collection's rows were read at `version`; with two reads (a page's two tables), the older one counts. */
export function readAt(type: string, version: number | undefined, names: number | undefined) {
  if (version !== undefined)
    readVersions.set(type, Math.min(readVersions.get(type) ?? version, version));
  if (names !== undefined) readNames.set(type, Math.min(readNames.get(type) ?? names, names));
}

/** A cell is being written in: nothing moves under it, what changed comes once it is left. */
export const typingInCell = () => document.activeElement?.matches(".db-input") ?? false;

/** The person is in the text of a page or a note, or in its title. */
export const typingInText = () => !!document.activeElement?.closest(".ProseMirror, .doc-title");
/** What replaces the device's copy under a cell being written in waits until it is left (DT-52). */
export async function cellLeft() {
  while (typingInCell()) await new Promise((done) => setTimeout(done, 200));
}
