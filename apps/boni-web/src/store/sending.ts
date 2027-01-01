/**
 * What was typed, on its way to the server: each write's turn, its retries, and what a closed window or another
 * account left to send.
 */

import { MAX_LONGTEXT } from "@boni/entities";
import { readMarkdown, textMark, writeMarkdown } from "@boni/views";
import {
  changedIn,
  type DataRow,
  type DataValue,
  isGone,
  isPurged,
  type Offered,
  type Page,
  stalePage,
  textChangedIn,
} from "../core/agent.ts";
import { ApiError, TimeoutError } from "../core/api.ts";
import { newId } from "../core/clock.ts";
import { type DropRow, rowOfMade } from "../core/made.ts";
import { mergeNote } from "../core/noteMerge.ts";
import { forgetStarts } from "../core/once.ts";
import { side as sideOf } from "../core/pageMerge.ts";
import { pageSender } from "../core/pageSend.ts";
import {
  alsoSent,
  answered,
  carries,
  creating,
  failedAgain,
  lateOf,
  lateWrite,
  merged,
  named,
  ofAccount,
  overRow,
  type PagePatch,
  parseUnsent,
  partsOf,
  type RowWrite,
  refused,
  rowWrite,
  stillKept,
  type UnsentWrite,
  withoutFields,
} from "../core/unsent.ts";
import { above } from "./above.ts";
import {
  addHeld,
  cellsOf,
  columnsHeld,
  heldKept,
  heldSaved,
  holdGone,
  holdsCells,
  markPurged,
  notGone,
  notHeld,
  showAway,
  showChanged,
  showGone,
} from "./behind.ts";
import { afterMyData, loadTree } from "./collections.ts";
import {
  agent,
  failing,
  noSession,
  rowsChanged,
  sayFromCopy,
  sessionHere,
  setListsMissed,
  unreached,
  whyNot,
} from "./connection.ts";
import { showInbox } from "./conversations.ts";
import {
  blockId,
  bodiesPending,
  bodySends,
  bodyTimer,
  forgetHistory,
  heldBack,
  openedRow,
  patchOpenRow,
  readNames,
  readVersions,
  rowReads,
  rowSaves,
  rowSources,
  seenRow,
  setBodyTimer,
  withoutPut,
} from "./editing.ts";
import {
  bodyTaken,
  JOIN_TRIES,
  joinNote,
  joinTries,
  longJoined,
  madeOn,
  olderText,
  openNote,
  put,
  showJoined,
} from "./joined.ts";
import {
  forDevice,
  keepUnsent,
  keptAt,
  keptN,
  keptThen,
  keyOf,
  lastSent,
  leftNotes,
  letGo,
  madeHere,
  neverSent,
  noRoom,
  notAway,
  noteIs,
  noteMade,
  pending,
  resending,
  sayWaiting,
  seen,
  setLeftNotes,
  setOthers,
  setPending,
  setResending,
  setToNotice,
  setUnreachable,
  setUnsentKept,
  toNotice,
  UNSENT_FILE,
  unreachable,
  unsentKept,
} from "./kept.ts";
import { keep, loadPages } from "./lists.ts";
import {
  account,
  type Block,
  countText,
  FILES,
  FRESH_PANEL,
  get,
  type Held,
  hostRef,
  type Leaving,
  set,
  setAccount,
  setUnsent,
  store,
  unsent,
} from "./state.ts";
import { toast } from "./toasts.ts";
import { loadDataTypes, loadRows, rowEverywhere, typeOfRow } from "./views.ts";

export const closePanel = () => {
  if (get().side) void flushRowBody();
  set({ panel: null, chartForPage: null, side: null, inSide: false, ...FRESH_PANEL });
};

/**
 * The open page on the device, as the server has it: the next start opens on it with what is kept unsent over it, and
 * its first save is made on it (task 209; what was on the screen, kept as the server's, hid what was not saved).
 */
export async function keepLastPage(id: string) {
  const page = pageBases.get(id);
  if (page && get().page?.id === id) await keep(FILES.lastPage, { page });
}

/** It waits on this device: said the first time, as what is typed. */
export function madeLater() {
  if (!unreachable) toast(get().t("save.offline"));
  setUnreachable(true);
  wasOut = true;
}

/** An open row's blocks changed in its editor: its text is written from them when it is sent. */
export function setRowBlocks(id: string, blocks: readonly Block[]) {
  if (!openedRow(id)) return;
  bodiesPending.set(id, blocks);
  if (bodyTimer) clearTimeout(bodyTimer);
  setBodyTimer(setTimeout(() => void flushRowBody(), 600));
}

/** False when it was not kept: refused, or longer than a note may be (both said). */
export async function flushRowBody(): Promise<boolean> {
  if (bodyTimer) clearTimeout(bodyTimer);
  setBodyTimer(null);
  const all = [...bodiesPending];
  bodiesPending.clear();
  const kept = await Promise.all(
    all.map(([id, blocks]) => {
      const sending = sendBody({ id, blocks }).finally(() => {
        if (bodySends.get(id) === sending) bodySends.delete(id);
      });
      bodySends.set(id, sending);
      return sending;
    }),
  );
  return kept.every(Boolean);
}
async function sendBody(pending: { id: string; blocks: readonly Block[] }): Promise<boolean> {
  const row = openedRow(pending.id);
  const source = rowSources.get(`row:${pending.id}`) ?? null;
  const body = writeMarkdown(withoutPut([...pending.blocks]), source);
  if (row) {
    // Blocks changed and changed back say the same text: nothing is written.
    if ((row.body ?? "") === body) {
      const type = heldBack.get(pending.id);
      if (type && heldBack.delete(pending.id)) void rowAgain(type, pending.id, true);
      return true;
    }
    patchOpenRow(pending.id, (r) => ({ ...r, body }));
  }
  // Longer than a note may be (task 217): the server would refuse it. It stays here, said on the note, until it fits.
  const { [pending.id]: long, ...rest } = get().longNotes;
  if (body.length > MAX_LONGTEXT) {
    set({ longNotes: { ...rest, [pending.id]: body } });
    return false;
  }
  if (long !== undefined) set({ longNotes: rest });
  // What was kept to be joined again is in it, and what it takes out is out.
  if (longJoined.delete(pending.id))
    setUnsent(
      unsent.flatMap((w) => {
        if (w.kind !== "row" || w.id !== pending.id) return [w];
        const rest = { ...rowWrite(w.id, w.values, undefined, w.at, w.was), ...lateOf(w) };
        return Object.keys(w.values).length ? [rest] : [];
      }),
    );
  const p = { id: pending.id, body };
  try {
    await sendWrite(rowWrite(p.id, {}, p.body, Date.now(), undefined, noteMade.get(p.id)));
  } catch (e) {
    if (unreached(e)) return true;
    if (!isGone(e)) toast(whyNot(e, "row"));
    return false;
  }
  // Joined with what was written elsewhere, it may be too long to go.
  return get().longNotes[p.id] === undefined;
}

// ---------- what was typed and has no answer yet (task 100, D-65, core/unsent.ts) ----------
/**
 * The device's list: this account's, the others' put apart; but for what is still in a gone window's file (`leftIn`).
 * What was kept there did not arrive as it was written (`lateWrite`).
 */
export function fromDevice(text: string | null): UnsentWrite[] {
  const list = ofAccount(
    parseUnsent(text).filter((w) => !("left" in w)),
    account,
  );
  setOthers(list.others);
  return list.mine.map(lateWrite);
}

// What windows of their own that have gone left (task 170, D-83; `give` in apps/boni-desktop/unsent.cjs), each window's
// in its file: one thing written in two windows is there twice, and never joined on the device. The main window takes a
// write when nothing of its own waits for the same page or note, and one at a time, so each goes to the server as its
// window would have sent it, and what both wrote is joined, or said, by the rules for two devices.
type LeftWrite = UnsentWrite & { left: string };
/** Those of this account; another's wait in their files until it signs in. */
export const leftIn = (text: string | null) =>
  ofAccount(
    parseUnsent(text).filter((w) => "left" in w && typeof w.left === "string"),
    account,
  ).mine.map(lateWrite) as LeftWrite[];
export const waitsHere = (path: string) => [...unsent, ...leftNotes].some((x) => x.path === path);
/** Or a value of its is in the notice, not decided yet: a second one of the same column would take its place there. */
export const waitsItsTurn = (w: UnsentWrite) =>
  waitsHere(w.path) ||
  (w.kind === "row" && cellsOf(get().held).some((h) => h.path === w.path && h.field in w.values));
/** The texts of notes open here, sent apart (`sendLeft`), with their file, where they stay until the server has them. */
export let leftTexts: { file: string; w: RowWrite }[] = [];
export const setLeftTexts = (to: { file: string; w: RowWrite }[]) => {
  leftTexts = to;
};
export const tookLeft = (file: string, { path }: UnsentWrite, but?: "body") =>
  hostRef.desktop?.tookUnsent?.({ file, path, ...(but ? { but } : {}) });

/** What can be this window's now is: kept in its list first, then out of the file. */
export function takeLeft(text: string | null) {
  leftTexts = [];
  for (const { left: file, ...rest } of leftIn(text)) {
    let w = rest as UnsentWrite;
    if (waitsItsTurn(w) || leftTexts.some((x) => x.w.path === w.path)) continue;
    let but: "body" | undefined;
    if (w.kind === "row" && w.body !== undefined && w.bodyMade && !w.gone && openNote(w.id)) {
      const text = rowWrite(w.id, {}, w.body, w.at, undefined, w.bodyMade);
      leftTexts.push({ file, w: { ...text, ...lateOf(w) } });
      if (!Object.keys(w.values).length) continue;
      w = { ...rowWrite(w.id, w.values, undefined, w.at, w.was), ...lateOf(w) };
      but = "body";
    }
    takeUnsent([w]);
    keepUnsent();
    tookLeft(file, w, but);
  }
}
/** Once the refusal is thrown, what nobody takes to the notice was said, and that is all. */
function unlessTaken(its: readonly Leaving[]) {
  if (its.length) setTimeout(() => inNotice(its.filter((x) => !x.taken)), 0);
}
/** Of the row at `path`, what of `values` is on its way to the notice, for the caller to end (`inNotice`). */
function takeToNotice(path: string, values: Record<string, DataValue>) {
  const its = toNotice.filter(
    (x) => x.w.path === path && !x.taken && Object.keys(x.w.values).some((f) => f in values),
  );
  for (const x of its) x.taken = true;
  return its;
}
/** On the device's notice, or said: out of its list. */
function inNotice(its: readonly Leaving[]) {
  const mine = its.filter((x) => toNotice.includes(x));
  if (!mine.length) return;
  setToNotice(toNotice.filter((x) => !mine.includes(x)));
  for (const { w, sent } of mine) letGo([w], sent);
  if (unsentKept) keepUnsent();
}
/** Their account went meanwhile: they wait for it, as anything else. With another in, they are apart already. */
function waitAgain(its: readonly Leaving[]) {
  const mine = its.filter((x) => toNotice.includes(x));
  setToNotice(toNotice.filter((x) => !mine.includes(x)));
  // What was typed since goes over it.
  setUnsent([...mine.map((x) => lateWrite(x.w)), ...unsent].reduce<UnsentWrite[]>(merged, []));
  if (mine.length) setUnsentKept(true);
}

/**
 * `user` signed in (nobody, on signing out, changes nothing: what is kept waits for its account). Another account's
 * writes and cells are put apart, never shown nor sent as this one's, and this one's are back.
 */
export function accountIs(user: string) {
  if (!user || user === account) return;
  const all = forDevice();
  setAccount(user);
  const list = ofAccount(all, account);
  setUnsent([]);
  setLeftNotes([]);
  leftTexts = [];
  setToNotice([]);
  // Sent as what waited, as the ones of the start: what has no place says what its column was.
  takeUnsent(list.mine.map(lateWrite));
  setOthers(list.others);
  failing.clear();
  readVersions.clear();
  readNames.clear();
  neverSent.clear();
  set({ held: [] });
  madeHere.read();
  keepUnsent();
  showGone();
  if (holdsCells) void heldKept().then((cells) => account === user && addHeld(cells));
}
let noRoomSaid = false;

/** What the device holds and this window does not have: its own from now on (a page's joined with what it has). */
export function takeUnsent(list: readonly UnsentWrite[]) {
  for (let w of list) {
    seen.add(keyOf(w));
    if (w.kind === "row" && w.body !== undefined && w.bodyMade && !w.gone) {
      const { path, id, at, body, bodyMade } = w;
      if (openNote(id) || unsent.some((x) => x.path === path)) {
        const late = lateOf(w);
        leftNotes.push({ ...rowWrite(id, {}, body, at, undefined, bodyMade), ...late });
        w = { ...rowWrite(id, w.values, undefined, at, w.was), ...late };
        if (!Object.keys(w.values).length) continue;
      }
    }
    if (w.kind === "page") pageSends.adopt(w);
    else if (!unsent.some((x) => x.path === w.path && x.at >= w.at)) setUnsent(merged(unsent, w));
  }
}

const saidLong = new Set<string>();
/**
 * The names of what went of each text another window left, joined or not, while it has no answer (D-119): read again
 * from its file, or sent again, it takes the place of all of it.
 */
const leftNames = new Map<string, string[]>();
/** A text another window left, sent as that window would: joined with what the server has if it changed since. */
export async function sendLeft(w: RowWrite, sending?: (body: string) => void): Promise<boolean> {
  let { body = "", bodyMade: made } = w;
  for (let i = 0; made && i < JOIN_TRIES && body.length <= MAX_LONGTEXT; i++)
    try {
      sending?.(body);
      const before = leftNames.get(w.path) ?? w.ids?.body ?? [];
      const { ids } = named({ ...w, body, ids: { body: before } }, newId);
      leftNames.set(w.path, ids?.body ?? []);
      await agent.updateRow(w.id, {}, body, undefined, made.was, undefined, ids);
      leftNames.delete(w.path);
      return true;
    } catch (e) {
      const theirs = textChangedIn(e);
      if (theirs === null) throw e;
      body = mergeNote(made.base, readMarkdown(body).blocks, theirs, blockId, made.own).text;
      made = { base: theirs, was: [textMark(theirs)] };
    }
  // It waits on the device, tried every minute: said once.
  if (body.length > MAX_LONGTEXT && !saidLong.has(w.path)) {
    saidLong.add(w.path);
    const { t } = get();
    toast(t("note.tooLong", { n: countText(body.length), max: countText(MAX_LONGTEXT) }));
  }
  return false;
}

/**
 * The page is back on a phone: what Boni Android's worker sent while it was hidden (task 109) has left the device's
 * list, and leaves the page's (`stillKept`), so it is not sent again over what another device changed since. A page's
 * next save knows it by its mark, so its text is not taken for one written elsewhere (task 209).
 */
export async function forgetSent() {
  // Also the rows made and deleted here that it sent.
  madeHere.read();
  if (resending || !unsentKept) return;
  setResending(true);
  try {
    let kept: UnsentWrite[];
    let n: number;
    // Kept here while it was read: what that list does not have was not sent, it is newer.
    do {
      n = keptN;
      kept = fromDevice(await store.read(UNSENT_FILE).catch(() => null));
    } while (n !== keptN);
    const before = unsent;
    setUnsent(stillKept(unsent, kept, keptAt));
    for (const w of before) if (!unsent.some((x) => x.path === w.path)) failing.delete(w.path);
    setUnsentKept(kept.length > 0);
    for (const w of keptThen) {
      if (w.kind !== "page") continue;
      const there = kept.find((x) => x.path === w.path);
      const sent = { ...w.patch };
      if (there?.kind === "page")
        for (const k of Object.keys(there.patch) as (keyof PagePatch)[]) delete sent[k];
      if (Object.keys(sent).length) pageSends.sentFor(w.id, sent);
    }
  } finally {
    setResending(false);
  }
}

/** A title or a property being typed in is saved when it is left: the window going leaves it. */
export function leaveTyping() {
  const el = document.activeElement;
  // A page's or a note's text (its editor, contenteditable) first takes what the screen shows and it has not read yet
  // (a word being composed on a phone's keyboard), then is left as a field is.
  if (el instanceof HTMLElement && el.isContentEditable) editorLeaving?.();
  if (
    el instanceof HTMLInputElement ||
    el instanceof HTMLTextAreaElement ||
    (el instanceof HTMLElement && el.isContentEditable)
  )
    el.blur();
}
/** What the text editor with the caret does when the window goes (TextRun.tsx): what is on its screen is read. */
let editorLeaving: (() => void) | null = null;
export const onEditorLeaving = (f: (() => void) | null) => {
  editorLeaving = f;
};

/** The server refused the write itself (`refused`): a page with a bad id is not made, a bad value is not saved. */
export const refusesPage = (e: unknown) => e instanceof ApiError && refused(e.status);

/**
 * A write that was not taken is kept on the device; the first since one got through, a notice says so (the session's
 * end has its own).
 */
export function keptLater(w: UnsentWrite, e: unknown, fresh: boolean) {
  setUnsent(unsent.map((x) => (x.path === w.path ? lateWrite(x) : x)));
  wasOut = true;
  keepUnsent();
  if (noSession(e)) return;
  // Without a connection it goes by itself once the server is there; one that failed can be asked again now.
  if (noRoom) {
    // Never «queda en este equipo»: closing the browser would lose it.
    if (!unreachable || !noRoomSaid) toast(get().t("save.noRoom"));
  } else if (!unreachable) {
    const there = e instanceof ApiError || e instanceof TimeoutError;
    if (there) saidNotSaved(get().t("save.offline"), w);
    else toast(get().t("save.offline"));
  }
  noRoomSaid = noRoom;
  setUnreachable(true);
  if (e instanceof ApiError && !fresh) serverFailed(w);
}

/** A write kept here that the server did not take, said with «Reintentar» (problem 273) while it is still kept. */
export function saidNotSaved(text: string, w: UnsentWrite) {
  const kept = unsent.some((x) => x.path === w.path && !x.gone);
  toast(
    text,
    kept ? { label: get().t("load.again"), run: () => void saveAgain(text, w) } : undefined,
  );
}
/** «Reintentar»: everything kept goes now; `w`, still not taken, is said again. */
export async function saveAgain(text: string, w: UnsentWrite) {
  failing.clear();
  await above.sendUnsent();
  if (unsent.some((x) => x.path === w.path && !x.gone)) saidNotSaved(text, w);
}

/** A refusal nobody else says: what was typed was not saved. Something in the trash has its own notice. */
export function sayRefused(w: UnsentWrite, e: unknown) {
  if (!refusesPage(e) || unsent.some((x) => x.path === w.path && x.gone)) return;
  if (w.kind !== "row") {
    if (e instanceof ApiError && e.status === 413) return toast(whyNot(e, "page"));
    return saidNotSaved(whyNot(e, "page"), w);
  }
  // Of no column the app knows, there is none to look for.
  const known = (get().dataTypes ?? []).some((d) => d.fields.some((f) => f.id in w.values));
  if (!known) return toast(whyNot(e, "row"));
  void holdColumns(w.id, w.values, e).then((held) => {
    if (!held) toast(whyNot(e, "row"));
  });
}
let turns = 0;
export function leaving(w: UnsentWrite): number {
  turns++;
  if (w.kind !== "row") return turns;
  for (const f of Object.keys(w.values)) lastSent.set(`${w.path} ${f}`, turns);
  // The server may have this text from now on, whether or not its answer comes.
  if (w.body !== undefined && w.bodyMade) {
    const { body } = w;
    lastSent.set(`${w.path} body`, turns);
    madeOn(w.id, (made) => alsoSent(made, body));
  }
  return turns;
}

/** The server had taken the text of `w` before, and has another since: what is open of the note shows that one. */
function otherText(w: UnsentWrite, now: unknown, turn: number) {
  const { body } = (now ?? {}) as Partial<DataRow>;
  if (w.kind !== "row" || w.body === undefined || body === undefined || body === w.body) return;
  // Written in since, that goes joined with what the server has.
  const type = typeOfRow(w.id);
  if (type && openNote(w.id) && !olderText(w, turn)) void rowAgain(type, w.id, true);
}

/** With no answer after this long (ms), what was typed is on the device too, whatever becomes of the app. */
const KEPT_AFTER = 2_000;
/**
 * Sends a write of what was typed, kept in `unsent` until the server answers it. What goes is the page's or row's
 * whole kept write, `w` merged in: its answer takes the entry out, so a field kept from before goes with it. Without
 * a connection it stays, on the device too, and goes later (`sendUnsent`); the first time, a notice says so.
 * `fresh`: `w` is newer than what the list holds for its page or row (a write sent again is not). `merge`: it is not
 * in the list yet (a page's save puts it there as it is taken, `flushPage`).
 */
export function sendWrite(w: UnsentWrite, fresh = true, merge = fresh): Promise<unknown> {
  const sending = sendNow(w, fresh, merge);
  // A server that takes the request and does not answer: the app may be killed before it is given up (task 267).
  const late = setTimeout(() => {
    if (unsent.some((x) => x.path === w.path)) keepUnsent();
  }, KEPT_AFTER);
  const answered = () => clearTimeout(late);
  void sending.then(answered, answered);
  if (w.kind === "row") {
    const all = rowSaves.get(w.id) ?? new Set();
    rowSaves.set(w.id, all);
    const save = sending.then(
      () => true,
      () => false,
    );
    all.add(save);
    void save.then(() => {
      all.delete(save);
      if (!all.size) rowSaves.delete(w.id);
    });
  }
  return sending;
}
/** `w`, about to go, with the names of what it writes (D-119), kept with it for when it goes again. */
function namedHere<W extends UnsentWrite>(w: W): W | RowWrite {
  if (w.kind !== "row") return w;
  const now = named(w, newId);
  if (now !== w) setUnsent(unsent.map((x) => (x === w ? now : x)));
  return now;
}
async function sendNow(w: UnsentWrite, fresh: boolean, merge: boolean): Promise<unknown> {
  if (fresh) forgetStarts();
  if (w.kind === "row" && madeHere.row(w.id)) {
    const made = inMadeRow(w);
    if (made) return made;
    // The server has it since: its text is made on the one that went (`madeChanged`).
    if (w.body !== undefined)
      w = {
        ...rowWrite(w.id, w.values, w.body, w.at, w.was, noteMade.get(w.id) ?? w.bodyMade),
        ...lateOf(w),
      };
  }
  // Written now, it is another write than one of before that said the same and has no answer yet.
  if (merge && w.kind === "row") w = named(w, newId);
  if (merge) pageSends.add(w);
  // A page the server has not made yet: what was typed in it waits, kept, and goes once it is (sendNewPage).
  const kept = namedHere(unsent.find((x) => x.path === w.path) ?? w);
  // Its text waits to be made to fit: only its values go.
  const held = kept.kind === "row" && kept.body !== undefined && longJoined.has(kept.id);
  const all = held
    ? { ...rowWrite(kept.id, kept.values, undefined, kept.at, kept.was), ...lateOf(kept) }
    : kept;
  if (held && !Object.keys(kept.values).length) return null;
  // It names a row that is not on the server yet: after it.
  const waitsForRow = all.kind === "row" && madeHere.namesOne(all.values);
  if (waitsForRow) {
    setUnsent(unsent.map((x) => (x.path === w.path ? lateWrite(x) : x)));
    keepUnsent();
    if (!resending)
      void madeHere.sendRows().then((how) => {
        if (how === "done" && !madeHere.namesOne(all.values))
          void sendWrite(w, false).catch((e) => sayRefused(w, e));
      });
    return null;
  }
  if (creating(unsent, w.id) || all.kind === "new-page") {
    // The device holds the list already (no connection): this goes into it at once, not only as the window goes.
    if (unsentKept) keepUnsent();
    return null;
  }
  const sent = Date.now();
  const turn = leaving(all);
  const listed = unsent.some((x) => x.path === w.path);
  try {
    // A page's goes as its kept write is when its turn comes, and is taken out there (core/pageSend.ts).
    if (all.kind === "page") {
      const r = await pageSends.send(all.id);
      failing.delete(w.path);
      // Null: held here, nothing went.
      if (r) {
        setUnreachable(false);
        notHeld(all);
        await keepLastPage(all.id);
      }
      return r;
    }
    if (all.kind === "row" && all.late) return await sendLate(all, sent, turn);
    const r = await put(all);
    setUnreachable(false);
    bodyTaken(all, turn);
    settleUnsent(w.path, sent, held ? all : undefined);
    notHeld(all);
    otherText(all, r, turn);
    if (all.kind === "row" && Object.keys(all.values).length) rowsChanged(typeOfRow(all.id));
    return r;
  } catch (e) {
    if (unreached(e)) {
      keptLater(all, e, fresh);
      throw e;
    }
    setUnreachable(false);
    // Answered and not on the server: until it is, joined and sent again maybe, it is nowhere but here. The app killed
    // before that answer would lose it (task 320); what is let go of below leaves the device then.
    if (all.kind === "row" && unsent.some((x) => x.path === w.path)) keepUnsent();
    if (isGone(e) && holdGone(all, e)) throw e;
    if (all.kind === "page") {
      // Kept and said on the page (core/pageSend.ts), unless there is no such page: then it went.
      if (!unsent.some((x) => x.path === all.path)) letGo([all], sent);
      throw e;
    }
    // Its column is another since (`seen`): it goes to be joined, by what it said.
    if (e instanceof ApiError && e.code === "columns-changed") {
      void loadDataTypes();
      // Sent twice at once (as it was written, and by the minute's turn), the other one was answered first: what became
      // of it is decided and said, and sent again as it is it would be refused with no end (task 340).
      if (listed && !unsent.some((x) => x.path === w.path)) return null;
      setUnsent(unsent.map((x) => (x.path === w.path ? lateWrite(x) : x)));
      return sendWrite(lateWrite(w), false);
    }
    const changed = changedIn(e);
    if (changed) return holdChanged(all, changed, sent, turn);
    const theirs = textChangedIn(e);
    if (theirs !== null) {
      // The newer text has its own answer: joined with what the server had then, what came since would be lost.
      if (olderText(all, turn)) return null;
      const joined = joinNote(all.id, theirs);
      if (joined === "held") {
        failing.delete(w.path);
        return sendWrite(w, false);
      }
      if (joined) return sendWrite(joined, false);
      // Joined already, and on its way.
      if (!joinTries.has(all.id) || (joinTries.get(all.id) ?? 0) <= JOIN_TRIES) return null;
      joinTries.delete(all.id);
      keptLater(all, e, fresh);
      throw e;
    }
    const parts = partsOf(all);
    if (parts.length > 1) return sendParts(parts, w, sent, fresh);
    unlessTaken(goesRefused(all, sent, e));
    settleUnsent(w.path, sent);
    throw e;
  }
}

/**
 * Written in a row the server does not have yet: it goes in that row's own entry (DT-47), and with it. The row as it
 * is then; null when the server has it, and this is a change of it as any other.
 */
function inMadeRow(w: RowWrite): DataRow | null {
  if (!madeHere.row(w.id)) return null;
  let { body } = w;
  // Another window may have written in it, or sent it, since this one last looked.
  madeHere.read();
  const there = madeHere.row(w.id)?.body;
  const base = w.bodyMade?.base;
  if (body !== undefined && there !== undefined && base !== undefined && there !== base) {
    const joined = mergeNote(base, readMarkdown(body).blocks, there, blockId, w.bodyMade?.own);
    if (joined.text !== body && joined.text.length <= MAX_LONGTEXT) {
      body = joined.text;
      showJoined(w.id, joined);
    }
  }
  if (!madeHere.edit(w.id, w.values, body)) return null;
  const e = madeHere.row(w.id);
  if (!e) return null;
  if (body !== undefined) noteIs(w.id, body);
  if (get().lost) madeLater();
  else void madeHere.sendRows().then((how) => how === "out" && madeLater());
  return rowOfMade(e);
}

/** The values of `w` in these fields, or in the rest. */
export const picked = (
  values: Record<string, DataValue>,
  fields: readonly string[],
  rest = false,
) => Object.fromEntries(Object.entries(values).filter(([f]) => fields.includes(f) !== rest));

/**
 * What did not arrive as it was written goes to be joined with what the row is now (DT-48): what goes in, what waits
 * in the Bandeja, and what stays here, each said by the answer.
 */
async function sendLate(w: RowWrite, sent: number, turn: number): Promise<unknown> {
  const whose = account;
  const a = await agent.offerRow(w.id, w, w.entry ?? w.path, w.bodyMade?.was);
  // Answered with another account in: it waits for its own, and sent again it does nothing more.
  if (account !== whose) return null;
  setUnreachable(false);
  failing.delete(w.path);
  arrived(1, a.clashed);
  const went = rowWrite(w.id, picked(w.values, a.not, true), a.text ? undefined : w.body, w.at);
  bodyTaken(went, turn);
  settleUnsent(w.path, sent, went);
  notHeld(went);
  if (a.not.length) await holdNot(w.id, picked(w.values, a.not), a, sent);
  if (Object.keys(w.values).length) rowsChanged(typeOfRow(w.id));
  if (a.row) rowEverywhere(a.row, Object.keys(w.values));
  otherText(went, a.row, turn);
  if (a.text && !olderText(w, turn)) {
    const joined = joinNote(w.id, a.text.now);
    if (joined && joined !== "held") return sendWrite(joined, false);
  }
  return a.row && overRow(a.row, unsent);
}

/**
 * What the row has no place for (moved to another collection, a column that is gone, a record that is no more) waits in
 * the notice with its reason (DT-49), and is not sent again.
 */
export async function holdNot(
  id: string,
  values: Record<string, DataValue>,
  a: Pick<Offered, "row" | "name" | "columns">,
  sent: number,
) {
  const path = rowWrite(id, {}, undefined, 0).path;
  const noColumn: Offered["columns"][string] = { type: "", name: "", gone: false };
  const cells = Object.entries(values).map(([field, typed]): Held => {
    const cell = { kind: "cell" as const, path, id, field, typed, now: null };
    const { gone, said, ...column } = a.columns[field] ?? noColumn;
    if (gone) return { ...cell, column };
    // Its column is there, and does not take that value; or it is one of another collection than the row's.
    const same = get().dataTypes?.find((d) => d.id === a.row?.type)?.fields;
    return {
      ...cell,
      typed: said ?? typed,
      moved: same?.some((f) => f.id === field && (!column.name || f.name === column.name))
        ? ""
        : a.name,
      name: column.name,
    };
  });
  const other = (h: Held) => h.path !== path || h.kind !== "cell" || !(h.field in values);
  set((s) => ({ held: [...s.held.filter(other), ...cells] }));
  if (cells.some((c) => c.kind === "cell" && c.column)) void loadDataTypes();
  setUnsent(
    unsent.flatMap((x) =>
      x.path === path && x.at <= sent ? (withoutFields(x, Object.keys(values)) ?? []) : x,
    ),
  );
  // Out of the device's list once the notice's cells are on it: a window gone in between has one of the two.
  await heldSaved;
  letGo([rowWrite(id, values, undefined, sent)], sent);
  if (unsentKept) keepUnsent();
  sayWaiting();
}

/**
 * A row deleted here is in the trash of the server; or it is not, and the Bandeja asks (`asked`), or it was brought back
 * before this came (`back`).
 */
export function dropArrived(e: DropRow, { asked, back }: { asked: boolean; back: boolean }) {
  setUnreachable(false);
  neverSent.delete(e.id);
  arrived(1, asked ? 1 : 0);
  if (!asked) {
    const path = rowWrite(e.id, {}, undefined, 0).path;
    letGo(unsent.filter((w) => w.path === path));
    setUnsent(unsent.filter((w) => w.path !== path));
    keepUnsent();
  }
  rowsChanged(e.type);
  if ((asked || back) && get().rows[e.type]) void loadRows(e.type);
  void loadTree();
}
above.dropArrived = dropArrived;

/** Something waited for the network since the last time all of it went. */
let wasOut = false;
export const setWasOut = (to: typeof wasOut) => {
  wasOut = to;
};
/** How much of what waited has arrived in this sending, and how much of it waits in the Bandeja. */
export let tally: { sent: number; asked: number } | null = null;
export const setTally = (to: { sent: number; asked: number } | null) => {
  tally = to;
};
export function arrived(sent: number, asked: number) {
  if (!tally) return;
  tally.sent += sent;
  tally.asked += asked;
}
/** All that waited has gone: said once, with what clashed (§11.2). */
export function sayArrived() {
  const { t } = get();
  const n = tally?.sent ?? 0;
  const asked = tally?.asked ?? 0;
  if (!n || !wasOut) return;
  const said = n === 1 ? t("waits.sent.one") : t("waits.sent", { n });
  if (!asked) return toast(said);
  toast(`${said} · ${t("waits.asked", { n: asked })}`, { label: t("waits.see"), run: showInbox });
}

/** The server's copy of each page as this window last had it: what a page with no kept write is changed on (task 209). */
export const pageBases = new Map<string, Page>();

/**
 * The pages' saves (core/pageSend.ts): one at a time, each on the version the last left, merged with what changed
 * elsewhere when the server refuses it as stale; held when past a limit or refused, said on the page.
 */
export const pageSends = pageSender({
  list: () => unsent,
  put: (list) => {
    setUnsent(list);
    if (unsentKept) keepUnsent();
  },
  bases: pageBases,
  update: (id, body) => agent.updatePage(id, body),
  stale: stalePage,
  // Not reached, or the server failing: kept as it is; in the trash too, for its notice (`holdGone`, task 211). Any
  // other error is a refusal (none of the page's own: 0).
  refused: (e) => (unreached(e) || isGone(e) ? null : e instanceof ApiError ? e.status : 0),
  open: (id) => {
    const page = get().page;
    return page?.id === id ? sideOf(page) : null;
  },
  pending: (id) => (pending?.id === id ? pending.patch : null),
  keep: () => keepUnsent(),
  merged: (id, got, changed) => {
    // What waited for its pause is in the merge: sent with it, never again over it.
    if (pending?.id === id) {
      clearTimeout(pending.timer);
      setPending(null);
    }
    const s = get();
    const open = s.page?.id === id ? s.page : null;
    if (open) {
      // Undo would bring back a version without the other window's text: its steps start again here.
      if (changed) forgetHistory(id);
      set({ page: { ...open, ...got } });
    }
    set({
      pages:
        s.pages?.map((p) => (p.id === id ? { ...p, title: got.title, icon: got.icon } : p)) ?? null,
    });
    if (changed) toast(s.t("page.merged"));
  },
  held: (pageHeld) => {
    set({ pageHeld });
    // Not sent until it is changed, maybe hours: on the device from now on, with every change of it (task 209).
    if (!unsentKept && Object.keys(pageHeld).length) keepUnsent();
  },
  newId: blockId,
  now: Date.now,
});

/**
 * The server refused a write that held more than one thing (a cell of a column deleted elsewhere, kept with the
 * note's text): each part goes alone, once, so only what it refuses is lost, and that is said. `w`: what the caller
 * sent; a refusal of it is thrown, as of any write, for the caller to say; of something kept from before, said here.
 */
async function sendParts(
  parts: readonly UnsentWrite[],
  w: UnsentWrite,
  sent: number,
  fresh: boolean,
): Promise<unknown> {
  let last: unknown = null;
  let own: unknown = null;
  let older: { part: UnsentWrite; e: unknown } | null = null;
  let stopped: unknown = null;
  const leaves: Leaving[] = [];
  for (const part of parts) {
    // Changed here again meanwhile: that write holds what is left of this one.
    if (unsent.some((x) => x.path === part.path && x.at > sent)) break;
    const turn = leaving(part);
    try {
      last = await put(part);
      bodyTaken(part, turn);
      settleUnsent(part.path, sent, part);
      notHeld(part);
      if (part.kind === "row" && Object.keys(part.values).length) rowsChanged(typeOfRow(part.id));
    } catch (e) {
      const changed = part.kind === "row" ? changedIn(e) : null;
      const theirs = textChangedIn(e);
      if (theirs !== null) {
        // The text goes joined, with whatever else is still kept of the row.
        const joined = olderText(part, turn) ? null : joinNote(part.id, theirs);
        if (joined && joined !== "held") last = await sendWrite(joined, false);
      } else if (changed) {
        showChanged(part, changed, sent, turn);
        last = changed.row;
      } else if (isGone(e) && holdGone(part, e)) {
        stopped = e;
        break;
      } else if (unreached(e)) {
        keptLater(part, e, fresh);
        stopped = e;
        break;
      } else {
        leaves.push(...goesRefused(part, sent, e));
        settleUnsent(part.path, sent, part);
        if (carries(w, part)) own ??= e;
        else older ??= { part, e };
      }
    }
  }
  if (!stopped) failing.delete(w.path);
  unlessTaken(leaves);
  if (older) sayRefused(older.part, older.e);
  if (own) throw own;
  if (stopped) throw stopped;
  return last;
}

/** The server took nothing of `w`, and it is not sent again: out of the device's list, now or once the notice has it. */
function goesRefused(w: UnsentWrite, sent: number, e: unknown): Leaving[] {
  if (w.kind !== "row" || !(e instanceof ApiError) || e.code !== "bad-field") {
    letGo([w], sent);
    return [];
  }
  const it = { w, sent, taken: false };
  toNotice.push(it);
  return [it];
}

/**
 * The answer to a write of `path` that left at `sent`. `carried`: what it held, when it was not the whole kept write
 * (another part of the app writing the same note): only that is taken out of the list (task 106).
 */
function settleUnsent(path: string, sent: number, carried?: UnsentWrite) {
  const before = JSON.stringify(unsent);
  setUnsent(answered(unsent, path, sent, carried));
  // Another part of the app's answer says nothing of the kept write itself, which may still fail.
  if (!carried) failing.delete(path);
  if (unsentKept && JSON.stringify(unsent) !== before) keepUnsent();
  else sayWaiting();
}

/**
 * A page or a row just read from the server, or restored in «Papelera», had something typed kept while it was in the
 * trash: it goes now, and its notice with it.
 */
export async function backAgain(id: string) {
  notAway(id);
  if (!unsent.some((w) => w.gone && w.id === id)) return;
  const w = notGone(id);
  if (w) await sendWrite(w, false).catch((e) => sayRefused(w, e));
}

/**
 * The server refused a row's write because some of its fields changed since they were read (problem 22): they are
 * held (`showChanged`), and the rest of the write goes.
 */
async function holdChanged(
  w: UnsentWrite,
  changed: { fields: string[]; row: DataRow },
  sent: number,
  turn: number,
): Promise<unknown> {
  if (!showChanged(w, changed, sent, turn)) return changed.row;
  const rest = unsent.find((x) => x.path === w.path);
  if (!rest) return changed.row;
  try {
    return await sendWrite(rest, false);
  } catch (e) {
    if (unreached(e) || isGone(e)) throw e;
    sayRefused(rest, e);
    return changed.row;
  }
}

/**
 * The server refused what was written in a row's fields: the collections are read again, and what was typed in a column
 * deleted elsewhere waits in the notice, which can bring the column back (problem 90); its table no longer has it.
 * False when no column of these is gone: the refusal is another. `before`: the collections as they were when it was
 * written, for a column the app has since learnt is gone. When they cannot be read, the refusal `e` says it of the only
 * one there is (task 343: with the network cut just then, what was typed was dropped).
 */
export async function holdColumns(
  id: string,
  values: Record<string, DataValue>,
  e: unknown,
  before = get().dataTypes ?? [],
): Promise<boolean> {
  const path = rowWrite(id, {}, undefined, 0).path;
  const leaves = takeToNotice(path, values);
  const here = sessionHere();
  const held = await columnsHeld(path, id, values, e, before, here);
  if (held) await heldSaved;
  // The account went as this was being asked: nothing of it is said to another, and it waits for its own.
  if (!here()) waitAgain(leaves);
  else inNotice(leaves);
  return held || !here();
}

/** The notice's «Restaurar»: back from the trash on the server, then what was typed is saved in it. */
export async function restoreHeld(h: Held) {
  if (h.kind === "cell") return;
  const t = get().t;
  const failed = (e: unknown) => toast(whyNot(e, h.kind === "page" ? "page" : "row"));
  let collection: string | undefined;
  try {
    if (h.kind === "page") await agent.restorePage(h.id);
    else collection = (await agent.restoreRow(h.id))?.collection;
  } catch (e) {
    if (isPurged(e)) {
      markPurged(h.id);
      return toast(t("trash.purged"));
    }
    // Not in the trash any more: restored in another tab.
    if (!isGone(e)) return failed(e);
  }
  notAway(h.id);
  const w = notGone(h.id);
  try {
    if (w) await sendWrite(w, false);
  } catch (e) {
    if (!unreached(e)) return failed(e);
  }
  if (h.kind === "page") await loadPages();
  else {
    if (collection) await afterMyData();
    void loadTree();
    rowsChanged();
    for (const [type, r] of Object.entries(get().rows))
      if (r.rows.some((x) => x.id === h.id)) void loadRows(type);
  }
  if (collection) toast(t("db.restoredWith", { name: collection }));
  else toast(t(h.kind === "page" ? "page.restored" : "db.restored"));
}

/** The open row again, or the one beside its table: its values, and its text unless something of it is being written here. */
export async function rowAgain(type: string, id: string, meanwhile = false) {
  const asked = rowAsked(id);
  let got: DataRow | null;
  try {
    got = await agent.dataRow(id);
  } catch (e) {
    if (!(e instanceof ApiError && e.status === 404)) setListsMissed(true);
    else {
      sayFromCopy(`row:${id}`, null);
      if (asked.open()) showAway("row", id, isPurged(e));
    }
    return;
  }
  if (got) seenRow(got);
  // Of one on the screen as this device kept it, whose own reading has not come: this one is newer, and takes its place.
  const first = !!got && asked.open() && !!openedRow(id) && rowReads.delete(id);
  await above.rowCame(type, id, got, asked, meanwhile || first);
}

/** What to know, as row `id` is asked for, of when its answer comes: what was sent from here, and what is open. */
export function rowAsked(id: string) {
  const { path } = rowWrite(id, {}, undefined, 0);
  const text = `${path} body`;
  const last = lastSent.get(text);
  const onItsWay = bodySends.has(id);
  const turn = turns;
  const waiting = () => unsent.some((w) => w.id === id);
  const waited = waiting();
  const made = !!madeHere.row(id);
  const v = get().view;
  const wasBeside = get().side?.id === id;
  /** Put in full since, from beside its table: it is the same one. */
  const whole = () => {
    const now = get().view;
    return wasBeside && now.kind === "row" && now.id === id;
  };
  return {
    /** A text of here may have got there after it was read. */
    text: () => onItsWay || made || lastSent.get(text) !== last,
    /** Some value of here got there after it was read: what is still on its way is over any answer. */
    values: () =>
      !waiting() &&
      (waited || [...lastSent].some(([key, n]) => n > turn && key.startsWith(`${path} `))),
    open: () => get().side?.id === id || get().view === v || whole(),
  };
}

function serverFailed(w: UnsentWrite) {
  const { failing: f, say } = failedAgain(failing.get(w.path), Date.now());
  failing.set(w.path, f);
  if (!say) return;
  const s = get();
  if (noRoom) return saidNotSaved(s.t("save.noRoom"), w);
  const title =
    w.kind !== "row"
      ? s.pages?.find((p) => p.id === w.id)?.title ||
        (w.kind === "page" ? w.patch.title : undefined)
      : s.rowDoc?.id === w.id
        ? s.rowDoc.title
        : s.recent.find((r) => r.id === w.id)?.title;
  saidNotSaved(title ? s.t("save.failing", { title }) : s.t("save.failingAny"), w);
}
