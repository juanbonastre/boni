// A turn of the conversation on the new engine (docs/automatizaciones.md AU-143, AU-230, F16; turn.ts, turnEngine.ts).
//
// AU-230's differential test: the same plans of a turn run on both engines, over two stores seeded alike, and every
// call to `decide` with its answer is compared, as a «control» and a «candidate» are compared in a shadow test. It
// compares what the policy is asked, normalised (below), never the engines' own words: the old engine names its
// steps by the plan's ids and the new one by the automation's (`p-<id>`), and the new one asks for a whole collection
// what the old one asked for its tool, so the comparison keeps only what `decide` judges by. Normalising more would
// hide a real difference (a label lost on the way is the bug this is for), so every field it keeps is one a rule reads.

import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import {
  Agent,
  ASK_CONTROLS,
  type AskAnswer,
  type AskView,
  CODE_READERS,
  checkPlan,
  createConversation,
  type Decision,
  deepLabel,
  ensureSystemTypes,
  FNS,
  fakePlanner,
  leaf,
  type Origin,
  type Plan,
  type PolicyRequest as PolicyCall,
  planSchema,
  planToAutomation,
  READERS,
  REPLY_COMPONENTS,
  readWhole,
  rec,
  rowCollectionIn,
  ScriptedProvider,
  TURN_STEPS,
  type TurnSteps,
  turnDetail,
  turnFieldIn,
  turnLimits,
  turnRoute,
} from "@boni/agent";
import { type Automation, BRANCH_END, BRANCH_END_TYPE, validate } from "@boni/automations";
import { INTEGRITY_ORDER, join as joinLabels, type Label, label, newId } from "@boni/entities";
import { cpu, TIMED, under } from "@boni/pace";
import { BODY, type UserStore } from "@boni/store";
import { afterAll, describe, expect, it, vi } from "vitest";
import { jsBox } from "../../../../packages/agent/test/convert.test-util.ts";
import { serverRegistry } from "../actions.ts";
import { AgentHost } from "../agent.ts";
import { diagnose } from "../diagnose.ts";
import { TURN_MEASURE_DAYS, turnEngines } from "../measures.ts";
import { MONEY_ACTIONS } from "../money/monthActions.ts";
import { pendingFacts } from "../origin.ts";
import { seed, typeId } from "../seed.test-util.ts";
import { sandboxBox } from "./box.ts";
import { turnPolicy } from "./policy.ts";
import { folder, OUTSIDE, seeded, ZONE } from "./run.test-util.ts";
import { turnEngineFor } from "./turn.ts";
import { type Case, fixedResults, lived, TURN, toldAfter, waits } from "./turnLived.test-util.ts";

const files = folder("turn");
const fixed = fixedResults("turn");
afterAll(() => {
  files.done();
  fixed.done();
});

const PEDIDO = typeId("pedido");
const lit = (v: unknown) => ({ lit: v });
const ref = (r: string) => ({ ref: r });
const fn = (name: string, ...args: unknown[]) => ({ fn: name, args });
const quote = (q: string) => ({ quote: q });
const plan = (...steps: unknown[]) => ({ version: 1, steps }) as Plan;

/** Every integrity a label has, lowest first. */
const INTEGRITY = INTEGRITY_ORDER;
/** The lowest integrity of a label (the one every rule reads). */
const integrity = (l: Label | null | undefined): string | null => l?.integrity ?? null;
/** The lowest integrity among a call's arguments, as P4 reads them. */
function argsIntegrity(args: PolicyCall["args"]): string | null {
  let low: number | null = null;
  for (const v of Object.values(args)) {
    const i = INTEGRITY.indexOf(deepLabel(v).integrity as (typeof INTEGRITY)[number]);
    if (i >= 0 && (low === null || i < low)) low = i;
  }
  return low === null ? null : (INTEGRITY[low] ?? null);
}

/** What `decide` was asked and answered, normalised to what its rules read. */
interface Asked {
  tool: string | null;
  effect: string | null;
  args: string | null;
  control: string | null;
  rows: number | null;
  flow: boolean;
  dry: boolean;
  origin: string;
  decision: string;
  rule: string;
}
const asked = (request: PolicyCall, origin: Origin, d: Decision): Asked => ({
  tool: request.tool?.name ?? null,
  effect: request.tool?.effect ?? null,
  args: argsIntegrity(request.args),
  control: integrity(request.control),
  rows: request.rows ?? null,
  flow: request.flow === true,
  dry: request.dry === true,
  origin: origin.kind,
  decision: d.kind,
  rule: d.rule,
});

/** One engine's agent over its own store, keeping every call to `decide` and the engine each turn took. */
function engine(
  newEngine: boolean,
  store: UserStore,
  plans: Plan[],
  limits?: ConstructorParameters<typeof Agent>[0]["limits"],
  /** What the account's Bandeja has, for a turn that asks. */
  origin?: ConstructorParameters<typeof Agent>[0]["origin"],
) {
  const decided: Asked[] = [];
  const took: [string, string | null][] = [];
  const reads: string[] = [];
  const agent = new Agent({
    ...(limits ? { limits } : {}),
    ...(origin ? { origin } : {}),
    store,
    registry: serverRegistry(),
    // As the server gives it while nothing has failed (A-53).
    idle: () => ["server.failures", "schema.set_quick", ...MONEY_ACTIONS],
    planner: fakePlanner(plans),
    reader: scriptedReader(reads),
    now: () => Date.now(),
    tz: ZONE,
    onDecide: (d) => decided.push(asked(d.request, d.origin, d.decision)),
    ...(newEngine
      ? {
          turnEngine: turnEngineFor(store, { zone: ZONE, box: jsBox() }),
          onTurnEngine: (_run: string, e: string, why: string | null) => took.push([e, why]),
        }
      : {}),
  });
  return { agent, decided, took, store, reads };
}

/**
 * A reader that answers by its kind, from what it read, and keeps what it read: its kind and its words between the
 * markers, whole, as a model would get them (no model is called).
 */
function scriptedReader(reads: string[]) {
  return new ScriptedProvider("lector", (req) => {
    const i = (req.input ?? {}) as {
      marker?: string;
      content?: string;
      options?: string[];
      count?: number;
    };
    const text = String(i.content ?? "")
      .split(`<<${i.marker}>>`)
      .join("")
      .trim();
    reads.push(`${req.kind}: ${text}`);
    const options = i.options ?? [];
    const n = [...text].length;
    if (req.kind === "classify") return { choice: options[n % Math.max(1, options.length)] };
    if (req.kind === "label_each")
      return {
        choices: Array.from({ length: i.count ?? 0 }, (_, k) => ({ n: k + 1, choice: options[0] })),
      };
    if (req.kind === "extract_tasks")
      return {
        tasks: [{ title: `Tarea de ${n} letras`, due: null, sender: null, message_id: null }],
      };
    if (req.kind === "summarize_each")
      return {
        items: Array.from({ length: i.count ?? 0 }, (_, k) => ({ line: `Línea ${k + 1}` })),
      };
    return { text: `Leídas ${n} letras` };
  });
}

/**
 * A frozen value (`freeze`) as a proposal's card shows it: each leaf's value and whether it came from outside (its
 * integrity). Not compared: a row's id (each store makes its own), where a value was read from (`from`) and the label
 * of a record or list as a whole; the new engine gives those otherwise (a follow-up of AU-230, said in task 130).
 */
function frozen(v: unknown): unknown {
  if (typeof v === "string" && /^(e_[0-9a-z]{26}|<\d+>)$/.test(v)) return "<id>";
  if (Array.isArray(v)) return v.map(frozen);
  if (!v || typeof v !== "object") return v;
  const o = v as Record<string, unknown>;
  const label = o.label as { integrity?: string } | undefined;
  const leafy = o.t === "v" && label && typeof label === "object";
  return Object.fromEntries([
    ...Object.entries(o)
      .filter(([k]) => k !== "derived" && k !== "from" && k !== "label")
      .map(([k, x]) => [k, frozen(x)]),
    ...(leafy ? [["integrity", label.integrity]] : []),
  ]);
}

/**
 * The new engine's turn left what the old one left (`left`), except that a proposal's value may be less trusted on the
 * new one, never more: the old engine's labels are the floor (A-01). Returns where it is more trusted.
 */
function sameLeft(now: ReturnType<typeof left>, was: ReturnType<typeof left>): string[] {
  const strip = (v: unknown): unknown =>
    Array.isArray(v)
      ? v.map(strip)
      : v && typeof v === "object"
        ? Object.fromEntries(
            Object.entries(v)
              .filter(([k]) => k !== "integrity")
              .map(([k, x]) => [k, strip(x)]),
          )
        : v;
  expect(strip(now)).toEqual(strip(was));
  const looser: string[] = [];
  const walk = (a: unknown, b: unknown, at: string) => {
    if (!a || !b || typeof a !== "object" || typeof b !== "object") return;
    const x = a as Record<string, unknown>;
    const y = b as Record<string, unknown>;
    if (typeof x.integrity === "string" && typeof y.integrity === "string") {
      const lx = label(x.integrity as Label["integrity"], "public", []);
      const ly = label(y.integrity as Label["integrity"], "public", []);
      if (joinLabels(lx, ly).integrity !== x.integrity)
        looser.push(`${at}: ${x.integrity} where it was ${y.integrity}`);
    }
    for (const k of Object.keys(x)) walk(x[k], y[k], `${at}.${k}`);
  };
  walk(now.proposals, was.proposals, "proposals");
  return looser;
}

/**
 * What a turn left: its status, its proposals, its replies, the rows of «Pedido» by title, the acts of its journal
 * (`run_steps`) and its audit: each action's tool, decision and rule, and what it saw (each record's collection and the
 * fields it saw in clear; the records' ids are each store's own).
 */
function left(store: UserStore, r: Awaited<ReturnType<Agent["turn"]>>) {
  const actions = store.audit.actions({ run: r.run }).filter((a) => !a.tool.startsWith("model."));
  const seen = store.audit.accessOf(actions.map((a) => a.seq));
  return {
    status: r.status,
    error: r.error,
    // Each proposal as the Bandeja shows it: its tool, its why and its values, each with whether it came from outside
    // (a label's sources name each store's own runs).
    proposals: r.proposals.map((id) => {
      const p = store.journal.proposal(id);
      const a = (p?.args ?? {}) as { values?: unknown; why?: unknown };
      return {
        tool: p?.tool ?? null,
        why: frozen(a.why ?? null),
        values: frozen(a.values ?? null),
      };
    }),
    // A text reply's figures are already in its text on the new engine (its words are compared apart); a number is
    // compared whole.
    replies: r.replies.map((x) =>
      x.component === "number"
        ? [x.component, (x.data as { value?: { value?: unknown } }).value?.value]
        : [x.component],
    ),
    pedidos: store
      .list(PEDIDO)
      .map((e) => String(e.entity.values.f_title))
      .sort(),
    journal: store.journal
      .steps(r.run)
      .filter((x) => x.kind === "call")
      .map((x) => [x.step, x.decision, x.rule]),
    audit: actions
      .map((a) => ({
        tool: a.tool,
        decision: a.decision,
        rule: a.rule,
        seen: (seen.get(a.seq) ?? [])
          .map((x) => `${x.type}:${[...x.fields].sort().join(",")}`)
          .sort(),
      }))
      .sort((x, y) => JSON.stringify(x).localeCompare(JSON.stringify(y))),
  };
}

/**
 * One turn through the server's agent host, as the conversation runs it: the turn, the account's store and what the
 * server logged.
 */
async function hostTurn(p: Plan, text: string, prepare?: (s: UserStore) => void) {
  const planner = fakePlanner([p]);
  const host = new AgentHost({
    dataDir: mkdtempSync(join(files.dir, "host-")),
    providers: { planner, reader: planner },
    tz: ZONE,
  });
  host.turnBox = jsBox();
  const store = host.store(1);
  seeded(store);
  prepare?.(store);
  const lines: string[] = [];
  const log = vi.spyOn(console, "log").mockImplementation((...a: unknown[]) => {
    lines.push(a.map(String).join(" "));
  });
  try {
    const r = await host.agent(1).turn({ text, origin: TURN });
    return { r, store, lines, host };
  } finally {
    log.mockRestore();
  }
}

/** Runs `p` as one turn of `text` on both engines, each over a fresh store, and gives both sides. */
async function both(
  p: Plan,
  text: string,
  prepare?: (s: UserStore) => void,
  limits?: ConstructorParameters<typeof Agent>[0]["limits"],
) {
  const [a, b] = [files.store(), files.store()] as const;
  prepare?.(a);
  prepare?.(b);
  const before = engine(false, a, [p], limits);
  const after = engine(true, b, [p], limits);
  const ra = await before.agent.turn({ text, origin: TURN });
  const rb = await after.agent.turn({ text, origin: TURN });
  return { before, after, ra, rb };
}

const firstOf = (s: UserStore, title: string) => {
  const e = s.list(PEDIDO).find((x) => x.entity.values.f_title === title);
  if (!e) throw new Error(`no ${title}`);
  return e;
};

/** «Dos», the first row a query finds, gets a note that came from outside. */
const urgentFromOutside = (s: UserStore) => {
  const dos = firstOf(s, "Dos");
  s.update(dos.entity.id, { f_nota: { value: "urgente", label: OUTSIDE } }, { actor: "agent" });
};

/**
 * A long text for a reader: his words and three of the planner's literals of nearly 2,000 characters each (its limit),
 * joined. A turn's reader reads all of it on both engines; an automation's «Resumir» cuts what it reads at 4,000.
 */
const PART = "El pedido de las sillas llega el martes y el de las mesas, el jueves. ".repeat(28);
const SAID = "Las sillas que pidió Marta";
const LONG = `${SAID}${PART}${PART}${PART}`.trimEnd();

/** Why a text with values in it runs step by step: the app writes each value as its kind is read. */
const VALUES = "translation" as const;

/** Turn plans with readers (AU-143, PR 2): each reads what the agent's reader read before, run inside the turn. */
const READER_PLANS = [
  {
    name: "a reader summarizes his words, a row is created with its summary and the answer says it",
    steps: VALUES,
    text: `Resume esto y apúntalo: ${SAID}`,
    plan: plan(
      {
        id: "s",
        op: "read",
        reader: "summarize",
        input: fn("concat", quote(SAID), lit(PART), lit(PART), lit(PART)),
      },
      {
        id: "c",
        op: "call",
        tool: "entities.create",
        args: { type: lit("pedido"), values: fn("obj", lit("title"), ref("$s.text")) },
      },
      {
        id: "r",
        op: "reply",
        component: "text",
        data: { template: lit("Resumen: {a}"), a: ref("$s.text") },
      },
    ),
  },
  {
    name: "a reader classifies his words, a second one rewrites the first's answer, and a row is created with both",
    text: "Clasifica esto y apúntalo: Urge: el cliente espera las sillas",
    plan: plan(
      {
        id: "k",
        op: "read",
        reader: "classify",
        input: quote("Urge: el cliente espera las sillas"),
        params: { options: fn("list", lit("urgente"), lit("normal")) },
      },
      {
        id: "w",
        op: "read",
        reader: "rewrite",
        input: ref("$k.choice"),
        params: { instruction: lit("En mayúsculas") },
      },
      {
        id: "c",
        op: "call",
        tool: "entities.create",
        args: {
          type: lit("pedido"),
          values: fn("obj", lit("title"), ref("$w.text"), lit("nota"), ref("$k.choice")),
        },
      },
    ),
  },
  {
    name: "a reader under a condition on a value from outside, and the write a field of its answer fills: if the reader did not run, the old engine stops at that field, so it runs step by step (`condition`)",
    text: "Si es urgente, resume esto y apúntalo: Llamar al proveedor de sillas",
    prepare: urgentFromOutside,
    plan: plan(
      { id: "q", op: "call", tool: "entities.query", args: { type: lit("pedido") } },
      {
        id: "s",
        op: "read",
        reader: "summarize",
        when: fn("eq", ref("$q[0].nota"), lit("urgente")),
        input: quote("Llamar al proveedor de sillas"),
      },
      // Not under the condition itself: only the reader's answer brings what decided it (its control) to the write.
      {
        id: "c",
        op: "call",
        tool: "entities.create",
        args: { type: lit("pedido"), values: fn("obj", lit("title"), ref("$s.text")) },
      },
    ),
    steps: "condition" as const,
    proposes: true as const,
  },
  {
    name: "a reader under a condition on a value from outside, and a write after it that does not cite it: the write goes alone, as the condition stays in its branch (AU-258)",
    text: "Si es urgente, resume esto; y apunta otro: Llamar al proveedor de sillas",
    prepare: urgentFromOutside,
    plan: plan(
      { id: "q", op: "call", tool: "entities.query", args: { type: lit("pedido") } },
      {
        id: "s",
        op: "read",
        reader: "summarize",
        when: fn("eq", ref("$q[0].nota"), lit("urgente")),
        input: quote("Llamar al proveedor de sillas"),
      },
      {
        id: "c",
        op: "call",
        tool: "entities.create",
        args: { type: lit("pedido"), values: fn("obj", lit("title"), lit("Otro")) },
      },
    ),
  },
  {
    name: "a reader summarizes each of two things he said, and the second line is a row",
    steps: "row" as const,
    text: "Apunta: Llamar a Marta. Pedir sillas a Ana.",
    plan: plan(
      {
        id: "e",
        op: "read",
        reader: "summarize_each",
        input: fn("list", quote("Llamar a Marta"), quote("Pedir sillas a Ana")),
      },
      {
        id: "c",
        op: "call",
        tool: "entities.create",
        args: { type: lit("pedido"), values: fn("obj", lit("title"), ref("$e.items[1].line")) },
      },
    ),
  },
  {
    name: "a reader labels each of two things he said, and the first one's label goes in a row",
    steps: "row" as const,
    text: "Apunta: Llamar a Marta. Pedir sillas a Ana.",
    plan: plan(
      {
        id: "l",
        op: "read",
        reader: "label_each",
        input: fn("list", quote("Llamar a Marta"), quote("Pedir sillas a Ana")),
        params: { options: fn("list", lit("urgente"), lit("normal")) },
      },
      {
        id: "c",
        op: "call",
        tool: "entities.create",
        args: {
          type: lit("pedido"),
          values: fn(
            "obj",
            lit("title"),
            quote("Llamar a Marta"),
            lit("nota"),
            ref("$l.choices[0]"),
          ),
        },
      },
    ),
  },
  {
    name: "a reader takes the tasks out of his words, and the first is a row",
    steps: "row" as const,
    text: "Apunta lo que tengo que hacer: Llamar a Marta mañana",
    plan: plan(
      { id: "x", op: "read", reader: "extract_tasks", input: quote("Llamar a Marta mañana") },
      {
        id: "c",
        op: "call",
        tool: "entities.create",
        args: { type: lit("pedido"), values: fn("obj", lit("title"), ref("$x.tasks[0].title")) },
      },
    ),
  },
  {
    name: "a reader answers a question about his words, and the answer says it",
    steps: VALUES,
    text: "¿Qué pide aquí? Pedir sillas a Ana",
    plan: plan(
      {
        id: "b",
        op: "read",
        reader: "answer_about",
        input: quote("Pedir sillas a Ana"),
        params: { question: lit("¿Qué pide?") },
      },
      {
        id: "c",
        op: "call",
        tool: "entities.create",
        args: { type: lit("pedido"), values: fn("obj", lit("title"), ref("$b.text")) },
      },
      {
        id: "r",
        op: "reply",
        component: "text",
        data: { template: lit("Pide: {a}"), a: ref("$b.text") },
      },
    ),
  },
];

/**
 * Turn plans with a question (AU-143, PR 2): the engine waits for the owner inside the turn, he answers on the card the old
 * engine painted, and the engine goes on. Each with the answer he gives.
 */
const QUESTION_PLANS: {
  name: string;
  text: string;
  plan: Plan;
  answer: AskAnswer;
  prepare?: (s: UserStore) => void;
  steps?: TurnSteps;
}[] = [
  {
    name: "a yes or no with his words in it, and a row created only when he says yes",
    text: `Apunta esto: ${SAID}`,
    plan: plan(
      {
        id: "a",
        op: "ask",
        control: "yesno",
        prompt: fn("concat", lit("¿Apunto «"), quote(SAID), lit("»?")),
      },
      {
        id: "c",
        op: "call",
        tool: "entities.create",
        when: fn("eq", ref("$a"), lit(true)),
        args: { type: lit("pedido"), values: fn("obj", lit("title"), quote(SAID)) },
      },
      { id: "r", op: "reply", component: "text", data: { template: lit("Hecho") } },
    ),
    answer: { yes: true },
  },
  {
    name: "a no: nothing is created, and the answer is said",
    text: `Apunta esto: ${SAID}`,
    plan: plan(
      { id: "a", op: "ask", control: "yesno", prompt: lit("¿Lo apunto?") },
      {
        id: "c",
        op: "call",
        tool: "entities.create",
        when: ref("$a"),
        args: { type: lit("pedido"), values: fn("obj", lit("title"), quote(SAID)) },
      },
      { id: "r", op: "reply", component: "text", data: { template: lit("Vale") } },
    ),
    answer: { yes: false },
  },
  {
    name: "one option of a fixed list, written in the row",
    text: `Apunta esto: ${SAID}`,
    plan: plan(
      {
        id: "p",
        op: "ask",
        control: "choice",
        prompt: lit("¿Qué prioridad?"),
        options: fn("list", lit("urgente"), lit("normal")),
      },
      {
        id: "c",
        op: "call",
        tool: "entities.create",
        args: {
          type: lit("pedido"),
          values: fn("obj", lit("title"), quote(SAID), lit("nota"), ref("$p")),
        },
      },
    ),
    answer: { choice: 1 },
  },
  {
    name: "several options, and the answer says them",
    text: "¿Qué pedidos?",
    plan: plan(
      {
        id: "v",
        op: "ask",
        control: "several",
        prompt: lit("¿Cuáles?"),
        options: fn("list", lit("sillas"), lit("mesas"), lit("lámparas")),
      },
      { id: "r", op: "reply", component: "number", data: { value: fn("count", ref("$v")) } },
    ),
    answer: { choices: [0, 2] },
  },
  {
    name: "a text he writes, made the row's title, and a reader that summarizes it",
    text: "Apunta un pedido",
    plan: plan(
      { id: "t", op: "ask", control: "text", prompt: lit("¿Qué título le pongo?") },
      { id: "s", op: "read", reader: "summarize", input: ref("$t") },
      {
        id: "c",
        op: "call",
        tool: "entities.create",
        args: {
          type: lit("pedido"),
          values: fn("obj", lit("title"), ref("$t"), lit("nota"), ref("$s.text")),
        },
      },
    ),
    answer: { text: "Mesas de Ana" },
  },
  {
    name: "a number he types, written as the amount, and said back",
    text: "Apunta un pedido de sillas",
    plan: plan(
      { id: "n", op: "ask", control: "number", prompt: lit("¿Cuánto cuesta?") },
      {
        id: "c",
        op: "call",
        tool: "entities.create",
        args: {
          type: lit("pedido"),
          values: fn("obj", lit("title"), lit("Sillas"), lit("importe"), ref("$n")),
        },
      },
      { id: "r", op: "reply", component: "number", data: { value: ref("$n") } },
    ),
    answer: { number: 42.5 },
  },
  {
    name: "a civil day, in the answer's words",
    steps: VALUES,
    text: "¿Para cuándo?",
    plan: plan(
      { id: "d", op: "ask", control: "date", prompt: lit("¿Qué día?") },
      {
        id: "r",
        op: "reply",
        component: "text",
        data: { template: lit("Para el {a}"), a: ref("$d") },
      },
    ),
    answer: { date: "2026-12-24" },
  },
  {
    name: "a question after reading rows with a value from outside, and the write of his answer after it is decided as before",
    text: "Mira los pedidos y pregúntame",
    prepare: urgentFromOutside,
    plan: plan(
      { id: "q", op: "call", tool: "entities.query", args: { type: lit("pedido") } },
      { id: "a", op: "ask", control: "text", prompt: lit("¿Qué título le pongo?") },
      {
        id: "c",
        op: "call",
        tool: "entities.create",
        args: { type: lit("pedido"), values: fn("obj", lit("title"), ref("$a")) },
      },
    ),
    answer: { text: "Revisado" },
  },
  {
    name: "a question under a condition on a value from outside of the first row found, and a write after it under no condition: the write goes alone, as the condition stays in its branch (AU-258)",
    text: "Si el primero es urgente pregúntame, y apunta otro",
    prepare: urgentFromOutside,
    plan: plan(
      { id: "q", op: "call", tool: "entities.query", args: { type: lit("pedido") } },
      {
        id: "a",
        op: "ask",
        control: "yesno",
        when: fn("eq", ref("$q[0].nota"), lit("urgente")),
        prompt: lit("Hay uno urgente: ¿lo miro?"),
      },
      {
        id: "c",
        op: "call",
        tool: "entities.create",
        args: { type: lit("pedido"), values: fn("obj", lit("title"), lit("Otro")) },
      },
    ),
    answer: { yes: true },
  },
  {
    name: "a question under a condition on a value from outside of the first row found, and a write under his answer (AU-258)",
    text: "Si el primero es urgente pregúntame si apunto otro",
    prepare: urgentFromOutside,
    plan: plan(
      { id: "q", op: "call", tool: "entities.query", args: { type: lit("pedido") } },
      {
        id: "a",
        op: "ask",
        control: "yesno",
        when: fn("eq", ref("$q[0].nota"), lit("urgente")),
        prompt: lit("Hay uno urgente: ¿apunto otro?"),
      },
      {
        id: "c",
        op: "call",
        tool: "entities.create",
        when: fn("eq", ref("$a"), lit(true)),
        args: { type: lit("pedido"), values: fn("obj", lit("title"), lit("Otro")) },
      },
    ),
    answer: { yes: true },
  },
  {
    name: "an answer under a condition on a value from outside, then a question and a write under his answer (AU-258)",
    text: "Si el primero es urgente dímelo, y pregúntame si apunto otro",
    prepare: urgentFromOutside,
    plan: plan(
      { id: "q", op: "call", tool: "entities.query", args: { type: lit("pedido") } },
      {
        id: "r",
        op: "reply",
        component: "text",
        when: fn("eq", ref("$q[0].nota"), lit("urgente")),
        data: { template: lit("Hay uno urgente") },
      },
      { id: "a", op: "ask", control: "yesno", prompt: lit("¿Apunto otro?") },
      {
        id: "c",
        op: "call",
        tool: "entities.create",
        when: fn("eq", ref("$a"), lit(true)),
        args: { type: lit("pedido"), values: fn("obj", lit("title"), lit("Otro")) },
      },
    ),
    answer: { yes: true },
  },
  {
    name: "a question under a condition on his words, before any read, and the write of his answer after it",
    text: "Apunta uno y pregúntame el título",
    plan: plan(
      {
        id: "a",
        op: "ask",
        control: "text",
        when: fn("eq", quote("pregúntame"), lit("pregúntame")),
        prompt: lit("¿Qué título le pongo?"),
      },
      {
        id: "c",
        op: "call",
        tool: "entities.create",
        args: { type: lit("pedido"), values: fn("obj", lit("title"), ref("$a")) },
      },
    ),
    answer: { text: "Sillas" },
  },
];

/**
 * A write by id (an update, a delete) whose id `decide` gets with the label of what the plan wrote (`argsOf`: an id is
 * no data of the owner's), where the old engine gave a row it found the store's: compared with the old one's when it is not
 * from outside and no more trusted (no rule reads the model's integrity; the decision and the rule are still compared).
 */
function idFromPlan<D extends { tool: string | null; args: string | null }>(
  after: D[],
  before: D[],
): D[] {
  const rank = (i: string | null) => INTEGRITY.indexOf((i ?? "user") as "user");
  const byId = new Set(["entities.update", "entities.delete"]);
  return after.map((d, i) => {
    const was = before[i];
    return was && byId.has(d.tool ?? "") && d.args !== "external" && rank(d.args) <= rank(was.args)
      ? { ...d, args: was.args }
      : d;
  });
}

/** Every pedido a query finds: the list a step walks (AU-143, PR 4). */
const ALL = {
  id: "q",
  op: "call",
  tool: "entities.query",
  args: { type: lit("pedido") },
} as const;

/**
 * Turn plans that walk a list (AU-143, PR 4): the rows of a query just before, each its own unit with its own labels,
 * as each item was on the old engine; and the lists that keep it (`flow`).
 */
const WALK_PLANS = [
  {
    name: "each row a query found, copied into a new one (each item its own unit)",
    text: "Copia cada pedido",
    plan: plan(ALL, {
      id: "c",
      op: "call",
      tool: "entities.create",
      each: ref("$q"),
      args: {
        type: lit("pedido"),
        values: fn("obj", lit("title"), lit("Copia"), lit("nota"), ref("$item.nota")),
      },
    }),
  },
  {
    name: "each row a query found, copied, where one row's note came from outside: only that one is proposed (P4), as each item had its own label",
    text: "Copia cada pedido",
    prepare: urgentFromOutside,
    proposes: true as const,
    plan: plan(ALL, {
      id: "c",
      op: "call",
      tool: "entities.create",
      each: ref("$q"),
      args: {
        type: lit("pedido"),
        values: fn("obj", lit("title"), lit("Copia"), lit("nota"), ref("$item.nota")),
      },
    }),
  },
  {
    name: "a list with nothing in it: the step that walks it does nothing, and what follows still runs",
    text: "Copia cada pedido llamado Ninguno y dime que está hecho",
    plan: plan(
      {
        id: "q",
        op: "call",
        tool: "entities.query",
        args: { type: lit("pedido"), field: lit("title"), equals: lit("Ninguno") },
      },
      {
        id: "c",
        op: "call",
        tool: "entities.create",
        each: ref("$q"),
        args: { type: lit("pedido"), values: fn("obj", lit("title"), ref("$item.title")) },
      },
      {
        id: "b",
        op: "call",
        tool: "entities.create",
        args: { type: lit("pedido"), values: fn("obj", lit("title"), lit("Después")) },
      },
      { id: "r", op: "reply", component: "text", data: { template: lit("Hecho") } },
    ),
  },
  {
    name: "each row a query found, updated by its id (AU-223: the rows themselves arrive)",
    text: "Marca todos los pedidos como revisados",
    plan: plan(
      { ...ALL, args: { type: lit("pedido"), limit: lit(10) } },
      {
        id: "u",
        op: "call",
        tool: "entities.update",
        each: ref("$q"),
        args: { id: ref("$item.id"), values: fn("obj", lit("nota"), lit("revisado")) },
      },
      { id: "r", op: "reply", component: "text", data: { template: lit("Hecho") } },
    ),
  },
  {
    name: "each row a query found, updated with a value of its own that came from outside (P4 proposes that one)",
    text: "Pon en la nota de cada pedido su título",
    prepare: urgentFromOutside,
    proposes: true as const,
    plan: plan(ALL, {
      id: "u",
      op: "call",
      tool: "entities.update",
      each: ref("$q"),
      args: { id: ref("$item.id"), values: fn("obj", lit("title"), ref("$item.nota")) },
    }),
  },
  {
    name: "an answer said once per row walked, each with its own values",
    steps: VALUES,
    text: "Dime cada pedido con su nota",
    prepare: urgentFromOutside,
    plan: plan(ALL, {
      id: "r",
      op: "reply",
      component: "text",
      each: ref("$q"),
      data: { template: lit("{a}: {b}"), a: ref("$item.title"), b: ref("$item.nota") },
    }),
  },
  {
    name: "a list zipped with another runs step by step (`flow`: no step of the translator's walks two lists along)",
    text: "Copia cada pedido con su número",
    steps: "flow" as const,
    plan: plan(ALL, {
      id: "c",
      op: "call",
      tool: "entities.create",
      each: ref("$q"),
      zip: ref("$q"),
      args: { type: lit("pedido"), values: fn("obj", lit("title"), ref("$zip.title")) },
    }),
  },
  {
    name: "a list a search found runs step by step (`flow`: the translator's list made of ids would give each the label of all)",
    text: "Busca los pedidos y copia cada uno",
    steps: "flow" as const,
    plan: plan(
      {
        id: "s",
        op: "call",
        tool: "entities.search",
        args: { text: lit("pedido"), type: lit("pedido") },
      },
      {
        id: "c",
        op: "call",
        tool: "entities.create",
        each: ref("$s"),
        args: { type: lit("pedido"), values: fn("obj", lit("title"), lit("Copia")) },
      },
    ),
  },
  {
    name: "a query that may find more than a turn walks runs step by step (`flow`: past 50 items it stops the turn)",
    text: "Copia hasta cien pedidos",
    steps: "flow" as const,
    plan: plan(
      { ...ALL, args: { type: lit("pedido"), limit: lit(100) } },
      {
        id: "c",
        op: "call",
        tool: "entities.create",
        each: ref("$q"),
        args: { type: lit("pedido"), values: fn("obj", lit("title"), ref("$item.title")) },
      },
    ),
  },
  {
    name: "a step that walks the rows but not just after their query runs step by step (`flow`)",
    text: "Copia cada pedido después de apuntar uno",
    steps: "flow" as const,
    plan: plan(
      ALL,
      {
        id: "b",
        op: "call",
        tool: "entities.create",
        args: { type: lit("pedido"), values: fn("obj", lit("title"), lit("Antes")) },
      },
      {
        id: "c",
        op: "call",
        tool: "entities.create",
        each: ref("$q"),
        args: { type: lit("pedido"), values: fn("obj", lit("title"), ref("$item.title")) },
      },
    ),
  },
];

/** The plans compared: each a turn the planner could write, on the engine's side of `turnRoute`. */
const PLANS: {
  name: string;
  text: string;
  plan: Plan;
  prepare?: (s: UserStore) => void;
  /** Whether `decide` proposes one of its acts (P4), on both engines. */
  proposes?: true;
  /** Why the new engine runs this plan step by step (`TURN_STEPS`, AU-267), and not as the translator says it. */
  steps?: TurnSteps;
  /** The reason its proposals show (their `why`), on both engines. */
  why?: (string | null)[];
}[] = [
  {
    name: "a query and its count in the answer",
    steps: VALUES,
    text: "¿Cuántos pedidos hay?",
    plan: plan(
      { id: "q", op: "call", tool: "entities.query", args: { type: lit("pedido") } },
      {
        id: "r",
        op: "reply",
        component: "text",
        data: { template: lit("Hay {a} pedidos"), a: fn("count", ref("$q")) },
      },
    ),
  },
  {
    name: "a row created from his words",
    text: "Apunta un pedido de prueba con la nota llamar el lunes",
    plan: plan(
      {
        id: "c",
        op: "call",
        tool: "entities.create",
        args: {
          type: lit("pedido"),
          values: fn("obj", lit("title"), lit("Tres"), lit("nota"), quote("llamar el lunes")),
        },
      },
      { id: "r", op: "reply", component: "text", data: { template: lit("Apuntado") } },
    ),
  },
  {
    name: "a row created from the model's literals",
    text: "Crea un pedido de cinco euros",
    plan: plan({
      id: "c",
      op: "call",
      tool: "entities.create",
      args: {
        type: lit("pedido"),
        values: fn("obj", lit("title"), lit("Cinco"), lit("importe"), lit(5)),
      },
    }),
  },
  {
    name: "three rows, one by one",
    text: "Crea tres pedidos",
    plan: plan(
      ...["a", "b", "c"].map((id, i) => ({
        id,
        op: "call",
        tool: "entities.create",
        args: { type: lit("pedido"), values: fn("obj", lit("title"), lit(`Pedido ${i + 1}`)) },
      })),
    ),
  },
  {
    name: "a row from a record's value that came from outside (P4 proposes)",
    proposes: true,
    text: "Copia la nota del pedido Uno en uno nuevo",
    prepare: (s) => {
      const uno = firstOf(s, "Uno");
      s.update(
        uno.entity.id,
        { f_nota: { value: "nota de fuera", label: OUTSIDE } },
        { actor: "agent" },
      );
    },
    plan: plan(
      {
        id: "q",
        op: "call",
        tool: "entities.query",
        args: { type: lit("pedido"), field: lit("title"), equals: lit("Uno") },
      },
      {
        id: "c",
        op: "call",
        tool: "entities.create",
        args: {
          type: lit("pedido"),
          values: fn(
            "obj",
            lit("title"),
            lit("Copia"),
            lit("nota"),
            fn("pick", fn("item", ref("$q"), lit(0)), lit("nota")),
          ),
        },
      },
    ),
  },
  {
    name: "one of Boni's reading actions («Acción de Boni»), its answer in a row he asked for",
    text: "Busca el pedido Uno y apunta otro igual",
    plan: plan(
      {
        id: "s",
        op: "call",
        tool: "entities.search",
        args: { text: lit("Uno"), type: lit("pedido") },
      },
      {
        id: "c",
        op: "call",
        tool: "entities.create",
        args: {
          type: lit("pedido"),
          values: fn("obj", lit("title"), lit("Otro"), lit("importe"), fn("count", ref("$s"))),
        },
      },
      { id: "r", op: "reply", component: "number", data: { value: fn("count", ref("$s")) } },
    ),
  },
  {
    name: "the first row a query found, updated (AU-223, by id: the row itself arrives)",
    steps: "row" as const,
    text: "Marca el pedido Uno como revisado",
    plan: plan(
      {
        id: "q",
        op: "call",
        tool: "entities.query",
        args: { type: lit("pedido"), field: lit("title"), equals: lit("Uno") },
      },
      {
        id: "u",
        op: "call",
        tool: "entities.update",
        args: { id: ref("$q[0].id"), values: fn("obj", lit("nota"), lit("revisado")) },
      },
      { id: "r", op: "reply", component: "text", data: { template: lit("Hecho") } },
    ),
  },
  {
    name: "the first row a query found, updated with his words",
    steps: "row" as const,
    text: "En el pedido Dos apunta: llamar mañana",
    plan: plan(
      {
        id: "q",
        op: "call",
        tool: "entities.query",
        args: { type: lit("pedido"), field: lit("title"), equals: lit("Dos") },
      },
      {
        id: "u",
        op: "call",
        tool: "entities.update",
        args: { id: ref("$q[0].id"), values: fn("obj", lit("nota"), quote("llamar mañana")) },
      },
    ),
  },
  {
    name: "the first row a query found, updated with a value that came from outside (P4 proposes)",
    steps: "row" as const,
    proposes: true,
    text: "Pon en el importe del pedido Uno lo que dice su nota",
    prepare: (s) => {
      const uno = firstOf(s, "Uno");
      s.update(uno.entity.id, { f_nota: { value: "40", label: OUTSIDE } }, { actor: "agent" });
    },
    plan: plan(
      {
        id: "q",
        op: "call",
        tool: "entities.query",
        args: { type: lit("pedido"), field: lit("title"), equals: lit("Uno") },
      },
      {
        id: "u",
        op: "call",
        tool: "entities.update",
        args: {
          id: ref("$q[0].id"),
          values: fn("obj", lit("importe"), fn("pick", fn("item", ref("$q"), lit(0)), lit("nota"))),
        },
      },
    ),
  },
  {
    name: "a row found by a field whose value came from outside, updated: a literal decided which row, on both engines",
    steps: "row" as const,
    text: "Marca como visto el pedido cuya nota dice urgente",
    prepare: (s) => {
      const dos = firstOf(s, "Dos");
      s.update(dos.entity.id, { f_nota: { value: "urgente", label: OUTSIDE } }, { actor: "agent" });
    },
    plan: plan(
      {
        id: "q",
        op: "call",
        tool: "entities.query",
        args: { type: lit("pedido"), field: lit("nota"), equals: lit("urgente") },
      },
      {
        id: "u",
        op: "call",
        tool: "entities.update",
        args: { id: ref("$q[0].id"), values: fn("obj", lit("importe"), lit(0)) },
      },
    ),
  },
  {
    name: "a write under a condition on the rows a query read, on both engines (AU-258)",
    text: "Si hay pedidos, apunta uno nuevo",
    plan: plan(
      { id: "q", op: "call", tool: "entities.query", args: { type: lit("pedido") } },
      {
        id: "c",
        op: "call",
        tool: "entities.create",
        when: fn("gt", fn("count", ref("$q")), lit(0)),
        args: { type: lit("pedido"), values: fn("obj", lit("title"), lit("Nuevo")) },
      },
      { id: "r", op: "reply", component: "text", data: { template: lit("Hecho") } },
    ),
  },
  {
    name: "a write under a condition on his words that holds (AU-143: `when` runs on the new engine)",
    text: "Apunta uno nuevo, urgente",
    plan: plan(
      {
        id: "c",
        op: "call",
        tool: "entities.create",
        when: fn("eq", quote("urgente"), lit("urgente")),
        args: { type: lit("pedido"), values: fn("obj", lit("title"), lit("Nuevo")) },
      },
      { id: "r", op: "reply", component: "text", data: { template: lit("Hecho") } },
    ),
  },
  {
    name: "a write under a condition on his words that does not hold: nothing is written, and the answer still comes",
    text: "Apunta uno nuevo, urgente",
    plan: plan(
      { id: "q", op: "reply", component: "text", data: { template: lit("Miro") } },
      {
        id: "w",
        op: "call",
        tool: "entities.create",
        args: { type: lit("pedido"), values: fn("obj", lit("title"), lit("Otro")) },
      },
      {
        id: "c",
        op: "call",
        tool: "entities.create",
        when: fn("eq", quote("urgente"), lit("normal")),
        args: { type: lit("pedido"), values: fn("obj", lit("title"), lit("Nuevo")) },
      },
      { id: "r", op: "reply", component: "text", data: { template: lit("Hecho") } },
    ),
  },
  {
    name: "a write under a condition that does not hold on the rows a query read, on both engines (AU-258)",
    text: "Si hay más de cien pedidos, apunta uno nuevo",
    plan: plan(
      { id: "q", op: "call", tool: "entities.query", args: { type: lit("pedido") } },
      {
        id: "c",
        op: "call",
        tool: "entities.create",
        when: fn("gt", fn("count", ref("$q")), lit(100)),
        args: { type: lit("pedido"), values: fn("obj", lit("title"), lit("Nuevo")) },
      },
      { id: "r", op: "reply", component: "text", data: { template: lit("Hecho") } },
    ),
  },
  {
    name: "a write under a condition on a value of the first row found that came from outside: P4 proposes it, on both engines (task 183)",
    text: "Si el primer pedido es urgente, apunta uno nuevo",
    prepare: urgentFromOutside,
    plan: plan(
      { id: "q", op: "call", tool: "entities.query", args: { type: lit("pedido") } },
      {
        id: "c",
        op: "call",
        tool: "entities.create",
        when: fn("eq", ref("$q[0].nota"), lit("urgente")),
        args: { type: lit("pedido"), values: fn("obj", lit("title"), lit("Nuevo")) },
      },
    ),
    proposes: true,
  },
  {
    name: "a proposal between two writes that go alone: the journal says each act in the order `decide` answered it (AU-143)",
    steps: "row" as const,
    text: "Apunta uno, otro con la nota del primero, y otro más",
    prepare: urgentFromOutside,
    plan: plan(
      { id: "q", op: "call", tool: "entities.query", args: { type: lit("pedido") } },
      {
        id: "w1",
        op: "call",
        tool: "entities.create",
        args: { type: lit("pedido"), values: fn("obj", lit("title"), lit("Antes")) },
      },
      {
        id: "c",
        op: "call",
        tool: "entities.create",
        args: { type: lit("pedido"), values: fn("obj", lit("title"), ref("$q[0].nota")) },
      },
      {
        id: "w2",
        op: "call",
        tool: "entities.create",
        args: { type: lit("pedido"), values: fn("obj", lit("title"), lit("Después")) },
      },
    ),
    proposes: true,
  },
  {
    name: "a write under a condition on a value that did not come from outside, in a row where another field did: it goes alone, on both engines (task 183)",
    text: "Si el primero cuesta más de 20, apunta uno nuevo",
    prepare: urgentFromOutside,
    plan: plan(
      { id: "q", op: "call", tool: "entities.query", args: { type: lit("pedido") } },
      {
        id: "c",
        op: "call",
        tool: "entities.create",
        when: fn("gt", ref("$q[0].importe"), lit(20)),
        args: { type: lit("pedido"), values: fn("obj", lit("title"), lit("Nuevo")) },
      },
    ),
  },
  {
    name: "a write under a condition on a value that did not come from outside, where another row found did: it goes alone, on both engines (task 183)",
    text: "Si el primero cuesta más de 20, apunta uno nuevo",
    prepare: (s) => {
      const uno = firstOf(s, "Uno");
      s.update(
        uno.entity.id,
        { f_nota: { value: "de fuera", label: OUTSIDE } },
        { actor: "agent" },
      );
    },
    plan: plan(
      { id: "q", op: "call", tool: "entities.query", args: { type: lit("pedido") } },
      {
        id: "c",
        op: "call",
        tool: "entities.create",
        when: fn("gt", ref("$q[0].importe"), lit(20)),
        args: { type: lit("pedido"), values: fn("obj", lit("title"), lit("Nuevo")) },
      },
      { id: "r", op: "reply", component: "text", data: { template: lit("Hecho") } },
    ),
  },
  {
    name: "a write under a condition on his words and a value from outside of the first row found: P4 proposes it, on both engines (task 183)",
    text: "Si el primero es urgente, apunta uno nuevo",
    prepare: urgentFromOutside,
    plan: plan(
      { id: "q", op: "call", tool: "entities.query", args: { type: lit("pedido") } },
      {
        id: "c",
        op: "call",
        tool: "entities.create",
        when: fn("eq", ref("$q[0].nota"), quote("urgente")),
        args: { type: lit("pedido"), values: fn("obj", lit("title"), lit("Nuevo")) },
      },
    ),
    proposes: true,
  },
  {
    name: "a write under a condition on the first row of a query that found none: the value is empty, the condition does not hold, and the answer still comes (task 183)",
    text: "Si el pedido Ninguno es urgente, apunta uno nuevo",
    plan: plan(
      {
        id: "q",
        op: "call",
        tool: "entities.query",
        args: { type: lit("pedido"), field: lit("title"), equals: lit("Ninguno") },
      },
      {
        id: "c",
        op: "call",
        tool: "entities.create",
        when: fn("eq", ref("$q[0].nota"), lit("urgente")),
        args: { type: lit("pedido"), values: fn("obj", lit("title"), lit("Nuevo")) },
      },
      { id: "r", op: "reply", component: "text", data: { template: lit("Hecho") } },
    ),
  },
  {
    name: "a write under a condition that holds on the empty value of a query that found none (task 183)",
    text: "Si el pedido Ninguno no es urgente, apunta uno nuevo",
    plan: plan(
      {
        id: "q",
        op: "call",
        tool: "entities.query",
        args: { type: lit("pedido"), field: lit("title"), equals: lit("Ninguno") },
      },
      {
        id: "c",
        op: "call",
        tool: "entities.create",
        when: fn("not", fn("eq", ref("$q[0].nota"), lit("urgente"))),
        args: { type: lit("pedido"), values: fn("obj", lit("title"), lit("Nuevo")) },
      },
    ),
  },
  {
    name: "answers under conditions on two fields of the first row found, one from outside, and nothing after them but answers (task 183)",
    text: "Dime si el primero es urgente y si cuesta más de 20",
    prepare: urgentFromOutside,
    plan: plan(
      { id: "q", op: "call", tool: "entities.query", args: { type: lit("pedido") } },
      {
        id: "u",
        op: "reply",
        component: "text",
        when: fn(
          "and",
          fn("eq", ref("$q[0].nota"), lit("urgente")),
          fn("gt", ref("$q[0].importe"), lit(20)),
        ),
        data: { template: lit("Es urgente y caro") },
      },
      {
        id: "v",
        op: "reply",
        component: "text",
        when: fn("gt", ref("$q[0].importe"), lit(100)),
        data: { template: lit("Es muy caro") },
      },
      { id: "r", op: "reply", component: "text", data: { template: lit("Eso es todo") } },
    ),
  },
  {
    name: "a reply under a condition on a value from outside, then a write: the condition stays in its branch, so the write goes alone (AU-258)",
    text: "Si el primero es urgente dímelo, y apunta uno",
    prepare: urgentFromOutside,
    plan: plan(
      { id: "q", op: "call", tool: "entities.query", args: { type: lit("pedido") } },
      {
        id: "u",
        op: "reply",
        component: "text",
        when: fn("eq", ref("$q[0].nota"), lit("urgente")),
        data: { template: lit("Es urgente") },
      },
      {
        id: "c",
        op: "call",
        tool: "entities.create",
        args: { type: lit("pedido"), values: fn("obj", lit("title"), lit("Nuevo")) },
      },
    ),
  },
  {
    name: "a write proposed with its why, which cites what was read: the Bandeja shows the same reason (AU-143, AU-223)",
    steps: "row" as const,
    text: "Apunta uno con la nota del primero y di por qué",
    prepare: urgentFromOutside,
    plan: plan(
      { id: "q", op: "call", tool: "entities.query", args: { type: lit("pedido") } },
      {
        id: "c",
        op: "call",
        tool: "entities.create",
        why: fn("concat", lit("Porque "), ref("$q[0].title"), lit(" lo dice")),
        args: { type: lit("pedido"), values: fn("obj", lit("title"), ref("$q[0].nota")) },
      },
    ),
    proposes: true,
    why: ["Porque Dos lo dice"],
  },
  {
    name: "a write that goes alone keeps its why unshown, and a read's why changes nothing (AU-143)",
    text: "Apunta uno nuevo",
    plan: plan(
      {
        id: "q",
        op: "call",
        tool: "entities.query",
        why: lit("Para ver cuántos hay"),
        args: { type: lit("pedido") },
      },
      {
        id: "c",
        op: "call",
        tool: "entities.create",
        why: lit("Me lo pidió"),
        args: { type: lit("pedido"), values: fn("obj", lit("title"), lit("Nuevo")) },
      },
    ),
  },
  {
    name: "§5.18's example: «Si hay algún pedido urgente, apunta “llamar al taller”; y apunta “comprar pan”», with «urgente» from outside: the first is proposed and the second goes alone (AU-258)",
    text: "Si hay algún pedido urgente, apunta «llamar al taller»; y apunta «comprar pan»",
    prepare: urgentFromOutside,
    plan: plan(
      { id: "q", op: "call", tool: "entities.query", args: { type: lit("pedido") } },
      {
        id: "t",
        op: "call",
        tool: "entities.create",
        when: fn(
          "gt",
          fn("count", fn("filter_eq", ref("$q"), lit("nota"), lit("urgente"))),
          lit(0),
        ),
        args: { type: lit("pedido"), values: fn("obj", lit("title"), lit("Llamar al taller")) },
      },
      {
        id: "p",
        op: "call",
        tool: "entities.create",
        args: { type: lit("pedido"), values: fn("obj", lit("title"), lit("Comprar pan")) },
      },
    ),
    proposes: true,
  },
  {
    name: "a question under a condition on a value from outside that does not hold, and a write of its answer after the branch: the empty answer carries the condition, on both engines (AU-258)",
    text: "Si el primero es normal, pregúntame la nota; y apunta uno con ella",
    prepare: urgentFromOutside,
    plan: plan(
      { id: "q", op: "call", tool: "entities.query", args: { type: lit("pedido") } },
      {
        id: "a",
        op: "ask",
        control: "text",
        when: fn("eq", ref("$q[0].nota"), lit("normal")),
        prompt: lit("¿Qué nota le pongo?"),
      },
      {
        id: "c",
        op: "call",
        tool: "entities.create",
        args: {
          type: lit("pedido"),
          values: fn("obj", lit("title"), lit("Nuevo"), lit("nota"), ref("$a")),
        },
      },
    ),
    proposes: true,
  },
  {
    name: "a write under a condition on a count of every row found, one from outside: P4 proposes it, on both engines (AU-258)",
    text: "Si hay pedidos, apunta uno nuevo",
    prepare: urgentFromOutside,
    plan: plan(
      { id: "q", op: "call", tool: "entities.query", args: { type: lit("pedido") } },
      {
        id: "c",
        op: "call",
        tool: "entities.create",
        when: fn("gt", fn("count", ref("$q")), lit(1)),
        args: { type: lit("pedido"), values: fn("obj", lit("title"), lit("Nuevo")) },
      },
    ),
    proposes: true,
  },
  {
    name: "a write under a condition on a count the store made: the translator's would be decided as a query and labelled with every row, so it runs step by step (`tool`)",
    text: "Si hay pedidos, apunta uno nuevo",
    prepare: urgentFromOutside,
    plan: plan(
      {
        id: "n",
        op: "call",
        tool: "entities.aggregate",
        args: { type: lit("pedido"), op: lit("count") },
      },
      {
        id: "c",
        op: "call",
        tool: "entities.create",
        when: fn("gt", ref("$n"), lit(1)),
        args: { type: lit("pedido"), values: fn("obj", lit("title"), lit("Nuevo")) },
      },
    ),
    steps: "tool" as const,
  },
  {
    name: "a write under a condition on a field of the first item of the rows found, taken by a function: the whole list decides it, on both engines (AU-258)",
    text: "Si el primero es urgente, apunta uno nuevo",
    prepare: urgentFromOutside,
    plan: plan(
      { id: "q", op: "call", tool: "entities.query", args: { type: lit("pedido") } },
      {
        id: "c",
        op: "call",
        tool: "entities.create",
        when: fn("eq", fn("pick", fn("item", ref("$q"), lit(0)), lit("nota")), lit("urgente")),
        args: { type: lit("pedido"), values: fn("obj", lit("title"), lit("Nuevo")) },
      },
    ),
    proposes: true,
  },
  {
    name: "several answers, one before the reads and one under a condition on his words that does not hold (AU-143: each in its order)",
    steps: VALUES,
    text: "Cuéntame los pedidos, pocos",
    plan: plan(
      { id: "a", op: "reply", component: "text", data: { template: lit("Miro los pedidos") } },
      {
        id: "b",
        op: "reply",
        component: "text",
        when: fn("eq", quote("pocos"), lit("muchos")),
        data: { template: lit("Son muchos") },
      },
      { id: "q", op: "call", tool: "entities.query", args: { type: lit("pedido") } },
      { id: "n", op: "reply", component: "number", data: { value: fn("count", ref("$q")) } },
      {
        id: "t",
        op: "reply",
        component: "text",
        data: { template: lit("El primero es {a}"), a: ref("$q[0].title") },
      },
    ),
  },
  {
    name: "a write under no condition after one under a condition on a value from outside: the first is proposed and the second goes alone, as the condition stays in its branch (AU-258)",
    text: "Si es urgente apunta uno, y apunta otro",
    prepare: urgentFromOutside,
    plan: plan(
      { id: "q", op: "call", tool: "entities.query", args: { type: lit("pedido") } },
      {
        id: "a",
        op: "call",
        tool: "entities.create",
        when: fn("eq", ref("$q[0].nota"), lit("urgente")),
        args: { type: lit("pedido"), values: fn("obj", lit("title"), lit("Uno")) },
      },
      {
        id: "b",
        op: "call",
        tool: "entities.create",
        args: { type: lit("pedido"), values: fn("obj", lit("title"), lit("Otro")) },
      },
    ),
    proposes: true,
  },
  ...WALK_PLANS,
  ...READER_PLANS,
];

/** The row «Uno», as a query finds it. */
const UNO_FOUND = {
  id: "q",
  op: "call",
  tool: "entities.query",
  args: { type: lit("pedido"), field: lit("title"), equals: lit("Uno") },
} as const;
/** Turn plans with a write he confirms (task 130, option B). */
const CONFIRM_PLANS: {
  name: string;
  plan: Plan;
  steps?: TurnSteps;
  text: string;
  prepare?: (s: UserStore) => void;
}[] = [
  {
    name: "a delete of the row a query found",
    steps: "row",
    plan: plan(UNO_FOUND, {
      id: "d",
      op: "call",
      tool: "entities.delete",
      args: { id: ref("$q[0].id") },
    }),
    text: "Borra el pedido Uno",
  },
  {
    name: "a delete, then a write and a reply after it",
    steps: "row",
    plan: plan(
      UNO_FOUND,
      { id: "d", op: "call", tool: "entities.delete", args: { id: ref("$q[0].id") } },
      {
        id: "c",
        op: "call",
        tool: "entities.create",
        args: { type: lit("pedido"), values: fn("obj", lit("title"), lit("Cinco")) },
      },
      { id: "r", op: "reply", component: "text", data: { template: lit("Hecho") } },
    ),
    text: "Borra el pedido Uno y apunta otro",
  },
  {
    name: "a delete of a row whose note came from outside",
    steps: "row",
    plan: plan(
      {
        id: "q",
        op: "call",
        tool: "entities.query",
        args: { type: lit("pedido"), field: lit("title"), equals: lit("Dos") },
      },
      { id: "d", op: "call", tool: "entities.delete", args: { id: ref("$q[0].id") } },
    ),
    text: "Borra el pedido Dos",
    prepare: urgentFromOutside,
  },
  {
    // P11: the write past the turn's cap confirms, on both.
    name: "the write past P11's cap",
    plan: plan(
      ...Array.from({ length: 21 }, (_, i) => ({
        id: `c${i}`,
        op: "call",
        tool: "entities.create",
        args: { type: lit("pedido"), values: fn("obj", lit("title"), lit(`Pedido ${i}`)) },
      })),
    ),
    text: "Crea veintiún pedidos",
  },
];

/** Turn plans that confirm a write for each item of a list, with how many cards he says «Sí» to (PR 4). */
const WALK_CONFIRM_PLANS: {
  name: string;
  plan: Plan;
  text: string;
  prepare?: (s: UserStore) => void;
  limits?: Parameters<typeof both>[3];
  cards: number;
}[] = [
  {
    name: "each row a query found, deleted: a card for each",
    plan: plan(
      ALL,
      {
        id: "d",
        op: "call",
        tool: "entities.delete",
        each: ref("$q"),
        args: { id: ref("$item.id") },
      },
      { id: "r", op: "reply", component: "text", data: { template: lit("Borrados") } },
    ),
    text: "Borra todos los pedidos",
    cards: 2,
  },
  {
    name: "each row deleted, one with a note from outside",
    plan: plan(ALL, {
      id: "d",
      op: "call",
      tool: "entities.delete",
      each: ref("$q"),
      args: { id: ref("$item.id") },
    }),
    text: "Borra todos los pedidos",
    prepare: urgentFromOutside,
    cards: 2,
  },
  {
    name: "each row copied past P11's cap of one: the second item confirms, and its «Sí» goes on from it",
    plan: plan(ALL, {
      id: "c",
      op: "call",
      tool: "entities.create",
      each: ref("$q"),
      args: { type: lit("pedido"), values: fn("obj", lit("title"), ref("$item.title")) },
    }),
    text: "Copia cada pedido",
    limits: { maxWrites: 1 },
    cards: 1,
  },
  {
    name: "past P5's count of cards, at the second item",
    plan: plan(ALL, {
      id: "d",
      op: "call",
      tool: "entities.delete",
      each: ref("$q"),
      args: { id: ref("$item.id") },
    }),
    text: "Borra todos los pedidos",
    limits: { maxConfirmations: 1 },
    cards: 1,
  },
];

describe("a turn on the new engine (F16)", () => {
  for (const c of PLANS)
    it(`AU-230 · the same turn plan on both engines gets the same answer from \`decide\` for every act, and the origin is never \`automation\`: ${c.name}`, async () => {
      const { before, after, ra, rb } = await both(c.plan, c.text, c.prepare);
      expect(after.took, JSON.stringify([after.took, ra.status, ra.error, rb.error])).toEqual([
        ["new", c.steps ?? null],
      ]);
      expect(before.decided.length).toBeGreaterThan(0);
      expect(after.decided, JSON.stringify([ra.status, ra.error, rb.status, rb.error])).toEqual(
        before.decided,
      );
      expect(after.decided.every((d) => d.origin === "turn")).toBe(true);
      expect(before.decided.some((d) => d.decision === "propose")).toBe(c.proposes === true);
      expect(sameLeft(left(after.store, rb), left(before.store, ra))).toEqual([]);
      if (c.why)
        for (const [s, r] of [
          [before.store, ra],
          [after.store, rb],
        ] as const)
          expect(
            left(s, r).proposals.map((p) => (p.why as { value?: unknown } | null)?.value ?? null),
          ).toEqual(c.why);
    });

  it("AU-230 · AU-143 · a turn's replies say on the new engine what they said on the old one, each in its order and as it is reached", async () => {
    const { ra, rb } = await both(PLANS[0]?.plan as Plan, "¿Cuántos pedidos hay?");
    const text = (r: typeof ra) =>
      r.replies.map((x) => {
        const d = x.data as {
          template?: { value?: unknown };
          a?: { value?: unknown };
          value?: { value?: unknown };
        };
        if (x.component === "number") return d.value?.value;
        return String(d.template?.value ?? "").replace("{a}", () => String(d.a?.value ?? ""));
      });
    expect(text(rb)).toEqual(text(ra));
    expect(text(rb)).toEqual(["Hay 2 pedidos"]);
    // Several, one before the reads and one under a condition that does not hold: the same words in the same order,
    // and each reaches the conversation when it is said (the turn's events), not all at the end.
    const several = PLANS.find((x) => x.name.startsWith("several answers"));
    const s = await both(several?.plan as Plan, several?.text ?? "");
    expect(text(s.rb)).toEqual(text(s.ra));
    expect(text(s.rb)).toEqual(["Miro los pedidos", 2, "El primero es Dos"]);
    // Each reply, with how many reads the turn had done when it reached the conversation: the first before the query.
    for (const on of [false, true]) {
      const events: string[] = [];
      const one = engine(on, files.store(), [several?.plan as Plan]);
      let run = "";
      const reads = () =>
        one.store.audit.actions({ run }).filter((a) => a.tool === "entities.query").length;
      await one.agent.turn({
        text: several?.text ?? "",
        origin: TURN,
        live: (e) => {
          if (e.type === "start") run = e.run;
          if (e.type === "reply") events.push(`reply after ${reads()}`);
        },
      });
      expect(events, on ? "new" : "before").toEqual([
        "reply after 0",
        "reply after 1",
        "reply after 1",
      ]);
    }
  });

  it("AU-143 · AU-230 · a turn's reader reads on the new engine what it read on the old one, all of it, and its answer, its audit and the turn's words are the same", async () => {
    // What reached a model, as the audit says it: which reader, what it decided and which notes it saw.
    const models = (st: UserStore, run: string) =>
      st.audit
        .actions({ run })
        .filter((a) => a.tool.startsWith("model."))
        .map((a) => ({ tool: a.tool, decision: a.decision, rule: a.rule }));
    const words = (r: Awaited<ReturnType<Agent["turn"]>>) =>
      r.replies.map((x) => {
        const d = x.data as { template?: { value?: unknown }; a?: { value?: unknown } };
        return String(d.template?.value ?? "").replace("{a}", () => String(d.a?.value ?? ""));
      });
    // A reader under a condition after a query runs here too (AU-258); one whose answer's field is cited after it, step by
    // step (`condition`, AU-267).
    for (const c of READER_PLANS) {
      const { before, after, ra, rb } = await both(c.plan, c.text, c.prepare);
      expect(after.took, c.name).toEqual([["new", "steps" in c ? c.steps : null]]);
      expect(before.reads.length, c.name).toBeGreaterThan(0);
      expect(after.reads, c.name).toEqual(before.reads);
      expect(models(after.store, rb.run), c.name).toEqual(models(before.store, ra.run));
      expect(words(rb), c.name).toEqual(words(ra));
      const titles = (st: UserStore) =>
        st
          .list(PEDIDO)
          .map((e) => [e.entity.values.f_title, e.entity.values.f_nota ?? null])
          .sort();
      expect(titles(after.store), c.name).toEqual(titles(before.store));
    }
    // All of it: nearly 6,000 characters reach the reader on both, where an automation's «Resumir» cuts at 4,000
    // (`textsCut`).
    const long = await both(READER_PLANS[0]?.plan as Plan, READER_PLANS[0]?.text ?? "");
    expect(long.after.reads).toEqual([`summarize: ${LONG}`]);
    expect([...LONG].length).toBeGreaterThan(5800);
    expect(words(long.rb)).toEqual([`Resumen: Leídas ${[...LONG].length} letras`]);
  });

  it("AU-143 · AU-230 · a turn's question waits on the new engine with the card the old one showed, and his answer goes on there to the same acts, rows, words and record", async () => {
    // The card as the owner sees it: its id is each run's own.
    const card = (r: Awaited<ReturnType<Agent["turn"]>>) => {
      const { id: _id, ...view } = (r.pending ?? {}) as AskView;
      return view;
    };
    // The journal's acts, the question's line among them, in order.
    const acts = (st: UserStore, run: string) =>
      st.journal
        .steps(run)
        .filter((x) => x.kind === "call" || x.kind === "ask")
        .map((x) => [x.step, x.kind, x.decision, x.rule]);
    // What the turn said: a text with its figures in it (the new engine gives them already in it), anything else whole.
    const said = (r: Awaited<ReturnType<Agent["turn"]>>) =>
      r.replies.map((x) => {
        const d = x.data as Record<string, { value?: unknown } | undefined>;
        if (x.component !== "text") return [x.component, frozen(x.data)];
        const text = String(d.template?.value ?? "").replace(/\{([abcd])\}/g, (_, k: string) =>
          String(d[k]?.value ?? ""),
        );
        return [x.component, text];
      });
    for (const c of QUESTION_PLANS) {
      const { before, after, ra, rb } = await both(c.plan, c.text, c.prepare);
      expect(after.took, c.name).toEqual([["new", c.steps ?? null]]);
      expect([ra.status, rb.status], c.name).toEqual(["waiting", "waiting"]);
      expect(card(rb), c.name).toEqual(card(ra));
      expect(acts(after.store, rb.run), c.name).toEqual(acts(before.store, ra.run));
      const ab = await before.agent.answer(ra.run, (ra.pending as AskView).id, c.answer);
      const aa = await after.agent.answer(rb.run, (rb.pending as AskView).id, c.answer);
      expect([ab.status, ab.error], c.name).toEqual(["done", null]);
      expect([aa.status, aa.error], c.name).toEqual(["done", null]);
      expect(after.decided, c.name).toEqual(before.decided);
      expect(sameLeft(left(after.store, aa), left(before.store, ab)), c.name).toEqual([]);
      expect(acts(after.store, rb.run), c.name).toEqual(acts(before.store, ra.run));
      expect(said(aa), c.name).toEqual(said(ab));
      expect(after.reads, c.name).toEqual(before.reads);
      const rows = (st: UserStore) =>
        st
          .list(PEDIDO)
          .map((e) => [
            e.entity.values.f_title,
            e.entity.values.f_nota ?? null,
            e.entity.values.f_importe ?? null,
          ])
          .sort();
      expect(rows(after.store), c.name).toEqual(rows(before.store));
    }
  });

  it("AU-143 · AU-230 · a turn's confirmation waits on the new engine with the card the old one showed, and his «Sí» goes on there to the same acts, rows and record (task 130, option B)", async () => {
    // The card as the owner sees it: its id is each run's own, and so are the rows' ids.
    const card = (r: Awaited<ReturnType<Agent["turn"]>>) => {
      const { id: _id, ...view } = (r.pending ?? {}) as { id?: string };
      return frozen(view);
    };
    const acts = (st: UserStore, run: string) =>
      st.journal
        .steps(run)
        .filter((x) => x.kind === "call")
        .map((x) => [x.step, x.decision, x.rule]);
    const rows = (st: UserStore) =>
      st
        .list(PEDIDO)
        .map((e) => [e.entity.values.f_title, e.entity.values.f_nota ?? null])
        .sort();
    for (const c of CONFIRM_PLANS) {
      const { before, after, ra, rb } = await both(c.plan, c.text, c.prepare);
      expect(after.took, c.name).toEqual([["new", c.steps ?? null]]);
      expect([ra.status, rb.status], c.name).toEqual(["waiting", "waiting"]);
      expect((rb.pending as { kind?: string }).kind, c.name).toBe("confirm");
      expect(card(rb), c.name).toEqual(card(ra));
      expect(acts(after.store, rb.run), c.name).toEqual(acts(before.store, ra.run));
      expect(rows(after.store), c.name).toEqual(rows(before.store));
      const id = (r: typeof ra) => (r.pending as { id: string }).id;
      const cb = await before.agent.confirm(ra.run, id(ra), "personal");
      const ca = await after.agent.confirm(rb.run, id(rb), "personal");
      expect([cb.status, cb.error], c.name).toEqual(["done", null]);
      expect([ca.status, ca.error], c.name).toEqual(["done", null]);
      expect(idFromPlan(after.decided, before.decided), c.name).toEqual(before.decided);
      expect(sameLeft(left(after.store, ca), left(before.store, cb)), c.name).toEqual([]);
      expect(acts(after.store, rb.run), c.name).toEqual(acts(before.store, ra.run));
      expect(rows(after.store), c.name).toEqual(rows(before.store));
      expect(after.store.list(PEDIDO).length, c.name).toBeGreaterThan(0);
    }
  });

  it("AU-143 · AU-230 · a step that walks a list waits on a card for each item that confirms, as the old engine did, and each «Sí» goes on from that item (PR 4)", async () => {
    const card = (r: Awaited<ReturnType<Agent["turn"]>>) => {
      const { id: _id, ...view } = (r.pending ?? {}) as { id?: string };
      return frozen(view);
    };
    const acts = (st: UserStore, run: string) =>
      st.journal
        .steps(run)
        .filter((x) => x.kind === "call")
        .map((x) => [x.step, x.decision, x.rule]);
    const rows = (st: UserStore) =>
      st
        .list(PEDIDO)
        .map((e) => [e.entity.values.f_title, e.entity.values.f_nota ?? null])
        .sort();
    const id = (r: { pending: unknown }) => (r.pending as { id: string }).id;
    for (const c of WALK_CONFIRM_PLANS) {
      const t = await both(c.plan, c.text, c.prepare, c.limits);
      const { before, after } = t;
      let { ra, rb } = t;
      expect(after.took, c.name).toEqual([["new", null]]);
      let cards = 0;
      while (ra.status === "waiting") {
        cards++;
        expect(rb.status, c.name).toBe("waiting");
        expect((rb.pending as { kind?: string }).kind, c.name).toBe("confirm");
        expect(card(rb), `${c.name}, card ${cards}`).toEqual(card(ra));
        expect(acts(after.store, rb.run), c.name).toEqual(acts(before.store, ra.run));
        expect(rows(after.store), c.name).toEqual(rows(before.store));
        ra = await before.agent.confirm(ra.run, id(ra), "personal");
        rb = await after.agent.confirm(rb.run, id(rb), "personal");
      }
      expect(cards, c.name).toBe(c.cards);
      expect([rb.status, rb.error], c.name).toEqual([ra.status, ra.error]);
      // The id of each row deleted reaches `decide` as the model's (`args: "model"`), where the old engine gave none:
      // less trusted, never more (`idFromPlan`, as in #562). Everything else, equal.
      expect(idFromPlan(after.decided, before.decided), c.name).toEqual(before.decided);
      expect(sameLeft(left(after.store, rb), left(before.store, ra)), c.name).toEqual([]);
      expect(acts(after.store, rb.run), c.name).toEqual(acts(before.store, ra.run));
      expect(rows(after.store), c.name).toEqual(rows(before.store));
    }
  });

  it("AU-143 · a turn's confirmation on the new engine is said no to, refused away from a personal device, asked again once expired and stopped past P5, as on the old one", async () => {
    const del = plan(
      {
        id: "q",
        op: "call",
        tool: "entities.query",
        args: { type: lit("pedido"), field: lit("title"), equals: lit("Uno") },
      },
      { id: "d", op: "call", tool: "entities.delete", args: { id: ref("$q[0].id") } },
    );
    const titles = (st: UserStore) =>
      st
        .list(PEDIDO)
        .map((e) => e.entity.values.f_title)
        .sort();
    const id = (r: { pending: unknown }) => (r.pending as { id: string }).id;
    // «No»: the turn stops there, and nothing is deleted.
    {
      const { before, after, ra, rb } = await both(del, "Borra el pedido Uno");
      const nb = before.agent.decline(ra.run, id(ra));
      const na = after.agent.decline(rb.run, id(rb));
      expect([na.status, na.error]).toEqual([nb.status, nb.error]);
      expect([na.status, na.error]).toEqual(["stopped", "declined"]);
      expect(titles(after.store)).toEqual(titles(before.store));
      expect(titles(after.store)).toContain("Uno");
    }
    // A «Sí» away from a personal device: the card still waits, and nothing is deleted yet.
    {
      const { before, after, ra, rb } = await both(del, "Borra el pedido Uno");
      const xb = await before.agent.confirm(ra.run, id(ra), "ambient");
      const xa = await after.agent.confirm(rb.run, id(rb), "ambient");
      expect([xa.status, xa.error]).toEqual([xb.status, xb.error]);
      expect(xa.status).toBe("waiting");
      expect(titles(after.store)).toContain("Uno");
      const yb = await before.agent.confirm(ra.run, id(ra), "personal");
      const ya = await after.agent.confirm(rb.run, id(rb), "personal");
      expect([ya.status, ya.error]).toEqual([yb.status, yb.error]);
      expect(titles(after.store)).toEqual(titles(before.store));
      expect(titles(after.store)).not.toContain("Uno");
    }
    // Its card expired: his «Sí» lets nothing through, and the card is made again (task 276).
    {
      const { before, after, ra, rb } = await both(del, "Borra el pedido Uno", undefined, {
        confirmTtlMs: -1,
      });
      const eb = await before.agent.confirm(ra.run, id(ra), "personal");
      const ea = await after.agent.confirm(rb.run, id(rb), "personal");
      expect([ea.status, ea.error]).toEqual([eb.status, eb.error]);
      expect([ea.status, ea.error]).toEqual(["waiting", "card-expired"]);
      expect(ea.pending).toMatchObject({ kind: "confirm" });
      expect(id(ea)).not.toBe(id(rb));
      expect(titles(after.store)).toContain("Uno");
    }
    // P5: past the turn's count of cards it stops, with the old engine's code and journal.
    {
      const { before, after, ra, rb } = await both(del, "Borra el pedido Uno", undefined, {
        maxConfirmations: 0,
      });
      expect(after.took).toEqual([["new", "row"]]);
      expect([rb.status, rb.error]).toEqual([ra.status, ra.error]);
      expect([rb.status, rb.error]).toEqual(["stopped", "P5-too-many-confirmations"]);
      const lines = (st: UserStore, run: string) =>
        st.journal.steps(run).map((x) => [x.step, x.kind, x.decision, x.rule]);
      expect(lines(after.store, rb.run)).toEqual(lines(before.store, ra.run));
      expect(titles(after.store)).toContain("Uno");
    }
  });

  it("AU-143 · AU-203 · a turn's question on the new engine waits as long as the old one's, takes only an answer of its kind, and «Otra…» ends it as before", async () => {
    const yesno = QUESTION_PLANS[0] as (typeof QUESTION_PLANS)[number];
    const choice = QUESTION_PLANS[2] as (typeof QUESTION_PLANS)[number];
    // An answer of another kind is refused, and the turn still waits for the right one.
    for (const [c, wrong] of [
      [yesno, { text: "sí" }],
      [choice, { choice: 7 }],
    ] as const) {
      const { before, after, ra, rb } = await both(c.plan, c.text);
      const wb = await before.agent.answer(ra.run, (ra.pending as AskView).id, wrong);
      const wa = await after.agent.answer(rb.run, (rb.pending as AskView).id, wrong);
      expect([wa.status, wa.error], c.name).toEqual([wb.status, wb.error]);
      expect(wa.status).toBe("waiting");
      const ok = await after.agent.answer(rb.run, (rb.pending as AskView).id, c.answer);
      expect(ok.status, c.name).toBe("done");
    }
    // «Otra…»: his words end the question, and nothing after it runs.
    {
      const { before, after, ra, rb } = await both(choice.plan, choice.text);
      const words = { words: "Ninguna, ya lo hago yo" };
      const wb = await before.agent.answer(ra.run, (ra.pending as AskView).id, words);
      const wa = await after.agent.answer(rb.run, (rb.pending as AskView).id, words);
      expect([wa.status, wa.error]).toEqual([wb.status, wb.error]);
      expect(wa.error).toBe("answered-in-words");
      expect(after.store.list(PEDIDO).length).toBe(before.store.list(PEDIDO).length);
    }
    // The same wait as before: seven days from the card (task 276); within it, the answer goes on.
    {
      const start = Date.now();
      const { before, after, ra, rb } = await both(yesno.plan, yesno.text);
      const clock = vi.spyOn(Date, "now").mockReturnValue(start + 7 * 24 * 3_600_000 - 60_000);
      try {
        const lb = await before.agent.answer(ra.run, (ra.pending as AskView).id, yesno.answer);
        const la = await after.agent.answer(rb.run, (rb.pending as AskView).id, yesno.answer);
        expect([la.status, la.error]).toEqual([lb.status, lb.error]);
        expect(la.status).toBe("done");
      } finally {
        clock.mockRestore();
      }
    }
    // Past it, the answer finds the turn gone.
    {
      const start = Date.now();
      const { before, after, ra, rb } = await both(yesno.plan, yesno.text);
      const clock = vi.spyOn(Date, "now").mockReturnValue(start + 7 * 24 * 3_600_000 + 60_000);
      try {
        const lb = await before.agent.answer(ra.run, (ra.pending as AskView).id, yesno.answer);
        const la = await after.agent.answer(rb.run, (rb.pending as AskView).id, yesno.answer);
        expect([la.status, la.error]).toEqual([lb.status, lb.error]);
        expect(la.error).toBe("run-expired");
      } finally {
        clock.mockRestore();
      }
      expect(after.store.list(PEDIDO).length).toBe(before.store.list(PEDIDO).length);
    }
  });

  it("AU-230 · AU-143 · the rows of a query come in the same order on both engines when rows were made in the same instant", async () => {
    // Forty rows made in the same instant, each written with an id that sorts before the one written before it: the
    // store keeps them in the order they were written (A-48), never by their ids' random tail.
    const at = Date.now();
    const ids = Array.from({ length: 40 }, () => newId("e", at))
      .sort()
      .reverse();
    const lot = (s: UserStore) => {
      for (const [i, id] of ids.entries())
        s.create(
          PEDIDO,
          {
            f_title: {
              value: `Lote ${String(i).padStart(2, "0")}`,
              label: label("user", "public", []),
            },
            f_nota: { value: "lote", label: label("user", "public", []) },
          },
          { actor: "user" },
          id,
        );
    };
    const first = plan(
      {
        id: "q",
        op: "call",
        tool: "entities.query",
        args: { type: lit("pedido"), field: lit("nota"), equals: lit("lote") },
      },
      {
        id: "r",
        op: "reply",
        component: "list",
        data: { items: ref("$q"), fields: lit("title"), caption: lit("Lote") },
      },
    );
    const { after, ra, rb } = await both(first, "¿En qué orden va el lote?", lot);
    expect(after.took).toEqual([["new", null]]);
    const said = (r: typeof ra) => {
      const items = r.replies[0]?.data.items;
      if (items?.t !== "list") throw new Error("no list");
      return items.items.map((x) => {
        const title = x.t === "rec" ? x.fields.title : null;
        return title?.t === "v" ? title.value : null;
      });
    };
    expect(said(ra)).toEqual(ids.map((_, i) => `Lote ${String(i).padStart(2, "0")}`));
    expect(said(rb)).toEqual(said(ra));
  });

  it("AU-230 · AU-267 · a plan the translator does not say as the old engine did it runs step by step, and says why from a closed list; a rehearsal too, and a question of background work is refused", async () => {
    const cases: [Plan, string][] = [
      // A question the translator does not say as the old engine asked it: a property's options, a file, options the
      // plan computes, or a yes or no with options.
      [
        plan({
          id: "k",
          op: "ask",
          control: "choice",
          prompt: lit("¿Cuál?"),
          field: lit("pedido.nota"),
        }),
        "op",
      ],
      [plan({ id: "k", op: "ask", control: "file", prompt: lit("¿Qué archivo?") }), "op"],
      [
        plan(
          { id: "q", op: "call", tool: "entities.query", args: { type: lit("pedido") } },
          {
            id: "k",
            op: "ask",
            control: "choice",
            prompt: lit("¿Cuál?"),
            options: fn("pick", ref("$q"), lit("title")),
          },
        ),
        "op",
      ],
      [
        plan({
          id: "k",
          op: "ask",
          control: "choice",
          prompt: lit("¿Cuál?"),
          options: fn("list", lit("a"), lit("a")),
        }),
        "op",
      ],
      // A list walked that is not the rows of a query just before (a search's ids), or a query that may find more
      // than the old engine walked.
      [
        plan(
          {
            id: "s",
            op: "call",
            tool: "entities.search",
            args: { text: lit("Uno"), type: lit("pedido") },
          },
          {
            id: "c",
            op: "call",
            tool: "entities.create",
            each: ref("$s"),
            args: { type: lit("pedido"), values: fn("obj", lit("title"), lit("Copia")) },
          },
        ),
        "flow",
      ],
      [
        plan(
          {
            id: "q",
            op: "call",
            tool: "entities.query",
            args: { type: lit("pedido"), limit: lit(51) },
          },
          {
            id: "c",
            op: "call",
            tool: "entities.create",
            each: ref("$q"),
            args: { type: lit("pedido"), values: fn("obj", lit("title"), ref("$item.title")) },
          },
        ),
        "flow",
      ],
      [
        plan(
          { id: "q", op: "call", tool: "entities.query", args: { type: lit("pedido") } },
          {
            id: "s",
            op: "call",
            tool: "entities.search",
            each: ref("$q"),
            zip: ref("$q"),
            args: { text: ref("$zip.title"), type: lit("pedido") },
          },
        ),
        "flow",
      ],
      [
        plan(
          { id: "q", op: "call", tool: "entities.query", args: { type: lit("pedido") } },
          {
            id: "r",
            op: "reply",
            component: "text",
            each: ref("$q"),
            zip: ref("$q"),
            data: { template: lit("{a}"), a: ref("$item.title") },
          },
        ),
        "flow",
      ],
      // A condition over rows read that cites a row by its place and is not worked out on a row of its own (task 183,
      // AU-258): a row past the first, a field the collection does not have, the first row whole.
      ...[
        fn("gt", ref("$q[1].importe"), lit(20)),
        fn("eq", ref("$q[0].estado"), lit("abierto")),
        fn("eq", ref("$q[0]"), lit(null)),
      ].map((when): [Plan, string] => [
        plan(
          { id: "q", op: "call", tool: "entities.query", args: { type: lit("pedido") } },
          {
            id: "c",
            op: "call",
            tool: "entities.create",
            when,
            args: { type: lit("pedido"), values: fn("obj", lit("title"), lit("Nuevo")) },
          },
        ),
        "condition",
      ]),
      // A yes or no he answered after rows were read, as the condition whole: the new engine labels his answer the
      // automation's (AU-125), the old his (task 184, T3 found it).
      [
        plan(
          { id: "q", op: "call", tool: "entities.query", args: { type: lit("pedido") } },
          { id: "a", op: "ask", control: "yesno", prompt: lit("¿Apunto otro?") },
          {
            id: "c",
            op: "call",
            tool: "entities.create",
            when: ref("$a"),
            args: { type: lit("pedido"), values: fn("obj", lit("title"), lit("Otro")) },
          },
        ),
        "condition",
      ],
      // A list a step under a condition found, walked after it: when that step did not run, the old engine stops the
      // turn (`each-not-a-list`) and the new one would walk one empty row.
      [
        plan(
          { id: "q", op: "call", tool: "entities.query", args: { type: lit("pedido") } },
          {
            id: "p",
            op: "call",
            tool: "entities.query",
            when: fn("eq", ref("$q[0].title"), lit("Uno")),
            args: { type: lit("pedido") },
          },
          {
            id: "r",
            op: "reply",
            component: "text",
            each: ref("$p"),
            data: { template: lit("{a}"), a: ref("$item.title") },
          },
        ),
        "condition",
      ],
      // A list walked under a condition: the «Si» comes before the list is walked, so each item would get the
      // label of the whole list.
      [
        plan(
          { id: "q", op: "call", tool: "entities.query", args: { type: lit("pedido") } },
          {
            id: "c",
            op: "call",
            tool: "entities.update",
            each: ref("$q"),
            when: fn("gt", ref("$q[0].importe"), lit(20)),
            args: { id: ref("$item.id"), values: fn("obj", lit("nota"), lit("revisado")) },
          },
        ),
        "flow",
      ],
      // A classify that may ask him when the decider is unsure.
      [
        plan({
          id: "k",
          op: "read",
          reader: "classify",
          input: lit("Una nota"),
          params: { options: fn("list", lit("a"), lit("b")), ask: lit("¿Cuál?") },
        }),
        "op",
      ],
      // A reader over a list walked.
      [
        plan(
          { id: "q", op: "call", tool: "entities.query", args: { type: lit("pedido") } },
          { id: "s", op: "read", reader: "summarize", each: ref("$q"), input: ref("$item") },
        ),
        "flow",
      ],
      [plan({ id: "k", op: "ask", control: "rehearsal", prompt: lit("¿Lo guardo?") }), "op"],
    ];
    for (const [p, why] of cases) {
      const after = engine(true, files.store(), [p]);
      const r = await after.agent.turn({ text: "Hazlo", origin: TURN });
      expect(TURN_STEPS).toContain(why);
      expect(after.took, `${why} ${r.status} ${r.error}`).toEqual([["new", why]]);
    }
    // A question of background work would wait in the journal for days, and a turn's wait does not: none starts one.
    const background = engine(true, files.store(), [
      plan({ id: "k", op: "ask", control: "text", prompt: lit("¿Qué título?") }),
    ]);
    const refused = await background.agent.turn({
      text: "Hazlo",
      origin: { kind: "background", trust: "ambient" },
    });
    expect(background.took).toEqual([]);
    expect([refused.status, refused.error]).toEqual(["stopped", "ask-only-in-a-turn"]);
  });

  it("AU-143 · a turn on the new engine keeps the turn's limits and its record in the turn's own tables, not in an automation's runs, and its Undo takes back what it wrote", async () => {
    const { after, rb } = await both(PLANS[3]?.plan as Plan, "Crea tres pedidos");
    const s = after.store;
    expect(rb.status).toBe("done");
    // Its record is the turn's: its run in `runs`, each act in `run_steps`; no automation run, nothing in «Ejecuciones».
    expect(s.journal.run(rb.run)).not.toBeNull();
    const calls = s.journal.steps(rb.run).filter((x) => x.kind === "call");
    expect(calls.map((x) => [x.step, x.decision])).toEqual([
      ["a", "allow"],
      ["b", "allow"],
      ["c", "allow"],
    ]);
    expect(s.journal.automationRunCounts().size).toBe(0);
    // Its writes are the turn's run: its «Deshacer» takes the three back.
    expect(s.list(PEDIDO)).toHaveLength(5);
    s.undoRun(rb.run, { actor: "user" });
    expect(s.list(PEDIDO)).toHaveLength(2);
    // Its limits are the turn's (the agent's), never an automation's.
    expect(turnLimits({ maxStepRuns: 50, maxModelCalls: 8 })).toMatchObject({
      steps: 50,
      modelCalls: 8,
    });
  });

  it("AU-143 · P11 on the new engine: a turn that writes exactly as many rows as the turn's cap runs there, and each write goes alone, as before", async () => {
    const twenty = plan(
      ...Array.from({ length: 20 }, (_, i) => ({
        id: `c${i}`,
        op: "call",
        tool: "entities.create",
        args: { type: lit("pedido"), values: fn("obj", lit("title"), lit(`Pedido ${i}`)) },
      })),
    );
    const { before, after, ra, rb } = await both(twenty, "Crea veinte pedidos");
    expect(after.took).toEqual([["new", null]]);
    expect(after.decided).toEqual(before.decided);
    expect(after.decided.map((d) => d.decision)).toEqual(Array(20).fill("allow"));
    expect(sameLeft(left(after.store, rb), left(before.store, ra))).toEqual([]);
    // Each write is an audit action of its own, and the rows it saved name it, as the old engine's do.
    const creates = after.store.audit
      .actions({ run: rb.run })
      .filter((a) => a.tool === "entities.create");
    expect(creates).toHaveLength(20);
  });

  it("AU-143 · P12 on the new engine: a turn that reads more than the turn's bytes stops with the old engine's code, after recording what it read", async () => {
    const big = plan(
      { id: "q", op: "call", tool: "entities.query", args: { type: lit("pedido") } },
      { id: "p", op: "call", tool: "entities.query", args: { type: lit("pedido") } },
      { id: "r", op: "reply", component: "text", data: { template: lit("Hecho") } },
    );
    const [a, b] = [files.store(), files.store()];
    // Bytes for one read of two rows and not for two: the second stops the turn, on both engines.
    const limits = { maxBytes: 120 };
    const before = engine(false, a, [big], limits);
    const after = engine(true, b, [big], limits);
    const ra = await before.agent.turn({ text: "Mira los pedidos dos veces", origin: TURN });
    const rb = await after.agent.turn({ text: "Mira los pedidos dos veces", origin: TURN });
    expect(after.took).toEqual([["new", null]]);
    expect([ra.status, ra.error]).toEqual(["stopped", "P12-bytes"]);
    expect([rb.status, rb.error]).toEqual(["stopped", "P12-bytes"]);
    expect(rb.replies).toEqual([]);
    const reads = (s: UserStore, run: string) =>
      s.audit.actions({ run }).filter((x) => x.tool === "entities.query").length;
    expect(reads(b, rb.run)).toBe(reads(a, ra.run));
  });

  it("AU-143 · AU-230 · the turn's policy never takes an automation's origin: P28 is not a turn's, and it denies before anything is asked", () => {
    const asked: string[] = [];
    const own = label("model", "personal", [{ kind: "flow", id: "e_ejemplo" }]);
    const counters = { writes: 0, sensitiveReads: 0, stepRuns: 0, modelCalls: 0, bytes: 0 };
    const limits = { maxWrites: 20 } as Parameters<typeof turnPolicy>[3];
    const call = {
      automation: { id: "turno-ejemplo", version: 1 },
      step: "p-c",
      type: "collection",
      action: "create",
      effect: "write" as const,
      destroys: false,
      collection: "pedido",
      values: {},
      control: null,
      test: false,
    };
    const automation: Origin = { kind: "automation", trust: "personal" } as Origin;
    const d = turnPolicy(automation, own, counters, limits, (st) => asked.push(st)).decide(call);
    expect(d).toEqual({ kind: "deny", rule: "P28", reason: "not-a-turn" });
    expect(asked).toEqual([]);
    expect(counters.writes).toBe(0);
    // The turn's own origin is judged by `decide`, and counted.
    const t = turnPolicy(TURN, own, counters, limits, (st) => asked.push(st)).decide(call);
    expect(t.kind).toBe("allow");
    expect(asked).toEqual(["p-c"]);
    expect(counters.writes).toBe(1);
  });

  it("AU-143 · AU-267 · a plan the translator cannot say whole runs step by step, and the server's log says why, as a code", async () => {
    const p = plan(
      { id: "q", op: "call", tool: "entities.query", args: { type: lit("pedido") } },
      {
        id: "r",
        op: "reply",
        component: "number",
        data: { value: fn("count", ref("$q")), unit: lit("pedidos") },
      },
    );
    const t = await hostTurn(p, "¿Cuántos pedidos hay?");
    expect(t.r.status).toBe("done");
    expect(t.lines.filter((l) => / turn \S+ on /.test(l))).toEqual([
      `agent 1: turn ${t.r.run} on new (translation)`,
    ]);
  });

  it("AU-230 · AU-143 · a turn that queries and then updates the first row it found runs on the new engine and `decide` gets the same act with the same decision and rule as on the old one, the row from outside included", async () => {
    // The plans of `PLANS` above, by id, prove it act by act; here, what the store kept: the same row changed, once.
    const c = PLANS.find((x) =>
      x.name.startsWith("the first row a query found, updated ("),
    ) as (typeof PLANS)[number];
    const { before, after, ra, rb } = await both(c.plan, c.text);
    expect(after.took).toEqual([["new", "row"]]);
    expect(after.decided.map((d) => [d.tool, d.decision, d.rule])).toEqual(
      before.decided.map((d) => [d.tool, d.decision, d.rule]),
    );
    for (const [s, r] of [
      [before.store, ra],
      [after.store, rb],
    ] as const) {
      expect(r.status).toBe("done");
      expect(firstOf(s, "Uno").entity.values.f_nota).toBe("revisado");
      expect(firstOf(s, "Dos").entity.values.f_nota).toBe("segundo");
    }
    // Its Undo takes the change back, as the old engine's does.
    after.store.undoRun(rb.run, { actor: "user" });
    expect(firstOf(after.store, "Uno").entity.values.f_nota).toBe("primero");
  });

  it("AU-143 · with the box away, a turn with a condition stops saying so, not «other» (task 397)", async () => {
    const s = files.store();
    const agent = new Agent({
      store: s,
      registry: serverRegistry(),
      planner: fakePlanner([
        plan(
          { id: "q", op: "call", tool: "entities.query", args: { type: lit("pedido") } },
          {
            id: "b",
            op: "call",
            tool: "entities.search",
            when: ref("$q"),
            args: { text: lit("silla") },
          },
        ),
      ]),
      reader: scriptedReader([]),
      now: () => Date.now(),
      tz: ZONE,
      turnEngine: turnEngineFor(s, {
        zone: ZONE,
        box: sandboxBox({ socket: "/tmp/no-box-here.sock" }),
      }),
    });
    const r = await agent.turn({ text: "Busca la silla", origin: TURN });
    expect([r.status, r.error]).toEqual(["stopped", "engine-code.unavailable"]);
  });

  const HIS_PAGE = label("user", "personal", [{ kind: "user-edit", id: "page:p_ejemplo" }]);
  it("D-100: a plan a model wrote cannot change what a rule asks for so that a record it only knows to exist opens, on either engine; the rest of that record it can, and a button of a page of his can do both", async () => {
    const change = (id: string, field: string, value: string) =>
      plan({
        id: "u",
        op: "call",
        tool: "entities.update",
        args: { id: lit(id), values: fn("obj", lit(field), lit(value)) },
      });
    for (const isNew of [false, true]) {
      const s = files.store();
      const nota = s.schema().types[PEDIDO]?.fields.find((f) => f.key === "nota")?.id as string;
      const filter = [{ field: nota, op: "is", value: "segundo" }];
      s.setAiRule({ type: PEDIDO, filter, level: "opaque" }, "portatil");
      const dos = firstOf(s, "Dos").entity.id;
      const title = s.schema().types[PEDIDO]?.fields.find((f) => f.id === "f_title")?.key as string;
      const opens = change(dos, "nota", "abierto");
      const { agent } = engine(isNew, s, [opens, change(dos, title, "Otro")]);
      const seen = () => readWhole(s).get(dos);
      const r = await agent.turn({ text: "Cambia la nota del pedido Dos", origin: TURN });
      expect([isNew, r.status, r.error, seen()]).toEqual([
        isNew,
        "stopped",
        isNew ? "engine-other" : "tool-store-locked",
        null,
      ]);
      expect(s.get(dos)?.entity.values.f_nota).toBe("segundo");
      await agent.turn({ text: "Cambia el título del pedido Dos", origin: TURN });
      expect([s.get(dos)?.entity.values.f_title, seen()]).toEqual(["Otro", null]);
      // A button of a page he presses does both.
      const button = { plan: opens, bind: {}, lit: HIS_PAGE };
      const press = await agent.turn({ text: "«Abrir»", origin: TURN, button });
      expect([isNew, press.status, seen() === null]).toEqual([isNew, "done", false]);
    }
  });

  it("D-133, P31 · on the new engine too, what a record only known to exist holds takes no turn another way that the next one is told of, and what waits for it is not said to wait", async () => {
    const PRODUCTO = typeId("producto");
    const name = (s: UserStore) =>
      s
        .schema()
        .types[PRODUCTO]?.fields.find((f) => f.id === s.schema().types[PRODUCTO]?.titleField)
        ?.key as string;
    const two = fn("eq", ref("$q[0].nota"), lit("segundo"));
    const say = (id: string, text: string, when?: unknown) => ({
      id,
      op: "reply",
      component: "text",
      data: { template: lit(text) },
      ...(when ? { when } : {}),
    });
    const call = (id: string, tool: string, args: object, when?: unknown) => ({
      id,
      op: "call",
      tool,
      args,
      ...(when ? { when } : {}),
    });
    const q = (equals?: string) =>
      call("q", "entities.query", {
        type: lit("pedido"),
        ...(equals ? { field: lit("nota"), equals: lit(equals) } : {}),
      });
    /** What the turn after `steps` is given, in an account whose one order says `nota`. */
    const told = async (nota: string, steps: (s: UserStore) => unknown[]) => {
      const s = files.store();
      ensureSystemTypes(s);
      const dos = firstOf(s, "Dos").entity.id;
      for (const x of s.list(PEDIDO))
        if (x.entity.id !== dos) s.remove(x.entity.id, { actor: "user" });
      s.update(
        dos,
        { f_nota: { value: nota, label: s.get(dos)?.labels.f_nota as Label } },
        { actor: "user" },
      );
      s.setAiAccess(PEDIDO, "opaque", "portatil");
      const { agent, took } = engine(
        true,
        s,
        [
          plan(...steps(s)),
          plan(
            call("p", "inbox.pending", {}),
            say("n", "Nada", fn("eq", fn("count", ref("$p")), lit(0))),
          ),
          plan(say("z", "Vale")),
        ],
        undefined,
        {
          of: () => null,
          pending: () => pendingFacts(s, { mailAccount: null }),
        },
      );
      const inputs: unknown[] = [];
      const seen = agent as unknown as { plannerInput(st: unknown): unknown };
      const real = seen.plannerInput.bind(agent);
      seen.plannerInput = (st) => {
        const x = real(st);
        inputs.push(x);
        return x;
      };
      const conversation = createConversation(s, { now: 1 });
      const products = () => s.list(PRODUCTO).length;
      const before = products();
      const turns = [];
      // The second one looks at the Bandeja, and says so only if nothing waits there.
      for (const text of ["mira mis pedidos", "¿qué hay?", "vale"])
        turns.push(await agent.turn({ text, origin: TURN, conversation }));
      return { inputs: inputs.slice(1), turns, took, made: products() - before };
    };
    const cases: [string, (s: UserStore) => unknown[]][] = [
      ["a condition", () => [q(), say("a", "Sí", two), say("b", "No", fn("not", two))]],
      ["a filter", () => [q("segundo"), say("a", "Hay", fn("gt", fn("count", ref("$q")), lit(0)))]],
      ["one answer each", () => [q("segundo"), { ...say("a", "Uno"), each: ref("$q") }]],
      [
        "a row not found",
        () => [
          q("segundo"),
          { ...say("a", "Es {a}"), data: { template: lit("Es {a}"), a: ref("$q[0].nota") } },
          say("b", "Ya"),
        ],
      ],
      [
        "the list itself",
        () => [q(), { id: "a", op: "reply", component: "list", data: { items: ref("$q") } }],
      ],
      [
        "a write",
        (s) => [
          q(),
          call(
            "w",
            "entities.create",
            { type: lit("producto"), values: fn("obj", lit(name(s)), lit("Nuevo")) },
            two,
          ),
        ],
      ],
      [
        "a write after it may have stopped",
        (s) => [
          q("segundo"),
          call("g", "entities.get", { id: ref("$q[0].id") }),
          call("w", "entities.create", {
            type: lit("producto"),
            values: fn("obj", lit(name(s)), lit("Nuevo")),
          }),
        ],
      ],
      [
        "a word not found",
        () => [
          call("q", "entities.search", { type: lit("pedido"), text: lit("segundo") }),
          say("a", "No", fn("eq", fn("count", ref("$q")), lit(0))),
        ],
      ],
      [
        "what a filter finds, listed",
        () => [
          q("segundo"),
          {
            id: "a",
            op: "reply",
            component: "list",
            data: { items: ref("$q"), fields: lit("nota") },
          },
        ],
      ],
      [
        "a question with it",
        () => [
          q("segundo"),
          { id: "a", op: "ask", control: "choice", prompt: lit("¿Cuál?"), options: ref("$q") },
        ],
      ],
      [
        "something to remember",
        () => [q(), call("m", "memory.save", { text: lit("Va por el segundo") }, two)],
      ],
    ];
    for (const [what, steps] of cases) {
      const [a, b] = [await told("segundo", steps), await told("tercera nota", steps)];
      expect(a.took[0], what).toEqual([
        "new",
        what.includes("list") ? expect.not.stringMatching("closed") : "closed",
      ]);
      expect(a.inputs, what).toHaveLength(2);
      expect(a.inputs, what).toEqual(b.inputs);
      expect([a.made, b.made], what).toEqual([0, 0]);
    }
  });

  it("AU-143 · a turn that updates a row by an id the model typed runs on the new engine, reading the row first, and its update is decided as on the old one", async () => {
    const [a, b] = [files.store(), files.store()] as const;
    // The id the model saw and typed: each store's own «Dos».
    const typed = (s: UserStore) =>
      plan({
        id: "u",
        op: "call",
        tool: "entities.update",
        args: {
          id: lit(firstOf(s, "Dos").entity.id),
          values: fn("obj", lit("nota"), lit("revisado")),
        },
      });
    const before = engine(false, a, [typed(a)]);
    const after = engine(true, b, [typed(b)]);
    const ra = await before.agent.turn({ text: "Marca el pedido Dos", origin: TURN });
    const rb = await after.agent.turn({ text: "Marca el pedido Dos", origin: TURN });
    expect(after.took).toEqual([["new", null]]);
    expect(rb.status).toBe(ra.status);
    expect(firstOf(b, "Dos").entity.values.f_nota).toBe("revisado");
    expect(firstOf(a, "Dos").entity.values.f_nota).toBe("revisado");
    // The write is decided as before; the new engine reads the row first, a read of its own.
    const writes = (d: typeof before.decided) =>
      d.filter((x) => x.effect !== "read").map((x) => [x.tool, x.decision, x.rule]);
    expect(writes(after.decided)).toEqual(writes(before.decided));
    expect(
      after.decided.filter((x) => x.effect === "read").map((x) => [x.tool, x.decision]),
    ).toEqual([["entities.get", "allow"]]);
    // An id typed that is no longer there: step by step, which says it is not found, as before.
    const c = files.store();
    const gone = engine(true, c, [
      plan({
        id: "u",
        op: "call",
        tool: "entities.update",
        args: { id: lit("e_ya_no_esta"), values: fn("obj", lit("nota"), lit("x")) },
      }),
    ]);
    const none = await gone.agent.turn({ text: "Marca uno que no está", origin: TURN });
    expect(gone.took).toEqual([["new", "translation"]]);
    expect(none.error).toBe("tool-not-found");
  });

  it(
    "AU-227 · A-15 · a turn of ten steps on the new engine over a collection of thousands of rows costs no more than 250 ms over the old one",
    TIMED,
    async () => {
      const rows = 3000;
      const fill = (s: UserStore) => {
        for (let i = 0; i < rows; i++)
          s.create(
            PEDIDO,
            {
              f_title: { value: `Pedido ${i}`, label: OUTSIDE },
              f_importe: { value: i, label: OUTSIDE },
            },
            { actor: "user" },
          );
      };
      const ten = plan(
        ...Array.from({ length: 9 }, (_, i) => ({
          id: `q${i}`,
          op: "call",
          tool: "entities.query",
          args: { type: lit("pedido"), limit: lit(200) },
        })),
        // Its figure is an expression, so it runs in the box on the new engine.
        {
          id: "r",
          op: "reply",
          component: "number",
          data: { value: fn("count", ref("$q8")) },
        },
      );
      const [a, b] = [files.store(), files.store()];
      fill(a);
      fill(b);
      const before = engine(false, a, [ten]);
      const after = engine(true, b, [ten]);
      // Once each first, so neither pays the first compile alone.
      await before.agent.turn({ text: "Mira los pedidos", origin: TURN });
      await after.agent.turn({ text: "Mira los pedidos", origin: TURN });
      const t0 = cpu();
      await before.agent.turn({ text: "Mira los pedidos", origin: TURN });
      const old = cpu() - t0;
      const t1 = cpu();
      const r = await after.agent.turn({ text: "Mira los pedidos", origin: TURN });
      const now = cpu() - t1;
      expect(r.status).toBe("done");
      expect(after.took.every(([e]) => e === "new")).toBe(true);
      under(now - old, 250, "cpu");
    },
  );
});

/** The differences the new engine may have from the old one (AU-265), each less trusted or more told, never the opposite. */
const TOLERATED = [
  /** A value shown (in a proposal, in an answer) may be less trusted (`sameLeft`): it is only ever shown or proposed. */
  "shown-value",
  /** The id of a row changed or deleted reaches `decide` as the plan's (`idFromPlan`, question C): no rule tells it. */
  "write-id",
  /** A row the plan names by an id it was given is read before it is written: a read more, decided and audited. */
  "read-first",
  /** A proposal is written in the audit once the run ends, not between the acts around it; the journal keeps their order. */
  "audit-order",
] as const;

/** The kinds of turn of §5.18's table, each with the plans of the differential's that are of it, by a part of their names. */
const KINDS_OF_TURN: Readonly<Record<string, readonly string[]>> = {
  "rows to a reader": ["a reader for each row", "the rows given whole to a reader"],
  "rows to a question": ["options are the rows found", "cites a row's option"],
  "rows to an answer": ["the rows in a list", "the rows in a table", "the rows in a chart"],
  "a condition from outside": ["the write under it is proposed, the one after it goes alone"],
  "the value of a branch cited after it": ["a reader under a condition on a value from outside"],
  "a list walked": [
    "a card for each",
    "more than 50 items",
    "two of different lengths",
    "past the steps",
  ],
  "Boni's actions": [
    "his words kept",
    "denied",
    "not his own, proposed",
    "a collection deleted",
    "a collection made",
    "an extension",
    "a notice",
  ],
  "the questions left": ["a question by a property", "a file he gives"],
  "a rehearsal": ["a rehearsal of writes", "whose data changed since"],
  "a reader in doubt": ["a reader in doubt asks him"],
  "a page's button": ["on a page he wrote", "on a page a run wrote"],
  "his volume": ["among 2,000 rows"],
};

/** A page's button over the row «Uno» (buttons.ts), every value with the label of whoever wrote the page. */
const pressedOn = (s: UserStore, said: Label, tool: string) => {
  const values = tool === "entities.update";
  const args = { id: ref("$record"), ...(values ? { values: ref("$values") } : {}) };
  return {
    plan: plan({ id: "s1", op: "call", tool, args }),
    bind: {
      record: leaf(firstOf(s, "Uno").entity.id, said),
      ...(values ? { values: rec({ title: leaf("Hecha", said) }, said) } : {}),
    },
    lit: said,
  };
};

/** «Pedido» shaped like his collections: a select, a field he hid, one whose name came from a mail (the planner knows it as `field_<id>`), and each row's text. */
const shaped = (s: UserStore) => {
  const own = s.schema().types[PEDIDO]?.fields[0]?.label as Label;
  const add = (field: Record<string, unknown>) =>
    s.applySchema(
      { op: "add_field", type: PEDIDO, field: { label: own, ...field } as never },
      { actor: "user" },
    );
  add({
    id: "f_estado",
    key: "estado",
    name: "Estado",
    type: "select",
    options: [
      { id: "o_abierto", name: "Abierto", label: own },
      { id: "o_cerrado", name: "Cerrado", label: own },
    ],
  });
  add({ id: "f_interno", key: "interno", name: "Interno", type: "text", hidden: true });
  add({ id: "f_origen", key: "origen", name: "Origen", type: "text", label: OUTSIDE });
  for (const [title, estado] of [
    ["Uno", "o_abierto"],
    ["Dos", "o_cerrado"],
  ] as const)
    s.update(
      firstOf(s, title).entity.id,
      {
        f_estado: { value: estado, label: own },
        f_interno: { value: "no se ve", label: own },
        f_origen: { value: "un correo", label: OUTSIDE },
        [BODY]: { value: `El texto de ${title}`, label: own },
      },
      { actor: "user" },
    );
};

/** A turn's rows given to a reader, a question, an answer and a condition, over the `shaped` ones (AU-257). */
const SHAPED_PLANS: { name: string; plan: Plan; steps?: TurnSteps }[] = (() => {
  const q = { id: "q", op: "call", tool: "entities.query", args: { type: lit("pedido") } };
  const write = (values: unknown, more = {}) => ({
    id: "c",
    op: "call",
    tool: "entities.create",
    args: { type: lit("pedido"), values },
    ...more,
  });
  const shows = (component: string, data: unknown) =>
    plan(q, { id: "r", op: "reply", component, data });
  return [
    {
      name: "the rows given whole to a reader",
      steps: VALUES,
      plan: plan(
        q,
        { id: "s", op: "read", reader: "summarize", input: ref("$q") },
        { id: "r", op: "reply", component: "text", data: { template: lit("{a}"), a: ref("$s") } },
      ),
    },
    {
      name: "a question that cites a row's option",
      steps: "row",
      plan: plan(q, { id: "k", op: "ask", control: "yesno", prompt: ref("$q[0].estado") }),
    },
    {
      name: "the rows in a list",
      plan: shows("list", {
        items: ref("$q"),
        fields: lit("title,estado"),
        caption: lit("Pedidos"),
      }),
    },
    {
      name: "the rows in a table",
      plan: shows("table", { rows: ref("$q"), caption: lit("Pedidos") }),
    },
    {
      name: "the rows in a chart",
      plan: shows("chart", {
        labels: ref("$q.estado"),
        values: ref("$q.importe"),
        caption: lit("Por estado"),
      }),
    },
    {
      name: "a condition on an option by its name",
      plan: plan(
        q,
        write(fn("obj", lit("title"), lit("Tres")), {
          when: fn("eq", ref("$q[0].estado"), lit("Abierto")),
        }),
      ),
    },
    {
      name: "a condition on a field whose name came from a mail",
      plan: plan(
        q,
        write(fn("obj", lit("title"), lit("Tres")), {
          when: fn("eq", ref("$q[0].field_f_origen"), lit("un correo")),
        }),
      ),
    },
    {
      name: "a row written with an option and its text, and every row's option changed",
      plan: plan(
        write(
          fn(
            "obj",
            lit("title"),
            lit("Tres"),
            lit("estado"),
            lit("Abierto"),
            lit("body"),
            lit("El texto de Tres"),
          ),
        ),
        q,
        {
          id: "u",
          op: "call",
          tool: "entities.update",
          each: ref("$q"),
          args: { id: ref("$item.id"), values: fn("obj", lit("estado"), lit("Cerrado")) },
        },
      ),
    },
  ];
})();

/** Every turn the translator's document runs, or that a list above has, as the differential against the file lives it. */
function FIXED_CASES(): Case[] {
  const his = label("user", "personal", [{ kind: "user-edit", id: "page:p_ejemplo" }]);
  const model = label("model", "personal", [{ kind: "code", id: "pages" }]);
  const memory = (text: unknown, ...before: unknown[]) =>
    plan(
      ...before,
      { id: "m", op: "call", tool: "memory.save", args: { text } },
      {
        id: "r",
        op: "reply",
        component: "text",
        data: { template: lit("Hecho") },
      },
    );
  const remember = {
    why: null,
    text: "Recuerda que prefiero las citas por la tarde",
    prepare: (s: UserStore) => {
      ensureSystemTypes(s);
      urgentFromOutside(s);
    },
  };
  const said = quote("prefiero las citas por la tarde");
  const of = (c: { name: string; text: string; plan: Plan; prepare?: (s: UserStore) => void }) => ({
    name: c.name,
    text: c.text,
    plan: c.plan,
    ...(c.prepare ? { prepare: c.prepare } : {}),
  });
  return [
    ...PLANS.map((c) => ({ ...of(c), why: c.steps ?? null })),
    ...QUESTION_PLANS.map((c) => ({ ...of(c), why: c.steps ?? null, answers: [c.answer] })),
    ...CONFIRM_PLANS.map((c) => ({ ...of(c), why: c.steps ?? null, answers: ["yes" as const] })),
    ...WALK_CONFIRM_PLANS.map((c) => ({
      ...of(c),
      why: null,
      ...(c.limits ? { limits: c.limits } : {}),
      answers: Array.from({ length: c.cards }, () => "yes" as const),
    })),
    ...SHAPED_PLANS.map(({ steps, ...c }) => ({ ...c, why: steps ?? null, prepare: shaped })),
    ...CONFIRM_PLANS.slice(0, 1).map((c) => ({
      ...of(c),
      name: `${c.name}, and he says no`,
      why: c.steps ?? null,
      answers: ["no" as const],
    })),
    { ...remember, name: "his words kept in his memory", plan: memory(said) },
    {
      ...remember,
      name: "the model's words for his memory, proposed",
      plan: memory(lit("Prefiere la tarde")),
    },
    {
      ...remember,
      why: "row",
      name: "a note from outside for his memory, denied",
      plan: memory(ref("$q[0].nota"), {
        id: "q",
        op: "call",
        tool: "entities.query",
        args: { type: lit("pedido") },
      }),
    },
    {
      ...remember,
      name: "his words from a device that is not his own, proposed",
      plan: memory(said),
      origin: { ...TURN, trust: "shared" },
    },
    {
      name: "a collection deleted, after his card",
      why: null,
      plan: plan(
        { id: "d", op: "call", tool: "schema.delete_type", args: { type: lit("vacia") } },
        { id: "r", op: "reply", component: "text", data: { template: lit("Hecho") } },
      ),
      text: "Borra la colección Vacía",
      prepare: (s) =>
        seed(s, [{ key: "vacia", name: "Vacía", folder: "vacias/", fields: { nota: "text" } }], {}),
      answers: ["yes"],
    },
    {
      name: "a collection made, and another renamed",
      why: null,
      plan: plan(
        {
          id: "t",
          op: "call",
          tool: "schema.create_type",
          args: { name: quote("Obras"), about: lit("Las obras de casa") },
        },
        {
          id: "n",
          op: "call",
          tool: "schema.rename_type",
          args: { type: lit("pedido"), name: quote("Encargos") },
        },
        { id: "r", op: "reply", component: "text", data: { template: lit("Hecho") } },
      ),
      text: "Crea la colección Obras y llama Encargos a los pedidos",
      answers: ["yes"],
    },
    {
      name: "an extension turned off, a change of Boni's own",
      why: null,
      plan: plan({
        id: "x",
        op: "call",
        tool: "extensions.enable",
        args: { extension: lit("money"), on: lit(false) },
      }),
    },
    {
      name: "a notice",
      why: null,
      plan: plan({ id: "n", op: "call", tool: "notify", args: { text: lit("Listo") } }),
    },
    ...(
      [
        ["a button that changes a row, on a page he wrote", his, "entities.update"],
        ["a button that changes a row, on a page a run wrote", model, "entities.update"],
        ["a button that deletes a row, on a page he wrote", his, "entities.delete"],
      ] as const
    ).map(([name, by, tool]) => ({
      name,
      why: null,
      plan: plan(),
      text: "«Hecha»",
      button: (s: UserStore) => pressedOn(s, by, tool),
      ...(tool === "entities.delete" ? { answers: ["yes" as const] } : {}),
    })),
  ];
}

/** What a turn left (`lived`), said by what the rules read and what he sees: the form the two engines are compared in. */
function reduced(all: Record<string, unknown>) {
  const result = all.result as Awaited<ReturnType<Agent["turn"]>>;
  const decided = all.decided as {
    tool: string | null;
    args: PolicyCall["args"];
    control: Label | null;
    rows: number | null;
    origin: Origin;
    decision: Decision;
  }[];
  const values = (e: { values: unknown; body?: unknown }) => [e.values, e.body ?? null];
  const rows = (x: unknown) => {
    const { n, rows, gone } = x as { n: number; rows: { values: unknown }[]; gone: string[] };
    return { n, rows: rows.map(values), gone: gone.length };
  };
  const lines = all.journal as { step: string; kind: string; decision: string; rule: string }[];
  const audit = all.audit as [
    string,
    string,
    string,
    unknown,
    { type: string; fields: string[] }[],
  ][];
  return {
    end: [result.status, result.error, result.notices],
    decided: decided.map((d) => ({
      tool: d.tool,
      args: argsIntegrity(d.args),
      control: integrity(d.control),
      rows: d.rows,
      origin: d.origin,
      decision: d.decision.kind,
      rule: d.decision.rule,
    })),
    proposals: (all.proposals as { tool: string; args: { values?: unknown; why?: unknown } }[]).map(
      (p) => ({
        tool: p.tool,
        why: frozen(p.args.why ?? null),
        values: frozen(p.args.values ?? null),
      }),
    ),
    replies: result.replies.map((x) => [x.component, frozen(x.data)]),
    cards: (all.cards as [Record<string, unknown> | null, unknown][]).map(([card, then]) => {
      const { id: _, ...view } = card ?? {};
      return [frozen(view), rows(then)];
    }),
    rows: rows(all.rows),
    memory: all.memory,
    types: all.types,
    undone: all.undone,
    reads: all.reads,
    journal: lines
      .filter((x) => x.kind === "call" || x.kind === "ask")
      .map((x) => [x.step, x.kind, x.decision, x.rule]),
    audit: audit.map(([tool, decision, rule, , seen]) => [
      tool,
      decision,
      rule,
      seen.map((x) => `${x.type}:${[...x.fields].sort().join(",")}`).sort(),
    ]),
  };
}

/**
 * The two sides without the differences of `TOLERATED`, saying in `met` which there were, and where the new engine is
 * more trusted than the old one was, which nothing tolerates.
 */
function tolerate(
  now: ReturnType<typeof reduced>,
  was: ReturnType<typeof reduced>,
  met: Set<string>,
) {
  const looser: string[] = [];
  const meet = (d: (typeof TOLERATED)[number]) => met.add(d);
  const out = structuredClone(now);
  // A read of the row by its id right before the write it is for, where the old engine had none.
  const extra = (list: unknown[], other: unknown[], isRead: (x: never) => boolean) => {
    if (list.length === other.length) return list;
    const at = list.findIndex((x) => isRead(x as never));
    if (at < 0) return list;
    meet("read-first");
    return list.filter((_, i) => i !== at);
  };
  out.decided = extra(
    out.decided,
    was.decided,
    (d: { tool: string; decision: string }) => d.tool === "entities.get" && d.decision === "allow",
  ) as typeof out.decided;
  out.audit = extra(
    out.audit,
    was.audit,
    (a: unknown[]) => a[0] === "entities.get" && a[1] === "allow",
  ) as typeof out.audit;
  out.journal = extra(
    out.journal,
    was.journal,
    (j: unknown[]) => j[1] === "call" && j[2] === "allow",
  ) as typeof out.journal;
  const byText = (a: unknown, b: unknown) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1);
  const [mine, his] = [out.audit, was.audit].map((a) => [...a].sort(byText));
  if (isDeepStrictEqual(mine, his) && !isDeepStrictEqual(out.audit, was.audit)) {
    meet("audit-order");
    out.audit = structuredClone(was.audit);
  }
  const ids = idFromPlan(out.decided, was.decided);
  if (ids.some((d, i) => d !== out.decided[i] && d.args !== out.decided[i]?.args)) meet("write-id");
  out.decided = ids;
  // A value shown, leaf by leaf: the old engine's label is the floor (A-01).
  const walk = (a: unknown, b: unknown, at: string) => {
    if (!a || !b || typeof a !== "object" || typeof b !== "object") return;
    const [x, y] = [a as Record<string, unknown>, b as Record<string, unknown>];
    if (
      typeof x.integrity === "string" &&
      typeof y.integrity === "string" &&
      x.integrity !== y.integrity
    ) {
      const [lx, ly] = [x.integrity, y.integrity].map((i) => INTEGRITY.indexOf(i as "user")) as [
        number,
        number,
      ];
      if (lx > ly) looser.push(`${at}: ${x.integrity} where it was ${y.integrity}`);
      else {
        meet("shown-value");
        x.integrity = y.integrity;
      }
    }
    for (const k of Object.keys(x)) walk(x[k], y[k], `${at}.${k}`);
  };
  walk(out.proposals, was.proposals, "proposals");
  walk(out.replies, was.replies, "replies");
  return { now: out, was, looser };
}

describe("every turn on the new engine (F16, task 184)", () => {
  it(
    "AU-256 · diagnose counts a year of saved turn plans by engine and by reason, one at a time, and names counts and codes only, none of the person's texts or names",
    TIMED,
    async () => {
      const DAY = 24 * 60 * 60 * 1000;
      const now = Date.parse("2026-12-04T12:00:00Z");
      const store = files.store(() => now);
      // Plans shaped like his turns: a query and an answer (the new engine), and one of each reason with what it was.
      const shapes: [Plan, string][] = [
        [
          plan(
            { id: "q", op: "call", tool: "entities.query", args: { type: lit("pedido") } },
            {
              id: "r",
              op: "reply",
              component: "text",
              data: { template: lit("Hay {n}"), n: fn("count", ref("$q")) },
            },
          ),
          "new",
        ],
        [
          plan({
            id: "m",
            op: "call",
            tool: "memory.save",
            args: { text: quote("llamar al taller") },
          }),
          "new",
        ],
        [
          plan({
            id: "k",
            op: "ask",
            control: "choice",
            prompt: lit("¿Cuál?"),
            field: lit("pedido.nota"),
          }),
          "op ask:field",
        ],
        [
          plan({ id: "k", op: "ask", control: "rehearsal", prompt: lit("¿Lo guardo?") }),
          "op ask:rehearsal",
        ],
        [
          plan(
            {
              id: "Pedido_de_Ana",
              op: "call",
              tool: "entities.query",
              args: { type: lit("pedido") },
            },
            { id: "s", op: "read", reader: "summarize", input: ref("$Pedido_de_Ana") },
          ),
          "new",
        ],
        [
          plan(
            { id: "q", op: "call", tool: "entities.query", args: { type: lit("pedido") } },
            {
              id: "c",
              op: "call",
              tool: "entities.create",
              when: fn("gt", ref("$q[1].importe"), lit(20)),
              args: {
                type: lit("pedido"),
                values: fn("obj", lit("title"), quote("Pedido de Ana")),
              },
            },
          ),
          "condition",
        ],
        [
          plan(
            {
              id: "q",
              op: "call",
              tool: "entities.query",
              args: { type: lit("pedido"), equals: fn("obj", lit("nota"), lit("urgente")) },
            },
            { id: "r", op: "reply", component: "text", data: { template: lit("Vale") } },
          ),
          "translation",
        ],
      ];
      // A page's button: one call over what it binds (buttons.ts).
      const button = plan({
        id: "s1",
        op: "call",
        tool: "entities.update",
        args: { id: ref("$record"), values: ref("$values") },
      });
      // A year of turns, about twenty a day, and older ones and a page's chat that are not read.
      const perDay = 20;
      let n = 0;
      const add = (started: number, p: Plan, flow?: string) => {
        const id = `r${++n}`;
        store.journal.startRun({
          id,
          turn: `t${n}`,
          origin: "turn",
          device: "d_portatil",
          started,
          ...(flow ? { flow, flowVersion: 1 } : {}),
        });
        store.journal.setPlan(id, p);
      };
      for (let d = 0; d < 365; d++)
        for (let i = 0; i < perDay; i++) {
          const k = (d * perDay + i) % (shapes.length + 1);
          add(
            now - d * DAY - i * 60_000,
            k === shapes.length ? button : (shapes[k] as [Plan, string])[0],
          );
        }
      add(now - 200 * DAY, shapes[1]?.[0] as Plan, "f_chat_de_pagina");
      const before = {
        version: store.version(),
        actions: store.audit.storage().audit.actions,
        runs: store.journal.runs(100_000).length,
      };

      // What the translator could not say is a code: a step's own id, the planner's, never comes out.
      expect(turnDetail("atom:ref:$Pedido_de_Ana")).toBe("atom:ref");
      expect(turnDetail("tool:entities.update.Pedido de Ana")).toBe("other");
      expect(turnDetail("reply:list.group")).toBe("reply:list.group");
      // One at a time: the journal hands an iterator, not the year in an array.
      const plans = store.journal.turnPlans(0, now + 1);
      expect(Array.isArray(plans)).toBe(false);

      const t0 = cpu();
      const year = turnEngines(store, now - 365 * DAY, now + 1);
      const took = cpu() - t0;
      const turns = 365 * perDay;
      expect(year.turns).toBe(turns);
      // Each shape is counted where `turnRoute` sends it today, and the buttons apart (AU-263).
      const each = Math.floor(turns / (shapes.length + 1));
      expect(year.buttons).toBeGreaterThanOrEqual(each);
      expect(year.onNew).toBeGreaterThanOrEqual(each);
      expect(year.before).toEqual({});
      expect(Object.keys(year.bySteps).sort()).toEqual(["condition", "op", "translation"].sort());
      expect(year.detail["op ask:field"]).toBeGreaterThanOrEqual(each);
      expect(year.detail["op ask:rehearsal"]).toBeGreaterThanOrEqual(each);
      expect(year.detail["translation tool:entities.query.field"]).toBeGreaterThanOrEqual(each);
      expect(year.unreadable).toBe(0);
      expect(year.onNew + year.buttons).toBe(turns);
      // A-15: a year of his turns, counted with his volume, in the time a diagnosis may take.
      under(took, 1500, "cpu");

      // The diagnosis says the last 90 days (the first turn of the 90th day ago is on its edge), counts and codes only:
      // no quote, no step id, no collection or field.
      const lines = await diagnose(store, { now, tz: ZONE, usdToEur: 0.92 });
      const line = lines.find((l) => l.startsWith(`turnos de ${TURN_MEASURE_DAYS} días: `)) ?? "";
      expect(line).toMatch(
        new RegExp(
          `^turnos de 90 días: ${TURN_MEASURE_DAYS * perDay + 1} con plan; motor nuevo \\d+ \\(paso a paso: .*\\); motor de antes \\d+ \\(.*\\); botones \\d+ \\(aparte\\); ilegibles 0; en \\d+ ms$`,
        ),
      );
      const detail =
        lines.find((l) => l.startsWith("  paso a paso y motor de antes, por cosa: ")) ?? "";
      expect(detail).toContain("op ask:field");
      for (const text of [line, detail])
        for (const secret of ["taller", "Ana", "pedido", "Pedido", "importe", "nota", "urgente"])
          expect(text).not.toContain(secret);
      // It wrote nothing and recorded no read.
      expect({
        version: store.version(),
        actions: store.audit.storage().audit.actions,
        runs: store.journal.runs(100_000).length,
      }).toEqual(before);
    },
  );

  it("AU-257 · a turn's rows are the record as the planner saw it (id, type, option names, text): a reader, a question and a reply in a list, a table or a chart get the same on both engines, and the audit names the same records and fields", async () => {
    const query = { id: "q", op: "call", tool: "entities.query", args: { type: lit("pedido") } };
    const run = async (p: Plan, why: TurnSteps | null = null) => {
      const r = await both(p, "Hazlo", shaped);
      expect(r.after.took, JSON.stringify(p.steps)).toEqual([["new", why]]);
      expect(r.rb.error, JSON.stringify(p.steps)).toBe(r.ra.error);
      expect(sameLeft(left(r.after.store, r.rb), left(r.before.store, r.ra))).toEqual([]);
      return r;
    };

    // A reader over the rows reads the same text: each record whole, its option by name, its text; never the hidden
    // field. The audit names the same notes and fields.
    const reader = await run(
      plan(
        query,
        { id: "s", op: "read", reader: "summarize", input: ref("$q") },
        { id: "r", op: "reply", component: "text", data: { template: lit("Leído") } },
      ),
    );
    // Each store made its own ids.
    const noIds = (xs: readonly string[]) => xs.map((x) => x.replace(/e_[0-9a-z]{26}/g, "<id>"));
    expect(noIds(reader.after.reads)).toEqual(noIds(reader.before.reads));
    expect(reader.after.reads.join("")).toContain("Cerrado");
    expect(reader.after.reads.join("")).toContain("El texto de Dos");
    expect(reader.after.reads.join("")).not.toContain("o_cerrado");
    expect(reader.after.reads.join("")).not.toContain("no se ve");
    // Its record, the reader's line, the turn's words are the same.
    expect(left(reader.after.store, reader.rb).audit).toEqual(
      left(reader.before.store, reader.ra).audit,
    );

    // A question whose words are a row's field waits with the same card.
    const asked = await run(
      plan(query, { id: "k", op: "ask", control: "yesno", prompt: ref("$q[0].estado") }),
      "row",
    );
    const { id: _a, ...was } = (asked.ra.pending ?? {}) as AskView;
    const { id: _b, ...now } = (asked.rb.pending ?? {}) as AskView;
    expect(now).toEqual(was);

    // A list, a table and a chart paint the same: names, not ids, each value with how far to trust it.
    for (const [component, data] of [
      ["list", { items: ref("$q"), fields: lit("title,estado"), caption: lit("Pedidos") }],
      ["table", { rows: ref("$q"), caption: lit("Pedidos") }],
      [
        "chart",
        { labels: ref("$q.estado"), values: ref("$q.importe"), caption: lit("Por estado") },
      ],
    ] as const) {
      const r = await run(plan(query, { id: "r", op: "reply", component, data }));
      const painted = (x: unknown) => JSON.parse(noIds([JSON.stringify(x)])[0] as string);
      expect(painted(r.rb.replies), component).toEqual(painted(r.ra.replies));
    }

    // A condition cites any field: the option by its name, a field named from a mail.
    for (const when of [
      fn("eq", ref("$q[0].estado"), lit("Abierto")),
      fn("eq", ref("$q[0].field_f_origen"), lit("un correo")),
    ])
      await run(
        plan(query, {
          id: "c",
          op: "call",
          tool: "entities.create",
          when,
          args: { type: lit("pedido"), values: fn("obj", lit("title"), lit("Tres")) },
        }),
      );

    // A write by those names: the option by its name, the text as `body`; each row walked, by its id.
    const writes = await run(
      plan(
        {
          id: "c",
          op: "call",
          tool: "entities.create",
          args: {
            type: lit("pedido"),
            values: fn(
              "obj",
              lit("title"),
              lit("Tres"),
              lit("estado"),
              lit("Abierto"),
              lit("body"),
              lit("El texto de Tres"),
            ),
          },
        },
        query,
        {
          id: "u",
          op: "call",
          tool: "entities.update",
          each: ref("$q"),
          args: { id: ref("$item.id"), values: fn("obj", lit("estado"), lit("Cerrado")) },
        },
      ),
    );
    const rows = (st: UserStore) =>
      st
        .list(PEDIDO)
        .map((e) => [
          e.entity.values.f_title,
          e.entity.values.f_estado ?? null,
          e.entity.body ?? null,
        ])
        .sort();
    expect(rows(writes.after.store)).toEqual(rows(writes.before.store));
    expect(rows(writes.after.store).map((x) => x[1])).toEqual([
      "o_cerrado",
      "o_cerrado",
      "o_cerrado",
    ]);
  });
  it("AU-260 · every action of the list runs in a turn: one of Boni's that changes something is decided as before, and one the owner confirms waits on the same card, whose «Sí» goes on with the run", async () => {
    // «Recuerda que prefiero las citas por la tarde»: his words are saved, with the same rule, on both engines; the
    // model's own words ask him first on both (A-11), and nothing is saved.
    for (const said of [
      quote("prefiero las citas por la tarde"),
      lit("Prefiere las citas por la tarde"),
    ]) {
      const p = plan({ id: "m", op: "call", tool: "memory.save", args: { text: said } });
      const { before, after, ra, rb } = await both(
        p,
        "Recuerda que prefiero las citas por la tarde",
        // His memory is one of Boni's own collections, as the server makes it.
        ensureSystemTypes,
      );
      expect(after.took).toEqual([["new", null]]);
      expect([rb.status, rb.error]).toEqual([ra.status, ra.error]);
      expect(rb.status).toBe("done");
      expect(rb.notices).toEqual(ra.notices);
      expect(after.decided.map((d) => [d.tool, d.decision, d.rule])).toEqual(
        before.decided.map((d) => [d.tool, d.decision, d.rule]),
      );
      const kept = (s: UserStore) => s.list("memory").map((e) => e.entity.values);
      expect(kept(after.store)).toEqual(kept(before.store));
      expect(kept(after.store)).toHaveLength("quote" in said ? 1 : 0);
      expect(rb.proposals).toHaveLength("quote" in said ? 0 : 1);
      expect(left(after.store, rb)).toEqual(left(before.store, ra));
    }

    // Deleting a collection is the owner's card (P5, `alwaysConfirm`): the turn waits on that card, his
    // «Sí» deletes it once, and the rest of the plan runs after it.
    const empty = (s: UserStore) =>
      seed(s, [{ key: "vacia", name: "Vacía", folder: "vacias/", fields: { nota: "text" } }], {});
    const p = plan(
      { id: "d", op: "call", tool: "schema.delete_type", args: { type: lit("vacia") } },
      { id: "r", op: "reply", component: "text", data: { template: lit("Hecho") } },
    );
    const t = await hostTurn(p, "Borra la colección Vacía", empty);
    expect([t.r.status, t.r.error]).toEqual(["waiting", null]);
    expect(t.r.pending?.kind).toBe("confirm");
    const vacia = () => Object.values(t.store.schema().types).find((x) => x.key === "vacia");
    expect(vacia()?.archived).toBeFalsy();
    expect(vacia()).toBeDefined();
    const card = t.r.pending as { id: string; view: unknown };
    const yes = await t.host.agent(1).confirm(t.r.run, card.id, "personal");
    expect([yes.status, yes.error]).toEqual(["done", null]);
    // Deleted, it is archived (Undo brings it back).
    expect(vacia()?.archived).toBe(true);
    // His «Sí» counts once: the same card does nothing more, and is told how the first one went (D-89).
    const version = t.store.version();
    const again = await t.host.agent(1).confirm(t.r.run, card.id, "personal");
    expect(again).toEqual(yes);
    expect(t.store.version()).toBe(version);
    expect(t.lines.filter((l) => / turn \S+ on /.test(l))).toEqual([
      `agent 1: turn ${t.r.run} on new`,
    ]);
    expect(yes.replies.map((x) => x.component)).toEqual(["text"]);
    expect(
      t.store.journal
        .steps(t.r.run)
        .filter((x) => x.kind === "call")
        .map((x) => [x.step, x.decision, x.rule]),
    ).toEqual([
      ["d", "confirm", "P5"],
      ["d", "confirmed", "P5"],
    ]);
  });
  it("AU-263 · a page's button with «Hace: Acción» goes through `turnRoute` as any turn: what it binds carries the page's label, so the same row changes with the same rule on both engines, one a model wrote is decided alike, and one that deletes shows the same card", async () => {
    // As `actionTurn` (buttons.ts) makes it: its one call over what it binds, every value with the page's label.
    const pressed = (s: UserStore, said: Label, tool: string) => {
      const id = firstOf(s, "Uno").entity.id;
      const args: Record<string, unknown> = { id: ref("$record") };
      const bind: Record<string, ReturnType<typeof leaf>> = { record: leaf(id, said) };
      if (tool === "entities.update") {
        args.values = ref("$values");
        bind.values = rec({ title: leaf("Hecha", said), nota: leaf("de la página", said) }, said);
      }
      return {
        plan: { version: 1, steps: [{ id: "s1", op: "call", tool, args }] },
        bind,
        lit: said,
      };
    };
    const his = label("user", "personal", [{ kind: "user-edit", id: "page:p_ejemplo" }]);
    const model = label("model", "personal", [{ kind: "code", id: "pages" }]);
    for (const [said, tool] of [
      [his, "entities.update"],
      [model, "entities.update"],
      [his, "entities.delete"],
    ] as const) {
      const [a, b] = [files.store(), files.store()] as const;
      const before = engine(false, a, []);
      const after = engine(true, b, []);
      const ra = await before.agent.turn({
        text: "«Hecha»",
        origin: TURN,
        button: pressed(a, said, tool),
      });
      const rb = await after.agent.turn({
        text: "«Hecha»",
        origin: TURN,
        button: pressed(b, said, tool),
      });
      const what = `${tool} ${said.integrity}`;
      expect(after.took, what).toEqual([["new", null]]);
      expect([rb.status, rb.error], what).toEqual([ra.status, ra.error]);
      // The write is decided as before; the new engine reads the row the button names first, a read of its own.
      const writes = (d: typeof before.decided) =>
        d.filter((x) => x.effect !== "read").map((x) => [x.tool, x.decision, x.rule]);
      expect(writes(after.decided), what).toEqual(writes(before.decided));
      expect(
        after.decided.filter((x) => x.effect === "read").map((x) => [x.tool, x.decision]),
        what,
      ).toEqual([["entities.get", "allow"]]);
      // What is left is the same but for that read: its audit line and its journal's line, the first of the step.
      const l = left(after.store, rb);
      expect(l.audit[0]?.tool, what).toBe("entities.get");
      expect({ ...l, audit: l.audit.slice(1), journal: l.journal.slice(1) }, what).toEqual(
        left(before.store, ra),
      );
      const row = (s: UserStore) => {
        const e = s.list(PEDIDO).find((x) => x.entity.values.f_title !== "Dos");
        return e ? [e.entity.values.f_title, e.entity.values.f_nota] : null;
      };
      expect(row(after.store), what).toEqual(row(before.store));
      if (tool === "entities.delete") {
        expect(rb.status).toBe("waiting");
        const view = (r: typeof ra) => {
          const v = r.pending as { kind: string; view?: unknown } | null;
          return v ? { kind: v.kind, view: v.view } : null;
        };
        // The same card, each naming its own store's row.
        const own = (r: typeof ra, st: UserStore) =>
          JSON.parse(JSON.stringify(view(r)).replaceAll(firstOf(st, "Uno").entity.id, "<Uno>"));
        expect(own(rb, b)).toEqual(own(ra, a));
        expect(JSON.stringify(view(rb))).toContain(firstOf(b, "Uno").entity.id);
        // A page a run wrote changes the row too: he pressed its button, on both engines alike.
      } else expect(row(after.store), what).toEqual(["Hecha", "de la página"]);
    }
  });
  it("AU-260 · an action of Boni's that the rules propose or deny is decided as before: proposed, the turn's proposal and the step gives nothing; denied, the turn stops with the old code", async () => {
    // Denied (P9): what he asked to keep is a note that came from outside.
    const denied = plan(
      { id: "q", op: "call", tool: "entities.query", args: { type: lit("pedido") } },
      { id: "m", op: "call", tool: "memory.save", args: { text: ref("$q[0].nota") } },
      { id: "r", op: "reply", component: "text", data: { template: lit("Hecho") } },
    );
    // Proposed (P6): his words, on a device that is not his own.
    const proposed = plan(
      {
        id: "m",
        op: "call",
        tool: "memory.save",
        args: { text: quote("prefiero las citas por la tarde") },
      },
      { id: "r", op: "reply", component: "text", data: { template: lit("Hecho") } },
    );
    for (const [p, origin, rule, why] of [
      [denied, TURN, "P9", "row"],
      [proposed, { ...TURN, trust: "shared" } as Origin, "P6", null],
    ] as const) {
      const [a, b] = [files.store(), files.store()] as const;
      for (const s of [a, b]) {
        ensureSystemTypes(s);
        urgentFromOutside(s);
      }
      const before = engine(false, a, [p]);
      const after = engine(true, b, [p]);
      const ra = await before.agent.turn({
        text: "Recuerda que prefiero las citas por la tarde",
        origin,
      });
      const rb = await after.agent.turn({
        text: "Recuerda que prefiero las citas por la tarde",
        origin,
      });
      expect(after.took, rule).toEqual([["new", why]]);
      expect([rb.status, rb.error], rule).toEqual([ra.status, ra.error]);
      const memory = (d: typeof before.decided) =>
        d.filter((x) => x.tool === "memory.save").map((x) => [x.decision, x.rule]);
      expect(memory(after.decided), rule).toEqual(memory(before.decided));
      expect(memory(after.decided)[0]?.[1], rule).toBe(rule);
      expect(rb.notices, rule).toEqual(ra.notices);
      expect(rb.replies, rule).toEqual(ra.replies);
      expect(b.list("memory"), rule).toHaveLength(0);
      expect(sameLeft(left(b, rb), left(a, ra)), rule).toEqual([]);
    }
  });
  it("AU-263 · AU-267 · a button whose value is cited by parts runs step by step, and an action the list does not have is refused where the plan reaches it", async () => {
    const his = label("user", "personal", [{ kind: "user-edit", id: "page:p_ejemplo" }]);
    const [a, b] = [files.store(), files.store()] as const;
    const pressed = (s: UserStore) => ({
      plan: {
        version: 1,
        steps: [
          {
            id: "s1",
            op: "call",
            tool: "entities.update",
            args: { id: ref("$record"), values: fn("obj", lit("title"), ref("$values.title")) },
          },
        ],
      },
      bind: {
        record: leaf(firstOf(s, "Uno").entity.id, his),
        values: rec({ title: leaf("Hecha", his) }, his),
      },
      lit: his,
    });
    const before = engine(false, a, []);
    const after = engine(true, b, []);
    const ra = await before.agent.turn({ text: "«Hecha»", origin: TURN, button: pressed(a) });
    const rb = await after.agent.turn({ text: "«Hecha»", origin: TURN, button: pressed(b) });
    expect(after.took).toEqual([["new", "translation"]]);
    expect([rb.status, rb.error]).toEqual([ra.status, ra.error]);
    const titles = (s: UserStore) =>
      s
        .list(PEDIDO)
        .map((e) => e.entity.values.f_title)
        .sort();
    expect(titles(b)).toEqual(titles(a));
    expect(titles(b)).toContain("Hecha");

    // `checkPlan` refuses an unknown action first; were one to reach the router, the policy refuses it (P0) at its step.
    const unknown = { version: 1, steps: [{ id: "s", op: "call", tool: "no.existe", args: {} }] };
    expect(
      turnRoute(
        unknown as never,
        serverRegistry(),
        { maxWrites: 20, maxStepRuns: 40, maxModelCalls: 10 },
        "t",
        rowCollectionIn(a),
        turnFieldIn(a),
      ),
    ).toMatchObject({ engine: "new", by: "steps", reason: "tool", detail: ["tool:unknown"] });
  });
  it("AU-264 · a walk over the plan language: every action, reader, question, answer and function is refused by `checkPlan` for a turn or runs on the new engine; what the translator does not say is a closed list of shapes, which run step by step", async () => {
    const store = files.store();
    const registry = serverRegistry();
    const uno = firstOf(store, "Uno").entity.id;
    const q = { id: "q", op: "call", tool: "entities.query", args: { type: lit("pedido") } };
    const one = (...steps: unknown[]) => ({ version: 1, steps });
    const cases: [string, unknown][] = [];
    // Each action of the list with its required arguments, as a planner would write them.
    for (const name of registry.names()) {
      const tool = registry.get(name);
      const args: Record<string, unknown> = {};
      for (const k of registry.args(name)?.required ?? []) {
        const role = tool?.args[k]?.role;
        args[k] =
          role === "type"
            ? lit("pedido")
            : role === "entity"
              ? lit(uno)
              : k === "values"
                ? fn("obj", lit("title"), lit("Tres"))
                : lit("x");
      }
      cases.push([`tool ${name}`, one({ id: "s", op: "call", tool: name, args })]);
    }
    // Values that are not an object pass `checkPlan`, and the translator does not say them.
    cases.push([
      "tool entities.update with values not an object",
      one({
        id: "s",
        op: "call",
        tool: "entities.update",
        args: { id: lit(uno), values: lit("x") },
      }),
    ]);
    for (const r of READERS)
      cases.push([`read ${r}`, one({ id: "s", op: "read", reader: r, input: lit("Una nota") })]);
    for (const c of ASK_CONTROLS)
      cases.push([
        `ask ${c}`,
        one({
          id: "s",
          op: "ask",
          control: c,
          prompt: lit("¿Cuál?"),
          ...(c === "choice" || c === "several" ? { options: fn("list", lit("a"), lit("b")) } : {}),
        }),
      ]);
    cases.push([
      "ask field",
      one({
        id: "s",
        op: "ask",
        control: "choice",
        prompt: lit("¿Cuál?"),
        field: lit("pedido.nota"),
      }),
    ]);
    const data: Record<string, Record<string, unknown>> = {
      text: { template: lit("Hay {a}"), a: fn("count", ref("$q")) },
      number: { value: fn("count", ref("$q")) },
      list: { items: ref("$q"), caption: lit("Los pedidos") },
      table: { rows: ref("$q"), caption: lit("Los pedidos") },
      chart: { labels: ref("$q.title"), values: ref("$q.importe"), caption: lit("Importes") },
      run: { run: lit("r") },
    };
    for (const c of REPLY_COMPONENTS)
      cases.push([`reply ${c}`, one(q, { id: "r", op: "reply", component: c, data: data[c] })]);
    for (const c of ["list", "chart"])
      cases.push([
        `reply ${c} without caption`,
        one(q, {
          id: "r",
          op: "reply",
          component: c,
          data: Object.fromEntries(Object.entries(data[c] ?? {}).filter(([k]) => k !== "caption")),
        }),
      ]);
    const argsOf: Record<string, unknown[]> = {
      pick: [ref("$q"), lit("title")],
      item: [ref("$q"), lit(0)],
      field: [fn("item", ref("$q"), lit(0)), lit("title")],
      filter_eq: [ref("$q"), lit("nota"), lit("primero")],
      obj: [lit("a"), lit(1)],
      case: [lit(true), lit("a"), lit("b")],
      merge: [fn("obj", lit("a"), lit(1)), fn("obj", lit("b"), lit(2))],
      add_days: [fn("today"), lit(1)],
    };
    for (const [f, [min]] of Object.entries(FNS))
      cases.push([
        `fn ${f}`,
        one(q, {
          id: "r",
          op: "reply",
          component: "number",
          data: {
            value: fn(
              f,
              ...(argsOf[f] ??
                (["count", "sum", "min", "max", "length", "first"].includes(f)
                  ? [ref("$q.importe")]
                  : Array.from({ length: min }, () => lit(1)))),
            ),
          },
        }),
      ]);

    const steps: string[] = [];
    let onNew = 0;
    for (const [name, p] of cases) {
      const c = checkPlan(p, registry, TURN, []);
      if (!c.ok) continue;
      const r = turnRoute(
        c.plan,
        registry,
        { maxWrites: 20, maxStepRuns: 40, maxModelCalls: 10 },
        "t",
        rowCollectionIn(store),
        turnFieldIn(store),
      );
      if (r.by === "steps") steps.push(`${name}: ${r.reason}`);
      else onNew++;
    }
    // What the translator does not say as «Colección», «Responder» and «Preguntar» steps, and runs step by step.
    expect(steps.sort()).toEqual(
      [
        // AU-261: a question by a property and by a file, and a rehearsal.
        "ask field: op",
        "ask file: op",
        "ask rehearsal: op",
        // AU-264: an answer in a list or a chart with no caption has no step yet.
        "reply chart without caption: translation",
        "reply list without caption: translation",
        // AU-264: a text with values in it is given to the app with each value apart, as before.
        "reply text: translation",
        // AU-264: what has no shape; its tool refuses it, as before.
        "tool entities.update with values not an object: translation",
        // AU-260: an action whose values must say where they came from (a file on his screen, P23), and a count that
        // the translator's step decides as a query and labels with every row it counted.
        "tool entities.aggregate: tool",
        "tool files.read: tool",
        // D-170: what is shown on his screen, as every action of it.
        "tool screen.draft_view: tool",
        // D-152: how a month stands gives counts of the code beside what the bank wrote, each with its own label.
        "tool money.month: tool",
        // AU-142: what starts one of his automations, or a flow of before, ends the turn's plan when that one waits.
        "tool automations.run: tool",
      ].sort(),
    );
    // Every other action of the list a turn may call runs there (AU-260): none is left for a reason of its own.
    expect(
      steps.filter(
        (b) => b.startsWith("tool ") && !b.includes(" not an object") && !b.endsWith(": tool"),
      ),
    ).toEqual([]);
    expect(onNew).toBeGreaterThan(60);
  });
  it("AU-258 · a condition's label stays in its branch: the act under it and the value it gives carry it, the empty one too, and a write after the branch is decided as on the old engine; a saved document cannot hold the step that ends a branch", async () => {
    // §5.18's example, with «urgente» come from a mail: «llamar al taller» goes to the Bandeja, «comprar pan» alone.
    const example = plan(
      { id: "q", op: "call", tool: "entities.query", args: { type: lit("pedido") } },
      {
        id: "t",
        op: "call",
        tool: "entities.create",
        when: fn(
          "gt",
          fn("count", fn("filter_eq", ref("$q"), lit("nota"), lit("urgente"))),
          lit(0),
        ),
        args: { type: lit("pedido"), values: fn("obj", lit("title"), lit("Llamar al taller")) },
      },
      {
        id: "p",
        op: "call",
        tool: "entities.create",
        args: { type: lit("pedido"), values: fn("obj", lit("title"), lit("Comprar pan")) },
      },
    );
    const store = files.store();
    urgentFromOutside(store);
    const after = engine(true, store, [example]);
    const r = await after.agent.turn({
      text: "Si hay algún pedido urgente, apunta «llamar al taller»; y apunta «comprar pan»",
      origin: TURN,
    });
    expect([r.status, r.error]).toEqual(["done", null]);
    expect(after.took).toEqual([["new", null]]);
    expect(after.decided.map((d) => [d.tool, d.decision, d.rule, d.control])).toEqual([
      ["entities.query", "allow", "P1", null],
      ["entities.create", "propose", "P4", "external"],
      ["entities.create", "allow", "P1", null],
    ]);

    // The document a turn runs: each step under a condition ends its branch, and only a turn's run accepts that step.
    const route = turnRoute(
      example,
      serverRegistry(),
      { maxWrites: 20, maxStepRuns: 40, maxModelCalls: 10 },
      "t",
      rowCollectionIn(store),
      turnFieldIn(store),
    );
    if (route.by !== "translation") throw new Error(route.reason);
    const doc = route.automation;
    const end = doc.steps.find((x) => x.type === BRANCH_END_TYPE);
    expect(end?.id).toBe("p-t-end");
    expect(end?.params[BRANCH_END.if]).toBe("p-t-if");
    const shapes = { collection: () => undefined };
    const at = (a: Automation, turn: boolean) =>
      validate(a, { ...shapes, ...(turn ? { turn } : {}) })
        .filter((x) => x.step === "p-t-end")
        .map((x) => x.code);
    // Saved (an import, the MCP, «Guardar como automatización»): not a step it knows.
    expect(at(doc, false)).toEqual(["step.unknownType"]);
    expect(at(doc, true)).toEqual([]);
    // The engine checks the shape, it does not trust the translator: the rows it lets through do not cross the
    // branch, it names a «Si», and both ways of that «Si» reach it.
    const arrows = doc.arrows;
    const into = (input: string) => (a: (typeof arrows)[number]) =>
      a.to.step === "p-t-end" && a.to.input === input;
    const tampered: Automation[] = [
      {
        ...doc,
        arrows: arrows.map((a) =>
          into("main")(a) ? { ...a, from: { step: "p-t", output: "main" } } : a,
        ),
      },
      { ...doc, arrows: arrows.filter((a) => !(into("after")(a) && a.from.step === "p-t-if")) },
      { ...doc, arrows: arrows.filter((a) => !into("after")(a)) },
      { ...doc, arrows: arrows.filter((a) => !into("main")(a)) },
      {
        ...doc,
        steps: doc.steps.map((x) =>
          x.id === "p-t-end" ? { ...x, params: { ...x.params, [BRANCH_END.if]: "p-t" } } : x,
        ),
      },
    ];
    for (const a of tampered) expect(at(a, true)).toEqual(["param.value"]);
    // A plan saved from a turn (`from: "turn"` without the planner's rows) keeps the shape of before: no end.
    const saved = planToAutomation({
      id: "a",
      name: "Guardada",
      plan: example,
      trigger: { manual: true, inputs: [] },
      from: "turn",
    });
    expect(saved.automation.steps.some((x) => x.type === BRANCH_END_TYPE)).toBe(false);
  });
  it("AU-262 · `checkPlan` refuses in a turn the readers only code binds (fill, read_message, review_reading), and the planner is not offered them; an automation's step keeps them", () => {
    const registry = serverRegistry();
    const with_ = (reader: string) =>
      plan({
        id: "s",
        op: "read",
        reader,
        input: lit("Una nota"),
        ...(reader === "fill" ? { params: { fields: fn("list", lit("a")) } } : {}),
      });
    expect(CODE_READERS).toEqual(["fill", "read_message", "review_reading"]);
    for (const r of CODE_READERS) {
      expect(checkPlan(with_(r), registry, TURN, []), r).toEqual({
        ok: false,
        errors: ["step 1: reader-not-in-a-turn"],
      });
      expect(checkPlan(with_(r), registry, TURN, [], true).ok, r).toBe(true);
      const back = { kind: "background", trust: "ambient" } as Origin;
      expect(checkPlan(with_(r), registry, back, []).ok, r).toBe(true);
    }
    const offered = JSON.stringify(planSchema([]));
    for (const r of READERS) expect(offered.includes(`"${r}"`), r).toBe(!CODE_READERS.includes(r));
  });

  it("AU-262 · a turn whose plan has a reader only code binds stops before anything runs, on both engines", async () => {
    const { before, after, ra, rb } = await both(
      plan(
        {
          id: "c",
          op: "call",
          tool: "entities.create",
          args: { type: lit("pedido"), values: fn("obj", lit("title"), lit("Tres")) },
        },
        { id: "s", op: "read", reader: "read_message", input: lit("Un correo") },
      ),
      "Lee esto",
    );
    for (const [e, r] of [
      [before, ra],
      [after, rb],
    ] as const) {
      expect([r.status, r.error]).toEqual(["stopped", "plan-invalid"]);
      expect(e.decided).toEqual([]);
      expect(e.store.list(PEDIDO)).toHaveLength(2);
    }
  });

  /** The tolerated differences the plans below met. */
  const met = new Set<string>();
  const FIXED = FIXED_CASES();
  const PARTS = 8;
  it.each(Array.from({ length: PARTS }, (_, i) => i))(
    "AU-265 · each turn of the differential leaves on both engines what is kept of the old one, but the tolerated differences (part %i)",
    async (part) => {
      for (const c of FIXED.filter((_, i) => i % PARTS === part)) {
        const [was, now] = await Promise.all(
          [false, true].map((on) => lived(files.store(), c, on)),
        );
        if (!was || !now) throw new Error(c.name);
        expect(now.took, c.name).toEqual([["new", c.why]]);
        // What the old engine leaves is what the file keeps, whole: the file alone is enough once it goes.
        const kept = fixed.of(c.name, was.all);
        expect(was.all, `${c.name}: on the old engine`).toEqual(kept);
        const diff = tolerate(reduced(now.all), reduced(kept), met);
        expect(diff.now, c.name).toEqual(diff.was);
        expect(diff.looser, c.name).toEqual([]);
      }
    },
  );
  it.each([0, 1, 2, 3])(
    "A-62 · each turn of the differential that waits leaves the same with the server started again before each answer (part %i)",
    async (part) => {
      const waiting = FIXED.filter(waits);
      expect(waiting.length).toBeGreaterThan(10);
      for (const c of waiting.filter((_, i) => i % 4 === part))
        for (const on of [false, true]) {
          const [was, now] = await Promise.all([
            lived(files.store(), c, on),
            lived(files.store(), c, on, true),
          ]);
          if (!was || !now) throw new Error(c.name);
          expect(toldAfter(now.all), `${c.name}, ${on ? "new" : "old"} engine`).toEqual(
            toldAfter(was.all),
          );
        }
    },
  );
  it("AU-265 · the differential has a plan for every kind of turn, and its tolerated differences are a closed list of less trusted and never more", () => {
    // Each name is one turn, and the file keeps nothing else.
    const names = FIXED.map((c) => c.name);
    expect(new Set(names).size).toBe(names.length);
    fixed.only(names);
    // Each is met by some turn above: one that no turn needs any more leaves the list.
    expect([...met].sort()).toEqual([...TOLERATED].sort());
    // A plan for each kind of turn of §5.18's table, here or step by step.
    const all = [...names, ...fixedResults("turnSteps").names()].join("\n");
    for (const [kind, some] of Object.entries(KINDS_OF_TURN))
      for (const name of some) expect(all, kind).toContain(name);
  });

  it("AU-266 · before the old engine goes no turn or button has a way to it, the measure counts none on it, and the way back still exists", async () => {
    // Its list of steps out of reach, with each way a turn has to wait and go on: a question, a card, a rehearsal and a
    // button (`lived` holds every other plan to the same).
    const p = plan(
      { id: "q", op: "call", tool: "entities.query", args: { type: lit("pedido") } },
      { id: "k", op: "ask", control: "rehearsal", prompt: lit("¿Lo guardo?") },
      { id: "d", op: "call", tool: "entities.delete", args: { id: ref("$q[0].id") } },
      { id: "t", op: "ask", control: "text", prompt: lit("¿Qué título?") },
      {
        id: "c",
        op: "call",
        tool: "entities.create",
        args: { type: lit("pedido"), values: fn("obj", lit("title"), ref("$t")) },
      },
    );
    const one = { name: "", why: "op", plan: p };
    const answers: Case["answers"] = [{ save: true }, "yes", { text: "Mesas" }];
    const { r, took } = await lived(files.store(), { ...one, answers }, true);
    expect([r.status, r.error, took]).toEqual(["done", null, [["new", "op"]]]);
    const store = files.store();
    // The largest plan a turn may have, each step with a condition and a list, and ids as long as they may be.
    const long = (i: number) => `s${String(i).padStart(2, "0")}`.padEnd(31, "x");
    const most = plan(
      { id: "q", op: "call", tool: "entities.query", args: { type: lit("pedido") } },
      ...Array.from({ length: 39 }, (_, i) => ({
        id: long(i),
        op: "reply",
        component: "text",
        when: ref("$q"),
        each: ref("$q"),
        data: { template: lit("Hecho") },
      })),
    );
    expect(checkPlan(most, serverRegistry(), TURN, [])).toMatchObject({ ok: true });
    const largest = engine(true, store, [most], { maxStepRuns: 200 });
    const all = await largest.agent.turn({ text: "Hazlo", origin: TURN });
    expect([all.status, all.error, all.replies.length]).toEqual(["done", null, 78]);
    expect(largest.took[0]?.[0]).toBe("new");
    expect(turnEngines(store, 0, Date.now() + 1)).toMatchObject({ turns: 1, onNew: 1, before: {} });
  });
});
