/**
 * Charts, shortcuts and this computer's widgets. The last two are kept on the device too: they show without network.
 */

import { useEffect, useMemo } from "react";
import { catalogOf, hasPeriods } from "../core/anyChart.ts";
import { mayHaveArrived, OfflineError } from "../core/api.ts";
import { normalize } from "../core/chartBuilder.ts";
import { today } from "../core/clock.ts";
import type { ChartCatalog, ChartSpec, FormComponent, Shortcut, Widget } from "../core/contract.ts";
import * as F from "../core/formLogic.ts";
import { withBlocksBack } from "../core/selection.ts";
import { canSaveDirectly, filledValues, formOf } from "../core/shortcuts.ts";
import { viewFile, viewOf } from "../core/viewWidget.ts";
import {
  afterCapture,
  captureRequest,
  keepRefused,
  sendCapture,
  sync,
  takeBack,
  waitHere,
} from "./captures.ts";
import { api, charts, configured, refresh } from "./connection.ts";
import { blockId, editing, historyNow, inDoc, rowSources } from "./editing.ts";
import { keep } from "./lists.ts";
import { openPage, setPageBlocks, showStart, undoPage } from "./pages.ts";
import { openScreen, overPanel } from "./panels.ts";
import { openRow, openRowBeside, sideGivesWay } from "./rows.ts";
import {
  type Block,
  DELETE_AFTER_MS,
  errorText,
  FILES,
  FRESH_PANEL,
  get,
  hostRef,
  set,
  store,
  useStore,
} from "./state.ts";
import { afterToast, toast, toastUndo } from "./toasts.ts";
import { used } from "./uses.ts";
import { loadDataTypes } from "./views.ts";

export const openEditor = (spec: ChartSpec, isNew = false) => {
  sideGivesWay();
  set({ panel: { kind: "edit", spec: normalized(spec), isNew }, ...FRESH_PANEL });
};

// ---------- charts ----------
export async function loadCharts() {
  const chartSpecs = await api.charts();
  set({ chartSpecs });
  await keep(FILES.charts, { charts: chartSpecs });
  publishTargets();
  return chartSpecs;
}

/**
 * The list read again after a change that is kept already and put in it: when it cannot be, the change is not «not
 * done», or pressing again would do it twice (D-159). The list stays as it is here, on the device too.
 */
const chartsAgain = () =>
  loadCharts().catch(async () => {
    await keep(FILES.charts, { charts: get().chartSpecs });
    publishTargets();
  });
const shortcutsAgain = () =>
  loadShortcuts().catch(async () => {
    await keep(FILES.shortcuts, { shortcuts: get().shortcuts });
    publishTargets();
  });
const widgetsAgain = () =>
  loadWidgets().catch(async () => {
    const { widgets } = get();
    await keep(FILES.widgets, { widgets });
    hostRef.desktop?.setWidgets(widgets);
  });

export async function loadCatalog(force = false): Promise<ChartCatalog> {
  const known = get().catalog;
  if (known && !force) return known;
  const catalog = await api.catalog();
  set({ catalog });
  await keep(FILES.catalog, catalog);
  return catalog;
}

/** What a chart may show: the money's, as the server says it, or its collection's columns; null while they come. */
export const useCatalogOf = (spec: Pick<ChartSpec, "collection" | "date">) => {
  const t = useStore((s) => s.t);
  const catalog = useStore((s) => s.catalog);
  const dataTypes = useStore((s) => s.dataTypes);
  const { collection, date } = spec;
  return useMemo(
    () => catalogOf(t, catalog, dataTypes, { collection, date }),
    [t, catalog, dataTypes, collection, date],
  );
};
let typesAsked: Promise<unknown> | null = null;
/** Whether a chart's periods are offered: its collection's columns are asked for when only they know. */
export const useHasPeriods = (spec: ChartSpec): boolean => {
  const has = hasPeriods(spec, useCatalogOf(spec));
  useEffect(() => {
    if (has === null && !get().dataTypes)
      typesAsked ??= loadDataTypes().finally(() => {
        typesAsked = null;
      });
  }, [has]);
  return has === true;
};
/** The same outside a component. */
export const catalogFor = (spec: Pick<ChartSpec, "collection" | "date">) =>
  catalogOf(get().t, get().catalog, get().dataTypes, spec);
const normalized = (spec: ChartSpec) => normalize(spec, catalogFor(spec));

export const preview = (spec: ChartSpec, drill?: string | null) =>
  api.preview(spec, drill, get().settings.language);

/** The charts shown (without those being deleted). A new array only when one of them changes. */
export function useVisibleCharts(): ChartSpec[] {
  const specs = useStore((s) => s.chartSpecs);
  const deleting = useStore((s) => s.deleting);
  return useMemo(() => specs.filter((c) => !deleting.includes(c.id)), [specs, deleting]);
}

function afterChartChange() {
  charts.invalidate();
  refresh();
  hostRef.desktop?.broadcastRefresh();
}

/**
 * A quick change from a chart's controls (period, filters, order, kind, colour, on home): shown at once, saved,
 * and undoable from the toast (as every edit in Boni Calendar).
 */
export async function changeChart(next: ChartSpec, label?: string) {
  const t = get().t;
  const before = get().chartSpecs.find((c) => c.id === next.id);
  if (!before) return;
  const spec = normalized(next);
  set((s) => ({ chartSpecs: s.chartSpecs.map((c) => (c.id === spec.id ? spec : c)) }));
  try {
    await api.updateChart(spec);
    await keep(FILES.charts, { charts: get().chartSpecs });
    afterChartChange();
    toast(label ?? t("charts.changed"), {
      label: t("toast.undo"),
      run: () => void changeChart(before, t("charts.restored")),
    });
  } catch (e) {
    set((s) => ({ chartSpecs: s.chartSpecs.map((c) => (c.id === before.id ? before : c)) }));
    toast(errorText(t, e));
  }
}

/** The list with this one in the place of the one it was, or at the end. */
const putIn = <V extends { id: string }>(all: V[], one: V): V[] =>
  all.some((x) => x.id === one.id) ? all.map((x) => (x.id === one.id ? one : x)) : [...all, one];

/** Saves the editor's chart (new or edited). */
export async function saveChart(spec: ChartSpec) {
  const saved = spec.id ? await api.updateChart(spec) : await api.createChart(spec);
  set((s) => ({ chartSpecs: putIn(s.chartSpecs, saved) }));
  await chartsAgain();
  afterChartChange();
  const page = editing();
  const slot = get().chartForPage;
  if (!spec.id && saved?.id && page && slot?.page === page.id) {
    const chart: Block = { id: blockId(), type: "chart", chart: saved.id };
    const at = page.spec.blocks.findIndex((b) => b.id === slot.block);
    const blocks = [...page.spec.blocks];
    if (at < 0) blocks.push(chart);
    else blocks.splice(at, 1, chart);
    setPageBlocks(blocks);
  }
  set({ chartForPage: null });
  return saved;
}

export async function duplicateChart(spec: ChartSpec) {
  const t = get().t;
  try {
    const saved = await api.createChart({
      ...spec,
      id: "",
      title: `${spec.title} (${t("charts.copy")})`,
    });
    set((s) => ({ chartSpecs: putIn(s.chartSpecs, saved) }));
    await chartsAgain();
    afterChartChange();
    toast(t("charts.duplicated"));
    return saved;
  } catch (e) {
    toast(errorText(t, e));
    return null;
  }
}

/**
 * A chart deleted at once, with its blocks on the open page (problems 111 and 190: it waited for the toast to go, so a
 * reload brought it back, and its block stayed as an empty box). «Deshacer» or Ctrl+Z has the server put it back where
 * it was, and the page's blocks with it.
 */
export function deleteChart(id: string) {
  const t = get().t;
  set((s) => ({ deleting: [...s.deleting, id] }));
  const v = get().view;
  if (v.kind === "chart" && v.id === id) showStart();
  const blocksBack = takeChartBlocks(id);
  const chart = get().chartSpecs.find((c) => c.id === id);
  const widgets = get().widgets.filter((w) => w.chart_id === id); // they go and come with it
  const shownAgain = async () => {
    await chartsAgain();
    await widgetsAgain();
    afterChartChange();
    set((s) => ({ deleting: s.deleting.filter((d) => d !== id) }));
  };
  const gone = api.deleteChart(id);
  const forget = toastUndo(t("charts.deleted"), async () => {
    try {
      const what = await gone;
      if (!what) return;
      await api.restoreChart(what);
      set((s) => ({
        chartSpecs: chart ? putIn(s.chartSpecs, chart) : s.chartSpecs,
        widgets: widgets.reduce(putIn, s.widgets),
      }));
      await shownAgain();
      blocksBack();
    } catch (e) {
      toast(errorText(t, e));
    }
  });
  void gone.then(
    (what) => {
      // A server of before says nothing of what went, and cannot bring it back: it is not offered.
      if (!what) {
        forget();
        toast(t("charts.deleted"));
      }
      set((s) => ({
        chartSpecs: s.chartSpecs.filter((c) => c.id !== id),
        widgets: s.widgets.filter((w) => w.chart_id !== id),
      }));
      return shownAgain();
    },
    (e) => {
      // Not deleted: all of it stays as it was.
      forget();
      set((s) => ({ deleting: s.deleting.filter((d) => d !== id) }));
      blocksBack();
      toast(errorText(t, e));
    },
  );
}

/** Takes chart `id`'s blocks off the page being edited; what is given back puts them there again. */
const takeChartBlocks = (id: string) => takeBlocks((b) => b.type === "chart" && b.chart === id);

/**
 * Takes blocks off the document being edited; what is given back puts them there again, and nothing else: what was
 * written since stays (task 223). False when another document is open, which is left as it is.
 */
function takeBlocks(gone: (b: Block) => boolean): () => boolean {
  const page = editing();
  const before = page?.spec.blocks ?? [];
  const left = before.filter((b) => !gone(b));
  if (!page || left.length === before.length) return () => true;
  const source = rowSources.get(page.id);
  setPageBlocks(left);
  return () =>
    inDoc(page.id, (now) => {
      // Nothing else changed on the page: the removal is what its undo takes back.
      const untouched = JSON.stringify(now.spec.blocks) === JSON.stringify(left);
      if (untouched && historyNow().past.at(-1)?.spec === page.spec && undoPage()) return true;
      // A row's text read again since numbers its blocks anew.
      const again = source !== rowSources.get(page.id) ? blockId : undefined;
      setPageBlocks(withBlocksBack(now.spec.blocks, before, left, again));
      return true;
    }) ?? false;
}

/** Blocks deleted from the document's own menus, with their notice: `said`, and «Deshacer», from wherever it is asked. */
export function deleteBlocks(ids: readonly string[], said: string) {
  const { view, row } = get();
  const beside = get().inSide ? get().side : null;
  const back = takeBlocks((b) => ids.includes(b.id));
  toast(said, {
    label: get().t("toast.undo"),
    run: async () => {
      if (back()) return;
      // Another page is open by now: the one it was deleted from opens again, with it.
      if (beside) await openRowBeside(beside.type, beside.id);
      else if (view.kind === "page") await openPage(view.id);
      else if (view.kind === "row" && row?.type) await openRow(row.type, view.id);
      back();
    },
  });
}

/** A new order (dragged in the sidebar): at once, then saved. */
export async function orderCharts(ids: string[]) {
  const t = get().t;
  const before = get().chartSpecs;
  const byId = new Map(before.map((c) => [c.id, c]));
  set({ chartSpecs: ids.map((id) => byId.get(id)).filter((c): c is ChartSpec => Boolean(c)) });
  try {
    set({ chartSpecs: await api.orderCharts(ids) });
    await keep(FILES.charts, { charts: get().chartSpecs });
    hostRef.desktop?.broadcastRefresh();
  } catch (e) {
    set({ chartSpecs: before });
    toast(errorText(t, e));
  }
}

// ---------- shortcuts (kept on the device too: the phone opens on them without network) ----------
export async function loadShortcuts(): Promise<Shortcut[]> {
  const shortcuts = await api.shortcuts();
  set({ shortcuts });
  await keep(FILES.shortcuts, { shortcuts });
  publishTargets();
  return shortcuts;
}

/** How many shortcuts show when the app's icon is held (launchers show four or five). */
const LAUNCHER_MENU = 4;

/** The phone's launcher entries follow the shortcuts and charts (names, colours, which still exist). */
export function publishTargets() {
  const phone = hostRef.phone;
  if (!phone) return;
  const s = get();
  phone.setTargets(
    [
      ...s.shortcuts.map((x) => ({ target: `shortcut:${x.id}`, label: x.label, color: x.color })),
      ...s.chartSpecs.map((c) => ({ target: `chart:${c.id}`, label: c.title, color: c.color })),
    ],
    Math.min(LAUNCHER_MENU, s.shortcuts.length),
  );
}

/** A shortcut or a chart on the phone's home screen. */
export async function pinToHome(entry: { target: string; label: string; color: string | null }) {
  const t = get().t;
  const ok = (await hostRef.phone?.pin(entry)) ?? false;
  if (!ok) toast(t("shortcut.pinUnsupported"));
}

/** The shortcuts shown (without those being deleted). A new array only when one of them changes. */
export function useVisibleShortcuts(): Shortcut[] {
  const list = useStore((s) => s.shortcuts);
  const deleting = useStore((s) => s.deletingShortcuts);
  return useMemo(() => list.filter((c) => !deleting.includes(c.id)), [list, deleting]);
}

export const openShortcutEditor = (shortcut: Shortcut, isNew = false) =>
  set({ panel: { kind: "shortcut", shortcut, isNew }, ...FRESH_PANEL });

/** Saves the shortcut editor's shortcut (new or edited). */
export async function saveShortcut(sc: Shortcut): Promise<Shortcut> {
  const saved = sc.id ? await api.updateShortcut(sc) : await api.createShortcut(sc);
  set((s) => ({ shortcuts: putIn(s.shortcuts, saved) }));
  await shortcutsAgain();
  return saved;
}

/** Deleting waits a few seconds (Undo in the toast) before it reaches the server, as a chart. */
export function deleteShortcut(id: string) {
  const t = get().t;
  set((s) => ({ deletingShortcuts: [...s.deletingShortcuts, id] }));
  const finish = async () => {
    if (!get().deletingShortcuts.includes(id)) return; // undone
    try {
      await api.deleteShortcut(id);
      set((s) => ({ shortcuts: s.shortcuts.filter((x) => x.id !== id) }));
      await shortcutsAgain();
    } catch (e) {
      toast(errorText(t, e));
    } finally {
      set((s) => ({ deletingShortcuts: s.deletingShortcuts.filter((d) => d !== id) }));
    }
  };
  const forget = toastUndo(t("shortcut.deleted"), () => {
    keepIt();
    set((s) => ({ deletingShortcuts: s.deletingShortcuts.filter((d) => d !== id) }));
  });
  const keepIt = afterToast(forget, () => void finish());
}

/** A new order (dragged): at once, then saved. */
export async function orderShortcuts(ids: string[]) {
  const t = get().t;
  const before = get().shortcuts;
  const byId = new Map(before.map((c) => [c.id, c]));
  set({ shortcuts: ids.map((id) => byId.get(id)).filter((c): c is Shortcut => Boolean(c)) });
  try {
    set({ shortcuts: await api.orderShortcuts(ids) });
    await keep(FILES.shortcuts, { shortcuts: get().shortcuts });
  } catch (e) {
    set({ shortcuts: before });
    toast(errorText(t, e));
  }
}

/** Two taps this close are one (a double click); and how long a shortcut is sent before it is said that it is. */
const DOUBLE_TAP_MS = 500;
const SLOW_MS = 400;
/** The shortcuts being sent, and when each was last tapped. */
const running = new Set<string>();
const tapped = new Map<string, number>();
/**
 * A tap on a shortcut. `open` (or a form it cannot fill completely): the form filled in. `save`: the capture is
 * sent at once, so what it counts shows at once (decided 2026-10-25), and its notice's Undo takes it out again.
 * Without a connection it goes through the offline queue, held back while its notice offers Undo; it survives
 * closing the app. Tapped twice at once, or again before the server answers, it is one (task 332).
 */
export async function runShortcut(sc: Shortcut) {
  used("shortcut");
  const t = get().t;
  const form = formOf(get().screens[sc.screen]);
  const fill = () => overPanel(() => openScreen(sc.screen, sc.values, sc.id));
  if (sc.mode === "open" || !form) return fill();
  if (!canSaveDirectly(form, sc.values, today(), get().settings.language)) {
    fill();
    toast(t("shortcut.incomplete"));
    return;
  }
  const saying = () => toast(t("shortcut.saving", { label: sc.label }));
  if (running.has(sc.id)) return saying();
  const now = performance.now();
  if (now - (tapped.get(sc.id) ?? Number.NEGATIVE_INFINITY) < DOUBLE_TAP_MS) return;
  tapped.set(sc.id, now);
  running.add(sc.id);
  const slow = setTimeout(saying, SLOW_MS);
  try {
    await saveShortcutCapture(sc, form, fill);
  } finally {
    clearTimeout(slow);
    running.delete(sc.id);
  }
}

async function saveShortcutCapture(sc: Shortcut, form: FormComponent, fill: () => void) {
  const t = get().t;
  const values = F.payload(form, filledValues(form, sc.values, today()), get().settings.language);
  const request = captureRequest(form.submit.action, values);
  const undo = { label: t("toast.undo"), run: () => void takeBack(request) };
  const { user } = get().settings;
  let tried = false;
  if (configured(get().settings)) {
    try {
      const r = await sendCapture(request);
      if (r.status === "ok") {
        afterCapture();
        toast(t("shortcut.logged", { label: sc.label }), undo);
        return;
      }
      if (r.status === "queued") return toast(t("submit.queuedServer"), undo);
      const error = r.message || t("form.check");
      const { panel, panelEdited } = get();
      // What is being typed in another form stays: this one is with the refused, to correct it after.
      if (panel && panelEdited)
        return keepRefused({ request, error, field_errors: r.field_errors ?? {} }, user);
      fill();
      toast(error);
      return;
    } catch (e) {
      // Without a connection: the queue below.
      if (!(e instanceof OfflineError)) return toast(errorText(t, e));
      tried = mayHaveArrived(e);
    }
  }
  const hold_until = Date.now() + DELETE_AFTER_MS;
  await waitHere({ request, hold_until, ...(tried ? { tried } : {}) }, user);
  const timer = setTimeout(() => void sync().catch(() => 0), DELETE_AFTER_MS + 100);
  toast(t("shortcut.saving", { label: sc.label }), {
    label: t("toast.undo"),
    run: () => {
      clearTimeout(timer);
      // Its notice may have been held until after it went.
      void takeBack(request);
    },
  });
}

// ---------- widgets of this computer (kept on the device too: they appear at login without network) ----------
export async function loadWidgets(): Promise<Widget[]> {
  const widgets = await api.widgets();
  await keep(FILES.widgets, { widgets });
  set({ widgets });
  hostRef.desktop?.setWidgets(widgets);
  return widgets;
}

/** What a widget of the day (task 325) has for its chart: the server takes it as one (`TODAY`, v1/service.ts). */
export const TODAY_WIDGET = "@today";
export async function addWidget(chartId: string) {
  const t = get().t;
  try {
    const added = await api.addWidget(chartId, "medium");
    set((s) => ({ widgets: putIn(s.widgets, added) }));
    await widgetsAgain();
    toast(t("widgets.added"));
  } catch (e) {
    toast(errorText(t, e));
  }
}

export async function removeWidget(id: string) {
  const t = get().t;
  const w = get().widgets.find((x) => x.id === id);
  try {
    await api.deleteWidget(id);
    set((s) => ({ widgets: s.widgets.filter((x) => x.id !== id) }));
    await widgetsAgain();
    const of = w && viewOf(w.chart_id);
    if (of) void store.remove(viewFile(of)).catch(() => undefined);
    // One whose view is gone cannot be put back: no «Deshacer» that the server would refuse.
    const ui = of && get().dataTypes?.find((x) => x.id === of.type)?.rowUi;
    const lost = !!of && !!get().dataTypes && !ui?.views.some((v) => v.id === of.view);
    if (w)
      toast(
        t("widgets.removed"),
        lost ? undefined : { label: t("toast.undo"), run: () => void addWidget(w.chart_id) },
      );
  } catch (e) {
    const undone = e instanceof OfflineError && !mayHaveArrived(e);
    toast(undone ? t("db.offline") : errorText(t, e));
  }
}

/** A new chart for a block of this page: the editor opens, and saving puts the chart in its place. */
export function newChartForPage(spec: ChartSpec, block: string) {
  const page = editing();
  if (!page) return;
  openEditor(spec, true);
  set({ chartForPage: { page: page.id, block } });
}
