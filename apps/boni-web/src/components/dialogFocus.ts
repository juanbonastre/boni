/**
 * The keys of a dialog that asks or lists (task 211): it takes the focus as it opens (its `data-first` control, else
 * itself), Tab goes round inside it and never to what is under it, and closed, the focus goes back to where it was.
 */
import { useLayoutEffect, useRef } from "react";

const CONTROLS = "button:not(:disabled), input:not(:disabled), select, textarea, a[href]";

/** The ref goes on the dialog or on anything inside it. */
export function useDialogFocus<E extends HTMLElement>() {
  const ref = useRef<E>(null);
  useLayoutEffect(() => {
    const box = ref.current?.closest<HTMLElement>('[role="dialog"]');
    if (!box) return;
    const before = document.activeElement;
    box.tabIndex = -1;
    (box.querySelector<HTMLElement>("[data-first]") ?? box).focus({ preventScroll: true });
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Tab") return;
      const all = [...box.querySelectorAll<HTMLElement>(CONTROLS)];
      const at = all.indexOf(document.activeElement as HTMLElement);
      // Between two of its controls the browser's own Tab is right.
      if (e.shiftKey ? at > 0 : at >= 0 && at < all.length - 1) return;
      e.preventDefault();
      all.at(e.shiftKey ? -1 : 0)?.focus();
    };
    window.addEventListener("keydown", key, true);
    return () => {
      window.removeEventListener("keydown", key, true);
      if (before instanceof HTMLElement && before.isConnected)
        before.focus({ preventScroll: true });
    };
  }, []);
  return ref;
}
