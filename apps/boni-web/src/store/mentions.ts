/**
 * Opening what a `[[mention]]` names.
 */

import type { Named, NamedFound, Titled, TitledFound } from "../core/agent.ts";
import { ApiError, NotHereError } from "../core/api.ts";
import { placeKey } from "../core/places.ts";
import { agent, configured, onPhone, screenOf } from "./connection.ts";
import { orKept } from "./kept.ts";
import { flushPage, openPage } from "./pages.ts";
import { openRecord, openRow } from "./rows.ts";
import { flushRowBody } from "./sending.ts";
import { era, get, set, setThrough, useStore, type View } from "./state.ts";
import { toast } from "./toasts.ts";

/**
 * A record opened from another app (Boni Calendar's "Abrir en Boni", by its id), as its page. Its place shows it
 * loading at once (task 169: the page that was open stayed until the record came, as if the link had done nothing);
 * when it cannot open, what was open comes back.
 */
export async function openNoteAt(id: string, day?: string) {
  // On the phone the page shows in Boni's tab (not over the capture form).
  set({ openedNote: id, row: null, rowDoc: null, tab: "boni" });
  // Not logged in yet (Boni Calendar's peek, the first time): it opens once the login is done.
  if (!configured(get().settings)) return;
  // His tab changed first: not a screen he was on.
  setThrough(placeKey(screenOf(get(), onPhone())));
  const before = get().view;
  // What was typed where the owner was goes first (its write is under way before anything else is read).
  flushPage();
  const flushed = flushRowBody();
  const loading: View =
    before.kind === "row" && !before.type && before.id === id && before.day === day
      ? before
      : {
          kind: "row",
          type: "",
          id,
          ...(day ? { day } : {}),
        };
  set({ view: loading, related: null, panel: null, rowHistory: false });
  setThrough(null);
  const back = () => {
    if (get().view !== loading) return;
    if (before.kind === "row" && before.type)
      void openRow(before.type, before.id, undefined, false, undefined, before.day);
    else if (before.kind === "page") void openPage(before.id);
    else set({ view: before.kind === "row" ? { kind: "home" } : before });
  };
  try {
    await flushed;
    const row = await orKept(
      `row:${id}`,
      (a) => a.dataRow(id),
      // Of which collection it is: opened as any other row, which shows it the same way.
      (kept) =>
        kept?.type &&
        get().view === loading &&
        void openRow(kept.type, id, undefined, false, before),
    );
    // Something else was opened meanwhile: it stays.
    if (get().view !== loading) return;
    if (row?.type) {
      await openRow(row.type, id, row);
      // A record that does not open as a page (a collection's of the system): what was open comes back.
      return back();
    }
    back();
    toast(get().t("note.notFound"));
  } catch (e) {
    // It was opened from what this device keeps, and says itself what there is of it.
    if (get().view !== loading) return;
    back();
    if (e instanceof NotHereError) toast(get().t("offline.notHere"));
    else
      toast(get().t(e instanceof ApiError && e.status === 404 ? "note.notFound" : "note.offline"));
  }
}

/** What came of opening a mention `[[Título]]` (task 110): opened, none of that title, several to choose, offline. */
export type MentionFound =
  | { kind: "opened" }
  | { kind: "none" }
  | ({ kind: "many" } & TitledFound)
  | { kind: "offline" };

/**
 * What was asked of the titles the notes opened here mention, known with no network too: the record that had each, or
 * `null` for one that may be of two.
 */
export const namedBefore = new Map<string, Named | null>();
/** What the record a mention names is called now, when it is no longer what the mention says. */
export const namedNow = (title: string): string | undefined => namedBefore.get(title)?.title;
/** Asks what the records that had these titles are called now (task 341); `made`: what the answer was made of. */
export async function askNamed(titles: readonly string[]): Promise<NamedFound> {
  const mine = era;
  const got = await agent.dataNamed(titles);
  if (mine !== era) return { now: new Map(), either: [], made: null };
  for (const title of titles) namedBefore.delete(title);
  for (const [title, is] of got.now) namedBefore.set(title, is);
  for (const title of got.either) namedBefore.set(title, null);
  return got;
}

const titledBefore = (is: Named): Titled => ({
  ...is,
  collection: useStore.getState().dataTypes?.find((t) => t.id === is.type)?.name ?? "",
  updated: 0,
  was: true,
});

/**
 * Opens the record a mention names, found by its whole title on the server (D-71): only when one record has it, or none
 * has it now and one had it before it was renamed (task 341); none, or several, are said where the mention is and
 * nothing is opened.
 */
export async function openMention(title: string): Promise<MentionFound> {
  const known = namedBefore.get(title);
  let r: TitledFound | null = null;
  try {
    r = await orKept(null, (a) => a.dataTitled(title));
  } catch {
    // Not in this device's copy, which may not have every collection.
  }
  // Nobody has it in the copy: it may have been renamed, and only what was asked before says to what.
  if (!r || (r.here && !r.rows.length)) {
    if (!known) return { kind: "offline" };
    await openTitled(titledBefore(known), true);
    return { kind: "opened" };
  }
  // One here has it now, and what was asked before says another had it: either, as the server would say.
  if (r.here && known && !r.rows.some((x) => x.id === known.id))
    r = { ...r, rows: [...r.rows, titledBefore(known)], count: r.count + 1 };
  // The only one on this device may not be the only one: it is chosen, not opened as if it were (DT-46).
  const perhaps = r.perhaps || (r.here && known === null && r.count === 1);
  const only = r.count === 1 && !r.missing && !r.unsure && !perhaps ? r.rows[0] : undefined;
  if (only) {
    await openTitled(only, true);
    return { kind: "opened" };
  }
  return r.rows.length
    ? { kind: "many", ...r, ...(perhaps ? { perhaps: true } : {}) }
    : { kind: "none" };
}

/** One of the records a mention names, opened as its own page (a page, a mail as a mail, a note as its page). */
export const openTitled = (r: Titled, inside = false) =>
  r.type === "page" ? openPage(r.id) : openRecord(r.type, r.id, inside);
