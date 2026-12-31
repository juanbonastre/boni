/**
 * The whole of a value in words (docs/automatizaciones.md AU-141): a card says «2 condiciones» or «3 campos», and what a
 * model proposes is accepted by reading it, so here every condition, row, field and permission is said, one per line.
 * Two values that are not the same never read the same (`apart`). Pure; what it says is painted as plain text (A-01).
 */
import {
  type Automation,
  type Connection,
  isExpr,
  type ParamSpec,
  type ParamValue,
  type Step,
  WRITE_ACTIONS,
  type WriteAction,
} from "@boni/automations";
import { isDayRange } from "@boni/views";
import type { T } from "../i18n.ts";
import { columnWord } from "./connections.ts";
import { type ConditionField, conditionFields, fieldsOver, isEmpty, knownFields } from "./panel.ts";
import { addressWords } from "./web.ts";
import { fieldName, KEY, ruleWords } from "./words.ts";

/** How a step's values are said: by the words of its card, and with the names of his fields. */
export interface Said {
  t: T;
  locale: string;
  /** `summaryWords` of the step in its document. */
  say: (param: ParamSpec, value: ParamValue) => string;
  /** The fields of a collection by its key, and its name. */
  fields: (collection: string) => readonly ConditionField[] | undefined;
  collection: (key: string) => string;
}

/** A value of any kind, said by what `summaryWords` says of a text: a citation by its field, a day as a day. */
const ANY: ParamSpec = { key: "value", control: "value", of: "any", place: "shown" };
const DAY: ParamSpec = { key: "value", control: "value", of: "date", place: "shown" };

/** A fixed value or an expression where a field takes it: an option by its name, a day as a day. */
function fieldValue(s: Said, field: ConditionField | undefined, v: ParamValue | undefined): string {
  if (v === undefined || v === null || v === "") return "";
  if (typeof v === "boolean") return s.t(v ? "auto.ask.yes" : "auto.ask.no");
  if (typeof v === "number") return v.toLocaleString(s.locale);
  if (Array.isArray(v)) return v.map((x) => fieldValue(s, field, x)).join(", ");
  if (typeof v === "string") {
    const option = field?.options?.find((o) => o.id === v);
    if (option) return option.name;
    if (field?.type !== "date" && field?.type !== "datetime") return v;
    if (v === "today") return s.t("db.today");
    return isDayRange(v) ? s.t(`db.range.${v}`) : s.say(DAY, v);
  }
  return isExpr(v) ? s.say(ANY, v) : JSON.stringify(v);
}

const isObject = (v: unknown): v is Record<string, ParamValue> =>
  typeof v === "object" && v !== null && !Array.isArray(v) && !isExpr(v as ParamValue);

/** Each condition of a list on its line, «Importe mayor que 50»; the ones of a group on one, joined by «y» or «o». */
function conditionLines(s: Said, fields: readonly ConditionField[], items: unknown): string[] {
  const one = (r: unknown): string => {
    if (!isObject(r)) return JSON.stringify(r);
    const field = fields.find((f) => f.key === r.field);
    const name = field ? fieldName(s.t, field) : String(r.field);
    return [name, s.t(`db.ops.${String(r.op)}`), fieldValue(s, field, r.value)]
      .filter(Boolean)
      .join(" ");
  };
  return (Array.isArray(items) ? items : []).map((x) =>
    isObject(x) && Array.isArray(x.rules)
      ? x.rules.map(one).join(` ${s.t(x.join === "or" ? "db.join.or" : "db.join.and")} `)
      : one(x),
  );
}

/** The fields a parameter of a step may name: its collection's, or those of the rows that arrive. */
function fieldsOf(s: Said, doc: Automation, step: Step, spec: ParamSpec): ConditionField[] {
  const over = fieldsOver(spec);
  if (!over) return [];
  const key = step.params.collection;
  return conditionFields(spec, {
    collection: (typeof key === "string" && s.fields(key)) || [],
    input:
      over.of === "input" ? { [over.input]: knownFields(doc, step.id, over.input, s.fields) } : {},
  });
}

/** A parameter's value whole: conditions, fields and rows one per line, any other as its card says it. */
export function insideWords(
  s: Said,
  doc: Automation,
  step: Step,
  spec: ParamSpec,
  value: ParamValue | undefined,
): string {
  if (isEmpty(value) || value === undefined || value === null) return "";
  if (typeof value === "boolean") return s.t(value ? "auto.ask.yes" : "auto.ask.no");
  if (typeof value === "number") return value.toLocaleString(s.locale);
  if (isExpr(value)) return s.say(spec, value);
  if (spec.control === "value" && spec.of === "address") return addressWords(s.t, value);
  if (spec.control === "conditions")
    return conditionLines(s, fieldsOf(s, doc, step, spec), value).join("\n");
  if (spec.control === "fields" && Array.isArray(value)) {
    const fields = fieldsOf(s, doc, step, spec);
    return value
      .map((x) => {
        if (!isObject(x)) return JSON.stringify(x);
        const field = fields.find((f) => f.key === x.field);
        const name = field ? fieldName(s.t, field) : String(x.field);
        return `${name}: ${fieldValue(s, field, x.value) || s.t("auto.asked.empty")}`;
      })
      .join("\n");
  }
  if (spec.control === "list" && Array.isArray(value))
    return value
      .map((row) => {
        if (!isObject(row)) return typeof row === "string" ? row : JSON.stringify(row);
        if (step.type === "schedule") return ruleWords(s.t, row);
        return spec.columns
          .map((c) => {
            const said = insideWords(s, doc, step, c, row[c.key]);
            // A «Sí» or a «No» says nothing without what it is of.
            return typeof row[c.key] === "boolean"
              ? `${s.t(KEY.param(step.type, c.key))}: ${said}`
              : said;
          })
          .filter(Boolean)
          .map((x) => x.split("\n").join(` ${s.t("db.join.and")} `))
          .join(" · ");
      })
      .join("\n");
  if (spec.control === "choice" && !Array.isArray(spec.options) && typeof value === "string") {
    const field = fieldsOf(s, doc, step, spec).find((f) => f.key === value);
    return field ? fieldName(s.t, field) : value;
  }
  const said = s.say(spec, value);
  return said || (typeof value === "string" ? value : JSON.stringify(value));
}

/** What a connection lets one action do, a line per limit: «Sí», «Solo estas filas: …», «Solo estos campos: …». */
function actionLines(s: Said, c: Connection | undefined, action: "read" | WriteAction): string {
  const cell = c?.[action];
  if (!c || !cell) return s.t("auto.conn.mode.no");
  const { t } = s;
  const fields = s.fields(c.collection) ?? [];
  const named = (key: string) => fields.find((f) => f.key === key)?.name ?? key;
  const lines = [
    "mode" in cell ? t(`auto.choice.collection.permission.${cell.mode}`) : t("auto.ask.yes"),
  ];
  if ("where" in cell && cell.where?.length)
    lines.push(
      `${t("auto.conn.where")}: ${conditionLines(s, fields, cell.where).join(` ${t("db.join.and")} `)}`,
    );
  if ("fields" in cell && cell.fields)
    lines.push(
      `${t("auto.conn.fields")}: ${cell.fields.map(named).join(", ") || t("auto.asked.empty")}`,
    );
  if ("fixed" in cell)
    for (const [key, v] of Object.entries(cell.fixed ?? {}))
      lines.push(
        `${t("auto.conn.field.fixed")}: ${named(key)} = ${fieldValue(
          s,
          fields.find((f) => f.key === key),
          v,
        )}`,
      );
  if ("lines" in cell)
    for (const [key, v] of Object.entries(cell.lines ?? {})) lines.push(`${named(key)}: ${v}`);
  if (cell.limit !== undefined)
    lines.push(
      `${t(action === "read" ? "auto.conn.limit" : "auto.conn.most")}: ${cell.limit.toLocaleString(s.locale)}`,
    );
  return lines.join("\n");
}

/** One thing that is not the same in two values, with both said. */
export interface Apart {
  label: string;
  before: string;
  after: string;
}

/**
 * Both sides, never the same words for two values that are not the same: what the app has no words for (an id, a key it
 * does not know) is said as it is written.
 */
export function apart(
  label: string,
  was: unknown,
  is: unknown,
  before: string,
  after: string,
): Apart {
  if (before !== after || JSON.stringify(was) === JSON.stringify(is))
    return { label, before, after };
  const raw = (v: unknown) => (v === undefined ? "" : JSON.stringify(v));
  return { label, before: raw(was), after: raw(is) };
}

/** What changes in a step's connection with a collection, by action: «Gastos · Leer», with both sides whole. */
export function connectionChanges(
  s: Said,
  was: Connection | undefined,
  is: Connection | undefined,
): Apart[] {
  const name = s.collection((is ?? was)?.collection ?? "");
  return (["read", ...WRITE_ACTIONS] as const).flatMap((action) => {
    const [a, b] = [was?.[action] ?? false, is?.[action] ?? false];
    if (JSON.stringify(a) === JSON.stringify(b)) return [];
    const label = `${name} · ${columnWord(s.t, action)}`;
    return [apart(label, a, b, actionLines(s, was, action), actionLines(s, is, action))];
  });
}

/** A setting of the step as «Ajustes» says it. */
export function settingWords(
  { t, locale }: Pick<Said, "t" | "locale">,
  key: string,
  settings: Step["settings"],
): string {
  switch (key) {
    case "onError":
      return t(`auto.view.onError.${settings?.onError ?? "stop"}`);
    case "retry": {
      const { times, waitMs } = settings?.retry ?? { times: 0, waitMs: 0 };
      if (!times) return t("auto.ask.no");
      const say = (word: "auto.view.retry.times" | "auto.view.retry.wait", n: number) =>
        `${t(word)}: ${n.toLocaleString(locale)}`;
      return [say("auto.view.retry.times", times), say("auto.view.retry.wait", waitMs / 1000)].join(
        "\n",
      );
    }
    case "note":
      return settings?.note ?? "";
    default:
      return t(
        (settings as Record<string, unknown> | undefined)?.[key] === true
          ? "auto.ask.yes"
          : "auto.ask.no",
      );
  }
}
