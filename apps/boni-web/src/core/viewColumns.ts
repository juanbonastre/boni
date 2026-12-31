/**
 * A view's columns (task 219): in the order the owner gave them (a column made since goes beside the one it is beside in
 * the collection), one put in another's place, and a deleted one out of everything the view says of it.
 */
import { type DatabaseView, type FilterItem, isFilterGroup, sortFrom, sortsOf } from "@boni/views";
import type { DataField } from "./agent.ts";

/** `list` with the item `id` put where `to` is, the rest in their order; the same list when that changes nothing. */
export function movedTo<T extends { id: string }>(list: T[], id: string, to: string): T[] {
  const from = list.findIndex((x) => x.id === id);
  const at = list.findIndex((x) => x.id === to);
  const item = list[from];
  if (!item || at < 0 || from === at) return list;
  const rest = list.filter((x) => x !== item);
  return [...rest.slice(0, at), item, ...rest.slice(at)];
}

/** A collection's fields as the view shows them, its title first. */
export function fieldsInOrder(
  fields: readonly DataField[],
  titleField: string,
  order: readonly string[] | undefined,
): DataField[] {
  const own = [
    ...fields.filter((f) => f.id === titleField),
    ...fields.filter((f) => f.id !== titleField),
  ];
  if (!order?.length) return own;
  const placed = own.filter((f) => f.id === titleField);
  for (const id of order) {
    const f = own.find((x) => x.id === id);
    if (f && !placed.includes(f)) placed.push(f);
  }
  own.forEach((f, i) => {
    if (placed.includes(f)) return;
    const before = own[i - 1];
    placed.splice(before ? placed.indexOf(before) + 1 : 0, 0, f);
  });
  return placed;
}

const listOf = (list: string[] | undefined, field: string) => {
  const rest = list?.filter((x) => x !== field);
  return rest?.length ? rest : undefined;
};

/** The view without a column that is deleted: its filter's rules, its order, its place, all of it. */
export function withoutField<V extends DatabaseView>(view: V, field: string): V {
  const filter = view.filter?.flatMap((x): FilterItem[] => {
    if (!isFilterGroup(x)) return x.field === field ? [] : [x];
    const rules = x.rules.filter((r) => r.field !== field);
    return rules.length ? [{ ...x, rules }] : [];
  });
  const calc = Object.entries(view.calc ?? {}).filter(([f]) => f !== field);
  const next: V = {
    ...view,
    filter: filter?.length ? filter : undefined,
    sort: sortFrom(sortsOf(view).filter((s) => s.field !== field)),
    hide: listOf(view.hide, field),
    order: listOf(view.order, field),
    wrap: listOf(view.wrap, field),
    calc: calc.length ? Object.fromEntries(calc) : undefined,
    group: view.group === field ? undefined : view.group,
    date: view.date === field ? undefined : view.date,
    box: view.box === field ? undefined : view.box,
    pin: view.pin === field ? undefined : view.pin,
  };
  for (const k of Object.keys(next) as (keyof V)[]) if (next[k] === undefined) delete next[k];
  return next;
}

/**
 * A filter with what was taken off it back in its place: as it `was` when nothing changed since (it is what was `left`);
 * otherwise what was put on, changed or taken off since stays so. A rule out of an advanced filter goes back into it,
 * also when its other rules changed since.
 */
export function filterBack(
  was: readonly FilterItem[] = [],
  left: readonly FilterItem[] = [],
  now: readonly FilterItem[] = [],
): FilterItem[] {
  const has = (list: readonly FilterItem[], x: FilterItem) =>
    list.some((y) => JSON.stringify(y) === JSON.stringify(x));
  // One of `left` that `was` had not is an advanced filter that lost a rule: `was` has it whole.
  const i = left.findIndex((x) => !has(was, x));
  const [whole, less, today] = [was[i], left[i], now[i]];
  if (
    was.length === left.length &&
    now.length === left.length &&
    whole &&
    less &&
    today &&
    isFilterGroup(whole) &&
    isFilterGroup(less) &&
    isFilterGroup(today)
  ) {
    const rules = [...today.rules];
    whole.rules.forEach((r, at) => {
      if (!has(less.rules, r) && !has(rules, r)) rules.splice(at, 0, r);
    });
    return now.map((x, j) => (j === i ? { ...today, rules } : x));
  }
  return [
    ...was.filter((x) => !has(left, x) || has(now, x)),
    ...now.filter((x) => !has(was, x) && !has(left, x)),
  ];
}
