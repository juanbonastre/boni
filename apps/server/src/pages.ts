import { randomUUID } from "node:crypto";
import { type Label, label } from "@boni/entities";
import { type OpMeta, StoreError, type UserStore } from "@boni/store";
import {
  emptyPage,
  PAGE_LIMITS,
  PAGE_TEMPLATES,
  type PageBlock,
  type PageSpec,
  type PageTemplate,
  pageErrors,
  pageWithoutWord,
  resolveTemplateLinks,
  SYS,
  templatePage,
  withoutRetired,
} from "@boni/views";
import type { V1Store } from "./v1/store.ts";

/**
 * The user's pages (docs/extensiones.md 6, plan A4): entities of the system type `page` in the user's own
 * store (versioned, undoable, exported), only ever written by this code on the user's behalf. A new account has
 * only Boni's template pages («Uso de la IA», «Actividad», «Registro»; `seedTemplates`): the start screen and the sidebar are
 * what the user makes. An account that used the first Boni gets, once, a page "Gastos" with what its fixed home
 * showed (its charts there, its capture and its shortcuts), as data it can change or delete.
 */

export interface PageInfo {
  id: string;
  title: string;
  icon: string;
  parent: string | null;
  position: number;
  updated: number;
  template?: PageTemplate;
}
export interface Page extends PageInfo {
  spec: PageSpec;
  /**
   * The page's version in the store: a save that names it as its `base` is refused when the page changed since
   * («stale», task 209), so two windows never write over each other's text without knowing.
   */
  version: number;
  /**
   * What it keeps is not a page this version reads (one a newer Boni wrote, before going back to this): `spec` is empty
   * and nothing is written over what is kept (D-80).
   */
  unreadable?: true;
}

export class PageError extends Error {
  code: string;
  constructor(code: string) {
    super(code);
    this.code = code;
  }
}

const CODE = label("own", "personal", [{ kind: "code", id: "pages" }]);
/**
 * Who writes a page: the owner from a device (the app's routes), or an action's run (docs/sistema.md §4.1, F10: the
 * planner's or an assistant's by the MCP), with the label of what it wrote, so Undo of the run takes it back and the
 * audit says whose it is.
 */
export interface PageWriter {
  meta: OpMeta;
  label: Label;
}
type By = string | PageWriter | undefined;
// A page is one of Boni's own records, which only code writes (the store's rule): who asked for it (the agent's run,
// an assistant) is the operation's `by` and its run, so the audit says so and Undo of that run takes it back.
const writerOf = (by: By): PageWriter =>
  typeof by === "object"
    ? { ...by, meta: { ...by.meta, actor: "system", by: by.meta.by ?? by.meta.actor } }
    : { meta: { actor: "system", ...(by ? { device: by } : {}) }, label: CODE };
const val = (by: PageWriter) => (value: string) => ({ value, label: by.label });

function toPage(e: {
  id: string;
  values: Record<string, unknown>;
  updated: number;
  version: number;
}): Page {
  const x = e.values;
  let spec: PageSpec = emptyPage();
  let unreadable = !!x.f_spec;
  try {
    // Blocks of a kind that is no more are left out as it is read (the stored text changes on the next save).
    const s = withoutRetired(JSON.parse(String(x.f_spec ?? "")));
    if (!pageErrors(s).length) {
      spec = s as PageSpec;
      unreadable = false;
    }
  } catch {
    // Not even JSON: the same.
  }
  return {
    id: e.id,
    title: String(x.f_title ?? ""),
    icon: String(x.f_icon ?? ""),
    parent: typeof x.f_parent === "string" && x.f_parent ? x.f_parent : null,
    position: Number(x.f_position ?? 0) || 0,
    updated: e.updated,
    ...(spec.template ? { template: spec.template } : {}),
    spec,
    version: e.version,
    ...(unreadable ? { unreadable } : {}),
  };
}

const info = ({ spec: _s, version: _v, unreadable: _u, ...rest }: Page): PageInfo => rest;

export function listPages(store: UserStore): PageInfo[] {
  if (!store.schema().types.page) return [];
  return store
    .list("page")
    .map((e) => info(toPage(e.entity)))
    .sort((a, b) => a.position - b.position || a.title.localeCompare(b.title, "es"));
}

export function getPage(store: UserStore, id: string): Page | null {
  const e = store.get(id);
  return e && e.entity.type === "page" && e.entity.deleted === undefined ? toPage(e.entity) : null;
}

/** A page's name; empty is fine (the app shows it as untitled, as Notion does). */
const title = (t: unknown) => {
  if (typeof t !== "string" || t.length > PAGE_LIMITS.title) throw new PageError("bad-title");
  return t.trim();
};

/** A page's id as the apps make it (`newId("e")` of `@boni/entities`): a prefix and a ULID. */
const CLIENT_ID = /^e_[0-9a-hjkmnp-tv-z]{26}$/;

/**
 * A new page. `id`: the one the app gave it as it showed it (task 109, D-70), so a create sent again after its answer
 * was lost (the app closed with it in flight) is the same page: the page that id names is answered as it is, and
 * nothing is made twice. The key is the record's own id in the user's store: it outlives a restart and leaves with
 * the page when the trash is emptied. Without one (an older app, an action's run), the store makes the id.
 */
export function createPage(
  store: UserStore,
  input: { title?: unknown; parent?: unknown; spec?: unknown },
  device?: By,
  id?: unknown,
): Page {
  if (id !== undefined) {
    if (typeof id !== "string" || !CLIENT_ID.test(id)) throw new PageError("bad-id");
    const prior = store.get(id);
    if (prior) {
      if (prior.entity.type !== "page") throw new PageError("taken");
      return toPage(prior.entity);
    }
  }
  const by = writerOf(device);
  const v = val(by);
  const t = title(input.title ?? "");
  // Under one another tab put in the trash (task 220), it stays its subpage: at the top meanwhile, and back under it
  // when it is restored.
  const above = typeof input.parent === "string" ? store.get(input.parent, { body: false }) : null;
  const parent = above?.entity.type === "page" ? above.entity.id : "";
  const spec = input.spec ?? emptyPage();
  if (pageErrors(spec).length) throw new PageError("bad-spec");
  const last = listPages(store).reduce((m, p) => Math.max(m, p.position), 0);
  const made = store.create(
    "page",
    {
      f_title: v(t),
      f_icon: v(""),
      f_parent: v(parent),
      f_position: v(String(last + 1)),
      f_spec: v(JSON.stringify(spec)),
    },
    by.meta,
    ...(typeof id === "string" ? [id] : []),
  );
  return toPage(made.entity);
}

/**
 * A page changed. `base`: the version the change was made on (the app's saves name it, task 209): when the page
 * changed since, nothing is written and it is refused as «stale», for the app to merge its change with what is there
 * now (the answer carries the page). Without it (the assistant, the MCP, a move from the sidebar, an older app) the
 * change is written over what is there, as before.
 */
export function updatePage(
  store: UserStore,
  id: string,
  input: {
    title?: unknown;
    icon?: unknown;
    parent?: unknown;
    position?: unknown;
    spec?: unknown;
    base?: unknown;
  },
  device?: By,
): Page {
  const by = writerOf(device);
  const v = val(by);
  const now = getPage(store, id);
  if (!now) throw new PageError("not-found");
  const base = input.base;
  if (base !== undefined && (typeof base !== "number" || !Number.isInteger(base)))
    throw new PageError("bad-base");
  const w: Record<string, ReturnType<typeof v>> = {};
  if (input.title !== undefined) w.f_title = v(title(input.title));
  if (input.icon !== undefined) {
    // One emoji (a few code points when joined, as 👩‍🏫); shown only as text.
    if (typeof input.icon !== "string" || [...input.icon].length > 8 || /[<>&]/.test(input.icon))
      throw new PageError("bad-icon");
    w.f_icon = v(input.icon);
  }
  if (input.parent !== undefined) {
    const p = input.parent === null ? "" : input.parent;
    if (typeof p !== "string" || (p && (!getPage(store, p) || below(store, p, id))))
      throw new PageError("bad-parent");
    w.f_parent = v(p);
  }
  if (input.position !== undefined) {
    if (typeof input.position !== "number" || !Number.isFinite(input.position))
      throw new PageError("bad-position");
    w.f_position = v(String(input.position));
  }
  if (input.spec !== undefined) {
    if (now.unreadable) throw new PageError("unreadable");
    if (pageErrors(input.spec).length) throw new PageError("bad-spec");
    w.f_spec = v(JSON.stringify(input.spec));
  }
  if (base !== undefined && base !== now.version) throw new PageError("stale");
  try {
    return toPage(store.update(id, w, by.meta, base).entity);
  } catch (e) {
    if (e instanceof StoreError && e.code === "conflict") throw new PageError("stale");
    throw e;
  }
}

/** «(2)» after a name, as a copy's is made. */
const COUNTED = / \((\d{1,3})\)$/;

const GLYPHS = new Intl.Segmenter();
/** The start of a name that fits, never half an emoji (problem 335). */
function whole(name: string, max: number): string {
  if (name.length <= max) return name;
  let out = "";
  for (const { segment } of GLYPHS.segment(name)) {
    if (out.length + segment.length > max) break;
    out += segment;
  }
  return out;
}

/** What the copy of a page named `name` is called beside `taken`: the first number free, the copy of a copy's too. */
function copyName(name: string, taken: ReadonlySet<string>): string {
  if (!name) return "";
  const stem = name.replace(COUNTED, "") || name;
  for (let n = 1; ; n++) {
    const end = ` (${n})`;
    const made = whole(stem, PAGE_LIMITS.title - end.length).trimEnd() + end;
    if (!taken.has(made)) return made;
  }
}

/**
 * A copy of a page and of all the pages under it, right below it (task 221, problem 145): whole or not at all. What
 * the pages say of each other (a subpage's row, a link, a button) says it of their copies. What a page starts by itself is
 * copied without his word for it (AU-116), given for that page alone. The ids made, the copy's
 * first and each page's after the one above it.
 */
export function copyPage(store: UserStore, id: string, device?: string): string[] {
  const by = writerOf(device);
  const v = val(by);
  const src = getPage(store, id);
  if (!src) throw new PageError("not-found");
  const all = listPages(store);
  const from = [id];
  for (const at of from)
    for (const p of all) if (p.parent === at && !from.includes(p.id)) from.push(p.id);
  if (from.some((x) => getPage(store, x)?.unreadable)) throw new PageError("unreadable");
  const beside = all.filter((p) => p.parent === src.parent);
  const next = beside[beside.findIndex((p) => p.id === id) + 1];
  const name = copyName(src.title, new Set(beside.map((p) => p.title)));
  return store.batch(() => {
    const made = new Map(from.map((x) => [x, createPage(store, {}, device).id]));
    for (const [old, copy] of made) {
      const p = getPage(store, old) as Page;
      let spec = JSON.stringify(pageWithoutWord(p.spec));
      for (const [a, b] of made) spec = spec.replaceAll(`"${a}"`, () => `"${b}"`);
      store.update(
        copy,
        {
          f_title: v(old === id ? name : p.title),
          f_icon: v(p.icon),
          f_parent: v((old === id ? p.parent : made.get(p.parent ?? "")) ?? ""),
          f_position: v(
            String(
              old !== id ? p.position : next ? (p.position + next.position) / 2 : p.position + 1,
            ),
          ),
          f_spec: v(spec),
        },
        by.meta,
      );
    }
    return [...made.values()];
  });
}

/** Whether `page` is `root` or under it (a page never moves under itself). */
function below(store: UserStore, page: string, root: string): boolean {
  const all = listPages(store);
  const seen = new Set<string>();
  for (let at: string | null = page; at && !seen.has(at); ) {
    if (at === root) return true;
    seen.add(at);
    at = all.find((x) => x.id === at)?.parent ?? null;
  }
  return false;
}

/**
 * The subpages a page in the trash had, and where its removal left each (the page above, and its position, which the
 * move does not change): what `restorePage` takes back. Kept in the user's store by the page's id while the page is in
 * the trash.
 */
interface Lifted {
  to: string;
  pages: { id: string; position: number }[];
}
const LIFTED = (id: string) => `pages/lifted/${id}`;
function liftedBy(store: UserStore, id: string): Lifted | null {
  const text = store.setting(LIFTED(id));
  return text ? (JSON.parse(text) as Lifted) : null;
}

/** To the trash (Undo brings it back); its subpages move up to its parent until it is restored. */
export function removePage(store: UserStore, id: string, device?: By): void {
  const by = writerOf(device);
  const p = getPage(store, id);
  if (!p) throw new PageError("not-found");
  const to = p.parent ?? "";
  store.batch(() => {
    const subpages = listPages(store).filter((x) => x.parent === id);
    for (const c of subpages) store.update(c.id, { f_parent: val(by)(to) }, by.meta);
    const lifted: Lifted = { to, pages: subpages.map((c) => ({ id: c.id, position: c.position })) };
    // Written even with none: a removal taken back by its run's Undo leaves its own behind.
    store.setSetting(LIFTED(id), subpages.length ? JSON.stringify(lifted) : null);
    store.remove(id, by.meta);
  });
}

/**
 * Whether a subpage is still where the removal of `from` left it: nobody moved it, but the page it went up to may have
 * been removed after, which took it further up (followed through what each removal recorded).
 */
function whereLeft(store: UserStore, from: string, page: Page): boolean {
  const seen = new Set<string>();
  for (let at = from; !seen.has(at); ) {
    seen.add(at);
    const lifted = liftedBy(store, at);
    const mine = lifted?.pages.find((x) => x.id === page.id);
    if (!lifted || !mine || mine.position !== page.position) return false;
    if (lifted.to === (page.parent ?? "")) return true;
    if (!lifted.to || getPage(store, lifted.to)) return false;
    at = lifted.to;
  }
  return false;
}

/** The trash: pages removed, the latest first (Notion's Trash; restore brings one back). */
export function listTrash(store: UserStore): (PageInfo & { deleted: number })[] {
  if (!store.schema().types.page) return [];
  return store
    .list("page", { includeDeleted: true })
    .filter((e) => e.entity.deleted !== undefined)
    .map((e) => ({ ...info(toPage(e.entity)), deleted: Number(e.entity.deleted) || 0 }))
    .sort((a, b) => b.deleted - a.deleted)
    .slice(0, 200);
}

/**
 * Undo of a removal: the page back from the trash, with the subpages that went up under it again, in their order. One
 * moved since stays where it was put; one in the trash stays there, and comes back under this page.
 */
export function restorePage(store: UserStore, id: string, device?: string): Page {
  const e = store.get(id);
  if (!e || e.entity.type !== "page" || e.entity.deleted === undefined)
    throw new PageError("not-found");
  const by = writerOf(device);
  const put = (page: string, parent: string) =>
    store.update(page, { f_parent: val(by)(parent) }, by.meta);
  store.batch(() => {
    store.restore(id, by.meta);
    // The page above may have been moved under one of its subpages meanwhile: never inside itself.
    const parent = getPage(store, id)?.parent;
    if (parent && below(store, parent, id)) put(id, "");
    for (const { id: c } of liftedBy(store, id)?.pages ?? []) {
      const sub = store.get(c);
      if (sub && whereLeft(store, id, toPage(sub.entity)) && !below(store, id, c)) put(c, id);
    }
    store.setSetting(LIFTED(id), null);
  });
  return getPage(store, id) as Page;
}

/**
 * Once per account: what the first Boni's fixed home showed becomes a page "Gastos" (its charts on the
 * home, the capture and the account's shortcuts). Nothing for an account that never used it.
 */
export function seedFromV1(store: UserStore, v1: V1Store, account: number): void {
  if (!store.schema().types.page || store.setting("pages/seeded")) return;
  store.setSetting("pages/seeded", String(Date.now()));
  if (!v1.used(account)) return;
  const ok = (x: string) => /^[a-z0-9][a-z0-9_-]{0,63}$/i.test(x);
  const charts = v1.charts(account).filter((c) => c.home && ok(c.id));
  const shortcuts = v1.shortcuts(account).filter((x) => ok(x.id) && ok(x.screen));
  if (!charts.length && !shortcuts.length) return;
  const id = () => randomUUID().slice(0, 8);
  createPage(store, {
    title: "Gastos",
    spec: {
      version: 1,
      full: true,
      blocks: [
        { id: id(), type: "action", screen: "capture-expense", label: "Apuntar gasto" },
        ...shortcuts.map((s) => ({
          id: id(),
          type: "action" as const,
          screen: s.screen,
          label: s.label.slice(0, PAGE_LIMITS.label) || "Atajo",
          shortcut: s.id,
        })),
        ...charts.map((c) => ({ id: id(), type: "chart" as const, chart: c.id })),
      ],
    },
  });
}

/**
 * Once per account and template: Boni's pages over its own records. The old single marker means the first two were
 * already offered; only «Registro» is added to those accounts. A removed template never comes back by itself.
 */
export function seedTemplates(store: UserStore): void {
  if (!store.schema().types.page) return;
  const legacy = store.setting("pages/templates") !== null;
  const now = String(Date.now());
  if (!legacy) store.setSetting("pages/templates", now);
  for (const name of PAGE_TEMPLATES) {
    if (legacy && name !== "registro") continue;
    const marker = `pages/template/${name}`;
    if (store.setting(marker)) continue;
    store.setSetting(marker, now);
    // It came with a copy of the account, imported before this server first opened it (task 274).
    if (listPages(store).some((p) => p.template === name)) continue;
    const t = templatePage(name);
    const spec = resolveTemplateLinks(t.spec, listPages(store));
    const p = createPage(store, { title: t.title, spec });
    updatePage(store, p.id, { icon: t.icon });
  }
  migrateTemplateLinks(store);
}

/** «Cambios de las IAs» as Boni wrote it summed everybody's changes, the person's and the import's too (task 225). */
function aiChangesOnly(b: PageBlock): PageBlock {
  const A = SYS.activity;
  if (b.id !== "u4" || b.type !== "number" || b.collection !== A.id) return b;
  if (b.field !== A.rows || b.filterField !== A.what || b.filterValue !== A.wrote) return b;
  const { filterField: _f, filterValue: _v, ...rest } = b;
  return { ...rest, field: A.byAi };
}

/** The fixed destinations retired with ActivityView become real page links (or go away) once, without touching others. */
function migrateTemplateLinks(store: UserStore): void {
  const pages = listPages(store);
  for (const info of pages) {
    const page = getPage(store, info.id);
    if (!page?.template) continue;
    const blocks = page.spec.blocks
      .filter(
        (b) =>
          !(
            b.type === "link" &&
            ((b.id === "a8" && b.to === "audit") || (b.id === "u8" && b.to === "settings-models"))
          ),
      )
      .map((b) =>
        b.type === "link" && b.id === "a7" && b.to === "activity" ? { ...b, to: "registro" } : b,
      )
      .map(aiChangesOnly);
    const spec = resolveTemplateLinks({ ...page.spec, blocks }, pages);
    if (JSON.stringify(spec) !== JSON.stringify(page.spec)) updatePage(store, page.id, { spec });
  }
}
