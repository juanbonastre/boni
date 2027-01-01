/**
 * A row: opening it, alone or beside its table, and changing its values, its properties and its look.
 */

import {
  automationRowTarget,
  dataRowTarget,
  readMarkdown,
  runRowTarget,
  type SavedView,
  SYS,
  textMark,
  writeMarkdown,
} from "@boni/views";
import {
  changedIn,
  type DataField,
  type DataRow,
  type DataValue,
  fieldEditable,
  isGone,
  isPurged,
  type Offered,
  type Page,
  type Related,
} from "../core/agent.ts";
import { ApiError, NotHereError } from "../core/api.ts";
import { deviceZone } from "../core/clock.ts";
import type { NewRow } from "../core/made.ts";
import { mergeNote } from "../core/noteMerge.ts";
import { same } from "../core/pageMerge.ts";
import { leftPlace } from "../core/places.ts";
import { addStep } from "../core/steps.ts";
import { lateWrite, merged, overRow, type RowWrite, rowWrite } from "../core/unsent.ts";
import { withItsEnd, withTheirEnds } from "../core/when.ts";
import type { CopyState } from "../offline/keep.ts";
import { above } from "./above.ts";
import { showAway, showChanged } from "./behind.ts";
import { writingIn } from "./catchUp.ts";
import {
  afterMyData,
  columnError,
  loadTree,
  openCollection,
  showAutomation,
  showRun,
} from "./collections.ts";
import {
  agent,
  isKept,
  keptAgent,
  offlineCopy,
  onPhone,
  orOffline,
  reach,
  refresh,
  rowsChanged,
  sayFromCopy,
  screenOf,
  unreached,
  whyNot,
} from "./connection.ts";
import {
  blockId,
  bodiesPending,
  bodySends,
  cellLeft,
  docSlot,
  forgetHistory,
  heldBack,
  mainDoc,
  openedRow,
  openRowTakes,
  patchOpenRow,
  rowReads,
  rowSeen,
  rowSources,
  seenRow,
  typingInCell,
  typingInText,
  withoutPut,
} from "./editing.ts";
import { joinNote, openNote } from "./joined.ts";
import { keepUnsent, madeHere, noteIs, noteMade, orKept, setUnreachable } from "./kept.ts";
import { keep, loadPages } from "./lists.ts";
import { flushPage, leaveRow, openPage, setPageBlocks } from "./pages.ts";
import { forgetRecent, noteRecent } from "./recent.ts";
import { askRelated } from "./related.ts";
import {
  arrived,
  backAgain,
  closePanel,
  flushRowBody,
  holdColumns,
  holdNot,
  leaving,
  picked,
  rowAgain,
  rowAsked,
  sendWrite,
} from "./sending.ts";
import {
  aloneHere,
  askSeries,
  asksSeries,
  dayOpened,
  repeatsHere,
  rowToAsk,
  sendSeries,
  seriesNot,
  seriesShown,
  setOnlyThat,
} from "./series.ts";
import {
  era,
  errorText,
  FILES,
  FRESH_PANEL,
  get,
  type Held,
  type HistoryMarks,
  hostRef,
  mainWindow,
  replyType,
  type SeriesHere,
  type State,
  set,
  setUnsent,
  unsent,
  useStore,
  type View,
} from "./state.ts";
import {
  dismissToast,
  placeNow,
  sayLoaded,
  setUndos,
  toast,
  toastSeq,
  toastUndo,
  undos,
} from "./toasts.ts";
import { loadTrash } from "./trash.ts";
import {
  asSeen,
  changeProtection,
  dropRows,
  loadDataTypes,
  loadRecordTitle,
  loadRows,
  loadTableRows,
  MY_DATA,
  myDataError,
  OWN,
  putRow,
  readOnly,
  rowEverywhere,
  rowOf,
} from "./views.ts";

/**
 * The phone's job brought the copy further with this page behind (docs/datos.md DT-51): what is on the screen, read
 * hours ago, is read again. With no network that is the copy's, and nothing older than it is taken for what there is.
 */
export async function screenAgain({ types }: CopyState) {
  const mine = era;
  await cellLeft();
  if (mine !== era) return;
  const here = (type: string) => types[type]?.whole === true;
  const { rows, tables, side, view: v } = get();
  const open = side ?? (v.kind === "row" ? v : null);
  await Promise.all([
    loadPages(),
    loadTree(),
    loadDataTypes(),
    // Each asks its collection's tables again too.
    ...Object.keys(rows)
      .filter(here)
      .map((type) => loadRows(type)),
    ...Object.entries(tables)
      .filter(([, t]) => here(t.type) && !rows[t.type])
      .map(([key, t]) => loadTableRows(key, t.type, t.filter, t.controls, true)),
    v.kind === "page" ? openPage(v.id, v) : null,
    open?.type ? rowFromCopy(open.type, open.id) : null,
  ]);
  if (mine === era) refresh();
}
above.screenAgain = screenAgain;

/** The open row as the copy has it now, when that is newer than what is on the screen. */
async function rowFromCopy(type: string, id: string) {
  const asked = rowAsked(id);
  const got = await keptAgent.dataRow(id).catch(() => null);
  const at = offlineCopy.lastAt;
  if (!got || got.updated <= (openedRow(id)?.updated ?? 0)) return;
  await rowCame(type, id, got, asked, true);
  if (get().lost && openedRow(id)) sayFromCopy(`row:${id}`, at);
}

/** The server answers again: everything that was shown from the copy is read from it. */
export function copyReadAgain() {
  const kept = Object.keys(get().fromCopy);
  if (!kept.length) {
    // Nothing is read from the copy with the server there: the memory it took goes.
    if (!get().findOpen) offlineCopy.reader.forget();
    return;
  }
  let numbers = false;
  for (const what of kept) {
    const cut = what.indexOf(":");
    const [kind, id] = cut < 0 ? [what, ""] : [what.slice(0, cut), what.slice(cut + 1)];
    const { view: v, side, tables } = get();
    if (kind === "pages") void loadPages();
    else if (kind === "tree") void loadTree();
    else if (kind === "types") void loadDataTypes();
    else if (kind === "rows") void loadRows(id);
    else if (kind === "table" && tables[id]) {
      const { type, filter, controls } = tables[id];
      void loadTableRows(id, type, filter, controls, true);
    } else if (kind === "page" && v.kind === "page" && v.id === id) void openPage(id, v);
    else if (kind === "row" && (side?.id === id || (v.kind === "row" && v.id === id))) {
      const type = side?.id === id ? side.type : v.kind === "row" ? v.type : "";
      if (type) void rowAgain(type, id);
    } else if (kind === "related" && (side?.id === id || (v.kind === "row" && v.id === id)))
      void askRelated(id);
    else if (kind === "title") void loadRecordTitle(id, true);
    // Each says itself that it is the server's again, and leaves with what shows it.
    else if (kind === "blocks") numbers = true;
    else sayFromCopy(what, null);
  }
  if (numbers) refresh();
}
above.copyReadAgain = copyReadAgain;

/** «Reintentar» on what is shown from the copy: whether the server is there, and what is on the screen again. */
export function askAgain() {
  if (get().lost) reach.check();
  else copyReadAgain();
}

/**
 * A record a reply points to (its type by name or key, its id; decided 2026-11-02): a mail opens as a mail client
 * shows it, in a window of its own in the desktop app (task 30) and elsewhere in the side panel, with «Agrandar» for
 * its page; anything else opens as its page.
 */
export async function openRecord(typeName: string, id: string, inside = false) {
  if (!get().dataTypes) await loadDataTypes();
  const type = replyType(typeName);
  if (!type) return;
  const peek = hostRef.desktop?.openPeek;
  if (type.view === "mail" && peek) peek(`note:${id}`);
  else if (type.view === "mail") set({ panel: { kind: "row", type: type.id, id }, ...FRESH_PANEL });
  else if (inside && get().inSide) await openRowBeside(type.id, id);
  else await openRow(type.id, id, undefined, inside);
}

/** A note's new title from the sidebar's menu (task 42): its record's title, then the tree again. */
export async function renameNote(type: string, id: string, title: string) {
  const def = get().dataTypes?.find((x) => x.id === type);
  if (!def || def.system || def.readOnly) return;
  await editRowValue(type, id, def.titleField, title);
  // «Recientes» keeps a note's title from when it was opened: this one says the new one.
  const recent = get().recent;
  if (recent.some((r) => r.kind === "row" && r.id === id)) {
    const next = recent.map((r) => (r.kind === "row" && r.id === id ? { ...r, title } : r));
    set({ recent: next });
    void keep(FILES.recent, { items: next });
  }
  await loadTree();
}

/**
 * A value changed, for Ctrl+Z where it was: the one it had goes back over the one it was given, with what went with it
 * (an end with its start).
 */
const cellStep = (
  type: string,
  id: string,
  field: string,
  had: (field: string) => DataValue,
  now: Record<string, DataValue>,
) => {
  const was = Object.fromEntries(Object.keys(now).map((f) => [f, had(f)]));
  const put = (to: Record<string, DataValue>, over: Record<string, DataValue>) =>
    editRowValue(type, id, field, to[field] ?? null, over[field] ?? null, to, over);
  // A collection's level: undone, it is again without one of its own if it had none, not with the one it showed (D-134).
  const at = type === MY_DATA && field === SYS.data.level ? dataRowTarget(id) : null;
  const own = at ? get().dataTypes?.find((x) => x.id === at)?.own : undefined;
  return addStep(placeNow(), {
    undo: () => (at && own !== undefined ? changeProtection(at, own, false, false) : put(was, now)),
    redo: () => put(now, was),
    value: true,
  });
};

/**
 * A cell changed in a view: at once here, then on the server (its answer is the truth). `from`: the value its editor
 * started from, when it is not the one on the screen now; the server writes only over it (task 211), and a cell that
 * changed elsewhere shows its new value with what was typed kept in the notice (`holdChanged`).
 */
export async function editCell(
  type: string,
  id: string,
  field: string,
  value: DataValue,
  from?: DataValue,
  /** Undone or done again (Ctrl+Z), no new change: all it puts back, as it was. */
  again?: Record<string, DataValue>,
  /** One day of a repeated event, and he said it is for that one. */
  alone = false,
) {
  const knew = get().dataTypes ?? [];
  const def = knew.find((x) => x.id === type);
  if (readOnly(type) || (def && !fieldEditable(def, field))) return;
  const before = rowOf(type, id);
  if (!before) return;
  // A page or a collection keeps the name it had: left empty, no server takes it (task 219: it said to try again).
  if (type === MY_DATA && field === SYS.data.title && !String(value ?? "").trim())
    return toast(get().t("tree.nameNeeded"));
  const start = from !== undefined ? from : (before.values[field] ?? null);
  // A start takes its end with it, and an end before its start is not taken (task 222).
  const values =
    again ??
    (def
      ? withItsEnd(def, { ...before.values, [field]: start }, field, value, deviceZone())
      : { [field]: value });
  if (!values) {
    openRowBack(id, field, value, start);
    toast(get().t("inbox.endBeforeStart"));
    return;
  }
  const had = (f: string) => (f === field ? start : (before.values[f] ?? null));
  if (!again && !alone && asksSeries(type, before, Object.keys(values))) {
    if (await changeOfSeries(type, before, field, values, had))
      await editCell(type, id, field, value, start, undefined, true);
    return;
  }
  const forget = again ? undefined : cellStep(type, id, field, had, values);
  const was = OWN(type)
    ? undefined
    : Object.fromEntries(Object.keys(values).map((f) => [f, [had(f)]]));
  putRow(type, { ...before, values: { ...before.values, ...values } });
  openRowTakes(id, values);
  try {
    const saved = (await sendWrite(
      asSeen(type, rowWrite(id, values, undefined, Date.now(), was)),
    )) as DataRow | undefined;
    // What was typed meanwhile and is on its way stays on the screen.
    if (saved) putRow(type, overRow(before.type ? { ...saved, type: before.type } : saved, unsent));
    if (type === MY_DATA) await afterMyData();
    if (type === MY_DATA && field === SYS.data.mother && !again) {
      // As the diagram says it (task 223): where it is now, with «Deshacer».
      const t = get().t;
      const nameOf = (r: DataValue) =>
        String(
          (typeof r === "string" && rowOf(MY_DATA, r)?.values[SYS.data.title]) ||
            t("page.untitled"),
        );
      const name = nameOf(id);
      toast(
        value
          ? t("data.movedInto", { name, into: nameOf(value) })
          : t("data.movedOut", { name, from: nameOf(start) }),
        {
          label: t("toast.undo"),
          run: () => {
            forget?.();
            // Moved again since, here or in another tab: that place stays.
            const now = rowOf(type, id);
            if (now && (now.values[field] ?? null) !== (value ?? null))
              return toast(t("data.movedSince", { name }));
            void editCell(type, id, field, start, value, { [field]: start });
          },
        },
      );
    }
  } catch (e) {
    if (unreached(e) || (isGone(e) && !OWN(type))) return;
    forget?.();
    putRow(type, before);
    for (const [f, v] of Object.entries(values)) openRowBack(id, f, v, had(f));
    if (!OWN(type) && (await holdColumns(id, { [field]: value }, e, knew))) return;
    toast(OWN(type) ? myDataError(e) : whyNot(e, "row"));
  }
}

// ---------- one day of a repeated event (task 390, D-143; core/series.ts) ----------
/**
 * `values` were written in a day of a repeated event, `row`: they show, and which ones they are for is asked. True: for
 * that one, a row of its own, which changes as any other; false: it was let go, or it is done here.
 */
async function changeOfSeries(
  type: string,
  row: DataRow,
  field: string,
  values: Record<string, DataValue>,
  had: (field: string) => DataValue,
): Promise<boolean> {
  const { id } = row;
  const fields = Object.keys(values);
  const was = Object.fromEntries(fields.map((f) => [f, had(f)]));
  const [place, day] = [placeNow(), dayOpened(id)];
  const shown = (now: Record<string, DataValue>, over: Record<string, DataValue>) => {
    const here = rowOf(type, id);
    // Changed elsewhere meanwhile, that is what it shows.
    const its = fields.filter((f) => same(here?.values[f] ?? null, over[f] ?? null));
    if (here) putRow(type, { ...here, values: { ...here.values, ...picked(now, its) } });
    for (const f of fields) openRowBack(id, f, over[f] ?? null, now[f] ?? null);
  };
  // Put back where it was (a card in its own column), nothing is changed.
  if (same(values, was)) return false;
  shown(values, was);
  const scope = await askSeries("edit", type, [row], 1, new Map([[id, day]]));
  const one = repeatsHere(type, row) === "one";
  if (!scope || (scope === "this" && !one)) {
    shown(was, values);
    if (scope) setOnlyThat(`${id}/${field}`);
    return scope !== null;
  }
  const over = Object.fromEntries(fields.map((f) => [f, [had(f)]]));
  let done: SeriesHere;
  const from = get().view;
  try {
    done = await sendSeries(type, {
      of: [{ id, ...(day ? { day } : {}) }],
      scope,
      values,
      was: over,
    });
  } catch (e) {
    shown(was, values);
    const changed = changedIn(e);
    if (changed) {
      const w = rowWrite(id, values, undefined, Date.now(), over);
      showChanged(w, changed, w.at, leaving(w));
    } else if (
      !(await holdColumns(id, { [field]: values[field] ?? null }, e, get().dataTypes ?? []))
    )
      toast(await seriesNot(type, e, from));
    return false;
  }
  // Its record goes on with the others: what was written is in another now.
  if (one && done.made.length) shown(was, values);
  await seriesShown(type, from);
  const name = get()
    .dataTypes?.find((x) => x.id === (row.type ?? type))
    ?.fields.find((f) => f.id === field)?.name;
  const t = get().t;
  const back = async () => {
    const from = get().view;
    try {
      await done.undo();
    } catch (e) {
      if (unreached(e)) addStep(place, { undo: back });
      toast(e instanceof ApiError && e.status === 409 ? t("log.cannotUndo") : whyNot(e, "row"));
    }
    await seriesShown(type, from);
  };
  toastUndo(
    // Of one in a single record, how many it reached is not known: it may have no end.
    one || done.n < 2
      ? t("row.changed", { name: name ?? "" })
      : t("series.changed", { name: name ?? "", n: done.n }),
    back,
    place,
  );
  return false;
}

/** The screens a row's way back returns to, when it is opened from inside one. */
const openedIn = (kind: View["kind"]) =>
  kind === "collection" || kind === "allPages" || kind === "page" || kind === "today"
    ? kind
    : undefined;

/** A row opened from a table or a list of the screen that is on (problem 104). */
export const openRowHere = (type: string, id: string, known?: DataRow, day?: string | null) =>
  openRow(type, id, known, true, undefined, day);

/** A row opened as a page: its properties and its text (a note's body); `known`: the row, already read. */
export async function openRow(
  type: string,
  id: string,
  known?: DataRow,
  /** Opened from something of the screen that is on (a table, a mention): its way back starts there (problem 104). */
  inside = false,
  /** What was open before it, when it is not what is on the screen (a link's, that was finding out what it is). */
  before?: View,
  /** Which day of it, where one record is a whole series. */
  day?: string | null,
) {
  // A row of «Automatizaciones» opens its editor.
  if (type === SYS.automations.id) {
    const automation = automationRowTarget(id);
    if (automation) showAutomation(automation);
    return;
  }
  // A run of «Ejecuciones» opens what it did: an automation's in its editor, any other on the map («Recorrido»).
  if (type === SYS.runs.id) {
    const ran = runRowTarget(id);
    if (ran) ran.automation ? showAutomation(ran.automation, { run: ran.run }) : showRun(ran.run);
    return;
  }
  // A row of «Mis datos» opens what it is: its collection's page, or the page.
  if (type === MY_DATA) {
    const target = dataRowTarget(id);
    if (!target) return;
    if (get().dataTypes?.some((x) => x.id === target)) return openCollection(target);
    return openPage(target);
  }
  if (readOnly(type)) return;
  flushPage();
  await flushRowBody();
  const now = get().view;
  const kind = now.kind;
  // From a link, where the owner was when it came (the note was loading in its place).
  // Of the one on the screen (a link's, one come back to), where it was opened from.
  const same = now.kind === "row" && now.id === id;
  const from = same ? now.from : inside ? openedIn(kind) : undefined;
  const its = day ?? (same ? now.day : undefined);
  set({
    view: { kind: "row", type, id, ...(from ? { from } : {}), ...(its ? { day: its } : {}) },
    row: null,
    rowDoc: null,
    related: null,
    // The same row read again (its account is back): what is being filled in over it stays.
    ...(same && get().panelEdited ? {} : { panel: null }),
    rowHistory: false,
  });
  void askRelated(id);
  if (!get().dataTypes) void loadDataTypes();
  await readRow(type, id, known, before ?? now);
}

/** Collections whose rows open what they stand for, or nothing: never as a row of their own. */
const opensElse = (type: string) =>
  type === SYS.automations.id || type === SYS.runs.id || type === MY_DATA || readOnly(type);
/** Whether this collection's rows open beside their table here; otherwise, in full. */
export const opensBeside = (type: string) => !opensElse(type) && mainWindow && !onPhone();
/**
 * A row opened from a table, in the side panel with the table still in sight (task 231, problem 390): the next one
 * pressed takes its place there. Where there is no panel (the phone, a note's own window) it opens as its page.
 */
export async function openRowBeside(type: string, id: string) {
  if (!opensBeside(type)) return openRow(type, id, undefined, true);
  const { view, side } = get();
  if (side?.id === id) return;
  // The page that is open already.
  if (view.kind === "row" && view.id === id) return closePanel();
  flushPage();
  void flushRowBody();
  set({
    side: { type, id, row: null, doc: null, related: null },
    inSide: false,
    panel: { kind: "row", type, id },
    rowHistory: false,
    chartForPage: null,
    ...FRESH_PANEL,
  });
  void askRelated(id);
  if (!get().dataTypes) void loadDataTypes();
  await readRow(type, id);
}
/** The last record of a relation pressed: one that answers late does not take the screen from what came after. */
let linkedN = 0;
/**
 * A record a relation names, opened (task 344): in the collection it is in now, which its relation does not say (a
 * daughter of the one it is to, or another since it was moved). `beside`: in the side panel, the table in sight.
 * One that is gone says so, and what is open stays.
 */
export async function openLinked(
  id: string,
  target: string,
  beside: boolean,
  /** Right before it opens: what is over it goes then, and stays when it does not. */
  opening?: () => void,
) {
  const open = (type: string, row: string) => {
    opening?.();
    return beside ? openRowBeside(type, row) : openRow(type, row);
  };
  // «Padre», in «Mis datos»: its rows are collections and pages.
  if (target === MY_DATA) return open(target, id);
  const n = ++linkedN;
  const { view, side } = get();
  const t = get().t;
  const still = () => n === linkedN && get().view === view && get().side?.id === side?.id;
  try {
    // One deleted here is in the trash, though the server and the copy still have it.
    if (madeHere.gone(id)) throw new ApiError(404, "not-found", "not-found");
    // One made here that the server does not have yet is not gone.
    const type = madeHere.row(id)?.type ?? (await orKept(null, (a) => a.dataRow(id)))?.type;
    if (!still()) return;
    await open(type ?? target, id);
  } catch (e) {
    if (!still()) return;
    if (e instanceof NotHereError) return void toast(t("offline.notHere"));
    if (!(e instanceof ApiError && e.status === 404)) return void toast(orOffline("load.error"));
    if (isPurged(e)) return void toast(t("db.rel.purged"));
    toast(t("db.rowTrashed"), { label: t("page.trash"), run: () => void loadTrash() });
  }
}
/**
 * The row of the side panel in full, as it is there: what is typed in it goes on. `history`: with its History. Back
 * returns to its table. Null with no row there.
 */
export function sideWhole(history = false): Partial<State> | null {
  const { side, view } = get();
  if (!side) return null;
  void flushRowBody();
  const { kind } = view;
  const from = openedIn(kind);
  const { type, id } = side;
  return {
    view: { kind: "row", type, id, ...(from ? { from } : {}) },
    // As the flush left it.
    row: get().side?.row ?? null,
    rowDoc: side.doc,
    related: side.related,
    side: null,
    inSide: false,
    panel: null,
    rowHistory: history,
    trail: leftPlace(get().trail, screenOf(get(), false)),
    ahead: [],
    ...FRESH_PANEL,
  };
}
export const openSideWhole = (history = false) => set(sideWhole(history) ?? {});
/** Another panel asked for from the row beside its table (a block's settings, what a number counts) needs that row in
 * sight: it takes the page. Asked for from anywhere else, it takes the row's place. */
export function sideGivesWay() {
  if (get().inSide) openSideWhole();
  else if (get().side) closePanel();
}

/** Row `id` as it was read put on the screen, if it is the one being opened: whether it was. */
function showRow(type: string, id: string, got: DataRow): boolean {
  const long = get().longNotes[id];
  const row = { ...overRow(got, unsent), ...(long !== undefined ? { body: long } : {}) };
  // What shows is not always the server's text: one too long to be sent goes on being what it was made on, until it
  // fits, and one kept here to be sent too: the text the server has now is joined with it as it goes.
  const waiting = unsent.find((w): w is RowWrite => w.kind === "row" && w.id === id);
  if (long === undefined || !noteMade.has(id)) {
    if (waiting?.body !== undefined && waiting.bodyMade) noteMade.set(id, waiting.bodyMade);
    else noteIs(id, got.body ?? "");
  }
  const { side, view: v } = get();
  const beside = side?.id === id;
  if (!beside && !(v.kind === "row" && v.id === id)) return false;
  if (beside) set({ side: { ...side, row, doc: rowDocOf(row) } });
  else set({ row, rowDoc: rowDocOf(row) });
  sayLoaded(`row:${id}`, null);
  const def = get().dataTypes?.find((x) => x.id === type);
  const title = def ? row.values[def.titleField] : null;
  noteRecent({ kind: "row", id, type, title: typeof title === "string" ? title : "" });
  return true;
}
let rowReadN = 0;
/** The row being opened read, or read again when it could not be. */
export async function readRow(type: string, id: string, known?: DataRow, before?: View) {
  const n = ++rowReadN;
  rowReads.set(id, n);
  const late = () => rowReads.get(id) !== n;
  /** Shown from what this device keeps while the server's came (DT-52). */
  let meanwhile = false;
  let asked: ReturnType<typeof rowAsked> | null = null;
  try {
    // What was typed in it a moment ago is on its way: read after it, never the text of before. Also what was typed
    // while that was waited for (task 267): shown without it, the next change was made on it and took it out.
    if (!known) {
      if (bodiesPending.has(id)) void flushRowBody();
      await bodySends.get(id);
    }
    asked = rowAsked(id);
    const got =
      known ??
      (await orKept(
        `row:${id}`,
        (a) => a.dataRow(id),
        (kept) => {
          // One this window has seen newer, in its table or open before, waits for the server's.
          if (!kept || late() || openedRow(id) || (rowOf(type, id)?.updated ?? 0) > kept.updated)
            return;
          if ((rowSeen.get(id) ?? 0) > (kept.given ?? kept.updated)) return;
          meanwhile = showRow(type, id, kept);
        },
      ));
    if (late()) return;
    // What is on the screen may have been written in by now: joined with it, as one that changed elsewhere.
    if (meanwhile && got && openedRow(id)) {
      // It did not answer in the end: what is shown is what there is.
      if (isKept(`row:${id}`)) return;
      seenRow(got);
      return await rowCame(type, id, got, asked, true);
    }
    if (got && !isKept(`row:${id}`)) {
      void backAgain(id);
      seenRow(got);
    }
    if (got) showRow(type, id, got);
  } catch (e) {
    if (late()) return;
    // Shown meanwhile, and gone on the server: what was typed on it stays, under its notice.
    if (meanwhile) await cellLeft();
    if (late()) return;
    const gone = e instanceof ApiError && e.status === 404;
    if (meanwhile && openedRow(id)) {
      if (gone && writingIn(id)) return showAway("row", id, isPurged(e));
      if (!gone && (writingIn(id) || asked?.text() || asked?.values() || typingInText()))
        return toast(whyNot(e, "row"));
      // The server is there and does not give it: what this device kept is not what there is.
      const { side } = get();
      if (!gone && side?.id === id) set({ side: { ...side, row: null, doc: null } });
      else if (!gone) set({ row: null, rowDoc: null });
    }
    const v = get().view;
    if (!gone) return sayLoaded(`row:${id}`, e);
    // Gone since (in the trash): out of «Recientes» too, and what was open comes back (task 220), and it says where to look.
    forgetRecent(id);
    toast(get().t("db.rowTrashed"), { label: get().t("page.trash"), run: () => void loadTrash() });
    if (get().side?.id === id) return closePanel();
    if (v.kind !== "row" || v.id !== id) return;
    if (before?.kind === "row" && before.type && before.id !== id)
      void openRow(before.type, before.id);
    else if (!before || before.kind === "row") leaveRow(v);
    else set({ view: before });
  } finally {
    if (!late()) rowReads.delete(id);
  }
}

/**
 * How a collection's rows open (decided 2026-10-22): its properties folded (the default) or not, and some hidden one
 * by one. The account keeps it, so Boni, Boni Calendar's peek and every device show the same.
 */
function changeRowUi(
  type: string,
  patch: {
    open?: boolean;
    hidden?: string[];
    related?: boolean;
    folded?: string[];
    widths?: Record<string, number>;
    views?: SavedView[];
  },
) {
  set({
    dataTypes:
      get().dataTypes?.map((x) =>
        x.id === type ? { ...x, rowUi: { ...x.rowUi, ...patch } } : x,
      ) ?? null,
  });
  void agent.setRowUi(type, patch).catch((e) => toast(whyNot(e, "own")));
}
/** The page in the colours of who wrote it, while its History is open (decided 2026-10-30). */
export function setHistoryMarks(m: Omit<HistoryMarks, "focus"> | null) {
  set({ historyMarks: m ? { ...m, focus: null } : null });
}
export function focusHistory(by: string | null) {
  const m = get().historyMarks;
  if (m) set({ historyMarks: { ...m, focus: m.focus === by ? null : by } });
}
export function toggleRowProps(type: string) {
  const ui = get().dataTypes?.find((x) => x.id === type)?.rowUi;
  changeRowUi(type, { open: !ui?.open });
}
/** A column of the collection's table as wide as the user left it (decided 2026-10-30), kept for the account. */
export function setColumnWidth(type: string, column: string, width: number) {
  const now = get().dataTypes?.find((x) => x.id === type)?.rowUi.widths ?? {};
  changeRowUi(type, {
    widths: { ...now, [column]: Math.round(Math.max(40, Math.min(1600, width))) },
  });
}
/** A column back to the width its kind of value has by itself. */
export function resetColumnWidth(type: string, column: string) {
  const { [column]: _, ...rest } = get().dataTypes?.find((x) => x.id === type)?.rowUi.widths ?? {};
  changeRowUi(type, { widths: rest });
}
/** Its rows' «Relacionado» unfolded or not, for the collection (the account's, as the properties). */
export function toggleRelated(type: string) {
  const ui = get().dataTypes?.find((x) => x.id === type)?.rowUi;
  changeRowUi(type, { related: !ui?.related });
}
/** One group of it (`<collection>:<field>`) folded or not, for the collection. */
export function toggleRelatedGroup(type: string, group: string) {
  const now = get().dataTypes?.find((x) => x.id === type)?.rowUi.folded ?? [];
  changeRowUi(type, {
    folded: now.includes(group) ? now.filter((x) => x !== group) : [...now, group],
  });
}
export function setPropHidden(type: string, field: string, hidden: boolean) {
  const now = get().dataTypes?.find((x) => x.id === type)?.rowUi.hidden ?? [];
  changeRowUi(type, {
    hidden: hidden ? [...new Set([...now, field])] : now.filter((x) => x !== field),
  });
}

/** A property of the open row changed: here, in the collection's loaded rows, then on the server. */
export async function editRowValue(
  type: string,
  id: string,
  field: string,
  value: DataValue,
  /** The value it was changed from, when it is not the open row's (task 211). */
  base?: DataValue,
  /** Undone or done again (Ctrl+Z), no new change: all it puts back, as it was. */
  again?: Record<string, DataValue>,
  /** With `again`, what it was given then, all of it: a row not on the screen any more says nothing (task 354). */
  over?: Record<string, DataValue>,
  /** One day of a repeated event, and he said it is for that one. */
  alone = false,
) {
  const its = get().dataTypes?.find((x) => x.id === type)?.repeats;
  // Changed from a list that has only its name (the sidebar): read, to know whether it is a day of several.
  const away = !!its && !again && !rowOf(type, id) && !openedRow(id);
  const row = away ? await rowToAsk(type, id) : openedRow(id);
  const from = base !== undefined ? base : row ? (row.values[field] ?? null) : undefined;
  openRowTakes(id, { [field]: value });
  if (rowOf(type, id)) await editCell(type, id, field, value, from, again, alone);
  else {
    const knew = get().dataTypes ?? [];
    const def = knew.find((x) => x.id === type);
    const before = row ? { ...row.values, [field]: from ?? null } : null;
    const values =
      again ??
      (def && before ? withItsEnd(def, before, field, value, deviceZone()) : { [field]: value });
    if (!values) {
      openRowBack(id, field, value, from ?? null);
      toast(get().t("inbox.endBeforeStart"));
      return;
    }
    const had = (f: string) => (f === field ? (from ?? null) : ((before ?? over)?.[f] ?? null));
    if (!again && !alone && row && asksSeries(type, row, Object.keys(values))) {
      if (await changeOfSeries(type, row, field, values, had))
        await editRowValue(type, id, field, value, from, undefined, undefined, true);
      return;
    }
    const forget = again ? undefined : cellStep(type, id, field, had, values);
    openRowTakes(id, values);
    try {
      const was =
        from !== undefined
          ? Object.fromEntries(Object.keys(values).map((f) => [f, [had(f)]]))
          : undefined;
      await sendWrite(asSeen(type, rowWrite(id, values, undefined, Date.now(), was)));
    } catch (e) {
      if (unreached(e) || isGone(e)) return;
      forget?.();
      for (const [f, v] of Object.entries(values)) openRowBack(id, f, v, had(f));
      if (await holdColumns(id, { [field]: value }, e, knew)) return;
      toast(whyNot(e, "row"));
    }
  }
}

/**
 * Several values of a row changed together (a button of a view he built, D-170): in one write, so that what the server
 * refuses leaves none of them, with one «Deshacer» for all and for the end that goes with its start. `done`: what it says.
 */
export async function editRowValues(
  type: string,
  id: string,
  puts: Record<string, DataValue>,
  done: string,
) {
  const def = get().dataTypes?.find((x) => x.id === type);
  const row = rowOf(type, id);
  if (!def || !row) return;
  const values = withTheirEnds(def, row.values, puts, deviceZone());
  if (!values) return toast(get().t("inbox.endBeforeStart"));
  const [first = ""] = Object.keys(values);
  const had = (f: string) => row.values[f] ?? null;
  const was = Object.fromEntries(Object.keys(values).map((f) => [f, had(f)]));
  if (asksSeries(type, row, Object.keys(values))) {
    // For more days than this one, it is done, said and taken back as a change of a series.
    if (!(await changeOfSeries(type, row, first, values, had))) return;
    aloneHere(id, first);
  }
  const place = placeNow();
  const back = (of: Record<string, DataValue>) => () =>
    writeRow(type, id, picked(was, Object.keys(of)), of);
  const how = await writeRow(type, id, values, was);
  if (how === "done") return toastUndo(done, back(values), place);
  if (how === "no") return;
  // Kept on this device until there is a server, or changed elsewhere in part: another notice says so, and what did
  // change is taken back by Ctrl+Z.
  const now = rowOf(type, id)?.values ?? {};
  const made = Object.keys(values).filter((f) => same(now[f] ?? null, values[f] ?? null));
  if (made.length) addStep(place, { undo: back(picked(values, made)) });
}
/**
 * `values` over `was` in a row on the screen, in one write that is refused whole. "waits": no server took it yet; "part":
 * some of it had changed elsewhere, which the row shows; "no": nothing of it was made, and it is said.
 */
async function writeRow(
  type: string,
  id: string,
  values: Record<string, DataValue>,
  was: Record<string, DataValue>,
): Promise<"done" | "part" | "waits" | "no"> {
  const knew = get().dataTypes ?? [];
  const before = rowOf(type, id);
  if (before) putRow(type, { ...before, values: { ...before.values, ...values } });
  openRowTakes(id, values);
  const over = Object.fromEntries(Object.entries(was).map(([f, v]) => [f, [v]]));
  const write = rowWrite(id, values, undefined, Date.now(), over);
  try {
    const saved = (await sendWrite(asSeen(type, { ...write, whole: true }))) as DataRow | undefined;
    if (before && saved)
      putRow(type, overRow(before.type ? { ...saved, type: before.type } : saved, unsent));
    const now = rowOf(type, id)?.values;
    const all = !now || Object.keys(values).every((f) => same(now[f] ?? null, values[f] ?? null));
    return all ? "done" : "part";
  } catch (e) {
    if (unreached(e)) return "waits";
    if (isGone(e)) return "no";
    if (before) putRow(type, before);
    for (const [f, v] of Object.entries(values)) openRowBack(id, f, v, was[f] ?? null);
    if (!(await holdColumns(id, values, e, knew))) toast(whyNot(e, "row"));
    return "no";
  }
}

/** `editRowValue` by a tap on the value itself, with Undo in the notice: a tap is easy to make by mistake (task 354). */
export function changeProp(
  type: string,
  id: string,
  field: DataField,
  value: DataValue,
  from?: DataValue,
) {
  const row = openedRow(id);
  const before = row?.values;
  const sent = editRowValue(type, id, field.id, value, from);
  // Which ones it is for is asked first, and it says what it did itself.
  if (row && before && asksSeries(type, row, [field.id])) {
    void sent.then(
      () => aloneHere(id, field.id) && propChanged(type, id, field, value, before, sent),
    );
    return;
  }
  propChanged(type, id, field, value, before, sent);
}
function propChanged(
  type: string,
  id: string,
  field: DataField,
  value: DataValue,
  before: DataRow["values"] | undefined,
  sent: Promise<unknown>,
) {
  const now = openedRow(id)?.values;
  // Not taken (an end before its start), which has said so; or the same it had.
  if (!before || !now || now[field.id] !== value || before[field.id] === value) return;
  // Several to choose: the list is still open, and the same tap takes it back.
  if (field.type === "multiselect" || field.relation?.many) return;
  // With what went with it (an end with its start).
  const all = Object.keys(now).filter((f) => now[f] !== before[f]);
  const was = Object.fromEntries(all.map((f) => [f, before[f] ?? null]));
  const given = Object.fromEntries(all.map((f) => [f, now[f] ?? null]));
  const { t } = get();
  toast(t("row.changed", { name: field.name }), {
    label: t("toast.undo"),
    run: () => void editRowValue(type, id, field.id, was[field.id] ?? null, value, was, given),
  });
  const notice = toastSeq;
  const key = `${id}/${field.id}`;
  lastTap.set(key, notice);
  // Refused, or changed elsewhere meanwhile, it was not made: another notice says so, and there is nothing to undo.
  void sent.then(() => {
    if (lastTap.get(key) !== notice) return;
    lastTap.delete(key);
    const row = openedRow(id);
    if (!row || JSON.stringify(row.values[field.id] ?? null) === JSON.stringify(value)) return;
    setUndos(undos.filter((u) => u.toast.id !== notice));
    if (get().toast?.id === notice) dismissToast();
  });
}
/** The notice of the last tap on each value, until the server answers: only that one's answer says if it was made. */
const lastTap = new Map<string, number>();

/** Titles of records just chosen in a relation: the open row's and its table's names of what they point to (249). */
export function knowTitles(type: string, titles: Record<string, string>) {
  const { related, side, rows } = get();
  const table = rows[type];
  const known = (r: Related) => ({ ...r, titles: { ...r.titles, ...titles } });
  set({
    ...(related ? { related: known(related) } : {}),
    ...(side?.related ? { side: { ...side, related: known(side.related) } } : {}),
    ...(table
      ? { rows: { ...rows, [type]: { ...table, titles: { ...table.titles, ...titles } } } }
      : {}),
  });
}

/** The server refused `value`: the open row shows again what it has, unless it was changed again meanwhile. */
function openRowBack(id: string, field: string, value: DataValue, was: DataValue) {
  patchOpenRow(id, (row) =>
    JSON.stringify(row.values[field] ?? null) === JSON.stringify(value)
      ? { ...row, values: { ...row.values, [field]: was } }
      : row,
  );
}

/**
 * A row's text (Markdown) as a page the block editor edits (decided 2026-10-22: notes as pages). The text as it was read
 * is kept with where each block came from, so it is written back with the same bytes where it was not edited (task
 * 2g, `writeMarkdown`).
 */
function rowDocOf(row: DataRow): Page {
  const { blocks, source } = readMarkdown(row.body ?? "");
  const id = `row:${row.id}`;
  // Not the one being opened again: what it is made on was just read.
  for (const old of rowSources.keys())
    if (old !== id && docSlot(old) === null && !bodiesPending.has(old.slice(4))) {
      rowSources.delete(old);
      // One too long to be sent goes on being what it was made on, until it fits.
      if (!(old.slice(4) in get().longNotes)) noteMade.delete(old.slice(4));
    }
  rowSources.set(id, source);
  return {
    id,
    title: "",
    icon: "",
    parent: null,
    position: 0,
    spec: { version: 1, blocks },
  };
}

/**
 * What the open row held before change `seq` of its history, put back (task 220): a property (`field`) or its whole
 * text (null), as an edit of the person's, with «Deshacer» in its notice (the text's, Ctrl+Z too). False when it was
 * not: said, or the notice of a tab behind has it.
 */
export async function putBack(
  type: string,
  id: string,
  seq: number,
  field: string | null,
): Promise<boolean> {
  const t = get().t;
  let was: Awaited<ReturnType<typeof agent.rowWas>>;
  try {
    was = await agent.rowWas(id, seq);
  } catch (e) {
    toast(errorText(t, e));
    return false;
  }
  // Gone somewhere else while it was asked: nothing of this row is written over what is open now.
  const here = () => {
    const v = get().view;
    return v.kind === "row" && v.id === id && get().row?.id === id;
  };
  const { row, rowDoc } = get();
  if (!here() || !row) return false;
  const notBack = () => {
    toast(t("db.saveError"));
    return false;
  };
  if (field === null) {
    if (was?.body === undefined || !rowDoc) return notBack();
    const text = row.body ?? "";
    setPageBlocks(readMarkdown(was.body).blocks);
    const source = rowSources.get(rowDoc.id) ?? null;
    const now = get().rowDoc?.spec.blocks ?? [];
    const put = writeMarkdown(withoutPut([...now]), source);
    // Refused, it stays on the screen as what is typed does, and nothing says that it was put back.
    if (!(await flushRowBody())) return false;
    toast(t("history.putBackDone"), {
      label: t("toast.undo"),
      run: () => {
        // Only what this put back is undone: what was written here or elsewhere since stays (task 245).
        const there = here() ? get().row?.body : undefined;
        if (there !== undefined)
          return setPageBlocks(mergeNote(put, readMarkdown(text).blocks, there, blockId).blocks);
        // Elsewhere by now: the row's text alone, never the open page's.
        const made = { base: put, was: [textMark(put)] };
        void sendWrite(rowWrite(id, {}, text, Date.now(), undefined, made)).catch((e) => {
          if (!unreached(e) && !isGone(e)) toast(whyNot(e, "row"));
        });
      },
    });
    return true;
  }
  // The column changed or went since the history was read: nothing of before fits in it.
  if (!was || !(field in was.values)) return notBack();
  const had = row.values;
  const value = was.values[field] ?? null;
  const asks = asksSeries(type, row, [field]);
  await editRowValue(type, id, field, value);
  // Refused, or changed elsewhere: the row shows what it has.
  if (JSON.stringify(get().row?.values[field] ?? null) !== JSON.stringify(value)) return false;
  // For more days than this one, what was done is said, and taken back, as a change of a series.
  if (asks && !aloneHere(id, field)) return true;
  const now = get().row?.values ?? {};
  const all = [...new Set([...Object.keys(had), ...Object.keys(now)])].filter(
    (f) => !same(now[f] ?? null, had[f] ?? null),
  );
  const over = Object.fromEntries(all.map((f) => [f, now[f] ?? null]));
  const back = Object.fromEntries(all.map((f) => [f, had[f] ?? null]));
  toast(t("history.putBackDone"), {
    label: t("toast.undo"),
    run: () => void editRowValue(type, id, field, had[field] ?? null, value, back, over),
  });
  return true;
}
/**
 * The document being edited (a page, a row's text), for the panels that show one of its blocks; with `beside`, the one of
 * the side panel or of the main area, wherever the focus is.
 */
export const useEditing = (beside?: boolean) =>
  useStore((s) => ((beside ?? s.inSide) ? (s.side?.doc ?? null) : mainDoc(s)));
/** Whether what is being edited shows a text of its own: not a collection's page, with a row beside it or without. */
export const writesText = () => {
  const { inSide, view } = get();
  return inSide || view.kind === "page" || view.kind === "row";
};

/** A row made here is on the server (`more`: written in since, it goes again). */
export async function rowArrived(e: NewRow, a: Offered, more: boolean) {
  setUnreachable(false);
  if (more) return;
  arrived(1, a.clashed);
  const now = a.row;
  if (!now) {
    // In the trash already, from another device: as any that goes there.
    dropRows(e.type, [e.id]);
    rowsChanged(e.type);
    return;
  }
  const at = Date.now();
  // A relation to another that was not made yet goes after it, as a change; anything else has no place there.
  const not = picked(e.values, a.not);
  const later = Object.keys(not).filter((f) => madeHere.namesOne({ [f]: not[f] ?? null }));
  if (later.length) {
    const was = Object.fromEntries(later.map((f) => [f, [now.values[f] ?? null]]));
    setUnsent(
      merged(
        unsent,
        lateWrite(asSeen(e.type, rowWrite(e.id, picked(not, later), undefined, at, was))),
      ),
    );
  }
  if (a.text) {
    const base = a.text.base ?? "";
    const made = { base, was: [textMark(base)] };
    setUnsent(merged(unsent, lateWrite(rowWrite(e.id, {}, e.body, at, undefined, made))));
  }
  if (later.length || a.text) keepUnsent();
  const no = picked(not, later, true);
  if (Object.keys(no).length) await holdNot(e.id, no, a, at);
  rowEverywhere(now, Object.keys(e.values));
  rowsChanged(e.type);
  if (openNote(e.id)) {
    void askRelated(e.id);
    // What was written in it elsewhere meanwhile was not put on the screen (`rowCame`).
    if (!a.text) void rowAgain(e.type, e.id);
  }
  if (a.text) {
    const joined = joinNote(e.id, a.text.now);
    if (joined && joined !== "held") void sendWrite(joined, false).catch(() => undefined);
  }
}
above.rowArrived = rowArrived;

/**
 * The notice's «Sobrescribir»: what was typed in a cell written over the value it was shown to have now; or
 * «Restaurar», when its column was deleted.
 */
export async function replaceHeld(h: Held) {
  if (h.kind !== "cell") return;
  // Its column back first (in another tab it may be already), with the values it had.
  if (h.column) {
    try {
      await agent.restoreColumn(h.column.type, h.field);
    } catch (e) {
      if (!isGone(e) && !(e instanceof ApiError && e.status === 404)) return toast(columnError(e));
    }
    await loadDataTypes();
  }
  const type =
    Object.entries(get().rows).find(([, r]) => r.rows.some((x) => x.id === h.id))?.[0] ??
    Object.values(get().tables).find((t) => t.rows.some((x) => x.id === h.id))?.type ??
    "";
  await editRowValue(type, h.id, h.field, h.typed, h.column ? undefined : h.now);
  // Arrived, it left the notice (`notHeld`); with no connection the write is kept and goes later. Refused, it stays
  // in the notice: nowhere else has what was typed.
  if (unsent.some((w) => w.path === h.path && w.kind === "row" && h.field in w.values))
    set({ held: get().held.filter((x) => x !== h) });
}

/**
 * The server's copy of the open row, asked for when `asked` says, put where it is without taking what is being written.
 * `meanwhile`: what is on the screen is what this device kept, whose dates say nothing (DT-52).
 */
export async function rowCame(
  type: string,
  id: string,
  got: DataRow | null,
  asked: ReturnType<typeof rowAsked>,
  meanwhile = false,
): Promise<void> {
  if (meanwhile) await cellLeft();
  const beside = () => get().side?.id === id;
  const row = openedRow(id);
  if (!asked.open() || !got || !row) return sayFromCopy(`row:${id}`, null);
  // Made here, and on the server with its answer lost: what is written in it waits in its own entry, not in `unsent`,
  // and is on the screen. Taken off it, it was not sent either (task 340): it is joined as it arrives (`rowArrived`).
  if (madeHere.row(id)) return;
  // Restored elsewhere: what was typed while it was in the trash goes, as when it is opened again.
  void backAgain(id);
  // Moved to another collection. With the caret in its text it is the same page still: opened again, it would lose the
  // caret and the next letters (task 334).
  if (got.type && got.type !== type) {
    if (!typingInText()) return beside() ? closePanel() : openRow(got.type, id);
    const { side, view: v } = get();
    if (side && beside())
      set({ side: { ...side, type: got.type }, panel: { kind: "row", type: got.type, id } });
    else if (v.kind === "row" && v.id === id) set({ view: { ...v, type: got.type } });
  }
  // From this device's copy (DT-45): its notice stays until what is there is the server's, whatever their dates say.
  if (typingInCell()) return;
  if (got.updated === row.updated && !meanwhile && !isKept(`row:${id}`)) return;
  // Its text: a value on its way is over any answer by itself, and holds nothing back.
  const writing =
    bodiesPending.has(id) ||
    id in get().longNotes ||
    unsent.some((w) => w.kind === "row" && w.id === id && w.body !== undefined);
  // Read before a text of here got there: it is not what the server has now (task 248: the words just typed left the
  // screen, and Undo with them).
  if ((!writing && asked.text()) || (meanwhile && asked.values())) {
    await bodySends.get(id);
    return rowAgain(type, id, meanwhile);
  }
  const body = !writing && (got.body ?? "") !== (row.body ?? "");
  if (body) forgetHistory(`row:${id}`);
  // What is typed from now on is made on this one.
  if (!writing) noteIs(id, got.body ?? "");
  // Sent, what is typed is joined with it; and if in the end nothing is, it is read again.
  if (writing && (got.body ?? "") !== (row.body ?? "")) heldBack.set(id, type);
  else heldBack.delete(id);
  const now = { ...overRow(got, unsent), body: body ? got.body : row.body };
  const doc = body ? rowDocOf(got) : null;
  const { side } = get();
  if (side && beside()) set({ side: { ...side, row: now, ...(doc ? { doc } : {}) } });
  else set({ row: now, ...(doc ? { rowDoc: doc } : {}) });
  sayFromCopy(`row:${id}`, null);
}
above.rowCame = rowCame;

export function setRowHistory(open: boolean) {
  // There is one place at the right: a row beside gives it up, in full when it is its own History.
  if (open && get().inSide) return openSideWhole(true);
  if (open && get().side) closePanel();
  set({ rowHistory: open });
}
