/**
 * What the automations of an account are to each other (docs/automatizaciones.md §5.9, phase F18), read from the versions
 * that run and never written down:
 *
 * - **Which one may call which** (AU-112): `calledShape`, for publishing and for a run, and `callables`, for the app. A
 *   version is parsed once, and again only when another one is published (A-15).
 * - **What a called run keeps of its caller** (`CallStart`), so it goes on after a wait with the labels it was given. Its
 *   id is its caller's, a dot and its number: a run and all it called are one range of the store.
 * - **What the failure of one starts** (AU-118): `startedByFailure`, the «Falla una automatización» that hear a run.
 * - **What each one hears of the collections** (AU-113, AU-117): `watchesOf`; and `chainOfRun`, the automations a change a
 *   run made comes through, by what each start of the chain kept. Changes.ts starts them.
 */
import {
  type Arrow,
  type Automation,
  askedFields,
  CALL_LIMITS,
  type Call,
  type CalledShape,
  type CallPort,
  type ChangeOn,
  callFault,
  callsOf,
  callTrigger,
  chainOf,
  FAILURE_PARAMS,
  FAILURE_TYPE,
  type FieldLabel,
  fieldFits,
  mayWait,
  openedBy,
  type PageAct,
  pageActsOf,
  parseAutomation,
  RETURN_TYPE,
  ROW_FIELD,
  type Row,
  readOutside,
  returnedRows,
  type Step,
  type StepRecord,
  startersOf,
  type Watch,
  watchOf,
} from "@boni/automations";
import type { Label } from "@boni/entities";
import { type AutomationRunRow, reaches, type UserStore } from "@boni/store";
import { takenFrom } from "../clashes.ts";
import { isRowOf } from "./collections.ts";
import { publishedOf } from "./published.ts";
import { entering, rowLabelled } from "./words.ts";

// ---------------------------------------------------------------- a run and its caller

/** The run that called this one, or null: `r_x.2.1` was called by `r_x.2`. */
export const callerOf = (run: string): string | null => {
  const dot = run.lastIndexOf(".");
  return dot < 0 ? null : run.slice(0, dot);
};
/** The run at the start of the chain this one is in: itself when nothing called it. */
export const firstOf = (run: string): string => run.split(".")[0] as string;

/** An automation among the actors (DT-19). */
export const actorOfAutomation = (id: string): string => `automation:${id}`;
/** Whether these may read the record `id`, by what the owner lets them in its collection (DT-21) and in the part of it that it is of (§6.6); one not there, yes. */
export function mayRead(store: UserStore, actors: readonly string[], id: string): boolean {
  const type = store.typesOf([id]).get(id);
  if (!type) return true;
  return (
    reaches(store.access.granted(actors, type), "read") &&
    store.access
      .limits(actors, type)
      ?.record(store.get(id, { body: false })?.entity ?? { values: {} }) !== "none"
  );
}
/** Those that called a run, the nearest first: it does no more than the least of them may (DT-21). */
export function callersOfRun(store: UserStore, run: string): string[] {
  const out: string[] = [];
  for (let at = callerOf(run); at !== null; at = callerOf(at)) {
    const r = store.journal.automationRun(at);
    if (r) out.push(actorOfAutomation(r.automation));
  }
  return out;
}

/** What a called run keeps of who called it (`automation_runs.page`, as `{ call }`). */
export interface CallStart {
  automation: string;
  /** The caller's name as it called, for «Ejecuciones». */
  name: string;
  run: string;
  step: string;
  /** The labels of what it was given, and of what decided the call. */
  label: Label;
  fields: Record<string, FieldLabel>;
  path: Label | null;
  /** The caller had read something from outside that it had not kept yet (D-180, `Call.outside`). */
  outside?: true;
  /**
   * Its chain began with a message of a page's chat, or has an answer said to a locked phone (D-127): everything it
   * writes asks, as there (A-46).
   */
  chat?: true;
}
/**
 * What a run the assistant started keeps of the turn that asked for it (`{ turn }`, AU-142): its run, for its answer and
 * its questions to go there, and the labels of what it was given and of what decided it, which are never raised to his hand.
 */
export interface TurnStart {
  run: string;
  label: Label;
  fields: Record<string, FieldLabel>;
  path: Label | null;
  /** The version his card was about, which is the one he said yes to: no other runs. */
  version?: number;
}
/** What a run of «Falla una automatización» keeps of the one that failed (`{ failed }`). */
export interface FailedStart {
  automation: string;
  name: string;
  run: string;
}

/**
 * What a run started by a change keeps of it (`{ change }`): which row, what happened to it and the change each field was
 * first changed in, so its row is read from the store as its turn comes and no value is kept here.
 */
export interface ChangeStart {
  collection: string;
  /** The collection's name as it started, for «Ejecuciones». */
  name: string;
  row: string;
  what: ChangeOn | "file";
  /** The first change of each field that counted, by the field's id: what it held before is read there. */
  was: Record<string, number>;
  /** The fields that decided that it starts, by id: their labels are its path's (AU-164). */
  decided: string[];
  /** The automations the change comes through, the first one first (D-04). */
  chain: string[];
  /** One of them was started by the failure of another: no failure of this one is heard (AU-118). */
  afterFailure?: true;
  /** The runs that made those changes, for who asks whether something from outside had a say in it (D-180). */
  runs?: string[];
  /** One of them was made neither by his hand nor by an automation: an assistant, the chat's model, somebody else. */
  others?: true;
}

const partOf = <T>(text: string | null | undefined, key: string): T | null => {
  if (!text) return null;
  try {
    return ((JSON.parse(text) as Record<string, unknown>)[key] as T | undefined) ?? null;
  } catch {
    return null;
  }
};
export const callStartOf = (r: Pick<AutomationRunRow, "page"> | null): CallStart | null =>
  partOf<CallStart>(r?.page, "call");
export const turnStartOf = (r: Pick<AutomationRunRow, "page"> | null): TurnStart | null =>
  partOf<TurnStart>(r?.page, "turn");
export const failedStartOf = (r: Pick<AutomationRunRow, "page"> | null): FailedStart | null =>
  partOf<FailedStart>(r?.page, "failed");
export const changeStartOf = (r: Pick<AutomationRunRow, "page"> | null): ChangeStart | null =>
  partOf<ChangeStart>(r?.page, "change");

/** What a line of rows left out keeps of them (`{ left }`, runs.ts `keepMissed`): a failure heard goes on with it. */
const leftOf = (r: AutomationRunRow) =>
  partOf<Pick<ChangeStart, "chain" | "afterFailure">>(r.page, "left");

/** The automations a change made by a run comes through, that run's last; none for one his hand made. */
export function chainOfRun(
  store: UserStore,
  run: string | null,
): Pick<ChangeStart, "chain" | "afterFailure"> {
  const chain: string[] = [];
  let afterFailure = false;
  const through = (id: string | null) => {
    const r = id === null ? null : store.journal.automationRun(id);
    if (!r) return;
    const change = changeStartOf(r) ?? leftOf(r);
    const failed = failedStartOf(r);
    if (change) chain.push(...change.chain);
    if (change?.afterFailure || failed) afterFailure = true;
    // Its caller is by its id; the run whose failure started it, by what it kept.
    through(callerOf(r.id) ?? failed?.run ?? null);
    chain.push(r.automation);
  };
  // Accepted in the Bandeja, a value of an automation that did not stay goes on being that one's (DT-16).
  through(run && (takenFrom(store, run) ?? run));
  return { chain: [...new Set(chain)], ...(afterFailure ? { afterFailure } : {}) };
}

// ---------------------------------------------------------------- what each one is to the others

/** One published version, as the others see it. */
export interface Version {
  n: number;
  name: string;
  open: boolean;
  fields: { key: string; name: string; type: string }[];
  calls: string[];
  doc: Pick<Automation, "steps" | "arrows">;
  /** Its «Falla una automatización»: the trigger, and the ones it hears; null for any. */
  hears: { step: string; of: ReadonlySet<string> | null }[];
  /** What it hears of the collections (AU-113, AU-117). */
  watches: Watch[];
  /** What may start it (AU-139) and what of his pages it acts on: read once a version, as the list is asked often (A-15). */
  starters: ReturnType<typeof startersOf>;
  acts: PageAct[];
}
const versions = new WeakMap<UserStore, Map<string, Version>>();

const namesOf = (trigger: Automation["steps"][number] | undefined) => {
  const list = Array.isArray(trigger?.params.fields) ? trigger.params.fields : [];
  return new Map(
    list.map((f) => {
      const o = f as Record<string, unknown>;
      return [o.key, typeof o.name === "string" ? o.name : ""];
    }),
  );
};

/** «Campos que pide» of a trigger, each with the name he gave it. */
export const namedFields = (
  trigger: Automation["steps"][number] | undefined,
): Callable["fields"] => {
  const names = namesOf(trigger);
  return askedFields(trigger).map((f) => ({ ...f, name: names.get(f.key) ?? "" }));
};

/** The automations a «Falla una automatización» hears, or null for any (AU-118). */
export function hearsOf(trigger: Step): ReadonlySet<string> | null {
  if (trigger.params[FAILURE_PARAMS.which] !== "some") return null;
  const list = trigger.params[FAILURE_PARAMS.automations];
  return new Set(
    (Array.isArray(list) ? list : []).flatMap((x) => {
      const id = (x as { automation?: unknown } | null)?.automation;
      return typeof id === "string" ? [id] : [];
    }),
  );
}

/** The version that runs of every automation that has one, by id. */
export function published(store: UserStore): ReadonlyMap<string, Version> {
  const had = versions.get(store) ?? new Map<string, Version>();
  const now = new Map<string, Version>();
  for (const a of store.journal.automations()) {
    if (a.published === null) continue;
    const kept = had.get(a.id);
    if (kept?.n === a.published) {
      now.set(a.id, kept);
      continue;
    }
    const doc = publishedOf(store, a.id)?.automation;
    if (!doc) continue;
    const trigger = callTrigger(doc);
    now.set(a.id, {
      n: a.published,
      name: doc.name,
      open: !!trigger,
      fields: namedFields(trigger),
      calls: callsOf(doc),
      doc: { steps: doc.steps, arrows: doc.arrows },
      hears: doc.steps.flatMap((s) =>
        s.type === FAILURE_TYPE ? [{ step: s.id, of: hearsOf(s) }] : [],
      ),
      watches: doc.steps.flatMap((s) => watchOf(s) ?? []),
      starters: startersOf(doc),
      acts: pageActsOf(doc),
    });
  }
  versions.set(store, now);
  return now;
}

/** Each published automation as the others see it: its steps, what it calls and hears, and whether it is on. */
export function runningOnes(
  store: UserStore,
): Map<
  string,
  { name: string; on: boolean; steps: Step[]; arrows: Arrow[]; calls: string[]; watches: Watch[] }
> {
  const all = published(store);
  return new Map(
    store.journal.automations().flatMap((a) => {
      const v = all.get(a.id);
      if (!v) return [];
      const { name, calls, watches } = v;
      const { steps, arrows } = v.doc;
      return [[a.id, { name, on: a.enabled, steps, arrows, calls, watches }] as const];
    }),
  );
}

/** What the automations that are on hear of the collections, and since when (changes.ts). */
export function watchesOf(
  store: UserStore,
): { automation: string; name: string; since: number; watch: Watch }[] {
  const all = published(store);
  return store.journal
    .automations()
    .filter((a) => a.enabled)
    .flatMap((a) =>
      (all.get(a.id)?.watches ?? []).map((watch) => ({
        automation: a.id,
        name: all.get(a.id)?.name ?? "",
        since: a.since ?? 0,
        watch,
      })),
    );
}

/** Whether a run of `id` may be left waiting, by its own steps or by one it calls. */
function waits(
  all: ReadonlyMap<string, Version>,
  id: string,
  seen: readonly string[] = [],
): boolean {
  const v = all.get(id);
  return !!v && !seen.includes(id) && mayWait(v.doc, (to) => waits(all, to, [...seen, id]));
}

/** Whether a run of `doc` may open a page (AU-134), by a step of its own or of one it calls. */
export function mayOpenPage(store: UserStore, doc: Pick<Automation, "steps">): boolean {
  const all = published(store);
  const seen = new Set<string>();
  const opens = (a: Pick<Automation, "steps">): boolean =>
    a.steps.some((s) => !s.settings?.off && openedBy(s) !== null) ||
    callsOf(a).some((id) => {
      const v = seen.has(id) ? undefined : all.get(id);
      seen.add(id);
      return !!v && opens(v.doc);
    });
  return opens(doc);
}

/** What `to` is to `from`, by the versions that run; undefined when there is no automation with that id. */
export function calledShape(store: UserStore, from: string, to: string): CalledShape | undefined {
  const row = store.journal.automation(to);
  if (!row || row.deleted) return undefined;
  const all = published(store);
  const v = all.get(to);
  return {
    published: !!v,
    open: !!v?.open,
    fields: v?.fields ?? [],
    waits: waits(all, to),
    chain: chainOf(from, to, new Map([...all].map(([id, x]) => [id, x.calls]))),
  };
}

/** An automation as the others' panels need it: whether it may be called, what it asks for and what it calls. */
export interface Callable {
  id: string;
  name: string;
  enabled: boolean;
  open: boolean;
  fields: { key: string; name: string; type: string; collection?: string }[];
  /** Its run may wait. */
  waits: boolean;
  calls: string[];
}
/** Every automation with a version that runs, by its name. */
export function callables(store: UserStore): Callable[] {
  const all = published(store);
  const rows = new Map(store.journal.automations().map((a) => [a.id, a]));
  return [...all]
    .map(([id, v]) => ({
      id,
      name: rows.get(id)?.name || v.name,
      enabled: !!rows.get(id)?.enabled,
      open: v.open,
      fields: v.fields,
      waits: waits(all, id),
      calls: v.calls,
    }))
    .sort((a, b) => a.name.localeCompare(b.name, "es"));
}

/** The published automations that call each, by the called one's id and in their names' order (AU-116). */
function callersWith<T>(store: UserStore, of: (a: Callable) => T): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const a of callables(store))
    for (const to of a.calls) out.set(to, [...(out.get(to) ?? []), of(a)]);
  return out;
}
/** Their names, as «Se inicia» says them. */
export const callersOf = (store: UserStore): Map<string, string[]> =>
  callersWith(store, (a) => a.name);
/** Their ids (starts.ts, AU-139). */
export const callersByAutomation = (store: UserStore): Map<string, string[]> =>
  callersWith(store, (a) => a.id);

// ---------------------------------------------------------------- a call

/**
 * What a call runs: the version of the other one that runs now, by its «Disparado por el usuario» open to automations.
 * What publishing refused is looked at again, as anything may have changed since: gone, off, closed to others, a chain
 * that comes back or passes its depth (`chain`: the automations it comes through, the caller first), and fields it no
 * longer asks for. It throws what the step says.
 */
export function calledNow(
  store: UserStore,
  chain: readonly string[],
  c: Call,
): { version: NonNullable<ReturnType<typeof publishedOf>>; trigger: string } {
  if (chain.length >= CALL_LIMITS.depth || chain.includes(c.automation))
    throw callFault("call.chain");
  const row = store.journal.automation(c.automation);
  const version = publishedOf(store, c.automation);
  if (!row || !version) throw callFault("call.gone");
  if (!row.enabled) throw callFault("call.off");
  const trigger = callTrigger(version.automation);
  if (!trigger) throw callFault("call.closed");
  const asks = new Map(askedFields(trigger).map((f) => [f.key, f]));
  for (const [key, value] of Object.entries(c.fields.json)) {
    const f = asks.get(key);
    // A row of his goes by its id (AU-138): one of the collection the field asks for, still there.
    const noRow =
      f?.type === ROW_FIELD && typeof value === "string" && !isRowOf(store, value, f.collection);
    if (!f || !fieldFits(f.type, value) || noRow) throw callFault("call.fields", { field: key });
  }
  return { version, trigger: trigger.id };
}

/**
 * Whether a run that failed, or one it called, left something done: saved or proposed, a notice sent or a question
 * asked. «Reintentos» of the step that called it does not make that call again (AU-112).
 */
export function didSomething(store: UserStore, run: string): boolean {
  const whole = [run, ...store.journal.automationRunsInside(run).map((r) => r.id)];
  return (
    store.runUndoable(whole) ||
    whole.some(
      (id) =>
        !!store.journal.automationRun(id)?.proposal ||
        store.journal.automationRunSteps(id).some((s) => {
          const r = JSON.parse(s.record) as Partial<StepRecord>;
          return !!r.ask || !!r.notices?.notices.length || !!r.situationSet?.set;
        }),
    )
  );
}

/** A caller looks at a call that waits this long after what it waits for, so that one goes on first. */
const AFTER = 60_000;

/**
 * How a called run stands, for `caller`, the automation that called it: the rows of its «Devolver» read back from what it
 * kept. They leave that run: what a package's words made in it is from outside for one of his (words.ts).
 */
export function answerOf(
  store: UserStore,
  caller: string,
  run: string,
  now: number,
): ReturnType<CallPort["answer"]> {
  const r = store.journal.automationRun(run);
  if (!r) throw callFault("call.gone");
  if (r.state === "done") {
    const v = r.version === null ? null : store.journal.automationVersion(r.automation, r.version);
    if (!v) throw callFault("call.gone");
    const kept = store.journal.automationRunSteps(run);
    const doc = parseAutomation(JSON.parse(v.doc));
    const steps: Record<string, Pick<StepRecord, "out">> = {};
    const returns = new Set(returning(doc));
    for (const s of kept) {
      if (!returns.has(s.step)) continue;
      const out = (JSON.parse(s.record) as { out: Record<string, number> }).out;
      steps[s.step] = {
        out: Object.fromEntries(
          Object.entries(out).map(([name, n]) => [
            name,
            store.journal.automationRunRows(run, s.step, name, 0, n) as Row[],
          ]),
        ),
      };
    }
    const enters = entering(store, caller);
    const back = returnedRows(doc, { order: kept.map((s) => s.step), steps });
    const rows = back && back.map((x) => rowLabelled(x, enters));
    return Promise.resolve({ kind: "done", run, rows });
  }
  if (r.state === "waiting" || r.state === "running" || r.state === "queued") {
    const until = store.journal.automationWait(run)?.until ?? 0;
    return Promise.resolve({ kind: "waiting", run, until: Math.max(until, now) + AFTER });
  }
  throw callFault(r.state === "cancelled" ? "call.cancelled" : "call.failed", { run });
}
/**
 * Whether a run had read something from outside (D-180), by the rows of its steps; `way`: or a model, or a shared device,
 * decided the way of any of them.
 */
export function ranOutside(store: UserStore, run: string, way: boolean): boolean {
  return store.journal.automationRunSteps(run).some((s) => {
    const r = JSON.parse(s.record) as Omit<StepRecord, "out"> & { out: Record<string, number> };
    const out = Object.fromEntries(
      Object.entries(r.out).map(([name, n]) => [
        name,
        store.journal.automationRunRows(run, s.step, name, 0, n) as Row[],
      ]),
    );
    return readOutside({ [s.step]: { ...r, out } }, null, way);
  });
}
const returning = (doc: Pick<Automation, "steps">) =>
  doc.steps.filter((s) => s.type === RETURN_TYPE).map((s) => s.id);

// ---------------------------------------------------------------- what a failure starts

/**
 * Whether the failure of `r` is one a «Falla una automatización» may hear (AU-118): `of`, its list, or null for any. None
 * hears a test, nor anything that comes from a run a failure started, repeated by his hand or not, nor by what it wrote
 * (AU-113): a failure makes no chain. A called run is heard by the ones whose list names its automation; «Todas» hears
 * its caller, if that fails with it, and so one failure is told once.
 */
export function mayHear(
  store: UserStore,
  r: AutomationRunRow,
  of: ReadonlySet<string> | null,
): boolean {
  if (r.test || !(of ? of.has(r.automation) : callerOf(r.id) === null)) return false;
  for (let at: AutomationRunRow | null = r; at; ) {
    const first: AutomationRunRow | null = store.journal.automationRun(firstOf(at.id));
    if (
      [at, first].some(
        (x) =>
          x &&
          (x.startedBy === "failure" || (changeStartOf(x) ?? leftOf(x))?.afterFailure === true),
      )
    )
      return false;
    const before: string | null = first?.retryOf ?? at.retryOf;
    at = before ? store.journal.automationRun(before) : null;
  }
  return true;
}

/** The «Falla una automatización» a run that ended badly starts (AU-118). None hears its own failure. */
export function startedByFailure(
  store: UserStore,
  r: AutomationRunRow,
): { automation: string; trigger: string }[] {
  const out: { automation: string; trigger: string }[] = [];
  for (const [id, v] of published(store)) {
    if (id === r.automation || !v.hears.length || !store.journal.automation(id)?.enabled) continue;
    const step = v.hears.find((h) => mayHear(store, r, h.of));
    if (step) out.push({ automation: id, trigger: step.step });
  }
  return out;
}
