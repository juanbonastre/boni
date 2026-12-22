/**
 * An open menu with the keyboard: it takes the focus on its chosen line (or the first), the arrows, Home and End go
 * over its lines, Tab leaves it, and closed it gives the focus back to where it was.
 */
import { type KeyboardEvent, type RefObject, useLayoutEffect, useRef } from "react";
import { focusedInApp, focusIsNowhere } from "../host.ts";

const LINES = "[role^='menuitem'], input, .mini-btn, button.swatch";

/** The lines of this menu that can be chosen, in order, without those of a menu inside it. */
function linesOf(menu: Element): HTMLElement[] {
  return [...menu.querySelectorAll<HTMLElement>(LINES)].filter(
    (el) => !el.matches(":disabled") && el.closest("[role='menu']") === menu,
  );
}

function goTo(line: HTMLElement | undefined): void {
  line?.focus({ preventScroll: true });
  line?.scrollIntoView({ block: "nearest" });
}

/** Gives the focus to a menu: its chosen line, or the first. */
export function focusMenu(menu: Element | null): void {
  if (!menu) return;
  const lines = linesOf(menu);
  goTo(lines.find((l) => l.ariaChecked === "true") ?? lines[0]);
}

/** Takes the focus while `open` and gives it back. Returns what its element listens to. */
export function useMenuKeys(
  ref: RefObject<HTMLElement | null>,
  open: boolean,
  onClose: () => void,
): (e: KeyboardEvent<HTMLElement>) => void {
  const came = useRef(false);
  useLayoutEffect(() => {
    came.current = false;
    if (!open) return;
    const was = focusedInApp();
    const menu = ref.current;
    return () => {
      // Pressing somewhere else, or what the menu opened, already has it.
      const inMenu = menu?.contains(focusedInApp());
      if ((inMenu || focusIsNowhere()) && was?.isConnected) was.focus({ preventScroll: true });
    };
  }, [open, ref]);
  // Once it has lines and is in its place: some are asked to the server.
  useLayoutEffect(() => {
    if (!open || came.current) return;
    focusMenu(ref.current);
    came.current = !!ref.current?.contains(focusedInApp());
  });

  return (e) => {
    const on = (e.target as HTMLElement).closest<HTMLElement>(LINES);
    const menu = on?.closest("[role='menu']");
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === "Tab") return onClose();
    if (!on || !menu) return;
    const lines = linesOf(menu);
    const at = lines.indexOf(on);
    const typing = on.matches("input");
    const parent = menu.parentElement?.closest("[role='menu']") ? menu.parentElement : null;
    if (e.key === "ArrowDown") goTo(lines[(at + 1) % lines.length]);
    else if (e.key === "ArrowUp") goTo(lines.at(at - 1));
    else if (typing) return;
    else if (e.key === "Home") goTo(lines[0]);
    else if (e.key === "End") goTo(lines.at(-1));
    else if (e.key === "ArrowRight") {
      if (on.matches(".swatch")) goTo(lines[(at + 1) % lines.length]);
      else if (on.ariaHasPopup === "menu") on.click();
    } else if (e.key === "ArrowLeft") {
      if (on.matches(".swatch")) goTo(lines.at(at - 1));
      else if (parent)
        goTo(parent.querySelector<HTMLElement>("[aria-haspopup='menu']") ?? undefined);
    } else return;
    // Taken: the app's shortcuts leave it alone.
    e.preventDefault();
  };
}
