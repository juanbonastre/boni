/**
 * The keys of a dialog that covers what is under it (tasks 211 and 221): it takes the focus as it opens (what took it
 * by itself, its `data-first` control, else the dialog), Tab goes round inside it and never to what is under it, what
 * had the focus being gone (a form sent) leaves it to the dialog, and closed, the focus goes back to where it was.
 */
import { useLayoutEffect, useRef, useState } from "react";

const CONTROLS =
  "button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], summary, [contenteditable='true'], [tabindex]";

/** The dialogs open, the top one last, each with what had the focus before it. */
const open: { box: HTMLElement; before: Element | null }[] = [];

/** What had the focus before each menu of the right button, which has no button of its own to go back to. */
export const menuOpeners = new WeakMap<Element, Element>();

const nowhere = () => !document.activeElement || document.activeElement === document.body;

/** The ref goes on the dialog or on anything inside it. `close`: Esc closes it from anywhere in it, and only it. */
export function useDialogFocus<E extends HTMLElement>(close?: () => void) {
  const ref = useRef<E>(null);
  const latest = useRef(close);
  latest.current = close;
  // As it is first drawn: a field of it that takes the focus by itself has it before any effect runs.
  const [from] = useState(() => {
    const at = document.activeElement;
    // Opened from another dialog that may go with it: then where that one was opened from.
    const opener = open.findLast((d) => d.box.contains(at))?.before ?? null;
    // Chosen in a button's menu, which goes as this opens: then that button.
    const menu = at?.closest(".pop-box");
    const menus = menu ? document.querySelectorAll('[aria-haspopup][aria-expanded="true"]') : [];
    return { at, under: opener ?? (menu && menuOpeners.get(menu)) ?? [...menus].at(-1) ?? null };
  });
  useLayoutEffect(() => {
    const box = ref.current?.closest<HTMLElement>('[role="dialog"], [role="menu"]');
    if (!box) return;
    const me = { box, before: from.under ?? from.at };
    open.push(me);
    const top = () => open.at(-1) === me;
    box.tabIndex = -1;
    if (!box.contains(document.activeElement))
      (box.querySelector<HTMLElement>("[data-first]") ?? box).focus({ preventScroll: true });
    const key = (e: KeyboardEvent) => {
      if (!top()) return;
      if (e.key === "Escape" && latest.current && !e.defaultPrevented) {
        // A list opened from it closes first, by its own Esc.
        if (document.querySelector(".pop-box")) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        latest.current();
      }
      if (e.key !== "Tab" || e.ctrlKey || e.altKey || e.metaKey) return;
      const at = document.activeElement as HTMLElement;
      // Something over it that is no dialog of these (a list opened from it, a toast) has its own.
      if (!box.contains(at) && !nowhere()) return;
      const all = [...box.querySelectorAll<HTMLElement>(CONTROLS)].filter(
        (el) => el.tabIndex >= 0 && el.getClientRects().length > 0,
      );
      const i = all.indexOf(at);
      // Between two of its controls the browser's own Tab is right.
      if (e.shiftKey ? i > 0 : i >= 0 && i < all.length - 1) return;
      // From something of it that is no control (a text clicked), too, unless it is the dialog itself.
      if (i < 0 && at !== box && box.contains(at)) return;
      e.preventDefault();
      all.at(e.shiftKey ? -1 : 0)?.focus();
    };
    const gone = new MutationObserver(() => {
      if (top() && nowhere()) box.focus({ preventScroll: true });
    });
    gone.observe(box, { childList: true, subtree: true });
    window.addEventListener("keydown", key, true);
    return () => {
      window.removeEventListener("keydown", key, true);
      gone.disconnect();
      open.splice(open.indexOf(me), 1);
      // What closing it opened may have the focus already.
      if (!nowhere() && !box.contains(document.activeElement)) return;
      const back = [from.at, from.under].find((el) => el?.isConnected && el !== document.body);
      if (back instanceof HTMLElement) back.focus({ preventScroll: true });
    };
  }, []);
  return ref;
}
