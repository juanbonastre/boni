/**
 * The collections as the app gets them («GET /api/data/types», and a device's copy: copy.ts): what `listTypes` says of
 * each, what it can do (its roles, its mother's too: docs/clases.md §6), which box marks one of its records done (the
 * phone ticks it), and whether a calendar shows it or the mail fills it.
 */
import { rolesOf } from "@boni/entities";
import type { UserStore } from "@boni/store";
import { calendarDefs, onlyTasks, repeatsOf, taskDoneField } from "./calendarStore.ts";
import { type DataType, listTypes } from "./data.ts";
import { bankState } from "./money/bankState.ts";
import type { SystemCollections } from "./systemCollections.ts";

export function typesShown(store: UserStore, mailType: string | null, sys?: SystemCollections) {
  // The collections Boni Calendar shows (its definitions are read once and kept: calendarDefs).
  const shown = new Set(calendarDefs(store).map((p) => p.type));
  const banco = bankState(store).type;
  return listTypes(store, sys).map((t) => {
    if (t.system) return t;
    const done = taskDoneField(store, t.id);
    const repeats = repeatsOf(store, t.id);
    const roles = rolesOf(store.schema(), t.id);
    // The roles its mother gives (changed at hers): the page shows them, never changes them here.
    const own = store.schema().types[t.id]?.roles ?? {};
    const given = (Object.keys(roles) as (keyof typeof roles)[]).filter((r) => own[r] !== roles[r]);
    return {
      ...t,
      roles,
      ...(given.length ? { givenRoles: given } : {}),
      ...(done ? { done: done.id } : {}),
      // It keeps events too: a record is one of its tasks only once its box holds a value (D-140).
      ...(done && !onlyTasks(store, t.id) ? { events: true } : {}),
      ...(shown.has(t.id) ? { calendar: true } : {}),
      // How its events repeat: one of them changed or deleted asks which ones it is for (D-143).
      ...(repeats ? { repeats } : {}),
      // The mail's collection: what arrived, read only, opened as a mail (decided 2026-11-02; D-22).
      ...(t.id === mailType ? { readOnly: true, view: "mail" as const } : {}),
      // What the bank gave, as it came (docs/bancos.md §5).
      ...(t.id === banco ? { readOnly: true } : {}),
    } satisfies DataType & Record<string, unknown>;
  });
}
