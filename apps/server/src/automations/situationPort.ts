/**
 * How «Empezar o acabar una situación» of a run reaches the owner's situations (docs/situaciones.md §4.2, D-180;
 * @boni/automations' situationSet.ts): refused when the run, or another of its chain, read something from outside or was not
 * his to start. What begins or ends by it is told once the step is over (waits.ts `PeopleEvent`), for whoever starts
 * what waits for that (agent.ts): asked for from here, it would wait for the run that asks.
 */
import { FORGOTTEN, type SituationPort } from "@boni/automations";
import type { Label } from "@boni/entities";
import type { UserStore } from "@boni/store";
import { sayByAutomation, whatBegan } from "../situations.ts";
import { callStartOf, changeStartOf, firstOf, ranOutside, turnStartOf } from "./calls.ts";
import { tellPeople } from "./waits.ts";

/** `run`: the run it is, null in a test; `his`: on a personal device, the only one that a test tells how it stands. */
export function situationPort(store: UserStore, run: string | null, his: boolean): SituationPort {
  return {
    set({ situation, when, until, test, outside }) {
      if (outside || (run !== null && fromOutside(store, run))) return "outside";
      const now = Date.now();
      const r = sayByAutomation(store, situation, { when, until, test }, now);
      if (r === "gone") return "gone";
      if (test && !his) return { did: true };
      if (r.turns.length) tellPeople(store, { kind: "situation", turns: r.turns, now });
      return { did: r.did };
    },
  };
}

/**
 * Whether somebody else had a say in a run: what started the first of its chain was not his to decide (the assistant's turn,
 * a situation that others may have written, the failure of another, which others can bring about, a change that somebody
 * else made, or a run that had read something from outside), or any run of the chain, the ones called too, had read
 * something from outside, by what each keeps of its steps so far. A run that is not there any more, or whose steps were
 * let go (AU-103), cannot say. `way`: also when a model decided the way of any of its steps, for a run that made what
 * starts another: which of its steps did it is not known.
 */
export function fromOutside(
  store: UserStore,
  run: string,
  o: { way?: true } = {},
  seen = new Set<string>(),
): boolean {
  const top = firstOf(run);
  if (seen.has(top)) return false;
  seen.add(top);
  const r = store.journal.automationRun(top);
  if (!r) return true;
  const change = changeStartOf(r);
  const makers = (x: string) => fromOutside(store, x, { way: true }, seen);
  if (change?.others || change?.runs?.some(makers)) return true;
  // One that another had called, repeated by his hand on its own: what that one had read counts as it did then.
  const call = callStartOf(r);
  if (call && (call.outside || fromOutside(store, call.run, o, seen))) return true;
  const turn = turnStartOf(r);
  const theirs = (l: Label | null) => l?.integrity === "external" || l?.integrity === "model";
  if (turn && [turn.label, turn.path].some(theirs)) return true;
  if (r.startedBy === FORGOTTEN || r.startedBy === "failure") return true;
  if (whatBegan(store, top)?.outside) return true;
  const inside = store.journal.automationRunsInside(top);
  return (
    inside.some((x) => callStartOf(x)?.outside) ||
    [r, ...inside].some((x) => x.pruned !== null || ranOutside(store, x.id, !!o.way))
  );
}

/** Whether a run, or one that made what started it, is not over: what it reads yet may be from outside. */
export function stillGoing(store: UserStore, run: string, seen = new Set<string>()): boolean {
  const top = firstOf(run);
  if (seen.has(top)) return false;
  seen.add(top);
  const r = store.journal.automationRun(top);
  if (!r) return false;
  return (
    ["queued", "running", "waiting"].includes(r.state) ||
    !!changeStartOf(r)?.runs?.some((x) => stillGoing(store, x, seen))
  );
}
