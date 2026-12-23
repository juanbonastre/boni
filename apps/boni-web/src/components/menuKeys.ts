/**
 * The arrows of an open menu or list of options (task 219): ↓ and ↑ go through its rows, round at the ends, Inicio and Fin
 * to the first and the last, from the button that opened it or its search box too. A field that uses those keys (lines
 * of text, a number, a date, a list of the browser's) keeps them. The phone's menu from the bottom moves the same way
 * (task 234), its «Cancelar» included.
 */
import { type RefObject, useEffect } from "react";

const ROWS = ".menu-item:not(:disabled), .db-layout-tile, .m-action";
const OWN_ARROWS =
  "textarea, select, [contenteditable='true'], input:not([type='text'], [type='search'], [type='checkbox'], :not([type]))";

export function useMenuKeys(
  box: RefObject<HTMLElement | null>,
  open: boolean,
  opener?: RefObject<HTMLElement | null>,
) {
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.isComposing)
        return;
      const down = e.key === "ArrowDown";
      const up = e.key === "ArrowUp";
      const end = e.key === "End";
      if (!down && !up && !end && e.key !== "Home") return;
      const el = box.current;
      const at = e.target instanceof HTMLElement ? e.target : null;
      if (!el || !at) return;
      const inside = el.contains(at);
      // From outside it, only from the button that opened it, or from nothing.
      if (!inside && at !== opener?.current && at !== document.body) return;
      if (inside && at.matches(OWN_ARROWS)) return;
      const rows = [...el.querySelectorAll<HTMLElement>(ROWS)].filter((r) => r.offsetParent);
      const i = rows.indexOf(at.closest<HTMLElement>(ROWS) as HTMLElement);
      // Inicio and Fin move the caret of a box being typed in.
      if (!rows.length || (i < 0 && at !== el && !down && !up)) return;
      e.preventDefault();
      const next = down ? i + 1 : up ? (i < 0 ? -1 : i - 1) : end ? -1 : 0;
      rows.at(next % rows.length)?.focus();
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [open, box, opener]);
}
