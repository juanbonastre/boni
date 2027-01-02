/**
 * What the real server refuses, for the stand-in of `fixtures.ts` (T-28): the same limits and checks, from the same
 * packages the server takes them from, asked before the stand-in does anything with a request. It runs inside the
 * page (`fixtures.ts` bundles it), so it imports only what a browser can run. What the server checks in code no
 * browser can load is written here again, in the server's order; `limit-cases.ts` is run against both.
 */
import { accountLabel, backAddress } from "../apps/server/src/bankLimits.ts";
import { offered, offers } from "../apps/server/src/sampleTables.ts";
import { screenRefs } from "../apps/server/src/screenRefs.ts";
import { usesSent } from "../apps/server/src/usesSent.ts";
import { Invalid, normalizeSpec } from "../apps/server/src/v1/contract.ts";
import { chatChange } from "../packages/agent/src/chatChange.ts";
import {
  DEFAULT_MODELS,
  modelsErrors,
  TAG_NAME_MAX,
  ROLES as USES,
} from "../packages/agent/src/models.ts";
import { GUIDE_LIMITS } from "../packages/agent/src/reading.ts";
import { REPLY_LIMITS } from "../packages/agent/src/replyLimits.ts";
import {
  DRAFT_MAX,
  parseAutomation as readAutomation,
} from "../packages/automations/src/format.ts";
import { FormatError } from "../packages/automations/src/formatError.ts";
import { parsePackage } from "../packages/automations/src/packages.ts";
import {
  type FunctionDoc,
  functionProblems,
  parseFunctionDoc,
} from "../packages/automations/src/savedFunctions.ts";
import { APP_ID } from "../packages/banks/src/model.ts";
import { isoToDay } from "../packages/calendar/src/codec.ts";
import { MAX_NAME, MAX_OPTIONS, nameKey, sameName } from "../packages/entities/src/names.ts";
import {
  newColumn as checkedColumn,
  MAX_NEW_COLUMNS,
  NewCollectionError,
} from "../packages/entities/src/newCollection.ts";
import { joinClashes } from "../packages/entities/src/ops.ts";
import { placeOf } from "../packages/entities/src/places.ts";
import {
  DONE_LOOKS,
  ROLE_TYPES,
  ROLES,
  type Role,
  rolesProblem,
} from "../packages/entities/src/roles.ts";
import type { FieldType, Schema } from "../packages/entities/src/schema.ts";
import {
  type CheckedField,
  checkValue,
  MAX_LONGTEXT,
  MAX_TEXT,
  nameWith,
} from "../packages/entities/src/values.ts";
import { type WebKeyInfo, webKeyWrong } from "../packages/entities/src/webKey.ts";
import { LEVELS as LEVELS_OF_ACCESS, PART_LEVELS } from "../packages/store/src/levels.ts";
import { type ButtonBlock, buttonDoes, pressedAs } from "../packages/views/src/buttons.ts";
import { catalogueErrors } from "../packages/views/src/catalogue.ts";
import { SpecError, validate } from "../packages/views/src/chart.ts";
import { filterErrors } from "../packages/views/src/filter.ts";
import { moneyProfile } from "../packages/views/src/money.ts";
import {
  DATA_BLOCKS,
  MAX_DATA_BLOCKS,
  MAX_VIEWS,
  mergeViews,
  PAGE_LIMITS,
  type PageSpec,
  pageErrors,
  savedViewsOf,
  withoutRetired,
} from "../packages/views/src/page.ts";
import { controlsOf } from "../packages/views/src/pageValues.ts";
import { SYS } from "../packages/views/src/templates.ts";
import { textMark } from "../packages/views/src/textMark.ts";

export { ownViewsServer } from "./own-views.ts";
export { sharedServer } from "./shared-rules.ts";
export { nameKey, nameWith, placeOf, sameName, textMark };

/** An answer of the server: its status and its body, as text. */
export type Answer = [number, string];

type Rec = Record<string, unknown>;
type Field = CheckedField & {
  id: string;
  name: string;
  options?: { id: string; name: string }[];
  relation?: { target: string; many?: boolean };
  inherited?: boolean;
};
/** One of the user's collections, as the stand-in keeps it. */
export interface Collection {
  id: string;
  name: string;
  titleField: string;
  fields: Field[];
  parent?: string;
  roles?: Partial<Record<Role, string>>;
  rowUi?: { views?: unknown };
}
/** What the stand-in holds as a request arrives. Something it does not hold gives undefined: that is its 404 to say. */
export interface Held {
  collections: Collection[];
  pages: { id: string; parent?: unknown; spec?: unknown }[];
  /** The collection of a record that is not in the trash. */
  kindOf(row: string): string | undefined;
  /** What a row has now in a column: a record its relation names already may be gone (task 244). */
  valueOf?(row: string, field: string): unknown;
  /** Whether some record has a value in this column. */
  used(type: string, field: string): boolean;
  /** Whether a write to a row would be answered «changed», which the server says before it checks its values. */
  changed(row: string, body: unknown): boolean;
  /** Whether a question that waits is an automation's («Preguntar») or the assistant's. */
  asks(id: string): "automation" | "assistant" | undefined;
  /** Whether this device may change that automation now. */
  automation(id: string | null): boolean;
  /** Whether that is remembered, as the app last saw it: else the server says it is gone or changed first. */
  memory(id: string, version: unknown): boolean;
  /** «Modelos» as last answered: his own models in their order (not the server's), and the labels there are. */
  models: { own: string[]; tags: { id: string; name: string }[] };
  /** The keys of webs, as everybody knows them (IN-30). */
  webKeys: readonly WebKeyInfo[];
}

const no = (status: number, error: string, more: Rec = {}): Answer => [
  status,
  JSON.stringify({ error, ...more }),
];
const bad = (error: string, more: Rec = {}) => no(400, error, more);
const rec = (v: unknown): Rec =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Rec) : ({} as Rec);
const isRec = (v: unknown): v is Rec => typeof v === "object" && v !== null && !Array.isArray(v);
/** A text of 1 to `max` characters (the server's `str`, agent.ts). */
const str = (v: unknown, max: number) => typeof v === "string" && v.length > 0 && v.length <= max;

// ------------------------------------------------------------------ pages (apps/server/src/pages.ts)

const PAGE_ID = /^e_[0-9a-hjkmnp-tv-z]{26}$/;
const badTitle = (t: unknown) => typeof t !== "string" || t.length > PAGE_LIMITS.title;

function newPage(b: Rec): Answer | null {
  if (b.id !== undefined && (typeof b.id !== "string" || !PAGE_ID.test(b.id))) return bad("bad-id");
  if (badTitle(b.title ?? "")) return bad("bad-title");
  if (b.spec !== undefined && b.spec !== null && pageErrors(b.spec).length) return bad("bad-spec");
  return null;
}

/** What a page holds, as the server reads it (`toPage`); null when it cannot (a newer Boni wrote it). */
function readPage(page: Held["pages"][number] | undefined): PageSpec | null {
  if (!page?.spec) return null;
  const spec = withoutRetired(page.spec);
  return pageErrors(spec).length ? null : (spec as PageSpec);
}

/** A button pressed on a page that is not as he saw it (`pressButton`, apps/server/src/buttons.ts). */
function pressedOn(b: Rec, held: Held): Answer | null {
  const blocks = readPage(held.pages.find((p) => p.id === b.page))?.blocks ?? [];
  const button = blocks.find((x) => x.id === b.block) as ButtonBlock | undefined;
  if (typeof b.as !== "string" || b.event !== undefined || button?.type !== "action") return null;
  const runs = ["action", "flow"].includes(buttonDoes(button));
  return runs && b.as !== pressedAs(button, controlsOf(blocks)) ? no(409, "page-changed") : null;
}

/** A copy is whole or none: not of a page it cannot read, itself or under it (`copyPage`). */
function copiedPage(id: string, held: Held): Answer | null {
  const from = held.pages.filter((p) => p.id === id);
  for (const at of from) from.push(...held.pages.filter((p) => p.parent === at.id));
  return from.some((p) => p.spec && !readPage(p)) ? no(409, "unreadable") : null;
}

function changedPage(id: string, b: Rec, held: Held): Answer | null {
  const page = held.pages.find((p) => p.id === id);
  if (!page) return null;
  if (b.base !== undefined && !Number.isInteger(b.base)) return bad("bad-base");
  if (b.title !== undefined && badTitle(b.title)) return bad("bad-title");
  if (
    b.icon !== undefined &&
    (typeof b.icon !== "string" || [...b.icon].length > 8 || /[<>&]/.test(b.icon))
  )
    return bad("bad-icon");
  if (b.parent !== undefined && b.parent !== null && b.parent !== "") {
    // An existing page, and none under this one.
    let at = held.pages.find((p) => p.id === b.parent);
    if (!at) return bad("bad-parent");
    for (let n = 0; at && n <= held.pages.length; n++) {
      if (at.id === id) return bad("bad-parent");
      const up: unknown = at.parent;
      at = held.pages.find((p) => p.id === up);
    }
  }
  if (b.position !== undefined && !Number.isFinite(b.position)) return bad("bad-position");
  if (b.spec !== undefined && page.spec && !readPage(page)) return no(409, "unreadable");
  if (b.spec !== undefined && pageErrors(b.spec).length) return bad("bad-spec");
  return null;
}

// ------------------------------------------------------------------ rows (apps/server/src/data.ts)

/** A value as the store keeps it, to compare one with another (`changedSince`): as it is when it does not fit. */
export function kept(type: Collection | undefined, field: string, v: unknown): unknown {
  const f = type?.fields.find((x) => x.id === field);
  const c = f && checkValue(f, v ?? null);
  return c?.ok ? (c.value ?? null) : (v ?? null);
}

/** The values of a write, against the collection's columns (`writesOf`). */
export function badFields(type: Collection, values: unknown): Answer | null {
  if (!isRec(values)) return bad("bad-values");
  const known = new Set(type.fields.map((f) => f.id));
  return Object.keys(values).some((k) => !known.has(k)) ? bad("bad-field") : null;
}

/** What of them the store refuses, and how the answer says it (`refusedValues`). */
export function badValues(type: Collection, values: Rec, held: Held, row?: string): Answer | null {
  const f = type.fields.find((x) => x.id in values && !checkValue(x, values[x.id]).ok);
  if (f) {
    const max = f.type === "text" ? MAX_TEXT : f.type === "longtext" ? MAX_LONGTEXT : null;
    const v = values[f.id];
    return max !== null && typeof v === "string" && v.length > max
      ? bad("too-long", { max })
      : bad("bad-values", { kind: f.type });
  }
  // A relation points to records that are there, of its collection or one inside it.
  for (const x of type.fields) {
    if (x.type !== "relation" || values[x.id] === undefined || values[x.id] === null) continue;
    const ids = Array.isArray(values[x.id]) ? (values[x.id] as string[]) : [values[x.id] as string];
    const now = row === undefined ? null : held.valueOf?.(row, x.id);
    const had: unknown[] = Array.isArray(now) ? now : [now];
    if (
      ids.some(
        (id) => !had.includes(id) && !inBranch(held, x.relation?.target ?? "", held.kindOf(id)),
      )
    )
      return bad("bad-values");
  }
  return null;
}

function inBranch(held: Held, root: string, type: string | undefined): boolean {
  let at = held.collections.find((c) => c.id === type);
  for (let n = 0; at && n <= held.collections.length; n++) {
    if (at.id === root) return true;
    const up = at.parent;
    at = held.collections.find((c) => c.id === up);
  }
  return false;
}

function newRow(type: Collection | undefined, b: Rec, held: Held): Answer | null {
  if (!type || b.copy !== undefined) return null;
  const values = b.values ?? {};
  return badFields(type, values) ?? badValues(type, values as Rec, held);
}

function changedRow(id: string, b: Rec, held: Held): Answer | null {
  const type = held.collections.find((c) => c.id === held.kindOf(id));
  if (!type) return null;
  const values = b.values ?? {};
  const wrong = badFields(type, values);
  if (wrong) return wrong;
  if (held.changed(id, b)) return null;
  if (b.bodyPart === undefined && b.body !== undefined) {
    if (typeof b.body !== "string") return bad("bad-body");
    if (b.body.length > MAX_LONGTEXT) return bad("too-long", { max: MAX_LONGTEXT });
  }
  return badValues(type, values as Rec, held, id);
}

// ------------------------------------------------------------------ collections and their columns (data.ts)

/** A name (`nameOf`): over its limit it is refused, and so is none. */
function badName(v: unknown): Answer | null {
  const name = typeof v === "string" ? v.trim() : "";
  return name.length > MAX_NAME ? bad("too-long") : name ? null : bad("bad-body");
}
const trimmed = (v: unknown) => (typeof v === "string" ? v.trim() : "");

const COLUMN_TYPES: readonly unknown[] = [
  "text",
  "longtext",
  "number",
  "select",
  "multiselect",
  "date",
  "datetime",
  "checkbox",
  "url",
  "email",
  "phone",
] satisfies FieldType[];
const isList = (kind: unknown) => kind === "select" || kind === "multiselect";

function badOptions(raw: unknown, was: readonly { id: string; name: string }[]): Answer | null {
  if (!Array.isArray(raw)) return bad("bad-body");
  if (raw.length > MAX_OPTIONS) return bad("too-many", { max: MAX_OPTIONS });
  const out: { id: string | undefined; name: string }[] = [];
  for (const o of raw as { id?: unknown; name?: unknown }[]) {
    const old = typeof o?.id === "string" ? was.find((x) => x.id === o.id) : undefined;
    // One that keeps its name keeps it, whatever the rules of names were when it was given.
    const kept = old !== undefined && old.name === o.name;
    const wrong = kept ? null : badName(o?.name);
    if (wrong) return wrong;
    const name = kept ? old.name : trimmed(o.name);
    const like = out.find((x) => sameName(x.name, name));
    if (like && !(kept && was.some((x) => x.id === like.id && x.name === like.name)))
      return no(409, "option-taken");
    out.push({ id: old?.id, name });
  }
  return null;
}

/** The sample tables the server offers (D-181), in Spanish. */
export const samplesOffered = () => offers("es");

/** The columns a new one comes with, each by itself (`columnsAsked`, data.ts); two of one name are said at the end. */
function badColumns(b: Rec): Answer | null {
  if (b.title !== undefined && typeof b.title !== "string") return bad("bad-body");
  if (b.columns === undefined) return null;
  if (!Array.isArray(b.columns) || b.columns.length > MAX_NEW_COLUMNS) return bad("bad-body");
  for (const c of b.columns.map(rec)) {
    if (typeof c.name !== "string" || typeof c.type !== "string") return bad("bad-body");
    try {
      const options = Array.isArray(c.options)
        ? c.options.filter((x) => typeof x === "string")
        : null;
      checkedColumn({ name: c.name, type: c.type, options });
    } catch (e) {
      if (e instanceof NewCollectionError) return bad(e.code, e.detail);
      throw e;
    }
  }
  return null;
}

function newCollection(b: Rec, held: Held): Answer | null {
  if (b.sample !== undefined) {
    const sample = typeof b.sample === "string" ? offered(b.sample, "es") : undefined;
    if (!sample) return no(400, "bad-body");
    return held.collections.some((c) => sameName(c.name, sample.name)) ? no(409, "taken") : null;
  }
  const columns = badColumns(b);
  if (columns) return columns;
  const wrong = badName(b.name);
  if (wrong) return wrong;
  if (
    b.parent !== undefined &&
    b.parent !== null &&
    !(typeof b.parent === "string" && held.collections.some((c) => c.id === b.parent))
  )
    return no(404, "not-found");
  const name = trimmed(b.name);
  if (held.collections.some((c) => sameName(c.name, name))) return no(409, "taken");
  const names = [trimmed(b.title) || "Título"];
  for (const c of (b.columns ?? []) as { name: string }[]) {
    if (names.some((x) => sameName(x, c.name.trim())))
      return bad("column-taken", { name: c.name.trim() });
    names.push(c.name.trim());
  }
  return null;
}

function renamedCollection(type: Collection, b: Rec, held: Held): Answer | null {
  const wrong = badName(b.name);
  if (wrong) return wrong;
  const name = trimmed(b.name);
  return held.collections.some((c) => c.id !== type.id && sameName(c.name, name))
    ? no(409, "taken")
    : null;
}

function movedCollection(type: Collection, b: Rec, held: Held): Answer | null {
  if (b.parent === null) return null;
  // Into one of the user's, and never inside its own branch.
  const into = held.collections.find((c) => c.id === b.parent);
  if (!into || inBranch(held, type.id, into.id)) return bad("bad-body");
  if (type.parent === into.id) return null;
  // Two columns that would be one, and are not: of other kinds, of other names, or two of one name.
  const types = Object.fromEntries(held.collections.map((c) => [c.id, c]));
  const clash = joinClashes({ types } as unknown as Schema, type.id, into.id).find((c) =>
    ["kind", "name", "taken"].includes(c.why),
  );
  return clash
    ? no(409, "columns-differ", {
        why: clash.why,
        column: clash.field.name,
        at: types[clash.at]?.name,
        other: clash.other.name,
        into: into.name,
      })
    : null;
}

function newColumn(type: Collection, b: Rec, held: Held): Answer | null {
  const taken = (name: string) => type.fields.some((f) => sameName(f.name, name));
  const from = b.copy === undefined ? undefined : type.fields.find((f) => f.id === b.copy);
  if (b.copy !== undefined && !from) return no(404, "not-found");
  if (from && from.id === type.titleField) return bad("bad-body");
  const wrong = badName(b.name);
  if (wrong) return wrong;
  const kind = from?.type ?? b.type;
  const target =
    from?.relation?.target ??
    (kind === "relation" && held.collections.some((c) => c.id === b.target) ? b.target : undefined);
  if (!COLUMN_TYPES.includes(kind) && !target) return bad("bad-body");
  // A copy whose name is taken gets a number.
  if (!from && taken(trimmed(b.name))) return no(409, "taken");
  if (!from && b.beside !== undefined) {
    const { field, side } = rec(b.beside);
    if (!type.fields.some((f) => f.id === field)) return no(404, "not-found");
    if (side !== "left" && side !== "right") return bad("bad-body");
  }
  return !from && isList(kind) && b.options !== undefined ? badOptions(b.options, []) : null;
}

function changedColumn(type: Collection, field: string, b: Rec, held: Held): Answer | null {
  const f = type.fields.find((x) => x.id === field);
  if (!f) return no(404, "not-found");
  if (f.inherited) return bad("bad-body");
  if (b.name !== undefined) {
    const wrong = badName(b.name);
    if (wrong) return wrong;
    const name = trimmed(b.name);
    if (type.fields.some((x) => x.id !== f.id && sameName(x.name, name))) return no(409, "taken");
  }
  const to = b.type;
  let said = false;
  if (to !== undefined && to !== f.type) {
    if (!COLUMN_TYPES.includes(to) || f.id === type.titleField) return bad("bad-body");
    const used = held.used(type.id, f.id);
    if (!COLUMN_TYPES.includes(f.type) && used) return no(409, "in-use");
    const plays = ROLES.some(
      (r) => type.roles?.[r] === f.id && !(ROLE_TYPES[r] as readonly unknown[]).includes(to),
    );
    if (plays && used) return no(409, "plays-role");
    said = isList(to) && !f.options && b.options !== undefined;
    const wrong = said ? badOptions(b.options, []) : null;
    if (wrong) return wrong;
  }
  if (b.options === undefined || said) return null;
  return isList(to ?? f.type) ? badOptions(b.options, f.options ?? []) : bad("bad-body");
}

function givenRoles(type: Collection, b: Rec): Answer | null {
  const roles = b.roles ?? (b.ticks === undefined ? undefined : {});
  if (!isRec(roles)) return bad("bad-request");
  // A box made with the role, by its name (D-173).
  const box = isRec(roles.done) && typeof roles.done.new === "string" ? roles.done.new : "";
  const given = Object.entries(roles).filter(([r]) => !(r === "done" && box.trim()));
  if (given.some(([, f]) => f !== null && typeof f !== "string")) return bad("bad-request");
  if (b.ticks !== undefined) {
    if (!isRec(b.ticks)) return bad("bad-argument");
    const { all, look, ...other } = b.ticks;
    const known = look === undefined || look === null || DONE_LOOKS.some((x) => x === look);
    if (
      Object.keys(other).length ||
      !known ||
      !["boolean", "undefined"].includes(typeof (all ?? undefined))
    )
      return bad("bad-ticks");
  }
  if (box.trim().length > MAX_NAME) return bad("too-long");
  if (!given.length && !box && !Object.keys(rec(b.ticks)).length) return bad("bad-argument");
  const next: Partial<Record<Role, string>> = { ...type.roles };
  let fits = true;
  for (const [r, f] of given as [Role, string | null][]) {
    if (!ROLES.includes(r)) return bad("bad-role");
    if (f === null) delete next[r];
    else {
      const field = type.fields.find((x) => x.id === f);
      if (!field) return bad("unknown-field");
      if (!ROLE_TYPES[r].includes(field.type)) fits = false;
      next[r] = f;
    }
  }
  return fits && !rolesProblem(next) ? null : bad("bad-roles");
}

const COLUMN = /^[A-Za-z0-9_.:-]{1,64}$/;
const GROUP = /^[A-Za-z0-9_-]{1,64}:[A-Za-z0-9_-]{1,64}$/;

/** How a collection's rows open, its table and its views (`setRowUi`). */
function changedRowUi(id: string, b: Rec, held: Held): Answer | null {
  const type = held.collections.find((c) => c.id === id);
  if (!type) {
    // Boni's own keep only their widths and their views.
    if (!id.startsWith("t_sys_")) return null;
    if (Object.keys(b).some((k) => k !== "widths" && k !== "views" && k !== "was"))
      return bad("bad-body");
  }
  if (b.open !== undefined && typeof b.open !== "boolean") return bad("bad-open");
  if (
    b.hidden !== undefined &&
    (!Array.isArray(b.hidden) || b.hidden.some((x) => !type?.fields.some((f) => f.id === x)))
  )
    return bad("bad-hidden");
  if (b.related !== undefined && typeof b.related !== "boolean") return bad("bad-related");
  if (
    b.folded !== undefined &&
    (!Array.isArray(b.folded) ||
      b.folded.length > 200 ||
      b.folded.some((x) => typeof x !== "string" || !GROUP.test(x)))
  )
    return bad("bad-folded");
  if (b.views !== undefined) {
    const views = savedViewsOf(b.views);
    if (!Array.isArray(b.views) || views.length !== b.views.length) return bad("bad-views");
    const next = Array.isArray(b.was)
      ? mergeViews(savedViewsOf(b.was), views, savedViewsOf(type?.rowUi?.views))
      : views;
    if (next.length > MAX_VIEWS) return no(409, "too-many-views");
  }
  if (b.widths !== undefined) {
    const w = b.widths as Rec | null;
    const fits = ([k, v]: [string, unknown]) =>
      COLUMN.test(k) && Number.isInteger(v) && (v as number) >= 40 && (v as number) <= 1600;
    if (!isRec(w) || !Object.entries(w).every(fits) || Object.keys(w).length > 200)
      return bad("bad-widths");
  }
  return null;
}

const LEVELS: readonly unknown[] = ["visible", "opaque", "restricted", "private"];
/** A part of a collection with its own level for the models (`setRule`): conditions on its columns. */
function newRule(type: Collection | undefined, b: Rec): Answer | null {
  if (!type) return null;
  if (!LEVELS.includes(b.level)) return bad("bad-level");
  const f = b.filter;
  if (!Array.isArray(f) || !f.length || filterErrors(f).length) return bad("bad-filter");
  return f.every((r) => type.fields.some((c) => c.id === r.field)) ? null : bad("bad-filter");
}
/** What somebody may be let do in a collection, or in a part of it: a field or what a filter matches (`accessList.ts`). */
function newLevel(b: Rec): Answer | null {
  if (b.part === undefined)
    return b.level === null || (LEVELS_OF_ACCESS as readonly unknown[]).includes(b.level)
      ? null
      : bad("bad-level");
  const p = b.part as Rec | null;
  if (!isRec(p)) return bad("bad-part");
  const byField = typeof p.field === "string";
  const byFilter = Array.isArray(p.filter);
  if (byField && byFilter) return bad("bad-part");
  if (typeof p.id !== "string" && (p.level === null || byField === byFilter))
    return bad("bad-part");
  if (p.level === null) return null;
  if (!(PART_LEVELS as readonly unknown[]).includes(p.level)) return bad("bad-level");
  return byFilter && filterErrors(p.filter as unknown[]).length ? bad("bad-filter") : null;
}

/** The id its device gives a row, of a page's form (`ROW_ID`, data.ts). */
const ROW_ID = PAGE_ID;
/** A file pasted or dropped into a page (`addFile`): its name and its bytes, as base64 in the request. */
const MAX_PASTED_BYTES = 5 * 1024 * 1024;
function newFile(b: Rec, held: Held): Answer | null {
  const name = trimmed(b.name);
  if (!name || name.length > 200 || /[/\\]/.test(name) || name.startsWith("."))
    return bad("bad-name");
  const data = typeof b.data === "string" ? b.data : "";
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(data)) return bad("bad-data");
  const bytes = Math.floor((data.replace(/=+$/, "").length * 3) / 4);
  if (!bytes || bytes > MAX_PASTED_BYTES) return no(413, "too-big");
  if (b.id !== undefined && (typeof b.id !== "string" || !ROW_ID.test(b.id))) return bad("bad-id");
  const holds = (c: Collection) => c.fields.some((f) => f.type === "file");
  return typeof b.into === "string" && !held.collections.some((c) => c.id === b.into && holds(c))
    ? bad("bad-into")
    : null;
}

const isBlock = (x: Rec) =>
  str(x.id, Infinity) && (DATA_BLOCKS as readonly unknown[]).includes(x.type);
/** The page's controls that come with its blocks (`controlsIn`, blocks.ts). */
const areControls = (v: unknown) =>
  v === undefined ||
  (Array.isArray(v) &&
    v.length <= MAX_DATA_BLOCKS &&
    v.every((c) => rec(c).type === "control" && !catalogueErrors(c).length));

function askedBlocks(b: Rec): Answer | null {
  return Array.isArray(b.blocks) &&
    b.blocks.length <= MAX_DATA_BLOCKS &&
    b.blocks.every((x) => isBlock(rec(x))) &&
    areControls(b.controls)
    ? null
    : bad("bad-blocks");
}

/** What a number or a page's table counts, listed (`blockRowsOf`). */
function askedBlockRows(b: Rec, held: Held): Answer | null {
  const block = rec(b.block);
  const fits =
    block.type === "database"
      ? typeof block.id === "string" &&
        held.collections.some((c) => c.id === block.source) &&
        !filterErrors(rec(block.view).filter ?? [], true).length
      : typeof block.id === "string" && (DATA_BLOCKS as readonly unknown[]).includes(block.type);
  return fits && areControls(b.controls) ? null : bad("bad-block");
}

/** The mother given to a row of «Mis datos»: a row of its own kind (`motherOf`, myData.ts). */
function badMother(kind: readonly { id: string }[], v: unknown, held: Held): Answer | null {
  if (typeof v !== "string") return bad("bad-body");
  const at = v.replace(SYS.data.row, "");
  if (![...held.collections, ...held.pages].some((x) => x.id === at) || at === v)
    // Boni's own records are rows too, and nobody's mother.
    return at.startsWith("t_sys_") ? bad("bad-body") : no(404, "not-found");
  return kind.some((x) => x.id === at) ? null : bad("bad-body");
}

/** «Nuevo» in «Mis datos», with what a filtered view gives it (`createMyData`). */
function newMyData(b: Rec, held: Held): Answer | null {
  const { title, kind, mother, page, collection, level, bar } = SYS.data;
  const v = rec(b.values);
  const isPage = v[kind] === page;
  if (!isPage && v[kind] !== undefined && v[kind] !== collection) return bad("read-only");
  const up = v[mother] ?? null;
  const none =
    up === null || up === "" ? null : badMother(isPage ? held.pages : held.collections, up, held);
  if (none) return none;
  const name = trimmed(v[title]);
  if (isPage) return badTitle(name) ? bad("bad-body") : null;
  const wrong = name ? newCollection({ name }, held) : null;
  if (wrong) return wrong;
  return (v[level] !== undefined && !LEVELS.includes(String(v[level]).replace("o_nivel_", ""))) ||
    (v[bar] !== undefined && typeof v[bar] !== "boolean")
    ? bad("bad-body")
    : null;
}

/** A row of «Mis datos» is a collection or a page: what changes in it is done to that (myData.ts). */
function changedMyData(id: string, b: Rec, held: Held): Answer | null {
  if (!isRec(b.values)) return bad("bad-body");
  const type = held.collections.find((c) => c.id === id);
  const page = held.pages.find((p) => p.id === id);
  if (!type && !page) return null;
  for (const [f, v] of Object.entries(b.values)) {
    let wrong: Answer | null = null;
    if (f === "f_titulo") {
      if (typeof v !== "string" || !v.trim()) return bad("bad-body");
      wrong = type
        ? renamedCollection(type, { name: v }, held)
        : changedPage(id, { title: v }, held);
    } else if (f === "f_madre") {
      // Under a row of its own kind, or at the top.
      const parent = v === null || v === "" ? null : String(v).replace(SYS.data.row, "");
      const none =
        parent === null ? null : badMother(type ? held.collections : held.pages, v, held);
      if (none) return none;
      wrong = type ? movedCollection(type, { parent }, held) : changedPage(id, { parent }, held);
    } else if (f === "f_barra" && type && typeof v !== "boolean") return bad("bad-body");
    else if (f === "f_nivel" && type && !LEVELS.includes(String(v).replace("o_nivel_", "")))
      return bad("bad-body");
    // What a page refuses is said here with one word.
    if (wrong) return type ? wrong : bad("bad-body");
  }
  return null;
}

// ------------------------------------------------------------------ the assistant (apps/server/src/agent.ts)

const badRequest = () => bad("bad-request");
const list = (v: unknown, max: number, len: number) =>
  v === undefined || (Array.isArray(v) && v.length <= max && v.every((x) => str(x, len)));

/** An answer to a question, by its shape (`askAnswer`). */
const isAnswer = (b: Rec) =>
  Number.isInteger(b.choice) ||
  str(b.text, 500) ||
  str(b.words, 500) ||
  str(b.record, 80) ||
  str(b.option, 200) ||
  (Array.isArray(b.choices)
    ? b.choices.every(Number.isInteger) &&
      b.choices.length <= 50 &&
      list(b.records, 50, 80) &&
      list(b.options, 50, 200)
    : typeof b.number === "number" ||
      str(b.date, 10) ||
      typeof b.yes === "boolean" ||
      str(b.file, 80) ||
      typeof b.save === "boolean");

/** An answer to an automation's question (`askGivenOf`, apps/server/src/automations/runs.ts). */
const isGiven = (b: Rec) =>
  typeof b.yes === "boolean" ||
  Number.isInteger(b.choice) ||
  (Array.isArray(b.choices) && b.choices.length <= 100 && b.choices.every(Number.isInteger)) ||
  str(b.text, 500) ||
  Number.isFinite(b.number) ||
  (typeof b.date === "string" && b.date.length === 10) ||
  str(b.file, 200);

const BUTTON = /^[A-Za-z0-9_-]{1,80}$/;
/** A model for a use, as «Modelos» keeps it. */
const isModel = (role: string, b: Rec) =>
  !modelsErrors({
    ...DEFAULT_MODELS,
    roles: {
      [role]: {
        connection: b.connection,
        model: String(b.model ?? ""),
        ...(b.zdr === true ? { zdr: true } : {}),
      },
    },
  }).length;

/** The routes of the assistant and of «Modelos», by what their body must be. */
const BODIES: Record<string, (b: Rec) => boolean> = {
  "POST turn": (b) =>
    str(b.text, 8000) &&
    (b.conversation === undefined || str(b.conversation, 80)) &&
    (b.screen === undefined || screenRefs(b.screen) !== null),
  // «Preparar respuesta» on a mail (D-146): which one, and what he says.
  "POST replies": (b) =>
    str(b.mail, 80) && b.mail !== "" && str(b.say, REPLY_LIMITS.say) && String(b.say).trim() !== "",
  "POST answer": (b) => str(b.run, 80) && str(b.ask, 80) && isAnswer(b),
  // `query`: a search's phrase as he left it on its card (D-121).
  "POST confirm": (b) =>
    str(b.run, 80) &&
    str(b.confirmation, 80) &&
    (b.query === undefined || (str(b.query, 500) && String(b.query).trim() !== "")),
  "POST decline": (b) => str(b.run, 80) && str(b.confirmation, 80),
  "POST conversations": (b) =>
    (b.title === undefined || str(b.title, 120)) && (b.flow === undefined || str(b.flow, 80)),
  "PUT conversations/:id": (b) =>
    (b.title === undefined || str(b.title, 120)) &&
    (b.pinned === undefined || typeof b.pinned === "boolean") &&
    (b.flow === undefined || b.flow === ""),
  "POST chats": (b) => str(b.page, 80),
  "PUT chats/:id": (b) => chatChange(b) !== null,
  // A button, or with `event` a control he changed or the page he opened, which has no block (AU-116).
  "POST press": (b) =>
    BUTTON.test(String(b.page ?? "")) &&
    (b.event === undefined || b.event === "change"
      ? BUTTON.test(String(b.block ?? ""))
      : b.event === "open" && b.block === undefined),
  "PUT extensions/:id": (b) => typeof b.enabled === "boolean",
  "PUT models/order": (b) => Array.isArray(b.ids),
  "PUT models/tagged": (b) => Array.isArray(b.tags),
  "PUT models/account/:kind": (b) => b.value === null || typeof b.value === "string",
  "POST models/list": (b) => isModel("reader", b),
  "PUT learning": (b) => typeof b.on === "boolean",
  "PUT webs": (b) => typeof b.on === "boolean",
  "PUT search": (b) => typeof b.on === "boolean",
};

/** «Modelos» (apps/server/src/models.ts): a key's shape, a tag's name, and the models and tags there are. */
function askedModels(route: string, b: Rec, { own, tags }: Held["models"]): Answer | null {
  const isTag = (id: unknown) => tags.some((x) => x.id === id);
  if (route === "PUT models/order" && Array.isArray(b.ids)) {
    const ids = b.ids.map(String);
    const each = ids.length === own.length && own.every((id) => ids.includes(id));
    return each ? null : badRequest();
  }
  if (route === "PUT models/tagged" && Array.isArray(b.tags)) {
    if (!own.includes(String(b.id ?? ""))) return no(404, "not-found");
    return b.tags.every(isTag) ? null : badRequest();
  }
  if (
    /^PUT models\/account\/(agent|reading|decision)$/.test(route) &&
    String(b.value).startsWith("tag:")
  )
    return isTag(b.value) ? null : no(409, "not-offered");
  if (/^PUT models\/keys\/[^/]+$/.test(route)) {
    const key = b.key === null ? null : typeof b.key === "string" ? b.key.trim() : undefined;
    return key === undefined || (key !== null && !/^\S{10,500}$/.test(key)) ? bad("bad-key") : null;
  }
  const role = /^PUT models\/roles\/([^/]+)$/.exec(route)?.[1];
  if (role && !(USES as readonly string[]).includes(role)) return no(404, "not-found");
  if (role) return b.connection === undefined || isModel(role, b) ? null : bad("invalid");
  if (route === "PUT models/chat") return typeof b.looks === "boolean" ? null : badRequest();
  if (route === "PUT models/plan" && typeof b.looks === "boolean" && b.on === undefined)
    return null;
  if (route === "PUT models/plan" || route === "PUT models/chatgpt")
    return typeof b.on === "boolean" ? null : badRequest();
  if (route === "POST models/chatgpt/finish")
    return typeof b.address === "string" && b.address.length <= 8000 ? null : badRequest();
  if (route === "PUT models/budget") {
    const n = (v: unknown, was: number) => (typeof v === "number" ? v : was);
    const { budget, usdToEur } = DEFAULT_MODELS;
    const next = {
      ...DEFAULT_MODELS,
      budget: {
        monthlyEur: n(b.monthlyEur, budget.monthlyEur),
        warnAt: n(b.warnAt, budget.warnAt),
      },
      usdToEur: n(b.usdToEur, usdToEur),
    };
    return modelsErrors(next).length ? bad("invalid") : null;
  }
  const renamed = /^PUT models\/tags\/([^/]+)$/.exec(route)?.[1];
  if (route !== "POST models/tags" && !renamed) return null;
  if (renamed && !isTag(`tag:${renamed}`)) return no(404, "not-found");
  const name = String(b.name ?? "").trim();
  const same = (x: { id: string; name: string }) =>
    x.id !== `tag:${renamed}` && x.name.toLocaleLowerCase() === name.toLocaleLowerCase();
  if (name && name.length <= TAG_NAME_MAX && !tags.some(same)) return null;
  return bad(route.startsWith("POST") ? "invalid" : "bad-request");
}

const SENDER = /^(@[a-z0-9.-]+\.[a-z]{2,}|[^\s@]+@[a-z0-9.-]+\.[a-z]{2,})$/i;
/** What «Leer correo» follows (apps/server/src/mail.ts `saveGuide`). */
function changedGuide(b: Rec): Answer | null {
  if (
    b.instructions !== undefined &&
    (typeof b.instructions !== "string" || b.instructions.length > GUIDE_LIMITS.instructions)
  )
    return bad("bad-guide");
  if (b.rules !== undefined) {
    if (!Array.isArray(b.rules) || b.rules.length > 100) return bad("bad-guide");
    const fits = (x: Rec) =>
      SENDER.test(String(x.from ?? "").trim()) &&
      (x.action === "skip" || (x.action === "collection" && !!trimmed(x.collection)));
    if (!b.rules.every((r) => fits(rec(r)))) return bad("bad-rule");
  }
  return b.keepExamples !== undefined && !Array.isArray(b.keepExamples) ? bad("bad-guide") : null;
}

/** The mailbox (`save`): what of it is given, each within its limit. */
function changedMail(b: Rec): Answer | null {
  if (typeof b.host === "string" && !/^[a-z0-9.-]{1,253}$/i.test(b.host.trim()))
    return bad("bad-server");
  if (typeof b.port === "number" && !(Number.isInteger(b.port) && b.port >= 1 && b.port <= 65535))
    return bad("bad-server");
  const long = (v: unknown, max: number) => typeof v === "string" && v.length > max;
  if (long(b.user, 320) || long(b.password, 500)) return bad("bad-login");
  return long(b.folder, 200) ? bad("bad-folder") : null;
}

/** «Ajustes → Bancos» (`saveApp` and `setAccount`, apps/server/src/banks.ts), in the server's order. */
function changedBanks(what: string, b: Rec): Answer | null {
  if (what === "app") {
    if (!APP_ID.test(String(b.id ?? "").trim())) return bad("bad-app");
    if (!backAddress(b.redirect)) return bad("bad-address");
    return String(b.key ?? "").includes("PRIVATE KEY-----") ? null : bad("bad-key");
  }
  if (!what.startsWith("accounts/")) return null;
  if (b.label !== undefined && !accountLabel(b.label)) return bad("bad-label");
  if (b.from === undefined) return null;
  const day = isoToDay(b.from);
  return day === null || day > Date.now() / 86_400_000 + 1 ? bad("bad-day") : null;
}

/** An automation's draft (`draftOf`, apps/server/src/automations/service.ts): its size, then its format. */
function badDraft(doc: unknown, id: string | null): Answer | null {
  if (!isRec(doc)) return badRequest();
  // A new one gets its id from the server.
  const its = id ?? `a_${"0".repeat(26)}`;
  const withId = id === null ? { ...doc, id: its } : doc;
  if (JSON.stringify(withId).length > DRAFT_MAX) return no(413, "too-large");
  try {
    return readAutomation(withId).id === its ? null : badRequest();
  } catch (e) {
    if (e instanceof FormatError) return badRequest();
    throw e;
  }
}

/** A saved function that arrives (`keepFunction`, `testFunction`; apps/server/src/automations/functions.ts). */
function badFunction(method: string, rest: string, b: Rec, held: Held): Answer | null {
  if (!held.automation(null)) return null;
  if (!(method === "PUT" ? rest : method === "POST" && (rest === "" || rest === "test")))
    return null;
  const fn: FunctionDoc | null = parseFunctionDoc(b.fn);
  if (!fn || (method === "PUT" && !Number.isInteger(b.rev))) return badRequest();
  const problems = functionProblems(fn, (name) => {
    const found = held.collections.filter((c) => c.name === name);
    return found.length === 1 ? found[0]?.id : undefined;
  });
  return problems.length ? [200, JSON.stringify({ refused: "blocked", problems })] : null;
}

/** A package's file, made, looked at or installed (apps/server/src/automations/packages.ts and packageExport.ts). */
function badPackage(method: string, rest: string, b: Rec, held: Held): Answer | null {
  if (!held.automation(null) || method !== "POST") return null;
  if (rest === "file") {
    const chosen = Array.isArray(b.automations) ? b.automations.map(rec) : [];
    const pages = Array.isArray(b.pages) ? b.pages : [];
    const views = Array.isArray(b.views) ? b.views : [];
    return (chosen.length || pages.length || views.length) &&
      chosen.every((a) => typeof a.id === "string" && held.automation(a.id)) &&
      pages.every((id) => held.pages.some((p) => p.id === id)) &&
      views.every((id) => typeof id === "string")
      ? null
      : badRequest();
  }
  if (rest !== "" && rest !== "preview") return null;
  if (typeof b.text !== "string") return badRequest();
  const read = parsePackage(b.text);
  return "pkg" in read ? null : [200, JSON.stringify({ refused: "package", problem: read })];
}

/** The most he may ask in one request, in characters (`ASK_LIMITS`, apps/server/src/automations/asking.ts). */
export const ASK_TEXT_MAX = 2_000;
/** What he asks Boni in the editor (`automations.ask`, apps/server/src/automations/actions.ts, and asking.ts). */
function askedBoni(b: Rec): Answer | null {
  if (b.what !== "change" && (b.what !== "code" || typeof b.step !== "string"))
    return bad("bad-argument");
  const text = typeof b.text === "string" ? b.text.trim() : "";
  if (!text) return badRequest();
  return text.length > ASK_TEXT_MAX ? [200, JSON.stringify({ refused: "too-long" })] : null;
}

function askedAutomation(method: string, id: string | null, rest: string, b: Rec, held: Held) {
  if (id === "packages") return badPackage(method, rest, b, held);
  if (id === "functions") return badFunction(method, rest, b, held);
  if (!held.automation(id)) return null;
  if (method === "POST" && id === null) return badDraft(b.automation, null);
  if (method === "PUT" && rest === "draft") return badDraft(b.automation, id);
  if (method === "POST" && rest === "ask") return askedBoni(b);
  if (method === "POST" && /^runs\/[^/]+\/answer$/.test(rest))
    return !Number.isInteger(b.i) || (b.answer != null && !isGiven(rec(b.answer)))
      ? bad("bad-argument")
      : null;
  if (method === "POST" && rest === "duplicate") return trimmed(b.name) ? null : badRequest();
  return null;
}

// ------------------------------------------------------------------ the charts and the money (apps/server/src/v1)

const v1 = (code: string, message: string): Answer => no(422, "", { error: { code, message } });
const uuid = (v: unknown) =>
  typeof v === "string" &&
  /^[0-9a-f]{32}$/i.test(
    v
      .trim()
      .replace(/^urn:uuid:/i, "")
      .replace(/^\{|\}$/g, "")
      .replaceAll("-", ""),
  );

function askedV1(route: string, b: Rec): Answer | null {
  const chart = (raw: unknown) => {
    try {
      const spec = normalizeSpec(raw);
      // Of a collection (D-178), whether its columns are there is for the engine that draws it (chart-engine.ts).
      if (spec.collection === undefined) validate(moneyProfile, spec);
      return null;
    } catch (e) {
      if (e instanceof Invalid) return v1("bad_request", e.message);
      // One that is well made and asks what the money does not have.
      if (e instanceof SpecError) return v1("invalid", e.message);
      throw e;
    }
  };
  if (route === "POST charts" || /^PUT charts\/(?!order$)[^/]+$/.test(route)) return chart(b);
  if (route === "POST charts/preview") return chart(b.spec);
  if (route === "POST charts/restore") return chart(b.chart);
  if (route === "POST shortcuts" || /^PUT shortcuts\/(?!order$)[^/]+$/.test(route)) {
    const label = typeof b.label === "string" ? [...b.label].length : 0;
    if (typeof b.label !== "string") return v1("bad_request", "label: falta o no es texto");
    if (label < 1 || label > 60) return v1("bad_request", "label: entre 1 y 60 caracteres");
    if (b.mode !== undefined && b.mode !== "open" && b.mode !== "save")
      return v1("bad_request", "mode: open o save");
    if (b.values !== undefined && !isRec(b.values))
      return v1("bad_request", "values: tiene que ser un objeto");
    if (b.color !== undefined && b.color !== null && typeof b.color !== "string")
      return v1("bad_request", "color: no es texto");
    if (typeof b.screen !== "string") return v1("bad_request", "screen: falta o no es texto");
  }
  if (route === "PUT charts/order" || route === "PUT shortcuts/order")
    return Array.isArray(b.ids) && b.ids.every((x) => typeof x === "string")
      ? null
      : v1("bad_request", "ids: tiene que ser una lista de textos");
  if (route === "POST widgets" || /^PUT widgets\/[^/]+$/.test(route))
    if (b.size !== undefined && !["small", "medium", "large"].includes(b.size as string))
      return v1("bad_request", "size: small, medium o large");
    else if (typeof b.chart_id !== "string")
      return v1("bad_request", "chart_id: falta o no es texto");
  if (route === "POST actions") {
    if (typeof b.action !== "string") return v1("bad_request", "action: falta o no es texto");
    if (!uuid(b.client_id)) return v1("bad_request", "client_id: no es un UUID");
    if (!isRec(b.values)) return v1("bad_request", "values: tiene que ser un objeto");
  }
  return null;
}

// ------------------------------------------------------------------ «Memoria» (apps/server/src/memories.ts)

/** The longest thing to remember (`ownerWords`, proposalEdits.ts). */
const MEMORY_MAX = 2000;

function changedMemory(id: string, b: Rec, held: Held): Answer | null {
  if (!held.memory(id, b.version)) return null;
  if (b.text === undefined && b.part === undefined) return badRequest();
  if (b.part !== undefined && b.part !== "you" && b.part !== "fact") return bad("bad-part");
  return b.text === undefined || str(trimmed(b.text), MEMORY_MAX) ? null : bad("bad-text");
}

// ------------------------------------------------------------------ «Hoy» (apps/server/src/leftUndone.ts)

/** One left undone, ticked or put on today: which it is, by its day, and what is asked of it. */
const asksLeft = (b: Rec) => {
  const day = (v: unknown) => typeof v === "string" && isoToDay(v) !== null;
  const which = typeof b.id === "string" && day(b.day) && (b.time == null || day(b.time));
  return which && (b.to === "done" || b.to === "today");
};

/** Its notice of each day (leftNotice.ts): the switch or the hour, or both. */
const changedLeftNotice = (b: Rec) =>
  (b.on !== undefined || b.at !== undefined) &&
  (b.on === undefined || typeof b.on === "boolean") &&
  (b.at === undefined || (typeof b.at === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(b.at)));

/** Boni's calls (calls.ts): the switch, the hours, how many a day and the time between two, each alone or together. */
const changedCalls = (b: Rec) =>
  Object.keys(b).length > 0 &&
  Object.entries(b).every(([key, v]) =>
    key === "on"
      ? typeof v === "boolean"
      : key === "from" || key === "to"
        ? typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v)
        : key === "perDay"
          ? [1, 2, 3, 4, 5].includes(v as number)
          : key === "gapMin" && [30, 60, 120, 180].includes(v as number),
  );

/** A sign as the server's situations.ts and signTimes.ts take it: one that is there by its id alone, or a new one whole. */
const askedSign = (x: unknown): boolean => {
  const b = (x ?? {}) as Rec;
  const only = (...keys: string[]) => Object.keys(b).every((k) => k === "kind" || keys.includes(k));
  const words = (v: unknown, most: number) =>
    Array.isArray(v) &&
    v.length > 0 &&
    v.length <= most &&
    new Set(v).size === v.length &&
    v.every((w) => typeof w === "string" && w !== "");
  const hour = (h: unknown) => typeof h === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(h);
  if ("id" in b) return typeof b.id === "string" && Object.keys(b).length === 1;
  if (b.kind === "bluetooth") return only();
  if (b.kind === "place") return only("place") && typeof b.place === "string";
  if (b.kind === "hours")
    return (
      only("days", "from", "to") &&
      words(b.days, 7) &&
      (b.days as string[]).every((d) => /^(mon|tues|wednes|thurs|fri|satur|sun)day$/.test(d)) &&
      hour(b.from) &&
      hour(b.to)
    );
  const title = typeof b.title === "string" ? b.title.trim() : null;
  return (
    b.kind === "event" &&
    only("calendars", "title", "lasts") &&
    words(b.calendars, 50) &&
    ["timed", "allDay", "both"].includes(b.lasts as string) &&
    (b.title === undefined || (!!title && title.length <= 100))
  );
};
/** One of his places (places.ts): a name of 60 letters at most and, made, where it is. */
const askedPlace = (b: Rec, made: boolean) => {
  const name = typeof b.name === "string" ? b.name.trim() : "";
  const at = (v: unknown, most: number) => typeof v === "number" && Math.abs(v) <= most;
  const keys = made ? ["name", "lat", "lon"] : ["name"];
  return (
    !!name &&
    name.length <= 60 &&
    Object.keys(b).every((k) => keys.includes(k)) &&
    (!made || (at(b.lat, 90) && at(b.lon, 180)))
  );
};

/** «Formulario rápido» (`setQuick`, apps/server/src/quickForm.ts; the route's own reading, http.ts). */
function changedQuick(type: Collection | undefined, b: Rec): Answer | null {
  const names = Array.isArray(b.skip) && b.skip.every((x) => typeof x === "string");
  if (
    (b.on !== undefined && typeof b.on !== "boolean") ||
    (b.label !== undefined && typeof b.label !== "string") ||
    (b.skip !== undefined && b.skip !== null && !names)
  )
    return badRequest();
  if (!type) return no(404, "not-found");
  if (names && (b.skip as string[]).some((id) => !type.fields.some((f) => f.id === id)))
    return bad("unknown-field");
  const asks = type.fields.filter((f) => !["file", "dates"].includes(f.type));
  if (names && !asks.some((f) => !(b.skip as string[]).includes(f.id))) return bad("bad-hidden");
  return typeof b.label === "string" && b.label.trim().length > 60
    ? bad("too-long", { max: 60 })
    : null;
}

/**
 * One of his situations (situations.ts): a name of 60 letters at most, five signs at most and whether it takes all of
 * them; or, changed, that it goes on or not (`now`), by itself.
 */
const askedSituation = (b: Rec, made: boolean) => {
  if (!made && b.now !== undefined && Object.keys(b).length === 1) return saidByHand(b.now);
  const name = typeof b.name === "string" ? b.name.trim() : null;
  const keys = Object.keys(b);
  return (
    keys.length > 0 &&
    keys.every((k) => ["name", "signs", "every"].includes(k)) &&
    (b.name === undefined ? !made : !!name && name.length <= 60) &&
    (b.every === undefined || typeof b.every === "boolean") &&
    (b.signs === undefined ||
      (Array.isArray(b.signs) && b.signs.length <= 5 && b.signs.every(askedSign)))
  );
};
const saidByHand = (x: unknown) => {
  const { on, until, ...more } = (x ?? {}) as Rec;
  if (typeof on !== "boolean" || Object.keys(more).length) return false;
  if (until === undefined) return true;
  const ahead = typeof until === "number" ? until - Date.now() : 0;
  return on && ahead > 0 && ahead <= 31 * 24 * 60 * 60_000;
};

/**
 * Whether Boni may interrupt him (intention.ts): his word for now, until a day later at most, or a situation's rule; his
 * answer to what it proposes of one (situationHabits.ts); and whether the chat knows what he is doing.
 */
const askedIntention = (b: Rec) => {
  const keys = Object.keys(b).sort().join();
  if (keys === "now") {
    if (b.now === null) return true;
    const { mode, until, ...more } = (b.now ?? {}) as Rec;
    const ahead = typeof until === "number" ? until - Date.now() : 0;
    const known = (mode === "quiet" || mode === "open") && !Object.keys(more).length;
    return known && ahead > 0 && ahead <= 25 * 60 * 60_000;
  }
  if (keys === "chat") return typeof b.chat === "boolean";
  if (keys === "habit,situation,yes")
    return (
      typeof b.situation === "string" &&
      ["later", "notice", "signs"].includes(b.habit as string) &&
      typeof b.yes === "boolean"
    );
  const said: Rec = {
    calls: ["later", "notice", "no", null],
    notices: ["silent", "later", "no", null],
  };
  const rule = Object.entries((b.rule ?? {}) as Rec);
  return (
    keys === "rule,situation" &&
    typeof b.situation === "string" &&
    rule.length > 0 &&
    rule.every(([k, v]) => (said[k] as unknown[] | undefined)?.includes(v))
  );
};

// ------------------------------------------------------------------ every request

function askedData(method: string, p: string, b: Rec, held: Held): Answer | null {
  const at = (re: RegExp) => re.exec(p);
  const typeOf = (id: string | undefined) => held.collections.find((c) => c.id === id);
  if (method === "POST" && p === `types/${SYS.data.id}/rows`) return newMyData(b, held);
  if (method === "POST" && p === "types") return newCollection(b, held);
  if (method === "POST" && p === "blocks") return askedBlocks(b);
  if (method === "POST" && p === "blocks/rows") return askedBlockRows(b, held);
  if (method === "POST" && p === "files") return newFile(b, held);
  if (method === "POST" && p === "files/uses")
    return Array.isArray(b.ids) &&
      b.ids.length <= 2000 &&
      b.ids.every((x) => typeof x === "string" && BUTTON.test(x))
      ? null
      : badRequest();
  if (method === "POST" && p === "uses") return usesSent(b) ? null : badRequest();
  if (method === "PUT" && p === "language")
    return b.language === "es" || b.language === "en" ? null : badRequest();
  if (method === "PUT" && p === "left-notice") return changedLeftNotice(b) ? null : badRequest();
  if (method === "PUT" && p === "calls") return changedCalls(b) ? null : badRequest();
  if (method === "PUT" && p === "intention") return askedIntention(b) ? null : badRequest();
  if (method === "POST" && p === "situations") return askedSituation(b, true) ? null : badRequest();
  if (method === "PUT" && p.startsWith("situations/"))
    return askedSituation(b, false) ? null : badRequest();
  if (method === "POST" && p === "places") return askedPlace(b, true) ? null : badRequest();
  if (method === "PUT" && p.startsWith("places/"))
    return askedPlace(b, false) ? null : badRequest();
  if (method === "POST" && p === "today") return asksLeft(b) ? null : badRequest();
  const memory = at(/^memories\/([^/]+)$/);
  if (memory && method === "PUT") return changedMemory(memory[1] as string, b, held);
  const ui = at(/^types\/([^/]+)\/row-ui$/);
  if (ui && method === "PUT") return changedRowUi(ui[1] as string, b, held);
  const level = at(/^types\/([^/]+)\/protection$/);
  if (level && method === "PUT")
    return b.level === null || LEVELS.includes(b.level) ? null : bad("bad-level");
  const part = at(/^types\/([^/]+)\/rules$/);
  if (part && method === "POST") return newRule(typeOf(part[1]), b);
  const tree = at(/^types\/([^/]+)\/tree$/);
  if (tree && method === "PUT") return typeof b.notes === "boolean" ? null : badRequest();
  const rows = at(/^types\/([^/]+)\/rows$/);
  if (rows && method === "POST") return newRow(typeOf(rows[1]), b, held);
  // A row of «Automatizaciones» is changed in its editor (automationsCollection.ts).
  if (method === "PUT" && p.startsWith(`rows/${SYS.automations.automation}`))
    return bad("read-only");
  const my = at(/^rows\/sys_data_([^/]+)$/);
  if (my && method === "PUT") return changedMyData(my[1] as string, b, held);
  const row = at(/^rows\/([^/]+)$/);
  if (row && method === "PUT") return changedRow(row[1] as string, b, held);
  const moved = at(/^rows\/([^/]+)\/type$/);
  if (moved && method === "PUT")
    return held.kindOf(moved[1] as string) !== undefined && !typeOf(b.type as string)
      ? bad("bad-body")
      : null;
  const quick = at(/^types\/([^/]+)\/quick$/);
  if (quick && method === "PUT") return changedQuick(typeOf(quick[1]), b);
  const col = at(/^types\/([^/]+)(?:\/(name|parent|roles|fields)(?:\/([^/]+))?)?$/);
  const type = typeOf(col?.[1]);
  if (!col || !type) return null;
  const [, , what, field] = col;
  if (method === "PUT" && what === "name") return renamedCollection(type, b, held);
  if (method === "PUT" && what === "parent") return movedCollection(type, b, held);
  if (method === "PUT" && what === "roles") return givenRoles(type, b);
  if (method === "POST" && what === "fields" && !field) return newColumn(type, b, held);
  if (method === "PUT" && field) return changedColumn(type, field, b, held);
  if (method === "DELETE" && field)
    return field === type.titleField || type.fields.find((f) => f.id === field)?.inherited
      ? bad("bad-body")
      : null;
  return null;
}

/** `undoBy` (apps/server/src/undoBy.ts); more than it takes at once is the store's to say, as is what cannot be. */
function undoneBy(b: Rec): Answer | null {
  if (b.back !== undefined)
    return typeof b.back === "string" && b.back.startsWith("undo-by-") ? null : badRequest();
  const at = b.since;
  const known = typeof b.by === "string" && b.by && !["system", "user:server"].includes(b.by);
  const past = typeof at === "number" && Number.isInteger(at) && at >= 0 && at <= Date.now();
  return known && past ? null : badRequest();
}

/** A series' settings and a stretch deleted (apps/server/src/observations/service.ts, the store's `checkKeep`). */
function askedSeries(method: string, p: string, b: Record<string, unknown>): Answer | null {
  const [, series, what] = p.split("/");
  if (!series || series === "cuts") return null;
  if (method === "PUT" && !what) {
    const fits = (k: string, v: unknown) =>
      k === "on"
        ? v === false
        : k === "ai"
          ? v === "visible" || v === "restricted"
          : k === "keepMonths" && (v === null || typeof v === "number");
    const all = Object.entries(b);
    if (!all.length || !all.every(([k, v]) => fits(k, v))) return badRequest();
    const n = b.keepMonths;
    return typeof n !== "number" || (Number.isInteger(n) && n >= 1 && n <= 1200)
      ? null
      : bad("invalid");
  }
  if (method === "POST" && what === "cuts") {
    const instant = (v: unknown) => Number.isSafeInteger(v) && (v as number) >= 0;
    return instant(b.from) && instant(b.to) && (b.from as number) < (b.to as number)
      ? null
      : badRequest();
  }
  return null;
}

/** The server's refusal of a request, or null when it would take it. `path` as the app asks it, «api/…». */
export function refusal(method: string, path: string, body: unknown, held: Held): Answer | null {
  if (method === "GET") return null;
  const p = (path.split("?")[0] ?? "").replace(/^api\//, "");
  // The size of any request (apps/server/src/reply.ts): over it, nothing of it is read.
  const sent = body === undefined ? undefined : JSON.stringify(body);
  if (sent !== undefined && over(sent, PAGE_LIMITS.size))
    return p.startsWith("v1/")
      ? v1("bad_request", "El cuerpo no es JSON")
      : no(413, "too-large", { max: PAGE_LIMITS.size });
  // As it arrives: a key with nothing in it is not sent.
  const b = rec(sent === undefined ? undefined : JSON.parse(sent));
  // «Vaciar» says up to when (`emptyTrash`, apps/server/src/trash.ts).
  if (p === "pages-trash" && method === "DELETE") {
    const until = new URLSearchParams(path.split("?")[1] ?? "").get("until") ?? "";
    return /^\d{1,16}$/.test(until) ? null : badRequest();
  }
  if (p === "pages") return method === "POST" ? newPage(b) : null;
  const copied = /^pages\/([^/]+)\/copy$/.exec(p);
  if (copied && method === "POST") return copiedPage(copied[1] as string, held);
  const page = /^pages\/([^/]+)$/.exec(p);
  if (page) return method === "PUT" ? changedPage(page[1] as string, b, held) : null;
  if (p === "data/audit/undo-by") return method === "POST" ? undoneBy(b) : null;
  if (p.startsWith("data/")) return askedData(method, p.slice("data/".length), b, held);
  if (p === "mail/guide") return method === "PUT" ? changedGuide(b) : null;
  if (p === "mail") return method === "PUT" ? changedMail(b) : null;
  if (p.startsWith("observations")) return askedSeries(method, p, b);
  if (p.startsWith("v1/")) return askedV1(`${method} ${p.slice("v1/".length)}`, b);
  if (!p.startsWith("agent/")) return null;
  const rest = p.slice("agent/".length);
  if (rest.startsWith("banks/"))
    return method === "PUT" ? changedBanks(rest.slice("banks/".length), b) : null;
  const auto = /^automations(?:\/([^/]+))?(?:\/(.+))?$/.exec(rest);
  if (auto) return askedAutomation(method, auto[1] ?? null, auto[2] ?? "", b, held);
  const models = rest.startsWith("models/")
    ? askedModels(`${method} ${rest}`, b, held.models)
    : null;
  if (models) return models;
  if (method === "PUT" && /^visibility\/[^/]+$/.test(rest))
    return b.level === null || LEVELS.includes(b.level) ? null : bad("bad-level");
  // The level for all is never «Privada», which is unlocked one by one (D-134).
  if (method === "PUT" && rest === "visibility")
    return b.level !== "private" && LEVELS.includes(b.level) ? null : bad("bad-level");
  if (method === "PUT" && /^access\/[^/]+$/.test(rest)) return newLevel(b);
  const webKey = /^webs\/keys\/([^/]+)$/.exec(rest);
  if (webKey && method === "PUT") {
    const why = webKeyWrong(webKey[1] as string, b, held.webKeys);
    return why && no(why === "not-found" ? 404 : 400, why);
  }
  const answered = /^requests\/([^/]+)\/answer$/.exec(rest);
  if (answered && method === "POST") {
    const whose = held.asks(answered[1] as string);
    if (whose === "automation") return isGiven(b) ? null : badRequest();
    return whose && !Number.isInteger(b.choice) && !str(b.text, 500) ? badRequest() : null;
  }
  const fits =
    BODIES[`${method} ${rest}`] ??
    BODIES[`${method} ${rest.replace(/^(conversations|chats)\/[^/]+/, "$1/:id")}`] ??
    BODIES[
      `${method} ${rest
        .replace(/^decisions\/[^/]+$/, "decisions/:area")
        .replace(/^extensions\/[^/]+$/, "extensions/:id")
        .replace(/^models\/account\/[^/]+$/, "models/account/:kind")}`
    ];
  if (fits && !fits(b)) return badRequest();
  return method === "POST" && rest === "press" ? pressedOn(b, held) : null;
}

/** Whether a text takes more than `max` bytes as it is sent. */
const over = (text: string, max: number) =>
  text.length > max || (text.length * 3 > max && new TextEncoder().encode(text).length > max);
