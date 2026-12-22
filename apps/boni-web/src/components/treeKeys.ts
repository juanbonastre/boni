/**
 * The keys of the sidebar's tree (task 221, 143 and 264): one stop of Tab, the current row, and then that row's own
 * buttons; ↑ and ↓ go through the rows on the screen, Inicio and Fin to the ends, → unfolds or goes in, ← folds or goes
 * out. What F2, Supr and folding do is each row's (`rowKeys`).
 */
import { type KeyboardEvent, type RefObject, useEffect, useRef } from "react";

const ROW = ".chart-row";
const NAME = ".chart-main";

/** The row a key is for: none in a name being written, or with a menu open (it has its own arrows). */
function rowOf(e: KeyboardEvent): HTMLElement | null {
  const at = e.target as HTMLElement;
  if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return null;
  if (at.closest(".pop-box, input, [aria-haspopup][aria-expanded='true']")) return null;
  return at.closest<HTMLElement>(ROW);
}

/** Whether a row's branch is unfolded; null when it has none. */
const unfolded = (row: HTMLElement): boolean | null => {
  const says = row.querySelector(":scope > .page-toggle")?.getAttribute("aria-expanded");
  return says ? says === "true" : null;
};

/** A row's own keys, also from one of its buttons: F2, Supr, and → ← when they fold it (the list does the rest). */
export const rowKeys =
  (does: { rename?: () => void; remove?: () => void; fold?: () => void }) => (e: KeyboardEvent) => {
    const row = rowOf(e);
    if (!row) return;
    const folds = e.key === (unfolded(row) ? "ArrowLeft" : "ArrowRight");
    const run =
      e.key === "F2"
        ? does.rename
        : e.key === "Delete"
          ? does.remove
          : folds
            ? does.fold
            : undefined;
    if (!run) return;
    e.preventDefault();
    run();
  };

/** The list the rows are in, whose `onKeyDown` this gives. */
export function useTreeKeys(list: RefObject<HTMLElement | null>) {
  const current = useRef<HTMLElement | null>(null);
  // Whether the focus was last on a row of it: if that row goes (deleted), the one in its place takes it.
  const held = useRef(false);
  const at = useRef(0);
  const rows = () => [...(list.current?.querySelectorAll<HTMLElement>(ROW) ?? [])];
  const mark = () => {
    const all = rows();
    // With the focus elsewhere, Tab comes to what is open.
    if (!held.current) current.current = all.find((r) => r.matches(".active")) ?? current.current;
    let i = current.current ? all.indexOf(current.current) : -1;
    if (i < 0) {
      const lost = held.current && document.activeElement === document.body;
      i = lost ? Math.min(at.current, all.length - 1) : 0;
      current.current = all[Math.max(0, i)] ?? null;
      if (lost) current.current?.querySelector<HTMLElement>(NAME)?.focus({ preventScroll: true });
    }
    at.current = Math.max(0, i);
    for (const r of all)
      for (const b of r.querySelectorAll<HTMLElement>(":scope > button"))
        b.tabIndex = r === current.current && !b.matches(".page-toggle") ? 0 : -1;
  };
  const markNow = useRef(mark);
  markNow.current = mark;
  // Every draw of the sidebar; a row drawn by itself (a branch unfolding) is seen by the observer.
  const seen = useRef<{ box: HTMLElement | null; by: MutationObserver | null }>({
    box: null,
    by: null,
  });
  useEffect(() => {
    markNow.current();
    const box = list.current;
    // «Páginas» folded and unfolded is another list.
    if (seen.current.box === box) return;
    seen.current.by?.disconnect();
    const by = box && new MutationObserver(() => markNow.current());
    by?.observe(box as HTMLElement, { childList: true, subtree: true });
    seen.current = { box, by };
  });
  useEffect(() => {
    const rowAt = (e: Event) =>
      list.current?.contains(e.target as Node)
        ? (e.target as HTMLElement).closest<HTMLElement>(ROW)
        : null;
    const press = (e: Event) => {
      held.current = !!rowAt(e);
    };
    const focus = (e: Event) => {
      const row = rowAt(e);
      held.current = !!row;
      if (!row) return;
      current.current = row;
      markNow.current();
    };
    document.addEventListener("focusin", focus);
    document.addEventListener("pointerdown", press, true);
    return () => {
      seen.current.by?.disconnect();
      seen.current = { box: null, by: null };
      document.removeEventListener("focusin", focus);
      document.removeEventListener("pointerdown", press, true);
    };
  }, []);
  return (e: KeyboardEvent) => {
    const row = rowOf(e);
    if (!row) return;
    const all = rows().filter((r) => r === row || r.querySelector(NAME));
    const i = all.indexOf(row);
    let to: HTMLElement | null | undefined;
    if (e.key === "ArrowDown") to = all[i + 1];
    else if (e.key === "ArrowUp") to = all[i - 1];
    else if (e.key === "Home") to = all[0];
    else if (e.key === "End") to = all.at(-1);
    else if (e.key === "ArrowRight") to = unfolded(row) ? all[i + 1] : null;
    else if (e.key === "ArrowLeft")
      to = row.parentElement?.parentElement?.closest("li")?.querySelector<HTMLElement>(ROW);
    else return;
    e.preventDefault();
    if (to) to.querySelector<HTMLElement>(NAME)?.focus();
  };
}
