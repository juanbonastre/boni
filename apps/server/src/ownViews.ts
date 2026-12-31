/**
 * The views the owner builds by talking to Boni (docs/vistas.md, D-170), kept as Boni's own records of the type `view` in
 * his store: with their operations, versions and Undo, as his pages are. Only his hand saves one, from the drawing the
 * conversation showed him; where one is used is said by the views of his collections and the tables of his pages.
 */
import { type Label, label, plainName } from "@boni/entities";
import { StoreError, type UserStore } from "@boni/store";
import {
  type DatabaseView,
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
} from "@boni/views";
import { moveViews, ROW_UI, rowUiOf, tabsOf, userTypes } from "./data.ts";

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
const val = (value: string) => ({ value, label: DRAWN });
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

/** The places that draw their rows with each view: a collection's tab, or a table of a page. */
export function viewUses(
  store: UserStore,
): Map<string, { type: string; tab?: string; page?: string }[]> {
  const out = new Map<string, { type: string; tab?: string; page?: string }[]>();
  const add = (v: DatabaseView, at: { type: string; tab?: string; page?: string }) => {
    if (v.layout !== "own" || !v.own) return;
    out.set(v.own.view, [...(out.get(v.own.view) ?? []), at]);
  };
  for (const t of userTypes(store))
    for (const v of rowUiOf(store, t.id).views) add(v, { type: t.id, tab: v.name });
  // Only the pages that use one are read whole: there may be hundreds, and it is asked with each change of his data.
  const pages = store.schema().types.page ? store.list("page", { body: false }) : [];
  for (const { entity } of pages) {
    if (!String(entity.values.f_spec ?? "").includes('"own"')) continue;
    const page = pageOfRecord(entity);
    for (const b of page.spec.blocks)
      if (b.type === "database") add(b.view, { type: b.source, page: pageInfoOf(page).title });
  }
  return out;
}

function nameOf(raw: unknown): string {
  const name = typeof raw === "string" ? raw.trim() : "";
  if (!name || name.length > OWN_LIMITS.name || /[\r\n]/.test(name))
    throw new ViewError("bad-name");
  return name;
}
function specOf(raw: unknown): OwnViewSpec {
  if (ownViewErrors(raw).length) throw new ViewError("bad-view");
  return raw as OwnViewSpec;
}

/** A view's name, with a number behind it while another is called so: the chat and the lists tell them by it. */
function freeName(store: UserStore, name: string, own?: string): string {
  const taken = new Set(listViews(store).flatMap((v) => (v.id === own ? [] : [plainName(v.name)])));
  let free = name;
  for (let n = 2; taken.has(plainName(free)); n++)
    free = `${name.slice(0, OWN_LIMITS.name - 4).trimEnd()} ${n}`;
  return free;
}

/** The tab a collection gets with one of his views; the one it has with that view already changes its slots. */
function putTab(store: UserStore, view: OwnView, type: unknown, slots: unknown): SavedView {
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
  const own = { view: view.id, slots: given as Record<string, string> };
  const at = tabs.findIndex((v) => v.layout === "own" && v.own?.view === view.id);
  const had = tabs[at];
  if (!had && tabs.length >= MAX_VIEWS) throw new ViewError("too-many-views");
  const tab: SavedView = had
    ? { ...had, own }
    : {
        id: `v_${Date.now().toString(36)}${tabs.length}`,
        name: view.name,
        layout: "own",
        own,
      };
  const views = had ? tabs.map((v, i) => (i === at ? tab : v)) : [...tabs, tab];
  store.setSetting(`${ROW_UI}${t.id}`, JSON.stringify({ ...ui, views }));
  moveViews(store);
  return tab;
}

/**
 * «Guardar vista»: the record and, in the collection it was shown with, its tab; both or neither. Sent again after its
 * answer was lost, with the id the app gave it, it is the same one.
 */
export function createView(
  store: UserStore,
  b: { id?: unknown; name?: unknown; spec?: unknown; type?: unknown; slots?: unknown },
  device?: string,
): { view: OwnView; tab: SavedView } {
  const name = nameOf(b.name);
  const spec = specOf(b.spec);
  if (typeof b.id !== "string" || !CLIENT_ID.test(b.id)) throw new ViewError("bad-id");
  const id = b.id;
  return store.batch(() => {
    const prior = store.get(id);
    if (prior && prior.entity.type !== VIEW_TYPE) throw new ViewError("taken");
    if (prior?.entity.deleted !== undefined) throw new ViewError("deleted");
    if (!prior && listViews(store).length >= OWN_LIMITS.views) throw new ViewError("too-many");
    const made =
      prior ??
      store.create(
        VIEW_TYPE,
        {
          f_name: val(freeName(store, name)),
          f_spec: val(JSON.stringify(spec)),
          f_for: val(typeof b.type === "string" ? b.type.slice(0, 80) : ""),
        },
        meta(device),
        id,
      );
    const view = ownViewFrom(made.entity);
    return { view, tab: putTab(store, view, b.type, b.slots) };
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
  if (b.name !== undefined) w.f_name = val(freeName(store, nameOf(b.name), id));
  if (b.spec !== undefined) w.f_spec = val(JSON.stringify(specOf(b.spec)));
  if (!Object.keys(w).length) throw new ViewError("bad-body");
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
