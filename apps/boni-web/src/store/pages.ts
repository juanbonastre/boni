/**
 * Pages: opening, writing, saving and undoing them, their files, their subpages and their chat.
 */

import { newId as entityId } from "@boni/entities";
import {
  type DatabaseView,
  PAGE_LIMITS,
  type PageEvent,
  type PageSpec,
  resolveTemplateLinks,
  templatePage,
  withPassed,
} from "@boni/views";
import { isGone, isPurged, type Page, type PageChat } from "../core/agent.ts";
import { ApiError } from "../core/api.ts";
import { inRun } from "../core/docModel.ts";
import { sendFile } from "../core/fileSends.ts";
import {
  acceptedName,
  type NotKept,
  notKeptText,
  unsendable,
  whyNotKept,
} from "../core/filesNotKept.ts";
import { changesOf, type PageChatEdit } from "../core/pageChatEdit.ts";
import { same as samePage, side as sideOf } from "../core/pageMerge.ts";
import { neighbourOf, placeAt } from "../core/pageTree.ts";
import { titleLine } from "../core/pasteLine.ts";
import { rangeIds } from "../core/selection.ts";
import { readJson } from "../core/storage.ts";
import {
  type Caret,
  type Changed,
  caretAfter,
  type EditKind,
  editKind,
  goesOnAs,
  sameStep,
} from "../core/undoStep.ts";
import {
  creating,
  made,
  newPageWrite,
  overPage,
  type PagePatch,
  type PageWrite,
  pageWrite,
  refusedPage,
  renamed,
  type UnsentWrite,
} from "../core/unsent.ts";
import { MAX_DROP_BYTES } from "../core/uploads.ts";
import { filterBack } from "../core/viewColumns.ts";
import { phoneLayout } from "../host.ts";
import { showAway } from "./behind.ts";
import { openCollection, setLeftOn, showAllPages, showToday } from "./collections.ts";
import {
  agent,
  failing,
  isKept,
  offlineCopy,
  orOffline,
  rowsChanged,
  unreached,
  whyNot,
} from "./connection.ts";
import { canDrop } from "./conversations.ts";
import {
  blockId,
  broughtBack,
  docSlot,
  editing,
  forgetHistory,
  histories,
  historyNow,
  inDoc,
  madePage,
  NO_STEPS,
  putSlash,
  rowSaves,
  setPutSlash,
  typingInText,
  withoutPut,
} from "./editing.ts";
import {
  keepUnsent,
  letGo,
  orKept,
  pending,
  setPending,
  setUnreachable,
  unsentKept,
} from "./kept.ts";
import { keep, loadPages } from "./lists.ts";
import { forgetRecent, noteRecent } from "./recent.ts";
import {
  backAgain,
  closePanel,
  flushRowBody,
  keepLastPage,
  keptLater,
  pageBases,
  pageSends,
  refusesPage,
  saidNotSaved,
  saveAgain,
  sayRefused,
  sendWrite,
  setRowBlocks,
} from "./sending.ts";
import {
  type Block,
  errorText,
  FILES,
  get,
  type Held,
  mainWindow,
  type PutSlash,
  type State,
  set,
  setUnsent,
  store,
  takesFiles,
  unsent,
  useStore,
  type View,
} from "./state.ts";
import { loadInbox, loadRuns, newIsFile, sayLoaded, toast, toastUndo } from "./toasts.ts";
import { dropRows, loadDataTypes, loadRows, ruleGone } from "./views.ts";

/** Back from a chart or the conversation's screens: to the page open before, else the start. */
export const showStart = () => {
  const page = get().page;
  if (page) set({ view: { kind: "page", id: page.id } });
  else void openStart();
};
export async function undoRun(id: string) {
  const t = get().t;
  try {
    const n = await agent.undo(id);
    toast(t("log.undone", { n }));
    rowsChanged();
    // Its turn in the conversation has nothing left to undo.
    set((s) => ({
      chat: s.chat.map((e) =>
        e.result?.run === id ? { ...e, result: { ...e.result, changed: false } } : e,
      ),
    }));
  } catch (e) {
    toast(e instanceof ApiError && e.status === 409 ? t("log.cannotUndo") : errorText(t, e));
  }
  // The run of an accepted proposal, undone, brings it back to the inbox (problem 85).
  await Promise.all([loadRuns(), loadInbox(), pagesAfterRun()]);
}

/** What a turn did, for «Elegir»; null, and said, when it cannot be read. */
export async function loadTurnDid(id: string) {
  try {
    return await agent.turnDid(id);
  } catch (e) {
    toast(errorText(get().t, e));
    return null;
  }
}

/** What a turn did to these records alone taken back («Elegir», D-195); whether it was. */
export async function undoSome(id: string, ids: string[]): Promise<boolean> {
  const t = get().t;
  let done = false;
  try {
    const { undone, several, changed } = await agent.undoSome(id, ids);
    done = true;
    toast(t("log.undone", { n: undone }));
    rowsChanged();
    set((s) => ({
      chat: s.chat.map((e) => {
        if (e.result?.run !== id) return e;
        const { several: _, ...result } = e.result;
        return { ...e, result: { ...result, changed, ...(several ? { several } : {}) } };
      }),
    }));
  } catch (e) {
    toast(e instanceof ApiError && e.status === 409 ? t("log.cannotUndo") : errorText(t, e));
  }
  await Promise.all([loadRuns(), loadInbox(), pagesAfterRun()]);
  return done;
}

/** After a run or its Undo: the pages again, and the start if the open page is no longer there. */
export async function pagesAfterRun() {
  const pages = await loadPages();
  const v = get().view;
  if (pages && v.kind === "page" && !pages.some((p) => p.id === v.id)) await openStart();
  else if (pages && v.kind === "page") await openPage(v.id);
}

// ------------------------------------------------------------------ pages (docs/extensiones.md 6)
/** Something typed in page `id` waits for its pause, is on its way or has not arrived. */
export const typedIn = (id: string) =>
  pending?.id === id || pageSaves.has(id) || unsent.some((w) => w.id === id);

/** The page this window shows as the device kept it, until the server's copy of it is read. */
let keptShown: string | null = null;
export const setKeptShown = (to: string | null) => {
  keptShown = to;
};
let firstRead: ((page: Page) => void) | null = null;
/**
 * `then` is told the server's copy of page `id`, shown as this device kept it, once it is read and before it is on the
 * screen: what it starts as it opens (AU-116) may have been set elsewhere since. The answer takes it back.
 */
export function oncePageRead(id: string, then: (page: Page) => void): () => void {
  if (keptShown !== id) return () => {};
  firstRead = then;
  return () => {
    if (firstRead === then) firstRead = null;
  };
}
export function pageRead(page: Page) {
  if (keptShown !== page.id) return;
  keptShown = null;
  const told = firstRead;
  firstRead = null;
  told?.(page);
}

export async function openPage(id: string, from?: View) {
  // What was being written goes, and is not waited for: with a server that does not answer, the page opens all the
  // same. Of this same page, what is on its way is still kept here, and joined with the copy that comes (below).
  flushPage();
  void flushRowBody();
  // Asked for while `from` was open (the start, after a login): somewhere else he went meanwhile is where he stays.
  if (from && get().view !== from) return;
  const before = get().view;
  const same = get().page?.id === id;
  set({ view: { kind: "page", id }, page: same ? get().page : null });
  // Already on the screen: among the recent ones at once, not as a slow server answers, which would move the list then.
  const shown = get().page;
  if (shown) noteRecent({ kind: "page", id, title: shown.title });
  /** The version shown from what this device keeps while the server's came (DT-52). */
  let meanwhile: number | null = null;
  const known = pageBases.has(id);
  try {
    let got = await orKept(
      `page:${id}`,
      (a) => a.page(id),
      (kept) => {
        const v = get().view;
        if (!kept || get().page || v.kind !== "page" || v.id !== id) return;
        // As at the start with the last one open: what is typed on it is joined with the server's.
        const last = pageBases.get(id);
        const newer = last && (last.version ?? 0) > (kept.version ?? 0) ? last : kept;
        meanwhile = newer.version ?? 0;
        keptShown = id;
        const page = overPage(pageSends.arrived(newer), unsent);
        set({ page });
        sayLoaded(`page:${id}`, null);
        noteRecent({ kind: "page", id, title: page.title });
      },
    );
    const v = get().view;
    if (!got || v.kind !== "page" || v.id !== id) return;
    const kept = isKept(`page:${id}`);
    if (kept) {
      // The last one opened here may be newer than the copy.
      const last = pageBases.get(id) ?? (await lastPageKept(id));
      if (last && (last.version ?? 0) > (got.version ?? 0)) got = { ...got, ...last };
      if (get().view !== v) return;
      keptShown = id;
    } else pageRead(got);
    // Typed while it came (the page read again after a reconnection): kept now, on the copy it was made on.
    if (pending?.id === id) flushPage();
    const base = pageBases.get(id);
    // The newest copy here; a change of it kept here is joined with what changed there meanwhile (core/pageSend.ts).
    const now = pageSends.arrived(got);
    // Changed elsewhere since this window had it: Undo would write a version without that.
    if (base && !samePage(sideOf(base), sideOf(now))) forgetHistory(id);
    const page = overPage(now, unsent);
    if (!kept) void backAgain(id);
    set({ page });
    sayLoaded(`page:${id}`, null);
    noteRecent({ kind: "page", id, title: page.title });
    await keepLastPage(id);
  } catch (e) {
    const here = () => {
      const v = get().view;
      return !get().page && v.kind === "page" && v.id === id;
    };
    // A page made here that the server has not made yet (task 109) is what was kept of it.
    if (creating(unsent, id)) {
      if (here()) set({ page: madePage(id) });
      return;
    }
    if (isGone(e)) {
      // Nothing is typed on what was shown meanwhile: it opens as one that is gone, and what was open comes back.
      const open = get().view;
      if (meanwhile !== null && open.kind === "page" && open.id === id && !typedIn(id))
        set({ page: null });
      return pageIsGone(id, before, e);
    }
    // The server is there and does not give it: what this device kept is not what there is, unless he wrote in it.
    if (meanwhile !== null && get().view.kind === "page" && get().page?.id === id) {
      if (typedIn(id) || typingInText() || (pageBases.get(id)?.version ?? 0) > meanwhile)
        return toast(whyNot(e, "page"));
      keptShown = null;
      set({ page: null });
    }
    if (!here()) return;
    // One seen before opens as this device has it (task 220), and is read again once the server is there.
    const seen =
      unreached(e) && (known || meanwhile === null)
        ? (pageBases.get(id) ?? (await lastPageKept(id)))
        : null;
    if (!here()) return;
    if (seen) {
      keptShown = id;
      return set({ page: overPage(pageSends.arrived(seen), unsent) });
    }
    sayLoaded(`page:${id}`, e);
  }
}
/** Page `id` as the device keeps the last one opened; null when it is another. */
const lastPageKept = async (id: string) => {
  const last = await readJson<{ page: Page }>(store, FILES.lastPage).catch(() => null);
  return last?.page?.id === id ? last.page : null;
};

/** Page `id`, asked for from `before`, was deleted in another tab: said, and what was open comes back (task 220). */
export async function pageIsGone(id: string, before: View, why: unknown) {
  const showing = () => {
    const v = get().view;
    return v.kind === "page" && v.id === id;
  };
  if (!showing()) return;
  // On the screen with nothing typed kept: it stays, under the notice that says it.
  if (get().page) return showAway("page", id, isPurged(why));
  const pages = await loadPages();
  // Still listed: the server says one thing and the other.
  if (pages?.some((p) => p.id === id)) return toast(orOffline("page.loadError"));
  if (!showing()) return;
  toast(get().t(isPurged(why) ? "trash.purged" : "page.gone"));
  if (before.kind === "page" && pages?.some((p) => p.id === before.id)) await openPage(before.id);
  else if (before.kind === "page" || before.kind === "home") await openStart();
  else set({ view: before });
}

/**
 * A page opened by a link that carries values (D-59): opened, then its controls named take them, saved with it (as
 * a change of the person's, undoable) when one changed.
 */
export async function openPageWith(id: string, values: Record<string, string | number | null>) {
  await openPage(id);
  const page = get().page;
  if (page?.id !== id || !Object.keys(values).length) return;
  const { blocks, changed } = withPassed(page.spec.blocks, values);
  if (changed) inDoc(id, () => setPageBlocks(blocks));
}

/**
 * The start screen: the last page opened here if it still exists, else the first; none, the welcome. `from`: the
 * view it was asked over (at start, after a login). A section opened while the last page was read stays: on the
 * desktop that read goes to the app's main process, and a click on «Automatizaciones» as the app connected was put
 * under the start page (CI, 2026-11-16).
 */
export async function openStart(from?: View) {
  const pages = get().pages;
  if (!pages?.length) {
    set({ view: { kind: "home" }, page: null });
    return;
  }
  const last = await readJson<{ page: Page }>(store, FILES.lastPage);
  if (from && get().view !== from) return;
  const id = pages.some((p) => p.id === last?.page?.id)
    ? (last?.page.id as string)
    : (pages.find((p) => !p.parent) ?? pages[0])?.id;
  // The one left open is found as the sidebar was left; the first page of an account is unfolded to.
  if (from && id === last?.page?.id) setLeftOn(`page:${id}`);
  if (id) await openPage(id, from);
}

/** A new page (as Notion's): untitled, open at once with the caret in its name. It is on screen before the server
 * answers, with the id this device gives it (task 109, D-70): what is typed in it is kept as in any page and goes
 * once the server has made it; closed before then, or without a connection, both are kept and go later, and a create
 * sent again is the same page on the server. */
export async function newPage(parent: string | null = null) {
  flushPage();
  const w = newPageWrite(entityId("e"), parent, Date.now());
  setUnsent([...unsent, w]);
  const temp = madePage(w.id);
  set({
    pages: [...(get().pages ?? []), temp],
    page: temp,
    view: { kind: "page", id: temp.id },
    pageFocus: { title: true },
  });
  noteRecent({ kind: "page", id: temp.id, title: "" });
  await sendNewPage(w).catch(() => undefined);
}

/**
 * A page made here goes to the server with its id (task 109, D-70); once it is there, what was typed in it follows
 * (`fresh`: from `newPage`; a resend leaves that to `sendUnsent`, which sends it next). Without a connection or with
 * a failing server it stays kept and goes later; refused, it leaves the screen with what was typed in it, as before.
 */
export async function sendNewPage(w: UnsentWrite, fresh = true): Promise<void> {
  if (w.kind !== "new-page") return;
  let page: Page | null;
  try {
    page = await agent.createPage({ id: w.id, title: "", parent: w.parent });
  } catch (e) {
    if (refusesPage(e)) return refusedNewPage(w, e);
    keptLater(w, e, fresh);
    throw e;
  }
  if (!page) return refusedNewPage(w);
  setUnreachable(false);
  failing.delete(w.path);
  setUnsent(made(unsent, w.id));
  // Made already, its answer lost, and written elsewhere since: what was typed here is joined with that (task 209).
  pageSends.arrived(page);
  // A server before task 109 gave it an id of its own: what was typed here goes to that one.
  if (page.id !== w.id) pageMadeAs(w.id, page.id);
  const id = page.id;
  const open = get().page?.id === id ? (get().page as Page) : null;
  const shown: Page = open
    ? { ...page, title: open.title, icon: open.icon, spec: open.spec }
    : overPage(page, unsent);
  const list = get().pages ?? [];
  set({
    pages: list.some((p) => p.id === id)
      ? list.map((p) => (p.id === id ? shown : p))
      : [...list, shown],
    ...(open ? { page: shown } : {}),
  });
  if (unsentKept) keepUnsent();
  const kept = unsent.find((x) => x.kind === "page" && x.id === id);
  if (kept && (fresh || id !== w.id)) await sendWrite(kept).catch((e) => sayRefused(kept, e));
  if (open) await keepLastPage(id);
  await keep(FILES.pages, { pages: get().pages });
}

/** The server refused a page made here (not a connection's fault): it is not made, nor what was typed in it. */
async function refusedNewPage(w: UnsentWrite, e?: unknown) {
  letGo(unsent.filter((x) => x.id === w.id && x.kind !== "row"));
  setUnsent(unsent.filter((x) => !(x.id === w.id && x.kind !== "row")));
  failing.delete(w.path);
  if (unsentKept) keepUnsent();
  set({ pages: (get().pages ?? []).filter((p) => p.id !== w.id) });
  if (get().page?.id === w.id) await openStart();
  toast(whyNot(e, "page"));
}

/** Page `from` is `to` on the server (one before task 109): everywhere this device has it. */
/** The pages made here that a server before task 109 gave an id of its own: the id shown first, and the server's. */
const madeAsIds = new Map<string, string>();
/** Whether `to` is the id a server gave the page shown as `from` (the same page: it rises once, App.tsx). */
export const sameMadePage = (from: string, to: string) => madeAsIds.get(from) === to;

function pageMadeAs(from: string, to: string) {
  madeAsIds.set(from, to);
  setUnsent(renamed(unsent, from, to));
  if (pending?.id === from) pending.id = to;
  const s = get();
  set({
    pages:
      s.pages?.filter((p) => p.id !== to).map((p) => (p.id === from ? { ...p, id: to } : p)) ??
      null,
    ...(s.page?.id === from ? { page: { ...s.page, id: to } } : {}),
    ...(s.view.kind === "page" && s.view.id === from
      ? { view: { kind: "page" as const, id: to } }
      : {}),
    recent: s.recent.map((r) => (r.id === from ? { ...r, id: to } : r)),
  });
}

// Changes to the open page are kept at once on screen and sent together after a short pause (typing does
// not make a request per key); opening another page or leaving the window sends what is pending.
const SAVE_AFTER_MS = 500;

function savePage(id: string, patch: { title?: string; icon?: string; spec?: PageSpec }) {
  if (pending && pending.id !== id) flushPage();
  if (pending) clearTimeout(pending.timer);
  setPending({
    id,
    patch: { ...pending?.patch, ...patch },
    timer: setTimeout(flushPage, SAVE_AFTER_MS),
  });
}
export const slashPut = () => putSlash;
export const putSlashIn = (p: PutSlash | null) => {
  setPutSlash(p);
};
/** What «+» will need to leave everything as it is now, with the caret at `focus`. */
export const beforeSlash = (focus: PutSlash["focus"]): Omit<PutSlash, "id"> => ({
  blocks: editing()?.spec.blocks ?? [],
  focus,
  redo: historyNow().future,
});

/** The pages' saves on their way, by page (task 209: each page's go one after another, core/pageSend.ts). */
export const pageSaves = new Map<string, Promise<void>>();

/**
 * What is pending of the open page goes now (taken at once: a change made meanwhile waits for the next save). It joins
 * the writes kept to send at once, so a window closing right after keeps it on the device (`pagehide`). Not waited
 * for: what needs a page as it was just written waits for that page's (`pageSaved`).
 */
export function flushPage(): void {
  const p = pending;
  if (!p) return;
  setPending(null);
  clearTimeout(p.timer);
  const { spec } = p.patch;
  const patch = spec ? { ...p.patch, spec: { ...spec, blocks: withoutPut(spec.blocks) } } : p.patch;
  const w = pageWrite(p.id, patch, Date.now());
  // With the copy it is made on, kept on the device with it as the window goes (task 209).
  pageSends.add(w);
  const save = savePending(p, w).catch(() => undefined);
  pageSaves.set(p.id, save);
  void save.then(() => pageSaves.get(p.id) === save && pageSaves.delete(p.id));
}

/** Page `id`'s saves only: what needs that page as it was just written waits for them, never for another page's. */
export async function pageSaved(id: string) {
  flushPage();
  await pageSaves.get(id);
}

/**
 * Whether the server has page `id` as it is here, once its saves on their way have come back, also those of what he went
 * on writing meanwhile; false when something did not reach it: refused, past a limit, or with no connection.
 */
export async function pageStored(id: string): Promise<boolean> {
  do await pageSaved(id);
  while (pageSaves.has(id));
  return !unsent.some((w) => w.id === id);
}
/**
 * Whether the server has row `id` as it is here (task 258), once what was written in it has come back, its text too: what
 * reads the row there waits for it, as `pageStored` for a page. False when something did not reach it or was refused.
 */
export async function rowStored(id: string): Promise<boolean> {
  void flushRowBody();
  let taken = true;
  // The last one says it: a save whose answer was lost goes again within the next.
  for (let going = rowSaves.get(id); going; going = rowSaves.get(id))
    taken = (await Promise.all(going)).at(-1) ?? taken;
  const s = get();
  const kept = s.longNotes[id] !== undefined || s.held.some((h) => h.id === id);
  return taken && !kept && !unsent.some((w) => w.id === id);
}

async function savePending(p: { id: string; patch: PagePatch }, w: UnsentWrite) {
  try {
    await sendWrite(w, true, false);
    if (p.patch.title !== undefined || p.patch.icon !== undefined)
      await keep(FILES.pages, { pages: get().pages });
  } catch (e) {
    // Without a connection it is kept on this device and goes later: what is on the screen stays. In the trash
    // (task 211), it stays too, with the notice that offers «Restaurar».
    if (unreached(e) || isGone(e)) return;
    // Too large, sending it again as it is changes nothing: no «Reintentar» (task 223).
    if (e instanceof ApiError && e.status === 413) toast(whyNot(e, "page"));
    else saidNotSaved(whyNot(e, "page"), w);
    // Refused as it is (a page the server does not take): what was written stays on the screen and kept, said not
    // saved (core/pageSend.ts), and goes with the next change (task 209: the server's copy replaced it, and the text
    // was lost).
    if (!(e instanceof ApiError) || refusedPage(e.status) === "held") return;
    // Gone on the server (removed elsewhere): what it has is the truth again.
    if (get().page?.id === p.id) void openPage(p.id);
    void loadPages();
  }
}

export function setPageTitle(title: string) {
  const page = get().page;
  if (!page) return;
  // Never cut: past `PAGE_LIMITS.title` it stays as written and the page says it is not saved (problem 335).
  const clean = titleLine(title);
  set({
    page: { ...page, title: clean },
    pages: get().pages?.map((p) => (p.id === page.id ? { ...p, title: clean } : p)) ?? null,
  });
  savePage(page.id, { title: clean.trim() });
}

/** A page's new name from the sidebar's menu (task 42); the open page's is its title, as when it is typed. */
export function renamePage(id: string, title: string) {
  if (get().page?.id === id) return setPageTitle(title);
  const clean = title.replace(/\s+/g, " ").trim();
  // Kept whole and not sent, as in the page itself; no page is open here to say it.
  if (clean.length > PAGE_LIMITS.title)
    toast(get().t("page.over.title", { max: PAGE_LIMITS.title }));
  set({ pages: get().pages?.map((p) => (p.id === id ? { ...p, title: clean } : p)) ?? null });
  savePage(id, { title: clean });
}

/** The page's icon (an emoji; "" removes it). */
export function setPageIcon(icon: string) {
  const page = get().page;
  if (!page) return;
  set({
    page: { ...page, icon },
    pages: get().pages?.map((p) => (p.id === page.id ? { ...p, icon } : p)) ?? null,
  });
  savePage(page.id, { icon });
}
const HISTORY_LIMIT = 200;

function remember(page: Page, typingIn = "", kind: EditKind = "other") {
  let history = histories.get(page.id);
  if (!history) {
    history = NO_STEPS();
    // A change in a document lets go of the steps of those no longer on the screen.
    for (const id of histories.keys()) if (docSlot(id) === null) histories.delete(id);
    histories.set(page.id, history);
  }
  const now = Date.now();
  const same = sameStep(history, typingIn, kind, now);
  history.typing = typingIn;
  history.kind = goesOnAs(kind);
  history.at = now;
  history.future = [];
  if (same) return;
  history.past.push({ spec: page.spec, caret: textCaret?.() ?? null, at: now });
  if (history.past.length > HISTORY_LIMIT) history.past.shift();
}

/** The page's blocks, changed at once here and kept on the server shortly after. `typingIn` names the
 * block being typed in (letters typed, or deleted, one after another make one undo step: core/undoStep.ts). */
export function setPageBlocks(blocks: Block[], typingIn?: string) {
  const page = editing();
  if (!page) return;
  remember(page, typingIn, typingIn ? editKind(page.spec.blocks, blocks, typingIn) : undefined);
  putSpec(page, { ...page.spec, version: 1, blocks });
}

/** The view of a table of the page changed; a filter, or a rule of it, taken off has its Undo as a collection's. */
export function setBlockView(id: string, view: DatabaseView) {
  const page = editing();
  const block = page?.spec.blocks.find((b) => b.id === id);
  if (!page || block?.type !== "database") return;
  const blocks = page.spec.blocks.map((b) => (b === block ? { ...block, view } : b));
  setPageBlocks(blocks);
  const { filter } = block.view;
  if (!ruleGone(filter, view.filter)) return;
  toastUndo(get().t("db.filterGone"), () =>
    inDoc(page.id, (now) => {
      // Nothing else changed on the page: the removal is what its undo takes back.
      const untouched = now.spec.blocks === blocks;
      if (untouched && historyNow().past.at(-1)?.spec === page.spec && undoPage()) return;
      setPageBlocks(
        now.spec.blocks.map((b) =>
          b.id === id && b.type === "database"
            ? { ...b, view: { ...b.view, filter: filterBack(filter, view.filter, b.view.filter) } }
            : b,
        ),
      );
    }),
  );
}

/** A document's blocks kept: a page on the server; a row's text as Markdown, its row's body. */
function putSpec(page: Page, spec: PageSpec) {
  // Shown empty because it is not read here, not because it is (D-80).
  if (page.unreadable) return;
  if (isNote(page.id)) {
    const doc = { ...page, spec };
    set((s) => (s.side && docSlot(page.id) ? { side: { ...s.side, doc } } : { rowDoc: doc }));
    setRowBlocks(page.id.slice(4), spec.blocks);
    return;
  }
  set({ page: { ...page, spec } });
  savePage(page.id, { spec });
}

/** Where the caret is in the page's text, or was before the change being written; set by the text's editor. */
let textCaret: (() => Caret | null) | null = null;
export const onTextCaret = (f: (() => Caret | null) | null) => {
  textCaret = f;
};

/** The keys go on where the change was (problem 153); from a panel or a bar outside the page they stay there. */
function goToChange(blocks: readonly Block[], { focus, ids }: Changed) {
  const on = document.activeElement;
  if (on && on !== document.body && !on.closest(".doc")) return;
  const sel = selectedBlocks(get().inSide);
  if (sel) {
    const chosen = rangeIds(blocks, sel.anchor, sel.focus);
    if (chosen.some((id) => ids.includes(id))) return;
    set({ blockSel: null });
  }
  const block = focus && blocks.find((b) => b.id === focus.block);
  if (!block) return setPageFocus({ blocks: true });
  if (inRun(block)) return setPageFocus(focus);
  // Outside the text (a chart, a control): a caret in the text stays in it (task 211), and so does the control being used.
  if (on?.closest(".doc-run")) return;
  if (on?.closest<HTMLElement>("[data-block]")?.dataset.block !== block.id)
    selectBlocks(block.id, block.id);
}

export function undoPage(redo = false): boolean {
  const page = editing();
  const history = historyNow();
  if (!page) return false;
  const from = redo ? history.future : history.past;
  const step = from.pop();
  if (!step) return false;
  (redo ? history.past : history.future).push({ spec: page.spec, caret: step.caret, at: step.at });
  history.typing = "";
  const { blocks } = step.spec;
  const at = caretAfter(page.spec.blocks, blocks, step.caret, redo, textCaret?.() ?? null);
  putSpec(page, step.spec);
  goToChange(blocks, at);
  return true;
}

/** Whether the page being edited has a step to undo, or to do again. */
export const canUndoPage = (redo = false): boolean =>
  (redo ? historyNow().future : historyNow().past).length > 0;

/**
 * The page as it was before «+» put its «/», the steps since then gone from Undo too and those of Redo back. False
 * when no step of Undo has those very blocks.
 */
export function pageBackTo({ blocks, redo }: PutSlash): boolean {
  const page = editing();
  const history = historyNow();
  const i = history.past.findLastIndex((s) => s.spec.blocks === blocks);
  const step = history.past[i];
  if (!page || !step) return false;
  history.past.length = i;
  history.future = [...redo];
  history.typing = "";
  putSpec(page, step.spec);
  return true;
}

/** The reading column or the window's whole width. */
export function setPageFull(full: boolean) {
  const page = get().page;
  if (!page || page.unreadable) return;
  // Only the width changes: what else the page keeps (what it starts on opening, the template it came from) stays.
  const { full: _was, ...rest } = page.spec;
  const spec: PageSpec = {
    ...rest,
    ...(full ? { full: true } : {}),
  };
  set({ page: { ...page, spec } });
  savePage(page.id, { spec });
}

/** What the open page starts as it opens (AU-116); null, nothing. Undoable, as any change of the page. */
export function setPageOpening(start: PageEvent | null) {
  const page = get().page;
  if (!page || page.unreadable) return;
  remember(page);
  const { onOpen: _was, ...rest } = page.spec;
  putSpec(page, { ...rest, ...(start ? { onOpen: start } : {}) });
}

/** A collection just made in a page, its name to be written in its block (`null`: it is written). */
export const nameCollection = (naming: string | null) => set({ naming });
export const setPageFocus = (f: State["pageFocus"]) =>
  set({ pageFocus: f && get().inSide ? { ...f, beside: true } : f });
/** Where the caret goes next in one of the documents on the screen: the open page's, or the side panel's row's. */
export const usePageFocus = (beside: boolean) =>
  useStore((s) => (s.pageFocus && !!s.pageFocus.beside === beside ? s.pageFocus : null));

/** Whole blocks selected, from one to another (both in the page being edited). */
export const selectBlocks = (anchor: string, focus: string) =>
  set({
    blockSel: { anchor, focus, ...(get().inSide ? { beside: true as const } : {}) },
    pageFocus: null,
  });
/** The whole blocks selected in one of the documents on the screen (as `usePageFocus`). */
export const selectedBlocks = (beside: boolean, s: Pick<State, "blockSel"> = get()) =>
  s.blockSel && !!s.blockSel.beside === beside ? s.blockSel : null;
export const clearBlockSel = () => {
  if (get().blockSel) set({ blockSel: null });
};

/** A file's bytes as base64: every host's channel to the server carries text. */
const base64Of = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).replace(/^data:[^,]*,/, ""));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
/** The biggest file a page takes pasted or dropped (the server's `MAX_PASTED_BYTES`). */
const MAX_PASTED = 5 * 1024 * 1024;
/**
 * The word for a file over that: the collection that does take it (up to `MAX_DROP_BYTES`), with a way
 * there; over that too, or with no collection of files, only its limit.
 */
async function tooBigToPaste(name: string, size: number) {
  const t = get().t;
  if (size > MAX_DROP_BYTES) return toast(t("file.overMax", { name }));
  if (!get().dataTypes) await loadDataTypes();
  const holders = (get().dataTypes ?? []).filter((d) => takesFiles(d.id));
  holders.sort((a, b) => Number(b.level === "visible") - Number(a.level === "visible"));
  let into = holders[0];
  // Nothing is dragged on a phone: there, only one whose «Nuevo» is a file takes it.
  if (phoneLayout() || !canDrop()) {
    into = undefined;
    for (const d of holders)
      if (await newIsFile(d.id)) {
        into = d;
        break;
      }
  }
  if (!into) return toast(t("file.overPage", { name }));
  toast(t("file.tooBig", { name, where: into.name }), {
    label: t("file.open"),
    run: () => {
      set({ tab: "pages" });
      openCollection(into.id);
    },
  });
}

/**
 * Files kept in Boni one after another, where the account keeps them (asked once when there is more than one
 * collection of files). The ones that could not be are named in one notice, each with its reason (problem 72), and what
 * only the connection stopped, or that question let go (problem 163), can be tried again from it (problem 73): `again`
 * takes those files.
 */
export async function keepFiles(files: readonly File[], again: (files: File[]) => void) {
  set((s) => ({ keeping: s.keeping + 1 }));
  try {
    return await keepEach(files, again);
  } finally {
    set((s) => ({ keeping: s.keeping - 1 }));
  }
}
/** Whether a file is on its way to Boni: closed or loaded again now, the app would lose it. */
export const filesGoing = (s: Pick<State, "chatUploads" | "tableUploads" | "keeping">): boolean =>
  s.keeping > 0 ||
  [s.chatUploads, s.tableUploads].some((all) =>
    Object.values(all).some((l) => l.some((u) => u.state === "uploading")),
  );
async function keepEach(files: readonly File[], again: (files: File[]) => void) {
  const t = get().t;
  const kept: { id: string; name: string }[] = [];
  const lost: NotKept[] = [];
  const later: File[] = [];
  let into: string | undefined;
  let unplaced = false;
  const say = () => {
    if (!lost.length) return;
    // One alone over the limit: the notice names the collection that does take it (task 213).
    const big = files.length === 1 && lost[0]?.why === "big" ? files[0] : undefined;
    if (big) return void tooBigToPaste(big.name || t("db.file"), big.size);
    const retry = { label: t("file.again"), run: () => again(later) };
    toast(notKeptText(t, lost), later.length ? retry : undefined);
  };
  for (const file of files) {
    const name = file.name || t("db.file");
    // What the server takes as its name (task 223): the notice says its own.
    const as = acceptedName(name, t("db.file"));
    let why = unsendable(file.size, MAX_PASTED);
    // Asked where they go and not told: the rest are not kept either.
    if (!why && unplaced) why = "unplaced";
    // Without a connection the rest would only wait for the same answer.
    if (!why && !unplaced && later.length) why = "offline";
    if (!why)
      try {
        const data = await base64Of(file);
        const send = (into?: string) =>
          sendFile(
            "kept",
            file,
            (id) => agent.addFile(as, data, id, into),
            (a) => ("taken" in a ? "taken" : "id" in a ? "kept" : "unsure"),
          );
        let r = await send(into);
        if ("choose" in r) {
          const options = r.choose;
          const picked = await new Promise<string | null>((answer) =>
            set({ fileChoice: { options, answer } }),
          );
          set({ fileChoice: null });
          if (picked) {
            into = picked;
            r = await send(into);
          } else unplaced = true;
        }
        if ("choose" in r) why = "unplaced";
        else if ("taken" in r) why = "refused";
        else kept.push({ id: r.id, name: r.name });
      } catch (e) {
        why = whyNotKept(e);
      }
    if (!why) continue;
    lost.push({ name, why });
    if (why === "offline" || why === "slow" || why === "unplaced") later.push(file);
  }
  if (kept.length) rowsChanged(into);
  say();
  return { kept, into, lost: lost.length };
}

/**
 * Files pasted or dropped into the page being edited (decided 2026-10-30): each kept in Boni and put as file blocks
 * after `after`, or in place of the empty text block the caret was in.
 */
export async function addFilesToPage(
  files: File[],
  after: string | null,
  home = editing()?.id,
): Promise<void> {
  const r = await keepFiles(files, (again) => void addFilesToPage(again, after, home));
  if (!r.kept.length) return;
  const made: Block[] = r.kept.map((f) => ({
    id: blockId(),
    type: "file",
    file: f.id,
    name: f.name,
  }));
  // Another page is open by now: what was kept is in its collection, never in a page nobody dropped it on.
  if (!home || docSlot(home) === null) {
    if (!r.lost) toast(get().t("file.kept", { n: r.kept.length }));
    return;
  }
  inDoc(home, (page) => putAfter(page, made, after));
}
/** Blocks put after block `after` of the document being edited (its end without one), in its place when it is empty. */
function putAfter(page: Page, made: Block[], after: string | null) {
  const blocks = page.spec.blocks;
  const i = after ? blocks.findIndex((b) => b.id === after) : blocks.length - 1;
  const here = blocks[i];
  const at = here?.at;
  const out = [...blocks];
  const empty = here?.type === "text" && !here.text;
  // Beside another column they stay in this one.
  const beside = at && blocks.some((b) => b.at?.row === at.row && b.at.col !== at.col);
  const put = at && (empty || beside) ? made.map((b) => ({ ...b, at })) : made;
  if (empty) out.splice(i, 1, ...put);
  else out.splice(i + 1, 0, ...put);
  setPageBlocks(out);
}

export const openFind = (open = true) => {
  set({ findOpen: open });
  if (!open) offlineCopy.finder.closed();
};

/**
 * A copy of a page right below it, with its subpages (task 221), open at once: the server makes it whole or not at all,
 * and names it («X (1)», «X (2)»). Undone, the pages it made go to the trash, those under the others first.
 */
export async function duplicatePage(id: string) {
  await pageSaved(id);
  const t = get().t;
  // Not saved (past a limit, refused): the copy is made from the server's, which has not what was typed.
  if (get().pageHeld[id]) return toast(t("page.notSaved"));
  try {
    const { page, ids } = await agent.copyPage(id);
    await loadPages();
    await openPage(page);
    toastUndo(t("page.duplicated"), () => uncopyPage(id, page, ids));
  } catch (e) {
    toast(whyNot(e, "page"));
  }
}
async function uncopyPage(source: string, copy: string, ids: readonly string[]) {
  await pageSaved(copy);
  try {
    for (const id of [...ids].reverse()) await agent.deletePage(id);
  } catch (e) {
    toast(whyNot(e, "page"));
  }
  const v = get().view;
  await loadPages();
  if (v.kind === "page" && ids.includes(v.id) && get().view === v) await openPage(source);
}

/** A page moved in the sidebar: under another one (null: to the top), or before / after a sibling. */
export async function movePage(
  id: string,
  target: string | null,
  where: "before" | "after" | "inside",
) {
  const pages = get().pages ?? [];
  const from = pages.find((p) => p.id === id);
  const to = placeAt(pages, id, target, where);
  if (!from || !to || !(await standPage(id, to))) return;
  const t = get().t;
  toastUndo(t("page.moved"), () => standPage(id, { parent: from.parent, position: from.position }));
}
/** Page `id` put there: at once in the tree, then on the server. False when it could not be. */
async function standPage(id: string, to: { parent: string | null; position: number }) {
  const previous = get().pages;
  set({ pages: previous?.map((p) => (p.id === id ? { ...p, ...to } : p)) ?? null });
  try {
    await agent.updatePage(id, to);
    await loadPages();
    // The open one says where it is.
    const page = get().page;
    if (page?.id === id) set({ page: { ...page, ...to } });
    return true;
  } catch (e) {
    set({ pages: previous });
    toast(whyNot(e, "page"));
    return false;
  }
}
/** «Mover a…» of a page's menu: the list of where it may go (null closes it). */
export const askMovePage = (movingPage: string | null) => set({ movingPage });
export const askYourViews = (yourViews: string | null) => set({ yourViews });

/** A collection's rows read again wherever they are shown now: in its own table and in its mothers'. */
export async function reloadShown(type: string) {
  const { dataTypes, rows, tables } = get();
  const seen = new Set<string>();
  for (let at: string | undefined = type; at && !seen.has(at); ) {
    seen.add(at);
    const id: string = at;
    at = dataTypes?.find((x) => x.id === id)?.parent;
  }
  await Promise.all(
    [...seen]
      .filter((x) => rows[x] || Object.values(tables).some((y) => y.type === x))
      .map((x) => loadRows(x)),
  );
}

/** Whether document `id` is a row's note, which is no page: none goes under it and it has no chat (task 234). */
export const isNote = (id: string) => id.startsWith("row:");

/**
 * "/Página": a subpage made at once, linked from this block, and opened with the caret in its name. Written in a row's
 * note, the page goes at the top of the list, and its link in that note (task 234).
 */
export async function newSubpageBlock(block: string) {
  const doc = editing();
  if (!doc) return;
  try {
    const sub = await agent.createPage({ title: "", parent: isNote(doc.id) ? null : doc.id });
    if (!sub) return;
    // The text as it is by now. In its line while that is empty; written in meanwhile, after it, and at the end when it is
    // no longer there (a note read again numbers its lines anew): the link never takes the place of a text.
    const link: Block = { id: blockId(), type: "page", page: sub.id };
    const put = inDoc(doc.id, (now) => {
      putAfter(now, [link], now.spec.blocks.some((b) => b.id === block) ? block : null);
      return true;
    });
    if (!put) {
      // Left for another one: at the top of the list, where nothing says what it was for, an empty page is not kept.
      if (isNote(doc.id)) await agent.deletePage(sub.id);
      return;
    }
    flushPage();
    void flushRowBody();
    set({ pages: [...(get().pages ?? []), sub] });
    set({ page: sub, view: { kind: "page", id: sub.id }, pageFocus: { title: true } });
    pageSends.arrived(sub);
    await keepLastPage(sub.id);
    void loadPages();
  } catch (e) {
    toast(whyNot(e, "page"));
  }
}

/**
 * «/Chat» (D-61): the page's chat, an automation made for this page, put where «/» was typed; the first thing it asks, in
 * its block, is what it is for (task 361). A row's note has none (its menu does not offer it, PageView.tsx).
 */
export async function newChatBlock(block: string) {
  const page = editing();
  if (!page || isNote(page.id)) return;
  try {
    await pageSaved(page.id);
    const c = await agent.newPageChat(page.id);
    set((s) => ({ pageChats: { ...s.pageChats, [c.flow]: c } }));
    const put = inDoc(page.id, (now) => {
      setPageBlocks(
        now.spec.blocks.map((b) =>
          b.id === block
            ? { id: block, type: "chat", flow: c.flow, ...(b.at ? { at: b.at } : {}) }
            : b,
        ),
      );
      return true;
    });
    if (!put) return;
    set({ pageChatAsked: c.flow });
    await pageSaved(page.id);
  } catch (e) {
    toast(errorText(get().t, e));
  }
}
/**
 * Whether something typed for a page's chat is still to save: a reload would lose it. Not of one whose block is no longer
 * on the page that is open: there is nowhere to save it.
 */
export const unsavedPageChat = (s: Pick<State, "pageChats" | "pageChatEdits" | "page">): boolean =>
  Object.entries(s.pageChatEdits).some(([flow, edit]) => {
    const chat = s.pageChats[flow];
    if (!chat || changesOf(chat, edit) === null) return false;
    return (
      s.page?.id !== chat.page ||
      s.page.spec.blocks.some((b) => b.type === "chat" && b.flow === flow)
    );
  });
/** A page's chat's block asks what it is for, or no longer does. */
export const askPageChat = (flow: string | null) => set({ pageChatAsked: flow });
/**
 * Something of a page's chat as it is typed in its block or its panel, over the version it says then; null: what was not
 * saved is let go.
 */
export const editPageChat = (flow: string, edit: PageChatEdit | null) =>
  set((s) => {
    const { [flow]: now, ...rest } = s.pageChatEdits;
    const base = now?.base ?? s.pageChats[flow]?.version;
    return { pageChatEdits: edit ? { ...rest, [flow]: { base, ...now, ...edit } } : rest };
  });
/**
 * «Guardar» of a page's chat (task 361): a new version of its automation with what changed, or with only `keys` of it (its
 * block's question). Null once saved; else why not, and what was typed stays. Changed elsewhere since it was started, that
 * is said with what it says now, and the next «Guardar» goes over it.
 */
export async function savePageChat(
  flow: string,
  keys?: readonly ("name" | "instructions")[],
): Promise<string | null> {
  const chat = get().pageChats[flow];
  const edit = get().pageChatEdits[flow];
  const asked =
    edit && keys
      ? Object.fromEntries(keys.flatMap((k) => (k in edit ? [[k, edit[k]]] : [])))
      : edit;
  const change = chat && changesOf(chat, asked);
  if (!chat || !change) return null;
  // What is typed from now on, or was left out, goes on over `version`.
  const rebase = (version: number, without: readonly string[] = []) =>
    set((s) => {
      const { [flow]: now, ...rest } = s.pageChatEdits;
      if (!now) return s;
      const left = Object.fromEntries(
        Object.entries(now).filter(
          ([k, v]) =>
            k !== "base" && !(without.includes(k) && v === edit?.[k as keyof PageChatEdit]),
        ),
      );
      return {
        pageChatEdits: Object.keys(left).length
          ? { ...rest, [flow]: { ...left, base: version } }
          : rest,
      };
    });
  try {
    const c = await agent.savePageChat(flow, edit?.base ?? chat.version, change);
    set((s) => ({
      pageChats: { ...s.pageChats, [flow]: c },
      // Said, in the block or in the panel, the block no longer asks.
      pageChatAsked: s.pageChatAsked === flow && c.instructions ? null : s.pageChatAsked,
    }));
    rebase(c.version, Object.keys(asked ?? {}));
    return null;
  } catch (e) {
    const code = e instanceof ApiError ? e.code : "";
    if (code === "chat-stale" || code === "chat-in-the-editor" || code === "not-found") {
      const now = await loadPageChat(flow);
      if (now && code === "chat-stale") rebase(now.version);
    }
    const said = ["stale", "in-the-editor", "in-draft", "blocked"] as const;
    const no = said.find((x) => code === `chat-${x}`);
    return no ? get().t(`pagechat.no.${no}`) : whyNot(e, "own");
  }
}
/** A page's chat as the server has it now, kept by its automation (null: it is no chat any more). */
export async function loadPageChat(flow: string): Promise<PageChat | null> {
  try {
    const c = await agent.pageChat(flow);
    set((s) => ({ pageChats: { ...s.pageChats, [flow]: c } }));
    return c;
  } catch (e) {
    if (e instanceof ApiError && e.status === 404)
      set((s) => ({ pageChats: { ...s.pageChats, [flow]: null } }));
    return null;
  }
}
/** Out of a page's chat's mode («×» on its label): the conversation goes on as an ordinary one. */
export async function leavePageChat(id: string) {
  try {
    const c = await agent.updateConversation(id, { flow: "" });
    if (c)
      set((s) => ({ conversations: (s.conversations ?? []).map((x) => (x.id === id ? c : x)) }));
  } catch (e) {
    toast(errorText(get().t, e));
  }
}

/** To the trash, with Undo in the toast (no confirmation: section 1 of the design guide). */
export async function deletePage(id: string, quiet = false) {
  const t = get().t;
  await pageSaved(id);
  const title = get().pages?.find((p) => p.id === id)?.title ?? "";
  const near = neighbourOf(get().pages ?? [], id);
  try {
    // In the trash already, sent there from another tab: here it goes too.
    await broughtBack(agent.deletePage(id));
  } catch (e) {
    toast(whyNot(e, "page"));
    return;
  }
  if (get().page?.id === id) set({ page: null });
  await loadPages();
  const v = get().view;
  if (v.kind === "page" && v.id === id) {
    // Near where the person was (problem 146); with no page of theirs left, never one of Boni's.
    if (near) await openPage(near);
    else if (get().pages?.length) showAllPages();
    else await openStart();
  }
  if (quiet) return;
  // Its place is the one shown now: a page deleted from itself is left for the one beside it.
  toastUndo(t("db.deleted", { title: title.trim() || t("page.untitled") }), () =>
    broughtBack(agent.restorePage(id))
      .then(() => loadPages())
      .then(() => openPage(id))
      .catch((e) => toast(whyNot(e, "page"))),
  );
}

/**
 * «Restaurar la de Boni» on a page made from one of Boni's templates: its blocks as the template has them again,
 * with Undo (in the toast and Ctrl+Z) bringing the user's back.
 */
export function restoreTemplate() {
  const page = get().page;
  const name = page?.spec.template;
  if (!page || !name) return;
  const before = page.spec;
  remember(page);
  putSpec(page, resolveTemplateLinks(templatePage(name).spec, get().pages ?? []));
  toast(get().t("system.restored", { name: page.title || get().t("page.untitled") }), {
    label: get().t("toast.undo"),
    run: () => {
      const now = get().page;
      if (now?.id === page.id) putSpec(now, before);
    },
  });
}

/** A row's page left because the row is in the trash: where it was opened from, else its collection. */
export function leaveRow(v: Extract<View, { kind: "row" }>) {
  const page = get().page;
  if (v.from === "page" && page) void openPage(page.id);
  else if (v.from === "allPages") showAllPages();
  else if (v.from === "today") showToday();
  else if (v.type) openCollection(v.type);
  else showStart();
}
/** «Reintentar» from the line under the name of a page that is not saved (`saveAgain`). */
export async function savePageAgain(id: string) {
  flushPage();
  const w = unsent.find((x) => x.kind === "page" && x.id === id);
  if (w) await saveAgain(get().t("page.error"), w);
}

/** What was typed in a page deleted for good, or the page as this window has it: a page of its own from now on. */
export async function keepAsNewPage(h: Held) {
  if (h.kind !== "page") return;
  if (pending?.id === h.id) flushPage();
  const old = unsent.filter((w) => w.path === h.path);
  const w = old.find((x): x is PageWrite => x.kind === "page");
  const known = w?.base ?? pageBases.get(h.id);
  const { page } = get();
  const was = page?.id === h.id ? sideOf(page) : { ...(known ? sideOf(known) : {}), ...w?.patch };
  const { title = "", icon = "", spec } = was;
  const made = newPageWrite(entityId("e"), null, Date.now());
  // Both in one step, on the device before the old one leaves it: the text is never in neither.
  setUnsent([...unsent.filter((x) => x.path !== h.path), made]);
  pageSends.add(
    pageWrite(
      made.id,
      { ...(title ? { title } : {}), ...(icon ? { icon } : {}), ...(spec ? { spec } : {}) },
      Date.now(),
    ),
  );
  keepUnsent();
  letGo(old);
  const shown = madePage(made.id);
  forgetRecent(h.id);
  set((s) => ({
    held: s.held.filter((x) => x.path !== h.path),
    pages: [...(s.pages ?? []).filter((p) => p.id !== h.id), shown],
    ...(mainWindow ? { page: shown, view: { kind: "page" as const, id: made.id } } : {}),
  }));
  noteRecent({ kind: "page", id: made.id, title });
  toast(get().t("stale.savedPage"));
  await sendNewPage(made).catch(() => undefined);
}

/** The notice's «×»: what was typed is let go; a page or a row in the trash leaves the screen. */
export function dropHeld(h: Held) {
  set({ held: get().held.filter((x) => x !== h) });
  if (h.kind === "cell") return;
  letGo(unsent.filter((w) => w.path === h.path));
  setUnsent(unsent.filter((w) => w.path !== h.path));
  keepUnsent();
  const v = get().view;
  if (h.kind === "page") {
    if (get().page?.id === h.id) set({ page: null });
    void loadPages().then(() => (v.kind === "page" && v.id === h.id ? openStart(v) : undefined));
  } else {
    for (const type of Object.keys(get().rows)) dropRows(type, [h.id]);
    if (v.kind === "row" && v.id === h.id) showStart();
    if (get().side?.id === h.id) closePanel();
  }
}
