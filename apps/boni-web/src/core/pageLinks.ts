/**
 * The pages and the automations as the app holds them (docs/automatizaciones.md §5.11, phase F17), as data: which
 * automations a page's button may start and which buttons name each (`GET automations/pages`, AU-116, AU-131), and what
 * the automations showed in a page's blocks (`GET /api/pages/:id/shown`, AU-134), read as the server sends them. How they
 * are said is automations/pageWords.ts's. A server from before F17 has neither: `null`, and nothing of it is offered.
 */
import type { BlockShown, ShownCell, ShownContent, ShownField } from "@boni/views";
import { type CatalogueFlow, SHOWN_LIMITS } from "@boni/views";

/** An automation a page's button may start, as its panel offers it. */
export interface Startable {
  id: string;
  name: string;
  enabled: boolean;
  /** «Campos que pide». */
  inputs: { key: string; name: string; type: string }[];
  /** The blocks its published version shows something in (AU-132). */
  shows: { page: string; block: string }[];
}
/** A page's button that names an automation (AU-116). */
export interface PageButton {
  page: string;
  title: string;
  block: string;
  button: string;
}
export interface PageLinks {
  startable: Startable[];
  /** By the automation's id. */
  buttons: Record<string, PageButton[]>;
}
/** A page's results and the names of the automations that gave them, by id (none: it was deleted). */
export interface PageShown {
  shown: BlockShown[];
  names: Record<string, string>;
}

const isObj = (x: unknown): x is Record<string, unknown> =>
  typeof x === "object" && x !== null && !Array.isArray(x);
const list = (x: unknown): Record<string, unknown>[] => (Array.isArray(x) ? x.filter(isObj) : []);
const text = (x: unknown): string => (typeof x === "string" ? x : "");

export function pageButtonOf(x: unknown): PageButton | null {
  if (!isObj(x) || typeof x.page !== "string" || typeof x.block !== "string") return null;
  return { page: x.page, title: text(x.title), block: x.block, button: text(x.button) };
}

/** What `GET automations/pages` answers. */
export function pageLinksOf(x: unknown): PageLinks {
  const o = isObj(x) ? x : {};
  return {
    startable: list(o.startable).flatMap((a) =>
      typeof a.id === "string"
        ? [
            {
              id: a.id,
              name: text(a.name),
              enabled: a.enabled !== false,
              inputs: list(a.inputs).flatMap((i) =>
                typeof i.key === "string"
                  ? [{ key: i.key, name: text(i.name) || i.key, type: text(i.type) || "text" }]
                  : [],
              ),
              shows: list(a.shows).flatMap((s) =>
                typeof s.page === "string" && typeof s.block === "string"
                  ? [{ page: s.page, block: s.block }]
                  : [],
              ),
            },
          ]
        : [],
    ),
    buttons: Object.fromEntries(
      Object.entries(isObj(o.buttons) ? o.buttons : {}).map(([id, b]) => [
        id,
        (Array.isArray(b) ? b : []).flatMap((x) => pageButtonOf(x) ?? []),
      ]),
    ),
  };
}

const cellOf = (v: unknown): ShownCell =>
  typeof v === "string" || typeof v === "number" || typeof v === "boolean" ? v : null;
function fieldOf(x: unknown): ShownField | undefined {
  if (!isObj(x) || typeof x.key !== "string") return undefined;
  const words = ["name", "type", "measure", "unit"] as const;
  return {
    key: x.key,
    ...Object.fromEntries(words.flatMap((k) => (typeof x[k] === "string" ? [[k, x[k]]] : []))),
  };
}
const cameOf = (x: Record<string, unknown>) => (typeof x.came === "number" ? { came: x.came } : {});
/** A result as the server sent it; null for one that does not read as any of the four. */
function contentOf(x: unknown): ShownContent | null {
  if (!isObj(x)) return null;
  if (x.as === "text")
    return { as: "text", text: [...text(x.text)].slice(0, SHOWN_LIMITS.text).join("") };
  if (x.as === "number") {
    const of = fieldOf(x.of);
    return { as: "number", value: typeof x.value === "number" ? x.value : null, ...(of && { of }) };
  }
  if (x.as === "table")
    return {
      as: "table",
      columns: list(x.columns).flatMap((c) => fieldOf(c) ?? []),
      rows: (Array.isArray(x.rows) ? x.rows : [])
        .slice(0, SHOWN_LIMITS.rows)
        .flatMap((r) => (Array.isArray(r) ? [r.map(cellOf)] : [])),
      ...cameOf(x),
    };
  if (x.as !== "chart") return null;
  const [label, value] = [fieldOf(x.label), fieldOf(x.value)];
  return {
    as: "chart",
    points: list(x.points)
      .slice(0, SHOWN_LIMITS.rows)
      .flatMap((p) => {
        const l = cellOf(p.label);
        return typeof p.value === "number"
          ? [{ label: typeof l === "boolean" ? String(l) : l, value: p.value }]
          : [];
      }),
    ...(label && { label }),
    ...(value && { value }),
    ...cameOf(x),
  };
}

/** What `GET /api/pages/:id/shown` answers. */
export function pageShownOf(x: unknown): PageShown {
  const o = isObj(x) ? x : {};
  return {
    shown: list(o.shown).flatMap((s): BlockShown[] => {
      const content = contentOf(s.content);
      if (!content || typeof s.block !== "string" || typeof s.at !== "number") return [];
      return [
        {
          block: s.block,
          content,
          at: s.at,
          automation: text(s.automation),
          run: text(s.run),
          ...(isObj(s.values) ? { values: s.values as Record<string, string | number> } : {}),
        },
      ];
    }),
    names: Object.fromEntries(
      Object.entries(isObj(o.names) ? o.names : {}).map(([id, n]) => [id, text(n)]),
    ),
  };
}

/**
 * What a button's «Automatización» lists: the automations open to pages, then the flows of before; a converted flow
 * keeps its id and is listed once, as the automation it is.
 */
export function buttonStarts(
  flows: readonly CatalogueFlow[],
  links: PageLinks | null,
): CatalogueFlow[] {
  const mine = (links?.startable ?? []).map((a) => ({
    value: a.id,
    label: a.name,
    inputs: a.inputs.map((i) => i.key),
    names: Object.fromEntries(a.inputs.map((i) => [i.key, i.name])),
  }));
  const taken = new Set(mine.map((a) => a.value));
  return [...mine, ...flows.filter((f) => !taken.has(String(f.value)))];
}

/** The blocks of `page` that the automation of a button shows something in (AU-132, «Actúa sobre»), each once. */
export const actsOn = (links: PageLinks | null, automation: string, page: string): string[] => [
  ...new Set(
    (links?.startable.find((a) => a.id === automation)?.shows ?? [])
      .filter((s) => s.page === page)
      .map((s) => s.block),
  ),
];
