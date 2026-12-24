/** The grid follows the open event: when its detail changes its start to a day or an hour out of view, they are shown. */
import { type CalEvent, type CivilDay, daySegments } from "@boni/calendar";
import { useEffect, useRef } from "react";
import { useApp, useVisible, visibleDays, weekIsList } from "../store.ts";
import { useViewport } from "../ViewportContext.tsx";

/** Where an event starts in the grid; no minute when it lasts the whole day. */
export function startOf(ev: CalEvent | null): { day: CivilDay; minute?: number } | null {
  if (!ev) return null;
  if (ev.when.kind === "allday") return { day: ev.when.startDay };
  const first = daySegments(ev)[0];
  return first ? { day: first.day, minute: first.start } : null;
}

/** Only a change of the start moves the grid: scrolling the event away by hand, or dragging it, does not. */
export function useFollowEvent(ev: CalEvent | null): void {
  const vp = useViewport();
  const dragging = useApp((s) => s.drag !== null);
  const start = startOf(ev);
  const id = ev?.id ?? null;
  const at = start ? `${start.day}:${start.minute ?? ""}` : "";
  const last = useRef({ id, at, dragging });
  useEffect(() => {
    const was = last.current;
    last.current = { id, at, dragging };
    if (!start || was.id !== id || was.at === at || was.dragging || dragging) return;
    const s = useApp.getState();
    if (s.view === "month") return;
    const list = weekIsList(s);
    const from = list ? useVisible.getState().heading : Math.round(vp.targetX);
    if (start.day < from || start.day >= from + visibleDays(s)) s.goTo(start.day);
    // The list brings its row into sight itself (WeekList.tsx).
    if (!list && start.minute !== undefined) vp.reveal(start.minute);
  }, [id, at, dragging]);
}
