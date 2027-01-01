// What a step writes is a value its field takes (task 249; AU-52, AU-121, AU-173): what the editor's «Fijo» gives is
// put as the field holds it, a value it does not take fails before anything is asked of the owner, and one the model
// gave is refused and told to it. Collections with generated ids, a scripted model and no store but the tests' own.

import { describe, expect, it } from "vitest";
import { analyst, answer, call, go, lit, obj, plan, scripted } from "./agent.test-util.ts";
import { collection, ids, sketch } from "./automation.test-util.ts";
import { PERMISSION } from "./catalogue.ts";
import { newConnection } from "./connections.ts";
import type { Change, Collections } from "./effects.ts";
import { StepFault } from "./failures.ts";
import { ACTION } from "./format.ts";
import type { ParamValue } from "./paramValue.ts";
import { type Cell, fitted } from "./rows.ts";
import { OWN, policy, start, store } from "./run.test-util.ts";

const next = ids(249);
const tasks = collection(next, ["text", "number", "date", "multiselect", "money", "datetime"]);
const [note, amount, day, tags, price, when] = tasks.fields.map((f) => f.key) as [
  string,
  string,
  string,
  string,
  string,
  string,
];

/** A store that refuses a text in the number and in the day, as the server's does (`Collections.fits`). */
function strict() {
  const st = store([tasks], { [tasks.key]: [{ [note]: "una", [amount]: 1 }] }, ids(250));
  const collections: Collections = {
    ...st,
    fits(change: Change) {
      if (change.kind === "trash") return;
      for (const field of [amount, day]) {
        const v = change.fields[field];
        if (v === undefined || v === null) continue;
        if (field === amount ? typeof v !== "number" : !/^\d{4}-\d\d-\d\d$/.test(String(v)))
          throw new StepFault(`${field}: expected another kind`, {
            code: "value.type",
            detail: { collection: tasks.key, field },
          });
      }
    },
  };
  return { st, collections };
}
const asks = () =>
  policy((c) =>
    c.effect === "write"
      ? { kind: "confirm", rule: "test.ask" }
      : { kind: "allow", rule: "test.allow" },
  );
/** «Crear» of a «Colección» with these fields. */
const creating = (fields: Record<string, ParamValue>, mode = "yes") =>
  sketch(249)
    .step("Inicio", "manual")
    .step("Guardar", "collection", {
      collection: tasks.key,
      [ACTION]: "create",
      [PERMISSION]: mode,
      fields: Object.entries(fields).map(([field, value]) => ({ field, value })),
    })
    .arrow("Inicio", "Guardar");

describe("a value as its field holds it (task 249)", () => {
  it("AU-121 · AU-52 · an empty text leaves a field that is not text empty, one thing chosen is a list of one, a number is an amount, an instant or its figures; anything else stays as it is", () => {
    const shape = {
      key: "c",
      fields: [
        ...tasks.fields,
        { key: "una", type: "relation" as const },
        { key: "varias", type: "relation" as const, many: true as const },
      ],
    };
    const as = (key: string, value: Cell) =>
      fitted(shape, key, { value, label: OWN, derived: false }).value;
    for (const key of [amount, day, tags, price, when, "una", "varias"])
      expect(as(key, ""), key).toBeNull();
    expect(as(note, "")).toBe("");
    expect(as(tags, "o_1")).toEqual(["o_1"]);
    expect(as(tags, ["o_1", "o_2"])).toEqual(["o_1", "o_2"]);
    expect([as("una", "e_1"), as("varias", "e_1")]).toEqual(["e_1", ["e_1"]]);
    expect(as(price, 7.5)).toEqual({ amount: 7.5, currency: "EUR" });
    expect(as(when, Date.UTC(2026, 10, 2, 9, 30))).toBe("2026-11-02T09:30:00.000Z");
    expect(as(note, 7)).toBe("7");
    // What is no value of the field is left for the store's own check, never guessed.
    expect(as(amount, "siete")).toBe("siete");
    expect(as(when, 9e15)).toBe(9e15);
    expect(as("no_esta", "")).toBe("");
  });

  it("AU-121 · a «Colección» that creates with a fixed value left blank, one option and a plain amount saves them as the fields hold them", async () => {
    const st = store([tasks], {}, ids(251));
    const s = creating({ [note]: "", [amount]: "", [day]: "", [tags]: "o_1", [price]: 7 });
    const e = await start(s.build(), s.id("Inicio"), {}, { collections: st });
    expect(e.state).toBe("done");
    expect(st.rows(tasks.key).map((r) => r.json)).toEqual([
      {
        [note]: "",
        [amount]: null,
        [day]: null,
        [tags]: ["o_1"],
        [price]: { amount: 7, currency: "EUR" },
      },
    ]);
  });
});

describe("a text that says the value of its field (IN-39)", () => {
  const shape = {
    key: "c",
    fields: [
      { key: "n", type: "number" as const },
      { key: "d", type: "date" as const },
      { key: "b", type: "checkbox" as const },
      { key: "t", type: "text" as const },
    ],
  };
  const as = (key: string, value: Cell) =>
    fitted(shape, key, { value, label: OWN, derived: false }).value;

  it("IN-39 · a number, a day or a yes said without a doubt is that value, and its label stays", () => {
    expect([as("n", "12,5"), as("n", "1.234,56"), as("n", "-3")]).toEqual([12.5, 1234.56, -3]);
    expect([as("d", "31/12/2026"), as("d", "2026-12-31")]).toEqual(["2026-12-31", "2026-12-31"]);
    expect([as("b", "sí"), as("b", "false")]).toEqual([true, false]);
    expect(as("t", "12,5")).toBe("12,5");
    const outside = { value: "7", label: { ...OWN, instruct: false }, derived: true };
    expect(fitted(shape, "n", outside)).toEqual({ ...outside, value: 7 });
  });

  it("IN-38 · a text of one line goes without the spaces around it, as it is kept: looked for, it is found", () => {
    expect([as("t", " con espacios "), as("t", "  ")]).toEqual(["con espacios", ""]);
  });

  it("IN-39 · one that may be two values, or none, is never guessed: it stays as it came", () => {
    for (const x of ["1.234", "0034611", "12 kWh", "1e5"]) expect(as("n", x), x).toBe(x);
    for (const x of ["31/02/2026", "ayer", "12/2026"]) expect(as("d", x), x).toBe(x);
    expect(as("b", "1")).toBe("1");
  });
});

describe("«Crear o modificar» by an amount (task 249)", () => {
  it("AU-121 · it modifies the row with that amount in that currency, never another one's, and with none it makes one", async () => {
    const st = store(
      [tasks],
      {
        [tasks.key]: [
          { [note]: "alquiler", [price]: { amount: 900, currency: "EUR" } },
          { [note]: "fuera", [price]: { amount: 7, currency: "USD" } },
        ],
      },
      ids(253),
    );
    const notes = () => st.rows(tasks.key).map((r) => r.json[note]);
    const s = sketch(253)
      .step("Inicio", "manual")
      .step("Guardar", "collection", {
        collection: tasks.key,
        [ACTION]: "upsert",
        [PERMISSION]: "yes",
        match: [{ field: price }],
        fields: [
          { field: price, value: 7 },
          { field: note, value: "café" },
        ],
      })
      .arrow("Inicio", "Guardar");
    const save = () => start(s.build(), s.id("Inicio"), {}, { collections: st });
    expect((await save()).state).toBe("done");
    expect(notes()).toEqual(["alquiler", "fuera", "café"]);
    // Again, it is that one.
    expect((await save()).state).toBe("done");
    expect(notes()).toEqual(["alquiler", "fuera", "café"]);
  });
});

describe("a value its field does not take (task 249)", () => {
  it("AU-173 · it fails the step with its field and collection before it is asked of the owner, with «Sí» and with «Preguntar», and nothing is written", async () => {
    for (const mode of ["yes", "ask"]) {
      const { st, collections } = strict();
      const s = creating({ [note]: "x", [amount]: "siete" }, mode);
      const e = await start(
        s.build(),
        s.id("Inicio"),
        {},
        { collections, policy: mode === "ask" ? asks() : policy() },
      );
      expect(e.state, mode).toBe("failed");
      expect(e.error?.failure, mode).toMatchObject({
        code: "value.type",
        detail: { collection: tasks.key, field: amount },
      });
      expect(st.applied, mode).toEqual([]);
    }
    // A test says the same, saving nothing.
    const { st, collections } = strict();
    const s = creating({ [amount]: "siete" });
    const t = await go(s.build(), { collections }, true);
    expect(t.error?.failure).toMatchObject({ code: "value.type", detail: { field: amount } });
    expect(st.applied).toEqual([]);
  });

  it("AU-52 · AU-173 · one the model gave is refused and told to it, which may give another; a fixed one is the owner's and fails the step", async () => {
    const { st, collections } = strict();
    const connection = {
      ...newConnection(tasks.key),
      create: { mode: "ask" as const, limit: 20, fields: [note, day] },
    };
    const make = (id: string, value: string) =>
      call(id, "create", {
        collection: lit(tasks.key),
        fields: obj(lit(note), lit("x"), lit(day), lit(value)),
      });
    const ai = scripted((_, n) =>
      n === 1 ? plan(make("s1", "el jueves")) : plan(make("s1", "2026-11-05"), answer("s2")),
    );
    const one = analyst({}, [connection]);
    const e = await go(one.automation, { collections, ai: ai.port, policy: asks() });
    expect(e.state).toBe("done");
    expect(ai.asked[1]?.rounds).toEqual([{ s1: { refused: "bad-value" } }]);
    expect(e.steps[one.id]?.agent?.units[0]?.lines.map((l) => ("why" in l ? l.why : l.op))).toEqual(
      ["bad-value", "create"],
    );
    // Only the good one waits for his answer.
    expect(st.applied).toEqual([]);

    const fixed = analyst({}, [
      {
        ...connection,
        create: { ...connection.create, fields: [note], fixed: { [day]: "el jueves" } },
      },
    ]);
    const again = scripted(() =>
      plan(
        call("s1", "create", { collection: lit(tasks.key), fields: obj(lit(note), lit("x")) }),
        answer("s2"),
      ),
    );
    const f = await go(fixed.automation, { collections, ai: again.port, policy: asks() });
    expect(f.state).toBe("failed");
    expect(f.error?.failure).toMatchObject({ code: "value.type", detail: { field: day } });
    expect(again.asked).toHaveLength(1);
  });
});

describe("an «Agente» with every field fixed (task 249)", () => {
  it("AU-52 · it creates and modifies without giving a field: the row has the owner's values; where a field is the model's to give, a call without them is refused", async () => {
    const st = store([tasks], { [tasks.key]: [{ [note]: "una", [amount]: 1 }] }, ids(252));
    const row = st.rows(tasks.key)[0]?.origin.id as string;
    const cell = {
      mode: "yes" as const,
      limit: 20,
      fields: [],
      fixed: { [note]: "", [amount]: 7 },
    };
    const { automation, id } = analyst({}, [
      { ...newConnection(tasks.key), create: cell, update: cell },
    ]);
    const ai = scripted((_, n) =>
      n === 1
        ? plan(call("s1", "find", { collection: lit(tasks.key) }))
        : plan(
            call("s1", "create", { collection: lit(tasks.key) }),
            call("s2", "update", { collection: lit(tasks.key), id: lit(row) }),
            answer("s3"),
          ),
    );
    const e = await go(automation, { collections: st, ai: ai.port });
    expect(e.state).toBe("done");
    expect(st.rows(tasks.key).map((r) => r.json)).toEqual([
      { [note]: "", [amount]: 7 },
      { [note]: "", [amount]: 7 },
    ]);
    expect(e.steps[id]?.agent?.units[0]?.lines.map((l) => ("why" in l ? l.why : l.op))).toEqual([
      "find",
      "create",
      "update",
    ]);

    const open = analyst({}, [
      { ...newConnection(tasks.key), create: { mode: "yes", limit: 20, fields: [note] } },
    ]);
    const bare = scripted((_, n) =>
      n === 1 ? plan(call("s1", "create", { collection: lit(tasks.key) })) : plan(answer("s1")),
    );
    const f = await go(open.automation, { collections: st, ai: bare.port });
    expect(f.state).toBe("done");
    expect(bare.asked[1]?.rounds).toEqual([{ s1: { refused: "bad-request" } }]);
    // Also where the cell has a fixed field besides: the row would go without what the model was to say.
    const mixed = analyst({}, [
      {
        ...newConnection(tasks.key),
        create: { mode: "yes", limit: 20, fields: [note], fixed: { [amount]: 7 } },
      },
    ]);
    const some = scripted((_, n) =>
      n === 1 ? plan(call("s1", "create", { collection: lit(tasks.key) })) : plan(answer("s1")),
    );
    await go(mixed.automation, { collections: st, ai: some.port });
    expect(some.asked[1]?.rounds).toEqual([{ s1: { refused: "bad-request" } }]);
    expect(st.rows(tasks.key)).toHaveLength(2);
  });
});
