/**
 * What the phone's Back closes (`window.__boniBack`, asked by the Android app, MainActivity.kt): the thing on top, by the
 * same Esc as a keyboard's. With nothing open it says so and the app goes to the background.
 */
import { layerOpen } from "./components/useDialog.ts";
import { useApp } from "./store.ts";

export function phoneBack(): boolean {
  const s = useApp.getState();
  const open =
    // A dialog or a menu of any part of the app, whatever keeps it open.
    layerOpen() ||
    !!(s.ctxMenu || s.popoverId || s.selectedIds.length) ||
    // The drawer lies over the calendar.
    (s.compact && s.sidebarOpen);
  if (open) window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
  return open;
}
