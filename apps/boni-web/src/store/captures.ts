/**
 * What is captured (an expense, a shortcut) and its queue while the server cannot be reached.
 */

import { notAside, putAside } from "../core/account.ts";
import { ApiError, mayHaveArrived, OfflineError } from "../core/api.ts";
import { newId, nowIso } from "../core/clock.ts";
import type { ActionRequest, ActionResult, FormComponent, Json, Screen } from "../core/contract.ts";
import type * as F from "../core/formLogic.ts";
import type { QueuedAction } from "../core/queue.ts";
import { captured, formOf } from "../core/shortcuts.ts";
import { Serial } from "../core/storage.ts";
import { above } from "./above.ts";
import { sendUnsent } from "./catchUp.ts";
import {
  api,
  asides,
  away,
  charts,
  configured,
  offlineCopy,
  ownWindow,
  pageRole,
  refresh,
} from "./connection.ts";
import { askOptions, loadScreen, noScreen } from "./lists.ts";
import { overPanel } from "./panels.ts";
import { copyReadAgain, sideGivesWay } from "./rows.ts";
import {
  countQueue,
  errorText,
  FRESH_PANEL,
  formIdOf,
  formOfCapture,
  get,
  hostRef,
  mainWindow,
  OPTION_LIST_LIMIT,
  queue,
  set,
  store,
  type Toast,
  useStore,
} from "./state.ts";
import { placeNow, toast, toastUndo } from "./toasts.ts";

export type SubmitOutcome =
  /** `undo` takes it back, wherever it is by then. */
  | { kind: "done" | "queued"; message: string; undo: () => void }
  | { kind: "invalid"; message: string; fieldErrors: Record<string, string> }
  | { kind: "failed"; message: string };

/** The server is there again: what could not load asks by itself, and what was kept on the device goes. */
export function cameBack() {
  useStore.setState((s) => ({ back: s.back + 1 }));
  if (hostRef.embed) void sendUnsent();
  if (pageRole !== "main") return;
  copyReadAgain();
  offlineCopy.wake(0);
  void sync().catch(() => 0);
  void sendUnsent();
}
above.cameBack = cameBack;

// ---------- captures and the offline queue ----------
/** How long what is being sent waits for its answer before the queue sends it again: a request's own limit. */
const SENDING_MS = 30_000;
/** The last one the server failed on: it may have it, so the same thing asked again is the same one (task 332). */
let unsure: { id: string; what: string } | null = null;
/** What names a capture's values, for `unsure`. */
const valuesKey = (action: string, values: F.Values) => JSON.stringify([action, values]);
/** Those sent from each form open that ended so, and what corrected them: the next one goes in their place (task 346). */
const failedFrom = new WeakMap<object, string[]>();

/** `instead`: those the server may have and he was told were not saved, which this one corrects. */
export function captureRequest(
  action: string,
  values: Record<string, Json>,
  { instead = [], at = nowIso() }: { instead?: string[]; at?: string | null } = {},
): ActionRequest {
  // Of a form that corrects some, only one of those: another's with the same values is another.
  const known = unsure?.what === valuesKey(action, values) ? unsure.id : null;
  const same = known && (!instead.length || instead.includes(known)) ? known : null;
  const client_id = same ?? newId();
  const replaces = instead.filter((id) => id !== client_id);
  return {
    action,
    client_id,
    values,
    created_at: at,
    ...(replaces.length ? { replaces } : {}),
  };
}
/** The refused capture `again` with what was corrected in it, or a new one, sent from the form of `from`. */
function requestFrom(
  from: object | null,
  action: string,
  values: Record<string, Json>,
  again?: QueuedAction,
): ActionRequest {
  const was = again?.request;
  const maybeThere = again?.tried && was ? [...(was.replaces ?? []), was.client_id] : [];
  const instead = [...new Set([...maybeThere, ...((from && failedFrom.get(from)) ?? [])])];
  // Never at the server, or as it is and nothing sent since: the same one, with its id and its day.
  const same = was && valuesKey(was.action, was.values) === valuesKey(action, values);
  const its = [was?.client_id, ...(was?.replaces ?? [])];
  if (was && (!instead.length || (same && instead.every((id) => its.includes(id)))))
    return { ...was, action, values };
  return captureRequest(action, values, { instead, at: was?.created_at });
}

/**
 * A capture sent to the server, kept on this device before it leaves: Boni closed before the answer, it goes later, and
 * once (task 332). Answered, it is out of the queue; what the answer leaves to do is the caller's, which puts it back
 * (`queue.put`) if nobody is left to correct it. Throws as `api.action`, with a request that was not heard still kept.
 */
export async function sendCapture(request: ActionRequest): Promise<ActionResult> {
  const id = request.client_id;
  const what = valuesKey(request.action, request.values);
  const { user } = get().settings;
  // A device that cannot keep it still sends it.
  await queue
    .put({ request, hold_until: Date.now() + SENDING_MS, tried: true })
    .then(() => inPlaceOf(request))
    .catch(() => undefined);
  if (unsure && [id, ...(request.replaces ?? [])].includes(unsure.id)) unsure = null;
  const done = async () => {
    await queue.dismiss(id);
    // Its account left meanwhile (a session over answers so), and what waited was put aside: neither is it there.
    if (hasLeft(user)) await inAside(() => notAside(store, user, id));
    await countQueue();
  };
  try {
    const r = await api.action(request);
    await done();
    // A server from before does not know that it takes their place.
    if (r.status === "ok") await takenOut(request).catch(() => undefined);
    return r;
  } catch (e) {
    if (!(e instanceof OfflineError)) {
      if (e instanceof ApiError && e.status >= 500) unsure = { id, what };
      await done();
    }
    throw e;
  }
}
/** Those a capture corrects are not in the queue any more: it is there for them. */
async function inPlaceOf({ replaces = [] }: ActionRequest) {
  for (const id of replaces) await queue.dismiss(id);
}
/** Those a capture corrects, off the server if they are there. Throws when nobody knows whether they are. */
async function takenOut({ replaces = [] }: ActionRequest) {
  for (const id of replaces)
    await api.undoAction(id).catch((e) => {
      if (!(e instanceof ApiError) || (e.status !== 404 && e.status !== 422)) throw e;
    });
}
/** Whether `user`, who was in, is not any more: signed out, their session over or another one in. */
const hasLeft = (user: string) => !!user && (away || get().settings.user !== user);
/** A change of what was put aside, after the main window has put it there (`leaveAccount`). */
async function inAside(change: () => Promise<void>) {
  if (ownWindow) await new Promise((done) => setTimeout(done, 500));
  await asides.run(change).catch(() => undefined);
}
/** It waits here to be sent; with its account gone while it was being sent, with the rest of that account's. */
export async function waitHere(item: QueuedAction, user: string) {
  if (hasLeft(user))
    return inAside(() => putAside(store, user, { drafts: {}, longNotes: {}, queue: [item] }));
  await queue.put(item);
  await countQueue();
}
/** Kept as refused, with why, and said wherever he is: his form is no longer there to say it. */
export async function keepRefused(item: QueuedAction, user: string) {
  const known = get().rejected.map((i) => i.request.client_id);
  await waitHere(item, user);
  sayRefusedCaptures(known);
}

/** `again`: the refused capture that `values` correct: sent with its id and its day, it takes its place in the queue. */
export async function submit(
  form: FormComponent,
  values: Record<string, Json>,
  again?: QueuedAction,
): Promise<SubmitOutcome> {
  const t = get().t;
  const {
    panel: from,
    settings: { user },
  } = get();
  const request = requestFrom(from, form.submit.action, values, again);
  const undo = () => void takeBack(request);
  if (!configured(get().settings)) {
    await waitHere({ request }, user);
    return { kind: "queued", message: t("submit.queuedNoServer"), undo };
  }
  /** Not saved: the form says why while it is open; closed, or one refused before, it stays among the refused. */
  const refused = async (message: string, fieldErrors: Record<string, string> = {}) => {
    const why = Object.keys(fieldErrors).length ? { field_errors: fieldErrors } : {};
    // The server failed on it, and may have it: corrected, it is another in its place, and so is one after that.
    const { client_id: id, replaces } = request;
    const maybeThere = unsure?.id === id;
    if ((maybeThere || replaces) && from) failedFrom.set(from, [...(replaces ?? []), id]);
    const tried = maybeThere ? { tried: true } : {};
    const item: QueuedAction = { request, error: message, ...why, ...tried };
    if (get().panel !== from) await keepRefused(item, user);
    else if (again) await waitHere(item, user);
  };
  try {
    const r = await sendCapture(request);
    if (r.status === "ok") {
      afterCapture();
      // Said by the app, in its language and its format: the server's words are Spanish and its amount has no dot.
      const what = captured(form, values, get().settings.language);
      return { kind: "done", message: what ? t("submit.saved", { what }) : t("submit.done"), undo };
    }
    if (r.status === "queued") return { kind: "queued", message: t("submit.queuedServer"), undo };
    if (r.status === "invalid") {
      const message = r.message || t("form.check");
      const fieldErrors = r.field_errors ?? {};
      await refused(message, fieldErrors);
      return { kind: "invalid", message, fieldErrors };
    }
    const message = r.message || t("submit.failed");
    await refused(message);
    return { kind: "failed", message };
  } catch (e) {
    if (e instanceof OfflineError) {
      // Sent and never answered: the server may have it all the same.
      await waitHere({ request, ...(mayHaveArrived(e) ? { tried: true } : {}) }, user);
      return { kind: "queued", message: t("submit.queuedOffline"), undo };
    }
    await refused(errorText(t, e));
    return { kind: "failed", message: errorText(t, e) };
  }
}

/** Says a capture is saved, or waits to be sent, and offers to take it back (problem 409). */
export const sayCaptured = (
  r: Extract<SubmitOutcome, { kind: "done" | "queued" }>,
  also?: Toast["also"],
) => toastUndo(r.message, r.undo, placeNow(), also);

/**
 * Takes a capture back wherever it is by now: still on the device, it is never sent; at the server, there too. One
 * that waits here may have reached the server with its answer lost, so the server is asked whenever it can be. Until
 * it says so, one it may have (`tried`) is not said undone: it goes back to wait.
 */
export async function takeBack(request: ActionRequest) {
  const t = get().t;
  const waited = await queue.dismiss(request.client_id);
  await countQueue();
  if (waited && !configured(get().settings)) return toast(t("shortcut.undone"));
  try {
    await api.undoAction(request.client_id);
    afterCapture();
  } catch (e) {
    const unsent = waited && !waited.tried && !request.replaces && e instanceof OfflineError;
    // The server never had it: what waited here is gone, and that was all.
    const never = waited && e instanceof ApiError && e.status === 404;
    if (!unsent && !never) {
      // Refused for good, the server has it; with any other answer nobody knows: it waits again, never lost.
      const has = e instanceof ApiError && (e.status === 422 || e.status === 404);
      if (waited && !has) await queue.putBack([{ request, tried: true }]);
      await countQueue();
      return toast(has ? t("shortcut.undoFailed") : errorText(t, e));
    }
    // Nor are those it corrected to stay, which it would have taken out.
    try {
      if (never) await takenOut(request);
    } catch (e) {
      await queue.putBack([{ request, tried: true }]);
      await countQueue();
      return toast(errorText(t, e));
    }
  }
  toast(t("shortcut.undone"));
}
/** A capture saved or taken back: what counts it is asked again, here and in the widgets. */
export function afterCapture() {
  charts.invalidate();
  refresh();
  hostRef.desktop?.broadcastRefresh();
}

/** Sends the offline queue now. */
export async function sync(): Promise<number> {
  if (!configured(get().settings)) return 0;
  const known = get().rejected.map((i) => i.request.client_id);
  const n = await queue.flush((r) => api.action(r));
  await countQueue();
  sayRefusedCaptures(known);
  if (n > 0) {
    charts.invalidate();
    refresh();
    hostRef.desktop?.broadcastRefresh();
  }
  return n;
}
/** Those refused now, but the `known` ones, are said wherever the user is: what waited looked sent (task 244). */
function sayRefusedCaptures(known: string[]) {
  const no = get().rejected.filter((i) => !known.includes(i.request.client_id));
  const [one] = no;
  if (!one || !mainWindow) return;
  const { t } = get();
  const what = captureWords(one);
  toast(
    no.length > 1
      ? t("queue.refusedN", { n: no.length })
      : t("queue.refused", { what: what || t("capture.title") }),
    { label: t("queue.correct"), run: () => void correctRejected(one) },
  );
}
/**
 * What the server said it kept and refused since (task 332): among this device's refused ones, to be corrected as any,
 * and only then let go of there. One round at a time, so one just corrected is not brought again by the round before.
 */
const refusals = new Serial();
export const takeRefused = () => refusals.run(refusedHere);
async function refusedHere() {
  if (!mainWindow || !configured(get().settings)) return;
  const refused = await api.refused();
  if (!refused.length) return;
  const known = get().rejected.map((i) => i.request.client_id);
  await queue.putBack(refused);
  await countQueue();
  sayRefusedCaptures(known);
  for (const i of refused) await api.letGo(i.request.client_id).catch(() => undefined);
}

/** A capture in words («Cajas, 21 €»), as the form's fields read it. */
export function captureWords(item: QueuedAction): string {
  const { screens, settings } = get();
  const form = formOfCapture(item, screens);
  const { values } = item.request;
  if (form) return captured(form, values, settings.language);
  return [values.concept, values.amount].filter((v) => v != null && v !== "").join(", ");
}

/** «Descartar» of one refused: it was the only copy, so its notice has «Deshacer». */
export async function dismissRejected(clientId: string) {
  const out = await queue.dismiss(clientId);
  await countQueue();
  if (!out) return;
  const t = get().t;
  toastUndo(t("queue.dismissed", { what: captureWords(out) || t("capture.title") }), () =>
    queue.putBack([out]).then(countQueue),
  );
}

/** «Reintentar» of one refused: as it is, once what it named is back. */
export async function retryRejected(item: QueuedAction) {
  const id = item.request.client_id;
  await queue.again(id);
  await countQueue();
  await sync().catch(() => 0);
  const t = get().t;
  if (get().rejected.some((i) => i.request.client_id === id)) return;
  const waits = (await queue.items()).some((i) => i.request.client_id === id);
  toast(t(waits ? "submit.queuedOffline" : "submit.saved", { what: captureWords(item) }));
}

/**
 * «Corregir» of one refused: the form with what it had, what is wrong marked. The form and its lists are read again: a
 * column that went is no longer asked for, and one chosen that is not in its list any more leaves its field empty.
 */
export async function correctRejected(item: QueuedAction) {
  const id = formIdOf(item, get().screens);
  let screen: Screen | undefined = get().screens[id];
  let known = false;
  try {
    screen = await loadScreen(id);
    known = true;
  } catch (e) {
    // Its collection went: there is nowhere to correct it into (D-177). It stays where it is, to be discarded.
    if (e instanceof ApiError && e.status === 404) {
      noScreen(id)(e);
      return toast(get().t("quick.gone"));
    }
    // Without a connection, the form this device has; its lists may be of before, and take nothing out.
  }
  const form = formOf(screen);
  if (!form) return toast(get().t("error.offline"));
  const values = { ...item.request.values } as F.Values;
  for (const f of form.fields) {
    const v = values[f.id];
    if (!known || (f.type !== "choice" && f.type !== "multi_choice") || !f.source || !v) continue;
    const list = await askOptions(f.source).catch(() => null);
    if (!list || list.length >= OPTION_LIST_LIMIT) continue;
    const there = (x: unknown) => list.some((o) => o.value === x);
    if (Array.isArray(v)) values[f.id] = v.filter(there) as string[];
    else if (!there(v)) delete values[f.id];
  }
  overPanel(() => {
    sideGivesWay();
    set({
      panel: { kind: "screen", id, values, again: item },
      ...FRESH_PANEL,
    });
  });
}
