/**
 * The screens visited, for Back to return to the one before (task 221, problems 127, 151 and 253): the phone's
 * «Atrás», Android's button and the browser's own (browserBack.ts), which on the computer has Forward too. The store
 * notes a place as it is left; one that is gone (a page or a collection deleted) is passed over.
 */
import type { State, Tab, View } from "../store.ts";
import { placeIn } from "./otherLayout.ts";

/** A screen as it was left. */
export interface Place {
  tab: Tab;
  view: View;
  /** Left on the phone's layout, where the tab counts. */
  phone: boolean;
  /** How far down it was scrolled (the phone's screens). */
  top?: number;
}
type Known = Pick<State, "pages" | "dataTypes">;

/** How many are kept: more steps back than that nobody makes. */
const MAX_PLACES = 30;

/** Which screen a view is, whatever else it says (a chart's open bar, where a record was opened from). */
export function viewKey(v: View): string {
  switch (v.kind) {
    case "page":
    case "row":
    case "chart":
    case "proposal":
      return `${v.kind}:${v.id}`;
    case "collection":
      return `collection:${v.type}`;
    case "shared":
      return `shared:${v.owner}:${v.type}`;
    case "audit":
      return `audit:${JSON.stringify(v.filter)}`;
    case "flows":
      return v.automation !== undefined
        ? `automation:${v.automation ?? ""}`
        : v.map
          ? `map:${v.map.n}`
          : "flows";
    default:
      return v.kind;
  }
}

/** On the phone Inicio keeps the last page under it, and a tab's own screen is `home` in it. */
export function placeKey({ tab, view, phone }: Pick<Place, "tab" | "view" | "phone">): string {
  if (!phone || view.kind === "chart") return viewKey(view);
  if (tab === "home") return "home/";
  const own =
    view.kind === "home" ||
    (tab === "boni" && view.kind === "chat") ||
    (tab === "pages" && view.kind === "allPages") ||
    (tab === "inbox" && view.kind === "inbox");
  return `${tab}/${own ? "" : viewKey(view)}`;
}

/** A screen worth going back to: not the wait before the first page, nor the empty canvas of an automation not made. */
const isPlace = ({ view, phone }: Place) =>
  view.kind === "home"
    ? phone
    : !(view.kind === "row" && !view.type) && !(view.kind === "flows" && view.automation === null);

/** An automation's page without what is done once on opening it: the run it starts, the cell it goes to. */
export function shownOnce(view: Extract<View, { kind: "flows" }>): View {
  const { cell: _cell, ...rest } = view;
  return rest.runs?.start ? { ...rest, runs: rest.runs.run ? { run: rest.runs.run } : {} } : rest;
}

/** `trail` with `left` on it. Gone back to, an automation's page does not run it again, nor opens the cell again. */
export function leftPlace(trail: readonly Place[], left: Place): readonly Place[] {
  if (!isPlace(left)) return trail;
  const { view } = left;
  const kept = view.kind === "flows" ? { ...left, view: shownOnce(view) } : left;
  return [...trail, kept].slice(-MAX_PLACES);
}

const idSets = new WeakMap<object, Set<string>>();
const has = (list: readonly { id: string }[] | null, id: string) => {
  if (!list) return true;
  let ids = idSets.get(list);
  if (!ids) {
    ids = new Set(list.map((x) => x.id));
    idSets.set(list, ids);
  }
  return ids.has(id);
};
const there = ({ view }: Place, s: Known) =>
  view.kind === "page"
    ? has(s.pages, view.id)
    : view.kind === "collection" || view.kind === "row"
      ? has(s.dataTypes, view.type)
      : true;

/** The places of `trail` there still are, none twice in a row nor the one on the screen (`now`) last. */
export function returnable(
  trail: readonly Place[],
  now: Pick<Place, "tab" | "view" | "phone">,
  s: Known,
): Place[] {
  const out: Place[] = [];
  let last = "";
  for (const p of trail) {
    const key = placeKey(inLayout(p, now.phone));
    if (!there(p, s) || key === last) continue;
    out.push(p);
    last = key;
  }
  while (out.length && placeKey(inLayout(out.at(-1) as Place, now.phone)) === placeKey(now))
    out.pop();
  return out;
}

/** A place in the layout on now: one left on the computer has no tab of the phone's, nor the other way round. */
export const inLayout = (p: Place, phone: boolean): Place =>
  p.phone === phone ? p : { ...p, ...placeIn(phone, p), phone };

/** `trail` without record `id`, which was deleted. */
export const withoutRows = (trail: readonly Place[], ids: readonly string[]) =>
  trail.some((p) => p.view.kind === "row" && ids.includes(p.view.id))
    ? trail.filter((p) => !(p.view.kind === "row" && ids.includes(p.view.id)))
    : trail;
