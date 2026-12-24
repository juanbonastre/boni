// A turn's plan step by step on the new engine (docs/automatizaciones.md AU-267, F16; packages/agent/src/turnSteps.ts).
//
// The differential of turn.test.ts for the plans the translator does not say with the same labels, compared whole: the
// two engines run the same turn over two stores seeded alike, he gives the same answers, and everything the turn left
// must be equal, labels and their sources included: each call to `decide`, what who watches it live gets, the replies,
// the cards, the proposals, the journal, the audit, the rows, and what reached a reader. Nothing is normalised but ids
// and hours, which each store makes for itself, and nothing is tolerated: the step-by-step route has no difference.

import {
  Agent,
  type AskAnswer,
  type AskView,
  codeLabel,
  fakePlanner,
  type LiveEvent,
  leaf,
  type Origin,
  type Plan,
  rec,
  ScriptedProvider,
  type TurnEngine,
  turnBySteps,
  turnLimits,
  type Val,
} from "@boni/agent";
import { type BoniCall, CannotRun, validate } from "@boni/automations";
import { type Label, label } from "@boni/entities";
import type { UserStore } from "@boni/store";
import { afterAll, describe, expect, it } from "vitest";
import { jsBox } from "../../../../packages/agent/test/convert.test-util.ts";
import { serverRegistry } from "../actions.ts";
import { typeId } from "../seed.test-util.ts";
import { folder, OUTSIDE, ZONE } from "./run.test-util.ts";
import { turnEngineFor } from "./turn.ts";

/** What a page's button says: its page's words, his. */
const PAGE = label("user", "personal", [{ kind: "user-edit", id: "page:p_ejemplo" }]);

const files = folder("turn-steps");
afterAll(() => files.done());

const PEDIDO = typeId("pedido");
const TURN: Origin = { kind: "turn", trust: "personal", device: "d_portatil" };
const lit = (v: unknown) => ({ lit: v });
const ref = (r: string) => ({ ref: r });
const fn = (name: string, ...args: unknown[]) => ({ fn: name, args });
const quote = (q: string) => ({ quote: q });
const plan = (...steps: unknown[]) => ({ version: 1, steps }) as Plan;
const call = (id: string, tool: string, args: Record<string, unknown>, more = {}) => ({
  id,
  op: "call",
  tool,
  args,
  ...more,
});
const reply = (id: string, component: string, data: Record<string, unknown>, more = {}) => ({
  id,
  op: "reply",
  component,
  data,
  ...more,
});
const Q = call("q", "entities.query", { type: lit("pedido") });
const create = (id: string, title: unknown, more = {}) =>
  call(
    id,
    "entities.create",
    { type: lit("pedido"), values: fn("obj", lit("title"), title) },
    more,
  );
const said = (id: string, a: unknown, more = {}) =>
  reply(id, "text", { template: lit("Dice {a}"), a }, more);

/** His «Dos» with a note that came by mail, and «Pedido» with a state of two options. */
function prepared(s: UserStore): void {
  const own = label("user", "personal", [{ kind: "user-edit", id: "campo" }]);
  s.applySchema(
    {
      op: "add_field",
      type: PEDIDO,
      field: {
        id: "f_estado",
        key: "estado",
        name: "Estado",
        type: "select",
        label: own,
        options: [
          { id: "o_abierto", name: "Abierto", label: own },
          { id: "o_cerrado", name: "Cerrado", label: own },
        ],
      },
    },
    { actor: "user" },
  );
  const dos = s.list(PEDIDO).find((x) => x.entity.values.f_title === "Dos");
  if (!dos) throw new Error("no Dos");
  s.update(dos.entity.id, { f_nota: { value: "urgente", label: OUTSIDE } }, { actor: "agent" });
}
const many = (n: number) => (s: UserStore) => {
  for (let i = 0; i < n; i++)
    s.create(PEDIDO, { f_title: { value: `Lote ${i}`, label: OUTSIDE } }, { actor: "user" });
};

interface Case {
  name: string;
  /** Why it runs step by step (`TURN_STEPS`). */
  why: string;
  /** How many of its acts wait in the Bandeja (P4), on both. */
  proposes?: number;
  plan: Plan;
  text?: string;
  prepare?: (s: UserStore) => void;
  limits?: ConstructorParameters<typeof Agent>[0]["limits"];
  /** His answers, in order: to a question, or `yes` to a card. */
  answers?: (AskAnswer | "yes")[];
  /** How it ends, on both. */
  ends?: string;
  /** He presses «Parar» as this step is written. */
  stopAt?: string;
  /** The file his answer to a question gives. */
  file?: Val;
  /** A page's button he pressed, with what it binds. */
  button?: (s: UserStore) => { plan: Plan; bind: Record<string, Val>; lit: Label };
  /** What he has on screen as he writes. */
  screen?: Val;
  /** The port has no box, so the engine refuses a document with an expression. */
  boxless?: true;
  /** The decider is not sure, so a `classify` with `ask` asks him. */
  unsure?: true;
}

const CASES: Case[] = [
  // The shapes the measure found (AU-256), then the rest of the language.
  {
    name: "an answer that cites the row the turn just created",
    why: "translation",
    plan: plan(create("c", lit("Nuevo")), said("r", ref("$c.title"))),
  },
  {
    name: "a list with no caption, and one after a text",
    why: "translation",
    plan: plan(Q, said("t", lit("los pedidos")), reply("r", "list", { items: ref("$q") })),
  },
  {
    name: "a list grouped by a field, with a computed caption",
    why: "translation",
    plan: plan(
      Q,
      reply("r", "list", {
        items: ref("$q"),
        group: lit("estado"),
        caption: fn("concat", lit("Son "), fn("count", ref("$q"))),
      }),
    ),
  },
  {
    name: "a table with its fields",
    why: "translation",
    plan: plan(
      Q,
      reply("r", "table", { rows: ref("$q"), fields: fn("list", lit("title"), lit("importe")) }),
    ),
  },
  {
    name: "a chart of two counts",
    why: "tool",
    plan: plan(
      call("n", "entities.aggregate", { type: lit("pedido"), op: lit("count") }),
      call("m", "entities.aggregate", {
        type: lit("pedido"),
        op: lit("sum"),
        of: lit("importe"),
      }),
      reply("r", "chart", {
        labels: fn("list", lit("Cuántos"), lit("Suma")),
        values: fn("list", ref("$n"), ref("$m")),
      }),
    ),
  },
  {
    name: "an answer whose words are computed",
    why: "translation",
    plan: plan(
      Q,
      reply("r", "text", { template: fn("concat", lit("Hay "), fn("count", ref("$q"))) }),
    ),
  },
  {
    name: "a count decides a write, which goes alone as the count carries the code's label",
    why: "tool",
    plan: plan(
      call("n", "entities.aggregate", { type: lit("pedido"), op: lit("count") }),
      create("c", lit("Nuevo"), { when: fn("gt", ref("$n"), lit(1)) }),
      said("r", ref("$n")),
    ),
  },
  {
    name: "a condition on the second row, with a write in the branch and one after it",
    why: "condition",
    plan: plan(
      Q,
      create("c", lit("Nuevo"), { when: fn("eq", ref("$q[1].nota"), lit("primero")) }),
      create("d", lit("Después")),
    ),
  },
  {
    name: "a condition on a note from outside: the write under it is proposed, the one after it goes alone",
    why: "condition",
    proposes: 2,
    plan: plan(
      Q,
      create("c", lit("Nuevo"), { when: ref("$q[0]") }),
      create("e", lit("Urgente"), { when: fn("eq", ref("$q[0].nota"), lit("urgente")) }),
      create("d", lit("Después")),
    ),
  },
  {
    name: "a field of a step whose condition did not hold stops the turn",
    why: "condition",
    plan: plan(
      { ...Q, when: lit(false) },
      create("a", lit("Antes")),
      said("r", ref("$q[0].title")),
    ),
    ends: "bad-ref",
  },
  {
    name: "a step after one that did not run, and its value whole",
    why: "translation",
    plan: plan(Q, create("a", lit("Nunca"), { when: lit(false) }), said("r", ref("$a"))),
  },
  {
    name: "his yes or no, whole, decides a write",
    why: "condition",
    plan: plan(
      Q,
      { id: "a", op: "ask", control: "yesno", prompt: lit("¿Apunto otro?") },
      create("c", lit("Otro"), { when: ref("$a") }),
      said("r", ref("$c.title")),
    ),
    answers: [{ yes: true }],
  },
  {
    name: "a list that no step gave stops the turn",
    why: "condition",
    plan: plan({ ...Q, when: lit(false) }, said("r", ref("$item.title"), { each: ref("$q") })),
    ends: "each-not-a-list",
  },
  {
    name: "each id a search found, changed",
    why: "flow",
    plan: plan(
      call("s", "entities.search", { text: lit("primero"), type: lit("pedido") }),
      call(
        "u",
        "entities.update",
        { id: ref("$item.id"), values: fn("obj", lit("nota"), lit("visto")) },
        { each: ref("$s") },
      ),
      said("r", fn("count", ref("$u"))),
    ),
  },
  {
    name: "a query's rows walked two steps later, and again under a condition",
    why: "flow",
    proposes: 2,
    plan: plan(
      Q,
      create("b", lit("Antes")),
      create("c", ref("$item.title"), { each: ref("$q") }),
      call(
        "u",
        "entities.update",
        { id: ref("$item.id"), values: fn("obj", lit("nota"), ref("$item.nota")) },
        { each: ref("$q"), when: fn("gt", fn("count", ref("$q")), lit(1)) },
      ),
    ),
  },
  {
    name: "a list with nothing in it: the step gives an empty one and the turn goes on",
    why: "flow",
    plan: plan(
      call("s", "entities.search", { text: lit("nadie-lo-dice"), type: lit("pedido") }),
      create("c", ref("$item.title"), { each: ref("$s") }),
      create("d", ref("$item.title"), { each: ref("$c") }),
      said("r", fn("count", ref("$d"))),
    ),
  },
  {
    name: "two lists walked along, and two of different lengths",
    why: "flow",
    proposes: 1,
    plan: plan(
      Q,
      call("n", "entities.query", { type: lit("pedido"), limit: lit(1) }),
      create("c", fn("concat", ref("$item.title"), lit(" y "), ref("$zip.nota")), {
        each: ref("$q"),
        zip: ref("$q"),
      }),
      create("d", ref("$zip.title"), { each: ref("$q"), zip: ref("$n") }),
    ),
    ends: "zip-length",
  },
  {
    name: "more than 50 items stop the turn before the first",
    why: "flow",
    prepare: many(60),
    plan: plan(
      call("q", "entities.query", { type: lit("pedido"), limit: lit(100) }),
      create("c", ref("$item.title"), { each: ref("$q") }),
    ),
    ends: "too-many-items",
  },
  {
    name: "a reader for each row, and its answers in a list",
    why: "flow",
    plan: plan(
      Q,
      { id: "s", op: "read", reader: "summarize", each: ref("$q"), input: ref("$item") },
      said("r", ref("$item.text"), { each: ref("$s") }),
    ),
  },
  {
    name: "an answer per item that is not the first step's",
    why: "flow",
    plan: plan(
      Q,
      said("a", lit("uno")),
      said("r", ref("$item.title"), { each: ref("$q"), when: lit(true) }),
    ),
  },
  {
    name: "each row put in the trash with its card, one after another",
    why: "translation",
    plan: plan(
      Q,
      said("a", lit("borro")),
      call("d", "entities.delete", { id: ref("$item.id") }, { each: ref("$q") }),
      said("r", fn("count", ref("$d"))),
    ),
    answers: ["yes", "yes"],
  },
  {
    name: "past the cards a turn may show",
    why: "translation",
    limits: { maxConfirmations: 1 },
    plan: plan(
      Q,
      said("a", lit("borro")),
      call("d", "entities.delete", { id: ref("$item.id") }, { each: ref("$q") }),
    ),
    answers: ["yes"],
    ends: "P5-too-many-confirmations",
  },
  {
    name: "past the steps a turn may run",
    why: "flow",
    limits: { maxStepRuns: 3 },
    plan: plan(Q, create("a", lit("Antes")), create("c", ref("$item.title"), { each: ref("$q") })),
    ends: "P12-steps",
  },
  {
    name: "a question by a property, and a row with what he chose",
    why: "op",
    plan: plan(
      {
        id: "k",
        op: "ask",
        control: "choice",
        prompt: lit("¿En qué estado?"),
        field: lit("pedido.estado"),
      },
      call("c", "entities.create", {
        type: lit("pedido"),
        values: fn("obj", lit("title"), lit("Con estado"), lit("estado"), ref("$k")),
      }),
    ),
    answers: [{ choice: 1 }],
  },
  {
    name: "a question whose options are the rows found, under a condition, and one that repeats an option",
    why: "op",
    plan: plan(
      Q,
      {
        id: "k",
        op: "ask",
        control: "several",
        prompt: lit("¿Cuáles?"),
        options: ref("$q"),
        when: fn("eq", ref("$q[0].nota"), lit("urgente")),
      },
      said("r", fn("count", ref("$k"))),
      {
        id: "l",
        op: "ask",
        control: "choice",
        prompt: lit("¿Cuál?"),
        options: fn("list", lit("a"), lit("a")),
      },
      create("c", ref("$l")),
    ),
    answers: [{ choices: [0, 1] }, { choice: 1 }],
  },
  {
    name: "a question whose options are not a list stops the turn",
    why: "op",
    plan: plan({ id: "k", op: "ask", control: "choice", prompt: lit("¿Cuál?"), options: lit("a") }),
    ends: "ask-bad-options",
  },
  {
    name: "a file he gives is no file of his here",
    why: "op",
    plan: plan({ id: "k", op: "ask", control: "file", prompt: lit("¿Qué archivo?") }),
    ends: "waiting",
  },
  {
    name: "a reader in doubt asks him, and his choice is its answer",
    why: "op",
    unsure: true,
    plan: plan(
      {
        id: "k",
        op: "read",
        reader: "classify",
        input: quote("las sillas"),
        params: { options: fn("list", lit("compra"), lit("venta")), ask: lit("¿Qué es?") },
      },
      create("c", ref("$k.choice")),
    ),
    text: "Clasifica las sillas",
    answers: [{ choice: 1 }],
  },
  {
    name: "a file that is not on his screen is refused with the old code",
    why: "tool",
    plan: plan(create("a", lit("Antes")), call("f", "files.read", { file: lit("e_x") })),
    ends: "*",
  },
  {
    name: "what he has on screen, a part of it from outside, in a row and an answer",
    why: "translation",
    proposes: 1,
    screen: rec(
      { title: leaf("Taller", OUTSIDE), page: leaf("Gastos", codeLabel("screen")) },
      codeLabel("screen"),
    ),
    plan: plan(
      create("a", ref("$screen.title")),
      create("b", ref("$screen.page")),
      said("r", ref("$screen.title")),
    ),
  },
  {
    name: "a step that fails inside a branch that ran stops the turn, and what was written before is undone",
    why: "translation",
    plan: plan(
      Q,
      create("a", lit("Antes")),
      call("u", "entities.get", { id: lit("e_ya_no_esta") }, { when: ref("$q[0]") }),
      create("d", lit("Después")),
    ),
    ends: "tool-not-found",
  },
  {
    name: "a row found, opened on his screen",
    why: "tool",
    plan: plan(Q, call("o", "screen.open", { record: ref("$q[1]") }), said("r", lit("Abierto"))),
  },
  {
    name: "a file he gives, and an answer that says it",
    why: "op",
    file: rec({ name: leaf("Contrato.pdf", OUTSIDE) }, OUTSIDE),
    plan: plan(
      { id: "k", op: "ask", control: "file", prompt: lit("¿Qué archivo?") },
      said("r", ref("$k.name")),
    ),
    answers: [{ file: "e_archivo" }],
  },
  {
    name: "a reader in doubt for the second of two items asks him",
    why: "flow",
    unsure: true,
    plan: plan(
      Q,
      {
        id: "k",
        op: "read",
        reader: "classify",
        each: ref("$q"),
        input: ref("$item"),
        params: { options: fn("list", lit("pedido"), lit("cliente")), ask: lit("¿Qué es?") },
      },
      said("r", ref("$item.choice"), { each: ref("$k") }),
    ),
    answers: [{ choice: 1 }],
  },
  {
    name: "a row that is not there any more",
    why: "translation",
    plan: plan(
      create("a", lit("Antes")),
      call("u", "entities.update", {
        id: lit("e_ya_no_esta"),
        values: fn("obj", lit("nota"), lit("x")),
      }),
    ),
    ends: "tool-not-found",
  },
  {
    name: "a plan the translator says and the engine refuses before anything runs",
    why: "invalid",
    boxless: true,
    plan: plan(Q, create("a", lit("Antes")), said("r", fn("count", ref("$q")))),
  },
  {
    name: "a page's button whose value came from outside, cited by parts",
    why: "translation",
    proposes: 1,
    plan: plan(),
    button: (s) => ({
      plan: plan(
        call("s1", "entities.update", {
          id: ref("$record"),
          values: fn("obj", lit("nota"), ref("$values.nota")),
        }),
      ),
      bind: {
        record: leaf(s.list(PEDIDO)[0]?.entity.id ?? "", PAGE),
        values: rec({ nota: leaf("de un correo", OUTSIDE) }, PAGE),
      },
      lit: PAGE,
    }),
  },
  {
    name: "a function given what it cannot take stops the turn",
    why: "invalid",
    boxless: true,
    plan: plan(Q, create("a", lit("Antes")), said("r", fn("add_days", ref("$q"), lit(1)))),
    ends: "*",
  },
];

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

/** One engine's turn of `c` with his answers, and everything it left. */
async function lived(c: Case, onNew: boolean) {
  const store = files.store();
  prepared(store);
  c.prepare?.(store);
  const were = store.list(PEDIDO).map((e) => e.entity.id);
  const decided: unknown[] = [];
  const took: [string, string | null][] = [];
  const events: LiveEvent[] = [];
  const reads: string[] = [];
  const reader = new ScriptedProvider("lector", (req) => {
    const i = (req.input ?? {}) as { marker?: string; content?: string; options?: string[] };
    const text = String(i.content ?? "")
      .split(`<<${i.marker}>>`)
      .join("")
      .trim();
    reads.push(`${req.kind}: ${text}`);
    return req.kind === "classify"
      ? { choice: i.options?.[0] }
      : { text: `Leídas ${[...text].length} letras` };
  });
  const agent: Agent = new Agent({
    ...(c.limits ? { limits: c.limits } : {}),
    store,
    registry: serverRegistry(),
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
    now: () => Date.now(),
    tz: ZONE,
    fileOf: () => c.file ?? null,
    onDecide: ({ run, step, request, origin, decision }) => {
      if (c.stopAt && step === c.stopAt) agent.stop(run);
      decided.push({
        step,
        tool: request.tool?.name ?? null,
        args: request.args,
        control: request.control,
        rows: request.rows ?? null,
        origin,
        decision,
      });
    },
    ...(onNew
      ? {
          turnEngine: turnEngineFor(store, { zone: ZONE, ...(c.boxless ? {} : { box: jsBox() }) }),
          onTurnEngine: (_run: string, e: string, why: string | null) => took.push([e, why]),
        }
      : {}),
  });
  const live = (e: LiveEvent) => events.push(e);
  let r = await agent.turn({
    text: c.text ?? "Hazlo",
    origin: TURN,
    live,
    ...(c.screen ? { screen: c.screen } : {}),
    ...(c.button ? { button: c.button(store) } : {}),
  });
  const cards: unknown[] = [];
  for (const a of c.answers ?? []) {
    cards.push(r.pending);
    const id = (r.pending as { id?: string } | null)?.id ?? "";
    r =
      a === "yes"
        ? await agent.confirm(r.run, id, "personal", live)
        : await agent.answer(r.run, (r.pending as AskView | null)?.id ?? "", a, undefined, live);
  }
  const journal = store.journal;
  const actions = store.audit.actions({ run: r.run });
  const order = [...were, ...store.list(PEDIDO).map((e) => e.entity.id)];
  const at = (id: string) => order.indexOf(id);
  const seen = store.audit.accessOf(actions.map((a) => a.seq));
  return {
    took,
    r,
    all: plainly({
      // First, so a row has the same name in all that follows: the audit gives the rows it saw by their ids.
      were,
      rows: store.list(PEDIDO).map((e) => e.entity),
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
    }) as Record<string, unknown>,
  };
}

describe("a turn step by step on the new engine (F16, task 184)", () => {
  /** Each of these turns leaves the same on both engines: how it ends, what waits in the Bandeja and all the rest. */
  const same = async (cases: Case[]) => {
    expect(cases.length).toBeGreaterThan(0);
    for (const c of cases) {
      const [was, now] = await Promise.all([lived(c, false), lived(c, true)]);
      expect(now.took, c.name).toEqual([["new", c.why]]);
      const got = was.r.status === "stopped" ? was.r.error : was.r.status;
      if (c.ends === "*") expect(was.r.status, c.name).toBe("stopped");
      else expect(got, c.name).toBe(c.ends ?? "done");
      for (const x of [was, now]) expect(x.r.proposals.length, c.name).toBe(c.proposes ?? 0);
      for (const k of Object.keys(was.all))
        expect(now.all[k], `${c.name}: ${k}`).toEqual(was.all[k]);
    }
  };
  const by = (why: string, f: (c: Case) => boolean = () => true) =>
    CASES.filter((c) => c.why === why && f(c));

  it("AU-267 · AU-258 · a condition on a row by its place, a yes of his or a step that did not run leaves the same on both engines, labels and all", () =>
    same(by("condition")));
  it("AU-267 · AU-259 · any list walked item by item leaves the same on both engines, labels, cards and stop codes and all", () =>
    same(by("flow")));
  it("AU-267 · AU-260 · a count, something opened on his screen or a file refused leaves the same on both engines, labels and all", () =>
    same(by("tool")));
  it("AU-267 · AU-261 · a question by a property, by a file or with computed or repeated options leaves the same on both engines, labels and all", () =>
    same(by("op", (c) => !c.unsure)));
  it("AU-267 · AU-262 · a classify in doubt asks him the same on both engines, and his choice is its answer", () =>
    same(by("op", (c) => !!c.unsure)));
  it("AU-267 · AU-263 · what a button binds and what he has on screen leaves the same on both engines, labels and all", () =>
    same(by("translation", (c) => !!c.button || !!c.screen)));
  it("AU-267 · AU-264 · what the translator does not say, or the engine refuses of it, leaves the same on both engines, labels and all", () =>
    same([...by("translation", (c) => !c.button && !c.screen), ...by("invalid")]));

  it("AU-267 · a document the engine refuses leaves the turn to the old one, with nothing done twice; a request that is not the plan's step stops the turn", async () => {
    const turnOn = async (turnEngine: TurnEngine) => {
      const store = files.store();
      const took: [string, string | null][] = [];
      const agent = new Agent({
        store,
        registry: serverRegistry(),
        planner: fakePlanner([plan(create("a", lit("Antes")), said("r", ref("$a.title")))]),
        reader: fakePlanner([]),
        now: () => Date.now(),
        tz: ZONE,
        turnEngine,
        onTurnEngine: (_run, e, why) => took.push([e, why]),
      });
      const r = await agent.turn({ text: "Hazlo", origin: TURN });
      const made = store.list(PEDIDO).filter((e) => e.entity.values.f_title === "Antes").length;
      return { took, made, status: r.status, error: r.error };
    };
    expect(
      await turnOn(async () => {
        throw new CannotRun("no");
      }),
    ).toEqual({ took: [["before", "invalid"]], made: 1, status: "done", error: null });

    // Another step's name, a step the plan does not have, and an answer asked for as an item of a list.
    const asks = (over: Partial<BoniCall>): TurnEngine => {
      const real = turnEngineFor(files.store(), { zone: ZONE });
      return (t) => real({ ...t, boni: { run: (call) => t.boni.run({ ...call, ...over }) } });
    };
    for (const over of [{ name: "turn.when" }, { step: "p-otro" }, { step: "p-r-items" }])
      expect(await turnOn(asks(over))).toEqual({
        took: [["new", "translation"]],
        made: 0,
        status: "stopped",
        error: "turn-not-the-step",
      });
  });

  it("AU-267 · AU-143 · «Parar» stops a turn before its next step on the new engine, step by step or as the translator says it, and what it did stays", async () => {
    const stopped = (c: Case) => ({ ...c, stopAt: "a", ends: "stopped-by-owner" });
    const cases = [
      { why: null, last: create("c", lit("Después")) },
      { why: null, last: said("c", lit("Hecho")) },
      { why: "translation", last: said("c", ref("$a.title")) },
      // The steps the engine does by itself: a question, and one its condition skips.
      { why: null, last: { id: "c", op: "ask", control: "yesno", prompt: lit("¿Otro?") } },
      { why: null, last: create("c", lit("Nunca"), { when: lit(false) }) },
    ];
    for (const { why, last } of cases) {
      const c = stopped({
        name: "",
        why: why ?? "",
        plan: plan(create("a", lit("Antes")), last, create("d", lit("Fin"))),
      });
      const [was, now] = await Promise.all([lived(c, false), lived(c, true)]);
      expect(now.took).toEqual([["new", why]]);
      expect([now.r.status, now.r.error]).toEqual([was.r.status, was.r.error]);
      expect(was.r.error).toBe(c.ends);
      expect(now.all.rows).toEqual(was.all.rows);
      expect(now.r.replies).toEqual([]);
      expect(now.r.pending).toBeNull();
    }
    // Skipped, and the last of the plan.
    const last = stopped({
      name: "",
      why: "",
      plan: plan(create("a", lit("Antes")), create("c", lit("Nunca"), { when: lit(false) })),
    });
    const [was, now] = await Promise.all([lived(last, false), lived(last, true)]);
    expect(now.took).toEqual([["new", null]]);
    expect([was.r.error, now.r.error]).toEqual([last.ends, last.ends]);
  });

  it("AU-267 · the engine's document of a turn step by step holds the plan's ids and nothing else of it, and is one it accepts", () => {
    const secret = plan(
      call("q", "entities.query", { type: lit("coleccion-de-ejemplo") }),
      create("c", quote("palabras suyas"), {
        each: ref("$q"),
        when: fn("eq", ref("$q[0].nota"), lit("dato-de-fuera")),
      }),
      said("r", lit("dicho")),
    );
    const { automation, part } = turnBySteps(
      secret,
      "t",
      turnLimits({ maxStepRuns: 40, maxModelCalls: 10 }),
    );
    expect(JSON.stringify(automation)).not.toMatch(
      /coleccion-de-ejemplo|palabras suyas|dato-de-fuera|dicho|entities\.|nota/,
    );
    const problems = validate(automation, { collection: () => undefined, boni: {}, turn: true });
    expect(problems.filter((x) => x.severity === "error")).toEqual([]);
    expect(part("p-c-items")).toEqual({ at: 1, part: "turn.items" });
    expect(part("p-c-if")).toBeNull();
  });
});
