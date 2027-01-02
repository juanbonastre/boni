/**
 * A count or a sum by a field (D-192): the two lists a chart draws, computed by the code. Each kind of field in its
 * order, what has nothing in it, and, over thousands of records, only the groups a chart can hold, saying how many are left.
 */
import type { FieldDef } from "@boni/entities";
import { afterEach, describe, expect, it } from "vitest";
import type { ToolError } from "../src/toolError.ts";
import { coreTools, readStore } from "../src/tools.ts";
import { deepLabel, leaf, plain, type Val } from "../src/values.ts";
import { type Env, makeEnv, OWN } from "./fixture.ts";

let env: Env;
afterEach(() => env.close());

const field = (
  id: string,
  key: string,
  type: FieldDef["type"],
  extra: Partial<FieldDef> = {},
): FieldDef => ({ id, key, name: key, type, label: OWN, ...extra });

function setUp() {
  env = makeEnv();
  const options = ["Alta", "Media", "Baja"].map((name) => ({ id: `o_${name}`, name, label: OWN }));
  env.store.applySchema(
    {
      op: "create_type",
      type: {
        id: "t_cosa",
        key: "cosa",
        name: "cosa",
        fields: [
          field("f_nombre", "nombre", "text"),
          field("f_grado", "grado", "select", { options }),
          field("f_marcas", "marcas", "multiselect", { options }),
          field("f_lista", "lista", "checkbox"),
          field("f_dia", "dia", "date"),
          field("f_quien", "quien", "relation", {
            relation: { target: "t_contacto", many: false },
          }),
          field("f_dias", "dias", "dates"),
          field("f_peso", "peso", "number"),
        ],
        titleField: "f_nombre",
        sensitivity: "personal",
        schemaVersion: 1,
        label: OWN,
      },
    },
    { actor: "import" },
  );
}
const add = (values: Record<string, unknown>) =>
  env.store.create(
    "t_cosa",
    Object.fromEntries(
      Object.entries({ nombre: "algo", ...values }).map(([k, value]) => [
        `f_${k}`,
        { value: value as never, label: OWN },
      ]),
    ),
    { actor: "user" },
  );
const tool = coreTools().get("entities.aggregate");
const run = (args: Record<string, unknown>) =>
  tool?.run(
    { read: undefined, store: readStore(env.store), zone: "Europe/Madrid" } as never,
    Object.fromEntries(
      Object.entries({ type: "cosa", op: "count", ...args }).map(([k, v]) => [
        k,
        leaf(v as never, OWN),
      ]),
    ) as never,
    undefined as never,
  ) as Val;
const by = (args: Record<string, unknown>) => plain(run(args));
const refusal = (args: Record<string, unknown>) => {
  try {
    return by(args);
  } catch (e) {
    return (e as ToolError).code;
  }
};

describe("a count or a sum by a field (D-192)", () => {
  it("D-192 · by an option goes in the options' order, with what has none at the end", () => {
    setUp();
    for (const grado of ["o_Baja", undefined, "o_Baja", "o_Alta", "o_Baja"])
      add(grado ? { grado, peso: 1.1 } : { peso: 0.2 });
    expect(by({ by: "grado" })).toEqual({
      labels: ["Alta", "Baja", "—"],
      values: [1, 3, 1],
      total: 5,
    });
    expect(by({ by: "grado", op: "sum", of: "peso" })).toEqual({
      labels: ["Alta", "Baja", "—"],
      values: [1.1, 3.3, 0.2],
      total: 4.6,
    });
    expect(by({ by: "grado", where: { grado: "Baja" } })).toEqual({
      labels: ["Baja"],
      values: [3],
      total: 3,
    });
  });

  it("D-192 · one with two marks counts in both, and once in the total", () => {
    setUp();
    add({ marcas: ["o_Alta", "o_Baja"] });
    add({ marcas: ["o_Baja"] });
    add({ marcas: [] });
    expect(by({ by: "marcas" })).toEqual({
      labels: ["Alta", "Baja", "—"],
      values: [1, 2, 1],
      total: 3,
    });
  });

  it("D-192 · a box never touched is one not ticked", () => {
    setUp();
    add({ lista: true });
    add({ lista: false });
    add({});
    expect(by({ by: "lista" })).toEqual({ labels: [false, true], values: [2, 1], total: 3 });
  });

  it("D-192 · a date goes by its month, its week or its day, in order, and one with no day last", () => {
    setUp();
    // A Thursday, the Sunday of that week, the Monday after and the next year's first day.
    for (const dia of ["2026-10-04", "2027-01-01", "2026-10-01", "2026-10-05"]) add({ dia });
    add({});
    const labels = (every?: string) =>
      (by({ by: "dia", ...(every ? { every } : {}) }) as { labels: unknown }).labels;
    expect(labels()).toEqual(["2026-10", "2027-01", "—"]);
    expect(labels("week")).toEqual(["2026-09-28", "2026-10-05", "2026-12-28", "—"]);
    expect(labels("day")).toEqual(["2026-10-01", "2026-10-04", "2026-10-05", "2027-01-01", "—"]);
    expect(refusal({ by: "dia", every: "year" })).toBe("bad-option");
    // One of several days counts once in each month that it has.
    add({ dias: ["2026-10-01", "2026-10-02", "2026-11-01"] });
    expect(by({ by: "dias" })).toEqual({
      labels: ["2026-10", "2026-11", "—"],
      values: [1, 1, 5],
      total: 6,
    });
  });

  it("D-192 · a linked record goes by its title, and one deleted since counts as none", () => {
    setUp();
    add({ quien: env.ids.ana });
    add({ quien: env.ids.ana });
    add({});
    expect(by({ by: "quien" })).toEqual({ labels: ["Ana Ejemplo", "—"], values: [2, 1], total: 3 });
    env.store.remove(env.ids.ana as string, { actor: "user" });
    expect(by({ by: "quien" })).toEqual({ labels: ["—"], values: [3], total: 3 });
  });

  it("D-192 · of more groups than a chart holds, the biggest, and it says how many are left out", () => {
    setUp();
    for (let i = 0; i < 50; i++) for (let n = 0; n <= i % 2; n++) add({ nombre: `cosa ${i}` });
    const r = by({ by: "nombre" }) as { labels: string[]; values: number[] };
    expect(r).toMatchObject({ total: 75, left_out: 10 });
    expect(r.labels).toHaveLength(40);
    expect(r.values.slice(0, 26)).toEqual([...Array(25).fill(2), 1]);
  });

  it("D-192 · a field that is not there is refused, and nothing at all is no group", () => {
    setUp();
    expect(refusal({ by: "color" })).toBe("unknown-field");
    expect(by({ by: "grado" })).toEqual({ labels: [], values: [], total: 0 });
  });

  it("D-192 · every figure goes by all that was read: one closed value closes them all", () => {
    setUp();
    add({ grado: "o_Alta" });
    env.store.create(
      "t_cosa",
      {
        f_nombre: { value: "algo", label: OWN },
        f_grado: { value: "o_Baja", label: { ...OWN, noModel: true } },
      },
      { actor: "user" },
    );
    const r = run({ by: "grado" }) as { fields: Record<string, Val & { items?: Val[] }> };
    for (const part of [...(r.fields.labels?.items ?? []), ...(r.fields.values?.items ?? [])])
      expect(deepLabel(part).noModel).toBe(true);
    expect(deepLabel(r.fields.total as Val).noModel).toBe(true);
    // Of a closed linked record, that it has no title is something of it as well.
    for (const titled of [true, false]) {
      const values: Parameters<typeof env.store.create>[1] = titled
        ? { f_nombre: { value: "Ana", label: OWN } }
        : {};
      env.close();
      setUp();
      const to = env.store.create("t_contacto", { ...values }, { actor: "user" }).entity.id;
      env.store.setAiAccess("t_contacto", "opaque", "portatil");
      add({ quien: to });
      expect(deepLabel(run({ by: "quien" })).noModel).toBe(true);
    }
  });
});
