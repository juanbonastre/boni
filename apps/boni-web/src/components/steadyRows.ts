// The rows of a table or of the phone's list, held where they were seen while the person is among them (tasks 277, 285).

import { keepOrder } from "@boni/views";
import { type RefObject, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { DataRow } from "../core/agent.ts";

/** What opens over the rows while they are used, drawn elsewhere on the page: pressing in it is not leaving them. */
const OVER = ".pop-box, .modal, .toast, .db-selinfo, .m-scrim, .m-bottom-sheet";
/** Their head, its search, its chips and the bar of what is asked: going there is leaving the rows. */
const HEAD = ".db-head, .db-bar, .db-shown, .m-searchrow, .m-chips";

/** Whether the person is in the rows of `ref`: the last thing pressed, or that took the focus, is of them. */
function useInUse(ref: RefObject<HTMLElement | null>): boolean {
  const [inUse, setInUse] = useState(false);
  useEffect(() => {
    const at = (e: Event) => {
      const el = e.target;
      if (!(el instanceof Element) || el.closest(OVER)) return;
      setInUse(!!ref.current?.contains(el) && !el.closest(HEAD));
    };
    document.addEventListener("pointerdown", at, true);
    document.addEventListener("focusin", at, true);
    return () => {
      document.removeEventListener("pointerdown", at, true);
      document.removeEventListener("focusin", at, true);
    };
  }, []);
  return inUse;
}

/**
 * `rows` in the order they were seen in while the person uses them: one edited in the column they go by would leave from
 * under the next click. They are put in order again when the person goes elsewhere, or asks for another thing (`asks`).
 */
export function useSteadyRows(
  ref: RefObject<HTMLElement | null>,
  rows: DataRow[],
  asks: string,
): DataRow[] {
  const inUse = useInUse(ref);
  const seen = useRef<{ asks: string; ids: string[] }>({ asks, ids: [] });
  const steady = useMemo(
    () => (inUse && seen.current.asks === asks ? keepOrder(rows, seen.current.ids) : rows),
    [rows, inUse, asks],
  );
  useLayoutEffect(() => {
    seen.current = { asks, ids: steady.map((r) => r.id) };
  }, [steady, asks]);
  return steady;
}
