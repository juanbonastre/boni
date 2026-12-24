/**
 * What an automation shows in a block of a page («Mostrar en un bloque», docs/automatizaciones.md AU-134): which blocks
 * may take it and as what, what it holds, and the name each block of a page is called by where it is chosen (AU-130). A
 * result is kept beside the page, never in it: the block stays as the person made it, and goes back to its own data
 * when the result is put away.
 */
import type { PageBlock } from "./page.ts";
import { feedOf } from "./pageFeeds.ts";

/** As what a block takes a result: a chart (a bar list too), one number, a table or a text. */
export const SHOWN_AS = ["chart", "number", "table", "text"] as const;
export type ShownAs = (typeof SHOWN_AS)[number];

const AS: Readonly<Partial<Record<PageBlock["type"], ShownAs>>> = {
  graph: "chart",
  bars: "chart",
  number: "number",
  database: "table",
  text: "text",
  callout: "text",
};
/** As what this block takes a result, or null: a button, a control, a heading and the rest take none. */
export const shownAs = (b: Pick<PageBlock, "type">): ShownAs | null => AS[b.type] ?? null;
/** As what a step may show something in it: none in one that takes its data from an automation (AU-135). */
export const takesResult = (b: PageBlock): ShownAs | null => (feedOf(b) ? null : shownAs(b));

/** What a result is held to: the rows of a chart or a table, a table's columns, a text's and a cell's characters. */
export const SHOWN_LIMITS = { rows: 200, columns: 12, text: 5000, cell: 500 } as const;

export type ShownCell = string | number | boolean | null;
/** The field a value came from: the server adds its name and its type when it knows them, for the app to say it. */
export interface ShownField {
  key: string;
  name?: string;
  type?: string;
  /** A measure's result: which measure of that field it is (`sum`, `count`…). */
  measure?: string;
  /** The currency its amounts share. */
  unit?: string;
}
/** A result as it is kept and painted: plain values and plain text, never HTML, Markdown or a link (A-01). */
export type ShownContent =
  /** Each row a point: `label` null where the row has nothing there. */
  | {
      as: "chart";
      points: { label: string | number | null; value: number }[];
      /** The fields drawn, «Etiqueta» and «Valor»: absent with no row. */
      label?: ShownField;
      value?: ShownField;
      /** How many rows came, when they are more than what is shown (`SHOWN_LIMITS`). */
      came?: number;
    }
  /** `value` null: no row came. */
  | { as: "number"; value: number | null; of?: ShownField }
  | { as: "table"; columns: ShownField[]; rows: ShownCell[][]; came?: number }
  | { as: "text"; text: string };

/** A block's result as the app receives it: what it holds, when, and which automation and run gave it. */
export interface BlockShown {
  block: string;
  content: ShownContent;
  /** Epoch ms. */
  at: number;
  automation: string;
  run: string;
  /** What the controls its button passes held when it started the run, "" for nothing: absent when no button did. */
  values?: Record<string, string | number>;
}

/** How long a block's name taken from its words is. */
const NAME_MAX = 60;

/** The words a block is known by: its title, its label, its control's name, or the start of what it says. */
function ownWords(b: PageBlock): string {
  const o = b as { title?: unknown; label?: unknown; name?: unknown; text?: unknown };
  const said = [o.title, o.label, o.name, o.text].find((x) => typeof x === "string" && x.trim());
  if (typeof said !== "string") return "";
  const line = (said.trim().split("\n")[0] ?? "").trim();
  const points = [...line];
  return points.length <= NAME_MAX ? line : `${points.slice(0, NAME_MAX - 1).join("")}…`;
}

/**
 * The name of each block of a page, by its id, each once in the page (AU-130): its own words or, with none, its kind's
 * (`kindWords`); a second one with the same is «Texto 2». A name is only what is shown: what is saved names a block by its
 * id, so renaming one or moving it breaks nothing.
 */
export function blockNames(
  blocks: readonly PageBlock[],
  kindWords: (b: PageBlock) => string,
): Record<string, string> {
  const taken = new Set<string>();
  const out: Record<string, string> = {};
  for (const b of blocks) {
    const base = ownWords(b) || kindWords(b);
    let name = base;
    for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${base} ${n}`;
    taken.add(name.toLowerCase());
    out[b.id] = name;
  }
  return out;
}

/**
 * Whether the controls its button passed hold now something else than when it was pressed (`BlockShown.values`, "" for
 * one that held nothing). A control the button does not pass changes nothing of the result.
 */
export function shownIsOld(
  shown: Pick<BlockShown, "values">,
  held: Readonly<Record<string, string | number>>,
): boolean {
  if (!shown.values) return false;
  return Object.entries(shown.values).some(([k, v]) => (held[k] ?? "") !== v);
}
