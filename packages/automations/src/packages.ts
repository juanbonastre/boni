/**
 * A package of automations (docs/automatizaciones.md AU-145, docs/sistema.md §4.5, phase F19): one file with automations,
 * the collections they name (their columns, never a row), the saved functions they call, the pages that use them, the
 * owner's own views those pages draw with (docs/vistas.md §7) and the automations it offers as templates. Everything here is pure: its closed shape and its limits (`parsePackage`), what one
 * of its parts names (`namedOf`, `collectionKeysIn`, `functionNamesIn`), and the package written for another account
 * (`rewritten`), whose collections, functions, automations and pages have other ids and maybe other names.
 *
 * What a package can never do is here too: `rewritten` lowers every «Sí» of its automations (AU-188) and takes its pages
 * the owner's word for what they start alone (AU-116). That nothing arrives published is the server's (packages.ts there).
 * And a file is only what it says: `parsePackage` refuses one whose steps, functions or pages name a collection or an
 * automation that is not in it, since that name could be one the owner has.
 *
 * Two kinds of id are told apart. One made by `newId` is the only one of its kind anywhere, so it is changed wherever it
 * is written; a column's or an option's may be a plain word («f_estado», «o_si») that two collections share, so it is
 * changed only in the steps and the blocks that name its collection.
 */
import {
  FIELD_TYPES,
  type FieldType,
  MAX_DESCRIPTION,
  plainName,
  ROLES,
  type Roles,
  SENSITIVITY_ORDER,
  type Sensitivity,
} from "@boni/entities";
import {
  isAutomation,
  OWN_LIMITS,
  type OwnViewSpec,
  ownViewErrors,
  type PageBlock,
  type PageSpec,
  pageErrors,
  pageUsesOf,
  pageWithoutWord,
  SYS,
} from "@boni/views";
import { AGENT_PARAMS, agentSources, SAVED_TOOL } from "./agent.ts";
import { AGENT_TYPE, CODE_PARAMS, CODE_TYPE } from "./code.ts";
import { codeParts } from "./expression.ts";
import { type Automation, DRAFT_MAX, FORMAT, parseAutomation, type Step } from "./format.ts";
import { citedAs, readCode } from "./javascript.ts";
import {
  type FunctionDoc,
  functionReads,
  functionsNamed,
  parseFunctionDoc,
  withoutFunctions,
} from "./savedFunctions.ts";
import { lowerYes } from "./writes.ts";

/**
 * The version of the file: one of a newer Boni is said to be so, never read halfway. Only a file with views says 2, so a
 * Boni that knows nothing of them goes on installing the rest.
 */
export const PACKAGE_FORMAT = 2;
/** The format a file with these parts is written with. */
export const formatOf = (pkg: { views: readonly unknown[] }): 1 | 2 =>
  pkg.views.length ? PACKAGE_FORMAT : 1;
/** What says that a file is one: its first key. */
export const PACKAGE_MARK = "package";

export const PACKAGE_LIMITS = {
  /** Characters of the file: its code is read several times while he waits, and the server does nothing else. */
  chars: 1_000_000,
  name: 80,
  about: 500,
  automations: 50,
  collections: 50,
  /** Columns of a collection, and options of a column. */
  fields: 200,
  options: 500,
  functions: 50,
  pages: 20,
  views: 20,
  /** Lists and objects one inside another: whatever reads a deeper one could run out of stack. */
  depth: 100,
} as const;

export interface PackageField {
  id: string;
  key: string;
  name: string;
  type: FieldType;
  options?: { id: string; name: string; color?: string }[];
  relation?: { target: string; many: boolean };
  sensitivity?: Sensitivity;
}

/** A collection as it travels: what it is, and no row. */
export interface PackageCollection {
  id: string;
  key: string;
  name: string;
  icon?: string;
  about?: string;
  fields: PackageField[];
  titleField: string;
  sensitivity: Sensitivity;
  roles?: Roles;
}
export interface PackageAutomation {
  doc: Automation;
  /** Where its boxes are on the canvas, by step. */
  places: { step: string; x: number; y: number }[];
  /** Offered on the empty canvas while the package is installed, instead of arriving as an automation. */
  template?: true;
}
export interface PackagePage {
  id: string;
  title: string;
  icon: string;
  spec: PageSpec;
}
/** One of the owner's own views: how a row is drawn, by slots, so it names no collection. */
export interface PackageOwnView {
  id: string;
  name: string;
  spec: OwnViewSpec;
}
export interface AutomationPackage {
  boni: typeof PACKAGE_MARK;
  format: 1 | 2;
  name: string;
  about: string;
  automations: PackageAutomation[];
  collections: PackageCollection[];
  functions: FunctionDoc[];
  pages: PackagePage[];
  /** Not in a file of format 1. */
  views: PackageOwnView[];
}

/**
 * Why a file is not a package this Boni installs: it is none, a newer Boni made it, it is over a limit, or something in it
 * does not read (`where`: its path, as «automations.2»).
 */
export type PackageProblem =
  | { why: "not" | "newer" }
  | { why: "over"; limit: Exclude<keyof typeof PACKAGE_LIMITS, "depth">; max: number }
  | { why: "broken"; where: string };

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const only = (v: Record<string, unknown>, keys: readonly string[]) =>
  Object.keys(v).every((k) => keys.includes(k));
const isText = (v: unknown, max: number, empty = false): v is string =>
  typeof v === "string" && v.length <= max && (empty || !!v.trim()) && !HIDDEN.test(v);
/** What a name shown before he says yes cannot hold: controls, and what turns a text around so it reads as another. */
const HIDDEN = /[^\P{Cc}\t\n\r]|[\u202a-\u202e\u2066-\u2069]/u;

/** What is written and not seen: with one, a view would look as one of his. An emoji's joiner is none of them. */
const UNSEEN = /\u200b|\u200e|\u200f|\u061c|\u2060|\ufeff/;
/** A view as it goes in a file: without what this very file would be refused for. */
export const withoutUnseen = (v: string): string =>
  [...v].filter((c) => !HIDDEN.test(c) && !UNSEEN.test(c)).join("");

/** As packages/entities' ids and keys of a collection and of a column. */
const ID = /^[a-z][a-z0-9_]{1,63}$/;
const KEY = /^[a-z][a-z0-9_-]{0,39}$/;
/** An id that every object of JavaScript has as a name («constructor», «__proto__») would find that, not what it names. */
const isId = (v: unknown, shape: RegExp): v is string =>
  typeof v === "string" && shape.test(v) && !(v in {});
/** Boni's own records (`SYS`): a page may show them, and no collection of a file may pass for one. */
const BONI_OWN = /^t_sys_/;
/** An option's id: made by `newId`, or a word of a preset. */
const OPTION = /^[\p{L}\p{N}_-]{1,80}$/u;
const MADE = "[0-9a-hjkmnp-tv-z]{26}";
const AUTOMATION_ID = new RegExp(`^a_${MADE}$`);
/** A page's or a view's: both are records. */
const RECORD_ID = new RegExp(`^e_${MADE}$`);
/** A row's, a page's or an automation's id, wherever it is written. */
const MADE_IDS = new RegExp(`(?<![\\w-])[ae]_${MADE}(?![\\w-])`, "g");

/** Whether no two names are the same for a person (`sameName`). */
const distinctNames = (list: readonly { name: string }[]) =>
  distinct(list.map((x) => plainName(x.name)));
const distinct = (list: readonly string[]) => new Set(list).size === list.length;

function fieldOf(v: unknown): PackageField | null {
  if (!isObj(v)) return null;
  if (!only(v, ["id", "key", "name", "type", "options", "relation", "sensitivity"])) return null;
  const { id, key, name, type, options, relation, sensitivity } = v;
  const chooses = type === "select" || type === "multiselect";
  if (
    !isId(id, ID) ||
    typeof key !== "string" ||
    !KEY.test(key) ||
    !isText(name, 80) ||
    !(FIELD_TYPES as readonly unknown[]).includes(type) ||
    (sensitivity !== undefined &&
      !(SENSITIVITY_ORDER as readonly unknown[]).includes(sensitivity)) ||
    chooses !== Array.isArray(options) ||
    (type === "relation") !== isObj(relation)
  )
    return null;
  const out: PackageField = { id, key, name, type: type as FieldType };
  if (sensitivity !== undefined) out.sensitivity = sensitivity as Sensitivity;
  if (chooses) {
    out.options = [];
    for (const o of options as unknown[]) {
      if (!isObj(o) || !only(o, ["id", "name", "color"])) return null;
      if (!isId(o.id, OPTION) || !isText(o.name, 200)) return null;
      if (o.color !== undefined && !isText(o.color, 40)) return null;
      out.options.push({
        id: o.id,
        name: o.name,
        ...(o.color === undefined ? {} : { color: o.color as string }),
      });
    }
    if (!distinct(out.options.map((o) => o.id))) return null;
  }
  if (isObj(relation)) {
    if (!only(relation, ["target", "many"])) return null;
    if (typeof relation.target !== "string" || typeof relation.many !== "boolean") return null;
    out.relation = { target: relation.target, many: relation.many };
  }
  return out;
}

function collectionOf(v: unknown): PackageCollection | null {
  if (!isObj(v)) return null;
  const keys = "id key name icon about fields titleField sensitivity roles".split(" ");
  if (!only(v, keys)) return null;
  const { id, key, name, icon, about, titleField, sensitivity, roles } = v;
  if (
    !isId(id, ID) ||
    BONI_OWN.test(id) ||
    typeof key !== "string" ||
    !KEY.test(key) ||
    !isText(name, 80) ||
    (icon !== undefined && !isText(icon, 40, true)) ||
    (about !== undefined && !isText(about, MAX_DESCRIPTION)) ||
    !(SENSITIVITY_ORDER as readonly unknown[]).includes(sensitivity) ||
    !Array.isArray(v.fields)
  )
    return null;
  const fields: PackageField[] = [];
  for (const x of v.fields) {
    const f = fieldOf(x);
    if (!f) return null;
    fields.push(f);
  }
  if (
    !distinct(fields.map((f) => f.id)) ||
    !distinct(fields.map((f) => f.key)) ||
    !distinctNames(fields) ||
    fields.find((f) => f.id === titleField)?.type !== "text"
  )
    return null;
  if (
    roles !== undefined &&
    (!isObj(roles) ||
      !only(roles, ROLES) ||
      !Object.values(roles).every((r) => typeof r === "string"))
  )
    return null;
  return {
    id,
    key,
    name,
    fields,
    titleField: titleField as string,
    sensitivity: sensitivity as Sensitivity,
    ...(icon === undefined ? {} : { icon: icon as string }),
    ...(about === undefined ? {} : { about: about as string }),
    ...(roles === undefined ? {} : { roles: roles as Roles }),
  };
}

function automationOf(v: unknown): PackageAutomation | null {
  if (!isObj(v) || !only(v, ["doc", "places", "template"])) return null;
  if (v.template !== undefined && v.template !== true) return null;
  let doc: Automation;
  try {
    doc = withoutFunctions(parseAutomation(v.doc));
  } catch {
    return null;
  }
  if (!AUTOMATION_ID.test(doc.id) || JSON.stringify(doc).length > DRAFT_MAX) return null;
  if (doc.name && !isText(doc.name, doc.name.length, true)) return null;
  const steps = new Set(doc.steps.map((s) => s.id));
  if (steps.size !== doc.steps.length) return null;
  if (!Array.isArray(v.places)) return null;
  const places: PackageAutomation["places"] = [];
  for (const p of v.places as unknown[]) {
    if (!isObj(p) || !only(p, ["step", "x", "y"])) return null;
    const { step, x, y } = p;
    if (typeof step !== "string" || !steps.has(step)) return null;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    places.push({ step, x: x as number, y: y as number });
  }
  return { doc, places, ...(v.template ? { template: true } : {}) };
}

function pageOf(v: unknown): PackagePage | null {
  if (!isObj(v) || !only(v, ["id", "title", "icon", "spec"])) return null;
  const { id, title, icon, spec } = v;
  if (typeof id !== "string" || !RECORD_ID.test(id)) return null;
  if (!isText(title, 120, true) || !isText(icon, 40, true) || pageErrors(spec).length) return null;
  // Only Boni's template pages say they are one.
  if ((spec as PageSpec).template !== undefined) return null;
  return { id, title, icon, spec: spec as PageSpec };
}

/** Its code is read by the server, which has what reads it (`calcErrors`). */
function viewOf(v: unknown): PackageOwnView | null {
  if (!isObj(v) || !only(v, ["id", "name", "spec"])) return null;
  const { id, name, spec } = v;
  if (typeof id !== "string" || !RECORD_ID.test(id)) return null;
  if (
    !isText(name, OWN_LIMITS.name) ||
    UNSEEN.test(name) ||
    /[\r\n]/.test(name) ||
    ownViewErrors(spec).length
  )
    return null;
  // Its labels and its code are shown before he says yes, as a name is.
  let hidden = false;
  textsOf(spec, (s) => {
    hidden ||= HIDDEN.test(s) || UNSEEN.test(s);
  });
  return hidden ? null : { id, name: name.trim(), spec: spec as OwnViewSpec };
}

/** Whether a value holds lists or objects deeper than `max`, looked at without going down into it. */
function deeper(v: unknown, max: number): boolean {
  let level: unknown[] = [v];
  for (let n = 0; level.length; n++) {
    if (n > max) return true;
    const next: unknown[] = [];
    for (const x of level)
      if (typeof x === "object" && x !== null)
        for (const y of Object.values(x)) if (typeof y === "object" && y !== null) next.push(y);
    level = next;
  }
  return false;
}

/** The ids of the collections a block of a page shows or works on. */
export function collectionIdsIn(b: PageBlock): string[] {
  const { source, collection, view } = b as {
    source?: string;
    collection?: string;
    view?: { also?: string[] };
  };
  return [source, collection, ...(view?.also ?? [])].filter((x) => x !== undefined);
}
/** The view of the owner's a table of a page is drawn with, or was: it keeps it when its layout changes. */
export const ownViewIn = (b: PageBlock): string | undefined =>
  b.type === "database" ? b.view.own?.view : undefined;
/** A block whose slots have no automation: which one a button starts is only the owner's to pick (D-170). */
export function withoutStarts<B extends PageBlock>(b: B): B {
  if (b.type !== "database" || !b.view.own) return b;
  const { own } = b.view;
  const slots = Object.fromEntries(Object.entries(own.slots).filter(([, x]) => !isAutomation(x)));
  return { ...b, view: { ...b.view, own: { ...own, slots } } };
}
/** Whether a page may show it although it is not in the file: Boni's own records, which every account has. */
export const isBoniOwn = (collection: string): boolean =>
  Object.values(SYS).some((x) => x.id === collection);

/** Where a part names a collection or an automation that is not in the package; undefined when all it names is. */
function strange(pkg: Omit<AutomationPackage, "boni" | "format">): string | undefined {
  const keys = new Set(pkg.collections.map((c) => c.key));
  const names = new Set(pkg.collections.map((c) => c.name));
  const types = new Set(pkg.collections.map((c) => c.id));
  const flows = new Set(pkg.automations.map((a) => a.doc.id));
  const views = new Set(pkg.views.map((v) => v.id));
  const columns = new Map(pkg.collections.map((c) => [c.id, new Set(c.fields.map((f) => f.id))]));
  /** With its slots over columns the file says: another could be one of his, which he would not see before his yes. */
  const drawn = (b: PageBlock) => {
    const view = ownViewIn(b);
    if (view === undefined || b.type !== "database") return true;
    const of = columns.get(b.source);
    const slots = Object.values(b.view.own?.slots ?? {});
    return views.has(view) && slots.every((x) => isAutomation(x) || !of || of.has(x));
  };
  const all = (list: Iterable<string>, has: (x: string) => boolean) => [...list].every(has);
  const a = pkg.automations.findIndex(
    ({ doc }) =>
      !all(heldUnder(doc.steps, "automation"), (x) => flows.has(x)) ||
      !doc.steps.every((s) => all(collectionKeysIn(s), (x) => keys.has(x))),
  );
  if (a >= 0) return `automations.${a}`;
  const f = pkg.functions.findIndex((x) => !all(functionReads(x), (name) => names.has(name)));
  if (f >= 0) return `functions.${f}`;
  const p = pkg.pages.findIndex(
    ({ spec }) =>
      !pageUsesOf(spec).every((u) => flows.has(u.flow)) ||
      !spec.blocks.every((b) => all(collectionIdsIn(b), (x) => types.has(x) || isBoniOwn(x))) ||
      !spec.blocks.every(drawn),
  );
  return p >= 0 ? `pages.${p}` : undefined;
}

/** A file's text as a package, or why it is not one. It judges no automation: its draft is read as any other. */
export function parsePackage(text: string): { pkg: AutomationPackage } | PackageProblem {
  if (text.length > PACKAGE_LIMITS.chars)
    return { why: "over", limit: "chars", max: PACKAGE_LIMITS.chars };
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    return { why: "not" };
  }
  if (!isObj(v) || v.boni !== PACKAGE_MARK || typeof v.format !== "number") return { why: "not" };
  if (v.format > PACKAGE_FORMAT) return { why: "newer" };
  if (deeper(v, PACKAGE_LIMITS.depth)) return { why: "broken", where: "package" };
  const lists = ["automations", "collections", "functions", "pages", "views"] as const;
  if (v.format < 2) {
    if ("views" in v) return { why: "broken", where: "package" };
    v.views = [];
  }
  const broken = (where: string): PackageProblem => ({ why: "broken", where });
  if (!only(v, ["boni", "format", "name", "about", ...lists])) return broken("package");
  if (!isText(v.name, PACKAGE_LIMITS.name)) return broken("name");
  if (!isText(v.about, PACKAGE_LIMITS.about, true)) return broken("about");
  for (const k of lists) {
    const list = v[k];
    if (!Array.isArray(list)) return broken(k);
    if (list.length > PACKAGE_LIMITS[k]) return { why: "over", limit: k, max: PACKAGE_LIMITS[k] };
  }
  // An automation of a newer format is a newer Boni's too.
  for (const a of v.automations as unknown[])
    if (isObj(a) && isObj(a.doc) && typeof a.doc.format === "number" && a.doc.format > FORMAT)
      return { why: "newer" };
  const read = <X>(k: (typeof lists)[number], one: (x: unknown) => X | null): X[] | number => {
    const out: X[] = [];
    for (const [i, x] of (v[k] as unknown[]).entries()) {
      const made = one(x);
      if (!made) return i;
      out.push(made);
    }
    return out;
  };
  for (const c of v.collections as unknown[]) {
    if (!isObj(c) || !Array.isArray(c.fields)) continue;
    if (c.fields.length > PACKAGE_LIMITS.fields)
      return { why: "over", limit: "fields", max: PACKAGE_LIMITS.fields };
    if (
      c.fields.some(
        (f) => isObj(f) && Array.isArray(f.options) && f.options.length > PACKAGE_LIMITS.options,
      )
    )
      return { why: "over", limit: "options", max: PACKAGE_LIMITS.options };
  }
  const automations = read("automations", automationOf);
  if (typeof automations === "number") return broken(`automations.${automations}`);
  const collections = read("collections", collectionOf);
  if (typeof collections === "number") return broken(`collections.${collections}`);
  const functions = read("functions", parseFunctionDoc);
  if (typeof functions === "number") return broken(`functions.${functions}`);
  const pages = read("pages", pageOf);
  if (typeof pages === "number") return broken(`pages.${pages}`);
  // Each part is one: what names it finds it.
  const targets = new Set(collections.map((c) => c.id));
  if (
    !distinct(collections.map((c) => c.id)) ||
    !distinct(collections.map((c) => c.key)) ||
    !distinctNames(collections) ||
    collections.some((c) => c.fields.some((f) => f.relation && !targets.has(f.relation.target)))
  )
    return broken("collections");
  if (!distinct(functions.map((f) => f.name))) return broken("functions");
  if (!distinct(pages.map((p) => p.id))) return broken("pages");
  const views = read("views", viewOf);
  if (typeof views === "number") return broken(`views.${views}`);
  if (!distinct([...pages, ...views].map((x) => x.id)) || !distinctNames(views))
    return broken("views");
  if (!distinct(automations.map((a) => a.doc.id))) return broken("automations");
  const parts = {
    name: v.name.trim(),
    about: v.about.trim(),
    automations,
    collections,
    functions,
    pages,
    views,
  };
  const where = strange(parts);
  if (where) return broken(where);
  return { pkg: { boni: PACKAGE_MARK, format: v.format < 2 ? 1 : 2, ...parts } };
}

// ---------------------------------------------------------------- what a part names

/** Every text of a value, its keys too. */
export function textsOf(v: unknown, say: (s: string) => void): void {
  if (typeof v === "string") say(v);
  else if (Array.isArray(v)) for (const x of v) textsOf(x, say);
  else if (isObj(v))
    for (const [k, x] of Object.entries(v)) {
      say(k);
      textsOf(x, say);
    }
}

/** Those of `ids` that a value names. */
export function namedOf(v: unknown, ids: { has(id: string): boolean }): Set<string> {
  const out = new Set<string>();
  textsOf(v, (s) => {
    if (ids.has(s)) out.add(s);
  });
  return out;
}

/** A row or a page named in a note's way, `[title](boni:<id>)`, whose title is all that is left of it. */
const MENTION = new RegExp(`!?\\[([^\\]|]*)[^\\]]*\\]\\(boni:([ae]_${MADE})\\)`, "g");
/** A value without the ids of rows, pages and automations that are not `kept`, and how many there were. */
export function withoutIds<V>(
  v: V,
  kept: { has(id: string): boolean },
): { value: V; gone: number } {
  let gone = 0;
  const inText = (s: string) =>
    s
      .replace(MENTION, (all, title: string, id: string) => {
        if (kept.has(id)) return all;
        gone++;
        return title;
      })
      .replace(MADE_IDS, (id) => {
        if (kept.has(id)) return id;
        gone++;
        return "";
      });
  const walk = (x: unknown): unknown =>
    typeof x === "string"
      ? inText(x)
      : Array.isArray(x)
        ? x.map(walk)
        : isObj(x)
          ? Object.fromEntries(Object.entries(x).map(([k, y]) => [k, walk(y)]))
          : x;
  return { value: walk(v) as V, gone };
}

/** What a value holds under `key`, wherever it is in it: `collection` and `automation` in a step, `flow` in a page. */
export function heldUnder(v: unknown, key: string): Set<string> {
  const out = new Set<string>();
  const walk = (x: unknown): void => {
    if (Array.isArray(x)) for (const y of x) walk(y);
    else if (isObj(x))
      for (const [k, y] of Object.entries(x)) {
        if (k === key && typeof y === "string" && y) out.add(y);
        else walk(y);
      }
  };
  walk(v);
  return out;
}

/** The keys of the collections a step names: chosen in it, or joined to it. In every type that asks for one its key is `collection`. */
export const collectionKeysIn = (step: Pick<Step, "params" | "connections">): Set<string> =>
  new Set([
    ...heldUnder(step.params, "collection"),
    ...(step.connections ?? []).map((c) => c.collection),
  ]);

/** The names of the collections a step's own code cites. */
export function collectionNamesIn(step: Step): string[] {
  const source = step.type === CODE_TYPE ? step.params[CODE_PARAMS.source] : undefined;
  const code = [
    ...(typeof source === "string" ? [source] : []),
    ...(step.type === AGENT_TYPE ? agentSources(step) : []),
  ];
  return code.flatMap((x) => readCode(x, "code").collections.map((c) => c.name));
}

/** The names of the saved functions an automation calls. */
export const functionNamesIn = (a: Pick<Automation, "steps">): Set<string> =>
  new Set(a.steps.flatMap(functionsNamed));

// ---------------------------------------------------------------- for another account

/** What a package's collection is in the account it goes to: the names and ids there, and those of its columns and options. */
export interface CollectionThere {
  id: string;
  key: string;
  name: string;
  /** By the package's id of a column or an option, the account's; one that is the same is not here. */
  ids: ReadonlyMap<string, string>;
}
export interface PackageThere {
  /** By the package's id. */
  collections: ReadonlyMap<string, CollectionThere>;
  /** By the package's name. */
  functions: ReadonlyMap<string, string>;
  /** Of its automations, its pages and its views, by the package's id. */
  ids: ReadonlyMap<string, string>;
}

const QUOTED = /(['"`])([\p{L}\p{N}_-]+)\1/gu;
/** A value with each id of `ids` changed: a whole text, a key, or between quotes inside a text (code). */
export function swapped<V>(v: V, ids: ReadonlyMap<string, string>): V {
  if (!ids.size) return v;
  const inText = (s: string) =>
    ids.get(s) ??
    s.replace(QUOTED, (all, q: string, id: string) => (ids.has(id) ? q + ids.get(id) + q : all));
  const walk = (x: unknown): unknown =>
    typeof x === "string"
      ? inText(x)
      : Array.isArray(x)
        ? x.map(walk)
        : isObj(x)
          ? Object.fromEntries(Object.entries(x).map(([k, y]) => [ids.get(k) ?? k, walk(y)]))
          : x;
  return walk(v) as V;
}

/** The ids of several collections' columns and options together; one that two of them change differently stays. */
function idsOf(of: readonly CollectionThere[]): Map<string, string> {
  const out = new Map<string, string>();
  const clash = new Set<string>();
  for (const c of of)
    for (const [a, b] of c.ids) {
      if (out.has(a) && out.get(a) !== b) clash.add(a);
      out.set(a, b);
    }
  for (const a of clash) out.delete(a);
  return out;
}

/** A value with what it holds under `key` changed by `to`, wherever it is in it (`heldUnder`). */
export function changedUnder<V>(v: V, key: string, to: (held: string) => string): V {
  const walk = (x: unknown): unknown =>
    Array.isArray(x)
      ? x.map(walk)
      : isObj(x)
        ? Object.fromEntries(
            Object.entries(x).map(([k, y]) => [
              k,
              k === key && typeof y === "string" && y ? to(y) : walk(y),
            ]),
          )
        : x;
  return walk(v) as V;
}

/** The collections of a package that go somewhere, by the key they have in it. */
const byKeyOf = (pkg: AutomationPackage, there: Pick<PackageThere, "collections">) =>
  new Map(
    pkg.collections.flatMap((c) => {
      const to = there.collections.get(c.id);
      return to ? [[c.key, { from: c, to }] as const] : [];
    }),
  );
/** Code with the collections and the saved functions it cites by their names there. */
function codeThere(
  byKey: ReturnType<typeof byKeyOf>,
  functions: PackageThere["functions"],
): (source: string) => string {
  const names = {
    $col: new Map([...byKey.values()].map(({ from, to }) => [from.name, to.name])),
    $fn: functions,
  };
  // A name may be written with an escape («$\u0063ol»), which only reading the code sees.
  return (source) => (/\$col|\$fn|\\u/.test(source) ? citedAs(source, names) : source);
}

/** Its functions alone, as `rewritten` writes them: what says which of them the account has already. */
export function functionsThere(
  pkg: AutomationPackage,
  there: Pick<PackageThere, "collections" | "functions">,
): FunctionDoc[] {
  const byKey = byKeyOf(pkg, there);
  const inCode = codeThere(byKey, there.functions);
  const ids = idsOf([...byKey.values()].map((x) => x.to));
  return pkg.functions.map((f) => ({
    ...f,
    name: there.functions.get(f.name) ?? f.name,
    code: swapped(inCode(f.code), ids),
  }));
}

/** The package written for another account: what it names, by the names and ids there. Each «Sí» arrives as «Preguntar». */
export function rewritten(
  pkg: AutomationPackage,
  there: PackageThere,
): Pick<AutomationPackage, "automations" | "functions" | "pages" | "views"> {
  const byKey = byKeyOf(pkg, there);
  const keys = new Map([...byKey].map(([key, { to }]) => [key, to.key]));
  const inCode = codeThere(byKey, there.functions);
  const functions = functionsThere(pkg, there);

  const stepOf = (s: Step): Step => {
    const named = [...collectionKeysIn(s)].flatMap((k) => byKey.get(k)?.to ?? []);
    const local = swapped({ params: s.params, connections: s.connections }, idsOf(named));
    const params = eachCode(
      s.type,
      changedUnder(local.params, "collection", (k) => keys.get(k) ?? k),
      inCode,
      there.functions,
    );
    return {
      ...s,
      params: swapped(params, there.ids),
      ...(local.connections
        ? {
            connections: local.connections.map((c) =>
              swapped({ ...c, collection: keys.get(c.collection) ?? c.collection }, there.ids),
            ),
          }
        : {}),
    };
  };
  const automations = pkg.automations.map((a) => ({
    ...a,
    doc: lowerYes(
      {
        ...a.doc,
        id: there.ids.get(a.doc.id) ?? a.doc.id,
        version: 0,
        steps: a.doc.steps.map(stepOf),
      },
      undefined,
      // He sees the address of a web whole when he allows it (IN-07).
      { shown: true },
    ),
  }));

  const types = new Map([...there.collections].map(([id, c]) => [id, c.id]));
  const blockOf = (b: PageBlock): PageBlock => {
    const named: CollectionThere[] = [];
    textsOf(b, (s) => {
      const c = there.collections.get(s);
      if (c) named.push(c);
    });
    const columns = idsOf(named);
    const its = swapped(swapped(swapped(b, columns), types), there.ids);
    if (b.type !== "database" || !b.view.own || its.type !== "database") return its;
    // A slot may be called as a column is: only what it takes changes.
    const slots = Object.entries(b.view.own.slots).map(([k, x]) => [k, columns.get(x) ?? x]);
    const view = there.ids.get(b.view.own.view) ?? b.view.own.view;
    return withoutStarts({
      ...its,
      view: { ...its.view, own: { view, slots: Object.fromEntries(slots) } },
    });
  };
  const pages = pkg.pages.map((p) => {
    const { blocks, ...rest } = pageWithoutWord(p.spec);
    return {
      ...p,
      id: there.ids.get(p.id) ?? p.id,
      spec: { ...swapped(rest, there.ids), blocks: blocks.map(blockOf) },
    };
  });
  const views = pkg.views.map((v) => ({ ...v, id: there.ids.get(v.id) ?? v.id }));
  return { automations, functions, pages, views };
}

/** An expression's text with the JavaScript of each `{{ }}` passed through `inCode`; the text around them stays. */
function exprInCode(expr: string, inCode: (source: string) => string): string {
  let out = "";
  let i = 0;
  for (const { source, at } of codeParts(expr).parts) {
    out += expr.slice(i, at) + inCode(source);
    i = at + source.length;
  }
  return out + expr.slice(i);
}

/**
 * A step's parameters with every piece of code passed through `inCode`: a «Código»'s, an «Agente»'s own and its tools',
 * and the expressions of any. A saved tool of an «Agente» takes the function's name there.
 */
function eachCode(
  type: string,
  params: Step["params"],
  inCode: (source: string) => string,
  functions: ReadonlyMap<string, string>,
): Step["params"] {
  const walk = (v: unknown, key = ""): unknown => {
    if (Array.isArray(v)) return v.map((x) => walk(x, key));
    if (!isObj(v)) return v;
    if (Object.keys(v).length === 1 && typeof v.expr === "string")
      return { expr: exprInCode(v.expr, inCode) };
    const tool = type === AGENT_TYPE && key === AGENT_PARAMS.tools;
    return Object.fromEntries(
      Object.entries(v).map(([k, x]) => [
        k,
        tool && k === "code" && typeof x === "string"
          ? inCode(x)
          : tool && k === "name" && v[SAVED_TOOL] === true && typeof x === "string"
            ? (functions.get(x) ?? x)
            : walk(x, k),
      ]),
    );
  };
  return Object.fromEntries(
    Object.entries(params).map(([k, v]) => {
      const code =
        typeof v === "string" &&
        ((type === CODE_TYPE && k === CODE_PARAMS.source) ||
          (type === AGENT_TYPE && k === AGENT_PARAMS.code));
      return [k, code ? inCode(v as string) : walk(v, k)];
    }),
  ) as Step["params"];
}
