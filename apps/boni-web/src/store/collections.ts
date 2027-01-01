/**
 * The collections' tree and columns, and going to what is under «Mis datos»: a collection, an automation, a run, the
 * map.
 */

import { dataRowTarget, mapNodeOfRow, SYS } from "@boni/views";
import type { CellName, DataType, Origin, RolesEdit, TrashedColumn, Tree } from "../core/agent.ts";
import { ApiError } from "../core/api.ts";
import { readKept, restored, toKept } from "../core/boniWindow.ts";
import { withQueued } from "../core/drafts.ts";
import { localeOf, moment } from "../core/format.ts";
import { readJson } from "../core/storage.ts";
import { unsent as notHere } from "../core/talk.ts";
import { withoutField } from "../core/viewColumns.ts";
import { phoneLayout } from "../host.ts";
import type { T } from "../i18n.ts";
import {
  agent,
  agentApi,
  offlineCopy,
  orOffline,
  rowsChanged,
  setListsMissed,
  unreached,
  whyNot,
} from "./connection.ts";
import { loadTurns, notArrived, waited } from "./conversations.ts";
import { broughtBack, quickWrites } from "./editing.ts";
import { notDone, orKept } from "./kept.ts";
import { keep, loadPages } from "./lists.ts";
import { forgetRecent, noteRecent } from "./recent.ts";
import {
  type AuditFilter,
  type ChatEntry,
  errorText,
  FILES,
  type Fold,
  get,
  type Quick,
  type State,
  set,
  store,
  type View,
} from "./state.ts";
import { placeNow, toast, toastUndo } from "./toasts.ts";
import { dropRows, keepViews, loadDataTypes, loadRows } from "./views.ts";

// ------------------------------------------------------------------ databases (plan PR 19)
/** Why a collection was not made or renamed. */
export const treeError = (e: unknown) => whyNot(e, "collection");

/** The sidebar's tree, again from the server. */
export async function loadTree(): Promise<Tree | null> {
  try {
    const tree = await orKept(
      "tree",
      (a) => a.tree(),
      (kept) => !get().tree && set({ tree: kept }),
    );
    set({ tree });
    return tree;
  } catch {
    setListsMissed(true);
    return get().tree;
  }
}

/**
 * A new collection made from a picker (the inbox's correction, task 53): its id, with the types and the tree
 * reloaded; null when it was not made (a taken name says so).
 */
export async function createCollectionNamed(name: string): Promise<string | null> {
  try {
    const id = await agent.createCollection(name);
    await Promise.all([loadDataTypes(), loadTree()]);
    return id || null;
  } catch (e) {
    toast(treeError(e));
    return null;
  }
}

/** A new collection (at the root or inside `parent`), opened on its page unless `stay`. Whether it was made. */
/**
 * A new collection (inside `parent`), opened unless `stay`; its id, or null when it could not be made. What it changes
 * shows everywhere at once, «Mis datos»'s rows too (task 77: made from the diagram, the table did not show it).
 */
export async function newCollection(
  name: string,
  parent?: string,
  stay = false,
): Promise<string | null> {
  try {
    const id = await agent.createCollection(name, parent);
    await afterMyData();
    if (id && !stay) openCollection(id);
    return id ?? null;
  } catch (e) {
    toast(treeError(e));
    return null;
  }
}

/** A collection's new name from the sidebar's menu (task 42): at once in the tree; a taken name says so. */
export async function renameCollection(type: string, name: string) {
  const tree = get().tree;
  if (tree)
    set({
      tree: {
        ...tree,
        collections: tree.collections.map((c) => (c.id === type ? { ...c, name } : c)),
      },
    });
  try {
    await agent.renameCollection(type, name);
  } catch (e) {
    toast(treeError(e));
  }
  await afterMyData();
}

/** A collection out of the tree: only an empty one (otherwise it says why). Its row of «Mis datos» brings it back. */
export async function deleteCollection(type: string): Promise<boolean> {
  const t = get().t;
  const name = get().dataTypes?.find((x) => x.id === type)?.name ?? "";
  try {
    await agent.deleteCollection(type);
    forgetRecent(type);
    await afterMyData();
    toastUndo(t("tree.deleted", { name }), () =>
      broughtBack(agent.restoreRow(SYS.data.row + type))
        .then(() => afterMyData())
        .catch((e) => toast(treeError(e))),
    );
    return true;
  } catch (e) {
    toast(treeError(e));
    return false;
  }
}

// ---------- a collection's columns (task 40: as Notion's properties) ----------
export const columnError = (e: unknown) => whyNot(e, "column");

/** A new column with its name and kind; false when the server said no (said in a toast). */
export async function addColumn(type: string, name: string, kind: string): Promise<boolean> {
  try {
    await agent.addColumn(type, { name, type: kind });
    await loadDataTypes();
    return true;
  } catch (e) {
    toast(columnError(e));
    return false;
  }
}

/**
 * A column put beside another (`side`) or a duplicate of one (`copy`, its values with it), from a column's menu (task
 * 76): its id, or "" when the server said no (said in a toast). The toast's «Deshacer» takes it out again.
 */
export async function addColumnBeside(
  type: string,
  col: {
    name: string;
    kind?: string;
    beside?: { field: string; side: "left" | "right" };
    copy?: string;
  },
): Promise<string> {
  try {
    const { kind, ...rest } = col;
    const id = await agent.addColumn(type, { ...rest, ...(kind ? { type: kind } : {}) });
    // A copy brings its values: the rows are read again with them.
    await Promise.all([loadDataTypes(), col.copy ? loadRows(type) : null]);
    const made = get()
      .dataTypes?.find((x) => x.id === type)
      ?.fields.find((f) => f.id === id);
    toastUndo(
      get().t(col.copy ? "db.col.duplicated" : "db.col.added", { name: made?.name ?? col.name }),
      () =>
        agent
          .removeColumn(type, id)
          .then(() => loadDataTypes())
          .catch((e) => toast(columnError(e))),
    );
    return id;
  } catch (e) {
    toast(columnError(e));
    return "";
  }
}

/** A column's name, kind or options changed; false when the server said no (said in a toast). */
export async function changeColumn(
  type: string,
  field: string,
  change: {
    name?: string;
    type?: string;
    options?: { id?: string; name: string; color?: string }[];
    /** The options those were made from (D-150). */
    was?: { id?: string; name: string; color?: string }[];
  },
): Promise<boolean> {
  try {
    await agent.changeColumn(type, field, change);
    await loadDataTypes();
    return true;
  } catch (e) {
    toast(columnError(e));
    return false;
  }
}

/** The columns and the rows of a collection read again: a change of its columns changed its values too. */
const freshColumns = (type: string) => Promise.all([loadDataTypes(), loadRows(type)]);

/** A change of a column's kind or values taken back, by its operation. */
async function undoColumn(type: string, field: string, undo: number) {
  try {
    await agent.restoreColumn(type, field, undo);
    await freshColumns(type);
  } catch (e) {
    // A value of it written since: taking the change back would overwrite or empty it, so it stays, on screen too.
    if (e instanceof ApiError && e.code === "changed") {
      toast(get().t("db.col.undoChanged"));
      await freshColumns(type);
    } else
      toast(columnError(e), {
        label: get().t("toast.undo"),
        run: () => void undoColumn(type, field, undo),
      }); // not done (no network, say): offered again
  }
}

/** A value out of a list, and out of the rows that have it (task 219); the toast's «Deshacer» brings it back to them. */
export async function removeOption(
  type: string,
  field: string,
  name: string,
  options: { id?: string; name: string; color?: string }[],
  was: { id?: string; name: string; color?: string }[],
) {
  const place = placeNow();
  // The server says in how many rows it is, and takes it out when told that number.
  const send = (empty?: number) =>
    agent.changeColumn(type, field, { options, was, ...(empty ? { empty } : {}) });
  try {
    const { undo, emptied } = await send().catch((e) => {
      if (e instanceof ApiError && e.code === "would-empty" && isCount(e.body))
        return send(e.body.count);
      throw e;
    });
    await freshColumns(type);
    const said = get().t(
      !emptied
        ? "db.col.optionGone"
        : emptied === 1
          ? "db.col.optionGone.one"
          : "db.col.optionGone.n",
      { name, n: emptied ?? 0 },
    );
    if (undo === undefined) toast(said);
    else toastUndo(said, () => undoColumn(type, field, undo), place);
  } catch (e) {
    toast(columnError(e));
  }
}

/**
 * A column's kind changed (task 209). When values would be left empty (not valid in the new kind: a text that is no
 * address, as a link) the server changes nothing and says how many: that number is answered, for the menu to ask
 * with a second click, which sends it again with `empty`. Changed, the open tables show their rows as they are now,
 * and the toast's «Deshacer» brings back the kind and every value, as a column's deletion does. "failed": the server
 * said no (said in a toast).
 */
export async function changeColumnKind(
  type: string,
  field: string,
  kind: string,
  empty?: number,
): Promise<"done" | "failed" | number> {
  const t = get().t;
  const place = placeNow();
  const fresh = () => freshColumns(type);
  const kindToast = (n?: number) =>
    n ? t(n === 1 ? "db.col.emptied.one" : "db.col.emptied", { n }) : t("db.col.kindChanged");
  try {
    // The number it asked with: the server asks again if another value would be emptied by now (task 209).
    const { undo, emptied } = await agent.changeColumn(type, field, {
      type: kind,
      ...(empty ? { empty } : {}),
    });
    await fresh();
    if (undo === undefined) toast(kindToast(emptied));
    else toastUndo(kindToast(emptied), () => undoColumn(type, field, undo), place);
    return "done";
  } catch (e) {
    if (e instanceof ApiError && e.code === "would-empty" && isCount(e.body)) return e.body.count;
    // Cut at the hosts' limit: the server may have done it all the same, so its columns say which (with no Undo here:
    // its operation came in the answer that did not arrive).
    if (unreached(e)) {
      const now = (await loadDataTypes())?.find((x) => x.id === type)?.fields;
      if (now?.find((f) => f.id === field)?.type === kind) {
        await loadRows(type);
        toast(kindToast(empty));
        return "done";
      }
    }
    // The one kind the menu offers to change only while it is empty: a column that links.
    toast(e instanceof ApiError && e.code === "in-use" ? t("db.col.hasLinks") : columnError(e));
    return "failed";
  }
}
const isCount = (b: unknown): b is { count: number } =>
  typeof b === "object" &&
  b !== null &&
  typeof (b as { count?: unknown }).count === "number" &&
  (b as { count: number }).count > 0;

/** A column out, its values kept: the toast's «Deshacer» brings it back. */
export async function removeColumn(type: string, field: string, name: string) {
  const place = placeNow();
  try {
    await agent.removeColumn(type, field);
    // Its filter, its order and the rest go from every view with it, and come back with it (task 219).
    const was = get().dataTypes?.find((x) => x.id === type)?.rowUi.views ?? [];
    const without = was.map((v) => withoutField(v, field));
    if (JSON.stringify(without) !== JSON.stringify(was)) keepViews(type, was, without);
    await loadDataTypes();
    toastUndo(
      get().t("db.col.deleted", { name }),
      () =>
        agent
          .restoreColumn(type, field)
          .then(() => {
            // A view changed meanwhile stays as it was left.
            const now = get().dataTypes?.find((x) => x.id === type)?.rowUi.views ?? [];
            const back = now.map((v) => {
              const i = without.findIndex((w) => JSON.stringify(w) === JSON.stringify(v));
              return was[i] ?? v;
            });
            if (JSON.stringify(back) !== JSON.stringify(now)) keepViews(type, now, back);
            return loadDataTypes();
          })
          .catch((e) => toast(columnError(e))),
      place,
    );
  } catch (e) {
    toast(columnError(e));
  }
}

/** The deleted columns, for «Papelera» while it is open (TrashColumns.tsx); its own load, apart from the pages'. */
export async function loadTrashColumns() {
  try {
    set({ trashColumns: await agent.trashedColumns() });
  } catch {
    toast(orOffline("page.loadError"));
  }
}
export const closeTrashColumns = () => set({ trashColumns: null });

/** A deleted column back in its collection with its values; the list is read again also when it could not be. */
export async function restoreTrashedColumn(c: TrashedColumn) {
  try {
    await agent.restoreColumn(c.type, c.id);
    toast(get().t("db.col.restored", { name: c.name }));
    await loadDataTypes();
  } catch (e) {
    toast(columnError(e));
  }
  await loadTrashColumns();
}

/** Who reads and writes each collection (F6): asked when a diagram opens. */
export async function loadDataUsage() {
  try {
    set({ dataUsage: await agent.dataUsage() });
  } catch {
    // the diagram shows without it
  }
}

/**
 * A relation drawn from one collection to another in a diagram (F6): a column of the first named as the second,
 * one record; the toast's «Deshacer» takes it out again.
 */
export async function addRelation(type: string, target: string): Promise<boolean> {
  const types = get().dataTypes ?? [];
  const from = types.find((x) => x.id === type);
  const to = types.find((x) => x.id === target);
  if (!from || !to) return false;
  let name = to.name;
  for (let n = 2; from.fields.some((f) => f.name.toLowerCase() === name.toLowerCase()); n++)
    name = `${to.name} ${n}`;
  try {
    const id = await agent.addRelation(type, { name, target });
    await afterMyData();
    toastUndo(get().t("data.related", { from: from.name, to: to.name }), () =>
      removeColumn(type, id, name),
    );
    return true;
  } catch (e) {
    toast(columnError(e));
    return false;
  }
}

/** A collection moved under another (`null`: the root), or a record to another collection. */
export async function moveInTree(
  what: { collection: string } | { row: string },
  to: string | null,
): Promise<boolean> {
  try {
    if ("collection" in what) await agent.moveCollection(what.collection, to);
    else if (to) await agent.moveRow(what.row, to);
    rowsChanged();
    await afterMyData();
    return true;
  } catch (e) {
    toast(treeError(e));
    return false;
  }
}

/** A record to another collection, from its row's «Mover a» (F10, `entities.move`); its toast's Undo takes it back. */
export async function moveRowTo(from: string, id: string, to: string) {
  const t = get().t;
  const name = get().dataTypes?.find((x) => x.id === to)?.name ?? "";
  const place = placeNow();
  let left: string[];
  try {
    left = await agent.moveRow(id, to);
  } catch (e) {
    return toast(treeError(e));
  }
  dropRows(from, [id]);
  rowsChanged(from);
  rowsChanged(to);
  void loadTree();
  toastUndo(
    left.length
      ? t("db.movedToLeft", { name, columns: left.join(", ") })
      : t("db.movedTo", { name }),
    () =>
      agent
        .moveRow(id, from)
        .then(() => {
          rowsChanged(from);
          rowsChanged(to);
          return Promise.all([loadRows(from), loadTree()]);
        })
        .catch(() => toast(t("tree.failed"))),
    place,
  );
}

/** Whether a collection's records with a note show in the tree (the account's choice, on every device). */
export async function setNotesInTree(type: string, notes: boolean) {
  const tree = get().tree;
  if (tree)
    set({
      tree: {
        ...tree,
        collections: tree.collections.map((c) => (c.id === type ? { ...c, notes } : c)),
      },
    });
  try {
    await agent.setNotesInTree(type, notes);
  } catch {
    toast(get().t("tree.failed"));
  }
  await loadTree();
}
/** «Formulario rápido» of a collection (D-177): what changes of it, on the screen at once. */
export async function setQuick(
  type: DataType,
  change: { on?: boolean; label?: string; skip?: string[] },
): Promise<boolean> {
  const { t } = get();
  const before = quickWrites.get(type.id);
  const was = before?.quick ?? type.quick;
  if (!was) return false;
  const quick = {
    ...was,
    ...(change.on === undefined ? {} : { on: change.on }),
    ...(change.label === undefined ? {} : { label: change.label }),
    ...(change.skip ? { asks: was.may?.filter((f) => !change.skip?.includes(f)) } : {}),
  };
  const put = (q: Quick) =>
    set({ dataTypes: get().dataTypes?.map((d) => (d.id === type.id ? { ...d, quick: q } : d)) });
  // A list asked for before this is saved does not say it: until its last write is in, this stands.
  const write = (before?.sent ?? Promise.resolve()).then(() => agent.setQuick(type.id, change));
  const mine = { quick, saved: before?.saved ?? was, sent: write.catch(() => undefined) };
  quickWrites.set(type.id, mine);
  const last = () => quickWrites.get(type.id) === mine && quickWrites.delete(type.id);
  put(quick);
  try {
    await write;
  } catch (e) {
    if (last()) put(mine.saved);
    toast((await notDone(e)) ?? t("quick.failed"));
    return false;
  }
  if (last()) await loadDataTypes();
  else {
    const next = quickWrites.get(type.id);
    if (next) next.saved = quick;
  }
  return true;
}

/**
 * A collection's roles given or taken away (docs/clases.md §6): `roles` names only what changes; the toast's
 * «Deshacer» puts back what it had of its own.
 */
export async function setRoles(type: DataType, edit: RolesEdit) {
  const t = get().t;
  const given = new Set(type.givenRoles ?? []);
  const { roles, ticks } = edit;
  const before: RolesEdit = {
    ...(roles && {
      roles: Object.fromEntries(
        Object.keys(roles).map((r) => [r, given.has(r) ? null : (type.roles?.[r] ?? null)]),
      ),
    }),
    ...(ticks && {
      ticks: {
        ...("all" in ticks ? { all: type.ticks?.all ?? null } : {}),
        ...("look" in ticks ? { look: type.ticks?.look ?? null } : {}),
      },
    }),
  };
  const made = typeof roles?.done === "object" && roles.done !== null;
  try {
    const now = await agent.setRoles(type.id, edit);
    await loadDataTypes();
    toastUndo(t("roles.changed"), async () => {
      try {
        await agent.setRoles(type.id, before);
        // The column made for it goes too, to the trash: a tick given meanwhile is not lost.
        if (made && now.done) await agent.removeColumn(type.id, now.done);
        await loadDataTypes();
      } catch (e) {
        toast(errorText(t, e));
      }
    });
  } catch (e) {
    toast(errorText(t, e));
  }
}
/** «Todas las páginas»: the whole tree, with what manages it. */
export const showAllPages = () => {
  set({ view: { kind: "allPages" }, panel: null });
  void loadDataTypes();
  void loadTree();
};
/** «Hoy»: it asks for its list by itself (TodayView.tsx). */
export const showToday = () => set({ view: { kind: "today" }, panel: null });
/** «Automatizaciones»: its views, as last left on this device. */
export const showAutomations = () => set({ view: { kind: "flows" }, panel: null });
/** «Paquetes», over «Automatizaciones»' list (AU-145): from its «⋯» and from «Buscar». */
export const showPackages = () => {
  const { view } = get();
  const there = view.kind === "flows" && view.automation === undefined;
  set({
    ...(phoneLayout() ? { tab: "pages" as const } : {}),
    ...(there ? {} : { view: { kind: "flows" as const }, panel: null }),
    packagesOpen: true,
  });
};
let runStarts = 0;
/** An automation's screen, on its «Ejecuciones» with `runs`, or on the cell `cell`. */
export const automationView = (
  id: string | null,
  runs?: { run?: string; start?: boolean },
  cell?: CellName,
): View => ({
  kind: "flows",
  automation: id,
  ...(runs
    ? {
        runs: {
          ...(runs.run ? { run: runs.run } : {}),
          ...(runs.start ? { start: ++runStarts } : {}),
        },
      }
    : {}),
  ...(cell ? { cell } : {}),
});
/** An automation in its editor; null: «Nueva», the empty canvas, with nothing saved (AU-61). */
export const showAutomation = (
  id: string | null,
  runs?: { run?: string; start?: boolean },
  cell?: CellName,
) =>
  set({
    // On the phone it is seen in «Páginas», whichever tab it was opened from.
    ...(phoneLayout() ? { tab: "pages" as const } : {}),
    view: automationView(id, runs, cell),
    panel: null,
  });
/** The automation whose editor opens «Publicar» as soon as its draft is here, once, and the view it was asked in. */
let toPublish: { id: string; view: View } | null = null;
/** «Publicar» of a notice (AU-95, D-190): the automation in its editor, on the screen that says what it will do. */
export function showToPublish(id: string) {
  showAutomation(id);
  toPublish = { id, view: get().view };
}
/** Whether «Publicar» was asked of `id` and not opened yet, nor left for another view since; asking it takes it. */
export function takeToPublish(id: string): boolean {
  if (toPublish?.id !== id || toPublish.view !== get().view) return false;
  toPublish = null;
  return true;
}
let mapAsks = 0;
/**
 * «Ver en el mapa» of a row: an automation's that one, a row of «Mis datos» what it is (Boni's own
 * records are on no map), any other its collection.
 */
export function showMapOf(type: string, row: string) {
  if (type === SYS.automations.id) {
    // An automation not published yet is on no map (AU-47): the map opens and says so.
    return showMap(mapNodeOfRow(row));
  }
  if (type === SYS.data.id) {
    const id = dataRowTarget(row);
    if (!id) return showMap(null);
    const def = get().dataTypes?.find((x) => x.id === id);
    if (def?.system) return showMap(null);
    return def ? showMap(`col:${id}`) : showMap(`page:${id}`, { pages: true });
  }
  showMap(`col:${type}`);
}
/**
 * «Ver en el mapa» (docs/sistema.md §4.4; I-25): «Automatizaciones» on its map, with this in the centre (a map node's
 * id: `col:<collection>`, `auto:<id>`, `page:<id>`, `boni:chat`…); `pages`: with the pages shown while it is there (a
 * page); `run`: that run drawn on it, of `automation` when it is an automation's.
 */
export const showMap = (
  center: string | null,
  o: {
    pages?: boolean;
    run?: string;
    automation?: string;
    origin?: { title: string; origin: Origin };
  } = {},
) => {
  const s = get();
  // On the phone «Automatizaciones» lives in «Páginas»: the map opens there, and Back returns to where it was asked
  // from (a run's «Recorrido» in the Registro or the Bandeja, task 90).
  const away = phoneLayout() && s.tab !== "pages";
  set({
    ...(away ? { tab: "pages" as const } : {}),
    view: {
      kind: "flows",
      map: {
        center,
        ...(o.pages ? { pages: true } : {}),
        // A run drawn on it (§4.4, «una ejecución encima»): the way it went.
        ...(o.run ? { run: o.run } : {}),
        ...(o.automation ? { automation: o.automation } : {}),
        ...(o.origin ? { origin: o.origin } : {}),
        ...(away || (o.run && s.view.kind !== "flows")
          ? { back: { tab: s.tab, view: s.view } }
          : {}),
        n: ++mapAsks,
      },
    },
    panel: null,
    settingsOpen: false,
  });
};

/**
 * A run's «Recorrido» (task 90; decided 2026-11-06: with the map, a separate run view has no purpose): the
 * map with that run drawn on it, centred on where it belongs (its automation, the conversation, the reviewer, the Bandeja),
 * its words in its card. The Registro keeps the list of runs and each one's words.
 */
export const showRun = (run: string) => showMap(null, { run });
/** Back to where a run's «Recorrido» was asked from; false when the map was opened by itself. */
export function leaveRun(): boolean {
  const v = get().view;
  const back = v.kind === "flows" ? v.map?.back : undefined;
  if (back) set(back);
  return !!back;
}

/**
 * «¿De dónde viene?» of a record (docs/sistema.md §4.4): what an automation or the conversation proposed or wrote, on the map
 * with that run drawn on it and the way it came told in words; what someone wrote, said in a notice.
 */
export async function showOrigin(id: string, title: string) {
  const t = get().t;
  let o: Origin | null = null;
  try {
    o = await agentApi.origin(id);
  } catch (e) {
    return toast(errorText(t, e));
  }
  if (!o) return toast(t("origin.none"));
  if (o.run)
    return showMap(o.run.owner ?? (o.run.flow ? `auto:${o.run.flow}` : "boni:chat"), {
      run: o.run.id,
      origin: { title, origin: o },
    });
  const a = o.automation;
  if (a?.drawn)
    return showMap(`auto:${a.id}`, {
      run: a.run,
      automation: a.id,
      origin: { title, origin: o },
    });
  toast(originText(t, o));
}

/** Who wrote a record no run made, in words («Lo escribiste tú, en portatil, el 5 nov 12:10»). */
export function originText(t: T, o: Origin): string {
  const locale = localeOf(get().settings.language);
  const when = moment(o.at, locale);
  // Made from a stretch of what Boni records: that says more than who pressed.
  if (o.series)
    return t(o.series.id === "location" ? "origin.location" : "origin.series", {
      from: moment(o.series.from, locale),
      to: moment(o.series.to, locale),
    });
  // An automation's (one that the map does not have, not published now): it says which, whoever it writes as.
  if (o.automation) return t("origin.automation", { name: o.automation.name, when });
  if (o.by === "user")
    return o.device ? t("origin.user.on", { device: o.device, when }) : t("origin.user", { when });
  if (o.by === "assistant") return t("origin.assistant", { name: o.device ?? "", when });
  if (o.by === "guest") return t("origin.guest", { name: o.device ?? "", when });
  return t(`origin.${o.by}`, { when });
}

/**
 * The sidebar's folding, kept on this device: `sections` lists the folded sections, `branches` the unfolded
 * branches of the tree, `pages` the pages folded over their subpages. Flips `id` in its list, or sets it (`on`: in
 * the list).
 */
export function toggleFold(kind: keyof Fold, id: string, on?: boolean) {
  const cur = get().fold[kind];
  const want = on ?? !cur.includes(id);
  if (want === cur.includes(id)) return;
  const fold = { ...get().fold, [kind]: want ? [...cur, id] : cur.filter((x) => x !== id) };
  set({ fold });
  void keep(FILES.sidebar, fold);
}

/** What the window opened on by itself, by its `openKey`, until something else is opened (problems 373 and 447). */
export let leftOn = "";
export const setLeftOn = (to: typeof leftOn) => {
  leftOn = to;
};
/** Which thing is open, whatever else its view says (where it was opened from, a title). */
export const openKey = (v: State["view"]) =>
  v.kind === "row"
    ? `row:${v.id}`
    : v.kind === "page"
      ? `page:${v.id}`
      : v.kind === "collection"
        ? `collection:${v.type}`
        : v.kind;

/**
 * What is open shows lit in the sidebar's «Páginas» (decided 2026-10-30): the section unfolded, and the collections
 * above it, a record's own collection when its notes show there, and the pages above a page. Only when something else
 * is opened (or the tree arrives), so a branch folded by hand stays folded; what the window opens on as it was left
 * unfolds nothing (`leftOn`).
 */
export function revealInTree() {
  const { view, tree, pages, dataTypes, fold } = get();
  const want: string[] = [];
  const above = new Set<string>();
  if (view.kind === "row" || view.kind === "collection") {
    const byId = new Map((tree?.collections ?? []).map((c) => [c.id, c]));
    let c = byId.get(view.type);
    if (!c && dataTypes?.some((x) => x.id === view.type && x.system)) want.push("boni");
    if (view.kind === "row" && c?.notes && tree?.notes.some((n) => n.id === view.id))
      want.push(c.id);
    for (let i = 0; c?.parent && i < 20; i++) {
      want.push(c.parent);
      c = byId.get(c.parent);
    }
  } else if (view.kind === "page") {
    if (pages?.some((p) => p.id === view.id && p.template)) want.push("boni");
    for (let at = pages?.find((p) => p.id === view.id)?.parent; at && !above.has(at); ) {
      above.add(at);
      at = pages?.find((p) => p.id === at)?.parent;
    }
  } else return;
  const branches = [...new Set([...fold.branches, ...want])];
  const sections = fold.sections.filter((x) => x !== "pages");
  const folded = fold.pages.filter((x) => !above.has(x));
  if (
    branches.length === fold.branches.length &&
    sections.length === fold.sections.length &&
    folded.length === fold.pages.length
  )
    return;
  const next = { sections, branches, pages: folded };
  set({ fold: next });
  void keep(FILES.sidebar, next);
}

/**
 * Boni's window as the device kept it (I-35): where it was, how (closed, floating, docked), the last conversation with
 * its turns, and the drafts. From then on each change is kept, a moment after the last (one write for a burst of
 * typing or a drag), and at once when the window goes.
 */
export let keepingWindow = false;
export let windowTimer: ReturnType<typeof setTimeout> | undefined;
export const setWindowTimer = (to: ReturnType<typeof setTimeout> | undefined) => {
  windowTimer = to;
};
export async function restoreBoniWindow() {
  const k = readKept(await readJson<unknown>(store, FILES.boniWindow));
  const s = get();
  const now = {
    mode: s.boniWindow,
    place: s.boniPlace,
    conversation: s.conversationId,
    drafts: s.chatDrafts,
  };
  const r = restored(now, k, s.view.kind === "chat");
  set({
    boniWindow: r.mode,
    boniPlace: r.place,
    conversationId: r.conversation,
    chatDrafts: r.drafts,
    ...(r.mode === "right" && s.boniWindow === "closed" ? { inboxOpen: false } : {}),
  });
  keepingWindow = true;
  const id = get().conversationId;
  if (id && id === k.conversation && !s.conversationId) await loadTurns(id, true);
}
/** The bars as they are kept: with what waits to be sent and what did not arrive, which only this window has. */
export const draftsToKeep = (s: State, which = notHere) =>
  withQueued(s.chatDrafts, [
    ...notArrived(s.conversationId, s.chat, which),
    ...Object.entries(s.chatsAway).flatMap(([id, chat]) => notArrived(id, chat, which)),
    ...s.chatQueue.map(waited),
  ]);
/** Not at the server as far as is known, or on its way there: closed now, nobody hears whether it arrives. */
const maybeNotHere = (e: ChatEntry) => notHere(e) || (!!e.sent && !e.result && !e.error);
export function keepBoniWindow() {
  windowTimer = undefined;
  const s = get();
  void keep(
    FILES.boniWindow,
    toKept({
      mode: s.boniWindow,
      place: s.boniPlace,
      conversation: s.conversationId,
      // A message that waits is not sent yet: closed now, it comes back to the bar.
      drafts: draftsToKeep(s, maybeNotHere),
    }),
  );
}
export function flushBoniWindow() {
  if (!windowTimer) return;
  clearTimeout(windowTimer);
  keepBoniWindow();
}
export const showAudit = (filter: AuditFilter) => {
  set({ view: { kind: "audit", filter }, panel: null });
  void loadDataTypes();
};
/** The row whose page was just left for its collection: its view gives it the focus back, once (task 219). */
let rowLeft: string | null = null;
export const rowJustLeft = () => rowLeft;
export const forgetRowLeft = () => {
  rowLeft = null;
};
export const openCollection = (type: string) => {
  // «Automatizaciones» is a section of its own (its row in «Mis datos» opens it there).
  if (type === SYS.automations.id) return showAutomations();
  const from = get().view;
  rowLeft = from.kind === "row" && from.type === type ? from.id : null;
  set({ view: { kind: "collection", type }, panel: null });
  offlineCopy.opened(type);
  const name = get().dataTypes?.find((x) => x.id === type)?.name;
  if (name) noteRecent({ kind: "collection", id: type, title: name });
};

/**
 * After a change in «Mis datos»: what it changed shows everywhere (the sidebar's tree and pages, the collections) and
 * its rows again (a mother renamed is her daughters' «Padre» too).
 */
export const afterMyData = () =>
  Promise.all([loadDataTypes(), loadTree(), loadPages(), loadRows(SYS.data.id)]).catch(
    () => undefined,
  );
