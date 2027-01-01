/**
 * How the app talks to the server: its requests, whether the server can be reached, and the copy this device keeps to
 * work without it.
 */

import { inAccount, putAside } from "../core/account.ts";
import { AgentApi, wholeTexts } from "../core/agent.ts";
import { inAppLanguage } from "../core/agentWords.ts";
import {
  ApiError,
  BoniApi,
  GIVEN_UP,
  mayHaveArrived,
  NotConfiguredError,
  OfflineError,
  type Transport,
  type TransportAnswer,
} from "../core/api.ts";
import { ChartRepository } from "../core/charts.ts";
import { withQueued } from "../core/drafts.ts";
import type { MadeOp } from "../core/made.ts";
import { hasUnknownOption } from "../core/ownNames.ts";
import type { Place as Visited } from "../core/places.ts";
import { reachOf } from "../core/reach.ts";
import { refusalText, type Saving } from "../core/refusal.ts";
import { quick, wasCut, watchTransport } from "../core/slow.ts";
import { Serial } from "../core/storage.ts";
import { type Failing, refused, type UnsentWrite } from "../core/unsent.ts";
import { type ClientSettings, phoneLayout, requestTimeout } from "../host.ts";
import { OfflineCopy, whoseCopy } from "../offline/device.ts";
import type { Wrote } from "../offline/reader.ts";
import { pageValues } from "../offline/sent.ts";
import { above } from "./above.ts";
import {
  account,
  era,
  errorText,
  get,
  hostRef,
  mainWindow,
  type Said,
  type State,
  set,
  store,
  unsent,
  useStore,
} from "./state.ts";

export const configured = (s: ClientSettings) => Boolean(s.serverUrl && s.hasToken);
/** Every request of the app, watched for a slow server (core/slow.ts, task 175) and one out of reach (core/reach.ts). */
const slowWatched = watchTransport(
  {
    request: (m, p, b) => (quick(p, b) ? whileThere(m, p, b) : hostRef.transport.request(m, p, b)),
  },
  requestTimeout,
);
/**
 * What answers in seconds, for as long as the server may be there (task 353): one that takes long makes it asked, and
 * with the server out of reach a reading has no answer. A write waits for its own: let go of, it may still arrive after
 * newer ones, and nobody would know of it.
 */
function whileThere(...[method, path, body]: Parameters<Transport["request"]>) {
  return new Promise<TransportAnswer>((answer, failed) => {
    const ended = reach.waits(() => {
      if (method !== "GET") return;
      ended();
      answer({ ok: false, offline: true, message: GIVEN_UP });
    });
    void hostRef.transport.request(method, path, body).then((r) => {
      ended();
      // One given up may be answered after all.
      if (r.ok) reach.tried(true);
      answer(r);
    }, failed);
  });
}
const transport: Transport = {
  async request(method, path, body) {
    const asked = era;
    const r = await slowWatched.request(method, path, body);
    if (r.ok) {
      reach.tried(true);
      if (method !== "GET" && asked === era && r.status < 300)
        offlineCopy.wrote(method, path, body, wholeTexts.get(Object(body)), r.body);
    } else if (r.offline && !r.timedOut) reach.tried(false);
    return asked === era || method !== "GET"
      ? r
      : { ok: false, offline: true, message: "signed out" };
  },
};
/** Whether the server can be reached: asked who is signed in, the smallest question it has. */
export const reach = reachOf({
  async ask() {
    if (!configured(useStore.getState().settings)) return "unknown";
    const path = "api/v1/me";
    const began = Date.now();
    const r = await hostRef.transport.request("GET", path);
    if (r.ok) return "yes";
    return r.offline && !wasCut(Date.now() - began, requestTimeout(path)) ? "no" : "unknown";
  },
  changed(lost) {
    useStore.setState({ lost });
    if (lost) return;
    above.cameBack();
    // A host with a live connection reads everything again when that one opens.
    const { settings } = useStore.getState();
    if (!hostRef.live || settings.live || settings.liveUnsupported)
      void above.onChanged("all", pageRole);
  },
  hidden: () => document.visibilityState === "hidden",
});
/** What this page loads as (`init`). */
export let pageRole: "main" | "widget" = "main";
export const setPageRole = (to: "main" | "widget") => {
  pageRole = to;
};

/**
 * «Sin conexión», in one place for the top bar and every screen (task 220): the server cannot be reached, or the
 * host's live connection to it is down.
 */
export const isOffline = (s: Pick<State, "settings" | "lost">): boolean =>
  configured(s.settings) &&
  (s.lost || (!!hostRef.live && !s.settings.live && !s.settings.liveUnsupported));
export const api = new BoniApi(transport);
const ownWords: Parameters<typeof inAppLanguage>[1] = {
  t: () => useStore.getState().t,
  seen: (type, rows) => {
    // Someone new, or a state not met before: its name comes with the collections (problem 299: the cell said its id).
    if (
      hasUnknownOption(
        get().dataTypes?.find((x) => x.id === type),
        rows,
      )
    )
      void above.loadDataTypes();
  },
};
export const agent = inAppLanguage(new AgentApi(transport), ownWords);
/** The agent's API, for views that read and change things of their own («Modelos»). */
export const agentApi = agent;
/** What this device keeps of the collections, to open and search them without network (docs/datos.md §11). */
export const offlineCopy = new OfflineCopy({
  transport,
  // The installed apps, in their own windows, with someone in (DT-42): a browser may be another's.
  whose: () => {
    const { settings: s } = useStore.getState();
    const keeps = mainWindow && !hostRef.embed && !!(hostRef.desktop || hostRef.phone);
    return keeps && !away ? whoseCopy(s) : null;
  },
  user: () => useStore.getState().settings.user,
  read: (name) => hostRef.store.read(name),
  write: (name, text) => hostRef.store.write(name, text),
  wipe: async () => hostRef.dropDatabases?.(),
  waiting: () => [...above.madeHere.wrote(), ...unsent.filter((w) => !w.gone).flatMap(wroteOf)],
  change: (ops) => changeMade(ops),
  own: (id, own) => above.madeHere.own(id, own),
  seen: () => !hostRef.phone || document.visibilityState !== "hidden",
  upToDate: () => above.copyReadAgain(),
  moved: (state) => above.screenAgain(state),
});
/** The same questions, answered by this device's copy. */
export const keptAgent = inAppLanguage(new AgentApi(offlineCopy.transport), ownWords);

export function changeMade(ops: readonly MadeOp[]) {
  try {
    return hostRef.changeMade?.(ops) ?? null;
  } catch {
    return null;
  }
}

/** What waits to be sent, as it shows over the copy (DT-45). */
function wroteOf(w: UnsentWrite): Wrote[] {
  if (w.kind === "new-page")
    return [{ row: w.id, made: "page", values: pageValues({ title: "", parent: w.parent }) }];
  if (w.kind === "page") return [{ row: w.id, values: pageValues(w.patch), updated: w.at }];
  return [
    {
      row: w.id,
      values: w.values,
      updated: w.at,
      ...(w.body !== undefined ? { text: w.body } : {}),
    },
  ];
}

/** The server did not answer: it is off, out of reach or too slow, or what stands before it says that it is not there. */
export const unanswered = (e: unknown) =>
  e instanceof OfflineError ||
  (e instanceof ApiError && e.status >= 502 && e.status <= 504 && e.code.startsWith("http_"));

export const sayFromCopy = (what: string, at: number | null) => {
  const { [what]: was, ...rest } = get().fromCopy;
  if (at !== null) set({ fromCopy: { ...rest, [what]: at } });
  else if (was !== undefined) set({ fromCopy: rest });
};
/** It is on the screen from this device's copy, not from the server. */
export const isKept = (what: string) => get().fromCopy[what] !== undefined;

/** A server that answers in this long (ms) is the only one drawn: twice would cost more than it saves. */
export const MEANWHILE_MS = 40;
/** What was read of the copy with the server there leaves the memory this long after the last time (ms). */
const LET_GO_MS = 60_000;
let forgetTimer: ReturnType<typeof setTimeout> | undefined;
export function forgetSoon() {
  clearTimeout(forgetTimer);
  forgetTimer = setTimeout(() => {
    if (!Object.keys(get().fromCopy).length && !get().findOpen) offlineCopy.reader.forget();
  }, LET_GO_MS);
}
export const charts = new ChartRepository(
  () => (configured(useStore.getState().settings) ? api : null),
  store,
);

/** What Boni writes on its own (a notice, the name of something new) is in the app's language: the server keeps it. */
let toldLanguage = "";
export function tellLanguage() {
  const { settings } = get();
  const now = `${settings.user} ${settings.language}`;
  if (!mainWindow || !inAccount(settings) || toldLanguage === now) return;
  toldLanguage = now;
  // Not reached, or a server before it: told again at the next start or change.
  agent.setLanguage(settings.language).catch(() => {
    if (toldLanguage === now) toldLanguage = "";
  });
}
/**
 * A page or a collection in a window of its own on the desktop (task 170, I-47). It is a main window to read and write
 * in; the conversation, the Bandeja, Ajustes and what the device remembers of the main window are that one's (`toMain`,
 * `keep`), so two windows never write them over each other.
 */
export let ownWindow = false;
export const setOwnWindow = (to: typeof ownWindow) => {
  ownWindow = to;
};
/** What only the main window has (`navigate`): asked for in a window of its own, that one comes up on it. */
export function toMain(screen: string): boolean {
  if (!ownWindow) return false;
  hostRef.desktop?.openMain(screen);
  return true;
}
/** Nobody is in, after an account was: nothing of one is shown nor kept. */
export let away = false;
export const setAway = (to: typeof away) => {
  away = to;
};
/** Whether the account that is in now is still in, asked later: what is sent late is never sent as another's. */
export function sessionHere(): () => boolean {
  const mine = era;
  return () => mine === era;
}
/** The device's file of what is put aside, written and read one after another. */
export const asides = new Serial();

/**
 * Words of `user`'s that did not arrive, known once its account had left: the answer to them came after. They go to
 * their conversation's bar, put aside while the account is not in; never to another's, nor sent as another's.
 */
export function giveBack(user: string, said: Said) {
  const keep = () => {
    if (!away && account === user)
      return set((s) => ({ chatDrafts: withQueued(s.chatDrafts, [said]) }));
    void asides
      .run(() => putAside(store, user, { drafts: {}, longNotes: {}, queue: [] }, [said]))
      .catch(() => undefined);
  };
  // After the main window's own (`leaveAccount`).
  if (ownWindow && away) setTimeout(keep, 500);
  else keep();
}

export function refresh() {
  set((s) => ({ refreshTick: s.refreshTick + 1 }));
}

/**
 * Rows of a collection changed on the server from here (a cell, a new row, the trash, an Undo): the numbers and charts
 * that count them are asked again. Its mothers count them too, and in a mother's table the row may be a daughter's, so
 * its whole line changed. Without `type` (a change whose rows are not known here), everything.
 */
export function rowsChanged(type?: string) {
  if (!type) return refresh();
  const types = get().dataTypes ?? [];
  const line = new Set([type]);
  for (let id = types.find((x) => x.id === type)?.parent; id && !line.has(id); ) {
    line.add(id);
    id = types.find((x) => x.id === id)?.parent;
  }
  const under = [type];
  for (const id of under)
    for (const x of types)
      if (x.parent === id && !line.has(x.id)) {
        line.add(x.id);
        under.push(x.id);
      }
  const next = { ...get().rowTicks };
  for (const id of ["", ...line]) next[id] = (next[id] ?? 0) + 1;
  set({ rowTicks: next });
}
export const onPhone = () => typeof window !== "undefined" && phoneLayout();
export const screenOf = (s: State, phone: boolean): Visited => ({
  tab: s.tab,
  view: s.view,
  phone,
});
export const openSettings = (open = true, section: string | null = null) => {
  // Signed out, a window of its own has nothing to go on with: its session is the main one's.
  if (open && toMain(section ? `settings:${section}` : "settings")) return;
  set({ settingsOpen: open, settingsSection: open ? section : null });
};

/** Why something was not saved, in words (core/refusal.ts); with no connection, that and nothing else (problem 363). */
export const whyNot = (e: unknown, what: Saving) =>
  !(e instanceof ApiError) && isOffline(get())
    ? noneDone(e)
    : refusalText(get().t, get().settings.language, e, what);
/** «Sin conexión», and that nothing was done unless the server may have it all the same (its answer was lost). */
export const noneDone = (e: unknown) =>
  mayHaveArrived(e) ? errorText(get().t, e) : get().t("db.offline");
/** Words `key`, or «Sin conexión» while that is why. */
export const orOffline = (key: string) => get().t(isOffline(get()) ? "error.offline" : key);
/**
 * The write did not reach the server or was not taken (it failed, the session is over): it stays kept, and what is on
 * the screen too.
 */
export const unreached = (e: unknown) =>
  e instanceof OfflineError ||
  e instanceof NotConfiguredError ||
  (e instanceof ApiError && !refused(e.status));
export const noSession = (e: unknown) =>
  e instanceof NotConfiguredError || (e instanceof ApiError && e.status === 401);
/** Some of the lists could not be read since they were last read whole (`listsAt`): the next time reads them all again, whatever the version says. */
export let listsMissed = false;
export const setListsMissed = (to: typeof listsMissed) => {
  listsMissed = to;
};

/** Each kept write's 5xx answers in a row to its resends in this run (core/unsent.ts `failedAgain`). */
export const failing = new Map<string, Failing>();
