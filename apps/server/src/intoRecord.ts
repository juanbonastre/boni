/** What a proposal to create puts into the record it is the same thing as («Es el mismo», task 58), on either engine. */
import type { UserStore } from "@boni/store";

const empty = (v: unknown) =>
  v === undefined || v === null || v === "" || (Array.isArray(v) && v.length === 0);

/**
 * Of some values by field key, the ones the record `into` has a field for and holds nothing in: nothing of it is
 * overwritten. In another collection the field of that key may be of another type, or have other options: a value it does
 * not take stays out, and the rest goes in. Null when there is no such record of the owner's.
 */
export function lackedBy<T>(
  store: UserStore,
  into: string,
  values: Readonly<Record<string, T>>,
): Record<string, NonNullable<T>> | null {
  const s = store.get(into, { body: false });
  const def = s && s.entity.deleted === undefined ? store.schema().types[s.entity.type] : undefined;
  if (!s || !def || def.system) return null;
  const out: Record<string, NonNullable<T>> = {};
  for (const [key, v] of Object.entries(values)) {
    const f = def.fields.find((x) => x.key === key && !x.archived);
    if (!f || empty(v) || !empty(s.entity.values[f.id])) continue;
    if (store.misfit(def.id, f.id, v, into) === null) out[key] = v as NonNullable<T>;
  }
  return out;
}
