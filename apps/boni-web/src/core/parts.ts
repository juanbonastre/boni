/**
 * Which parts of Boni are on the screen, and how many times each was used (D-199; docs/servidor.md, «Qué partes se
 * usan»): only the words of `USE_PARTS`, never which page, record or chat it was.
 */
import { USE_DAYS_LATE, type UseCounts, type UsePart } from "@boni/views";
import type { State, View } from "../store.ts";

const SCREENS: Readonly<Record<Exclude<View["kind"], "home" | "flows">, UsePart>> = {
  today: "screen.today",
  page: "screen.page",
  collection: "screen.collection",
  row: "screen.row",
  allPages: "screen.all_pages",
  chart: "screen.chart",
  chat: "screen.chat",
  inbox: "screen.inbox",
  proposal: "screen.proposal",
  log: "screen.log",
  audit: "screen.log",
  memory: "screen.memory",
  shared: "screen.shared",
};
/** The phone's own screens, where its view is none (`home`). */
const TABS: Readonly<Record<State["tab"], UsePart>> = {
  home: "screen.home",
  pages: "screen.all_pages",
  boni: "screen.chat",
  inbox: "screen.inbox",
};

/** The part that fills the screen; null: none has a name. */
export function screenPart(s: Pick<State, "view" | "tab">, phone: boolean): UsePart | null {
  const { view, tab } = s;
  // On the phone Inicio keeps the last page under it.
  if (phone && tab === "home" && view.kind !== "chart") return TABS.home;
  if (view.kind === "home") return phone ? TABS[tab] : null;
  if (view.kind !== "flows") return SCREENS[view.kind];
  if (view.automation !== undefined) return "screen.automation";
  return view.map ? "screen.map" : "screen.automations";
}

/** Which one of its kind it is, to tell a page from the next one: for the app to compare, never counted nor kept. */
export function whichScreen(s: Pick<State, "view" | "tab">, phone: boolean): string {
  const v = s.view;
  const id =
    v.kind === "row"
      ? v.id
      : v.kind === "page" || v.kind === "chart" || v.kind === "proposal"
        ? v.id
        : v.kind === "collection" || v.kind === "shared"
          ? v.type
          : v.kind === "flows"
            ? v.automation
            : null;
  return `${screenPart(s, phone)} ${id ?? ""}`;
}

export type Shown = Pick<
  State,
  | "ready"
  | "view"
  | "tab"
  | "panel"
  | "boniWindow"
  | "settingsOpen"
  | "findOpen"
  | "trash"
  | "yourViews"
  | "sharing"
  | "inboxOpen"
  | "inboxAsked"
>;

/** The parts on the screen: what fills it and what is open over it. */
export function partsOn(s: Shown, phone: boolean): Set<UsePart> {
  const on = new Set<UsePart>();
  if (!s.ready) return on;
  const screen = screenPart(s, phone);
  if (screen) on.add(screen);
  // The computer's Bandeja opens by itself too: only the one he asked for is a use.
  if (s.inboxOpen && s.inboxAsked) on.add("screen.inbox");
  if (s.boniWindow !== "closed") on.add("over.boni");
  if (s.panel?.kind === "screen") on.add("over.capture");
  if (s.panel?.kind === "edit") on.add("over.chart_editor");
  if (s.settingsOpen) on.add("over.settings");
  if (s.findOpen) on.add("over.search");
  if (s.trash !== null) on.add("over.trash");
  if (s.yourViews !== null) on.add("over.own_views");
  if (s.sharing !== null) on.add("over.share");
  return on;
}

/** `counts` with one more of a part on a day, and without the days that the server would not take any more. */
export function oneMore(counts: UseCounts, day: string, part: UsePart): UseCounts {
  const days = { ...counts, [day]: { ...counts[day], [part]: (counts[day]?.[part] ?? 0) + 1 } };
  return Object.fromEntries(
    Object.entries(days)
      .sort(([a], [b]) => (a < b ? 1 : -1))
      .slice(0, USE_DAYS_LATE),
  );
}

/** `counts` without what was sent of them: what was counted while it was on its way stays. */
export function without(counts: UseCounts, sent: UseCounts): UseCounts {
  const out: Record<string, Partial<Record<UsePart, number>>> = {};
  for (const [day, parts] of Object.entries(counts)) {
    const left = Object.entries(parts).flatMap(([p, n]) => {
      const rest = (n ?? 0) - (sent[day]?.[p as UsePart] ?? 0);
      return rest > 0 ? [[p, rest] as const] : [];
    });
    if (left.length) out[day] = Object.fromEntries(left);
  }
  return out;
}
