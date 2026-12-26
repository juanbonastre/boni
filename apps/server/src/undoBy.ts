/**
 * «Deshacer lo que hizo desde…» of «Auditoría» (docs/datos.md DT-17): who changed something since a moment, what
 * taking back all of one of them would do, and doing it. What another changed after stays and is told, by its record
 * and field. It is one run of the owner's hand, so it can be taken back too. The store does the work (undoBy.ts
 * there); what a run changed beside the log goes only with a run undone whole (runUndo.ts).
 */
import { randomUUID } from "node:crypto";
import {
  BODY,
  type Kept,
  SERVER_DEVICE,
  StoreError,
  UNDO_BY_MAX,
  type UserStore,
} from "@boni/store";
import { type AuditNames, names, seenAs } from "./audit.ts";
import { automationIn } from "./systemCollections.ts";

/** The runs of these undos: only one of them is taken back by `back`. */
const RUN = "undo-by-";
/** Whether a change was made by one of these undos: in a record others changed too, the log's own mark does not say it. */
export const isUndoBy = (run: string | null): boolean => !!run?.startsWith(RUN);
/** What stays is told one by one up to here, and counted all. */
const KEPT_TOLD = 100;
/** Boni's own upkeep (a new version's collections, a series' next days) is nobody's to take back. */
const OWN = new Set(["system", `user:${SERVER_DEVICE}`]);

export interface UndoByAnswer {
  changes: number;
  records: number;
  /** What another changed after: `field` null, the whole record; `$body`, its text. `name`: an automation's. */
  kept: (Kept & { type: string; name?: string })[];
  keptAll: number;
  names: AuditNames;
  /** The run that did it, to take it back; null for what it would do. */
  run: string | null;
}

/** An automation's name, by how who did something is written; nothing for anyone else. */
function named(store: UserStore, by: string | null): { name?: string } {
  const id = by === null ? null : automationIn(by);
  const name = id === null ? null : store.journal.automationName(id);
  return name ? { name } : {};
}

/** Who changed something since `since`, the last first, each automation by its name. */
export function undoByActors(store: UserStore, since: number) {
  const actors = store
    .actorsSince(since)
    .filter((a) => !OWN.has(a.who))
    .map((a) => ({ ...a, ...named(store, a.who) }));
  return { actors };
}

type Refused = { error: "bad-request" | "too-many" | "cannot-undo"; max?: number };

/** `{ by, since, dry? }`: takes it back, or says what it would do; `{ back: run }`: takes one of those back. */
export function undoBy(
  store: UserStore,
  device: string,
  body: unknown,
  now: number,
  /** What a run changed beside the log, taken back in another run (agent.ts `undoKept`). */
  kept: (run: string, into?: string) => void,
): UndoByAnswer | { undone: number } | Refused {
  const b = (body ?? {}) as { by?: unknown; since?: unknown; dry?: unknown; back?: unknown };
  const meta = { actor: "user" as const, device };
  if (b.back !== undefined) {
    if (typeof b.back !== "string" || !isUndoBy(b.back)) return { error: "bad-request" };
    if (!store.runUndoable(b.back)) return { error: "cannot-undo" };
    try {
      const undone = store.undoRun(b.back, meta).length;
      kept(b.back);
      return { undone };
    } catch (e) {
      if (e instanceof StoreError) return { error: "cannot-undo" };
      throw e;
    }
  }
  const { by, since } = b;
  if (typeof by !== "string" || !by || OWN.has(by)) return { error: "bad-request" };
  if (typeof since !== "number" || !Number.isInteger(since) || since < 0 || since > now)
    return { error: "bad-request" };
  const dry = b.dry === true;
  const run = `${RUN}${randomUUID()}`;
  try {
    const done = store.undoBy(by, since, { ...meta, run }, { dry });
    if (!dry) for (const r of done.runs) kept(r, run);
    const types = store.typesOf([...new Set(done.kept.map((k) => k.target))]);
    const told = done.kept
      .slice(0, KEPT_TOLD)
      .map((k) => ({ ...k, type: types.get(k.target) ?? k.target, ...named(store, k.by) }));
    return {
      changes: done.changes,
      records: done.records.length,
      kept: told,
      keptAll: done.kept.length,
      names: names(
        store,
        told.map((k) => seenAs(k.target, k.type, k.field && k.field !== BODY ? [k.field] : [])),
      ),
      // None either where what it took back left all as it was: there is nothing to put back.
      run: dry || !store.runUndoable(run) ? null : run,
    };
  } catch (e) {
    if (!(e instanceof StoreError)) throw e;
    return e.code === "too-big"
      ? { error: "too-many", max: UNDO_BY_MAX }
      : { error: "cannot-undo" };
  }
}
