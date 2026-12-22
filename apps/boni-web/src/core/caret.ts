/**
 * A field that opens with text in it takes the focus with the caret after that text (task 97): the owner goes on writing
 * where he left off. Chromium focuses a textarea React has just made with its caret at the start, so a draft read back
 * after a restart took what he typed in front of it.
 */
type Field = HTMLInputElement | HTMLTextAreaElement;

/**
 * Focuses `el` with its caret at the end. Called again while it already has the focus (a ref runs on every render),
 * it leaves the caret where the owner put it.
 */
export function focusAtEnd(el: Field | null | undefined, options?: FocusOptions): void {
  if (!el || el.ownerDocument.activeElement === el) return;
  el.focus(options);
  const end = el.value.length;
  el.setSelectionRange(end, end);
}

/**
 * Whether this key leaves a page's name for its text (problem 157): → at its end, and ↓ there or anywhere in a name of
 * one line (in a longer one ↓ goes down its lines, and then to its end, as in any field).
 */
export function leavesDown(e: KeyboardEvent, el: HTMLTextAreaElement): boolean {
  if (e.isComposing || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return false;
  if (e.key !== "ArrowDown" && e.key !== "ArrowRight") return false;
  if (el.selectionStart === el.selectionEnd && el.selectionEnd === el.value.length) return true;
  const line = Number.parseFloat(getComputedStyle(el).lineHeight);
  return e.key === "ArrowDown" && el.clientHeight < line * 1.8;
}
