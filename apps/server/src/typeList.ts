/**
 * The collections as the app gets them («GET /api/data/types», and a device's copy: copy.ts): what `listTypes` says of
 * each, what it can do (its roles, its mother's too: docs/clases.md §6), which box marks one of its records done (the
 * phone ticks it), whether a calendar shows it or the mail fills it, and the form its new records are noted down with.
 */
import { rolesOf } from "@boni/entities";
import type { UserStore } from "@boni/store";
import {
  calendarDefs,
  doneLookOf,
  onlyTasks,
  ownHourFields,
  repeatsOf,
  taskDoneField,
  zoneField,
} from "./calendarStore.ts";
import { type DataType, listTypes } from "./data.ts";
import { bankState } from "./money/bankState.ts";
import { moneyIn } from "./money/places.ts";
import { quickShown } from "./quickForm.ts";
import type { SystemCollections } from "./systemCollections.ts";
import { SCREEN_ID } from "./v1/capture.ts";

/** The field whose sign the capture form gives (D-144): the amount of the one collection that form writes in. */
export const signedField = (store: UserStore, type: string): string | null =>
  type === moneyIn(store).movements ? (rolesOf(store.schema(), type).amount ?? null) : null;

export function typesShown(store: UserStore, mailType: string | null, sys?: SystemCollections) {
  // The collections Boni Calendar shows (its definitions are read once and kept: calendarDefs).
  const shown = new Set(calendarDefs(store).map((p) => p.type));
  const banco = bankState(store).type;
  return listTypes(store, sys).map((t) => {
    if (t.system) return t;
    const done = taskDoneField(store, t.id);
    const look = doneLookOf(store.schema(), t.id);
    const repeats = repeatsOf(store, t.id);
    const roles = rolesOf(store.schema(), t.id);
    const zone = zoneField(store, t.id);
    const allDay = ownHourFields(store, t.id)?.allDay;
    // The roles its mother gives (changed at hers): the page shows them, never changes them here.
    const { roles: own = {}, ticks } = store.schema().types[t.id] ?? {};
    const given = (Object.keys(roles) as (keyof typeof roles)[]).filter((r) => own[r] !== roles[r]);
    return {
      ...t,
      roles,
      ...(given.length ? { givenRoles: given } : {}),
      ...(done ? { done: done.id } : {}),
      // It keeps events too: a record is one of its tasks only once its box holds a value (D-140).
      ...(done && !onlyTasks(store, t.id) ? { events: true } : {}),
      // How a done one looks, when it is not struck through, and what he chose of its box here (D-173).
      ...(done && look ? { doneLook: look } : {}),
      ...(done && ticks ? { ticks } : {}),
      ...(shown.has(t.id) ? { calendar: true } : {}),
      // Where one of its events says its own time zone (D-141): its hours are that place's.
      ...(zone ? { zoneField: zone } : {}),
      // Where one of its events says that it lasts the whole day, whatever hours it keeps.
      ...(allDay ? { allDayField: allDay } : {}),
      // How its events repeat: one of them changed or deleted asks which ones it is for (D-143).
      ...(repeats ? { repeats } : {}),
      ...(signedField(store, t.id) ? { form: SCREEN_ID } : {}),
      // Its form in the «+» (D-177), when it may have one: none of those Boni fills.
      ...(t.id === mailType || t.id === banco ? {} : { quick: quickShown(store, t.id) }),
      // The mail's collection: what arrived, read only, opened as a mail (decided 2026-11-02; D-22).
      ...(t.id === mailType ? { readOnly: true, view: "mail" as const } : {}),
      // What the bank gave, as it came (docs/bancos.md §5).
      ...(t.id === banco ? { readOnly: true } : {}),
    } satisfies DataType & Record<string, unknown>;
  });
}
