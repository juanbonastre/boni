/**
 * Where the person has been: back and forward among the screens, how far down each was and what each list showed.
 */

import type { ListShow } from "@boni/views";
import {
  inLayout,
  leftPlace,
  placeKey,
  returnable,
  type Place as Visited,
} from "../core/places.ts";
import { phoneLayout } from "../host.ts";
import { loadTree } from "./collections.ts";
import { openSettings, screenOf } from "./connection.ts";
import { askMovePage, askYourViews, flushPage, openFind, openPage } from "./pages.ts";
import { openRow } from "./rows.ts";
import { closePanel, flushRowBody, leaveTyping } from "./sending.ts";
import { get, type State, set } from "./state.ts";
import { closeTrash } from "./trash.ts";

// ---------- the screens visited (core/places.ts) ----------
/** The layout on when the last screen was noted: the same place in the other one is not another place. */
export let wasPhone = false;
export const setWasPhone = (to: typeof wasPhone) => {
  wasPhone = to;
};
export const scroller = () =>
  typeof document === "undefined" ? null : document.querySelector<HTMLElement>(".m-scroll");
/** How far down Inicio is, to be found so again; when it is another screen that is on, where it was left. */
export function inicioTop(): number | undefined {
  const s = get();
  const on = s.tab === "home" && s.view.kind !== "chart";
  return on ? scroller()?.scrollTop : s.trail.find((p) => p.phone && p.tab === "home")?.top;
}
/**
 * What each list that ticks its rows shows («Pendientes», «Hechas», «Todas»), and by which box it was said: one that
 * goes by another box opens as its own. Until its collection is opened anew; a page's table keeps it while the app is
 * open, so that it is there on the way back from a row.
 */
export const listFilters = new Map<string, { box: string; show: ListShow }>();
/** What was chosen for the list `key` by the box it goes by now. */
export const chosenShow = (key: string, box: string | undefined): ListShow | undefined => {
  const was = listFilters.get(key);
  return was && was.box === box ? was.show : undefined;
};
/** What each of them was being searched for, as long. */
export const listSearches = new Map<string, string>();

/**
 * Back on a screen visited before, as opening it by a click would be: what was being written is saved. `trail` and
 * `ahead`: what is before and after it. `form`: the one being filled in over it stays, as for an account that is back
 * after its session was over (task 397).
 */
export function returnTo(
  to: Visited,
  trail: readonly Visited[],
  ahead: readonly Visited[],
  form = false,
) {
  leaveTyping();
  flushPage();
  void flushRowBody();
  const { view, tab, top } = inLayout(to, phoneLayout());
  set({
    tab,
    view,
    trail,
    ahead,
    ...(view.kind === "row" ? { row: null, rowDoc: null, related: null } : {}),
    ...(view.kind === "page" || form ? {} : { panel: null }),
  });
  if (view.kind === "page") void openPage(view.id);
  else if (view.kind === "row") void openRow(view.type, view.id);
  else if (view.kind === "allPages") void loadTree();
  if (top) scrollBackTo(top);
}
/** How long a list may take to be as long as it was. */
const SCROLL_WAIT_MS = 3000;
/** The phone's screen as far down as it was left, once what it shows is that long; a touch meanwhile lets it be. */
function scrollBackTo(top: number) {
  const key = () => placeKey(screenOf(get(), true));
  const here = key();
  const until = Date.now() + SCROLL_WAIT_MS;
  let touched = false;
  const touch = () => {
    touched = true;
  };
  window.addEventListener("pointerdown", touch, { once: true, capture: true });
  const look = () => {
    if (touched || key() !== here) return;
    const el = scroller();
    if (el && el.scrollHeight - el.clientHeight >= top) el.scrollTop = top;
    else if (Date.now() < until) requestAnimationFrame(look);
    // Shorter than it was (something deleted): its end.
    else if (el) el.scrollTop = top;
  };
  requestAnimationFrame(look);
}
/**
 * How many things wait in the Bandeja: what every count of it says (its button, the sidebar, Inicio and the phone's tab),
 * so that none leaves out a card the others count.
 */
export const inboxCount = (s: State): number =>
  s.inbox.length +
  s.requests.length +
  s.cellNotices.length +
  s.instructionNotices.length +
  s.habitNotices.length;

/** On the computer, what is open over the screen, or a row beside its table, that Back closes first. */
export const dialogsOpen = (s: State) =>
  +s.settingsOpen +
  +s.findOpen +
  +(s.movingPage !== null) +
  +(s.yourViews !== null) +
  +(s.trash !== null) +
  +(s.side !== null);
/** The computer's Back (`-1`) and Forward (`1`), `steps` at a time: what is over the screen, then the screens. */
export function walk(steps: number) {
  for (let n = Math.abs(steps); n > 0; n--) {
    const s = get();
    if (steps < 0 && dialogsOpen(s)) {
      if (s.settingsOpen) openSettings(false);
      else if (s.findOpen) openFind(false);
      else if (s.movingPage) askMovePage(null);
      else if (s.yourViews !== null) askYourViews(null);
      else if (s.trash) closeTrash();
      else closePanel();
      continue;
    }
    const now = screenOf(s, false);
    if (steps < 0) {
      const trail = returnable(s.trail, now, s);
      const to = trail.pop();
      if (to) returnTo(to, trail, [...s.ahead, now]);
    } else {
      const ahead = returnable(s.ahead, now, s);
      const to = ahead.pop();
      if (to) returnTo(to, leftPlace(s.trail, now), ahead);
    }
  }
}
