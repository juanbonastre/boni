/**
 * The detail on a phone, a sheet at the bottom: the grid moves so that its event stays in sight above it, and a finger
 * on its head pulls it down to close it.
 */
import { type CalEvent, daySegments } from "@boni/calendar";
import { type RefObject, type PointerEvent as RPE, useEffect, useRef } from "react";
import { appRect, findInApp } from "../host.ts";
import { useApp, visibleDays } from "../store.ts";
import { useViewport } from "../ViewportContext.tsx";
import { overLimitField } from "./fields.tsx";

/** Let go this far down (px), or this fast (px/ms), it closes. */
const CLOSE_PX = 80;
const CLOSE_SPEED = 0.5;

export interface SheetDrag {
  onPointerDown: (e: RPE<HTMLElement>) => void;
  onPointerMove: (e: RPE<HTMLElement>) => void;
  onPointerUp: (e: RPE<HTMLElement>) => void;
  onPointerCancel: () => void;
}

export function useSheet(
  ref: RefObject<HTMLElement | null>,
  ev: CalEvent,
  on: boolean,
): SheetDrag | undefined {
  const vp = useViewport();
  const shown = useRef(ev);
  shown.current = ev;

  useEffect(() => {
    const sheet = ref.current;
    const body = findInApp(".grid .body");
    if (!on || !sheet || !body) return;
    const sync = () => {
      // Its place at rest, not where a finger has it.
      const top = appRect().bottom - sheet.offsetHeight;
      vp.setCovered(body.getBoundingClientRect().bottom - top);
      const s = useApp.getState();
      const from = Math.round(vp.targetX);
      const seg = daySegments(shown.current).find(
        (x) => x.day >= from && x.day < from + visibleDays(s),
      );
      if (seg && !vp.showsSpan(seg.start, seg.end)) vp.reveal(seg.start);
    };
    const ro = new ResizeObserver(sync);
    ro.observe(sheet);
    ro.observe(body);
    return () => {
      ro.disconnect();
      vp.setCovered(0);
    };
  }, [vp, ref, on, ev.id]);

  const drag = useRef<{ id: number; y: number; last: number; at: number; speed: number } | null>(
    null,
  );
  if (!on) return undefined;

  const settle = () => {
    drag.current = null;
    const sheet = ref.current;
    if (!sheet) return;
    sheet.style.transition = "transform 0.18s ease-out";
    sheet.style.transform = "";
  };
  return {
    onPointerDown: (e) => {
      if ((e.target as Element).closest("button, .menu")) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      drag.current = { id: e.pointerId, y: e.clientY, last: e.clientY, at: e.timeStamp, speed: 0 };
      if (ref.current) ref.current.style.transition = "";
    },
    onPointerMove: (e) => {
      const d = drag.current;
      if (!d || d.id !== e.pointerId || !ref.current) return;
      if (e.timeStamp > d.at) d.speed = (e.clientY - d.last) / (e.timeStamp - d.at);
      d.last = e.clientY;
      d.at = e.timeStamp;
      ref.current.style.transform = `translateY(${Math.max(0, e.clientY - d.y)}px)`;
    },
    onPointerUp: (e) => {
      const d = drag.current;
      if (!d || d.id !== e.pointerId) return;
      const down = e.clientY - d.y;
      if (down < CLOSE_PX && !(down > 10 && d.speed > CLOSE_SPEED)) return settle();
      const held = overLimitField();
      if (held) {
        settle();
        return held.focus({ preventScroll: true });
      }
      drag.current = null;
      // What is being typed is saved first: leaving its field saves it.
      findInApp(".detail :focus")?.blur();
      useApp.getState().clearSelection();
    },
    onPointerCancel: settle,
  };
}
