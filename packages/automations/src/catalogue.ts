/**
 * The catalogue of step types, as data (docs/automatizaciones.md §5.10): what each type is, its actions, what each
 * action does to the data (reads, writes, destroys: AU-19), whether it works row by row or with all the rows (AU-13),
 * its inputs and outputs (AU-03) and its parameters, declared so that the canvas can paint them with the same few
 * controls (AU-80) and a test can count them (AU-75). There is no other list: the policy's effect, the map and the
 * list of actions are read from here.
 *
 * F14a: «Disparado por el usuario» and the steps of Datos, Transformar and Lógica. Nothing here is text for a person:
 * a type, an action, a parameter and an option are keys, and each app names them in its `i18n.ts` (I-02).
 */

import { MODEL_KINDS as CALL_KINDS, type ModelKind as CallKind } from "@boni/entities/shared";
import { SHOWN_AS, type ShownAs } from "@boni/views";
import {
  AGENT_ANSWERS,
  AGENT_EXAMPLES,
  AGENT_MEMORY,
  AGENT_MODES,
  AGENT_PARAMS,
  AGENT_READS,
  AGENT_ROUNDS,
  AGENT_TOOLS,
  SAVED_TOOL,
} from "./agent.ts";
import {
  AI_RETRY,
  EXTRACT_FIELDS_MAX,
  EXTRACT_TYPES,
  isReaderType,
  READER_PARAMS,
  RETRY_PARAM,
  type ReaderType,
} from "./ai.ts";
import {
  BONI_ACTION_TYPE,
  BONI_CATEGORY,
  BONI_LIMITS,
  BONI_MODULES,
  BONI_PARAMS,
  BONI_PIECES,
  BONI_READER_TYPE,
  BONI_READERS,
  BONI_TRIGGERS,
  type BoniPieceDef,
  isBoniType,
  MAIL_REPLY_TYPE,
  RULE_DOES,
} from "./boni.ts";
import {
  BATCH_LIMITS,
  BATCH_PARAMS,
  BATCH_TYPE,
  CALL_MODES,
  CALL_PARAMS,
  CALL_TYPE,
  FAILURE_PARAMS,
  FAILURE_TYPE,
  FAILURE_WHICH,
  RETURN_TYPE,
  WAIT_HOW,
  WAIT_PARAMS,
  WAIT_TYPE,
  WAIT_UNITS,
} from "./calls.ts";
import {
  ANY_KIND,
  CHANGE_ON,
  CHANGE_PARAMS,
  CHANGE_TYPE,
  FILE_KINDS,
  UPLOAD_PARAMS,
  UPLOAD_TYPE,
} from "./changes.ts";
import { AGENT_TYPE, CODE_PARAMS, CODE_TYPE } from "./code.ts";
import { ACTION, MAIN, OUT, type Step } from "./format.ts";
import { PAGE_ABILITIES } from "./page.ts";
import { CONTROL_PARAMS, PAGE_READ_TYPE, PAGE_SET_TYPE } from "./pageControls.ts";
import { OPEN_PARAMS, PAGE_OPEN_TYPE } from "./pageOpen.ts";
import { PAGE_CATEGORY, PAGE_SHOW_TYPE, SHOW_PARAMS, START_FROM, STARTS_FROM } from "./pageShow.ts";
import type { ParamValue } from "./paramValue.ts";
import {
  ASK_ANSWERS,
  ASK_LIMITS,
  ASK_PARAMS,
  ASK_TYPE,
  NO_ANSWER,
  NOTIFY_PARAMS,
  NOTIFY_TYPE,
  NOTIFY_WHERE,
  PEOPLE_MODES,
  PEOPLE_VIA,
  REPLY_AS,
  REPLY_PARAMS,
  REPLY_TYPE,
  VIA_BORN,
} from "./people.ts";
import { SITUATION_BORN, SITUATION_PARAMS, SITUATION_TYPE, SITUATION_WHEN } from "./situation.ts";
import {
  SITUATION_LASTS,
  SITUATION_SET_BORN,
  SITUATION_SET_PARAMS,
  SITUATION_SET_TYPE,
} from "./situationSet.ts";
import { WEB_PARAMS, WEB_READS, WEB_TYPE } from "./web.ts";

export const CATEGORIES = ["trigger", "data", "transform", "logic"] as const;

/** A «Programada»'s rule (AU-114): how often, and for `week`, which day (keys; each app names them). */
export const SCHEDULE_EVERY = ["hour", "day", "week"] as const;
export const SCHEDULE_DAYS = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
] as const;
/** An hour of the day as a «Programada» keeps it. */
export const TIME_OF_DAY = /^([01]\d|2[0-3]):[0-5]\d$/;
export type Category = (typeof CATEGORIES)[number];
/** The AI steps' group (F15). Not in `CATEGORIES` yet: the editor's panel offers them from P2 on. */
export const AI_CATEGORY = "ai";
/** «Personas» (F15 E4): «Preguntar», «Avisar» and «Responder». Not in `CATEGORIES` yet either: P2 offers them. */
export const PEOPLE_CATEGORY = "people";

/**
 * The controls every step is made of (AU-80). Seven of the nine: F14c adds the code editor and the connections'
 * table. A step type cannot bring a control of its own.
 */
export const CONTROLS = [
  "value",
  "choice",
  "toggle",
  "list",
  "conditions",
  "fields",
  "picker",
] as const;
export type Control = (typeof CONTROLS)[number];

/** Where a field to choose or to fill comes from: the step's collection, or the rows that arrive by an input. */
export type FieldsOf = { of: "collection" } | { of: "input"; input: string };

interface ParamBase {
  key: string;
  /**
   * `shown`: in sight when the step opens. `option`: behind «Añadir opción» (AU-76). `hidden`: never painted (the
   * fixed id of a list's row).
   */
  place: "shown" | "option" | "hidden";
  /** Without it the step is not valid. */
  required?: true;
  /**
   * It gives the step its shape: a fixed value, never an expression, so the map knows it before any run (AU-26).
   * On a list: its rows are fixed (how many, and their `shape` columns); the other columns may hold expressions.
   */
  shape?: true;
  /** It changes which rows come out or where: never `option` (AU-77), and what it reads marks the path (AU-164). */
  changesRows?: true;
  /** Painted, and counted, only while that parameter (a `shape` one) holds one of these values. */
  when?: { param: string; in: readonly string[] };
  /**
   * With no value the code decides, and the choice says how in its own words («Primer texto») instead of asking for
   * one. Only for a choice of a field.
   */
  unset?: true;
  /** What it holds in a new step. A list only for a choice of `many` («Por dónde», AU-246). */
  default?: string | number | boolean | string[];
}

export type ParamSpec = ParamBase &
  /** `time`: an hour of the day, "HH:MM" (a «Programada»'s rule, AU-114). `address`: a web's, in pieces (web.ts, IN-02). */
  (
    | { control: "value"; of: "text" | "number" | "date" | "time" | "any" | "address" }
    /**
     * One of `options` (keys), or one field. `many`: one or more of `options`, distinct, kept as a list in their
     * order («Por dónde», AU-246); never fields.
     */
    | { control: "choice"; options: readonly string[] | FieldsOf; many?: true }
    | { control: "toggle" }
    /** Rows that the owner adds, each with these columns; `min` rows at least. */
    | { control: "list"; columns: readonly ParamSpec[]; min?: number; max?: number }
    /** The views' filter (AU-81) over those fields; `min` conditions at least (AU-121). */
    | { control: "conditions"; over: FieldsOf; min?: number }
    /** The fields of a row: only the ones the owner adds, each with the control of its type (AU-121). */
    | { control: "fields"; over: FieldsOf }
    /** A selector. `automation`: one of his published ones that let others call them (AU-112). `block`: one of the blocks of the step's `page` that take a result; `control`: one of its controls (AU-134). `situation`: one of his (D-127). */
    | {
        control: "picker";
        of:
          | "collection"
          | "row"
          | "step"
          | "page"
          | "block"
          | "control"
          | "automation"
          | "situation";
        /** Several of them, each once (a list of their ids): only of situations. */
        many?: true;
      }
  );

export interface ActionSpec {
  /** `RUN` in a type with one action. */
  key: string;
  /** What it does to the saved data: nothing (it works on the rows that pass), read or write. */
  effect: "none" | "read" | "write";
  /** A write that takes something away (to the trash: AU-122). The policy asks before (P5). */
  destroys: boolean;
  /**
   * `perRow`: the engine calls it once per row that arrives, and each row out knows the one it comes from.
   * `all`: once, with every row (AU-13).
   */
  mode: "perRow" | "all";
  /**
   * Whether a row out still knows its input row, so `$('Step').item` finds its own across this step: always in
   * `perRow`; in `all`, only where the same rows pass on (sort, limit, remove duplicates), not where they are remade.
   */
  pairs: boolean;
  /**
   * Its outputs, in order. `rules`: one per row of the parameter `rules` (by its `id`), then `OUT.other` when
   * `fallback` says so («Elegir rama»). «error» is not listed: any step gains it with «Salir por error» (AU-16).
   */
  outputs: readonly string[] | "rules";
  /** After the type's own, in the order they are painted. */
  params: readonly ParamSpec[];
}

export interface StepTypeSpec {
  type: string;
  /** A trigger of the category «Boni» is still `trigger`: what starts a run is said by its category (`isTrigger`). */
  category:
    | Category
    | typeof AI_CATEGORY
    | typeof PEOPLE_CATEGORY
    | typeof BONI_CATEGORY
    | typeof PAGE_CATEGORY;
  /** Its inputs: none for a trigger, `MAIN` for the rest, two with names for «Combinar» (AU-124). */
  inputs: readonly string[];
  /** Parameters every action shares, painted first («Colección»: the collection, AU-120). */
  params: readonly ParamSpec[];
  /** One or more. With several, the step has one more `shape` parameter, `ACTION`, painted after `params`. */
  actions: readonly ActionSpec[];
}

/** The key of the only action of a type with one. */
export const RUN = "run";
/** The two inputs of «Combinar». */
export const IN = { main: MAIN, a: "a", b: "b" } as const;

const INPUT: FieldsOf = { of: "input", input: MAIN };
const COLLECTION: FieldsOf = { of: "collection" };
const MEASURES = ["count", "sum", "average", "min", "max"] as const;

/**
 * The field a measure's result goes in, in «Agrupar» and «Contar o sumar» alike: `<measure>_<field>` (`sum_importe`,
 * `max_fecha`), and the measure alone with no field (`count`, a count of rows). Two results of one step with one name,
 * or a result named like a field it groups by, make the automation invalid (`param.sameName`, AU-120).
 */
export const resultName = (measure: string, field?: string): string =>
  field === undefined ? measure : `${measure}_${field}`;
const WITH_FIELD = ["sum", "average", "min", "max"] as const;
const DIRECTION: ParamSpec = {
  key: "direction",
  control: "choice",
  options: ["asc", "desc"],
  place: "shown",
  default: "asc",
};
/** Where a «Fecha» action leaves its result: a field of the row, the rest of the row as it was. */
const TO: ParamSpec = { key: "to", control: "value", of: "text", place: "shown", required: true };
const DATE: ParamSpec = {
  key: "date",
  control: "value",
  of: "date",
  place: "shown",
  required: true,
};
const UNITS = ["minutes", "hours", "days", "weeks", "months", "years"] as const;
/**
 * «Las filas que llegan» or «Las que cumplan…» (AU-121): fixed, so validation can ask for the condition. Like every
 * action of «Colección» it works row by row: «Las que cumplan…» searches once per row that arrives (its conditions
 * may cite it), and once with no row when the step runs with an empty list (AU-14).
 */
const TARGET: ParamSpec = {
  key: "target",
  control: "choice",
  options: ["incoming", "matching"],
  place: "shown",
  shape: true,
  changesRows: true,
  default: "incoming",
};
const TARGET_WHERE: ParamSpec = {
  key: "where",
  control: "conditions",
  over: COLLECTION,
  min: 1,
  place: "shown",
  required: true,
  changesRows: true,
  when: { param: "target", in: ["matching"] },
};

/**
 * The «Permiso» each write action of a «Colección» step is born with when the person's hand adds the step in the
 * editor (AU-187, decision 13 of §10): «Sí» on «Crear una fila», «Modificar filas» and «Crear o modificar», which is
 * the one «Sí» that is not a tap on the cell; «Preguntar» on «Eliminar filas». A step that arrives any other way gets
 * «Preguntar» on all of them (`lowerYes`, AU-188). The editor writes it into the step (`bornParams`): a step saved
 * without the parameter, wherever it came from, reads «Preguntar», so no «Sí» is ever a missing value.
 */
export const PERMISSION_BORN: Readonly<
  Record<"create" | "update" | "upsert" | "trash", "yes" | "ask">
> = { create: "yes", update: "yes", upsert: "yes", trash: "ask" };
/** The parameter «Permiso» (AU-187): the words of a connection's cells; fixed, never an expression (AU-26). */
export const PERMISSION = "permission";
/**
 * The why of a turn's write (AU-143, AU-223: «se queda en el paso y se enseña donde hoy»): plain text of whoever wrote
 * the plan, resolved with the write and given with what it asked (`Asked.why`), so its proposal shows it as the old
 * engine's did. Never painted: only a turn's plan writes it, and a turn's document is never shown or saved.
 */
export const COLLECTION_WHY = "why";
const COLLECTION_WHY_PARAM: ParamSpec = {
  key: COLLECTION_WHY,
  control: "value",
  of: "text",
  place: "hidden",
};
const permission = (action: keyof typeof PERMISSION_BORN): ParamSpec => ({
  key: PERMISSION,
  control: "choice",
  options: ["ask", "yes"],
  place: "shown",
  required: true,
  shape: true,
  // What a step without it reads: never a «Sí» (AU-188). The value a step is born with is `bornParams`'s.
  default: "ask",
});

/**
 * The parameters the code writes into a step when the person's hand adds it in the editor, or gives it another
 * action there (AU-187, AU-188, decision 13 of §10): the «Permiso» of a «Colección» write action as
 * `PERMISSION_BORN` says. Nothing for any other step: every other parameter is its default until the person sets it
 * (AU-87).
 */
export function bornParams(type: string, action: string | undefined): Record<string, ParamValue> {
  if (type !== "collection" || action === undefined || !(action in PERMISSION_BORN)) return {};
  return { [PERMISSION]: PERMISSION_BORN[action as keyof typeof PERMISSION_BORN] };
}

const transform = (
  type: string,
  mode: ActionSpec["mode"],
  pairs: boolean,
  params: readonly ParamSpec[],
): StepTypeSpec => ({
  type,
  category: "transform",
  inputs: [MAIN],
  params: [],
  actions: [{ key: RUN, effect: "none", destroys: false, mode, pairs, outputs: [MAIN], params }],
});

const dateAction = (key: string, params: readonly ParamSpec[]): ActionSpec => ({
  key,
  effect: "none",
  destroys: false,
  mode: "perRow",
  pairs: true,
  outputs: [MAIN],
  params,
});

const collectionAction = (
  key: string,
  effect: "read" | "write",
  params: readonly ParamSpec[],
  destroys = false,
): ActionSpec => ({ key, effect, destroys, mode: "perRow", pairs: true, outputs: [MAIN], params });

/**
 * The type of a field of «Campos que pide» that takes a row of a collection of his (AU-138): its value is the row's id, which
 * «Leer una fila» reads. The menu of a table's row starts with it the automations that ask for a row of that collection.
 */
export const ROW_FIELD = "row";

export const CATALOGUE: readonly StepTypeSpec[] = [
  // ------------------------------------------------------------ Disparadores (§5.9)
  {
    // «Disparado por el usuario» (AU-110). It gives one row: the «Campos que pide», with what it was started with.
    type: "manual",
    category: "trigger",
    inputs: [],
    params: [],
    actions: [
      {
        key: RUN,
        effect: "none",
        destroys: false,
        mode: "all",
        pairs: false,
        outputs: [MAIN],
        params: [
          {
            key: "fields",
            control: "list",
            place: "shown",
            shape: true,
            columns: [
              {
                key: "key",
                control: "value",
                of: "text",
                place: "hidden",
                required: true,
                shape: true,
              },
              {
                key: "name",
                control: "value",
                of: "text",
                place: "shown",
                required: true,
                shape: true,
              },
              {
                key: "type",
                control: "choice",
                options: ["text", "number", "checkbox", "date", "datetime", ROW_FIELD],
                place: "shown",
                required: true,
                shape: true,
                default: "text",
              },
              // Of which collection, for a row of one: what a table's row offers it by (AU-138).
              {
                key: "collection",
                control: "picker",
                of: "collection",
                place: "shown",
                required: true,
                shape: true,
                when: { param: "type", in: [ROW_FIELD] },
              },
            ],
          },
          // «La pueden iniciar» (AU-111): who may start it besides him from Boni. Absent, nobody else.
          {
            key: START_FROM,
            control: "choice",
            options: STARTS_FROM,
            many: true,
            place: "shown",
            shape: true,
          },
        ],
      },
    ],
  },

  {
    // «Programada» (AU-114, F14d): one or more rules, each «Cada hora» (its minute), «Cada día a las» or «Cada
    // semana el día a las», in the account's zone. It gives one row, `date`: the hour that was due (epoch ms), not the
    // hour it ran at, so two runs of the same hour compute the same. The server's scheduler starts it (its `run`
    // reads the rules from a column written at publishing); «Probar» gives now (AU-115).
    type: "schedule",
    category: "trigger",
    inputs: [],
    params: [],
    actions: [
      {
        key: RUN,
        effect: "none",
        destroys: false,
        mode: "all",
        pairs: false,
        outputs: [MAIN],
        params: [
          {
            key: "rules",
            control: "list",
            place: "shown",
            shape: true,
            min: 1,
            columns: [
              {
                key: "key",
                control: "value",
                of: "text",
                place: "hidden",
                required: true,
                shape: true,
              },
              {
                key: "every",
                control: "choice",
                options: SCHEDULE_EVERY,
                place: "shown",
                required: true,
                shape: true,
                default: "day",
              },
              {
                key: "at",
                control: "value",
                of: "time",
                place: "shown",
                required: true,
                shape: true,
                default: "08:00",
              },
              // Read only with `week` (and asked only then): Monday when not given.
              {
                key: "day",
                control: "choice",
                options: SCHEDULE_DAYS,
                place: "shown",
                shape: true,
                when: { param: "every", in: ["week"] },
              },
            ],
          },
        ],
      },
    ],
  },

  // ------------------------------------------------------------ Datos
  {
    // «Colección»: the collection and the action first, and from them the rest (AU-120).
    type: "collection",
    category: "data",
    inputs: [MAIN],
    params: [
      {
        key: "collection",
        control: "picker",
        of: "collection",
        place: "shown",
        required: true,
        shape: true,
      },
    ],
    actions: [
      // «Buscar filas»
      collectionAction("find", "read", [
        {
          key: "where",
          control: "conditions",
          over: COLLECTION,
          place: "shown",
          changesRows: true,
        },
        {
          key: "sort",
          control: "list",
          place: "shown",
          columns: [
            {
              key: "field",
              control: "choice",
              options: COLLECTION,
              place: "shown",
              required: true,
            },
            DIRECTION,
          ],
        },
        {
          key: "limit",
          control: "value",
          of: "number",
          place: "shown",
          required: true,
          changesRows: true,
          default: 50,
        },
        // «Incluir relacionadas»: one level.
        { key: "related", control: "toggle", place: "option", default: false },
      ]),
      // «Leer una fila»
      collectionAction("get", "read", [
        {
          key: "row",
          control: "picker",
          of: "row",
          place: "shown",
          required: true,
          changesRows: true,
        },
      ]),
      // «Crear una fila»
      collectionAction("create", "write", [
        { key: "fields", control: "fields", over: COLLECTION, place: "shown", required: true },
        permission("create"),
        COLLECTION_WHY_PARAM,
      ]),
      // «Modificar filas»
      collectionAction("update", "write", [
        TARGET,
        TARGET_WHERE,
        { key: "fields", control: "fields", over: COLLECTION, place: "shown", required: true },
        permission("update"),
        COLLECTION_WHY_PARAM,
      ]),
      // «Crear o modificar»: the row whose `match` fields hold the same values is modified; with none, one is created.
      collectionAction("upsert", "write", [
        {
          key: "match",
          control: "list",
          min: 1,
          place: "shown",
          required: true,
          changesRows: true,
          columns: [
            {
              key: "field",
              control: "choice",
              options: COLLECTION,
              place: "shown",
              required: true,
            },
          ],
        },
        { key: "fields", control: "fields", over: COLLECTION, place: "shown", required: true },
        permission("upsert"),
      ]),
      // «Eliminar filas»: to the trash, always (AU-122).
      collectionAction("trash", "write", [TARGET, TARGET_WHERE, permission("trash")], true),
      // «Contar o sumar»: one row with the result, or one per value of `groupBy`.
      collectionAction("aggregate", "read", [
        {
          key: "where",
          control: "conditions",
          over: COLLECTION,
          place: "shown",
          changesRows: true,
        },
        {
          key: "measure",
          control: "choice",
          options: MEASURES,
          place: "shown",
          required: true,
          shape: true,
          default: "count",
        },
        {
          key: "field",
          control: "choice",
          options: COLLECTION,
          place: "shown",
          required: true,
          when: { param: "measure", in: WITH_FIELD },
        },
        {
          key: "groupBy",
          control: "choice",
          options: COLLECTION,
          place: "shown",
          changesRows: true,
        },
      ]),
    ],
  },

  // ------------------------------------------------------------ Transformar
  // «Editar campos»: sets fields of each row; `keep` says whether the other fields stay.
  transform("edit", "perRow", true, [
    { key: "fields", control: "fields", over: INPUT, place: "shown", required: true },
    { key: "keep", control: "choice", options: ["all", "none"], place: "shown", default: "all" },
  ]),
  // «Filtrar»
  transform("filter", "perRow", true, [
    {
      key: "where",
      control: "conditions",
      over: INPUT,
      min: 1,
      place: "shown",
      required: true,
      changesRows: true,
    },
  ]),
  // «Ordenar»
  transform("sort", "all", true, [
    {
      key: "by",
      control: "list",
      min: 1,
      place: "shown",
      required: true,
      // What decides the order decides which rows a later «Limitar» keeps (AU-164).
      changesRows: true,
      columns: [
        { key: "field", control: "choice", options: INPUT, place: "shown", required: true },
        DIRECTION,
      ],
    },
  ]),
  // «Limitar»
  transform("limit", "all", true, [
    {
      key: "count",
      control: "value",
      of: "number",
      place: "shown",
      required: true,
      changesRows: true,
    },
    {
      key: "from",
      control: "choice",
      options: ["first", "last"],
      place: "shown",
      changesRows: true,
      default: "first",
    },
  ]),
  // «Quitar duplicados»: rows equal in every field, or in the ones named.
  transform("dedupe", "all", true, [
    {
      key: "by",
      control: "choice",
      options: ["all", "fields"],
      place: "shown",
      shape: true,
      changesRows: true,
      default: "all",
    },
    {
      key: "fields",
      control: "list",
      min: 1,
      place: "shown",
      required: true,
      changesRows: true,
      when: { param: "by", in: ["fields"] },
      columns: [
        { key: "field", control: "choice", options: INPUT, place: "shown", required: true },
      ],
    },
  ]),
  // «Agrupar»: one row per group, with the fields grouped by and one field per measure. With no `by`, one row.
  transform("group", "all", false, [
    {
      key: "by",
      control: "list",
      place: "shown",
      changesRows: true,
      columns: [
        { key: "field", control: "choice", options: INPUT, place: "shown", required: true },
      ],
    },
    {
      key: "measures",
      control: "list",
      min: 1,
      place: "shown",
      required: true,
      columns: [
        // Its result goes in the field `resultName` gives.
        {
          key: "measure",
          control: "choice",
          options: [...MEASURES, "list"],
          place: "shown",
          required: true,
          shape: true,
          default: "count",
        },
        // Not for `count`.
        { key: "field", control: "choice", options: INPUT, place: "shown" },
      ],
    },
  ]),
  // «Separar una lista»: one row per item of a field that holds a list, each knowing the row it comes from.
  transform("split", "perRow", true, [
    {
      key: "field",
      control: "choice",
      options: INPUT,
      place: "shown",
      required: true,
      changesRows: true,
    },
    { key: "keep", control: "choice", options: ["all", "none"], place: "shown", default: "all" },
  ]),
  // «Juntar en una»: one row; each field holds the list of its values, or one field holds every row.
  transform("join", "all", false, [
    {
      key: "into",
      control: "choice",
      options: ["fields", "rows"],
      place: "shown",
      shape: true,
      default: "fields",
    },
    {
      key: "to",
      control: "value",
      of: "text",
      place: "shown",
      required: true,
      shape: true,
      when: { param: "into", in: ["rows"] },
    },
  ]),
  {
    // «Fecha»: date arithmetic, done by the injected `Dates` (effects.ts), with the owner's time zone.
    type: "date",
    category: "transform",
    inputs: [MAIN],
    params: [],
    actions: [
      // «Sumar o restar»
      dateAction("add", [
        DATE,
        { key: "amount", control: "value", of: "number", place: "shown", required: true },
        {
          key: "unit",
          control: "choice",
          options: UNITS,
          place: "shown",
          required: true,
          default: "days",
        },
        TO,
      ]),
      // «Diferencia»
      dateAction("diff", [
        DATE,
        { key: "until", control: "value", of: "date", place: "shown", required: true },
        {
          key: "unit",
          control: "choice",
          options: UNITS,
          place: "shown",
          required: true,
          default: "days",
        },
        TO,
      ]),
      // «Principio de»
      dateAction("startOf", [
        DATE,
        {
          key: "unit",
          control: "choice",
          options: ["day", "week", "month", "year"],
          place: "shown",
          required: true,
          default: "month",
        },
        TO,
      ]),
      // «Sacar una parte»
      dateAction("part", [
        DATE,
        {
          key: "part",
          control: "choice",
          options: ["year", "month", "day", "weekday", "week", "hour", "minute"],
          place: "shown",
          required: true,
          default: "month",
        },
        TO,
      ]),
      // «Dar formato»
      dateAction("format", [
        DATE,
        {
          key: "format",
          control: "choice",
          options: ["date", "dateLong", "time", "dateTime", "weekday", "month", "iso"],
          place: "shown",
          required: true,
          default: "date",
        },
        TO,
      ]),
    ],
  },
  {
    // «Combinar»: only to cross two lists of rows; joining branches needs no step (AU-11, AU-124).
    type: "combine",
    category: "transform",
    inputs: [IN.a, IN.b],
    params: [],
    actions: [
      {
        key: RUN,
        effect: "none",
        destroys: false,
        mode: "all",
        pairs: false,
        outputs: [MAIN],
        params: [
          // By a field, by position, or every row with every row.
          {
            key: "by",
            control: "choice",
            options: ["field", "position", "all"],
            place: "shown",
            required: true,
            shape: true,
            changesRows: true,
            default: "field",
          },
          {
            key: "fieldA",
            control: "choice",
            options: { of: "input", input: IN.a },
            place: "shown",
            required: true,
            changesRows: true,
            when: { param: "by", in: ["field"] },
          },
          {
            key: "fieldB",
            control: "choice",
            options: { of: "input", input: IN.b },
            place: "shown",
            required: true,
            changesRows: true,
            when: { param: "by", in: ["field"] },
          },
          // Which rows come out: only the ones that match, every row of «a», or every row of both.
          {
            key: "keep",
            control: "choice",
            options: ["matches", "a", "both"],
            place: "shown",
            changesRows: true,
            default: "matches",
            when: { param: "by", in: ["field", "position"] },
          },
        ],
      },
    ],
  },

  // ------------------------------------------------------------ Lógica
  {
    // «Si»: two outputs, «sí» and «no» (AU-123).
    type: "if",
    category: "logic",
    inputs: [MAIN],
    params: [],
    actions: [
      {
        key: RUN,
        effect: "none",
        destroys: false,
        mode: "perRow",
        pairs: true,
        outputs: [OUT.yes, OUT.no],
        params: [
          {
            key: "where",
            control: "conditions",
            over: INPUT,
            min: 1,
            place: "shown",
            required: true,
            changesRows: true,
          },
        ],
      },
    ],
  },
  {
    // «Elegir rama»: one output per rule and, in sight, what happens when none matches and whether the first
    // rule that matches takes the row or all of them do (AU-123).
    type: "switch",
    category: "logic",
    inputs: [MAIN],
    params: [],
    actions: [
      {
        key: RUN,
        effect: "none",
        destroys: false,
        mode: "perRow",
        pairs: true,
        outputs: "rules",
        params: [
          {
            key: "rules",
            control: "list",
            min: 1,
            place: "shown",
            required: true,
            shape: true,
            changesRows: true,
            columns: [
              // The output's name in the arrows: fixed, like a step's id.
              {
                key: "id",
                control: "value",
                of: "text",
                place: "hidden",
                required: true,
                shape: true,
              },
              {
                key: "name",
                control: "value",
                of: "text",
                place: "shown",
                required: true,
                shape: true,
              },
              {
                key: "where",
                control: "conditions",
                over: INPUT,
                min: 1,
                place: "shown",
                required: true,
              },
            ],
          },
          {
            key: "fallback",
            control: "choice",
            options: ["none", "other"],
            place: "shown",
            shape: true,
            changesRows: true,
            default: "none",
          },
          {
            key: "match",
            control: "choice",
            options: ["first", "all"],
            place: "shown",
            shape: true,
            changesRows: true,
            default: "first",
          },
        ],
      },
    ],
  },
  {
    // «Parar con error»: the run stops there, failed, with this message.
    type: "stop",
    category: "logic",
    inputs: [MAIN],
    params: [],
    actions: [
      {
        key: RUN,
        effect: "none",
        destroys: false,
        mode: "all",
        pairs: false,
        outputs: [],
        params: [{ key: "message", control: "value", of: "text", place: "shown", required: true }],
      },
    ],
  },
];

// ---------------------------------------------------------------- reading it

/** A type of the catalogue by its key. */
export const stepType = (type: string): StepTypeSpec | undefined =>
  CATALOGUE.find((t) => t.type === type);

/**
 * «Código» (code.ts, F14c): reachable by its type but not in `CATALOGUE`: the editor's panel offers it beside the
 * catalogue (apps/boni-web adding.ts, AU-30), and validation without a `CodeContext` refuses it (`step.unknownType`). One input, one output,
 * no parameter the catalogue paints (its two are the editor's, validated by `validate`), and one action whose mode is
 * its «Se ejecuta». Its effect is `none`: it changes the rows it receives, and what it reads goes through its
 * connections (box.ts), not through an action that reads.
 */
const CODE_STEP: StepTypeSpec = {
  type: CODE_TYPE,
  category: "transform",
  inputs: [MAIN],
  params: [],
  actions: [
    {
      key: RUN,
      effect: "none",
      destroys: false,
      mode: "all",
      pairs: false,
      outputs: [MAIN],
      params: [],
    },
  ],
};
const CODE_PER_ROW: ActionSpec = {
  ...(CODE_STEP.actions[0] as ActionSpec),
  mode: "perRow",
  pairs: true,
};

/**
 * «Fin de rama» (AU-258): where the branch of a turn's condition ends. A plan step under a condition (`when`) is that
 * condition's branch, and what follows it hangs from this step instead of from the «Si»: it waits for the branch
 * (its input `after`, from the step under the condition and the «Si»'s «no») and gives the rows that reached the «Si»
 * (its input `MAIN`), each with its own path. So what decided the condition stays in its branch, as the old engine
 * kept it (§5.18, question A, decided 2026-12-04), and a citation of a step of the branch carries
 * it (`Run.branches`). Not in `CATALOGUE`, never in the editor: only a turn's automation has it, and validation refuses
 * it elsewhere (`ValidationContext.turn`). Its hidden parameter `if` names the «Si»; validation checks the shape.
 */
export const BRANCH_END_TYPE = "branchEnd";
/** «Fin de rama»'s second input and its parameter. */
export const BRANCH_END = { after: "after", if: "if" } as const;
const BRANCH_END_STEP: StepTypeSpec = {
  type: BRANCH_END_TYPE,
  category: "logic",
  inputs: [MAIN, BRANCH_END.after],
  params: [],
  actions: [
    {
      key: RUN,
      effect: "none",
      destroys: false,
      mode: "all",
      pairs: true,
      outputs: [MAIN],
      params: [
        {
          key: BRANCH_END.if,
          control: "value",
          of: "text",
          place: "hidden",
          required: true,
          shape: true,
        },
      ],
    },
  ],
};

/**
 * The four reader steps (AU-57, F15 E2): «Extraer datos», «Clasificar», «Resumir» and «Escribir texto». Like «Código»,
 * reachable by their types but not in `CATALOGUE` (the editor offers them beside it), and validation refuses them
 * (`step.unknownType`) unless its context says a model can be called (`ValidationContext.ai`). Each works row by row
 * and keeps its rows paired; none has an effect on the saved data and none takes a connection (AU-46). What each
 * does is in ai.ts: the engine reads all the rows first, in batches, through `RunDeps.ai`.
 */
const P = READER_PARAMS;
const TEXT: ParamSpec = {
  key: P.text,
  control: "value",
  of: "text",
  place: "shown",
  required: true,
};

/** The kinds of call a step makes to a model (docs/automatizaciones.md §5.16): the class, never a model's role. */
export { CALL_KINDS, type CallKind };
/**
 * The kind of call an AI step makes, by its type (§5.16): never by its model, a tag or the person. «Agente» calls by
 * rounds with tools; the four readers and Boni's pieces read; «Decisora» decides. Null: a step that calls no model.
 * The server counts uses by it and the editor asks «Modelo»'s choices of it (AU-238).
 */
export function callKindOf(type: unknown): CallKind | null {
  if (type === AGENT_TYPE) return "agent";
  if (typeof type !== "string") return null;
  if (isReaderType(type)) return "reading";
  if (type === "boni.mailDecider") return "decision";
  return isBoniType(type) ? "reading" : null;
}
/** «Modelo» (AU-238): nothing («El de la cuenta»), a model's id of «Modelos» or a tag of the step's kind of call. */
const MODEL: ParamSpec = {
  key: P.model,
  control: "value",
  of: "text",
  place: "shown",
  shape: true,
};
/**
 * «Reintentar si el modelo falla» (`AI_RETRY`, decision 28 of §10), behind «Añadir opción» in the five AI steps: a
 * whole number of retries from 0 (born: none) to `AI_RETRY.max`, after a timeout or a provider's 5xx only.
 */
const RETRIES: ParamSpec = {
  key: RETRY_PARAM,
  control: "value",
  of: "number",
  place: "option",
  shape: true,
  default: AI_RETRY.born,
};
const reader = (type: ReaderType, params: readonly ParamSpec[]): StepTypeSpec => ({
  type,
  category: AI_CATEGORY,
  inputs: [MAIN],
  params: [],
  actions: [
    {
      key: RUN,
      effect: "none",
      destroys: false,
      mode: "perRow",
      pairs: true,
      outputs: [MAIN],
      params,
    },
  ],
});
const READER_STEPS: Readonly<Record<ReaderType, StepTypeSpec>> = {
  extract: reader("extract", [
    TEXT,
    {
      key: P.fields,
      control: "list",
      place: "shown",
      required: true,
      shape: true,
      min: 1,
      max: EXTRACT_FIELDS_MAX,
      columns: [
        { key: "key", control: "value", of: "text", place: "shown", required: true },
        { key: "type", control: "choice", options: EXTRACT_TYPES, place: "shown", required: true },
        { key: "line", control: "value", of: "text", place: "shown" },
        {
          key: "options",
          control: "value",
          of: "any",
          place: "shown",
          when: { param: "type", in: ["options"] },
        },
      ],
    },
    MODEL,
    RETRIES,
  ]),
  classify: reader("classify", [
    TEXT,
    // Fixed, or an expression that gives the list: the reader answers one of them or nothing.
    { key: P.options, control: "value", of: "any", place: "shown", required: true },
    MODEL,
    RETRIES,
  ]),
  summarize: reader("summarize", [
    TEXT,
    MODEL,
    {
      key: P.length,
      control: "choice",
      options: ["short", "medium", "long"],
      place: "option",
      shape: true,
      default: "short",
    },
    RETRIES,
  ]),
  write: reader("write", [
    { key: P.instructions, control: "value", of: "text", place: "shown", required: true },
    // «Texto (puede faltar)»: instructions alone write a text from nothing (AU-57).
    { key: P.text, control: "value", of: "text", place: "shown" },
    MODEL,
    RETRIES,
  ]),
};
/**
 * «Agente» (AU-50, F15 E3): reachable by its type like the readers, and like them only with `ValidationContext.ai`.
 * One input, one output; its six shown parameters are AU-50's (its connections are the step's, not a parameter),
 * «Rondas máximas» behind «Añadir opción» (AU-58). Its effect is `none`: what it reads and writes goes through its
 * connections, as a «Código»'s does. «Se ejecuta» picks its action's mode (`actionOf`).
 */
const A = AGENT_PARAMS;
const AGENT_STEP: StepTypeSpec = {
  type: AGENT_TYPE,
  category: AI_CATEGORY,
  inputs: [MAIN],
  params: [],
  actions: [
    {
      key: RUN,
      effect: "none",
      destroys: false,
      mode: "all",
      pairs: false,
      outputs: [MAIN],
      params: [
        { key: A.instructions, control: "value", of: "text", place: "shown", required: true },
        { ...MODEL, key: A.model },
        {
          key: A.reads,
          control: "choice",
          options: AGENT_READS,
          place: "shown",
          shape: true,
          default: "ai",
        },
        // No `when`: changing «Lecturas» keeps the code (AU-51). It is required, and read, only with «code».
        { key: A.code, control: "value", of: "text", place: "shown" },
        {
          key: A.answer,
          control: "choice",
          options: AGENT_ANSWERS,
          place: "shown",
          shape: true,
          default: "text",
        },
        {
          key: A.fields,
          control: "list",
          place: "shown",
          required: true,
          shape: true,
          min: 1,
          max: EXTRACT_FIELDS_MAX,
          when: { param: A.answer, in: ["fields"] },
          columns: [
            { key: "key", control: "value", of: "text", place: "shown", required: true },
            {
              key: "type",
              control: "choice",
              options: EXTRACT_TYPES,
              place: "shown",
              required: true,
            },
            { key: "line", control: "value", of: "text", place: "shown" },
            {
              key: "options",
              control: "value",
              of: "any",
              place: "shown",
              when: { param: "type", in: ["options"] },
            },
          ],
        },
        {
          key: A.mode,
          control: "choice",
          options: AGENT_MODES,
          place: "shown",
          shape: true,
          default: "all",
        },
        {
          key: A.maxRounds,
          control: "value",
          of: "number",
          place: "option",
          shape: true,
          default: AGENT_ROUNDS.born,
        },
        {
          key: A.tools,
          control: "list",
          place: "option",
          max: AGENT_TOOLS.max,
          columns: [
            { key: "name", control: "value", of: "text", place: "shown", required: true },
            { key: "inputs", control: "value", of: "any", place: "shown" },
            { key: "code", control: "value", of: "text", place: "shown", required: true },
            // It is a function of «Funciones» (AU-147): its inputs and its code follow that one's.
            { key: SAVED_TOOL, control: "toggle", place: "option", shape: true },
          ],
        },
        // «Memoria» (AU-222): only under «Mensaje de chat» (`agent.memory.notChat`).
        {
          key: A.memory,
          control: "value",
          of: "number",
          place: "option",
          shape: true,
          default: AGENT_MEMORY.born,
        },
        // «Ejemplos» (D-118): fixed in the step, so nothing a run read becomes one.
        {
          key: A.examples,
          control: "list",
          place: "option",
          shape: true,
          max: AGENT_EXAMPLES.max,
          columns: [
            { key: "day", control: "value", of: "text", place: "shown", shape: true },
            {
              key: "read",
              control: "value",
              of: "text",
              place: "shown",
              shape: true,
              required: true,
            },
            { key: "want", control: "value", of: "text", place: "shown", shape: true },
          ],
        },
        // «Esta página» (AU-137): only under «Mensaje de chat» (`agent.page.notChat`).
        {
          key: A.page,
          control: "choice",
          options: PAGE_ABILITIES,
          many: true,
          place: "option",
          shape: true,
        },
        RETRIES,
      ],
    },
  ],
};
const AGENT_PER_ROW: ActionSpec = {
  ...(AGENT_STEP.actions[0] as ActionSpec),
  mode: "perRow",
  pairs: true,
};

/** «Una vez por fila», behind «Añadir opción» (AU-125, AU-201): it gives the step its mode (`actionOf`). */
const PEOPLE_MODE: ParamSpec = {
  key: ASK_PARAMS.mode,
  control: "choice",
  options: PEOPLE_MODES,
  place: "option",
  shape: true,
  default: "all",
};
/**
 * «Por dónde» (AU-246, decision 29 of §10): one or both of the owner's own surfaces, shown, fixed in the step (never an
 * expression), born as `VIA_BORN` says for each type.
 */
const via = (type: "ask" | "notify"): ParamSpec => ({
  key: ASK_PARAMS.via,
  control: "choice",
  // Only a question is asked by a call: a notice has nothing to be answered (D-127).
  options: type === "ask" ? PEOPLE_VIA : PEOPLE_VIA.filter((v) => v !== "call"),
  many: true,
  place: "shown",
  required: true,
  shape: true,
  default: [...VIA_BORN[type]],
});
/** «Dónde» (AU-201), behind «Añadir opción»: the devices a notification goes to, a closed list of his own. */
const WHERE: ParamSpec = {
  key: NOTIFY_PARAMS.where,
  control: "choice",
  options: NOTIFY_WHERE,
  place: "option",
  shape: true,
  default: "all",
};
/**
 * «Preguntar» (AU-125, F15 E4): reachable by its type, only with `ValidationContext.people`. Shown: the question,
 * «Por dónde» (AU-246), the kind of answer with its options (only for «Una opción» and «Varias opciones», fixed or from
 * an expression that gives the list) and «Días de espera»; behind «Añadir opción», «Una vez por fila», «Dónde» of its
 * notification and «Solo desde un dispositivo personal». Two outputs: the row with its answer, and «sin respuesta».
 * Its effect is `none`: it asks the owner, and the engine waits.
 */
const ASK_ACTION: ActionSpec = {
  key: RUN,
  effect: "none",
  destroys: false,
  mode: "all",
  pairs: true,
  outputs: [MAIN, NO_ANSWER],
  params: [
    { key: ASK_PARAMS.question, control: "value", of: "text", place: "shown", required: true },
    via("ask"),
    {
      key: ASK_PARAMS.answer,
      control: "choice",
      options: ASK_ANSWERS,
      place: "shown",
      shape: true,
      default: "yesNo",
    },
    {
      key: ASK_PARAMS.options,
      control: "value",
      of: "any",
      place: "shown",
      required: true,
      when: { param: ASK_PARAMS.answer, in: ["one", "several"] },
    },
    // «Una fila de…» (AU-222): the collection whose rows that reach the step it offers.
    {
      key: ASK_PARAMS.collection,
      control: "picker",
      of: "collection",
      place: "shown",
      required: true,
      shape: true,
      when: { param: ASK_PARAMS.answer, in: ["row"] },
    },
    {
      key: ASK_PARAMS.waitDays,
      control: "value",
      of: "number",
      place: "shown",
      shape: true,
      default: ASK_LIMITS.waitDays.born,
    },
    PEOPLE_MODE,
    WHERE,
    // «Solo desde un dispositivo personal» (decision 26 of §10): off when born, any device of the account answers.
    { key: ASK_PARAMS.personal, control: "toggle", place: "option", shape: true, default: false },
    {
      key: ASK_PARAMS.callName,
      control: "value",
      of: "text",
      place: "option",
      shape: true,
      when: { param: ASK_PARAMS.via, in: ["call"] },
    },
    {
      key: ASK_PARAMS.callDuring,
      control: "picker",
      of: "situation",
      many: true,
      place: "option",
      shape: true,
      when: { param: ASK_PARAMS.via, in: ["call"] },
    },
  ],
};
const ASK_STEP: StepTypeSpec = {
  type: ASK_TYPE,
  category: PEOPLE_CATEGORY,
  inputs: [MAIN],
  params: [],
  actions: [ASK_ACTION],
};
const ASK_PER_ROW: ActionSpec = { ...ASK_ACTION, mode: "perRow" };
/**
 * «Avisar» (AU-201): **Texto** and «Por dónde» (AU-246), and behind «Añadir opción» «Una vez por fila» and «Dónde»
 * (decision 17 of §10). No parameter names a recipient: a notice goes to the owner, by the surfaces «Por dónde» and on the
 * devices «Dónde» names, closed lists fixed in the step (P2, P14). The rows pass on as they came.
 */
const NOTIFY_ACTION: ActionSpec = {
  key: RUN,
  effect: "none",
  destroys: false,
  mode: "all",
  pairs: true,
  outputs: [MAIN],
  params: [
    { key: NOTIFY_PARAMS.text, control: "value", of: "text", place: "shown", required: true },
    via("notify"),
    PEOPLE_MODE,
    WHERE,
  ],
};
const NOTIFY_STEP: StepTypeSpec = {
  type: NOTIFY_TYPE,
  category: PEOPLE_CATEGORY,
  inputs: [MAIN],
  params: [],
  actions: [NOTIFY_ACTION],
};
const NOTIFY_PER_ROW: ActionSpec = { ...NOTIFY_ACTION, mode: "perRow" };
/**
 * A turn's reply said once per item (AU-143, AU-202): only a turn's plan sets it (`planToAutomation`, a reply that walks
 * a list), so it is never shown; it gives the step its mode (`actionOf`), each row its own answer with its own label.
 */
const REPLY_MODE: ParamSpec = {
  key: REPLY_PARAMS.mode,
  control: "choice",
  options: PEOPLE_MODES,
  place: "hidden",
  shape: true,
  default: "all",
};
/**
 * «Etiqueta» and «Valor» of a «Gráfica» (AU-222): a field of the rows that arrive, fixed. Not required: a chart saved
 * without them draws the first text and the first number, as it did.
 */
const chartField = (key: string): ParamSpec => ({
  key,
  control: "choice",
  options: INPUT,
  place: "shown",
  shape: true,
  unset: true,
  when: { param: REPLY_PARAMS.as, in: ["chart"] },
});
/** «Responder» (AU-202): **Respuesta**, once per run of the step; no recipient either. The rows pass on. */
const REPLY_STEP: StepTypeSpec = {
  type: REPLY_TYPE,
  category: PEOPLE_CATEGORY,
  inputs: [MAIN],
  params: [],
  actions: [
    {
      key: RUN,
      effect: "none",
      destroys: false,
      mode: "all",
      pairs: true,
      outputs: [MAIN],
      params: [
        { key: REPLY_PARAMS.text, control: "value", of: "text", place: "shown", required: true },
        {
          key: REPLY_PARAMS.as,
          control: "choice",
          options: [...REPLY_AS],
          place: "option",
          shape: true,
          default: "text",
        },
        chartField(REPLY_PARAMS.label),
        chartField(REPLY_PARAMS.value),
        REPLY_MODE,
      ],
    },
  ],
};
const REPLY_PER_ROW: ActionSpec = { ...(REPLY_STEP.actions[0] as ActionSpec), mode: "perRow" };
/** The spec of a «Personas» step's type, or undefined. */
export const peopleStep = (type: string): StepTypeSpec | undefined =>
  type === ASK_TYPE
    ? ASK_STEP
    : type === NOTIFY_TYPE
      ? NOTIFY_STEP
      : type === REPLY_TYPE
        ? REPLY_STEP
        : undefined;

// ---------------------------------------------------------------- «Actuar en una página» (§5.11, F17)

/** A field of the rows that arrive, drawn in a block: the first number, or the first text, when none is chosen. */
const shownField = (key: string, as: readonly ShownAs[]): ParamSpec => ({
  key,
  control: "choice",
  options: INPUT,
  place: "shown",
  shape: true,
  unset: true,
  when: { param: SHOW_PARAMS.as, in: as },
});
/**
 * «Mostrar en un bloque» (AU-134): **Página** and **Bloque**, fixed, and what that block shows: «Texto» for a text, the
 * fields a chart or a number draws. `as` is written with the block. It changes nothing he saved, so it asks nobody. The
 * rows pass on as they came.
 */
const PAGE_SHOW_STEP: StepTypeSpec = {
  type: PAGE_SHOW_TYPE,
  category: PAGE_CATEGORY,
  inputs: [MAIN],
  params: [],
  actions: [
    {
      key: RUN,
      effect: "none",
      destroys: false,
      mode: "all",
      pairs: true,
      outputs: [MAIN],
      params: [
        {
          key: SHOW_PARAMS.page,
          control: "picker",
          of: "page",
          place: "shown",
          required: true,
          shape: true,
        },
        {
          key: SHOW_PARAMS.block,
          control: "picker",
          of: "block",
          place: "shown",
          required: true,
          shape: true,
        },
        {
          key: SHOW_PARAMS.as,
          control: "choice",
          options: SHOWN_AS,
          place: "hidden",
          shape: true,
        },
        {
          key: SHOW_PARAMS.text,
          control: "value",
          of: "text",
          place: "shown",
          required: true,
          when: { param: SHOW_PARAMS.as, in: ["text"] },
        },
        shownField(SHOW_PARAMS.label, ["chart"]),
        shownField(SHOW_PARAMS.value, ["chart", "number"]),
      ],
    },
  ],
};
const ofPage = (key: string, of: "page" | "control"): ParamSpec => ({
  key,
  control: "picker",
  of,
  place: "shown",
  required: true,
  shape: true,
});
/** «Leer valores» (AU-134): **Página**, fixed. One row, with what each of its controls holds as the step runs. */
const PAGE_READ_STEP: StepTypeSpec = {
  type: PAGE_READ_TYPE,
  category: PAGE_CATEGORY,
  inputs: [MAIN],
  params: [],
  actions: [
    {
      key: RUN,
      effect: "none",
      destroys: false,
      mode: "all",
      pairs: false,
      outputs: [MAIN],
      params: [ofPage(CONTROL_PARAMS.page, "page")],
    },
  ],
};
/**
 * «Poner valor» (AU-134): **Página** and **Control**, fixed, and **Valor**, once with all the rows; none leaves the
 * control with nothing. It changes what a page shows, never his data, so it asks nobody. The rows pass on as they came.
 */
const PAGE_SET_STEP: StepTypeSpec = {
  type: PAGE_SET_TYPE,
  category: PAGE_CATEGORY,
  inputs: [MAIN],
  params: [],
  actions: [
    {
      key: RUN,
      effect: "none",
      destroys: false,
      mode: "all",
      pairs: true,
      outputs: [MAIN],
      params: [
        ofPage(CONTROL_PARAMS.page, "page"),
        ofPage(CONTROL_PARAMS.control, "control"),
        { key: CONTROL_PARAMS.value, control: "value", of: "any", place: "shown" },
      ],
    },
  ],
};
/** «Abrir página» (AU-134): **Página**, fixed; once with all the rows, which pass on as they came. */
const PAGE_OPEN_STEP: StepTypeSpec = {
  type: PAGE_OPEN_TYPE,
  category: PAGE_CATEGORY,
  inputs: [MAIN],
  params: [],
  actions: [
    {
      key: RUN,
      effect: "none",
      destroys: false,
      mode: "all",
      pairs: true,
      outputs: [MAIN],
      params: [ofPage(OPEN_PARAMS.page, "page")],
    },
  ],
};
const PAGE_STEPS: Readonly<Record<string, StepTypeSpec>> = {
  [PAGE_SHOW_TYPE]: PAGE_SHOW_STEP,
  [PAGE_READ_TYPE]: PAGE_READ_STEP,
  [PAGE_SET_TYPE]: PAGE_SET_STEP,
  [PAGE_OPEN_TYPE]: PAGE_OPEN_STEP,
};
/** The spec of a step that acts on a page, or undefined: only with `ValidationContext.pages`. */
export const pageStep = (type: string): StepTypeSpec | undefined =>
  Object.hasOwn(PAGE_STEPS, type) ? PAGE_STEPS[type] : undefined;

// ---------------------------------------------------------------- calls, waits and groups (§5.9, F18)

/** «Se ejecuta» of «Llamar automatización»: in sight, since once or once per row gives other rows. */
const CALL_MODE: ParamSpec = {
  key: CALL_PARAMS.mode,
  control: "choice",
  options: CALL_MODES,
  place: "shown",
  shape: true,
  default: "all",
};
const automationOf = (key: string): ParamSpec => ({
  key,
  control: "picker",
  of: "automation",
  place: "shown",
  required: true,
  shape: true,
});
const COLLECTION_PICKER: ParamSpec = {
  key: "collection",
  control: "picker",
  of: "collection",
  place: "shown",
  required: true,
  shape: true,
};
/** A trigger with one action, and its parameters; `read`, one that gives a row of the collection it asks for first. */
const startsBy = (
  type: string,
  params: readonly ParamSpec[],
  effect: "none" | "read" = "none",
): StepTypeSpec => ({
  type,
  category: "trigger",
  inputs: [],
  params: effect === "read" ? [COLLECTION_PICKER] : [],
  actions: [
    {
      key: RUN,
      effect,
      destroys: false,
      mode: "all",
      pairs: false,
      outputs: [MAIN],
      params,
    },
  ],
});
/**
 * «Llamar automatización» (AU-112, calls.ts): which one, fixed, and what each field it asks for is given. It gives the
 * rows that reached the other's «Devolver», or the ones that came in when it has none. Its effect is `none`: what the
 * other one does is decided in its own run, with its own «Sí».
 */
const CALL_ACTION: ActionSpec = {
  key: RUN,
  effect: "none",
  destroys: false,
  mode: "all",
  pairs: false,
  outputs: [MAIN],
  params: [
    automationOf(CALL_PARAMS.automation),
    CALL_MODE,
    {
      key: CALL_PARAMS.fields,
      control: "list",
      place: "shown",
      columns: [
        {
          key: "key",
          control: "value",
          of: "text",
          place: "hidden",
          required: true,
          shape: true,
        },
        { key: "value", control: "value", of: "any", place: "shown" },
      ],
    },
  ],
};
const CALL_PER_ROW: ActionSpec = { ...CALL_ACTION, mode: "perRow", pairs: true };
/** A step of logic that works with all the rows and passes them on as they came. */
const passing = (type: string, params: readonly ParamSpec[]): StepTypeSpec => ({
  type,
  category: "logic",
  inputs: [MAIN],
  params: [],
  actions: [
    {
      key: RUN,
      effect: "none",
      destroys: false,
      mode: "all",
      pairs: true,
      outputs: [MAIN],
      params,
    },
  ],
});
/** «Esperar» until an hour asks for it; the day is optional: none, the next time it is that hour. */
const whenWait = (how: (typeof WAIT_HOW)[number]) => ({ param: WAIT_PARAMS.how, in: [how] });
const FLOW_STEPS: Readonly<Record<string, StepTypeSpec>> = {
  [CALL_TYPE]: {
    type: CALL_TYPE,
    category: "logic",
    inputs: [MAIN],
    params: [],
    actions: [CALL_ACTION],
  },
  // «Devolver» (AU-112): what reaches it is what the automation that called this one gets. Called by nobody, nothing.
  [RETURN_TYPE]: passing(RETURN_TYPE, []),
  [WAIT_TYPE]: passing(WAIT_TYPE, [
    {
      key: WAIT_PARAMS.how,
      control: "choice",
      options: WAIT_HOW,
      place: "shown",
      shape: true,
      default: "for",
    },
    {
      key: WAIT_PARAMS.amount,
      control: "value",
      of: "number",
      place: "shown",
      required: true,
      default: 1,
      when: whenWait("for"),
    },
    {
      key: WAIT_PARAMS.unit,
      control: "choice",
      options: WAIT_UNITS,
      place: "shown",
      required: true,
      default: "hours",
      when: whenWait("for"),
    },
    {
      key: WAIT_PARAMS.at,
      control: "value",
      of: "time",
      place: "shown",
      required: true,
      default: "08:00",
      when: whenWait("until"),
    },
    {
      key: WAIT_PARAMS.day,
      control: "value",
      of: "date",
      place: "shown",
      when: whenWait("until"),
    },
  ]),
  [BATCH_TYPE]: passing(BATCH_TYPE, [
    {
      key: BATCH_PARAMS.size,
      control: "value",
      of: "number",
      place: "shown",
      required: true,
      default: BATCH_LIMITS.size.born,
    },
  ]),
  // «Falla una automatización» (AU-118): one row, `FAILURE_ROW`; the server starts it (apps/server failures.ts).
  [FAILURE_TYPE]: startsBy(FAILURE_TYPE, [
    {
      key: FAILURE_PARAMS.which,
      control: "choice",
      options: FAILURE_WHICH,
      place: "shown",
      shape: true,
      default: "all",
    },
    {
      key: FAILURE_PARAMS.automations,
      control: "list",
      place: "shown",
      required: true,
      shape: true,
      min: 1,
      columns: [automationOf("automation")],
      when: { param: FAILURE_PARAMS.which, in: ["some"] },
    },
  ]),
  // «Cuando cambia una colección» (AU-113): the row, what happened to it and what it held; apps/server changes.ts.
  [CHANGE_TYPE]: startsBy(
    CHANGE_TYPE,
    [
      {
        key: CHANGE_PARAMS.on,
        control: "choice",
        options: CHANGE_ON,
        many: true,
        place: "shown",
        required: true,
        shape: true,
        default: ["created"],
      },
      {
        key: CHANGE_PARAMS.fields,
        control: "list",
        place: "shown",
        shape: true,
        columns: [
          {
            key: "field",
            control: "choice",
            options: COLLECTION,
            place: "shown",
            required: true,
            shape: true,
          },
        ],
        when: { param: CHANGE_PARAMS.on, in: ["updated"] },
      },
      {
        key: CHANGE_PARAMS.where,
        control: "conditions",
        over: COLLECTION,
        place: "shown",
        shape: true,
      },
    ],
    "read",
  ),
  // «Cuando empieza o acaba una situación» (situation.ts, D-127): it gives one row, `date`, the moment it did.
  [SITUATION_TYPE]: startsBy(SITUATION_TYPE, [
    {
      key: SITUATION_PARAMS.situation,
      control: "picker",
      of: "situation",
      place: "shown",
      required: true,
      shape: true,
    },
    {
      key: SITUATION_PARAMS.when,
      control: "choice",
      options: SITUATION_WHEN,
      place: "shown",
      shape: true,
      default: SITUATION_BORN.when,
    },
    {
      key: SITUATION_PARAMS.days,
      control: "choice",
      options: SCHEDULE_DAYS,
      many: true,
      place: "shown",
      shape: true,
    },
    ...(["from", "to"] as const).map((key) => ({
      key: SITUATION_PARAMS[key],
      control: "value" as const,
      of: "time" as const,
      place: "shown" as const,
      required: true as const,
      shape: true as const,
      default: SITUATION_BORN[key],
    })),
    {
      key: SITUATION_PARAMS.only,
      control: "picker",
      of: "situation",
      place: "shown",
      shape: true,
    },
  ]),
  // «Empezar o acabar una situación» (situationSet.ts, D-180): it touches no data, and the rows pass on as they came.
  [SITUATION_SET_TYPE]: {
    type: SITUATION_SET_TYPE,
    category: PEOPLE_CATEGORY,
    inputs: [MAIN],
    params: [],
    actions: [
      {
        key: RUN,
        effect: "none",
        destroys: false,
        mode: "all",
        pairs: true,
        outputs: [MAIN],
        params: [
          {
            key: SITUATION_SET_PARAMS.situation,
            control: "picker",
            of: "situation",
            place: "shown",
            required: true,
            shape: true,
          },
          {
            key: SITUATION_SET_PARAMS.when,
            control: "choice",
            options: SITUATION_WHEN,
            place: "shown",
            shape: true,
            default: SITUATION_SET_BORN.when,
          },
          {
            key: SITUATION_SET_PARAMS.lasts,
            control: "choice",
            options: SITUATION_LASTS,
            place: "shown",
            shape: true,
            default: SITUATION_SET_BORN.lasts,
            when: { param: SITUATION_SET_PARAMS.when, in: ["began"] },
          },
        ],
      },
    ],
  },
  // «Al subir un archivo» (AU-117): the row and its file, with the text Boni reads in it, from outside.
  [UPLOAD_TYPE]: startsBy(
    UPLOAD_TYPE,
    [
      {
        key: UPLOAD_PARAMS.kind,
        control: "choice",
        options: [ANY_KIND, ...FILE_KINDS],
        place: "shown",
        shape: true,
        default: ANY_KIND,
      },
    ],
    "read",
  ),
};
/** The spec of a step of calls.ts or changes.ts, or undefined. «Llamar automatización» only runs with `RunDeps.calls`. */
export const flowStep = (type: string): StepTypeSpec | undefined =>
  Object.hasOwn(FLOW_STEPS, type) ? FLOW_STEPS[type] : undefined;

/**
 * «Consultar una web» (web.ts, IN-01 to IN-13): once per run whatever arrives (IN-06), and everything it takes is fixed.
 * Its effect is `none`: it touches no saved data. What it does outside is decided by the policy apart (P34). Only with
 * `ValidationContext.web`.
 */
const WEB_STEP: StepTypeSpec = {
  type: WEB_TYPE,
  category: "data",
  inputs: [MAIN],
  params: [],
  actions: [
    {
      key: RUN,
      effect: "none",
      destroys: false,
      mode: "all",
      pairs: false,
      outputs: [MAIN],
      params: [
        // Missing, `webProblems` says it: a proposal may come without one (IN-07).
        { key: WEB_PARAMS.address, control: "value", of: "address", place: "shown", shape: true },
        // Which key, by its id: the app offers the ones of that site (IN-30).
        { key: WEB_PARAMS.key, control: "value", of: "text", place: "shown", shape: true },
        { key: WEB_PARAMS.allowed, control: "value", of: "text", place: "hidden", shape: true },
        {
          key: WEB_PARAMS.read,
          control: "choice",
          options: WEB_READS,
          place: "shown",
          shape: true,
          default: "data",
        },
        {
          key: WEB_PARAMS.list,
          control: "value",
          of: "text",
          place: "shown",
          shape: true,
          when: { param: WEB_PARAMS.read, in: ["data"] },
        },
        {
          key: WEB_PARAMS.required,
          control: "list",
          when: { param: WEB_PARAMS.read, in: ["data"] },
          place: "option",
          shape: true,
          columns: [
            {
              key: "field",
              control: "value",
              of: "text",
              place: "shown",
              required: true,
              shape: true,
            },
          ],
        },
      ],
    },
  ],
};
export const webStep = (type: string): StepTypeSpec | undefined =>
  type === WEB_TYPE ? WEB_STEP : undefined;

/** The spec of a reader step's type, or undefined. */
export const readerStep = (type: string): StepTypeSpec | undefined =>
  isReaderType(type) ? READER_STEPS[type] : undefined;

// ---------------------------------------------------------------- «Boni» (AU-127, AU-137, AU-220, F16)

/** «Se ejecuta» of a Boni step that is not a trigger, behind «Añadir opción»: it gives the step its mode (`actionOf`). */
const BONI_MODE: ParamSpec = {
  key: BONI_PARAMS.mode,
  control: "choice",
  options: ["all", "perRow"],
  place: "option",
  shape: true,
  default: "all",
};
/** A text fixed in the step (AU-26). */
const fixedText = (key: string, required = false): ParamSpec => ({
  key,
  control: "value",
  of: "text",
  place: "shown",
  shape: true,
  ...(required ? { required: true as const } : {}),
});
const fixedNumber = (key: string, born: number): ParamSpec => ({
  key,
  control: "value",
  of: "number",
  place: "shown",
  shape: true,
  default: born,
});
/** «Acción de Boni»'s and «Lector de Boni»'s arguments: each a key fixed in the step and a value, fixed or not. */
const BONI_ARGS: ParamSpec = {
  key: BONI_PARAMS.args,
  control: "list",
  place: "shown",
  shape: true,
  columns: [
    fixedText("key", true),
    { key: "value", control: "value", of: "any", place: "shown", required: true },
  ],
};
/** Why it is done, as the plan said it: plain text of whoever wrote it, never the «Nota» (AU-223). */
const BONI_WHY: ParamSpec = { key: BONI_PARAMS.why, control: "value", of: "text", place: "option" };
/** What each piece lets change (AU-127), by key: each fixed in the step, so the map and the policy know it. */
const PIECE_PARAMS: Readonly<Record<string, ParamSpec>> = {
  model: fixedText(BONI_PARAMS.model),
  collections: {
    key: BONI_PARAMS.collections,
    control: "list",
    place: "shown",
    required: true,
    shape: true,
    min: 1,
    columns: [
      {
        key: "collection",
        control: "picker",
        of: "collection",
        place: "shown",
        required: true,
        shape: true,
      },
    ],
  },
  // «Regla del remitente» (AU-249): a table fixed in the step, so nothing from a mail and no model writes where a
  // sender's mail goes (AU-230). «A una colección» names the collection; «No leer» names none.
  rules: {
    key: BONI_PARAMS.rules,
    control: "list",
    place: "shown",
    shape: true,
    max: BONI_LIMITS.rules,
    columns: [
      fixedText("sender", true),
      {
        key: "do",
        control: "choice",
        options: RULE_DOES,
        place: "shown",
        required: true,
        shape: true,
      },
      { key: "collection", control: "picker", of: "collection", place: "shown", shape: true },
    ],
  },
  // «Busca» of the «Lectora» (AU-249): what it looks for in a mail, one or more.
  modules: {
    key: BONI_PARAMS.modules,
    control: "choice",
    options: BONI_MODULES,
    many: true,
    place: "shown",
    required: true,
    shape: true,
    default: [...BONI_MODULES],
  },
  // «Indicaciones»: his text, fixed in the step; the only words of his a reader of a piece gets (AU-255).
  instructions: fixedText(BONI_PARAMS.instructions),
  // «Ejemplos» (AU-249): each cites a mail, so it is read only between markers, as from outside (AU-255).
  examples: {
    key: BONI_PARAMS.examples,
    control: "list",
    place: "option",
    shape: true,
    max: BONI_LIMITS.examples,
    columns: [fixedText("mail", true), fixedText("want", true)],
  },
  // «Solo conocidos» (AU-250): only narrows a «Sí»; born off in the catalogue, on in Boni's own (its drawing).
  onlyKnown: {
    key: BONI_PARAMS.onlyKnown,
    control: "toggle",
    place: "option",
    shape: true,
    default: false,
  },
  days: fixedNumber(BONI_PARAMS.days, BONI_LIMITS.days.born),
  mails: fixedNumber(BONI_PARAMS.mails, BONI_LIMITS.mails.born),
};
/**
 * A Boni step that is not a trigger. With no write effect it has no «Permiso» and no cell (what Boni's code changes
 * passes `decide` behind the port, AU-127); its outputs are the piece's (the «Decisora» adds `BONI_DOUBT`, AU-252), or
 * one with what Boni's code answered (`BONI_VALUE`). «Crear en la elegida» (`writes`) is the one that writes: it
 * creates, and its connections' «Crear» cells decide, one per collection (AU-250).
 */
const boniStep = (
  type: string,
  params: readonly ParamSpec[],
  piece?: BoniPieceDef,
): StepTypeSpec => ({
  type,
  category: BONI_CATEGORY,
  inputs: [MAIN],
  params: [],
  actions: [
    {
      key: piece?.writes ? "create" : RUN,
      effect: piece?.writes ? "write" : "none",
      destroys: false,
      mode: "all",
      pairs: false,
      outputs: piece?.outputs ?? [MAIN],
      params: [...params, BONI_MODE],
    },
  ],
});
const boniTrigger = (type: string, params: readonly ParamSpec[]): StepTypeSpec => ({
  type,
  category: "trigger",
  inputs: [],
  params: [],
  actions: [
    {
      key: RUN,
      effect: "none",
      destroys: false,
      mode: "all",
      pairs: false,
      outputs: [MAIN],
      params,
    },
  ],
});
const MAIL_REPLY_ACTION: ActionSpec = {
  key: RUN,
  effect: "none",
  destroys: false,
  mode: "all",
  pairs: false,
  outputs: [MAIN],
  params: [fixedText(BONI_PARAMS.say, true)],
};
const BONI_STEPS: readonly StepTypeSpec[] = [
  boniTrigger(BONI_TRIGGERS.mail, []),
  boniTrigger(BONI_TRIGGERS.mailbox, []),
  boniTrigger(BONI_TRIGGERS.decisions, [fixedNumber(BONI_PARAMS.every, BONI_LIMITS.every.born)]),
  boniTrigger(BONI_TRIGGERS.spending, []),
  // «Mensaje de chat» (AU-137): the page, its welcome and up to six buttons, each a label and the text it writes.
  boniTrigger(BONI_TRIGGERS.chat, [
    fixedText(BONI_PARAMS.page, true),
    fixedText(BONI_PARAMS.welcome),
    {
      key: BONI_PARAMS.buttons,
      control: "list",
      place: "shown",
      shape: true,
      max: BONI_LIMITS.buttons,
      columns: [fixedText("label", true), fixedText("text", true)],
    },
  ]),
  boniStep(BONI_ACTION_TYPE, [fixedText(BONI_PARAMS.action, true), BONI_ARGS, BONI_WHY]),
  boniStep(BONI_READER_TYPE, [
    {
      key: BONI_PARAMS.reader,
      control: "choice",
      options: BONI_READERS,
      place: "shown",
      required: true,
      shape: true,
    },
    { key: BONI_PARAMS.input, control: "value", of: "any", place: "shown", required: true },
    BONI_ARGS,
  ]),
  // «Preparar respuesta» (IN-25): his words, fixed; whom it goes to and which mail it answers are the code's.
  { ...boniStep(MAIL_REPLY_TYPE, []), category: PEOPLE_CATEGORY, actions: [MAIL_REPLY_ACTION] },
  // A piece also takes what its call of before passed (data for its code, never a destination: AU-230) and its why.
  ...BONI_PIECES.map((p) =>
    boniStep(
      p.type,
      [
        ...[...p.params, ...(p.options ?? [])].map((k) => PIECE_PARAMS[k] as ParamSpec),
        BONI_ARGS,
        BONI_WHY,
      ],
      p,
    ),
  ),
];
const BONI_BY_TYPE = new Map(BONI_STEPS.map((s) => [s.type, s]));
const BONI_PER_ROW = new Map(
  BONI_STEPS.filter((s) => s.category === BONI_CATEGORY).map((s) => [
    s.type,
    { ...(s.actions[0] as ActionSpec), mode: "perRow" as const, pairs: true },
  ]),
);
/**
 * The spec of a Boni step's type, or undefined: reachable by its type, only with `ValidationContext.boni` and, for a
 * piece or an owned trigger, only in its automation (validate.ts).
 */
export const boniSpec = (type: string): StepTypeSpec | undefined => BONI_BY_TYPE.get(type);

/**
 * A type the engine can run by its key: the catalogue's, «Código» (the editor's panel adds it, adding.ts), a reader or
 * the «Agente» (F15: validation lets them in only with `ValidationContext.ai`), a «Personas» step (only with
 * `ValidationContext.people`), one that acts on a page (only with `ValidationContext.pages`), one of calls.ts («Llamar
 * automatización» only with `ValidationContext.calls`), «Consultar una web» (only with `ValidationContext.web`), a Boni one (only with `ValidationContext.boni`), or a turn's «Fin de rama» (only with
 * `ValidationContext.turn`).
 */
export const specOf = (type: string): StepTypeSpec | undefined =>
  type === CODE_TYPE
    ? CODE_STEP
    : type === AGENT_TYPE
      ? AGENT_STEP
      : type === BRANCH_END_TYPE
        ? BRANCH_END_STEP
        : (stepType(type) ??
          readerStep(type) ??
          peopleStep(type) ??
          pageStep(type) ??
          flowStep(type) ??
          webStep(type) ??
          boniSpec(type));

/**
 * The action a step has chosen: the only one of its type, or the one its `ACTION` parameter names. Undefined when
 * its type is not in the catalogue, or its action is missing, an expression (AU-26) or not one of its type's.
 */
export function actionOf(step: Step): ActionSpec | undefined {
  if (step.type === CODE_TYPE && step.params[CODE_PARAMS.mode] === "perRow") return CODE_PER_ROW;
  if (step.type === AGENT_TYPE && step.params[AGENT_PARAMS.mode] === "perRow") return AGENT_PER_ROW;
  if (step.params[ASK_PARAMS.mode] === "perRow") {
    if (step.type === CALL_TYPE) return CALL_PER_ROW;
    if (step.type === ASK_TYPE) return ASK_PER_ROW;
    if (step.type === NOTIFY_TYPE) return NOTIFY_PER_ROW;
    if (step.type === REPLY_TYPE) return REPLY_PER_ROW;
  }
  if (step.params[BONI_PARAMS.mode] === "perRow" && BONI_PER_ROW.has(step.type))
    return BONI_PER_ROW.get(step.type);
  const spec = specOf(step.type);
  if (!spec) return undefined;
  if (spec.actions.length === 1) return spec.actions[0];
  const key = step.params[ACTION];
  return typeof key === "string" ? spec.actions.find((a) => a.key === key) : undefined;
}

/**
 * The parameters a step shows as it is now: its type's, `ACTION` where there are several, then its action's whose
 * `when` holds. What AU-75 counts (`place: "shown"`) and what validation walks.
 */
export function paramsOf(step: Step): ParamSpec[] {
  const spec = specOf(step.type);
  if (!spec) return [];
  const params: ParamSpec[] = [...spec.params];
  if (spec.actions.length > 1) params.push(actionParam(spec));
  const action = actionOf(step);
  if (!action) return params;
  const all = [...spec.params, ...action.params];
  for (const p of action.params) if (holds(p, step, all)) params.push(p);
  return params;
}

/** The parameter `ACTION` of a type with several actions: a fixed choice among them. */
export const actionParam = (spec: StepTypeSpec): ParamSpec => ({
  key: ACTION,
  control: "choice",
  options: spec.actions.map((a) => a.key),
  place: "shown",
  required: true,
  shape: true,
});

/**
 * Whether a parameter's `when` holds for this step: the parameter it names holds one of its values (or its default), or
 * one of them is among the ones it holds.
 */
export function holds(p: ParamSpec, step: Step, among: readonly ParamSpec[]): boolean {
  if (!p.when) return true;
  const on = among.find((q) => q.key === p.when?.param);
  const { in: values, param } = p.when;
  const v = step.params[param] ?? on?.default;
  return [v].flat().some((x) => typeof x === "string" && values.includes(x));
}

/** A parameter's value in a step: what it holds, or its default. */
export const paramValue = (step: Step, p: ParamSpec): Step["params"][string] | undefined =>
  step.params[p.key] ?? p.default;

/**
 * The names of a step's outputs as it is now, in the catalogue's order: its action's (for `rules`, the rules' ids and
 * then `OUT.other` when `fallback` is "other"), and last `OUT.error` when its settings say «Salir por error» (AU-16).
 * Empty when the step has no valid action.
 */
export function outputsOf(step: Step): string[] {
  const action = actionOf(step);
  if (!action) return [];
  const out: string[] = [];
  if (action.outputs === "rules") {
    const rules = step.params.rules;
    if (Array.isArray(rules))
      for (const r of rules)
        if (
          typeof r === "object" &&
          r !== null &&
          !Array.isArray(r) &&
          "id" in r &&
          typeof r.id === "string"
        )
          out.push(r.id);
    if (step.params.fallback === "other") out.push(OUT.other);
  } else out.push(...action.outputs);
  if (step.settings?.onError === "errorOutput") out.push(OUT.error);
  return out;
}

/** The rules of a step («Elegir rama») by their output: the name each has, or its id. */
export function ruleNamesOf(step: Step): Map<string, string> {
  const out = new Map<string, string>();
  if (Array.isArray(step.params.rules))
    for (const r of step.params.rules as { id?: unknown; name?: unknown }[])
      if (typeof r?.id === "string")
        out.set(r.id, typeof r.name === "string" && r.name ? r.name : r.id);
  return out;
}

/** The types whose outputs are branches: one left unconnected is probably a mistake (`output.unconnected`). */
export const OUTPUT_BRANCHES: ReadonlySet<string> = new Set(["if", "switch"]);

/** The names of a step's inputs: its type's. Empty for a trigger or an unknown type. */
export const inputsOf = (step: Step): readonly string[] => specOf(step.type)?.inputs ?? [];

/** Every type that starts an automation, of all the catalogue's lists: what starts.ts must say (AU-139). */
export const TRIGGERS: readonly string[] = [
  ...CATALOGUE,
  ...Object.values(FLOW_STEPS),
  ...BONI_STEPS,
].flatMap((s) => (s.category === "trigger" ? [s.type] : []));

/** Whether a step starts an automation (AU-110): a step of the category `trigger`, Boni's (AU-220) among them. */
export const isTrigger = (step: Step): boolean => specOf(step.type)?.category === "trigger";
