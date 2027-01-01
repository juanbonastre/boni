/**
 * The rows related to the open one: their groups, and more of each.
 */

import type { Related } from "../core/agent.ts";
import { NotHereError } from "../core/api.ts";
import { agent, orOffline } from "./connection.ts";
import { orKept } from "./kept.ts";
import { era, get, set } from "./state.ts";
import { toast } from "./toasts.ts";

/** How many of a group of «Relacionado» were asked for, by the row: each answer brings them, and coming back too. */
export const relatedShow = new Map<string, Record<string, number>>();
/** So many times as many each time: a group of thousands is all there in a few presses. */
const MORE_RELATED = 4;
export const relatedAsked = (id: string, group: string) => relatedShow.get(id)?.[group] ?? 0;
/** More of one of its groups (`type:field`), after the `had` on the screen (task 344). */
export function moreRelated(id: string, group: string, had: number) {
  // One after another: each asks for what the ones before it brought, and none is dropped for coming late.
  const mine = era;
  const asked = moreAsked.then(() => (mine === era ? askMore(id, group, had) : undefined));
  moreAsked = asked;
  return asked;
}
let moreAsked: Promise<void> = Promise.resolve();
async function askMore(id: string, group: string, had: number) {
  const was = relatedShow.get(id);
  const now = { ...was, [group]: had * MORE_RELATED };
  relatedShow.set(id, now);
  const n = ++relatedN;
  const mine = era;
  try {
    const got = await orKept(null, (a) => a.dataRelated(id, now));
    if (mine !== era) return;
    // With no network, this device may not have the collection they are of: what is on the screen is more.
    const its = got.groups.find((g) => `${g.type}:${g.field}` === group);
    if (got.missing?.length && (its?.rows.length ?? 0) <= had) throw new NotHereError(got.missing);
    // The copy's answer gives this group and no more: the others, and what the row is made of, are the server's.
    const shown = relatedOf(id);
    putRelated(
      id,
      got.made || !shown
        ? got
        : {
            ...shown,
            titles: { ...shown.titles, ...got.titles },
            groups: shown.groups.map((g) => (its && `${g.type}:${g.field}` === group ? its : g)),
          },
      n,
    );
  } catch (e) {
    if (mine !== era) return;
    relatedShow.set(id, was ?? {});
    toast(e instanceof NotHereError ? get().t("offline.notHere") : orOffline("load.error"));
  }
}
/** Which question the shown answer is of, by the row: one that comes late never takes the place of a newer one. */
const relatedShown = new Map<string, number>();
let relatedN = 0;
const relatedOf = (id: string) => {
  const { side, view: v, related } = get();
  return side?.id === id ? side.related : v.kind === "row" && v.id === id ? related : null;
};
function putRelated(id: string, related: Related | null, n: number) {
  if (n < (relatedShown.get(id) ?? 0)) return;
  relatedShown.set(id, n);
  const { view: v, side } = get();
  if (side?.id === id) set({ side: { ...side, related } });
  else if (v.kind === "row" && v.id === id) set({ related });
}
/**
 * What points to an open row, asked again because something it is made of changed (task 334), without a word on the
 * screen: what puts it there. The titles it had stay under the new ones, for a record chosen here and still on its way.
 */
export async function relatedAgain(id: string): Promise<() => void> {
  const n = ++relatedN;
  const got = await agent.dataRelated(id, relatedShow.get(id));
  return () => putRelated(id, { ...got, titles: { ...relatedOf(id)?.titles, ...got.titles } }, n);
}
/** What points to a row that is open, or beside its table. */
export async function askRelated(id: string) {
  const n = ++relatedN;
  /** What this device keeps of it, shown while the server's comes (DT-52). */
  let first: Related | null = null;
  const has = () => relatedOf(id);
  const put = (related: Related | null) => putRelated(id, related, n);
  const related = await orKept(
    `related:${id}`,
    (a) => a.dataRelated(id, relatedShow.get(id)),
    (kept) => {
      if (!kept || has()) return;
      first = kept;
      put(kept);
    },
  ).catch(() => null);
  if (related || (first && has() === first)) put(related);
}
