// A list's options with one of its changes taken back, whatever was changed in it since (task 285).
import { plainName, type SelectOption } from "@boni/entities";

/**
 * A list's options with one change of them taken back: `had` before it, `made` by it, `now` after what came later, which
 * stays. Null when both changed the same option, or the order, or if two would be called the same.
 */
export function withoutChange(
  had: readonly SelectOption[],
  made: readonly SelectOption[],
  now: readonly SelectOption[],
): SelectOption[] | null {
  const by = (xs: readonly SelectOption[]) => new Map(xs.map((o) => [o.id, o]));
  const [before, after, is] = [by(had), by(made), by(now)];
  const same = (a: SelectOption, b: SelectOption) => a.name === b.name && a.color === b.color;
  const out = new Map<string, SelectOption>();
  for (const o of had) {
    const mine = after.get(o.id);
    const its = is.get(o.id);
    // Taken out by this change: it comes back. By a later one: it does not.
    if (!mine) out.set(o.id, its ?? o);
    else if (its) {
      if (same(o, mine)) out.set(o.id, its);
      else if (same(its, mine)) out.set(o.id, o);
      else return null;
    }
  }
  // Those added since, each after the one it follows now.
  const ids = (xs: readonly SelectOption[], among: ReadonlyMap<string, unknown>) =>
    xs.flatMap((o) => (among.has(o.id) ? [o.id] : []));
  const news = now.filter((o) => !before.has(o.id) && !after.has(o.id));
  const twice = (xs: readonly SelectOption[]) =>
    new Set(xs.map((o) => plainName(o.name))).size < xs.length;
  if (twice([...out.values(), ...news]) && !twice(had) && !twice(now)) return null;
  const [first, second] = [ids(made, is), ids(now, after)];
  const movedSince = first.join() !== second.join();
  if (movedSince && ids(had, after).join() !== ids(made, before).join()) return null;
  const order = (movedSince ? now : had).flatMap((o) => (out.has(o.id) ? [o.id] : []));
  const follow = (from: readonly SelectOption[], id: string) => {
    const before = from
      .slice(
        0,
        from.findIndex((o) => o.id === id),
      )
      .reverse();
    const at = before.find((o) => order.includes(o.id));
    order.splice(at ? order.indexOf(at.id) + 1 : 0, 0, id);
  };
  if (movedSince)
    for (const o of had) if (out.has(o.id) && !order.includes(o.id)) follow(had, o.id);
  for (const o of news) {
    out.set(o.id, o);
    follow(now, o.id);
  }
  return order.map((id) => out.get(id) as SelectOption);
}
