/**
 * «Crear paquete» (docs/automatizaciones.md AU-145, phase F19): the owner chooses automations and pages, and the file
 * is made with all they need to work somewhere else: the automations they call, the pages they show things in, the views
 * of his those are drawn with (docs/vistas.md §7), which he may also choose alone, the
 * collections they name (their columns and options), the saved functions their code calls. It writes nothing.
 *
 * What stays behind is never silent (`left`): a row fixed in a step or a block, a block that shows one of his files, a
 * link to a page that does not go, Boni's own automations, a relation whose collection nothing else needs, and that a
 * collection was inside another, a function's tests, which key a web is asked with (IN-35), the senders and the mails of a copy of «Leer correo». No row of his
 * goes, nor a run, a test, a pinned output or a key; what is written in the
 * steps does go (a text, an address), and the screen says so.
 */

import type { Trust } from "@boni/agent";
import {
  AGENT_PARAMS,
  AGENT_TYPE,
  type Automation,
  type AutomationPackage,
  BONI_PARAMS,
  changedUnder,
  collectionIdsIn,
  collectionKeysIn,
  collectionNamesIn,
  type FunctionDoc,
  formatOf,
  functionNamesIn,
  functionReads,
  heldUnder,
  isBoniOwn,
  isBoniType,
  keyOf,
  MAIL_REPLY_TYPE,
  namedOf,
  ownViewIn,
  PACKAGE_MARK,
  type PackageAutomation,
  type PackageCollection,
  type PackageField,
  type PackageOwnView,
  type PackagePage,
  type PackageProblem,
  parseAutomation,
  parsePackage,
  type Step,
  WEB_PARAMS,
  WEB_TYPE,
  withoutIds,
  withoutStarts,
  withoutUnseen,
} from "@boni/automations";
import { rolesOf, type TypeDef } from "@boni/entities";
import type { UserStore } from "@boni/store";
import {
  isAutomation,
  type OwnViewSpec,
  ownViewErrors,
  type PageBlock,
  type PageSpec,
  pageErrors,
  pageUsesOf,
} from "@boni/views";
import { userTypes } from "../data.ts";
import { listViews } from "../ownViews.ts";
import { getPage, listPages } from "../pages.ts";
import { boniOwn } from "./boni.ts";
import { collectionNamed } from "./collections.ts";
import { libraryOf } from "./library.ts";
import { automationId, BAD, type ServiceError } from "./service.ts";

/** What he chose for a package. */
export interface PackageChosen {
  name: string;
  about: string;
  /** `template`: it goes as a template, to start others from. */
  automations: { id: string; template?: boolean }[];
  pages: string[];
  views: string[];
}

/** What does not go in the file as it is, by what it is; `n`, how many. */
export type LeftBehind =
  /** Rows of his fixed in a step, a control or a text, and links to what does not go. */
  | { what: "rows"; n: number }
  /** Blocks of a page: a file, a chart of before, a link to a page that does not go. */
  | { what: "blocks"; name: string; n: number }
  /** Which automations the buttons of a page's rows start: whoever installs it picks them (D-170). */
  | { what: "starts"; name: string }
  /** A view of his that says nothing without what does not go. */
  | { what: "view"; name: string }
  /** An automation of Boni's own that one of his names. */
  | { what: "boni"; name: string }
  /** A relation column, whose other collection nothing in the package needs. */
  | { what: "column"; name: string; of: string }
  /** It was inside another collection: it goes on its own, with the columns it had from it. */
  | { what: "inside"; name: string; of: string }
  /** The tests of a function: what he wrote in them may be his data. */
  | { what: "tests"; name: string }
  /** The senders of «Regla del remitente» and the mails of «Ejemplos», in a copy of «Leer correo». */
  | { what: "mail"; name: string }
  /** «Qué contestar» of «Preparar respuesta» (IN-25): his words, which nobody else's answers are written from. */
  | { what: "say"; name: string }
  /** The «Ejemplos» of an «Agente» (D-118): cases of his own rows. */
  | { what: "examples"; name: string }
  | { what: "key"; name: string }
  /** Another one calls it, so it goes as an automation and not as a template. */
  | { what: "template"; name: string };

export interface PackageMade {
  /** The file's text. */
  text: string;
  /** What goes in it, by name. */
  holds: {
    automations: string[];
    templates: string[];
    collections: string[];
    functions: string[];
    pages: string[];
    views: string[];
  };
  left: LeftBehind[];
}

/** What can be chosen: his automations (Boni's own come with Boni) and his pages. */
export function packable(store: UserStore): {
  automations: { id: string; name: string }[];
  pages: { id: string; title: string; icon: string }[];
  views: { id: string; name: string }[];
} {
  return {
    automations: store.journal
      .automations()
      .filter((a) => !boniOwn(a.by))
      .map((a) => ({ id: a.id, name: a.name })),
    pages: listPages(store).map(({ id, title, icon }) => ({ id, title, icon })),
    // One a newer Boni drew is not read here, so it cannot go.
    views: listViews(store).flatMap(({ id, name, spec }) => (spec ? [{ id, name }] : [])),
  };
}

/** Whether a word (a column's key, an option's id) is written in a text, whole. */
const written = (text: string, word: string) =>
  new RegExp(`(?<![\\w-])${word.replace(/[^\w-]/g, "\\$&")}(?![\\w-])`).test(text);

/** A step without a collection that is no more, whose name another account may have, nor what it holds of his mail or his rows. */
function stepGoing(
  s: Step,
  live: ReadonlySet<string>,
): { step: Step; left: "mail" | "say" | "examples" | "key" | null } {
  const says = s.type === MAIL_REPLY_TYPE;
  const held = (k: string) =>
    says
      ? k === BONI_PARAMS.say
      : isBoniType(s.type)
        ? k === BONI_PARAMS.rules || k === BONI_PARAMS.examples
        : s.type === WEB_TYPE
          ? // The permission names the key too.
            keyOf(s) !== null && (k === WEB_PARAMS.key || k === WEB_PARAMS.allowed)
          : s.type === AGENT_TYPE && k === AGENT_PARAMS.examples;
  const all = Object.entries(s.params);
  const params = Object.fromEntries(all.filter(([k]) => !held(k)));
  const step: Step = {
    ...s,
    params: changedUnder(params, "collection", (k) => (live.has(k) ? k : "")),
    ...(s.connections ? { connections: s.connections.filter((c) => live.has(c.collection)) } : {}),
  };
  const holds = all.some(
    ([k, v]) => held(k) && (Array.isArray(v) || typeof v === "string") && v.length > 0,
  );
  const left = says
    ? "say"
    : s.type === WEB_TYPE
      ? "key"
      : s.type === AGENT_TYPE
        ? "examples"
        : "mail";
  return { step, left: holds ? left : null };
}

/** A block without what starts or feeds it from an automation that does not go; null when that is all it does. */
function withoutFlows(b: PageBlock, goes: (flow: string) => boolean): PageBlock | null {
  const { onChange, feed, ...rest } = b as PageBlock & {
    onChange?: { flow: string };
    feed?: { flow: string };
  };
  const kept = {
    ...rest,
    ...(onChange && goes(onChange.flow) ? { onChange } : {}),
    ...(feed && goes(feed.flow) ? { feed } : {}),
  } as PageBlock;
  const own = (kept as { flow?: string }).flow;
  return own !== undefined && !goes(own) ? null : kept;
}

/**
 * A table as it is seen: without the view of his it had before its layout was another, and its slots without the columns
 * that do not go (archived or hidden), which show nothing.
 */
function asDrawn(b: PageBlock, columnsOf: (type: string) => ReadonlySet<string>): PageBlock {
  if (b.type !== "database" || !b.view.own) return b;
  const { own, ...view } = b.view;
  if (view.layout !== "own") return { ...b, view };
  const has = columnsOf(b.source);
  const slots = Object.entries(own.slots).filter(([, x]) => isAutomation(x) || has.has(x));
  return { ...b, view: { ...view, own: { ...own, slots: Object.fromEntries(slots) } } };
}

const fits = (b: PageBlock) => pageErrors({ version: 1, blocks: [b] }).length;

/** A page as it goes: its blocks without what is not in the package, and how many of them stay behind. */
function pageGoing(
  spec: PageSpec,
  flows: ReadonlyMap<string, string>,
  kept: ReadonlySet<string>,
  live: (type: string) => boolean,
  columnsOf: (type: string) => ReadonlySet<string>,
): { spec: PageSpec; rows: number; blocks: number; starts: boolean } {
  const goes = (flow: string) => flows.has(flow);
  /** With the automations it names by the ids they have in the file. */
  const renamed = <V>(v: V) => changedUnder(v, "flow", (f) => flows.get(f) ?? f);
  let [rows, gone, starts] = [0, 0, false];
  const blocks: PageBlock[] = [];
  for (const x of spec.blocks) {
    const had = asDrawn(x, columnsOf);
    const b = withoutStarts(had);
    starts ||= pageUsesOf({ blocks: [had] }).length > pageUsesOf({ blocks: [b] }).length;
    const own =
      b.type === "chart" ||
      (b.type === "action" && b.shortcut) ||
      !collectionIdsIn(b).every((x) => live(x) || isBoniOwn(x))
        ? null
        : withoutFlows(b, goes);
    const { value, gone: n } = own ? withoutIds(renamed(own), kept) : { value: null, gone: 0 };
    // One that no longer makes sense without what it named (a file, a link to a page) stays behind whole.
    if (!value || (n > 0 && fits(value) > fits(own as PageBlock))) gone++;
    else {
      rows += n;
      blocks.push(value);
    }
  }
  const { template: _boni, onOpen, blocks: _all, ...rest } = spec;
  return {
    spec: { ...rest, ...(onOpen && goes(onOpen.flow) ? { onOpen: renamed(onOpen) } : {}), blocks },
    rows,
    blocks: gone,
    starts,
  };
}

/** A collection as it goes: on its own, without what is archived or hidden, nor a relation to one that does not go. */
function collectionGoing(
  store: UserStore,
  def: TypeDef,
  goes: (type: string) => boolean,
): PackageCollection {
  const fields = def.fields
    .filter((f) => !f.archived && !f.hidden && (!f.relation || goes(f.relation.target)))
    .map(
      (f): PackageField => ({
        id: f.id,
        key: f.key,
        name: f.name,
        type: f.type,
        ...(f.options
          ? {
              options: f.options.map((o) => ({
                id: o.id,
                name: o.name,
                ...(o.color ? { color: o.color } : {}),
              })),
            }
          : {}),
        ...(f.relation ? { relation: { target: f.relation.target, many: f.relation.many } } : {}),
        ...(f.sensitivity ? { sensitivity: f.sensitivity } : {}),
      }),
    );
  const has = new Set(fields.map((f) => f.id));
  const roles = Object.fromEntries(
    Object.entries(rolesOf(store.schema(), def.id)).filter(([, f]) => has.has(f)),
  );
  return {
    id: def.id,
    key: def.key,
    name: def.name,
    ...(def.icon ? { icon: def.icon } : {}),
    ...(def.description ? { about: def.description.text } : {}),
    fields,
    titleField: def.titleField,
    sensitivity: def.sensitivity,
    ...(Object.keys(roles).length ? { roles } : {}),
  };
}

/** The ids of his collections that these name: the steps' own and their code's, the functions' and the pages'. */
export function collectionsNamed(
  store: UserStore,
  by: {
    automations: readonly Pick<Automation, "steps">[];
    functions: readonly FunctionDoc[];
    pages: readonly PageSpec[];
  },
): Set<string> {
  const types = new Map(userTypes(store).map((t) => [t.id, t]));
  const byKey = new Map([...types.values()].map((t) => [t.key, t.id]));
  const keyOf = collectionNamed(store);
  const out = new Set<string>();
  const take = (key: string | undefined) => {
    const id = key === undefined ? undefined : byKey.get(key);
    if (id) out.add(id);
  };
  for (const a of by.automations)
    for (const s of a.steps) {
      for (const key of collectionKeysIn(s)) take(key);
      for (const name of collectionNamesIn(s)) take(keyOf(name));
    }
  for (const f of by.functions) for (const name of functionReads(f)) take(keyOf(name));
  for (const p of by.pages) for (const id of namedOf(p, types)) out.add(id);
  return out;
}

/** The file of a package with what he chose and all it needs. Of his hand and a personal device: it takes his things out. */
export function exportPackage(
  store: UserStore,
  chosen: PackageChosen,
  hand: { trust: Trust },
):
  | PackageMade
  | { refused: "not-personal" }
  | { refused: "package"; problem: PackageProblem }
  | ServiceError {
  if (hand.trust !== "personal") return { refused: "not-personal" };
  const rows = new Map(store.journal.automations().map((a) => [a.id, a]));
  const pageIds = new Set(listPages(store).map((p) => p.id));
  const mineViews = new Map(
    listViews(store).flatMap(({ id, name, spec }) => (spec ? [[id, { id, name, spec }]] : [])),
  );
  if (
    (!chosen.automations.length && !chosen.pages.length && !chosen.views.length) ||
    chosen.automations.some((a) => !rows.has(a.id) || boniOwn(rows.get(a.id)?.by ?? "")) ||
    chosen.pages.some((p) => !pageIds.has(p)) ||
    chosen.views.some((v) => !mineViews.has(v))
  )
    return BAD;
  const left: LeftBehind[] = [];

  // What each names, until nothing new comes: the automations one calls or hears, the pages it shows things in, and
  // the automations of each of those pages.
  const docs = new Map<string, Automation>();
  const pages = new Map<string, NonNullable<ReturnType<typeof getPage>>>();
  const boni = new Set<string>();
  /** Those that another names, so they cannot be only a template. */
  const called = new Set<string>();
  const addPage = (id: string) => {
    if (pages.has(id)) return;
    const p = getPage(store, id);
    if (!p || p.unreadable) return;
    pages.set(id, p);
    for (const flow of heldUnder(p.spec, "flow")) {
      called.add(flow);
      add(flow);
    }
  };
  const add = (id: string) => {
    const row = rows.get(id);
    if (!row || docs.has(id)) return;
    if (boniOwn(row.by)) return void boni.add(row.name);
    const draft = store.journal.automationDraft(id);
    if (!draft) return;
    const doc = parseAutomation(JSON.parse(draft.doc));
    docs.set(id, doc);
    for (const other of heldUnder(doc.steps, "automation"))
      if (other !== id) {
        called.add(other);
        add(other);
      }
    for (const page of namedOf(doc.steps, pageIds)) addPage(page);
  };
  for (const a of chosen.automations) add(a.id);
  for (const p of chosen.pages) addPage(p);
  for (const name of boni) left.push({ what: "boni", name });

  // Their ids are the file's own: an automation made from a flow of before has a word for one.
  const ids = new Map([...docs.keys()].map((id) => [id, automationId()]));
  const templates = new Set(chosen.automations.flatMap((a) => (a.template ? [a.id] : [])));
  const mine = userTypes(store);
  const [liveKeys, liveIds] = [new Set(mine.map((t) => t.key)), new Set(mine.map((t) => t.id))];
  let gone = 0;
  const kept = new Set([...ids.values(), ...pages.keys()]);
  const views = new Map<string, PackageOwnView>();
  for (const id of new Set([
    ...chosen.views,
    ...[...pages.values()].flatMap((p) =>
      p.spec.blocks.flatMap((b) => ownViewIn(asDrawn(b, () => new Set())) ?? []),
    ),
  ])) {
    const v = mineViews.get(id);
    if (!v) continue;
    // What he wrote in it goes, as in a step; the id of a row or of an automation does not.
    const bare = withoutIds(v.spec, new Set());
    const spec = JSON.parse(JSON.stringify(bare.value), (_k, x) =>
      typeof x === "string" ? withoutUnseen(x) : x,
    ) as OwnViewSpec;
    if (ownViewErrors(spec).length) left.push({ what: "view", name: v.name });
    else {
      gone += bare.gone;
      views.set(id, { id, name: withoutUnseen(v.name), spec });
      kept.add(id);
    }
  }
  const automations = [...docs].map(([id, doc]): PackageAutomation => {
    const steps = changedUnder(doc.steps, "automation", (x) => {
      if (ids.has(x)) return ids.get(x) as string;
      gone++;
      return "";
    });
    const made = steps.map((s) => stepGoing(s, liveKeys));
    for (const what of ["mail", "say", "examples", "key"] as const)
      if (made.some((x) => x.left === what)) left.push({ what, name: doc.name });
    const clean = withoutIds(
      made.map((x) => x.step),
      kept,
    );
    gone += clean.gone;
    const asTemplate = templates.has(id) && !called.has(id);
    if (templates.has(id) && !asTemplate) left.push({ what: "template", name: doc.name });
    const { functions: _copy, ...rest } = doc;
    return {
      doc: { ...rest, id: ids.get(id) as string, version: 0, steps: clean.value },
      places: store.journal
        .automationLayout(id)
        .filter((p) => doc.steps.some((s) => s.id === p.step))
        .map(({ step, x, y }) => ({ step, x, y })),
      ...(asTemplate ? { template: true as const } : {}),
    };
  });
  const columnsOf = (type: string) =>
    new Set(
      Object.values(store.schema().types[type]?.fields ?? []).flatMap((f) =>
        f.archived || f.hidden ? [] : [f.id],
      ),
    );
  const goingPages = [...pages.values()].map((p): PackagePage => {
    const made = pageGoing(p.spec, ids, kept, (x) => liveIds.has(x), columnsOf);
    gone += made.rows;
    if (made.starts) left.push({ what: "starts", name: p.title });
    if (made.blocks) left.push({ what: "blocks", name: p.title, n: made.blocks });
    return { id: p.id, title: p.title, icon: p.icon, spec: made.spec };
  });
  if (gone) left.push({ what: "rows", n: gone });

  // The functions their code calls, and the collections all of them name.
  const names = new Set(automations.flatMap((a) => [...functionNamesIn(a.doc)]));
  const functions = libraryOf(store).flatMap((f): FunctionDoc[] => {
    if (!names.has(f.name)) return [];
    if (f.tests.length) left.push({ what: "tests", name: f.name });
    return [{ ...f, tests: [] }];
  });
  const types = new Map(mine.map((t) => [t.id, t]));
  const going = collectionsNamed(store, {
    automations: automations.map((a) => a.doc),
    functions,
    pages: goingPages.map((p) => p.spec),
  });
  // A relation that something uses brings its other collection; one that nothing does stays behind.
  const text = JSON.stringify([automations, functions, goingPages]);
  for (const id of going)
    for (const f of types.get(id)?.fields ?? [])
      if (
        f.relation &&
        !f.archived &&
        types.has(f.relation.target) &&
        (written(text, f.key) || written(text, f.id))
      )
        going.add(f.relation.target);
  const collections = [...going].flatMap((id) => {
    const def = types.get(id);
    if (!def) return [];
    const mother = def.parent ? types.get(def.parent) : undefined;
    if (mother) left.push({ what: "inside", name: def.name, of: mother.name });
    for (const f of def.fields)
      if (f.relation && !f.archived && !f.hidden && !going.has(f.relation.target))
        left.push({ what: "column", name: f.name, of: def.name });
    return [collectionGoing(store, def, (t) => going.has(t))];
  });

  const pkg: AutomationPackage = {
    boni: PACKAGE_MARK,
    format: formatOf({ views: [...views] }),
    name: chosen.name.trim(),
    about: chosen.about.trim(),
    automations,
    collections,
    functions,
    pages: goingPages,
    views: [...views.values()],
  };
  // A file with no views is written as it always was, for a Boni from before them.
  const file = JSON.stringify({ ...pkg, ...(views.size ? {} : { views: undefined }) }, null, 1);
  // The file is read as whoever installs it will read it: one that would be refused there is not given.
  const read = parsePackage(file);
  if (!("pkg" in read)) return { refused: "package", problem: read };
  return {
    text: file,
    holds: {
      automations: automations.flatMap((a) => (a.template ? [] : [a.doc.name])),
      templates: automations.flatMap((a) => (a.template ? [a.doc.name] : [])),
      collections: collections.map((c) => c.name),
      functions: functions.map((f) => f.name),
      pages: goingPages.map((p) => p.title),
      views: pkg.views.map((v) => v.name),
    },
    left,
  };
}
