/**
 * A Markdown table in a text block (GitHub's, as most notes write it): its lines read as rows of cells, to paint it as
 * a table while the caret is elsewhere (components/TextRun.tsx, problem 272). The text stays the block's, byte for byte
 * (D-66): this only reads it, and says where each cell is in it, so a click puts the caret there. Nothing here knows
 * the screen.
 */

/** A cell: what it says (its `\|` a bar) and where its words start and end in the block's text. */
export interface Cell {
  text: string;
  from: number;
  to: number;
}
export interface MdTable {
  /** The paragraph's lines before the table's first, as they are written. */
  before: string;
  align: ("left" | "center" | "right" | null)[];
  head: Cell[];
  rows: Cell[][];
  /** The most cells a row has: one with more than the head keeps them all. */
  width: number;
}

const DASHES = /^ {0,3}\|?[ \t]*:?-+:?[ \t]*(\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/;

/** The cells of a line that starts at `from` in the text: split at its bars, but for the escaped ones. */
function cellsOf(line: string, from: number): Cell[] {
  const cuts: number[] = [];
  for (let i = 0; i < line.length; i++) {
    if (line[i] === "\\") i++;
    else if (line[i] === "|") cuts.push(i);
  }
  const edges = [-1, ...cuts, line.length];
  // The bars that open and close the line hold no cell outside them.
  if (cuts.length && !line.slice(0, cuts[0]).trim()) edges.shift();
  if (cuts.length && !line.slice((cuts.at(-1) as number) + 1).trim()) edges.pop();
  const out: Cell[] = [];
  for (let k = 0; k + 1 < edges.length; k++) {
    const start = (edges[k] as number) + 1;
    const raw = line.slice(start, edges[k + 1]);
    const words = raw.trim();
    const lead = words ? raw.length - raw.trimStart().length : Math.min(1, raw.length);
    const at = from + start + lead;
    out.push({ text: words.replace(/\\\|/g, "|"), from: at, to: at + words.length });
  }
  return out;
}

/** Whether a stretch of a block's text is all inside one cell of the table it holds, the spaces around its words too. */
export function inCell(text: string, from: number, to: number): boolean {
  const t = tableOf(text);
  const space = (k: number) => text[k] === " " || text[k] === "\t";
  return (
    !!t &&
    [t.head, ...t.rows].some((row) =>
      row.some((c) => {
        let a = c.from;
        let b = c.to;
        while (space(a - 1)) a--;
        while (space(b)) b++;
        return a <= from && to <= b;
      }),
    )
  );
}

/** The table a text holds (from its first line with one under it of dashes, as many as its cells), or null. */
export function tableOf(text: string): MdTable | null {
  if (!text.includes("|") || !text.includes("\n")) return null;
  const lines = text.split("\n");
  let from = 0;
  for (let h = 0; h + 1 < lines.length; h++) {
    const line = lines[h] as string;
    const under = lines[h + 1] as string;
    if (line.includes("|") && under.includes("-") && DASHES.test(under)) {
      const head = cellsOf(line, from);
      const dashes = cellsOf(under, 0);
      if (head.length === dashes.length) {
        const rows: Cell[][] = [];
        let at = from + line.length + 1 + under.length + 1;
        for (const row of lines.slice(h + 2)) {
          rows.push(cellsOf(row, at));
          at += row.length + 1;
        }
        return {
          before: lines.slice(0, h).join("\n"),
          align: dashes.map(({ text: d }) =>
            d.endsWith(":")
              ? d.startsWith(":")
                ? "center"
                : "right"
              : d[0] === ":"
                ? "left"
                : null,
          ),
          head,
          rows,
          width: rows.reduce((n, r) => Math.max(n, r.length), head.length),
        };
      }
    }
    from += line.length + 1;
  }
  return null;
}
