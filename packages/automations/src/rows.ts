/**
 * What passes along an arrow: rows, objects with fields (docs/automatizaciones.md §5.1, §5.2, §6). A row knows which
 * saved row it was read from (AU-04), which row of its step's input it comes from (AU-13), the label of each of its
 * fields (AU-162) and the label of the path that brought it here (AU-164). Rows are never changed in place: a step
 * makes new ones, so a run can be read afterwards step by step.
 */
import { convertValue, type Label, type Labeled } from "@boni/entities";
import type { CollectionShape } from "./effects.ts";

/** A field's value: what JSON holds. A date is "YYYY-MM-DD", an instant epoch ms, money `{ amount, currency }`. */
export type Cell = string | number | boolean | null | Cell[] | { [key: string]: Cell };

/** The saved row a row was read from: enough to modify it or send it to the trash without searching again (AU-04). */
export interface RowOrigin {
  /** The collection's key. */
  collection: string;
  id: string;
  /** The version read, so a write can tell that the row changed since. */
  version: number;
}

/** A field whose label is not the row's, or that was calculated (never valid as a destination, P14). */
export interface FieldLabel {
  label: Label;
  derived: boolean;
  /**
   * Of a figure a page chat's «Agente» cited (a block's total or count, D-62): which rows it is, as the code read them
   * (the page, the block and the page's values then), so «Responder» paints it as a figure a click opens.
   */
  rows?: Cell;
  /**
   * The control of a page that filled it holds nothing, which there is «everything» (`ControlBlock.value`): a search's or
   * a count's condition on this field alone filters nothing, as a page's table does (AU-131). Never a write's: «Las que
   * cumplan…» with nothing finds the rows with nothing there.
   */
  any?: true;
}

export interface Row {
  /** Its fields by key (`$json` in an expression). With «Incluir relacionadas», a relation holds the related row. */
  json: Record<string, Cell>;
  /** The label of every field with no entry in `fields`: 3,000 rows of one collection share one object. */
  label: Label;
  /** Only the fields that differ: another label (a value cited from elsewhere), or derived. */
  fields?: Record<string, FieldLabel>;
  /**
   * The label of the path (AU-164, P15): of everything that decided that this row exists or came this way (the
   * values of the conditions it passed, of a search's filter, of a parameter that changes which rows come out).
   * Null when nothing did. The engine sets it, never a step; a write is judged with it (`PolicyCall.control`).
   */
  path: Label | null;
  /** Set when it was read from a collection and still stands for that saved row (dropped by a step that remakes rows). */
  origin?: RowOrigin;
  /**
   * The index, in the input of the step that made it, of the row it comes from; null when the step remade the rows
   * («Agrupar», «Juntar en una», «Combinar») or it is a trigger's. `$('Step').item` follows it back (AU-13).
   */
  parent: number | null;
}

/** A field of a row with its exact label (AU-162): `path` is the field's key and then keys inside it. */
export function cellOf(
  row: Row,
  path: readonly string[],
): (Labeled<Cell> & Pick<FieldLabel, "any">) | undefined {
  const [key, ...rest] = path;
  if (key === undefined || !Object.hasOwn(row.json, key)) return undefined;
  let v: Cell = row.json[key] as Cell;
  for (const k of rest) {
    if (typeof v !== "object" || v === null || Array.isArray(v) || !Object.hasOwn(v, k))
      return undefined;
    v = v[k] as Cell;
  }
  const own = row.fields?.[key];
  return {
    value: v,
    label: own?.label ?? row.label,
    derived: own?.derived ?? false,
    ...(own?.any && !rest.length ? { any: true } : {}),
  };
}

/** The kinds of field that hold a text: an empty one is a value of its own there, and no value in any other kind. */
const TEXTS: readonly string[] = ["text", "longtext"];
/** The kinds kept without the spaces around them. */
const TRIMMED: readonly string[] = ["text", "url", "email", "phone"];
/** The kinds that hold a list, whose fixed value the editor gives as the one thing chosen. */
const LISTS: readonly string[] = ["multiselect", "dates"];
/** The kinds a text may say without a doubt («12,5», «31/12/2026», «sí»), by the rule that changes a column's kind. */
const SAID: readonly string[] = ["number", "date", "checkbox"];
/** The currency of an amount given as a number alone, as a table's cell takes a new one. */
const CURRENCY = "EUR";

/**
 * A value as the field `key` of `shape` holds it, for what a step writes (AU-52, AU-121): an empty text in a field that
 * is not text leaves it empty («Fijo» left blank, a figure an expression did not find); one option, day or row in a
 * field of several is a list of one; a number is an amount in one of money, an instant in one of a date and an hour
 * (AU-04 holds instants as epoch ms) and its figures in a text; a text of one line, without the spaces around it; a text that says a number, a day or a yes without a doubt
 * is that one (`convertValue`, IN-39: «1.234» may be two numbers, so it is none). Any other value stays as it is: the
 * store's own check says whether it fits.
 */
export function fitted(
  shape: CollectionShape | undefined,
  key: string,
  v: Labeled<Cell>,
): Labeled<Cell> {
  const f = shape?.fields.find((x) => x.key === key);
  if (!f) return v;
  const x = v.value;
  if (typeof x === "string") {
    // As the store keeps it: looked for with its spaces, a row that is there would not be found (`checkValue`).
    if (TRIMMED.includes(f.type) && x !== x.trim()) return { ...v, value: x.trim() };
    if (TEXTS.includes(f.type)) return v;
    if (x === "") return { ...v, value: null };
    if (SAID.includes(f.type)) {
      const said = convertValue(
        { id: key, key, name: key, type: "text", label: v.label },
        { id: key, key, name: key, type: f.type, label: v.label },
        x,
      );
      return said.ok ? { ...v, value: said.value as Cell } : v;
    }
    return LISTS.includes(f.type) || f.many ? { ...v, value: [x] } : v;
  }
  if (typeof x !== "number") return v;
  if (TEXTS.includes(f.type)) return { ...v, value: String(x) };
  if (f.type === "money") return { ...v, value: { amount: x, currency: CURRENCY } };
  if (f.type === "datetime" && Math.abs(x) <= 8.64e15)
    return { ...v, value: new Date(x).toISOString() };
  return v;
}
