/**
 * Where an account keeps its money (docs/clases.md §6, rule D-169): the collection of its movements, by the roles its
 * columns play and never by its name, and what hangs from it. Everything of the money's code asks here.
 */
import {
  ancestors,
  branch,
  type FieldDef,
  interfacesOf,
  label,
  newId,
  rolesOf,
  type Schema,
  type TypeDef,
} from "@boni/entities";
import { type AppLanguage, languageOf, type OpMeta, type UserStore } from "@boni/store";
import { currencyCode, EURO } from "@boni/views";
import { fieldNamed } from "../byName.ts";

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

/** The collections that may keep the movements, the first made first; one inside another goes with it. */
export function moneyCandidates(schema: Schema): string[] {
  const all = Object.values(schema.types).filter((t) => live(t) && own(t));
  const byRoles = (t: TypeDef) => {
    const roles = rolesOf(schema, t.id);
    return !!roles.date && interfacesOf(roles).includes("money");
  };
  // One made before there were roles: the columns the first Boni gave its movements. With a role, he has said what it is.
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
  const cats = target(moneyColumn(schema, movements, "category"));
  const categories = live(cats) ? cats.id : null;
  // A relation to the collection they are in reaches them too (D-18).
  const reached = new Set([movements, ...ancestors(schema, movements)]);
  const others = Object.values(types).filter(
    (t) => live(t) && own(t) && !branch(schema, movements).includes(t.id),
  );
  const debts = others.find(
    (t) =>
      reached.has(target(fieldNamed(t.fields, "movement"))?.id ?? "") &&
      !!fieldNamed(t.fields, "amount") &&
      !!fieldNamed(t.fields, "direction"),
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
export const MONEY_ROLES = Object.keys(BY_ROLE) as (keyof typeof BY_ROLE)[];

/** The column that keeps what the money's code calls `name`: the one with that role, else the one called or keyed so. */
export function moneyColumn(schema: Schema, type: string, name: string): FieldDef | undefined {
  const fields = schema.types[type]?.fields ?? [];
  const role = MONEY_ROLES.find((r) => r === name);
  const id = role && rolesOf(schema, type)[role];
  return (id ? fields.find((f) => f.id === id) : undefined) ?? fieldNamed(fields, name);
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
    if (f) out[f.id] = v;
  }
  return out;
}

/** The columns the bank's lines cannot do without, made in his collection the first time one is entered in it. */
const NEEDED: Readonly<Record<string, Record<AppLanguage, string>>> = {
  account: { es: "Cuenta", en: "Account" },
  status: { es: "Estado", en: "Status" },
  currency: { es: "Moneda", en: "Currency" },
  bank_ref: { es: "Referencia del banco", en: "Bank reference" },
  bank_text: { es: "Texto del banco", en: "Bank text" },
};

/** `toColumns` for what comes from the bank or closes a month: with the columns that needs, made if they are missing. */
export function bankColumns<V>(
  store: UserStore,
  type: string,
  values: Readonly<Record<string, V>>,
  meta: OpMeta,
): Record<string, V> {
  for (const [name, called] of Object.entries(NEEDED)) {
    const v = values[name];
    if (v === undefined || v === null || v === "") continue;
    // A currency is said only where it is not the totals' own.
    if (name === "currency" && currencyCode(v) === EURO) continue;
    const schema = store.schema();
    if (moneyColumn(schema, type, name)) continue;
    const def = schema.types[type] as TypeDef;
    const free = (id: string) => !def.fields.some((f) => f.id === id);
    const key = name.replace(/_/g, "-");
    store.applySchema(
      {
        op: "add_field",
        type,
        field: {
          id: free(`f_${name}`) ? `f_${name}` : newId("f"),
          key,
          name: called[languageOf(store)],
          type: "text",
          label: label("own", "personal", [{ kind: "code", id: "conciliacion" }]),
        },
      },
      meta,
    );
  }
  return toColumns(store, type, values);
}
