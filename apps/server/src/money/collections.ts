import { branch } from "@boni/entities";
import type { UserStore } from "@boni/store";
import { type CategoryKind, kindByName } from "@boni/views";
import { categoryOf, type MoneyReads, titleOf } from "./book.ts";
import { firstBoni, moneyColumn, moneyIn } from "./places.ts";
import { type Rule, rulePattern, sortRules } from "./reconcile.ts";

/**
 * The money's own collections (decided 2026-10-23: in Boni everything is a collection): its categories (a row per
 * category: its name, its kind, what goes in it), the one a movement's category points to, and its rules (a bank
 * text, the merchant and category it means). A category may be a list of options instead: then each is its name.
 */
const has = (store: MoneyReads, type: string) => {
  const t = store.schema().types[type];
  return !!t && !t.archived;
};

/** The collection of the categories and the ones inside it, without the ones in the trash. */
const categoryTypes = (store: MoneyReads) => {
  const { categories } = moneyIn(store);
  return categories ? branch(store.schema(), categories).filter((id) => has(store, id)) : [];
};
/** The names of the list a movement's category is chosen from, where it is one; null where it is not. */
function categoryOptions(store: MoneyReads): string[] | null {
  const { movements } = moneyIn(store);
  const f = movements ? moneyColumn(store.schema(), movements, "category") : undefined;
  return f?.type === "select" ? (f.options ?? []).map((o) => o.name) : null;
}

/**
 * Whether the categories say what is spending and what is not: with a column for it, or by their names, as the first
 * Boni did («ingreso/nomina»). Where they do not, the amount's sign says it.
 */
export function kindsSaid(store: MoneyReads): boolean {
  const { movements, categories } = moneyIn(store);
  if (!movements) return true;
  const { types } = store.schema();
  if (categories && types[categories]?.fields.some((f) => f.id === "f_tipo" && !f.archived))
    return true;
  if (firstBoni(store.schema(), movements)) return true;
  return (categoryRows(store) ?? []).some((c) => c.name.startsWith("ingreso/"));
}

/** The account's categories (name and kind), by name; null before they are a collection. */
export function categoryRows(store: MoneyReads): { name: string; kind: CategoryKind }[] | null {
  const options = categoryOptions(store);
  if (options) return options.map((name) => ({ name, kind: kindByName(name) }));
  const { categories } = moneyIn(store);
  if (!categories || !has(store, categories)) return null;
  return categoryTypes(store)
    .flatMap((id) => store.entities(id))
    .map((e) => categoryOf(store.schema(), e))
    .filter((c) => c.name)
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

/**
 * The category called so, as its id: what a movement's column is given. Its title is another value, which may say
 * something else once either is renamed, and a relation finds by the title (task 332). Null when none is.
 */
export function categoryCalled(store: MoneyReads, name: string): string | null {
  const rows = categoryTypes(store)
    .flatMap((id) => store.entities(id))
    .filter((e) => categoryOf(store.schema(), e).name === name);
  // Two called the same count as one: the one whose title says it too, as it was taken before.
  return (rows.find((e) => titleOf(store, e.id) === name) ?? rows[0])?.id ?? null;
}

/** What a movement's column is given for each category, by its name: its id, or the name itself of a list's option. */
export function categoryIds(store: MoneyReads): Map<string, string> {
  const options = categoryOptions(store);
  if (options) return new Map(options.map((name) => [name, name]));
  const out = new Map<string, string>();
  for (const e of categoryTypes(store).flatMap((id) => store.entities(id))) {
    const { name } = categoryOf(store.schema(), e);
    if (name && (!out.has(name) || titleOf(store, e.id) === name)) out.set(name, e.id);
  }
  return out;
}

/** Whether a movement of his can say its category: with a column for it, and something to say in it. */
export function asksCategory(store: MoneyReads): boolean {
  const { movements } = moneyIn(store);
  if (!movements || !moneyColumn(store.schema(), movements, "category")) return false;
  return firstBoni(store.schema(), movements) || (categoryRows(store) ?? []).length > 0;
}

/** What kind each category is, by name: one in the trash too, while no other is called so (its movements name it). */
export function categoryKinds(store: MoneyReads): Map<string, CategoryKind> {
  const live = categoryRows(store);
  if (!live) return new Map();
  const deleted = categoryTypes(store)
    .flatMap((id) => store.list(id, { includeDeleted: true, body: false }))
    .filter((s) => s.entity.deleted !== undefined)
    .map((s) => categoryOf(store.schema(), s.entity));
  return new Map([...deleted, ...live].map((c) => [c.name, c.kind]));
}

/** The account's rules, longest bank text first; null before they are a collection. */
export function ruleRows(store: UserStore): Rule[] | null {
  const { rules } = moneyIn(store);
  if (!rules) return null;
  return sortRules(
    store
      .entities(rules)
      .map(
        (e): Rule => [
          rulePattern(String(e.values.f_texto ?? "")),
          String(e.values.f_comercio ?? "").trim(),
          titleOf(store, e.values.f_categoria),
        ],
      ),
  ).filter((r) => r[0]);
}
