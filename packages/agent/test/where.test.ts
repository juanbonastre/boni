/**
 * A filter as models write it (`where`, D-156): the many ways to say that a done box is not ticked, or that a day is one
 * of the next, all keep the same rows; one that cannot be told is said before the plan runs, never a quiet zero.
 */
import { afterEach, describe, expect, it } from "vitest";
import { callFn } from "../src/fns.ts";
import { fakePlanner } from "../src/providers.ts";
import type { ToolError } from "../src/toolError.ts";
import { readStore } from "../src/tools.ts";
import { leaf } from "../src/values.ts";
import { filterRules } from "../src/where.ts";
import { type Env, makeEnv, OWN, PERSONAL } from "./fixture.ts";

let env: Env;
afterEach(() => env.close());

const lit = (v: unknown) => ({ lit: v });
const ref = (r: string) => ({ ref: r });

const rules = (where: unknown, type = "tarea") => filterRules(readStore(env.store), type, where);
const refusal = (where: unknown, type = "tarea") => {
  try {
    return rules(where, type);
  } catch (e) {
    return (e as ToolError).code;
  }
};

describe("a filter as a model writes it (D-156)", () => {
  it("D-156 · a done box not ticked, however it is said, is the one rule «unchecked», and ticked, «checked»", () => {
    env = makeEnv();
    for (const no of [
      "unchecked",
      "false",
      false,
      null,
      "empty",
      { unchecked: true },
      { unchecked: null },
      { checked: false },
      { is: false },
      { is: "unchecked" },
      { is_not: true },
      { empty: true },
      { op: "unchecked" },
      { op: "is", value: false },
      { checked: "false" },
      { op: "checked", value: "false" },
      { unchecked: "unchecked" },
    ])
      expect([no, rules({ hecho: no })]).toEqual([no, [{ field: "f_hecho", op: "unchecked" }]]);
    for (const yes of [
      "checked",
      true,
      { checked: true },
      { unchecked: false },
      { is_not: false },
      { op: "checked" },
      { not_empty: true },
      { unchecked: "false" },
      { op: "unchecked", value: false },
    ])
      expect([yes, rules({ hecho: yes })]).toEqual([yes, [{ field: "f_hecho", op: "checked" }]]);
  });

  it("D-156 · what says neither, or no day or figure, is refused: it never finds nothing in silence", () => {
    env = makeEnv();
    for (const odd of [
      "sí",
      "pendiente",
      0,
      { contains: "no" },
      { gt: 1 },
      { is: [false] },
      { checked: "no" },
    ])
      expect([odd, refusal({ hecho: odd })]).toEqual([odd, "bad-value"]);
    expect(refusal({ fecha: "octubre" })).toBe("bad-value");
    expect(refusal({ fecha: { is_not: "mañana" } })).toBe("bad-value");
    expect(refusal({ importe: "mucho" }, "movimiento")).toBe("bad-value");
    for (const odd of ["2026-10-05/2026-10-01", "2026-10-20 o así", { contains: "octubre" }])
      expect([odd, refusal({ fecha: odd })]).toEqual([odd, "bad-value"]);
    expect(refusal({ fecha: { op: "soon" } })).toBe("unknown-op");
    expect(refusal({ titulo: { checked: true } })).toBe("bad-value");
  });

  it("D-156 · an op without a value, and days by their name, are read in the forms models give them", () => {
    env = makeEnv();
    const day = (value: string) => [{ field: "f_fecha", op: "is", value }];
    for (const name of ["next_7_days", "last_7_days", "today", "2026-10"]) {
      expect(rules({ fecha: name })).toEqual(day(name));
      expect(rules({ fecha: { op: name } })).toEqual(day(name));
      expect(rules({ fecha: { [name]: true } })).toEqual(day(name));
    }
    const empty = [{ field: "f_fecha", op: "empty" }];
    for (const none of ["empty", null, { empty: true }, { op: "empty" }, { is: null }])
      expect([none, rules({ fecha: none })]).toEqual([none, empty]);
    expect(rules({ fecha: { is_not: null } })).toEqual([{ field: "f_fecha", op: "not_empty" }]);
    expect(rules({ fecha: { op: "after", value: "2026-10-01" } })).toEqual([
      { field: "f_fecha", op: "after", value: "2026-10-01" },
    ]);
    // A text may be that very word: alone it is looked for, and as an op it is one.
    expect(rules({ titulo: "empty" })).toEqual([
      { field: "f_titulo", op: "contains", value: "empty" },
    ]);
    expect(rules({ titulo: { op: "empty" } })).toEqual([{ field: "f_titulo", op: "empty" }]);
    // An amount with its currency is one of a column of money, not of one of figures.
    expect(refusal({ importe: "42.50 EUR" }, "movimiento")).toBe("bad-value");
    expect(rules({ importe: " 7" }, "movimiento")).toHaveLength(1);
    expect(rules({ importe: 42.5 }, "movimiento")).toEqual([
      { field: "f_importe", op: "is", value: 42.5 },
    ]);
  });

  it("D-156 · «¿cuántas tareas tengo pendientes?» counts one nobody has touched and one unticked, by where and by equals", async () => {
    env = makeEnv();
    const task = (id: string, done: boolean) =>
      env.store.create(
        "t_tarea",
        { f_titulo: { value: id, label: OWN }, f_hecho: { value: done, label: OWN } },
        { actor: "user" },
        id,
      );
    task("e_done", true);
    task("e_undone", false);
    const count = (id: string, args: object) => ({
      id,
      op: "call",
      tool: "entities.aggregate",
      args: { type: lit("tarea"), op: lit("count"), ...args },
    });
    const calls = [
      count("a", { where: lit({ hecho: "unchecked" }) }),
      count("b", { where: lit({ hecho: false }) }),
      count("c", { where: lit({ hecho: { op: "unchecked" } }) }),
      count("d", { field: lit("hecho"), equals: lit("unchecked") }),
      count("e", { field: lit("hecho"), equals: lit(null) }),
      count("f", { where: lit({ hecho: { checked: true } }) }),
    ];
    const planner = fakePlanner([
      {
        version: 1,
        steps: [
          ...calls,
          ...calls.map((c) => ({
            id: `r${c.id}`,
            op: "reply",
            component: "number",
            data: { value: ref(`$${c.id}`), caption: lit("tareas") },
          })),
        ],
      },
    ]);
    const res = await env
      .agent(planner)
      .turn({ text: "¿cuántas tareas tengo pendientes?", origin: PERSONAL });
    expect([res.status, res.error]).toEqual(["done", null]);
    expect(res.replies.map((x) => (x.data.value as { value: unknown }).value)).toEqual([
      2, 2, 2, 2, 2, 1,
    ]);
  });

  it("D-156 · a day by «equals» is that day too, by its name, and what is no day is refused", async () => {
    env = makeEnv();
    const count = async (equals: string) => {
      const planner = fakePlanner([
        {
          version: 1,
          steps: [
            {
              id: "s1",
              op: "call",
              tool: "entities.aggregate",
              args: {
                type: lit("tarea"),
                op: lit("count"),
                field: lit("fecha"),
                equals: lit(equals),
              },
            },
            {
              id: "r1",
              op: "reply",
              component: "number",
              data: { value: ref("$s1"), caption: lit("tareas") },
            },
          ],
        },
      ]);
      const res = await env.agent(planner).turn({ text: "¿cuántas?", origin: PERSONAL });
      return res.error ?? (res.replies[0]?.data.value as { value: unknown } | undefined)?.value;
    };
    // The fixture's own task is of 2026-10-21.
    expect(await count("2026-10-21")).toBe(1);
    expect(await count("2026-10-22")).toBe(0);
    expect(await count("2026-10")).toBe(1);
    expect(await count("octubre")).toBe("tool-bad-value");
  });

  it("D-156 · a filter on a field the same plan adds is not refused before it runs", async () => {
    env = makeEnv();
    const planner = fakePlanner([
      {
        version: 1,
        steps: [
          {
            id: "f",
            op: "call",
            tool: "schema.add_field",
            args: {
              type: lit("tarea"),
              key: lit("urgente"),
              name: lit("Urgente"),
              kind: lit("checkbox"),
            },
          },
          {
            id: "s1",
            op: "call",
            tool: "entities.aggregate",
            args: {
              type: lit("tarea"),
              op: lit("count"),
              where: lit({ urgente: { unchecked: true } }),
            },
          },
          {
            id: "r1",
            op: "reply",
            component: "number",
            data: { value: ref("$s1"), caption: lit("tareas") },
          },
        ],
      },
    ]);
    const res = await env
      .agent(planner)
      .turn({ text: "añade «Urgente» a las tareas y cuéntalas", origin: PERSONAL });
    expect(planner.requests).toHaveLength(1);
    expect(res.error).toBeNull();
  });

  it("D-156 · a filter that cannot be read is told to the planner before anything runs, and it plans again", async () => {
    env = makeEnv();
    const plan = (where: unknown) => ({
      version: 1,
      steps: [
        {
          id: "s1",
          op: "call",
          tool: "entities.aggregate",
          args: { type: lit("tarea"), op: lit("count"), where: lit(where) },
        },
        {
          id: "r1",
          op: "reply",
          component: "number",
          data: { value: ref("$s1"), caption: lit("tareas") },
        },
      ],
    });
    const planner = fakePlanner([
      plan({ hecho: "pendiente" }),
      plan({ hecho: { unchecked: true } }),
    ]);
    const res = await env.agent(planner).turn({ text: "¿cuántas pendientes?", origin: PERSONAL });
    expect([res.status, res.error]).toEqual(["done", null]);
    expect(planner.requests).toHaveLength(2);
    expect(JSON.stringify(planner.requests[1]?.input)).toContain("steps[0].where: bad-value");
  });
});

it("D-156 · a count asked by its «value» is the count, and days are counted from the word «today» too", async () => {
  env = makeEnv();
  const planner = fakePlanner([
    {
      version: 1,
      steps: [
        {
          id: "s1",
          op: "call",
          tool: "entities.aggregate",
          args: { type: lit("tarea"), op: lit("count") },
        },
        {
          id: "r1",
          op: "reply",
          component: "number",
          data: { value: ref("$s1.value"), caption: lit("tareas") },
        },
      ],
    },
  ]);
  const res = await env.agent(planner).turn({ text: "¿cuántas tareas tengo?", origin: PERSONAL });
  expect([res.status, res.error]).toEqual(["done", null]);
  expect(res.replies[0]?.data.value).toMatchObject({ value: 1 });
  const from = (day: string) =>
    callFn("add_days", [leaf(day, OWN), leaf(7, OWN)], "2026-10-20") as { value: unknown };
  expect(from("today").value).toBe("2026-10-27");
  expect(() => from("tomorrow")).toThrow("not-a-date");
});

describe("a new collection and its first row, in one plan (D-156)", () => {
  it.each(["$s1", "$s1.id", "$s1.key"])("D-156 · %s is the collection just made", async (made) => {
    env = makeEnv();
    const planner = fakePlanner([
      {
        version: 1,
        steps: [
          {
            id: "s1",
            op: "call",
            tool: "schema.create_type",
            args: {
              name: lit("Libros"),
              about: lit("Los libros que leo"),
              columns: lit("Autor: text"),
            },
          },
          {
            id: "s2",
            op: "call",
            tool: "entities.create",
            args: {
              type: ref(made),
              values: { fn: "obj", args: [lit("titulo"), { quote: "Fortunata" }] },
            },
          },
        ],
      },
    ]);
    const agent = env.agent(planner);
    const asked = await agent.turn({
      text: "Crea una colección Libros y añade Fortunata",
      origin: PERSONAL,
    });
    const res = await agent.confirm(asked.run, String(asked.pending?.id), "personal");
    expect([res.status, res.error]).toEqual(["done", null]);
    const type = Object.values(env.store.schema().types).find((t) => t.key === "libros");
    const rows = env.store.list(type?.id as string);
    expect(rows.map((r) => r.entity.values[type?.titleField as string])).toEqual(["Fortunata"]);
  });

  it("D-156 · any other part of it is still refused, and a text that looks like one stays a text", async () => {
    env = makeEnv();
    const { validatePlan } = await import("../src/plan.ts");
    const catalog = {
      args: (tool: string) =>
        tool === "make"
          ? { names: ["name"], required: [], goesBy: ["id"] }
          : { names: ["type"], required: [] },
    };
    const got = validatePlan(
      {
        version: 1,
        steps: [
          { id: "s1", op: "call", tool: "make", args: {} },
          { id: "s2", op: "call", tool: "use", args: { type: ref("$s1.name") } },
          { id: "s3", op: "call", tool: "use", args: { type: lit("$s1.id") } },
          {
            id: "s4",
            op: "call",
            tool: "use",
            args: { type: { fn: "list", args: [ref("$s1.id")] } },
          },
        ],
      },
      catalog,
      "",
    );
    expect(got.ok && got.plan.steps.slice(1).map((s) => (s.op === "call" ? s.args : null))).toEqual(
      [
        { type: ref("$s1.name") },
        { type: lit("$s1.id") },
        { type: { fn: "list", args: [ref("$s1")] } },
      ],
    );
  });
});
