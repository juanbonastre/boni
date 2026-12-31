/**
 * «Automatizaciones» as a collection (docs/sistema.md §4.4, F8; docs/automatizaciones.md AU-60, AU-61): Boni makes a
 * row per automation, Boni's and the user's, and the section is that collection's page, with the views, filters and
 * «Nuevo» of any other; its «Mapa» is the collection's diagram (`boniMap.ts`). A row changes where its automation does
 * (its editor, its switch); here one is only deleted and brought back, Boni's own never. Made on each read (a dozen
 * rows), never stored, outside the store's schema: no model and no assistant sees it.
 */

import { TRIGGER_NAMES } from "@boni/agent";
import {
  type Entity,
  type FieldDef,
  type FieldType,
  label,
  type SelectOption,
  type TypeDef,
} from "@boni/entities";
import type { UserStore } from "@boni/store";
import { automationRowTarget, SYS } from "@boni/views";
import { BONI_AUTHOR, boniOf } from "./automations/boni.ts";
import { callersOf } from "./automations/calls.ts";
import { boniWaiting } from "./automations/convert.ts";
import { packageBy, packageNames } from "./automations/packageNames.ts";
import { type PageButton, pageButtons } from "./automations/pages.ts";
import { unpublishedChanges } from "./automations/publish.ts";
import { cancelWaits } from "./automations/runs.ts";
import { PAGE_BY } from "./automations/service.ts";
import { openToAssistant } from "./automations/starts.ts";
import { triggerId } from "./automationTriggers.ts";
import { DataError } from "./data.ts";
import { getPage } from "./pages.ts";
import type { SystemCollections } from "./systemCollections.ts";

const F = SYS.automations;
export const SYS_AUTOMATIONS = F.id;
const L = label("own", "personal", []);
const opt = (id: string, name: string): SelectOption => ({ id, name, label: L });
const field = (id: string, name: string, type: FieldType, more: Partial<FieldDef> = {}) =>
  ({ id, key: id.slice(2), name, type, label: L, ...more }) as FieldDef;
const DAYS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];

/** An hour of «Programada», said as «Se inicia» says it. */
function hourWords(s: { every?: unknown; at?: unknown; day?: unknown }): string {
  const at = typeof s.at === "string" ? s.at : "08:00";
  // As the app says them (i18n `flows.on.*`).
  if (s.every === "hour")
    return at.slice(3) === "00" ? "Cada hora" : `Cada hora a y ${at.slice(3)}`;
  if (s.every === "week") return `Cada ${DAYS[Number(s.day ?? 1)] ?? "lunes"} a las ${at}`;
  return `Cada día a las ${at}`;
}

/**
 * What starts an automation, as «Se inicia» says it (AU-61): by its first trigger's type, kept at
 * save (the draft is never parsed to list it); «—» with none.
 */
const AUTOMATION_TRIGGERS: Readonly<Record<string, string>> = {
  manual: "Disparado por el usuario",
  // F14d (AU-114): «Programada» until it is published; then its hours (`schedule`).
  schedule: "Programada",
  // F18 (AU-118).
  failure: "Falla una automatización",
  // F18 (AU-113, AU-117).
  change: "Cuando cambia una colección",
  upload: "Al subir un archivo",
  // D-127.
  situation: "Cuando empieza o acaba una situación",
};
export const NO_TRIGGER = "—";
/**
 * `schedule`: the published version's «Programada» hours as the store keeps them (`scheduleColumn`), said in
 * words («Cada día a las 08:00 · Cada lunes a las 09:00»).
 */
export function automationTriggerWords(
  type: string | null,
  schedule: string | null = null,
): string {
  if (type === null) return NO_TRIGGER;
  if (type === "schedule" && schedule) {
    const words = hoursWords(schedule);
    if (words) return words;
  }
  // Boni's own triggers (F16 S2c) as their step is named: «El gasto llega al aviso».
  return AUTOMATION_TRIGGERS[type] ?? TRIGGER_NAMES[type] ?? type;
}
function hoursWords(schedule: string): string {
  try {
    const entries = JSON.parse(schedule) as { rules?: unknown[] }[];
    return entries
      .flatMap((e) => (Array.isArray(e?.rules) ? e.rules : []))
      .map((rule) => hourWords((rule ?? {}) as Parameters<typeof hourWords>[0]))
      .join(" · ");
  } catch {
    return "";
  }
}

function typeOf(triggers: SelectOption[], whose: SelectOption[]): TypeDef {
  return {
    id: SYS_AUTOMATIONS,
    key: "flujos",
    // AU-60: the section's name; its key and the ids of its fields are from when they were flows.
    name: "Automatizaciones",
    icon: "⚡",
    // AU-61: six columns.
    fields: [
      field(F.title, "Nombre", "text"),
      field(F.trigger, "Se inicia", "select", { options: triggers }),
      field(F.state, "Estado", "select", {
        options: [
          opt(F.on, "Encendida"),
          opt(F.off, "Apagada"),
          opt(F.unpublished, "Sin publicar"),
        ],
      }),
      field(F.last, "Última ejecución", "datetime"),
      field(F.runs, "Ejecuciones", "number"),
      field(F.by, "De", "select", {
        options: [
          opt(F.user, "Tú"),
          opt(F.boni, "Boni"),
          // AU-221: Boni drew a new version and it waits in «Versiones» over the one he changed.
          opt(F.boniNew, "Boni tiene una versión nueva"),
          ...whose,
        ],
      }),
    ],
    titleField: F.title,
    sensitivity: "personal",
    schemaVersion: 1,
    label: L,
  };
}

/**
 * The collection and its rows (AU-61): the automations, the newest first. Each is read from its row of the store (its
 * name and its trigger kept at save): no draft is parsed but one saved or published since the last time, to know
 * whether it is the version that runs (`unpublishedChanges`).
 */
export function automationsCollection(store: UserStore): { type: TypeDef; rows: Entity[] } {
  const triggers = new Map<string, SelectOption>();
  const whose = new Map<string, SelectOption>();
  const triggerOption = (words: string) => {
    const tid = triggerId(words);
    if (!triggers.has(tid)) triggers.set(tid, opt(tid, words));
    return tid;
  };
  // «Ejecuciones» and «Última ejecución» (AU-61, AU-103): a table the store keeps as each run is kept, never a count.
  const counted = store.journal.automationRunCounts();
  const pressed = pageButtons(store);
  const called = callersOf(store);
  const asked = openToAssistant(store);
  const packages = packageNames(store);
  const automations = store.journal.automations();
  const changed = unpublishedChanges(store, automations);
  const rows: Entity[] = automations.map((a, i) => {
    const runs = counted.get(a.id);
    return {
      id: F.automation + a.id,
      type: SYS_AUTOMATIONS,
      values: {
        [F.title]: a.name,
        // AU-133: the button of the page that starts it, which says more than «Disparado por el usuario».
        [F.trigger]: triggerOption(
          (a.trigger === "manual" &&
            (buttonWords(pressed.get(a.id)) ??
              callerWords(called.get(a.id)) ??
              // AU-142: open to the assistant, when nothing else of his starts it.
              (asked.has(a.id) ? BY_ASSISTANT : undefined))) ||
            automationTriggerWords(a.trigger, a.schedule),
        ),
        // AU-194: «Sin publicar» until its first version; then the switch says it.
        [F.state]: a.published === null ? F.unpublished : a.enabled ? F.on : F.off,
        ...(changed.has(a.id) ? { [F.changes]: true } : {}),
        [F.runs]: runs?.runs ?? 0,
        ...(runs?.last != null ? { [F.last]: new Date(runs.last).toISOString() } : {}),
        // «De: Boni» for Boni's own (AU-221, by its author as `boniOf` reads it), else the user's; one of Boni's
        // with a newer version of Boni's waiting says so.
        // One made from a page says which (AU-133), and one that came in a package, which (AU-145).
        [F.by]: a.by.startsWith(PAGE_BY)
          ? pageOption(store, a.by.slice(PAGE_BY.length), whose)
          : a.by !== BONI_AUTHOR
            ? packageOption(packages, packageBy(a.by), whose)
            : boniWaiting(store, a.id)
              ? F.boniNew
              : F.boni,
      },
      created: i,
      updated: a.updated,
      version: a.rev,
    };
  });
  return { type: typeOf([...triggers.values()], [...whose.values()]), rows };
}

/** «Página «Gastos»», an option of «De» made the first time it is said. */
function pageOption(store: UserStore, page: string, pages: Map<string, SelectOption>): string {
  const id = F.page + page;
  if (!pages.has(id)) pages.set(id, opt(id, `Página «${getPage(store, page)?.title || "—"}»`));
  return id;
}
/** «Paquete «Facturas»», an option of «De» while it is installed; one that is not any more is his, as any other. */
function packageOption(
  names: ReadonlyMap<string, string>,
  pack: string | null,
  whose: Map<string, SelectOption>,
): string {
  const name = pack === null ? undefined : names.get(pack);
  if (name === undefined) return F.user;
  const id = F.page + pack;
  if (!whose.has(id)) whose.set(id, opt(id, `Paquete «${name}»`));
  return id;
}
/** «Botón «Calcular» de «Gastos»», «Control «Mes» de …» or «Al abrir «Gastos»», and how many more; undefined with none. */
function buttonWords(buttons: readonly PageButton[] | undefined): string | undefined {
  const first = buttons?.[0];
  if (!first) return undefined;
  const more = (buttons?.length ?? 0) - 1;
  const page = `«${first.title || "—"}»`;
  const what =
    first.event === "open"
      ? `Al abrir ${page}`
      : `${first.event === "change" ? "Control" : "Botón"} «${first.button}» de ${page}`;
  return `${what}${more ? ` y ${more} más` : ""}`;
}

/** One the assistant may run (AU-142), as «La inician» of its first step says it. */
const BY_ASSISTANT = "El asistente, cuando se lo pides";

/** «La llama «Cerrar el mes»» (AU-116): the automations that call it, when no page starts it. */
function callerWords(names: readonly string[] | undefined): string | undefined {
  if (!names?.length) return undefined;
  const more = names.length - 1;
  return `La llama «${names[0] || "—"}»${more ? ` y ${more} más` : ""}`;
}

/** Boni's collections with «Automatizaciones» among them: made only when asked for, then kept for the request. */
export function withAutomationRows(store: UserStore, base: SystemCollections): SystemCollections {
  let made: { type: TypeDef; rows: Entity[] } | null = null;
  const mine = () => {
    made ??= automationsCollection(store);
    return made;
  };
  return {
    get types() {
      return { ...base.types, [SYS_AUTOMATIONS]: mine().type };
    },
    rows: (t) => (t === SYS_AUTOMATIONS ? mine().rows : base.rows(t)),
    count: (t) => (t === SYS_AUTOMATIONS ? store.journal.automations().length : base.count(t)),
  };
}

/** «Eliminar» a row (AU-62), and its Undo: out of the list and back. */
export function deleteAutomationRow(store: UserStore, row: string, deleted: boolean): void {
  const id = automationRowTarget(row);
  if (!id || !store.journal.automation(id)) throw new DataError("not-found");
  // Boni's own are turned off, never deleted (AU-221).
  if (deleted && boniOf(store, id)) throw new DataError("flow-boni-delete");
  store.journal.setAutomationDeleted(id, deleted);
  if (deleted) cancelWaits(store, id);
}

/**
 * «Eliminadas» (AU-191): the deleted automations as rows of this same collection, the last saved first, each with its
 * name and the «Estado» it comes back with (deleting turned it off: «Apagada», or «Sin publicar» if it never was).
 * The collection's `GET …/rows?deleted=1` reads them; «Recuperar» is the automation's own `restore`. Made from the
 * store's rows, never a draft parsed: 200 of them are one query (A-15).
 */
export function deletedAutomationRows(store: UserStore): Entity[] {
  return store.journal.deletedAutomations().map((a, i) => ({
    id: F.automation + a.id,
    type: SYS_AUTOMATIONS,
    values: {
      [F.title]: a.name,
      [F.state]: a.published === null ? F.unpublished : F.off,
      [F.by]: F.user,
    },
    created: i,
    updated: a.updated,
    version: 0,
  }));
}
