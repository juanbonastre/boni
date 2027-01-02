/**
 * What a run did to his records that is still there, one entry each (D-195): what «Elegir» lists and whether there is
 * anything to choose.
 */
import type { RunAction } from "@boni/entities/shared";
import type { UserStore } from "@boni/store";

type State = { values?: Record<string, unknown>; body?: unknown; type?: unknown } | null;

/** One record of a run; `later`, something else changed it since, and what the run did to it can't be taken back. */
export interface DidRecord {
  id: string;
  action: RunAction;
  later?: true;
}

/**
 * The records a run changed, as it left them. Not there: one it left as it found it (an appointment moved and put back),
 * and one deleted for good.
 */
export function didOf(store: UserStore, run: string): DidRecord[] {
  const ops = new Map<string, ReturnType<UserStore["runOps"]>>();
  for (const o of store.runOps(run))
    if (!o.undone) ops.set(o.target, [...(ops.get(o.target) ?? []), o]);
  const twice = [...ops].filter(
    ([, all]) => all.length > 1 && all.every((o) => o.kind === "update"),
  );
  const same = asItWas(store, run, new Map(twice.map(([id, all]) => [id, all.map((o) => o.seq)])));
  return [...ops].flatMap(([id, all]) => {
    const kinds = all.map((o) => o.kind);
    const made = kinds[0] === "create";
    const last = kinds.findLast((x) => x === "delete" || x === "restore");
    if (!store.get(id, { body: false }) || same.has(id) || (made && last === "delete")) return [];
    const later = store.changedSince(all.at(-1)?.seq ?? 0);
    return [
      {
        id,
        action: made ? "create" : (last ?? "update"),
        ...(later ? { later: true as const } : {}),
      },
    ];
  });
}

/**
 * Whether there is something to choose: it changed more than one record. Asked of every turn of a conversation each time
 * it is read, so by the operations' heads alone, never by what they wrote (A-15).
 */
export function severalDid(store: UserStore, run: string): boolean {
  if (!run) return false;
  return new Set(store.runOps(run).flatMap((o) => (o.undone ? [] : [o.target]))).size > 1;
}

/** Of these records, by the operations of the run still in place, the ones whose every field it left as it found it. */
function asItWas(store: UserStore, run: string, ops: ReadonlyMap<string, number[]>): Set<string> {
  if (!ops.size) return new Set();
  const was = new Map<string, Map<string, string>>();
  const is = new Map<string, Map<string, string>>();
  const say = (x: unknown) => JSON.stringify(x ?? null);
  const parts = (s: State): [string, string][] => [
    ...Object.entries(s?.values ?? {}).map(([f, v]): [string, string] => [`v:${f}`, say(v)]),
    ...(s?.body === undefined ? [] : [["body", say(s.body)] as [string, string]]),
    ...(s?.type === undefined ? [] : [["type", say(s.type)] as [string, string]]),
  ];
  for (const o of store.log({ run })) {
    if (!ops.get(o.target)?.includes(o.seq)) continue;
    const before = was.get(o.target) ?? new Map<string, string>();
    const after = is.get(o.target) ?? new Map<string, string>();
    for (const [f, v] of parts(o.before as State)) if (!before.has(f)) before.set(f, v);
    for (const [f, v] of parts(o.after as State)) after.set(f, v);
    was.set(o.target, before);
    is.set(o.target, after);
  }
  return new Set(
    [...ops.keys()].filter((id) => {
      const after = [...(is.get(id) ?? [])];
      return after.length > 0 && after.every(([f, v]) => (was.get(id)?.get(f) ?? "null") === v);
    }),
  );
}
