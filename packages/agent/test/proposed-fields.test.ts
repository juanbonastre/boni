/**
 * What a turn may do with what it only proposed (D-158, docs/nucleo.md §7): its fields reach the steps after it with
 * all that says where they come from, so nothing gets past the policy, a reader or the audit by going through a card.
 */
import { afterEach, describe, expect, it } from "vitest";
import { fakePlanner } from "../src/providers.ts";
import { type Env, makeEnv, PERSONAL } from "./fixture.ts";

let env: Env;
afterEach(() => env?.close());

const lit = (v: unknown) => ({ lit: v });
const ref = (r: string) => ({ ref: r });
const fn = (name: string, ...args: unknown[]) => ({ fn: name, args });
const call = (id: string, tool: string, args: object, more: object = {}) => ({
  id,
  op: "call",
  tool,
  args,
  ...more,
});
const mails = call("m", "entities.query", { type: lit("correo") });
const task = (id: string, values: unknown[], more: object = {}) =>
  call(id, "entities.create", { type: lit("tarea"), values: fn("obj", ...values) }, more);
const says = (id: string, a: unknown) => ({
  id,
  op: "reply",
  component: "text",
  data: { template: lit("{a}"), a },
});
const reads = (input: unknown) => ({ id: "s", op: "read", reader: "summarize", input });
const MAIL = { asunto: "Aviso", de: "ejemplo.tienda@example.com", cuerpo: "SI" };

/** A turn with `steps`, in an account with one mail. */
const turn = (steps: object[], prepare?: () => void) => {
  env = makeEnv([MAIL]);
  prepare?.();
  const reader = fakePlanner([{ text: "Leído" }]);
  const agent = env.agent(fakePlanner([{ version: 1, steps }]), reader);
  return { agent, reader, r: agent.turn({ text: "mira el correo", origin: PERSONAL }) };
};
const tasks = () => env.store.list("t_tarea").length;
const args = (id: string | undefined) => JSON.stringify(env.store.journal.proposal(id ?? "")?.args);

describe("what a turn only proposed (D-158)", () => {
  const done = (more: object) =>
    call(
      "u",
      "entities.update",
      { id: lit("e_tarea1"), values: fn("obj", lit("hecho"), lit(true)) },
      more,
    );
  const outside = { when: fn("eq", ref("$m[0].cuerpo"), lit("SI")) };
  it.each<[string, object]>([
    [
      "a condition on it",
      task("d", [lit("titulo"), lit("Otra")], {
        when: fn("eq", ref("$u.titulo"), lit("Comprar pan")),
      }),
    ],
    ["a condition on it whole", task("d", [lit("titulo"), lit("Otra")], { when: ref("$u") })],
    ["a value of it", task("d", [lit("titulo"), ref("$u.titulo")])],
  ])(
    "%s: decided from outside, the write after it is asked for too, also by what was his",
    async (_, d) => {
      const r = await turn([mails, done(outside), d]).r;
      expect([r.status, r.error, r.proposals.length]).toEqual(["done", null, 2]);
      expect(tasks()).toBe(1);
    },
  );

  const added = call("u", "entities.append", {
    id: lit("e_tarea1"),
    text: ref("$m[0].asunto"),
  });

  it.each([true, false])(
    "a note it would add to, closed to the models while the turn waits (%s), reaches no reader; and read, the audit says so",
    async (closes) => {
      const ask = { id: "k", op: "ask", control: "yesno", prompt: lit("¿Sigo?") };
      const { agent, reader, r } = turn([mails, added, ask, reads(ref("$u.body"))]);
      const first = await r;
      if (closes) env.store.setAiAccess("t_tarea", "opaque", "portatil");
      const end = await agent.answer(
        first.run,
        first.pending?.id ?? "",
        { yes: true },
        { trust: "personal" },
      );
      expect([end.error, reader.requests.length]).toEqual(
        closes ? ["R3-kept-from-models", 0] : [null, 1],
      );
      const seen = env.store.audit.accessOf(
        env.store.audit
          .actions({ run: first.run, limit: 100 })
          .filter((a) => a.by.startsWith("model:"))
          .map((a) => a.seq),
      );
      expect([...seen.values()].flat().some((s) => s.entity === "e_tarea1" && s.body)).toBe(
        !closes,
      );
    },
  );

  it("another write given it whole keeps only which card it is", async () => {
    const r = await turn([
      mails,
      task("c", [lit("titulo"), ref("$m[0].cuerpo")]),
      task("d", [lit("titulo"), ref("$m[0].asunto"), lit("fecha"), ref("$c")]),
    ]).r;
    expect(r.proposals).toHaveLength(2);
    expect(args(r.proposals[1])).toContain(r.proposals[0]);
    expect(args(r.proposals[1])).not.toContain("asked");
  });

  it("a function finds in it what a path does, marked as it came", async () => {
    const r = await turn([
      mails,
      task("c", [lit("titulo"), ref("$item.asunto"), lit("hecho"), lit(true)], {
        each: ref("$m"),
      }),
      says("p", fn("pick", ref("$c[0]"), lit("titulo"))),
      says("n", fn("count", fn("filter_eq", ref("$c"), lit("hecho"), lit(true)))),
      says("f", fn("first", fn("field", ref("$c"), lit("titulo")))),
    ]).r;
    expect([r.status, r.error, r.proposals.length]).toEqual(["done", null, 1]);
    expect(r.replies.map((x) => x.data.a)).toMatchObject([
      { value: "Aviso", integrity: "external" },
      { value: 1, integrity: "external" },
      { items: [{ value: "Aviso", integrity: "external" }] },
    ]);
  });

  it("in a collection the models only know to exist, what it says is closed as when it is written", async () => {
    const steps = [
      mails,
      call("c", "entities.create", {
        type: lit("movimiento"),
        values: fn("obj", lit("concepto"), ref("$m[0].asunto")),
      }),
      reads(ref("$c.concepto")),
    ];
    const { reader, r: going } = turn(steps, () =>
      env.store.setAiAccess("t_mov", "opaque", "portatil"),
    );
    const r = await going;
    expect([r.error, r.proposals.length, reader.requests.length]).toEqual([
      "R3-kept-from-models",
      1,
      0,
    ]);
  });
});
