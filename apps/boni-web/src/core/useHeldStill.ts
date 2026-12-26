/**
 * A canvas that moves by itself (a fit, a box brought into view) holds still while one of its boxes is pressed: the
 * browser makes a click only where the press and its release fall on the same box, so one that moved away in between
 * took the person's click with it (task 337: a step pressed while the map was still fitting opened nothing). A motion
 * under way stops where it is, one about to start waits, and both are done again once the box is let go.
 */
import { useReactFlow } from "@xyflow/react";
import { type RefObject, useCallback, useEffect, useRef, useState } from "react";

/** How long after the release the motion goes on: past the click, and the second press of a double one. */
const AFTER_MS = 300;
/**
 * No motion lasts longer (they are 200 ms). React Flow never says that one was cut short (the person dragged the canvas
 * meanwhile): taken as still under way, a press much later would take the canvas back there.
 */
const LONGEST_MS = 500;

export function useHeldStill(stage: RefObject<HTMLElement | null>) {
  const { getViewport, setViewport } = useReactFlow();
  const pressed = useRef(false);
  /** The motion under way, null when the canvas is still: what to do when a press stops it. */
  const moving = useRef<{ cut?: () => void; until: number } | null>(null);
  /** A press stopped a motion or put it off: it is done again after the release. */
  const owed = useRef(false);
  /** Grows when what was stopped is to be done again: an effect that moves the canvas depends on it. */
  const [again, setAgain] = useState(0);

  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const down = (e: PointerEvent) => {
      if (!(e.target instanceof Element) || !e.target.closest(".react-flow__node")) return;
      pressed.current = true;
      clearTimeout(timer);
      // Let go again, the motion a first press stopped is still owed (a double click).
      const cut = moving.current;
      moving.current = null;
      if (!cut || performance.now() > cut.until) return;
      cut.cut?.();
      owed.current = true;
      // With no duration it is set at once, which ends the motion under way.
      void setViewport(getViewport());
    };
    const up = () => {
      if (!pressed.current) return;
      pressed.current = false;
      if (!owed.current) return;
      timer = setTimeout(() => {
        owed.current = false;
        setAgain((n) => n + 1);
      }, AFTER_MS);
    };
    el.addEventListener("pointerdown", down, true);
    window.addEventListener("pointerup", up, true);
    window.addEventListener("pointercancel", up, true);
    return () => {
      clearTimeout(timer);
      el.removeEventListener("pointerdown", down, true);
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", up, true);
    };
  }, [stage, getViewport, setViewport]);

  /** Moves the canvas with `motion` (React Flow's promise of an animated one); `cut` when a press stops it or puts it off. */
  const move = useCallback((motion: () => Promise<boolean>, cut?: () => void) => {
    if (pressed.current) {
      owed.current = true;
      cut?.();
      return;
    }
    const mine = { cut, until: performance.now() + LONGEST_MS };
    moving.current = mine;
    const still = () => {
      if (moving.current === mine) moving.current = null;
    };
    motion().then(still, still);
  }, []);
  return { move, again };
}
