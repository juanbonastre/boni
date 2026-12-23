/**
 * The sidebar's room. Its width, as its edge was dragged, on this device (task 225, 374); and whether a panel on the
 * right leaves too little of the page beside it (508): then its button and «[» bring it over the content (task 221,
 * 282), and it goes when something is chosen in it, with a press outside, Esc, or its button.
 */
import { useEffect, useLayoutEffect, useReducer, useRef } from "react";
import { create } from "zustand";
import { toggleSidebar, useStore } from "../store.ts";

export const OWN_WIDTH = 252;
export const MIN_WIDTH = 200;
export const MAX_WIDTH = 480;
const WIDTH_KEY = "boni:sidebarWidth";
/** What the page keeps beside a sidebar and a panel; and beside a sidebar wider than its own, where the window folds
 * it (860 px). */
const PAGE = 640;
const PAGE_ALONE = 860 - OWN_WIDTH;
/** A page narrower than this has no margin at its right for Boni's circle: it makes one (507). */
const SNUG = 900;

const kept = () => {
  try {
    const n = Number(localStorage.getItem(WIDTH_KEY));
    return n >= MIN_WIDTH && n <= MAX_WIDTH ? n : OWN_WIDTH;
  } catch {
    return OWN_WIDTH;
  }
};
const useRoom = create<{ crowded: boolean; over: boolean; width: number }>(() => ({
  crowded: false,
  over: false,
  width: kept(),
}));

/** Between the narrowest and the widest it can be; kept for the next time. */
export function setSidebarWidth(to: number) {
  const width = Math.round(Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, to)));
  useRoom.setState({ width });
  try {
    localStorage.setItem(WIDTH_KEY, String(width));
  } catch {}
}

/** A side panel's width (`.side-panel`, styles.css), which is never over 60 % of the window. */
const PANEL = 352;
/** The one of a row beside its table (`.app.with-row`): there is a page to read in it. */
const rowPanel = (window: number) => Math.min(620, Math.max(400, window * 0.34));

/** How a window shares its width: the sidebar's, whether it has room beside a panel, whether the page is left snug. */
export function shares(window: number, panel: boolean, asked: number, open: boolean, row = false) {
  const taken = !panel ? 0 : row ? rowPanel(window) : Math.min(PANEL, window * 0.6);
  const room = window - taken - (panel ? PAGE : PAGE_ALONE);
  const width = Math.min(asked, Math.max(OWN_WIDTH, Math.floor(room)));
  const crowded = panel && room < Math.min(asked, OWN_WIDTH);
  return { width, crowded, snug: window - taken - (open && !crowded ? width : 0) < SNUG };
}

/** `shares` of this window, again when a change of its size changes them. */
export function useShares(panel: boolean, row = false) {
  const [, again] = useReducer((n: number) => n + 1, 0);
  const asked = useRoom((s) => s.width);
  const open = useStore((s) => s.sidebarOpen);
  const read = () => shares(window.innerWidth, panel, asked, open, row);
  const now = read();
  const last = useRef({ now, read });
  last.current = { now, read };
  useEffect(() => {
    const resized = () => {
      const { now, read } = last.current;
      if (JSON.stringify(read()) !== JSON.stringify(now)) again();
    };
    window.addEventListener("resize", resized);
    return () => window.removeEventListener("resize", resized);
  }, []);
  return now;
}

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
