/**
 * Where an account keeps its money (docs/clases.md §6, rule D-169): the collection of its movements, by the roles its
 * columns play and never by its name, and what hangs from it. Everything of the money's code asks here.
 */
import {
  ancestors,
  branch,
  type FieldDef,
  type FieldType,
  interfacesOf,
  label,
  rolesOf,
  type Schema,
  type TypeDef,
} from "@boni/entities";
import { type AppLanguage, languageOf, type OpMeta, type UserStore } from "@boni/store";
import { currencyCode, EURO } from "@boni/views";
import { fieldNamed } from "../byName.ts";
import { UNKNOWN } from "./reconcile.ts";

export interface MoneyPlaces {
  /** Its movements: a collection with a day and an amount. Null: the account keeps no money in Boni. */
  movements: string | null;
  /** Who owes what of a movement: a collection that points to them and says an amount and which way it goes. */
  debts: string | null;
  /** The collection its category column points to; null when that column is a list, or there is none. */
  categories: string | null;
  /** What a text of the bank means: a merchant and one of those categories. */
  rules: string | null;
}

/** What is asked of a store to know it: `setting`, only of the whole one. */
type Reads = Pick<UserStore, "schema"> & Partial<Pick<UserStore, "setting">>;

/** The collection he chose, where several could be it. */
const CHOSEN = "ext/money/movements";
/** The account's key in «Banco»: what the bank gave, which has a day and an amount too, is no place to enter it in. */
export const BANK_KEY = "f_banco_clave";

const live = (t: TypeDef | undefined): t is TypeDef => !!t && !t.archived;
const own = (t: TypeDef) => !t.system && !t.fields.some((f) => f.id === BANK_KEY);
/** What others owe has a day and an amount too, and is no place for a movement. */
const owes = (t: TypeDef) =>
  fieldNamed(t.fields, "movement")?.type === "relation" &&
  !!fieldNamed(t.fields, "amount") &&
  !!fieldNamed(t.fields, "direction");
/** One the first Boni made, by the columns only it gave: there the money's code knows each by its name. */
const FIRST = ["bank_ref", "bank_text", "my_share", "settles"];
const first = (t: TypeDef | undefined) => FIRST.some((c) => fieldNamed(t?.fields ?? [], c));
/** Whether that collection of movements has the columns of always. */
export const firstBoni = (schema: Schema, type: string): boolean => first(schema.types[type]);

/**
 * The collections that may keep the movements: one of the first Boni before any other, so that a table he made with a
 * day and an amount never takes its place by itself, then the first made. One inside another goes with it.
 */
export function moneyCandidates(schema: Schema): string[] {
  const all = Object.values(schema.types)
    .filter((t) => live(t) && own(t) && !owes(t))
    .sort((a, b) => Number(first(b)) - Number(first(a)));
  const byRoles = (t: TypeDef) => {
    const roles = rolesOf(schema, t.id);
    return !!roles.date && interfacesOf(roles).includes("money");
  };
  // One made before there were roles: the columns the first Boni gave its movements. The account's first role gives it
  // its own (`schema.set_roles`), so one with a role and no «Dinero» is one he took it from.
  const old = (t: TypeDef) =>
    !Object.keys(rolesOf(schema, t.id)).length &&
    fieldNamed(t.fields, "amount")?.type === "number" &&
    fieldNamed(t.fields, "date")?.type === "date" &&
    !!(fieldNamed(t.fields, "account") ?? fieldNamed(t.fields, "category"));
  const ids = new Set(all.filter((t) => byRoles(t) || old(t)).map((t) => t.id));
  return [...ids].filter((id) => !ancestors(schema, id).some((a) => ids.has(a)));
}

function placesIn(schema: Schema, chosen: string | null): MoneyPlaces {
  const may = moneyCandidates(schema);
  const movements = (chosen && may.includes(chosen) ? chosen : may[0]) ?? null;
  if (!movements) return { movements, debts: null, categories: null, rules: null };
  const { types } = schema;
  const target = (f: FieldDef | undefined) =>
    f?.type === "relation" ? types[f.relation?.target ?? ""] : undefined;
  // In the trash too: its names go on saying what each movement is, and none of it is offered.
  const categories = target(moneyColumn(schema, movements, "category"))?.id ?? null;
  // A relation to the collection they are in reaches them too (D-18).
  const reached = new Set([movements, ...ancestors(schema, movements)]);
  const others = Object.values(types).filter(
    (t) => live(t) && own(t) && !branch(schema, movements).includes(t.id),
  );
  const debts = others.find(
    (t) => owes(t) && reached.has(target(fieldNamed(t.fields, "movement"))?.id ?? ""),
  );
  const rules = others.find((t) => {
    const has = (id: string) => t.fields.find((f) => f.id === id && !f.archived);
    return (
      !!has("f_texto") &&
      !!has("f_comercio") &&
      !!categories &&
      target(has("f_categoria"))?.id === categories
    );
  });
  return { movements, debts: debts?.id ?? null, categories, rules: rules?.id ?? null };
}

/** Asked for at each reading: worked out once for each schema and choice. */
const known = new WeakMap<Schema, Map<string | null, MoneyPlaces>>();
export function moneyIn(store: Reads): MoneyPlaces {
  const schema = store.schema();
  const chosen = store.setting?.(CHOSEN) ?? null;
  const of = known.get(schema) ?? new Map<string | null, MoneyPlaces>();
  known.set(schema, of);
  const was = of.get(chosen);
  if (was) return was;
  const now = placesIn(schema, chosen);
  of.set(chosen, now);
  return now;
}

/** Something is written there: from now on it is that one, whichever other he gives «Dinero» to. */
export function keepMoney(store: UserStore): void {
  const { movements } = moneyIn(store);
  if (movements && store.setting(CHOSEN) !== movements) store.setSetting(CHOSEN, movements);
}

/** He says which of them it is; false when it cannot be that one. */
export function chooseMoney(store: UserStore, type: string): boolean {
  if (!moneyCandidates(store.schema()).includes(type)) return false;
  store.setSetting(CHOSEN, type);
  return true;
}

/** The movements and the debts, the ones there are: what the reconciliation writes in. */
export function bookOf(store: Reads): string[] {
  const { movements, debts } = moneyIn(store);
  return [movements, debts].filter((t): t is string => t !== null);
}

/** The roles that say which column is what the money's code knows by a name of its own. */
const BY_ROLE = {
  amount: "amount",
  date: "date",
  time: "time",
  category: "category",
} as const;
const MONEY_ROLES = Object.keys(BY_ROLE) as (keyof typeof BY_ROLE)[];
/**
 * What the money's code writes of a movement in a table of his: only in a column of a type that takes it, whatever that
 * column is called. The rest, its own bookkeeping, goes only in the columns the bank made there (`NEEDED`).
 */
const FITS: Readonly<Record<string, readonly FieldType[]>> = {
  amount: ["number", "money"],
  date: ["date"],
  time: ["time", "text"],
  category: ["select", "relation", "text"],
  account: ["text", "select"],
  merchant: ["text"],
  concept: ["text"],
  currency: ["text", "select"],
  my_share: ["number", "money"],
  people: ["relation"],
  invited: ["relation"],
  settles: ["relation"],
  status: [],
  source: [],
  bank_ref: [],
  bank_text: [],
  created: [],
  tags: [],
};
export const MONEY_COLUMNS = Object.keys(FITS);

/** The columns the bank's lines cannot do without, made in his collection the first time one is entered in it. */
const NEEDED: Readonly<Record<string, Record<AppLanguage, string>>> = {
  account: { es: "Cuenta", en: "Account" },
  status: { es: "Conciliación", en: "Reconciliation" },
  currency: { es: "Moneda", en: "Currency" },
  bank_ref: { es: "Referencia del banco", en: "Bank reference" },
  bank_text: { es: "Texto del banco", en: "Bank text" },
};
/** Their ids are the money's own: one of his called alike is not taken for it. */
const madeId = (name: string) => `f_money_${name}`;

/** The column that keeps what the money's code calls `name`: the one with that role, else the one made for it, else the
 * one called so, which in a table of his has to be of a type that takes it. */
export function moneyColumn(schema: Schema, type: string, name: string): FieldDef | undefined {
  const def = schema.types[type];
  const fields = (def?.fields ?? []).filter((f) => !f.archived);
  const role = MONEY_ROLES.find((r) => r === name);
  const id = role && rolesOf(schema, type)[role];
  const known =
    (id ? fields.find((f) => f.id === id) : undefined) ?? fields.find((f) => f.id === madeId(name));
  if (known) return known;
  if (first(def)) return fieldNamed(fields, name);
  const his = fields.filter((f) => f.id !== def?.titleField && FITS[name]?.includes(f.type));
  // The one the bank would make: his own of that name is it, never a second beside it.
  const said = name === "account" ? Object.values(NEEDED.account ?? {}) : [];
  return [name, ...said].map((n) => fieldNamed(his, n)).find((f) => f !== undefined);
}

/**
 * What the money's code writes of a movement, each to the column that keeps it. One the collection has no column for
 * is left out: a table of the user's gains no column because he noted something down in it.
 */
export function toColumns<V>(
  store: Pick<UserStore, "schema">,
  type: string,
  values: Readonly<Record<string, V>>,
): Record<string, V> {
  const schema = store.schema();
  const out: Record<string, V> = {};
  for (const [name, v] of Object.entries(values)) {
    const f = moneyColumn(schema, type, name);
    // A list of his gains no option for «not known»: it is left empty for him.
    if (!f || (name === "category" && f.type === "select" && v === UNKNOWN)) continue;
    out[f.id] =
      f.type === "money" && typeof v === "number"
        ? ({ amount: v, currency: currencyCode(values.currency) || EURO } as V)
        : v;
  }
  return out;
}

/** `toColumns` for what comes from the bank or closes a month: with the columns that needs, made if they are missing. */
export function bankColumns<V>(
  store: UserStore,
  type: string,
  values: Readonly<Record<string, V>>,
  { run: _, ...meta }: OpMeta,
): Record<string, V> {
  keepMoney(store);
  for (const [name, called] of Object.entries(NEEDED)) {
    const v = values[name];
    if (v === undefined || v === null || v === "") continue;
    const schema = store.schema();
    // A currency is said only where it is not the totals' own, and the amount does not say it.
    if (
      name === "currency" &&
      (currencyCode(v) === EURO || moneyColumn(schema, type, "amount")?.type === "money")
    )
      continue;
    if (moneyColumn(schema, type, name)) continue;
    const id = madeId(name);
    const def = schema.types[type] as TypeDef;
    // Of no run: taking back what came in first leaves the column that what came later is in.
    const op = def.fields.some((f) => f.id === id)
      ? ({ op: "archive_field", type, field: id, archived: false } as const)
      : ({
          op: "add_field",
          type,
          field: {
            id,
            key: `money-${name.replace(/_/g, "-")}`,
            name: called[languageOf(store)],
            type: "text",
            label: label("own", "personal", [{ kind: "code", id: "conciliacion" }]),
          },
        } as const);
    store.applySchema(op, meta);
  }
  return toColumns(store, type, values);
}

/** The bank's references kept in other collections than the one of now: what a statement brought there is in already. */
export function refsElsewhere(store: UserStore): string[] {
  const schema = store.schema();
  const { movements } = moneyIn(store);
  const here = movements ? branch(schema, movements) : [];
  return Object.values(schema.types).flatMap((t) => {
    if (!live(t) || !own(t) || here.includes(t.id)) return [];
    const f = moneyColumn(schema, t.id, "bank_ref");
    if (!f) return [];
    return store.entities(t.id, { deep: false, body: false }).flatMap((e) => {
      const ref = e.values[f.id];
      return typeof ref === "string" && ref ? [ref] : [];
    });
  });
}
