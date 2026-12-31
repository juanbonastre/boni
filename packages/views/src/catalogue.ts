import type { FieldType } from "@boni/entities";
import { buttonArgsOk, RECORD_ACTIONS, VALUE_ACTIONS } from "./buttons.ts";
import { EVENT_KEYS, pageEventOk } from "./pageEvents.ts";
import { FEED_BLOCKS, pageFeedOk } from "./pageFeeds.ts";
import {
  type ControlKind,
  controlValueOk,
  refOf,
  refTo,
  SPAN_KINDS,
  VALUE_MAX,
} from "./pageValues.ts";

/**
 * The block catalogue (docs/nucleo.md 8; decided 2026-10-24): ONE list of what a page may hold, each kind of block
 * with every setting it takes. The same list is what the user's panel of a block draws (a control per setting),
 * what checks a page (`catalogueErrors`) and what an AI is told it may build (`catalogueForAI`). So whatever an
 * AI can put on a page, the user can change with ordinary controls, and a setting added here reaches all three.
 *
 * A setting's value never depends on code: it is a literal, or one of a list of values that comes from the
 * user's own collections (their names, number fields, select fields and those fields' options). A value that is
 * not one of them is an error to show, never replaced by another that would look right (session 0, 2026-10-24).
 */

/** What the catalogue knows of the user's collections: the app's `DataType`, reduced. */
export interface CatalogueField {
  id: string;
  name: string;
  type: FieldType;
  options?: { id: string; name: string }[];
  /** A relation's collection: what the records a control over it holds are. */
  target?: string;
}
/** The roles the catalogue uses (docs/clases.md §6, D-20): the field that is its day, its amount, its category. */
export interface CatalogueRoles {
  date?: string;
  amount?: string;
  category?: string;
}
export interface CatalogueCollection {
  id: string;
  name: string;
  fields: CatalogueField[];
  /** Its roles, when it has them: the first choice of a new block and of the panel's lists. */
  roles?: CatalogueRoles;
}
export interface CatalogueData {
  collections: CatalogueCollection[];
  /** The user's pages a link may open. */
  pages?: Option[];
  /** The forms a button may open, one for each collection that has one (D-177), when known. */
  screens?: Option[];
  /** The page's controls (pageValues.ts): what its data blocks may name in their filters and periods. */
  controls?: CatalogueControl[];
  /** The automations a button may start (run by hand), each with its form's names, when known. */
  flows?: CatalogueAutomation[];
}
/** An automation a button may start: its id, its name and the names of its form. */
export interface CatalogueAutomation extends Option {
  inputs: string[];
  /** How each input is called, when its key is not its name (an automation's «Campos que pide», AU-111). */
  names?: Readonly<Record<string, string>>;
}
/** A control of the page, as the catalogue offers it to the page's other blocks. */
export interface CatalogueControl {
  id: string;
  name: string;
  kind: ControlKind;
  collection?: string;
  field?: string;
}

export interface Option {
  /** A number where the block keeps a number (a heading's level, a width). */
  value: string | number;
  /** Spanish, as the user's panel shows it. */
  label: string;
}

/** Lists whose values come from the user's data, resolved by `optionsOf`. */
export type DataOptions =
  | "collections"
  | "numberFields"
  | "groupFields"
  | "timeOrGroupFields"
  | "filterFields"
  | "filterValues"
  | "controlFields"
  | "dateFields"
  | "periods"
  | "pages"
  | "screens"
  | "recordControls"
  | "flows";

export interface Setting {
  key: string;
  /** Spanish: the control's label. Short (docs/design-guide.md; wiki §9: no AI-sounding names). */
  label: string;
  /**
   * `values`: a form's values by field id (a button's data), edited with the form itself. `current`: what a control
   * holds now, changed on the control itself (never in the panel). `pass`: the values a link gives the page it
   * opens, by that page's control ids. `args`: what a button passes (buttons.ts), by a field's id or a form's name,
   * each a literal or `$<a control's id>`.
   */
  type: "text" | "choice" | "toggle" | "color" | "values" | "current" | "pass" | "args";
  options?: readonly Option[] | DataOptions;
  /** Only shown, and only allowed, when other settings have (or have not) one of these values (all of them). */
  when?: When | readonly When[];
  /** What a choice left out means (shown chosen in the panel). */
  default?: string | number;
  /** May be left out (a choice not made, a toggle off). */
  optional?: boolean;
  /** A text that must be there but may be empty (a paragraph being written). */
  empty?: boolean;
  /** Longest text. */
  max?: number;
  /** Where the panel puts it: «Datos», «Aspecto», or folded under «Solo algunas filas». */
  section: "data" | "look" | "filter";
  /** One line for the AI when the values are not obvious from the list. */
  ai?: string;
}

export interface When {
  key: string;
  is?: readonly unknown[];
  not?: readonly unknown[];
}

export interface BlockKind {
  /** The block's `type` in a page. */
  type: string;
  /** Spanish, in the «+» menu and the panel's title. */
  name: string;
  group: "Cifras y gráficas" | "Para escribir" | "Tus datos" | "Botones" | "De Boni";
  /** Its width in twelfths when added, and whether its height can be chosen (charts). */
  w: number;
  h?: Height;
  /** What it is for, for the AI (English, as the prompt). */
  ai: string;
  settings: readonly Setting[];
  /** The block as it is added (before the user or the AI changes anything). */
  defaults: Readonly<Record<string, unknown>>;
}

export type Height = "s" | "m" | "l";
/** Where a block is on the page's grid of 12 columns: its row, its column in the row and that column's width. */
export interface Place {
  row: string;
  col: number;
  w: number;
  h?: Height;
}

export const WIDTHS: readonly Option[] = [
  { value: 2, label: "Muy estrecho" },
  { value: 3, label: "Un cuarto" },
  { value: 4, label: "Un tercio" },
  { value: 6, label: "La mitad" },
  { value: 8, label: "Dos tercios" },
  { value: 9, label: "Tres cuartos" },
  { value: 12, label: "Todo el ancho" },
];
export const HEIGHTS: readonly Option[] = [
  { value: "s", label: "Bajo" },
  { value: "m", label: "Medio" },
  { value: "l", label: "Alto" },
];
/** A block's size, for every kind (charts also have a height): the same for the panel and the AI. */
export const PLACE_SETTINGS: readonly Setting[] = [
  { key: "w", label: "Ancho", type: "choice", options: WIDTHS, section: "look" },
  { key: "h", label: "Altura", type: "choice", options: HEIGHTS, section: "look" },
];

export const PERIODS: readonly Option[] = [
  { value: "month", label: "Este mes" },
  { value: "30d", label: "Últimos 30 días" },
  { value: "12m", label: "Últimos 12 meses" },
  { value: "year", label: "Este año" },
  { value: "all", label: "Desde siempre" },
];
export const MEASURES: readonly Option[] = [
  { value: "count", label: "Cuántas filas" },
  { value: "sum", label: "La suma de…" },
  { value: "avg", label: "La media de…" },
];
export const TIME_GROUPS: readonly Option[] = [
  { value: "@day", label: "Por día" },
  { value: "@week", label: "Por semana" },
  { value: "@month", label: "Por mes" },
];
export const SHAPES: readonly Option[] = [
  { value: "bar", label: "Columnas" },
  { value: "hbar", label: "Barras" },
  { value: "line", label: "Línea" },
  { value: "area", label: "Área" },
  { value: "donut", label: "Anillo" },
];
/** Chart colours by name (the app's palette, `color.<name>` in its i18n). */
export const COLORS = [
  "violet",
  "orange",
  "coral",
  "amber",
  "green",
  "teal",
  "sky",
  "blue",
  "pink",
  "red",
  "slate",
] as const;

/** A button that opens a screen's form: the first buttons, and every button saved before `does` (D-60). */
const SCREEN_BUTTON: When = { key: "does", is: [undefined, "screen"] };
const TITLE: Setting = { key: "title", label: "Nombre", type: "text", max: 120, section: "data" };
/** A data block's name may be left empty: it shows what it counts («Gasto», the collection's name). */
const DATA_TITLE: Setting = { ...TITLE, optional: true };
const TITLE_OPTIONAL = DATA_TITLE;
const BG: Setting = {
  key: "bg",
  label: "Con fondo",
  type: "toggle",
  optional: true,
  section: "look",
};

/** The settings that say what a number, a bar list or a chart counts, in which rows and when. */
const dataSettings = (group: DataOptions | null): Setting[] => [
  {
    key: "collection",
    label: "Colección",
    type: "choice",
    options: "collections",
    section: "data",
  },
  ...(group
    ? [
        {
          key: "groupBy",
          label: "Agrupar",
          type: "choice" as const,
          options: group,
          section: "data" as const,
          ai:
            group === "timeOrGroupFields"
              ? "@day|@week|@month (by time) or a select field of the collection"
              : "a select field of the collection",
        },
      ]
    : []),
  { key: "measure", label: "Qué cuenta", type: "choice", options: MEASURES, section: "data" },
  {
    key: "field",
    label: "De",
    type: "choice",
    options: "numberFields",
    when: { key: "measure", not: ["count"] },
    section: "data",
    ai: "a number field of the collection",
  },
  {
    key: "period",
    label: "Periodo",
    type: "choice",
    options: "periods",
    section: "data",
    ai: "month|30d|12m|year|all (only all for a collection without a date field), or $<id> of a month or period control of the page",
  },
  {
    key: "date",
    label: "Fecha que cuenta",
    type: "choice",
    options: "dateFields",
    optional: true,
    section: "filter",
    ai: "a date field of the collection; when left out, the one that is its day (its date role), else the first",
  },
  {
    key: "filterField",
    label: "Solo las filas con",
    type: "choice",
    options: "filterFields",
    optional: true,
    section: "filter",
    ai: "a select field of the collection (or a relation field an option control of the page is over); all rows when left out",
  },
  {
    key: "filterValue",
    label: "Igual a",
    type: "choice",
    options: "filterValues",
    when: { key: "filterField", not: [undefined, ""] },
    section: "filter",
    ai: "one of that field's options, by its id as listed in Data, or $<id> of an option control of the page over that field",
  },
];
/**
 * What a setting taken from the user's data holds while nothing is chosen for it, or while its collection has nothing
 * for it (task 384). A value of the shape a page may keep, so a block half made never stops its page from being saved,
 * by an older server neither. No collection nor field has this id: theirs start with `t_` and `f_`.
 */
export const NOT_CHOSEN = "none";

/** A control's kinds (pageValues.ts), as the panel names them. */
export const CONTROL_KIND_OPTIONS: readonly Option[] = [
  { value: "option", label: "Opción" },
  { value: "month", label: "Mes" },
  { value: "period", label: "Periodo" },
  { value: "number", label: "Número" },
  { value: "text", label: "Texto" },
];
export const CATALOGUE: readonly BlockKind[] = [
  {
    type: "number",
    name: "Cifra",
    group: "Cifras y gráficas",
    w: 3,
    ai: "one big number: a count, sum or average of a collection's rows in a period",
    settings: [DATA_TITLE, ...dataSettings(null), BG],
    defaults: { title: "Cifra", measure: "count", period: "month", bg: true },
  },
  {
    type: "bars",
    name: "Lista de barras",
    group: "Cifras y gráficas",
    w: 6,
    ai: "a ranked list with a bar per value of a select field (a category, a person)",
    settings: [DATA_TITLE, ...dataSettings("groupFields"), BG],
    defaults: { title: "Lista de barras", measure: "count", period: "month" },
  },
  {
    type: "graph",
    name: "Gráfica",
    group: "Cifras y gráficas",
    w: 6,
    h: "m",
    ai: "a chart over time (@day|@week|@month) or by a select field; donut for few parts of a whole",
    settings: [
      DATA_TITLE,
      { key: "shape", label: "Forma", type: "choice", options: SHAPES, section: "look" },
      { key: "color", label: "Color", type: "color", optional: true, section: "look" },
      ...dataSettings("timeOrGroupFields"),
      BG,
    ],
    defaults: {
      title: "Gráfica",
      shape: "bar",
      groupBy: "@month",
      measure: "count",
      period: "12m",
      bg: true,
    },
  },
  {
    type: "control",
    name: "Control",
    group: "Cifras y gráficas",
    w: 3,
    ai: "one value of the page shown as a control (an option of a field, a month, a period from one day to another, a number, a text); the page's numbers, bar lists and charts use it as filterValue or period, and its tables in a rule's from (a relation's rule «is» a record an option control holds; a date's «is» a month's or a period's days), by $<its id>",
    settings: [
      { key: "name", label: "Nombre", type: "text", max: 60, section: "data" },
      {
        key: "kind",
        label: "Tipo",
        type: "choice",
        options: CONTROL_KIND_OPTIONS,
        section: "data",
      },
      {
        key: "collection",
        label: "Colección",
        type: "choice",
        options: "collections",
        when: { key: "kind", is: ["option"] },
        section: "data",
      },
      {
        key: "field",
        label: "Campo",
        type: "choice",
        options: "controlFields",
        when: { key: "kind", is: ["option"] },
        section: "data",
        ai: "a select or relation field of the collection: its options, or the records it points to, are the control's",
      },
      {
        key: "value",
        label: "Valor",
        type: "current",
        optional: true,
        section: "data",
        ai: "what it holds now: an option's id (a record's, for a relation), YYYY-MM, YYYY-MM-DD/YYYY-MM-DD for a period (both days included), a number or a text; left out, every row",
      },
    ],
    defaults: { name: "Valor", kind: "option" },
  },
  {
    type: "heading",
    name: "Título",
    group: "Para escribir",
    w: 12,
    ai: "a heading over the blocks under it",
    settings: [
      { key: "text", label: "Texto", type: "text", max: 200, section: "data" },
      {
        key: "level",
        label: "Tamaño",
        type: "choice",
        options: [
          { value: 1, label: "Grande" },
          { value: 2, label: "Mediano" },
          { value: 3, label: "Pequeño" },
        ],
        optional: true,
        section: "look",
      },
    ],
    defaults: { text: "Título", level: 2 },
  },
  {
    type: "text",
    name: "Texto",
    group: "Para escribir",
    w: 12,
    ai: "a paragraph of plain text (no Markdown, no links)",
    settings: [
      { key: "text", label: "Texto", type: "text", max: 5000, empty: true, section: "data" },
    ],
    defaults: { text: "" },
  },
  {
    type: "action",
    name: "Botón",
    group: "Botones",
    w: 3,
    ai: "a button: opens a collection's form empty, filled with values, or saves those values at once; runs an action on a record, or opens a page with values; or (set by the user in its panel, never by you) starts a flow with values (buttons.ts)",
    settings: [
      { key: "label", label: "Nombre", type: "text", max: 80, section: "data" },
      {
        key: "does",
        label: "Hace",
        type: "choice",
        options: [
          { value: "screen", label: "Formulario" },
          { value: "action", label: "Acción" },
          { value: "flow", label: "Automatización" },
          { value: "page", label: "Página" },
        ],
        optional: true,
        default: "screen",
        section: "data",
      },
      {
        key: "screen",
        label: "Qué abre",
        type: "choice",
        options: "screens",
        when: SCREEN_BUTTON,
        section: "data",
        ai: "capture-<the collection's id>, the form that notes down in it; capture-expense, the money's",
      },
      {
        key: "mode",
        label: "Al pulsarlo",
        type: "choice",
        options: [
          { value: "empty", label: "Abrir vacío" },
          { value: "open", label: "Abrir con datos" },
          { value: "save", label: "Apuntar al momento" },
        ],
        optional: true,
        default: "empty",
        when: SCREEN_BUTTON,
        section: "data",
      },
      {
        key: "values",
        label: "Con estos datos",
        type: "values",
        optional: true,
        when: { key: "mode", is: ["open", "save"] },
        section: "data",
        ai: "the form's values by field id, e.g. {amount: 1.6, category: <an option of the form>}",
      },
      {
        key: "color",
        label: "Color",
        type: "color",
        optional: true,
        when: { key: "mode", is: ["open", "save"] },
        section: "look",
      },
      {
        key: "action",
        label: "Acción",
        type: "choice",
        options: [
          { value: "entities.create", label: "Crear" },
          { value: "entities.update", label: "Cambiar" },
          { value: "entities.delete", label: "Borrar" },
        ],
        when: { key: "does", is: ["action"] },
        section: "data",
      },
      {
        key: "collection",
        label: "Colección",
        type: "choice",
        options: "collections",
        when: { key: "does", is: ["action"] },
        section: "data",
      },
      {
        key: "record",
        label: "Registro",
        type: "choice",
        options: "recordControls",
        when: [
          { key: "does", is: ["action"] },
          { key: "action", is: RECORD_ACTIONS },
        ],
        section: "data",
        ai: "$<id> of an option control of the page over a relation: the record it holds",
      },
      {
        key: "set",
        label: "Con valores",
        type: "args",
        optional: true,
        when: [
          { key: "does", is: ["action"] },
          { key: "action", is: VALUE_ACTIONS },
        ],
        section: "data",
        ai: "the record's values by field id: a value, or $<id> of a control of the page",
      },
      {
        key: "flow",
        label: "Automatización",
        type: "choice",
        options: "flows",
        when: { key: "does", is: ["flow"] },
        section: "data",
        ai: "a flow run by hand, by its id",
      },
      {
        key: "inputs",
        label: "Con valores",
        type: "args",
        optional: true,
        when: { key: "does", is: ["flow"] },
        section: "data",
        ai: "its form's values by their names: a text, or $<id> of a control of the page",
      },
      {
        key: "to",
        label: "Lleva a",
        type: "choice",
        options: "pages",
        when: { key: "does", is: ["page"] },
        section: "data",
      },
      {
        key: "pass",
        label: "Con valores",
        type: "pass",
        optional: true,
        when: { key: "does", is: ["page"] },
        section: "data",
        ai: "values for the controls of the page it opens, by their block ids: a value, or $<id> of a control of this page",
      },
    ],
    defaults: { label: "Botón", screen: NOT_CHOSEN },
  },
  {
    type: "link",
    name: "Enlace",
    group: "De Boni",
    w: 12,
    ai: "a row that opens another of the user's pages",
    settings: [
      TITLE_OPTIONAL,
      {
        key: "to",
        label: "Lleva a",
        type: "choice",
        options: "pages",
        section: "data",
      },
      {
        key: "pass",
        label: "Con valores",
        type: "pass",
        optional: true,
        section: "data",
        ai: "values for the controls of the page it opens, by their block ids: a value, or $<id> of a control of this page",
      },
    ],
    defaults: {},
  },
];

/** The kinds that count a collection's rows: made with none chosen. */
const COUNTS: readonly string[] = ["number", "bars", "graph"];
/** The first setting of a number, a bar list or a chart that has nothing chosen; null when it can be computed. */
export function notChosen(block: object): "collection" | "groupBy" | null {
  const b = block as Block;
  if (!COUNTS.includes(String(b.type))) return null;
  return b.collection === NOT_CHOSEN ? "collection" : b.groupBy === NOT_CHOSEN ? "groupBy" : null;
}

const NO_DATA: CatalogueData = { collections: [] };
/** A form's values: a few fields by id, each a short text, a number, a yes/no or a short list of texts. */
const formValuesOk = (v: unknown): boolean =>
  isRecord(v) &&
  Object.keys(v).length <= 40 &&
  Object.entries(v).every(
    ([k, x]) =>
      /^[a-z_][a-z0-9_]{0,40}$/i.test(k) &&
      ((typeof x === "string" && x.length <= 500) ||
        (typeof x === "number" && Number.isFinite(x)) ||
        typeof x === "boolean" ||
        (Array.isArray(x) &&
          x.length <= 20 &&
          x.every((y) => typeof y === "string" && y.length <= 200))),
  );
export const kindOf = (type: string): BlockKind | undefined =>
  CATALOGUE.find((k) => k.type === type);

type Block = Readonly<Record<string, unknown>>;

/** Whether a setting applies to a block as it is now (a setting that does not is not allowed on it either). */
export function applies(s: Setting, block: Block): boolean {
  const all = (!s.when ? [] : Array.isArray(s.when) ? s.when : [s.when]) as readonly When[];
  return all.every((w) => {
    const v = block[w.key];
    if (w.is) return w.is.includes(v);
    if (w.not) return !w.not.includes(v);
    return true;
  });
}

const collectionOf = (data: CatalogueData, block: Block) =>
  data.collections.find((c) => c.id === block.collection);
const fieldsOf = (data: CatalogueData, block: Block) => collectionOf(data, block)?.fields ?? [];
const rolesOf = (data: CatalogueData, block: Block): CatalogueRoles =>
  collectionOf(data, block)?.roles ?? {};
/** The options with the one of `id` first (a role's field comes first; D-20), when it is among them. */
const first = (opts: readonly Option[], id: string | undefined): readonly Option[] => {
  const mine = id ? opts.find((o) => o.value === id) : undefined;
  return mine ? [mine, ...opts.filter((o) => o !== mine)] : opts;
};
const DATES: readonly FieldType[] = ["date", "datetime"];
const hasDate = (fs: CatalogueField[]) => fs.some((f) => DATES.includes(f.type));
const GROUPABLE: readonly FieldType[] = ["select", "multiselect", "relation", "checkbox"];
const byField = (fs: CatalogueField[], types: readonly FieldType[]) =>
  fs.filter((f) => types.includes(f.type)).map((f) => ({ value: f.id, label: f.name }));

/** The values a setting may take on this block, with the user's data (for a list that comes from it). */
export function optionsOf(s: Setting, block: Block, data: CatalogueData): readonly Option[] {
  if (s.type === "color") return COLORS.map((c) => ({ value: c, label: c }));
  if (!s.options) return [];
  if (typeof s.options !== "string") return s.options;
  const fs = fieldsOf(data, block);
  const roles = rolesOf(data, block);
  switch (s.options) {
    case "collections":
      return data.collections.map((c) => ({ value: c.id, label: c.name }));
    case "numberFields":
      return first(byField(fs, ["number", "money", "duration"]), roles.amount);
    case "groupFields":
      return first(byField(fs, GROUPABLE), roles.category);
    case "timeOrGroupFields":
      return [
        ...(hasDate(fs) ? TIME_GROUPS : []),
        ...first(byField(fs, GROUPABLE), roles.category),
      ];
    case "pages":
      return data.pages ?? [];
    case "screens":
      return data.screens ?? [];
    case "flows":
      return data.flows ?? [];
    case "recordControls":
      // An option control over a relation to the button's collection holds one of its records.
      return controlsFor(
        data,
        (c) =>
          c.kind === "option" &&
          data.collections.find((x) => x.id === c.collection)?.fields.find((f) => f.id === c.field)
            ?.target === block.collection,
      );
    case "periods":
      return hasDate(fs)
        ? [...PERIODS, ...controlsFor(data, (c) => SPAN_KINDS.includes(c.kind))]
        : PERIODS.filter((p) => p.value === "all");
    case "filterFields":
      // A relation filters only by a control of the page (its records are not in the catalogue's data).
      return byField(
        fs.filter(
          (f) =>
            f.type !== "relation" ||
            (data.controls ?? []).some(
              (c) => c.kind === "option" && c.collection === block.collection && c.field === f.id,
            ),
        ),
        ["select", "multiselect", "relation"],
      );
    case "controlFields":
      return first(byField(fs, ["select", "multiselect", "relation"]), roles.category);
    case "dateFields":
      return first(byField(fs, DATES), roles.date);
    case "filterValues": {
      const f = fs.find((x) => x.id === block.filterField);
      return [
        ...(f?.options ?? []).map((o) => ({ value: o.id, label: o.name })),
        ...controlsFor(
          data,
          (c) =>
            c.kind === "option" &&
            c.collection === block.collection &&
            c.field === block.filterField,
        ),
      ];
    }
  }
}

/**
 * The keys an `args` setting takes on this block: the fields of the button's collection, or the names of its
 * flow's form; null when the data does not say (a flow not among the known ones).
 */
export function argKeys(s: Setting, block: Block, data: CatalogueData): string[] | null {
  if (s.type !== "args") return null;
  if (block.does === "flow") {
    const f = (data.flows ?? []).find((x) => x.value === block.flow);
    return f ? f.inputs : null;
  }
  const c = collectionOf(data, block);
  return c ? c.fields.map((f) => f.id) : null;
}

/** The page's controls a setting may name, as `$<id>` (pageValues.ts). */
const controlsFor = (data: CatalogueData, ok: (c: CatalogueControl) => boolean): Option[] =>
  (data.controls ?? []).filter(ok).map((c) => ({ value: refTo(c.id), label: c.name }));

const isPass = (v: unknown): boolean =>
  isRecord(v) &&
  Object.keys(v).length <= 20 &&
  Object.entries(v).every(
    ([k, x]) =>
      /^[a-z0-9][a-z0-9_-]{0,63}$/i.test(k) &&
      ((typeof x === "string" && x.length <= VALUE_MAX) ||
        (typeof x === "number" && Number.isFinite(x))),
  );

/** A problem of one block, for the block itself (in Spanish, by the app) and for an AI that made it. */
export interface BlockProblem {
  block: string;
  key: string;
  code: "missing" | "bad" | "not-allowed" | "not-in-data";
  value?: unknown;
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * Problems of a catalogue block's settings: unknown keys, values of the wrong type, required ones missing and,
 * with the user's data, values that are not among the ones it offers (`not-in-data`). Without data, only the
 * shape is checked (what the server can say of any page); with it, everything the panel would show.
 */
export function catalogueErrors(block: unknown, data?: CatalogueData): BlockProblem[] {
  if (!isRecord(block)) return [{ block: "", key: "", code: "bad" }];
  const id = String(block.id ?? "");
  const kind = kindOf(String(block.type));
  if (!kind) return [{ block: id, key: "type", code: "bad", value: block.type }];
  const out: BlockProblem[] = [];
  const known = new Set(["id", "type", "at", ...kind.settings.map((s) => s.key)]);
  // «Al cambiar» of a control (pageEvents.ts) is no setting of the catalogue: only the owner sets it, never an AI.
  if (kind.type === "control" && block[EVENT_KEYS.change] !== undefined) {
    known.add(EVENT_KEYS.change);
    if (!pageEventOk(block[EVENT_KEYS.change]))
      out.push({ block: id, key: EVENT_KEYS.change, code: "bad" });
  }
  // Nor is the automation a block takes its data from (pageFeeds.ts).
  if ((FEED_BLOCKS as readonly string[]).includes(kind.type) && block.feed !== undefined) {
    known.add("feed");
    if (!pageFeedOk(block.feed)) out.push({ block: id, key: "feed", code: "bad" });
  }
  for (const k of Object.keys(block))
    if (!known.has(k)) out.push({ block: id, key: k, code: "not-allowed" });
  for (const s of kind.settings) {
    const v = block[s.key];
    const on = applies(s, block);
    if (!on) {
      if (v !== undefined) out.push({ block: id, key: s.key, code: "not-allowed", value: v });
      continue;
    }
    if (v === undefined || (v === "" && !s.empty)) {
      if (!s.optional) out.push({ block: id, key: s.key, code: "missing" });
      continue;
    }
    if (s.type === "text") {
      if (typeof v !== "string" || v.length > (s.max ?? 200))
        out.push({ block: id, key: s.key, code: "bad", value: v });
      else if (!s.empty && !v.trim()) out.push({ block: id, key: s.key, code: "missing" });
      continue;
    }
    if (s.type === "toggle") {
      if (typeof v !== "boolean") out.push({ block: id, key: s.key, code: "bad", value: v });
      continue;
    }
    if (s.type === "values") {
      if (!formValuesOk(v)) out.push({ block: id, key: s.key, code: "bad" });
      continue;
    }
    if (s.type === "current") {
      if (!controlValueOk(block.kind, v))
        out.push({ block: id, key: s.key, code: "bad", value: v });
      else if (data && block.kind === "option") {
        // A select's value must be one of its options; a relation's record is checked where it is read.
        const f = fieldsOf(data, block).find((x) => x.id === block.field);
        if (f && f.type !== "relation" && !(f.options ?? []).some((o) => o.id === v))
          out.push({ block: id, key: s.key, code: "not-in-data", value: v });
      }
      continue;
    }
    if (s.type === "pass") {
      if (!isPass(v)) out.push({ block: id, key: s.key, code: "bad" });
      continue;
    }
    if (s.type === "args") {
      if (!buttonArgsOk(v)) out.push({ block: id, key: s.key, code: "bad" });
      else if (data) {
        // Its keys are the collection's fields, or the flow's form's names, as the panel offers them.
        const keys = argKeys(s, block, data);
        for (const k of Object.keys(v))
          if (keys && !keys.includes(k))
            out.push({ block: id, key: s.key, code: "not-in-data", value: k });
      }
      continue;
    }
    if (s.type === "color" || typeof s.options !== "string") {
      if (!optionsOf(s, block, NO_DATA).some((o) => o.value === v))
        out.push({ block: id, key: s.key, code: "bad", value: v });
      continue;
    }
    // A value from the user's data: an id, or one of the fixed values the list may also have (a period, a time).
    const fixed =
      s.options === "periods"
        ? PERIODS
        : typeof v === "string" && v.startsWith("@")
          ? TIME_GROUPS
          : null;
    // A control of the page (`$<id>`) may stand for a value (pageValues.ts).
    const ref =
      (s.options === "periods" || s.options === "filterValues" || s.options === "recordControls") &&
      refOf(v) !== null;
    if (
      typeof v !== "string" ||
      (!ref && (fixed ? !fixed.some((o) => o.value === v) : !/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(v)))
    ) {
      out.push({ block: id, key: s.key, code: "bad", value: v });
      continue;
    }
    // Which forms there are is not always told: then any is taken, and the app says when it opens none.
    const told = s.options !== "screens" || !!data?.screens;
    if (data && told && !optionsOf(s, block, data).some((o) => o.value === v))
      out.push({ block: id, key: s.key, code: "not-in-data", value: v });
  }
  return out;
}

/**
 * The user changed one setting in the panel: the settings after it that depend on it are fitted to the new
 * value (another collection has other fields): one that no longer applies is taken out, a required one that is
 * no longer among the offered values takes the first that is, an optional one is left empty. Only what comes
 * after the changed setting moves; nothing is changed for an AI's page behind anyone's back (that is
 * `catalogueErrors`' job: say it).
 */
export function fitAfter(
  block: Readonly<Record<string, unknown>>,
  changed: string,
  data: CatalogueData,
): Record<string, unknown> {
  const kind = kindOf(String(block.type));
  if (!kind) return { ...block };
  const b: Record<string, unknown> = { ...block };
  // With no collection chosen, no other setting (its name, its colour) chooses one: the rest waits for it.
  const over = kind.settings.find((s) => s.key === "collection");
  if (changed !== "collection" && notChosen(b) === "collection" && over && applies(over, b))
    return b;
  const from = kind.settings.findIndex((s) => s.key === changed);
  for (const s of kind.settings.slice(from + 1)) {
    if (!applies(s, b)) {
      delete b[s.key];
      continue;
    }
    // What a control holds belongs to its kind and its field: another one empties it (its name does not).
    if (s.type === "current") {
      if (changed !== "name" || !controlValueOk(b.kind, b[s.key])) delete b[s.key];
      continue;
    }
    // A button's values keep only the keys its collection or its flow still takes.
    if (s.type === "args") {
      const keys = argKeys(s, b, data);
      const v = b[s.key];
      if (keys && buttonArgsOk(v)) {
        const kept = Object.fromEntries(Object.entries(v).filter(([k]) => keys.includes(k)));
        if (Object.keys(kept).length) b[s.key] = kept;
        else delete b[s.key];
      }
      continue;
    }
    if (s.type !== "choice") continue;
    const opts = optionsOf(s, b, data);
    if (opts.some((o) => o.value === b[s.key])) continue;
    // A form that is not among those offered now is his choice all the same: never another one in silence (D-177).
    if (s.options === "screens" && b[s.key] !== undefined) continue;
    // A sum or an average of a collection with no number field cannot be: it counts rows.
    if (s.key === "field" && !opts[0] && kind.settings.some((x) => x.key === "measure")) {
      b.measure = "count";
      delete b.field;
      continue;
    }
    const born = kind.defaults[s.key];
    if (s.optional) delete b[s.key];
    else if (opts[0])
      b[s.key] =
        b[s.key] === NOT_CHOSEN && opts.some((o) => o.value === born) ? born : opts[0].value;
    // Its collection has nothing for it: kept as not chosen, and the page is saved.
    else if (kind.type === "control" || COUNTS.includes(kind.type) || s.options === "screens")
      b[s.key] = NOT_CHOSEN;
    else delete b[s.key];
  }
  return b;
}

/**
 * A number, a bar list or a chart that had no collection takes its first one, already in it: that collection's roles
 * come first (D-20), so one with an amount is summed and a bar list goes by its category.
 */
export function overFirst(
  block: Readonly<Record<string, unknown>>,
  data: CatalogueData,
): Record<string, unknown> {
  const amount = rolesOf(data, block).amount;
  return fitAfter(
    { ...block, ...(amount ? { measure: "sum", field: amount } : {}) },
    "collection",
    data,
  );
}

/**
 * A catalogue block as it is added: the kind's defaults. What counts a collection's rows starts with none chosen (task
 * 384): the first by the alphabet may have no date nor list, and the block was born broken. A control goes over the
 * first collection that has a list, by its category (D-20).
 */
export function newBlock(
  type: string,
  id: string,
  data: CatalogueData,
): Record<string, unknown> | null {
  const kind = kindOf(type);
  if (!kind) return null;
  const b: Record<string, unknown> = { id, type, ...kind.defaults };
  if (COUNTS.includes(type)) {
    b.collection = NOT_CHOSEN;
    if (type === "bars") b.groupBy = NOT_CHOSEN;
  }
  if (type === "control") {
    const field = kind.settings.find((s) => s.key === "field");
    const over = (c: CatalogueCollection) => ({ ...b, collection: c.id });
    const c =
      data.collections.find((x) => field && optionsOf(field, over(x), data).length) ??
      data.collections[0];
    return c
      ? fitAfter(over(c), "collection", data)
      : { ...b, collection: NOT_CHOSEN, field: NOT_CHOSEN };
  }
  if (type === "link") b.to = data.pages?.[0]?.value;
  const form = data.screens?.[0];
  if (type === "action" && form) Object.assign(b, { label: form.label, screen: form.value });
  return b;
}

const whenText = (when: NonNullable<Setting["when"]>) =>
  ((Array.isArray(when) ? when : [when]) as readonly When[])
    .map((w) =>
      w.is
        ? `${w.key} is ${w.is.map(String).join("|")}`
        : w.not?.some((x) => x === undefined)
          ? `${w.key} is set`
          : `${w.key} is not ${(w.not ?? []).map(String).join("|")}`,
    )
    .join(" and ");

/**
 * The catalogue as an AI is told it: the same kinds and settings the user's panel shows (sizes included),
 * with the values each takes; the values that come from the data are listed with the data itself.
 */
export function catalogueForAI(data: CatalogueData): string {
  const values = (s: Setting) => {
    if (s.type === "text") return `text (≤${s.max ?? 200})`;
    if (s.type === "toggle") return "true|false";
    if (s.type === "values" || s.type === "current" || s.type === "pass" || s.type === "args")
      return s.ai ?? s.type;
    if (s.type === "color") return COLORS.join("|");
    if (typeof s.options === "string") return s.ai ?? s.options;
    return (s.options ?? []).map((o) => o.value).join("|");
  };
  const kinds = CATALOGUE.map((k) => {
    const all = [...k.settings, ...PLACE_SETTINGS.filter((s) => s.key !== "h" || k.h)];
    const list = all.map((s) => {
      const extra = [s.optional ? "optional" : "", s.when ? `only when ${whenText(s.when)}` : ""]
        .filter(Boolean)
        .join(", ");
      return `${s.key}: ${values(s)}${extra ? ` (${extra})` : ""}`;
    });
    return `${k.type}: ${k.ai}\n  { ${list.join(", ")} }`;
  });
  const layout =
    "A page is rows; a row has columns whose widths (w, in twelfths) add up to at most 12; a column has blocks\n" +
    "one under another. Every block says where it is: at { row (an id), col (0, 1, 2… in its row), w, h }.";
  const collections = data.collections.map((c) => {
    const fields = c.fields.map((f) => {
      const opts = f.options?.length
        ? ` options: ${f.options.map((o) => `${o.id}=${o.name}`).join(", ")}`
        : "";
      return `    ${f.id} (${f.name}, ${f.type})${opts}`;
    });
    return `  ${c.id} (${c.name})\n${fields.join("\n")}`;
  });
  const pages = (data.pages ?? []).map((p) => `${p.value}=${p.label}`).join(", ");
  const controls = (data.controls ?? [])
    .map(
      (c) => `$${c.id}=${c.name} (${c.kind}${c.field ? ` over ${c.collection}.${c.field}` : ""})`,
    )
    .join(", ");
  return `${layout}\n\nBlocks:\n${kinds.join("\n")}\n\nData (collections, their fields and options):\n${collections.join("\n")}\n\nPages (ids a link may open):\n${pages}${controls ? `\n\nControls of the page:\n${controls}` : ""}`;
}
