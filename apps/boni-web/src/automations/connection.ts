/**
 * «Conexión nueva» (docs/internet.md §12, D-183, IN-38, IN-39) as data: what its form holds, what a web's answer brings,
 * the table it would make and the automation it assembles («Programada» → «Consultar una web» → «Colección: crear o
 * modificar»), in the format of any other. Pure: the form (components/ConnectionForm.tsx) asks the server for the rest.
 */
import {
  ACTION,
  type Automation,
  addressOf,
  type Cell,
  type Citation,
  citationsIn,
  FORMAT,
  fitted,
  isExpr,
  keyOf,
  listsIn,
  MAIN,
  type ParamValue,
  PERMISSION,
  printExpression,
  requiredOf,
  SCHEDULE_DAYS,
  type SCHEDULE_EVERY,
  type Step,
  TIME_OF_DAY,
  WEB_LIMITS,
  WEB_PARAMS,
  WEB_TYPE,
  WebFault,
  type WebList,
  type WebPart,
  webRows,
} from "@boni/automations";
import { AUTHORIZATION, type FieldType, MAX_NAME, newId, sameName } from "@boni/entities";
import type { NewKey } from "../core/webKeys.ts";
import { newStepId } from "./edit.ts";
import { allowed } from "./web.ts";

/** The kinds a column of the new table may be, in the order they are offered. */
export const KINDS = ["text", "number", "date", "datetime", "checkbox", "url", "longtext"] as const;
export type Kind = (typeof KINDS)[number];
/** The kinds of a table of his that take a value of a web: no list, as its options are ids, nor a link to another row. */
const TAKES: readonly string[] = [...KINDS, "email", "phone", "time", "money", "duration"];
/** The most data of a row that the form offers (§12.3), and how deep in it they are looked for. */
export const MAX_DATA = 50;
const DEEP = 3;

/** One datum of each row of the answer, and where it goes. */
export interface Datum {
  /** Its key, and the keys inside it; empty for the moment it was asked, which no answer brings. */
  path: string[];
  /** In the new table: whether it is kept, its column's name and kind. */
  keep: boolean;
  name: string;
  kind: Kind;
  /** In a table of his: the key of the column it goes to; "" is «No guardar». */
  field: string;
}

export interface ConnectionForm {
  /** What makes «Crear» sent twice one automation. */
  once: string;
  /** Its automation once «Consultar» kept the draft, and the draft's revision. */
  id: string | null;
  rev: number;
  /** The ids of its three steps: the same every time it is assembled. */
  steps: { when: string; web: string; save: string };
  name: string;
  address: WebPart[];
  /** "" for none, «new» for the one being written, or the id of a kept one. */
  key: string;
  fresh: NewKey;
  /** «Una fila por cada…»; null, the whole answer is one row. */
  list: string | null;
  data: Datum[];
  /** The collection it is saved in, by its id; "" for a new one. */
  into: string;
  /** The new one's name; empty, the connection's. */
  table: string;
  /** What tells one row from another, by `idOf` its datum. */
  by: string[];
  every: (typeof SCHEDULE_EVERY)[number];
  at: string;
  day: (typeof SCHEDULE_DAYS)[number];
}

/** A collection as the form needs it. */
export interface Target {
  id: string;
  /** What a step names it by. */
  key: string;
  name: string;
  fields: readonly { key: string; name: string; type: string }[];
}

export const NEW_KEY = "new";
export const freshKey = (): NewKey => ({
  id: `k_${newId("e").slice(2)}`,
  name: "",
  header: AUTHORIZATION,
  bearer: true,
  key: "",
});

export const emptyConnection = (): ConnectionForm => ({
  once: newId("e"),
  id: null,
  rev: 0,
  steps: { when: newStepId(), web: newStepId(), save: newStepId() },
  name: "",
  address: [],
  key: "",
  fresh: freshKey(),
  list: null,
  data: [],
  into: "",
  table: "",
  by: [],
  every: "day",
  at: "07:00",
  day: "monday",
});

export const idOf = (d: Pick<Datum, "path">): string => JSON.stringify(d.path);
/** The moment it was asked: for a web that says how something is now, and not of when it is. */
export const isMoment = (d: Pick<Datum, "path">): boolean => d.path.length === 0;

// ---------------------------------------------------------------- the answer

/** What «Consultar» brought: its lists, and the rows of any of them without asking again. */
export interface Answer {
  lists: WebList[];
  /** Throws `WebFault`, as the step would. */
  rows(list: string | null): Record<string, Cell>[];
}

/** From what the step gave with no list chosen: one row that is the whole answer, or a CSV's rows. */
export function answerOf(rows: readonly Record<string, Cell>[], lists: readonly WebList[]): Answer {
  if (!lists.length) return { lists: [], rows: () => [...rows] };
  const row = rows[0] ?? {};
  // A list alone came as the one value of its row.
  const value: Cell = lists.some((l) => l.path === "$") ? (row.value ?? null) : row;
  return {
    lists: listsIn(value),
    rows: (list) =>
      webRows({ kind: "json", value }, { params: list ? { [WEB_PARAMS.list]: list } : {} }),
  };
}

/** The list whose rows say most: the one of more rows among those with names for their data; none, the whole answer. */
export function likelyList(lists: readonly WebList[]): string | null {
  const named = lists.filter((l) => l.fields.some((f) => !/^\d+$/.test(f) && f !== "value"));
  const best = named.reduce<WebList | null>((a, l) => (a && a.n >= l.n ? a : l), null);
  return best?.path ?? null;
}

const isRecord = (v: Cell | undefined): v is Record<string, Cell> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** The value of a datum in a row; undefined when that row does not bring it. */
export function valueAt(row: Record<string, Cell>, path: readonly string[]): Cell | undefined {
  let v: Cell | undefined = row;
  for (const k of path) v = isRecord(v) && Object.hasOwn(v, k) ? v[k] : undefined;
  return v;
}

/** The data of the rows, in the order they come; `lists`, how many are a list, which no column holds. */
export function dataIn(rows: readonly Record<string, Cell>[]): {
  data: Datum[];
  lists: number;
  /** There are more than `MAX_DATA`. */
  more: boolean;
} {
  const found = new Map<string, { path: string[]; values: Cell[] }>();
  const lists = new Set<string>();
  const look = (v: Record<string, Cell>, path: string[]) => {
    for (const [k, x] of Object.entries(v)) {
      const at = [...path, k];
      const id = JSON.stringify(at);
      if (Array.isArray(x)) lists.add(id);
      else if (isRecord(x)) {
        if (at.length < DEEP) look(x, at);
      } else {
        const had = found.get(id);
        if (had) had.values.push(x);
        else found.set(id, { path: at, values: [x] });
      }
    }
  };
  for (const r of rows) look(r, []);
  const names: string[] = [];
  const all = [...found.values()];
  const data = all.slice(0, MAX_DATA).map(({ path, values }) => {
    const name = freeName(path, names);
    names.push(name);
    return { path, keep: true, name, kind: kindOf(values), field: "" };
  });
  return { data, lists: lists.size, more: all.length > MAX_DATA };
}

/** «fecha_hora» as a column's name: «Fecha hora»; of two alike, the second with what it is inside of. */
function freeName(path: readonly string[], taken: readonly string[]): string {
  const said = (keys: readonly string[]) => {
    const s = keys.join(" ").replace(/_+/g, " ").replace(/\s+/g, " ").trim();
    return (s.charAt(0).toUpperCase() + s.slice(1)).slice(0, MAX_NAME - 4).trim() || "?";
  };
  const free = (n: string) => !taken.some((x) => sameName(x, n));
  for (let k = 1; k <= path.length; k++) {
    const n = said(path.slice(-k));
    if (free(n)) return n;
  }
  for (let n = 2; ; n++) if (free(`${said(path)} ${n}`)) return `${said(path)} ${n}`;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MOMENT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

/** The kind of a new column (IN-39): one that every value is already, or a text. A text of figures stays a text. */
export function kindOf(values: readonly Cell[]): Kind {
  const some = values.filter((v) => v !== null && v !== "");
  if (!some.length) return "text";
  const all = (k: Kind, is: (v: Cell) => boolean) =>
    some.every((v) => is(v) && said(v, k) !== undefined);
  if (some.every((v) => typeof v === "number")) return "number";
  if (some.every((v) => typeof v === "boolean")) return "checkbox";
  if (all("date", (v) => typeof v === "string" && DAY.test(v))) return "date";
  if (all("datetime", (v) => typeof v === "string" && MOMENT.test(v))) return "datetime";
  if (all("url", (v) => typeof v === "string" && /^https?:\/\//.test(v))) return "url";
  return some.some((v) => typeof v === "string" && (v.length > 300 || v.includes("\n")))
    ? "longtext"
    : "text";
}

/** A value as its column would hold it, by the run's own rule; undefined when it does not take it. */
export function said(value: Cell | undefined, type: string): Cell | undefined {
  const label = { integrity: "user", sensitivity: "personal", thirdParty: false, sources: [] };
  const v = fitted({ key: "", fields: [{ key: "x", type: type as FieldType }] }, "x", {
    value: value ?? null,
    label: label as never,
    derived: false,
  }).value;
  if (v === null) return null;
  const ok = checks[type]?.(v) ?? typeof v === "string";
  return ok ? v : undefined;
}
const isDay = (v: Cell) =>
  typeof v === "string" &&
  DAY.test(v) &&
  new Date(`${v}T00:00:00Z`).toString() !== "Invalid Date" &&
  new Date(`${v}T00:00:00Z`).toISOString().startsWith(v);
const checks: Readonly<Record<string, (v: Cell) => boolean>> = {
  number: (v) => typeof v === "number",
  duration: (v) => typeof v === "number",
  checkbox: (v) => typeof v === "boolean",
  money: isRecord,
  date: isDay,
  datetime: (v) =>
    typeof v === "string" &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/.test(v) &&
    isDay(v.slice(0, 10)),
  url: (v) => typeof v === "string" && /^https?:\/\/[^\s/]/.test(v),
};

/** The moment it was asked, offered last; kept by itself only when nothing of the answer says of when it is. */
export const momentOf = (name: string, data: readonly Datum[], list: string | null): Datum => ({
  path: [],
  keep: list === null && !data.some((d) => d.kind === "date" || d.kind === "datetime"),
  name: data.some((d) => sameName(d.name, name)) ? `${name} 2` : name,
  kind: "datetime",
  field: "",
});

/** With the data of another answer or another list: what he had chosen of the ones that are still there stays. */
export function withData(form: ConnectionForm, data: readonly Datum[]): ConnectionForm {
  const had = new Map(form.data.map((d) => [idOf(d), d]));
  const next = data.map((d) => had.get(idOf(d)) ?? d);
  const ids = new Set(next.map(idOf));
  return { ...form, data: next, by: form.by.filter((x) => ids.has(x)) };
}

// ---------------------------------------------------------------- what goes where

/** Whether a datum is saved, and as what kind: the new column's, or the one of his it goes to. */
export function goesTo(d: Datum, into: Target | null): { name: string; type: string } | null {
  if (!into) return d.keep ? { name: d.name.trim(), type: d.kind } : null;
  const f = into.fields.find((x) => x.key === d.field);
  return f ? { name: f.name, type: f.type } : null;
}
export const takes = (into: Target) => into.fields.filter((f) => TAKES.includes(f.type));

/** The data that may tell a row from another: saved, of the row itself (not inside another datum), and in every row. */
export const mayTell = (
  form: ConnectionForm,
  rows: readonly Record<string, Cell>[],
  into: Target | null,
): Datum[] =>
  form.data.filter((d) => {
    const to = goesTo(d, into);
    if (!to || to.type === "checkbox" || to.type === "longtext") return false;
    if (isMoment(d)) return true;
    return (
      d.path.length === 1 &&
      rows.every((r) => {
        const v = valueAt(r, d.path);
        return v !== undefined && v !== null && v !== "";
      })
    );
  });

/** Whether two of the rows that came would be the same one. */
export function repeats(
  rows: readonly Record<string, Cell>[],
  by: readonly string[],
  data: readonly Datum[],
): boolean {
  const keys = data.filter((d) => by.includes(idOf(d)) && !isMoment(d));
  const seen = new Set(
    rows.map((r) => JSON.stringify(keys.map((d) => valueAt(r, d.path) ?? null))),
  );
  return seen.size < rows.length;
}

/** The first that alone tells every row that came from the others; the moment, when there is one row. */
export function likelyBy(
  form: ConnectionForm,
  rows: readonly Record<string, Cell>[],
  into: Target | null,
): string[] {
  const may = mayTell(form, rows, into);
  const moment = may.find(isMoment);
  if (rows.length < 2) {
    const when = may.find(
      (d) => !isMoment(d) && ["date", "datetime"].includes(goesTo(d, into)?.type ?? ""),
    );
    return [when ?? moment].flatMap((d) => (d ? [idOf(d)] : []));
  }
  // A figure tells two rows apart by chance: what names them goes first.
  const order = (d: Datum) => (goesTo(d, into)?.type === "number" ? 1 : 0);
  const only = may
    .filter((d) => !isMoment(d) && !repeats(rows, [idOf(d)], form.data))
    .sort((a, b) => order(a) - order(b))[0];
  return only ? [idOf(only)] : [];
}

/** The first value that its column would not take, of those that came: the run would stop there (IN-39). */
export function misfit(
  form: ConnectionForm,
  rows: readonly Record<string, Cell>[],
  into: Target | null,
): { name: string; value: string } | null {
  for (const d of form.data) {
    const to = goesTo(d, into);
    if (!to || isMoment(d)) continue;
    for (const r of rows) {
      const v = valueAt(r, d.path);
      if (said(v, to.type) === undefined)
        return {
          name: to.name,
          value: (typeof v === "string" ? v : JSON.stringify(v)).slice(0, 60),
        };
    }
  }
  return null;
}

/** The first datum whose column of his table is no longer there: left out without a word, it would be lost (§12.3). */
export const lostColumn = (form: ConnectionForm, into: Target | null): Datum | undefined =>
  into ? form.data.find((d) => d.field && !goesTo(d, into)) : undefined;

/** What is left before «Crear», the first of it, as a key of i18n; null when nothing is. */
export type Lacks =
  | "name"
  | "ask"
  | "empty"
  | "data"
  | "columnName"
  | "columnTwice"
  | "gone"
  | "column"
  | "tell"
  | "misfit"
  | "time";
export function lacks(
  form: ConnectionForm,
  rows: readonly Record<string, Cell>[] | null,
  into: Target | null,
): Lacks | null {
  if (!form.name.trim()) return "name";
  if (!rows) return "ask";
  // Nothing came but the moment it was asked (an empty list): there is nothing to choose from (§12.3).
  if (!form.data.some((d) => !isMoment(d))) return "empty";
  if (form.into && !into) return "gone";
  if (lostColumn(form, into)) return "column";
  const to = form.data.flatMap((d) => goesTo(d, into) ?? []);
  if (!to.length) return "data";
  if (to.some((x) => !x.name)) return "columnName";
  if (to.some((x, i) => to.findIndex((y) => sameName(x.name, y.name)) !== i)) return "columnTwice";
  const may = new Set(mayTell(form, rows, into).map(idOf));
  if (!form.by.length || form.by.some((x) => !may.has(x))) return "tell";
  if (misfit(form, rows, into)) return "misfit";
  return TIME_OF_DAY.test(form.at) ? null : "time";
}

/** The new table's name: his, or the connection's. */
export const tableName = (form: ConnectionForm): string =>
  (form.table.trim() || form.name.trim()).slice(0, MAX_NAME);

/**
 * The new table, whole: its title is the first text that is saved, what tells rows apart before the rest. With no text
 * its title is one of its own (`title` absent), and the first datum that tells them goes in it as well as in its column.
 */
export function newTable(form: ConnectionForm): {
  name: string;
  title?: string;
  columns: { name: string; type: Kind }[];
} {
  const title = titleOf(form);
  return {
    name: tableName(form),
    ...(title ? { title: title.name.trim() } : {}),
    columns: form.data
      .filter((d) => d.keep && d !== title)
      .map((d) => ({ name: d.name.trim(), type: d.kind })),
  };
}
function titleOf(form: ConnectionForm): Datum | undefined {
  const texts = form.data.filter((d) => d.keep && d.kind === "text");
  return texts.find((d) => form.by.includes(idOf(d))) ?? texts[0];
}

/** Once the new table is there: each datum with the column that was made for it; null when it has not all of them. */
export function inNewTable(
  form: ConnectionForm,
  made: Target,
): { form: ConnectionForm; title: string | null } | null {
  const data: Datum[] = [];
  for (const d of form.data) {
    const f = d.keep
      ? made.fields.find((x) => sameName(x.name, d.name.trim()) && x.type === d.kind)
      : undefined;
    if (d.keep && !f) return null;
    data.push({ ...d, field: f?.key ?? "" });
  }
  const title = titleOf(form) ? null : (made.fields.find((f) => f.type === "text")?.key ?? null);
  return { form: { ...form, into: made.id, data }, title };
}

// ---------------------------------------------------------------- the automation

const cited = (cite: Citation): ParamValue => ({ expr: printExpression([{ kind: "cite", cite }]) });

/** How its steps are called: each by what it does, and the last with its collection (`words.ts`'s namer). */
export interface StepNames {
  when: string;
  web: string;
  save(collection: string): string;
}

/** The step that asks, alone: what «Consultar» keeps and tests, with no list, so that the whole answer comes. */
function webStep(form: ConnectionForm, names: StepNames, key: string | null): Step {
  return {
    id: form.steps.web,
    name: names.web,
    type: WEB_TYPE,
    params: {
      [WEB_PARAMS.address]: form.address as ParamValue,
      ...(key ? { [WEB_PARAMS.key]: key } : {}),
    },
  };
}
const main = (from: string, to: string) => ({
  from: { step: from, output: MAIN },
  to: { step: to, input: MAIN },
});

/** The draft with its hour and its web, allowed by his hand on pressing «Consultar» (IN-07); `key`, the kept one's id. */
export function askingDraft(
  form: ConnectionForm,
  names: StepNames,
  key: string | null,
): Automation {
  const when: Step = {
    id: form.steps.when,
    name: names.when,
    type: "schedule",
    params: {
      rules: [
        {
          key: "r_hora",
          every: form.every,
          at: form.at,
          ...(form.every === "week" ? { day: form.day } : {}),
        },
      ],
    },
  };
  const draft: Automation = {
    format: FORMAT,
    id: form.id ?? "",
    version: 0,
    name: form.name.trim(),
    steps: [when, webStep(form, names, key)],
    arrows: [main(form.steps.when, form.steps.web)],
    // A first time may bring as many rows as a web gives (IN-10), over what a run writes unless told.
    settings: { limits: { rowsWritten: WEB_LIMITS.rows } },
  };
  return allowed(draft, form.steps.web, true);
}

/** The whole automation (IN-38): with its list, what every row must bring, and the step that saves. */
export function savingDraft(
  form: ConnectionForm,
  names: StepNames,
  key: string | null,
  into: Target,
  title: string | null = null,
): Automation {
  const base = askingDraft(form, names, key);
  const value = (d: Datum): ParamValue =>
    cited(
      isMoment(d)
        ? { step: names.when, pick: "first", path: ["date"] }
        : { step: null, pick: "item", path: d.path },
    );
  const saved = form.data.filter((d) => goesTo(d, into));
  const tells = saved.filter((d) => form.by.includes(idOf(d)));
  const required = tells.filter((d) => !isMoment(d)).map((d) => ({ field: d.path[0] ?? "" }));
  const save: Step = {
    id: form.steps.save,
    name: names.save(into.name),
    type: "collection",
    params: {
      collection: into.key,
      [ACTION]: "upsert",
      match: tells.map((d) => ({ field: d.field })),
      fields: [
        ...(title && tells[0] ? [{ field: title, value: value(tells[0]) }] : []),
        ...saved.map((d) => ({ field: d.field, value: value(d) })),
      ],
      [PERMISSION]: "yes",
    },
  };
  return {
    ...base,
    steps: [
      ...base.steps.map((s) =>
        s.id === form.steps.web
          ? {
              ...s,
              params: {
                ...s.params,
                ...(form.list ? { [WEB_PARAMS.list]: form.list } : {}),
                ...(required.length ? { [WEB_PARAMS.required]: required } : {}),
              },
            }
          : s,
      ),
      save,
    ],
    arrows: [...base.arrows, main(form.steps.web, form.steps.save)],
  };
}

/**
 * The form of a connection left half made («Sin terminar»), from its draft: a projection of the document, never a copy of
 * what was typed. Null when it is not one of the form's: its editor opens it. What no draft keeps (the columns of a table
 * not made yet) is chosen again once it asks.
 */
export function formOf(
  doc: Automation,
  at: { id: string; rev: number },
  types: readonly Target[],
): ConnectionForm | null {
  const [when, web, save, ...more] = doc.steps;
  if (when?.type !== "schedule" || web?.type !== WEB_TYPE || more.length) return null;
  const rules = Array.isArray(when.params.rules) ? when.params.rules : [];
  const rule = rules[0] as Record<string, ParamValue> | undefined;
  const address = addressOf(web);
  if (rules.length !== 1 || !rule || !address) return null;
  const form: ConnectionForm = {
    ...emptyConnection(),
    id: at.id,
    rev: at.rev,
    name: doc.name,
    steps: { when: when.id, web: web.id, save: save?.id ?? newStepId() },
    address,
    key: keyOf(web) ?? "",
    list:
      typeof web.params[WEB_PARAMS.list] === "string" ? String(web.params[WEB_PARAMS.list]) : null,
    every: rule.every === "hour" || rule.every === "week" ? rule.every : "day",
    at: typeof rule.at === "string" ? rule.at : "07:00",
    day: SCHEDULE_DAYS.find((d) => d === rule.day) ?? "monday",
  };
  if (!save) return form;
  if (save.type !== "collection" || save.params[ACTION] !== "upsert") return null;
  const into = types.find((x) => x.key === save.params.collection);
  const match = requiredOf(save.params.match);
  const fields = (Array.isArray(save.params.fields) ? save.params.fields : []) as Record<
    string,
    ParamValue
  >[];
  const data: Datum[] = [];
  for (const f of fields) {
    const v = f.value;
    const [cite, ...others] = v !== undefined && isExpr(v) ? citationsIn(v) : [];
    if (!cite || others.length || typeof f.field !== "string") return null;
    const path = cite.step === null ? cite.path : [];
    const column = into?.fields.find((x) => x.key === f.field);
    const d = { path, keep: true, name: column?.name ?? "", kind: "text" as Kind, field: f.field };
    // The title of a table with no text says again what tells its rows: the column that is of it is the one that counts.
    const twice = data.findIndex((x) => idOf(x) === idOf(d));
    if (twice < 0) data.push(d);
    else data[twice] = d;
  }
  return {
    ...form,
    into: into?.id ?? "",
    data: into ? data : [],
    by: into ? data.filter((d) => match.includes(d.field)).map(idOf) : [],
  };
}

/** Why the answer gives no rows with that list, or null: as the step would say it. */
export function rowsOr(
  answer: Answer | null,
  list: string | null,
): { rows: Record<string, Cell>[]; fault: WebFault | null } {
  if (!answer) return { rows: [], fault: null };
  try {
    return { rows: answer.rows(list), fault: null };
  } catch (e) {
    if (e instanceof WebFault) return { rows: [], fault: e };
    throw e;
  }
}
