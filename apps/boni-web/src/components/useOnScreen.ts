// What a figure, a chart, a fed block or a list of rows does so that what changes elsewhere shows in it by itself
// (task 279): it says what it was made of, and asks quietly for its parts that changed.
import { type RefObject, useEffect, useRef } from "react";
import { flushSync } from "react-dom";
import type { MadeOf } from "../core/screenReads.ts";
import { selectingDrawn, watchScreen } from "../store.ts";

/**
 * Its parts and what each was made of, for its answers to be put there; `again` asks for those that changed. A part that is
 * not in it is not asked for.
 */
export function useOnScreen(
  again: (parts: string[]) => Promise<void>,
): RefObject<Map<string, MadeOf>> {
  const made = useRef(new Map<string, MadeOf>());
  const last = useRef(again);
  last.current = again;
  useEffect(() => watchScreen({ parts: () => made.current, again: (p) => last.current(p) }), []);
  return made;
}

/**
 * Puts on the screen what came without anyone asking for it. The field being written in stays where it is on the screen,
 * whatever grows or shrinks above it; with words of a figure or a list selected meanwhile, it is left for later.
 */
export function putQuietly(put: () => void) {
  if (selectingDrawn()) throw new Error("selecting");
  const el = document.activeElement;
  const writing =
    el instanceof HTMLElement && (el.isContentEditable || el.matches("input, textarea"))
      ? el
      : null;
  if (!writing) return put();
  const top = writing.getBoundingClientRect().top;
  flushSync(put);
  const moved = writing.getBoundingClientRect().top - top;
  if (!moved) return;
  for (let p = writing.parentElement; p; p = p.parentElement)
    if (p.scrollHeight > p.clientHeight && /auto|scroll/.test(getComputedStyle(p).overflowY)) {
      p.scrollTop += moved;
      return;
    }
}
