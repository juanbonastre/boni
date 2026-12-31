/**
 * The window that the automations' screens and some cards of the rest of the app open. On its own, so that a card does
 * not bring the editor of automations into the app's first load (problem 410: workshop.ts).
 */
import { X } from "lucide-react";
import { useLayoutEffect, useRef } from "react";
import { useBackLayer } from "../core/back.ts";
import { useStore } from "../store.ts";
import { useDialogFocus } from "./dialogFocus.ts";

/** A modal of the editor: Esc and a click outside close it. */
export function Modal({
  label,
  title,
  onClose,
  children,
  className = "",
}: {
  label: string;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  className?: string;
}) {
  const t = useStore((s) => s.t);
  useBackLayer();
  const focus = useDialogFocus<HTMLDivElement>();
  // Esc closes it and nothing else: taken before the app's own Esc, which would leave the editor or go back a page
  // (App.tsx `useShortcuts` listens on the window, before a listener of the window's in the bubble). A popover open
  // closes first, on its own, also one opened with the mouse, whose button keeps the focus.
  // Put in the same commit as the window (a layout effect), never after it: «Publicar» shows when its view arrives,
  // outside a click, and React runs such a commit's `useEffect`s in a later task, which Chrome runs after a key
  // pressed meanwhile; that Esc was the app's and left the editor (task 186).
  const close = useRef(onClose);
  close.current = onClose;
  useLayoutEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (document.querySelector(".pop-box")) return;
      // In the code editor the first Esc closes its completion or lets go of it, as in a step's view.
      const at = document.activeElement;
      // A name being written takes its own Esc: it is left as it was, and the window stays.
      if (at?.matches("input.tree-rename")) return;
      if (at instanceof HTMLElement && at.closest(".cm-editor")) {
        if (document.querySelector(".cm-tooltip-autocomplete")) return;
        e.preventDefault();
        return at.closest<HTMLElement>('[role="dialog"]')?.focus();
      }
      e.preventDefault();
      close.current();
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, []);
  return (
    <div className="scrim">
      <button
        type="button"
        className="scrim-shut"
        tabIndex={-1}
        aria-hidden="true"
        onMouseDown={(e) => {
          e.preventDefault();
          onClose();
        }}
      />
      <div
        ref={focus}
        className={`modal auto-modal ${className}`}
        role="dialog"
        aria-modal="true"
        aria-label={label}
      >
        <div className="modal-head">
          <h2>{title}</h2>
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            title={t("flows.cancel")}
            aria-label={t("flows.cancel")}
          >
            <X size={16} strokeWidth={1.8} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
