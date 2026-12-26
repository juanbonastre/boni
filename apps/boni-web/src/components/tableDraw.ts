/**
 * A Markdown table of a page's or a note's text painted as a table (problem 272), without React, as the rest of the
 * text (TextRun.tsx): its cells as plain text with their inline formats (core/inline.ts), scrolled sideways when it is
 * wider than the text. It is not written in: a click on a cell shows the text there, the caret at that cell's end.
 */
import { readInline, saysTitle } from "../core/inline.ts";
import type { Cell, MdTable } from "../core/mdTable.ts";
import { openUrl } from "../host.ts";
import { CLASS, type MentionNames } from "./runFormat.ts";

/** What a click in the table asks of the text: the caret at a place of it, or the mention at a place opened. */
export interface TableAsks {
  write: (at: number, extend: boolean) => void;
  mention: (at: number) => void;
}

/** A text's words with their formats, its marks and escapes left out; `data-mention`: where in them a mention starts. */
function words(text: string, into: HTMLElement, names: MentionNames) {
  const { spans, escapes } = readInline(text);
  const hidden = [
    ...spans.flatMap((s) => s.marks),
    ...escapes.map((at): readonly [number, number] => [at, at + 1]),
  ];
  const cuts = [0, text.length, ...hidden.flat(), ...spans.flatMap((s) => s.inner)];
  const edges = [...new Set(cuts)].sort((a, b) => a - b);
  for (let k = 0; k + 1 < edges.length; k++) {
    const from = edges[k] as number;
    const to = edges[k + 1] as number;
    if (hidden.some(([a, b]) => a <= from && to <= b)) continue;
    const on = spans.filter((s) => s.inner[0] <= from && to <= s.inner[1]);
    const part = text.slice(from, to);
    if (!on.length) {
      into.append(part);
      continue;
    }
    const e = document.createElement("span");
    e.className = on.map((s) => CLASS[s.kind]).join(" ");
    e.textContent = part;
    const link = on.find((s) => s.href);
    if (link?.href) e.dataset.href = link.href;
    const named = on.find((s) => s.kind === "mention");
    if (named) e.dataset.mention = String(named.from);
    // Of a record renamed since: its name of now, as the text around the table shows it (task 341).
    const now = named?.target && saysTitle(named) ? names.get(named.target) : undefined;
    if (now) {
      e.textContent = now.title;
      e.title = now.tip;
    }
    into.append(e);
  }
}

export function drawTable(t: MdTable, asks: TableAsks, names: MentionNames): HTMLElement {
  const box = document.createElement("div");
  box.className = "md-table";
  box.contentEditable = "false";
  const places = new Map<Element, Cell>();
  if (t.before) {
    const p = document.createElement("p");
    words(t.before, p, names);
    places.set(p, { text: t.before, from: 0, to: t.before.length });
    box.append(p);
  }
  const scroll = document.createElement("div");
  scroll.className = "md-table-scroll";
  const table = document.createElement("table");
  const line = (cells: readonly Cell[], tag: "th" | "td") => {
    const tr = document.createElement("tr");
    for (let k = 0; k < t.width; k++) {
      const c = document.createElement(tag);
      const cell = cells[k];
      const align = t.align[k];
      if (align) c.style.textAlign = align;
      if (cell) words(cell.text, c, names);
      // A row with fewer cells than the head: its end.
      const at = cell ?? cells[cells.length - 1];
      if (at) places.set(c, at);
      tr.append(c);
    }
    return tr;
  };
  const head = document.createElement("thead");
  head.append(line(t.head, "th"));
  const body = document.createElement("tbody");
  body.append(...t.rows.map((r) => line(r, "td")));
  table.append(head, body);
  scroll.append(table);
  box.append(scroll);
  const placeOf = (e: Event) => places.get((e.target as Element).closest("td, th, p") as Element);
  // The browser would put a caret beside the table; its scroll bar keeps its own press.
  box.addEventListener("mousedown", (e) => {
    if (e.button === 0 && placeOf(e)) e.preventDefault();
  });
  box.addEventListener("click", (e) => {
    const cell = placeOf(e);
    if (!cell) return;
    const on = (e.target as Element).closest<HTMLElement>("[data-href], [data-mention]");
    if ((e.ctrlKey || e.metaKey) && on?.dataset.href) return void openUrl(on.dataset.href);
    if ((e.ctrlKey || e.metaKey) && on?.dataset.mention) {
      // The same mention in the text as it is written, where a cell's `\|` may come before it.
      const before = cell.text.slice(0, Number(on.dataset.mention));
      const bars = on.closest("p") ? 0 : before.split("|").length - 1;
      return asks.mention(cell.from + before.length + bars + 2);
    }
    asks.write(cell.to, e.shiftKey);
  });
  return box;
}
