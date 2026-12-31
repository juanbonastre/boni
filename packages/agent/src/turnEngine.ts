/**
 * A turn of the conversation on the new engine (docs/automatizaciones.md AU-143, AU-230, F16): which plans of a turn run
 * there, the plan as the automation the engine runs (`planToAutomation`, `from: "turn"`), and what the agent hands the
 * server's port (`TurnEngine`) to run it with the turn's origin, counters, limits and record.
 *
 * The planner still writes a plan and `validatePlan` still checks it (A-01); this only changes who interprets it. A plan
 * runs here when the engine does what the old one did with it, act by act, and `decide` is asked the same: reads of
 * collections, rows created one by one (with their `why`), a row changed whose collection the translator traces from
 * its id or put in the trash, Boni's own reading actions, conditions (`when`) and answers anywhere in the plan, readers
 * (`TURN_READERS`, run by the agent inside the turn), questions with fixed options (`TURN_ASKS`: the engine waits inside
 * the turn, the card is the old engine's) and writes the policy confirms (a row put in the trash, a write past P11's
 * count: the engine waits inside the turn on the old engine's card), also for each item of a list walked, and lists
 * walked: the rows of a query just before, each its own unit with its own labels, by writes and by an answer said once
 * per item. A collection's rows are the old engine's records there (`plannerCollections`, AU-257), so a reader, a
 * question or an answer over them reads and paints what it did. Any other plan (a list made of something else walked, a
 * condition on a row by its place, a count, an answer the translator does not say) runs there step by step
 * (`turnBySteps`, AU-267), and the reason is one of a closed list (`TURN_STEPS`), never a text of the plan. No plan of
 * a turn keeps the old engine: a rehearsal runs the rest of its plan dry here too (AU-261), and a plan the engine
 * refuses also step by step stops the turn (AU-264).
 */
import {
  type Answers,
  AUTOMATION_LIMITS,
  type Automation,
  type BoniPort,
  type Confirms,
  type Execution,
  type Row,
  type RunReply,
} from "@boni/automations";
import type { Label } from "@boni/entities";
import type { Seen, UserStore } from "@boni/store";
import { planToAutomation, TURN_READER_INPUT, TURN_READERS } from "./convert.ts";
import { type AskControl, type Expr, MAX_EACH, type Plan, type Step } from "./plan.ts";
import type { Call, Decision, Limits, Origin, RunCounters } from "./policy.ts";
import { fieldByName, typeByKey } from "./schemaNames.ts";
import { readStore, type ToolRegistry } from "./tools.ts";
import { type TurnBySteps, turnBySteps } from "./turnSteps.ts";
import { deepLabel, type Val } from "./values.ts";

const WRITE_TOOLS = new Set(["entities.create", "entities.update", "entities.delete"]);

/**
 * The collection a saved row is in now, by its id (`ConvertInput.rowCollection`): one read of the store by its key, for
 * each id a plan types; null for one that is not there or is in the trash.
 */
export function rowCollectionIn(store: UserStore): (id: string) => string | null {
  return (id) => {
    const s = store.get(id);
    if (!s || s.entity.deleted !== undefined) return null;
    return store.schema().types[s.entity.type]?.key ?? null;
  };
}

/**
 * Whether a condition may cite a field of a collection's row on the new engine (`TurnRoute`, `Conversion.cited`): one
 * the old engine's record had, by the name the planner knows it by (`fieldByName`: shown, not archived), or its text
 * (`body`). The turn's rows are those records (AU-257), so any of them gives what it gave there.
 */
export function turnFieldIn(store: UserStore): (collection: string, name: string) => boolean {
  const ro = readStore(store);
  return (collection, name) => {
    try {
      const t = typeByKey(ro, collection);
      return name === "body" || name === "id" || name === "type" || !!fieldByName(t, name);
    } catch {
      return false;
    }
  };
}

/**
 * The questions a turn asks on the new engine (`ask` with these controls, AU-125's answers): the engine waits for the
 * answer inside the turn, and the card in the chat is the old engine's, painted from the question it waits on.
 */
export const TURN_ASKS: readonly AskControl[] = [
  "yesno",
  "choice",
  "several",
  "text",
  "number",
  "date",
];
/** How many rows `entities.query` finds when its limit is left out (tools.ts). */
const QUERY_LIMIT = 50;
/** The most options a question's card shows (the old engine's limit). */
const ASK_OPTIONS_MAX = 20;

/**
 * Why a turn's plan runs on the new engine step by step (`turnBySteps`, AU-267) and not as the translator says it: what
 * the translator's document would not do with the same labels or the same end. A closed list, said in the server's log
 * and its measures, never the plan's words.
 */
export const TURN_STEPS = [
  /**
   * A step that is not a call, a reply, a reader the agent runs inside the turn (`TURN_READERS`) or a question the
   * engine asks as before (`TURN_ASKS`): a reader whose parameters only code binds, a `classify` that may ask him when
   * the decider is unsure, a choice among a property's options, a file, options that are not a fixed list of texts, or
   * a rehearsal, which runs what comes after it dry.
   */
  "op",
  /**
   * A step with `each` or `zip` that does not walk the rows of a query just before it (`walks` in the translator), or
   * whose query may find more than the old engine walked (`MAX_EACH`, with its limit an expression or over it): a list
   * made of other values (ids a search found, a reader's answer, a field) gives each item the label of the whole list,
   * where the old engine gave each its own; a second list walked along (`zip`) has no step in the translator's table
   * yet; a question or a reader once per item, none; and past `MAX_EACH` items, or past the turn's step runs, the old
   * engine stops the turn where the new one would go on.
   */
  "flow",
  /**
   * A step under a condition (`when`) after a call that reads rows, whose condition cites a row by its place
   * (`$q[1].importe`, `$q[0]` whole, `$q[0].importe` beside something else) or a field the planner does not see. The
   * engine works a condition out on a row of its own (AU-258), in the box, which labels it with the worst label of every
   * row of each step it cites (AU-169, `box.ts` `fieldsOf`); the old engine took only the label of the row it cites. A
   * condition that cites only fields of the first row a query found (`$q[0].importe`, any field the planner sees:
   * `turnFieldIn`) has each copied onto that row with its own label (task 183); one over a whole list (a count, the
   * list itself) is labelled with every row on both engines. What decided it stays in its branch on both (the
   * translator's «Fin de rama»). Also a field or an item of what a step under a condition gave, cited outside a
   * condition (`$s.text`): when that step did not run, the old engine stops the turn (`bad-ref`) and the new one reads
   * null; the value whole (`$a`) is null with the condition's label on both. Also a condition after rows were read that
   * is a yes or no he answered, whole (`when: $a`): the new engine labels his answer the automation's (AU-125). And a
   * list a step under a condition gave, walked (`each: $s`): the old engine stops when that step did not run. And a
   * condition on what a query under a condition found (`when: $z`): with that query not run, the new one held it true.
   * And a condition on the most or the least of a list, which of none is neither.
   */
  "condition",
  /**
   * A row a call found, or an item a reader gave, cited outside a condition by its place (`$q[0].id`, `$s.tasks[0].title`),
   * a field of the row walked that the planner does not see (`$item.nada`), or something a reader does not give
   * (`$s.nada`). When nothing was found there, or it has no such field, the old engine
   * stops the turn (`bad-ref`); the new one reads null and goes on: «borra el pedido Tres», with no such order, answered
   * that it was done, and a copy of it was a row left half empty (task 252).
   */
  "row",
  /**
   * An action whose values must say where they came from, which a turn's rows do not carry yet (AU-260, in part): one
   * over his screen (`effect: "screen"`: a target he sees, a run a tool found) or one that reads a file he shows
   * (`sees`, P23), or one that gives counts of its own code beside texts from outside (`mixed`), which a row would
   * label alike. Also `entities.aggregate`: the new engine decides it as a query and labels a count with every row
   * it counted, where the old engine decided it as itself and gave a count with no filter the label of code (task 184,
   * T3 found it).
   */
  "tool",
  /** The translator could not say all of it (`Conversion.complete`), or what a page's button binds (`turnBound`). */
  "translation",
  /**
   * The models only know that something of his exists (`someOpaque`), and the plan decides or computes with what it
   * reads (a condition, a list walked, a function, a value by its place): step by step the agent sees each value it
   * goes by, so it knows from where on the turn went by something closed (D-133).
   */
  "closed",
  /** The engine refused the translator's document before anything ran (`CannotRun`). */
  "invalid",
] as const;
export type TurnSteps = (typeof TURN_STEPS)[number];

/** What `turnRoute` says: how the new engine runs the turn. */
export type TurnRoute =
  /** The translator's document: its collections' steps are «Colección», its answers «Responder». */
  | {
      engine: "new";
      by: "translation";
      automation: Automation;
      /** The owner's words the plan quoted, each a field of the trigger's row, by its name. */
      quotes: Record<string, string>;
      /** The plan step each step of the automation came from (its own, or the helper it needed). */
      planStep: (automationStep: string) => string | null;
      /** The plan steps that walk the rows of a query, each with that query's plan step (`walked`). */
      walks: Readonly<Record<string, string>>;
    }
  /** Step by step (`turnBySteps`), and why the translator's document would not do. */
  | ({
      engine: "new";
      by: "steps";
      reason: TurnSteps;
      /**
       * Within `op`, `tool` and `translation`, what it was, as codes of Boni's own code (AU-256): the question's control
       * or the reader (`ask:field`, `read:classify-ask`), the action's name (`files.read`), or what the translator
       * could not say (`Untranslated.what`, as `turnDetail` keeps it). Never a text of the plan.
       */
      detail?: string[];
    } & TurnBySteps);

/** The translator's document for a turn, or why it would not do. */
type Translated =
  | Extract<TurnRoute, { by: "translation" }>
  | { engine: null; reason: TurnSteps; detail?: string[] };

/**
 * How `plan` (already checked by `validatePlan`) runs on the new engine: as the translator says it when that does the
 * same with the same labels, else step by step, which says any plan.
 */
export function turnRoute(
  plan: Plan,
  registry: ToolRegistry,
  limits: Pick<TurnLimits, "maxWrites" | "maxStepRuns" | "maxModelCalls">,
  id: string,
  rowCollection?: (id: string) => string | null,
  turnField?: (collection: string, name: string) => boolean,
  opaque = false,
): TurnRoute {
  if (opaque && plan.steps.some(goesBy)) return stepsRoute(plan, limits, id, "closed");
  const t = translated(plan, registry, limits, id, rowCollection, turnField);
  return t.engine === "new" ? t : stepsRoute(plan, limits, id, t.reason, t.detail);
}

/**
 * `plan` step by step on the new engine, and why; `from`, only from that step on. The agent counts the turn's step runs
 * (P12), so the engine's own cap is its ceiling.
 */
export function stepsRoute(
  plan: Plan,
  limits: Pick<TurnLimits, "maxStepRuns" | "maxModelCalls">,
  id: string,
  reason: TurnSteps,
  detail?: string[],
  from = 0,
): Extract<TurnRoute, { by: "steps" }> {
  const l = { ...turnLimits(limits), steps: AUTOMATION_LIMITS.steps.ceiling };
  return {
    engine: "new",
    by: "steps",
    reason,
    ...(detail ? { detail } : {}),
    ...turnBySteps(plan, id, l, from),
  };
}

/**
 * `plan` as the translator says it for a turn, when the engine then does what the old one did. Its quotes become fields of
 * the trigger's row (`quote_0`…), so each keeps the label of the owner's words in the engine, as a quote does in the old
 * one; its literals stay literals, with the label the engine gives them (`RunDeps.own`, the model's). Its limits are
 * the turn's (`turnLimits`), not an automation's.
 */
function translated(
  plan: Plan,
  registry: ToolRegistry,
  limits: Pick<TurnLimits, "maxWrites" | "maxStepRuns" | "maxModelCalls">,
  id: string,
  rowCollection?: (id: string) => string | null,
  turnField?: (collection: string, name: string) => boolean,
): Translated {
  // Whether a call before reads rows: a condition after it that cites a row by its place would be labelled with all
  // of them (`condition`).
  let readRows = false;
  // The steps under a condition after rows were read.
  const conditioned: Step[] = [];
  // The calls that found rows, with the collection of those of a query, and what each reader gives.
  const found = new Map<string, string | null>();
  const readers = new Map<string, readonly string[]>();
  // Whether a step cites a row, or a field of one, that may not be there (`row`).
  let maybeNone = false;
  // The steps that walk a query's rows, with that query and the most rows it finds.
  const each = new Map<string, { query: string; most: number }>();
  // The steps under a condition, anywhere in the plan.
  const branched = new Set<string>();
  // The questions he answers yes or no.
  const yesNo = new Set<string>();
  for (const s of plan.steps) {
    // A field of what a step under a condition gave, cited outside a condition: the old engine stops the turn when
    // that step did not run (`bad-ref`, a path into its null), where the new one reads null.
    if (valuesOf(s).some((e) => intoBranch(e, branched))) return not("condition");
    // A list that a step under a condition gave, walked: when it did not run, the old engine stops the turn
    // (`each-not-a-list`) and the new one walks one empty row.
    if ([s.each, s.zip].some((w) => w && "ref" in w && branched.has(w.ref.slice(1))))
      return not("condition");
    // A condition on what a query under a condition found: when that one did not run, the engine gives it a row with
    // nothing in it, so «if it found any» held and the step ran (task 411).
    if (s.when && [...branched].some((b) => found.has(b) && names(s.when as Expr, b)))
      return not("condition");
    // A condition on the most or the least of a list: of none there is neither, and the engine's box fails (task 411).
    if (s.when && measures(s.when)) return not("condition");
    // A row by its place may not be there: the old engine stops the turn, and the new one goes on with nothing.
    if (valuesOf(s).some((e) => intoFound(e, found, readers))) maybeNone = true;
    if (s.when !== undefined) branched.add(s.id);
    // What decided a condition stays in its branch, as on the old engine (AU-258: the translator's «Fin de rama»).
    // A list walked under one would give each item the label of the whole list (AU-259).
    if (s.when !== undefined && readRows) {
      if (s.each || s.zip) return not("flow");
      // A yes or no he answered, as the condition whole: the new engine labels it the automation's (AU-125), the old
      // his, so a write under it would be proposed where it went alone (`$a == true` is labelled alike on both).
      if ("ref" in s.when && yesNo.has(s.when.ref.slice(1))) return not("condition");
      conditioned.push(s);
    }
    if (s.op === "ask" && s.control === "yesno") yesNo.add(s.id);
    if (s.op === "ask") {
      if (s.each || s.zip) return not("flow");
      if (s.field !== undefined) return not("op", "ask:field");
      if (!TURN_ASKS.includes(s.control)) return not("op", `ask:${s.control}`);
      if (!fixedOptions(s)) return not("op", "ask:options");
      continue;
    }
    if (s.op === "read") {
      if (s.each || s.zip) return not("flow");
      if (!TURN_READERS.includes(s.reader)) return not("op", `read:${s.reader}`);
      readers.set(s.id, GIVES[s.reader] ?? []);
      if (s.reader === "classify" && s.params?.ask !== undefined)
        return not("op", "read:classify-ask");
      if (s.params?.[TURN_READER_INPUT] !== undefined) return not("op", "read:input");
      continue;
    }
    if (s.op !== "call" && s.op !== "reply") return not("op", `op:${(s as { op: string }).op}`);
    // A list walked: only the rows of a query just before, at most as many as the old engine walked (`walked`), each
    // with its own labels; any other list gives each item the label of the whole list (AU-230 found it).
    if (s.zip) return not("flow");
    if (s.each) {
      const q = walked(plan, s);
      if (q === null) return not("flow");
      each.set(s.id, q);
      // A field that no row of it has is none to the old engine too.
      const of = found.get(q.query);
      if (of && turnField && valuesOf(s).some((e) => !itemHas(e, (name) => turnField(of, name))))
        maybeNone = true;
    }
    // Every answer reaches the conversation as the engine says it (`TurnOnNew.replied`), in the plan's order, and one
    // said once per item, once per row walked (`REPLY_PARAMS.mode`); a list, a table or a chart paints the turn's rows.
    if (s.op === "reply") {
      // A text with values in it: the app writes each as its kind is read (a day never in ISO form, a list, a reader's
      // answer) and marks the one from outside, and the engine would give one text with them already written in it.
      if (s.component === "text" && Object.keys(s.data).some((k) => k !== "template"))
        return not("translation", "reply:text.values");
      continue;
    }
    // Every action of the list runs in a turn (AU-260): a collection's as «Colección», any other as an «Acción de
    // Boni» the agent runs inside the turn and decides as here. One the registry does not have is refused by the
    // policy where the plan reaches it (P0).
    const tool = registry.get(s.tool);
    if (!tool) return not("tool", "tool:unknown");
    if (
      tool.effect === "screen" ||
      tool.effect === "flow" ||
      tool.sees ||
      tool.mixed ||
      tool.name === "entities.aggregate"
    )
      return not("tool", turnDetail(tool.name));
    if (!WRITE_TOOLS.has(tool.name)) {
      readRows = true;
      const type = s.args.type;
      found.set(s.id, type && "lit" in type && typeof type.lit === "string" ? type.lit : null);
    }
  }
  const ids = new Set(plan.steps.map((s) => s.id));
  const quotes: Record<string, string> = {};
  const named = new Map<string, string>();
  const nameOf = (text: string): string => {
    const had = named.get(text);
    if (had) return had;
    let n = `quote_${named.size}`;
    while (ids.has(n)) n = `${n}_`;
    named.set(text, n);
    quotes[n] = text;
    return n;
  };
  const expr = (e: Expr): Expr => {
    if ("quote" in e) return { ref: `$${nameOf(e.quote)}` };
    if ("fn" in e) return { ...e, args: e.args.map(expr) };
    return e;
  };
  // Every place a plan may quote the owner: a condition, a call's arguments and why, an answer, what a reader reads.
  const steps = plan.steps.map((s0): Step => {
    const s = s0.when ? { ...s0, when: expr(s0.when) } : s0;
    if (s.op === "call")
      return {
        ...s,
        args: mapValues(s.args, expr),
        ...(s.why !== undefined ? { why: expr(s.why) } : {}),
      };
    if (s.op === "reply") return { ...s, data: mapValues(s.data, expr) };
    if (s.op === "read")
      return {
        ...s,
        input: expr(s.input),
        ...(s.params ? { params: mapValues(s.params, expr) } : {}),
      };
    if (s.op === "ask") return { ...s, prompt: expr(s.prompt) };
    return s;
  });
  const c = planToAutomation({
    id,
    name: "Turno",
    plan: { version: 1, steps },
    trigger: { manual: true, inputs: Object.keys(quotes).map((name) => ({ name })) },
    from: "turn",
    rows: "planner",
    ...(rowCollection ? { rowCollection } : {}),
  });
  if (!c.complete || c.untranslated.length)
    return not("translation", [...new Set(c.untranslated.map((u) => turnDetail(u.what)))]);
  // Each list walked row by row (the translator's `walks`, or an update or delete of each row by its id): one made of
  // the rows («lista», then «separar») would give each the label of the whole list.
  if ([...each.keys()].some((id) => c.automation.steps.some((a) => a.id === `p-${id}-items`)))
    return not("flow");
  // A condition after rows were read cites a row by its place only as a field of the first row a query found, which
  // the translator copies onto the condition's own row with its label (`Conversion.cited`), and only a field the
  // planner sees.
  for (const s of conditioned) {
    const fields = c.cited?.[s.id] ?? [];
    const ok = fields.length
      ? !!turnField && fields.every((f) => turnField(f.collection, f.field))
      : !byPlace(s.when as Expr);
    if (!ok) return not("condition");
  }
  // The old engine counts each item a step run (P12): within the turn's, as no turn on the new engine stops there.
  const runs = plan.steps.reduce((n, s) => n + (each.get(s.id)?.most ?? 1), 0);
  if (runs > limits.maxStepRuns) return not("flow");
  if (maybeNone) return not("row");
  const walks = Object.fromEntries([...each].map(([id, w]) => [id, w.query]));
  const automation: Automation = {
    ...c.automation,
    // A turn's acts get from `decide` what they got before (AU-143), and only from it: a write it allows is written,
    // as it was, and one it proposes or confirms waits for the owner, as it did. So the first door of each write, its
    // «Permiso», is open in this document, which only this turn runs: it is never kept, shown or saved («Guardar como
    // automatización» converts the plan again, and its writes are born «Preguntar»: AU-230, decision 13).
    steps: c.automation.steps.map((s) =>
      s.type === "collection" && s.params.permission === "ask"
        ? { ...s, params: { ...s.params, permission: "yes" } }
        : s,
    ),
    settings: { ...c.automation.settings, limits: turnLimits(limits) },
  };
  return {
    engine: "new",
    by: "translation",
    automation,
    quotes,
    planStep: planStepOf(plan),
    walks,
  };
}

/** The plan step an automation step of its translation came from: the longest id it is made from (`p-<id>-<helper>`). */
export function planStepOf(plan: Plan): (automationStep: string) => string | null {
  const ids = plan.steps.map((s) => s.id).sort((a, b) => b.length - a.length);
  return (step) => ids.find((p) => step === `p-${p}` || step.startsWith(`p-${p}-`)) ?? null;
}

const not = (reason: TurnSteps, detail?: string | string[]): Translated => ({
  engine: null,
  reason,
  ...(detail === undefined ? {} : { detail: typeof detail === "string" ? [detail] : detail }),
});

/**
 * What the translator could not say, as a code of Boni's code (AU-256): its row of `TRANSLATION` or a part of one
 * (`reply:list.group`, `tool:entities.query.equals`). A reference to a step names the step by the plan's own id, which
 * the planner wrote, so it is said as `atom:ref` alone; anything else that is not a code becomes `other`.
 */
export function turnDetail(what: string): string {
  if (what.startsWith("atom:ref")) return "atom:ref";
  return what.length <= 60 &&
    /^[a-z][A-Za-z0-9_]*(?:\*[A-Za-z0-9_*]+)?(?:[.:@-][A-Za-z0-9_*]+)*$/.test(what)
    ? what
    : "other";
}

/**
 * Whether what a step does goes by a value it cites: a condition, a list walked, a function or a part of a value, and
 * any value a call, a reader or a question is given, which may refuse it. An answer that only shows one whole does not.
 */
export function goesBy(s: Step): boolean {
  const by = (e: Expr, inFn = s.op !== "reply"): boolean =>
    "fn" in e ? e.args.some((a) => by(a, true)) : "ref" in e && (inFn || /[.[]/.test(e.ref));
  return s.when !== undefined || s.each !== undefined || valuesOf(s).some((e) => by(e));
}

/** Every expression of a step but its condition: what it acts on, says or walks. */
function valuesOf(s: Step): Expr[] {
  const walks = [s.each, s.zip].flatMap((w) => (w ? [w as Expr] : []));
  if (s.op === "call") return [...walks, ...Object.values(s.args), ...(s.why ? [s.why] : [])];
  if (s.op === "read") return [...walks, s.input, ...Object.values(s.params ?? {})];
  if (s.op === "ask")
    return [...walks, s.prompt, ...(s.options ? [s.options] : []), ...(s.field ? [s.field] : [])];
  return [...walks, ...Object.values(s.data)];
}

/** Whether an expression cites what step `id` gave, whole or a part of it. */
function names(e: Expr, id: string): boolean {
  if ("fn" in e) return e.args.some((a) => names(a, id));
  return "ref" in e && /^\$([A-Za-z_][A-Za-z0-9_]*)/.exec(e.ref)?.[1] === id;
}

/** Whether an expression takes the most or the least of a list. */
function measures(e: Expr): boolean {
  return "fn" in e && (e.fn === "max" || e.fn === "min" || e.args.some(measures));
}

/** Whether an expression cites a field or an item of what one of `steps` gave (`$s.text`, `$s[0]`), not it whole. */
function intoBranch(e: Expr, steps: ReadonlySet<string>): boolean {
  if ("ref" in e) {
    const m = /^\$([A-Za-z_][A-Za-z0-9_]*)[.[]/.exec(e.ref);
    return !!m && steps.has(m[1] as string);
  }
  if ("fn" in e) return e.args.some((a) => intoBranch(a, steps));
  return false;
}

/** What each reader of a turn gives (`TURN_READERS`), by its name. */
const GIVES: Readonly<Record<string, readonly string[]>> = {
  summarize: ["text"],
  rewrite: ["text"],
  answer_about: ["text"],
  classify: ["choice"],
  extract_tasks: ["tasks"],
  summarize_each: ["items", "counts"],
  label_each: ["choices", "counts"],
};

/**
 * Whether an expression cites a row one of `found` gave, or an item one of `readers` did, by its place (`$q[0].title`,
 * `$q.items[0].title`, `$s.tasks[0]`), or something that reader does not give.
 */
function intoFound(
  e: Expr,
  found: ReadonlyMap<string, unknown>,
  readers: ReadonlyMap<string, readonly string[]>,
): boolean {
  if ("ref" in e) {
    const [, id = "", rest = ""] = /^\$([A-Za-z_][A-Za-z0-9_]*)(.*)$/s.exec(e.ref) ?? [];
    const gives = readers.get(id);
    if (!gives && !found.has(id)) return false;
    const first = /^\.([^.[]+)/.exec(rest)?.[1];
    return rest.includes("[") || (!!gives && first !== undefined && !gives.includes(first));
  }
  return "fn" in e && e.args.some((a) => intoFound(a, found, readers));
}

/** Whether every field of the row walked that an expression cites (`$item.title`) is one it `has`. */
function itemHas(e: Expr, has: (name: string) => boolean): boolean {
  if ("ref" in e) {
    const name = /^\$item\.([^.[]+)/.exec(e.ref)?.[1];
    return name === undefined || has(name);
  }
  return !("fn" in e) || e.args.every((a) => itemHas(a, has));
}

/**
 * Whether an expression cites a step's result by a place in it (`$q[1].importe`, `$q[0]`): the engine works such a
 * condition out in the box, labelled with every row of that step, where the old engine took the label of that row alone.
 */
function byPlace(e: Expr): boolean {
  if ("ref" in e) return /^\$[A-Za-z_][A-Za-z0-9_]*\[/.test(e.ref);
  if ("fn" in e) return e.args.some(byPlace);
  return false;
}

/**
 * The most rows a step walks when its list is a query's whole result (`$q`) of a query that finds at most `MAX_EACH`
 * (its limit left out, which is 50 as before, or a number no bigger): the old engine stops a turn past them
 * («too-many-items»), the new one would walk them all. Null for any other list.
 */
function walked(plan: Plan, s: Step): { query: string; most: number } | null {
  const ref = s.each && "ref" in s.each ? s.each.ref : undefined;
  const h = ref ? /^\$([A-Za-z_][A-Za-z0-9_]*)$/.exec(ref)?.[1] : undefined;
  const q = h ? plan.steps.find((p) => p.id === h) : undefined;
  if (q?.op !== "call" || q.tool !== "entities.query") return null;
  // Its arguments the model's or his words: the agent works out the list's label from them (`TurnOnNew.walked`).
  if (!Object.values(q.args).every((e) => "lit" in e || "quote" in e)) return null;
  const limit = q.args.limit;
  if (limit === undefined) return { query: q.id, most: QUERY_LIMIT };
  if (!("lit" in limit) || typeof limit.lit !== "number" || !Number.isInteger(limit.lit))
    return null;
  return limit.lit >= 1 && limit.lit <= MAX_EACH ? { query: q.id, most: limit.lit } : null;
}

/**
 * Whether a question's options are what the engine offers as the old engine did: none, for a question that takes
 * none; for a choice, a fixed list of distinct texts (`fn("list", …)` of literals), at most `ASK_OPTIONS_MAX`. Options
 * the plan computes may be rows or numbers, which a «Preguntar» does not offer.
 */
function fixedOptions(s: Extract<Step, { op: "ask" }>): boolean {
  const choice = s.control === "choice" || s.control === "several";
  if (!choice) return s.options === undefined;
  const o = s.options;
  if (!o || !("fn" in o) || o.fn !== "list") return false;
  const texts = o.args.map((a) => ("lit" in a && typeof a.lit === "string" ? a.lit : null));
  return (
    texts.length > 0 &&
    texts.length <= ASK_OPTIONS_MAX &&
    texts.every((t) => t !== null && t.trim() !== "") &&
    new Set(texts).size === texts.length
  );
}

const mapValues = (o: Record<string, Expr>, f: (e: Expr) => Expr): Record<string, Expr> =>
  Object.fromEntries(Object.entries(o).map(([k, e]) => [k, f(e)]));

/** The limits of a turn, as the agent holds them (`RunLimits`): what the engine is given instead of an automation's. */
export interface TurnLimits extends Limits {
  maxStepRuns: number;
  maxModelCalls: number;
}

/**
 * The engine's limits for a turn (AU-143: «Sus topes son los del turno de hoy»): its steps and model calls are the
 * turn's; the rows it writes are held by P11 with the turn's count (the policy's, which asks), so the engine's own cap
 * is its ceiling; and a turn had no clock of its own, so neither has this beyond the engine's ceiling.
 */
export function turnLimits(l: Pick<TurnLimits, "maxStepRuns" | "maxModelCalls">) {
  const clamp = (k: keyof typeof AUTOMATION_LIMITS, v: number) =>
    Math.max(1, Math.min(v, AUTOMATION_LIMITS[k].ceiling));
  return {
    ms: AUTOMATION_LIMITS.ms.ceiling,
    rowsWritten: AUTOMATION_LIMITS.rowsWritten.ceiling,
    steps: clamp("steps", l.maxStepRuns),
    modelCalls: clamp("modelCalls", l.maxModelCalls),
  };
}

/**
 * One call of the turn's policy, as the server's port asks it: the request `decide` gets, at which plan step, and its
 * answer. The agent writes it in the turn's journal as the old engine did (`run_steps`) and counts what it lets write.
 */
export interface TurnDecided {
  step: string;
  request: Call;
  decision: Decision;
}

/**
 * One read of a collection the engine did in a turn, as the server's port tells it: what reached the turn, as the old
 * engine records a read in the audit (`seen`, in clear), how much of it (P12's bytes) and whether it was sensitive.
 */
export interface TurnRead {
  /** The plan's tool the read stands for: `entities.query`, `entities.aggregate`, or `entities.get` for a row. */
  tool: string;
  seen: Seen[];
  /** The size of what was read, as text. */
  bytes: number;
  sensitive: boolean;
}

/** What the agent gives the server's port to run one turn's plan on the new engine. */
export interface TurnOnNew {
  automation: Automation;
  /** The trigger's row: the owner's quoted words by name, each with the label of his words (`quoteLabel`). */
  fields: {
    json: Record<string, string>;
    label: Label;
    fields: Record<string, { label: Label; derived: false }>;
  };
  /** The turn's run: its journal, the operations it writes (its Undo) and its audit. */
  run: string;
  /** The turn's origin, as the server set it: never `automation` (P28 is not a turn's). */
  origin: Origin;
  /** The label of the plan's literals (the model's, `modelLabel`). */
  own: Label;
  /** The turn's counters, shared with every call the agent decides in this turn (P11). */
  counters: RunCounters;
  limits: Limits;
  /**
   * Every call of the policy, told before it is acted on, with the plan step it is for: the agent logs it in the
   * turn's journal. It cannot change the answer; it throws when he pressed «Parar» before that step, and the turn stops.
   */
  decided(d: TurnDecided): void;
  /**
   * Every read of a collection, once it is done and before the engine has it: the agent records it in the audit,
   * counts it (P12's bytes, sensitive reads) and throws when the turn is over its bytes, as the old engine stops it.
   */
  read(r: TurnRead): void;
  /**
   * Before each write of a collection: the audit action its operations name (one per write, as the old engine makes
   * one per call that changes something).
   */
  write(tool: string): number;
  /** Boni's reading actions («Acción de Boni»), run by the agent inside the turn: each decided as the turn's. */
  boni: BoniPort;
  /**
   * Each «Responder», as the engine reaches it (`RunDeps.replied`): the agent gives it the conversation then, in the
   * plan's order, as the old engine gives each reply step; with the rows that reached it (a list, a table, a chart).
   */
  replied(r: RunReply, rows?: readonly Row[]): void;
  /** Whether a model wrote the plan: what it changes leaves no record more open to the models (`keepsClosed`). */
  planned: boolean;
  /** Which plan step an automation step came from (for the journal). */
  planStep(automationStep: string): string | null;
  /**
   * What decided that a step that walks a list runs, beyond its rows' path (AU-143, P15): the old engine gave each item
   * the label of the whole list as its control (`decidedBy`), which the rows of a query do not carry on the new engine.
   * The turn's policy joins it to the step's control, so no item is judged more trusted than before. Null elsewhere.
   */
  walked(automationStep: string): Label | null;
  /**
   * A turn that waited on a question goes on (AU-203's wait, inside the turn): from the run as the engine left it and
   * the owner's answer, given on the chat's card. Absent: the turn starts.
   */
  resume?: { kept: Execution; answers: Answers };
  /**
   * A write the policy confirms waits inside the turn on the card the agent paints (`RunDeps.confirms`), and the owner's «Sí»
   * goes on with the run (`resume`, with no answer), where the step's gate lets through the change he confirmed.
   */
  confirms: Confirms;
}

/** The server's port: runs the turn's automation with the engine over the person's store. */
export type TurnEngine = (t: TurnOnNew) => Promise<Execution>;

/**
 * A page's button with «Hace: Acción» on the new engine (AU-263): its plan with what it binds (`$record`, `$values`,
 * `actionTurn` in the server's buttons.ts) written into it as literals. A literal of the button's plan carries the
 * page's label (`lit`), and so does each value it binds, so a literal says the same thing with the same label, and the
 * translator traces the collection of a written id as for any turn. Null, and the button runs step by step, when a
 * value carries another label or is derived, or when a step cites a part of one (`$values.title`).
 */
export function turnBound(
  plan: Plan,
  bind: Readonly<Record<string, Val>>,
  lit: Label,
): Plan | null {
  // A label as what it says, whatever order its sources came in.
  const said = (l: Label) =>
    JSON.stringify([
      l.integrity,
      l.sensitivity,
      l.thirdParty,
      !!l.noModel,
      l.sources.map((x) => `${x.kind}:${x.id}`).sort(),
    ]);
  const page = said(lit);
  const asLit = (v: Val): Expr | null => {
    if (v.derived || said(v.label) !== page) return null;
    if (v.t === "v") {
      const one = (x: unknown): Expr | null =>
        x === null || ["string", "number", "boolean"].includes(typeof x)
          ? { lit: x as string | number | boolean | null }
          : null;
      if (!Array.isArray(v.value)) return one(v.value);
      const args = v.value.map(one);
      return args.every((a) => a !== null) ? { fn: "list", args: args as Expr[] } : null;
    }
    if (v.t === "rec") {
      const args: Expr[] = [];
      for (const [k, f] of Object.entries(v.fields)) {
        const e = asLit(f);
        if (!e) return null;
        args.push({ lit: k }, e);
      }
      return { fn: "obj", args };
    }
    return null;
  };
  const bound = new Map<string, Expr>();
  for (const [k, v] of Object.entries(bind)) {
    const e = said(deepLabel(v)) === page ? asLit(v) : null;
    if (!e) return null;
    bound.set(`$${k}`, e);
  }
  let cited = false;
  const walk = (x: unknown): unknown => {
    if (Array.isArray(x)) return x.map(walk);
    if (!x || typeof x !== "object") return x;
    const ref = (x as { ref?: unknown }).ref;
    if (typeof ref === "string" && Object.keys(x).length === 1) {
      const e = bound.get(ref);
      if (e) return e;
      if ([...bound.keys()].some((k) => ref.startsWith(`${k}.`) || ref.startsWith(`${k}[`)))
        cited = true;
      return x;
    }
    return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, walk(v)]));
  };
  const steps = walk(plan.steps) as Step[];
  return cited ? null : { ...plan, steps };
}
