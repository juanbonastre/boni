/**
 * A table by the keyboard (task 219), as a spreadsheet's: the arrows go from cell to cell, a letter over a value starts
 * writing it, F2 opens it (a title's, to rename it), and Esc on a cell stays on it instead of leaving the collection.
 * Tab goes on through the cells, and from a row's last one to the next row, or to a new one when he was writing at the
 * end of them (task 384): never to the row's bin, which the arrows and the row's menu reach. What is being written, and
 * an open menu, keep their keys.
 */
import type { KeyboardEvent } from "react";

const CONTROL = ".db-cell, .db-check, .db-file, .th-button, button";
/** The lines the arrows go through: the head, the rows and the foot; not a group's name nor its «Cargar más». */
const LINES = "thead tr, tr[data-row], tr.db-calc-row, .db-lines-away tr";

/** A letter, a digit or a sign: what starts writing a value. */
export const isTyping = (e: {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
}): boolean => [...e.key].length === 1 && e.key !== " " && !e.ctrlKey && !e.metaKey && !e.altKey;

/** The cell a table gave the focus back to on leaving a row's page: Esc there goes on up, as it was doing. */
let back: Element | null = null;
export function focusBack(el: HTMLElement) {
  back = el;
  el.focus();
}

/**
 * The row being written in: only from it does Tab make another, so going through a table adds nothing. Left for another
 * place, or taken back with Esc, it is no longer.
 */
let wrote: string | null = null;
const rowOf = (el: EventTarget | null) =>
  (el as Element | null)?.closest?.<HTMLElement>("tr[data-row]")?.dataset.row ?? null;
/** What the table listens to for it, beside its own keys. */
export const writing = {
  onInput: (e: { target: EventTarget }) => {
    wrote = rowOf(e.target) ?? wrote;
  },
  /** A letter over a value opens its field already written, with no input of its own. */
  onKeyDownCapture: (e: KeyboardEvent) => {
    if (e.key === "Escape") wrote = null;
    else if (isTyping(e) && (e.target as Element).matches(".db-cell")) wrote = rowOf(e.target);
  },
  /** A value picked from its list, or a box ticked. */
  onClickCapture: (e: { target: EventTarget }) => {
    const at = e.target as Element;
    const cell = at.closest("td:not(.is-title):not(.sel-col)");
    if (cell && at.closest(".pop-box [role^='menuitem'], .db-check")) wrote = rowOf(cell);
  },
  onFocus: (e: { target: EventTarget; relatedTarget: EventTarget | null }) => {
    const from = rowOf(e.relatedTarget);
    if (rowOf(e.target) !== wrote || (e.relatedTarget && from !== wrote)) wrote = null;
  },
};

/** How long (ms) a row just made may take to be under the pen. */
const PEN_MS = 2000;
/**
 * A new row, with what is typed while it comes kept for its title: the focus is still in the cell just written, and it
 * would go there. If the row cannot be made, the cell has its keys again.
 */
function addKeeping(add: () => Promise<boolean>) {
  const over = new AbortController();
  let typed = "";
  const from = document.activeElement;
  /** The new title has the focus: it takes what was typed, and its keys from here on. */
  const pen = (): boolean => {
    if (over.signal.aborted) return false;
    const at = document.activeElement;
    if (at === from || !at?.matches("input, textarea, [contenteditable='true']")) return false;
    over.abort();
    if (typed) document.execCommand("insertText", false, typed);
    return true;
  };
  const take = (e: globalThis.KeyboardEvent) => {
    // Pressed before the frame below: an Enter there is the title's.
    if (pen()) return;
    if (e.key === "Escape") return over.abort();
    if (e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
    if ([...e.key].length === 1) typed += e.key;
    else if (e.key === "Backspace") typed = [...typed].slice(0, -1).join("");
    else if (e.key !== "Tab" && e.key !== "Enter") return;
    e.preventDefault();
    e.stopPropagation();
  };
  window.addEventListener("keydown", take, { capture: true, signal: over.signal });
  // Pressed somewhere else meanwhile: what is typed is for there.
  window.addEventListener("pointerdown", () => over.abort(), {
    capture: true,
    signal: over.signal,
  });
  // Once the focus has settled: the field selects its text as it takes it.
  window.addEventListener("focusin", () => requestAnimationFrame(pen), { signal: over.signal });
  void add().then((made) => {
    if (!made) over.abort();
    else setTimeout(() => over.abort(), PEN_MS);
  });
}

/** A browser's field of a day or an hour, whose own Tab goes through its parts (day, month, year) before it leaves. */
const IN_PARTS = "input[type='date'], input[type='time'], input[type='datetime-local']";
const STOPS = "a[href], button, input, select, textarea, [tabindex]";
let watch: AbortController | null = null;

/** Tab at a row's last stop: on to the next row's title, or a new row under the pen. False: the browser's own Tab. */
function tabOn(
  e: KeyboardEvent<HTMLTableElement>,
  line: HTMLTableRowElement,
  o: GridActs,
): boolean {
  const at = e.target as HTMLElement;
  const row = line.dataset.row;
  const after = (el: Element) =>
    !!(at.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING);
  const more = [...line.querySelectorAll<HTMLElement>(STOPS)].some(
    (el) =>
      after(el) && el.tabIndex >= 0 && !el.matches(":disabled") && el.getClientRects().length > 0,
  );
  if (!row || more) return false;
  const lines = [...e.currentTarget.querySelectorAll("tr")];
  const next = lines[lines.indexOf(line) + 1];
  const last = !o.more && (!next || next.matches(".db-calc-row"));
  const { add } = o;
  let go: (() => void) | null = null;
  // One just made is at the top, over the older ones: what follows it is another new one.
  if (add && wrote === row && (last || o.made.includes(row))) go = () => addKeeping(add);
  else if (next?.dataset.row) {
    const title = next.querySelector<HTMLTableCellElement>("td.is-title");
    if (title) go = () => focusCell(title);
  }
  // A group's name, «Cargar más» or the table's end: the browser's next stop.
  if (!go) return false;
  if (!at.matches(IN_PARTS)) {
    e.preventDefault();
    go();
    return true;
  }
  // It leaves the field, if it does, before the key is let go.
  const then = go;
  const leaving = new AbortController();
  watch = leaving;
  const once = { once: true, signal: leaving.signal };
  at.addEventListener("focusout", () => requestAnimationFrame(then), once);
  window.addEventListener("keyup", () => leaving.abort(), once);
  return true;
}

/** What the table does for a key: a title renamed, a row made after the one written in (null: none is added here). */
export interface GridActs {
  rename: (row: string) => void;
  add: (() => Promise<boolean>) | null;
  /** Rows of the view not shown yet («Cargar más»): the last one here is not the last. */
  more: boolean;
  /** The rows made here just now, which stay first. */
  made: readonly string[];
}

function focusCell(cell: HTMLElement) {
  const control = cell.querySelector<HTMLElement>(CONTROL);
  // A value nobody edits is read all the same.
  if (!control) cell.tabIndex = -1;
  (control ?? cell).focus();
}

export function gridKeys(e: KeyboardEvent<HTMLTableElement>, acts: GridActs) {
  const at = e.target as HTMLElement;
  watch?.abort();
  if (e.defaultPrevented || e.nativeEvent.isComposing || at.closest(".pop-box")) return;
  const line = at.closest<HTMLTableRowElement>("tr");
  if (e.key === "Tab") {
    if (e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;
    if (line && !at.matches("[aria-expanded='true']") && tabOn(e, line, acts)) back = null;
    return;
  }
  // The button of an open menu: the arrows are the menu's.
  if (at.matches("input:not([type='checkbox']), textarea, select, [aria-expanded='true']")) return;
  const cell = at.closest<HTMLTableCellElement>("td, th");
  if (!cell || !line) return;
  if (e.key === "Escape") {
    // A menu over the page closes first; just back from a row, Esc goes on up the tree.
    if (document.querySelector(".pop-box, .modal, .find-box") || at === back) return;
    e.preventDefault();
    return;
  }
  back = null;
  const row = line.dataset.row;
  if (e.key === "F2" && row) {
    // Any other value opens itself (its button takes the key).
    e.preventDefault();
    if (cell.classList.contains("is-title")) acts.rename(row);
    return;
  }
  if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
  const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -1, ArrowDown: 1 }[e.key];
  if (!step) return;
  let to: HTMLTableCellElement | undefined;
  if (e.key === "ArrowLeft" || e.key === "ArrowRight") to = line.cells[cell.cellIndex + step];
  else {
    const lines = [...e.currentTarget.querySelectorAll<HTMLTableRowElement>(LINES)];
    const next = lines[lines.indexOf(line) + step];
    // Rows far from the screen are not in the page (TableLines.tsx): back to where he was, which brings them.
    if (next?.closest(".db-lines-away")) cell.scrollIntoView({ block: "center" });
    else to = next?.cells[cell.cellIndex];
  }
  // At the table's edge the key does nothing, and the page does not move under it.
  e.preventDefault();
  if (to) focusCell(to);
}
