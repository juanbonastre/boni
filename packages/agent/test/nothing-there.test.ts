/**
 * A turn that finds nothing says so (D-161, D-163, docs/conversacion.md §3.9): on the device that asked, and on any that opens
 * the conversation later. The plans that name what is not there, on both engines, are in the server's turnSteps.test.ts.
 */
import { afterEach, describe, expect, it } from "vitest";
import { createConversation, turnViews } from "../src/conversations.ts";
import { fakePlanner } from "../src/providers.ts";
import { codeLabel, leaf, list, rec } from "../src/values.ts";
import { type Env, makeEnv, OWN, PERSONAL } from "./fixture.ts";

let env: Env;
afterEach(() => env?.close());

const lit = (v: unknown) => ({ lit: v });
const ref = (r: string) => ({ ref: r });
const query = (equals: string) => ({
  id: "q",
  op: "call",
  tool: "entities.query",
  args: { type: lit("tarea"), field: lit("titulo"), equals: lit(equals) },
});
const says = (a: unknown, more: object = {}) => ({
  id: "r",
  op: "reply",
  component: "text",
  data: { template: lit("Es {a}"), a },
  ...more,
});
const make = {
  id: "c",
  op: "call",
  tool: "entities.create",
  args: { type: lit("tarea"), values: { fn: "obj", args: [lit("titulo"), lit("Otra")] } },
};
const yes = { id: "k", op: "ask", control: "yesno", prompt: lit("¿Sigo?") };

describe("a turn that finds nothing (D-161)", () => {
  const named = says(ref("$q[0].titulo"));
  const remove = { id: "d", op: "call", tool: "entities.delete", args: { id: ref("$q[0].id") } };
  const done = says(lit("Hecho"));
  it.each<[string, object[], string[], string[]]>([
    ["an answer about nothing", [query("Nada"), named], ["nothing-found"], ["nothing-found"]],
    [
      "an answer under a condition that does not hold",
      [query("Nada"), { ...named, when: ref("$q[0]") }],
      ["nothing-found"],
      ["nothing-found"],
    ],
    [
      "one about what it did find, under a condition that does not hold",
      [query("Comprar pan"), says(lit("muchas"), { when: { fn: "gt", args: [lit(1), lit(30)] } })],
      ["nothing-to-do"],
      ["nothing-to-do"],
    ],
    [
      "an answer about nothing before what would be made of each",
      [query("Nada"), named, { ...make, each: ref("$q") }],
      ["nothing-found"],
      ["nothing-found"],
    ],
    [
      "a change of nothing (D-163)",
      [query("Nada"), remove, done],
      ["nothing-found"],
      ["nothing-found"],
    ],
    [
      "one with something made before",
      [query("Nada"), make, remove, done],
      ["saved-in", "stopped-there"],
      ["stopped-there"],
    ],
    [
      "one with something said before",
      [query("Nada"), says(lit("Voy a borrarla")), remove],
      ["stopped-there"],
      ["stopped-there"],
    ],
    [
      "one under the condition that it is there, and nothing said",
      [query("Nada"), { ...remove, when: ref("$q[0].id") }],
      ["nothing-found"],
      ["nothing-found"],
    ],
    [
      "one said to be done",
      [query("Nada"), { ...remove, when: ref("$q[0].id") }, done],
      ["part-not-found"],
      [],
    ],
    // With something done, it is not said that nothing was.
    [
      "with something made",
      [query("Nada"), make, named],
      ["saved-in", "part-not-found"],
      ["part-not-found"],
    ],
    ["made, with nothing said", [make, says(lit("eso"), { when: lit(false) })], ["saved-in"], []],
    ["an answer that is there", [query("Comprar pan"), named], [], []],
  ])(
    "%s: said as it ends, and when the conversation is opened again",
    async (_, steps, now, after) => {
      env = makeEnv();
      const conversation = createConversation(env.store, { now: 1 });
      const r = await env
        .agent(fakePlanner([{ version: 1, steps }]))
        .turn({ text: "¿cuál es?", origin: PERSONAL, conversation });
      expect([r.status, r.error]).toEqual(["done", null]);
      expect(r.notices.map((n) => n.code)).toEqual(now);
      const [kept] = turnViews(env.store, conversation);
      expect((kept?.notices ?? []).map((n) => n.code)).toEqual(after);
    },
  );

  it.each<[string, object[]]>([
    ["an answer under it", [yes, says(lit("eso"), { when: ref("$k") })]],
    [
      "an answer about what it would make",
      [yes, { ...make, when: ref("$k") }, says(ref("$c.titulo"))],
    ],
  ])("his «No» to a question is not that nothing was found: %s", async (_, steps) => {
    env = makeEnv();
    const agent = env.agent(fakePlanner([{ version: 1, steps }]));
    const first = await agent.turn({ text: "¿sigues?", origin: PERSONAL });
    const r = await agent.answer(
      first.run,
      first.pending?.id ?? "",
      { yes: false },
      { trust: "personal" },
    );
    expect([r.status, r.notices]).toEqual(["done", []]);
  });

  const empty = ref("$q[0].fecha");
  const by = (id: string, tool: string, args: object, more: object = {}) => ({
    id,
    op: "call",
    tool,
    args,
    ...more,
  });
  const obj = (...args: unknown[]) => ({ fn: "obj", args });
  it.each<[string, object[]]>([
    [
      "every row that has none, changed",
      [
        by("p", "entities.query", { type: lit("tarea"), field: lit("fecha"), equals: empty }),
        by(
          "u",
          "entities.update",
          { id: ref("$item.id"), values: obj(lit("titulo"), lit("Pisada")) },
          { each: ref("$p") },
        ),
      ],
    ],
    [
      "a title emptied",
      [by("u", "entities.update", { id: ref("$q[0].id"), values: obj(lit("titulo"), empty) })],
    ],
    [
      "a row with no title",
      [by("c", "entities.create", { type: lit("tarea"), values: obj(lit("titulo"), empty) })],
    ],
    ["a memory of nothing", [by("m", "memory.save", { text: empty })]],
    [
      "by a row just made",
      [
        make,
        by("d", "entities.create", {
          type: lit("tarea"),
          values: obj(lit("titulo"), ref("$c.fecha")),
        }),
      ],
    ],
  ])("an empty field is null in an answer alone; %s: it stops", async (_, steps) => {
    env = makeEnv();
    env.store.update("e_tarea1", { f_fecha: { value: null, label: OWN } }, { actor: "user" });
    const titles = () => env.store.list("t_tarea").map((s) => s.entity.values.f_titulo);
    const answered = await env
      .agent(fakePlanner([{ version: 1, steps: [query("Comprar pan"), says(empty)] }]))
      .turn({ text: "¿qué día es?", origin: PERSONAL });
    expect(answered.replies[0]?.data.a).toMatchObject({ value: null });
    const r = await env
      .agent(fakePlanner([{ version: 1, steps: [query("Comprar pan"), ...steps] }]))
      .turn({ text: "hazlo", origin: PERSONAL });
    expect([r.status, r.error, r.proposals]).toEqual(["stopped", "bad-ref", []]);
    expect(titles().filter((t) => t !== "Otra")).toEqual(["Comprar pan"]);
  });

  it("a field that a record given in part does not carry, and has, is not said to be empty", async () => {
    env = makeEnv();
    const code = codeLabel("screen");
    const row = rec(
      { id: leaf("e_tarea1", code), type: leaf("tarea", code), titulo: leaf("Comprar pan", OWN) },
      code,
    );
    const asks = (field: string) =>
      env
        .agent(fakePlanner([{ version: 1, steps: [says(ref(`$screen.visible[0].${field}`))] }]))
        .turn({
          text: "¿qué día es esta?",
          origin: PERSONAL,
          screen: rec({ visible: list([row], code) }, code),
        });
    const day = await asks("fecha");
    expect([day.error, day.replies]).toEqual(["bad-ref", []]);
    expect((await asks("hecho")).replies[0]?.data.a).toMatchObject({ value: null });
  });
});
