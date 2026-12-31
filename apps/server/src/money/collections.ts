import { branch } from "@boni/entities";
import type { UserStore } from "@boni/store";
import type { CategoryKind } from "@boni/views";
import { fieldNamed } from "../byName.ts";
import { CATEGORIES, categoryOf, type MoneyReads, titleOf } from "./book.ts";
import { type Rule, rulePattern, sortRules } from "./reconcile.ts";

/**
 * The money's own collections (decided 2026-10-23: in Boni everything is a collection): "Categorías" (a row per
 * category: its name, its kind, what goes in it) and "Reglas" (a bank text, the merchant and category it means).
 * A movement's `category` points to a row of Categorías.
 */
export { CATEGORIES };
export const RULES = "t_regla";
const MOVEMENTS = "t_movimiento";

const has = (store: MoneyReads, type: string) => {
  const t = store.schema().types[type];
  return !!t && !t.archived;
};

/** Whether the money uses its collections: a movement's category points to Categorías. */
export function moneyCollectionsOn(store: MoneyReads): boolean {
  const f = fieldNamed(store.schema().types[MOVEMENTS]?.fields ?? [], "category");
  return f?.type === "relation" && f.relation?.target === CATEGORIES && has(store, CATEGORIES);
}

/** Categorías and the collections inside it, without the ones in the trash. */
const categoryTypes = (store: MoneyReads) =>
  branch(store.schema(), CATEGORIES).filter((id) => has(store, id));

/** The account's categories (name and kind), by name; null before they are a collection. */
export function categoryRows(store: MoneyReads): { name: string; kind: CategoryKind }[] | null {
  if (!moneyCollectionsOn(store)) return null;
  return categoryTypes(store)
    .flatMap((id) => store.entities(id))
    .map(categoryOf)
    .filter((c) => c.name)
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

/**
 * The category called so, as its id: what a movement's column is given. Its title is another value, which may say
 * something else once either is renamed, and a relation finds by the title (task 332). Null when none is.
 */
export function categoryCalled(store: MoneyReads, name: string): string | null {
  if (!moneyCollectionsOn(store)) return null;
  const rows = categoryTypes(store)
    .flatMap((id) => store.entities(id))
    .filter((e) => categoryOf(e).name === name);
  // Two called the same count as one: the one whose title says it too, as it was taken before.
  return (rows.find((e) => titleOf(store, e.id) === name) ?? rows[0])?.id ?? null;
}

/** The id of each category by its name, as `categoryCalled` finds one. */
export function categoryIds(store: MoneyReads): Map<string, string> {
  const out = new Map<string, string>();
  if (!moneyCollectionsOn(store)) return out;
  for (const e of categoryTypes(store).flatMap((id) => store.entities(id))) {
    const { name } = categoryOf(e);
    if (name && (!out.has(name) || titleOf(store, e.id) === name)) out.set(name, e.id);
  }
  return out;
}

/** What kind each category is, by name: one in the trash too, while no other is called so (its movements name it). */
export function categoryKinds(store: MoneyReads): Map<string, CategoryKind> {
  const live = categoryRows(store);
  if (!live) return new Map();
  const deleted = categoryTypes(store)
    .flatMap((id) => store.list(id, { includeDeleted: true, body: false }))
    .filter((s) => s.entity.deleted !== undefined)
    .map((s) => categoryOf(s.entity));
  return new Map([...deleted, ...live].map((c) => [c.name, c.kind]));
}

/** The account's rules, longest bank text first; null before they are a collection. */
export function ruleRows(store: UserStore): Rule[] | null {
  if (!moneyCollectionsOn(store) || !has(store, RULES)) return null;
  return sortRules(
    store
      .entities(RULES)
      .map(
        (e): Rule => [
          rulePattern(String(e.values.f_texto ?? "")),
          String(e.values.f_comercio ?? "").trim(),
          titleOf(store, e.values.f_categoria),
        ],
      ),
  ).filter((r) => r[0]);
}
