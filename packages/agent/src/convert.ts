/**
 * The translator from the plan language to an automation (docs/automatizaciones.md AU-143, AU-223, AU-224, phase F16):
 * `planToAutomation`, one pure function with three uses (the conversion of each saved flow's versions, a turn's plan,
 * «Guardar como automatización»). It reads a plan and its trigger, and writes the document of an automation of
 * @boni/automations: the same steps in a line, in their order, each joined to the one before. It never runs anything,
 * never reads a store and never calls a model: the same input gives the same document, byte for byte.
 *
 * Everything the language can say has its row in `TRANSLATION`: the step it becomes or, when it has none here, the
 * reason, from a closed list. Nothing is dropped: what has no step is in `untranslated`, by step and by what, and a
 * conversion with anything there is not `complete`. Where the new step behaves differently, `changes` says it, from
 * the closed list of AU-224.
 *
 * The floor (AU-230, decision 13): a step that writes is born «Preguntar» (`permission: "ask"`), and the document
 * goes through `lowerYes` before it is returned, so no path from a plan, a model, a package or a conversion reaches a
 * «Sí». What came from outside keeps its label: a reference becomes a simple citation whenever it can, which carries
 * the exact label of what it cites (AU-162), and JavaScript only where a function is needed, which the engine labels
 * with the worst of what it sent (AU-169). The plan is checked before it is translated, as today (`validatePlan`,
 * `checkPlan`, A-01): this function trusts no field of it and gives a row of `untranslated` for any shape it does not
 * know.
 *
 * How a step that ran once keeps running once (AU-223): the plan's interpreter ran each step once whatever the one
 * before gave. A step that works row by row and has no effect is not called with no rows (AU-14), so every step but
 * the first hangs from a «Juntar en una» whenever what precedes it may give other than one row: that step always
 * gives one row. «Seguir sin filas» is on everywhere but on the «Si» and the «Separar una lista» of a `when` and an
 * `each`, whose empty outputs must stop the guarded step; what follows hangs from their other way too. In a turn run as
 * it is (`rows: "planner"`), what follows a `when` hangs instead from a «Fin de rama» that waits for the branch and gives the rows that reached the
 * «Si»: what decided the condition stays in its branch, as on the old engine (AU-258).
 */
import {
  ACTION,
  AGENT_PARAMS,
  AGENT_TYPE,
  ANSWER_FIELD,
  type Arrow,
  ASK_LIMITS,
  ASK_TYPE,
  AUTOMATION_LIMITS,
  type Automation,
  type AutomationSettings,
  type Step as AutoStep,
  BONI_ACTION_TYPE,
  BONI_LIMITS,
  BONI_PARAMS,
  BONI_PIECES,
  BONI_READER_TYPE,
  BONI_READERS,
  BONI_TRIGGERS,
  BONI_VALUE,
  type BoniAutomation,
  type BoniPieceDef,
  BRANCH_END,
  BRANCH_END_TYPE,
  COLLECTION_WHY,
  type ConditionRule,
  FORMAT,
  lowerYes,
  MAIN,
  NOTIFY_TYPE,
  newConnection,
  OUT,
  PAGE_ABILITIES,
  type PageAbility,
  type ParamValue,
  READER_TYPES,
  REPLY_PARAMS,
  REPLY_TYPE,
  type RunLimits,
  resultName,
  type StepSettings,
} from "@boni/automations";
import { type AgentStep, chatTrigger } from "./chat.ts";
import {
  ASK_CONTROLS,
  type Expr,
  FNS,
  MAX_EACH,
  type Plan,
  READERS,
  REPLY_COMPONENTS,
  type Step,
} from "./plan.ts";
import { manualInputs } from "./trigger.ts";

// ---------------------------------------------------------------- the table

/** Why something of a plan has no step here: a closed list, which the conversion's notice says in words (AU-225). */
export const UNTRANSLATED_REASONS = [
  /** The new step needs the collection, and the plan names only a row (`entities.get` · `update` · `delete`, `field`). */
  "noCollection",
  /** A `case` that chooses a collection, an action or a step: «Elegir rama», not built yet (AU-223). */
  "chooses",
  /** Its step comes in a later piece of F16 (AU-222: the new answers of «Preguntar», «Se ve como»; AU-137's chat). */
  "laterPhase",
  /** Only a turn's plan says it (a quote of what the owner wrote, the rehearsal, a run drawn): never a saved flow. */
  "turnOnly",
  /** A piece of Boni outside its own automation, or a name only Boni's code binds: a copy loses it (AU-127). */
  "pieceNotHere",
  /** What the plan says has no expression that does the same (a reference to something that gives no value). */
  "notExpressible",
] as const;
export type UntranslatedReason = (typeof UNTRANSLATED_REASONS)[number];

/** What has no step, said by its plan step (null: the trigger or the plan), what it is and why. */
export interface Untranslated {
  step: string | null;
  /** The row of `TRANSLATION` («tool:entities.update», «ask:number»), or a part of a step («classify.question»). */
  what: string;
  reason: UntranslatedReason;
}

/** «Lo que cambia» (AU-224): where the converted automation does something its flow of before did not. */
export const CHANGES = [
  /** «Antes escribía sin preguntar cuando la iniciabas tú; ahora pregunta» (AU-230, decision 11). */
  "asksNow",
  /** «Los textos de más de 4.000 caracteres se recortan» (AU-57). */
  "textsCut",
  /**
   * «Antes elegía la Decisora; ahora clasifica el modelo lector» (AU-224, task 130 S1): a flow's `classify` was
   * answered by the account's decider, asked twice with its options in both orders; «Clasificar» asks the reader once.
   */
  "readerClassifies",
  /** «Lo que escribe una ejecución se deshace entero» (AU-18). */
  "undoWhole",
  /** «Sus límites son los de una automatización» (AU-17). */
  "automationLimits",
  /** «Ya no acepta sola: lo decide «Permiso»» (AU-254): the mail's «Solo» was on; its cells are born «Preguntar». */
  "permissionDecides",
  /** «Su duda es una pregunta en la Bandeja, y caduca» (AU-254, AU-252): the «Decisora»'s doubt is a «Preguntar». */
  "doubtAsks",
  /**
   * «Antes ponía un valor en su página sin preguntar; ahora lo pregunta» (AU-137, F16 S2c B2): a page's chat set a
   * control's value alone (P27); its «Esta página» proposes it, as it proposes a block, until the owner says otherwise.
   */
  "pageValueAsks",
  /** «Corre la de Boni; tu versión queda guardada» (AU-152): one of Boni's own that he had changed as a flow. */
  "boniRuns",
] as const;
export type Change = (typeof CHANGES)[number];

/** The old chat's action for each ability of «Esta página» (the page tools of `packages/agent/src/chat.ts`). */
const CHAT_PAGE_ACTIONS: Readonly<Record<PageAbility, string>> = {
  figures: "pages.figures",
  value: "pages.set_value",
  block: "pages.add_block",
};

/**
 * One row per thing the plan language can say (AU-223): by its kind and its name, the step type it becomes, or
 * `untranslated:<reason>`. The test walks the language (`READERS`, `ASK_CONTROLS`, `REPLY_COMPONENTS`, `FNS`, the
 * triggers, the four operations and every action of the list) and fails when something has no row. `tool:*` is
 * every action of the list without a row of its own: «Acción de Boni». A piece's row says where it is a step; in
 * any other automation it is `pieceNotHere`.
 */
export const TRANSLATION: Readonly<Record<string, string>> = {
  // The four operations, and the forms of a step.
  "op:call": "by its tool",
  "op:read": "by its reader",
  "op:ask": "by its control",
  "op:reply": "by its component",
  // A page's chat (AU-137): its «Agente» and «Responder» under «Mensaje de chat», given the page's collections.
  "op:agent": `${AGENT_TYPE} + ${REPLY_TYPE} under «Mensaje de chat» · untranslated:laterPhase elsewhere`,
  "chat:entities.query": `${AGENT_TYPE} · «Leer» of the page's collections`,
  "chat:entities.aggregate": `${AGENT_TYPE} · «Leer» of the page's collections`,
  // «Esta página» (AU-137, F16 S2c part B2): the page's own actions are the «Agente»'s abilities on the chat's page.
  "chat:pages.figures": `${AGENT_TYPE} · «Esta página»: its figures`,
  "chat:pages.set_value": `${AGENT_TYPE} · «Esta página»: a value, proposed`,
  "chat:pages.add_block": `${AGENT_TYPE} · «Esta página»: a block, proposed`,
  // Any other action of a chat's «Agente», a write among them: said, never dropped, so that chat stays on the old engine.
  "chat:*": "untranslated:notExpressible",
  "form:when": "if",
  "form:each": "split",
  "form:zip": "combine",
  "form:why": "why of its step (Boni's steps) · untranslated:laterPhase elsewhere",
  // The atoms.
  "atom:lit": "the value",
  "atom:ref": "an expression citing the step by its name",
  "atom:quote": "the value (a turn) · untranslated:turnOnly (a flow)",
  // The triggers.
  "trigger:manual": "manual",
  "trigger:schedule": "schedule",
  "trigger:created": BONI_TRIGGERS.mail,
  "trigger:connector": BONI_TRIGGERS.mailbox,
  "trigger:learning": BONI_TRIGGERS.decisions,
  "trigger:spending": BONI_TRIGGERS.spending,
  "trigger:chat": BONI_TRIGGERS.chat,
  "trigger:none": "manual",
  // The actions.
  "tool:entities.query": "collection · find",
  "tool:entities.get":
    "collection · get, its collection traced from the id · untranslated:noCollection when it does not trace (the mail that started it is the trigger's row)",
  "tool:entities.aggregate": "collection · aggregate",
  "tool:entities.create": "collection · create, «Preguntar» · boni.createChosen in «Leer correo»",
  "tool:entities.update":
    "collection · update «Las filas que llegan», «Preguntar», its collection traced from the id (after a get when typed) · untranslated:noCollection when it does not trace",
  "tool:entities.delete":
    "collection · trash «Las filas que llegan», «Preguntar», its collection traced from the id (after a get when typed) · untranslated:noCollection when it does not trace",
  "tool:notify": NOTIFY_TYPE,
  ...Object.fromEntries(
    BONI_PIECES.filter((p) => !READERS.includes(p.old as never) && p.old !== "entities.create").map(
      (p) => [`tool:${p.old}`, p.type],
    ),
  ),
  "tool:*": BONI_ACTION_TYPE,
  // The readers.
  "reader:fill":
    "extract · boni.mailFiller in «Leer correo» · untranslated:notExpressible (fields not fixed)",
  "reader:classify": "classify · boni.mailDecider in «Leer correo»",
  "reader:label_each": "split → classify",
  "reader:summarize": "summarize",
  "reader:summarize_each": "split → summarize",
  "reader:rewrite": "write",
  "reader:read_message": "boni.mailReader",
  "reader:review_reading": "boni.guideReviewer",
  "reader:extract_tasks": BONI_READER_TYPE,
  "reader:answer_about": BONI_READER_TYPE,
  // The questions.
  "ask:yesno": ASK_TYPE,
  "ask:choice": ASK_TYPE,
  "ask:several": ASK_TYPE,
  "ask:text": ASK_TYPE,
  "ask:number": ASK_TYPE,
  "ask:date": ASK_TYPE,
  "ask:file": `${ASK_TYPE} · «Respuesta»: Un archivo, under «Mensaje de chat» · untranslated:turnOnly elsewhere`,
  "ask:rehearsal": "untranslated:turnOnly",
  "ask:field": "untranslated:noCollection",
  // The answers.
  "reply:text": REPLY_TYPE,
  "reply:number": `${REPLY_TYPE} · «Se ve como»: Número`,
  // The rows a query just found, as they reach «Responder» (AU-222): its «Se ve como», with «Editar» keeping the fields
  // it shows; a list of anything else, one with no caption, a list's `group` and a chart's line or unit have no step yet.
  "reply:list": `${REPLY_TYPE} · «Se ve como»: Lista, of the rows of a query just before · untranslated:notExpressible else`,
  "reply:table": `${REPLY_TYPE} · «Se ve como»: Tabla, of the rows of a query just before · untranslated:notExpressible else`,
  "reply:chart": `${REPLY_TYPE} · «Se ve como»: Gráfica, of two fields of the rows of a query just before · untranslated:notExpressible else`,
  "reply:run": "untranslated:turnOnly",
  // The functions: one JavaScript expression each (`FN_JS`), `case` choosing a collection excepted.
  ...Object.fromEntries(Object.keys(FNS).map((f) => [`fn:${f}`, "expression"])),
  "fn:case@type": "untranslated:chooses",
};

/** The types whose internal name a plan of Boni's uses as a step's id, as the editor names them (`nameFor`). */
const SAID_TYPES: Readonly<Record<string, string>> = { [NOTIFY_TYPE]: "Avisar" };

/** The names the four triggers of before and the four of Boni's give their step: what citations name. */
export const TRIGGER_NAMES: Readonly<Record<string, string>> = {
  manual: "Disparado por el usuario",
  schedule: "Programada",
  [BONI_TRIGGERS.mail]: "Llega un correo",
  [BONI_TRIGGERS.mailbox]: "Llega correo al buzón",
  [BONI_TRIGGERS.decisions]: "Cuando tus decisiones lo piden",
  [BONI_TRIGGERS.spending]: "El gasto llega al aviso",
  [BONI_TRIGGERS.chat]: "Mensaje de chat",
};
/** The helpers a plan step may bring before it, by the suffix of their name («r · si»). Data of the document. */
const HELPERS = {
  cond: "condición",
  if: "si",
  items: "lista",
  split: "separar",
  zip: "combinar",
  join: "juntar",
  get: "leer",
  rows: "filas",
  none: "sin filas",
  own: "una fila",
  cite: "valor",
  blank: "sin valor",
  shown: "campos",
  end: "fin de rama",
} as const;
/** The most rows `entities.query` finds (tools.ts): a «Limitar» to it lets every row of a query through. */
const QUERY_MOST = 200;
/** The field a `when`'s condition is set in, and the one an `each`'s list is (AU-223). */
export const WHEN_FIELD = "cumple";
export const ITEMS_FIELD = "items";
/** The field of an «Agente»'s «Texto» answer (AU-53; rounds.ts gives the model its `texto`). */
const AGENT_TEXT = "texto";

// ---------------------------------------------------------------- the input and the result

export interface ConvertInput {
  /** The automation's id: the flow's, which buttons, blocks and the map keep naming (AU-225). */
  id: string;
  name: string;
  /** Checked before (`validatePlan`, `checkPlan`): a flow's or a turn's plan, or a page's chat's «Agente». */
  plan: Plan | { version: 1; steps: AgentStep[] };
  /** The flow's trigger; a turn's plan has none (`undefined`): «Disparado por el usuario». */
  trigger: unknown;
  /** Where the plan comes from: a saved flow, or a turn of the conversation (AU-143). */
  from: "flow" | "turn";
  /** Which of Boni's own automations this is, as the server knows it from where the flow is stored (A-19). */
  boni?: BoniAutomation;
  /**
   * The names Boni's code binds for this flow besides its trigger's (`$text`, `$subject`, `$fill`…): each is a field
   * of the trigger's row, which the server gives (S1). A name neither bound nor a step is `pieceNotHere`.
   */
  bound?: readonly string[];
  /** «Leer correo»'s «Decisora»: the collections it chooses among today, by key (decision 20). */
  decides?: readonly string[];
  /**
   * A page's chat (AU-137): the collections its page shows (D-61), by key, as the server reads them from the page.
   * Its «Agente» reads them and nothing else, and writes none. Without it, a chat's «Agente» is not translated.
   */
  chat?: { collections: readonly string[] };
  /**
   * The collection a saved row is in now, by its id, or null when there is none (AU-223, by id): what an id typed in
   * the plan is traced to. The server gives it, as a conversion opens the store; the translator never reads the store.
   * Without it, a typed id does not trace.
   */
  rowCollection?: (id: string) => string | null;
  /**
   * `planner`: a turn's plan run as it is, whose rows are the old engine's records (`plannerCollections`, AU-257) and
   * whose list, table or chart the agent paints from the plan's own words: the rows reach «Responder» whole, with no
   * «Editar» that picks the fields shown; and each `when` is worked out on a row of its own, its branch closed by a
   * «Fin de rama» (AU-258), a step only a turn's run takes. Without it (a flow, «Guardar como automatización»), rows
   * are AU-52's and a condition's «Si» leads to what follows.
   */
  rows?: "planner";
}

export interface Conversion {
  /** Version 0: a draft until the server keeps it as the flow's version (AU-225). Every «Sí» lowered. */
  automation: Automation;
  untranslated: Untranslated[];
  /** «Lo que cambia» (AU-224), in the order of `CHANGES`. */
  changes: Change[];
  /** Nothing is untranslated: the automation does what the plan did, but for `changes`. */
  complete: boolean;
  /**
   * A turn's conditions that cite the first row a query found (`$q[0].importe`), by plan step: each field cited and
   * the collection it is of. Such a condition is worked out on a row of its own, which holds only those fields, each
   * with its own label (`ownRow`). Absent when there is none.
   */
  cited?: Record<string, { collection: string; field: string }[]>;
}

// ---------------------------------------------------------------- expressions

/** A plan expression as the new one: a value (a literal, or a whole `{{ }}`), and, for a reference, its citation. */
interface Translated {
  /** JavaScript that gives the same value. */
  js: string;
  /** A simple citation (AU-162), when the value is one: it keeps the exact label of what it cites. */
  cite?: string;
  /** A literal, when the value is one. */
  lit?: string | number | boolean | null;
}

/**
 * Where what a plan step gave is saved (AU-223, by id): what an update, a delete or a get by id traces its id to. Only
 * a step that gave it once (never one inside a list walked): its automation step's id says where its rows come out.
 */
type Source =
  /** A find: rows with their place, each carrying where it is saved (AU-04). */
  | { kind: "rows"; collection: string; step: string }
  /** A create or a get: one row, carrying where it is saved. */
  | { kind: "row"; collection: string; step: string }
  /** A search that names its collection: ids in its value, the rows not themselves. */
  | { kind: "ids"; collection: string };

/**
 * How the row an update, a delete or a get by id names reaches its step (AU-223, by id): as it comes out of the step
 * just before (its first row, or every row walked), read first by its id from a collection known before it runs, or
 * not at all, with why.
 */
type Trace =
  | { how: "arrives"; collection: string; first: boolean }
  | { how: "read"; collection: string }
  | { how: "none"; reason: UntranslatedReason };

/** A reference a condition cites on the first row a query found, and the field of the condition's own row it is in. */
interface Cited {
  ref: string;
  field: string;
  cite: string;
  collection: string;
  key: string;
}

/** How a reference to a plan step's result reads in the new document. */
type Out =
  /** Rows of a collection (`entities.query`): `$('n').all()`. */
  | { kind: "rows"; name: string }
  /** One row whose fields the plan read: `entities.get` of the mail that started it (the trigger's row). */
  | { kind: "row"; name: string }
  /** One field of the step's first row («Contar o sumar»'s result, «Preguntar»'s answer). */
  | { kind: "leaf"; name: string; field: string }
  /** A reader's record of before (`{ text }`, `{ choice }`), whose keys are fields of the new step's row. */
  | { kind: "record"; name: string; keys: Readonly<Record<string, string>> }
  /** What Boni's code answered: `$('n').first().value`. `list`: it is a list, as far as the plan says. */
  | { kind: "value"; name: string; list?: true }
  /** A list reader of before: its one key is the list of a field of every row (`{ choices }`, `{ items }`). */
  | { kind: "listOf"; name: string; key: string; js: (r: string) => string }
  /** A step that ran per item: the list of what each gave. */
  | { kind: "each"; name: string; inner: Out }
  /** Nothing a plan can read (a write, a notice, an answer). */
  | { kind: "none" };

const IDENT = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
const q = (name: string) => `'${name.replace(/[\\']/g, (c) => `\\${c}`)}'`;
const prop = (k: string) => (IDENT.test(k) ? `.${k}` : `[${JSON.stringify(k)}]`);
/** The old language's truthiness (values.ts `truthy`): an empty list is false, a record is true. */
const TRUTHY = "((v) => (Array.isArray(v) ? v.length > 0 : !!v))";
/** A number as the old functions took it (fns.ts `num`): a money value's amount; anything else stops the step. */
const NUM =
  "((v) => { if (typeof v === 'number' && Number.isFinite(v)) return v; if (v !== null && typeof v === 'object' && typeof v.amount === 'number') return v.amount; throw new Error('not-a-number'); })";
/** A list as the old functions took it (fns.ts `items`): anything else stops the step. */
const LIST = "((v) => { if (!Array.isArray(v)) throw new Error('not-a-list'); return v; })";
/** A text as the old functions joined it (fns.ts `text`): null is "". */
const TEXT = "((v) => (v === null || v === undefined ? '' : String(v)))";
/** A value that says something (fns.ts `present`): not null, not "", not an empty list. */
const PRESENT =
  "((v) => !(v === null || v === undefined || v === '' || (Array.isArray(v) && v.length === 0)))";

/**
 * A path into a value as the old engine read it (values.ts `at`): through a list, `items` is the list itself, a number
 * one of its items, and a key that key of every item that has it, in one list one level flat; null when it is not there.
 */
const AT =
  "((v, p) => p.reduce((c, k) => { if (!Array.isArray(c)) return (c !== null && typeof c === 'object' && typeof k === 'string' ? c[k] : null) ?? null; if (k === 'items') return c; if (typeof k === 'number') return c[k] ?? null; const f = c.filter((x) => x !== null && typeof x === 'object' && !Array.isArray(x) && x[k] !== undefined); return f.length || !c.length ? f.flatMap((x) => x[k]) : null; }, v))";

/** Boni's actions whose whole answer is a list (`list(…)` in tools.ts and in the actions of the server). */
const LIST_ACTIONS: ReadonlySet<string> = new Set([
  "entities.search",
  "inbox.pending",
  "inbox.accept",
  "inbox.reject",
  "schema.describe",
  "flows.runs",
]);

/** Each function of the plan language as JavaScript over its arguments' JavaScript (AU-223: one row per function). */
export const FN_JS: Readonly<Record<keyof typeof FNS, (a: string[]) => string>> = {
  count: ([a]) => `${LIST}(${a}).length`,
  sum: ([a, b]) =>
    `Math.round(${LIST}(${a}).reduce((s, x) => s + ${NUM}(${b ? `x?.[${b}]` : "x"}), 0) * 100) / 100`,
  min: ([a, b]) =>
    `((xs) => (xs.length ? Math.min(...xs) : null))(${LIST}(${a}).map((x) => ${NUM}(${b ? `x?.[${b}]` : "x"})))`,
  max: ([a, b]) =>
    `((xs) => (xs.length ? Math.max(...xs) : null))(${LIST}(${a}).map((x) => ${NUM}(${b ? `x?.[${b}]` : "x"})))`,
  pick: ([a, b]) => `((${a})?.[${b}] ?? null)`,
  item: ([a, b]) => `(${LIST}(${a})[${b}] ?? null)`,
  field: ([a, b]) => `${LIST}(${a}).map((x) => x?.[${b}] ?? null)`,
  filter_eq: ([a, b, c]) =>
    `${LIST}(${a}).filter((x) => JSON.stringify(x?.[${b}] ?? null) === JSON.stringify(${c}))`,
  first: (a) => `([${a.join(", ")}].find(${TRUTHY}) ?? null)`,
  concat: (a) => `[${a.join(", ")}].map(${TEXT}).join('')`,
  list: (a) => `[${a.join(", ")}]`,
  obj: (a) => {
    const pairs: string[] = [];
    for (let i = 0; i + 1 < a.length; i += 2) pairs.push(`[${a[i]}, ${a[i + 1]}]`);
    return `Object.fromEntries([${pairs.join(", ")}].filter(([k]) => k !== null))`;
  },
  case: ([v, ...rest]) => {
    let out = "null";
    for (let i = rest.length - 2; i >= 0; i -= 2)
      out = `(JSON.stringify(w) === JSON.stringify(${rest[i]}) ? ${rest[i + 1]} : ${out})`;
    return `((w) => ${out})(${v})`;
  },
  merge: (a) =>
    `Object.assign({}, ...[${a.join(", ")}].map((x) => Object.fromEntries(Object.entries(x ?? {}).filter(([, v]) => ${PRESENT}(v)))))`,
  length: ([a]) => `((v) => (Array.isArray(v) ? v.length : [...${TEXT}(v)].length))(${a})`,
  eq: ([a, b]) => `(JSON.stringify(${a}) === JSON.stringify(${b}))`,
  ne: ([a, b]) => `(JSON.stringify(${a}) !== JSON.stringify(${b}))`,
  gt: ([a, b]) => `(${NUM}(${a}) > ${NUM}(${b}))`,
  lt: ([a, b]) => `(${NUM}(${a}) < ${NUM}(${b}))`,
  and: (a) => `[${a.join(", ")}].every(${TRUTHY})`,
  or: (a) => `[${a.join(", ")}].some(${TRUTHY})`,
  not: ([a]) => `!${TRUTHY}(${a})`,
  today: () => "$today.toDay()",
  // The word «today» is today's day, as in the function itself (D-156).
  add_days: ([a, n]) =>
    `${/^(['"])today\1$/.test(a as string) ? "$today" : `$date(${a})`}.plus({ days: ${n} }).toDay()`,
};

/** The trigger's row: what its citations start with. */
const triggerRow = (name: string) => `$(${q(name)}).first()`;

// ---------------------------------------------------------------- the translator

/** The calls whose why a turn's translation keeps (a write's) or lets go (a read's, which nothing shows). */
const TURN_WHY: readonly string[] = [
  "entities.query",
  "entities.aggregate",
  "entities.get",
  "entities.create",
  "entities.update",
];

/**
 * The readers a turn's translation gives to the agent's own code (AU-143): an «Acción de Boni» named
 * `turnReaderAction(reader)`, whose arguments are the reader's input (`TURN_READER_INPUT`) and its parameters, and which
 * the agent runs inside the turn with the old engine's reader (`execRead`), so it reads what it read there, as much of
 * it, with the same checks (R1, R2, R3, P13), retries and audit. Not the readers whose parameters only code binds
 * (`fill`, `read_message`, `review_reading`): a turn's plan keeps the old engine for those.
 */
export const TURN_READERS: readonly string[] = [
  "summarize",
  "summarize_each",
  "label_each",
  "classify",
  "rewrite",
  "extract_tasks",
  "answer_about",
];
/** The argument of a turn's reader that is what it reads. */
export const TURN_READER_INPUT = "input";
/** The action a turn's reader is named by: one no tool of Boni's has (tools are named `area.verb`, never `read.*`). */
export const turnReaderAction = (reader: string): string => `read.${reader}`;

/** A plan step's own step, how its result reads, whether it gives one row, and other ends what follows hangs from. */
interface Made {
  step: AutoStep;
  out: Out;
  one: boolean;
  also?: Arrow["from"][];
}

/** The calls that write a row of a collection, what «Filas escritas» counts (AU-17). */
const ROW_WRITES: readonly string[] = ["entities.create", "entities.update", "entities.delete"];

/**
 * A plan and its trigger as an automation (AU-143, AU-223). Pure: the same input gives the same document. It never
 * throws on a checked plan; anything it cannot translate is in `untranslated`, and the rest is still translated, so
 * the screen can show it whole (AU-225).
 */
export function planToAutomation(input: ConvertInput): Conversion {
  return new Translator(input).run();
}

class Translator {
  private readonly steps: AutoStep[] = [];
  private readonly arrows: Arrow[] = [];
  private readonly untranslated: Untranslated[] = [];
  private readonly outs = new Map<string, Out>();
  /** Where each plan step's rows or ids are saved, when it is known before running (AU-223, by id). */
  private readonly sources = new Map<string, Source>();
  /** The collection of the row whose creation started it («Llega un correo», `created`). */
  private mailCollection: string | null = null;
  /** The names a reference may start with and the trigger's row gives. */
  private readonly fromTrigger = new Set<string>();
  private triggerName = TRIGGER_NAMES.manual as string;
  private schedule = false;
  private mailTrigger = false;
  private writes = false;
  private readers = false;
  /** A `classify` became «Clasificar» (not the «Decisora» of «Leer correo»). */
  private classifies = false;
  /** A page's chat set a value of its page alone (P27): its «Esta página» proposes it («pageValueAsks»). */
  private pageValue = false;
  /** The conditions worked out on a row of their own (`Conversion.cited`). */
  private readonly cited: Record<string, { collection: string; field: string }[]> = {};
  /** While a condition worked out on a row of its own is translated: each reference it cites, by its field there. */
  private hoisted: ReadonlyMap<string, string> | null = null;
  /** What the step being translated is inside: its plan step, and whether it walks a list (`$item`, `$zip`). */
  private current: {
    id: string;
    each: boolean;
    zip: Out | null;
    /** The rows walked are the saved rows themselves (an update by id of each row found): `$item` is `$json`. */
    itemRow?: boolean;
    /** The row an update, a delete or a get by id names, and how it reaches its step. */
    by?: Trace;
    /** The step whose row `$item` cites, when a row read by its id stands between (`$('… · separar').item`). */
    itemOf?: string;
    /**
     * It walks the rows a query found, just before it (`walks`): each row reaches the step itself, with its own
     * labels, and the step does not run when none does («Seguir sin filas» off), as the old engine walked an empty list.
     */
    walk?: boolean;
  } = {
    id: "",
    each: false,
    zip: null,
  };

  private readonly input: ConvertInput;

  constructor(input: ConvertInput) {
    this.input = input;
  }

  run(): Conversion {
    const trigger = this.trigger();
    let tail: Arrow["from"][] = [{ step: trigger.id, output: MAIN }];
    let one = true;
    const steps: unknown[] = Array.isArray(this.input.plan?.steps) ? this.input.plan.steps : [];
    for (const s of steps) {
      // A shape this function does not know is said, never thrown (AU-223): what the step had added is taken back.
      const at = {
        steps: this.steps.length,
        arrows: this.arrows.length,
        missed: this.untranslated.length,
      };
      const flags = { writes: this.writes, readers: this.readers, classifies: this.classifies };
      try {
        const r = this.planStep(s as Step | AgentStep, tail, one);
        tail = r.tail;
        one = r.one;
      } catch {
        this.steps.length = at.steps;
        this.arrows.length = at.arrows;
        this.untranslated.length = at.missed;
        this.writes = flags.writes;
        this.readers = flags.readers;
        this.classifies = flags.classifies;
        const o = s && typeof s === "object" ? (s as { id?: unknown; op?: unknown }) : {};
        this.miss(
          `op:${typeof o.op === "string" ? o.op : "?"}`,
          "notExpressible",
          typeof o.id === "string" ? o.id : null,
        );
      }
    }
    const automation = lowerYes({
      format: FORMAT,
      id: this.input.id,
      version: 0,
      name: this.input.name,
      steps: this.steps,
      arrows: this.arrows,
      settings: this.roomy(),
    });
    const changes = new Set<Change>();
    const manual = this.input.from === "flow" && isManual(this.input.trigger);
    if (manual && this.writes) changes.add("asksNow");
    if (this.readers) changes.add("textsCut");
    if (this.classifies) changes.add("readerClassifies");
    if (this.writes) changes.add("undoWhole");
    if (this.input.from === "flow") changes.add("automationLimits");
    if (this.pageValue) changes.add("pageValueAsks");
    return {
      automation,
      untranslated: this.untranslated,
      changes: CHANGES.filter((c) => changes.has(c)),
      complete: this.untranslated.length === 0,
      ...(Object.keys(this.cited).length ? { cited: this.cited } : {}),
    };
  }

  private miss(what: string, reason: UntranslatedReason, step: string | null = this.current.id) {
    this.untranslated.push({ step: step || null, what, reason });
  }

  /** Takes out the helpers whose id starts so, and their arrows. */
  private drop(prefix: string) {
    const gone = new Set(this.steps.filter((x) => x.id.startsWith(prefix)).map((x) => x.id));
    for (let i = this.steps.length - 1; i >= 0; i--)
      if (gone.has((this.steps[i] as AutoStep).id)) this.steps.splice(i, 1);
    for (let i = this.arrows.length - 1; i >= 0; i--) {
      const a = this.arrows[i] as Arrow;
      if (gone.has(a.from.step) || gone.has(a.to.step)) this.arrows.splice(i, 1);
    }
  }

  private add(step: AutoStep, from: readonly Arrow["from"][], input: string = MAIN): AutoStep {
    this.steps.push(step);
    for (const f of from) this.arrows.push({ from: f, to: { step: step.id, input } });
    return step;
  }

  // ------------------------------------------------------------ the trigger

  private trigger(): AutoStep {
    const t = this.input.trigger as Record<string, unknown> | undefined | null;
    const at = (type: string, params: Record<string, ParamValue> = {}): AutoStep => {
      this.triggerName = TRIGGER_NAMES[type] ?? type;
      return this.add({ id: "trigger", name: this.triggerName, type, params }, []);
    };
    for (const b of this.input.bound ?? []) this.fromTrigger.add(b);
    if (!t || t.manual === true) {
      const names = t ? manualInputs(t) : [];
      for (const n of names) this.fromTrigger.add(n);
      return at("manual", {
        fields: names.map((n) => ({ key: n, name: n, type: "text" })),
      });
    }
    if (t.schedule && typeof t.schedule === "object") {
      const s = t.schedule as { every?: string; at?: string; day?: number };
      this.schedule = true;
      return at("schedule", {
        rules: [
          {
            key: "r1",
            every: s.every ?? "day",
            // The scheduler of before: «08:00» when not given; a week starts on Monday.
            at: s.at ?? "08:00",
            ...(s.every === "week" ? { day: WEEK_DAYS[s.day ?? 1] ?? "monday" } : {}),
          },
        ],
      });
    }
    if (typeof t.created === "string") {
      this.mailTrigger = true;
      this.mailCollection = t.created;
      this.fromTrigger.add("mail");
      return at(BONI_TRIGGERS.mail);
    }
    if (t.connector !== undefined) return at(BONI_TRIGGERS.mailbox);
    if (t.learning !== undefined) {
      // «Cada cuántas decisiones» keeps the old number when it is within the step's limits; one outside them is said,
      // and the step keeps the value it is born with, so the document still validates.
      const every = typeof t.every === "number" ? t.every : undefined;
      const fits =
        every !== undefined &&
        Number.isInteger(every) &&
        every >= BONI_LIMITS.every.min &&
        every <= BONI_LIMITS.every.max;
      if (every !== undefined && !fits)
        this.miss("trigger:decisions.every", "notExpressible", null);
      return at(BONI_TRIGGERS.decisions, fits ? { [BONI_PARAMS.every]: every } : {});
    }
    if (t.spending !== undefined) return at(BONI_TRIGGERS.spending);
    const chat = chatTrigger(t);
    if (chat)
      return at(BONI_TRIGGERS.chat, {
        [BONI_PARAMS.page]: chat.page,
        [BONI_PARAMS.welcome]: chat.welcome,
        [BONI_PARAMS.buttons]: chat.buttons.map((b) => ({ label: b.label, text: b.text })),
      });
    this.miss("trigger", "notExpressible", null);
    return at("manual", { fields: [] });
  }

  // ------------------------------------------------------------ a plan step and its form

  private planStep(
    s: Step | AgentStep,
    tail: Arrow["from"][],
    one: boolean,
  ): { tail: Arrow["from"][]; one: boolean } {
    const id = s.id;
    this.current = { id, each: false, zip: null };
    const by = this.byId(s, tail);
    if (by) {
      if (by.how === "none") {
        this.miss(`tool:${(s as { tool: string }).tool}`, by.reason);
        return { tail, one };
      }
      this.current.by = by;
      if (by.how === "arrives") return this.arriving(s as Extract<Step, { op: "call" }>, tail, by);
    }
    if (s.op === "agent") {
      if (this.input.chat && chatTrigger(this.input.trigger))
        return this.chatAgent(s, this.input.chat.collections, tail);
      this.miss("op:agent", "laterPhase");
      return { tail, one };
    }
    // Walking the rows the step just before found: they reach the step one by one, with no list made of them.
    const walk = this.walks(s, tail);
    // An answer that paints rows (AU-222) takes them all as they come; `rowsReply` says which it can.
    const paints =
      s.op === "reply" &&
      (s.component === "list" || s.component === "table" || s.component === "chart") &&
      s.when === undefined &&
      s.each === undefined;
    // What precedes may give other than one row: «Juntar en una» makes it one (AU-223).
    let feed = tail;
    if (!one && !walk && !paints) {
      const j = this.add(
        helper(id, "join", "join", { into: "fields" }, { continueEmpty: true }),
        tail,
      );
      feed = [{ step: j.id, output: MAIN }];
    }
    const next: Arrow["from"][] = [];
    // A turn's branch (AU-258): what reached the «Si», which its «Fin de rama» gives to what follows.
    let branch: { before: Arrow["from"][]; if: string } | null = null;
    if (s.when !== undefined) {
      // A turn's condition is worked out on a row of its own, so it is labelled from what it cites alone, each field of
      // the first row a query found copied onto it with its own label.
      const own = walk ? null : this.firstRow(s.when);
      const before = feed;
      // A turn run as it is (AU-258) has every condition on its own row, and its branch closed.
      const closes = this.input.rows === "planner";
      if (own || closes) feed = this.ownRow(id, feed, own ?? []);
      this.hoisted = own ? new Map(own.map((o) => [o.ref, o.field])) : null;
      let cond: Translated;
      try {
        cond = this.expr(s.when);
      } finally {
        this.hoisted = null;
      }
      const c = this.add(
        helper(id, "cond", "edit", {
          fields: [{ field: WHEN_FIELD, value: { expr: `{{ ${TRUTHY}(${cond.js}) }}` } }],
          keep: "all",
        }),
        feed,
      );
      const i = this.add(
        helper(
          id,
          "if",
          "if",
          { where: [{ field: WHEN_FIELD, op: "checked" }] },
          { continueEmpty: false },
        ),
        [{ step: c.id, output: MAIN }],
      );
      feed = [{ step: i.id, output: OUT.yes }];
      next.push({ step: i.id, output: OUT.no });
      if (closes) branch = { before, if: i.id };
    }
    let each = false;
    if (walk) {
      // Each row its own unit, as each item was the old engine's (AU-143): `$item` is the row. The query goes on with
      // no rows («Seguir sin filas»), so a step that writes would run once with none (AU-14): a «Limitar» that lets
      // every row through and does not go on without them stops this step alone; what follows still runs, from the
      // query's step.
      const r = this.add(
        helper(id, "rows", "limit", { count: QUERY_MOST, from: "first" }, { continueEmpty: false }),
        feed,
      );
      feed = [{ step: r.id, output: MAIN }];
      next.push(...tail);
      each = true;
      this.current.itemRow = true;
      this.current.walk = true;
    } else if (s.each !== undefined || s.zip !== undefined) {
      if (s.zip !== undefined && s.each === undefined) this.miss("form:zip", "notExpressible");
      else {
        const list = this.expr(s.each as { ref: string });
        const l = this.add(
          helper(id, "items", "edit", {
            fields: [{ field: ITEMS_FIELD, value: { expr: `{{ ${list.js} }}` } }],
            keep: "none",
          }),
          feed,
        );
        const sp = this.add(
          helper(
            id,
            "split",
            "split",
            { field: ITEMS_FIELD, keep: "none" },
            { continueEmpty: false },
          ),
          [{ step: l.id, output: MAIN }],
        );
        feed = [{ step: sp.id, output: MAIN }];
        // Nothing to walk: what follows still runs, from the list's step.
        next.push({ step: l.id, output: MAIN });
        each = true;
        if (s.zip !== undefined) {
          const zipped = this.refOut(s.zip.ref);
          if (zipped?.kind === "each") {
            const z = this.add(
              helper(id, "zip", "combine", { by: "position", keep: "a" }, { continueEmpty: false }),
              [],
            );
            this.arrows.push({
              from: { step: sp.id, output: MAIN },
              to: { step: z.id, input: "a" },
            });
            this.arrows.push({
              from: { step: stepIdOf(zipped.name, this.steps), output: MAIN },
              to: { step: z.id, input: "b" },
            });
            feed = [{ step: z.id, output: MAIN }];
            this.current.zip = zipped.inner;
          } else this.miss("form:zip", "notExpressible");
        }
      }
    }
    this.current.each = each;
    const made = this.op(s, feed);
    if (!made) {
      // Nothing of its own (`untranslated` says why, or it is the trigger's row): its form goes too, and what
      // follows hangs from where this step would have.
      this.drop(`p-${id}-`);
      return { tail, one };
    }
    if (each) {
      if (made.out.kind !== "none")
        this.outs.set(id, { kind: "each", name: made.step.name, inner: made.out });
      else this.outs.set(id, made.out);
    } else this.outs.set(id, made.out);
    const out: Arrow["from"][] = [
      { step: made.step.id, output: MAIN },
      ...(made.also ?? []),
      ...next,
    ];
    if (branch) {
      // What follows waits for the branch and goes on from the row that reached the «Si» (one: «Juntar en una»).
      const end = this.add(
        helper(id, "end", BRANCH_END_TYPE, { [BRANCH_END.if]: branch.if }),
        branch.before,
      );
      for (const f of out)
        this.arrows.push({ from: f, to: { step: end.id, input: BRANCH_END.after } });
      return { tail: [{ step: end.id, output: MAIN }], one: true };
    }
    return { tail: out, one: out.length === 1 && made.one && !each };
  }

  /**
   * Whether a step walks the rows the step just before found (AU-143): its list is a query's whole result (`$q`), that
   * query is all that reaches it, and it has no `when` and no `zip`. Each row then reaches the step itself, with the
   * labels of its own fields, as each item had its own on the old engine; a list made of them («Separar») would give
   * every item the label of the whole list.
   */
  private walks(s: Step | AgentStep, tail: Arrow["from"][]): boolean {
    if (s.op === "agent" || s.when !== undefined || s.zip !== undefined || !s.each) return false;
    if (!("ref" in s.each)) return false;
    const h = /^\$([A-Za-z_][A-Za-z0-9_]*)$/.exec(s.each.ref)?.[1];
    const out = h ? this.outs.get(h) : undefined;
    if (out?.kind !== "rows") return false;
    const [only, ...more] = tail;
    return (
      !!only && !more.length && only.output === MAIN && only.step === stepIdOf(out.name, this.steps)
    );
  }

  /** The step itself, joined to `feed`; null when it has none (and `untranslated` says why). */
  private op(s: Step, feed: Arrow["from"][]): Made | null {
    switch (s.op) {
      case "call":
        return this.call(s, feed);
      case "read":
        return this.read(s, feed);
      case "ask":
        return this.ask(s, feed);
      case "reply":
        return this.reply(s, feed);
      default:
        this.miss(`op:${(s as { op: string }).op}`, "notExpressible");
        return null;
    }
  }

  /**
   * A step's name: the plan step's id, but one that is only the internal name of its type is said as the editor says
   * that type («Avisar», never «notify»; task 222), unless another step of the plan goes by that name.
   */
  private nameFor(s: Step, type: string): string {
    const said = s.id === type ? SAID_TYPES[type] : undefined;
    return said && !this.input.plan.steps.some((x) => x.id === said) ? said : s.id;
  }

  /** The step of a plan step, by its id and its name (`nameFor`): what citations name. */
  private main(
    s: Step,
    type: string,
    params: Record<string, ParamValue>,
    feed: Arrow["from"][],
  ): AutoStep {
    const each = this.current.each;
    return this.add(
      {
        id: `p-${s.id}`,
        name: this.nameFor(s, type),
        type,
        params,
        settings: {
          continueEmpty: !this.current.walk,
          ...(each ? {} : { firstRowOnly: true }),
        },
      },
      feed,
    );
  }

  // ------------------------------------------------------------ calls

  private call(s: Extract<Step, { op: "call" }>, feed: Arrow["from"][]): Made | null {
    const piece = BONI_PIECES.find((p) => p.old === s.tool && !READERS.includes(p.old as never));
    const inMail = this.input.boni === "readMail";
    if (s.tool === "entities.create" && inMail) return this.createPiece(s, feed);
    if (piece && piece.old !== "entities.create") return this.piece(s, piece, s.args, feed);
    const whyLost = () => this.whyLost(s);
    switch (s.tool) {
      case "entities.query":
        whyLost();
        return this.query(s, feed);
      case "entities.aggregate":
        whyLost();
        return this.aggregate(s, feed);
      case "entities.get": {
        const id = s.args.id;
        if (this.mailTrigger && id && "ref" in id && id.ref === "$mail") {
          // The mail that started it is the trigger's row (AU-220): no step reads it again.
          this.outs.set(s.id, { kind: "row", name: this.triggerName });
          return null;
        }
        whyLost();
        return this.byIdStep(s, feed);
      }
      case "entities.create":
        whyLost();
        return this.keepWhy(s, this.create(s, feed));
      case "entities.update":
      case "entities.delete":
        whyLost();
        return this.keepWhy(s, this.byIdStep(s, feed));
      case "notify":
        // A turn's notice is Boni's action, decided and sent as the old engine did (AU-260): a turn has no «Avisar».
        if (this.input.rows === "planner") return this.action(s, feed);
        whyLost();
        return {
          step: this.main(
            s,
            NOTIFY_TYPE,
            this.people({ text: s.args.text ? this.value(s.args.text) : "" }),
            feed,
          ),
          out: { kind: "none" },
          one: true,
        };
      default:
        return this.action(s, feed);
    }
  }

  /** «Una vez por fila» for a «Personas» step that walks a list; the rest as they are born. */
  private people(params: Record<string, ParamValue>): Record<string, ParamValue> {
    return this.current.each ? { ...params, mode: "perRow" } : params;
  }

  private action(s: Extract<Step, { op: "call" }>, feed: Arrow["from"][]): Made {
    const params: Record<string, ParamValue> = {
      [BONI_PARAMS.action]: s.tool,
      [BONI_PARAMS.args]: this.args(s.args),
      ...(s.why !== undefined ? { [BONI_PARAMS.why]: this.value(s.why) } : {}),
    };
    const step = this.main(s, BONI_ACTION_TYPE, this.boniMode(params), feed);
    // A search that names its collection gives ids of rows saved there: an update or a delete reads them first by id.
    const type = s.args?.type;
    if (
      s.tool === "entities.search" &&
      !this.current.each &&
      type &&
      "lit" in type &&
      typeof type.lit === "string"
    )
      this.sources.set(s.id, { kind: "ids", collection: type.lit });
    const found = LIST_ACTIONS.has(s.tool) ? { list: true as const } : {};
    return { step, out: { kind: "value", name: step.name, ...found }, one: true };
  }

  private boniMode(params: Record<string, ParamValue>): Record<string, ParamValue> {
    return this.current.each ? { ...params, [BONI_PARAMS.mode]: "perRow" } : params;
  }

  private args(args: Record<string, Expr> | undefined): ParamValue {
    return Object.keys(args ?? {})
      .sort()
      .map((k) => ({ key: k, value: this.value((args as Record<string, Expr>)[k] as Expr) }));
  }

  private piece(
    s: Step,
    piece: BoniPieceDef,
    args: Record<string, Expr>,
    feed: Arrow["from"][],
    extra: Record<string, ParamValue> = {},
  ): Made | null {
    if (this.input.boni !== piece.owner) {
      this.miss(s.op === "read" ? `reader:${piece.old}` : `tool:${piece.old}`, "pieceNotHere");
      return null;
    }
    const params: Record<string, ParamValue> = { ...extra };
    const rest: Record<string, Expr> = {};
    for (const [k, v] of Object.entries(args)) {
      // What the piece lets change, fixed in the plan: its parameter (AU-127); anything else, an argument.
      if ((piece.params as readonly string[]).includes(k) && "lit" in v && v.lit !== null)
        params[k] = v.lit;
      else rest[k] = v;
    }
    params[BONI_PARAMS.args] = this.args(rest);
    const why = s.op === "call" ? s.why : undefined;
    if (why !== undefined) params[BONI_PARAMS.why] = this.value(why);
    const step = this.main(s, piece.type, this.boniMode(params), feed);
    return { step, out: { kind: "value", name: step.name }, one: true };
  }

  /**
   * «Leer correo»'s «Crear» (AU-250): «Crear en la elegida», in the collection the row says. Its cells are written
   * by the conversion of «Leer correo» (AU-254), all in «Preguntar»; a plan's literal translation gives it none.
   */
  private createPiece(s: Extract<Step, { op: "call" }>, feed: Arrow["from"][]): Made | null {
    this.writes = true;
    const def = BONI_PIECES.find((p) => p.type === "boni.createChosen");
    return this.piece(s, def as BoniPieceDef, s.args, feed);
  }

  /** The collection a call names: a literal key, or untranslated. */
  private collectionOf(s: Extract<Step, { op: "call" }>): string | null {
    const t = s.args.type;
    if (t && "lit" in t && typeof t.lit === "string") return t.lit;
    this.miss(
      t && "fn" in t && t.fn === "case" ? "fn:case@type" : `tool:${s.tool}`,
      t && "fn" in t && t.fn === "case" ? "chooses" : "notExpressible",
    );
    return null;
  }

  /** `field` with `equals` or `contains` (tools.ts `matching`) as one condition of the step; null with neither. */
  private where(s: Extract<Step, { op: "call" }>): ConditionRule[] | null {
    const { field, equals, contains } = s.args;
    if (equals === undefined && contains === undefined) return [];
    if (!field || !("lit" in field) || typeof field.lit !== "string") {
      this.miss(`tool:${s.tool}.field`, "notExpressible");
      return null;
    }
    const f = field.lit;
    if (contains !== undefined) {
      const v = this.condValue(contains);
      return v === undefined ? null : [{ field: f, op: "contains", value: v }];
    }
    const e = equals as Expr;
    if ("lit" in e && e.lit === null) return [{ field: f, op: "empty" }];
    if ("lit" in e && typeof e.lit === "boolean")
      return [{ field: f, op: e.lit ? "checked" : "unchecked" }];
    const v = this.condValue(e);
    return v === undefined ? null : [{ field: f, op: "is", value: v }];
  }

  private condValue(e: Expr): ConditionRule["value"] | undefined {
    if ("lit" in e && (typeof e.lit === "string" || typeof e.lit === "number")) return e.lit;
    const v = this.value(e);
    if (typeof v === "object" && v !== null && !Array.isArray(v) && "expr" in v)
      return v as { expr: string };
    if (typeof v === "string" || typeof v === "number") return v;
    this.miss(`tool:entities.query.equals`, "notExpressible");
    return undefined;
  }

  private query(s: Extract<Step, { op: "call" }>, feed: Arrow["from"][]): Made | null {
    const collection = this.collectionOf(s);
    const where = this.where(s);
    if (collection === null || where === null) return null;
    const limit = s.args.limit;
    const step = this.main(
      s,
      "collection",
      {
        collection,
        [ACTION]: "find",
        where: where as unknown as ParamValue,
        // The default of before (50) and its ceiling (200), as `optNum` read it.
        limit:
          limit && "lit" in limit && typeof limit.lit === "number"
            ? Math.min(Math.max(Math.trunc(limit.lit), 1), 200)
            : limit
              ? this.value(limit)
              : 50,
      },
      feed,
    );
    if (!this.current.each) this.sources.set(s.id, { kind: "rows", collection, step: step.id });
    return { step, out: { kind: "rows", name: step.name }, one: false };
  }

  private aggregate(s: Extract<Step, { op: "call" }>, feed: Arrow["from"][]): Made | null {
    const collection = this.collectionOf(s);
    const where = this.where(s);
    if (collection === null || where === null) return null;
    const op = s.args.op;
    const of = s.args.of;
    const sum = op && "lit" in op && op.lit === "sum";
    const field = of && "lit" in of && typeof of.lit === "string" ? of.lit : undefined;
    if ((op && !("lit" in op)) || (sum && field === undefined)) {
      this.miss("tool:entities.aggregate.op", "notExpressible");
      return null;
    }
    const measure = sum ? "sum" : "count";
    const step = this.main(
      s,
      "collection",
      {
        collection,
        [ACTION]: "aggregate",
        where: where as unknown as ParamValue,
        measure,
        ...(sum ? { field: field as string } : {}),
      },
      feed,
    );
    return {
      step,
      out: { kind: "leaf", name: step.name, field: resultName(measure, sum ? field : undefined) },
      one: true,
    };
  }

  private create(s: Extract<Step, { op: "call" }>, feed: Arrow["from"][]): Made | null {
    const collection = this.collectionOf(s);
    if (collection === null) return null;
    const fields = this.fieldsOf(s);
    if (fields === null) return null;
    this.writes = true;
    // Born «Preguntar» (AU-230, decision 13): a conversion never gives a «Sí».
    const step = this.main(
      s,
      "collection",
      { collection, [ACTION]: "create", fields, permission: "ask" },
      feed,
    );
    if (!this.current.each) this.sources.set(s.id, { kind: "row", collection, step: step.id });
    return { step, out: { kind: "none" }, one: false };
  }

  /** The `values` of a create or an update, `obj(key, value, …)` with literal keys, as the step's fields. */
  private fieldsOf(
    s: Extract<Step, { op: "call" }>,
  ): { field: string; value: ParamValue }[] | null {
    const values = s.args.values;
    if (!values || !("fn" in values) || values.fn !== "obj") {
      this.miss(`tool:${s.tool}.values`, "notExpressible");
      return null;
    }
    const fields: { field: string; value: ParamValue }[] = [];
    for (let i = 0; i + 1 < values.args.length; i += 2) {
      const k = values.args[i] as Expr;
      if (!("lit" in k) || typeof k.lit !== "string") {
        this.miss(`tool:${s.tool}.values`, "notExpressible");
        return null;
      }
      fields.push({ field: k.lit, value: this.value(values.args[i + 1] as Expr) });
    }
    return fields;
  }

  // ------------------------------------------------------------ by id (AU-223)

  /**
   * Where the row an update, a delete or a get by id names is saved, traced back from its id before anything runs
   * (decided 2026-12-02, option A): undefined for any other step. A row of the step just before arrives as it is, with
   * where it is saved (AU-04); an id typed in the plan, the mail's, or one a search of a named collection gave, is read
   * first from that collection; anything else does not trace.
   */
  private byId(s: Step | AgentStep, tail: Arrow["from"][]): Trace | undefined {
    if (s.op !== "call" || !BY_ID.includes(s.tool as (typeof BY_ID)[number])) return undefined;
    const id = s.args.id;
    const get = s.tool === "entities.get";
    // The mail that started it is the trigger's row (AU-220): `call` keeps it as it was.
    if (get && this.mailTrigger && id && "ref" in id && id.ref === "$mail") return undefined;
    if (!id) return { how: "none", reason: "noCollection" };
    if ("lit" in id) {
      const found =
        typeof id.lit === "string" && id.lit ? (this.input.rowCollection?.(id.lit) ?? null) : null;
      return found === null
        ? { how: "none", reason: "noCollection" }
        : { how: "read", collection: found };
    }
    if (!("ref" in id)) return { how: "none", reason: "noCollection" };
    const m = /^\$([A-Za-z_][A-Za-z0-9_]*)((?:\.[A-Za-z_$][A-Za-z0-9_$]*|\[\d{1,4}\])*)$/.exec(
      id.ref,
    );
    if (!m) return { how: "none", reason: "noCollection" };
    const head = m[1] as string;
    const path = [...(m[2] ?? "").matchAll(/\.([A-Za-z_$][A-Za-z0-9_$]*)|\[(\d+)\]/g)].map((x) =>
      x[1] !== undefined ? (x[1] as string) : Number(x[2]),
    );
    const is = (...want: (string | number)[]) =>
      path.length === want.length && want.every((w, i) => path[i] === w);
    if (head === "mail" && this.mailTrigger && this.mailCollection && (is() || is("id")))
      return s.each || s.zip
        ? { how: "none", reason: "notExpressible" }
        : { how: "read", collection: this.mailCollection };
    // The rows walked: the list must be a step's whole result, and the id the item's own.
    const walked =
      s.each && "ref" in s.each ? /^\$([A-Za-z_][A-Za-z0-9_]*)$/.exec(s.each.ref)?.[1] : undefined;
    const source = this.sources.get(head === "item" ? (walked ?? "") : head);
    if (!source) return { how: "none", reason: "noCollection" };
    if (s.zip) return { how: "none", reason: "notExpressible" };
    if (head === "item") {
      if (!walked || !is("id")) return { how: "none", reason: "noCollection" };
      if (source.kind === "ids") return { how: "read", collection: source.collection };
      if (source.kind !== "rows" || get) return { how: "none", reason: "notExpressible" };
      return this.justBefore(source.step, tail, false, source.collection);
    }
    if (s.each) return { how: "none", reason: "notExpressible" };
    if (source.kind === "ids")
      return typeof path[0] === "number" && is(path[0], "id")
        ? { how: "read", collection: source.collection }
        : { how: "none", reason: "noCollection" };
    // A saved row's id is only where it is saved: the row itself reaches the step, from the step just before.
    const first = source.kind === "rows" ? is(0, "id") : is("id");
    if (!first || get) return { how: "none", reason: "notExpressible" };
    return this.justBefore(source.step, tail, true, source.collection);
  }

  /**
   * A row arrives with where it is saved only from the step just before: a step between would bring its own rows, and
   * an arrow from further back would run it out of the plan's order.
   */
  private justBefore(
    step: string,
    tail: Arrow["from"][],
    first: boolean,
    collection: string,
  ): Trace {
    const [only, ...more] = tail;
    return only && !more.length && only.step === step && only.output === MAIN
      ? { how: "arrives", collection, first }
      : { how: "none", reason: "notExpressible" };
  }

  /**
   * An update or a delete of the rows that arrive from the step just before (AU-223, by id): no «Juntar en una» and no
   * list in between, which would lose where each row is saved; its first row alone, or every row when it walked them.
   * A `when` keeps them (its «Si» copies each row whole).
   */
  /**
   * The limits of a run (AU-17) a converted plan needs raised so that what fitted before still fits (AU-223): one step
   * of the plan is up to eight here; a flow's loops write up to `MAX_EACH` rows each, and it could call a model 40 times.
   * Only what passes a default is said, and never over its ceiling.
   */
  private roomy(): AutomationSettings {
    const steps = this.input.from === "flow" ? (this.input.plan.steps ?? []) : [];
    const most = (is: (s: Step) => boolean) =>
      steps
        .filter((s): s is Step => !!s && s.op !== "agent" && is(s))
        .reduce((n, s) => n + (s.each === undefined ? 1 : MAX_EACH), 0);
    const needs = {
      steps: this.steps.length,
      rowsWritten: most((s) => s.op === "call" && ROW_WRITES.includes(s.tool)),
      modelCalls: most((s) => s.op === "read"),
    };
    const limits: Partial<RunLimits> = {};
    for (const k of ["steps", "rowsWritten", "modelCalls"] as const)
      if (needs[k] > AUTOMATION_LIMITS[k].default)
        limits[k] = Math.min(needs[k], AUTOMATION_LIMITS[k].ceiling);
    return Object.keys(limits).length ? { limits } : {};
  }

  /**
   * «Colección» and «Avisar» have no place for a why yet (a later piece of F16); Boni's steps keep it. And an
   * argument their step has no parameter for is said, never dropped.
   */
  private whyLost(s: Extract<Step, { op: "call" }>): void {
    if (s.why !== undefined && !this.whyKept(s)) this.miss("form:why", "laterPhase");
    for (const k of Object.keys(s.args ?? {}).sort())
      if (!(KNOWN_ARGS[s.tool] ?? []).includes(k))
        this.miss(`tool:${s.tool}.${k}`, "notExpressible");
  }

  /**
   * A turn's write keeps its why in its «Colección» step (AU-223: «se queda en el paso y se enseña donde hoy»), a
   * hidden parameter the engine resolves with the write and gives with what it asked (`Asked.why`), so a proposal shows
   * the reason it showed on the old engine. A flow's keeps saying it is lost: nothing shows it there yet.
   */
  private whyKept(s: Extract<Step, { op: "call" }>): boolean {
    // A read's why is never shown (only a proposal shows one), so a turn's read has nothing to keep.
    return this.input.from === "turn" && TURN_WHY.includes(s.tool);
  }

  private keepWhy(s: Extract<Step, { op: "call" }>, made: Made | null): Made | null {
    const writes = s.tool === "entities.create" || s.tool === "entities.update";
    if (made && s.why !== undefined && writes && this.whyKept(s) && made.step.type === "collection")
      made.step.params = { ...made.step.params, [COLLECTION_WHY]: this.value(s.why) };
    return made;
  }

  private arriving(
    s: Extract<Step, { op: "call" }>,
    tail: Arrow["from"][],
    by: Extract<Trace, { how: "arrives" }>,
  ): { tail: Arrow["from"][]; one: boolean } {
    const id = s.id;
    let feed = tail;
    const next: Arrow["from"][] = [];
    if (s.when !== undefined) {
      const cond = this.expr(s.when);
      const c = this.add(
        helper(id, "cond", "edit", {
          fields: [{ field: WHEN_FIELD, value: { expr: `{{ ${TRUTHY}(${cond.js}) }}` } }],
          keep: "all",
        }),
        feed,
      );
      const i = this.add(
        helper(
          id,
          "if",
          "if",
          { where: [{ field: WHEN_FIELD, op: "checked" }] },
          { continueEmpty: false },
        ),
        [{ step: c.id, output: MAIN }],
      );
      feed = [{ step: i.id, output: OUT.yes }];
      next.push({ step: i.id, output: OUT.no });
    }
    this.current.each = !by.first;
    this.current.itemRow = !by.first;
    this.whyLost(s);
    const made = this.keepWhy(s, this.byIdStep(s, feed));
    if (!made) {
      this.drop(`p-${id}-`);
      return { tail, one: false };
    }
    this.outs.set(id, made.out);
    return { tail: [{ step: made.step.id, output: MAIN }, ...next], one: false };
  }

  /**
   * «Modificar filas» or «Eliminar filas» on «Las filas que llegan» of the traced collection, born «Preguntar» (AU-230),
   * after «Leer una fila» when the row is read by its id; or that «Leer una fila» alone, for a get.
   */
  private byIdStep(s: Extract<Step, { op: "call" }>, feed: Arrow["from"][]): Made | null {
    const by = this.current.by;
    if (!by || by.how === "none") {
      this.miss(`tool:${s.tool}`, by?.reason ?? "noCollection");
      return null;
    }
    const collection = by.collection;
    const act =
      s.tool === "entities.update" ? "update" : s.tool === "entities.delete" ? "trash" : "get";
    const row = (): ParamValue => this.value(s.args.id as Expr);
    const read = act !== "get" && by.how === "read" ? row() : undefined;
    // After a row read by its id, the row is not the item walked: what the update writes cites the list's step.
    if (read !== undefined && this.current.each) this.current.itemOf = `${s.id} · ${HELPERS.split}`;
    const fields = act === "update" ? this.fieldsOf(s) : [];
    if (fields === null) return null;
    if (act === "get") {
      const step = this.main(s, "collection", { collection, [ACTION]: "get", row: row() }, feed);
      if (!this.current.each) this.sources.set(s.id, { kind: "row", collection, step: step.id });
      return { step, out: { kind: "row", name: step.name }, one: true };
    }
    let from = feed;
    if (read !== undefined) {
      const g = this.add(
        helper(
          s.id,
          "get",
          "collection",
          { collection, [ACTION]: "get", row: read },
          { continueEmpty: true, ...(this.current.each ? {} : { firstRowOnly: true }) },
        ),
        feed,
      );
      from = [{ step: g.id, output: MAIN }];
    }
    this.writes = true;
    const step = this.main(
      s,
      "collection",
      act === "update"
        ? {
            collection,
            [ACTION]: "update",
            target: "incoming",
            fields,
            permission: "ask",
          }
        : { collection, [ACTION]: "trash", target: "incoming", permission: "ask" },
      from,
    );
    return { step, out: { kind: "none" }, one: false };
  }

  // ------------------------------------------------------------ readers

  private read(s: Extract<Step, { op: "read" }>, feed: Arrow["from"][]): Made | null {
    const params = s.params ?? {};
    if (this.input.from === "turn" && TURN_READERS.includes(s.reader)) {
      const step = this.main(
        s,
        BONI_ACTION_TYPE,
        this.boniMode({
          [BONI_PARAMS.action]: turnReaderAction(s.reader),
          [BONI_PARAMS.args]: this.args({ ...params, [TURN_READER_INPUT]: s.input }),
        }),
        feed,
      );
      return { step, out: { kind: "value", name: step.name }, one: true };
    }
    const pieceOf = (old: string) =>
      BONI_PIECES.find((p) => p.old === old && p.owner === this.input.boni);
    const asPiece = (old: string, extra: Record<string, ParamValue> = {}) => {
      const p = pieceOf(old) ?? BONI_PIECES.find((x) => x.old === old);
      return this.piece(s, p as BoniPieceDef, { input: s.input, ...params }, feed, extra);
    };
    if (this.input.boni === "readMail" && s.reader === "classify") {
      const decides = this.input.decides ?? [];
      if (!decides.length) {
        this.miss("reader:classify.collections", "noCollection");
        return null;
      }
      return asPiece("classify", {
        [BONI_PARAMS.collections]: decides.map((c) => ({ collection: c })),
      });
    }
    if (this.input.boni === "readMail" && s.reader === "fill") return asPiece("fill");
    if (s.reader === "read_message" || s.reader === "review_reading") return asPiece(s.reader);
    if ((BONI_READERS as readonly string[]).includes(s.reader)) {
      const step = this.main(
        s,
        BONI_READER_TYPE,
        this.boniMode({
          [BONI_PARAMS.reader]: s.reader,
          [BONI_PARAMS.input]: this.value(s.input),
          [BONI_PARAMS.args]: this.args(params),
        }),
        feed,
      );
      return { step, out: { kind: "value", name: step.name }, one: true };
    }
    const lost = (keys: readonly string[]) => {
      for (const k of keys)
        if (params[k] !== undefined) this.miss(`${s.reader}.${k}`, "laterPhase");
    };
    this.readers = true;
    switch (s.reader) {
      case "summarize": {
        const step = this.main(
          s,
          "summarize",
          { text: this.value(s.input), length: "short" },
          feed,
        );
        return { step, out: record(step.name, { text: READER_TYPES.summarize.out }), one: true };
      }
      case "rewrite": {
        const step = this.main(
          s,
          "write",
          {
            instructions: params.instruction ? this.value(params.instruction) : "",
            text: this.value(s.input),
          },
          feed,
        );
        return { step, out: record(step.name, { text: READER_TYPES.write.out }), one: true };
      }
      case "classify": {
        lost(["question", "ask", "given"]);
        this.classifies = true;
        const step = this.main(
          s,
          "classify",
          { text: this.value(s.input), options: params.options ? this.value(params.options) : [] },
          feed,
        );
        return { step, out: record(step.name, { choice: READER_TYPES.classify.out }), one: true };
      }
      case "label_each":
      case "summarize_each":
        return this.listReader(s, feed);
      case "fill":
        this.miss("reader:fill", "notExpressible");
        return null;
      default:
        this.miss(`reader:${s.reader}`, "notExpressible");
        return null;
    }
  }

  /** `label_each` and `summarize_each`: the list's texts as rows, then the reader on each (AU-57 batches them). */
  private listReader(s: Extract<Step, { op: "read" }>, feed: Arrow["from"][]): Made | null {
    const params = s.params ?? {};
    if (this.current.each) {
      this.miss(`reader:${s.reader}@each`, "notExpressible");
      return null;
    }
    for (const k of ["question", ...(s.reader === "summarize_each" ? ["options"] : [])])
      if (params[k] !== undefined) this.miss(`${s.reader}.${k}`, "laterPhase");
    const list = this.expr(s.input);
    const l = this.add(
      helper(s.id, "items", "edit", {
        fields: [{ field: ITEMS_FIELD, value: { expr: `{{ ${list.js} }}` } }],
        keep: "none",
      }),
      feed,
    );
    const sp = this.add(
      helper(
        s.id,
        "split",
        "split",
        { field: ITEMS_FIELD, keep: "none" },
        { continueEmpty: false },
      ),
      [{ step: l.id, output: MAIN }],
    );
    const text = { expr: `{{ $json.${ITEMS_FIELD} }}` };
    const label = s.reader === "label_each";
    const step = this.main(
      s,
      label ? "classify" : "summarize",
      label
        ? { text, options: params.options ? this.value(params.options) : [] }
        : { text, length: "short" },
      [{ step: sp.id, output: MAIN }],
    );
    // Every row of the list, not the first only.
    step.settings = { continueEmpty: true };
    const out: Out = label
      ? {
          kind: "listOf",
          name: step.name,
          key: "choices",
          js: (r) => `${r}.${READER_TYPES.classify.out}`,
        }
      : {
          kind: "listOf",
          name: step.name,
          key: "items",
          js: (r) => `({ line: ${r}.${READER_TYPES.summarize.out} })`,
        };
    // A list of nothing still goes on, from the list's step.
    return { step, out, one: false, also: [{ step: l.id, output: MAIN }] };
  }

  // ------------------------------------------------------------ questions and answers

  private ask(s: Extract<Step, { op: "ask" }>, feed: Arrow["from"][]): Made | null {
    if (s.field !== undefined) {
      this.miss("ask:field", "noCollection");
      return null;
    }
    const answer = {
      yesno: "yesNo",
      choice: "one",
      several: "several",
      text: "text",
      number: "number",
      date: "date",
      file: "file",
    }[s.control as "yesno"];
    // «Un archivo» is answered only in a conversation (AU-222): a page's chat; a turn's stays a turn's.
    if (answer === "file" && !chatTrigger(this.input.trigger)) {
      this.miss("ask:file", "turnOnly");
      return null;
    }
    if (!answer) {
      this.miss(`ask:${s.control}`, s.control === "rehearsal" ? "turnOnly" : "laterPhase");
      return null;
    }
    const step = this.main(
      s,
      ASK_TYPE,
      this.people({
        question: this.value(s.prompt),
        answer,
        ...(s.options !== undefined ? { options: this.value(s.options) } : {}),
        // A question of before waited for its answer: the longest wait there is (AU-125).
        waitDays: ASK_LIMITS.waitDays.max,
      }),
      feed,
    );
    return { step, out: { kind: "leaf", name: step.name, field: ANSWER_FIELD }, one: true };
  }

  /** A reply that walks a list is said once per item, as the old engine said it (AU-143, `REPLY_PARAMS.mode`). */
  private perItem(): Record<string, ParamValue> {
    return this.current.each ? { [REPLY_PARAMS.mode]: "perRow" } : {};
  }

  private reply(s: Extract<Step, { op: "reply" }>, feed: Arrow["from"][]): Made | null {
    // A number alone, as «Respuesta» shown as one (AU-222); outside a chat it is what the run returns (AU-202). Its
    // unit and caption have no place yet: said, never dropped.
    if (s.component === "number" && s.data.value && Object.keys(s.data).length === 1) {
      const step = this.main(
        s,
        REPLY_TYPE,
        {
          [REPLY_PARAMS.text]: this.value(s.data.value),
          [REPLY_PARAMS.as]: "number",
          ...this.perItem(),
        },
        feed,
      );
      return { step, out: { kind: "none" }, one: true };
    }
    if (s.component === "list" || s.component === "table" || s.component === "chart")
      return this.rowsReply(s, feed);
    if (s.component !== "text") {
      this.miss(`reply:${s.component}`, s.component === "run" ? "turnOnly" : "laterPhase");
      return null;
    }
    const template = s.data.template;
    if (!template || !("lit" in template) || typeof template.lit !== "string") {
      this.miss("reply:text.template", "notExpressible");
      return null;
    }
    // `{a}`…`{d}` filled with their values, as the reply of before did: text with `{{ }}` (AU-223).
    let text = "";
    for (const part of template.lit.split(/(\{[abcd]\})/)) {
      const m = /^\{([abcd])\}$/.exec(part);
      const e = m ? s.data[m[1] as string] : undefined;
      if (m && e) {
        const t = this.expr(e);
        text +=
          t.lit !== undefined
            ? escapeText(String(t.lit ?? ""))
            : `{{ ${t.cite ?? `${TEXT}(${t.js})`} }}`;
      } else text += escapeText(part);
    }
    // Text with a value in it is an expression, as every other parameter that cites one: said as a plain string, its
    // `{{ }}` would reach the owner as written (the differential test of AU-230 found it).
    const step = this.main(
      s,
      REPLY_TYPE,
      { [REPLY_PARAMS.text]: text.includes("{{") ? { expr: text } : text, ...this.perItem() },
      feed,
    );
    return { step, out: { kind: "none" }, one: true };
  }

  /**
   * «Lista», «Tabla» or «Gráfica» (AU-222): «Responder» paints the rows that reach it, so a plan's list is said only
   * when it is the rows a query just before found (`$q`, or a chart's `$q.label` and `$q.value`), and those rows reach
   * this step alone. A list or table that names its fields, and a chart, get an «Editar» first that copies each field
   * shown by its citation, in that order, so each keeps its own label (AU-162) and the chart's label comes before its
   * value. The caption is «Respuesta», required. A list's `group`, a chart's `line` or `unit`, an answer with no
   * caption, and any other list have no step.
   */
  private rowsReply(s: Extract<Step, { op: "reply" }>, feed: Arrow["from"][]): Made | null {
    const as = s.component as "list" | "table" | "chart";
    const d = s.data;
    /** The query whose rows a ref is, with the field it projects (a chart's), when they reach this step alone. */
    const rowsOf = (e: Expr | undefined, projects: boolean) => {
      const m =
        e && "ref" in e
          ? /^\$([A-Za-z_][A-Za-z0-9_]*)(?:\.([A-Za-z_][A-Za-z0-9_]*))?$/.exec(e.ref)
          : null;
      const out = m ? this.outs.get(m[1] as string) : undefined;
      if (!m || out?.kind !== "rows" || (m[2] !== undefined) !== projects) return null;
      const step = stepIdOf(out.name, this.steps);
      const [only, ...more] = feed;
      if (!only || more.length || only.output !== MAIN || only.step !== step) return null;
      return { query: m[1] as string, field: m[2] as string };
    };
    // «Respuesta» is required on every «Responder»: an answer with no caption has no step yet.
    if (d.caption === undefined) {
      this.miss(`reply:${as}.caption`, "notExpressible");
      return null;
    }
    let shown: string[] | null = null;
    if (as === "chart") {
      const label = rowsOf(d.labels, true);
      const value = rowsOf(d.values, true);
      if (!label || !value || label.query !== value.query) {
        this.miss("reply:chart", "notExpressible");
        return null;
      }
      if (d.kind !== undefined && !("lit" in d.kind && d.kind.lit === "bar"))
        this.miss("reply:chart.kind", "notExpressible");
      if (d.unit !== undefined) this.miss("reply:chart.unit", "notExpressible");
      shown = [label.field, value.field];
    } else {
      if (!rowsOf(as === "list" ? d.items : d.rows, false)) {
        this.miss(`reply:${as}`, "notExpressible");
        return null;
      }
      if (d.group !== undefined) this.miss("reply:list.group", "notExpressible");
      if (d.fields !== undefined) {
        const f = d.fields;
        const keys =
          "lit" in f && typeof f.lit === "string"
            ? f.lit
                .split(",")
                .map((x) => x.trim())
                .filter(Boolean)
            : [];
        if (!keys.length || !keys.every((k) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(k))) {
          this.miss(`reply:${as}.fields`, "notExpressible");
          return null;
        }
        shown = keys;
      }
    }
    let from = feed;
    let drawn = {};
    if (shown && this.input.rows !== "planner") {
      const keep = this.add(
        helper(s.id, "shown", "edit", {
          fields: shown.map((k) => ({ field: k, value: { expr: `{{ $json.${k} }}` } })),
          keep: "none",
        }),
        feed,
      );
      from = [{ step: keep.id, output: MAIN }];
      // Said, not left to what each field holds: a label that is a number (a year) is no value.
      if (as === "chart")
        drawn = { [REPLY_PARAMS.label]: shown[0], [REPLY_PARAMS.value]: shown[1] };
    }
    // Every row that reaches it, none dropped: no «Solo la primera fila»; with none, the caption alone.
    const step = this.add(
      {
        id: `p-${s.id}`,
        name: s.id,
        type: REPLY_TYPE,
        params: {
          [REPLY_PARAMS.text]: this.value(d.caption),
          [REPLY_PARAMS.as]: as,
          ...drawn,
        },
        settings: { continueEmpty: true },
      },
      from,
    );
    return { step, out: { kind: "none" }, one: true };
  }

  // ------------------------------------------------------------ a page's chat

  /**
   * A chat's «Agente» of before (AU-137): an «Agente» with its instructions, given the page's collections with «Leer»
   * only when it could read them (`entities.query`, `entities.aggregate`) and no cell of writing, then «Responder» with
   * its text. No step has more reach than the flow had. The page's own actions (`pages.figures`, `pages.set_value`,
   * `pages.add_block`) are «Esta página» with those abilities only, bound by the server to the chat's page (P26); a
   * value or a block it wants is proposed, never made alone (the narrower reading of AU-137, policy.ts `PAGE_ALONE`).
   * Any other action (a write, an action it does not know) is said: it has no step here, and the conversion is not
   * complete.
   */
  private chatAgent(
    s: AgentStep,
    collections: readonly string[],
    tail: Arrow["from"][],
  ): { tail: Arrow["from"][]; one: boolean } {
    if (s.actions !== undefined && !Array.isArray(s.actions))
      this.miss("chat:actions", "notExpressible");
    const actions: readonly string[] = Array.isArray(s.actions) ? s.actions.map(String) : [];
    const reads = actions.includes("entities.query") || actions.includes("entities.aggregate");
    // The page's own actions are «Esta página», in its order; anything else that is not a read of the page's
    // collections (a write among them) is said by its name and has no step here, so the conversion is not complete.
    const page = PAGE_ABILITIES.filter((p) => actions.includes(CHAT_PAGE_ACTIONS[p]));
    for (const a of actions)
      if (TRANSLATION[`chat:${a}`] === undefined) this.miss(`chat:${a}`, "notExpressible");
    if (page.includes("value")) this.pageValue = true;
    const agent = this.add(
      {
        id: `p-${s.id}`,
        name: s.id,
        type: AGENT_TYPE,
        params: {
          [AGENT_PARAMS.instructions]: escapeText(String(s.instructions ?? "")),
          ...(page.length ? { [AGENT_PARAMS.page]: page } : {}),
        },
        settings: { continueEmpty: true, firstRowOnly: true },
        ...(reads ? { connections: [...new Set(collections)].map(newConnection) } : {}),
      },
      tail,
    );
    const reply = this.add(
      {
        id: `p-${s.id}-reply`,
        name: `${s.id} · Responder`,
        type: REPLY_TYPE,
        params: { [REPLY_PARAMS.text]: { expr: `{{ ${triggerRow(agent.name)}.${AGENT_TEXT} }}` } },
        settings: { continueEmpty: true, firstRowOnly: true },
      },
      [{ step: agent.id, output: MAIN }],
    );
    return { tail: [{ step: reply.id, output: MAIN }], one: true };
  }

  // ------------------------------------------------------------ expressions

  /** A plan expression as a parameter's value: the literal, a simple citation, text with `{{ }}`, or JavaScript. */
  private value(e: Expr): ParamValue {
    if ("fn" in e && e.fn === "concat") {
      // Text with citations, each keeping its label (AU-223), when every part is a literal or a citation.
      const parts = e.args.map((a) => this.expr(a));
      if (parts.every((p) => p.lit !== undefined || p.cite))
        return {
          expr: parts
            .map((p) => (p.lit !== undefined ? escapeText(String(p.lit ?? "")) : `{{ ${p.cite} }}`))
            .join(""),
        };
    }
    const t = this.expr(e);
    if (t.lit !== undefined)
      return typeof t.lit === "string" && t.lit.includes("{{") ? { expr: `{{ ${t.js} }}` } : t.lit;
    return { expr: `{{ ${t.cite ?? t.js} }}` };
  }

  private expr(e: Expr): Translated {
    if ("lit" in e) return { js: JSON.stringify(e.lit), lit: e.lit };
    if ("quote" in e) {
      if (this.input.from === "flow") this.miss("atom:quote", "turnOnly");
      return { js: JSON.stringify(e.quote), lit: e.quote };
    }
    if ("ref" in e) return this.ref(e.ref);
    const fn = FN_JS[e.fn as keyof typeof FNS];
    if (!fn) {
      this.miss(`fn:${e.fn}`, "notExpressible");
      return { js: "null" };
    }
    return { js: fn(e.args.map((a) => this.expr(a).js)) };
  }

  /** The `Out` of a reference's head, when it names an earlier plan step. */
  private refOut(ref: string): Out | undefined {
    const m = /^\$([A-Za-z_][A-Za-z0-9_]*)/.exec(ref);
    return m ? this.outs.get(m[1] as string) : undefined;
  }

  private ref(ref: string): Translated {
    const own = this.hoisted?.get(ref);
    if (own !== undefined) return along("$json", [own]);
    const m = /^\$([A-Za-z_][A-Za-z0-9_]*)((?:\.[A-Za-z_$][A-Za-z0-9_$]*|\[\d{1,4}\])*)$/.exec(ref);
    if (!m) {
      this.miss("atom:ref", "notExpressible");
      return { js: "null" };
    }
    const head = m[1] as string;
    const path = [...(m[2] ?? "").matchAll(/\.([A-Za-z_$][A-Za-z0-9_$]*)|\[(\d+)\]/g)].map((x) =>
      x[1] !== undefined ? (x[1] as string) : Number(x[2]),
    );
    // A row walked has its fields, not the saved row of before: its id and type, or the whole row, are not what it was.
    if (
      head === "item" &&
      this.current.walk &&
      (!path.length || ["id", "type"].includes(path[0] as string))
    ) {
      this.miss("atom:ref:$item", "notExpressible");
      return { js: "null" };
    }
    if (head === "item" && this.current.itemRow) return along("$json", path);
    if (head === "item" && this.current.itemOf)
      return along(`$(${q(this.current.itemOf)}).item.${ITEMS_FIELD}`, path);
    if (head === "item" && this.current.each) return along(`$json.${ITEMS_FIELD}`, path);
    if (head === "zip" && this.current.zip)
      return this.through(this.current.zip, "$json", path, true);
    if (head === "today" && this.schedule && !this.fromTrigger.has("today"))
      return along("$today.toDay()", path, false);
    if (head === "mail" && this.mailTrigger) {
      // The mail that started it: its row's id when named alone (what the tools of before took).
      return path.length
        ? along(triggerRow(this.triggerName), path)
        : along(triggerRow(this.triggerName), ["id"]);
    }
    if (this.fromTrigger.has(head)) return along(triggerRow(this.triggerName), [head, ...path]);
    const out = this.outs.get(head);
    if (out) return this.through(out, `$(${q(nameOf(out) as string)})`, path, false);
    this.miss(`atom:ref:$${head}`, "pieceNotHere");
    return { js: "null" };
  }

  /**
   * The fields of a turn's condition that cites the first row a query found (`$q[0].importe`, `$q` an
   * `entities.query` of a collection the plan names), each with the field of its own row it is copied to
   * (`cumple_0`…) and its citation. Null when it cites none, or cites anything else but the owner's words: such a condition
   * is worked out as before, with the rows it was given (a turn keeps the old engine for it, `condition`).
   */
  private firstRow(e: Expr): Cited[] | null {
    if (this.input.from !== "turn") return null;
    const refs: string[] = [];
    const walk = (x: Expr) => {
      if ("ref" in x) refs.push(x.ref);
      else if ("fn" in x) for (const a of x.args) walk(a);
    };
    walk(e);
    const out: Cited[] = [];
    for (const r of refs) {
      const quote = /^\$([A-Za-z_][A-Za-z0-9_]*)$/.exec(r);
      if (quote && this.fromTrigger.has(quote[1] as string)) continue;
      const m = /^\$([A-Za-z_][A-Za-z0-9_]*)\[0\]\.([A-Za-z_][A-Za-z0-9_]*)$/.exec(r);
      if (!m) return null;
      const [head, key] = [m[1] as string, m[2] as string];
      const steps = this.input.plan.steps as readonly (Step | AgentStep)[];
      const query = steps.find((p) => p.id === head);
      const type = query?.op === "call" && query.tool === "entities.query" ? query.args.type : null;
      const rows = this.outs.get(head);
      if (!type || !("lit" in type) || typeof type.lit !== "string" || rows?.kind !== "rows")
        return null;
      if (out.some((o) => o.ref === r)) continue;
      const cite = along(`$(${q(rows.name)}).first()`, [key]).cite;
      if (!cite) return null;
      out.push({ ref: r, field: `${WHEN_FIELD}_${out.length}`, cite, collection: type.lit, key });
    }
    return out.length ? out : null;
  }

  /**
   * A row of its own for a condition (`firstRow`): none of the rows that reach the step («Limitar» to none, then
   * «Juntar en una», whose row has the label of what the automation says alone), and each field cited copied onto it
   * by its citation, with its own label (AU-162). A query that found nothing gives the field no value (null), as the
   * old engine read past the end of a list: the citation fails (`noRows`), and «Si falla» sends the row on to a step
   * that leaves it empty.
   */
  private ownRow(id: string, feed: Arrow["from"][], own: readonly Cited[]): Arrow["from"][] {
    const none = this.add(helper(id, "none", "limit", { count: 0, from: "first" }), feed);
    const row = this.add(helper(id, "own", "join", { into: "fields" }), [
      { step: none.id, output: MAIN },
    ]);
    let at: Arrow["from"][] = [{ step: row.id, output: MAIN }];
    own.forEach((o, i) => {
      const nth = (h: AutoStep): AutoStep => ({
        ...h,
        id: `${h.id}-${i}`,
        name: `${h.name} ${i + 1}`,
      });
      const c = this.add(
        nth(
          helper(
            id,
            "cite",
            "edit",
            { fields: [{ field: o.field, value: { expr: `{{ ${o.cite} }}` } }], keep: "all" },
            { continueEmpty: true, onError: "errorOutput" },
          ),
        ),
        at,
      );
      const b = this.add(
        nth(
          helper(id, "blank", "edit", { fields: [{ field: o.field, value: null }], keep: "all" }),
        ),
        [{ step: c.id, output: OUT.error }],
      );
      at = [
        { step: c.id, output: MAIN },
        { step: b.id, output: MAIN },
      ];
    });
    if (own.length) this.cited[id] = own.map((o) => ({ collection: o.collection, field: o.key }));
    return at;
  }

  /** A reference into a step's result, by how that step's result reads (`Out`). `row`: already one row's fields. */
  private through(out: Out, base: string, path: (string | number)[], row: boolean): Translated {
    const first = row ? base : `${base}.first()`;
    switch (out.kind) {
      case "rows": {
        // `$q.items` is the list itself: JavaScript's lists have no such key, and it would read as nothing (task 356).
        while (path[0] === ITEMS_FIELD) path = path.slice(1);
        // The first row's field (`$q[0].estado`) is a citation of `.first()`: the value with that field's label, as
        // the old engine gave it, where code would carry every row's whole and the model's (AU-257).
        const [i, ...rest] = path;
        if (i === 0 && rest.length && rest.every((p) => typeof p === "string" && p !== ITEMS_FIELD))
          return along(`${base}.first()`, rest);
        return ofRows(`${base}.all()`, path);
      }
      case "row":
        return along(first, path);
      case "value":
        // What Boni's code answered may be a list, or have one inside: a citation only where the path meets none. What
        // Boni's own flows cite are records, by code that knows them.
        return !path.length ||
          (!out.list &&
            (path.length === 1 || this.input.boni) &&
            path.every((p) => typeof p === "string" && p !== ITEMS_FIELD))
          ? along(`${first}.${BONI_VALUE}`, path)
          : { js: at(`${first}.${BONI_VALUE}`, path) };
      case "leaf":
        if (path.length) {
          this.miss("atom:ref", "notExpressible");
          return { js: "null" };
        }
        return along(first, [out.field]);
      case "record": {
        const [k, ...rest] = path;
        if (k === undefined) {
          const pairs = Object.entries(out.keys).map(([o, n]) => `${o}: ${first}${prop(n)}`);
          return { js: `({ ${pairs.join(", ")} })` };
        }
        const to = typeof k === "string" ? out.keys[k] : undefined;
        if (to === undefined) {
          this.miss("atom:ref", "notExpressible");
          return { js: "null" };
        }
        return along(first, [to, ...rest]);
      }
      case "listOf": {
        const [k, ...rest] = path;
        if (k !== out.key) {
          this.miss("atom:ref", "notExpressible");
          return { js: "null" };
        }
        return into(`${base}.all().map((r) => ${out.js("r")})`, rest);
      }
      case "each": {
        const [i, ...rest] = path;
        if (i === undefined) {
          const inner = this.through(out.inner, "r", [], true);
          return { js: `${base}.all().map((r) => ${inner.js})` };
        }
        if (typeof i !== "number") {
          this.miss("atom:ref", "notExpressible");
          return { js: "null" };
        }
        const inner = this.through(out.inner, "r", rest, true);
        return { js: `((r) => (r === undefined ? null : ${inner.js}))(${base}.all()[${i}])` };
      }
      default:
        this.miss("atom:ref", "notExpressible");
        return { js: "null" };
    }
  }
}

// ---------------------------------------------------------------- helpers

/** The arguments of before each «Colección» and «Avisar» step takes (tools.ts): any other is said, not dropped. */
const KNOWN_ARGS: Readonly<Record<string, readonly string[]>> = {
  "entities.query": ["type", "field", "equals", "contains", "limit"],
  "entities.aggregate": ["type", "op", "of", "field", "equals", "contains"],
  "entities.create": ["type", "values"],
  "entities.get": ["id"],
  "entities.update": ["id", "values"],
  "entities.delete": ["id"],
  notify: ["text"],
};

/** The tools of before that name one saved row by its id (AU-223): traced back to its collection, or kept. */
const BY_ID = ["entities.update", "entities.delete", "entities.get"] as const;

const WEEK_DAYS = [
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
] as const;

const isManual = (t: unknown) =>
  !t || (typeof t === "object" && (t as { manual?: unknown }).manual === true);

const record = (name: string, keys: Record<string, string>): Out => ({
  kind: "record",
  name,
  keys,
});

const nameOf = (out: Out): string | undefined => ("name" in out ? out.name : undefined);

/** The id of the step with that name. */
const stepIdOf = (name: string, steps: readonly AutoStep[]) =>
  steps.find((s) => s.name === name)?.id ?? name;

/** A helper step a plan step brings before it: its id and name from the plan step's, and the helper's kind. */
function helper(
  id: string,
  kind: keyof typeof HELPERS,
  type: string,
  params: Record<string, ParamValue>,
  settings: StepSettings = { continueEmpty: true },
): AutoStep {
  return { id: `p-${id}-${kind}`, name: `${id} · ${HELPERS[kind]}`, type, params, settings };
}

/**
 * A path after a base: a simple citation when every part is a name and the base is one (`$('n').first()`,
 * `$json.items`), JavaScript otherwise.
 */
function along(base: string, path: readonly (string | number)[], citable = true): Translated {
  const js =
    base +
    path
      .map((p) =>
        typeof p === "number" ? `[${p}]` : `?.${IDENT.test(p) ? p : `[${JSON.stringify(p)}]`}`,
      )
      .join("");
  const simple = citable && path.length > 0 && path.every((p) => typeof p === "string");
  const cite = simple ? base + path.map((p) => prop(p as string)).join("") : undefined;
  return { js: cite ? `(${js} ?? null)` : js, ...(cite ? { cite } : {}) };
}

const at = (base: string, path: readonly (string | number)[]) =>
  `${AT}(${base}, ${JSON.stringify(path)})`;

/** A path into a list: plain JavaScript where it reads the same (the list, an item, a field of one), else `AT`. */
function into(list: string, path: readonly (string | number)[]): Translated {
  while (path[0] === ITEMS_FIELD) path = path.slice(1);
  const [i, , ...more] = path;
  if (!path.length || (typeof i === "number" && !more.length && path[1] !== ITEMS_FIELD))
    return along(list, path, false);
  return { js: at(list, path) };
}

/**
 * A path into the rows of a collection. What a row has no value for is null now and was not there before, so a key
 * leaves those rows out; and a field with several options is one value, never flattened, as it was.
 */
function ofRows(list: string, path: readonly (string | number)[]): Translated {
  while (path[0] === ITEMS_FIELD) path = path.slice(1);
  const [key, ...rest] = path;
  if (typeof key !== "string") return into(list, path);
  const every = `((l) => { const f = l.map((r) => r?.[${JSON.stringify(key)}] ?? null).filter((v) => v !== null); return f.length || !l.length ? f : null; })(${list})`;
  return { js: rest.length ? at(every, rest) : every };
}

/** `$('n').all()` or what Boni's code answered, and the path of names and numbers `along` writes after it. */
const LIST_PATH =
  /(\$\('(?:[^'\\]|\\.)*'\)\.(?:all\(\)|first\(\)\.value))((?:\??\.[A-Za-z_$][A-Za-z0-9_$]*|(?:\?\.)?\["(?:[^"\\]|\\.)*"\]|\[\d+\])+)/g;
/**
 * An expression converted before task 356, with the paths into a list that were written wrong as they are written
 * today: a key right after the rows, or `items` anywhere. What reads right stays letter by letter, and so does
 * JavaScript's own (`.length`, `.map(…)`), which the translator never wrote.
 */
export const listReference = (expr: string): string =>
  expr.replace(LIST_PATH, (whole, base: string, tail: string, from: number) => {
    const path = [
      ...tail.matchAll(/\.([A-Za-z_$][A-Za-z0-9_$]*)|\["((?:[^"\\]|\\.)*)"\]|\[(\d+)\]/g),
    ].map((x) =>
      x[3] !== undefined ? Number(x[3]) : (x[1] ?? (JSON.parse(`"${x[2]}"`) as string)),
    );
    const rows = base.endsWith(".all()");
    if (
      /^\s*(?:\?\.)?\(/.test(expr.slice(from + whole.length)) ||
      path.some((p) => typeof p === "string" && p in []) ||
      !(path.includes(ITEMS_FIELD) || (rows && typeof path[0] === "string"))
    )
      return whole;
    return rows ? ofRows(base, path).js : at(base, path);
  });

/** Text as a parameter keeps it: `{{` would start a citation, so it goes as JavaScript's string. */
function escapeText(text: string): string {
  return text.includes("{{") ? `{{ ${JSON.stringify(text)} }}` : text;
}

/** The plan language's own lists, as the coverage test walks them (AU-223). */
export const LANGUAGE = {
  ops: ["call", "read", "ask", "reply", "agent"],
  forms: ["when", "each", "zip", "why"],
  atoms: ["lit", "ref", "quote"],
  readers: READERS,
  asks: ASK_CONTROLS,
  replies: REPLY_COMPONENTS,
  fns: Object.keys(FNS),
  triggers: ["manual", "schedule", "created", "connector", "learning", "spending", "chat", "none"],
} as const;
