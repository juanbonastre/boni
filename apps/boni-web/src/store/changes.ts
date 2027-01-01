/**
 * An open table or page learning of what changes elsewhere, asked every few seconds.
 */

import type { RowChanges } from "../core/agent.ts";
import { withoutRows } from "../core/places.ts";
import { type OnScreen, ScreenReads } from "../core/screenReads.ts";
import { shownIn } from "./catchUp.ts";
import { agent, configured, offlineCopy, pageRole, rowsChanged } from "./connection.ts";
import { readNames, readVersions, typingInCell, watched } from "./editing.ts";
import { withTyped } from "./kept.ts";
import { rowAgain } from "./sending.ts";
import { get, set, unsent, useStore } from "./state.ts";
import {
  dropRows,
  isBack,
  loadDataTypes,
  loadRows,
  readings,
  reloadTables,
  rowOf,
} from "./views.ts";

// ---------- an open table learns of what changes elsewhere (task 211, problem 22) ----------
/** How often an open table asks what changed; the server answers from its log, never reading the collection (A-15). */
const CHANGES_EVERY_MS = 4000;
/** What else on the screen is made of collections' rows (task 279), and what each was made of. */
const screenReads = new ScreenReads();
let screenParts = 0;
let changesTimer: ReturnType<typeof setInterval> | null = null;
let askingChanges = false;
let askChangesAgain = false;

/** Whether what is shown of a collection names an automation («Creado por»). */
const namesOne = (type: string) =>
  [get().rows[type], ...Object.values(get().tables).filter((t) => t.type === type)].some((t) =>
    Object.values(t?.columns ?? {}).some((c) => c.automations),
  );
/** A collection's rows on the screen, read again whole. */
function readAgain(type: string) {
  if (get().rows[type]) void loadRows(type);
  else reloadTables(type);
}

const askNow = () => void askChanges();
/** A turn wrote: asked at once, and one already on its way, from before it, is followed by another. */
export const askAfterTurn = () => {
  if (askingChanges) askChangesAgain = true;
  else askNow();
};

/**
 * A collection's rows are on the screen: while they are and the window is seen, what changed elsewhere is asked every
 * few seconds, and at once as the window comes back. The answer is how to stop (an effect's cleanup).
 */
export function watchRows(type: string): () => void {
  // Shown again: what changed since it was last asked comes at once (a page's table does not read its rows again).
  const again = !watched.has(type) && readVersions.has(type);
  watched.set(type, (watched.get(type) ?? 0) + 1);
  if (again) askNow();
  startAsking();
  return () => {
    const n = (watched.get(type) ?? 1) - 1;
    if (n > 0) watched.set(type, n);
    else watched.delete(type);
    stopAsking();
  };
}

function startAsking() {
  if (changesTimer) return;
  changesTimer = setInterval(askNow, CHANGES_EVERY_MS);
  document.addEventListener("visibilitychange", askNow);
  window.addEventListener("focus", askNow);
}
function stopAsking() {
  if (watched.size || screenParts || !changesTimer) return;
  clearInterval(changesTimer);
  changesTimer = null;
  document.removeEventListener("visibilitychange", askNow);
  window.removeEventListener("focus", askNow);
}

/**
 * Figures, charts, fed blocks or a list of what one counts are on the screen (core/screenReads.ts): what changes elsewhere in the
 * collections they are made of asks for them again, by the same question as the tables', and only for those it changes.
 * Not in a widget: it is always in sight, and the live connection tells it. The answer is how to stop.
 */
export function watchScreen(s: OnScreen): () => void {
  if (pageRole !== "main") return () => undefined;
  const off = screenReads.add(s);
  screenParts++;
  startAsking();
  return () => {
    off();
    screenParts--;
    stopAsking();
  };
}

/** What those are drawn in. */
const DRAWN = ".kpi, .data-blk-bars, .chart-card, .blk-shown, .rows-panel";
/** Some of their words are being selected: nothing changes under the selection, it comes once that is let go. */
export function selectingDrawn(): boolean {
  const s = document.getSelection();
  if (!s || s.isCollapsed) return false;
  return [s.anchorNode, s.focusNode].some(
    (n) => !!(n instanceof Element ? n : n?.parentElement)?.closest(DRAWN),
  );
}

/**
 * «Hoy» is on the screen: any change of the account's data asks for its list again (`changed`), since a day's items are
 * of many collections. What is asked every few seconds is the version alone, which reads nothing (A-15); a server from
 * before says none. The answer is how to stop.
 */
export function watchDay(changed: () => unknown): () => void {
  // A widget is told (`records`), by the one connection of the app.
  if (pageRole === "widget")
    return useStore.subscribe((s, was) => {
      if (s.recordsTick !== was.recordsTick || s.refreshTick !== was.refreshTick) changed();
    });
  let at: number | null = null;
  let asking = false;
  let on = true;
  const ask = async () => {
    if (asking || document.visibilityState === "hidden" || !configured(get().settings)) return;
    asking = true;
    const got = await agent.dataChanges([], Number.MAX_SAFE_INTEGER).catch(() => null);
    asking = false;
    if (!on || !got) return;
    if (at !== null && at !== got.version) changed();
    at = got.version;
  };
  void ask();
  const timer = setInterval(ask, CHANGES_EVERY_MS);
  return () => {
    on = false;
    clearInterval(timer);
  };
}

async function askChanges() {
  if (askingChanges || document.visibilityState === "hidden" || typingInCell()) return;
  if (!configured(get().settings)) return;
  // A server from before says no version, and Boni's own collections have none: nothing is asked for them.
  const types = [...watched.keys()].filter((x) => readVersions.has(x));
  const drawn = screenReads.since();
  if (!types.length && drawn === null) return;
  askingChanges = true;
  try {
    const since = Math.min(
      ...types.map((x) => readVersions.get(x) as number),
      ...(drawn === null ? [] : [drawn]),
    );
    const got = await agent.dataChanges(types, since);
    if (!got || typingInCell()) return;
    for (const type of types) if (watched.has(type)) readVersions.set(type, got.version);
    // An automation renamed changes no row: what names one is read again, its rows as they are.
    const { names } = got;
    const renamed =
      names === undefined ? [] : types.filter((x) => (readNames.get(x) ?? names) < names);
    if (names !== undefined)
      for (const type of types) if (watched.has(type)) readNames.set(type, names);
    screenReads.heard(got);
    if (!selectingDrawn()) screenReads.ask();
    if (drawn !== null) shownIn(got);
    if (got.full) {
      await loadDataTypes();
      for (const type of types) readAgain(type);
      const { side, view: v } = get();
      if (side) await rowAgain(side.type, side.id);
      else if (v.kind === "row" && v.type) await rowAgain(v.type, v.id);
      return;
    }
    if (
      Object.keys(got.touched ?? {}).length ||
      Object.values(got.types).some((c) => c.rows.length + c.gone.length)
    )
      offlineCopy.wake();
    for (const [type, c] of Object.entries(got.types))
      takeChanges(type, c, got.touched === undefined);
    // The row beside its table says what the table does; and one in full, or of another collection than the tables on
    // the screen, what changed in it elsewhere (task 334).
    const { side, view: v } = get();
    const c = side && got.types[side.type];
    const its = side && types.includes(side.type);
    if (
      side &&
      (its
        ? c?.gone.includes(side.id) || c?.rows.some((r) => r.id === side.id)
        : got.touched?.[side.type])
    )
      await rowAgain(side.type, side.id);
    else if (!side && v.kind === "row" && v.type && got.touched?.[v.type])
      await rowAgain(v.type, v.id);
    for (const type of renamed) if (namesOne(type)) readAgain(type);
  } catch {
    // No connection, or a server that failed: the next one asks for the same.
  } finally {
    askingChanges = false;
    if (askChangesAgain) {
      askChangesAgain = false;
      askNow();
    }
  }
}

/**
 * What changed in a collection put in its loaded rows; a page's tables of it are asked again, filtered there. `all`: a
 * server from before does not say what else is made of it, and the numbers and charts are all asked again.
 */
function takeChanges(type: string, c: RowChanges["types"][string], all: boolean) {
  // This tab's own writes come back too: it has them already.
  const news = c.rows.filter((r) => {
    const mine = rowOf(type, r.id);
    return !mine || mine.updated < r.updated;
  });
  // A row with something typed kept for it stays on the screen: the notice says where it is.
  const gone = c.gone.filter((id) => rowOf(type, id) && !unsent.some((w) => w.id === id));
  // Nor does a part of the collection still to come bring back what was deleted meanwhile.
  for (const id of c.gone) readings.get(type)?.gone.add(id);
  // Nor does its end take away one changed elsewhere, which moved to the front as the parts came.
  for (const r of news) {
    isBack(r.id);
    readings.get(type)?.written.add(r.id);
  }
  if (!news.length && !gone.length) return titlesCame(type, c.titles);
  const cur = get().rows[type];
  if (cur) {
    const by = new Map(withTyped(news).map((r) => [r.id, r]));
    const had = new Set(cur.rows.map((r) => r.id));
    set({
      rows: {
        ...get().rows,
        [type]: {
          ...cur,
          rows: [
            ...[...by.values()].filter((r) => !had.has(r.id)),
            ...cur.rows.map((r) => by.get(r.id) ?? r),
          ],
          titles: { ...cur.titles, ...c.titles },
          columns: { ...cur.columns, ...c.columns },
        },
      },
    });
  }
  if (gone.length) {
    dropRows(type, gone);
    set({ trail: withoutRows(get().trail, gone), ahead: withoutRows(get().ahead, gone) });
  }
  reloadTables(type);
  // The numbers and charts beside the table say the same as it.
  if (all) rowsChanged(type);
}

/**
 * The titles of what a collection's rows point to, changed with none of the rows: its tables say them (task 334). Only
 * of what they name: those of a part still to come arrive with it.
 */
function titlesCame(type: string, titles: Record<string, string>) {
  const over = (had: Record<string, string>) => {
    const news = Object.entries(titles).filter(([id, x]) => id in had && had[id] !== x);
    return news.length ? { ...had, ...Object.fromEntries(news) } : null;
  };
  const { rows, tables } = get();
  const cur = rows[type];
  const now = cur && over(cur.titles);
  if (now) set({ rows: { ...rows, [type]: { ...cur, titles: now } } });
  const its = Object.entries(tables).flatMap(([key, x]) => {
    const said = x.type === type ? over(x.titles) : null;
    return said ? [[key, { ...x, titles: said }] as const] : [];
  });
  if (its.length) set({ tables: { ...tables, ...Object.fromEntries(its) } });
}
