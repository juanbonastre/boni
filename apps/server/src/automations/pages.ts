/**
 * The user's pages and the automations (docs/automatizaciones.md §5.11, phase F17), on the server:
 *
 * - **What a page starts** (AU-111, AU-131), by a button, by a control as it changes or as it opens: `startable`, the
 *   published automations whose «Disparado por el usuario» is open to pages; `PageStart`, what a run started by one keeps of it (the page, the button, what the controls
 *   held and the label of what it passed), so a retry and a run that waited go on with that label, never the hand's.
 * - **What a step shows in a block** (AU-134): the engine's port over the saved pages (`pagesPort`), which keeps the last
 *   result of each block beside its page (`store.journal.showInPage`) with its values said as he sees them: an
 *   option's name, a record's title, a field's name and type.
 * - **Which buttons of which pages start each automation** (AU-116, AU-133): `pageButtons`, read from the pages and never
 *   written down, once per version of the store.
 */

import { closedNow } from "@boni/agent";
import {
  type Automation,
  type BlockShow,
  type Cell,
  CONTROL_PARAMS,
  type DoesAlone,
  doesAlone,
  type FieldLabel,
  type HeldValue,
  PAGE_SET_TYPE,
  type PagesPort,
  type PageTarget,
  pageTrigger,
  targetOf,
} from "@boni/automations";
import { type FieldDef, join, type Label, type TypeDef } from "@boni/entities";
import type { UserStore } from "@boni/store";
import {
  type BlockShown,
  buttonDoes,
  type PageEventKind,
  pageEventsOf,
  type ShownCell,
  type ShownContent,
  type ShownField,
  shownAs,
} from "@boni/views";
import { getPage, listPages } from "../pages.ts";
import { type Callable, callables } from "./calls.ts";
import { closedLabel } from "./closed.ts";
import { collectionNamed } from "./collections.ts";
import { controlsPort } from "./controls.ts";
import { publishedOf } from "./service.ts";

// ---------------------------------------------------------------- what a run started by a button keeps

/** What of a page a run was started by: kept with the run (`automation_runs.page`), as JSON. */
export interface PageStart {
  page: string;
  /** The page's title and the button's words, or the control's name, as it started, for «Ejecuciones». */
  title: string;
  /** The button or the control; "" when the page opened. */
  block: string;
  button: string;
  /** Nobody pressed a button: a control of the page changed, or it opened (AU-116). */
  event?: PageEventKind;
  /** His word for it as it started (`PageEvent.acts`), or his own press since («Volver a ejecutar»). */
  acts?: true;
  /** What the controls the button passes held, by control: what its results are compared with (`shownIsOld`). */
  held: Record<string, string | number>;
  /** What every control of the page held then: one he changed since is not set over (`controlsPort`). */
  now?: Record<string, HeldValue>;
  /** The label of what it passed: whoever wrote the page last. */
  label: Label;
  /** The fields it passed with another label: a record's title that came from somewhere else. */
  fields?: Record<string, FieldLabel>;
  /** The record whose title each of those fields is, by its id: closed to the models since, so is its title (AU-166). */
  records?: Record<string, string>;
}

/** The labels of the fields a page passed, by what he keeps from the models now: a run queued or started again too. */
export function passedNow(store: UserStore, p: PageStart): Record<string, FieldLabel> | undefined {
  if (!p.fields || !p.records) return p.fields;
  const closed = closedNow(store);
  return Object.fromEntries(
    Object.entries(p.fields).map(([k, f]) => {
      const id = p.records?.[k];
      return [k, id && closed.has(id) ? { ...f, label: closedLabel(f.label) } : f];
    }),
  );
}

/** The button a run was started by, or null: another automation may have (calls.ts), and is kept in the same place. */
export function pageStartOf(store: UserStore, run: string): PageStart | null {
  const text = store.journal.automationRun(run)?.page;
  if (!text) return null;
  try {
    const p = JSON.parse(text) as PageStart;
    return typeof p.page === "string" ? p : null;
  } catch {
    return null;
  }
}

/** What the app says of it: never a value or a label. */
export type PageStartView = Pick<PageStart, "page" | "title" | "block" | "button" | "event">;
export function startView(text: string | null): PageStartView | null {
  if (!text) return null;
  const { page, title, block, button, event } = JSON.parse(text) as PageStart;
  if (typeof page !== "string") return null;
  return { page, title, block, button, ...(event ? { event } : {}) };
}

// ---------------------------------------------------------------- what a step shows

/** The blocks of a page that take a result, as it is now; undefined when it is not there (or is in the trash). */
export const pageTargets = (store: UserStore, page: string): PageTarget[] | undefined =>
  getPage(store, page)?.spec.blocks.flatMap((b) => {
    const as = shownAs(b);
    return as ? [{ id: b.id, as }] : [];
  });

/**
 * The engine's port to his pages for one run (or one test, which shows nothing) of `id`. `run`: the run it is; `doc`: the
 * document it runs, whose collections say how its fields are called.
 */
export function pagesPort(
  store: UserStore,
  id: string,
  run: string | null,
  doc: Automation | undefined,
  device: string | null = null,
): PagesPort {
  return {
    controls: controlsPort(store, run ? pageStartOf(store, run) : null, device),
    blocks: (page) => pageTargets(store, page),
    show(s: BlockShow) {
      if (!run || !pageTargets(store, s.page)?.some((b) => b.id === s.block)) return false;
      const said = inHisWords(store, doc, s.content);
      const start = pageStartOf(store, run);
      store.journal.showInPage({
        page: s.page,
        block: s.block,
        automation: id,
        run,
        at: Date.now(),
        content: JSON.stringify(said.content),
        label: JSON.stringify(said.labels.length ? join(s.label, ...said.labels) : s.label),
        held: heldBy(start?.page === s.page ? start.held : undefined, s),
      });
      return true;
    },
  };
}

/**
 * What the controls of its page held for a result: the ones the run started with and the ones it read, as the run left
 * them; null when it is of none.
 */
function heldBy(start: PageStart["held"] | undefined, s: BlockShow): string | null {
  if (!start && !s.held) return null;
  const with_ = Object.entries(start ?? {}).map(([k, v]) => [k, s.put?.[k] ?? v]);
  return JSON.stringify({ ...Object.fromEntries(with_), ...s.held });
}

/** A measure's result by its name (`resultName`): `sum_importe`. */
const MEASURED = /^(sum|average|min|max)_(.+)$/;

/** The fields a document's rows may have, by key, from the collections its steps name: the first one with that key. */
function fieldsOf(store: UserStore, doc: Automation | undefined): Map<string, FieldDef> {
  const out = new Map<string, FieldDef>();
  const keys = new Set(
    (doc?.steps ?? []).flatMap((s) => [
      ...(typeof s.params.collection === "string" ? [s.params.collection] : []),
      ...(s.connections ?? []).map((c) => c.collection),
    ]),
  );
  for (const t of Object.values(store.schema().types))
    if (keys.has(t.key))
      for (const f of t.fields) if (!f.archived && !out.has(f.key)) out.set(f.key, f);
  return out;
}

/**
 * A result as he reads it: its fields by their name and type where a collection of the automation has them, an option by
 * its name and a record by its title, with the label of each title it says. A value that is neither stays as it is.
 */
export function inHisWords(
  store: UserStore,
  doc: Automation | undefined,
  content: ShownContent,
): { content: ShownContent; labels: Label[] } {
  const labels: Label[] = [];
  if (content.as === "text") return { content, labels };
  const fields = fieldsOf(store, doc);
  const field = (f: ShownField): ShownField => {
    const own = fields.get(f.key);
    if (own) return { ...f, name: own.name, type: own.type };
    if (f.key === "count") return { ...f, measure: "count" };
    const [, measure, of] = MEASURED.exec(f.key) ?? [];
    const measured = of === undefined ? undefined : fields.get(of);
    return measure && measured ? { ...f, measure, name: measured.name, type: measured.type } : f;
  };
  const types = store.schema().types;
  let options: Map<string, string> | undefined;
  const one = (v: string): string => {
    options ??= new Map(
      Object.values(types).flatMap((t) =>
        t.fields.flatMap((f) => (f.options ?? []).map((o): [string, string] => [o.id, o.name])),
      ),
    );
    const option = options.get(v);
    if (option !== undefined) return option;
    const title = titled(store, types, v);
    if (!title) return v;
    if (title.label) labels.push(title.label);
    return title.text;
  };
  const cell = <C extends ShownCell>(v: C): C =>
    typeof v === "string" ? (v.split(", ").map(one).join(", ") as C) : v;
  if (content.as === "number")
    return { content: { ...content, ...(content.of ? { of: field(content.of) } : {}) }, labels };
  if (content.as === "table")
    return {
      content: {
        ...content,
        columns: content.columns.map(field),
        rows: content.rows.map((r) => r.map(cell)),
      },
      labels,
    };
  return {
    content: {
      ...content,
      points: content.points.map((p) => ({ ...p, label: cell(p.label) })),
      ...(content.label ? { label: field(content.label) } : {}),
      ...(content.value ? { value: field(content.value) } : {}),
    },
    labels,
  };
}

/** A record's id: the only text looked for in his store. */
const RECORD = /^e_[0-9a-z]{10,40}$/;
/** A record's title and its label, when `id` is one of his that is not in the trash. */
export function titled(
  store: UserStore,
  types: Readonly<Record<string, TypeDef>>,
  id: string,
): { text: string; label: Label | undefined } | null {
  if (!RECORD.test(id)) return null;
  const e = store.get(id);
  if (!e || e.entity.deleted !== undefined) return null;
  const f = types[e.entity.type]?.titleField;
  const v = f ? e.entity.values[f] : undefined;
  return f && typeof v === "string" ? { text: v, label: e.labels[f] } : null;
}

/** A page's results, for the app to paint over its blocks, with the names of the automations that gave them. */
export function shownOn(
  store: UserStore,
  page: string,
): { shown: BlockShown[]; names: Record<string, string> } {
  const blocks = new Map((pageTargets(store, page) ?? []).map((b) => [b.id, b.as]));
  const rows = store.journal.pageShown(page).flatMap((r) => {
    const content = JSON.parse(r.content) as ShownContent;
    // One whose block went, or shows something else now, is not painted.
    return blocks.get(r.block) === content.as ? [{ r, content }] : [];
  });
  const names: Record<string, string> = {};
  for (const { r } of rows) {
    const a = store.journal.automation(r.automation);
    if (a && !a.deleted)
      names[r.automation] = store.journal.automationDraft(r.automation)?.name ?? "";
  }
  return {
    shown: rows.map(({ r, content }) => ({
      block: r.block,
      content,
      at: r.at,
      automation: r.automation,
      run: r.run,
      ...(r.held ? { values: JSON.parse(r.held) as Record<string, string | number> } : {}),
    })),
    names,
  };
}

// ---------------------------------------------------------------- which automations, and which buttons

/** An automation a page's button may start (AU-131), as the button's panel offers it. */
export interface Startable {
  id: string;
  name: string;
  enabled: boolean;
  /** «Campos que pide»: what the button fills. */
  inputs: { key: string; name: string; type: string }[];
  /** «Actúa sobre»: the blocks its published version shows something in (AU-132). */
  shows: { page: string; block: string }[];
  /** The controls it puts a value in. */
  sets: { page: string; block: string }[];
  /** What it does that a page starts by itself only with his word (`doesAlone`). */
  does: DoesAlone[];
}
/** A page's button that names an automation, or one of its events (AU-116). */
export type PageButton = PageStartView;

/** One of `Startable`, from the version that runs; null when a page cannot start it. */
export function startableOf(
  store: UserStore,
  id: string,
): (Startable & { trigger: string }) | null {
  const row = store.journal.automation(id);
  if (!row || row.deleted || row.published === null) return null;
  // Back on the flow of before (AU-228: one id, one engine): its button runs the flow.
  if (store.journal.flowConversion(id)?.state === "reverted") return null;
  const doc = publishedOf(store, id)?.automation;
  const trigger = doc && pageTrigger(doc);
  if (!doc || !trigger) return null;
  return {
    id,
    name: doc.name,
    enabled: row.enabled,
    trigger: trigger.id,
    inputs: inputsOf(trigger.params.fields as Cell | undefined),
    shows: doc.steps.flatMap((s) => (s.settings?.off ? [] : (targetOf(s) ?? []))),
    sets: doc.steps.flatMap((s) => {
      const { [CONTROL_PARAMS.page]: page, [CONTROL_PARAMS.control]: block } = s.params;
      return s.type === PAGE_SET_TYPE &&
        !s.settings?.off &&
        typeof page === "string" &&
        typeof block === "string"
        ? [{ page, block }]
        : [];
    }),
    does: doesAlone(doc, { collectionNamed: collectionNamed(store) }),
  };
}
const inputsOf = (v: Cell | undefined): Startable["inputs"] =>
  (Array.isArray(v) ? v : []).flatMap((f) => {
    const o = f as Record<string, unknown>;
    return typeof o.key === "string"
      ? [{ key: o.key, name: String(o.name ?? ""), type: String(o.type ?? "text") }]
      : [];
  });

const buttons = new WeakMap<UserStore, { version: number; of: Map<string, PageButton[]> }>();
/** What of his pages starts each automation, by its id: read once per version of the store (A-15). */
export function pageButtons(store: UserStore): ReadonlyMap<string, PageButton[]> {
  const version = store.version();
  const had = buttons.get(store);
  if (had?.version === version) return had.of;
  const of = new Map<string, PageButton[]>();
  for (const { id } of listPages(store)) {
    const p = getPage(store, id);
    if (!p) continue;
    const add = (flow: string, b: Omit<PageButton, "page" | "title">) =>
      of.set(flow, [...(of.get(flow) ?? []), { page: id, title: p.title, ...b }]);
    for (const b of p.spec.blocks)
      if (b.type === "action" && buttonDoes(b) === "flow" && b.flow)
        add(b.flow, { block: b.id, button: b.label });
    for (const { event, control, start } of pageEventsOf(p.spec))
      add(start.flow, { block: control?.id ?? "", button: control?.name ?? "", event });
  }
  buttons.set(store, { version, of });
  return of;
}

/** What the app needs to connect a page and the automations: those a button may start, and the buttons of each. */
export function pagesAndAutomations(store: UserStore): {
  startable: Startable[];
  buttons: Record<string, PageButton[]>;
  /** Every automation that runs, as the others may call it: with it, this server knows F18's steps (AU-112). */
  callable: Callable[];
  /** This server starts automations as a control changes and as a page opens: an app offers it only then. */
  events: true;
} {
  return {
    events: true,
    callable: callables(store),
    startable: store.journal
      .automations()
      .flatMap((a) => {
        const s = startableOf(store, a.id);
        if (!s) return [];
        const { trigger: _t, ...rest } = s;
        return [rest];
      })
      .sort((a, b) => a.name.localeCompare(b.name, "es")),
    buttons: Object.fromEntries(pageButtons(store)),
  };
}
