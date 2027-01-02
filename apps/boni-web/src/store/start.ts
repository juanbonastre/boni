/**
 * The start of the app, its settings, signing in and out, and what opens it from outside: an address, a notice,
 * another app.
 */

import { isDay } from "@boni/views";
import { forgetNew } from "../automations/newDraft.ts";
import { inAccount, signedOut } from "../core/account.ts";
import type { Page, PageInfo } from "../core/agent.ts";
import {
  type ChartCatalog,
  type Option,
  parseScreen,
  parseShortcut,
  parseSpec,
  type Widget,
} from "../core/contract.ts";
import { onCutPaste } from "../core/cutPaste.ts";
import { setFormatLanguage } from "../core/format.ts";
import { isOwnType, ownName, pageIn, rowsIn, typesIn } from "../core/ownNames.ts";
import { forgetPlace, keepPlace, placeKept } from "../core/placeKept.ts";
import { inLayout } from "../core/places.ts";
import { readJson } from "../core/storage.ts";
import { ofAccount, overPage, pageOver, parseUnsent } from "../core/unsent.ts";
import { type ViewOf, viewOf } from "../core/viewWidget.ts";
import { waitingIn } from "../core/waits.ts";
import {
  type ClientSettings,
  host as defaultHost,
  type Host,
  type LoginAnswer,
  type LoginForm,
  type SettingsPatch,
} from "../host.ts";
import { type T, translator } from "../i18n.ts";
import {
  comeBack,
  leaveAccount,
  lookApps,
  nobodyIn,
  onAppsState,
  onChanged,
  onTick,
  readAppsState,
  reloadAll,
} from "./accounts.ts";
import { heldKept, keepHeld, showGone } from "./behind.ts";
import { cameBack, sync } from "./captures.ts";
import { catchUp, sendUnsent } from "./catchUp.ts";
import { loadCharts, openEditor, publishTargets, runShortcut } from "./charts.ts";
import {
  automationView,
  flushBoniWindow,
  openCollection,
  openKey,
  restoreBoniWindow,
  setLeftOn,
  showToday,
} from "./collections.ts";
import {
  api,
  away,
  charts,
  configured,
  failing,
  isOffline,
  offlineCopy,
  onPhone,
  openSettings,
  ownWindow,
  reach,
  setAway,
  setOwnWindow,
  setPageRole,
  tellLanguage,
} from "./connection.ts";
import { openConversation, openTalkAt, showInbox } from "./conversations.ts";
import { withMade } from "./editing.ts";
import { readPlace, readWaiting } from "./inbox.ts";
import {
  keepUnsent,
  leftNotes,
  madeHere,
  pagesOver,
  setKeptAt,
  setUnreachable,
  setUnsentKept,
  UNSENT_FILE,
  unsentKept,
} from "./kept.ts";
import { openNoteAt } from "./mentions.ts";
import { flushPage, openPage, pageSaves, setKeptShown, showStart } from "./pages.ts";
import { dismissPanel, inPages, openScreen, overPanel, showChart, showTab } from "./panels.ts";
import { setWasPhone } from "./places.ts";
import { openProposal } from "./proposals.ts";
import { openBoniWindow } from "./screen.ts";
import {
  accountIs,
  flushRowBody,
  forgetSent,
  fromDevice,
  leaveTyping,
  pageSends,
  setWasOut,
  takeLeft,
  takeUnsent,
} from "./sending.ts";
import {
  account,
  countQueue,
  countText,
  FILES,
  type Fold,
  get,
  hostRef,
  mainWindow,
  queue,
  quickButtons,
  RECENT_MAX,
  type Recent,
  sayTray,
  set,
  setAccount,
  setHostRef,
  setMainWindow,
  unsent,
  useStore,
  type View,
} from "./state.ts";
import { loadInbox, toast } from "./toasts.ts";
import { closeTrash } from "./trash.ts";
import { used, watchUses } from "./uses.ts";
import { chooseView } from "./views.ts";
import { leftElsewhere, screenShown } from "./windows.ts";

// ---------- start ----------
function applySettings(settings: ClientSettings) {
  // The same words while the language is the same: the desktop sends its settings whenever its live connection
  // changes state, and a new `t` re-ran every screen's effects that read it (it put «Ejecuciones» back to its first
  // fifty after «Ver más»).
  const same = get().settings.language === settings.language;
  setFormatLanguage(settings.language);
  set({ settings, t: same ? get().t : translator(settings.language) });
  if (!same) languageChanged();
  sayTray();
}

/** Titles read in another language, with what was deleted for good said in this one. */
function purgedIn(t: T, titles: Record<string, string>): Record<string, string> {
  const words = (["es", "en"] as const).map((l) => translator(l)("db.rel.purged"));
  return Object.fromEntries(
    Object.entries(titles).map(([id, x]) => [id, words.includes(x) ? t("db.rel.purged") : x]),
  );
}

/**
 * Another language: Boni's own names on the screen are said in it at once (ownNames.ts), and what the server words (a
 * chart's months) is asked again. The server is told too, for what it writes on its own.
 */
function languageChanged() {
  const { t, dataTypes, pages, page, rows, recent, refreshTick } = get();
  const own = new Map(
    (pages ?? []).filter((p) => p.template).map((p) => [p.id, pageIn(t, p).title]),
  );
  const types = dataTypes && typesIn(t, dataTypes);
  for (const d of types ?? []) if (isOwnType(d.id)) own.set(d.id, d.name);
  charts.invalidate();
  set({
    dataTypes: types,
    pages: pages?.map((p) => pageIn(t, p)) ?? null,
    page: page?.spec.template ? { ...page, title: ownName(t, page.title, "page") } : page,
    rows: Object.fromEntries(
      Object.entries(rows).map(([type, r]) => [
        type,
        {
          ...r,
          ...(isOwnType(type) ? { rows: rowsIn(t, type, r.rows) } : {}),
          titles: purgedIn(t, r.titles),
        },
      ]),
    ),
    recent: recent.map((r) => ({ ...r, title: own.get(r.id) ?? r.title })),
    refreshTick: refreshTick + 1,
  });
  tellLanguage();
}

/**
 * Starts the page: settings, what the device kept, shell events. Widget pages load less; a peek (a note opened from
 * another app, in a small window that closes when it loses the focus) loads as little as a widget. `own`: a page or a
 * collection in a window of its own (task 170), which is a main one but for what only that has (`ownWindow`).
 */
export async function init(kind: "main" | "widget" | "peek" | "own", h: Host = defaultHost) {
  const role = kind === "peek" ? "widget" : kind === "own" ? "main" : kind;
  setPageRole(role);
  setHostRef(h);
  setMainWindow(role === "main");
  setOwnWindow(kind === "own");
  setWasPhone(onPhone());
  applySettings(await h.getSettings());
  // Signed out, or its session over, as the window opens: the device's copies of it go unseen.
  setAway(mainWindow && signedOut(get().settings));
  if (away && !ownWindow) await nobodyIn(get().settings.user);
  if (kind !== "widget") window.addEventListener("keydown", zoomKeys);
  setAccount(get().settings.user);
  const [
    widgets,
    specs,
    catalog,
    home,
    screens,
    options,
    shortcuts,
    pages,
    last,
    kept,
    launch,
    cells,
  ] = await Promise.all([
    readJson<{ widgets: Widget[] }>(h.store, FILES.widgets),
    readJson<{ charts: unknown[] }>(h.store, FILES.charts),
    readJson<ChartCatalog>(h.store, FILES.catalog),
    readJson<unknown>(h.store, FILES.home),
    readJson<Record<string, unknown>>(h.store, FILES.screens),
    readJson<Record<string, Option[]>>(h.store, FILES.options),
    readJson<{ shortcuts: unknown[] }>(h.store, FILES.shortcuts),
    readJson<{ pages: PageInfo[] }>(h.store, FILES.pages),
    readJson<{ page: Page }>(h.store, FILES.lastPage),
    h.store.read(UNSENT_FILE).catch(() => null),
    // A boni:// link that made the window (Boni Calendar's «Abrir en Boni»): taken before anything is painted.
    role === "main" ? (h.desktop?.takeLaunch?.() ?? addressLaunch(h)) : null,
    kind === "main" ? heldKept() : [],
  ]);
  // Its page or its collection has the whole window (task 170).
  if (ownWindow) set({ sidebarOpen: false });
  // Two of the same page (two tabs of a browser closed with it unsaved) are joined, and kept as one.
  const left = fromDevice(kept);
  takeUnsent(left);
  setUnsentKept(left.length > 0);
  // A widget never keeps what it only read: gone from the device's list, it was sent (`ticksKept`).
  if (kind === "widget") setKeptAt(Date.now());
  setWasOut(unsentKept);
  takeLeft(kept);
  // One past a limit waits for its change, and one in the trash for «Restaurar», not for the server.
  setUnreachable(unsent.some((w) => !w.gone && !pageOver(w).length));
  if (unsent.length + leftNotes.length < left.length) keepUnsent();
  showGone();
  // Before anything kept is sent: what arrives takes its cell out of the notice (`notHeld`).
  if (kind !== "widget") keepHeld(kind === "main", cells);
  void readJson<{ items?: unknown }>(h.store, FILES.recent).then((r) => {
    const ok = (x: unknown): x is Recent => {
      const o = x as Partial<Record<string, unknown>> | null;
      return (
        !!o &&
        typeof o.id === "string" &&
        typeof o.title === "string" &&
        (o.kind === "page" ||
          o.kind === "collection" ||
          (o.kind === "row" && typeof o.type === "string"))
      );
    };
    if (Array.isArray(r?.items)) set({ recent: r.items.filter(ok).slice(0, RECENT_MAX) });
  });
  void readJson<{ [K in keyof Fold]?: unknown }>(h.store, FILES.sidebar).then((f) => {
    const ids = (v: unknown) =>
      Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, 500) : [];
    if (f)
      set({ fold: { sections: ids(f.sections), branches: ids(f.branches), pages: ids(f.pages) } });
  });
  // The device's copy of the pages and of the last one opened: the window opens on it without network.
  // With the pages made here that the server has not made yet (task 109): they were kept with what was typed in them.
  const cachedPages = Array.isArray(pages?.pages)
    ? withMade(pagesOver(pages.pages.map((p) => pageIn(get().t, p))))
    : unsent.some((w) => w.kind === "new-page")
      ? withMade([])
      : null;
  // What is typed on it before the server's copy comes is made on this one, the server's as it was here (task 209).
  const lastPage =
    last?.page && cachedPages?.some((p) => p.id === last.page.id)
      ? overPage(pageSends.arrived(last.page), unsent)
      : null;
  setKeptShown(lastPage?.id ?? null);
  // Reloaded, the window comes back to the screen it was on; a link says another.
  const was = role === "main" && !launch && !away && !h.embed ? placeKept(account) : null;
  const place = was && inLayout(was.at, onPhone());
  // Opened on another screen, what «Nueva» held is not for the next «Nueva» (AU-61).
  const canvas = place?.view.kind === "flows" && place.view.automation === null;
  if (role === "main" && !h.embed && !canvas) forgetNew();
  const start: View | null = lastPage && { kind: "page", id: lastPage.id };
  // On the phone `home` in another place than Inicio is that place's own screen.
  const own = place?.view.kind === "home" && !(onPhone() && place.tab !== "home");
  const opens = place && !own ? place.view : start;
  if (opens && !(launch && launchView(launch))) setLeftOn(openKey(opens));
  set({
    widgets: widgets?.widgets ?? [],
    chartSpecs: (specs?.charts ?? []).map(parseSpec),
    shortcuts: (shortcuts?.shortcuts ?? []).map(parseShortcut),
    catalog,
    home: home ? parseScreen(home) : null,
    screens: Object.fromEntries(Object.entries(screens ?? {}).map(([k, v]) => [k, parseScreen(v)])),
    options: options ?? {},
    pages: cachedPages,
    // The window opens on what the link names, loading (task 169); otherwise on the last page.
    ...(role === "main" && launch && launchView(launch)
      ? { view: launchView(launch) as View }
      : role === "main"
        ? {
            // The last page stays behind another screen, for Esc; never behind another page.
            page: opens?.kind === "page" && opens.id !== lastPage?.id ? null : lastPage,
            ...(opens ? { view: opens } : {}),
            ...(was && place ? { tab: place.tab, trail: was.trail } : {}),
          }
        : {}),
    ready: true,
  });
  h.onEvent((e) => {
    if (e.type === "tick") void onTick(e.minute, role, e.queue !== false);
    else if (e.type === "run") {
      if (role === "main" && e.state !== "running") void readWaiting(e.run);
    } else if (e.type === "elsewhere") {
      if (role === "main") void (e.left ? leftElsewhere() : Promise.resolve()).then(catchUp);
    } else if (e.type === "changed") void onChanged(e.what, role);
    else if (e.type === "refresh") void onChanged("all", role);
    else if (e.type === "network") reach.check();
    else if (e.type === "navigate") navigate(e.screen);
    else if (e.type === "settings") onSettingsChanged(e.settings);
    // The update of the apps is the main window's to say, and to start Boni again for.
    else if (e.type === "apps" && role === "main" && !ownWindow) onAppsState(e.state);
  });
  // The network came or went, or the window shows again after being left without it.
  window.addEventListener("offline", reach.check);
  window.addEventListener("online", reach.check);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible") return;
    // The phone's network may have gone while nobody looked, and nothing says so to a page that is hidden.
    if (get().lost || h.phone) reach.check();
    // On a phone, what the app sent while the page was hidden.
    offlineCopy.takeSent();
    // And what it brought to the copy.
    if (h.phone) void offlineCopy.look();
    offlineCopy.wake();
  });
  window.addEventListener("focus", () => offlineCopy.wake());
  if (role === "main") {
    madeHere.read();
    void offlineCopy.start();
  }
  if (navigator.onLine === false) reach.check();
  onCutPaste(document, (max) => toast(get().t("limit.cut", { max: countText(max) })));
  if (role === "main") {
    // What was typed in the last moment is sent as the window goes, and kept on the device until it is answered.
    window.addEventListener("pagehide", () => {
      leaveTyping();
      flushPage();
      void flushRowBody();
      keepUnsent();
      flushBoniWindow();
    });
    // A phone's browser or WebView may drop a tab in the background with no `pagehide`: what is pending goes, and
    // the list is kept, as it hides. Not on the desktop, whose window hides to the tray and quits with `pagehide`.
    if (!h.desktop)
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState !== "hidden") {
          // Back on a phone: the app may have sent what was kept while the page was hidden (task 109).
          if (h.phone && document.visibilityState === "visible") void forgetSent();
          return;
        }
        leaveTyping();
        flushPage();
        void flushRowBody();
        keepUnsent();
      });
    document.addEventListener("visibilitychange", () => void catchUp());
    window.addEventListener("focus", () => void catchUp());
    void sendUnsent();
    const restoredWindow = ownWindow ? undefined : restoreBoniWindow();
    void countQueue();
    // The captures too, which only one window sends: an app opened for less than a minute left them there (task 343).
    if (!ownWindow) void sync().catch(() => 0);
    void reloadAll();
    // How many wait in the Bandeja is on every screen: read now, not with the next minute.
    if (!away && !ownWindow && configured(get().settings)) void loadInbox();
    // Boni may have been in the tray while its server was updated, or the window closed while the apps were.
    if (!ownWindow) {
      void lookApps().catch(() => undefined);
      void readAppsState().catch(() => undefined);
    }
    if (place) void readPlace(place.view);
    if (!h.embed)
      useStore.subscribe((s, prev) => {
        if (s.view !== prev.view || s.tab !== prev.tab || s.trail !== prev.trail)
          if (away) forgetPlace();
          else keepPlace(s, onPhone());
      });
    if (ownWindow) {
      const say = () => h.desktop?.windowShows?.(screenShown());
      say();
      useStore.subscribe((s, prev) => s.view !== prev.view && say());
    }
    const launched = h.phone?.takeLaunch().then((target) => target && navigate(target));
    if (launch) navigate(launch);
    // Once it shows what it was opened for, not what it had the last time.
    if (!h.embed)
      void Promise.allSettled([restoredWindow, launched]).then(() => watchUses(!ownWindow));
    // A note asked for while the window was opening (a boni:// link) comes now that the page listens.
    h.desktop?.pageReady?.();
    publishTargets();
    if (!h.desktop && !h.phone) {
      // A plain browser has no shell sending ticks: keep its own minute.
      let minute = 0;
      setInterval(() => void onTick(++minute, role), 60_000);
    }
  } else if (kind === "peek") {
    // A note's text typed a moment before the peek closes is sent as it goes, and kept until it is answered.
    window.addEventListener("pagehide", () => {
      leaveTyping();
      void flushRowBody();
      keepUnsent();
    });
    h.desktop?.pageReady?.();
    h.embed?.ready();
    // In Boni Calendar's peek no other window sends what was typed here without a connection (task 280).
    if (h.embed) {
      if (!unsentKept) h.embed.waits?.(false);
      void sendUnsent();
      setInterval(() => void sendUnsent(), 60_000);
    }
  } else {
    chartsRead = loadCharts().catch(() => undefined);
  }
}

/** The charts as the server has them now (or not to be had), for a widget that is drawn once (Picture.tsx). */
export let chartsRead: Promise<unknown> = Promise.resolve();

/**
 * What a plain browser's address asks for, once (`?open=proposal:<id>`, Boni Calendar's button in a proposal; task
 * 218): only a proposal waiting in the inbox, which the page shows and never decides by itself.
 */
function addressLaunch(h: Host): string | null {
  if (h.desktop || h.phone || h.embed) return null;
  const open = new URLSearchParams(location.search).get("open");
  if (open === null) return null;
  // Reloaded, the page opens where it was left.
  window.history.replaceState(window.history.state, "", location.pathname);
  return /^proposal:[A-Za-z0-9_-]{1,100}$/.test(open) ? open : null;
}

/** The record a «note:» screen names and, of one that is a whole series, which day of it: `note:<id>[@YYYY-MM-DD]`. */
function noteOf(screen: string): { id: string; day?: string } {
  const [, id = "", day] = /^note:(.*?)(?:@(\d{4}-\d\d-\d\d))?$/s.exec(screen) ?? [];
  return { id, ...(day && isDay(day) ? { day } : {}) };
}

/**
 * What a window made by a link shows from its first paint (task 169; decided 2026-11-30: a link opened another
 * page first and only then the note): the note loading, or the proposal; nothing for other screens.
 */
function launchView(screen: string): View | null {
  if (/^note:[A-Za-z0-9_-]{1,100}(?:@\d{4}-\d\d-\d\d)?$/.test(screen))
    return { kind: "row", type: "", ...noteOf(screen) };
  if (/^proposal:[A-Za-z0-9_-]{1,100}$/.test(screen))
    return { kind: "proposal", id: screen.slice(9), back: { kind: "home" } };
  if (/^page:[A-Za-z0-9_-]{1,100}$/.test(screen)) return { kind: "page", id: screen.slice(5) };
  if (screen === "today" && !onPhone()) return { kind: "today" };
  const shown = viewOf(`@${screen}`);
  if (shown) return { kind: "collection", type: shown.type };
  if (/^collection:[A-Za-z0-9_-]{1,100}$/.test(screen))
    return { kind: "collection", type: screen.slice(11) };
  return null;
}

/** The launcher's or the tray's way to a form; open with something typed in it, that one stays (task 332). */
function openCapture(id: string) {
  const { panel, panelEdited } = get();
  if (panel?.kind !== "screen" || panel.id !== id || !panelEdited) openScreen(id);
}
/** «Apuntar» of an app just opened from outside, which has not been told yet what there is to note down in. */
async function firstCapture() {
  const home = get().home ?? (await api.home().catch(() => null));
  // Not even now: a form this device has kept.
  const id = home
    ? quickButtons(home)[0]?.screen
    : Object.keys(get().screens).find((x) => x.startsWith("capture-"));
  if (id) openCapture(id);
  else toast(get().t(home ? "quick.none" : "error.offline"));
}
/** What the tray, a widget or a phone's launcher shortcut asks the main window to show. */
export function navigate(screen: string) {
  // What the phone's widgets open (and a chart's own icon): its notices and the app's icon open other things.
  if (hostRef.phone && /^(today:widget$|chart:|view:)/.test(screen)) used("widget.open");
  if (screen.startsWith("note:")) {
    const { id, day } = noteOf(screen);
    void openNoteAt(id, day);
  } else if (screen.startsWith("proposal:")) void openProposal(screen.slice(9));
  else if (screen === "blank") {
    // The peek was hidden: its next note starts empty, never showing the last one for a moment.
    void flushRowBody();
    set({ row: null, rowDoc: null, view: { kind: "home" } });
  } else if (screen.startsWith("page:")) {
    fromOutside();
    void openPage(screen.slice(5));
  } else if (screen.startsWith("collection:")) {
    fromOutside();
    openCollection(screen.slice(11));
  } else if (viewOf(`@${screen}`)) {
    // A widget with a view he saved (task 336): that view, open in its collection; its first when it is gone.
    const { type, view } = viewOf(`@${screen}`) as ViewOf;
    fromOutside();
    chooseView(type, view);
    openCollection(type);
  } else if (screen === "settings" || screen.startsWith("settings:"))
    openSettings(true, screen.slice(9) || null);
  else if (screen === "chat") openChatFromOutside();
  else if (screen === "talk") {
    // Asked for in a window of its own (task 170): over what this one shows, which stays.
    fromOutside();
    openBoniWindow();
  } else if (screen.startsWith("conversation:")) {
    fromOutside();
    const [, conversation = "", turn, run = ""] = screen.split(":");
    if (turn) void openTalkAt({ conversation, turn, run, words: [], mine: true }, true);
    else void openConversation(conversation, true);
  } else if (screen === "inbox") {
    fromOutside();
    showInbox();
  } else if (screen === "today" || screen === "today:widget") {
    // A widget of the day (task 325): on the phone, Inicio says it.
    fromOutside();
    if (onPhone()) showTab("home");
    else showToday();
  } else if (screen === "capture" || screen.startsWith("capture:")) {
    const id = screen.slice("capture:".length) || quickButtons(get().home)[0]?.screen;
    if (id) openCapture(id);
    else void firstCapture();
  } else if (screen.startsWith("shortcut:")) {
    const sc = get().shortcuts.find((x) => x.id === screen.slice(9));
    // One that saves at once leaves what is open, and what is typed in it, as it is.
    if (!get().panelEdited) set({ panel: null });
    if (sc) void runShortcut(sc);
    else toast(get().t("shortcut.gone"));
  } else if (screen.startsWith("chart:")) {
    const id = screen.slice(6);
    overPanel(() => {
      set({ panel: null, tab: "home" });
      if (get().chartSpecs.some((c) => c.id === id)) showChart(id);
      else toast(get().t("shortcut.chartGone"));
    });
  } else if (screen.startsWith("edit:")) {
    const spec = get().chartSpecs.find((c) => c.id === screen.slice(5));
    if (spec) openEditor(spec);
  } else if (RUN_SCREEN.test(screen)) {
    // The notice of a run (AU-102): that run, open in its automation's «Ejecuciones», on the phone in «Páginas».
    const [, automation, run] = screen.split(":");
    fromOutside();
    // A form with something typed in it stays, asking on the phone (`clearForOutside`).
    const open = () => set({ view: automationView(automation as string, { run }) });
    if (onPhone()) void inPages(open);
    else open();
  } else showStart();
}
/** `run:<automation>:<run>`: what a notice of a run asks to show (notices.cjs, Notices.kt; AU-102, AU-247). */
const RUN_SCREEN = /^run:[A-Za-z0-9_-]{1,80}:[A-Za-z0-9_-]{1,80}$/;

/**
 * What is over the screen goes, for something asked from outside the app to be seen. What was typed is never dropped: a
 * record's text is sent first, and a panel with something typed in it asks before it goes on the phone, where it covers
 * the screen; on the computer it stays, beside what was asked for.
 */
function clearForOutside() {
  void flushRowBody();
  openSettings(false);
  set({ chatList: false, findOpen: false });
  if (get().panel && (onPhone() || !get().panelEdited)) dismissPanel();
}

/** The same, with the trash put away too. */
function fromOutside() {
  clearForOutside();
  closeTrash();
}

/**
 * Boni's circle and widget on the phone (task 115, F9): the conversation, the last one, over whatever was open, as the
 * desktop's circle opens it over the screen.
 */
function openChatFromOutside() {
  clearForOutside();
  showTab("boni");
}

function onSettingsChanged(s: ClientSettings) {
  const before = get().settings;
  const left =
    mainWindow && inAccount(before) && (!inAccount(s) || (before.user && before.user !== s.user));
  if (left) leaveAccount(before.user);
  const wasOffline = isOffline(get()) || !configured(before) || before.sessionEnded;
  applySettings(s);
  const back = away && inAccount(s);
  if (back) setAway(false);
  accountIs(s.user);
  if (back) comeBack(s.user);
  if (before.user !== s.user || before.hasToken !== s.hasToken || back)
    void offlineCopy.look().then(() => offlineCopy.wake(0));
  if (wasOffline && configured(s) && !s.sessionEnded && !isOffline(get())) cameBack();
  if (
    before.serverUrl !== s.serverUrl ||
    before.user !== s.user ||
    before.hasToken !== s.hasToken ||
    back
  ) {
    charts.invalidate();
    set({ options: {} });
    if (configured(s)) void reloadAll();
  }
}
/**
 * Ctrl+= or Ctrl++ (bigger), Ctrl+- (smaller) and Ctrl+0 (the page's own size): the size of everything, where the
 * host keeps a zoom (the desktop app; decided 2026-11-02). Elsewhere the browser's own zoom does it.
 */
function zoomKeys(e: KeyboardEvent) {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
  const zoom = get().settings.zoom;
  if (typeof zoom !== "number") return;
  const next =
    e.key === "+" || e.key === "="
      ? zoom + 0.1
      : e.key === "-"
        ? zoom - 0.1
        : e.key === "0"
          ? 1
          : null;
  if (next === null) return;
  e.preventDefault();
  void saveSettings({ zoom: next });
}

/** One widget hidden or shown on this computer; shown with all of them switched off, they are on again. */
export const setWidgetHidden = (id: string, hidden: boolean) =>
  saveSettings({
    widgetHidden: { id, hidden },
    ...(hidden || get().settings.showWidgets ? {} : { showWidgets: true }),
  });

// ---------- settings and account ----------
export async function saveSettings(patch: SettingsPatch) {
  const next = await hostRef.setSettings(patch);
  onSettingsChanged(next);
  return next;
}

export async function login(form: LoginForm): Promise<LoginAnswer> {
  const r = await hostRef.login(form);
  if (r.ok) {
    onSettingsChanged(r.settings);
    // What was kept because the session had ended goes now.
    failing.clear();
    void sendUnsent();
  }
  return r;
}

/** How long signing out waits for what was just typed to reach the server; later, it waits for the next sign-in. */
const LAST_SAVES_MS = 2000;
/** How many pages and rows wait, written in any window of Boni on this device: they all leave the account. */
async function waitsInAll(): Promise<number> {
  const kept = await hostRef.everyUnsent?.().catch(() => null);
  madeHere.read();
  const { mine } = ofAccount(parseUnsent(kept ?? null), account);
  return waitingIn({ unsent: [...unsent, ...mine], made: madeHere.entries }).length;
}
export async function logout() {
  leaveTyping();
  flushPage();
  const saves = Promise.all([flushRowBody(), ...pageSaves.values()]);
  await Promise.race([saves, new Promise((r) => setTimeout(r, LAST_SAVES_MS))]);
  // What the server does not have yet waits here for this account: said before leaving it (DT-50).
  const captures = (await queue.items().catch(() => [])).filter((i) => !i.error).length;
  const n = (await waitsInAll()) + captures;
  if (n) {
    const go = await new Promise<boolean>((answer) => set({ leaving: { n, answer } }));
    set({ leaving: null });
    if (!go) return;
  }
  onSettingsChanged(await hostRef.logout());
}

export const suggestedDevice = () => hostRef.suggestedDevice();
