/**
 * The user's pages and the automations (docs/automatizaciones.md §5.11, phase F17), on the server:
 *
 * - **What a page starts** (AU-111, AU-131), by a button, by a control as it changes or as it opens: `startable`, the
 *   published automations whose «Disparado por el usuario» is open to pages; `PageStart`, what a run started by one keeps of it (the page, the button, what the controls
 *   held and the label of what it passed), so a retry and a run that waited go on with that label, never the hand's.
 * - **What a step shows in a block** (AU-134): the engine's port over the saved pages (`pagesPort`), which keeps the last
 *   result of each block beside its page (`store.journal.showInPage`) with its values said as he sees them: an
 *   option's name, a record's title, a field's name and type.
 * - **Which buttons of which pages start each automation** (AU-116, AU-133), and which blocks take their data from it
 *   (AU-135): `pageButtons` and `fedBlocks`, read from the pages and never written down, once per version of the store.
 */

import { closedNow } from "@boni/agent";
import {
  type Automation,
  type BlockShow,
  type Cell,
  type DoesAlone,
  doesAlone,
  type FieldLabel,
  type HeldValue,
  onlyReads,
  type PageDoes,
  type PagesPort,
  type PageTarget,
  pageActsOf,
  pageTrigger,
  ROW_FIELD,
} from "@boni/automations";
import { type FieldDef, join, type Label } from "@boni/entities";
import { reaches, type UserStore } from "@boni/store";
import {
  type BlockShown,
  feedOf,
  type OwnUse,
  ownViewOf,
  type PageEventKind,
  pageUsesOf,
  type ShownCell,
  type ShownContent,
  type ShownField,
  shownAs,
  takesResult,
} from "@boni/views";
import { getPage, listPages } from "../pages.ts";
import { SITUATIONS, situationNames } from "../situations.ts";
import { mailHooksOf } from "./boni.ts";
import { type Callable, callables } from "./calls.ts";
import { closedLabel } from "./closed.ts";
import { collectionNamed } from "./collections.ts";
import { controlsPort } from "./controls.ts";
import { publishedOf } from "./published.ts";
import { titled } from "./titled.ts";
import { entering, leaving } from "./words.ts";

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

/**
 * The blocks of a page that take a result, as it is now; undefined when it is not there (or is in the trash). One that takes
 * its data from an automation takes none from a step (AU-135).
 */
export const pageTargets = (store: UserStore, page: string): PageTarget[] | undefined =>
  getPage(store, page)?.spec.blocks.flatMap((b) => {
    const as = takesResult(b);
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
  /** The automation and those that called it (DT-22). */
  actors: readonly string[] = [],
): PagesPort {
  const mayRead = (type: string) => reaches(store.access.granted(actors, type), "read");
  return {
    controls: controlsPort(
      store,
      run ? pageStartOf(store, run) : null,
      device,
      mayRead,
      entering(store, id),
    ),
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
        label: JSON.stringify(leaving(store)(join(s.label, ...said.labels))),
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

/** The run of a result that came from none: what an automation fed a block (pageFeed.ts, AU-135). */
export const FED = "";

/** A page's results, for the app to paint over its blocks, with the names of the automations that gave them. */
export function shownOn(
  store: UserStore,
  page: string,
): { shown: BlockShown[]; names: Record<string, string> } {
  const blocks = new Map((getPage(store, page)?.spec.blocks ?? []).map((b) => [b.id, b]));
  const rows = store.journal.pageShown(page).flatMap((r) => {
    const content = JSON.parse(r.content) as ShownContent;
    const b = blocks.get(r.block);
    // One whose block went, or shows something else now, is not painted; nor what a step showed in a block that takes its
    // data from an automation since, or what another automation, or that one before it was let go, fed it.
    const mine = b && (r.run === FED ? feedOf(b)?.flow === r.automation : !feedOf(b));
    return mine && shownAs(b) === content.as ? [{ r, content }] : [];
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
  inputs: { key: string; name: string; type: string; collection?: string }[];
  /** «Actúa sobre»: the blocks its published version shows something in (AU-132). */
  shows: { page: string; block: string }[];
  /** The controls it puts a value in. */
  sets: { page: string; block: string }[];
  /** What it does that a page starts by itself only with his word (`doesAlone`). */
  does: DoesAlone[];
  /** The pages it opens. */
  opens: string[];
  /** It only reads: a block may take its data from it (AU-135). */
  feeds: boolean;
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
  const doc = publishedOf(store, id)?.automation;
  const trigger = doc && pageTrigger(doc);
  if (!doc || !trigger) return null;
  const acts = pageActsOf(doc);
  const at = (does: PageDoes) =>
    acts.flatMap(({ does: d, page, block }) => (d === does && block ? [{ page, block }] : []));
  return {
    id,
    name: doc.name,
    enabled: row.enabled,
    trigger: trigger.id,
    inputs: inputsOf(trigger.params.fields as Cell | undefined),
    shows: at("shows"),
    sets: at("sets"),
    does: doesAlone(doc, { collectionNamed: collectionNamed(store) }),
    opens: [...new Set(acts.flatMap((a) => (a.does === "opens" ? [a.page] : [])))],
    feeds: onlyReads(doc, { collectionNamed: collectionNamed(store) }),
  };
}
/** «Campos que pide» of a «Disparado por el usuario». */
export const inputsOf = (v: Cell | undefined): Startable["inputs"] =>
  (Array.isArray(v) ? v : []).flatMap((f) => {
    const o = f as Record<string, unknown>;
    return typeof o.key === "string"
      ? [
          {
            key: o.key,
            name: String(o.name ?? ""),
            type: String(o.type ?? "text"),
            ...(o.type === ROW_FIELD ? { collection: String(o.collection ?? "") } : {}),
          },
        ]
      : [];
  });

/** A block that takes its data from an automation (AU-135). */
export type FedBlock = Pick<PageStartView, "page" | "title" | "block">;
interface Uses {
  buttons: Map<string, PageButton[]>;
  feeds: Map<string, FedBlock[]>;
}
const uses = new WeakMap<UserStore, Uses & { version: number }>();
/** How the button of a view of his own (docs/vistas.md §5) that starts `flow` in a page's table is called. */
export function labelIn(store: UserStore, own: OwnUse | undefined, flow: string): string {
  const spec = ownViewOf(own && store.get(own.view)?.entity.values.f_spec);
  const pieces = spec?.pieces.flatMap((p) => (p.type === "row" ? p.pieces : [p])) ?? [];
  const its = pieces.find((p) => p.type === "button" && "run" in p && own?.slots[p.run] === flow);
  return its?.type === "button" ? its.label : "";
}
/** What of his pages uses each automation, by its id: read once per version of the store (A-15). */
function pageUses(store: UserStore): Uses {
  const version = store.version();
  const had = uses.get(store);
  if (had?.version === version) return had;
  const of = new Map<string, PageButton[]>();
  const feeds = new Map<string, FedBlock[]>();
  for (const { id } of listPages(store)) {
    const p = getPage(store, id);
    if (!p) continue;
    for (const { how, flow, block: b } of pageUsesOf(p.spec)) {
      // Kept for a slot that the drawing has no more: nothing there starts it.
      if (b?.type === "database" && how === "button" && !labelIn(store, b.view.own, flow)) continue;
      const at = { page: id, title: p.title, block: b?.id ?? "" };
      if (how === "feed") feeds.set(flow, [...(feeds.get(flow) ?? []), at]);
      // Its chat says itself where the automation is: the page it names (AU-137).
      else if (how !== "chat")
        of.set(flow, [
          ...(of.get(flow) ?? []),
          {
            ...at,
            button:
              b?.type === "action"
                ? b.label
                : b?.type === "control"
                  ? b.name
                  : b?.type === "database"
                    ? labelIn(store, b.view.own, flow)
                    : "",
            ...(how === "button" ? {} : { event: how }),
          },
        ]);
    }
  }
  const now = { version, buttons: of, feeds };
  uses.set(store, now);
  return now;
}
/** What of his pages starts each automation, by its id. */
export const pageButtons = (store: UserStore): ReadonlyMap<string, PageButton[]> =>
  pageUses(store).buttons;
/** The blocks of his pages that take their data from each automation, by its id. */
export const fedBlocks = (store: UserStore): ReadonlyMap<string, FedBlock[]> =>
  pageUses(store).feeds;

/**
 * What this server knows of pages and automations beside the first of it: an app offers each only when it is here, so it
 * goes on working with the server of before (F17's third part). `assistant`: «El asistente» of «La pueden iniciar» (AU-142);
 * `web`: «Consultar una web» (IN-01); `web-page`: that it can read a page's text (D-165). `calls`: «Llamada» in the «Por
 * dónde» of a «Preguntar»; `situations`: «Cuando empieza o acaba una situación» (D-127).
 */
export const KNOWS = [
  "rows",
  "feeds",
  "open",
  "names",
  "assistant",
  "changes",
  "web",
  "web-page",
  "calls",
] as const;
/** On a personal device, also this: only there he allows a web's address (IN-07). */
export const ALLOWS_WEB = "web-allow";
/** And this: the keys a web is asked with, and «Ajustes → Conexiones» (D-183). */
export const WEB_KEYS_HERE = "web-keys";

/** With a mailbox, also this: «Llega un correo» and «Preparar respuesta» are of nobody who receives no mail (IN-25). */
export const HAS_MAIL = "mail";

/** What the app needs to connect a page and the automations: those a button may start, and the buttons of each. */
export function pagesAndAutomations(
  store: UserStore,
  personal = false,
): {
  startable: Startable[];
  buttons: Record<string, PageButton[]>;
  /** Every automation that runs, as the others may call it: with it, this server knows F18's steps (AU-112). */
  callable: Callable[];
  /** His situations, that a trigger may wait for (D-127). */
  situations: { id: string; name: string }[] | null;
  /** This server starts automations as a control changes and as a page opens: an app offers it only then. */
  events: true;
  knows: readonly string[];
  /** The blocks that take their data from each automation. */
  feeds: Record<string, FedBlock[]>;
} {
  return {
    events: true,
    callable: callables(store),
    // Their names say what he does: only on a device of his own.
    situations: personal && SITUATIONS.on ? situationNames(store) : null,
    knows: [
      ...KNOWS,
      ...(SITUATIONS.on ? ["situations"] : []),
      ...(personal ? [ALLOWS_WEB, WEB_KEYS_HERE] : []),
      ...(mailHooksOf(store) ? [HAS_MAIL] : []),
    ],
    feeds: Object.fromEntries(fedBlocks(store)),
    startable: store.journal
      .automations()
      .flatMap((a) => startableOf(store, a.id) ?? [])
      .sort((a, b) => a.name.localeCompare(b.name, "es")),
    buttons: Object.fromEntries(pageButtons(store)),
  };
}
