/**
 * The box a list goes by (D-168): any checkbox of any collection marks a row done there. Which one of a collection's
 * boxes means done is said in one place, its role `done` (docs/clases.md §6), and a view only points to it or names
 * another for itself (`DatabaseView.box`). What such a list leaves out is said as rules of a filter, the same for the
 * app, for a page's table, whose rows the server picks, and for a widget.
 */
import { type DatabaseFilter, type FilterItem, filterRulesOf } from "./filterShape.ts";
import type { DatabaseView } from "./page.ts";

/** What a list shows: what is to do, what is done, or all of it. */
export const LIST_SHOWS = ["todo", "done", "all"] as const;
export type ListShow = (typeof LIST_SHOWS)[number];

/**
 * The box a view goes by, `done` being its collection's: null, he chose none; undefined, it does not say (a view from
 * before, or no list: the other layouts keep it for when they are a list again).
 */
export function boxOfView(view: DatabaseView, done: string | undefined): string | null | undefined {
  if (view.layout !== "list" || view.box === undefined) return undefined;
  return (view.box === true ? done : view.box) || null;
}

/** Whether a view's own filter already says which of them it wants: then nothing is chosen over it. */
export const filtersBox = (filter: readonly FilterItem[] | undefined, box: string): boolean =>
  filterRulesOf(filter ?? []).some((r) => r.field === box);

/** What a list opens on. One that keeps events too (D-140), on all of it: they are most of an agenda. */
export const opensOn = (events: boolean): ListShow => (events ? "all" : "todo");

/**
 * What the list asks for, as rules. A box never touched is «not done», but where the collection keeps events too
 * (`events`, D-140): there it is an event, neither to do nor done.
 */
export function boxRules(box: string, show: ListShow, events: boolean): DatabaseFilter[] {
  if (show === "all") return [];
  if (show === "done") return [{ field: box, op: "checked" }];
  return [
    { field: box, op: "unchecked" },
    ...(events ? [{ field: box, op: "not_empty" as const }] : []),
  ];
}
