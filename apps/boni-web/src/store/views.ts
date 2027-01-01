/**
 * The collections, their views and the rows of each table: how they are read, kept and put in the state.
 */

import {
  type ControlBlock,
  type DatabaseFilter,
  type DatabaseView,
  type FilterItem,
  filterRulesOf,
  liveRules,
  MAX_VIEWS,
  type SavedView,
  SYS,
  tableRules,
} from "@boni/views";
import type { AiLevel, DataRow, DataType } from "../core/agent.ts";
import { ApiError, OfflineError } from "../core/api.ts";
import { asList } from "../core/listBox.ts";
import {
  newReading,
  overKept,
  partGot,
  type Reading,
  someMoved,
  whenWhole,
  withPart,
} from "../core/rowParts.ts";
import { overRow, type RowWrite, seenAs } from "../core/unsent.ts";
import { filterBack, movedTo } from "../core/viewColumns.ts";
import { above } from "./above.ts";
import { agent, isKept, offlineCopy, orOffline, setListsMissed, whyNot } from "./connection.ts";
import { cellLeft, openRowTakes, readAt, readVersions, watched, withQuicks } from "./editing.ts";
import { orKept, withTyped } from "./kept.ts";
import { formsIn } from "./lists.ts";
import { ACTIVE_VIEWS, era, get, hostRef, type PageTable, set, unsent, useStore } from "./state.ts";
import { sayLoaded, toast, toastUndo } from "./toasts.ts";

export async function loadDataTypes(): Promise<DataType[] | null> {
  // A collection's views changed here and not yet in the account stay as they are here (task 69).
  const withViews = (types: DataType[]) =>
    pendingViews.size
      ? types.map((x) => {
          const views = pendingViews.get(x.id);
          return views ? { ...x, rowUi: { ...x.rowUi, views } } : x;
        })
      : types;
  try {
    let fresh = await orKept(
      "types",
      (a) => a.dataTypes(),
      (kept) => !get().dataTypes && set({ dataTypes: withViews(kept) }),
    );
    // Boni's own records are not in the device's copy: those known here stay, and say themselves they cannot be read.
    if (isKept("types")) fresh = [...fresh, ...(get().dataTypes ?? []).filter((x) => x.system)];
    for (const type of viewsWere.keys()) if (!pendingViews.has(type)) viewsWere.delete(type);
    const dataTypes = withQuicks(withViews(fresh));
    set({ dataTypes });
    formsIn(dataTypes);
    sayLoaded("types", null);
    return dataTypes;
  } catch (e) {
    setListsMissed(true);
    if (!get().dataTypes) sayLoaded("types", e);
    return get().dataTypes;
  }
}
above.loadDataTypes = loadDataTypes;

// ---------- a collection's views (task 69; decided 2026-11-05: Notion's views as tabs, with «+») ----------
/** The first view of a collection that keeps none yet: its table, or what its page gives (`first`). */
const FIRST_VIEW = "v_inicio";
const saveTimers = new Map<string, ReturnType<typeof setTimeout>>();
const pendingViews = new Map<string, SavedView[]>();
/** What those were made from: the views as the account had them, for it to keep what another tab changed since. */
const viewsWere = new Map<string, SavedView[]>();
const putViews = (type: string, views: SavedView[]) =>
  set({
    dataTypes:
      get().dataTypes?.map((x) => (x.id === type ? { ...x, rowUi: { ...x.rowUi, views } } : x)) ??
      null,
  });
/**
 * A collection's views as they are now (`was`: before the change): here at once, in the account a moment later (one
 * request for a burst), which answers with them and those of other tabs (problem 89).
 */
export function keepViews(type: string, was: SavedView[], views: SavedView[]) {
  putViews(type, views);
  if (!viewsWere.has(type)) viewsWere.set(type, was);
  pendingViews.set(type, views);
  clearTimeout(saveTimers.get(type));
  saveTimers.set(
    type,
    setTimeout(() => void sendViews(type), 300),
  );
}
const sendingViews = new Set<string>();
/**
 * One request at a time: the next one goes from what this one took, or a filter put on and taken off while it was on
 * its way would come back as if another tab had put it.
 */
async function sendViews(type: string): Promise<void> {
  const views = pendingViews.get(type);
  if (!views || sendingViews.has(type)) return;
  sendingViews.add(type);
  let more = false;
  try {
    const now = await agent.setRowUi(type, { views, was: viewsWere.get(type) ?? views });
    more = pendingViews.get(type) !== views;
    if (more) viewsWere.set(type, views);
    else {
      viewsWere.delete(type);
      if (now.length) putViews(type, now);
    }
  } catch (e) {
    // The next change goes from where these were made.
    more = pendingViews.get(type) !== views;
    toast(whyNot(e, "own"));
  }
  sendingViews.delete(type);
  if (more) return sendViews(type);
  pendingViews.delete(type);
}
/** Opens one of a collection's views on this device. */
export function chooseView(type: string, id: string) {
  const activeViews = { ...get().activeViews, [type]: id };
  set({ activeViews });
  try {
    localStorage.setItem(ACTIVE_VIEWS, JSON.stringify(activeViews));
  } catch {}
}
/** A view changed (its layout, filter, sort, columns…): kept with its id and its name, or the one given. */
export function changeView(
  type: string,
  views: SavedView[],
  id: string,
  v: DatabaseView,
  name?: string,
) {
  keepViews(
    type,
    views,
    views.map((x) => (x.id === id ? { ...v, id: x.id, name: name ?? x.name } : x)),
  );
}
const tooManyViews = () => toast(get().t("db.view.tooMany", { n: MAX_VIEWS }));
const newViewId = () => `v_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
/** «+»: a new view with this layout, named by it, opened. */
export function addView(type: string, views: SavedView[], view: DatabaseView, name: string) {
  if (views.length >= MAX_VIEWS) return tooManyViews();
  const id = newViewId();
  keepViews(type, views, [...views, { ...view, id, name }]);
  chooseView(type, id);
}
export function renameView(type: string, views: SavedView[], id: string, name: string) {
  const n = name.trim().slice(0, 60);
  if (n && n !== views.find((x) => x.id === id)?.name)
    keepViews(
      type,
      views,
      views.map((x) => (x.id === id ? { ...x, name: n } : x)),
    );
}
export function duplicateView(type: string, views: SavedView[], id: string, name: string) {
  const v = views.find((x) => x.id === id);
  if (!v) return;
  if (views.length >= MAX_VIEWS) return tooManyViews();
  const copy = { ...v, id: newViewId(), name };
  const at = views.indexOf(v) + 1;
  keepViews(type, views, [...views.slice(0, at), copy, ...views.slice(at)]);
  chooseView(type, copy.id);
}
/**
 * A collection's views for its page (task 69): those kept or its first, the one open, and what the head's tabs do. The
 * first one is named after its layout; a new one too; a copy says it is one.
 */
export function useViews(
  type: string,
  first: DatabaseView,
  /** More views a collection starts with besides the first («Automatizaciones»: its «Mapa»), each with its name. */
  more: readonly { view: DatabaseView; name: string }[] = [],
  /** A layout's name where the collection says it its own way («Automatizaciones»: the diagram is its «Mapa»). */
  layoutName?: (layout: DatabaseView["layout"]) => string | undefined,
) {
  const t = useStore((s) => s.t);
  const nameOf = (l: DatabaseView["layout"]) => layoutName?.(l) ?? t(`db.layouts.${l}`);
  const kept = useStore((s) => s.dataTypes?.find((x) => x.id === type)?.rowUi.views);
  const chosen = useStore((s) => s.activeViews[type]);
  const views: SavedView[] = kept?.length
    ? kept
    : [
        { ...first, id: FIRST_VIEW, name: nameOf(first.layout) },
        ...more.map((m, i) => ({ ...m.view, id: `${FIRST_VIEW}${i + 1}`, name: m.name })),
      ];
  const active = views.find((v) => v.id === chosen) ?? (views[0] as SavedView);
  return {
    view: active as DatabaseView,
    // A view still named after its layout takes the new one's name with it (Notion's).
    onView: (v: DatabaseView, name?: string) => {
      changeView(
        type,
        views,
        active.id,
        v,
        v.layout !== active.layout && active.name === nameOf(active.layout)
          ? (name ?? nameOf(v.layout))
          : undefined,
      );
      if (ruleGone(active.filter, v.filter)) filterGone(type, active.id, active.filter, v.filter);
    },
    control: {
      list: views,
      active: active.id,
      onSwitch: (id: string) => chooseView(type, id),
      onAdd: (view: DatabaseView, name?: string) => {
        const def = get().dataTypes?.find((x) => x.id === type);
        addView(type, views, asList(def, view), name ?? nameOf(view.layout));
      },
      onRename: (id: string, name: string) => renameView(type, views, id, name),
      onDuplicate: (id: string) =>
        duplicateView(
          type,
          views,
          id,
          t("db.view.copyOf", { name: views.find((v) => v.id === id)?.name ?? "" }),
        ),
      onDelete: (id: string) => deleteView(type, views, id, active.id),
      onMove: (id: string, to: string) => moveView(type, views, id, to),
    },
  };
}

/**
 * A rule that filtered was taken off: one waiting for its value is nothing to bring back, and one changed (another
 * field, its value emptied to write another) is still there.
 */
export const ruleGone = (was: readonly FilterItem[] = [], left: readonly FilterItem[] = []) =>
  filterRulesOf(left).length < filterRulesOf(was).length &&
  filterRulesOf(liveRules(left)).length < filterRulesOf(liveRules(was)).length;
/** A view's filter, or a rule of it, taken off: «Deshacer» or Ctrl+Z puts it back in the view as it is by then. */
function filterGone(type: string, id: string, was?: FilterItem[], left?: FilterItem[]) {
  toastUndo(get().t("db.filterGone"), () => {
    const views = get().dataTypes?.find((x) => x.id === type)?.rowUi.views ?? [];
    const v = views.find((x) => x.id === id);
    if (v) changeView(type, views, id, { ...v, filter: filterBack(was, left, v.filter) });
  });
}

/** A view put in the place of another, the rest in their order (task 219); it stays the one open if it was. */
export function moveView(type: string, views: SavedView[], id: string, to: string) {
  const next = movedTo(views, id, to);
  if (next !== views) keepViews(type, views, next);
}

/**
 * A view gone (never the last one); if it was the one open, its neighbour opens. «Deshacer» puts it back where it was,
 * with its filter, its order and its columns, among the views as they are by then (task 219).
 */
export function deleteView(type: string, views: SavedView[], id: string, open: string) {
  const at = views.findIndex((x) => x.id === id);
  const gone = views[at];
  if (views.length <= 1 || !gone) return;
  const rest = views.filter((x) => x.id !== id);
  keepViews(type, views, rest);
  if (open === id) chooseView(type, (rest[Math.max(0, at - 1)] as SavedView).id);
  toastUndo(get().t("db.view.deleted", { name: gone.name }), () => {
    const now = get().dataTypes?.find((x) => x.id === type)?.rowUi.views ?? rest;
    if (now.some((x) => x.id === id)) return;
    if (now.length >= MAX_VIEWS) return tooManyViews();
    keepViews(type, now, [...now.slice(0, at), gone, ...now.slice(at)]);
    chooseView(type, id);
  });
}

/**
 * How much the models may see of a collection, the owner's choice (at once here, then on the server). A private one
 * is lowered only with `unlock`, which only the collection's own page sends, after he confirms.
 */
export async function changeProtection(
  type: string,
  /** Null: none of its own, as the rest or the collection it is in. */
  to: AiLevel | null,
  unlock = false,
  undoable = true,
) {
  const before = get().dataTypes;
  const one = before?.find((x) => x.id === type);
  const was = one?.level;
  const level = to ?? one?.rest ?? "visible";
  const put = (l: AiLevel, own: AiLevel | null | undefined) =>
    set({
      dataTypes:
        get().dataTypes?.map((x) =>
          x.id === type ? { ...x, level: l, ...(own !== undefined ? { own } : {}) } : x,
        ) ?? null,
    });
  put(level, to);
  try {
    await agent.setProtection(type, to, unlock);
    // Those inside follow it, and one inside another may stay more closed than was asked.
    void loadDataTypes();
    if (get().rows[SYS.data.id]) void loadRows(SYS.data.id);
    // Only from its notice, never by Ctrl+Z. Private, not even there: that is undone on its own page (A-04).
    if (was && was !== level && undoable) {
      const name = before?.find((x) => x.id === type)?.name ?? "";
      const said = { name, level: get().t(`ai.level.${level}`) };
      if (level === "private") toast(get().t("protect.changed.private", said));
      else
        toast(get().t("protect.changed", said), {
          label: get().t("toast.undo"),
          // One that had none of its own goes back to follow the rest, not to a level it did not have.
          run: () =>
            void changeProtection(type, one?.own === undefined ? was : one.own, false, false),
        });
    }
    return true;
  } catch (e) {
    if (was) put(was, one?.own);
    toast(
      e instanceof ApiError && e.code === "locked" ? get().t("protect.locked") : whyNot(e, "own"),
    );
    return false;
  }
}

/** Saves a rule of a collection's protection (or removes it), then reads the collections again. */
export async function saveRule(
  type: string,
  rule: { id?: string; filter: DatabaseFilter[]; level: AiLevel } | { id: string; remove: true },
  unlock = false,
) {
  try {
    if ("remove" in rule) await agent.removeRule(rule.id, unlock);
    else await agent.saveRule(type, rule, unlock);
    await loadDataTypes();
    return true;
  } catch (e) {
    toast(
      e instanceof ApiError && e.code === "locked" ? get().t("protect.locked") : whyNot(e, "own"),
    );
    return false;
  }
}

/** The collections a table shows: read whole, part by part. Elsewhere (the phone's lists) the first part is enough. */
const readWhole = new Set<string>();
/** The reading of each collection under way or stopped halfway; a newer one takes its place. */
export const readings = new Map<string, Reading>();
/** The rows of a collection's first part, as the server gives them. */
export const FIRST_PART = 2000;
/** So many parts after the first (10,000 rows with it); past them, «Cargar el resto» brings as many more (A-15). */
const PARTS = 4;

/** A collection's rows: resolved with the first part here. `whole`, and from then on, the rest come behind it. */
export async function loadRows(type: string, whole = false) {
  if (whole) readWhole.add(type);
  const mine = era;
  const was = readings.get(type);
  const reading = newReading(get().rows[type]?.rows);
  // Asked again with what this device keeps still on the screen: it goes on being that, with what was done in it.
  if (was?.kept !== undefined && get().rows[type]) {
    reading.kept = was.kept;
    for (const id of was.written) reading.written.add(id);
    for (const id of was.gone) reading.gone.add(id);
  }
  readings.set(type, reading);
  /** Shown from what this device keeps while the server's came (DT-52). */
  let meanwhile = reading.kept !== undefined;
  try {
    const { version, names, total, next, ...got } = await orKept(
      `rows:${type}`,
      (a) => a.dataRows(type),
      ({ version, names: _names, total, next, ...kept }) => {
        // Never older than what this window has seen of it.
        const seen = readVersions.get(type) ?? 0;
        if (get().rows[type] || readings.get(type) !== reading || seen > (version ?? 0)) return;
        const all = withTyped(kept.rows, type);
        const rows = readWhole.has(type) ? all : all.slice(0, FIRST_PART);
        for (const r of rows) reading.before.add(r.id);
        reading.kept = all.length;
        const n = all.length - rows.length;
        const left = n ? { n, next: null, loading: true } : undefined;
        meanwhile = true;
        set({ rows: { ...get().rows, [type]: { ...kept, rows, left } } });
        sayLoaded(`rows:${type}`, null);
      },
    );
    if (meanwhile) await cellLeft();
    // The rows here were read after the copy was last brought: they stay.
    if (
      isKept(`rows:${type}`) &&
      was &&
      get().rows[type] &&
      (readVersions.get(type) ?? 0) > (version ?? 0)
    )
      return void (readings.get(type) === reading && readings.set(type, was));
    const r = { ...got, rows: withTyped(got.rows, type) };
    partGot(r.rows, reading);
    // Asked again meanwhile: that answer is the one that counts.
    if (readings.get(type) !== reading) return;
    // What changes while the other parts come is asked for from this one on.
    readAt(type, version, names);
    const more = next !== null && readWhole.has(type);
    if (meanwhile) reading.kept = total;
    // Rows that were here and are not in this part stay while the rest come: a table never shrinks and grows again.
    const here = more || meanwhile ? get().rows[type] : undefined;
    const rows =
      meanwhile && !more
        ? overKept(here?.rows ?? [], r.rows, reading)
        : withPart(here?.rows ?? [], r.rows, reading);
    const titles = { ...here?.titles, ...r.titles };
    const columns = { ...here?.columns, ...r.columns };
    const left = next ? { n: Math.max(0, total - rows.length), next, loading: more } : undefined;
    set({ rows: { ...get().rows, [type]: { ...r, rows, titles, columns, left } } });
    sayLoaded(`rows:${type}`, null);
    if (more) void loadRest(type);
    else reading.kept = undefined;
  } catch (e) {
    // The server is there and does not give them: what this device kept is not what there is.
    if (meanwhile) await cellLeft();
    if (mine !== era) return;
    if (meanwhile && readings.get(type) === reading) {
      const { [type]: _, ...rest } = get().rows;
      set({ rows: rest });
    }
    // The rows it had stay, and what was missing of them can still be asked for.
    const cur = get().rows[type];
    if (was && cur?.left && readings.get(type) === reading) {
      readings.set(type, was);
      set({ rows: { ...get().rows, [type]: { ...cur, left: { ...cur.left, loading: false } } } });
    }
    if (!cur) sayLoaded(`rows:${type}`, e);
    // With nothing of it here, its table says it in its place (task 220).
    if (cur || !watched.has(type)) toast(orOffline("db.loadError"));
  }
  // A page's tables of the collection are asked again too (a proposal accepted, an Undo, a column copied).
  reloadTables(type);
}

/** The rows of a collection that are not here yet, part by part; stopped (no connection), it goes on from there. */
export async function loadRest(type: string) {
  const reading = readings.get(type);
  const left = get().rows[type]?.left;
  if (!reading || !left?.next) return;
  // Asked for once, it is kept whole: read again on the way back to it, a list never shrinks to its first part.
  readWhole.add(type);
  let next: string | null = left.next;
  // The parts not put on the screen yet: read again with every row here, they go at once at the end, since each one
  // paints the whole table again.
  let kept: Awaited<ReturnType<typeof agent.dataRows>>[] = [];
  const put = (how: "loading" | "stopped" | "whole") => {
    const cur = get().rows[type];
    if (!cur || readings.get(type) !== reading) return;
    const now = { ...cur, titles: { ...cur.titles }, columns: { ...cur.columns } };
    let total = reading.kept ?? cur.rows.length + (cur.left?.n ?? 0);
    for (const r of kept) {
      now.rows = withPart(now.rows, withTyped(r.rows), reading);
      Object.assign(now.titles, r.titles);
      Object.assign(now.columns, r.columns);
      total = r.total;
    }
    kept = [];
    // Those of the device's copy that no part brought may not be there any more: they count as missing (DT-52).
    if (how === "whole" || (how === "stopped" && reading.kept !== undefined))
      now.rows = whenWhole(now.rows, reading);
    // What is here from now on is the server's.
    if (how !== "loading") reading.kept = undefined;
    const n = Math.max(0, total - now.rows.length);
    now.left = how === "whole" ? undefined : { n, next, loading: how === "loading" };
    set({ rows: { ...get().rows, [type]: now } });
  };
  const ask = async (after?: string) => {
    const r = await agent.dataRows(type, after);
    partGot(r.rows, reading);
    kept.push(r);
    return r;
  };
  if (!left.loading) put("loading");
  try {
    for (let i = 1; next && i <= PARTS; i++) {
      const r = await ask(next);
      if (readings.get(type) !== reading) return;
      // A row changed elsewhere while they came is now among the first: they are read once more.
      if (!r.next && someMoved(reading, r.total)) await ask();
      next = r.next;
      if (next && left.n && i < PARTS) put("loading");
    }
    if (reading.kept !== undefined) await cellLeft();
    put(next ? "stopped" : "whole");
  } catch {
    // What is here stays, and the table says how many are missing, with «Cargar el resto».
    if (reading.kept !== undefined) await cellLeft();
    put("stopped");
  }
}

/** What a page's table asks: its collection and its rules as they filter now (the page's values in them). */
export const tableAsk = (
  source: string,
  filter: readonly FilterItem[] | undefined,
  controls: readonly ControlBlock[],
) => JSON.stringify([source, tableRules(filter, controls)]);

/** What was written and deleted here in a page's table since it shows what this device keeps (DT-52), by the table. */
export const tableReadings = new Map<string, Reading>();
const tablesOf = (type: string) =>
  [...tableReadings].flatMap(([key, r]) => (get().tables[key]?.type === type ? [r] : []));

export const putTable = (key: string, next: PageTable | ((t: PageTable) => PageTable)) => {
  const cur = get().tables[key];
  const t = typeof next === "function" ? (cur ? next(cur) : null) : next;
  if (t) set({ tables: { ...get().tables, [key]: t } });
};

/**
 * A page's table's rows, asked to the server with its rules and what the page's controls hold (it filters every
 * record of the collection, never the app: A-15). Asked again only when what it asks changes; while it does, the
 * rows it had stay, said as waiting (I-15). An answer to an older ask is dropped.
 */
export async function loadTableRows(
  key: string,
  source: string,
  filter: readonly FilterItem[] | undefined,
  controls: readonly ControlBlock[],
  again = false,
) {
  const ask = tableAsk(source, filter, controls);
  const cur = get().tables[key];
  if (cur?.ask === ask && !again) return;
  putTable(key, {
    ...(cur ?? { rows: [], titles: {}, ghosts: [], columns: {}, total: 0, got: false }),
    type: source,
    ask,
    filter: filter ?? [],
    controls,
    added: cur?.ask === ask ? cur.added : undefined,
    loading: true,
  } as PageTable);
  try {
    const { version, names, ...got } = await orKept(
      `table:${key}`,
      (a) => a.tableRows({ id: key, source, filter: filter ?? [] }, controls),
      ({ version, names: _names, ...kept }) => {
        const t = get().tables[key];
        if (!t || t.ask !== ask || t.got || (readVersions.get(source) ?? 0) > (version ?? 0))
          return;
        const rows = withTyped(kept.rows);
        tableReadings.set(key, newReading(rows));
        putTable(key, { ...t, ...kept, rows, got: true });
        sayLoaded(`table:${key}`, null);
      },
    );
    const since = tableReadings.get(key);
    if (since) await cellLeft();
    readAt(source, version, names);
    const r = { ...got, rows: withTyped(got.rows) };
    const missing = got.total - got.rows.length;
    const left = missing > 0 ? { n: missing, next: null, loading: false } : undefined;
    putTable(key, (t) => {
      if (t.ask !== ask) return t;
      if (since) r.rows = overKept(t.rows, r.rows, since);
      const kept = t.rows.filter(
        (x) => t.added?.includes(x.id) && !r.rows.some((y) => y.id === x.id),
      );
      return { ...t, ...r, left, rows: [...kept, ...r.rows], loading: false, got: true };
    });
    sayLoaded(`table:${key}`, null);
    if (get().tables[key]?.ask === ask) tableReadings.delete(key);
  } catch (e) {
    // The server is there and does not give them: what this device kept is not what there is (DT-52).
    if (tableReadings.has(key)) await cellLeft();
    const kept = get().tables[key]?.ask === ask && tableReadings.delete(key);
    putTable(key, (t) =>
      t.ask === ask ? { ...t, loading: false, ...(kept ? { rows: [], got: false } : {}) } : t,
    );
    if (get().tables[key]?.got) toast(orOffline("db.loadError"));
    else sayLoaded(`table:${key}`, e);
  }
}

/** Every page's table of a collection asked again, as it asked last. */
export function reloadTables(type: string) {
  for (const [key, t] of Object.entries(get().tables))
    if (t.type === type) void loadTableRows(key, t.type, t.filter, t.controls, true);
}

/** A row of a collection, from its loaded rows or a page's table that has it. */
export const rowOf = (type: string, id: string): DataRow | undefined =>
  get().rows[type]?.rows.find((r) => r.id === id) ??
  Object.values(get().tables)
    .find((t) => t.type === type && t.rows.some((r) => r.id === id))
    ?.rows.find((r) => r.id === id);

/** The collection of a row that is open or loaded here; undefined, not known. */
/** What was written in a row shown in `type`, with its columns as they are on the screen. */
export const asSeen = (type: string, w: RowWrite) =>
  seenAs(
    w,
    get().dataTypes?.find((x) => x.id === type),
  );
export const typeOfRow = (id: string): string | undefined => {
  const { row, rows, tables } = get();
  const open = row?.id === id ? row.type : undefined;
  return (
    open ??
    Object.keys(rows).find((type) => rows[type]?.rows.some((r) => r.id === id)) ??
    Object.values(tables).find((t) => t.rows.some((r) => r.id === id))?.type
  );
};

/** Rows gone from a collection: out of its loaded rows and of every page's table of it. */
export const dropRows = (type: string, gone: readonly string[]) => {
  for (const id of gone) for (const r of [readings.get(type), ...tablesOf(type)]) r?.gone.add(id);
  const now = get().rows[type];
  const tables = Object.fromEntries(
    Object.entries(get().tables).map(([k, t]) =>
      t.type === type ? [k, { ...t, rows: t.rows.filter((r) => !gone.includes(r.id)) }] : [k, t],
    ),
  );
  set({
    tables,
    ...(now
      ? {
          rows: {
            ...get().rows,
            [type]: { ...now, rows: now.rows.filter((r) => !gone.includes(r.id)) },
          },
        }
      : {}),
  });
};

/** Back from the trash: an answer on its way that has it is right. */
export const isBack = (id: string) => {
  for (const r of [...readings.values(), ...tableReadings.values()]) r.gone.delete(id);
};

export const putRow = (type: string, row: DataRow) => {
  isBack(row.id);
  for (const r of [readings.get(type), ...tablesOf(type)]) r?.written.add(row.id);
  // A page's table of the collection takes it too: a new row first; the table's rules, read in the app over what
  // it holds, leave out one that does not match (as before, with the rows of the whole collection).
  const put = (rows: DataRow[]) =>
    rows.some((r) => r.id === row.id)
      ? rows.map((r) => (r.id === row.id ? row : r))
      : [row, ...rows];
  const tables = Object.fromEntries(
    Object.entries(get().tables).map(([k, t]) =>
      t.type === type ? [k, { ...t, rows: put(t.rows) }] : [k, t],
    ),
  );
  const cur = get().rows[type];
  set({
    tables,
    ...(cur ? { rows: { ...get().rows, [type]: { ...cur, rows: put(cur.rows) } } } : {}),
  });
};

/**
 * Boni's own records (calls to models, its activity): read only, so nothing here changes or opens them. «Mis datos»
 * is the one Boni's collection a person changes (its rows are his collections and pages).
 */
export const readOnly = (type: string) => {
  const def = get().dataTypes?.find((x) => x.id === type);
  return def?.system === true && !def.editable;
};
export const MY_DATA = SYS.data.id;
/** Boni's own collections a person changes: their rows are what they stand for (a collection, a page, a flow). */
export const OWN = (type: string) => type === MY_DATA || type === SYS.automations.id;
/** Why a change in «Mis datos» was refused, in words; the general one for the rest. */
export const myDataError = (e: unknown) => whyNot(e, "own");

/** `null` for what the server says is not there; any other failure is thrown: it says nothing of the thing (problem 164). */
const orGone = (e: unknown): null => {
  if (e instanceof ApiError && e.status === 404) return null;
  throw e;
};
/**
 * The file a row holds (a file block names the row): its bytes' hash and its name; null when it is gone. When it could
 * not be asked, it throws.
 */
export async function fileOfRow(id: string): Promise<{ sha: string; name: string } | null> {
  const row = await agent.dataRow(id).catch(orGone);
  if (!row?.type) return null;
  if (!get().dataTypes && !(await loadDataTypes())) throw new OfflineError("the collections");
  const def = get().dataTypes?.find((x) => x.id === row.type);
  const field = def?.fields.find((f) => f.type === "file");
  const sha = field ? row.values[field.id] : undefined;
  if (typeof sha !== "string") return null;
  const title = def ? row.values[def.titleField] : undefined;
  return { sha, name: typeof title === "string" ? title : "" };
}
/** An image of the user's to paint in a note's text (a data: address); null when it cannot be shown in place. */
export const fileInline = (sha: string) => agent.fileInline(sha).catch(orGone);

/** An attachment of a row, opened where the host can (the desktop app: with the system's app). */
export async function openFile(sha256: string, name: string) {
  const r = (await hostRef.openFile?.(sha256, name)) ?? "error";
  if (r === "shown") toast(get().t("db.fileShown"));
  else if (r !== "opened") toast(get().t(r === "offline" ? "db.fileOffline" : "db.fileError"));
}

/** A record's title for a filter that names it, when its collection's rows are not on the screen. */
export async function loadRecordTitle(id: string, again = false) {
  const s = get();
  if (
    !again &&
    (s.recordTitles[id] || Object.values(s.rows).some((r) => r.rows.some((x) => x.id === id)))
  )
    return;
  const row = await orKept(`title:${id}`, (a) => a.dataRow(id)).catch(() => null);
  const field = get().dataTypes?.find((d) => d.id === row?.type)?.titleField;
  const title = field && row?.values[field];
  if (typeof title === "string" && title)
    set((now) => ({ recordTitles: { ...now.recordTitles, [id]: title } }));
}

/** Whether rows of `type` are made and deleted here also without network: his own collections, on a device with a copy. */
export const keepsRows = (type: string) =>
  !OWN(type) &&
  offlineCopy.makes() &&
  !!hostRef.changeMade &&
  get().dataTypes?.some((x) => x.id === type && !x.system) === true;

/** Row `now` of the server's wherever it is on the screen, with what is still on its way over it. */
export function rowEverywhere(now: DataRow, fields: readonly string[]) {
  const row = overRow(now, unsent);
  for (const type of new Set([
    ...Object.keys(get().rows),
    ...Object.values(get().tables).map((t) => t.type),
  ])) {
    const here = rowOf(type, row.id);
    if (here) putRow(type, here.type ? { ...row, type: here.type } : row);
  }
  openRowTakes(row.id, Object.fromEntries(fields.map((f) => [f, row.values[f] ?? null])));
}
