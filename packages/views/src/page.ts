import type { ButtonAction, ButtonArgs, ButtonDoes } from "./buttons.ts";
import { catalogueErrors, type Place } from "./catalogue.ts";
import { DAY_GROUPS, type DayGroup } from "./dates.ts";
import { filterErrors } from "./filter.ts";
import { type PageEvent, pageEventOk } from "./pageEvents.ts";
import { type PageFeed, pageFeedOk } from "./pageFeeds.ts";
import { type ControlBlock, valueRefErrors } from "./pageValues.ts";

/**
 * A page (docs/extensiones.md 6, the Lienzo; docs/nucleo.md 8): what the user puts on it, as a list of blocks
 * from a closed catalogue. The app paints each block with its own components; nothing in a page is code, a
 * link that opens by itself or HTML. A block of data names what it shows (a chart by its id) and the code
 * computes it; an action block names a screen the app already has. The page grows block types as the
 * catalogue does (the block editor of plan PR 18 builds on this).
 */

/** Nesting, as Notion's Tab: how far a block is indented under the one above (0 = not at all). */
type Indent = { indent?: 1 | 2 | 3 | 4 };

/**
 * A number, a bar list or a chart over one of the user's collections, with the settings of the block catalogue
 * (catalogue.ts): what it counts, in which rows and when. Computed by the code from the user's data.
 */
export interface DataBlock {
  id: string;
  type: "number" | "bars" | "graph";
  /** Empty: it shows what it counts. */
  title?: string;
  collection: string;
  measure?: "count" | "sum" | "avg";
  field?: string;
  groupBy?: string;
  /** A fixed period, or a month control of the page (`$<its id>`, pageValues.ts). */
  period?: "month" | "30d" | "12m" | "year" | "all" | `$${string}`;
  date?: string;
  filterField?: string;
  /** One of the field's options, or an option control of the page over that field (`$<its id>`). */
  filterValue?: string;
  shape?: "bar" | "hbar" | "line" | "area" | "donut";
  color?: string;
  bg?: boolean;
  /** Its data comes from an automation (pageFeeds.ts, AU-135), not from what it counts. */
  feed?: PageFeed;
}
export const DATA_BLOCKS = ["number", "bars", "graph"] as const;
/** Blocks of Boni's own (a link to its screens), from the block catalogue. */
export const BONI_BLOCKS = ["link"] as const;
/**
 * Kinds of block that are no more (design audit, decided 2026-10-25: everything shown comes from collections; Boni's
 * models are in Ajustes): a stored page that has one loses it when read (`withoutRetired`), never the whole page.
 */
export const RETIRED_BLOCKS = ["models", "model-keys"] as const;
/** Boni's template pages (templates.ts): a page made from one says which, so it can be restored. */
export const PAGE_TEMPLATES = ["uso-ia", "actividad", "registro"] as const;
export type PageTemplate = (typeof PAGE_TEMPLATES)[number];
export const isPageTemplate = (x: unknown): x is PageTemplate =>
  (PAGE_TEMPLATES as readonly unknown[]).includes(x);

/**
 * The part of an image shown (task 2h): its left, top, width and height in percent of the whole image, at most one
 * decimal. A way of showing the file, never a change to it: the file stays whole, and taking the crop off shows it all.
 */
export interface Crop {
  x: number;
  y: number;
  w: number;
  h: number;
}
/** A file of the user's as the text shows it: its row, its name, and the width and the part of it shown, if set. */
export interface FileShown {
  file: string;
  name: string;
  width?: number;
  crop?: Crop;
}
/** At most, the images a row holds side by side. */
export const ROW_MAX = 8;
/** The widths an image may have, in CSS pixels. */
export const WIDTH_MIN = 16;
export const WIDTH_MAX = 4000;

/** Whether a crop is one the text can hold: inside the image, not empty, at most one decimal. */
export function isCrop(c: unknown): c is Crop {
  if (!isObj(c) || !only(c, ["x", "y", "w", "h"])) return false;
  const v = [c.x, c.y, c.w, c.h];
  if (!v.every((n) => typeof n === "number" && Number.isFinite(n) && Math.round(n * 10) === n * 10))
    return false;
  const [x, y, w, h] = v as number[];
  return (
    (x as number) >= 0 &&
    (y as number) >= 0 &&
    (w as number) > 0 &&
    (h as number) > 0 &&
    (x as number) + (w as number) <= 100 &&
    (y as number) + (h as number) <= 100
  );
}

/** Whether a file as the text shows it is well formed (its row, its name, its width and crop within limits). */
function isFileShown(b: Record<string, unknown>, keys: string[]): boolean {
  return (
    only(b, [...keys, "file", "name", "width", "crop"]) &&
    typeof b.file === "string" &&
    ID.test(b.file) &&
    typeof b.name === "string" &&
    b.name.length <= 200 &&
    (b.width === undefined ||
      (typeof b.width === "number" &&
        Number.isInteger(b.width) &&
        b.width >= WIDTH_MIN &&
        b.width <= WIDTH_MAX)) &&
    (b.crop === undefined || isCrop(b.crop))
  );
}

export type PageBlock = (
  | ({ id: string; type: "heading"; text: string; level?: 1 | 2 | 3 } & Indent)
  | ({ id: string; type: "text"; text: string } & Indent)
  | ({ id: string; type: "bullet"; text: string } & Indent)
  | ({ id: string; type: "numbered"; text: string } & Indent)
  | ({ id: string; type: "todo"; text: string; done?: boolean } & Indent)
  /** Its text is the toggle's line; the blocks indented under it fold away when it is closed. */
  | ({ id: string; type: "toggle"; text: string; open?: boolean } & Indent)
  | ({ id: string; type: "quote"; text: string } & Indent)
  | ({ id: string; type: "callout"; text: string; icon?: string } & Indent)
  /** Plain text in a fixed-width font, its lines kept; never run. */
  | ({ id: string; type: "code"; text: string; lang?: string } & Indent)
  | { id: string; type: "divider" }
  /** A link to another of the user's pages (a subpage), shown with its icon and name. */
  | { id: string; type: "page"; page: string }
  /**
   * A file of the user's (a row that holds one, by its id) in the text: an image shown in place, anything else as a
   * card that opens it. In Markdown, `![name|width|crop=x,y,w,h](boni:<id>)`, the width and the crop optional.
   */
  | ({ id: string; type: "file" } & FileShown)
  /**
   * Images side by side (task 2h): in Markdown, their images on one line, a space between them. Two to eight.
   */
  | { id: string; type: "files"; files: FileShown[] }
  | { id: string; type: "chart"; chart: string }
  /** A collection of the user's shown as a Notion database view (plan PR 19). */
  | {
      id: string;
      type: "database";
      source: string;
      view: DatabaseView;
      /** What it is called where a block is chosen (AU-130): it has no words of its own to be known by. */
      name?: string;
      /** Its rows come from an automation (pageFeeds.ts, AU-135), not from its collection. */
      feed?: PageFeed;
    }
  | {
      id: string;
      type: "action";
      label: string;
      /**
       * What it does when pressed (buttons.ts, docs/sistema.md §4.6, D-60): opens a screen's form (the first buttons,
       * and what one without it does), runs an action of the list, starts a flow, or opens a page with values.
       */
      does?: ButtonDoes;
      /** «Formulario»: the screen it opens. */
      screen?: string;
      /** A saved shortcut the button runs (the first pages); new buttons keep their own data instead. */
      shortcut?: string;
      mode?: "empty" | "open" | "save";
      values?: Record<string, string | number | boolean | string[]>;
      color?: string;
      /** «Acción»: the action of the list, the collection it works on, the record (a control's) and the values. */
      action?: ButtonAction;
      collection?: string;
      record?: string;
      set?: ButtonArgs;
      /** «Automatización»: the one it starts and what its form gets. */
      flow?: string;
      inputs?: ButtonArgs;
      /** «Página»: the page it opens and the values it carries there, as a link's. */
      to?: string;
      pass?: Record<string, string | number>;
    }
  | DataBlock
  /** One value of the page, shown as a control (pageValues.ts, docs/sistema.md §4.6). */
  | ControlBlock
  /** `pass`: values for the controls of the page it opens, by their ids (a value, or `$<a control of this page>`). */
  | { id: string; type: "link"; title?: string; to: string; pass?: Record<string, string | number> }
  /**
   * The page's chat (docs/sistema.md §4.6 point 6, D-61): the automation it is («Mensaje de chat» on this page and one «Agente»
   * step), by id. Only the app adds it (a model's `pages.add_block` does not); what it says and may do is the flow's.
   */
  | { id: string; type: "chat"; flow: string }
) & {
  /** Its place on the page's grid of 12 columns; a block without one is a row of its own, the whole width. */
  at?: Place;
};

/** How a database block shows its collection: Notion's layouts and their settings, all closed. */
export interface DatabaseSort {
  field: string;
  desc?: boolean;
  /** The fields that break its ties, in turn (task 219): by «Estado» and then by «Fecha». */
  more?: { field: string; desc?: boolean }[];
}
/** At most this many fields a view sorts by. */
export const MAX_SORTS = 5;
/** What a view sorts by, first to last. */
export const sortsOf = (view: Pick<DatabaseView, "sort">): { field: string; desc?: boolean }[] =>
  view.sort
    ? [
        { field: view.sort.field, ...(view.sort.desc ? { desc: true } : {}) },
        ...(view.sort.more ?? []),
      ]
    : [];
/** A view's `sort` from its fields in order; none, no sort. */
export const sortFrom = (
  list: readonly { field: string; desc?: boolean }[],
): DatabaseSort | undefined => {
  const [first, ...more] = list.slice(0, MAX_SORTS);
  return first && { ...first, ...(more.length ? { more } : {}) };
};

export interface DatabaseView {
  layout: "table" | "board" | "list" | "gallery" | "calendar" | "diagram";
  /** The select field whose options are a board's columns; in a table, the field its rows are grouped by (task 76). */
  group?: string;
  /** In a table grouped by a date: each day (without it), each week or each month (task 220). */
  groupSpan?: DayGroup;
  /** The date field a calendar places rows by. */
  date?: string;
  /**
   * The box a list goes by: it leads each row, and ticking it marks the row done (listBox.ts, D-168). `true`, the one
   * its collection says that means done (its role `done`), whichever it is by then; a field, another one, for this list
   * alone; `false`, none. Without it, a view from before.
   */
  box?: string | boolean;
  sort?: DatabaseSort;
  /** Properties not shown in this view. */
  hide?: string[];
  /** Its properties in the order the owner gave them; the ones not here follow, in the collection's (task 219). */
  order?: string[];
  /** Other collections the calendar also shows (as Boni Calendar showed every area at once). */
  also?: string[];
  /** A calendar's span: a month (the default) or a week. */
  span?: "month" | "week";
  /** Notion's filter: only the rows that match every item, a rule or a group of rules (its «Filtro avanzado»). */
  filter?: FilterItem[];
  /** System columns shown (decided 2026-10-24): kept by Boni, never edited by anyone; none by default. */
  system?: SystemColumn[];
  /** A table's calculation under each column (Notion's «Calcular», task 76), by field. */
  calc?: Record<string, Calc>;
  /** A table's columns up to this one stay in place when it scrolls sideways (Notion's «Fijar», task 76). */
  pin?: string;
  /** A table's columns whose text wraps instead of being cut (Notion's «Ajustar texto», task 76). */
  wrap?: string[];
}
/**
 * The calculations a table's column can show at its bottom (Notion's «Calcular»): any column counts; a number sums
 * and measures; a date says its first and last; a box counts what is ticked.
 */
export const CALCS = [
  "count",
  "filled",
  "empty",
  "unique",
  "percentFilled",
  "percentEmpty",
  "sum",
  "average",
  "median",
  "min",
  "max",
  "range",
  "earliest",
  "latest",
  "checked",
  "unchecked",
  "percentChecked",
] as const;
export type Calc = (typeof CALCS)[number];
/**
 * A view a collection keeps (task 69; decided 2026-11-05, Notion's views as tabs): a view with its own id and name. A
 * collection's views live in its account preferences (`rowUi.views`), the same on every device.
 */
export type SavedView = DatabaseView & { id: string; name: string };
const VIEW_ID = /^v_[a-z0-9]{1,24}$/;
/** At most this many views a collection keeps. */
export const MAX_VIEWS = 20;

/**
 * Whether a value is a closed view: its layout and its settings, nothing else (a page block's, a saved one's). Only a
 * page's table (`refs`) may take a rule's value from a control of its page.
 */
export function databaseViewOk(view: unknown, refs = false): view is DatabaseView {
  const v = isObj(view) ? view : null;
  const okField = (f: unknown) => f === undefined || (typeof f === "string" && ID.test(f));
  const byOk = (s: Record<string, unknown>, keys: string[]) =>
    only(s, keys) &&
    okField(s.field) &&
    s.field !== undefined &&
    (s.desc === undefined || typeof s.desc === "boolean");
  const sort = isObj(v?.sort) ? v.sort : null;
  const sortOk =
    v?.sort === undefined ||
    (!!sort &&
      byOk(sort, ["field", "desc", "more"]) &&
      (sort.more === undefined ||
        (Array.isArray(sort.more) &&
          sort.more.length < MAX_SORTS &&
          sort.more.every((m) => isObj(m) && byOk(m, ["field", "desc"])))));
  return !(
    !v ||
    !only(v, [
      "layout",
      "group",
      "groupSpan",
      "date",
      "box",
      "sort",
      "hide",
      "order",
      "also",
      "span",
      "filter",
      "system",
      "calc",
      "pin",
      "wrap",
    ]) ||
    (v.span !== undefined && v.span !== "month" && v.span !== "week") ||
    (v.groupSpan !== undefined && !(DAY_GROUPS as readonly unknown[]).includes(v.groupSpan)) ||
    (v.filter !== undefined && filterErrors(v.filter, refs).length > 0) ||
    (v.also !== undefined &&
      (!Array.isArray(v.also) || v.also.length > 10 || !v.also.every((f) => okField(f)))) ||
    !(DATABASE_LAYOUTS as readonly unknown[]).includes(v.layout) ||
    !okField(v.group) ||
    !okField(v.date) ||
    (typeof v.box !== "boolean" && !okField(v.box)) ||
    !sortOk ||
    (v.hide !== undefined &&
      (!Array.isArray(v.hide) || v.hide.length > 100 || !v.hide.every((f) => okField(f)))) ||
    (v.order !== undefined &&
      (!Array.isArray(v.order) || v.order.length > 200 || !v.order.every((f) => okField(f)))) ||
    (v.wrap !== undefined &&
      (!Array.isArray(v.wrap) || v.wrap.length > 100 || !v.wrap.every((f) => okField(f)))) ||
    !okField(v.pin) ||
    (v.calc !== undefined &&
      (!isObj(v.calc) ||
        Object.keys(v.calc).length > 100 ||
        !Object.entries(v.calc).every(
          ([f, c]) => ID.test(f) && (CALCS as readonly unknown[]).includes(c),
        ))) ||
    (v.system !== undefined &&
      (!Array.isArray(v.system) ||
        !v.system.every((c) => (SYSTEM_COLUMNS as readonly unknown[]).includes(c))))
  );
}

/** The saved views among a value (what is not one is left out; ids once each; at most `MAX_VIEWS`). */
export function savedViewsOf(value: unknown): SavedView[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: SavedView[] = [];
  for (const x of value) {
    if (!isObj(x) || typeof x.id !== "string" || !VIEW_ID.test(x.id) || seen.has(x.id)) continue;
    const name = typeof x.name === "string" ? x.name.trim().slice(0, 60) : "";
    const { id, name: _n, ...view } = x;
    if (!name || !databaseViewOk(view)) continue;
    seen.add(id);
    out.push({ ...(view as unknown as DatabaseView), id, name });
    if (out.length >= MAX_VIEWS) break;
  }
  return out;
}

const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * A collection's views changed in two places at once (task 217, problem 89): `mine`, made here from `was`, put on
 * what there is `now`. A view added, renamed or changed on either side stays, setting by setting (its filter there and
 * its sort here are both kept; the same one, as it is here); one deleted stays deleted, unless the other side changed
 * it. In the order there is now, a new one after the one it was put after here.
 */
export function mergeViews(
  was: readonly SavedView[],
  mine: readonly SavedView[],
  now: readonly SavedView[],
): SavedView[] {
  // None kept yet, or nobody else changed them: as they are here, their order too.
  if (!now.length || sameJson(was, now)) return [...mine];
  const of = (l: readonly SavedView[], id: string) => l.find((v) => v.id === id);
  const both = (v: SavedView, base: SavedView | undefined, there: SavedView): SavedView => {
    const [a, b, c] = [v, base ?? {}, there] as unknown as Record<string, unknown>[];
    const out: Record<string, unknown> = {};
    for (const k of new Set([...Object.keys(c ?? {}), ...Object.keys(a ?? {})])) {
      const value = sameJson(a?.[k], b?.[k]) ? c?.[k] : a?.[k];
      if (value !== undefined) out[k] = value;
    }
    return out as unknown as SavedView;
  };
  const out = now.flatMap((there) => {
    const here = of(mine, there.id);
    const base = of(was, there.id);
    if (here) return [both(here, base, there)];
    return base && sameJson(base, there) ? [] : [there];
  });
  mine.forEach((v, i) => {
    if (of(now, v.id)) return;
    const base = of(was, v.id);
    if (base && sameJson(base, v)) return;
    const before = mine.slice(0, i).findLast((x) => of(out, x.id));
    out.splice(before ? out.findIndex((x) => x.id === before.id) + 1 : 0, 0, v);
  });
  return out.length ? out : [...mine];
}

/** Each row's system columns, in the order a table shows them. */
export const SYSTEM_COLUMNS = [
  "created",
  "createdBy",
  "updated",
  "updatedBy",
  "editors",
  "viewers",
  "seenAt",
  "origin",
  "version",
  "size",
] as const;
export type SystemColumn = (typeof SYSTEM_COLUMNS)[number];
export interface DatabaseFilter {
  field: string;
  op: (typeof FILTER_OPS)[number];
  /**
   * Text, a number, an option's id or, for a date, a day ("YYYY-MM-DD"), "today", a range from today by name
   * (`DAY_RANGES`) or the days between two ("YYYY-MM-DD/YYYY-MM-DD"), as the operator needs.
   */
  value?: string | number;
  /** In a page's table: the value is what this control of the page holds (pageValues.ts); empty, no rule. */
  from?: string;
}
/**
 * Notion's advanced filter (task 75), one level deep: rules joined by «y» (all hold) or «o» (one holds), beside the
 * view's plain rules, which all hold. A view saved before groups is a list of plain rules and reads the same.
 */
export interface FilterGroup {
  join: "and" | "or";
  rules: DatabaseFilter[];
}
export type FilterItem = DatabaseFilter | FilterGroup;
export const isFilterGroup = (x: FilterItem): x is FilterGroup => "rules" in x;
/** Every rule of a filter, its groups' included (to know which fields it reads). */
export const filterRulesOf = (items: readonly FilterItem[]): DatabaseFilter[] =>
  items.flatMap((x) => (isFilterGroup(x) ? x.rules : [x]));
export const FILTER_OPS = [
  "is",
  "is_not",
  "contains",
  "not_contains",
  "empty",
  "not_empty",
  "checked",
  "unchecked",
  "before",
  "after",
  "on_or_before",
  "on_or_after",
  "gt",
  "lt",
] as const;
export const DATABASE_LAYOUTS = [
  "table",
  "board",
  "list",
  "gallery",
  "calendar",
  "diagram",
] as const;

export interface PageSpec {
  version: 1;
  /** The page uses the window's whole width (charts side by side) instead of a reading column. */
  full?: boolean;
  /** The Boni template it was made from (templates.ts), so it says «De Boni» or «Modificada» and can be restored. */
  template?: PageTemplate;
  /** The automation started when the owner opens it (pageEvents.ts, phase F17). */
  onOpen?: PageEvent;
  blocks: PageBlock[];
}

/**
 * A stored page as it reads now: blocks of a retired kind (`RETIRED_BLOCKS`) and Boni's own numbers (a data block
 * with `from: "boni"`, before they were collections) are left out, so the rest of the page still shows. Anything
 * else is left as it was (`pageErrors` judges it).
 */
export function withoutRetired(spec: unknown): unknown {
  if (!isObj(spec) || !Array.isArray(spec.blocks)) return spec;
  const gone = (b: unknown) =>
    isObj(b) &&
    ((RETIRED_BLOCKS as readonly unknown[]).includes(b.type) ||
      ((DATA_BLOCKS as readonly unknown[]).includes(b.type) && b.from === "boni"));
  const old = (b: unknown) => isObj(b) && "from" in b;
  if (!spec.blocks.some((b) => gone(b) || old(b))) return spec;
  return {
    ...spec,
    blocks: spec.blocks
      .filter((b) => !gone(b))
      .map((b) => {
        // A data block that only said where its data came from («Una colección») keeps the rest.
        if (!isObj(b) || !("from" in b)) return b;
        const { from: _f, source: _s, ...rest } = b;
        return rest;
      }),
  };
}

/** The blocks that hold text the user writes in place (and can turn into one another). */
export const TEXT_BLOCKS = [
  "text",
  "heading",
  "bullet",
  "numbered",
  "todo",
  "toggle",
  "quote",
  "callout",
  "code",
] as const;
export const PAGE_LIMITS = {
  blocks: 1000,
  heading: 200,
  text: 5000,
  code: 20000,
  label: 80,
  title: 120,
  /** What a page weighs as it is sent (bytes of JSON): the server takes no longer body (apps/server/src/reply.ts). */
  size: 8_000_000,
} as const;

/** The most numbers, bar lists and charts of a page the server computes (its data blocks). */
export const MAX_DATA_BLOCKS = 50;

const ID = /^[a-z0-9][a-z0-9_-]{0,63}$/i;
const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const only = (o: Record<string, unknown>, keys: string[]) =>
  Object.keys(o).every((k) => keys.includes(k));
const text = (v: unknown, max: number, empty = false) =>
  typeof v === "string" && v.length <= max && (empty || v.trim().length > 0);

export const emptyPage = (): PageSpec => ({ version: 1, blocks: [] });

/** A limit of PAGE_LIMITS a page passes: which, where (a block's id, none for the page), its maximum and its length. */
export interface PageLimitPassed {
  limit: keyof typeof PAGE_LIMITS;
  block?: string;
  max: number;
  length: number;
}

/** The longest text of a block of this kind, as `pageErrors` holds it (none: it has no text of its own). */
export function textLimit(type: unknown): number | undefined {
  if (type === "heading") return PAGE_LIMITS.heading;
  if (type === "code") return PAGE_LIMITS.code;
  return typeof type === "string" && TEXT_LIMITED.has(type) ? PAGE_LIMITS.text : undefined;
}
const TEXT_LIMITED = new Set(["text", "bullet", "numbered", "quote", "todo", "toggle", "callout"]);

/**
 * The limits of PAGE_LIMITS a page passes, block by block (empty when within them all): what the app checks before
 * sending a page, so one the server would refuse stays where it is written and says which limit is passed where
 * (task 209). The rest of `pageErrors` (a page's shape) is the editor's to keep, not the writer's.
 */
export function pageLimits(
  spec: { blocks: readonly unknown[] },
  title?: string,
): PageLimitPassed[] {
  const out: PageLimitPassed[] = [];
  if (title !== undefined && title.length > PAGE_LIMITS.title)
    out.push({ limit: "title", max: PAGE_LIMITS.title, length: title.length });
  if (spec.blocks.length > PAGE_LIMITS.blocks)
    out.push({ limit: "blocks", max: PAGE_LIMITS.blocks, length: spec.blocks.length });
  for (const b of spec.blocks) {
    if (!isObj(b)) continue;
    const block = typeof b.id === "string" ? b.id : undefined;
    const max = textLimit(b.type);
    if (max !== undefined && typeof b.text === "string" && b.text.length > max)
      out.push({
        limit: b.type === "heading" ? "heading" : b.type === "code" ? "code" : "text",
        ...(block ? { block } : {}),
        max,
        length: b.text.length,
      });
    if (
      b.type === "action" &&
      b.shortcut !== undefined &&
      typeof b.label === "string" &&
      b.label.length > PAGE_LIMITS.label
    )
      out.push({
        limit: "label",
        ...(block ? { block } : {}),
        max: PAGE_LIMITS.label,
        length: b.label.length,
      });
  }
  return out;
}

/** Problems of a page's spec (empty when it is fine): closed, every block of the catalogue, within limits. */
export function pageErrors(spec: unknown): string[] {
  if (
    !isObj(spec) ||
    spec.version !== 1 ||
    !Array.isArray(spec.blocks) ||
    !only(spec, ["version", "full", "template", "onOpen", "blocks"]) ||
    (spec.full !== undefined && typeof spec.full !== "boolean") ||
    (spec.template !== undefined && !isPageTemplate(spec.template)) ||
    (spec.onOpen !== undefined && !pageEventOk(spec.onOpen))
  )
    return ["page: { version: 1, full?, template?, onOpen?, blocks: [...] }"];
  if (spec.blocks.length > PAGE_LIMITS.blocks)
    return [`page: at most ${PAGE_LIMITS.blocks} blocks`];
  const errors: string[] = [];
  const ids = new Set<string>();
  /** Each row's columns and their widths, which add up to at most 12. */
  const rows = new Map<string, Map<number, number>>();
  spec.blocks.forEach((b, i) => {
    const w = `blocks[${i}]`;
    if (!isObj(b) || typeof b.id !== "string" || !ID.test(b.id)) {
      errors.push(`${w}: needs an id`);
      return;
    }
    if (ids.has(b.id)) errors.push(`${w}: id used twice`);
    ids.add(b.id);
    if (b.at !== undefined) {
      const at = b.at;
      if (
        !isObj(at) ||
        !only(at, ["row", "col", "w", "h"]) ||
        typeof at.row !== "string" ||
        !ID.test(at.row) ||
        !Number.isInteger(at.col) ||
        (at.col as number) < 0 ||
        (at.col as number) > 11 ||
        !Number.isInteger(at.w) ||
        (at.w as number) < 1 ||
        (at.w as number) > 12 ||
        (at.h !== undefined && at.h !== "s" && at.h !== "m" && at.h !== "l")
      )
        errors.push(`${w}: at { row, col 0-11, w 1-12, h s|m|l }`);
      else {
        let cols = rows.get(at.row);
        if (!cols) {
          cols = new Map();
          rows.set(at.row, cols);
        }
        const had = cols.get(at.col as number);
        if (had !== undefined && had !== at.w)
          errors.push(`${w}: a column has one width (row ${at.row}, column ${String(at.col)})`);
        cols.set(at.col as number, at.w as number);
      }
    }
    const indentOk =
      b.indent === undefined || (typeof b.indent === "number" && [1, 2, 3, 4].includes(b.indent));
    const textual = (extra: string[], max: number = PAGE_LIMITS.text) =>
      only(b, ["at", "id", "type", "text", "indent", ...extra]) &&
      text(b.text, max, true) &&
      indentOk;
    switch (b.type) {
      case "heading":
        if (
          !textual(["level"], PAGE_LIMITS.heading) ||
          (b.level !== undefined && b.level !== 1 && b.level !== 2 && b.level !== 3)
        )
          errors.push(`${w}: a heading has text and a level 1-3`);
        break;
      case "text":
      case "bullet":
      case "numbered":
      case "quote":
        if (!textual([])) errors.push(`${w}: a text block has text`);
        break;
      case "code":
        if (
          !textual(["lang"], PAGE_LIMITS.code) ||
          (b.lang !== undefined && (typeof b.lang !== "string" || !/^[\w+-]{1,20}$/.test(b.lang)))
        )
          errors.push(`${w}: a code block has text`);
        break;
      case "todo":
        if (!textual(["done"]) || (b.done !== undefined && typeof b.done !== "boolean"))
          errors.push(`${w}: a to-do has text and done`);
        break;
      case "toggle":
        if (!textual(["open"]) || (b.open !== undefined && typeof b.open !== "boolean"))
          errors.push(`${w}: a toggle has text and open`);
        break;
      case "callout":
        if (
          !textual(["icon"]) ||
          (b.icon !== undefined &&
            (typeof b.icon !== "string" || [...b.icon].length > 8 || /[<>&]/.test(b.icon)))
        )
          errors.push(`${w}: a callout has text and an emoji`);
        break;
      case "divider":
        if (!only(b, ["at", "id", "type"])) errors.push(`${w}: a divider has nothing else`);
        break;
      case "file":
        if (!isFileShown(b, ["at", "id", "type"]))
          errors.push(`${w}: a file names its row and has a name`);
        break;
      case "files": {
        const items: unknown[] = Array.isArray(b.files) ? b.files : [];
        if (
          !only(b, ["at", "id", "type", "files"]) ||
          items.length < 2 ||
          items.length > ROW_MAX ||
          items.some((x) => !isObj(x) || !isFileShown(x, []))
        )
          errors.push(`${w}: a row of images has two to ${ROW_MAX}, each naming its row`);
        break;
      }
      case "page":
        if (
          !only(b, ["at", "id", "type", "page"]) ||
          typeof b.page !== "string" ||
          !ID.test(b.page)
        )
          errors.push(`${w}: a page link names its page`);
        break;
      case "chat":
        if (
          !only(b, ["at", "id", "type", "flow"]) ||
          typeof b.flow !== "string" ||
          !ID.test(b.flow)
        )
          errors.push(`${w}: a chat names its flow`);
        break;
      case "chart":
        if (
          !only(b, ["at", "id", "type", "chart"]) ||
          typeof b.chart !== "string" ||
          !ID.test(b.chart)
        )
          errors.push(`${w}: a chart names its chart`);
        break;
      case "database": {
        if (
          !only(b, ["at", "id", "type", "source", "view", "name", "feed"]) ||
          typeof b.source !== "string" ||
          !ID.test(b.source) ||
          (b.name !== undefined && !text(b.name, PAGE_LIMITS.label)) ||
          (b.feed !== undefined && !pageFeedOk(b.feed)) ||
          !databaseViewOk(b.view, true)
        )
          errors.push(`${w}: a database names its collection and a closed view`);
        break;
      }
      case "action":
        // A button of the first pages runs a saved shortcut; any other is the block catalogue's.
        if (b.shortcut !== undefined) {
          if (
            !only(b, ["at", "id", "type", "screen", "label", "shortcut"]) ||
            typeof b.screen !== "string" ||
            !ID.test(b.screen) ||
            !text(b.label, PAGE_LIMITS.label) ||
            typeof b.shortcut !== "string" ||
            !ID.test(b.shortcut)
          )
            errors.push(`${w}: an action names a screen and has a label`);
        } else if (b.does === undefined || b.does === "screen") {
          if (catalogueErrors(b).length)
            errors.push(`${w}: an action names a screen and has a label`);
        } else
          for (const p of catalogueErrors(b))
            errors.push(
              `${w}: ${p.key ? `${p.key} ` : ""}${p.code === "missing" ? "is missing" : p.code === "not-allowed" ? "is not allowed here" : "is not valid"}`,
            );
        break;
      case "number":
      case "bars":
      case "graph":
      case "control":
      case "link":
        for (const p of catalogueErrors(b))
          errors.push(
            `${w}: ${p.key ? `${p.key} ` : ""}${p.code === "missing" ? "is missing" : p.code === "not-allowed" ? "is not allowed here" : "is not valid"}`,
          );
        break;
      default:
        errors.push(`${w}: unknown block "${String(b.type)}"`);
    }
  });
  for (const [row, cols] of rows) {
    const total = [...cols.values()].reduce((a, x) => a + x, 0);
    if (total > 12) errors.push(`row ${row}: its columns are ${total} twelfths wide (at most 12)`);
  }
  // What a block names of the page's controls is there and fits (D-59).
  if (!errors.length) errors.push(...valueRefErrors(spec.blocks as PageBlock[]));
  return errors;
}
