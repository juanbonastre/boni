/**
 * What Boni said or read before, as a model may have it now (docs/nucleo.md §7.3): a conversation keeps its replies with
 * the labels of the day they were given, and a turn that waits for the owner keeps the rows it read; he may have closed
 * them to the models since. Whoever gives a model the turns before this one, or what this one read, asks here.
 */
import type { Label } from "@boni/entities";
import type { UserStore } from "@boni/store";
import { type HistoryTurn, history } from "./conversations.ts";
import type { Plan, Step } from "./plan.ts";
import { type Closed, closedNow, UNNAMED_READS } from "./tools.ts";
import { goesBy } from "./turnEngine.ts";
import { eachField, type Val } from "./values.ts";

const kept = (l: Label): Label => ({ ...l, noModel: true });

/** `v` closed to the models in every part, the lists' and records' own labels too. */
export function closedWhole(v: Val): Val {
  if (v.t === "v")
    return {
      ...v,
      label: kept(v.label),
      ...(v.asked ? { asked: eachField(v.asked, closedWhole) } : {}),
    };
  if (v.t === "list") return { ...v, label: kept(v.label), items: v.items.map(closedWhole) };
  return {
    ...v,
    label: kept(v.label),
    fields: Object.fromEntries(Object.entries(v.fields).map(([k, x]) => [k, closedWhole(x)])),
  };
}

/** Whether a row is closed to the models: which it is, or anything it says. */
export const closedRow = (v: Val): boolean =>
  !!v.label.noModel ||
  Object.values((v.t === "rec" ? v.fields : v.t === "v" ? v.asked : null) ?? {}).some(closedRow);

/**
 * The replies of an earlier turn the planner is told of (D-133): one that something closed decided is not there at all,
 * since that Boni said it tells of it. Of a list found among some closed rows, those that are open, as if the others did
 * not exist; and of a closed record in any other, that it is there but no field (which it has filled in is something of
 * it).
 */
export function repliesTold(replies: HistoryTurn["replies"]): HistoryTurn["replies"] {
  const told = (v: Val): Val => {
    if (v.t === "v") return v;
    if (v.t === "list") {
      const { noModel, ...open } = v.label;
      const items = noModel ? v.items.filter((x) => !closedRow(x)) : v.items;
      return { ...v, label: open, items: items.map(told) };
    }
    return {
      ...v,
      fields: Object.fromEntries(
        Object.entries(v.fields).flatMap(([k, x]) => (x.label.noModel ? [] : [[k, told(x)]])),
      ),
    };
  };
  return replies
    .filter((r) => !r.closed)
    .map((r) => ({
      ...r,
      data: Object.fromEntries(Object.entries(r.data).map(([k, v]) => [k, told(v)])),
    }));
}

/** Whether what a plan reads decides something of what it says: it goes by a value (`goesBy`), or looks for some. */
const decides = (plan: unknown): boolean => {
  const steps = (plan as { steps?: unknown } | null)?.steps;
  if (!Array.isArray(steps)) return false;
  // A turn as a loop (D-176): all it did after a look was chosen by what it had seen.
  if ((plan as Plan).looks) return true;
  try {
    return (steps as Step[]).some(
      (s) => goesBy(s) || (s.op === "call" && Object.keys(s.args).some((k) => LOOKS_FOR.has(k))),
    );
  } catch {
    return true;
  }
};
/** The arguments of a read that choose what it finds. */
const LOOKS_FOR: ReadonlySet<string> = new Set(["field", "where", "sort", "text"]);

/** `v` with each value closed to the models that `closed` says, wherever it is. */
function closing(v: Val, closed: (leaf: Extract<Val, { t: "v" }>) => boolean): Val {
  if (v.t === "v") return closed(v) ? { ...v, label: kept(v.label) } : v;
  if (v.t === "list") return { ...v, items: v.items.map((x) => closing(x, closed)) };
  return {
    ...v,
    fields: Object.fromEntries(Object.entries(v.fields).map(([k, x]) => [k, closing(x, closed)])),
  };
}

/** Every text of a plan, the collections it names among them. */
const wordsOf = (x: unknown): string[] =>
  typeof x === "string" ? [x] : x && typeof x === "object" ? Object.values(x).flatMap(wordsOf) : [];

/**
 * What a turn's run read that is closed now, by who had it in clear: `any`, someone in the run; `model`, one of its
 * models. `unsaid`: its plan names a collection where something was closed after it ran, so what it computed from
 * several records (a sum, a count) and no record or audit says where from may be of it. So may what it said from a tool
 * that names none (`UNNAMED_READS`) or from the screen, when he closed anything since.
 */
function sawClosed(store: UserStore, run: string, closed: Closed) {
  const actions = store.audit.actions({ run, limit: 1000 });
  const seen = store.audit.accessOf(actions.map((a) => a.seq));
  const saw = (of: typeof actions) =>
    closed.any(
      of.flatMap((a) =>
        (seen.get(a.seq) ?? [])
          .filter((s) => s.fields.length > 0 || s.body === "text" || s.files.length > 0)
          .map((s) => s.entity),
      ),
    );
  const ran = store.journal.run(run);
  const words = ran ? wordsOf(ran.plan) : [];
  const unnamed = words.some((w) => UNNAMED_READS.has(w) || w.startsWith("$screen"));
  return {
    any: saw(actions),
    model: saw(actions.filter((a) => a.by.startsWith("model:"))),
    unsaid: !!ran && (closed.named(words, ran.started) || (unnamed && closed.since(ran.started))),
    // Closed before it ran, the turn itself kept what it decided from the next (`RunState.closed`).
    decides: !!ran && closed.since(ran.started) && decides(ran.plan),
  };
}

const leavesOf = (v: Val): Extract<Val, { t: "v" }>[] =>
  v.t === "v"
    ? [v, ...Object.values(v.asked ?? {}).flatMap(leavesOf)]
    : (v.t === "list" ? v.items : Object.values(v.fields)).flatMap(leavesOf);

/**
 * Whether the owner has closed to the models something of `vals` since the turn `run` read it: a turn that waits for his
 * answer goes on with the rows it had, and no reader may get them then (task 252). A value read from a record goes by
 * that record. One that says none (a total, a joined text, a model's words) goes by what the run saw until now: also
 * what the plan or he wrote, as nothing tells it from a total, and then the turn stops rather than say too much.
 */
export function closedSinceRead(store: UserStore, run: string, vals: readonly Val[]): boolean {
  const closed = closedNow(store);
  if (!closed.some) return false;
  const leaves = vals.flatMap(leavesOf);
  const from = leaves.map((v) => [...(v.from ? [v.from] : []), ...(v.refs ?? [])].map((x) => x.e));
  if (closed.any(from.flat())) return true;
  const said = store.journal.run(run);
  if (!said || !closed.since(said.started)) return false;
  if (from.every((ids) => ids.length)) return false;
  const saw = sawClosed(store, run, closed);
  return saw.any || saw.unsaid;
}

/**
 * The last `n` turns of a conversation for a model (`history`), with what the owner closed to them since marked so. A
 * value read from a record goes by that record. One made in the turn from several (a sum, a joined text), and the words a
 * model wrote, say no record: they go by what the turn, or its models, saw then (the audit) and by the collections its
 * plan names, so a turn that answers from an earlier one's answer is closed with it. `ranClosed`: whether what a turn's
 * run started (an automation, AU-142) read something closed since: nothing here says which of its answers that was.
 * A turn that went by what it read (a condition, a list walked) is closed whole with it: that it said something at all may
 * be what the closed thing decided (D-133).
 */
export function historyNow(
  store: UserStore,
  id: string,
  n = 10,
  ranClosed?: (run: string) => boolean,
  /** That run was told what he was doing, which he has closed since (D-180): what it said is not told again. */
  toldDoing?: (run: string) => boolean,
): HistoryTurn[] {
  const turns = history(store, id, n).map((t) =>
    t.run && toldDoing?.(t.run)
      ? { ...t, replies: t.replies.map((r) => ({ ...r, closed: true as const })) }
      : t,
  );
  const closed = closedNow(store);
  if (!closed.some) return turns;
  // A total closed since was in the history the turns after it were planned with, and nothing says who used it.
  let told = false;
  return turns.map((t) => {
    const saw = !t.run
      ? { any: false, model: false, unsaid: false, decides: false }
      : ranClosed?.(t.run)
        ? { any: true, model: true, unsaid: true, decides: true }
        : sawClosed(store, t.run, closed);
    told ||= saw.unsaid;
    const whole = saw.decides && (saw.any || saw.unsaid);
    const isClosed = (v: Extract<Val, { t: "v" }>) => {
      const from = [...(v.from ? [v.from] : []), ...(v.refs ?? [])].map((f) => f.e);
      if (from.length) return closed.any(from);
      return (v.derived ? saw.any : saw.model) || told;
    };
    return {
      ...t,
      replies: t.replies.map((r) => ({
        ...r,
        ...(whole ? { closed: true as const } : {}),
        data: Object.fromEntries(
          Object.entries(r.data).map(([k, v]) => [
            k,
            whole ? closedWhole(v) : closing(v, isClosed),
          ]),
        ),
      })),
    };
  });
}
