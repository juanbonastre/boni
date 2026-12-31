/**
 * What something closed to the models decides in a turn (D-133, docs/nucleo.md §7.3): two accounts that differ only in what
 * a closed record holds, the same plan in both, and the next turn's planner must be given the very same thing.
 */

import { label } from "@boni/entities";
import { afterEach, describe, expect, it } from "vitest";
import { createConversation, history } from "../src/conversations.ts";
import { fakePlanner } from "../src/providers.ts";
import { type Env, makeEnv, OWN, PERSONAL } from "./fixture.ts";

const OUTSIDE = label("external", "personal", [{ kind: "mail", id: "correo-1" }]);
const MAIL = { asunto: "Aviso inventado", de: "ejemplo.tienda@example.com", cuerpo: "Texto" };

const envs: Env[] = [];
afterEach(() => {
  for (const e of envs.splice(0)) e.close();
});

const lit = (v: unknown) => ({ lit: v });
const ref = (r: string) => ({ ref: r });
const fn = (name: string, ...args: unknown[]) => ({ fn: name, args });
const query = (args: object = {}) => ({
  id: "q",
  op: "call",
  tool: "entities.query",
  args: { type: lit("movimiento"), ...args },
});
const only = query({ field: lit("concepto"), equals: lit("Cena inventada") });
const says = (id: string, template: string, more: object = {}, data: object = {}) => ({
  id,
  op: "reply",
  component: "text",
  data: { template: lit(template), ...data },
  ...more,
});
const task = (title: unknown, more: object = {}) => ({
  id: "t",
  op: "call",
  tool: "entities.create",
  args: { type: lit("tarea"), values: fn("obj", lit("titulo"), title) },
  ...more,
});
const search = (type: string | null = "movimiento") => ({
  id: "s",
  op: "call",
  tool: "entities.search",
  args: { text: lit("cena"), ...(type ? { type: lit(type) } : {}) },
});
const lists = (what: string, data: object = {}) => ({
  id: "l",
  op: "reply",
  component: "list",
  data: { items: ref(what), ...data },
});
const none = (of: string) => fn("eq", fn("count", ref(of)), lit(0));
const some = (of: string) => fn("gt", fn("count", ref(of)), lit(0));
const dinner = fn("eq", ref("$q[0].concepto"), lit("Cena inventada"));

/** The closed record as each of the two accounts has it: another text, another length, a field it has or not. */
const WORLDS = [
  { f_concepto: "Cena inventada", f_importe: 42.5 },
  { f_concepto: "Otra", f_importe: null },
] as const;

/** A turn with `steps` in an account whose movements are only known to exist, and what the next turn is given. */
async function world(
  holds: Record<string, string | number | null>,
  steps: object[],
  level = true,
  l = OWN,
) {
  let now = Date.UTC(2026, 9, 20, 9);
  const env = makeEnv([MAIL], { now: () => now });
  envs.push(env);
  const user = { actor: "user" } as const;
  env.store.update(
    "e_mov1",
    Object.fromEntries(Object.entries(holds).map(([k, value]) => [k, { value, label: l }])),
    user,
  );
  if (level) env.store.setAiAccess("t_mov", "opaque", "portatil");
  // Closed before the turn, not since: it is the turn that has to know.
  now += 3_600_000;
  const planner = fakePlanner([
    { version: 1, steps },
    {
      version: 1,
      steps: [
        { id: "b", op: "call", tool: "entities.query", args: { type: lit("tarea") } },
        says("r", "Hecho"),
      ],
    },
    { version: 1, steps: [says("r", "Hecho")] },
  ]);
  const agent = env.agent(planner, undefined, { now: () => now });
  const conversation = createConversation(env.store, { now: 1 });
  const first = await agent.turn({
    text: "mira mis movimientos: recuerda pan",
    origin: PERSONAL,
    conversation,
  });
  if (first.pending?.kind === "ask")
    await agent.answer(first.run, first.pending.id, { choice: 0 }, { trust: "personal" });
  const tasks = env.store.list("t_tarea").length;
  const memories = env.store.list("memory").length;
  await agent.turn({ text: "¿y ahora?", origin: PERSONAL, conversation });
  const input = planner.requests[1]?.input as { history: { replies: object[] }[] };
  return { env, agent, conversation, first, tasks, memories, input };
}

describe("what something closed to the models decides (D-133)", () => {
  it.each<[string, object[]]>([
    [
      "a condition on what it says, one answer or the other",
      [query(), says("a", "Sí", { when: dinner }), says("b", "No", { when: fn("not", dinner) })],
    ],
    [
      "how many a filter finds",
      [only, says("a", "Sí", { when: fn("gt", fn("count", ref("$q")), lit(0)) })],
    ],
    ["an answer for each that a filter finds", [only, says("a", "Uno", { each: ref("$q") })]],
    [
      "a row that is not found, so its answer is not said",
      [only, says("a", "Es {a}", {}, { a: ref("$q[0].concepto") }), says("b", "Eso es todo")],
    ],
    [
      "a field it does not have",
      [query(), says("a", "{a}", {}, { a: ref("$q[0].importe") }), says("b", "Eso es todo")],
    ],
    [
      "a function that fails with it",
      [
        query(),
        says(
          "a",
          "{a}",
          {},
          {
            a: fn(
              "add_days",
              fn("case", dinner, lit(true), lit("2026-10-20"), lit(false), lit("nada")),
              lit(1),
            ),
          },
        ),
        says("b", "Eso es todo"),
      ],
    ],
    [
      "how long it is",
      [query(), says("a", "Es {a}", {}, { a: fn("first", ref("$q[0].concepto"), lit("nada")) })],
    ],
    [
      "the fields it has filled in",
      [query(), { id: "a", op: "reply", component: "list", data: { items: ref("$q") } }],
    ],
    [
      "a condition on what a condition left",
      [
        query(),
        says("a", "Sí", { when: dinner }),
        { ...query(), id: "p", when: dinner },
        says("b", "Hay", { when: ref("$p") }),
      ],
    ],
    ["a task that is made or not", [query(), task(lit("Cenar"), { when: dinner })]],
    ["a task for each that is found", [only, task(lit("Cenar"), { each: ref("$q") })]],
    [
      "a task after what may stop the turn",
      [only, says("a", "Es {a}", {}, { a: ref("$q[0].concepto") }), task(lit("Cenar"))],
    ],
    ["a task with its words", [only, task(ref("$q[0].concepto"))]],
    // The review of task 379 found these: what is closed told by what is not found, or by a value it does not have.
    [
      "a word looked for and not found",
      [search(), says("a", "No", { when: none("$s") }), says("b", "Sí", { when: some("$s") })],
    ],
    ["a word looked for in all he has", [search(null), says("a", "No", { when: none("$s") })]],
    ["a task for a word not found", [search(), task(lit("Cenar"), { when: none("$s") })]],
    ["what a word finds, listed", [search(), lists("$s")]],
    ["what a filter finds, listed", [only, lists("$q")]],
    [
      "what a filter finds, listed under a title",
      [only, lists("$q", { caption: lit("Son estos") })],
    ],
    [
      "a filter by a field only one of them has",
      [
        query({ field: lit("importe"), equals: lit(42.5) }),
        says("a", "Ninguno", { when: none("$q") }),
        says("b", "{a}", {}, { a: ref("$q[0].importe") }),
      ],
    ],
    [
      "a sum of a field only one of them has",
      [
        {
          id: "n",
          op: "call",
          tool: "entities.aggregate",
          args: { type: lit("movimiento"), op: lit("sum"), of: lit("importe") },
        },
        { id: "a", op: "reply", component: "number", data: { value: ref("$n") } },
      ],
    ],
    [
      "a question with what is found as its options",
      [
        only,
        { id: "k", op: "ask", control: "choice", prompt: lit("¿Cuál?"), options: ref("$q") },
        says("b", "Ya"),
      ],
    ],
    [
      "a reader given what is found",
      [only, { id: "k", op: "read", reader: "summarize", input: ref("$q") }, says("b", "Ya")],
    ],
  ])("%s: the next turn is given the same whatever it holds", async (_, steps) => {
    const [a, b] = [await world(WORLDS[0], steps), await world(WORLDS[1], steps)];
    expect(a.input.history).toHaveLength(1);
    expect(a.input).toEqual(b.input);
    // Nothing is there either that was not before, but what waits for his «Sí».
    expect([a.tasks, a.memories]).toEqual([b.tasks, b.memories]);
    // With nothing closed the same plans do tell them apart: the test asks something.
    const open = [
      await world(WORLDS[0], steps, false),
      await world(WORLDS[1], steps, false),
    ] as const;
    expect([open[0].input, open[0].tasks, open[0].memories]).not.toEqual([
      open[1].input,
      open[1].tasks,
      open[1].memories,
    ]);
  });

  it("he sees what it said, and what was said before it stays told; the kept turn has it closed", async () => {
    const steps = [says("h", "Lo miro"), query(), says("a", "Sí", { when: dinner })];
    const w = await world(WORLDS[0], steps);
    expect(w.first.replies.map((r) => r.data.template)).toMatchObject([
      { value: "Lo miro" },
      { value: "Sí" },
    ]);
    expect(w.input.history[0]?.replies).toHaveLength(1);
    const kept = history(w.env.store, w.conversation)[0]?.replies ?? [];
    expect(kept.map((r) => !!r.data.template?.label.noModel)).toEqual([false, true]);
  });

  it("D-161 · a field that is empty, in a closed record with nothing else in it or with all of it: the next turn is given the same", async () => {
    const steps = [query(), says("a", "Son {a}", {}, { a: ref("$q[0].importe") }), says("b", "Ya")];
    const none = { f_concepto: null, f_importe: null };
    const [a, b] = [await world(WORLDS[0], steps), await world(none, steps)];
    expect([a.first.status, b.first.status]).toEqual(["done", "done"]);
    expect(a.input).toEqual(b.input);
  });

  // From outside too, what is written with it is only proposed, and the turn goes on.
  it.each<[string, object[]]>([
    [
      "the answer that names what a proposed task says",
      [
        query(),
        task(ref("$q[0].concepto")),
        says("a", "Apuntada {a}", {}, { a: ref("$t.titulo") }),
        says("b", "Eso es todo"),
      ],
    ],
    [
      "a condition on what a proposed task says",
      [
        query(),
        task(ref("$q[0].concepto")),
        says("a", "Sí", { when: fn("eq", ref("$t.titulo"), lit("Cena inventada")) }),
      ],
    ],
    [
      "a field it has or not, named after a proposed change of it",
      [
        { id: "m", op: "call", tool: "entities.query", args: { type: lit("correo") } },
        {
          id: "u",
          op: "call",
          tool: "entities.update",
          args: { id: lit("e_mov1"), values: fn("obj", lit("concepto"), ref("$m[0].asunto")) },
        },
        says("a", "Son {a}", {}, { a: ref("$u.importe") }),
      ],
    ],
  ])("D-158 · %s: the next turn is given the same whatever it holds", async (_, steps) => {
    const [a, b] = [
      await world(WORLDS[0], steps, true, OUTSIDE),
      await world(WORLDS[1], steps, true, OUTSIDE),
    ];
    for (const w of [a, b]) expect([w.first.status, w.first.proposals.length]).toEqual(["done", 1]);
    expect(a.input).toEqual(b.input);
    const open = [
      await world(WORLDS[0], steps, false, OUTSIDE),
      await world(WORLDS[1], steps, false, OUTSIDE),
    ] as const;
    expect(open[0].input).not.toEqual(open[1].input);
  });

  it("D-158 · a proposed task named whole is kept in the conversation as its card alone, without what it says", async () => {
    const steps = [query(), task(ref("$q[0].concepto")), says("a", "{a}", {}, { a: ref("$t") })];
    const w = await world(WORLDS[0], steps, false, OUTSIDE);
    expect(w.first.status).toBe("done");
    const kept = JSON.stringify(history(w.env.store, w.conversation)[0]?.replies);
    expect(kept).toContain(w.first.proposals[0]);
    expect(kept).not.toContain("Cena inventada");
  });

  it("what it decides is done with his «Sí», and then it is there as anything of his", async () => {
    const w = await world(WORLDS[0], [query(), task(lit("Cenar"), { when: dinner })]);
    const { pending } = w.first;
    if (pending?.kind !== "confirm") throw new Error("expected a confirmation");
    const done = await w.agent.confirm(w.first.run, pending.id, "personal");
    expect([done.status, done.error]).toEqual(["done", null]);
    const made = w.env.store.list("t_tarea").find((s) => s.entity.values.f_titulo === "Cenar");
    expect(Object.values(made?.labels ?? {}).some((l) => l.noModel)).toBe(false);
    // With nothing closed, it is his own turn's: done at once (P1).
    const open = await world(WORLDS[0], [query(), task(lit("Cenar"), { when: dinner })], false);
    expect([open.first.status, open.tasks]).toEqual(["done", w.tasks + 1]);
  });

  it("showing him on his screen what is closed asks nothing, since the screen says only that something is open; one thing or another by what it says does", async () => {
    const open = {
      id: "o",
      op: "call",
      tool: "screen.open",
      args: { record: ref("$q[0]") },
    };
    expect((await world(WORLDS[0], [query(), open])).first.pending).toBeNull();
    const w = await world(WORLDS[0], [query(), { ...open, when: dinner }]);
    expect(w.first.pending?.kind).toBe("confirm");
  });

  it("what waits in the Bandeja for it says so, for no model to be told that it waits", async () => {
    const save = { id: "m", op: "call", tool: "memory.save", when: dinner };
    const steps = [query(), { ...save, args: { text: { quote: "recuerda pan" } } }];
    for (const [level, closed] of [
      [true, true],
      [false, undefined],
    ] as const) {
      const w = await world(WORLDS[0], steps, level);
      const [p] = w.env.store.journal.proposals("pending");
      expect([p?.tool, (p?.args as { closed?: true } | undefined)?.closed]).toEqual([
        "memory.save",
        closed,
      ]);
    }
  });

  it("a memory asked for something closed does not keep the next one from being asked", async () => {
    const save = { id: "m", op: "call", tool: "memory.save", args: { text: lit("Va por ahí") } };
    const w = await world(WORLDS[0], [query(), { ...save, when: dinner }]);
    const agent = w.env.agent(fakePlanner([{ version: 1, steps: [save] }]));
    await agent.turn({ text: "recuérdalo", origin: PERSONAL, conversation: w.conversation });
    const waiting = w.env.store.journal.proposals("pending");
    expect(waiting.map((p) => !!(p.args as { closed?: true }).closed).sort()).toEqual([
      false,
      true,
    ]);
  });

  it("with one row closed by a rule, what is done with the rest is done as always: each open row at once, the closed one with his «Sí», and the list told without it", async () => {
    let now = Date.UTC(2026, 9, 20, 9);
    const env = makeEnv([], { now: () => now });
    envs.push(env);
    const user = { actor: "user" } as const;
    const add = (title: string, day = "2026-10-22") =>
      env.store.create(
        "t_tarea",
        { f_titulo: { value: title, label: OWN }, f_fecha: { value: day, label: OWN } },
        user,
      );
    add("Secreta");
    for (let i = 0; i < 5; i++) add(`Tarea ${i}`);
    const filter = [{ field: "f_titulo", op: "is", value: "Secreta" }];
    env.store.setAiRule({ type: "t_tarea", level: "opaque", filter }, "portatil");
    now += 3_600_000;
    const all = {
      id: "q",
      op: "call",
      tool: "entities.query",
      args: { type: lit("tarea"), field: lit("fecha"), equals: lit("2026-10-22") },
    };
    const planner = fakePlanner([
      { version: 1, steps: [all, lists("$q")] },
      {
        version: 1,
        steps: [
          all,
          {
            id: "u",
            op: "call",
            tool: "entities.update",
            each: ref("$q"),
            args: { id: ref("$item.id"), values: fn("obj", lit("hecho"), lit(true)) },
          },
        ],
      },
    ]);
    const agent = env.agent(planner, undefined, { now: () => now });
    const conversation = createConversation(env.store, { now: 1 });
    const turn = (text: string) => agent.turn({ text, origin: PERSONAL, conversation });
    const shown = await turn("¿qué hay el jueves?");
    expect(JSON.stringify(shown.replies)).toContain("Secreta");
    let r = await turn("hechas");
    const told = JSON.stringify(planner.requests[1]?.input);
    expect(told).toContain("Tarea 4");
    expect(told).not.toMatch(/Secreta|\$handle/);
    const done = () =>
      env.store
        .list("t_tarea")
        .filter((s) => s.entity.values.f_hecho === true)
        .map((s) => s.entity.values.f_titulo)
        .sort();
    expect(done()).toEqual(["Tarea 0", "Tarea 1", "Tarea 2", "Tarea 3", "Tarea 4"]);
    if (r.pending?.kind !== "confirm") throw new Error("expected a confirmation");
    r = await agent.confirm(r.run, r.pending.id, "personal");
    expect([r.status, r.error, done()[0]]).toEqual(["done", null, "Secreta"]);
  });

  it.each<[string, object[]]>([
    ["a list of what a filter found", [only, lists("$q")]],
    ["how many it found", [only, says("a", "Hay {a}", {}, { a: fn("count", ref("$q")) })]],
    [
      "a field that was not there",
      [only, says("a", "{a}", {}, { a: ref("$q.concepto") }), says("b", "Ya")],
    ],
    ["a word looked for", [search(), lists("$s")]],
  ])(
    "closed after it answered, %s: the next turn is given the same whatever it held",
    async (_, steps) => {
      const later = async (holds: (typeof WORLDS)[number]) => {
        const w = await world(holds, steps, false);
        w.env.store.setAiAccess("t_mov", "opaque", "portatil");
        const planner = fakePlanner([{ version: 1, steps: [] }]);
        const { conversation } = w;
        await w.env.agent(planner).turn({ text: "vale", origin: PERSONAL, conversation });
        return planner.requests[0]?.input;
      };
      expect(await later(WORLDS[0])).toEqual(await later(WORLDS[1]));
    },
  );

  it("closed after it answered: a turn that went by it is told no more", async () => {
    const env = makeEnv();
    envs.push(env);
    const steps = [query(), says("a", "Sí", { when: dinner })];
    const planner = fakePlanner([{ version: 1, steps }]);
    const agent = env.agent(planner);
    const conversation = createConversation(env.store, { now: 1 });
    const turn = (text: string) => agent.turn({ text, origin: PERSONAL, conversation });
    await turn("¿he cenado?");
    const seen = () =>
      (planner.requests.at(-1)?.input as { history: { replies: object[] }[] } | undefined)
        ?.history[0]?.replies;
    await turn("vale");
    expect(seen()).toHaveLength(1);
    env.store.setAiAccess("t_mov", "opaque", "portatil");
    await turn("vale");
    expect(seen()).toEqual([]);
  });
});
