/** A record named by its title, with the title's own label: what a control, a result or a card says instead of an id. */
import type { Label, TypeDef } from "@boni/entities";
import type { UserStore } from "@boni/store";

/** A record's id: the only text looked for in his store. */
const RECORD = /^e_[0-9a-z]{10,40}$/;

/** A record's title and its label, when `id` is one of his that is not in the trash. */
export function titled(
  store: UserStore,
  types: Readonly<Record<string, TypeDef>>,
  id: string,
): { text: string; label: Label | undefined } | null {
  if (!RECORD.test(id)) return null;
  const e = store.get(id);
  if (!e || e.entity.deleted !== undefined) return null;
  const f = types[e.entity.type]?.titleField;
  const v = f ? e.entity.values[f] : undefined;
  return f && typeof v === "string" ? { text: v, label: e.labels[f] } : null;
}
