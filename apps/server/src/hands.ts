/**
 * Whether a write was his (D-180): what decides who may interrupt him counts his hand and what code does with his data,
 * never what others wrote. His hand is a personal device of his, or his «Sí» in the Bandeja. A shared device writes in his
 * name too, and the log says only which device it was: whoever knows the devices tells which ones are shared (`onShared`).
 */
import type { Integrity } from "@boni/entities";
import { byOf, type LogRow, SERVER_DEVICE, type UserStore } from "@boni/store";
import { aloneRuns } from "./autoAccept.ts";

/** Typed by him, worked out by Boni's code from what is his, or brought in by him. */
const HIS: readonly Integrity[] = ["user", "own", "imported"];

const shared = new WeakMap<UserStore, (device: string) => boolean>();
/** Who says that a device, by its name, is not his alone (the server's host). */
export const onShared = (store: UserStore, is: (device: string) => boolean): void =>
  void shared.set(store, is);

/** Whether his hand wrote it: not an assistant, a model, somebody else, a shared device, nor Boni accepting on its own. */
export function byHisHand(
  store: UserStore,
  w: Pick<LogRow, "actor" | "device" | "run"> & { by: string | null },
): boolean {
  const his = (device: string | null) => device === null || !shared.get(store)?.(device);
  // What he accepted is written by the assistant's code, in a run that says so.
  const run = w.run === null ? null : store.journal.run(w.run);
  if (run?.origin === "accepted") return his(run.device) && !aloneRuns(store).has(run.id);
  const hand = byOf("user", w.device);
  return w.actor === "user" && (w.by ?? hand) === hand && his(w.device);
}

/** What puts an event in a calendar, and what it is there (`CalendarSource.decides`). */
export interface Decides {
  /** The fields that say it, by their ids. */
  fields: readonly string[];
  /** The other events of its series that say the same in a field, the first made first. */
  like: (field: string) => readonly string[];
}

/** For `lastOf`, beside the fields: where the record is, by who moved it to that collection or brought it back. */
const PLACE = "$place";
/** The last operation that wrote each field of a record. */
function lastOf(store: UserStore, id: string): ReadonlyMap<string, LogRow> {
  const last = new Map<string, LogRow>();
  for (const op of store.log({ target: id })) {
    // One made says the whole record, and one changed what changed.
    const after = op.after as {
      values?: object;
      type?: string;
      entity?: { values?: object };
    } | null;
    for (const f of Object.keys(after?.entity?.values ?? after?.values ?? {})) last.set(f, op);
    if (after?.type !== undefined || op.kind === "restore") last.set(PLACE, op);
  }
  return last;
}

/** As many of a series as are read, each minute, to tell whose is what the server copied: the first made are who began it. */
const SERIES_READ = 100;

/**
 * Whether others wrote what a record holds now in one of these fields, by who wrote it last, or put it where it is. What
 * an automation of his or the server itself wrote is as its label says: taken from a mail, it is not his. An event that
 * the server added to a series is as the one it was copied from.
 */
export function othersWrote(store: UserStore, id: string, { fields, like }: Decides): boolean {
  const e = store.get(id, { body: false });
  if (!e || !fields.length) return true;
  const last = lastOf(store, id);
  const read = new Map<string, ReadonlyMap<string, LogRow>>();
  /** By the first of the series that says the same there and that the server did not write. */
  const copied = (f: string): boolean => {
    for (const other of like(f).slice(0, SERIES_READ)) {
      const of = read.get(other) ?? lastOf(store, other);
      read.set(other, of);
      if ((of.get(f)?.device ?? SERVER_DEVICE) !== SERVER_DEVICE)
        return othersWrote(store, other, { fields: [f], like: () => [] });
    }
    return false;
  };
  return [...fields, PLACE].some((f) => {
    const op = last.get(f);
    const is = e.labels[f]?.integrity;
    // Nothing says who: what was there before there was a log.
    if (!op) return is !== undefined && !HIS.includes(is);
    if (op.device === SERVER_DEVICE && f !== PLACE && copied(f)) return true;
    const codes =
      op.device === SERVER_DEVICE ||
      op.by.startsWith("automation:") ||
      op.by === "import" ||
      (op.run !== null && store.journal.automationRun(op.run) !== null);
    // Accepted in the Bandeja, it is his, whatever it came from.
    if (op.device !== SERVER_DEVICE && byHisHand(store, op)) return false;
    return !codes || (is !== undefined && !HIS.includes(is));
  });
}
