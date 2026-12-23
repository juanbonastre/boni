/**
 * A table by the keyboard (task 219), as a spreadsheet's: the arrows go from cell to cell, a letter over a value starts
 * writing it, F2 opens it (a title's, to rename it), and Esc on a cell stays on it instead of leaving the collection.
 * Tab goes on through the cells as before. What is being written, and an open menu, keep their keys.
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

function focusCell(cell: HTMLElement) {
  const control = cell.querySelector<HTMLElement>(CONTROL);
  // A value nobody edits is read all the same.
  if (!control) cell.tabIndex = -1;
  (control ?? cell).focus();
}

export function gridKeys(e: KeyboardEvent<HTMLTableElement>, rename: (row: string) => void) {
  const at = e.target as HTMLElement;
  if (e.defaultPrevented || e.nativeEvent.isComposing || at.closest(".pop-box")) return;
  // The button of an open menu: the arrows are the menu's.
  if (at.matches("input:not([type='checkbox']), textarea, select, [aria-expanded='true']")) return;
  const cell = at.closest<HTMLTableCellElement>("td, th");
  const line = cell?.closest<HTMLTableRowElement>("tr");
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
    if (cell.classList.contains("is-title")) rename(row);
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
