/**
 * «Mostrar en un bloque» (docs/automatizaciones.md §5.11, AU-134, phase F17): a step that puts what reaches it in a block of
 * a page of the owner's, as that block takes it: a chart, a number, a table or a text. The page and the block are fixed
 * in the step, by their ids, so the page and the map know which automation touches which block (AU-132) and renaming
 * either breaks nothing (AU-130). It saves nothing in a collection and changes nothing of the page: a result is kept
 * beside it, and painted by code as plain values (A-01). In a test nothing is shown: the step keeps what it would show.
 */
import { join, type Label, type Labeled } from "@boni/entities";
import { SHOWN_LIMITS, type ShownAs, type ShownCell, type ShownContent } from "@boni/views";
import type { Automation, Step } from "./format.ts";
import type { ControlsPort, HeldValue } from "./pageControls.ts";
import { asPlainText, cut, PeopleFault } from "./people.ts";
import type { Cell, Row } from "./rows.ts";

export const PAGE_SHOW_TYPE = "pageShow";
/** «Actuar en una página» (§5.10): the category of the steps that act on a page. */
export const PAGE_CATEGORY = "page";

/**
 * «La pueden iniciar» of «Disparado por el usuario» (AU-111): a closed list fixed in the step, `page` the buttons of his
 * pages, `automation` his other automations (calls.ts, AU-112), `assistant` the assistant when he asks for it (starts.ts,
 * AU-142). Without it only he does, from Boni.
 */
export const START_FROM = "startFrom";
export const STARTS_FROM = ["page", "automation", "assistant"] as const;

/**
 * Its parameters by key: the page and the block, by id; as what the block takes it (`as`, written with the block, never
 * asked); «Texto» for a text; and the fields a chart or a number draws, the first text and the first number when unset.
 */
export const SHOW_PARAMS = {
  page: "page",
  block: "block",
  as: "as",
  text: "text",
  label: "label",
  value: "value",
} as const;

/** A block an automation may show something in, and as what. */
export interface PageTarget {
  id: string;
  as: ShownAs;
}

/** What one step shows, with the label of all it was made of. */
export interface BlockShow {
  step: string;
  page: string;
  block: string;
  content: ShownContent;
  label: Label;
  /** What the controls of that page held as the run read them: the result is of those too. */
  held?: Record<string, HeldValue>;
  /** What the run put in controls of that page: a control it started with is compared with this from then on. */
  put?: Record<string, HeldValue>;
}

/** What a «Mostrar en un bloque» did in its run: shown or, in a test, what it would show. */
export type ShowRecord = Omit<BlockShow, "step"> & { shown: boolean };

/** How the step reaches the owner's pages: the server's; a test's recorder. Without one the step does not run. */
export interface PagesPort {
  /** The blocks of a page that take a result, as the page is now; undefined: no such page. */
  blocks(page: string): readonly PageTarget[] | undefined;
  /** Keeps a result in its block, over the one it had. Never called in a test. False: the block is no longer there. */
  show(show: BlockShow): boolean | Promise<boolean>;
  /** Its controls, for «Leer valores» and «Poner valor» (pageControls.ts). */
  controls?: ControlsPort;
}

/** The page and the block a step names, when it names both. */
export function targetOf(step: Step): { page: string; block: string } | null {
  if (step.type !== PAGE_SHOW_TYPE) return null;
  const { page, block } = step.params;
  return typeof page === "string" && page && typeof block === "string" && block
    ? { page, block }
    : null;
}

/** The trigger a page's button starts an automation by (AU-111): a «Disparado por el usuario» open to pages. */
export const pageTrigger = (a: Pick<Automation, "steps">): Step | undefined =>
  a.steps.find((s) => {
    const from = s.type === "manual" ? s.params[START_FROM] : undefined;
    return Array.isArray(from) && from.includes("page");
  });

const named = (step: Step, key: string): string | undefined => {
  const v = step.params[key];
  return typeof v === "string" && v ? v : undefined;
};

/** A number, or an amount's; undefined for anything else. */
function numberOf(v: Cell | undefined): { value: number; unit?: string } | undefined {
  if (typeof v === "number" && Number.isFinite(v)) return { value: v };
  if (v && typeof v === "object" && !Array.isArray(v)) {
    const { amount, currency } = v as { amount?: Cell; currency?: Cell };
    if (typeof amount === "number" && Number.isFinite(amount))
      return { value: amount, ...(typeof currency === "string" ? { unit: currency } : {}) };
  }
  return undefined;
}

const cellOf = (v: Cell | undefined): ShownCell => {
  if (v === undefined || v === null) return null;
  if (typeof v === "number" || typeof v === "boolean") return v;
  if (Array.isArray(v)) return cut(v.map(asPlainText).join(", "), SHOWN_LIMITS.cell);
  return cut(asPlainText(v), SHOWN_LIMITS.cell);
};

/** The first field, in the rows' order, that holds in some row what `is` takes, the field `but` aside. */
function firstField(
  rows: readonly Row[],
  is: (v: Cell | undefined) => boolean,
  but?: string,
): string | undefined {
  for (const r of rows)
    for (const [k, v] of Object.entries(r.json)) if (k !== but && is(v)) return k;
  return undefined;
}

const noNumber = (value: string | undefined) =>
  new PeopleFault("no number reaches «Mostrar en un bloque»", {
    code: "show.noNumber",
    param: SHOW_PARAMS.value,
    ...(value ? { detail: { field: value } } : {}),
  });

/**
 * What a step shows of the rows that reach it, and the label of all of it. `text` is «Texto» resolved, for a block that
 * takes a text. No row: an empty chart or table, a number with none, no text. Rows with no number for a number or a
 * chart, or with nothing to name a chart's points by, fail the step: never a chart that would look right.
 */
export function shownOf(
  step: Step,
  as: ShownAs,
  all: readonly Row[],
  text: Labeled<Cell> | null,
  own: Label,
): { content: ShownContent; label: Label } {
  if (as === "text")
    return {
      content: {
        as,
        text: text ? cut(asPlainText(text.value), SHOWN_LIMITS.text) : "",
      },
      label: text?.label ?? own,
    };
  const rows = all.slice(0, SHOWN_LIMITS.rows);
  const label = join(own, ...rows.flatMap(labelsOf));
  // More rows than are shown is said, never cut in silence.
  const came = all.length > rows.length ? { came: all.length } : {};
  /** The field a value came from, with the currency when all its amounts share one. */
  const field = (key: string) => {
    const units = new Set(rows.flatMap((r) => numberOf(r.json[key])?.unit ?? []));
    return { key, ...(units.size === 1 ? { unit: [...units][0] as string } : {}) };
  };
  if (as === "table") {
    const keys = [...new Set(rows.flatMap((r) => Object.keys(r.json)))].slice(
      0,
      SHOWN_LIMITS.columns,
    );
    return {
      content: {
        as,
        columns: keys.map(field),
        rows: rows.map((r) => keys.map((k) => cellOf(numberOf(r.json[k])?.value ?? r.json[k]))),
        ...came,
      },
      label,
    };
  }
  const chosen = named(step, SHOW_PARAMS.value);
  const by = as === "chart" ? named(step, SHOW_PARAMS.label) : undefined;
  const value = chosen ?? firstField(rows, (v) => numberOf(v) !== undefined, by);
  if (as === "number") {
    const first = rows[0];
    if (!first) return { content: { as, value: null }, label };
    const n = value === undefined ? undefined : numberOf(first.json[value]);
    if (value === undefined || !n) throw noNumber(chosen);
    return { content: { as, value: n.value, of: field(value) }, label };
  }
  if (!rows.length) return { content: { as, points: [] }, label };
  const name = by ?? firstField(rows, (v) => typeof v === "string" && v !== "", value);
  if (value === undefined) throw noNumber(undefined);
  if (name === undefined)
    throw new PeopleFault("nothing names the points of the chart", {
      code: "show.noLabel",
      param: SHOW_PARAMS.label,
    });
  const points = rows.flatMap((r) => {
    const n = numberOf(r.json[value]);
    if (!n) return [];
    const l = cellOf(r.json[name]);
    return [{ label: typeof l === "boolean" ? String(l) : l, value: n.value }];
  });
  if (!points.length) throw noNumber(value);
  return { content: { as, points, label: field(name), value: field(value), ...came }, label };
}

const labelsOf = (r: Row): Label[] => [
  r.label,
  ...Object.values(r.fields ?? {}).map((f) => f.label),
];
