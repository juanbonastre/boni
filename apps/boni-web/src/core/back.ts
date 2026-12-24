import { useLayoutEffect } from "react";
import type { State, View } from "../store.ts";
import { inLayout, type Place, returnable } from "./places.ts";

/**
 * What Back does on the phone, as data: the next thing it closes and the screen that leaves. `goBack` (store.ts)
 * does the step for Esc, «Atrás» and Android's button; the browser's Back (browserBack.ts) counts how many there are.
 */
export type BackState = Pick<
  State,
  | "settingsOpen"
  | "discardAsk"
  | "panel"
  | "chatList"
  | "rowHistory"
  | "tab"
  | "view"
  | "trail"
  | "pages"
  | "dataTypes"
  | "openedNote"
>;
export type BackCloses =
  | "settings"
  | "question"
  | "panel"
  | "chatList"
  | "rowHistory"
  | "proposal"
  | "drill"
  /** The screen on now, for the one visited before it (`to`). */
  | "visit"
  | "chart"
  | "chatScreen"
  | "flow"
  | "map"
  | "row"
  | "place"
  /** A record outside «Páginas» (Boni Calendar's «Abrir en Boni»). */
  | "loneRow"
  | "tab";

const HOME: View = { kind: "home" };

/** The next thing Back closes, and what is left after it; null: nothing of Boni's own to close. */
export function backStep(
  s: BackState,
): { closes: BackCloses; leaves: Partial<BackState>; to?: Place } | null {
  const { view } = s;
  if (s.settingsOpen) return { closes: "settings", leaves: { settingsOpen: false } };
  if (s.discardAsk) return { closes: "question", leaves: { discardAsk: false } };
  if (s.panel) return { closes: "panel", leaves: { panel: null } };
  if (s.chatList) return { closes: "chatList", leaves: { chatList: false } };
  if (s.rowHistory) return { closes: "rowHistory", leaves: { rowHistory: false } };
  if (view.kind === "chart" && view.drill)
    return { closes: "drill", leaves: { view: { ...view, drill: null } } };
  // A record opened from another app (Boni Calendar's «Abrir en Boni») goes back to that app, not to a screen here.
  const lone = s.tab === "boni" && view.kind === "row" && view.id === s.openedNote;
  const trail = lone ? [] : returnable(s.trail, { tab: s.tab, view, phone: true }, s);
  const before = trail.pop();
  if (before) {
    const to = inLayout(before, true);
    return { closes: "visit", leaves: { tab: to.tab, view: to.view, trail }, to };
  }
  // None visited before it (Boni opened on it): the way up from it.
  if (s.tab === "inbox" && view.kind === "proposal")
    return { closes: "proposal", leaves: { view: HOME } };
  if (view.kind === "chart") return { closes: "chart", leaves: { view: HOME } };
  if (view.kind === "inbox" || view.kind === "log" || view.kind === "memory")
    return { closes: "chatScreen", leaves: { view: { kind: "chat" } } };
  // A flow's page goes back to «Flujos»; the map asked for from another place, back to it.
  if (view.kind === "flows" && view.flow)
    return { closes: "flow", leaves: { view: { kind: "flows" } } };
  if (view.kind === "flows" && view.map?.back) return { closes: "map", leaves: view.map.back };
  // The phone's «Páginas» goes back a step at a time: a record to its collection, a collection or a page to the tree.
  if (s.tab === "pages" && view.kind === "row")
    return { closes: "row", leaves: { view: { kind: "collection", type: view.type } } };
  if (s.tab === "pages" && (view.kind === "collection" || view.kind === "page"))
    return { closes: "place", leaves: { view: HOME } };
  if (view.kind === "row") return { closes: "loneRow", leaves: { view: { kind: "chat" } } };
  if (s.tab !== "home") return { closes: "tab", leaves: { tab: "home", view: HOME } };
  return null;
}

/** How many times Back has something of Boni's own to close from here. */
export function stepsBack(s: BackState): number {
  let n = 0;
  let at = s;
  for (let step = backStep(at); step; step = backStep(at)) {
    n++;
    at = { ...at, ...step.leaves };
  }
  return n;
}

// What components open on their own (a menu, a sheet from below) and close on Esc: the store does not know of it.
let layers = 0;
let onLayers = () => {};
export const openLayers = () => layers;
export const watchLayers = (cb: () => void) => {
  onLayers = cb;
};

/** Said by whatever a component opens over the screen and closes on Esc: the browser's Back closes it too. */
export function useBackLayer(open = true) {
  useLayoutEffect(() => {
    if (!open) return;
    layers++;
    onLayers();
    return () => {
      layers--;
      onLayers();
    };
  }, [open]);
}
