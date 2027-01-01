/**
 * Two texts of one note joined when another device wrote it too.
 */

import { MAX_LONGTEXT } from "@boni/entities";
import { readMarkdown, textMark } from "@boni/views";
import { mergeNote, type NoteMerged } from "../core/noteMerge.ts";
import {
  type BodyMade,
  lateOf,
  type RowWrite,
  rowWrite,
  type UnsentWrite,
} from "../core/unsent.ts";
import { agent } from "./connection.ts";
import {
  blockId,
  bodiesPending,
  docSlot,
  forgetHistory,
  patchOpenRow,
  rowSources,
  withoutPut,
} from "./editing.ts";
import { keepUnsent, lastSent, noteIs, noteMade, unsentKept } from "./kept.ts";
import { type Block, countText, get, set, setUnsent, unsent } from "./state.ts";
import { toast } from "./toasts.ts";

/** What the text of note `id` is made on, here and in its kept write, once something is learnt of it. */
export function madeOn(id: string, next: (made: BodyMade) => BodyMade) {
  const known = noteMade.get(id);
  if (known) noteMade.set(id, next(known));
  setUnsent(
    unsent.map((x) =>
      x.kind === "row" && x.id === id && x.bodyMade ? { ...x, bodyMade: next(x.bodyMade) } : x,
    ),
  );
}

/** The answer to a text of `w` sent in `turn` is about one of before: a newer one of the same note left after it. */
export const olderText = (w: UnsentWrite, turn: number) => lastSent.get(`${w.path} body`) !== turn;

/**
 * The server took the text of `w`, sent in `turn`: what is written from now on is made on it, and on none of before
 * (one that another window puts back is that window's change, not to be written over: task 248).
 */
export function bodyTaken(w: UnsentWrite, turn: number) {
  joinTries.delete(w.id);
  if (w.kind !== "row" || w.body === undefined || olderText(w, turn)) return;
  const base = w.body;
  madeOn(w.id, () => ({ base, was: [textMark(base)] }));
}

/** The notes whose text, joined, does not fit: what is kept of them is not sent until the person makes it fit. */
export const longJoined = new Set<string>();
/** How many times in a row each note's text was joined and refused again. */
export const joinTries = new Map<string, number>();
export const JOIN_TRIES = 5;

/** What is open of note `id`, in the main area or beside it. */
export function openNote(id: string) {
  const slot = docSlot(`row:${id}`);
  const s = get();
  const doc = slot === null ? null : slot ? (s.side?.doc ?? null) : s.rowDoc;
  return doc && { beside: !!slot, doc };
}

/** A note's blocks as they are written here: on the screen, waiting for their pause, or `body`, its kept text. */
function noteHere(id: string, body: string): readonly Block[] {
  const open = openNote(id);
  const mine =
    (open && withoutPut([...open.doc.spec.blocks])) ??
    bodiesPending.get(id) ??
    readMarkdown(body).blocks;
  // What waited for its pause is in it: sent with it, never again over it.
  bodiesPending.delete(id);
  return mine;
}

/** The joined text of note `id` where it is open, and said. */
export function showJoined(id: string, r: NoteMerged) {
  const open = openNote(id);
  if (open) {
    rowSources.set(`row:${id}`, r.source);
    // Undo would bring back a version without the other text: its steps start again here.
    if (r.merged) forgetHistory(`row:${id}`);
    const doc = { ...open.doc, spec: { ...open.doc.spec, blocks: r.blocks } };
    if (open.beside) set((now) => (now.side ? { side: { ...now.side, doc } } : {}));
    else set({ rowDoc: doc });
    patchOpenRow(id, (row) => ({ ...row, body: r.text }));
  }
  if (r.merged) toast(get().t("note.merged"));
}

/**
 * The server refused a note's text because it changed elsewhere since it was read (task 245; the last one to save won,
 * in silence): `theirs`, the text it has, and what is written here are joined (core/noteMerge.ts), shown, said and sent.
 * Too long together for a note, the text stays here, said on the note, until it fits (`longNotes`), and what was written
 * here stays on the device, to be joined again if this window goes (`"held"`, `longJoined`). Null when there is nothing to join (it was already), or when it was
 * refused time after time.
 */
export function joinNote(id: string, theirs: string): UnsentWrite | "held" | null {
  const w = unsent.find((x): x is RowWrite => x.kind === "row" && x.id === id);
  if (w?.body === undefined || !w.bodyMade) return null;
  // Answered to a request older than one that joined it.
  if (w.bodyMade.was.includes(textMark(theirs))) return null;
  const tries = (joinTries.get(id) ?? 0) + 1;
  joinTries.set(id, tries);
  if (tries > JOIN_TRIES) return null;
  const { base, own } = w.bodyMade;
  const r = mergeNote(base, noteHere(id, w.body), theirs, blockId, own);
  noteIs(id, theirs);
  const long = r.text.length > MAX_LONGTEXT;
  const next = rowWrite(id, w.values, r.text, Date.now(), w.was, noteMade.get(id));
  const made = { ...next, ...lateOf(w) };
  if (long) {
    longJoined.add(id);
    set({ longNotes: { ...get().longNotes, [id]: r.text } });
    keepUnsent();
  } else {
    setUnsent(unsent.map((x) => (x === w ? made : x)));
    if (unsentKept) keepUnsent();
  }
  const closed = !openNote(id);
  if (closed && !long) noteMade.delete(id);
  showJoined(id, r);
  // Nothing on the screen says it otherwise.
  if (closed && long)
    toast(
      get().t("note.tooLong", {
        n: countText(r.text.length),
        max: countText(MAX_LONGTEXT),
      }),
    );
  return long ? "held" : made;
}

/** A row's write to the server (a page's goes through its sender, `pageSends`). */
export const put = (w: UnsentWrite): Promise<unknown> =>
  w.kind === "row"
    ? agent.updateRow(w.id, w.values, w.body, w.was, w.bodyMade?.was, w.seen, w.ids)
    : Promise.resolve(null);
