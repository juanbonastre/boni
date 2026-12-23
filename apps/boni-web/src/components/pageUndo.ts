/**
 * Ctrl+Z and Ctrl+Shift+Z (Ctrl+Y) with a page or a note open: the page's own undo wherever the focus is, but in a
 * field that has its own (the title, a field, the chat's box) or a dialog; in a table or a row's properties, the last
 * change made there. Left to the browser they undo the last thing
 * typed in ANY field of the window: with the focus on nothing, letters of the page's name (problems 13 and 24).
 */
import { useEffect } from "react";
import { stepIsLast, undoPage, undoStep, writesText } from "../store.ts";

/** Fields of `input` that hold no typed text: Ctrl+Z on them is the page's. */
const NOT_TYPED = new Set(["button", "checkbox", "color", "file", "image", "radio", "range"]);
const MODAL = '[aria-modal="true"], .find-scrim';

/** The field that has its own undo where `el` is, if any; the page's text has none (its undo is the page's). */
function fieldAt(el: Element | null): HTMLElement | null {
  if (el instanceof HTMLTextAreaElement) return el;
  if (el instanceof HTMLInputElement) return NOT_TYPED.has(el.type) ? null : el;
  return el instanceof HTMLElement && el.isContentEditable && !el.closest(".doc-run") ? el : null;
}

/** A table's cells and a row's properties are no part of the page's text: its undo is not theirs. */
const ASIDE = ".db, .row-props";
/**
 * The focus was last in one of those: a cell's editor or an option's list that closes may leave it on nothing, and
 * Ctrl+Z there took back something of the text, perhaps off the screen (task 211).
 */
let aside = false;
const follow = (e: Event) => {
  const at = e.target instanceof Element ? e.target : null;
  // A menu floats over the page wherever it was opened from.
  if (at && !at.closest(".pop-box")) aside = !!at.closest(ASIDE);
};

/** Undoes or redoes the page's last change, unless a dialog is over it or the keys were in a table. */
function run(at: Element | null, redo: boolean) {
  if (at?.closest('[role="dialog"]:not(.pop-box)') || document.querySelector(MODAL)) return;
  // In a table or a row's properties, their own last change (task 219); so is it when it came after the text's.
  const here = !at || at === document.body ? aside : !!at.closest(ASIDE);
  if (here || !writesText() || stepIsLast(redo)) undoStep(redo);
  else undoPage(redo);
}

/** Ctrl+Z everywhere else: the last change made on that screen (a cell, a view, a row deleted), task 219. */
export function useStepUndo() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.defaultPrevented) return;
      const k = e.key.toLowerCase();
      const at = e.target instanceof Element ? e.target : null;
      if ((k !== "z" && k !== "y") || fieldAt(at)) return;
      if (at?.closest('[role="dialog"]:not(.pop-box)') || document.querySelector(MODAL)) return;
      if (undoStep(k === "y" || e.shiftKey)) e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}

/** The page's undo keys, while its view is on the screen. */
export function usePageUndo() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.defaultPrevented) return;
      const k = e.key.toLowerCase();
      if (k !== "z" && k !== "y") return;
      const at = e.target instanceof Element ? e.target : null;
      if (fieldAt(at)) return;
      e.preventDefault();
      run(at, k === "y" || e.shiftKey);
    };
    // The browser's undo, from a field's Ctrl+Z or the window's menu: its event is on what it is about to change, the
    // last thing typed anywhere. It goes on only in the field that has the focus.
    const onInput = (e: InputEvent) => {
      if (e.inputType !== "historyUndo" && e.inputType !== "historyRedo") return;
      const field = fieldAt(document.activeElement);
      if (field?.contains(e.target as Node | null)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!field) run(document.activeElement, e.inputType === "historyRedo");
    };
    aside = false;
    window.addEventListener("focusin", follow, true);
    window.addEventListener("pointerdown", follow, true);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("beforeinput", onInput, true);
    return () => {
      window.removeEventListener("focusin", follow, true);
      window.removeEventListener("pointerdown", follow, true);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("beforeinput", onInput, true);
    };
  }, []);
}
