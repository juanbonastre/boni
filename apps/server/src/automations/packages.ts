/**
 * «Paquetes» on the server (docs/automatizaciones.md AU-145, phase F19; docs/sistema.md §4.5): a file with automations and
 * what they need, looked at before anything is made (`previewPackage`), installed whole or not at all (`installPackage`),
 * taken away with one act (`removePackage`) and brought back with another (`restorePackage`). Making the file is
 * packageExport.ts. All from a personal device, since it changes what his account holds.
 *
 * - **Nothing it brings works by itself.** Its automations arrive as drafts nobody published, with each «Sí» lowered
 *   to «Preguntar» (AU-188), and its pages start none without his word (AU-116): he opens each one, sees «Lo que podrá
 *   hacer» and publishes it or not.
 * - **His collections are used, not changed.** A collection of the package is his own when he has one with that name
 *   and the columns and options the package uses, unless he prefers a new one; else a new one is made, with a free
 *   name. No column of his is added, renamed or removed. What cites it is rewritten to the names and ids it has here.
 * - **It reaches only what it says.** A file whose parts name a collection or an automation that is not in it is refused
 *   (`parsePackage`): with a name or an id he has, it would work on his without a word.
 * - **What he saw is what is made.** The preview says what it will do and signs it (`seen`): if his data changed since, or
 *   the package was installed meanwhile by an answer that was lost, installing is refused as `stale` and he looks again.
 * - **Its views are only drawings** (docs/vistas.md §7): one like his is his, and one with a name he has gets another. No
 *   model is told of the ones it brings, nor of a copy, and which automation a button starts arrives empty.
 * - **What it brings came from outside.** The texts of its pages and its collections' descriptions are labelled so and
 *   no planner reads them; the names of its collections and columns, which he saw before saying yes, are `imported`.
 */

import type { Trust } from "@boni/agent";
import {
  type Ability,
  AGENT_TOOLS,
  type Automation,
  type AutomationPackage,
  abilities,
  BONI_ACTION_TYPE,
  BONI_PARAMS,
  type CollectionThere,
  canonical,
  FUNCTION_LIMITS,
  type FunctionDoc,
  functionNamesIn,
  functionProblems,
  functionsThere,
  lowerYes,
  MAIL_REPLY_TYPE,
  type PackageCollection,
  type PackageField,
  type PackageOwnView,
  type PackageProblem,
  type PackageThere,
  parseAutomation,
  parsePackage,
  rewritten,
  textsOf,
  withFunctions,
} from "@boni/automations";
import {
  type FieldDef,
  label,
  nameWith,
  newId,
  type SchemaOp,
  type Sensitivity,
  sameName,
  type TypeDef,
} from "@boni/entities";
import type { AutomationPackageRow, OpMeta, UserStore } from "@boni/store";
import {
  buttonDoes,
  OWN_LIMITS,
  type OwnViewSpec,
  type PageBlock,
  type PageSpec,
} from "@boni/views";
import { deleteCollection, restoreCollection, userTypes } from "../data.ts";
import { calcErrors } from "../ownCalcs.ts";
import {
  createView,
  freeViewName,
  getView,
  listViews,
  removeView,
  restoreView,
  ViewError,
  viewUses,
} from "../ownViews.ts";
import {
  createPage,
  getPage,
  listPages,
  PageError,
  removePage,
  restorePage,
  updatePage,
} from "../pages.ts";
import { sha256 } from "../sha256.ts";
import { actorOfAutomation } from "./calls.ts";
import { functionsView } from "./functions.ts";
import { libraryOf } from "./library.ts";
import { collectionsNamed, packable } from "./packageExport.ts";
import { keptOf, packageBy, packageOf } from "./packageNames.ts";
import {
  automationId,
  BAD,
  createAutomation,
  type Hand,
  isError,
  NOT_FOUND,
  placeSteps,
  type ServiceError,
  setDeleted,
  triggerOf,
} from "./service.ts";

type PersonalHand = Hand & { trust: Trust };

/** Where a collection of the package goes: his own, or a new one. */
export interface CollectionPlan {
  /** The package's id of it: what `choose` names. */
  id: string;
  name: string;
  /** Its columns, as he will see them in a new one. */
  columns: string[];
  /** What it will be called. */
  as: string;
  use: "mine" | "new";
  /** He may have it the other way: his has all the package uses. */
  mine?: true;
  /** One of his has its name but lacks these columns or options, so it is a new one. */
  lacks?: string[];
}
export interface AutomationPlan {
  name: string;
  template: boolean;
  trigger: string | null;
  steps: number;
  /** What it could do once he publishes it, by the names his collections will have. */
  can: (Omit<Ability, "steps"> & { name: string })[];
  /** It has an «Acción de Boni», which `can` does not read. */
  boni?: true;
  /** It prepares answers to his mails (IN-25): what they say is for him to write. */
  replies?: true;
}
export interface PagePlan {
  title: string;
  icon: string;
  /** What its buttons change when he presses them, which nothing asks him to publish. */
  can: { collection: string; name: string; action: "create" | "update" | "remove" }[];
}
export interface PackagePlan {
  name: string;
  about: string;
  collections: CollectionPlan[];
  /** `same`: his is the same one, and it is the one called; else a new one, called `as`. */
  functions: { name: string; as: string; same: boolean }[];
  pages: PagePlan[];
  /** Each as it is drawn. `same`: his is the same one, called `as`, and it is the one used. */
  views: { name: string; as: string; same: boolean; spec: OwnViewSpec }[];
  automations: AutomationPlan[];
  /** When this very package was installed before and is still here (the last time): installing makes it all again. */
  before: number | null;
  /** Signs what he saw. */
  seen: string;
}

export type PackageRefusal =
  | { refused: "not-personal" }
  /** The file is not one this Boni installs. */
  | { refused: "package"; problem: PackageProblem }
  /** What he saw is not what it would do now. */
  | { refused: "stale" }
  /** «Funciones» is full. */
  | { refused: "full"; max: number }
  /** With its views he would have too many. */
  | { refused: "views-full"; max: number };

/** Which of the package's collections he wants new although his would do. */
export type Choose = readonly string[];

/** What the store keeps of an installed package. */
export interface PackageKept {
  about: string;
  /** The file's hash. */
  file: string;
  /** What it made, by id. */
  made: {
    automations: string[];
    pages: string[];
    functions: string[];
    collections: string[];
    /**
     * Those it uses that another package brought before too: they go with the last of them. Not in one installed before
     * they could bring views.
     */
    views?: string[];
  };
  templates: PackageTemplate[];
  /** What «Quitar» took away, while it is. */
  took?: PackageKept["made"];
}
export interface PackageTemplate {
  doc: Automation;
  places: { step: string; x: number; y: number }[];
}

// ---------------------------------------------------------------- the plan

/** Whether a word is written in the package's automations, functions or pages: a column's key or id, an option's id. */
function usedWords(pkg: AutomationPackage): (word: string) => boolean {
  const words = new Set<string>();
  textsOf([pkg.automations, pkg.functions, pkg.pages], (s) => {
    for (const w of s.match(/[\p{L}\p{N}_-]+/gu) ?? []) words.add(w);
  });
  return (w) => words.has(w);
}

interface Found {
  type: TypeDef;
  ids: Map<string, string>;
  lacks: string[];
}
/** His collection for one of the package: the one of its name, with what each column and option is there. */
function mineFor(
  store: UserStore,
  c: PackageCollection,
  used: (word: string) => boolean,
): Found | null {
  const type = userTypes(store).find((t) => sameName(t.name, c.name));
  if (!type) return null;
  const ids = new Map<string, string>();
  const lacks: string[] = [];
  const fields = type.fields.filter((f) => !f.archived);
  for (const f of c.fields) {
    const his = fields.find((x) => x.key === f.key && x.type === f.type);
    if (!his) {
      if (used(f.key) || used(f.id)) lacks.push(f.name);
      continue;
    }
    if (his.id !== f.id) ids.set(f.id, his.id);
    for (const o of f.options ?? []) {
      const same =
        his.options?.find((x) => x.id === o.id) ??
        his.options?.find((x) => sameName(x.name, o.name));
      if (!same) {
        if (used(o.id)) lacks.push(`${f.name}: ${o.name}`);
      } else if (same.id !== o.id) ids.set(o.id, same.id);
    }
  }
  return { type, ids, lacks };
}

/** What a button of a page may do to a collection's rows (`BUTTON_ACTIONS`), as `Ability` says it. */
const BUTTON_CAN = [
  ["entities.create", "create"],
  ["entities.update", "update"],
  ["entities.delete", "remove"],
] as const;

/** Everything installing would do, decided and not done. */
interface Resolved {
  plan: PackagePlan;
  there: PackageThere;
  /** The package as it would be here. */
  here: Pick<AutomationPackage, "automations" | "functions" | "pages">;
  /** The views to make, with the names they take; the rest are his already. */
  views: PackageOwnView[];
  /** Those of another package that are the same. */
  shared: string[];
  /** The collections to make, each with the ids and names it takes. */
  fresh: { from: PackageCollection; to: CollectionThere }[];
  /** The functions to keep: the rest are his already. */
  keep: FunctionDoc[];
}

function resolve(
  store: UserStore,
  pkg: AutomationPackage,
  file: string,
  choose: Choose,
): Resolved | PackageRefusal {
  // His collections, but where he prefers a new one or his lacks something; a relation ties two: his column has to
  // go to the collection the package's goes to.
  const used = usedWords(pkg);
  const found = new Map(pkg.collections.map((c) => [c.id, mineFor(store, c, used)]));
  const mine = new Map<string, Found>();
  for (const [id, f] of found) if (f && !f.lacks.length) mine.set(id, f);
  const could = tied(pkg, new Map(mine));
  for (const id of choose) mine.delete(id);
  tied(pkg, mine);

  const all = Object.values(store.schema().types);
  const names = userTypes(store).map((t) => t.name);
  const taken = { ids: new Set(all.map((t) => t.id)), keys: new Set(all.map((t) => t.key)) };
  const collections = new Map<string, CollectionThere>();
  const fresh: Resolved["fresh"] = [];
  for (const c of pkg.collections) {
    const his = mine.get(c.id);
    if (his) {
      const { id, key, name } = his.type;
      collections.set(c.id, { id, key, name, ids: his.ids });
      continue;
    }
    let name = c.name;
    for (let n = 2; names.some((x) => sameName(x, name)); n++) name = nameWith(c.name, ` (${n})`);
    let key = c.key;
    for (let n = 2; taken.keys.has(key); n++) key = `${c.key.slice(0, 36)}-${n}`;
    // Its own id when it is free, else one made here.
    const id = taken.ids.has(c.id) ? newId("t") : c.id;
    names.push(name);
    taken.ids.add(id);
    taken.keys.add(key);
    const to = { id, key, name, ids: new Map<string, string>() };
    collections.set(c.id, to);
    fresh.push({ from: c, to });
  }
  const keyOf = new Map([...collections.values()].map((c) => [c.name, c.key]));
  const nameOf = new Map([...collections.values()].map((c) => [c.key, c.name]));
  const collectionNamed = (name: string) => keyOf.get(name);

  // Its functions as they would be here; his of the same name is called when it does the same, else its own has another.
  const library = libraryOf(store);
  const functionNames = new Set(library.map((f) => f.name));
  const own = viewsHere(store, pkg.views);
  if ("refused" in own) return own;
  const ids = new Map([
    ...pkg.automations.map((a) => [a.doc.id, automationId()] as const),
    ...pkg.pages.map((p) => [p.id, newId("e")] as const),
    ...own.ids,
  ]);
  const functions = new Map<string, string>();
  const keep: string[] = [];
  const does = (f: FunctionDoc) => canonical({ inputs: f.inputs, code: f.code });
  for (const f of functionsThere(pkg, { collections, functions })) {
    const his = library.find((x) => x.name === f.name);
    if (his && does(his) === does(f)) {
      functions.set(f.name, f.name);
      continue;
    }
    const names = [f.name, ...pkg.functions.map((x) => x.name).filter((x) => x !== f.name)];
    let name = f.name;
    for (let n = 2; functionNames.has(name) || names.indexOf(name) > 0; n++)
      name = `${f.name.slice(0, FUNCTION_LIMITS.nameChars - 4)}${n}`;
    functionNames.add(name);
    functions.set(f.name, name);
    keep.push(name);
  }
  if (library.length + keep.length > FUNCTION_LIMITS.functions)
    return { refused: "full", max: FUNCTION_LIMITS.functions };

  const there: PackageThere = { collections, functions, ids };
  const here = rewritten(pkg, there);
  // A function he could not save by hand is not saved by a package either.
  for (const [i, f] of here.functions.entries())
    if (
      !AGENT_TOOLS.name.test(f.name) ||
      functionProblems(f, collectionNamed).some((p) => p.severity === "error")
    )
      return { refused: "package", problem: { why: "broken", where: `functions.${i}` } };

  const before = store.journal
    .automationPackages()
    .filter((p) => keptOf(p)?.file === file)
    .map((p) => p.installed);
  const plan: Omit<PackagePlan, "seen"> = {
    name: pkg.name,
    about: pkg.about,
    collections: pkg.collections.map((c): CollectionPlan => {
      const his = found.get(c.id);
      const lacks = his?.lacks.length ? { lacks: his.lacks } : {};
      return {
        id: c.id,
        name: c.name,
        columns: c.fields.map((f) => f.name),
        as: collections.get(c.id)?.name ?? c.name,
        use: mine.has(c.id) ? "mine" : "new",
        ...(could.has(c.id) ? { mine: true as const } : {}),
        ...lacks,
      };
    }),
    functions: pkg.functions.map((f) => {
      const as = functions.get(f.name) ?? f.name;
      return { name: f.name, as, same: !keep.includes(as) };
    }),
    pages: here.pages.map((p): PagePlan => {
      /** A table whose rows have a button that changes them, by the view of his it is drawn with. */
      const changes = (b: PageBlock, type: string) =>
        b.type === "database" &&
        b.source === type &&
        pkg.views.some(
          (v) =>
            ids.get(v.id) === b.view.own?.view && JSON.stringify(v.spec.pieces).includes('"set":'),
        );
      const can = [...collections.values()].flatMap(({ id, key, name }) =>
        BUTTON_CAN.flatMap(([does, action]) =>
          p.spec.blocks.some(
            (b) =>
              (action === "update" && changes(b, id)) ||
              (b.type === "action" &&
                buttonDoes(b) === "action" &&
                b.action === does &&
                b.collection === id),
          )
            ? [{ collection: key, name, action }]
            : [],
        ),
      );
      return { title: p.title, icon: p.icon, can };
    }),
    views: own.plan,
    automations: here.automations.map((a): AutomationPlan => {
      const whole = withFunctions(a.doc, [...here.functions, ...library]);
      return {
        name: a.doc.name,
        template: a.template === true,
        trigger: triggerOf(a.doc),
        steps: a.doc.steps.length,
        can: abilities(whole, { collectionNamed }).map(({ steps: _s, ...can }) => ({
          ...can,
          name: nameOf.get(can.collection) ?? can.collection,
        })),
        ...(a.doc.steps.some((s) => s.type === BONI_ACTION_TYPE) ? { boni: true as const } : {}),
        ...(a.doc.steps.some((s) => s.type === MAIL_REPLY_TYPE) ? { replies: true as const } : {}),
      };
    }),
    before: before[0] ?? null,
  };
  // Without the keys and names that a random id gives: the plan says what he sees, and that is what is signed.
  const seen = sha256(canonical({ plan, file, times: before.length }));
  return {
    plan: { ...plan, seen },
    there,
    here,
    views: own.fresh,
    shared: own.shared,
    fresh,
    keep: here.functions.filter((f) => keep.includes(f.name)),
  };
}

/** Its views as they would be here: the one of his that draws the same, or a new one with a name of its own. */
function viewsHere(
  store: UserStore,
  views: readonly PackageOwnView[],
):
  | {
      ids: [string, string][];
      plan: PackagePlan["views"];
      fresh: PackageOwnView[];
      shared: string[];
    }
  | PackageRefusal {
  const broken = views.findIndex((v) => calcErrors(v.spec).length);
  if (broken >= 0)
    return { refused: "package", problem: { why: "broken", where: `views.${broken}` } };
  const his = listViews(store);
  const drawn = new Map(his.flatMap((v) => (v.spec ? [[canonical(v.spec), v] as const] : [])));
  const names = his.map((v) => v.name);
  const ids: [string, string][] = [];
  const plan: PackagePlan["views"] = [];
  const fresh: PackageOwnView[] = [];
  const shared: string[] = [];
  const packed = packageOf(store);
  for (const { id, name, spec } of views) {
    const same = drawn.get(canonical(spec));
    const as = same?.name ?? freeViewName(name, names);
    const here = same?.id ?? newId("e");
    ids.push([id, here]);
    plan.push({ name, as, same: !!same, spec });
    if (same) {
      if (packed.has(here)) shared.push(here);
      continue;
    }
    names.push(as);
    fresh.push({ id: here, name: as, spec });
  }
  if (his.length + fresh.length > OWN_LIMITS.views && fresh.length)
    return { refused: "views-full", max: OWN_LIMITS.views };
  return { ids, plan, fresh, shared };
}

/** Takes out of `mine` a collection whose relation, there, goes to another collection than the package's does here. */
function tied(pkg: AutomationPackage, mine: Map<string, Found>): Map<string, Found> {
  const goes = (c: PackageCollection, his: Found) =>
    c.fields.every((f) => {
      if (!f.relation) return true;
      const id = his.ids.get(f.id) ?? f.id;
      const own = his.type.fields.find((x) => x.id === id && !x.archived);
      return !own?.relation || own.relation.target === mine.get(f.relation.target)?.type.id;
    });
  for (let again = true; again; ) {
    again = false;
    for (const c of pkg.collections) {
      const his = mine.get(c.id);
      if (his && !goes(c, his)) again = mine.delete(c.id);
    }
  }
  return mine;
}

/** What installing this file would do in his account. It writes nothing. */
export function previewPackage(
  store: UserStore,
  request: { text: unknown; choose?: Choose },
  hand: { trust: Trust },
): PackagePlan | PackageRefusal | ServiceError {
  if (hand.trust !== "personal") return { refused: "not-personal" };
  if (typeof request.text !== "string") return BAD;
  const read = parsePackage(request.text);
  if (!("pkg" in read)) return { refused: "package", problem: read };
  const r = resolve(store, read.pkg, sha256(request.text), request.choose ?? []);
  return "refused" in r ? r : r.plan;
}

// ---------------------------------------------------------------- installing

/** What stops an install halfway: nothing of it stays. */
class Stopped extends Error {
  readonly why: PackageRefusal;
  constructor(why: PackageRefusal) {
    super(why.refused);
    this.why = why;
  }
}

/**
 * One that comes again in a package of the same name is let do no more than the owner let the one of before, deleted or
 * not (docs/datos.md §6.6): to take a package away and install it again opens nothing.
 */
function heldAsBefore(store: UserStore, name: string, doc: Automation, by: string): void {
  const j = store.journal;
  const held = [...store.access.grants(), ...store.access.parts()].map((g) => g.actor);
  for (const actor of new Set(held)) {
    const was = /^automation:(.+)$/.exec(actor)?.[1];
    const row = was && was !== doc.id ? j.automation(was) : null;
    const from = row ? packageBy(row.by) : null;
    if (
      j.automationDraft(was ?? "")?.name === doc.name &&
      from &&
      j.automationPackage(from)?.name === name
    )
      store.access.copyGrants(actor, actorOfAutomation(doc.id), by);
  }
}

/**
 * An automation of a package with nothing in «Qué contestar» (IN-25): an answer to his mails is written from his own
 * words, and the ones a file brings are somebody else's. He writes them before it can be published.
 */
const unsaid = (doc: Automation): Automation => ({
  ...doc,
  steps: doc.steps.map((s) =>
    s.type === MAIL_REPLY_TYPE ? { ...s, params: { ...s.params, [BONI_PARAMS.say]: "" } } : s,
  ),
});

/** Installs it as the preview said (`seen`), whole or not at all. */
export function installPackage(
  store: UserStore,
  request: { text: unknown; choose?: Choose; seen: unknown },
  hand: PersonalHand,
): PackageView | PackageRefusal | ServiceError {
  if (hand.trust !== "personal") return { refused: "not-personal" };
  if (typeof request.text !== "string") return BAD;
  const { text } = request;
  const read = parsePackage(text);
  if (!("pkg" in read)) return { refused: "package", problem: read };
  const { pkg } = read;
  const id = `k_${newId("e").slice(2)}`;
  try {
    store.batch(() => {
      const r = resolve(store, pkg, sha256(text), request.choose ?? []);
      if ("refused" in r) throw new Stopped(r);
      if (r.plan.seen !== request.seen) throw new Stopped({ refused: "stale" });
      const meta: OpMeta = { actor: "user", device: hand.device ?? "?" };
      const broken = (where: string) =>
        new Stopped({ refused: "package", problem: { why: "broken", where } });

      makeCollections(store, r, meta, id, broken);
      const functions = r.keep.map((f) => {
        const fn = `n_${newId("e").slice(2)}`;
        store.journal.keepSavedFunction(
          { id: fn, name: f.name, doc: JSON.stringify(f), device: hand.device, updated: hand.now },
          null,
        );
        return fn;
      });
      for (const v of r.views) createView(store, v, hand.device ?? undefined, true);
      const outside = label("external", "personal", [{ kind: "code", id: `package:${id}` }]);
      const pages = r.here.pages.map((p, i) => {
        try {
          createPage(store, { title: p.title, spec: p.spec }, { meta, label: outside }, p.id);
          if (p.icon) updatePage(store, p.id, { icon: p.icon }, { meta, label: outside });
        } catch (e) {
          if (e instanceof PageError) throw broken(`pages.${i}`);
          throw e;
        }
        return p.id;
      });
      const automations: string[] = [];
      const templates: PackageTemplate[] = [];
      for (const [i, a] of r.here.automations.entries()) {
        const doc = unsaid(lowerYes(a.doc, undefined, { shown: true }));
        if (a.template) {
          templates.push({ doc, places: a.places });
          continue;
        }
        const made = createAutomation(store, doc, hand, undefined, { package: id, id: doc.id });
        if (isError(made) || isError(placeSteps(store, doc.id, a.places)))
          throw broken(`automations.${i}`);
        heldAsBefore(store, pkg.name, doc, `user:${hand.device ?? "?"}`);
        automations.push(doc.id);
      }
      const kept: PackageKept = {
        about: pkg.about,
        file: sha256(text),
        made: {
          automations,
          pages,
          functions,
          collections: r.fresh.map((c) => c.to.id),
          views: [...r.views.map((v) => v.id), ...r.shared],
        },
        templates,
      };
      store.journal.keepAutomationPackage({
        id,
        name: pkg.name,
        doc: JSON.stringify(kept),
        device: hand.device,
        installed: hand.now,
      });
    });
  } catch (e) {
    if (e instanceof Stopped) return e.why;
    throw e;
  }
  return viewOf(store, store.journal.automationPackage(id) as AutomationPackageRow) ?? NOT_FOUND;
}

/** What he puts in a collection is as private as in one he makes himself, or more: a file cannot ask for less. */
const guarded = (s: Sensitivity): Sensitivity => (s === "public" ? "personal" : s);

/** Its new collections: each with its columns, then the relations between them, and what each can do. */
function makeCollections(
  store: UserStore,
  r: Resolved,
  meta: OpMeta,
  id: string,
  broken: (where: string) => Error,
): void {
  const source = [{ kind: "code" as const, id: `package:${id}` }];
  const apply = (op: SchemaOp, name: string) => {
    try {
      store.applySchema(op, meta);
    } catch {
      throw broken(name);
    }
  };
  const fieldOf = (c: PackageCollection, f: PackageField): FieldDef => {
    const l = label("imported", guarded(c.sensitivity), source);
    const target = f.relation && r.there.collections.get(f.relation.target)?.id;
    return {
      id: f.id,
      key: f.key,
      name: f.name,
      type: f.type,
      label: l,
      ...(f.options ? { options: f.options.map((o) => ({ ...o, label: l })) } : {}),
      ...(f.relation && target ? { relation: { target, many: f.relation.many } } : {}),
      ...(f.sensitivity ? { sensitivity: guarded(f.sensitivity) } : {}),
    };
  };
  for (const { from: c, to } of r.fresh)
    apply(
      {
        op: "create_type",
        type: {
          id: to.id,
          key: to.key,
          name: to.name,
          ...(c.icon ? { icon: c.icon } : {}),
          ...(c.about
            ? {
                description: {
                  text: c.about,
                  label: label("external", guarded(c.sensitivity), source),
                },
              }
            : {}),
          fields: c.fields.filter((f) => !f.relation).map((f) => fieldOf(c, f)),
          titleField: c.titleField,
          sensitivity: guarded(c.sensitivity),
          schemaVersion: 1,
          label: label("imported", guarded(c.sensitivity), source),
        },
      },
      to.name,
    );
  for (const { from: c, to } of r.fresh) {
    for (const [at, f] of c.fields.entries())
      if (f.relation) apply({ op: "add_field", type: to.id, field: fieldOf(c, f), at }, to.name);
    if (c.roles) apply({ op: "set_roles", type: to.id, roles: c.roles }, to.name);
  }
}

// ---------------------------------------------------------------- what is installed

/** A package as «Paquetes» shows it: what it brought that is still here, by name. */
export interface PackageView {
  id: string;
  name: string;
  about: string;
  installed: number;
  automations: { id: string; name: string; state: "unpublished" | "on" | "off" }[];
  pages: { id: string; title: string; icon: string }[];
  views: { id: string; name: string }[];
  functions: string[];
  /** The collections it made. */
  collections: { id: string; name: string }[];
  /** What the empty canvas offers while it is installed. */
  templates: PackageTemplate[];
}

function viewOf(store: UserStore, row: AutomationPackageRow): PackageView | null {
  const k = keptOf(row);
  if (!k) return null;
  const types = userTypes(store);
  const functions = store.journal.savedFunctions();
  const rows = new Map(store.journal.automations().map((a) => [a.id, a]));
  return {
    id: row.id,
    name: row.name,
    about: k.about,
    installed: row.installed,
    automations: k.made.automations.flatMap((id) => {
      const a = rows.get(id);
      if (!a) return [];
      const state = a.published === null ? "unpublished" : a.enabled ? "on" : "off";
      return [{ id, name: a.name, state } as const];
    }),
    pages: k.made.pages.flatMap((id) => {
      const p = getPage(store, id);
      return p ? [{ id, title: p.title, icon: p.icon }] : [];
    }),
    views: (k.made.views ?? []).flatMap((id) => {
      const v = getView(store, id);
      return v ? [{ id, name: v.name }] : [];
    }),
    functions: functions.flatMap((f) => (k.made.functions.includes(f.id) ? [f.name] : [])),
    collections: types.flatMap((t) =>
      k.made.collections.includes(t.id) ? [{ id: t.id, name: t.name }] : [],
    ),
    templates: k.templates,
  };
}

/** «Paquetes»: those installed, the last first, and what «Crear paquete» can take. A read of the owner's hand. */
export function packagesView(store: UserStore): {
  packages: PackageView[];
  offer: ReturnType<typeof packable>;
} {
  return {
    packages: store.journal.automationPackages().flatMap((r) => viewOf(store, r) ?? []),
    offer: packable(store),
  };
}

/** What stays after «Quitar», and why: a collection with something in it, a function he changed, what others use. */
export interface Stays {
  what: "automation" | "page" | "view" | "collection" | "function";
  name: string;
  why: "rows" | "used" | "changed";
}

/** An automation or a page, with every text it is made of: its draft and the version that runs, or its blocks. */
interface Part {
  id: string;
  what: "automation" | "page";
  name: string;
  text: string;
  docs: Automation[];
  spec?: PageSpec;
}
function partsOf(store: UserStore): Part[] {
  const j = store.journal;
  const automations = j.automations().map((a): Part => {
    const texts = [
      j.automationDraft(a.id)?.doc,
      a.published === null ? undefined : j.automationVersion(a.id, a.published)?.doc,
    ].filter((x) => x !== undefined);
    return {
      id: a.id,
      what: "automation",
      name: a.name,
      text: texts.join("\n"),
      docs: texts.map((x) => parseAutomation(JSON.parse(x))),
    };
  });
  const pages = listPages(store).map((p): Part => {
    const spec = getPage(store, p.id)?.spec;
    return {
      id: p.id,
      what: "page",
      name: p.title,
      text: JSON.stringify(spec ?? null),
      docs: [],
      ...(spec ? { spec } : {}),
    };
  });
  return [...automations, ...pages];
}
/** Takes out of `going` each one that something staying uses, and what those use, until nothing changes. */
function release<X>(going: Set<X>, used: (x: X) => boolean): X[] {
  const out: X[] = [];
  for (let again = true; again; ) {
    again = false;
    for (const x of going)
      if (used(x)) {
        going.delete(x);
        out.push(x);
        again = true;
      }
  }
  return out;
}

/**
 * «Quitar»: its automations go to «Eliminadas» and its pages and views to the trash, with whatever he changed in them; its
 * functions go when he did not change them, and its collections when they are empty. Nothing that something of his uses
 * goes (an automation another one or a page of his starts, a view a tab of his draws with, a collection his page shows): it stays with what it needs,
 * and is said.
 */
export function removePackage(
  store: UserStore,
  id: string,
  hand: PersonalHand,
): { stays: Stays[] } | PackageRefusal | ServiceError {
  if (hand.trust !== "personal") return { refused: "not-personal" };
  const row = store.journal.automationPackage(id);
  const kept = row && !row.deleted ? keptOf(row) : null;
  if (!kept) return NOT_FOUND;
  const device = hand.device ?? undefined;
  const stays: Stays[] = [];
  store.batch(() => {
    const parts = partsOf(store);
    const made = new Set([...kept.made.automations, ...kept.made.pages]);
    const going = new Set(parts.filter((p) => made.has(p.id)));
    const left = () => parts.filter((p) => !going.has(p));
    // An id made here is long and its own: written anywhere in another, it names this one.
    for (const { what, name } of release(going, (p) => left().some((x) => x.text.includes(p.id))))
      stays.push({ what, name, why: "used" });
    const took: PackageKept["made"] = {
      automations: [...going].flatMap((p) => (p.what === "automation" ? [p.id] : [])),
      pages: [...going].flatMap((p) => (p.what === "page" ? [p.id] : [])),
      functions: [],
      collections: [],
    };
    for (const a of took.automations) setDeleted(store, a, true);
    for (const p of took.pages) removePage(store, p, device);

    /** What the other packages offer on the empty canvas. */
    const templates = store.journal
      .automationPackages()
      .flatMap((p) => (p.id === id ? [] : (keptOf(p)?.templates ?? []).map((x) => x.doc)));
    const called = new Set(templates.flatMap((x) => [...functionNamesIn(x)]));
    for (const f of functionsView(store).functions) {
      if (!kept.made.functions.includes(f.id)) continue;
      const used = f.usedBy.length > 0 || called.has(f.fn.name);
      if (used || f.rev > 1)
        stays.push({ what: "function", name: f.fn.name, why: used ? "used" : "changed" });
      else {
        store.journal.setSavedFunctionDeleted(f.id, true);
        took.functions.push(f.id);
      }
    }

    const types = userTypes(store);
    const named = collectionsNamed(store, {
      automations: [...left().flatMap((p) => p.docs), ...templates],
      functions: libraryOf(store),
      pages: left().flatMap((p) => p.spec ?? []),
    });
    const empty = new Set(types.filter((t) => kept.made.collections.includes(t.id)));
    const full = [...empty].filter((t) => store.count(t.id) > 0);
    for (const t of full) empty.delete(t);
    /** One that stays has it inside, or a column that points to it. */
    const tiedTo = (t: TypeDef) =>
      types.some(
        (x) =>
          !empty.has(x) &&
          (x.parent === t.id || x.fields.some((f) => !f.archived && f.relation?.target === t.id)),
      );
    const used = release(empty, (t) => named.has(t.id) || tiedTo(t));
    for (const t of full) stays.push({ what: "collection", name: t.name, why: "rows" });
    for (const t of used) stays.push({ what: "collection", name: t.name, why: "used" });
    // One he put inside another goes before it, and comes back after it (`restorePackage`).
    const deep = (t: TypeDef): number => {
      const mother = types.find((x) => x.id === t.parent);
      return mother ? 1 + deep(mother) : 0;
    };
    for (const t of [...empty].sort((x, y) => deep(y) - deep(x))) {
      deleteCollection(store, t.id, device);
      took.collections.push(t.id);
    }
    // The views last: the tabs and the pages that went use none.
    const uses = viewUses(store);
    const others = new Set(
      store.journal
        .automationPackages()
        .flatMap((p) => (p.id === id ? [] : (keptOf(p)?.made.views ?? []))),
    );
    took.views = (kept.made.views ?? []).filter((v) => {
      const view = getView(store, v);
      if (!view) return false;
      if (uses.has(v) || others.has(v)) {
        stays.push({ what: "view", name: view.name, why: "used" });
        return false;
      }
      removeView(store, v, view.version, device);
      return true;
    });
    store.journal.setAutomationPackageDeleted(id, true, JSON.stringify({ ...kept, took }));
  });
  return { stays };
}

/** «Deshacer» of «Quitar»: what it took away, back; its automations come back off, as any deleted one does (AU-191). */
export function restorePackage(
  store: UserStore,
  id: string,
  hand: PersonalHand,
): PackageView | PackageRefusal | ServiceError {
  if (hand.trust !== "personal") return { refused: "not-personal" };
  const row = store.journal.automationPackage(id);
  const kept = row?.deleted ? keptOf(row) : null;
  if (!kept?.took) return NOT_FOUND;
  const { took, ...rest } = kept;
  const device = hand.device ?? undefined;
  try {
    store.batch(() => {
      for (const v of took.views ?? [])
        if (store.get(v)?.entity.deleted !== undefined) restoreView(store, v, device);
      for (const t of [...took.collections].reverse())
        if (store.schema().types[t]?.archived) restoreCollection(store, t, device);
      const names = new Set(store.journal.savedFunctions().map((f) => f.name));
      for (const f of took.functions) {
        const fn = store.journal.savedFunction(f);
        // One of his took its name meanwhile: his stays, and is the one called.
        if (fn?.deleted && !names.has(fn.name)) store.journal.setSavedFunctionDeleted(f, false);
      }
      for (const p of took.pages)
        if (store.get(p)?.entity.deleted !== undefined) restorePage(store, p, device);
      for (const a of took.automations) setDeleted(store, a, false);
      store.journal.setAutomationPackageDeleted(id, false, JSON.stringify(rest));
    });
  } catch (e) {
    // He made others meanwhile: nothing comes back until there is room for them.
    if (e instanceof ViewError && e.code === "too-many")
      return { refused: "views-full", max: OWN_LIMITS.views };
    throw e;
  }
  return viewOf(store, store.journal.automationPackage(id) as AutomationPackageRow) ?? NOT_FOUND;
}
