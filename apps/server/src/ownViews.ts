/**
 * The views the owner builds by talking to Boni (docs/vistas.md, D-170), kept as Boni's own records of the type `view` in
 * his store: with their operations, versions and Undo, as his pages are. Only his hand saves one, from the drawing the
 * conversation showed him; where one is used is said by the views of his collections and the tables of his pages.
 */
import { type Label, label, plainName } from "@boni/entities";
import { StoreError, type UserStore } from "@boni/store";
import {
  type DatabaseView,
  keepSlots,
  MAX_VIEWS,
  OWN_LIMITS,
  type OwnViewSpec,
  ownColumns,
  ownViewErrors,
  ownViewOf,
  pageInfoOf,
  pageOfRecord,
  type SavedView,
  useErrors,
  VIEW_FROM_OUTSIDE,
} from "@boni/views";
import { packageNames, packageOf } from "./automations/packageNames.ts";
import { moveViews, ROW_UI, rowUiOf, tabsOf, userTypes } from "./data.ts";
import { calcErrors } from "./ownCalcs.ts";

export const VIEW_TYPE = "view";
export class ViewError extends Error {
  code: string;
  constructor(code: string) {
    super(code);
    this.code = code;
  }
}
export interface OwnView {
  id: string;
  name: string;
  /** Null: one a newer Boni wrote, or broken. It is shown as a gallery, and nothing is written over it. */
  spec: OwnViewSpec | null;
  version: number;
  updated: number;
}

/** A model wrote it and his hand saved it: it is never taken for his own words (P2). */
const DRAWN: Label = label("model", "personal", [{ kind: "code", id: "views" }]);
/** Somebody else drew it: it came in a package, or is a copy of one that did. */
const OUTSIDE: Label = label("external", "personal", [{ kind: "code", id: "views" }]);
const val = (value: string, by = DRAWN) => ({ value, label: by });
const meta = (device?: string) => ({ actor: "system" as const, ...(device ? { device } : {}) });
/** A record's id as the apps make it, as a page's (D-70). */
const CLIENT_ID = /^e_[0-9a-hjkmnp-tv-z]{26}$/;

export const ownViewFrom = (e: {
  id: string;
  values: Record<string, unknown>;
  version: number;
  updated: number;
}): OwnView => ({
  id: e.id,
  name: String(e.values.f_name ?? ""),
  spec: ownViewOf(e.values.f_spec),
  version: e.version,
  updated: e.updated,
});

export function listViews(store: UserStore): OwnView[] {
  if (!store.schema().types[VIEW_TYPE]) return [];
  return store
    .list(VIEW_TYPE)
    .map((e) => ownViewFrom(e.entity))
    .sort((a, b) => a.name.localeCompare(b.name, "es"));
}
export function getView(store: UserStore, id: string): OwnView | null {
  const e = store.get(id);
  return e?.entity.type === VIEW_TYPE && e.entity.deleted === undefined
    ? ownViewFrom(e.entity)
    : null;
}

/** A place that draws its rows with a view: a collection's tab, or a table of a page. */
export interface ViewUse {
  /** The collection whose rows it draws, and with which column in each slot. */
  type: string;
  slots: Record<string, string>;
  tab?: { id: string; name: string };
  page?: { id: string; title: string; block: string };
}
export function viewUses(store: UserStore): Map<string, ViewUse[]> {
  const out = new Map<string, ViewUse[]>();
  const add = (v: DatabaseView, where: Omit<ViewUse, "slots">) => {
    if (v.layout !== "own" || !v.own) return;
    out.set(v.own.view, [...(out.get(v.own.view) ?? []), { ...where, slots: v.own.slots }]);
  };
  for (const t of userTypes(store))
    for (const v of rowUiOf(store, t.id).views)
      add(v, { type: t.id, tab: { id: v.id, name: v.name } });
  // Only the pages that use one are read whole: there may be hundreds, and it is asked with each change of his data.
  const pages = store.schema().types.page ? store.list("page", { body: false }) : [];
  for (const { entity } of pages) {
    if (!String(entity.values.f_spec ?? "").includes('"own"')) continue;
    const page = pageOfRecord(entity);
    for (const b of page.spec.blocks)
      if (b.type === "database")
        add(b.view, {
          type: b.source,
          page: { id: page.id, title: pageInfoOf(page).title, block: b.id },
        });
  }
  return out;
}

/** A drawing it had, the newest first: the one of now is the first. */
export interface ViewVersion {
  /** The operation that left it so. */
  seq: number;
  at: number;
  name: string;
  /** Null: one this Boni cannot draw, nor go back to. */
  spec: OwnViewSpec | null;
}
/** How many of its versions and its places «Tus vistas» is told. */
const SHOWN = { versions: 50, uses: 100 };

/** What each change of the view left, from the operation log: nothing is kept apart for it. */
function versionsOf(store: UserStore, id: string): ViewVersion[] {
  const out: ViewVersion[] = [];
  let had: Record<string, unknown> = {};
  for (const o of store.log({ target: id })) {
    const after = (o.after ?? {}) as {
      values?: Record<string, unknown>;
      entity?: { values?: Record<string, unknown> };
    };
    had = { ...had, ...(after.values ?? after.entity?.values) };
    const [name, raw] = [String(had.f_name ?? ""), had.f_spec];
    const last = out.at(-1);
    const spec = ownViewOf(raw);
    // One that changed neither (deleted and brought back) is no version of it.
    if (last && last.name === name && JSON.stringify(last.spec) === JSON.stringify(spec)) continue;
    out.push({ seq: o.seq, at: o.at, name, spec });
  }
  return out.reverse();
}

/**
 * The collections it was made for, its own first: with one made from another view, also that one's, since it has its name
 * and its slots. While any is closed to a model, the view is not there for it.
 */
const madeFor = (store: UserStore, id: string): string[] =>
  String(store.get(id)?.entity.values.f_for ?? "")
    .split(" ")
    .filter(Boolean);

/** One of his views for «Tus vistas»: where it is used, the collection it was made for and the drawings it had. */
export function viewDetail(store: UserStore, id: string) {
  const view = getView(store, id);
  if (!view) throw new ViewError("not-found");
  const uses = viewUses(store).get(id) ?? [];
  const versions = versionsOf(store, id);
  const made = madeFor(store, id).find((t) => t !== VIEW_FROM_OUTSIDE);
  const pack = packageOf(store).get(id);
  const from = pack && packageNames(store).get(pack);
  return {
    view: { ...view, uses: uses.length },
    ...(made ? { madeFor: made } : {}),
    ...(from ? { from } : {}),
    uses: uses.slice(0, SHOWN.uses),
    versions: versions.slice(0, SHOWN.versions),
    older: Math.max(0, versions.length - SHOWN.versions),
  };
}

function nameOf(raw: unknown): string {
  const name = typeof raw === "string" ? raw.trim() : "";
  if (!name || name.length > OWN_LIMITS.name || /[\r\n]/.test(name))
    throw new ViewError("bad-name");
  return name;
}
function specOf(raw: unknown): OwnViewSpec {
  if (ownViewErrors(raw).length || calcErrors(raw as OwnViewSpec).length)
    throw new ViewError("bad-view");
  return raw as OwnViewSpec;
}

/** A view's name, with a number behind it while another is called so: the chat and the lists tell them by it. */
const freeName = (store: UserStore, name: string, own?: string): string =>
  freeViewName(
    name,
    listViews(store).flatMap((v) => (v.id === own ? [] : [v.name])),
  );
export function freeViewName(name: string, names: readonly string[]): string {
  const taken = new Set(names.map(plainName));
  let free = name;
  for (let n = 2; taken.has(plainName(free)); n++)
    free = `${name.slice(0, OWN_LIMITS.name - 4).trimEnd()} ${n}`;
  return free;
}

/**
 * The tab a collection gets with one of his views; the one it has with that view already changes its slots, and keeps the
 * columns of those the drawing has no more.
 */
function putTab(
  store: UserStore,
  view: OwnView,
  type: unknown,
  slots: unknown,
  /** «Solo aquí»: the view its tab was drawn with, which this one takes the place of; in every tab that has it. */
  instead?: OwnView | null,
): SavedView {
  const t = userTypes(store).find((x) => x.id === type);
  if (!t) throw new ViewError("not-found");
  const given = typeof slots === "object" && slots !== null ? { ...slots } : {};
  if (!view.spec) throw new ViewError("bad-view");
  if (
    useErrors(
      view.spec,
      given as Record<string, string>,
      ownColumns(t, (id) => store.schema().types[id]?.fields),
    ).length
  )
    throw new ViewError("bad-slots");
  const ui = rowUiOf(store, t.id);
  const tabs = tabsOf(store, t.id);
  const { spec } = view;
  const own = (its: Record<string, string>, was?: SavedView) => ({
    view: view.id,
    slots: keepSlots(spec, was?.own?.slots, its),
  });
  const its = (v: SavedView) => v.layout === "own" && v.own?.view === (instead ?? view).id;
  const at = tabs.findIndex(its);
  const had = tabs[at];
  if (instead && !had) throw new ViewError("not-found");
  if (!had && tabs.length >= MAX_VIEWS) throw new ViewError("too-many-views");
  const now = given as Record<string, string>;
  // A tab called as the view it had is called as the one it has now.
  const taken = (v: SavedView, slots: Record<string, string>): SavedView => ({
    ...v,
    own: own(slots, v),
    ...(instead && v.name === instead.name ? { name: view.name } : {}),
  });
  /** Another tab with it: the columns it has, and the ones given for the slots that are new. */
  const other = (v: SavedView) =>
    taken(v, {
      ...now,
      ...Object.fromEntries(
        Object.entries(v.own?.slots ?? {}).filter(([k]) => spec.slots.some((s) => s.id === k)),
      ),
    });
  const tab: SavedView = had
    ? taken(had, now)
    : {
        id: `v_${Date.now().toString(36)}${tabs.length}`,
        name: view.name,
        layout: "own",
        own: own(now),
      };
  const views = had
    ? tabs.map((v, i) => (i === at ? tab : instead && its(v) ? other(v) : v))
    : [...tabs, tab];
  store.setSetting(`${ROW_UI}${t.id}`, JSON.stringify({ ...ui, views }));
  moveViews(store);
  return tab;
}

/**
 * «Guardar vista»: the record and, in the collection it was shown with, its tab; both or neither. Sent again after its
 * answer was lost, with the id the app gave it, it is the same one. With `instead` («Solo aquí»), the tab that collection
 * has with that view takes this one, and the other places go on with theirs. With no collection only the record is made:
 * a page's table then takes it as any other change of the page.
 */
export function createView(
  store: UserStore,
  b: {
    id?: unknown;
    name?: unknown;
    spec?: unknown;
    type?: unknown;
    slots?: unknown;
    instead?: unknown;
    /** The collection it was made for, when no tab of it is to be saved. */
    madeFor?: unknown;
    /** The view it was made from: closed to a model with the same collections. */
    from?: unknown;
  },
  device?: string,
  /** It comes in a package: its words are from outside, and no model is told of it nor of a copy (`readStore`). */
  packed = false,
): { view: OwnView; tab?: SavedView } {
  const name = nameOf(b.name);
  const spec = specOf(b.spec);
  if (typeof b.id !== "string" || !CLIENT_ID.test(b.id)) throw new ViewError("bad-id");
  const id = b.id;
  return store.batch(() => {
    const prior = store.get(id);
    if (prior && prior.entity.type !== VIEW_TYPE) throw new ViewError("taken");
    if (prior?.entity.deleted !== undefined) throw new ViewError("deleted");
    if (!prior && listViews(store).length >= OWN_LIMITS.views) throw new ViewError("too-many");
    const source = b.from ?? b.instead;
    // One in the trash is a source too: what is told of it is told of its copy.
    if (!prior && source !== undefined && !store.get(String(source)))
      throw new ViewError("not-found");
    const of = [
      String(b.type ?? b.madeFor ?? "").slice(0, 80),
      ...(source === undefined ? [] : madeFor(store, String(source))),
      ...(packed ? [VIEW_FROM_OUTSIDE] : []),
    ];
    const by = of.includes(VIEW_FROM_OUTSIDE) ? OUTSIDE : DRAWN;
    const made =
      prior ??
      store.create(
        VIEW_TYPE,
        {
          f_name: val(freeName(store, name), by),
          f_spec: val(JSON.stringify(spec), by),
          f_for: val([...new Set(of)].join(" ").trim(), by),
        },
        meta(device),
        id,
      );
    const view = ownViewFrom(made.entity);
    if (b.type === undefined) return { view };
    // Sent again: its tab took it already.
    const other = b.instead !== undefined && !prior ? getView(store, String(b.instead)) : undefined;
    if (other === null) throw new ViewError("not-found");
    return { view, tab: putTab(store, view, b.type, b.slots, other) };
  });
}

/** One he has, used in another collection: only its tab is saved. */
export function placeView(
  store: UserStore,
  id: string,
  b: { type?: unknown; slots?: unknown },
): { view: OwnView; tab: SavedView } {
  const view = getView(store, id);
  if (!view) throw new ViewError("not-found");
  return { view, tab: store.batch(() => putTab(store, view, b.type, b.slots)) };
}

/**
 * «Guardar cambios»: it changes wherever it is used. `base` is the version he saw: another one is refused. With a `type`,
 * the tab of the collection it was drawn over gets the slots he saw there too.
 */
export function updateView(
  store: UserStore,
  id: string,
  b: { name?: unknown; spec?: unknown; base?: unknown; type?: unknown; slots?: unknown },
  device?: string,
): { view: OwnView; tab?: SavedView } {
  const now = getView(store, id);
  if (!now) throw new ViewError("not-found");
  if (typeof b.base !== "number" || !Number.isInteger(b.base)) throw new ViewError("bad-base");
  if (!now.spec) throw new ViewError("unreadable");
  const w: Record<string, ReturnType<typeof val>> = {};
  const made = madeFor(store, id);
  const by = made.includes(VIEW_FROM_OUTSIDE) ? OUTSIDE : DRAWN;
  if (b.name !== undefined) w.f_name = val(freeName(store, nameOf(b.name), id), by);
  if (b.spec !== undefined) w.f_spec = val(JSON.stringify(specOf(b.spec)), by);
  if (!Object.keys(w).length) throw new ViewError("bad-body");
  // Drawn over another collection, its slots may be called as what is in that one.
  if (w.f_spec && typeof b.type === "string" && !made.includes(b.type))
    w.f_for = val([...made, b.type].join(" "), by);
  if (b.base !== now.version) throw new ViewError("stale");
  try {
    return store.batch(() => {
      const view = ownViewFrom(store.update(id, w, meta(device), b.base as number).entity);
      return b.type === undefined ? { view } : { view, tab: putTab(store, view, b.type, b.slots) };
    });
  } catch (e) {
    if (e instanceof StoreError && e.code === "conflict") throw new ViewError("stale");
    throw e;
  }
}

/** To the trash, as he saw it (`base`): what used it shows its rows as a gallery, and says so, until it is back. */
export function removeView(store: UserStore, id: string, base: unknown, device?: string): void {
  const now = getView(store, id);
  if (!now) throw new ViewError("not-found");
  if (base === null || Number(base) !== now.version) throw new ViewError("stale");
  store.remove(id, meta(device));
}

/** Back from the trash with its id, so what used it draws with it again; its name takes a number if another has it now. */
export function restoreView(store: UserStore, id: string, device?: string): OwnView {
  const e = store.get(id)?.entity;
  if (e?.type !== VIEW_TYPE || e.deleted === undefined) throw new ViewError("not-found");
  if (listViews(store).length >= OWN_LIMITS.views) throw new ViewError("too-many");
  return store.batch(() => {
    store.restore(id, meta(device));
    const back = getView(store, id) as OwnView;
    const name = freeName(store, back.name, id);
    if (name === back.name) return back;
    const by = madeFor(store, id).includes(VIEW_FROM_OUTSIDE) ? OUTSIDE : DRAWN;
    return ownViewFrom(store.update(id, { f_name: val(name, by) }, meta(device)).entity);
  });
}
