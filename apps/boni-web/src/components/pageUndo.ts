/**
 * Ctrl+Z and Ctrl+Shift+Z (Ctrl+Y) with a page or a note open: the page's own undo wherever the focus is, but in a
 * field that has its own (the title, a field, the chat's box) or a dialog. Left to the browser they undo the last thing
 * typed in ANY field of the window: with the focus on nothing, letters of the page's name (problems 13 and 24).
 */
import { useEffect } from "react";
import { undoPage } from "../store.ts";

/** Fields of `input` that hold no typed text: Ctrl+Z on them is the page's. */
const NOT_TYPED = new Set(["button", "checkbox", "color", "file", "image", "radio", "range"]);
const MODAL = '[aria-modal="true"], .find-scrim';

/** The field that has its own undo where `el` is, if any; the page's text has none (its undo is the page's). */
function fieldAt(el: Element | null): HTMLElement | null {
  if (el instanceof HTMLTextAreaElement) return el;
  if (el instanceof HTMLInputElement) return NOT_TYPED.has(el.type) ? null : el;
  return el instanceof HTMLElement && el.isContentEditable && !el.closest(".doc-run") ? el : null;
}

/** Undoes or redoes the page's last change, unless a dialog is over it. */
function run(at: Element | null, redo: boolean) {
  if (at?.closest('[role="dialog"]:not(.pop-box)') || document.querySelector(MODAL)) return;
  undoPage(redo);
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
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("beforeinput", onInput, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("beforeinput", onInput, true);
    };
  }, []);
}
