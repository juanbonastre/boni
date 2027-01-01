/**
 * A window that is behind: what was typed over something deleted or changed elsewhere.
 */

import { automationRowTarget, dataRowTarget } from "@boni/views";
import type { DataRow, DataType, DataValue } from "../core/agent.ts";
import { ApiError } from "../core/api.ts";
import { readJson } from "../core/storage.ts";
import { pageWrite, rowWrite, type UnsentWrite, withoutFields } from "../core/unsent.ts";
import type { Waiting } from "../core/waits.ts";
import { away, failing, isKept } from "./connection.ts";
import { openedRow } from "./editing.ts";
import {
  alone,
  HELD_FILE,
  keepUnsent,
  lastSent,
  letGo,
  madeHere,
  unsentKept,
  whyRefused,
} from "./kept.ts";
import { keep } from "./lists.ts";
import { account, get, type Held, set, setUnsent, store, unsent, useStore } from "./state.ts";
import { loadDataTypes, rowEverywhere, rowOf } from "./views.ts";

// ---------- a tab that is behind (task 211): what was typed over something deleted or changed elsewhere ----------
/** The rows in the trash that went there with their collection, and its name, as the server last said. */
const goneWith = new Map<string, string>();
/** The notice says what is in the trash with something typed kept for it (`gone` in the list). */
export function showGone() {
  const s = get();
  const titleOf = (w: UnsentWrite) => {
    const known = s.held.find((h) => h.kind !== "cell" && h.path === w.path);
    if (known && known.kind !== "cell" && known.title) return known.title;
    if (w.kind !== "row")
      return (
        (w.kind === "page" ? w.patch.title : "") ||
        (s.page?.id === w.id ? s.page.title : s.pages?.find((p) => p.id === w.id)?.title) ||
        // Out of the list, and the window loaded again: the name of the copy it was written on.
        (w.kind === "page" ? w.base?.title : "") ||
        ""
      );
    for (const def of s.dataTypes ?? []) {
      const row = rowOf(def.id, w.id) ?? openedRow(w.id) ?? undefined;
      const title = row?.values[def.titleField];
      if (typeof title === "string" && title) return title;
    }
    return s.recent.find((r) => r.id === w.id)?.title ?? "";
  };
  const gone = unsent.flatMap((w): Held[] =>
    w.gone && w.kind !== "new-page"
      ? [
          {
            kind: w.kind,
            path: w.path,
            id: w.id,
            title: titleOf(w),
            ...(w.purged ? { purged: true as const } : {}),
            ...(goneWith.has(w.id) ? { collection: goneWith.get(w.id) as string } : {}),
          },
        ]
      : [],
  );
  const stays = (h: Held) =>
    h.kind === "cell" || (h.away === true && !gone.some((g) => g.path === h.path));
  if (!gone.length && s.held.every(stays)) return;
  set({ held: [...gone, ...s.held.filter(stays)] });
}

/**
 * The server answered that what was written to is in the trash (problem 10): what was typed stays on the screen and
 * kept, it is not sent again by itself, and the notice offers «Restaurar»; deleted for good (task 244), it offers to
 * keep what was typed. False for a row that stands for something else (of «Mis datos», of «Automatizaciones»): refused
 * as before.
 */
export function holdGone(w: UnsentWrite, why: unknown): boolean {
  if (w.kind === "row" && (dataRowTarget(w.id) ?? automationRowTarget(w.id))) return false;
  // Deleted here too: there is nothing to say of what was written in it before.
  if (madeHere.gone(w.id)) {
    letGo([w]);
    setUnsent(unsent.filter((x) => x.path !== w.path));
    keepUnsent();
    return true;
  }
  // Later than the request the server just answered: a list the desktop has from before does not take the mark out.
  // In the trash is a 410 of every server since 0.8.131: a 404 is something no «Restaurar» finds, whether or not it
  // says that it was deleted for good (0.8.134 does not).
  const purged = why instanceof ApiError && why.status === 404;
  const { collection } = whyRefused(why);
  if (collection) goneWith.set(w.id, collection);
  else goneWith.delete(w.id);
  setUnsent(
    unsent.map((x) => {
      if (x.path !== w.path) return x;
      const { purged: _, ...rest } = x;
      const at = Math.max(x.at, Date.now());
      return { ...rest, gone: true, ...(purged ? { purged } : {}), at } as UnsentWrite;
    }),
  );
  failing.delete(w.path);
  keepUnsent();
  showGone();
  return true;
}

/** What the notice took to be in the trash was deleted for good: it says so and no longer offers «Restaurar». */
export function markPurged(id: string) {
  setUnsent(unsent.map((x) => (x.id === id && x.gone ? { ...x, purged: true } : x)));
  if (unsent.some((x) => x.id === id)) keepUnsent();
  set({
    held: get().held.map((h) => (h.id === id && h.kind !== "cell" ? { ...h, purged: true } : h)),
  });
}

/** The write goes again as any other: «Restaurar», or what it was for is back (restored in another tab). */
export function notGone(id: string): UnsentWrite | undefined {
  setUnsent(
    unsent.map((x) => {
      if (x.id !== id) return x;
      const { gone: _, purged: _p, ...rest } = x;
      return rest as UnsentWrite;
    }),
  );
  showGone();
  return unsent.find((x) => x.id === id);
}

/**
 * The fields that changed elsewhere show their new values, and what was typed in them waits in the notice (and in the
 * cell's editor). False, and nothing done, when what was refused is older than what was sent of them since.
 */
export function showChanged(
  w: UnsentWrite,
  changed: { fields: string[]; row: DataRow },
  sent: number,
  turn: number,
): boolean {
  // Changed here again since the request left: that write says it, with what it knows. The same if that one went and
  // was answered before this one.
  const later = unsent.some((x) => x.path === w.path && x.at > sent);
  const fields = changed.fields.filter((f) => lastSent.get(`${w.path} ${f}`) === turn);
  if (later || !fields.length || w.kind !== "row") return false;
  setUnsent(unsent.flatMap((x) => (x.path === w.path ? (withoutFields(x, fields) ?? []) : x)));
  const cells = fields.map(
    (field): Held => ({
      kind: "cell",
      path: w.path,
      id: w.id,
      field,
      typed: w.values[field] ?? null,
      now: changed.row.values[field] ?? null,
    }),
  );
  notHeld(w);
  set({ held: [...get().held, ...cells] });
  // Out of the device's list once the notice's cells are on it: a window gone in between has one of the two.
  const typed = Object.fromEntries(cells.map((c) => [c.kind === "cell" ? c.field : "", null]));
  void heldSaved.then(() => {
    letGo([rowWrite(w.id, typed, undefined, sent)], sent);
    if (unsentKept) keepUnsent();
  });
  rowEverywhere(changed.row, fields);
  return true;
}
export async function columnsHeld(
  path: string,
  id: string,
  values: Record<string, DataValue>,
  e: unknown,
  before: readonly DataType[],
  here: () => boolean,
): Promise<boolean> {
  const read = await loadDataTypes();
  if (!here()) return false;
  const now = read && !isKept("types") ? read : null;
  const noField =
    e instanceof ApiError && e.code === "bad-field" && Object.keys(values).length === 1;
  const gone = (field: string) =>
    now ? !now.some((d) => d.fields.some((f) => f.id === field)) : noField;
  const cells = Object.entries(values).flatMap(([field, typed]): Held[] => {
    // The collection the column was of, not a daughter that had it from her.
    const had = before.filter((d) => d.fields.some((f) => f.id === field));
    const home = had.find((d) => d.fields.some((f) => f.id === field && !f.inherited)) ?? had[0];
    const name = home?.fields.find((f) => f.id === field)?.name;
    if (!home || !name || !gone(field)) return [];
    return [{ kind: "cell", path, id, field, typed, now: null, column: { type: home.id, name } }];
  });
  if (!cells.length) return false;
  set((s) => ({
    held: [
      ...s.held.filter((h) => h.path !== path || h.kind !== "cell" || !(h.field in values)),
      ...cells,
    ],
  }));
  return true;
}

/** What a write that arrived (or a newer refusal) says of leaves the notice. */
export function notHeld(w: UnsentWrite) {
  const held = get().held.filter(
    (h) => h.path !== w.path || (h.kind === "cell" && !(w.kind === "row" && h.field in w.values)),
  );
  if (held.length !== get().held.length) set({ held });
}

/** What was typed in a row and is kept: its values and its text; null when nothing is. */
export function typedInRow(h: Held) {
  const w = unsent.find((x) => x.path === h.path);
  return w?.kind === "row" ? { values: w.values, body: w.body } : null;
}
type HeldCell = Extract<Held, { kind: "cell" }>;
export const cellsOf = (held: readonly Held[]) =>
  held.filter((h): h is HeldCell => h.kind === "cell");
/** A cell as the device keeps it: `by`, the account it was typed in, the only one it is shown to. */
type KeptCell = HeldCell & { by?: string };
const cellOf = (k: KeptCell, user: string) => !k.by || k.by === user;
/** Two windows may each have another value of one column there: both are asked about. */
const sameCell = (a: HeldCell, b: HeldCell) =>
  a.path === b.path && a.field === b.field && JSON.stringify(a.typed) === JSON.stringify(b.typed);
/** One window at a time, where the page can say so: read, changed and written back, two at once would lose a cell. */
const oneAtATime = (job: () => Promise<void>): Promise<void> => alone(HELD_FILE, job);
/** This window shows what others left undecided (the main one; the peek shows only its own). */
export let holdsCells = false;
/** The device has every cell the notice has had. */
export let heldSaved: Promise<void> = Promise.resolve();
export async function heldKept(): Promise<KeptCell[]> {
  const list = await readJson<unknown>(store, HELD_FILE).catch(() => null);
  const ok = (x: unknown): x is KeptCell => {
    const h = x as Partial<Record<string, unknown>> | null;
    return (
      h?.kind === "cell" &&
      [h.path, h.id, h.field].every((v) => typeof v === "string") &&
      h.typed !== undefined &&
      h.now !== undefined
    );
  };
  return Array.isArray(list) ? list.filter(ok) : [];
}

/** This account's cells of the device's in the notice, but for those it has already. */
export function addHeld(cells: readonly KeptCell[]) {
  const news = cells
    .filter((k) => cellOf(k, account) && !cellsOf(get().held).some((h) => sameCell(h, k)))
    .map(({ by: _, ...k }) => k);
  if (news.length) set((s) => ({ held: [...s.held, ...news] }));
}

/**
 * Each change of the notice's cells is written, beside what another window, tab or account left there. `show`: what
 * the last window left undecided (`cells`) is back in the notice.
 */
export function keepHeld(show: boolean, cells: readonly KeptCell[]) {
  holdsCells = show;
  addHeld(cells);
  useStore.subscribe((s, before) => {
    // The account left with them: they wait on the device.
    if (s.held === before.held || away) return;
    const [now, was] = [cellsOf(s.held), cellsOf(before.held)];
    if (JSON.stringify(now) === JSON.stringify(was)) return;
    const by = account;
    heldSaved = heldSaved.then(() =>
      oneAtATime(async () => {
        const left = (await heldKept()).filter(
          (k) => !cellOf(k, by) || ![...now, ...was].some((h) => sameCell(h, k)),
        );
        await keep(HELD_FILE, [...left, ...now.map((h) => (by ? { ...h, by } : h))]);
      }),
    );
  });
}

/** What a page or row that waits is called, as the screens have it. */
export function waitingTitle(w: Waiting): string {
  if (w.drop) return w.drop.title;
  const s = get();
  if (w.kind === "page")
    return (
      w.page?.patch.title ??
      s.pages?.find((p) => p.id === w.id)?.title ??
      w.page?.base?.title ??
      s.recent.find((r) => r.id === w.id)?.title ??
      ""
    );
  for (const def of s.dataTypes ?? []) {
    const v = w.made?.type === def.id ? w.made.values : null;
    const title = { ...(v ?? rowOf(def.id, w.id)?.values), ...w.row?.values }[def.titleField];
    if (typeof title === "string" && title) return title;
  }
  // Of a collection that is not here any more: the first thing written in it.
  const some = Object.values(w.made?.values ?? {}).find((v) => typeof v === "string" && v);
  return s.recent.find((r) => r.id === w.id)?.title || (some as string | undefined) || "";
}

/** What is open here is in the trash, and nothing typed is kept for it: the notice says so while it is open. */
export function showAway(kind: "page" | "row", id: string, purged = false) {
  if (purged && get().held.some((h) => h.id === id && h.kind !== "cell")) return markPurged(id);
  const s = get();
  if (s.held.some((h) => h.id === id && h.kind !== "cell")) return;
  const at = s.side?.id === id ? s.side : s.view.kind === "row" ? s.view : null;
  const def = s.dataTypes?.find((d) => d.id === at?.type);
  const title = kind === "page" ? s.page?.title : def && openedRow(id)?.values[def.titleField];
  const path = kind === "page" ? pageWrite(id, {}, 0).path : rowWrite(id, {}, undefined, 0).path;
  set({
    held: [
      ...s.held,
      {
        kind,
        path,
        id,
        title: typeof title === "string" ? title : "",
        away: true,
        ...(purged ? { purged: true as const } : {}),
      },
    ],
  });
}
