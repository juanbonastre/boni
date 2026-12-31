/**
 * The sample tables a person may start from (D-181, docs/clases.md §6, step 3f): what each brings, in his language. Adding
 * one makes a collection as any he makes himself, with the roles, the views and the form he could give it by hand;
 * nothing remembers where it came from, and no other code knows of them.
 */
import { languageOf, type UserStore } from "@boni/store";
import { createCollection, DataError, setRowUi } from "./data.ts";
import { moneyIn } from "./money/places.ts";
import { setQuick } from "./quickForm.ts";
import { goByRoles } from "./roles.ts";
import { offers, SAMPLES } from "./sampleTables.ts";

/** The ones there are, as the app offers them, in the person's language. */
export const samplesOf = (store: UserStore) => offers(languageOf(store));

/** Makes one, whole or not at all. A collection of his already called so is refused, as when he makes one by hand. */
export function addSample(store: UserStore, id: unknown, device: string): { id: string } {
  const all = typeof id === "string" && Object.hasOwn(SAMPLES, id) ? SAMPLES[id] : undefined;
  if (!all) throw new DataError("bad-body");
  const s = all[languageOf(store)];
  return store.batch(() => {
    const made = createCollection(store, { name: s.name }, device, {
      title: s.title,
      columns: s.columns.map(({ role: _, ...c }) => c),
    });
    // Its columns are in the order they were given, after its title.
    const fields = store.schema().types[made.id]?.fields.slice(1) ?? [];
    const at = (n: number) => fields[n]?.id ?? "";
    const roles = Object.fromEntries(
      s.columns.flatMap((c, n) => (c.role ? [[c.role, at(n)]] : [])),
    );
    if (Object.keys(roles).length) {
      const meta = { actor: "user" as const, device };
      goByRoles(store, meta);
      store.applySchema({ op: "set_roles", type: made.id, roles }, meta);
    }
    const views = setRowUi(store, made.id, { views: s.views(at) });
    if ("error" in views) throw new DataError(views.error);
    // Something noted down to do is not done yet: its form does not ask.
    const done = s.columns.findIndex((c) => c.role === "done");
    setQuick(store, made.id, {
      on: true,
      ...(s.form && moneyIn(store).movements === made.id ? { label: s.form } : {}),
      ...(done < 0 ? {} : { skip: [at(done)] }),
    });
    return made;
  });
}
