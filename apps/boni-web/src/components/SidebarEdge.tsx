/**
 * The sidebar's right edge (task 225, problem 374): dragged, or moved with ← → once it has the focus, it changes the
 * width, kept on this device; a double click gives it back its own.
 */
import type { KeyboardEvent, PointerEvent } from "react";
import { useStore } from "../store.ts";
import { MAX_WIDTH, MIN_WIDTH, OWN_WIDTH, setSidebarWidth } from "./sidebarOver.ts";

const STEP = 16;

/** `width`: as wide as it is now, which a window with no room may keep under what was asked. */
export function SidebarEdge({ width }: { width: number }) {
  const t = useStore((s) => s.t);
  const drag = (e: PointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    // Its default would choose text on the way; the edge still takes the focus, for its keys.
    e.preventDefault();
    const edge = e.currentTarget;
    edge.focus({ preventScroll: true });
    edge.setPointerCapture(e.pointerId);
    const from = e.clientX;
    const move = (m: globalThis.PointerEvent) => setSidebarWidth(width + m.clientX - from);
    const end = () => {
      edge.removeEventListener("pointermove", move);
      edge.removeEventListener("pointerup", end);
      edge.removeEventListener("pointercancel", end);
    };
    edge.addEventListener("pointermove", move);
    edge.addEventListener("pointerup", end);
    edge.addEventListener("pointercancel", end);
  };
  const keys = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const to = {
      ArrowLeft: width - STEP,
      ArrowRight: width + STEP,
      Home: MIN_WIDTH,
      End: MAX_WIDTH,
    }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    setSidebarWidth(to);
  };
  return (
    <hr
      className="sidebar-edge"
      aria-orientation="vertical"
      aria-label={t("sidebar.width")}
      aria-valuenow={width}
      aria-valuemin={MIN_WIDTH}
      aria-valuemax={MAX_WIDTH}
      tabIndex={0}
      onPointerDown={drag}
      onKeyDown={keys}
      onDoubleClick={() => setSidebarWidth(OWN_WIDTH)}
    />
  );
}
