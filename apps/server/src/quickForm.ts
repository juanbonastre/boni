/**
 * «Formulario rápido» (D-177, docs/clases.md §6, step 3d): any collection may be noted down in from the «+», a shortcut, a
 * page's button or the tray, with a form made of its own columns. The user switches it on in the collection's page,
 * and says how it is called there and which columns it asks for. The collection of the money keeps the form of an
 * expense, whose sign it asks for (D-144); it is one more, switched on as the rest.
 */
import {
  branch,
  checkValue,
  type FieldDef,
  type FieldType,
  rolesOf,
  type TypeDef,
} from "@boni/entities";
import type { UserStore } from "@boni/store";
import { createRow, DataError, moveLooks, rowUiOf, userTypes } from "./data.ts";
import { bankState } from "./money/bankState.ts";
import { firstBoni, moneyIn } from "./money/places.ts";
import { amount, base, choice, GONE, isoDate, multi, opt, SCREEN_ID, text } from "./v1/capture.ts";

/** Where a collection's choice is kept (the store's settings: the account's, on every device). */
export const QUICK_UI = "ui/quick/";
export const MAX_QUICK_NAME = 60;
/** The screen of a collection's form, and what sends it: `capture-<its id>`. */
const SCREEN = "capture-";
/** Where a form asks for the records one of its relations may name (`GET /api/v1/options/<source>`). */
const SOURCE = "rows-";
/** A list this short is chosen from at a glance; a longer one is searched. */
const CHIPS = 8;
const EXPENSE = "Apuntar gasto";
const NOT_THERE = "Eso ya no está en la lista";

/** What a form does not ask for: a file is kept with a record, and a list of days has no control. */
const NOT_ASKED: readonly FieldType[] = ["file", "dates"];
/** Kinds typed as text that the app reads as a cell's before it sends them (`TextField.column`). */
const TYPED: readonly FieldType[] = ["time", "datetime", "duration", "url", "email", "phone"];

export interface QuickForm {
  on: boolean;
  /** The name he gave it; none, the collection's own. */
  label?: string;
  /** The columns it does not ask for; none chosen, those his rows hide. */
  skip?: string[];
}

const kept = (store: UserStore, type: string): Partial<QuickForm> | null => {
  try {
    const v = JSON.parse(store.setting(`${QUICK_UI}${type}`) ?? "null") as Partial<QuickForm>;
    return v && typeof v === "object" ? v : null;
  } catch {
    return null;
  }
};

/** The collections that may have one: his own, but those Boni fills (the bank's lines, the mail). */
const mayHave = (store: UserStore, type: string, filled: readonly (string | null)[]) =>
  !filled.includes(type) && userTypes(store).some((t) => t.id === type);

/** Whether the first Boni's movements are here with their button, which goes with the money wherever he keeps it now. */
const hadExpense = (store: UserStore) =>
  userTypes(store).some((t) => firstBoni(store.schema(), t.id) && kept(store, t.id)?.on !== false);

/** A collection's quick form: off until it is switched on, but for the money of the first Boni, which always had it. */
export function quickOf(store: UserStore, type: string): QuickForm {
  const own = kept(store, type);
  const always = () => type === moneyIn(store).movements && hadExpense(store);
  return {
    on: typeof own?.on === "boolean" ? own.on : always(),
    ...(typeof own?.label === "string" && own.label ? { label: own.label } : {}),
    ...(Array.isArray(own?.skip)
      ? { skip: own.skip.filter((x): x is string => typeof x === "string") }
      : {}),
  };
}

/** What changes of it, by name: `label` "" and `skip` null go back to what they were with nothing chosen. */
export function setQuick(
  store: UserStore,
  type: string,
  change: { on?: boolean; label?: string; skip?: readonly string[] | null },
): QuickForm {
  if (!mayHave(store, type, [bankState(store).type])) throw new DataError("not-found");
  const was = quickOf(store, type);
  const fields = new Set(store.schema().types[type]?.fields.map((f) => f.id));
  if (change.skip?.some((id) => !fields.has(id))) throw new DataError("unknown-field");
  const label = change.label === undefined ? was.label : change.label.trim();
  if (label && label.length > MAX_QUICK_NAME)
    throw new DataError("too-long", { max: MAX_QUICK_NAME });
  const skip = change.skip === undefined ? was.skip : change.skip;
  // A form asks for something.
  if (
    skip &&
    !askable(store, store.schema().types[type] as TypeDef).some((f) => !skip.includes(f.id))
  )
    throw new DataError("bad-hidden");
  const next: QuickForm = {
    on: change.on ?? was.on,
    ...(label ? { label } : {}),
    ...(skip ? { skip: [...new Set(skip)] } : {}),
  };
  store.setSetting(`${QUICK_UI}${type}`, JSON.stringify(next));
  moveLooks(store);
  return next;
}

/** The columns a form may ask for, its title first, then in the collection's order. */
export function askable(store: UserStore, def: TypeDef): FieldDef[] {
  const { types } = store.schema();
  const fits = (f: FieldDef) => {
    const to = f.type === "relation" ? types[f.relation?.target ?? ""] : undefined;
    return (
      !f.archived &&
      !f.hidden &&
      !NOT_ASKED.includes(f.type) &&
      (f.type !== "relation" || (!!to && !to.archived && !to.system)) &&
      ((f.type !== "select" && f.type !== "multiselect") || !!f.options?.length)
    );
  };
  const all = def.fields.filter(fits);
  return [
    ...all.filter((f) => f.id === def.titleField),
    ...all.filter((f) => f.id !== def.titleField),
  ];
}

/** Those it asks for, of the ones it may. */
export function asked(store: UserStore, def: TypeDef): FieldDef[] {
  const skip = quickOf(store, def.id).skip ?? rowUiOf(store, def.id).hidden;
  return askable(store, def).filter((f) => !skip.includes(f.id));
}

export const quickScreenId = (store: UserStore, type: string): string =>
  type === moneyIn(store).movements ? SCREEN_ID : `${SCREEN}${type}`;

/** What it is called where it is opened. */
export function quickName(store: UserStore, def: TypeDef): string {
  const { label } = quickOf(store, def.id);
  return label ?? (quickScreenId(store, def.id) === SCREEN_ID ? EXPENSE : def.name);
}

/** What the app is told of a collection's: its screen, its name there and the columns it asks for of the ones it may. */
export function quickShown(store: UserStore, type: string) {
  const def = store.schema().types[type] as TypeDef;
  const screen = quickScreenId(store, type);
  const { on, label } = quickOf(store, type);
  return {
    on,
    screen,
    name: quickName(store, def),
    ...(label ? { label } : {}),
    // An expense's form asks for what the money needs: there is nothing to choose.
    ...(screen === SCREEN_ID
      ? {}
      : {
          asks: asked(store, def).map((f) => f.id),
          may: askable(store, def).map((f) => f.id),
        }),
  };
}

/** The currency a column's last amounts are in. */
function currencyIn(store: UserStore, type: string, field: string): string {
  const last = store
    .entities(type)
    .map((e) => e.values[field] as { currency?: unknown } | null | undefined)
    .findLast((v) => typeof v?.currency === "string");
  return typeof last?.currency === "string" ? last.currency : "EUR";
}

export interface Noted {
  /** Writes it, with its id when it had one, and answers its id. */
  write: (device: string, id?: string) => string;
  /** What was noted down, in a few words. */
  said: string;
}

/** An account's quick forms, for the API v1 (`V1Service`): which there are, each one's screen, and what it sends. */
export class QuickForms {
  // No parameter properties: the server runs TypeScript with Node's type stripping (AGENTS.md).
  private store: UserStore;
  private mail: string | null;
  private moneyOnly: boolean;
  constructor(store: UserStore, mail: string | null = null, moneyOnly = false) {
    this.store = store;
    this.mail = mail;
    this.moneyOnly = moneyOnly;
  }

  /** The money's, by either name: one made with the collection's own before it kept the money asks as an expense (D-144). */
  isMoney(id: string): boolean {
    return id === SCREEN_ID || id === `${SCREEN}${moneyIn(this.store).movements}`;
  }

  private def(type: string): TypeDef | null {
    const reached = !this.moneyOnly || type === moneyIn(this.store).movements;
    return reached && mayHave(this.store, type, [this.mail, bankState(this.store).type])
      ? (this.store.schema().types[type] as TypeDef)
      : null;
  }

  /** The ones switched on, in the collections' order. */
  list(): { label: string; screen: string }[] {
    return userTypes(this.store).flatMap((t) =>
      quickOf(this.store, t.id).on && this.def(t.id)
        ? [{ label: quickName(this.store, t), screen: quickScreenId(this.store, t.id) }]
        : [],
    );
  }
  /** The money's own name, when he gave it one. */
  moneyName(): string {
    const { movements } = moneyIn(this.store);
    const def = movements && this.store.schema().types[movements];
    return def ? quickName(this.store, def) : EXPENSE;
  }

  /** The form of a collection, switched on or not: a shortcut or a page's button made with it goes on working. */
  screen(id: string) {
    const def = id.startsWith(SCREEN) ? this.def(id.slice(SCREEN.length)) : null;
    if (!def) return null;
    const roles = rolesOf(this.store.schema(), def.id);
    return {
      api_version: "1",
      id,
      title: quickName(this.store, def),
      components: [
        {
          type: "form",
          id: "record",
          // Its columns are the ones he chose: none is folded away.
          flat: true,
          fields: asked(this.store, def).map((f) => this.control(def, f, roles)),
          submit: { action: id, label: "Guardar" },
        },
      ],
    };
  }

  private control(def: TypeDef, f: FieldDef, roles: ReturnType<typeof rolesOf>) {
    if (f.id === def.titleField) return text(f.id, f.name, { required: true });
    switch (f.type) {
      case "number":
        return amount(f.id, f.name, { currency: "", min: null });
      case "money":
        return amount(f.id, f.name, {
          currency: currencyIn(this.store, def.id, f.id),
          min: null,
        });
      case "checkbox":
        return { ...base(f.id, f.name), type: "toggle", default: false };
      case "date":
        // The day it happened is today until it is said. Any other is not known, and an app from before D-177 takes
        // every day with nothing said for today: to it, it is a text.
        return f.id === roles.date
          ? { ...base(f.id, f.name), type: "date", default: "today" }
          : text(f.id, f.name, { column: "date" });
      case "select":
      case "multiselect": {
        const options = (f.options ?? []).map((o) => opt(o.id, o.name));
        const long = options.length > CHIPS;
        return f.type === "multiselect"
          ? multi(f.id, f.name, { options, searchable: true })
          : choice(f.id, f.name, {
              options,
              searchable: long,
              style: long ? "dropdown" : "chips",
            });
      }
      case "relation": {
        const list = { source: `${SOURCE}${def.id}.${f.id}`, searchable: true };
        return f.relation?.many
          ? multi(f.id, f.name, list)
          : choice(f.id, f.name, { ...list, style: "dropdown" });
      }
      default:
        return text(f.id, f.name, {
          multiline: f.type === "longtext",
          ...(TYPED.includes(f.type)
            ? { column: f.type, ...(f.id === roles.start ? { starts: "now" } : {}) }
            : {}),
        });
    }
  }

  /** The records a relation of a form may name, by title: null when there is no such list. */
  options(source: string): { id: string; label: string }[] | null {
    const [type = "", field = ""] = source.startsWith(SOURCE)
      ? source.slice(SOURCE.length).split(".")
      : [];
    const def = this.def(type);
    const f = def && askable(this.store, def).find((x) => x.id === field);
    const target = f?.relation?.target;
    if (!target) return null;
    const schema = this.store.schema();
    return branch(schema, target)
      .flatMap((id) => {
        const title = schema.types[id]?.titleField ?? "";
        return this.store
          .entities(id)
          .map((e) => ({ id: e.id, label: String(e.values[title] ?? "").trim() }));
      })
      .filter((x) => x.label)
      .sort((a, b) => a.label.toLowerCase().localeCompare(b.label.toLowerCase()));
  }

  /** Whether an action is one of a collection's form. */
  static sends(action: string): boolean {
    return action.startsWith(SCREEN) && action !== SCREEN_ID;
  }

  /**
   * What a form sent, read against the columns there are now, asked for or not: null when its collection is gone; else
   * how it is written, or what is wrong by column. One whose column went is said, never saved without it in silence.
   */
  read(
    action: string,
    values: Readonly<Record<string, unknown>>,
    today: string,
  ): Noted | { errors: Record<string, string> } | null {
    const def = this.def(action.slice(SCREEN.length));
    if (!def) return null;
    const fields = askable(this.store, def);
    const errors: Record<string, string> = {};
    const row: Record<string, unknown> = {};
    for (const [id, raw] of Object.entries(values)) {
      // A box left empty says nothing: in a collection of events, «not done» would make a task of each (D-140).
      if (raw === null || raw === undefined) continue;
      if (typeof raw === "string" ? !raw.trim() : Array.isArray(raw) && !raw.length) continue;
      const f = fields.find((x) => x.id === id);
      if (!f) {
        if (raw !== false) errors[id] = GONE;
        continue;
      }
      if (f.type === "checkbox" && (raw === false || raw === "false")) continue;
      const value = this.value(def, f, raw, today);
      if (value === undefined || !checkValue(f, value).ok)
        errors[id] =
          f.type === "select" || f.type === "multiselect"
            ? NOT_THERE
            : f.type === "text" || f.type === "longtext"
              ? "Demasiado largo"
              : "No se entiende";
      else if (this.store.misfit(def.id, id, value)) errors[id] = NOT_THERE;
      else row[id] = value;
    }
    const title = String(row[def.titleField] ?? "");
    if (!Object.keys(errors).length) {
      if (!title && asked(this.store, def).some((f) => f.id === def.titleField))
        errors[def.titleField] = "Escribe algo";
      else if (!Object.keys(row).length) errors[def.titleField] = "Escribe algo";
    }
    if (Object.keys(errors).length) return { errors };
    return {
      write: (device, id) =>
        // One that is there already, written as the server stopped, is that one.
        id && this.store.get(id, { body: false })
          ? id
          : createRow(this.store, def.id, row, device, id).id,
      said: title || def.name,
    };
  }

  private value(def: TypeDef, f: FieldDef, raw: unknown, today: string): unknown {
    switch (f.type) {
      case "number":
      case "money": {
        const n = typeof raw === "string" && /^-?\d+(\.\d+)?$/.test(raw) ? Number(raw) : raw;
        if (typeof n !== "number" || !Number.isFinite(n)) return undefined;
        return f.type === "number"
          ? n
          : { amount: n, currency: currencyIn(this.store, def.id, f.id) };
      }
      case "date":
        return raw === "today" ? today : (isoDate(String(raw)) ?? undefined);
      case "checkbox":
        return raw === true || raw === "true" ? true : undefined;
      case "multiselect":
        return [raw].flat();
      case "relation":
        return f.relation?.many ? [raw].flat() : [raw].flat()[0];
      default:
        return raw;
    }
  }
}
