// A turn's plan step by step on the new engine (docs/automatizaciones.md AU-267, F16; packages/agent/src/turnSteps.ts).
//
// The differential of turn.test.ts for the plans the translator does not say with the same labels, compared whole: the
// two engines run the same turn over two stores seeded alike, he gives the same answers, and everything the turn left
// must be equal, labels and their sources included: each call to `decide`, what who watches it live gets, the replies,
// the cards, the proposals, the journal, the audit, the rows, and what reached a reader. Nothing is normalised but ids
// and hours, which each store makes for itself, and nothing is tolerated: the step-by-step route has no difference.

import {
  Agent,
  type AskView,
  codeLabel,
  ensureSystemTypes,
  fakePlanner,
  guideValue,
  leaf,
  type Plan,
  rec,
  ScriptedProvider,
  type TurnEngine,
  turnBySteps,
  turnLimits,
} from "@boni/agent";
import { type BoniCall, CannotRun, validate } from "@boni/automations";
import { label } from "@boni/entities";
import type { UserStore } from "@boni/store";
import { afterAll, describe, expect, it } from "vitest";
import { serverRegistry } from "../actions.ts";
import { MONEY_ACTIONS } from "../money/monthActions.ts";
import { folder, NOW, OUTSIDE, PEDIDO, ZONE } from "./run.test-util.ts";
import { turnEngineFor } from "./turn.ts";
import {
  type Case,
  fixedResults,
  lived as livedOver,
  TURN,
  toldAfter,
  waits,
} from "./turnLived.test-util.ts";

/** What a page's button says: its page's words, his. */
const PAGE = label("user", "personal", [{ kind: "user-edit", id: "page:p_ejemplo" }]);

const files = folder("turn-steps");
const fixed = fixedResults("turnSteps");
afterAll(() => {
  files.done();
  fixed.done();
});

/** The store each case that prepares its own starts from, made once: one writes 2,000 rows, over a second each time. */
const starts = new Map<Case, UserStore>();
const startOf = (c: Case): UserStore => {
  let s = starts.get(c);
  if (!s) {
    s = files.store();
    prepared(s);
    c.prepare?.(s);
    starts.set(c, s);
  }
  return s;
};

/** One engine's turn of `c` over a store of its own, his «Dos» with a note from outside. */
const lived = (c: Case, onNew: boolean, restarts = false) => {
  if (c.prepare) {
    const { prepare: _, ...rest } = c;
    return livedOver(files.copy(startOf(c)), rest, onNew, restarts);
  }
  const store = files.store();
  prepared(store);
  return livedOver(store, c, onNew, restarts);
};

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
/** A query that finds nothing. */
const NONE = call("q", "entities.query", {
  type: lit("pedido"),
  field: lit("title"),
  equals: lit("Ninguno"),
});
const create = (id: string, title: unknown, more = {}) =>
  call(
    id,
    "entities.create",
    { type: lit("pedido"), values: fn("obj", lit("title"), title) },
    more,
  );
const said = (id: string, a: unknown, more = {}) =>
  reply(id, "text", { template: lit("Dice {a}"), a }, more);
const rehearse = (more = {}) => ({
  id: "k",
  op: "ask",
  control: "rehearsal",
  prompt: lit("¿Lo guardo?"),
  ...more,
});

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
/** As many rows as a collection of his has. */
const lot2000 = many(2000);

/** He puts «Uno» in the trash. */
const trashed = (s: UserStore) => {
  const uno = s.list(PEDIDO).find((x) => x.entity.values.f_title === "Uno");
  s.remove(uno?.entity.id ?? "", { actor: "user" });
};

/** He gives «Uno» a longer name, so what a reader says of it is not what it says of «Dos». */
const renamed = (s: UserStore) => {
  const uno = s.list(PEDIDO).find((x) => x.entity.values.f_title === "Uno");
  const own = label("user", "personal", [{ kind: "user-edit", id: "nombre" }]);
  s.update(
    uno?.entity.id ?? "",
    { f_title: { value: "Uno y pico", label: own } },
    { actor: "user" },
  );
};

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
    name: "an answer about a step whose condition did not hold is not said, and the turn ends",
    why: "condition",
    plan: plan(
      { ...Q, when: lit(false) },
      create("a", lit("Antes")),
      said("r", ref("$q[0].title")),
    ),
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
    name: "a delete of a row by its place when the query found none ends the turn there, with no «hecho» after it",
    why: "row",
    plan: plan(
      NONE,
      call("d", "entities.delete", { id: ref("$q[0].id") }),
      reply("r", "text", { template: lit("Borrado") }),
    ),
  },
  {
    name: "a change of a row by its place when the search found none ends the turn there",
    why: "row",
    plan: plan(
      call("q", "entities.search", { type: lit("pedido"), text: lit("Ninguno") }),
      call("u", "entities.update", {
        id: ref("$q[0].id"),
        values: fn("obj", lit("nota"), lit("hecho")),
      }),
      reply("r", "text", { template: lit("Hecho") }),
    ),
  },
  {
    name: "a copy of a row that is not there ends the turn there, what it wrote before stays, and no row is left half empty",
    why: "row",
    plan: plan(
      call("q", "entities.search", { type: lit("pedido"), text: lit("Ninguno") }),
      create("a", lit("Antes")),
      call("c", "entities.create", {
        type: lit("pedido"),
        values: fn("obj", lit("title"), lit("Copia"), lit("nota"), ref("$q[0].nota")),
      }),
      reply("r", "text", { template: lit("Hecho") }),
    ),
  },
  {
    name: "a row by its place in `items` when the query found none ends the turn there",
    why: "row",
    plan: plan(
      NONE,
      create("c", ref("$q.items[0].nota")),
      reply("r", "text", { template: lit("Hecho") }),
    ),
  },
  {
    name: "something a reader does not give stops the turn, and no row is left with nothing in it",
    why: "row",
    plan: plan(
      { id: "s", op: "read", reader: "summarize", input: lit("Algo que leer") },
      create("c", ref("$s.nada")),
      reply("r", "text", { template: lit("Hecho") }),
    ),
    ends: "bad-ref",
  },
  {
    name: "a task by its place when the reader gave fewer stops the turn",
    why: "row",
    plan: plan(
      { id: "s", op: "read", reader: "extract_tasks", input: lit("Nada que hacer") },
      create("c", ref("$s.tasks[4].title")),
      reply("r", "text", { template: lit("Hecho") }),
    ),
    ends: "bad-ref",
  },
  {
    name: "a field that no row walked has stops the turn",
    why: "row",
    plan: plan(
      Q,
      create("c", ref("$item.nada"), { each: ref("$q") }),
      reply("r", "text", { template: lit("Hecho") }),
    ),
    ends: "bad-ref",
  },
  {
    name: "the first row found, changed by its place, is changed as it was",
    why: "row",
    plan: plan(
      Q,
      call("u", "entities.update", {
        id: ref("$q[0].id"),
        values: fn("obj", lit("title"), lit("Visto")),
      }),
      reply("r", "text", { template: lit("Hecho") }),
    ),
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
      reply("a", "text", { template: lit("Son estos") }),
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
    proposes: 1,
    boxless: true,
    plan: plan(
      Q,
      create("a", lit("Antes")),
      create("b", fn("concat", lit("De "), fn("count", ref("$q")))),
    ),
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
    why: "translation",
    plan: plan(Q, create("a", lit("Antes")), said("r", fn("add_days", ref("$q"), lit(1)))),
    ends: "*",
  },
  // A rehearsal (AU-261): what comes after it runs dry, then he saves it or not.
  {
    name: "a rehearsal of writes: a reader's answer, each row changed, one from outside proposed; «Guardar» does what it showed",
    why: "op",
    proposes: 1,
    plan: plan(
      Q,
      create("a", lit("Antes")),
      rehearse(),
      { id: "s", op: "read", reader: "summarize", input: ref("$q[1].title") },
      { id: "e", op: "read", reader: "summarize", each: ref("$q"), input: ref("$item.title") },
      create("c", ref("$s.text")),
      call(
        "u",
        "entities.update",
        { id: ref("$item.id"), values: fn("obj", lit("title"), ref("$item.nota")) },
        { each: ref("$q") },
      ),
      said("t", ref("$item.text"), { each: ref("$e") }),
    ),
    answers: [{ save: true }],
  },
  {
    name: "a rehearsal of an answer that cites a field of a row not made yet stops the turn, as a dry step gives nothing",
    why: "op",
    plan: plan(rehearse(), create("c", lit("Nunca")), said("r", ref("$c.title"))),
    ends: "bad-ref",
  },
  {
    name: "a rehearsal he discards: nothing it showed is done, and what was written before it stays",
    why: "op",
    plan: plan(create("a", lit("Antes")), rehearse(), create("c", lit("Nunca"))),
    answers: [{ save: false }],
    ends: "not-saved",
  },
  {
    name: "a rehearsal with nothing to write shows no card, and one that ends the plan neither",
    why: "op",
    plan: plan(Q, rehearse(), said("r", fn("count", ref("$q")))),
  },
  { name: "a rehearsal that ends the plan", why: "op", plan: plan(Q, rehearse()) },
  {
    name: "a rehearsal under a condition from outside, with a condition, a list and a value of a step not run after it",
    why: "op",
    proposes: 1,
    plan: plan(
      Q,
      rehearse({ when: fn("eq", ref("$q[0].nota"), lit("urgente")) }),
      create("n", lit("Nunca"), { when: fn("gt", fn("count", ref("$q")), lit(9)) }),
      create("c", ref("$q[0].nota"), { when: ref("$k") }),
      create("d", lit("Después")),
      said("r", ref("$n")),
    ),
    answers: [{ save: true }],
  },
  {
    name: "a rehearsal under a condition that does not hold is skipped, and what follows is done",
    why: "op",
    plan: plan(Q, rehearse({ when: lit(false) }), create("c", lit("Nuevo"))),
  },
  {
    name: "a rehearsal of a row put in the trash: it says it will ask, and after «Guardar» it asks",
    why: "op",
    plan: plan(
      Q,
      rehearse(),
      create("c", lit("Nuevo")),
      call("d", "entities.delete", { id: ref("$q[1].id") }),
      said("r", lit("Hecho")),
    ),
    answers: [{ save: true }, "yes"],
  },
  {
    name: "a rehearsal ends at a later question, whose answer comes after «Guardar»",
    why: "op",
    plan: plan(
      rehearse(),
      create("c", lit("Nuevo")),
      { id: "t", op: "ask", control: "text", prompt: lit("¿Qué título?") },
      create("d", ref("$t")),
    ),
    answers: [{ save: true }, { text: "Mesas" }],
  },
  {
    name: "a rehearsal with a reader in doubt takes its first answer, and after «Guardar» does not ask",
    why: "op",
    unsure: true,
    plan: plan(
      rehearse(),
      {
        id: "o",
        op: "read",
        reader: "classify",
        input: quote("las sillas"),
        params: { options: fn("list", lit("compra"), lit("venta")), ask: lit("¿Qué es?") },
      },
      create("c", ref("$o.choice")),
    ),
    text: "Clasifica las sillas",
    answers: [{ save: true }],
  },
  {
    name: "a rehearsal whose data changed since: the card comes back as it is now, and «Guardar» does that",
    why: "op",
    plan: plan(
      rehearse(),
      Q,
      { id: "s", op: "read", reader: "summarize", input: ref("$q[1].title") },
      create("c", ref("$s.text")),
      create("d", ref("$item.title"), { each: ref("$q") }),
    ),
    answers: [
      (s) => {
        const uno = s.list(PEDIDO).find((x) => x.entity.values.f_title === "Uno");
        const own = label("user", "personal", [{ kind: "user-edit", id: "cambio" }]);
        s.update(
          uno?.entity.id ?? "",
          { f_title: { value: "Uno y medio", label: own } },
          { actor: "user" },
        );
      },
      { save: true },
      { save: true },
    ],
  },
  {
    name: "a rehearsal whose reading guide changed since: the reader is asked again, and the card comes back",
    why: "op",
    proposes: 1,
    guide: (s) =>
      guideValue({
        instructions: String(
          s.list(PEDIDO).find((e) => e.entity.values.f_nota === "primero")?.entity.values.f_title,
        ),
        examples: [],
      }),
    plan: plan(
      Q,
      rehearse(),
      { id: "s", op: "read", reader: "extract_tasks", input: ref("$q[0].nota") },
      create("c", ref("$s.tasks[0].title")),
    ),
    answers: [
      (s) => {
        const uno = s.list(PEDIDO).find((e) => e.entity.values.f_nota === "primero");
        s.update(
          uno?.entity.id ?? "",
          { f_title: { value: "Como tarea", label: label("user", "public", []) } },
          { actor: "user" },
        );
      },
      { save: true },
      { save: true },
    ],
  },
  {
    name: "a rehearsal with a reader whose condition, once the plan has written, is decided from outside: what it gave is proposed",
    why: "op",
    proposes: 1,
    plan: plan(
      Q,
      rehearse(),
      call("u", "entities.update", {
        id: ref("$q[0].id"),
        values: fn("obj", lit("estado"), lit("Abierto")),
      }),
      {
        id: "s",
        op: "read",
        reader: "summarize",
        input: lit("las sillas"),
        when: fn("ne", ref("$u.nota"), lit("nada")),
      },
      create("c", ref("$s.text")),
    ),
    answers: [{ save: true }],
  },
  {
    name: "a rehearsal with readers of what another gave, of a row and of each row of a list, all decided from outside once the plan has written: what they gave is proposed",
    why: "op",
    proposes: 3,
    plan: plan(
      Q,
      rehearse(),
      call("u", "entities.update", {
        id: ref("$q[0].id"),
        values: fn("obj", lit("estado"), lit("Abierto")),
      }),
      {
        id: "s",
        op: "read",
        reader: "summarize",
        input: lit("las sillas"),
        when: fn("ne", ref("$u.nota"), lit("nada")),
      },
      { id: "t", op: "read", reader: "summarize", input: ref("$s.text") },
      create("c", ref("$t.text")),
      call(
        "p",
        "entities.query",
        { type: lit("pedido") },
        { when: fn("ne", ref("$u.nota"), lit("nada")) },
      ),
      { id: "o", op: "read", reader: "summarize", input: ref("$p[1].title") },
      create("d", ref("$o.text")),
      { id: "e", op: "read", reader: "summarize", each: ref("$p"), input: ref("$item.title") },
      create("f", ref("$e[1].text")),
    ),
    answers: [{ save: true }],
  },
  {
    name: "a rehearsal of a row made, and then each row found with what a reader says of it: after «Guardar» the new row is read too, and the others keep what the card said",
    why: "op",
    prepare: renamed,
    plan: plan(
      rehearse(),
      create("c", lit("Antes de todos")),
      Q,
      { id: "s", op: "read", reader: "summarize", each: ref("$q"), input: ref("$item.title") },
      call(
        "u",
        "entities.update",
        { id: ref("$item.id"), values: fn("obj", lit("nota"), ref("$zip.text")) },
        { each: ref("$q"), zip: ref("$s") },
      ),
    ),
    answers: [{ save: true }],
  },
  {
    name: "a rehearsal of a row made, and then all the rows found read in one call, with their kinds counted: after «Guardar» only the new one is read",
    why: "op",
    // «Dos» has a note from outside, and one call read them all.
    proposes: 3,
    plan: plan(
      rehearse(),
      create("c", lit("Antes de todos")),
      Q,
      { id: "s", op: "read", reader: "summarize_each", input: ref("$q") },
      call(
        "u",
        "entities.update",
        { id: ref("$item.id"), values: fn("obj", lit("nota"), ref("$zip.line")) },
        { each: ref("$q"), zip: ref("$s.items") },
      ),
      {
        id: "l",
        op: "read",
        reader: "label_each",
        input: ref("$q"),
        params: { options: fn("list", lit("Casa"), lit("Taller")), question: lit("¿De qué es?") },
      },
      said("r", ref("$l.counts[0].n")),
    ),
    answers: [{ save: true }],
  },
  {
    name: "a rehearsal of a row put in the trash, and then the rows left with what a reader says of each",
    why: "op",
    prepare: renamed,
    plan: plan(
      call("w", "entities.query", { type: lit("pedido"), limit: lit(1) }),
      rehearse(),
      call("d", "entities.delete", { id: ref("$w[0].id") }),
      Q,
      { id: "s", op: "read", reader: "summarize", each: ref("$q"), input: ref("$item.title") },
      call(
        "u",
        "entities.update",
        { id: ref("$item.id"), values: fn("obj", lit("nota"), ref("$zip.text")) },
        { each: ref("$q"), zip: ref("$s") },
      ),
    ),
    answers: [{ save: true }, "yes"],
  },
  {
    name: "a rehearsal that reads a mail's words, then his own put in their place and a row made: what was read of the mail is still proposed after «Guardar»",
    why: "op",
    proposes: 3,
    plan: plan(
      call("w", "entities.query", { type: lit("pedido"), limit: lit(1) }),
      rehearse(),
      call("m", "entities.update", {
        id: ref("$w[0].id"),
        values: fn("obj", lit("nota"), lit("mía")),
      }),
      create("c", lit("Antes de todos")),
      Q,
      { id: "s", op: "read", reader: "summarize_each", input: ref("$q") },
      call(
        "u",
        "entities.update",
        { id: ref("$item.id"), values: fn("obj", lit("nota"), ref("$zip.line")) },
        { each: ref("$q"), zip: ref("$s.items") },
      ),
    ),
    answers: [{ save: true }],
  },
  {
    name: "a rehearsal of a row made, then each row's kind walked beside the rows: two of the same kind, each read of its own row",
    why: "op",
    proposes: 3,
    prepare: renamed,
    plan: plan(
      rehearse(),
      create("c", lit("Antes de todos")),
      Q,
      {
        id: "l",
        op: "read",
        reader: "label_each",
        input: ref("$q"),
        params: { options: fn("list", lit("Casa"), lit("Taller")), question: lit("¿De qué es?") },
      },
      {
        id: "s",
        op: "read",
        reader: "summarize",
        each: ref("$l.choices"),
        zip: ref("$q"),
        input: ref("$zip.title"),
      },
      call(
        "u",
        "entities.update",
        { id: ref("$item.id"), values: fn("obj", lit("nota"), ref("$zip.text")) },
        { each: ref("$q"), zip: ref("$s") },
      ),
    ),
    answers: [{ save: true }],
  },
  {
    name: "a rehearsal that empties the list a reader reads in one call: after «Guardar» there is nothing to read, and the turn goes on",
    why: "op",
    plan: plan(
      call("w", "entities.query", { type: lit("pedido") }),
      rehearse(),
      call("d", "entities.delete", { id: ref("$item.id") }, { each: ref("$w") }),
      Q,
      { id: "s", op: "read", reader: "summarize_each", input: ref("$q") },
      create("c", lit("Después")),
    ),
    answers: [{ save: true }, "yes", "yes"],
  },
  {
    name: "a rehearsal that takes away an option a row was given: after «Guardar» that row is read again among those left",
    why: "op",
    plan: plan(
      call("w", "entities.query", { type: lit("pedido"), limit: lit(1) }),
      rehearse(),
      call("d", "entities.delete", { id: ref("$w[0].id") }),
      Q,
      {
        id: "l",
        op: "read",
        reader: "label_each",
        input: ref("$q"),
        params: { options: fn("field", ref("$q"), lit("title")), question: lit("¿De qué es?") },
      },
      create("c", lit("Después")),
    ),
    answers: [{ save: true }, "yes"],
  },
  {
    name: "a rehearsal of a row made beside the fifty a reader reads in one call: after «Guardar» only the new one is read",
    why: "op",
    prepare: many(48),
    plan: plan(
      rehearse(),
      create("c", lit("Antes de todos")),
      call("q", "entities.query", { type: lit("pedido"), limit: lit(100) }),
      { id: "s", op: "read", reader: "summarize_each", input: ref("$q") },
      create("d", lit("Después")),
    ),
    answers: [{ save: true }],
  },
  {
    name: "a rehearsal with a reader that waits for a row the plan makes: skipped in it, and read after «Guardar»",
    why: "op",
    plan: plan(
      rehearse(),
      create("c", lit("Nuevo")),
      {
        id: "s",
        op: "read",
        reader: "summarize",
        input: lit("las sillas"),
        when: ref("$c.id"),
      },
      create("d", ref("$s.text"), { when: ref("$c.id") }),
    ),
    answers: [{ save: true }],
  },
  {
    name: "a rehearsal whose row was put in the trash before «Guardar»: the turn stops there with nothing done",
    why: "op",
    plan: plan(
      Q,
      rehearse(),
      create("c", lit("Nunca")),
      call("g", "entities.get", { id: ref("$q[1].id") }),
    ),
    answers: [trashed, { save: true }],
    ends: "tool-not-found",
  },
  {
    name: "a rehearsal whose row was put in the trash before «Descartar»: nothing of it is done, as he said",
    why: "op",
    plan: plan(
      Q,
      rehearse(),
      create("c", lit("Nunca")),
      call("g", "entities.get", { id: ref("$q[1].id") }),
    ),
    answers: [trashed, { save: false }],
    ends: "not-saved",
  },
  {
    name: "a rehearsal of what the policy refuses stops the turn there, before any card",
    why: "op",
    prepare: ensureSystemTypes,
    plan: plan(
      Q,
      create("a", lit("Antes")),
      rehearse(),
      call("m", "memory.save", { text: ref("$q[0].nota") }),
    ),
    ends: "*",
  },
  {
    name: "a rehearsal of a step that fails stops the turn there, and what was written before is undone",
    why: "op",
    plan: plan(
      create("a", lit("Antes")),
      rehearse(),
      create("c", lit("Nunca")),
      call("g", "entities.get", { id: lit("e_ya_no_esta") }),
    ),
    ends: "tool-not-found",
  },
  {
    name: "a rehearsal of a list too long stops the turn",
    why: "op",
    prepare: many(60),
    plan: plan(
      call("q", "entities.query", { type: lit("pedido"), limit: lit(100) }),
      rehearse(),
      create("c", ref("$item.title"), { each: ref("$q") }),
    ),
    ends: "too-many-items",
  },
  {
    name: "a rehearsal past the steps a turn may run stops it",
    why: "op",
    limits: { maxStepRuns: 3 },
    plan: plan(Q, rehearse(), create("c", ref("$item.title"), { each: ref("$q") })),
    ends: "P12-steps",
  },
  {
    name: "«Parar» in the middle of a rehearsal's dry pass",
    why: "op",
    stopAt: "c",
    plan: plan(rehearse(), create("c", lit("Nunca")), create("d", lit("Tampoco"))),
    ends: "stopped-by-owner",
  },
  {
    name: "a rehearsal among 2,000 rows: fifty of them copied, a count and an answer that says it",
    why: "tool",
    prepare: lot2000,
    limits: { maxWrites: 60, maxStepRuns: 200 },
    proposes: 48,
    plan: plan(
      Q,
      call("n", "entities.aggregate", { type: lit("pedido"), op: lit("count") }),
      rehearse(),
      create("c", ref("$item.title"), { each: ref("$q") }),
      create("d", fn("concat", lit("Copias de "), ref("$n"))),
      said("r", ref("$n")),
    ),
    answers: [{ save: true }],
  },
];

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
      // Both leave what is kept in the file, which stays when the old engine goes (AU-265).
      const kept = fixed.of(c.name, was.all);
      expect(Object.keys(kept), c.name).toEqual(Object.keys(was.all));
      for (const k of Object.keys(kept)) {
        expect(was.all[k], `${c.name}: ${k}, on the old engine`).toEqual(kept[k]);
        expect(now.all[k], `${c.name}: ${k}`).toEqual(kept[k]);
      }
    }
  };
  const rehearses = (c: Case) =>
    c.plan.steps.some((x) => x.op === "ask" && x.control === "rehearsal");
  const by = (why: string, f: (c: Case) => boolean = () => true) =>
    CASES.filter((c) => c.why === why && !rehearses(c) && f(c));

  it("AU-267 · AU-258 · a condition on a row by its place, a yes of his or a step that did not run leaves the same on both engines, labels and all", () =>
    same(by("condition")));
  it("AU-267 · AU-143 · a row by its place that is not there ends the turn as on the old engine: no «hecho» for what was not done, no row half empty (task 252)", () =>
    same(by("row")));
  it("AU-267 · AU-259 · any list walked item by item leaves the same on both engines, labels, cards and stop codes and all", () =>
    same(by("flow")));
  it("AU-267 · AU-260 · a count, something opened on his screen or a file refused leaves the same on both engines, labels and all", () =>
    same(by("tool")));
  it("AU-267 · AU-261 · a question by a property, by a file or with computed or repeated options leaves the same on both engines, labels and all", () =>
    same(by("op", (c) => !c.unsure)));
  // In four parts, and the one of 2,000 rows apart: in two, one was at a test's limit in the whole check (20 s; 4.5 s by
  // itself, task 387).
  const alike =
    "AU-261 · a rehearsal on the new engine runs the rest dry there, writes nothing, shows what it would do and calls no reader twice: the same as on the old one, labels and all";
  const large = (c: Case) => c.prepare === lot2000;
  it.each([0, 1, 2, 3])(`${alike} (part %i)`, (part) =>
    same(CASES.filter((c) => rehearses(c) && !large(c)).filter((_, i) => i % 4 === part)),
  );
  it(`${alike} (2,000 rows)`, () => same(CASES.filter((c) => rehearses(c) && large(c))));
  // Every turn above that waits for him, with a server started again before each thing he does (task 276).
  // In eight parts: in four, one was at a test's limit in the whole check (20 s; 6 s by itself).
  it.each([0, 1, 2, 3, 4, 5, 6, 7])(
    "A-62 · a turn step by step that waits leaves the same with the server started again before each answer, on both engines (part %i)",
    async (part) => {
      const waiting = CASES.filter(waits);
      expect(waiting.length).toBeGreaterThan(20);
      for (const c of waiting.filter((_, i) => i % 8 === part)) {
        const [was, ...now] = await Promise.all([
          lived(c, true),
          lived(c, false, true),
          lived(c, true, true),
        ]);
        for (const x of now) expect(toldAfter(x.all), c.name).toEqual(toldAfter(was.all));
      }
    },
  );
  it("AU-261 · at a rehearsal's card only what was before it is done, and what is read is read once, on both engines", async () => {
    // Said by itself: the comparison above holds too if both engines did it wrong.
    const c = CASES.find((x) => x.name.startsWith("a rehearsal of writes")) as Case;
    for (const on of [false, true]) {
      const { all, reads } = await lived(c, on);
      const [[card, then]] = all.cards as [[AskView, { rows: { values: { f_title: string } }[] }]];
      expect(then.rows.map((x) => x.values.f_title)).toEqual(["Antes"]);
      expect(card.would?.map((w) => w.decision)).toEqual(["allow", "propose", "allow"]);
      const now = all.rows as { rows: { values: { f_title: string } }[] };
      expect(now.rows.map((x) => x.values.f_title).sort()).toEqual(
        ["Antes", "Leídas 3 letras", "primero"].sort(),
      );
      expect(reads).toEqual(["summarize: Uno", "summarize: Dos", "summarize: Uno"]);
    }
  });
  it("AU-261 · after «Guardar», a list that has or lacks a row the plan wrote is walked beside what a reader said of each: every row with its own, and only what the rehearsal did not have is read (task 251)", async () => {
    const notes = async (start: string, on: boolean) => {
      const c = CASES.find((x) => x.name.startsWith(start)) as Case;
      const { r, all, reads } = await lived(c, on);
      expect([r.status, r.error], c.name).toEqual(["done", null]);
      const { rows } = all.rows as { rows: { values: { f_title: string; f_nota?: string } }[] };
      const cards = all.proposals as {
        view: { rows: { arg: string; value: string; detail?: string }[] };
      }[];
      return {
        reads,
        rows: rows.map((x) => [x.values.f_title, x.values.f_nota]).sort(),
        waits: cards.map(({ view }) => [view.rows[0]?.detail, view.rows[1]?.value]),
      };
    };
    for (const on of [false, true]) {
      expect(await notes("a rehearsal of a row made, and then each row found", on)).toEqual({
        waits: [],
        reads: ["summarize: Dos", "summarize: Uno y pico", "summarize: Antes de todos"],
        rows: [
          ["Antes de todos", "Leídas 14 letras"],
          ["Dos", "Leídas 3 letras"],
          ["Uno y pico", "Leídas 10 letras"],
        ],
      });
      const { reads } = await notes("a rehearsal of a row made, and then all the rows", on);
      // The two there were, in one call of each reader; then only the row the plan made.
      expect(reads.map((x) => [x.split(":")[0], x.match(/title: .*/g)])).toEqual([
        ["summarize_each", ["title: Dos", "title: Uno"]],
        ["label_each", ["title: Dos", "title: Uno"]],
        ["summarize_each", ["title: Antes de todos"]],
        ["label_each", ["title: Antes de todos"]],
      ]);
      expect(await notes("a rehearsal of a row put in the trash, and", on)).toEqual({
        waits: [],
        reads: ["summarize: Dos", "summarize: Uno y pico"],
        rows: [["Uno y pico", "Leídas 10 letras"]],
      });
      // Two rows of the same kind: each has what was read of itself, not of the first of that kind.
      const kinds = await notes("a rehearsal of a row made, then each row's kind", on);
      expect(kinds.waits).toEqual([
        ["Dos", "Leídas 3 letras"],
        ["Uno y pico", "Leídas 10 letras"],
        ["Antes de todos", "Leídas 14 letras"],
      ]);
      // What was read of the mail waits for his yes, though its row says his own words by now (P4).
      const mail = await notes("a rehearsal that reads a mail's words", on);
      expect(mail.rows).toEqual([
        ["Antes de todos", undefined],
        ["Dos", "mía"],
      ]);
      expect(mail.waits.map(([title]) => title)).toEqual(["Dos", "Uno", "Antes de todos"]);
      // Emptied by the plan, or with more rows than one call reads: the turn goes on, and only what is new is read.
      expect((await notes("a rehearsal that empties the list", on)).reads).toHaveLength(1);
      const option = await notes("a rehearsal that takes away an option", on);
      expect(option.reads.map((x) => x.match(/title: .*/g))).toEqual([
        ["title: Dos", "title: Uno"],
        ["title: Uno"],
      ]);
      const fifty = await notes("a rehearsal of a row made beside the fifty", on);
      expect(fifty.reads.map((x) => x.match(/title: /g)?.length)).toEqual([50, 1]);
      expect(fifty.rows.map(([title]) => title)).toEqual(["Antes de todos", "Después"]);
    }
  });
  it("AU-166 · what a turn read and he closed to the models while it waited for him reaches none when he answers: a row, a value, what was joined, counted or summed from several and a model's own words, on both engines (task 252)", async () => {
    const inputs = {
      rows: ref("$q"),
      value: ref("$q[0].nota"),
      joined: fn("concat", ref("$q[0].title"), lit(" y "), ref("$q[1].title")),
      counted: fn("concat", lit("Hay "), fn("count", ref("$q"))),
      words: ref("$w.text"),
      total: ref("$t"),
    };
    for (const on of [false, true])
      for (const [what, input] of Object.entries(inputs))
        for (const closes of [true, false]) {
          const store = files.store();
          let calls = 0;
          const agent = new Agent({
            store,
            registry: serverRegistry(),
            // As the server gives it while nothing has failed (A-53).
            idle: () => ["server.failures", "schema.set_quick", ...MONEY_ACTIONS],
            planner: fakePlanner([
              plan(
                Q,
                { id: "w", op: "read", reader: "summarize", input: ref("$q") },
                call("t", "entities.aggregate", {
                  type: lit("pedido"),
                  op: lit("sum"),
                  of: lit("importe"),
                }),
                { id: "k", op: "ask", control: "yesno", prompt: lit("¿Sigo?") },
                { id: "s", op: "read", reader: "summarize", input },
                create("c", ref("$s.text")),
              ),
            ]),
            reader: new ScriptedProvider("lector", () => ({ text: `Leído ${++calls}` })),
            now: () => NOW,
            tz: ZONE,
            ...(on ? { turnEngine: turnEngineFor(store, { zone: ZONE }) } : {}),
          });
          const says = `${what}, ${on ? "new" : "old"} engine, ${closes ? "closed" : "open"}`;
          const t = await agent.turn({ text: "Hazlo", origin: TURN });
          expect([t.status, t.error, calls], says).toEqual(["waiting", null, 1]);
          if (closes) store.setAiAccess(PEDIDO, "opaque", "portatil");
          const r = await agent.answer(t.run, (t.pending as AskView).id, { yes: true });
          expect([r.status, r.error, calls, store.list(PEDIDO).length], says).toEqual(
            closes ? ["stopped", "R3-kept-from-models", 1, 2] : ["done", null, 2, 3],
          );
        }
  });
  it("AU-261 · the card of a rehearsal answered twice at once, stopped, declined or with a model that fails while it is checked: nothing is written but by one «Guardar» of what it shows, on both engines", async () => {
    // Lets all that waits on no model go on as far as it can.
    const settle = async () => {
      for (let i = 0; i < 50; i++) await new Promise((r) => setImmediate(r));
    };
    for (const on of [false, true]) {
      const store = files.store();
      /** Each call to the reader waits here until it is let go. */
      const held: (() => void)[] = [];
      const letGo = async () => {
        for (await settle(); held.length; await settle()) held.shift()?.();
      };
      const reader = new ScriptedProvider("lector", (req) => {
        const i = req.input as { marker: string; content: string };
        return { text: i.content.split(`<<${i.marker}>>`).join("").trim() };
      });
      /** What happens as the last thing the check looks at is decided, and what the reader fails with. */
      let atLast: (run: string) => void = () => {};
      let fails: string | null = null;
      const agent = new Agent({
        store,
        registry: serverRegistry(),
        // As the server gives it while nothing has failed (A-53).
        idle: () => ["server.failures", "schema.set_quick", ...MONEY_ACTIONS],
        onDecide: ({ run, step }) => {
          if (step === "d") atLast(run);
        },
        planner: fakePlanner(
          Array.from({ length: 5 }, () =>
            plan(
              rehearse(),
              Q,
              { id: "s", op: "read", reader: "summarize", input: ref("$q[1].title") },
              create("c", lit("Copia")),
              create("d", fn("concat", lit("Copia de "), ref("$s.text"))),
            ),
          ),
        ),
        reader: {
          id: reader.id,
          privacy: reader.privacy,
          complete: async (req) => {
            await new Promise<void>((r) => held.push(r));
            if (fails) throw Object.assign(new Error(fails), { code: fails });
            return reader.complete(req);
          },
        },
        now: () => Date.now(),
        tz: ZONE,
        ...(on ? { turnEngine: turnEngineFor(store, { zone: ZONE }) } : {}),
      });
      const copies = () =>
        store
          .list(PEDIDO)
          .map((e) => String(e.entity.values.f_title))
          .filter((x) => x.startsWith("Copia"))
          .sort();
      const uno = store.list(PEDIDO).find((x) => x.entity.values.f_title === "Uno")?.entity.id;
      const own = label("user", "personal", [{ kind: "user-edit", id: "cambio" }]);
      const renamed = (title: string) =>
        store.update(uno ?? "", { f_title: { value: title, label: own } }, { actor: "user" });
      const shown = async () => {
        const turn = agent.turn({ text: "Hazlo", origin: TURN });
        await letGo();
        const r = await turn;
        expect([r.status, r.error]).toEqual(["waiting", null]);
        return { run: r.run, card: r.pending as AskView };
      };
      const save = (t: { run: string; card: AskView }, seen?: string) =>
        agent.answer(t.run, t.card.id, { save: true }, undefined, undefined, seen);

      // The data changed since, so the check asks the reader again, and his second answer comes meanwhile.
      const t = await shown();
      renamed("Uno y medio");
      const both = [save(t)];
      await settle();
      both.push(save(t));
      await letGo();
      const answers = await Promise.all(both);
      expect(copies()).toEqual([]);
      expect(answers.map((r) => [r.status, r.error])).toEqual([
        ["waiting", "changed"],
        ["waiting", "changed"],
      ]);
      expect(copies()).toEqual([]);

      // Nothing changed: two «Guardar» of the card as it is now save once.
      const card = answers[1]?.pending as AskView;
      const twice = Promise.all([save({ ...t, card }, card.seen), save({ ...t, card }, card.seen)]);
      await letGo();
      expect((await twice).map((r) => [r.status, r.error])).toEqual([
        ["done", null],
        ["stopped", "nothing-pending"],
      ]);
      expect(copies()).toEqual(["Copia", "Copia de Uno y medio"]);

      // A model that fails while «Guardar» checks the card: it stays, and he saves it once the model answers.
      const again = await shown();
      renamed("Uno y pico");
      fails = "overloaded";
      const failed = expect(save(again)).rejects.toMatchObject({ code: "model-overloaded" });
      await letGo();
      await failed;
      fails = null;
      const back = save(again);
      await letGo();
      expect(await back).toMatchObject({ status: "waiting", error: "changed" });
      // A no to a confirmation says nothing to a question, also while it is checked.
      const kept = (await back).pending as AskView;
      const saved = save({ ...again, card: kept });
      expect(agent.decline(again.run, kept.id).error).toBe("nothing-pending");
      expect((await saved).status).toBe("done");
      expect(copies()).toHaveLength(4);

      // «Parar» as the check of a card that changed ends.
      const ending = await shown();
      renamed("Uno y algo");
      atLast = (run) => agent.stop(run);
      const last = save(ending);
      await letGo();
      expect(await last).toMatchObject({ status: "stopped", error: "stopped-by-owner" });
      atLast = () => {};

      // «Parar», and taking the message back, while «Guardar» checks the card.
      const other = await shown();
      renamed("Uno y tres cuartos");
      const saving = save(other);
      await settle();
      expect(agent.correct(other.run)).toBe("busy");
      expect(agent.stop(other.run)).toBe("stopping");
      await letGo();
      expect(await saving).toMatchObject({ status: "stopped", error: "stopped-by-owner" });
      expect((await save(other)).error).toBe("nothing-pending");
      expect(copies()).toHaveLength(4);
    }
  });
  it("AU-267 · AU-262 · a classify in doubt asks him the same on both engines, and his choice is its answer", () =>
    same(by("op", (c) => !!c.unsure)));
  it("AU-267 · AU-263 · what a button binds and what he has on screen leaves the same on both engines, labels and all", () =>
    same(by("translation", (c) => !!c.button || !!c.screen)));
  it("AU-267 · AU-264 · what the translator does not say, or the engine refuses of it, leaves the same on both engines, labels and all", () =>
    same([...by("translation", (c) => !c.button && !c.screen), ...by("invalid")]));

  it("AU-267 · AU-264 · a document the engine refuses stops the turn with nothing done, as there is no other engine to go to; a request that is not the plan's step stops the turn", async () => {
    const turnOn = async (turnEngine: TurnEngine) => {
      const store = files.store();
      const took: [string, string | null][] = [];
      const agent = new Agent({
        store,
        registry: serverRegistry(),
        // As the server gives it while nothing has failed (A-53).
        idle: () => ["server.failures", "schema.set_quick", ...MONEY_ACTIONS],
        planner: fakePlanner([plan(create("a", lit("Antes")), said("r", ref("$a.title")))]),
        reader: fakePlanner([]),
        now: () => Date.now(),
        tz: ZONE,
        turnEngine,
        onTurnEngine: (_run, e, why) => took.push([e, why]),
      });
      const r = await agent.turn({ text: "Hazlo", origin: TURN });
      const made = store.list(PEDIDO).filter((e) => e.entity.values.f_title === "Antes").length;
      const kept = store.journal.run(r.run)?.status;
      return { took, made, status: r.status, error: r.error, kept };
    };
    expect(
      await turnOn(async () => {
        throw new CannotRun("no");
      }),
    ).toEqual({
      took: [["new", "refused"]],
      made: 0,
      status: "stopped",
      error: "engine-invalid",
      kept: "stopped:engine-invalid",
    });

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
        kept: "stopped:turn-not-the-step",
      });
  });

  it("AU-267 · AU-143 · «Parar» stops a turn before its next step on the new engine, step by step or as the translator says it, and what it did stays", async () => {
    const stopped = (c: Case) => ({ ...c, stopAt: "a", ends: "stopped-by-owner" });
    const cases = [
      { why: null, last: create("c", lit("Después")) },
      { why: null, last: reply("c", "text", { template: lit("Hecho") }) },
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

  it("D-158 · an answer that names a field of what was only proposed says what was asked for, marked as it came, on both engines", async () => {
    const mail = ref("$q[0].nota");
    const change = (id: string, tool: string, args: object) =>
      call(id, tool, { id: ref("$q[1].id"), ...args });
    const asks = (values: unknown) =>
      call("c", "entities.create", { type: lit("pedido"), values }, {});
    const cases: Record<string, [unknown[], [unknown, string][]]> = {
      "a row made of a mail's words": [
        [create("c", mail), said("r", ref("$c.title"))],
        [["urgente", "external"]],
      ],
      "with what a reader said of them": [
        [
          { id: "s", op: "read", reader: "summarize", input: mail },
          create("c", ref("$s.text")),
          said("r", ref("$c.title")),
        ],
        [["Leídas 7 letras", "external"]],
      ],
      "an option by its name, and a field nobody filled in": [
        [
          asks(
            fn("obj", lit("title"), mail, lit("estado"), lit("cerrado"), lit("nota"), lit(null)),
          ),
          said("r", ref("$c.estado")),
          said("n", ref("$c.nota")),
          said("i", ref("$c.importe")),
        ],
        [
          ["Cerrado", "model"],
          [null, "external"],
          [null, "external"],
        ],
      ],
      "a row changed: what was asked for, and the rest as it is": [
        [
          change("u", "entities.update", { values: fn("obj", lit("nota"), mail) }),
          said("n", ref("$u.nota")),
          said("t", ref("$u.title")),
        ],
        [
          ["urgente", "external"],
          ["Uno", "imported"],
        ],
      ],
      "a text added to a row": [
        [
          change("u", "entities.append", { text: mail }),
          said("b", ref("$u.body")),
          said("t", ref("$u.title")),
        ],
        [
          ["urgente", "external"],
          ["Uno", "imported"],
        ],
      ],
      "one of a list, of which one was made": [
        [create("c", ref("$item.nota"), { each: ref("$q") }), said("r", ref("$c[0].title"))],
        [["urgente", "external"]],
      ],
      "a condition on it": [
        [
          create("c", mail),
          said("s", ref("$c.title"), { when: fn("eq", ref("$c.title"), lit("urgente")) }),
          said("n", lit("no"), { when: fn("eq", ref("$c.title"), lit("otra")) }),
        ],
        [["urgente", "external"]],
      ],
    };
    for (const on of [false, true])
      for (const [name, [steps, says]] of Object.entries(cases)) {
        const { r, all } = await lived({ name, why: "translation", plan: plan(Q, ...steps) }, on);
        expect([r.status, r.error, r.proposals.length], name).toEqual(["done", null, 1]);
        const told = r.replies.map((x) => x.data.a as { value: unknown; integrity: string });
        expect(
          told.map((a) => [a.value, a.integrity]),
          name,
        ).toEqual(says);
        expect(all.proposals, name).toHaveLength(1);
      }
  });

  it("D-158 · a write that goes by one only proposed because of something from outside is proposed too, on both engines", async () => {
    const change = call(
      "u",
      "entities.update",
      { id: ref("$q[1].id"), values: fn("obj", lit("nota"), lit("visto")) },
      { when: fn("eq", ref("$q[0].nota"), lit("urgente")) },
    );
    const next = create("d", lit("Otra"), { when: fn("eq", ref("$u.title"), lit("Uno")) });
    for (const on of [false, true]) {
      const { r } = await lived(
        {
          name: "goes by it",
          why: "translation",
          plan: plan(Q, change, next, said("r", lit("ya"))),
        },
        on,
      );
      expect([r.status, r.error, r.proposals.length]).toEqual(["done", null, 2]);
    }
  });

  it("D-158 · what was only proposed, named whole, is still only its card; and it has no id to go on with", async () => {
    for (const on of [false, true]) {
      const steps = [Q, create("c", ref("$q[0].nota"))];
      const whole = await lived(
        { name: "whole", why: "translation", plan: plan(...steps, said("r", ref("$c"))) },
        on,
      );
      expect(whole.r.replies[0]?.data.a).toEqual({
        t: "v",
        value: { proposal: whole.r.proposals[0] },
        integrity: "own",
        sensitivity: "public",
      });
      const id = await lived(
        { name: "id", why: "translation", plan: plan(...steps, said("r", ref("$c.id"))) },
        on,
      );
      expect([id.r.status, id.r.error]).toEqual(["stopped", "bad-ref"]);
    }
  });

  it("D-161 · an answer about what is not there ends the turn, which says that nothing was found; an empty field is null, on both engines", async () => {
    const tasks = { id: "s", op: "read", reader: "extract_tasks", input: lit("Un boletín") };
    const each = (id: string, of: unknown) => create(id, ref("$item.title"), { each: of });
    const none = ["nothing-found"];
    const part = ["part-not-found"];
    const cases: Record<string, [unknown[], string[], unknown[]]> = {
      "a mail that asks for nothing": [
        [tasks, each("c", ref("$s.tasks")), said("r", ref("$c[0].title"))],
        none,
        [],
      ],
      "by what the reader gave": [
        [tasks, each("c", ref("$s.tasks")), said("r", ref("$s.tasks[0].title"))],
        none,
        [],
      ],
      "a query that finds nothing": [[NONE, said("r", ref("$q[0].title"))], none, []],
      "every answer under a condition that does not hold": [
        [NONE, said("r", ref("$q[0].title"), { when: ref("$q[0]") })],
        none,
        [],
      ],
      "with something else said": [
        [NONE, said("r", ref("$q[0].title")), said("e", lit("Eso es todo"))],
        part,
        ["Eso es todo"],
      ],
      "with something done before": [
        [NONE, create("a", lit("Antes")), said("r", ref("$q[0].title"))],
        part,
        [],
      ],
      "an empty field of a row just made, and of one found": [
        [
          Q,
          create("c", lit("Nuevo")),
          said("r", ref("$c.importe")),
          said("f", ref("$q[0].estado")),
        ],
        [],
        [null, null],
      ],
    };
    for (const on of [false, true])
      for (const [name, [steps, notices, says]] of Object.entries(cases)) {
        const { r } = await lived({ name, why: "row", plan: plan(...steps) }, on);
        expect([r.status, r.error], name).toEqual(["done", null]);
        expect(
          r.notices.map((n) => n.code),
          name,
        ).toEqual(notices);
        expect(
          r.replies.map((x) => (x.data.a as { value: unknown }).value),
          name,
        ).toEqual(says);
      }
    // A field that is none, or a row past the last: it stops, as before.
    const stops = [
      [Q, said("r", ref("$q[0].nada"))],
      [Q, said("r", ref("$q[7].title"))],
    ];
    for (const on of [false, true])
      for (const steps of stops) {
        const { r, all } = await lived({ name: "stops", why: "row", plan: plan(...steps) }, on);
        expect([r.status, r.error]).toEqual(["stopped", "bad-ref"]);
        expect((all.rows as { rows: unknown[] }).rows).toEqual([]);
      }
  });

  it("D-163 · a change of what is not there ends the turn at it, which says so and never that it was done, on both engines", async () => {
    const Q2 = (id: string, of: unknown) =>
      call(id, "entities.query", { type: lit("pedido"), field: lit("title"), equals: of });
    const gone = (id: string, more: object = {}) =>
      call(id, "entities.delete", { id: ref("$q[0].id") }, more);
    const done = said("r", lit("Hecho"));
    const none = ["nothing-found"];
    const part = ["part-not-found"];
    // What it says by code, what it answers, and the titles of what it makes.
    const cases: Record<string, [unknown[], string[], unknown[], string[]]> = {
      "deleted by its place": [[NONE, gone("d"), done], none, [], []],
      "with something done before": [
        [NONE, create("a", lit("Antes")), gone("d"), create("b", lit("Después")), done],
        ["stopped-there"],
        [],
        ["Antes"],
      ],
      "an answer about it, with something to do after": [
        [NONE, said("r", ref("$q[0].title")), create("d", lit("Después"))],
        none,
        [],
        [],
      ],
      "looked for by it, asked which, and read": [
        [NONE, Q2("p", ref("$q[0].title")), done],
        none,
        [],
        [],
      ],
      "which of none": [
        [
          NONE,
          {
            id: "k",
            op: "ask",
            control: "choice",
            prompt: lit("¿Cuál?"),
            options: ref("$q.title"),
          },
          done,
        ],
        none,
        [],
        [],
      ],
      "a text of it read": [
        [NONE, { id: "s", op: "read", reader: "summarize", input: ref("$q[0].nota") }, done],
        none,
        [],
        [],
      ],
      "deleted if it is there, and said to be done": [
        [NONE, gone("d", { when: ref("$q[0]") }), done],
        part,
        ["Hecho"],
        [],
      ],
      "deleted if it is there, with nothing said": [
        [
          NONE,
          gone("d", { when: ref("$q[0]") }),
          said("r", ref("$q[0].title"), { when: ref("$q[0]") }),
        ],
        none,
        [],
        [],
      ],
      "deleted if it is there, and the plan says that it is not": [
        [
          NONE,
          gone("d", { when: ref("$q[0]") }),
          said("r", lit("No está"), { when: fn("not", ref("$q[0]")) }),
        ],
        [],
        ["No está"],
        [],
      ],
      "changed if it is there, else made": [
        [
          NONE,
          gone("d", { when: ref("$q.items[0].id") }),
          create("c", lit("Nuevo"), { when: fn("not", ref("$q[0]")) }),
          said("r", lit("Está")),
        ],
        [],
        ["Está"],
        ["Nuevo"],
      ],
      "each one, and how many were said": [
        [NONE, gone("d", { each: ref("$q") }), said("r", fn("count", ref("$q")))],
        [],
        [0],
        [],
      ],
      "each one, and said to be done": [
        [NONE, call("d", "entities.delete", { id: ref("$item.id") }, { each: ref("$q") }), done],
        part,
        ["Hecho"],
        [],
      ],
      "made by a field of it, and said to be done": [
        [NONE, create("c", lit("Nuevo"), { when: ref("$q[0].importe") }), done],
        part,
        ["Hecho"],
        [],
      ],
      "rehearsed first": [[NONE, rehearse(), gone("d"), done], none, [], []],
    };
    for (const on of [false, true])
      for (const [name, [steps, ...left]] of Object.entries(cases))
        expect(await ends(steps, on), name).toEqual(["done", null, ...left]);
  });

  /** How a turn ends, what it says by code and as an answer, and the titles of what it makes. */
  const ends = async (steps: unknown[], on: boolean, answers?: Case["answers"]) => {
    const { r, all } = await lived(
      { name: "ends", why: "row", plan: plan(...steps), ...(answers ? { answers } : {}) },
      on,
    );
    const rows = (all.rows as { rows: { values: { f_title: string } }[] }).rows;
    return [
      r.status,
      r.error,
      r.notices.map((n) => n.code),
      // His answer to a question is kept among them.
      r.replies.flatMap((x) =>
        x.component === "text" ? [((x.data.a ?? x.data.template) as { value: unknown }).value] : [],
      ),
      rows.map((x) => x.values.f_title),
    ];
  };

  it("D-163 · what a condition kept from running is said to be missing only when it was, on both engines", async () => {
    const some = (id: string) => fn("gt", fn("count", ref(`$${id}`)), lit(0));
    const no = (id: string) => fn("eq", fn("count", ref(`$${id}`)), lit(0));
    const k = { id: "k", op: "ask", control: "yesno", prompt: lit("¿Lo borro?") };
    // A plain answer, which the translator's document can say too.
    const says = (id: string, text: string, more: object = {}) => ({
      ...(reply(id, "text", { template: lit(text) }) as object),
      ...more,
    });
    const each = call("d", "entities.delete", { id: ref("$item.id") }, { each: ref("$q") });
    const G = call("g", "entities.search", { type: lit("pedido"), text: lit("zzz") });
    const P = { ...(Q as object), id: "p" };
    const make = (when: unknown) => create("c", lit("Nuevo"), { when });
    const gone = (when?: unknown) =>
      call("d", "entities.delete", { id: ref("$q[0].id") }, when ? { when } : {});
    const part = ["part-not-found"];
    const kept = { ...(Q as object), id: "z", when: some("q") };
    const tasks = (text: string) => ({
      id: "s",
      op: "read",
      reader: "extract_tasks",
      input: lit(text),
    });
    type Told = [unknown[], string[], unknown[], string[]?, Case["answers"]?];
    const cases: Record<string, Told> = {
      "beside an answer that did not run either": [
        [NONE, each, says("a", "Los he borrado", { when: some("q") }), says("b", "Hecho")],
        part,
        ["Hecho"],
      ],
      "of a search": [[G, make(some("g")), says("b", "Hecho")], part, ["Hecho"]],
      "an answer about a search": [
        [G, says("b", "Hay", { when: some("g") })],
        ["nothing-found"],
        [],
      ],
      "of a query under a condition of its own": [
        [Q, { ...(NONE as object), id: "z", when: some("q") }, make(some("z")), says("b", "Hecho")],
        part,
        ["Hecho"],
      ],
      "of a query kept from running by another": [
        [NONE, { ...(Q as object), id: "z", when: some("q") }, make(ref("$z")), says("b", "Hecho")],
        part,
        ["Hecho"],
      ],
      "the plan said so": [[NONE, each, says("b", "No hay", { when: no("q") })], [], ["No hay"]],
      "not of none, and it was there": [
        [P, make(no("p")), says("b", "Ya estaba")],
        [],
        ["Ya estaba"],
      ],
      "one that is not there, as it should, and one that is": [
        [NONE, P, make(fn("and", no("q"), no("p"))), says("b", "Ya estaba")],
        [],
        ["Ya estaba"],
      ],
      "his «No», with none as it should": [
        [NONE, k, make(fn("and", fn("not", ref("$q[0]")), ref("$k"))), says("b", "Vale")],
        [],
        ["Vale"],
        [],
        [{ yes: false }],
      ],
      "his «Sí» to what is not there": [
        [
          NONE,
          k,
          gone(fn("and", ref("$q[0]"), ref("$k"))),
          says("b", "Borrado", { when: ref("$k") }),
        ],
        part,
        ["Borrado"],
        [],
        [{ yes: true }],
      ],
      "an answer about what the step gave": [
        [NONE, gone(ref("$q[0]")), said("b", ref("$d"))],
        part,
        [null],
      ],
      "what is of a step kept from running": [
        [
          NONE,
          { ...(Q as object), id: "z", when: ref("$q[0]") },
          call("d", "entities.delete", { id: ref("$z[0].id") }),
          says("b", "Hecho"),
        ],
        ["nothing-found"],
        [],
      ],
      "how many a step kept from running found": [
        [
          NONE,
          kept,
          make(some("z")),
          create("n", lit("Cliente"), { when: no("q") }),
          says("b", "Ya"),
        ],
        [],
        ["Ya"],
        ["Cliente"],
      ],
      "how many it found, and nothing else": [
        [NONE, kept, make(some("z")), said("b", lit("Hecho"))],
        part,
        ["Hecho"],
      ],
      "each of a step kept from running": [
        [
          NONE,
          kept,
          call("d", "entities.delete", { id: ref("$item.id") }, { each: ref("$z") }),
          says("b", "Hecho"),
        ],
        part,
        ["Hecho"],
      ],
      // What is of something not there cannot be told: neither that it has none, nor that it has some.
      "that one not there has none": [
        [NONE, kept, says("b", "No tiene", { when: no("z") })],
        ["nothing-found"],
        [],
      ],
      "made for one not there, as it has none": [
        [
          NONE,
          kept,
          make(no("z")),
          create("n", lit("Otro"), { when: fn("not", some("z")) }),
          says("b", "Hecho"),
        ],
        part,
        ["Hecho"],
      ],
      "one of the two is enough, and it is": [
        [NONE, kept, make(fn("or", some("z"), no("q"))), says("b", "Hecho")],
        [],
        ["Hecho"],
        ["Nuevo"],
      ],
      "the most of none": [
        [NONE, make(fn("gt", fn("max", ref("$q.importe")), lit(5))), says("b", "Hecho")],
        part,
        ["Hecho"],
      ],
      "how much the first of none is": [
        [NONE, gone(fn("gt", ref("$q[0].importe"), lit(5))), says("b", "Hecho")],
        part,
        ["Hecho"],
      ],
      // Looked at again as the turn ends, a condition finds each thing as the engine did, and says nothing else.
      "a condition on one record": [
        [
          Q,
          call("g", "entities.get", { id: ref("$q[0].id") }),
          make(fn("gt", ref("$g.importe"), lit(99_999))),
          says("b", "Hecho"),
        ],
        [],
        ["Hecho"],
      ],
      "on what a reader gave, none": [
        [
          tasks("Un boletín"),
          make(fn("gt", fn("count", ref("$s.tasks")), lit(0))),
          says("b", "Hecho"),
        ],
        part,
        ["Hecho"],
      ],
      "on what a reader gave, some": [
        [
          tasks("Dos cosas"),
          make(fn("gt", fn("count", ref("$s.tasks")), lit(5))),
          says("b", "Hecho"),
        ],
        [],
        ["Hecho"],
      ],
      "the ids of none": [
        [NONE, call("d", "entities.delete", { id: ref("$q.id") }), says("b", "Hecho")],
        ["nothing-found"],
        [],
      ],
      // A rehearsal shows what comes before it, and tries nothing for real.
      "looked for after the rehearsal": [
        [rehearse(), NONE, gone(), says("b", "Hecho")],
        ["nothing-found"],
        [],
      ],
      "after a rehearsal he discards": [
        [NONE, rehearse(), create("c", lit("Nuevo")), gone(), says("b", "Hecho")],
        [],
        [],
        [],
        [{ save: false }],
      ],
      "after a rehearsal he saves": [
        [NONE, rehearse(), create("c", lit("Nuevo")), gone(), says("b", "Hecho")],
        ["stopped-there"],
        [],
        ["Nuevo"],
        [{ save: true }],
      ],
    };
    for (const on of [false, true])
      for (const [name, [steps, notices, words, made, answers]] of Object.entries(cases)) {
        const end = name.endsWith("discards") ? ["stopped", "not-saved"] : ["done", null];
        expect(await ends(steps, on, answers), `${name}, ${on}`).toEqual([
          ...end,
          notices,
          words,
          made ?? [],
        ]);
      }
    // In a rehearsal, what the plan makes is not there yet: that is not that it was not found, and going on would do
    // what his card did not show.
    const byTitle = (id: string, of: string) =>
      call(id, "entities.query", { type: lit("pedido"), field: lit("title"), equals: lit(of) });
    const later = [
      said("r", ref("$p[0].title")),
      call("u", "entities.update", {
        id: ref("$p[0].id"),
        values: fn("obj", lit("title"), lit("Cambiado")),
      }),
    ];
    for (const on of [false, true])
      for (const step of later) {
        const { r, all } = await lived(
          {
            name: "later",
            why: "op",
            plan: plan(rehearse(), create("c", lit("Nuevo")), byTitle("p", "Nuevo"), step),
          },
          on,
        );
        expect([r.status, r.error, r.pending]).toEqual(["stopped", "bad-ref", null]);
        expect((all.rows as { rows: unknown[] }).rows).toEqual([]);
      }
    // The same when the plan skips it: every row changed if the one it makes is there, which the card would not show.
    const change = (of: string, more: object) =>
      call(
        "u",
        "entities.update",
        { id: ref(of), values: fn("obj", lit("title"), lit("Otro")) },
        more,
      );
    const all = { ...(Q as object), id: "z", when: some("p") };
    const skipped: unknown[][] = [
      [all, change("$item.id", { each: ref("$z") })],
      [all, change("$q[0].id", { when: some("z") })],
      [change("$q[0].id", { when: some("p") })],
      [change("$q[0].id", { when: ref("$p[0]") })],
    ];
    for (const on of [false, true])
      for (const steps of skipped) {
        const { r } = await lived(
          {
            name: "later",
            why: "op",
            plan: plan(Q, rehearse(), create("c", lit("Nuevo")), byTitle("p", "Nuevo"), ...steps),
          },
          on,
        );
        expect([r.status, r.error, r.pending]).toEqual(["stopped", "bad-ref", null]);
      }
  });

  it("AU-265 · the file of what the old engine left keeps each of these turns and no other", () =>
    fixed.only(CASES.map((c) => c.name)));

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
