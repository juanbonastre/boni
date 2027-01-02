/**
 * «Elegir» beside a turn's «Deshacer lo que hizo» (D-195): what the turn did, one record each, and the Undo of only the
 * ones he marks. What it changed beside the log and what its automations saved go only with the Undo of it all.
 */
import { didOf, severalDid } from "@boni/agent";
import type { RunAction } from "@boni/entities/shared";
import type { UserStore } from "@boni/store";

/** The most records one list shows and one press takes back. */
const MOST = 200;

export interface Did {
  id: string;
  action: RunAction;
  title: string;
  collection: string;
}

/**
 * What a turn of his did that can be taken back, how many more than the list shows, and how many changed since, which
 * cannot be (`later`); null when the run is not a turn.
 */
export function turnDid(
  store: UserStore,
  run: string,
): { changes: Did[]; more: number; later: number } | null {
  if (store.journal.run(run)?.origin !== "turn") return null;
  const types = store.schema().types;
  const did = didOf(store, run);
  const all = did.filter((d) => !d.later);
  const changes = all.slice(0, MOST).flatMap(({ id, action }): Did[] => {
    const e = store.get(id, { body: false })?.entity;
    const t = e && types[e.type];
    if (!e || !t) return [];
    const title = String(e.values[t.titleField] ?? "").slice(0, 80);
    return [{ id, action, title, collection: t.name }];
  });
  return { changes, more: Math.max(0, all.length - MOST), later: did.length - all.length };
}

/** Takes back what a turn did to these records, all of it or nothing; how many changes, and whether there is more to choose. */
export function undoSome(
  store: UserStore,
  run: string,
  ids: unknown,
  device: string,
): { undone: number; several: boolean } | "bad-request" | "not-found" | "cannot-undo" {
  if (!Array.isArray(ids) || !ids.length || ids.length > MOST) return "bad-request";
  if (!ids.every((x): x is string => typeof x === "string")) return "bad-request";
  if (store.journal.run(run)?.origin !== "turn") return "not-found";
  // One he marked and is not there any more (another window took it back): he marked what he saw, so nothing is done.
  const there = new Set(didOf(store, run).map((d) => d.id));
  if (!ids.every((x) => there.has(x))) return "cannot-undo";
  try {
    const undone = store.undoRun(run, { actor: "user", device }, ids).length;
    return { undone, several: severalDid(store, run) };
  } catch {
    return "cannot-undo";
  }
}
