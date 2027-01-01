/**
 * Learning of what changed elsewhere as the window comes back, and sending again what had no answer.
 */

import { readMarkdown, SYS } from "@boni/views";
import { isGone, type RowChanges } from "../core/agent.ts";
import { ApiError, OfflineError } from "../core/api.ts";
import { newId } from "../core/clock.ts";
import { addStep } from "../core/steps.ts";
import { creating, merged, overRow, type UnsentWrite } from "../core/unsent.ts";
import type { Waiting } from "../core/waits.ts";
import { phoneLayout } from "../host.ts";
import { above } from "./above.ts";
import { showGone, waitingTitle } from "./behind.ts";
import { afterMyData, loadTrashColumns, loadTree, showAllPages, treeError } from "./collections.ts";
import {
  agent,
  away,
  configured,
  failing,
  listsMissed,
  noSession,
  ownWindow,
  rowsChanged,
  setListsMissed,
  tellLanguage,
  unreached,
  whyNot,
} from "./connection.ts";
import {
  bodiesPending,
  broughtBack,
  dropNames,
  removeLater,
  rowSaves,
  typingInCell,
} from "./editing.ts";
import { longJoined, showJoined } from "./joined.ts";
import {
  keepUnsent,
  keyOf,
  leftNotes,
  letGo,
  madeHere,
  neverSent,
  notAway,
  noteIs,
  orKept,
  resending,
  sayWaiting,
  seen,
  setLeftNotes,
  setResending,
  UNSENT_FILE,
  unreachable,
} from "./kept.ts";
import { keep, loadPages } from "./lists.ts";
import { loadMemories, loadShared } from "./memories.ts";
import {
  flushPage,
  openPage,
  openStart,
  pageIsGone,
  pageRead,
  sendNewPage,
  typedIn,
} from "./pages.ts";
import { forgetRecent } from "./recent.ts";
import {
  arrived,
  fromDevice,
  leftIn,
  leftTexts,
  madeLater,
  pageBases,
  refusesPage,
  restoreHeld,
  rowAgain,
  sayArrived,
  sayRefused,
  sendLeft,
  sendWrite,
  setLeftTexts,
  setTally,
  setWasOut,
  takeLeft,
  takeUnsent,
  tally,
  tookLeft,
  waitsHere,
  waitsItsTurn,
} from "./sending.ts";
import {
  FILES,
  get,
  hostRef,
  mainWindow,
  type State,
  set,
  setUnsent,
  store,
  unsent,
  type View,
} from "./state.ts";
import { toast } from "./toasts.ts";
import { loadToday } from "./today.ts";
import { loadTrash } from "./trash.ts";
import {
  dropRows,
  isBack,
  keepsRows,
  loadDataTypes,
  loadRows,
  MY_DATA,
  rowEverywhere,
  typeOfRow,
} from "./views.ts";

/**
 * At start and after a reconnection: the pages again, and the start page if none is open. If the owner went somewhere
 * while they came (a new page he is naming, another page), that is where he stays: the list was asked before his
 * page existed, so it is not in it (task 36: the start page took the window from a page being named after a login,
 * and what he typed went nowhere).
 */
export async function startPages() {
  tellLanguage();
  let read = false;
  // Said after the lists came, it may count a change they do not have: they are read again the next time (task 267).
  void learnVersion().then(() => {
    if (read) setListsMissed(true);
  });
  void loadTree();
  void loadDataTypes();
  void loadShared();
  const before = get().view;
  const pages = await loadPages();
  read = true;
  // A row open since before the connection went, as it is now (task 267): nothing else asks for it.
  const { view: v, side, row } = get();
  if (v.kind === "row" && v.type && row?.id === v.id) void rowAgain(v.type, v.id);
  if (side?.row) void rowAgain(side.type, side.id);
  if (v !== before) {
    // Asked again now that his page may be in: the list asked before it lacks it.
    void loadPages();
    return;
  }
  // On the phone the Boni tab's own screen is the conversation (`view: home` there), and each place has its own:
  // reading everything again (the live connection opening as the app comes back, or as it floats as Android's bubble)
  // never puts the start page under it, with a page's Back and «…» over the conversation (task 115).
  if (v.kind === "home" && phoneLayout() && get().tab !== "home") return;
  // One deleted elsewhere with something typed in it stays under its notice (task 244): it is where that text is. Also
  // what waits for its pause to be sent, or is on its way: it is not among the unsent yet (task 307).
  const written = v.kind === "page" && get().page?.id === v.id && typedIn(v.id);
  if (v.kind === "home" || (v.kind === "page" && !written && !pages?.some((p) => p.id === v.id)))
    await openStart(v);
  else if (v.kind === "page") await openPage(v.id, v);
}

/** Ctrl+Z after «Nuevo»: the row goes to the trash, and Ctrl+Shift+Z brings it back. */
export const addedStep = (type: string, id: string, place: string) =>
  addStep(place, {
    undo: () =>
      removeRow(type, id)
        .then(() => {
          forgetRecent(id);
          dropRows(type, [id]);
          rowsChanged(type);
          void loadTree();
        })
        .catch((e) => toast(whyNot(e, "row"))),
    redo: () =>
      bringRowBack(id)
        .then(() => {
          rowsChanged(type);
          return Promise.all([loadRows(type), loadTree()]);
        })
        .catch((e) => toast(whyNot(e, "row"))),
  });
/** A row to the trash; out of reach, it leaves the screens and goes when the server is there (DT-48). */
export async function removeRow(type: string, id: string): Promise<void> {
  await madeHere.settled(id);
  let no: unknown = null;
  const entry = newId();
  if (!madeHere.row(id)) {
    const keeps = keepsRows(type);
    if (!keeps || !get().lost)
      try {
        dropNames.set(id, entry);
        return await agent.deleteRow(id, keeps ? entry : undefined);
      } catch (e) {
        if (!keeps || !unreached(e)) throw e;
        no = e;
      }
  }
  await removeLater(type, id, entry, no);
  if (!get().lost && !unreachable) void sendUnsent();
  else madeLater();
}
/** Back from the trash, or from among what waits to be deleted. */
export async function bringRowBack(id: string): Promise<void> {
  if (!(await madeHere.undelete(id))) {
    const drop = madeHere.gone(id);
    const made = drop?.row ?? neverSent.get(id);
    // Sent, with no answer: whether or not the server had deleted it, it is there now, and if that request is still on
    // its way it does nothing when it comes (D-119).
    if (!made || made.tried)
      await broughtBack(agent.restoreRow(id, drop?.entry ?? dropNames.get(id)));
    // Made here, it goes again as it is: whole if it never got there, or what of it did not.
    const kept = made ? madeHere.again(made) : !madeHere.gone(id) || madeHere.forget(id);
    if (!kept) throw new OfflineError("not kept");
  }
  neverSent.delete(id);
  dropNames.delete(id);
  isBack(id);
  if (!get().lost) void sendUnsent();
}

/** The texts apart go; the paths of those that did not. */
async function sendLeftTexts(): Promise<Set<string>> {
  const not = new Set<string>();
  for (const { file, w } of leftTexts) {
    // Written here meanwhile: this window's goes first.
    if (unsent.some((x) => x.path === w.path && x.kind === "row" && x.body !== undefined)) continue;
    let sent = false;
    try {
      // The main process takes it out of its file as the server answers, also with this window gone meanwhile.
      sent = await sendLeft(w, (body) =>
        hostRef.desktop?.tookUnsent?.({ file, path: w.path, sent: body }),
      );
    } catch (e) {
      // Refused for good (the note is in the trash): as a write of this window, which says so.
      if (!unreached(e) && !waitsHere(w.path)) {
        setUnsent(merged(unsent, w));
        keepUnsent();
        tookLeft(file, w);
      }
    }
    if (sent) void catchUp();
    else not.add(w.path);
  }
  setLeftTexts([]);
  return not;
}

/** What other windows left goes, before this one's own; what is open shows it once the server has it. */
async function sendLeftNotes() {
  for (const w of [...leftNotes]) {
    let sent = false;
    let no: unknown = null;
    try {
      sent = await sendLeft(w);
    } catch (e) {
      no = e;
    }
    // Refused for good (the note is in the trash): as a write of this window, which says so.
    const own = no !== null && !unreached(no) && !unsent.some((x) => x.path === w.path);
    if (!sent && !own) continue;
    setLeftNotes(leftNotes.filter((x) => x !== w));
    if (own) setUnsent(merged(unsent, w));
    else letGo([w], w.at);
    keepUnsent();
    if (sent) void catchUp();
  }
}

/** «Restaurar» of what waits and was stopped: what is in the trash and stopped it is back, and it goes. */
export async function restoreWaiting(w: Waiting) {
  if (!w.made) {
    const path = w.row?.path ?? w.page?.path;
    if (path) await restoreHeld({ kind: w.kind, path, id: w.id, title: waitingTitle(w) });
    return;
  }
  const type = w.why?.type;
  try {
    await broughtBack(agent.restoreRow(type ? SYS.data.row + type : w.id));
  } catch (e) {
    return toast(type ? treeError(e) : whyNot(e, "row"));
  }
  madeHere.retry(w.id);
  if (type) await afterMyData();
  await sendUnsent();
}

/**
 * «Descartar» of the list of what waits (DT-49): it is not sent, and the screens have again what the server said last.
 * A deletion, discarded, brings the row back; a row the server may have already goes to the trash there.
 */
export async function discardWaiting(w: Waiting) {
  const { id } = w;
  const path = w.row?.path;
  const its = unsent.filter((x) => (path ? x.path === path : x.kind !== "row" && x.id === id));
  letGo(its);
  setUnsent(unsent.filter((x) => !its.includes(x)));
  bodiesPending.delete(id);
  keepUnsent();
  set({ held: get().held.filter((h) => h.kind === "cell" || !its.some((x) => x.path === h.path)) });
  if (w.drop) {
    const { type } = w.drop;
    await bringRowBack(id).catch((e) => toast(whyNot(e, "row")));
    rowsChanged(type);
    if (get().rows[type]) await loadRows(type);
    return;
  }
  if (w.made) {
    if (w.made.tried && !w.why) await removeRow(w.made.type, id);
    else madeHere.forget(id);
    forgetRecent(id);
    dropRows(w.made.type, [id]);
    return rowsChanged(w.made.type);
  }
  if (w.kind === "page") {
    const v = get().view;
    const open = v.kind === "page" && v.id === id;
    if (open) set({ page: null });
    await loadPages();
    if (open) await (get().pages?.some((p) => p.id === id) ? openPage(id) : openStart(v));
    return;
  }
  // As it is without what was let go.
  const row = await orKept(null, (a) => a.dataRow(id)).catch(() => null);
  if (!row) return rowsChanged();
  if (w.row?.body !== undefined) {
    noteIs(id, row.body ?? "");
    const { blocks, source } = readMarkdown(row.body ?? "");
    showJoined(id, { text: row.body ?? "", blocks, source, merged: false });
  }
  rowEverywhere(row, Object.keys(w.row?.values ?? {}));
  rowsChanged(typeOfRow(id));
}

// ---------- a tab that comes back learns of what changed elsewhere (task 220, problem 105) ----------
/** The server's version this window's lists were read at; null until it said one. */
let listsAt: number | null = null;
/** The mark of what the automations show in the pages, as that answer said it (AU-134). */
let shownMark: string | undefined;
/** The mark of how his collections look (views, widths, what is hidden), which is not in the version either (D-150). */
let looksMark: string | undefined;
let catchingUp = false;
/** It came to the front once more while it was catching up. */
let frontAgain = false;

/** What the automations show in the pages changed (AU-134): the open one asks for its own again. */
export function shownIn(got: RowChanges) {
  if (got.shown === shownMark) return;
  shownMark = got.shown;
  set((s) => ({ shownTick: s.shownTick + 1 }));
}

/** What others share with this account, which is in their stores and not in this one's version (D-139). */
let sharedMark: string | undefined;
function sharedIn(got: RowChanges) {
  if (got.shared === sharedMark) return;
  sharedMark = got.shared;
  void loadShared();
}

/** The version as the lists are about to be read, for what changes from then on. A server from before says none. */
async function learnVersion() {
  // Past any version: it answers its own and reads nothing.
  const got = await agent.dataChanges([], Number.MAX_SAFE_INTEGER).catch(() => null);
  listsAt = got?.version ?? null;
  shownMark = got?.shown;
  looksMark = got?.looks;
  sharedMark = got?.shared;
}

/**
 * The window comes back to the front: one short question says whether anything changed since its lists were read
 * (A-15), and only then the pages, the tree and the collections are read again, with what is open and «Recientes».
 * Never over what is being typed: what is kept here goes over the lists, and an open page is joined by its blocks.
 */
export async function catchUp() {
  if (listsAt === null || document.visibilityState === "hidden") return;
  if (!configured(get().settings) || typingInCell()) return;
  if (catchingUp) {
    frontAgain = true;
    return;
  }
  catchingUp = true;
  try {
    const rows = get().recent.filter((r) => r.kind === "row");
    const got = await agent.dataChanges([...new Set(rows.map((r) => r.type))], listsAt);
    if (got) {
      shownIn(got);
      sharedIn(got);
    }
    if (!got) return;
    if (got.version === listsAt && !listsMissed) {
      // Only how his collections look: a view made in another window (D-150).
      if (got.looks === looksMark || typingInCell()) return;
      looksMark = got.looks;
      await Promise.all([loadTree(), loadDataTypes()]);
      return;
    }
    listsAt = got.version;
    setListsMissed(false);
    flushPage();
    const typing = typingInCell();
    // Not read under a cell being typed in: the next time.
    if (!typing) looksMark = got.looks;
    await Promise.all([loadPages(), loadTree(), typing ? undefined : loadDataTypes()]);
    await recentAgain(got);
    const v = get().view;
    if (v.kind === "page") await pageAgain(v);
    else if (v.kind === "row" && v.type) await rowAgain(v.type, v.id);
    else if (v.kind === "allPages") await loadRows(MY_DATA);
    else if (v.kind === "today") await loadToday();
    else if (v.kind === "memory") await loadMemories();
    else if (v.kind === "collection" && get().dataTypes?.every((d) => d.id !== v.type))
      showAllPages();
    const { side } = get();
    if (side) await rowAgain(side.type, side.id);
    // «Papelera», open meanwhile; with more than its first ones on the screen it stays as it is.
    if (get().trash && !get().trashNext) await Promise.all([loadTrash(), loadTrashColumns()]);
  } catch {
    // No connection, or a server that failed: the next time asks for the same.
  } finally {
    catchingUp = false;
    if (frontAgain) {
      frontAgain = false;
      void catchUp();
    }
  }
}

/** The rows of «Recientes» with the names they have now, without those that are in the trash. */
async function recentAgain(got: RowChanges) {
  for (const r of get().recent) {
    if (r.kind !== "row") continue;
    const c = got.types[r.type];
    const titleField = get().dataTypes?.find((d) => d.id === r.type)?.titleField ?? "";
    let row = c?.rows.find((x) => x.id === r.id);
    let type = r.type;
    if (c?.gone.includes(r.id) || got.full) {
      // In the trash, or in another collection.
      try {
        const now = await agent.dataRow(r.id);
        if (!now) continue;
        row = now;
        type = now.type ?? type;
      } catch (e) {
        if (e instanceof ApiError && e.status === 404) forgetRecent(r.id);
        else setListsMissed(true);
        continue;
      }
    }
    const title = row?.values[titleField];
    if (!row || (typeof title !== "string" && type === r.type)) continue;
    const recent = get().recent.map((x) =>
      x.kind === "row" && x.id === r.id
        ? { ...x, type, title: typeof title === "string" ? title : x.title }
        : x,
    );
    // The last row open says its own title there (`RecentSection`); on the screen, `rowAgain` brings it.
    const { row: last, view } = get();
    const kept = last?.id === r.id && !(view.kind === "row" && view.id === r.id) ? last : null;
    set({
      recent,
      ...(kept
        ? { row: overRow({ ...kept, values: row.values, updated: row.updated }, unsent) }
        : {}),
    });
    void keep(FILES.recent, { items: recent });
  }
}

/** The open page again, when it is not the one this window has. */
async function pageAgain(v: Extract<View, { kind: "page" }>) {
  if (creating(unsent, v.id)) return;
  try {
    const got = await agent.page(v.id);
    if (get().view !== v || !got) return;
    pageRead(got);
    notAway(v.id);
    if (got.version === undefined || got.version !== pageBases.get(v.id)?.version)
      await openPage(v.id, v);
  } catch (e) {
    if (!isGone(e)) setListsMissed(true);
    else if (get().view === v) await pageIsGone(v.id, v, e);
  }
}

/** Page `id` again, if it is the open one: an automation has just changed what its controls hold (AU-134). */
export async function pageChanged(id: string) {
  const v = get().view;
  if (v.kind === "page" && v.id === id) await pageAgain(v);
}

/** Something typed in row `id` waits for its pause or has not arrived. */
export const writingIn = (id: string) =>
  bodiesPending.has(id) || id in get().longNotes || unsent.some((w) => w.id === id);
/** What was kept on the device goes to the server, in order, at the start and every minute; offline it waits. */
export async function sendUnsent() {
  if (resending) sendAgain = true;
  if (resending || away || !configured(get().settings)) return;
  setResending(true);
  sendAgain = false;
  if (!tally) setTally({ sent: 0, asked: 0 });
  let no: { w: UnsentWrite; e: unknown } | null = null;
  let more = false;
  /** The server was not reached: what is left waits. */
  let out = false;
  try {
    // Another window of the app (the note's peek, a browser's tab that closed) may have left some too. Not while this
    // one's own do not get through: two windows with no connection would each join the other's every minute.
    const text = await store.read(UNSENT_FILE).catch(() => null);
    if (!unreachable || !unsent.length) {
      const left = fromDevice(text).filter((w) => !seen.has(keyOf(w)));
      takeUnsent(left);
      if (left.length) keepUnsent();
      showGone();
    }
    takeLeft(text);
    // The pages made here first: what was typed in them goes once they are.
    const paths = [
      ...unsent.filter((w) => w.kind === "new-page"),
      ...unsent.filter((w) => w.kind !== "new-page"),
    ].map((w) => w.path);
    // The rows made here first of all: what else waits may name them.
    const rows = await madeHere.sendRows();
    out = rows === "out";
    if (out) return;
    // After the list is made: what is typed meanwhile sends itself.
    if (leftNotes.length) await sendLeftNotes();
    const waits = await sendLeftTexts();
    for (const path of paths) {
      const w = unsent.find((x) => x.path === path);
      if (!w || w.gone || (failing.get(path)?.next ?? 0) > Date.now()) continue;
      // A page refused before says so under its name already.
      const said = w.kind === "page" && w.id in get().pageHeld;
      try {
        if (w.kind === "new-page") await sendNewPage(w, false);
        else await sendWrite(w, false);
        if (w.kind === "page") arrived(1, 0);
      } catch (e) {
        // No connection or no session: the rest wait too. A server that fails one write still gets the others.
        out = e instanceof OfflineError || noSession(e);
        if (out) break;
        if (refusesPage(e) && !said && !unsent.some((x) => x.path === path && x.gone))
          no ??= { w, e };
      }
    }
    // What was deleted, once nothing written in it is on its way.
    const still = (id: string) =>
      unsent.some((w) => w.id === id && !w.gone && !longJoined.has(id)) || rowSaves.has(id);
    if (!out) {
      const drops = await madeHere.sendDrops((id) => !still(id));
      out = drops === "out";
      set({ waitsOld: rows === "old" || drops === "old" });
    }
    // Said once, however many were refused.
    if (no) sayRefused(no.w, no.e);
    // What another window left of something that waited here, or a second one of the same: now it can go.
    const now =
      mainWindow && !ownWindow && hostRef.desktop
        ? await store.read(UNSENT_FILE).catch(() => null)
        : null;
    more = !unreachable && leftIn(now).some((w) => !waitsItsTurn(w) && !waits.has(w.path));
  } finally {
    setResending(false);
    if (!out) {
      if (!no) sayArrived();
      setTally(null);
      setWasOut(false);
    }
    sayWaiting();
  }
  if (more || (sendAgain && !out)) await sendUnsent();
}
above.sendUnsent = sendUnsent;
/** Asked for while it was going: what came in meanwhile goes in another round. */
let sendAgain = false;

/** The phone's list of conversations, opened and closed from its top bar (Back closes it too). */
export const toggleChatList = (open = !get().chatList) => set({ chatList: open });
/** A record's History is on the screen: a side panel like the others. */
export const historyOpen = (s: Pick<State, "rowHistory" | "view">) =>
  s.rowHistory && s.view.kind === "row";
