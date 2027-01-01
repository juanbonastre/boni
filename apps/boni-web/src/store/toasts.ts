/**
 * The notices at the bottom of the screen, with their «Deshacer», and what the Bandeja and the runs say.
 */

import { parseDecisions } from "../core/agent.ts";
import { ApiError, OfflineError } from "../core/api.ts";
import { keepCorrections } from "../core/corrections.ts";
import { failedOf } from "../core/notLoaded.ts";
import { addStep, lastStepAt, lastStepIsValue, runStep } from "../core/steps.ts";
import { rowsAreFiles } from "../core/uploads.ts";
import { agent, onPhone, orOffline, ownWindow } from "./connection.ts";
import { historyNow } from "./editing.ts";
import {
  DELETE_AFTER_MS,
  decisionsRead,
  get,
  inboxRead,
  inboxSeen,
  set,
  setInboxSeen,
  type Toast,
  takesFiles,
} from "./state.ts";

// ---------- toasts (bottom centre, with Undo, as Boni Calendar) ----------
export let toastSeq = 0;
export function toast(text: string, action?: Toast["action"], also?: Toast["also"]) {
  const id = ++toastSeq;
  const next: Toast = { id, text, action, ...(also ? { also } : {}) };
  if (action?.label === get().t("toast.undo"))
    next.action = { ...action, run: canUndo(next, action.run) };
  const over = undos.find((u) => u.toast.id === get().toast?.id);
  if (over) over.under = true;
  set({ toast: next });
  fadeIn(id, DELETE_AFTER_MS);
}
/** The one count of the notice on the screen: one that comes back starts its own, whatever was left of its first. */
let fading: ReturnType<typeof setTimeout>;
function fadeIn(id: number, ms: number) {
  clearTimeout(fading);
  fading = setTimeout(() => fadeToast(id), ms);
}
/** How long a notice stays once the pointer and the focus have left it. */
const TOAST_REST_MS = 1500;
/** Its time is up: it goes, unless the pointer or the focus is on it (problem 234). */
function fadeToast(id: number) {
  if (get().toast?.id !== id) return;
  const on = typeof document !== "undefined" && document.querySelector(HELD_TOAST);
  if (on) return fadeIn(id, TOAST_REST_MS);
  for (const u of undos) u.under = false;
  set({ toast: null });
}
const HELD_TOAST = ".toast:hover, .toast:focus-within";
export const dismissToast = () => set({ toast: null });
/** The notice's button: it goes, and the one it had covered, if it could be undone too, is back. */
export function pressToast(which: "action" | "also" = "action") {
  const action = get().toast?.[which];
  dismissToast();
  action?.run();
}

/** What a notice offered to undo: covered by another one, it comes back when that one is undone (problem 234). */
interface Undoable {
  toast: Toast;
  run: () => void;
  /** Another notice took its place before its time was up. */
  under: boolean;
}
const MAX_UNDOS = 20;
export let undos: Undoable[] = [];
export const setUndos = (to: Undoable[]) => {
  undos = to;
};
function canUndo(it: Toast, undo: () => void): () => void {
  const u: Undoable = {
    toast: it,
    under: false,
    run: () => {
      if (!undos.includes(u)) return;
      undos = undos.filter((x) => x !== u);
      if (get().toast?.id === it.id) dismissToast();
      undo();
      const before = undos.findLast((x) => x.under);
      if (!before || get().toast) return;
      before.under = false;
      set({ toast: before.toast });
      fadeIn(before.toast.id, DELETE_AFTER_MS);
    },
  };
  undos = [...undos, u].slice(-MAX_UNDOS);
  return u.run;
}
/** `commit` once the notice just shown is gone, however long it is held: until then its Undo costs nothing. */
export function afterToast(forget: () => void, commit: () => void): () => void {
  const id = toastSeq;
  let timer: ReturnType<typeof setTimeout>;
  const look = () => {
    if (get().toast?.id === id) timer = setTimeout(look, 250);
    else {
      forget();
      commit();
    }
  };
  timer = setTimeout(look, DELETE_AFTER_MS);
  return () => clearTimeout(timer);
}

/** Where the user is, as Ctrl+Z tells one place from another (`core/steps.ts`). */
export const placeNow = (): string => {
  const v = get().view as { kind: string; type?: string; id?: string };
  return [v.kind, v.type ?? "", v.id ?? ""].join("/");
};
/**
 * A toast that says a change made and offers to take it back: with its «Deshacer», or with Ctrl+Z in the same place
 * once the toast is gone (task 219). `place`, where it was asked for: the server may answer once the user is elsewhere.
 */
export function toastUndo(
  text: string,
  undo: () => unknown,
  place = placeNow(),
  also?: Toast["also"],
): () => void {
  const forget = () => {
    undos = undos.filter((u) => u.toast.id !== id);
    drop();
  };
  const action = {
    label: get().t("toast.undo"),
    run: () => {
      forget();
      undo();
    },
  };
  toast(text, action, also);
  const id = toastSeq;
  // By the keys as by its notice, which goes with it.
  const notice = undos.at(-1);
  const drop = addStep(place, {
    undo: () => (notice && undos.includes(notice) ? notice.run() : undo()),
  });
  return forget;
}
/** Ctrl+Z (or, with `redo`, Ctrl+Shift+Z) on what is not a page's text; false when nothing was changed here. */
export function undoStep(redo = false): boolean {
  return runStep(stepPlaces(), redo);
}
/** Where a decision of the Bandeja is kept for Ctrl+Z: it lies over any screen (task 225, problem 355). */
export const INBOX = "inbox";
/** The last notice of one: while it is on the screen Ctrl+Z is its «Deshacer», wherever the inbox was closed to. */
let inboxNotice = 0;
export const setInboxNotice = (to: typeof inboxNotice) => {
  inboxNotice = to;
};
/** The places whose last change Ctrl+Z takes back now: the screen, and the inbox while it is in sight. */
export function stepPlaces(): string[] {
  const { view, tab, inboxOpen, toast } = get();
  const inbox =
    inboxOpen ||
    view.kind === "inbox" ||
    view.kind === "proposal" ||
    (onPhone() && tab === "inbox") ||
    toast?.id === inboxNotice;
  // Writing a page's text, the keys are the text's.
  const at = typeof document === "undefined" ? null : document.activeElement;
  const typing = at instanceof HTMLElement && at.isContentEditable;
  return inbox && !typing ? [placeNow(), INBOX] : [placeNow()];
}
/**
 * Whether the last change made here was outside the page's text: Ctrl+Z is then that one's. With `redo`, whether the
 * first one to do again was. A step that also changed the page (a chart deleted) is the step's. With the text's all
 * undone, what was changed before it follows (a page deleted), but not the row's own title and values (problem 13).
 */
export const stepIsLast = (redo = false) => {
  const step = lastStepAt(stepPlaces(), redo);
  if (!step) return false;
  const { past, future } = historyNow();
  const value = !redo && lastStepIsValue(stepPlaces());
  const next = redo ? future.at(-1) : (past.at(-1) ?? (value ? future.at(-1) : undefined));
  const text = next?.at;
  return !text || (redo ? step <= text : step >= text);
};

/** Why something is not here (`notLoaded`); null once it is. */
export function sayLoaded(what: string, e: unknown) {
  const { [what]: was, ...rest } = get().notLoaded;
  if (e !== null) set({ notLoaded: { ...rest, [what]: failedOf(e) } });
  else if (was) set({ notLoaded: rest });
}

/** The same of what the agent keeps: with it off there is nothing of it to read, and nothing to try again. */
export const sayAsked = (what: string, e: unknown) =>
  sayLoaded(what, e instanceof ApiError && e.code === "agent-off" ? null : e);
export async function loadInbox() {
  const worth = inboxRead();
  try {
    const [inbox, asked] = await Promise.all([
      agent.proposals(),
      // An older server has no questions: the inbox goes on with its proposals.
      agent.asks().catch((e) => {
        if (e instanceof OfflineError) throw e;
        return null;
      }),
    ]);
    if (!worth()) return;
    const requests = asked?.requests ?? get().requests;
    const cellNotices = asked?.learning ?? get().cellNotices;
    const habitNotices = asked?.habits ?? get().habitNotices;
    const instructionNotices = asked?.instructions ?? get().instructionNotices;
    // Something new since the last look (not the first one, when the window opens): the panel comes out.
    const ids = [
      ...inbox.map((p) => p.id),
      ...requests.map((r) => r.id),
      ...instructionNotices.map((n) => n.id),
    ];
    const fresh = inboxSeen !== null && ids.some((id) => !inboxSeen?.has(id));
    setInboxSeen(new Set([...(inboxSeen ?? []), ...ids]));
    // A card whose decision failed stays, saying why, until the owner takes it out (the server no longer lists it).
    // One taken for decided that the server has waiting again (it could not be left from another device) is not.
    const errors = Object.fromEntries(
      Object.entries(get().decideErrors).filter(
        ([id, e]) => e.code !== "no-such-proposal" || !inbox.some((p) => p.id === id),
      ),
    );
    // One being decided right now stays too, where it was and with what he corrected: it may come back to wait.
    const under = get().deciding;
    const stay = <T extends { id: string }>(had: T[], now: T[]): T[] => {
      const gone = had.filter((p) => !now.some((x) => x.id === p.id));
      const out = [...gone.filter((p) => errors[p.id]), ...now];
      for (const p of gone)
        if (under[p.id] && !errors[p.id]) out.splice(Math.min(had.indexOf(p), out.length), 0, p);
      return out;
    };
    const cards = stay(get().inbox, inbox);
    keepCorrections(cards.map((p) => p.id));
    set({
      inbox: cards,
      decideErrors: errors,
      requests: stay(get().requests, requests),
      cellNotices,
      habitNotices,
      instructionNotices,
      ...(fresh && !ownWindow ? { inboxOpen: true } : {}),
    });
    sayLoaded("inbox", null);
  } catch (e) {
    // The inbox stays as it was (offline, agent off); one never read says why it shows nothing (problem 363).
    sayAsked("inbox", e);
  }
}

export async function loadRuns() {
  try {
    const [runs, d] = await Promise.all([
      agent.runs(),
      // A server without it: no «Acierto».
      agent.decisions().catch(() => parseDecisions(null)),
    ]);
    set({
      runs: runs.runs,
      refusals: runs.rejected,
      autoAccept: runs.autoAccept,
      ...decisionsRead(d),
    });
    sayLoaded("runs", null);
  } catch (e) {
    // The log stays as it was.
    sayAsked("runs", e);
  }
}

/** Whether a new row of this collection is a file chosen: it takes them, and all of its rows are files. */
export async function newIsFile(type: string): Promise<boolean> {
  if (!takesFiles(type)) return false;
  // Asked for here when no table has them: `loadRows` leaves nothing behind when another reading takes its place.
  const rows =
    get().rows[type]?.rows ??
    Object.values(get().tables).find((x) => x.type === type && x.got)?.rows ??
    (await agent.dataRows(type).catch(() => null))?.rows;
  if (!rows) {
    toast(orOffline("db.loadError"));
    return false;
  }
  return rowsAreFiles(get().dataTypes?.find((x) => x.id === type)?.titleField ?? "", rows);
}
