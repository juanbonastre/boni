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

/** `run`: the run it is, null in a test. */
export function situationPort(store: UserStore, run: string | null): SituationPort {
  return {
    set({ situation, when, until, test, outside }) {
      if (outside || (run !== null && fromOutside(store, run))) return "outside";
      const now = Date.now();
      const r = sayByAutomation(store, situation, { when, until, test }, now);
      if (r === "gone") return "gone";
      if (r.turns.length) tellPeople(store, { kind: "situation", turns: r.turns, now });
      return { did: r.did };
    },
  };
}

/**
 * Whether somebody else had a say in a run: what started the first of its chain was not his to decide (the assistant's turn,
 * a situation that others may have written, the failure of another, which others can bring about, a change that somebody
 * else made, or a run that had read something from outside), or any run of the chain, the ones called too, had read
 * something from outside, by what each keeps of its steps so far. A run that is not there any more cannot say.
 */
export function fromOutside(store: UserStore, run: string, seen = new Set<string>()): boolean {
  const top = firstOf(run);
  if (seen.has(top)) return false;
  seen.add(top);
  const r = store.journal.automationRun(top);
  if (!r) return true;
  const change = changeStartOf(r);
  if (change?.others || change?.runs?.some((x) => fromOutside(store, x, seen))) return true;
  const turn = turnStartOf(r);
  const theirs = (l: Label | null) => l?.integrity === "external" || l?.integrity === "model";
  if (turn && [turn.label, turn.path].some(theirs)) return true;
  if (r.startedBy === FORGOTTEN || r.startedBy === "failure") return true;
  if (whatBegan(store, top)?.outside) return true;
  const inside = store.journal.automationRunsInside(top);
  return (
    inside.some((x) => callStartOf(x)?.outside) ||
    [r, ...inside].some((x) => ranOutside(store, x.id))
  );
}
