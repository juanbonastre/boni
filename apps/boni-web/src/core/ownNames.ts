import { SYS } from "@boni/views";
import { KEYS, type T, translator } from "../i18n.ts";
import type { DataRow, DataType, PageInfo } from "./agent.ts";
import { calledModel } from "./modelChoices.ts";

/**
 * Boni's own names in the app's language. The server keeps and sends them in Spanish (its pages, its records, their
 * columns and options); here each is said by its text of `i18n.ts` («own.…»), from either language, so a change of
 * language says again what is on the screen. Nothing is written back, and what the user named or renamed is never
 * touched: only Boni's own things pass by here, and only a name that is still one of Boni's changes.
 */

/** What kind of name it is: the same word may be a column in one place and the user's own in another. */
type Kind =
  | "type"
  | "page"
  | "field"
  | "who"
  | "option"
  | "start"
  | "did"
  | "run"
  | "auto"
  | "block";

interface Known {
  key: string;
  /** Its text with something in it («Cada día a las {at}»), as a pattern; else it is matched whole. */
  re?: RegExp;
  vars: string[];
}
const LANGS = [translator("es"), translator("en")];
type Names = { whole: Map<string, string>; parts: Known[] };
const kinds = new Map<Kind, Names>();
for (const key of KEYS) {
  const kind = /^own\.([a-z]+)\./.exec(key)?.[1] as Kind | undefined;
  if (!kind) continue;
  const known: Names = kinds.get(kind) ?? { whole: new Map(), parts: [] };
  kinds.set(kind, known);
  for (const t of LANGS) {
    const text = t(key);
    const vars = [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1] as string);
    if (!vars.length) known.whole.set(text, key);
    else {
      const re = text
        .split(/\{\w+\}/)
        .map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
        .join("([\\s\\S]*)");
      known.parts.push({ key, re: new RegExp(`^${re}$`), vars });
    }
  }
}

/** One of Boni's names in the language of `t`, or null when the text is none of them. */
function own(t: T, text: string, among: readonly Kind[]): string | null {
  for (const k of among) {
    const known = kinds.get(k);
    const key = known?.whole.get(text);
    if (key) return t(key);
    for (const p of known?.parts ?? []) {
      const m = p.re?.exec(text);
      if (m) return t(p.key, Object.fromEntries(p.vars.map((v, i) => [v, m[i + 1] ?? ""])));
    }
  }
  return null;
}
export const ownName = (t: T, text: string, ...among: Kind[]): string =>
  own(t, text, among) ?? text;

const AUTOMATION = new Set(LANGS.map((t) => t("own.who.automation")));
/** «Tú · portatil», «Agente · un-modelo»: who, and the device or the model as it is called; an automation, by its name. */
const whoWords = (t: T, text: string) => {
  const [who = "", ...rest] = text.split(" · ");
  return [ownName(t, who, "who"), ...(AUTOMATION.has(who) ? rest : rest.map(calledModel))].join(
    " · ",
  );
};
/** An automation's hours: one sentence each. */
const startWords = (t: T, text: string) =>
  // Whole first: a page or its button may have a « · » in its name.
  own(t, text, ["start"]) ??
  text
    .split(" · ")
    .map((x) => ownName(t, x, "start"))
    .join(" · ");

export const isOwnType = (id: string | undefined): boolean => !!id?.startsWith("t_sys_");

/** Boni's collection a row is of, by its id; "" for a row of the user's. */
export const ownTypeOf = (row: string): string =>
  row.startsWith(SYS.data.row)
    ? SYS.data.id
    : row.startsWith(SYS.automations.automation)
      ? SYS.automations.id
      : "";

/** Boni's own collections with their names, columns and options said in the app's language; the user's as they are. */
export function typesIn(t: T, types: DataType[]): DataType[] {
  const users = new Set(types.filter((d) => !d.system).map((d) => d.name));
  const option = (type: string, field: string, name: string) => {
    if (type === SYS.activity.id && field === SYS.activity.collection)
      return users.has(name) ? name : ownName(t, name, "type");
    if (type === SYS.automations.id && field === SYS.automations.trigger)
      return startWords(t, name);
    if (field === SYS.activity.who || field === SYS.data.reads || field === SYS.data.writes)
      return whoWords(t, name);
    // A provider's and a model's name are theirs.
    if (field === SYS.calls.provider) return name;
    if (field === SYS.calls.model) return calledModel(name);
    return ownName(t, name, "option", "who");
  };
  return types.map((d) =>
    isOwnType(d.id)
      ? {
          ...d,
          name: ownName(t, d.name, "type"),
          fields: d.fields.map((f) => ({
            ...f,
            name: ownName(t, f.name, "field"),
            ...(f.options
              ? { options: f.options.map((o) => ({ ...o, name: option(d.id, f.id, o.name) })) }
              : {}),
          })),
        }
      : d,
  );
}

/** The rows of one of Boni's own collections: the title Boni writes in each, in the app's language. */
export function rowsIn(t: T, type: string, rows: DataRow[]): DataRow[] {
  if (!isOwnType(type)) return rows;
  const title = (r: DataRow, text: string): string => {
    switch (type) {
      case SYS.calls.id:
        return whoWords(t, text);
      case SYS.activity.id: {
        for (const { key, re } of kinds.get("did")?.parts ?? []) {
          const did = re?.exec(text);
          if (did)
            return t(key, {
              who: whoWords(t, did[1] ?? ""),
              type: ownName(t, did[2] ?? "", "type"),
            });
        }
        return text;
      }
      case SYS.runs.id:
        return ownName(t, text, "run", "auto");
      case SYS.data.id:
        return r.values[SYS.data.kind] === SYS.data.boni ? ownName(t, text, "page", "type") : text;
      case SYS.automations.id:
        return r.values[SYS.automations.by] === SYS.automations.user
          ? text
          : ownName(t, text, "auto");
      default:
        return text;
    }
  };
  return rows.map((r) => {
    const was = r.values.f_titulo;
    if (typeof was !== "string") return r;
    const now = title(r, was);
    return now === was ? r : { ...r, values: { ...r.values, f_titulo: now } };
  });
}

/** Boni's own pages by their names in the app's language, while they keep them; the user's as they are. */
export const pageIn = <P extends PageInfo>(t: T, page: P): P =>
  page.template ? { ...page, title: ownName(t, page.title, "page") } : page;

/** A block that counts Boni's own records, by the name Boni gave it. */
export const blockTitle = (t: T, title: string, collection: string | undefined): string =>
  isOwnType(collection) ? ownName(t, title, "block") : title;

/** A point of such a block: an option by its name here, as its collection says it. */
export const pointLabel = (
  types: readonly DataType[] | null,
  collection: string,
  field: string | undefined,
  point: { key: string; label: string },
): string =>
  (isOwnType(collection) &&
    types
      ?.find((d) => d.id === collection)
      ?.fields.find((f) => f.id === field)
      ?.options?.find((o) => o.id === point.key)?.name) ||
  point.label;

/** Whether a row of Boni's own holds an option the app has not read yet (someone or something new did it). */
export const hasUnknownOption = (def: DataType | undefined, rows: readonly DataRow[]): boolean =>
  !!def &&
  isOwnType(def.id) &&
  def.fields.some((f) => {
    if (!f.options) return false;
    const known = new Set(f.options.map((o) => o.id));
    return rows.some((r) => {
      const v = r.values[f.id];
      return (Array.isArray(v) ? v : [v]).some(
        (x) => typeof x === "string" && !!x && !known.has(x),
      );
    });
  });
