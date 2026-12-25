/**
 * A turn of the conversation on the new engine (docs/automatizaciones.md AU-143, AU-230, F16): the server's port the
 * account's agent runs a turn's plan through (`AgentOptions.turnEngine`), once `turnRoute` made it an automation.
 *
 * It is a turn, not a run of an automation (decision 19): its origin is the turn's, set by the server and never
 * `automation`; every act goes to `decide` with the turn's counters and limits (`turnPolicy`); what it writes carries
 * the turn's run in the operations' log, so the turn's Undo takes it back; nothing is kept in «Ejecuciones» (the
 * journal of the turn is the agent's, `runs` and `run_steps`). The way back to the old engine is the setting
 * `BONI_TURN_ENGINE=before` (`turnEngineOn`), read once at the server's start.
 */
import { keepsClosed, plannerCollections, type TurnEngine, type TurnOnNew } from "@boni/agent";
import {
  type Box,
  type Change,
  type Collections,
  type PeoplePort,
  type RunDeps,
  resume,
  run,
} from "@boni/automations";
import type { UserStore } from "@boni/store";
import { storeCollections } from "./collections.ts";
import { serverDates } from "./dates.ts";
import { turnPolicy } from "./policy.ts";

/**
 * Whether turns run on the new engine: yes unless the server's setting says `before` (the way back, with no UI). Any
 * other value is the new engine, so a typo never silently picks the old one.
 */
export function turnEngineOn(
  env: Readonly<Record<string, string | undefined>> = process.env,
): boolean {
  return env.BONI_TURN_ENGINE !== "before";
}

/**
 * «Responder» reaches the owner as the turn's reply, which the agent gives the conversation as the engine reaches it
 * (`TurnOnNew.replied`); «Preguntar» is the turn's card in the chat, which the agent paints from the question the
 * run waits on and answers with `TurnOnNew.resume`. Nothing is notified here and nothing waits in the Bandeja: a turn's
 * notice is Boni's action (the translator's `notify`, AU-260), and its question is answered in the chat while the
 * turn lasts.
 */
const TURN_PEOPLE: PeoplePort = {
  notify: async () => {
    throw new Error("a turn on the new engine has no notice");
  },
  waiting: () => 0,
};

/** The port of one account's store: each call runs one turn's plan, as the agent hands it. */
export function turnEngineFor(
  store: UserStore,
  o: { zone: string; box?: Box; locale?: string },
): TurnEngine {
  return (t) => {
    const input = {
      automation: t.automation,
      trigger: "trigger",
      fields: t.fields,
      test: false,
      // A turn is his hand: what he wrote started it.
      startedBy: "user" as const,
    };
    const deps: RunDeps = {
      policy: turnPolicy(
        t.origin,
        t.own,
        t.counters,
        t.limits,
        (step, request, decision) => t.decided({ step, request, decision }),
        (step) => t.walked(step),
      ),
      collections: turnCollections(t.planned ? keepsClosed(store) : store, o.zone, t),
      clock: {
        now: () => Date.now(),
        zone: o.zone,
        sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
      },
      dates: serverDates,
      own: t.own,
      locale: o.locale ?? "es",
      ...(o.box ? { box: o.box } : {}),
      people: TURN_PEOPLE,
      boni: t.boni,
      replied: t.replied,
      confirms: t.confirms,
      // The translator's «Fin de rama» closes each condition's branch (AU-258).
      turn: true,
    };
    return t.resume ? resume(input, deps, t.resume.kept, t.resume.answers) : run(input, deps);
  };
}

/**
 * The person's store as the turn's collections, in the planner's shape (AU-257, `plannerCollections`): what it writes
 * carries the turn's run and, like each change of the old engine, an audit action of its own; and each read is told
 * to the agent (`TurnOnNew.read`) before the engine has it, with the notes and fields the old engine's audit said, so
 * the turn's audit says what it saw and P12 counts what it read, as before (AU-143).
 */
function turnCollections(store: UserStore, zone: string, t: TurnOnNew): Collections {
  let action: number | undefined;
  const inner = storeCollections(store, {
    actor: "agent",
    device: t.origin.device ?? null,
    zone,
    own: t.own,
    run: t.run,
    action: () => action,
    storeOrder: true,
    body: true,
  });
  const planner = plannerCollections(store, inner, t.read);
  // The tool of before each write stands for, as the audit named it there: a row to the trash is `entities.delete`.
  const toolOf = (c: Change) =>
    c.kind === "create"
      ? "entities.create"
      : c.kind === "update"
        ? "entities.update"
        : "entities.delete";
  const writing = async <T>(tool: string, f: () => Promise<T>): Promise<T> => {
    action = t.write(tool);
    try {
      return await f();
    } finally {
      action = undefined;
    }
  };
  return {
    shape: (c) => planner.shape(c),
    find: (q) => planner.find(q),
    get: (c, id) => planner.get(c, id),
    aggregate: (q) => planner.aggregate(q),
    apply: (change, values) => writing(toolOf(change), () => planner.apply(change, values)),
    applyAll: (changes) =>
      writing(toolOf(changes[0]?.change ?? { kind: "create", collection: "", fields: {} }), () =>
        planner.applyAll(changes),
      ),
  };
}
