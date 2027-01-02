/**
 * The plan language (docs/nucleo.md, 7.2): what the planner returns, never code. A flat list of steps;
 * an expression is a literal, a quote of the owner's request, a reference to an earlier result, or one of a
 * closed list of pure functions over those (one level: function arguments are not functions, so the
 * JSON schema is not recursive). `validatePlan` refuses anything else, with fixed error codes that
 * never quote data.
 */
import { ASK_CONTROLS, type AskControl, REPLY_COMPONENTS } from "@boni/entities/shared";

export { ASK_CONTROLS, type AskControl, REPLY_COMPONENTS };
export type Atom = { lit: string | number | boolean | null } | { quote: string } | { ref: string };
export type Expr = Atom | { fn: string; args: Expr[] };
/** A function may take another's result, a few levels deep (`first(pick(...), ...)`), never without end. */
export const MAX_NESTING = 3;

export const READERS = [
  "extract_tasks",
  "classify",
  "summarize",
  "rewrite",
  "answer_about",
  "read_message",
  "review_reading",
  "fill",
  // Over a list of texts in ONE call (decided 2026-11-02: a reader per mail ran out of calls, P12).
  "summarize_each",
  "label_each",
] as const;
export type ReaderKind = (typeof READERS)[number];
/**
 * The readers whose parameters only code binds: Boni's own work with the mail and its guide. They are no turn's
 * (docs/automatizaciones.md AU-262): the planner is not offered them, and a plan of a turn that has one is refused.
 */
export const CODE_READERS: readonly ReaderKind[] = ["fill", "read_message", "review_reading"];
/** The questions whose options may be a property's (`field`): a choice among categories. */
const FIELD_ASKS: readonly AskControl[] = ["choice", "several"];
/** The places of the app `screen.open` may name (F9): the Bandeja, «Automatizaciones», the Registro, «Mis datos». */
export const OPEN_PLACES = ["inbox", "flows", "log", "data", "views"] as const;
/**
 * The action that takes back what a past turn of the conversation did (C1: «antes te he dicho X, pero es Y»): its
 * `turn` is a ref to `$history[i].turn`, the code's own value for that turn.
 */
export const UNDO_TURN = "turns.undo";
/** What names a thing on the screen (screen.ts): a value a tool or the screen gave, never a model's own. */
const SCREEN_REFS: Readonly<Record<string, readonly string[]>> = {
  "screen.open": ["record", "run"],
  "screen.scroll": ["target"],
  "screen.highlight": ["target"],
};

/**
 * A call's `why` is what its proposal shows as its reason (a reader's quote), never an argument of the tool.
 * `zip` (only with `each`): a second list of the same length walked along, its item as `$zip`.
 */
export type Step = { id: string; when?: Expr; each?: { ref: string }; zip?: { ref: string } } & (
  | { op: "call"; tool: string; args: Record<string, Expr>; why?: Expr }
  | { op: "read"; reader: ReaderKind; input: Expr; params?: Record<string, Expr> }
  | { op: "ask"; control: AskControl; prompt: Expr; options?: Expr; field?: Expr }
  | { op: "reply"; component: (typeof REPLY_COMPONENTS)[number]; data: Record<string, Expr> }
);
export interface Plan {
  version: 1;
  steps: Step[];
  /** Written step by step by a model that saw what the ones before gave (loop.ts, D-176); the code says it, never a model. */
  looks?: true;
}

/** Pure functions and how many arguments each takes ([min, max]). */
export const FNS: Readonly<Record<string, [number, number]>> = {
  count: [1, 1],
  sum: [1, 2],
  min: [1, 2],
  max: [1, 2],
  pick: [2, 2],
  item: [2, 2],
  field: [2, 2],
  filter_eq: [3, 3],
  first: [1, 8],
  concat: [1, 40],
  list: [1, 20],
  obj: [2, 40],
  case: [3, 41],
  merge: [2, 8],
  length: [1, 1],
  eq: [2, 2],
  ne: [2, 2],
  gt: [2, 2],
  lt: [2, 2],
  and: [2, 4],
  or: [2, 4],
  not: [1, 1],
  today: [0, 0],
  add_days: [2, 2],
};

export const MAX_STEPS = 40;
export const MAX_EACH = 50;
const READER_PARAMS: Readonly<Record<ReaderKind, string[]>> = {
  extract_tasks: ["known"],
  // `given`: a choice already made (one of the options): the answer, with no model (docs/sistema.md §4.2).
  classify: ["options", "question", "ask", "given"],
  summarize: [],
  rewrite: ["instruction"],
  answer_about: ["question"],
  read_message: ["modules", "user_in", "known", "guide"],
  // `instructions`: the reviewed step's own words, outside the markers (AU-211, part 2b).
  review_reading: ["options", "instructions"],
  // `collection`: of `fields` per collection, the one a choice names («Crear en la elegida»).
  fill: ["fields", "collection"],
  summarize_each: ["options", "question"],
  label_each: ["options", "question"],
};
const REPLY_DATA: Readonly<Record<(typeof REPLY_COMPONENTS)[number], string[]>> = {
  // `copy` true: what he is to send himself, shown apart with «Copiar».
  text: ["template", "a", "b", "c", "d", "copy"],
  number: ["value", "unit", "caption"],
  // `group`: a field of the items; the list shows one section per value, in the items' order (decided 2026-11-02).
  list: ["items", "fields", "caption", "group"],
  // `headers`: what each of `fields` is called, when the rows are the answer's own and no collection names them.
  table: ["rows", "fields", "caption", "headers"],
  // Bars (or a line) of numbers the tools gave, one per label: `kind` "bar" or "line".
  chart: ["labels", "values", "kind", "unit", "caption"],
  // A run drawn in the conversation (task 92): its way from what started it to where it ended, «Ampliar» to the map.
  run: ["run", "caption"],
};

/** What the validator needs to know of the tools the planner may use. */
export interface PlanCatalog {
  /** `objects`: the arguments that take a JSON object as it is, {"lit": {...}} (an automation's trigger and plan). */
  args(tool: string): {
    names: readonly string[];
    required: readonly string[];
    objects?: readonly string[];
    /** `ToolDef.onlyShown`: what it gives goes whole in a text reply and nowhere else. */
    onlyShown?: readonly string[];
    /** `ToolDef.goesBy`: the parts a plan may ask of what is one value, each that value itself. */
    goesBy?: readonly string[];
  } | null;
  /** The plan is a turn's (the planner's, a button's): `CODE_READERS` are refused. */
  turn?: boolean;
  /** It is a turn that looks before it acts, and nothing is done yet: what it read does not keep it from taking a turn back. */
  undoLate?: boolean;
}

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const onlyKeys = (o: Record<string, unknown>, keys: string[]) =>
  Object.keys(o).every((k) => keys.includes(k));

/** Whether an address or a site's name that `quote` ends in goes on in what comes after it. */
const cutsAddress = (quote: string, after: string): boolean =>
  /^[./\-:?#=&_@%+~]+[\p{L}\p{N}]/u.test(after) &&
  /:\/\/|\p{L}\.\p{L}/u.test(quote.split(/\s/u).at(-1) as string);
const SEPARATOR = /[\s,.;:!?¿¡()[\]{}"'«»“”‘’/\\-]/u;
/**
 * Whether `quote` is a whole span of `text`: it starts and ends at a separator (or the ends of the
 * text) and has at least 3 characters, so letters cannot be picked one by one. An address is never cut: the start of
 * one is another site («https://a.co» of «https://a.co.example.org»).
 */
export function isWholeSpan(text: string, quote: string): boolean {
  if ([...quote.trim()].length < 3 || quote !== quote.trim()) return false;
  for (let i = text.indexOf(quote); i >= 0; i = text.indexOf(quote, i + 1)) {
    const before = i === 0 || SEPARATOR.test(text[i - 1] as string);
    const end = i + quote.length;
    const after = end === text.length || SEPARATOR.test(text[end] as string);
    if (before && after && !cutsAddress(quote, text.slice(end))) return true;
  }
  return false;
}

/**
 * The «open» reply of before (I-30) is the action `screen.open` now (F9, task 85): a plan written then (a saved flow's,
 * a test's) opens the same.
 */
function legacyOpen(s: unknown): unknown {
  if (!isObj(s) || s.op !== "reply" || s.component !== "open") return s;
  const { component: _, data, ...rest } = s;
  return { ...rest, op: "call", tool: "screen.open", args: data ?? {} };
}

export type PlanResult = { ok: true; plan: Plan } | { ok: false; errors: string[] };

/**
 * A bare string, number, boolean or null where an expression goes is the model's own literal, as if it
 * had written {"lit": x} (smaller models forget the wrapper). Nothing else changes: it is still the
 * model's (labelled `model`), and lists or objects are still refused.
 */
function bareLiterals(raw: unknown): unknown {
  if (!isObj(raw) || !Array.isArray(raw.steps)) return raw;
  const scalar = (v: unknown) =>
    v === null || typeof v === "string" || typeof v === "number" || typeof v === "boolean";
  const expr = (e: unknown): unknown => {
    if (scalar(e)) return { lit: e };
    if (isObj(e) && "fn" in e && Array.isArray(e.args))
      return { ...e, args: e.args.map((a) => (scalar(a) ? { lit: a } : a)) };
    return e;
  };
  const map = (o: unknown) =>
    isObj(o) ? Object.fromEntries(Object.entries(o).map(([k, v]) => [k, expr(v)])) : o;
  return {
    ...raw,
    steps: raw.steps.map((s) => {
      if (!isObj(s)) return s;
      const out: Record<string, unknown> = { ...s };
      for (const k of ["when", "input", "prompt", "options", "why"])
        if (k in s) out[k] = expr(s[k]);
      for (const k of ["args", "params", "data"]) if (k in s) out[k] = map(s[k]);
      return out;
    }),
  };
}

/**
 * What a tool gives as one value, asked by a part of it (`ToolDef.goesBy`), is that value: "$s1.id" of a collection just
 * made is "$s1", so what goes after it is written too (D-156).
 */
function wholeValues(raw: unknown, catalog: PlanCatalog): unknown {
  if (!isObj(raw) || !Array.isArray(raw.steps)) return raw;
  const whole = new Map<string, string>();
  for (const s of raw.steps)
    if (isObj(s) && s.op === "call" && typeof s.id === "string" && typeof s.tool === "string")
      for (const part of catalog.args(s.tool)?.goesBy ?? [])
        whole.set(`$${s.id}.${part}`, `$${s.id}`);
  if (!whole.size) return raw;
  // Only where the grammar has an expression: a definition inside the plan (an automation's) has steps of its own.
  const expr = (x: unknown): unknown => {
    if (!isObj(x)) return x;
    if (Object.keys(x).length === 1 && typeof x.ref === "string")
      return { ref: whole.get(x.ref) ?? x.ref };
    return typeof x.fn === "string" && Array.isArray(x.args) ? { ...x, args: x.args.map(expr) } : x;
  };
  return {
    ...raw,
    steps: raw.steps.map((s) =>
      isObj(s)
        ? Object.fromEntries(
            Object.entries(s).map(([k, v]) => [
              k,
              isObj(v) && ["args", "params", "data"].includes(k)
                ? Object.fromEntries(Object.entries(v).map(([n, x]) => [n, expr(x)]))
                : expr(v),
            ]),
          )
        : s,
    ),
  };
}

/**
 * `bound`: names a plan may refer to without a step, values the code binds with their own labels: a plan made by
 * code (`$guide`, Agent.background; a flow's form) and, for a planner's plan in a turn, what is on the screen
 * (`$screen`, F9). Nothing else is bound for a planner's plan.
 */
export function validatePlan(
  given: unknown,
  catalog: PlanCatalog,
  turnText: string,
  bound: readonly string[] = [],
): PlanResult {
  const raw = wholeValues(bareLiterals(given), catalog);
  const errors: string[] = [];
  if (
    !isObj(raw) ||
    raw.version !== 1 ||
    !Array.isArray(raw.steps) ||
    !onlyKeys(raw, ["version", "steps"])
  )
    return { ok: false, errors: ["plan: not-a-plan"] };
  if (raw.steps.length === 0) return { ok: false, errors: ["plan: no-steps"] };
  if (raw.steps.length > MAX_STEPS) return { ok: false, errors: ["plan: too-many-steps"] };
  const seen = new Set<string>(bound);
  // The steps whose result is only for him to see, with the parts he may send (`ToolDef.onlyShown`).
  const onlyShown = new Map<string, readonly string[]>();
  // Whether the step being checked walks a second list along its `each` (`$zip`).
  let zipped = false;
  // What a plan opens and filters on the screen (F9): one of each per plan.
  let opens = 0;
  let filters = 0;
  // A past turn taken back, and a rehearsal: once each per plan.
  let undoes = 0;
  let rehearsals = 0;
  // The calls before this one: a past turn is taken back before anything is done, so nothing stays half done.
  let calls = 0;

  const checkAtom = (where: string, a: unknown, inEach: boolean) => {
    if (!isObj(a) || Object.keys(a).length !== 1) return errors.push(`${where}: bad-expression`);
    if ("lit" in a) {
      const v = a.lit;
      if (
        !(
          v === null ||
          typeof v === "boolean" ||
          (typeof v === "number" && Number.isFinite(v)) ||
          (typeof v === "string" && v.length <= 2000)
        )
      )
        errors.push(`${where}: bad-literal`);
    } else if ("quote" in a) {
      if (typeof a.quote !== "string" || a.quote.length > 500 || !isWholeSpan(turnText, a.quote))
        errors.push(`${where}: quote-not-in-request`);
    } else if ("ref" in a) {
      if (typeof a.ref !== "string") return errors.push(`${where}: bad-ref`);
      const m = /^\$([A-Za-z_][A-Za-z0-9_]*)((?:\.[A-Za-z_$][A-Za-z0-9_$]*|\[\d{1,4}\])*)$/.exec(
        a.ref,
      );
      if (!m) return errors.push(`${where}: bad-ref`);
      const head = m[1] as string;
      if (head === "item" ? !inEach : head === "zip" ? !(inEach && zipped) : !seen.has(head))
        errors.push(`${where}: ref-to-unknown-step`);
      // The code binds of each earlier turn only its `turn` (what turns.undo takes back, C1): anything else of the
      // history the planner sees never resolves, and found while running it would stop the plan after that turn
      // was taken back, with nothing redone (task 27, the real-model run). Refused here, it is mended first.
      else if (
        head === "history" &&
        bound.includes("history") &&
        !/^\[\d{1,2}\]\.turn$/.test(m[2] ?? "")
      )
        errors.push(`${where}: history-only-turn`);
    } else errors.push(`${where}: bad-expression`);
  };
  const checkExpr = (where: string, e: unknown, inEach: boolean, depth = 0) => {
    if (isObj(e) && "fn" in e) {
      if (!onlyKeys(e, ["fn", "args"]) || typeof e.fn !== "string" || !Array.isArray(e.args))
        return errors.push(`${where}: bad-function`);
      if (depth >= MAX_NESTING) return errors.push(`${where}: too-deep`);
      const arity = FNS[e.fn];
      if (!arity || !Object.hasOwn(FNS, e.fn)) return errors.push(`${where}: unknown-function`);
      if (e.args.length < arity[0] || e.args.length > arity[1])
        errors.push(`${where}: wrong-arguments`);
      for (const [i, a] of e.args.entries()) checkExpr(`${where}.args[${i}]`, a, inEach, depth + 1);
    } else checkAtom(where, e, inEach);
  };
  const checkArgs = (
    where: string,
    args: unknown,
    allowed: readonly string[],
    required: readonly string[],
    inEach: boolean,
    objects: readonly string[] = [],
  ) => {
    if (!isObj(args)) return errors.push(`${where}: bad-arguments`);
    for (const k of Object.keys(args))
      if (!allowed.includes(k)) errors.push(`${where}: unknown-argument`);
    for (const k of required) if (!(k in args)) errors.push(`${where}: missing-argument`);
    for (const [k, v] of Object.entries(args)) {
      if (!allowed.includes(k)) continue;
      if (!objects.includes(k)) {
        checkExpr(`${where}.${k}`, v, inEach);
        continue;
      }
      // A definition: a JSON object as it is, the model's own (the tool checks it whole). Written bare, it is wrapped.
      const def = isObj(v) && onlyKeys(v, ["lit"]) && "lit" in v ? v.lit : v;
      if (
        !isObj(def) ||
        "ref" in def ||
        "quote" in def ||
        "fn" in def ||
        JSON.stringify(def).length > 20_000
      )
        errors.push(`${where}.${k}: bad-definition`);
      else args[k] = { lit: def };
    }
  };

  /**
   * What Boni does on the screen (F9): never once per item (what the conversation says it did is what it did), one
   * opening and one filter per plan, what it names on the screen as a tool or the screen gave it, a place of the app
   * by its fixed name.
   */
  const checkScreen = (
    where: string,
    tool: string,
    a: Record<string, unknown>,
    inEach: boolean,
  ) => {
    if (inEach) errors.push(`${where}: screen-in-each`);
    if (tool === "screen.open") {
      if (opens++ > 0) errors.push(`${where}: open-once`);
      const named = ["collection", "record", "place", "run", "automation", "flow"].filter(
        (k) => k in a,
      );
      if (named.length !== 1) errors.push(`${where}.args: open-one-thing`);
      const place = a.place;
      if (
        place !== undefined &&
        !(
          isObj(place) &&
          typeof place.lit === "string" &&
          (OPEN_PLACES as readonly string[]).includes(place.lit)
        )
      )
        errors.push(`${where}.args: unknown-place`);
    }
    if (tool === "screen.filter" && filters++ > 0) errors.push(`${where}: filter-once`);
    const isRef = (e: unknown) => isObj(e) && typeof e.ref === "string";
    for (const k of SCREEN_REFS[tool] ?? []) {
      const e = a[k];
      if (e === undefined) continue;
      // A list of them (to light several at once) is a list of references too.
      const ok =
        isRef(e) || (isObj(e) && e.fn === "list" && Array.isArray(e.args) && e.args.every(isRef));
      if (!ok) errors.push(`${where}.args: ${k}-not-from-a-tool`);
    }
  };

  /** What is only for him to see is cited whole in a slot of a text, and in one to send only what may be sent. */
  const checkShown = (where: string, s: Record<string, unknown>) => {
    const { data, ...rest } = s;
    const text = s.op === "reply" && s.component === "text" && isObj(data) ? data : null;
    const cited = (x: unknown): string[] =>
      isObj(x) || Array.isArray(x)
        ? Object.entries(x).flatMap(([k, y]) =>
            k === "ref" && typeof y === "string" ? [y] : cited(y),
          )
        : [];
    const shown = (ref: string) => onlyShown.get(/^\$(\w+)/.exec(ref)?.[1] ?? "");
    const slots = text ? Object.entries(text) : [];
    const whole = slots.flatMap(([k, e]) =>
      /^[a-d]$/.test(k) && isObj(e) && typeof e.ref === "string" ? [e.ref] : [],
    );
    const others = [
      rest,
      ...(text ? slots.filter(([k]) => !/^[a-d]$/.test(k)).map(([, e]) => e) : [data]),
      ...slots.flatMap(([k, e]) => (/^[a-d]$/.test(k) && isObj(e) && "fn" in e ? [e] : [])),
    ];
    if (others.flatMap(cited).some(shown)) errors.push(`${where}: only-to-show`);
    const sent = text && "copy" in text;
    for (const ref of whole) {
      const parts = shown(ref);
      const part = /^\$\w+\.(\w+)$/.exec(ref)?.[1];
      if (parts && (!part || (sent && !parts.includes(part))))
        errors.push(`${where}.data: not-to-send`);
    }
  };

  for (const [i, given] of (raw.steps as unknown[]).entries()) {
    const s = legacyOpen(given);
    if (s !== given) (raw.steps as unknown[])[i] = s;
    const where = `step ${i + 1}`;
    if (!isObj(s)) {
      errors.push(`${where}: not-a-step`);
      continue;
    }
    if (
      typeof s.id !== "string" ||
      !/^[a-z][a-z0-9_]{0,30}$/.test(s.id) ||
      s.id === "item" ||
      s.id === "zip" ||
      seen.has(s.id)
    )
      errors.push(`${where}: bad-id`);
    const inEach = s.each !== undefined;
    zipped = false;
    if (s.when !== undefined) checkExpr(`${where}.when`, s.when, false);
    if (inEach) {
      if (!isObj(s.each) || !onlyKeys(s.each, ["ref"])) errors.push(`${where}.each: bad-ref`);
      else checkAtom(`${where}.each`, s.each, false);
    }
    if (s.zip !== undefined) {
      if (!inEach || !isObj(s.zip) || !onlyKeys(s.zip, ["ref"]))
        errors.push(`${where}.zip: bad-ref`);
      else checkAtom(`${where}.zip`, s.zip, false);
      zipped = true;
    }
    if (onlyShown.size) checkShown(where, s);
    const common = ["id", "op", "when", "each", "zip"];
    switch (s.op) {
      case "call": {
        if (!onlyKeys(s, [...common, "tool", "args", "why"])) errors.push(`${where}: unknown-key`);
        if (s.why !== undefined) checkExpr(`${where}.why`, s.why, inEach);
        const spec = typeof s.tool === "string" ? catalog.args(s.tool) : null;
        if (!spec) errors.push(`${where}: unknown-tool`);
        else
          checkArgs(
            `${where}.args`,
            s.args ?? {},
            spec.names,
            spec.required,
            inEach,
            spec.objects ?? [],
          );
        if (spec?.onlyShown && typeof s.id === "string") onlyShown.set(s.id, spec.onlyShown);
        if (typeof s.tool === "string" && s.tool.startsWith("screen.") && spec)
          checkScreen(where, s.tool, isObj(s.args) ? s.args : {}, inEach);
        if (s.tool === UNDO_TURN && spec) {
          // A past turn as the code bound it ($history), never an id a model wrote; once, never per item.
          const t = isObj(s.args) ? s.args.turn : undefined;
          if (
            !(isObj(t) && typeof t.ref === "string" && /^\$history\[\d{1,2}\]\.turn$/.test(t.ref))
          )
            errors.push(`${where}.args: turn-not-from-history`);
          if (inEach) errors.push(`${where}: undo-in-each`);
          if (undoes++ > 0) errors.push(`${where}: undo-once`);
          if (calls > 0 && !catalog.undoLate) errors.push(`${where}: undo-not-first`);
        }
        calls++;
        break;
      }
      case "read": {
        if (!onlyKeys(s, [...common, "reader", "input", "params"]))
          errors.push(`${where}: unknown-key`);
        if (!(READERS as readonly unknown[]).includes(s.reader))
          errors.push(`${where}: unknown-reader`);
        else if (catalog.turn && CODE_READERS.includes(s.reader as ReaderKind))
          errors.push(`${where}: reader-not-in-a-turn`);
        else {
          checkExpr(`${where}.input`, s.input, inEach);
          const names = READER_PARAMS[s.reader as ReaderKind];
          checkArgs(
            `${where}.params`,
            s.params ?? {},
            names,
            s.reader === "classify" ? ["options"] : s.reader === "fill" ? ["fields"] : [],
            inEach,
          );
        }
        break;
      }
      case "ask": {
        if (!onlyKeys(s, [...common, "control", "prompt", "options", "field"]))
          errors.push(`${where}: unknown-key`);
        if (!(ASK_CONTROLS as readonly unknown[]).includes(s.control))
          errors.push(`${where}: unknown-control`);
        checkExpr(`${where}.prompt`, s.prompt, inEach);
        // A choice among categories names the property (its options are read by code); among anything else, its
        // options are a list.
        const fielded = (FIELD_ASKS as readonly unknown[]).includes(s.control);
        if (fielded && s.options === undefined && s.field === undefined)
          errors.push(`${where}: missing-argument`);
        if (!fielded && (s.options !== undefined || s.field !== undefined))
          errors.push(`${where}: unknown-argument`);
        if (fielded && s.options !== undefined) checkExpr(`${where}.options`, s.options, inEach);
        if (fielded && s.field !== undefined) checkExpr(`${where}.field`, s.field, inEach);
        if (inEach) errors.push(`${where}: ask-in-each`);
        if (s.control === "rehearsal" && rehearsals++ > 0) errors.push(`${where}: rehearsal-once`);
        break;
      }
      case "reply": {
        if (!onlyKeys(s, [...common, "component", "data"])) errors.push(`${where}: unknown-key`);
        if (!(REPLY_COMPONENTS as readonly unknown[]).includes(s.component))
          errors.push(`${where}: unknown-component`);
        else {
          checkArgs(
            `${where}.data`,
            s.data ?? {},
            REPLY_DATA[s.component as (typeof REPLY_COMPONENTS)[number]],
            [],
            inEach,
          );
          // The run a reply draws is one a tool gave (I-29): a reference, never a model's own id.
          const run = isObj(s.data) ? s.data.run : undefined;
          if (s.component === "run" && !(isObj(run) && typeof run.ref === "string"))
            errors.push(`${where}.data: run-not-from-a-tool`);
        }
        break;
      }
      default:
        errors.push(`${where}: unknown-op`);
    }
    if (typeof s.id === "string") seen.add(s.id);
  }
  return errors.length
    ? { ok: false, errors: [...new Set(errors)].slice(0, 20) }
    : { ok: true, plan: raw as unknown as Plan };
}

const ATOM_SCHEMA = {
  anyOf: [
    {
      type: "object",
      properties: { lit: { type: ["string", "number", "boolean", "null"] } },
      required: ["lit"],
      additionalProperties: false,
    },
    {
      type: "object",
      properties: { quote: { type: "string" } },
      required: ["quote"],
      additionalProperties: false,
    },
    {
      type: "object",
      properties: { ref: { type: "string" } },
      required: ["ref"],
      additionalProperties: false,
    },
  ],
};
const callSchema = (args: object) => ({
  type: "object",
  properties: {
    fn: { type: "string", enum: Object.keys(FNS) },
    args: { type: "array", items: args },
  },
  required: ["fn", "args"],
  additionalProperties: false,
});
/** The guide shows one function inside another; `validatePlan` allows `MAX_NESTING` (the schema is not recursive). */
const EXPR_SCHEMA = {
  anyOf: [
    ...ATOM_SCHEMA.anyOf,
    callSchema({ anyOf: [...ATOM_SCHEMA.anyOf, callSchema(ATOM_SCHEMA)] }),
  ],
};
/** A map of named expressions with exactly these names, all optional (validatePlan checks them per
 * tool; a structured-output schema must close every object). */
const exprMap = (names: readonly string[]) => ({
  type: "object",
  properties: Object.fromEntries([...new Set(names)].sort().map((n) => [n, EXPR_SCHEMA])),
  additionalProperties: false,
});

/**
 * The JSON schema of a plan for the planner's structured output, for the argument names of the tools
 * it may use (not recursive). It only guides the model: `validatePlan` decides.
 */
export function planSchema(argNames: readonly string[]) {
  return {
    type: "object",
    properties: {
      version: { const: 1 },
      steps: {
        type: "array",
        maxItems: MAX_STEPS,
        items: {
          type: "object",
          properties: {
            id: { type: "string" },
            op: { type: "string", enum: ["call", "read", "ask", "reply"] },
            when: EXPR_SCHEMA,
            each: {
              type: "object",
              properties: { ref: { type: "string" } },
              required: ["ref"],
              additionalProperties: false,
            },
            tool: { type: "string" },
            args: exprMap(argNames),
            reader: { type: "string", enum: READERS.filter((r) => !CODE_READERS.includes(r)) },
            input: EXPR_SCHEMA,
            params: exprMap(Object.values(READER_PARAMS).flat()),
            control: { type: "string", enum: [...ASK_CONTROLS] },
            prompt: EXPR_SCHEMA,
            options: EXPR_SCHEMA,
            field: EXPR_SCHEMA,
            component: { type: "string", enum: [...REPLY_COMPONENTS] },
            data: exprMap(Object.values(REPLY_DATA).flat()),
          },
          required: ["id", "op"],
          additionalProperties: false,
        },
      },
    },
    required: ["version", "steps"],
    additionalProperties: false,
  };
}
