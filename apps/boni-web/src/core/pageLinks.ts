/**
 * The pages and the automations as the app holds them (docs/automatizaciones.md §5.11, phase F17), as data: which
 * automations a page's button may start and which buttons name each (`GET automations/pages`, AU-116, AU-131), and what
 * the automations showed in a page's blocks (`GET /api/pages/:id/shown`, AU-134), read as the server sends them. How they
 * are said is automations/pageWords.ts's. A server from before F17 has neither: `null`, and nothing of it is offered.
 */
import { ROW_FIELD } from "@boni/automations";
import type { BlockShown, ShownCell, ShownContent, ShownField } from "@boni/views";
import {
  type CatalogueAutomation,
  PAGE_EVENTS,
  type PageEventKind,
  SHOWN_LIMITS,
} from "@boni/views";

/** A field an automation asks for. */
export interface StartInput {
  key: string;
  name: string;
  type: string;
  collection?: string;
}
/** An automation a page's button may start, as its panel offers it. */
export interface Startable {
  id: string;
  name: string;
  enabled: boolean;
  /** «Campos que pide»; `collection`: which one's rows the field takes (AU-138). */
  inputs: StartInput[];
  /** The blocks its published version shows something in (AU-132). */
  shows: { page: string; block: string }[];
  /** The controls it puts a value in. */
  sets: { page: string; block: string }[];
  /** What it does that a page starts by itself only with his word: `writes`, `ai`, `tells`. */
  does: string[];
  /** It only reads: a block may take its data from it (AU-135). */
  feeds: boolean;
  /** Its trigger open to pages, which a table's row starts it by (AU-138); "" from a server before it. */
  trigger: string;
}
/** What a page starts an automation with (AU-116): a button, or with `event` a control he changes or its opening. */
export interface PageButton {
  page: string;
  title: string;
  block: string;
  /** The button's label, or the control's name; "" when the page starts it as it opens. */
  button: string;
  event?: PageEventKind;
}
/** A published automation, as another may call it (AU-112, AU-116; apps/server/src/automations/calls.ts). */
export interface Callable {
  id: string;
  name: string;
  enabled: boolean;
  /** Its «La pueden iniciar» lets other automations. */
  open: boolean;
  /** «Campos que pide». */
  fields: { key: string; name: string; type: string; collection?: string }[];
  /** The automations it calls, by id. */
  calls: string[];
}
export interface PageLinks {
  startable: Startable[];
  /** By the automation's id. */
  buttons: Record<string, PageButton[]>;
  /** Whether the server knows what a page starts by itself, and the steps that work with its controls. */
  events: boolean;
  /** Every automation that runs; null from a server that has none of the steps of calls.ts (F18). */
  callable: Callable[] | null;
  /** His situations (D-127); null from a server without them. */
  situations: { id: string; name: string }[] | null;
  /** What else the server knows, by its key (`rows`, `feeds`, `open`, `names`): nothing of the rest is offered. */
  knows: readonly string[];
  /** The blocks that take their data from each automation, by its id (AU-135). */
  feeds: Record<string, { page: string; title: string; block: string }[]>;
}
/** Why a fed block got nothing now; `detail`: the field, or the step that failed. */
export interface FeedProblem {
  block: string;
  error: string;
  detail?: string;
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
const words = (x: unknown): string[] =>
  Array.isArray(x) ? x.filter((w): w is string => typeof w === "string") : [];

export function pageButtonOf(x: unknown): PageButton | null {
  if (!isObj(x) || typeof x.page !== "string" || typeof x.block !== "string") return null;
  const event = PAGE_EVENTS.find((e) => e === x.event);
  return {
    page: x.page,
    title: text(x.title),
    block: x.block,
    button: text(x.button),
    ...(event && { event }),
  };
}
const blocksOf = (x: unknown) =>
  list(x).flatMap((s) =>
    typeof s.page === "string" && typeof s.block === "string"
      ? [{ page: s.page, block: s.block }]
      : [],
  );

const askedOf = (x: unknown) =>
  list(x).flatMap((i) =>
    typeof i.key === "string"
      ? [
          {
            key: i.key,
            name: text(i.name) || i.key,
            type: text(i.type) || "text",
            ...(typeof i.collection === "string" ? { collection: i.collection } : {}),
          },
        ]
      : [],
  );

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
              inputs: askedOf(a.inputs),
              shows: blocksOf(a.shows),
              sets: blocksOf(a.sets),
              does: words(a.does),
              feeds: a.feeds === true,
              trigger: text(a.trigger),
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
    events: o.events === true,
    callable: Array.isArray(o.callable)
      ? list(o.callable).flatMap((a) =>
          typeof a.id === "string"
            ? [
                {
                  id: a.id,
                  name: text(a.name),
                  enabled: a.enabled !== false,
                  open: a.open === true,
                  fields: askedOf(a.fields),
                  calls: (Array.isArray(a.calls) ? a.calls : []).filter(
                    (c) => typeof c === "string",
                  ),
                },
              ]
            : [],
        )
      : null,
    situations: Array.isArray(o.situations)
      ? list(o.situations).flatMap((s) =>
          typeof s.id === "string" ? [{ id: s.id, name: text(s.name) }] : [],
        )
      : null,
    knows: words(o.knows),
    feeds: Object.fromEntries(
      Object.entries(isObj(o.feeds) ? o.feeds : {}).map(([id, at]) => [
        id,
        list(at).flatMap((b) =>
          typeof b.page === "string" && typeof b.block === "string"
            ? [{ page: b.page, title: text(b.title), block: b.block }]
            : [],
        ),
      ]),
    ),
  };
}

/** What `POST /api/pages/:id/feed` answers: the page's results, and why each block it could not feed has none. */
export const pageFedOf = (x: unknown): PageShown & { problems: FeedProblem[] } => ({
  ...pageShownOf(x),
  problems: list(isObj(x) ? x.problems : []).flatMap((p) =>
    typeof p.block === "string" && typeof p.error === "string"
      ? [
          {
            block: p.block,
            error: p.error,
            ...(typeof p.detail === "string" ? { detail: p.detail } : {}),
          },
        ]
      : [],
  ),
});

const cellOf = (v: unknown): ShownCell =>
  typeof v === "string" || typeof v === "number" || typeof v === "boolean" ? v : null;
function fieldOf(x: unknown): ShownField | undefined {
  if (!isObj(x) || typeof x.key !== "string") return undefined;
  const said = ["name", "type", "measure", "unit"] as const;
  return {
    key: x.key,
    ...Object.fromEntries(said.flatMap((k) => (typeof x[k] === "string" ? [[k, x[k]]] : []))),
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

/** What a button's «Automatización» lists: the automations open to pages. */
export const buttonStarts = (links: PageLinks): CatalogueAutomation[] =>
  links.startable.map((a) => ({
    value: a.id,
    label: a.name,
    inputs: a.inputs.map((i) => i.key),
    names: Object.fromEntries(a.inputs.map((i) => [i.key, i.name])),
  }));

/** The blocks of `page` an automation shows something in, and the controls it changes («Actúa sobre», AU-132), each once. */
export const actsOn = (links: PageLinks | null, automation: string, page: string): string[] => {
  const a = links?.startable.find((x) => x.id === automation);
  return [
    ...new Set(
      [...(a?.shows ?? []), ...(a?.sets ?? [])].filter((s) => s.page === page).map((s) => s.block),
    ),
  ];
};

/** The automations a row of `collection` (its key) starts: the ones that ask for a row of it, with the field it goes in. */
export const rowStarts = (
  links: PageLinks | null,
  collection: string,
): { automation: Startable; field: StartInput }[] =>
  !links?.knows.includes("rows")
    ? []
    : links.startable.flatMap((automation) => {
        const field = automation.inputs.find(
          (i) => i.type === ROW_FIELD && i.collection === collection,
        );
        return field && automation.trigger ? [{ automation, field }] : [];
      });
