/**
 * The panel on the right and going from one screen to another, Back included.
 */

import { ApiError, NotHereError } from "../core/api.ts";
import { backStep } from "../core/back.ts";
import { newOfAny, newSpec } from "../core/chartBuilder.ts";
import type { ChartSpec } from "../core/contract.ts";
import type * as F from "../core/formLogic.ts";
import { placeKey, type Place as Visited } from "../core/places.ts";
import { toggleChatList } from "./catchUp.ts";
import {
  afterMyData,
  deleteCollection,
  openCollection,
  showAllPages,
  treeError,
} from "./collections.ts";
import { agent, api, onPhone, openSettings, ownWindow, screenOf } from "./connection.ts";
import { showChat } from "./conversations.ts";
import { orKept } from "./kept.ts";
import { loadScreen } from "./lists.ts";
import { keepFiles, openPage } from "./pages.ts";
import { inicioTop, returnTo } from "./places.ts";
import { openRow, setRowHistory, sideGivesWay } from "./rows.ts";
import { closePanel, flushRowBody } from "./sending.ts";
import { FRESH_PANEL, get, type State, set, setThrough, type Tab } from "./state.ts";
import { loadInbox, toast, toastUndo } from "./toasts.ts";
import { loadDataTypes } from "./views.ts";

// ---------- navigation ----------
/** What was asked for over a panel with something typed: opened if that is discarded, else forgotten (task 332). */
let overTyped: (() => void) | null = null;
export const showHome = () => set({ view: { kind: "home" } });
export const showChart = (id: string) => set({ view: { kind: "chart", id } });
/** The detail of one bar or slice of the chart on its own: navigation, so Back leaves it before the chart. */
export const setChartDrill = (drill: string | null) =>
  set((s) => (s.view.kind === "chart" ? { view: { ...s.view, drill } } : {}));
/** A server screen in the panel; `values` fill its form (a shortcut's), `shortcut` names the one that did. */
export const openScreen = (id: string, values?: F.Values, shortcut?: string) => {
  sideGivesWay();
  const { panel: open } = get();
  // The same form, open already, is that one, with what is typed in it and what it is sending (task 332).
  if (
    open?.kind !== "screen" ||
    open.id !== id ||
    open.shortcut !== shortcut ||
    open.again ||
    (!shortcut && values)
  )
    set({ panel: { kind: "screen", id, values, shortcut }, ...FRESH_PANEL });
  // The one the device has shows at once, and is asked for again: a column added since is in the form (task 244).
  void loadScreen(id).catch(() => undefined);
};
/** One of the phone's places, by its button below: afresh, with Inicio behind it. */
export const showTab = (tab: Tab) => {
  const home: Visited = { tab: "home", view: { kind: "home" }, phone: true, top: inicioTop() };
  set({ tab, view: { kind: "home" }, trail: tab === "home" ? [] : [home], ahead: [] });
};
/** What `open` opens, in the phone's «Páginas» and straight from the screen it was asked on. */
export async function inPages(open: () => unknown) {
  set({ tab: "pages", view: { kind: "home" } });
  setThrough(placeKey(screenOf(get(), true)));
  try {
    await open();
  } finally {
    setThrough(null);
  }
}
/** «Nueva gráfica»: of a collection still to choose, or of the money with a server that draws no other (D-178). */
export const newChart = (): ChartSpec => {
  const title = get().t("charts.newTitle");
  return get().catalog?.any ? newOfAny(title) : newSpec(title);
};

/** What the open page starts as it opens, in the side panel («Al abrir…»). */
export const openPageOpening = () => {
  sideGivesWay();
  set({ panel: { kind: "opening" }, ...FRESH_PANEL });
};
/** A block's settings in the side panel («Modificar…»). */
export const openBlockPanel = (id: string) => {
  sideGivesWay();
  set({ panel: { kind: "block", id }, ...FRESH_PANEL });
};

/**
 * A mail's tasks proposed now, from the conversation (task 30): they go to the inbox, which says so. When nothing
 * new comes of it, the toast says why (already waiting, already taken, nothing for you) and offers to read the mail
 * again (task 54; decided 2026-11-04: the user can propose it again).
 */
export async function proposeFromMail(id: string, again = false) {
  const t = get().t;
  try {
    const r = await agent.proposeFromMail(id, again);
    const retry = { label: t("mail.proposeAgain"), run: () => void proposeFromMail(id, true) };
    if (r.n) toast(r.n === 1 ? t("mail.proposedOne") : t("mail.proposed", { n: r.n }));
    else if (r.asks) toast(t("mail.proposedAsks"));
    else if (r.already) toast(t("mail.proposedAlready"), retry);
    else if (r.decided) toast(t("mail.proposedDecided"), retry);
    else toast(t("mail.proposedNone"), retry);
    if (r.n || r.asks || again) void loadInbox();
  } catch (e) {
    toast(
      t(
        e instanceof ApiError && e.code === "no-collections"
          ? "mail.proposeNoCollections"
          : e instanceof ApiError && e.code === "flow-off"
            ? "mail.proposeFlowOff"
            : "mail.proposeFailed",
      ),
    );
  }
}
/** What a data block counts, in the side panel (a click on it; `drill` a bar's or a point's key). */
export const openRowsPanel = (
  id: string,
  drill?: string,
  label?: string,
  values?: Record<string, string | number>,
) => {
  sideGivesWay();
  set({
    panel: {
      kind: "rows",
      id,
      ...(drill ? { drill } : {}),
      ...(label ? { label } : {}),
      ...(values ? { values } : {}),
    },
    ...FRESH_PANEL,
  });
};
/** What one point of a chart's detail counts, in the side panel. */
export const openChartRows = (id: string, drill: string | null, point: string, label: string) => {
  sideGivesWay();
  set({ panel: { kind: "chartRows", id, drill, point, label }, ...FRESH_PANEL });
};
export const chartRows = (id: string, drill: string | null, point: string) =>
  api.chartRows(id, drill, point);
/**
 * A click on a figure of a page chat's answer (D-08, docs/sistema.md §4.6 point 7): its page, and the rows it is in
 * the side panel, counted with the page's values it was read with, whatever they hold now.
 */
export async function openRowsOf(r: {
  page: string;
  block: string;
  values: Record<string, string | number>;
}) {
  await openPage(r.page);
  if (get().page?.id !== r.page) return;
  openRowsPanel(r.block, undefined, undefined, r.values);
}
export const markPanelEdited = () => {
  if (get().panel && !get().panelEdited) set({ panelEdited: true });
};
/** The user closes the panel (its close button, Back): with something typed in it the phone asks first. */
export const dismissPanel = () => {
  overTyped = null;
  if (get().panelEdited) set({ discardAsk: true });
  else closePanel();
};
export const keepEditing = () => set({ discardAsk: false });
/** «Descartar»: the panel goes with what was typed, and what was asked for over it comes. */
export const discardPanel = () => {
  const next = overTyped;
  overTyped = null;
  closePanel();
  next?.();
};
/** What the launcher, or a notice, asks to open in the panel: on the phone, something typed there is asked about first. */
export function overPanel(open: () => void) {
  if (!onPhone() || !get().panel || !get().panelEdited) return open();
  dismissPanel();
  overTyped = open;
}
export const setEditPreview = (p: State["editPreview"]) => set({ editPreview: p });
/** The editor's draft as it is typed: the card being edited shows its title and colour at once. */
export const setEditDraft = (spec: ChartSpec) =>
  set((s) => (s.panel?.kind === "edit" ? { panel: { ...s.panel, spec } } : {}));

/**
 * The phone's Back (Esc): closes the top thing, one at a time: settings, the panel (asking first when something was
 * typed in it), the conversations' drawer, a record's History, a chart's detail, then the screen visited before (the
 * order is `backStep`'s). False when there was nothing to close.
 * Menus and lists that components open close on Esc before this runs; Android's button is Esc too (`androidBack`).
 */
export function goBack(): boolean {
  const s = get();
  const step = backStep(s);
  switch (step?.closes) {
    case undefined:
      return false;
    case "settings":
      openSettings(false);
      break;
    case "question":
      keepEditing();
      break;
    case "panel":
      dismissPanel();
      break;
    case "chatList":
      toggleChatList(false);
      break;
    case "rowHistory":
      setRowHistory(false);
      break;
    case "visit":
      returnTo(step?.to as Visited, step?.leaves.trail ?? [], []);
      break;
    case "row":
      void flushRowBody();
      openCollection((s.view as { type: string }).type);
      break;
    case "loneRow":
      // A record opened from another app (Boni Calendar's «Abrir en Boni»): Back goes back to that app.
      void flushRowBody();
      showChat();
      set({ trail: [...s.trail] });
      return false;
    default:
      set(step?.leaves ?? {});
  }
  // A step up from a screen is not another screen to go back to.
  if (step?.closes !== "visit") set({ trail: [...s.trail] });
  return true;
}
/**
 * Android's Back button: the same as Esc, so whatever a component opened (a menu, a list of options) closes first,
 * then `goBack`. False when nothing took it (the app then goes to the background). A title or a cell being written is
 * left first, which saves it: its own Esc would let go of what was typed (task 211). A cell is all that Back leaves:
 * the sheet it is in stays open (task 219).
 */
export function androidBack(): boolean {
  const el = document.activeElement;
  if (el instanceof HTMLElement && el.matches(".doc-title, .db-input")) el.blur();
  if (el?.matches(".db-input")) return true;
  const e = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
  (document.activeElement ?? document.body).dispatchEvent(e);
  return e.defaultPrevented;
}
export const toggleSidebar = () => {
  if (ownWindow) return;
  foldedForRoom = false;
  set((s) => ({ sidebarOpen: !s.sidebarOpen }));
};
/** Whether the window folded the sidebar, and not the user: only then does more room bring it back. */
let foldedForRoom = false;
export function foldSidebar(tight: boolean) {
  if (tight && get().sidebarOpen) {
    foldedForRoom = true;
    set({ sidebarOpen: false });
  } else if (!tight && foldedForRoom) {
    foldedForRoom = false;
    set({ sidebarOpen: true });
  }
}

/**
 * One of the sample tables (D-181) added and opened, with its «Deshacer», which takes it to the trash as any other.
 * Whether it was made: an answer that was lost may have made it, so the lists are read again.
 */
export async function addSampleTable(sample: { id: string; name: string }): Promise<boolean> {
  try {
    const id = await agent.addSample(sample.id);
    await afterMyData();
    if (onPhone()) showTab("pages");
    openCollection(id);
    toastUndo(get().t("samples.added", { name: sample.name }), async () => {
      if (!(await deleteCollection(id))) return;
      const { view } = get();
      if (view.kind === "collection" && view.type === id)
        onPhone() ? showTab("pages") : showAllPages();
    });
    return true;
  } catch (e) {
    toast(treeError(e));
    void afterMyData();
    return false;
  }
}

/** A record by its id alone (a file just kept, something of «Hoy»): its page in «Páginas». */
export async function openRowById(id: string, type?: string, day?: string | null) {
  try {
    const kind = type ?? (await orKept(null, (a) => a.dataRow(id)))?.type;
    if (!kind) return void toast(get().t("note.notFound"));
    if (!get().dataTypes) await loadDataTypes();
    await inPages(() => openRow(kind, id, undefined, false, undefined, day));
  } catch (e) {
    if (e instanceof NotHereError) return void toast(get().t("offline.notHere"));
    toast(get().t(e instanceof ApiError && e.status === 404 ? "note.notFound" : "note.offline"));
  }
}

/**
 * Files chosen on the phone (the + button's «Subir un archivo»): each kept in Boni where the account keeps files
 * (asked once when there is more than one collection of them), as a page drop does; one file opens as its record.
 */
export async function uploadFiles(files: File[]) {
  const t = get().t;
  const r = await keepFiles(files, (again) => void uploadFiles(again));
  const { kept, into } = r;
  if (kept.length === 1) await openRowById((kept[0] as { id: string }).id, into);
  else if (kept.length && !r.lost) toast(t("file.kept", { n: kept.length }));
}
