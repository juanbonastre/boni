/**
 * Whether what is drawn is the row of the side panel, beside its table (task 231), or what the main area shows. Next to
 * a page there are two texts on the screen, and each takes only the caret and the selection meant for it.
 */
import { createContext, useContext } from "react";
import { useStore } from "../store.ts";

export const Beside = createContext(false);
export const useBeside = () => useContext(Beside);

/** The row drawn here, its text as blocks and what points to it: the side panel's, or the one open as a page. */
export function useOpenRow() {
  const beside = useBeside();
  const side = useStore((s) => (beside ? s.side : null));
  const view = useStore((s) => (s.view.kind === "row" ? s.view : null));
  const row = useStore((s) => s.row);
  const doc = useStore((s) => s.rowDoc);
  const related = useStore((s) => s.related);
  if (beside) return side;
  return view && { type: view.type, id: view.id, row, doc, related };
}

/** The row the side panel shows, marked in the tables of the main area; null in the panel's own tables. */
export function useRowBeside(): string | null {
  const beside = useBeside();
  return useStore((s) => (beside ? null : (s.side?.id ?? null)));
}
