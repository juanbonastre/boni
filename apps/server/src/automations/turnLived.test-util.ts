// The turns of the differential tests (docs/automatizaciones.md AU-230, AU-265, AU-267; turn.test.ts, turnSteps.test.ts):
// one turn lived on one engine with the owner's answers, everything it left said whole and alike whatever ids and hours its
// store made, and what the old engine left of each, kept in a file so the comparison goes on without it.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  Agent,
  type AskAnswer,
  type AskView,
  fakePlanner,
  type LiveEvent,
  type Origin,
  type Plan,
  ScriptedProvider,
  type Val,
} from "@boni/agent";
import type { Label } from "@boni/entities";
import type { UserStore } from "@boni/store";
import { jsBox } from "../../../../packages/agent/test/convert.test-util.ts";
import { serverRegistry } from "../actions.ts";
import { MONEY_ACTIONS } from "../money/monthActions.ts";
import { NOW, PEDIDO, ZONE } from "./run.test-util.ts";
import { turnEngineFor } from "./turn.ts";

export const TURN: Origin = { kind: "turn", trust: "personal", device: "d_portatil" };

/** One turn of the differential tests: its plan, what he answers and what is around it. */
export interface Case {
  name: string;
  /** Why it runs step by step (`TURN_STEPS`); null, as the translator says it. */
  why: string | null;
  /** How many of its acts wait in the Bandeja (P4), on both. */
  proposes?: number;
  plan: Plan;
  text?: string;
  prepare?: (s: UserStore) => void;
  limits?: ConstructorParameters<typeof Agent>[0]["limits"];
  /** What he does while it waits, in order: his answer to a question, `yes` or `no` to a card, or a change of his in the data. */
  answers?: (AskAnswer | "yes" | "no" | ((s: UserStore) => void))[];
  /** How it ends, on both. */
  ends?: string;
  /** He presses «Parar» as this step is written. */
  stopAt?: string;
  /** The file his answer to a question gives. */
  file?: Val;
  /** A page's button he pressed, with what it binds. */
  button?: (s: UserStore) => { plan: Plan; bind: Record<string, Val>; lit: Label };
  /** His reading guide for mail, as it is in the store at each moment. */
  guide?: (s: UserStore) => Val;
  /** What he has on screen as he writes. */
  screen?: Val;
  /** Where he writes from; his own device without it. */
  origin?: Origin;
  /** The port has no box, so the engine refuses a document with an expression. */
  boxless?: true;
  /** The decider is not sure, so a `classify` with `ask` asks him. */
  unsure?: true;
}

/** Whether he does something while the turn waits, so a server started again in between must go on with it. */
export const waits = (c: Case): boolean => !!c.answers?.some((a) => typeof a !== "function");

/**
 * What a turn left, without what is told only to who watched it before his answer: the question answered, and an end with
 * nothing more run. That is said to the call that asked, which no server started since has; the turn's `result` says both.
 */
export const toldAfter = (all: Record<string, unknown>): Record<string, unknown> => ({
  ...all,
  events: (all.events as LiveEvent[]).filter(
    (e) => e.type !== "end" && (e.type !== "reply" || e.reply.component !== "asked"),
  ),
});

const HOURS = new Set(["at", "ms", "seq", "expires", "created", "decided"]);
/** The mark a card carries of what it shows (`AskView.seen`), its ids among it. */
const MARK = /^[0-9a-f]{32}$/;
/** `x` with every id each store made for itself said by its place, in the order they come, and without hours. */
function plainly(x: unknown): unknown {
  const names = new Map<string, string>();
  const named = (id: string) => {
    const had = names.get(id);
    if (had) return had;
    const n = `<${names.size}>`;
    names.set(id, n);
    return n;
  };
  const text = JSON.stringify(x, (k, v) =>
    (HOURS.has(k) && typeof v !== "object") || (k === "seen" && MARK.test(v)) ? undefined : v,
  );
  const id = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|\b[a-z]_[0-9a-z]{26}\b/g;
  return JSON.parse(text.replace(id, (found) => named(found)));
}

const valuesOf = (e: { values: unknown; body?: unknown }) =>
  JSON.stringify([e.values, e.body ?? null]);

/**
 * One engine's turn of `c` with his answers over `store`, and everything it left. On the new one the old one's list of
 * steps is out of reach: a turn that went to it, whole or in a rehearsal, fails. `restarts`: the server is started again
 * before each thing he does, so another agent, with nothing in memory, takes his answer (task 276).
 */
export async function lived(store: UserStore, c: Case, onNew: boolean, restarts = false) {
  c.prepare?.(store);
  const before = new Map(store.list(PEDIDO).map((e) => [e.entity.id, e.entity.version]));
  /** The rows made, changed or put in the trash since the turn began, and how many there are. */
  const changed = () => {
    const now = store.list(PEDIDO).map((e) => e.entity);
    const here = new Set(now.map((e) => e.id));
    return {
      n: now.length,
      rows: now.filter((e) => before.get(e.id) !== e.version),
      gone: [...before.keys()].filter((id) => !here.has(id)),
    };
  };
  const types = () =>
    Object.values(store.schema().types).map((t) => JSON.stringify([t.key, t.name, !!t.archived]));
  const typesBefore = new Set(types());
  const wereValues = new Map(store.list(PEDIDO).map((e) => [e.entity.id, valuesOf(e.entity)]));
  /** «Deshacer» on the turn, whole: how many operations it takes back, and what is still not as it was before it. */
  const undone = () => {
    if (!store.runUndoable(r.run)) return null;
    const n = agent.undoRun(r.run).length;
    const now = store.list(PEDIDO).map((e) => e.entity);
    return {
      n,
      rows: now.filter((e) => wereValues.get(e.id) !== valuesOf(e)).map((e) => e.values),
      gone: wereValues.size - now.filter((e) => wereValues.has(e.id)).length,
      types: types().filter((t) => !typesBefore.has(t)),
    };
  };
  const decided: unknown[] = [];
  const took: [string, string | null][] = [];
  const events: LiveEvent[] = [];
  const reads: string[] = [];
  const reader = new ScriptedProvider("lector", (req) => {
    const i = (req.input ?? {}) as {
      marker?: string;
      content?: string;
      options?: string[];
      count?: number;
      guide?: { instructions?: string };
    };
    const text = String(i.content ?? "")
      .split(`<<${i.marker}>>`)
      .join("")
      .trim();
    reads.push(`${req.kind}: ${text}`);
    const n = [...text].length;
    if (req.kind === "classify") return { choice: i.options?.[0] };
    if (req.kind === "label_each")
      return {
        choices: Array.from({ length: i.count ?? 0 }, (_, k) => ({
          n: k + 1,
          choice: i.options?.[0],
        })),
      };
    if (req.kind === "extract_tasks" && text === "Un boletín") return { tasks: [] };
    if (req.kind === "extract_tasks")
      return {
        tasks: [
          {
            title: i.guide?.instructions ?? `Tarea de ${n} letras`,
            due: null,
            sender: null,
            message_id: null,
          },
        ],
      };
    if (req.kind === "summarize_each")
      return {
        items: Array.from({ length: i.count ?? 0 }, (_, k) => ({ line: `Línea ${k + 1}` })),
      };
    return { text: `Leídas ${n} letras` };
  });
  const started = (): Agent => {
    const it = new Agent({
      ...(c.limits ? { limits: c.limits } : {}),
      store,
      registry: serverRegistry(),
      // As the server gives it while nothing has failed (A-53).
      idle: () => ["server.failures", "schema.set_quick", ...MONEY_ACTIONS],
      planner: fakePlanner([c.plan]),
      reader,
      ...(c.unsure
        ? {
            decider: new ScriptedProvider("decisor", (req) => {
              const { questions } = req.input as {
                questions: Record<string, { criteria: Record<string, string> }>;
              };
              return Object.fromEntries(
                Object.entries(questions).map(([k, q]) => [
                  k,
                  { choice: Object.keys(q.criteria)[0], confidence: 0.4 },
                ]),
              );
            }),
          }
        : {}),
      // A fixed instant: a reader is told the day, and what it is told is counted in the audit.
      now: () => NOW,
      tz: ZONE,
      fileOf: () => c.file ?? null,
      readingGuide: () => c.guide?.(store) ?? null,
      // The data's writer, as the server gives it (`AgentHost.service`).
      services: (name, { run }) =>
        name === "data" ? { store, figures: () => null, meta: { actor: "agent", run } } : null,
      onDecide: ({ run, step, request, origin, decision }) => {
        if (c.stopAt && step === c.stopAt) agent.stop(run);
        decided.push({
          step,
          tool: request.tool?.name ?? null,
          args: request.args,
          control: request.control,
          rows: request.rows ?? null,
          ...(request.dry ? { dry: true } : {}),
          origin,
          decision,
        });
      },
      ...(onNew
        ? {
            turnEngine: turnEngineFor(store, {
              zone: ZONE,
              ...(c.boxless ? {} : { box: jsBox() }),
            }),
            onTurnEngine: (_run: string, e: string, why: string | null) => took.push([e, why]),
          }
        : {}),
    });
    if (onNew)
      (it as unknown as { runSteps: () => never }).runSteps = () => {
        throw new Error("a step of the turn ran on the old engine");
      };
    return it;
  };
  let agent = started();
  const live = (e: LiveEvent) => events.push(e);
  let r = await agent.turn({
    text: c.text ?? "Hazlo",
    origin: c.origin ?? TURN,
    live,
    ...(c.screen ? { screen: c.screen } : {}),
    ...(c.button ? { button: c.button(store) } : {}),
  });
  const cards: unknown[] = [];
  for (const a of c.answers ?? []) {
    if (typeof a === "function") {
      a(store);
      continue;
    }
    if (restarts) agent = started();
    // The card, and what the turn had changed when it was shown.
    cards.push([r.pending, changed()]);
    const id = (r.pending as { id?: string } | null)?.id ?? "";
    r =
      a === "yes"
        ? await agent.confirm(r.run, id, "personal", live)
        : a === "no"
          ? agent.decline(r.run, id)
          : await agent.answer(r.run, (r.pending as AskView | null)?.id ?? "", a, undefined, live);
  }
  const journal = store.journal;
  const actions = store.audit.actions({ run: r.run });
  const were = [...before.keys()];
  const order = [...were, ...store.list(PEDIDO).map((e) => e.entity.id)];
  const at = (id: string) => order.indexOf(id);
  const seen = store.audit.accessOf(actions.map((a) => a.seq));
  const { were: _, ...all } = plainly({
    // First, so a row has the same name in all that follows: the audit gives the rows it saw by their ids.
    were,
    rows: changed(),
    types: types().filter((t) => !typesBefore.has(t)),
    memory: store.list("memory").map((e) => e.entity.values),
    result: r,
    cards,
    decided,
    events,
    reads,
    proposals: r.proposals.map((id) => {
      const p = journal.proposal(id);
      // Its origins come in the order of the rows' ids, which each store makes for itself.
      const args = p?.args as { origins?: { e: string }[] } | undefined;
      args?.origins?.sort((x, y) => at(x.e) - at(y.e));
      return p;
    }),
    journal: journal.steps(r.run),
    audit: actions.map((a) => [
      a.tool,
      a.decision,
      a.rule,
      a.result,
      (seen.get(a.seq) ?? []).sort((x, y) => at(x.entity) - at(y.entity)),
    ]),
    // The last, as it changes the rows.
    undone: undone(),
  }) as Record<string, unknown>;
  return { took, r, all, reads };
}

/**
 * What the old engine left of each turn, by its name, kept in `<file>.fixed.json` (AU-265): it says what a turn must
 * leave once that engine is gone. Changed only by hand, on purpose, with its difference in the pull request:
 * `BONI_TURN_FIXED=write` writes what the old engine leaves now, one line for each thing it left.
 */
export function fixedResults(file: string) {
  const path = join(import.meta.dirname, `${file}.fixed.json`);
  const writing = process.env.BONI_TURN_FIXED === "write";
  type Kept = Record<string, Record<string, unknown>>;
  const was: Kept = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : {};
  const kept: Kept = writing ? {} : was;
  return {
    names: () => Object.keys(was),
    /** What the old engine left of the turn called `name`; writing, `now` becomes it. */
    of(name: string, now: Record<string, unknown>): Record<string, unknown> {
      if (writing) kept[name] = now;
      return kept[name] ?? {};
    },
    /** The file keeps these turns and no other: one that left the tests leaves it too. */
    only(names: readonly string[]) {
      const others = Object.keys(kept).filter((n) => !names.includes(n));
      if (others.length) throw new Error(`${file}.fixed.json keeps turns no test has: ${others}`);
    },
    /** Once every turn ran: writes the file, when it is being written. */
    done() {
      if (!writing) return;
      const lines = Object.keys(kept)
        .sort()
        .map((name) => {
          const left = Object.entries(kept[name] ?? {});
          const said = left.map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)}`);
          return `${JSON.stringify(name)}: {\n${said.join(",\n")}\n}`;
        });
      writeFileSync(path, `{\n${lines.join(",\n")}\n}\n`);
    },
  };
}
