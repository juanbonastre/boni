/**
 * What Boni learns of how he takes its calls while a situation of his goes on (docs/situaciones.md §5, «Cómo aprende»,
 * D-180): counted by code, by situation, the last twenty: he took it, put it off or let it go. With four in a row the same
 * way it proposes a rule for that situation, once, on a card of the Bandeja; with three «No es así», to look at its signs.
 * Nothing changes until he says yes, and then it is a rule like the ones that he sets (intention.ts), in sight in its row.
 * It is a learner like the others: «Aprender» stops it, and all of them together propose once a day at most (learning.ts).
 * No model takes part. Of the notices nothing is counted: the phone does not say whether they were read.
 *
 * Counts have no hours, and are left out of the daily copies (`LIVE`).
 */
import { LIVE, type UserStore } from "@boni/store";
import { CALL_RULES, type CallRule, ruleOf, setIntention } from "./intention.ts";
import { learningOn, markSuggested, maySuggest } from "./learning.ts";
import { goingOn, SITUATIONS, situationNames, situationSigns } from "./situations.ts";

/** How he took a call: he spoke, he put it off, or he let it go (nobody touched it, or «Ahora no»). */
export const TAKEN = ["taken", "later", "passed"] as const;
export type Taken = (typeof TAKEN)[number];
/** What it proposes: that calls wait for its end, that they come as a notice, or that he looks at its signs. */
export const HABITS = ["later", "notice", "signs"] as const;
export type Habit = (typeof HABITS)[number];

const LAST = 20;
const IN_A_ROW = 4;
const NOT_SO = 3;

const COUNTS = `${LIVE}situation-habits`;
/** What waits for his answer and what he said no to, by situation. */
const ASKED = "situation-habits";

interface Counted {
  calls: Taken[];
  /** How many «No es así» with these signs, by their ids: with others it counts again from none. */
  notSo?: { n: number; signs: string };
}
interface Answered {
  waits?: Habit;
  no?: Habit[];
}

function read<T>(store: UserStore, key: string): Record<string, T> {
  try {
    const v = JSON.parse(store.setting(key) ?? "{}") as unknown;
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, T>) : {};
  } catch {
    return {};
  }
}
const write = (store: UserStore, key: string, all: Record<string, unknown>) =>
  store.setSetting(key, Object.keys(all).length ? JSON.stringify(all) : null);

const learns = (store: UserStore) => SITUATIONS.on && learningOn(store);

/**
 * How he took a call that rang, for the situation going on that began last. `during`: those he chose that it rings in all
 * the same, where a rule would change nothing.
 */
export function noteCall(
  store: UserStore,
  how: Taken,
  now: number,
  during: readonly string[] = [],
): void {
  if (!learns(store)) return;
  const [last] = goingOn(store, now).sort((a, b) => (b.since ?? 0) - (a.since ?? 0));
  if (!last || during.includes(last.id)) return;
  const all = read<Counted>(store, COUNTS);
  const was = all[last.id];
  all[last.id] = { ...was, calls: [...(was?.calls ?? []), how].slice(-LAST) };
  write(store, COUNTS, all);
}

/** He said «No es así» of what its signs said. */
export function noteNotSo(store: UserStore, id: string): void {
  if (!learns(store)) return;
  const all = read<Counted>(store, COUNTS);
  const signs = situationSigns(store, id).join(" ");
  const was = all[id]?.notSo;
  const n = was?.signs === signs ? was.n + 1 : 1;
  all[id] = { calls: all[id]?.calls ?? [], notSo: { n, signs } };
  write(store, COUNTS, all);
}

const RULE = { later: "later", passed: "notice" } as const satisfies Partial<
  Record<Taken, CallRule>
>;
/** What its counts say now, but what he said no to; null, nothing, or something that its rule says already. */
function saidBy(store: UserStore, id: string, c: Counted, no: readonly Habit[]): Habit | null {
  const last = c.calls.slice(-IN_A_ROW);
  const [how] = last;
  if (how && how !== "taken" && last.length === IN_A_ROW && last.every((x) => x === how)) {
    const set = ruleOf(store, id).calls;
    const changes = !set || CALL_RULES.indexOf(set) < CALL_RULES.indexOf(RULE[how]);
    if (changes && !no.includes(RULE[how])) return RULE[how];
  }
  const { n = 0, signs } = c.notSo ?? {};
  const look = n >= NOT_SO && signs === situationSigns(store, id).join(" ");
  return look && !no.includes("signs") ? "signs" : null;
}

/** One more waits for his answer, if the counts say so and it may be proposed today. */
function propose(store: UserStore, now: number): boolean {
  if (!maySuggest(store, now)) return false;
  const asked = read<Answered>(store, ASKED);
  const there = new Set(situationNames(store).map((s) => s.id));
  for (const [id, c] of Object.entries(read<Counted>(store, COUNTS))) {
    if (!there.has(id) || asked[id]?.waits) continue;
    const habit = saidBy(store, id, c, asked[id]?.no ?? []);
    if (!habit) continue;
    write(store, ASKED, { ...asked, [id]: { ...asked[id], waits: habit } });
    markSuggested(store, now);
    return true;
  }
  return false;
}

/**
 * Each tick, and as one is deleted: what is of a situation that is gone goes, and so does a card that says what is so by
 * now; and what the counts say is proposed, if it may be today. Gives whether what waits for him changed.
 */
export function tidyHabits(store: UserStore, now: number): boolean {
  if (!SITUATIONS.on || !(store.setting(COUNTS) || store.setting(ASKED))) return false;
  const there = new Set(situationNames(store).map((s) => s.id));
  for (const key of [COUNTS, ASKED]) {
    const all = read<unknown>(store, key);
    const left = Object.fromEntries(Object.entries(all).filter(([id]) => there.has(id)));
    if (Object.keys(left).length < Object.keys(all).length) write(store, key, left);
  }
  if (!learns(store)) return false;
  const asked = read<Answered>(store, ASKED);
  const counts = read<Counted>(store, COUNTS);
  let moved = false;
  for (const [id, a] of Object.entries(asked)) {
    if (!a.waits || holds(store, id, a.waits, counts[id])) continue;
    asked[id] = a.no ? { no: a.no } : {};
    moved = true;
  }
  if (moved) write(store, ASKED, asked);
  return propose(store, now) || moved;
}
/** Whether a proposal that waits would still change something. */
function holds(store: UserStore, id: string, habit: Habit, c: Counted | undefined): boolean {
  if (habit === "signs") return !c?.notSo || c.notSo.signs === situationSigns(store, id).join(" ");
  const set = ruleOf(store, id).calls;
  return !set || CALL_RULES.indexOf(set) < CALL_RULES.indexOf(habit);
}

/** The cards of the Bandeja: only ever for a device of his alone. */
export function habitCards(store: UserStore): { situation: string; name: string; habit: Habit }[] {
  if (!learns(store)) return [];
  const asked = read<Answered>(store, ASKED);
  const counts = read<Counted>(store, COUNTS);
  return situationNames(store).flatMap(({ id, name }) => {
    const habit = asked[id]?.waits;
    return habit && holds(store, id, habit, counts[id]) ? [{ situation: id, name, habit }] : [];
  });
}

/** What is counted of each, for its row in «Ajustes». */
export function habitCounts(store: UserStore): Record<string, Record<Taken, number>> {
  const of = (c: Counted) =>
    Object.fromEntries(TAKEN.map((t) => [t, c.calls.filter((x) => x === t).length]));
  return Object.fromEntries(
    Object.entries(read<Counted>(store, COUNTS)).flatMap(([id, c]) =>
      c.calls.length ? [[id, of(c) as Record<Taken, number>]] : [],
    ),
  );
}

/**
 * His answer to a card: «Sí» sets that rule, or takes him to its signs; «No» keeps that one from being proposed again.
 * `gone`: nothing of that waits.
 */
export function answerHabit(store: UserStore, body: unknown, now: number): "ok" | "bad" | "gone" {
  const { situation: id, habit, yes, ...rest } = (body ?? {}) as Record<string, unknown>;
  const is = HABITS.find((h) => h === habit);
  if (typeof id !== "string" || !is || typeof yes !== "boolean" || Object.keys(rest).length)
    return "bad";
  if (!habitCards(store).some((c) => c.situation === id && c.habit === is)) return "gone";
  const asked = read<Answered>(store, ASKED);
  const no = asked[id]?.no ?? [];
  const left = yes ? no : [...no, is];
  write(store, ASKED, { ...asked, [id]: left.length ? { no: left } : {} });
  const all = read<Counted>(store, COUNTS);
  const { calls = [], notSo } = all[id] ?? {};
  // What it was proposed by is answered: it counts again from none.
  if (is === "signs") write(store, COUNTS, { ...all, [id]: { calls } });
  else {
    write(store, COUNTS, { ...all, [id]: { calls: [], ...(notSo ? { notSo } : {}) } });
    if (yes) return setIntention(store, { situation: id, rule: { calls: is } }, now);
  }
  return "ok";
}
