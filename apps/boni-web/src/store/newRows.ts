/**
 * Rows made and deleted: in a table, by a form, from files, and with the phone's «+».
 */

import { dataRowTarget, SYS } from "@boni/views";
import { type DataRow, type DataValue, isGone, isPurged } from "../core/agent.ts";
import { ApiError } from "../core/api.ts";
import { rowOfMade } from "../core/made.ts";
import { formStart } from "../core/newRow.ts";
import { same } from "../core/pageMerge.ts";
import { withoutRows } from "../core/places.ts";
import { backInPlace } from "../core/rowParts.ts";
import { formOf } from "../core/shortcuts.ts";
import { addStep } from "../core/steps.ts";
import { hasUnread } from "../core/unreadTyping.ts";
import { added, addedEnd, type Upload, uploadPlace, withUploads } from "../core/uploads.ts";
import { addedStep, bringRowBack, removeRow, sendUnsent } from "./catchUp.ts";
import { afterMyData, loadTree } from "./collections.ts";
import { agent, reach, rowsChanged, unreached, whyNot } from "./connection.ts";
import { outgoing } from "./drafts.ts";
import { broughtBack, editing, filled, titleHere } from "./editing.ts";
import { madeHere, notDone } from "./kept.ts";
import { loadPages, loadScreen } from "./lists.ts";
import { addFilesToPage, deletePage, flushPage, leaveRow, newPage, pageSaved } from "./pages.ts";
import { openScreen } from "./panels.ts";
import { forgetRecent, recentBack } from "./recent.ts";
import { openRow, openRowBeside } from "./rows.ts";
import { closePanel, flushRowBody, madeLater } from "./sending.ts";
import {
  askSeries,
  dayOpened,
  repeatedOf,
  repeatsHere,
  sendSeries,
  seriesNot,
  seriesShown,
} from "./series.ts";
import { get, hostRef, type Outgoing, type SeriesHere, set, unsent, type View } from "./state.ts";
import { agentCall } from "./talk.ts";
import { newIsFile, placeNow, toast, toastUndo } from "./toasts.ts";
import { nextUploadKey, sendUp } from "./uploads.ts";
import {
  dropRows,
  FIRST_PART,
  isBack,
  keepsRows,
  loadDataTypes,
  loadRows,
  MY_DATA,
  myDataError,
  OWN,
  putRow,
  putTable,
  readOnly,
} from "./views.ts";

/** A row made from a question (§3.4, «Nueva…» among rows), with what the owner wrote as its title: its id, or null. */
export async function addOptionRow(type: string, title: string): Promise<string | null> {
  const name = title.replace(/\s+/g, " ").trim();
  const def = get().dataTypes?.find((x) => x.id === type);
  if (!name || !def) return null;
  const id = (await addRow(type, { [def.titleField]: name }))?.id;
  // The server is to know the row before it is told that it is the answer.
  if (id) await madeHere.settled(id);
  return id ?? null;
}
/**
 * «Nueva…» (§3.4, rule 2): a row of the collection the options are rows of, made by the owner with what he wrote (his
 * write, with its Undo in the log), is his answer.
 */
export async function answerWithNew(entryId: string, type: string, title: string) {
  const e = get().chat.find((x) => x.id === entryId);
  const p = e?.result?.pending;
  if (get().chatBusy || !e?.result || p?.kind !== "ask") return;
  const row = await addOptionRow(type, title);
  if (!row) return;
  const run = e.result.run;
  await agentCall(entryId, (live) => agent.answer(run, p.id, { record: row }, live, p.seen));
}

/** «Imagen» and «Archivo» of the «/» and «+» menus: the system's chooser, and what is chosen goes as pasted files do. */
export function choosePageFiles(after: string, accept?: string) {
  const home = editing()?.id;
  openChooser((files) => void addFilesToPage(files, after, home), accept);
}

/** A note of the tree to the trash (its toast's Undo brings it back). */
export async function trashNote(type: string, id: string) {
  if (!(await deleteRow(type, id))) return;
  forgetRecent(id);
  void loadTree();
}

/** A new note in a collection: a record of it, opened as a page to write in. */
export async function newNoteIn(type: string) {
  if (await newByForm(type)) return;
  const row = await addRow(type);
  if (!row) return;
  void loadTree();
  await openRow(type, row.id);
}

// ---------- a row made or deleted without network (docs/datos.md §11.6, offline/made.ts) ----------
/** A new row is on the screen this long (ms) after it was asked for, whether or not the server has answered. */
const ROW_WAITS_MS = 500;
/**
 * A new row: with its id from the start and on this device before it is sent, so that with no answer it stays and is
 * made once all the same (DT-47).
 */
async function makeRow(type: string, values: Record<string, DataValue>): Promise<DataRow | null> {
  const e = keepsRows(type) ? madeHere.add(type, values) : null;
  if (!e) return agent.createRow(type, values);
  if (!get().lost)
    try {
      const sending = madeHere.send(e.id);
      const late = Symbol();
      const row = await Promise.race([
        sending,
        new Promise<typeof late>((ok) => setTimeout(ok, ROW_WAITS_MS, late)),
      ]);
      if (row === late) {
        const waits = madeHere.row(e.id);
        // Shown as it waits (task 353): what becomes of it is said as of any other that waits.
        if (waits) {
          sending.catch((no) => {
            if (!unreached(no)) return void sendUnsent();
            madeLater();
            // The network may be back since it left: then nothing else would send it before the next minute.
            void reach.settled().then(() => {
              if (!get().lost) void sendUnsent();
            });
          });
          return rowOfMade(waits);
        }
      }
      // Gone from the list with no answer here: another window sent it.
      return (await sending) ?? (await agent.dataRow(e.id));
    } catch (no) {
      if (!unreached(no)) {
        madeHere.forget(e.id);
        // A server that went back to one of before since the copy last asked: as with it, on the server alone.
        const old = isGone(no) && !(await agent.offlineCan().catch(() => ["id"])).includes("id");
        if (old) return agent.createRow(type, values);
        throw no;
      }
    }
  madeLater();
  return rowOfMade(madeHere.row(e.id) ?? e);
}

/** A new row of a collection. `table`: the page's table it was added from, which keeps it on the screen (109). */
export async function addRow(type: string, values: Record<string, DataValue> = {}, table?: string) {
  if (readOnly(type)) return null;
  const place = placeNow();
  try {
    const row = await makeRow(type, values);
    if (row && table) putTable(table, (t) => ({ ...t, added: [...(t.added ?? []), row.id] }));
    if (row) putRow(type, row);
    rowsChanged(type);
    if (row && type !== MY_DATA) addedStep(type, row.id, place);
    if (type === MY_DATA) await afterMyData();
    return row;
  } catch (e) {
    toast((await notDone(e)) ?? (OWN(type) ? myDataError(e) : whyNot(e, "row")));
    return null;
  }
}
/**
 * «Nuevo» in a collection whose records a form of the server makes (D-144): that form, with what the row would start
 * with (`values`) and the names of the records in it (`titles`). False where a new row is an empty one: the caller
 * makes it. A form of it with something typed in it already stays as it is.
 */
export async function newByForm(
  type: string,
  values: Record<string, DataValue> = {},
  titles: Readonly<Record<string, string>> = {},
): Promise<boolean> {
  // Asked for from the tree, the collections may not be here yet.
  if (!get().dataTypes) await loadDataTypes();
  const def = get().dataTypes?.find((x) => x.id === type);
  const id = def?.form;
  if (!def || !id) return false;
  const typed = () => {
    const { panel, panelEdited } = get();
    return panel?.kind === "screen" && panel.id === id && panelEdited;
  };
  if (typed()) return true;
  const screen =
    get().screens[id] ??
    (await loadScreen(id).catch(async (e) => {
      // Never an empty row instead: what is written in it would be kept with the wrong sign.
      toast((await notDone(e)) ?? whyNot(e, "row"));
      return null;
    }));
  const form = formOf(screen);
  if (!form || typed()) return true;
  const { options, recordTitles } = get();
  const start = formStart(form, def, values, options, (x) => titles[x] || recordTitles[x]);
  openScreen(id, Object.keys(start).length ? start : undefined);
  return true;
}
/**
 * «Duplicar» of a row's menu (390): another one with its values and its text, its name said as a copy;
 * with Undo. `shown`: the collection whose table it was asked in, a mother's when it is a daughter's row.
 */
export async function duplicateRow(type: string, id: string, title: string, shown = type) {
  const t = get().t;
  const place = placeNow();
  // The text being written on its page goes with it.
  await flushRowBody();
  try {
    const row = await agent.copyRow(type, id, title && t("db.view.copyOf", { name: title }));
    if (!row) return;
    putRow(type, row);
    if (shown !== type) void loadRows(shown);
    rowsChanged(type);
    void loadTree();
    toastUndo(
      t("db.duplicated"),
      () =>
        removeRow(type, row.id)
          .then(() => {
            forgetRecent(row.id);
            for (const x of new Set([type, shown])) dropRows(x, [row.id]);
            rowsChanged(type);
            void loadTree();
          })
          .catch((e) => toast(whyNot(e, "row"))),
      place,
    );
  } catch (e) {
    toast((await notDone(e)) ?? whyNot(e, "row"));
  }
}

/**
 * A row just made that its view does not show, or made on the phone: its page, the caret in its title and its empty days
 * in sight to fill them (327).
 */
export async function openNewRow(type: string, id: string, known?: DataRow) {
  set({ rowNew: id });
  await openRow(type, id, known, true);
  if (get().view.kind === "row") set({ pageFocus: { title: true } });
}
/** The same of a row that its table does not show: beside it (task 231). */
export async function openNewRowBeside(type: string, id: string) {
  set({ rowNew: id });
  await openRowBeside(type, id);
  const { side, view } = get();
  if (side?.id === id && side.row) set({ pageFocus: { title: true, beside: true } });
  else if (view.kind === "row" && view.id === id) set({ pageFocus: { title: true } });
}

/** The chooser on screen, held until it answers (one closed without choosing never does). */
let chooser: HTMLInputElement | null = null;
/**
 * «Nuevo» in a collection whose rows are files: the system's chooser (the phone's own on Android), several files at
 * once; each chosen is a row already filled, with `values`. Closed without choosing, nothing is made. False where a
 * new row is not a file: the caller makes it.
 */
export async function newFiles(
  type: string,
  values: Record<string, DataValue> = {},
): Promise<boolean> {
  if (!(await newIsFile(type))) return false;
  if (hostRef.chooseFiles) {
    void addFilesTo(type, await hostRef.chooseFiles(), values);
    return true;
  }
  openChooser(
    (files) =>
      void addFilesTo(
        type,
        files.flatMap((f) => outgoing(f) ?? []),
        values,
      ),
  );
  return true;
}
/** The system's chooser, opened by the owner's own click (I-32), for the page to have the files; `accept`: which. */
function openChooser(then: (files: File[]) => void, accept = "") {
  const input = document.createElement("input");
  chooser = input;
  input.type = "file";
  input.multiple = true;
  input.accept = accept;
  input.onchange = () => {
    chooser = null;
    then([...(input.files ?? [])]);
  };
  chooser.showPicker();
}
/**
 * Files added to a collection (task 213): each goes up streamed, one after another in the order given, and is a row
 * of it the moment the server has it; one that cannot go in says why in its line, and the rest go on.
 */
export async function addFilesTo(
  type: string,
  files: readonly Outgoing[],
  values: Record<string, DataValue> = {},
) {
  if (!files.length) return;
  const change = (f: (l: readonly Upload[]) => readonly Upload[]) =>
    set((s) => ({ tableUploads: withUploads(s.tableUploads, type, f) }));
  const put = (key: string, u: Partial<Upload>) =>
    change((l) => l.map((x) => (x.key === key ? { ...x, ...u } : x)));
  const going = files.map((file) => ({ file, u: added(`t${nextUploadKey()}`, file) }));
  // What failed before is let go when more are added: most often, the same ones again.
  change((l) => [...l.filter((x) => x.state === "uploading"), ...going.map((g) => g.u)]);
  const place = uploadPlace(type, values);
  for (const { file, u } of going) {
    if (u.state !== "uploading") continue;
    let shown = 0;
    const end = addedEnd(
      await sendUp(
        file,
        (sent) => {
          const now = Date.now();
          if (now - shown < 120) return;
          shown = now;
          put(u.key, { sent });
        },
        place,
      ).catch(() => ({ error: "offline" as const })),
    );
    if ("why" in end) {
      put(u.key, { state: end.why === "too-big" ? "too-big" : "failed", why: end.why });
      continue;
    }
    change((l) => l.filter((x) => x.key !== u.key));
    putRow(type, end.row);
    rowsChanged(type);
  }
}
/** Takes the line of a file that could not be added off its table. */
export const forgetAdded = (type: string, key: string) =>
  set((s) => ({
    tableUploads: withUploads(s.tableUploads, type, (l) => l.filter((u) => u.key !== key)),
  }));

/** Whether a collection's rows, or its daughters', hold files. */
function filesUnder(type: string): boolean {
  const all = get().dataTypes ?? [];
  const under = (id: string | undefined, seen = 0): boolean =>
    id === type || (!!id && seen < 20 && under(all.find((x) => x.id === id)?.parent, seen + 1));
  return all.some((x) => x.fields.some((f) => f.type === "file") && under(x.id));
}
/**
 * Files that pages show are asked about before they go (problem 9): how many pages, and the owner's word. True to go
 * on: they are no files, no page shows them, or he said so.
 */
async function mayDeleteFiles(type: string, ids: string[]): Promise<boolean> {
  if (!get().dataTypes) await loadDataTypes();
  if (!filesUnder(type)) return true;
  let pages = 0;
  try {
    // What was just put in the open page or note counts too.
    await Promise.all([flushPage(), flushRowBody()]);
    pages = await agent.fileUses(ids);
  } catch (e) {
    // A server that does not count them yet deletes as it did; one out of reach would not delete either.
    if (e instanceof ApiError && e.status === 404) return true;
    toast((await notDone(e)) ?? whyNot(e, "row"));
    return false;
  }
  if (!pages) return true;
  get().fileUse?.answer(false);
  return new Promise((done) =>
    set({
      fileUse: {
        files: ids.length,
        pages,
        answer: (remove) => {
          set({ fileUse: null });
          done(remove);
        },
      },
    }),
  );
}

/**
 * Several rows to the trash at once (a table's selection), with one Undo for all of them. False when none went (the
 * owner kept files his pages show, or it failed).
 */
export async function deleteRows(
  type: string,
  ids: string[],
  quiet = false,
  /** Once nothing else is asked, before they go (the phone leaves the row's page). */
  going?: () => void,
): Promise<boolean> {
  if (readOnly(type) || !ids.length) return false;
  // One day of a repeated event: which ones go (D-143). What Boni takes back of its own asks nothing.
  const days = new Map(ids.map((id) => [id, dayOpened(id)]));
  const its = quiet ? [] : await repeatedOf(type, ids);
  const scope = its.length ? await askSeries("delete", type, its, ids.length, days) : null;
  if (its.length && !scope) return false;
  if (!(await mayDeleteFiles(type, ids))) return false;
  going?.();
  const series = scope && (scope !== "this" || its.some((r) => repeatsHere(type, r) === "one"));
  const t = get().t;
  // What was typed in the open one goes first, to come back with it.
  const v = get().view;
  const beside = get().side;
  if ((v.kind === "row" && ids.includes(v.id)) || (beside && ids.includes(beside.id)))
    await flushRowBody();
  const asked = placeNow();
  const was = get().rows[type]?.rows ?? [];
  const gone: string[] = [];
  // It is said by its name (task 225, problem 521), as the editor's «Eliminar» says an automation's (task 222).
  const name = titleHere(type, ids[0] as string);
  // Several at once, each lot off the screen as it goes; Boni's own one by one (a mother goes after her daughters).
  const lot = OWN(type) ? 1 : 10;
  let failed = "";
  let done: SeriesHere | null = null;
  const from = get().view;
  if (series) {
    const of = ids.map((id) => ({ id, ...(days.get(id) ? { day: days.get(id) } : {}) }));
    try {
      done = await sendSeries(type, { of, scope });
      gone.push(...done.gone);
    } catch (e) {
      toast(await seriesNot(type, e, from));
      return false;
    }
  }
  for (let i = 0; i < ids.length && !failed && !series; i += lot) {
    const now = ids.slice(i, i + lot);
    const done = await Promise.allSettled(
      // One in the trash already, sent there from another tab, goes from here too.
      now.map((id) => (OWN(type) ? agent.deleteRow(id) : broughtBack(removeRow(type, id)))),
    );
    const went = now.filter((_, k) => done[k]?.status === "fulfilled");
    gone.push(...went);
    if (ids.length > lot) dropRows(type, went);
    const no = done.find((d) => d.status === "rejected")?.reason;
    if (no) failed = (await notDone(no)) ?? (OWN(type) ? myDataError(no) : whyNot(no, "row"));
  }
  if (!gone.length && !done) {
    toast(failed);
    return false;
  }
  // What went is no longer in «Recientes» (a collection's or a page's row, what it stands for); undone, it is again.
  const recent = get().recent;
  const shownAs = (id: string) => (type === MY_DATA ? (dataRowTarget(id) ?? id) : id);
  forgetRecent(...gone.map(shownAs));
  if (type === MY_DATA) void afterMyData();
  dropRows(type, gone);
  set({ trail: withoutRows(get().trail, gone), ahead: withoutRows(get().ahead, gone) });
  // Deleted from its own page: its collection, or where it was opened from (problem 311).
  const at = get().view;
  const open = at.kind === "row" && gone.includes(at.id) ? at : null;
  if (open) leaveRow(open);
  const wasBeside = beside && gone.includes(beside.id) && get().side?.id === beside.id;
  if (wasBeside) closePanel();
  if (done) void seriesShown(type, from);
  else rowsChanged(type);
  void loadTree();
  // From its own page, the place left for: Ctrl+Z is pressed there now.
  const place = open ? placeNow() : asked;
  const back = async (ids: string[]) => {
    const left: string[] = [];
    const again: string[] = [];
    let why: unknown = null;
    const from = get().view;
    if (done)
      try {
        await done.undo();
        for (const id of ids) isBack(id);
        void seriesShown(type, from);
      } catch (e) {
        // Out of reach it can be asked for again; changed since, it is said once.
        if (unreached(e)) addStep(place, { undo: () => back(ids) });
        toast(e instanceof ApiError && e.status === 409 ? t("log.cannotUndo") : whyNot(e, "row"));
        return;
      }
    for (let i = 0; i < ids.length && !done; i += lot) {
      const now = ids.slice(i, i + lot);
      const done = await Promise.allSettled(now.map((id) => bringRowBack(id)));
      for (const [k, d] of done.entries()) {
        if (d.status === "fulfilled") continue;
        left.push(now[k] as string);
        // Why the ones that can come back did not, before what is gone for good.
        if (!isPurged(d.reason)) again.push(now[k] as string);
        if (!why || (isPurged(why) && !isPurged(d.reason))) why = d.reason;
      }
    }
    if (left.length) toast(whyNot(why, "row"));
    // What did not come back can be asked for again; deleted for good, it is said once and the keys go on to the
    // change before it (task 244).
    if (again.length) addStep(place, { undo: () => back(again) });
    if (left.length === ids.length && !done) return;
    // In one read in parts, where they were on the screen: the parts are put together with what is there.
    const cur = get().rows[type];
    if (cur && was.length > FIRST_PART) {
      const came = ids.filter((id) => !left.includes(id));
      set({ rows: { ...get().rows, [type]: { ...cur, rows: backInPlace(cur.rows, was, came) } } });
    }
    rowsChanged(type);
    const still = left.map(shownAs);
    recentBack(recent.filter((r) => !still.includes(r.id)));
    if (type === MY_DATA) await afterMyData();
    else await Promise.all([loadRows(type), loadTree()]);
    if (open && !left.includes(open.id)) await openRow(open.type, open.id);
    if (wasBeside && !left.includes(beside.id) && !get().panel && placeNow() === place)
      await openRowBeside(beside.type, beside.id);
  };
  // One notice at a time: what stays is said in the same one, with why.
  const said = failed
    ? `${t("db.deletedSome", { n: gone.length, of: ids.length })} ${failed}`
    : scope && scope !== "this"
      ? t(
          ids.length > 1
            ? "series.deletedSeveral"
            : scope === "all"
              ? "series.deleted"
              : "series.deletedFrom",
        )
      : ids.length === 1
        ? type === SYS.automations.id && name
          ? t("auto.removed", { name })
          : t("db.deleted", { title: name || t("page.untitled") })
        : t("db.deletedN", { n: series ? ids.length : gone.length });
  if (!quiet || failed) toastUndo(said, () => back(gone), place);
  return true;
}

// ---------- what the phone's «+» made, left with nothing written (task 225, problem 358) ----------
type Made =
  | { kind: "page"; id: string }
  | { kind: "row"; id: string; type: string; first: DataRow };
/** The page or row the phone's «+» made in this visit; none once it is left. */
export let madeByPlus: { it: Made; sent: Promise<unknown> } | null = null;
export const setMadeByPlus = (to: { it: Made; sent: Promise<unknown> } | null) => {
  madeByPlus = to;
};
export const onScreen = (it: Made, v: View) => v.kind === it.kind && v.id === it.id;
/** «+» › «Página» on the phone. */
export function newPageByPlus() {
  const sent = newPage();
  const v = get().view;
  if (v.kind === "page") madeByPlus = { it: { kind: "page", id: v.id }, sent };
}
/** A row «+» just made on the phone, open with the caret in its title. */
export async function openRowByPlus(type: string, row: DataRow) {
  const it: Made = { kind: "row", id: row.id, type, first: row };
  const { view } = get();
  // Gone elsewhere while the server made it: he is not taken away from there, and no empty row is left (task 332).
  if (view.kind !== "collection" || view.type !== type) return dropIfEmpty(it, Promise.resolve());
  await openNewRow(type, row.id, row);
  if (onScreen(it, get().view)) madeByPlus = { it, sent: Promise.resolve() };
}
/**
 * To the trash, by the way of any other, only if it is as it was made in the server's copy too, and nothing of it is
 * on its way, kept or failed: what the person wrote is never what goes.
 */
export async function dropIfEmpty(it: Made, sent: Promise<unknown>) {
  try {
    await sent;
    // What a field saves as it goes off the screen is among the unsent by then.
    await new Promise((ok) => setTimeout(ok));
    await (it.kind === "page" ? pageSaved(it.id) : flushRowBody());
    const kept = () =>
      unsent.some((w) => w.id === it.id) ||
      get().held.some((h) => h.id === it.id) ||
      hasUnread(it.id) ||
      onScreen(it, get().view);
    if (kept()) return;
    if (!(await stillEmpty(it))) {
      // Another tab may have written it: the list says so.
      if (it.kind === "page") await loadPages();
      return;
    }
    if (kept()) return;
    if (it.kind === "page") await deletePage(it.id, true);
    else await deleteRows(it.type, [it.id], true);
    forgetRecent(it.id);
  } catch {
    // It cannot be asked: it stays.
  }
}
async function stillEmpty(it: Made): Promise<boolean> {
  if (it.kind === "page") {
    if (get().pages?.some((p) => p.parent === it.id) || get().pageChats[it.id]) return false;
    const page = await agent.page(it.id);
    return (
      !!page &&
      !page.unreadable &&
      !page.title.trim() &&
      !page.icon &&
      page.spec.blocks.every((b) => b.type === "text" && !b.text)
    );
  }
  if (get().longNotes[it.id] !== undefined) return false;
  const made = madeHere.row(it.id);
  const row = made ? rowOfMade(made) : await agent.dataRow(it.id);
  return !!row && !row.body?.trim() && same(filled(row.values), filled(it.first.values));
}

export const deleteRow = (type: string, id: string, going?: () => void) =>
  deleteRows(type, [id], false, going);
