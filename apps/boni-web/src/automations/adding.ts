/**
 * What the panel «Añadir un paso» lists (docs/automatizaciones.md AU-69), as data: the component paints it and
 * decides nothing. It is made from the catalogue alone: a category is there when the catalogue has a step of it, so
 * a later phase's category appears with its first step and nothing here changes.
 */
import {
  AGENT_TYPE,
  AI_CATEGORY,
  BATCH_TYPE,
  CALL_TYPE,
  CATALOGUE,
  type Category,
  CHANGE_TYPE,
  CODE_TYPE,
  FAILURE_TYPE,
  PAGE_ACTS,
  PAGE_CATEGORY,
  PAGE_OPEN_TYPE,
  PAGE_SHOW_TYPE,
  PEOPLE_CATEGORY,
  PEOPLE_TYPES,
  READER_TYPES,
  RETURN_TYPE,
  type StepTypeSpec,
  specOf,
  templateTypes,
  UPLOAD_TYPE,
  WAIT_TYPE,
} from "@boni/automations";
import type { PageLinks } from "../core/pageLinks.ts";
import type { PackedTemplate } from "./packages.ts";
import { templateEntries, templateOf } from "./templates.ts";

/**
 * The panel's categories in its order, by the catalogue's: said by what one wants to do through `KEY.category`
 * (words.ts). F14b's three: «Leer o escribir en una colección» (`data`), «Transformar filas» (`transform`) and
 * «Decidir el camino» (`logic`); and F15's «Usar IA» (`ai`, the «Agente», AU-50, and the four that read a text, AU-57) and «Preguntar o avisar» (`people`:
 * «Preguntar», «Avisar» and «Responder», AU-125, AU-201, AU-202); and F17's «Actuar en una página» (`page`: «Mostrar en
 * un bloque», «Leer valores» and «Poner valor», AU-134), only with a server that has them (`without`). The triggers (`trigger`) are no
 * category of the list: they are what an empty canvas asks («Disparador») and what «Añadir otro disparador» opens.
 */
export const PANEL_CATEGORIES = [
  "data",
  "transform",
  "logic",
  AI_CATEGORY,
  PEOPLE_CATEGORY,
  PAGE_CATEGORY,
] as const satisfies readonly (
  | Category
  | typeof AI_CATEGORY
  | typeof PEOPLE_CATEGORY
  | typeof PAGE_CATEGORY
)[];

/**
 * The step types listed as one entry per action, each said as a phrase («Buscar filas», «Crear una fila»): the
 * design names «Colección» and no other. Any other type is one entry, and its action is chosen in the step's view.
 */
export const ACTIONS_AS_ENTRIES: readonly string[] = ["collection"];

/** One thing to choose: a step type, one action of a type of `ACTIONS_AS_ENTRIES`, or a template (templates.ts). */
export interface PanelEntry {
  type: string;
  action?: string;
  /** One an installed package brought (packages.ts, AU-145). */
  packed?: PackedTemplate;
}

/** What the panel shows with no search: the triggers alone, or the categories and then «Añadir otro disparador». */
export type PanelList =
  /** `templates`: only on an empty canvas, under the triggers (AU-146); `packed`: those of his packages, after them. */
  | { kind: "triggers"; entries: PanelEntry[]; templates: PanelEntry[]; packed?: PanelEntry[] }
  | {
      kind: "steps";
      sections: { category: (typeof PANEL_CATEGORIES)[number]; entries: PanelEntry[] }[];
      /** Always last (AU-69). */
      anotherTrigger: true;
    };

/**
 * `empty`: the canvas has no step, so the panel asks how it starts and lists the triggers. `triggers`: the owner chose
 * «Añadir otro disparador». Otherwise the categories, each with its entries in the catalogue's order; every step
 * type is in exactly one.
 */
export function panelList(
  showing: "empty" | "triggers" | "steps",
  /** The types the server does not have (`missingTypes`): a step of them could not be published. */
  without: readonly string[] = [],
  packed: readonly PanelEntry[] = [],
): PanelList {
  const has = (e: PanelEntry) => !without.includes(e.type);
  if (showing !== "steps")
    return {
      kind: "triggers",
      entries: entriesOf("trigger").filter(has),
      templates: showing === "empty" ? templateEntries(without) : [],
      ...(showing === "empty" && packed.length ? { packed: [...packed] } : {}),
    };
  return {
    kind: "steps",
    sections: PANEL_CATEGORIES.map((category) => ({
      category,
      entries: entriesOf(category).filter(has),
    })).filter((s) => s.entries.length > 0),
    anotherTrigger: true,
  };
}

/**
 * The types the engine runs that are not in `CATALOGUE` yet (code.ts says why), each at the end of its category:
 * «Código» under «Transformar» (AU-30), the «Agente» (AU-50) and the four that read a text (AU-57) under «Usar IA»,
 * the three that talk to the owner under
 * «Preguntar o avisar» (AU-69), the ones that work with a page (AU-134, AU-139), the four of calls.ts under «Decidir el
 * camino» (AU-112, AU-119) and the triggers «Falla una automatización» (AU-118), «Cuando cambia una colección» (AU-113)
 * and «Al subir un archivo» (AU-117).
 */
export const BESIDE_CATALOGUE: readonly StepTypeSpec[] = [
  CODE_TYPE,
  AGENT_TYPE,
  ...Object.keys(READER_TYPES),
  ...PEOPLE_TYPES,
  ...Object.keys(PAGE_ACTS),
  WAIT_TYPE,
  BATCH_TYPE,
  CALL_TYPE,
  RETURN_TYPE,
  CHANGE_TYPE,
  UPLOAD_TYPE,
  FAILURE_TYPE,
].map((type) => specOf(type) as StepTypeSpec);

const entriesOf = (category: (typeof PANEL_CATEGORIES)[number] | "trigger"): PanelEntry[] =>
  [...CATALOGUE, ...BESIDE_CATALOGUE].filter((t) => t.category === category).flatMap(entriesOfType);
const entriesOfType = (spec: StepTypeSpec): PanelEntry[] =>
  ACTIONS_AS_ENTRIES.includes(spec.type)
    ? spec.actions.map((a) => ({ type: spec.type, action: a.key }))
    : [{ type: spec.type }];

/** The types of calls.ts (F18): a server has all of them or none. */
const CALLS: readonly string[] = [WAIT_TYPE, BATCH_TYPE, CALL_TYPE, RETURN_TYPE, FAILURE_TYPE];
/**
 * The steps that work with a page (F17) or with other automations (F18) that the server does not have: each came with a
 * version of it.
 */
export const missingTypes = (links: PageLinks | null): readonly string[] => [
  ...Object.keys(PAGE_ACTS).filter((type) =>
    type === PAGE_SHOW_TYPE
      ? !links
      : type === PAGE_OPEN_TYPE
        ? !links?.knows.includes("open")
        : !links?.events,
  ),
  ...(links?.callable ? [] : CALLS),
  ...(links?.knows.includes("changes") ? [] : [CHANGE_TYPE, UPLOAD_TYPE]),
];

/** Everything the panel lists, in its order: what the arrows go through and the search looks in. */
export const entriesIn = (list: PanelList): PanelEntry[] =>
  list.kind === "triggers"
    ? [...list.entries, ...list.templates, ...(list.packed ?? [])]
    : list.sections.flatMap((s) => s.entries);

/** The step types an entry adds: a template's, all of them. */
export const typesIn = (e: PanelEntry): string[] => {
  if (e.packed) return e.packed.doc.steps.map((s) => s.type);
  const template = templateOf(e);
  return template ? templateTypes(template) : [e.type];
};

/** A word as the search compares it: lower case, with no accents. */
export const folded = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

/**
 * The search (AU-69): over every category at once, and over the triggers when the panel lists them, by a step's
 * name and its actions' names as `say` words them, ignoring case and accents. An entry is found once: a type whose
 * name matches gives its entries; an action whose name matches gives that entry. Empty: «Nada con «…»».
 */
export function searchPanel(
  query: string,
  showing: "empty" | "triggers" | "steps",
  say: (entry: PanelEntry) => string[],
  without: readonly string[] = [],
  packed: readonly PanelEntry[] = [],
): PanelEntry[] {
  const q = folded(query);
  const list = panelList(showing, without, packed);
  const all = entriesIn(list);
  if (!q) return all;
  return all.filter((e) => say(e).some((name) => folded(name).includes(q)));
}
