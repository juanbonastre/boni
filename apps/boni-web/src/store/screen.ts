/**
 * What is on the screen, as Boni is told of it, and what Boni opens, filters or lights there; its window's place.
 */

import type { OpenKind, OpenScreen } from "@boni/entities/shared";
import type { FilterItem } from "@boni/views";
import type {
  DataType,
  InboxRequest,
  OpenRef,
  Painted,
  Proposal,
  Reply,
  ScreenRefs,
} from "../core/agent.ts";
import type { Place } from "../core/boniWindow.ts";
import { placeIn } from "../core/otherLayout.ts";
import {
  focusRef,
  MAX_POINTED,
  type PointedRef,
  panelRef,
  visibleControls,
  visibleRefs,
} from "../core/pointing.ts";
import { filterOf, litKeys, typeOfKey } from "../core/screenReplies.ts";
import { phoneLayout } from "../host.ts";
import {
  openCollection,
  showAllPages,
  showAutomation,
  showAutomations,
  showMap,
  showMapOf,
  showRun,
} from "./collections.ts";
import { toMain } from "./connection.ts";
import { showChat, showInbox } from "./conversations.ts";
import { askYourViews } from "./pages.ts";
import { openRowById } from "./panels.ts";
import { get, type State, set, type Tab, type View } from "./state.ts";
import { loadRuns } from "./toasts.ts";

export const showLog = () => {
  set({ view: { kind: "log" } });
  void loadRuns();
};

/**
 * The Bandeja's cards in the order it shows them (decided 2026-10-24, option A): proposals and questions mixed, the
 * oldest first, at the top. The panel and the screen (F9) both read it.
 */
export function inboxOrder(
  inbox: readonly Proposal[],
  requests: readonly InboxRequest[],
): ({ p: Proposal } | { r: InboxRequest })[] {
  return [
    ...inbox.map((p) => ({ p, at: p.created })),
    ...requests.map((r) => ({ r, at: r.created })),
  ]
    .sort((a, b) => a.at - b.at)
    .map((x) => ("p" in x ? { p: x.p } : { r: x.r }));
}

/** The screens a server from before does not know, as one it does; `screen` says which it is to the others. */
const SAID_AS: Readonly<Record<string, { kind: OpenKind; screen?: OpenScreen }>> = {
  today: { kind: "home", screen: "today" },
  memory: { kind: "chat", screen: "memory" },
  // Another person's: Boni is told nothing of it, not even that it is open (D-139).
  shared: { kind: "home" },
} satisfies Record<Exclude<View["kind"], OpenKind>, { kind: OpenKind; screen?: OpenScreen }>;
/** What filters the open collection now and its view does not keep (task 351): Boni's filter, the phone's, the search. */
function filteredNow(s: State, type: string): Pick<OpenRef, "filter" | "search"> {
  const now = Object.values(s.tableNow).find((x) => x.type === type);
  const filter = [
    ...(now?.rules ?? []),
    ...(s.boniFilter?.type === type ? s.boniFilter.rules : []),
  ];
  return { ...(filter.length ? { filter } : {}), ...(now?.search ? { search: now.search } : {}) };
}
/** The screens a tab of the phone shows over its own (MobileApp.tsx); any other view there is under it, not seen. */
const IN_TAB: Readonly<Record<Tab, readonly View["kind"][] | null>> = {
  home: [],
  pages: null,
  boni: ["inbox", "log", "audit", "memory", "proposal", "row"],
  inbox: ["proposal"],
};
/** The screen open, the phone's tabs said as the computer's screens. */
export function screenView({ tab, view }: State): View {
  if (!phoneLayout()) return view;
  const shown = IN_TAB[tab];
  const under = !!shown && view.kind !== "chart" && !shown.includes(view.kind);
  return placeIn(false, { tab, view: under ? { kind: "home" } : view }).view;
}
/**
 * What is on the screen as the owner writes (docs/sistema.md §4.7, F9; task 85), by reference: what is open (of a
 * collection, the view it shows), the Bandeja's cards when it is open, in its order, the rows chosen in its tables,
 * what he pointed at for this message, what is in view, what he was on (the focus) and what the right panel shows.
 * The server makes them values; what is closed to the models or no longer there it leaves out. With the conversation
 * filling the screen, what he had open before it (task 351).
 */
export function screenNow(pointed: readonly PointedRef[] = []): ScreenRefs {
  const s = get();
  const marked = pointed.length ? { pointed: pointed.slice(-MAX_POINTED) } : {};
  if (s.chatAbout && screenView(s).kind === "chat") return { ...s.chatAbout.refs, ...marked };
  return { ...refsOf(s), ...marked };
}
/** The screen of `s`, by reference; what is in view is read from the page, still that screen's. */
export function refsOf(s: State): ScreenRefs {
  const v = screenView(s) as {
    kind: string;
    id?: string;
    type?: string;
    automation?: string | null;
    map?: { run?: string; automation?: string };
  };
  const said = SAID_AS[v.kind];
  const run = v.kind !== "flows" ? null : v.map?.automation ? v.map.run : s.runOpen;
  const id = v.kind === "collection" ? (v.type ?? null) : (v.id ?? null);
  const view = v.kind === "collection" && v.type ? s.activeViews[v.type] : undefined;
  const dom = typeof document !== "undefined";
  const visible = dom ? visibleRefs() : [];
  const focus = dom ? focusRef() : null;
  const controls = dom ? visibleControls() : { list: [], more: 0 };
  const panel = panelRef(s.panel, s.page?.id ?? null);
  return {
    // «Hoy» is Inicio's list, and «Memoria» is opened from the conversation: said as those, which every server knows
    // (0.8.133 refuses a kind it does not).
    // An automation goes in a field of its own, not as the flow whose id it may keep: a server from before leaves it out.
    open: {
      kind: said?.kind ?? v.kind,
      id,
      ...(view ? { view } : {}),
      ...(v.kind === "flows" && v.automation ? { automation: v.automation } : {}),
      ...(run ? { run } : {}),
      ...(v.kind === "collection" && v.type ? filteredNow(s, v.type) : {}),
      ...(said?.screen ? { screen: said.screen } : {}),
    },
    // The Bandeja's cards when they are on the screen: its panel, or its own screen.
    inbox:
      s.inboxOpen || v.kind === "inbox"
        ? inboxOrder(s.inbox, s.requests)
            .slice(0, 20)
            .map((x) =>
              "p" in x ? { kind: "proposal", id: x.p.id } : { kind: "question", id: x.r.id },
            )
        : [],
    chosen: [...new Set(Object.values(s.chosenRows).flat())].slice(0, 50),
    ...(visible.length ? { visible } : {}),
    ...(focus ? { focus } : {}),
    ...(panel ? { panel } : {}),
    // What he can press there (task 167), none too: a server from before leaves out what it does not know.
    ...(dom ? { controls: controls.list } : {}),
    ...(controls.more ? { controlsLeft: controls.more } : {}),
  };
}

/** What Boni's «open» reply opens (F9), when it may: never what something from outside chose. */
export type OpenTarget = (
  | { kind: "place"; place: "inbox" | "flows" | "log" | "data" | "views" }
  | { kind: "collection"; type: DataType }
  | { kind: "record"; id: string; title: string | null; type: string | null }
  | { kind: "run"; run: string }
  | { kind: "automation"; automation: string }
) & {
  /**
   * «Ver en el mapa» (F8 with F9): on the map of «Automatizaciones», a run drawn on it with the step that stopped it
   * lit.
   */
  map: boolean;
};

/**
 * An «open» reply's target (F9; I-30), the same for opening it and for saying it: a place of the app by its fixed
 * name, a collection by the key the planner knows it by, a record only as a tool or the screen gave it (the code's
 * own id). Nothing whose value or whose step's condition came from outside.
 */
export function openTarget(r: Reply, types: readonly DataType[] | null): OpenTarget | null {
  const outside = (p: Painted | undefined) =>
    !p || p.integrity === "external" || p.integrity === "ambient";
  const d = r.data;
  const text = (p: Painted | undefined) =>
    p?.t === "v" && typeof p.value === "string" ? p.value : null;
  const map = d.map?.t === "v" && d.map.value === true && !outside(d.map);
  if (d.place) {
    const place = text(d.place);
    return !outside(d.place) &&
      (place === "inbox" ||
        place === "flows" ||
        place === "log" ||
        place === "data" ||
        place === "views")
      ? { kind: "place", place, map: false }
      : null;
  }
  if (d.collection) {
    const type = typeOfKey(text(d.collection), types);
    return type && !outside(d.collection) ? { kind: "collection", type, map } : null;
  }
  // A run only as a tool gave it (the code's own id, I-29), always on the map.
  if (d.run) {
    const run = text(d.run);
    return run && d.run.integrity === "own" ? { kind: "run", run, map: true } : null;
  }
  // One a conversation named by its flow of before is the automation of the same id (F16).
  const its = d.automation ?? d.flow;
  if (its) {
    const automation = text(its);
    return automation && !outside(its) ? { kind: "automation", automation, map } : null;
  }
  const rec = d.record?.t === "rec" && !outside(d.record) ? d.record : null;
  const id = rec?.fields.id;
  if (!rec || id?.t !== "v" || id.integrity !== "own" || typeof id.value !== "string") return null;
  // Its title by its collection's title field (a tool's record), or as the screen gave it.
  const typeKey = text(rec.fields.type);
  const def = typeKey
    ? types?.find((x) => x.key === typeKey || `type_${x.id}` === typeKey)
    : undefined;
  const titleKey = def?.fields.find((f) => f.id === def.titleField)?.key;
  const title = text(rec.fields.title) ?? (titleKey ? text(rec.fields[titleKey]) : null);
  return { kind: "record", id: id.value, title, type: def?.id ?? null, map };
}
let filterAsks = 0;
let lightAsks = 0;
/** Lights things on the screen by their keys (F9): Boni's highlight, and the conversation's «Ver» again. */
export function lightKeys(keys: readonly string[], scroll = false, wrote: readonly string[] = []) {
  if (keys.length || wrote.length)
    set({
      screenLight: {
        keys: [...keys],
        ...(wrote.length ? { wrote: [...wrote] } : {}),
        scroll,
        n: ++lightAsks,
      },
    });
}
/** × of Boni's filter: the view as it was. */
export const clearBoniFilter = () => set({ boniFilter: null });

/** The replies that act on the screen (F9): done once, when the turn comes. */
export const SCREEN_REPLIES = new Set(["open", "filter", "highlight", "scroll"]);
/**
 * Boni over the screen (F9): what a turn that just came asks to open, filter, light or scroll to, done once; never
 * when a conversation is read again, nor when its run goes on (an answer, a confirmation repeat its replies). On the
 * phone, in the tab that shows it. From the Conversación screen the conversation goes on in the window, over it. What
 * the turn wrote (`wrote`) lights with it, where it is already on the screen: nothing opens for it.
 */
export function screenActs(replies: readonly Reply[], wrote: readonly string[] = []) {
  const s = get();
  const open = replies.find((x) => x.component === "open");
  const filter = replies.find((x) => x.component === "filter");
  const lights = replies.filter((x) => x.component === "highlight" || x.component === "scroll");
  const target = open ? openTarget(open, s.dataTypes) : null;
  const filtered = filter ? filterOf(filter, s.dataTypes) : null;
  // What it lights instead of the whole area: the things it names, or the run's step (the map lights it).
  const own = lights.some((r) => litKeys(r).length > 0) || target?.kind === "run";
  if (target) openOnScreen(target, !own);
  // Filtered: its collection opened, with the rules over its view while it is there (§4.7, part five).
  if (filtered) {
    if (target?.kind !== "collection" || target.type.id !== filtered.type.id || target.map)
      openOnScreen({ kind: "collection", type: filtered.type, map: false }, !own);
    set({
      boniFilter: {
        type: filtered.type.id,
        rules: filtered.rules,
        caption: filtered.caption,
        n: ++filterAsks,
      },
    });
  }
  // Together: one light at a time is on the screen, and each reply names its own things.
  lightKeys(
    lights.flatMap(litKeys),
    lights.some((r) => r.component === "scroll" && litKeys(r).length > 0),
    wrote,
  );
}

/**
 * What an «open» reply opens, once (F9): a place, a collection, a record, an automation or a run, on the map if
 * asked; the whole area lit only when nothing in it is (`area`).
 */
export function openOnScreen(target: OpenTarget, area = true) {
  const s = get();
  const fromChat = s.view.kind === "chat";
  // A window over the screen he is on, which stays.
  if (target.kind === "place" && target.place === "views") return askYourViews("");
  if (target.kind === "place") {
    if (target.place === "inbox") showInbox();
    else if (target.place === "flows") showAutomations();
    else if (target.place === "log") showLog();
    else showAllPages();
  } else if (target.kind === "run") showRun(target.run);
  else if (target.kind === "automation")
    target.map ? showMap(`auto:${target.automation}`) : showAutomation(target.automation);
  else if (target.kind === "collection")
    target.map ? showMap(`col:${target.type.id}`) : openCollection(target.type.id);
  else if (target.map && target.type) showMapOf(target.type, target.id);
  else void openRowById(target.id);
  const tab: Tab =
    target.kind === "place" && target.place === "inbox"
      ? "inbox"
      : target.kind === "place" && target.place === "log"
        ? "boni"
        : "pages";
  set({
    ...(area ? { lit: Date.now() } : {}),
    ...(fromChat ? { boniWindow: "float" as const } : {}),
    ...(phoneLayout() ? { tab } : {}),
  });
}

/** A table's chosen rows, for the screen (F9); none when it closes. */
export const setChosenRows = (table: string, ids: readonly string[]) =>
  set((s) => {
    const rest = Object.fromEntries(Object.entries(s.chosenRows).filter(([k]) => k !== table));
    return { chosenRows: ids.length ? { ...rest, [table]: [...ids] } : rest };
  });

/** What a table leaves out without its view keeping it, for the screen (F9); nothing when it closes. */
export const setTableNow = (
  table: string,
  now: { type: string; search: string; rules: FilterItem[] } | null,
) =>
  set((s) => {
    if (!now && !s.tableNow[table]) return s;
    const rest = Object.fromEntries(Object.entries(s.tableNow).filter(([k]) => k !== table));
    return { tableNow: now ? { ...rest, [table]: now } : rest };
  });
/** The run on the screen, for the same; null when it closes. */
export const setRunOpen = (run: string | null) => set({ runOpen: run });
/** «Quitar» of what the conversation goes with: from then on his messages there go without it. */
export const forgetChatAbout = () => set({ chatAbout: null });

/**
 * The conversation over the screen (F9, C4): `Ctrl+E` and the circle open it over what is open, or close it; on the
 * Conversación screen it is already there. Docked to the right it takes the Bandeja's place; another panel there
 * (the Bandeja back, a record) floats it beside until it closes.
 */
export function openBoniWindow(mode: "float" | "right" = "float") {
  const { view, conversationId } = get();
  if (view.kind === "chat") return;
  if (toMain(conversationId ? `conversation:${conversationId}` : "talk")) return;
  set({ boniWindow: mode, ...(mode === "right" ? { inboxOpen: false } : {}) });
}
export const closeBoniWindow = () => set({ boniWindow: "closed" });
/** The floating window dragged by its bar (I-35): it stays there, on every screen and after a restart. */
export const placeBoniWindow = (place: Place) => set({ boniPlace: place });
export const toggleBoniWindow = () =>
  get().boniWindow === "closed" ? openBoniWindow() : closeBoniWindow();
/** «Ampliar»: the conversation on its own screen, the window closed. */
export function widenBoniWindow() {
  set({ boniWindow: "closed" });
  showChat();
}
