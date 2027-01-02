/**
 * The account that leaves this device and what comes back for the next; what is read again as the server changes.
 */

import { allLeft, editorsLeft } from "../automations/leftDrafts.ts";
import { DO } from "../automations/words.ts";
import { ASIDE_FILE, nobody, putAside, takeAside } from "../core/account.ts";
import { newerApps } from "../core/agent.ts";
import { readKept } from "../core/boniWindow.ts";
import { withQueued } from "../core/drafts.ts";
import { forgetFiles } from "../core/fileSends.ts";
import { onlyHere } from "../core/leaving.ts";
import type { Place as Visited } from "../core/places.ts";
import { clearSteps } from "../core/steps.ts";
import { readJson } from "../core/storage.ts";
import type { AppsState } from "../host.ts";
import { MADE_FILE, OFFLINE_FILE } from "../offline/device.ts";
import { forgetVoice } from "../voice.ts";
import { above } from "./above.ts";
import { wordsInCards } from "./answers.ts";
import { addHeld, heldKept, holdsCells, showGone } from "./behind.ts";
import { sync, takeRefused } from "./captures.ts";
import { sendUnsent, startPages } from "./catchUp.ts";
import { loadCatalog, loadCharts, loadShortcuts, loadWidgets } from "./charts.ts";
import { draftsToKeep, setWindowTimer, showAutomation, windowTimer } from "./collections.ts";
import {
  agentApi,
  asides,
  away,
  charts,
  configured,
  offlineCopy,
  onPhone,
  openSettings,
  ownWindow,
  refresh,
  screenOf,
  setAway,
} from "./connection.ts";
import { loadTurns, readTalkWhole } from "./conversations.ts";
import { readWaiting, setListRead } from "./inbox.ts";
import { HELD_FILE, keepUnsent, UNSENT_FILE } from "./kept.ts";
import { prefetch } from "./lists.ts";
import { setMailboxView } from "./mail.ts";
import { namedBefore } from "./mentions.ts";
import { flushPage } from "./pages.ts";
import { returnTo } from "./places.ts";
import { relatedShow } from "./related.ts";
import { flushRowBody, leaveTyping } from "./sending.ts";
import {
  account,
  countQueue,
  era,
  errorText,
  FILES,
  FRESH_PANEL,
  get,
  hostRef,
  queue,
  RELOAD_EVERY_MINUTES,
  type State,
  set,
  setEra,
  store,
} from "./state.ts";
import { loadInbox, setUndos, toast } from "./toasts.ts";
import { forgetUses, sendUses } from "./uses.ts";
import { readings, tableReadings } from "./views.ts";

// ---------- the account that leaves (core/account.ts) ----------
/** What was on the screen and cannot be kept on the device, for the same account to find it again. */
let leftBy: { user: string; at: Visited; conversation: string | null } | null = null;

/** `user` is out: what it was writing is kept for it, and nothing of it stays on the screen nor on the device. */
export function leaveAccount(user: string) {
  forgetVoice();
  forgetFiles();
  forgetUses();
  leaveTyping();
  flushPage();
  void flushRowBody();
  keepUnsent();
  editorsLeft();
  const s = get();
  leftBy = { user, at: screenOf(s, onPhone()), conversation: s.conversationId };
  const typed = {
    drafts: withQueued(draftsToKeep(s), wordsInCards(s)),
    longNotes: { ...s.longNotes },
  };
  // A form being filled in stays, unseen, with the screen it is drawn from: nowhere else has what was typed.
  const panelAway = s.panel !== null && s.panelEdited;
  const form = s.panel?.kind === "screen" ? s.panel.id : "";
  const charted = s.chartSpecs.map((c) => c.id);
  setEra(era + 1);
  setAway(true);
  namedBefore.clear();
  relatedShow.clear();
  // What was being read of its collections is nobody's.
  readings.clear();
  tableReadings.clear();
  setListRead(-1);
  readTalkWhole();
  // Its copy leaves the device with it, from any window (docs/datos.md DT-44).
  void offlineCopy.clear();
  setUndos([]);
  clearSteps();
  setMailboxView(null);
  clearTimeout(windowTimer);
  setWindowTimer(undefined);
  const screen = s.screens[form];
  set({
    ...nobody(),
    screens: panelAway && screen ? { [form]: screen } : {},
    panelAway,
    ...(panelAway ? {} : { panel: null, ...FRESH_PANEL }),
  });
  refresh();
  if (ownWindow) {
    // The rest of the device's files are the main window's to put away; this one's texts go after them.
    const { longNotes } = typed;
    if (Object.keys(longNotes).length)
      setTimeout(() => void putAside(store, user, { drafts: {}, longNotes, queue: [] }), 500);
    return;
  }
  void asides
    .run(async () => {
      await putAside(store, user, { ...typed, queue: [] });
      await queue.takeAll((items) =>
        putAside(store, user, { drafts: {}, longNotes: {}, queue: items }),
      );
      await forgetDevice(charted);
      await countQueue();
    })
    .catch(() => undefined);
}

const leftToast = (t: State["t"], name: string, n: number) =>
  t(n ? "auto.save.leftMore" : "auto.save.left", { name, n });
/** `user` is in, after nobody was: what was kept of it is its window's again. */
export function comeBack(user: string) {
  const mine = leftBy?.user === user ? leftBy : null;
  leftBy = null;
  const form = mine !== null && get().panelAway;
  if (get().panelAway) set({ panelAway: false, ...(mine ? {} : { panel: null, ...FRESH_PANEL }) });
  showGone();
  if (holdsCells) void heldKept().then((cells) => account === user && addHeld(cells));
  // What was put aside is the main window's again.
  if (!ownWindow)
    void asides
      .run(async () => {
        const kept = await takeAside(store, user);
        if (!kept) return;
        set((s) => ({
          chatDrafts: { ...kept.drafts, ...s.chatDrafts },
          longNotes: { ...kept.longNotes, ...s.longNotes },
        }));
        await queue.putBack(kept.queue);
        await countQueue();
        // At once, as the rest of what waited: not at the next minute (task 343).
        if (get().settings.user === user) void sync().catch(() => 0);
      })
      .catch(() => undefined);
  // Where it was, unless a page it wrote in is no more.
  if (mine && mine.at.view.kind !== "home") returnTo(mine.at, [], [], form);
  else if (mine) set({ tab: mine.at.tab });
  // The conversation he was in, where what he was writing is.
  const { conversationId } = get();
  if (mine?.conversation && !conversationId) {
    set({ conversationId: mine.conversation });
    // Not read, it is said and stays open: what he was writing in it is there.
    void loadTurns(mine.conversation);
  }
  // An automation's editor goes on with what it owed as it opens; one that is not on the screen is said.
  const { view, t } = get();
  const open = view.kind === "flows" ? view.automation : undefined;
  const [left, ...more] = ownWindow ? [] : allLeft(user).filter((x) => x.id !== open);
  if (left)
    toast(leftToast(t, left.name || t("auto.newName"), more.length), {
      label: t(DO.open),
      run: () => showAutomation(left.id),
    });
}

/** The window opens with `user`'s session over (it was ended while it was closed): as `leaveAccount`, from the device. */
export async function nobodyIn(user: string) {
  void offlineCopy.clear();
  if (user) {
    const { drafts } = readKept(await readJson<unknown>(store, FILES.boniWindow));
    await putAside(store, user, { drafts, longNotes: {}, queue: [] });
    await queue.takeAll((items) =>
      putAside(store, user, { drafts: {}, longNotes: {}, queue: items }),
    );
  }
  await forgetDevice([]);
}

/** The device's copies of an account, off it: all but what was typed and waits (`charted`: its charts). */
async function forgetDevice(charted: readonly string[]) {
  const names = (await store.names?.()) ?? [];
  // Of `made-offline.json`, what the server took goes with the copy (`clear`); what it did not waits, as the rest here.
  const waits = [UNSENT_FILE, HELD_FILE, ASIDE_FILE, "queue.json", OFFLINE_FILE, MADE_FILE];
  await Promise.all(
    names.filter((n) => !waits.includes(n)).map((n) => store.remove(n).catch(() => undefined)),
  );
  await charts.forgetAll(charted);
}

export async function reloadAll() {
  if (away || !configured(get().settings)) return;
  set({ loadError: null });
  await Promise.all([
    loadCharts().catch((e) => set({ loadError: errorText(get().t, e) })),
    loadWidgets().catch(() => undefined),
    loadCatalog(true).catch(() => undefined),
    loadShortcuts().catch(() => undefined),
    takeRefused().catch(() => undefined),
    prefetch(),
    startPages(),
  ]);
  charts.invalidate();
  set((s) => ({ shownTick: s.shownTick + 1 }));
  refresh();
}

/** The versions already said to be newer: once each, while the window is open. */
let saidApps = "";
/** The desktop apps are older than the server's (A-52): a notice, that opens where they are updated. */
export async function lookApps() {
  const here = await hostRef.desktop?.apps?.installed();
  if (!here || away || !configured(get().settings)) return;
  const news = newerApps(here, (await agentApi.serverUpdate()).desktop);
  const list = [
    ...(news.boni ? [`Boni ${news.boni}`] : []),
    ...(news.calendar ? [`Boni Calendar ${news.calendar}`] : []),
  ].join(" · ");
  if (!list || list === saidApps) return;
  saidApps = list;
  const t = get().t;
  toast(t("apps.notice", { list }), {
    label: t("apps.see"),
    run: () => openSettings(true, "desktop"),
  });
}

/**
 * How the update of the desktop apps goes (A-52). Once installed, Boni starts again at once, unless something typed here is
 * saved nowhere or a page is open in a window of its own: then he says when. What Ajustes would say is said in a notice while its row is not on the screen.
 */
export function onAppsState(state: AppsState) {
  const was = get().apps;
  set({ apps: state });
  const t = get().t;
  const restart = () => hostRef.desktop?.apps?.restart();
  if (state.phase === "restart") {
    if (!state.windows && !onlyHere() && !(get().panel && get().panelEdited)) restart();
    else if (!appsRow.shown)
      toast(t("apps.phase.restart"), { label: t("apps.restart"), run: restart });
  } else if (state.error && was?.phase && !appsRow.shown) toast(t(`apps.error.${state.error}`));
}
export async function readAppsState() {
  const state = await hostRef.desktop?.apps?.state();
  if (state) onAppsState(state);
}
/** «Las apps de este ordenador» is on the screen (AppsUpdate.tsx). */
export const appsRow = { shown: false };

/**
 * The money changed. What the window shows of it is asked again by itself, and only that (A-63); all of it, at most once
 * a minute however often it changes.
 */
const ALL_EVERY_MS = 60_000;
let allAt = Number.NEGATIVE_INFINITY;
let allTimer: ReturnType<typeof setTimeout> | undefined;
function refreshInTime() {
  allTimer ??= setTimeout(
    () => {
      allTimer = undefined;
      allAt = performance.now();
      if (!away) refresh();
    },
    Math.max(0, allAt + ALL_EVERY_MS - performance.now()),
  );
}

/** The server said something changed (live), or everything after a (re)connection. */
export async function onChanged(what: string, role: "main" | "widget") {
  if (away || !configured(get().settings)) return;
  // Some record or another: a widget with a list asks for it; every other screen has its own way to know.
  if (what === "records") return void set((s) => ({ recordsTick: s.recordsTick + 1 }));
  offlineCopy.wake();
  if (what === "charts") {
    await loadCharts().catch(() => undefined);
    charts.invalidate();
    refresh();
  } else if (what === "widgets") {
    // With Boni only in the tray nobody else hears it (a chart deleted on the phone takes its widget).
    if (role === "main" || hostRef.desktop) await loadWidgets().catch(() => undefined);
  } else if (what === "data") {
    charts.invalidate();
    if (role === "widget") refresh();
    else refreshInTime();
  } else if (what === "shortcuts") {
    if (role === "main") await loadShortcuts().catch(() => undefined);
  } else if (what === "captures") {
    await takeRefused().catch(() => undefined);
  } else if (role === "main") {
    // A server that comes back may be a newer one.
    void lookApps().catch(() => undefined);
    await reloadAll();
  } else {
    if (hostRef.desktop) await loadWidgets().catch(() => undefined);
    await loadCharts().catch(() => undefined);
    charts.invalidate();
    refresh();
  }
}
above.onChanged = onChanged;

/**
 * The coordinator's minute (one page gets ticks): the offline queue; and, only while there is no live connection,
 * everything again every 15 minutes (with it, changes arrive by themselves).
 */
export async function onTick(minute: number, role: "main" | "widget", withQueue = true) {
  if (away) return;
  // Every window sends what was typed in it; the queue of captures, which they share, only one.
  if (withQueue) await sync().catch(() => 0);
  if (role === "main") await sendUnsent();
  if (role === "main" && !ownWindow) void sendUses();
  if (role === "main" && configured(get().settings)) void readWaiting();
  // The inbox, every minute in the main window: new proposals open its panel.
  if (role === "main" && !ownWindow && configured(get().settings)) void loadInbox();
  if (!get().settings.live && minute % RELOAD_EVERY_MINUTES === 0) {
    await onChanged("all", role);
  }
}
