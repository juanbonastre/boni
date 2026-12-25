/**
 * What every box over the app does with the keyboard: Esc closes only the one on top, and a dialog takes the focus
 * when it opens, keeps Tab inside and gives the focus back to where it was when it closes.
 */
import { type RefObject, useLayoutEffect, useRef } from "react";
import { appRoot, focusedInApp, onKeys } from "../host.ts";

/** The boxes open now, the last one on top. */
const layers: { dialog: boolean }[] = [];
/** Whether there is one: the phone's Back closes it before leaving the app (back.ts). */
export const layerOpen = () => layers.length > 0;

/** Esc, while `open`, closes this box if it is the one on top; with `dialog`, Tab does not leave it either. */
export function useLayer(
  open: boolean,
  onEscape: () => void,
  dialog?: RefObject<HTMLElement | null>,
): void {
  const close = useRef(onEscape);
  close.current = onEscape;
  useLayoutEffect(() => {
    if (!open) return;
    const layer = { dialog: !!dialog };
    layers.push(layer);
    const off = onKeys((e) => {
      if (e.key === "Escape" && layers.at(-1) === layer) {
        e.stopImmediatePropagation();
        close.current();
      }
      // Enter held down since before the dialog opened chooses nothing in it.
      if (e.key === "Enter" && e.repeat && dialog && focusedInApp()?.matches("button"))
        e.preventDefault();
      // A menu open inside the dialog has its own Esc, but Tab is still the dialog's.
      if (e.key === "Tab" && dialog?.current && layers.filter((l) => l.dialog).at(-1) === layer)
        keepInside(e, dialog.current);
    }, true);
    return () => {
      off();
      layers.splice(layers.indexOf(layer), 1);
    };
  }, [open]);
}

/** A dialog's box: put the ref on the element with `role="dialog"`. */
export function useDialog(onClose: () => void, open = true): RefObject<HTMLDivElement | null> {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = box.current;
    if (!open || !el) return;
    const was = focusedInApp();
    // The last one opened is painted on top, whatever the order the app draws them in (`.scrim` starts at 100).
    const scrim = el.closest<HTMLElement>(".scrim");
    if (scrim) scrim.style.zIndex = String(100 + layers.length);
    // Where its question starts (`data-first`), when that is not the cross of its head.
    const first = el.querySelector<HTMLElement>("[data-first]") ?? stopsIn(el)[0];
    if (!el.contains(was)) first?.focus({ preventScroll: true });
    return () => {
      const now = focusedInApp();
      const nowhere = !now || now === document.body || now === appRoot() || el.contains(now);
      if (nowhere && was?.isConnected) was.focus({ preventScroll: true });
    };
  }, [open]);
  useLayer(open, onClose, box);
  return box;
}

/** What Tab stops at inside `el`, in order. */
function stopsIn(el: HTMLElement): HTMLElement[] {
  const all = el.querySelectorAll<HTMLElement>(
    "a[href], button, input, select, textarea, [tabindex]",
  );
  return [...all].filter(
    (x) =>
      x.tabIndex >= 0 && !x.matches(":disabled") && x.checkVisibility({ visibilityProperty: true }),
  );
}

function keepInside(e: KeyboardEvent, el: HTMLElement): void {
  const stops = stopsIn(el);
  const now = focusedInApp();
  const edge = e.shiftKey ? stops[0] : stops.at(-1);
  if (now && now !== edge && el.contains(now)) return;
  e.preventDefault();
  (e.shiftKey ? stops.at(-1) : stops[0])?.focus();
}
