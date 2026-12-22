/** Keeps a popup menu whole on the screen, wherever the control that opens it is. */
import { type RefObject, useLayoutEffect } from "react";
import { appRect, eventTarget } from "../host.ts";

/** Between the menu and the app's edge, and between it and its control (px). */
const EDGE = 8;
const GAP = 4;

/** What of the app shows around `el`: the app's box less what its scrolling ancestors cut. */
function visibleBox(el: HTMLElement) {
  const { left, top, right, bottom } = appRect();
  const box = { left, top, right, bottom };
  for (let p = el.parentElement; p; p = p.parentElement) {
    if (getComputedStyle(p).overflowY === "visible") continue;
    const r = p.getBoundingClientRect();
    box.left = Math.max(box.left, r.left);
    box.top = Math.max(box.top, r.top);
    box.right = Math.min(box.right, r.right);
    box.bottom = Math.min(box.bottom, r.bottom);
  }
  return box;
}

/** Leaves the menu where the styles put it when it shows whole there; otherwise fixed over the app, inside its box. */
function place(menu: HTMLElement): void {
  const { scrollTop } = menu;
  menu.removeAttribute("style");
  const r = menu.getBoundingClientRect();
  const cut = visibleBox(menu);
  if (r.top >= cut.top && r.bottom <= cut.bottom && r.left >= cut.left && r.right <= cut.right)
    return;
  const app = appRect();
  const from = (menu.parentElement ?? menu).getBoundingClientRect();
  const height = Math.min(r.height, app.bottom - app.top - 2 * EDGE);
  // Under its control, or over it when it fits only there, or as low as it fits.
  const under = from.bottom + GAP;
  const over = from.top - GAP - height;
  const lowest = app.bottom - EDGE - height;
  const top = under <= lowest ? under : over >= app.top + EDGE ? over : lowest;
  const left = Math.max(app.left + EDGE, Math.min(r.left, app.right - EDGE - r.width));
  Object.assign(menu.style, {
    position: "fixed",
    // The app's box is what fixed positions count from (its `container-type`).
    left: `${Math.round(left - app.left)}px`,
    top: `${Math.round(top - app.top)}px`,
    right: "auto",
    width: `${Math.ceil(r.width)}px`,
    maxWidth: "none",
    maxHeight: `${Math.floor(height)}px`,
    overflow: "auto",
  });
  menu.scrollTop = scrollTop;
}

/** The menus open now. */
const open = new Set<HTMLElement>();
/** Places the open menus again: what moves a box that holds one (the detail, which follows its event) calls it. */
export const placeMenus = (): void => open.forEach(place);

/** Places the open menu, again when what is around it scrolls or changes size. */
export function useMenuPlace(ref: RefObject<HTMLElement | null>, shown: boolean): void {
  useLayoutEffect(() => {
    if (shown && ref.current) place(ref.current);
  });
  useLayoutEffect(() => {
    const menu = ref.current;
    if (!shown || !menu) return;
    const again = (e: Event) => {
      if (!(e.type === "scroll" && eventTarget(e) === menu)) place(menu);
    };
    // The document, or the shadow root the app lives in: a scroll inside one is not heard outside.
    const root = menu.getRootNode();
    open.add(menu);
    root.addEventListener("scroll", again, true);
    window.addEventListener("resize", again);
    return () => {
      open.delete(menu);
      root.removeEventListener("scroll", again, true);
      window.removeEventListener("resize", again);
    };
  }, [shown, ref]);
}
