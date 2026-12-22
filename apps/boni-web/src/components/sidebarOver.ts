/**
 * The sidebar in a window under 1100 px while a panel on the right has its room (task 221, 282): its button and «[»
 * bring it over the content, and it goes when something is chosen in it, with a press outside, Esc, or its button.
 */
import { useEffect, useLayoutEffect, useRef } from "react";
import { create } from "zustand";
import { toggleSidebar, useStore } from "../store.ts";

const useRoom = create<{ crowded: boolean; over: boolean }>(() => ({
  crowded: false,
  over: false,
}));

/** Its button and «[»: shows it or hides it, beside the content or over it. */
export function pressSidebar() {
  const { crowded, over } = useRoom.getState();
  if (crowded) useRoom.setState({ over: !over });
  else toggleSidebar();
}

/** Whether it is on the screen, either way. */
export function useSidebarShown(): boolean {
  const open = useStore((s) => s.sidebarOpen);
  return useRoom((s) => (s.crowded ? s.over : open));
}

/** `crowded`: a panel has its room now. Whether it is over the content. */
export function useSidebarOver(crowded: boolean): boolean {
  const over = useRoom((s) => s.over) && crowded;
  const view = useStore((s) => s.view);
  useLayoutEffect(() => useRoom.setState({ crowded, over: false }), [crowded, view]);
  useEffect(() => {
    if (!over) return;
    const close = () => useRoom.setState({ over: false });
    const press = (e: PointerEvent) => {
      if (!(e.target as Element).closest(".sidebar, .pop-box, .scrim, .find-scrim, .toast"))
        close();
    };
    const esc = (e: KeyboardEvent) => {
      // A menu, a name being written or a dialog has its own.
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (document.querySelector('.pop-box, [aria-modal="true"], .sidebar input')) return;
      e.preventDefault();
      close();
    };
    window.addEventListener("pointerdown", press, true);
    window.addEventListener("keydown", esc, true);
    return () => {
      window.removeEventListener("pointerdown", press, true);
      window.removeEventListener("keydown", esc, true);
    };
  }, [over]);
  return over;
}

/** Hidden or shown from the keyboard, the focus goes to the button that undoes it: the one pressed is gone (262). */
export function useSidebarFocus(shown: boolean) {
  const was = useRef(shown);
  const at = document.activeElement;
  useLayoutEffect(() => {
    if (was.current === shown) return;
    was.current = shown;
    if (at === document.body || at?.isConnected) return;
    document
      .querySelector<HTMLElement>(shown ? ".sidebar-top .icon-btn" : ".sidebar-show")
      ?.focus();
  });
}
