/**
 * The same place in the other layout, when the window goes under 640 px or over it (task 217, problem 68: it opened
 * «Inicio», and what was being typed went nowhere). The computer has only its `view`; the phone also a tab.
 */
import type { State, Tab, View } from "../store.ts";

type Place = Pick<State, "tab" | "view">;

const HOME: View = { kind: "home" };
/** The phone's tab each screen of the computer is in; a chart fills the phone's screen over any of them. */
const TAB: Record<View["kind"], Tab | null> = {
  home: "home",
  page: "pages",
  collection: "pages",
  row: "pages",
  flows: "pages",
  allPages: "pages",
  shared: "pages",
  // Inicio is today (its «Hoy»), so the two are one place.
  today: "home",
  chat: "boni",
  log: "boni",
  audit: "boni",
  memory: "boni",
  inbox: "inbox",
  proposal: "inbox",
  chart: null,
};
/** What a tab's own screen (`view: home` there) is on the computer. */
const VIEW: Record<Tab, View> = {
  home: { kind: "today" },
  pages: { kind: "allPages" },
  boni: { kind: "chat" },
  inbox: { kind: "inbox" },
};

export function placeIn(phone: boolean, { tab, view }: Place): Place {
  if (!phone) return { tab, view: view.kind === "home" ? VIEW[tab] : view };
  const own =
    view.kind === "allPages" ||
    view.kind === "inbox" ||
    view.kind === "chat" ||
    view.kind === "today";
  return { tab: TAB[view.kind] ?? tab, view: own ? HOME : view };
}
