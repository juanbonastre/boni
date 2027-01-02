import { type FieldDef, label, type TypeDef } from "@boni/entities";
import { describe, expect, it } from "vitest";
import { blockDateField, blockRows, catalogueData, computeBlock } from "./blockData.ts";
import {
  applies,
  CATALOGUE,
  type CatalogueData,
  catalogueErrors,
  catalogueForAI,
  fitAfter,
  NOT_CHOSEN,
  newBlock,
  notChosen,
  optionsOf,
  overFirst,
  PLACE_SETTINGS,
  type Setting,
} from "./catalogue.ts";
import { REST } from "./chart.ts";
import { type DataBlock, pageErrors } from "./page.ts";
import { randomBlock, randomPage, randomUser, rng } from "./randomPage.test-util.ts";

/** A block just made, with its first collection chosen in its panel. */
const over = (b: object, collection: string, data: CatalogueData) =>
  overFirst({ ...b, collection }, data);

const DATA: CatalogueData = {
  collections: [
    {
      id: "t_mov",
      name: "Movimientos",
      fields: [
        { id: "f_importe", name: "Importe", type: "money" },
        {
          id: "f_cat",
          name: "Categoría",
          type: "select",
          options: [
            { id: "o_cafe", name: "Café" },
            { id: "o_fuera", name: "Comer fuera" },
          ],
        },
        { id: "f_fecha", name: "Fecha", type: "date" },
      ],
    },
    { id: "t_ideas", name: "Ideas", fields: [{ id: "f_titulo", name: "Título", type: "text" }] },
  ],
  pages: [
    { value: "p_registro", label: "Registro" },
    { value: "p_notas", label: "Notas" },
  ],
};
const graph = (extra: Record<string, unknown> = {}) => ({
  id: "g",
  type: "graph",
  title: "Café por mes",
  shape: "bar",
  collection: "t_mov",
  groupBy: "@month",
  measure: "sum",
  field: "f_importe",
  period: "12m",
  ...extra,
});

describe("the block catalogue (one list for the panel, the checks and the AI)", () => {
  it("has a kind per type and every choice has something to choose", () => {
    expect(new Set(CATALOGUE.map((k) => k.type)).size).toBe(CATALOGUE.length);
    for (const k of CATALOGUE)
      for (const s of k.settings)
        if (s.type === "choice") expect(s.options, `${k.type}.${s.key}`).toBeDefined();
  });

  it("accepts a block whose settings are among what the data offers", () => {
    expect(catalogueErrors(graph(), DATA)).toEqual([]);
    expect(catalogueErrors(graph({ filterField: "f_cat", filterValue: "o_cafe" }), DATA)).toEqual(
      [],
    );
  });

  it("refuses values that are not in the data instead of putting another (session 0)", () => {
    // «Agrupar por fecha»: there is no field "fecha"; the time is @day|@week|@month.
    expect(catalogueErrors(graph({ groupBy: "fecha" }), DATA)).toEqual([
      { block: "g", key: "groupBy", code: "not-in-data", value: "fecha" },
    ]);
    // A filter written by hand ("bebida/cafe") is not one of the field's options.
    expect(
      catalogueErrors(graph({ filterField: "f_cat", filterValue: "bebida/cafe" }), DATA)[0],
    ).toMatchObject({ key: "filterValue", code: "bad" });
    expect(
      catalogueErrors(graph({ filterField: "f_cat", filterValue: "o_te" }), DATA)[0],
    ).toMatchObject({ key: "filterValue", code: "not-in-data" });
    expect(catalogueErrors(graph({ color: "#3b82f6" }), DATA)[0]).toMatchObject({
      key: "color",
      code: "bad",
    });
    expect(catalogueErrors(graph({ color: "blue" }), DATA)).toEqual([]);
  });

  it("is closed: unknown keys, settings that do not apply, wrong types, missing ones", () => {
    expect(catalogueErrors(graph({ sql: "select 1" }), DATA)[0]).toMatchObject({
      key: "sql",
      code: "not-allowed",
    });
    expect(catalogueErrors(graph({ measure: "count" }), DATA)[0]).toMatchObject({
      key: "field",
      code: "not-allowed",
    });
    expect(catalogueErrors(graph({ filterValue: "o_cafe" }), DATA)[0]).toMatchObject({
      key: "filterValue",
      code: "not-allowed",
    });
    expect(catalogueErrors(graph({ bg: "sí" }), DATA)[0]).toMatchObject({ key: "bg", code: "bad" });
    expect(catalogueErrors(graph({ title: " " }), DATA)[0]).toMatchObject({
      key: "title",
      code: "missing",
    });
    const { period: _p, ...noPeriod } = graph();
    expect(catalogueErrors(noPeriod, DATA)[0]).toMatchObject({ key: "period", code: "missing" });
    expect(catalogueErrors(graph({ period: "forever" }))[0]).toMatchObject({
      key: "period",
      code: "bad",
    });
  });

  it("offers time and periods only for a collection with a date field", () => {
    const { field: _f, ...b } = graph({ collection: "t_ideas", measure: "count", period: "month" });
    const codes = catalogueErrors(b, DATA).map((p) => `${p.key}:${p.code}`);
    expect(codes).toEqual(["groupBy:not-in-data", "period:not-in-data"]);
    const s = CATALOGUE.find((k) => k.type === "graph")?.settings.find((x) => x.key === "period");
    expect(optionsOf(s!, b, DATA).map((o) => o.value)).toEqual(["all"]);
  });

  it("tells the AI every setting the panel has, sizes too, and the data's real values", () => {
    const text = catalogueForAI(DATA);
    for (const k of CATALOGUE) {
      expect(text).toContain(`${k.type}: `);
      for (const s of k.settings) expect(text).toContain(`${s.key}: `);
    }
    for (const s of PLACE_SETTINGS) expect(text).toContain(`${s.key}: `);
    expect(text).toContain("o_cafe=Café");
    expect(text).toContain("p_registro=Registro");
    expect(text).toContain("@day|@week|@month");
  });

  it("fits the settings after the one the user changed (another collection, other fields)", () => {
    const b = graph({ filterField: "f_cat", filterValue: "o_cafe" });
    const moved = fitAfter({ ...b, collection: "t_ideas" }, "collection", DATA);
    expect(moved).toMatchObject({ collection: "t_ideas", measure: "count", period: "all" });
    // Nothing there to group by: said as not chosen, which a page may keep (task 384).
    expect(moved).toMatchObject({ groupBy: NOT_CHOSEN });
    expect(moved).not.toHaveProperty("field");
    expect(moved).not.toHaveProperty("filterField");
    expect(catalogueErrors(moved, DATA).map((p) => p.key)).toEqual(["groupBy"]);
    // Only what comes after: the title before it is never touched.
    const counted = fitAfter({ ...b, measure: "count" }, "measure", DATA);
    expect(counted).not.toHaveProperty("field");
    expect(counted.title).toBe(b.title);
    expect(fitAfter({ ...b, measure: "avg" }, "measure", DATA).field).toBe("f_importe");
  });

  it("adds a new block that is already valid", () => {
    for (const k of CATALOGUE) {
      const b = newBlock(k.type, "n", DATA) as object;
      expect(catalogueErrors(notChosen(b) ? over(b, "t_mov", DATA) : b, DATA), k.type).toEqual([]);
    }
  });

  it("D-138 · a new number, bar list or chart has no collection chosen, and its page can be saved, also over one with no date nor list", () => {
    // First by the alphabet, and with nothing to group by nor place in time.
    const files = {
      id: "t_archivos",
      name: "Archivos",
      fields: [{ id: "f_nombre", name: "Nombre", type: "text" as const }],
    };
    const data: CatalogueData = { ...DATA, collections: [files, ...DATA.collections] };
    const kept = (b: unknown) => pageErrors({ version: 1, blocks: [b] });
    for (const type of ["number", "bars", "graph"]) {
      const b = newBlock(type, "n", data) as object;
      expect(notChosen(b), type).toBe("collection");
      expect(kept(b), type).toEqual([]);
      // Naming it, or any other setting, chooses none.
      for (const key of ["title", "bg"]) expect(fitAfter({ ...b }, key, data), type).toEqual(b);
      const none = over(b, "t_archivos", data);
      expect(kept(none), type).toEqual([]);
      expect(notChosen(none), type).toBe(type === "number" ? null : "groupBy");
      // From there to one that has them, it is as if it had been the first.
      const then = fitAfter({ ...none, collection: "t_mov" }, "collection", data);
      expect(catalogueErrors(then, data), type).toEqual([]);
    }
    expect(over(newBlock("graph", "n", data) as object, "t_mov", data)).toMatchObject({
      groupBy: "@month",
      period: "12m",
    });
    // A control goes over the first that has a list; with none anywhere, its page is saved all the same.
    expect(newBlock("control", "n", data)).toMatchObject({ collection: "t_mov", field: "f_cat" });
    for (const collections of [[files], []])
      expect(kept(newBlock("control", "n", { collections }))).toEqual([]);
  });

  it("a collection's roles come first (D-20): its day places the rows, a new block sums its amount, the bars go by its category", () => {
    const fields = [
      { id: "f_pago", name: "Pagado el", type: "date" as const },
      { id: "f_dia", name: "Día", type: "date" as const },
      { id: "f_unidades", name: "Unidades", type: "number" as const },
      { id: "f_importe", name: "Importe", type: "money" as const },
      { id: "f_tipo", name: "Tipo", type: "select" as const, options: [{ id: "o_a", name: "A" }] },
      {
        id: "f_cat",
        name: "Categoría",
        type: "select" as const,
        options: [{ id: "o_b", name: "B" }],
      },
    ];
    const plain: CatalogueData = {
      collections: [{ id: "t_gasto", name: "Gastos del viaje", fields }],
    };
    const roles = { date: "f_dia", amount: "f_importe", category: "f_cat" };
    const withRoles: CatalogueData = {
      collections: [{ id: "t_gasto", name: "Gastos del viaje", fields, roles }],
    };
    const setting = (type: string, key: string) =>
      CATALOGUE.find((k) => k.type === type)?.settings.find((s) => s.key === key) as Setting;
    const values = (data: CatalogueData, type: string, key: string) =>
      optionsOf(setting(type, key), { type, collection: "t_gasto" }, data).map((o) => o.value);
    // The panel's lists: the role's field first, the rest as they come.
    expect(values(plain, "number", "field")).toEqual(["f_unidades", "f_importe"]);
    expect(values(withRoles, "number", "field")).toEqual(["f_importe", "f_unidades"]);
    expect(values(plain, "number", "date")).toEqual(["f_pago", "f_dia"]);
    expect(values(withRoles, "number", "date")).toEqual(["f_dia", "f_pago"]);
    expect(values(plain, "bars", "groupBy")).toEqual(["f_tipo", "f_cat"]);
    expect(values(withRoles, "bars", "groupBy")).toEqual(["f_cat", "f_tipo"]);
    expect(values(withRoles, "graph", "groupBy").slice(-2)).toEqual(["f_cat", "f_tipo"]);
    expect(String(values(withRoles, "graph", "groupBy")[0]).startsWith("@")).toBe(true);
    // A new block: without roles it counts rows; with them it sums the amount, and a bar list goes by the category.
    const first = (type: string, data: CatalogueData) =>
      over(newBlock(type, "n", data) as object, "t_gasto", data);
    expect(first("number", plain)).toMatchObject({ measure: "count" });
    expect(first("number", plain).field).toBeUndefined();
    expect(first("number", withRoles)).toMatchObject({
      measure: "sum",
      field: "f_importe",
    });
    expect(first("bars", withRoles)).toMatchObject({ groupBy: "f_cat", measure: "sum" });
    expect(first("graph", withRoles)).toMatchObject({
      groupBy: "@month",
      field: "f_importe",
    });
    for (const k of ["number", "bars", "graph"])
      expect(catalogueErrors(first(k, withRoles), withRoles), k).toEqual([]);
    // The day that places the rows: the block's own, else the role's (her mother's when inherited), else the first.
    const l = label("user", "personal", []);
    const def: TypeDef = {
      id: "t_gasto",
      key: "gasto",
      name: "Gastos del viaje",
      fields: fields.map(
        (f): FieldDef => ({
          id: f.id,
          key: f.id.slice(2),
          name: f.name,
          type: f.type,
          label: l,
          ...(f.options ? { options: f.options.map((o) => ({ ...o, label: l })) } : {}),
        }),
      ),
      titleField: "f_pago",
      sensitivity: "personal",
      schemaVersion: 1,
      label: l,
    };
    const block = { id: "b", type: "number", collection: "t_gasto" } as DataBlock;
    expect(blockDateField(block, def)).toBe("f_pago");
    expect(blockDateField(block, { ...def, roles: { date: "f_dia" } })).toBe("f_dia");
    expect(blockDateField({ ...block, date: "f_pago" }, { ...def, roles: { date: "f_dia" } })).toBe(
      "f_pago",
    );
    const mother: TypeDef = { ...def, id: "t_dinero", key: "dinero", name: "Dinero", roles };
    const daughter: TypeDef = { ...def, parent: "t_dinero" };
    const types = { t_dinero: mother, t_gasto: daughter };
    expect(blockDateField(block, daughter, types)).toBe("f_dia");
    // What the catalogue is told of the store's collections carries the roles, inherited too.
    expect(catalogueData([mother, daughter]).collections.map((c) => c.roles)).toEqual([
      roles,
      roles,
    ]);
    expect(catalogueData([def]).collections[0]?.roles).toBeUndefined();
  });
});

describe("a page on a grid of 12 columns", () => {
  const at = (row: string, col: number, w: number) => ({ row, col, w });
  it("places blocks in rows of columns", () => {
    const spec = {
      version: 1,
      blocks: [
        { id: "a", type: "heading", text: "Gastos", at: at("r1", 0, 4) },
        { id: "b", type: "text", text: "", at: at("r1", 0, 4) },
        { ...graph(), at: { ...at("r1", 1, 8), h: "l" } },
        { id: "c", type: "divider" },
      ],
    };
    expect(pageErrors(spec)).toEqual([]);
  });
  it("refuses rows wider than 12, a column with two widths and places out of range", () => {
    const wide = {
      version: 1,
      blocks: [graph({ id: "a", at: at("r", 0, 8) }), graph({ id: "b", at: at("r", 1, 6) })],
    };
    expect(pageErrors(wide)).toEqual(["row r: its columns are 14 twelfths wide (at most 12)"]);
    const two = {
      version: 1,
      blocks: [graph({ id: "a", at: at("r", 0, 4) }), graph({ id: "b", at: at("r", 0, 6) })],
    };
    expect(pageErrors(two)[0]).toMatch(/one width/);
    const bad = { version: 1, blocks: [graph({ at: { row: "r", col: 0, w: 13 } })] };
    expect(pageErrors(bad)[0]).toMatch(/at \{/);
    const extra = { version: 1, blocks: [graph({ at: { row: "r", col: 0, w: 6, x: 1 } })] };
    expect(pageErrors(extra)[0]).toMatch(/at \{/);
  });
});

describe("whatever the catalogue lets anyone build (random users, random pages)", () => {
  it("is a valid page whose every block is valid with the user's data", () => {
    for (let seed = 1; seed <= 300; seed++) {
      const { r, data } = randomUser(seed);
      const page = randomPage(r, data);
      expect(pageErrors(page), `seed ${seed}`).toEqual([]);
      for (const b of page.blocks)
        expect(catalogueErrors(b, data), `seed ${seed} ${b.id}`).toEqual([]);
    }
  });

  it("computes every data block, from no rows to many, and never anything else in its place", () => {
    let computed = 0;
    let refused = 0;
    for (let seed = 1; seed <= 300; seed++) {
      const { r, types, data, rows } = randomUser(seed);
      const byId = Object.fromEntries(types.map((t) => [t.id, t]));
      const b = randomBlock(r, "x", data);
      if (!["number", "bars", "graph"].includes(String(b.type))) continue;
      const out = computeBlock(b as unknown as DataBlock, byId, (t) => rows.get(t) ?? [], {
        today: "2026-06-15",
        zone: "Europe/Madrid",
      });
      expect("data" in out ? null : out.problems, `seed ${seed}`).toBeNull();
      if (!("data" in out)) continue;
      computed++;
      for (const s of out.data.series)
        for (const p of s.points) expect(Number.isFinite(p.value)).toBe(true);
      // One setting changed to what is not in the data: the block says so, it is never computed.
      const key = String(rng(seed).pick(["collection", "groupBy", "field", "filterValue"]));
      if (
        !(key in b) ||
        !applies(CATALOGUE.find((k) => k.type === b.type)!.settings.find((s) => s.key === key)!, b)
      )
        continue;
      const broken = computeBlock(
        { ...b, [key]: "f_no_existe" } as unknown as DataBlock,
        byId,
        () => [],
        {
          today: "2026-06-15",
          zone: "Europe/Madrid",
        },
      );
      expect("problems" in broken, `seed ${seed} ${key}`).toBe(true);
      refused++;
    }
    expect(computed).toBeGreaterThan(50);
    expect(refused).toBeGreaterThan(15);
  });

  // In halves: every point of 300 random pages counted twice is slow, and a loaded machine is eight times slower.
  it.each([
    ["the first", 1],
    ["the second", 151],
  ])(
    "lists the very rows a block counts, and a bar's or a point's rows add up to it (D-08, %s half)",
    (_, from) => {
      let checked = 0;
      for (let seed = from; seed < from + 150; seed++) {
        const { r, types, data, rows } = randomUser(seed);
        const byId = Object.fromEntries(types.map((t) => [t.id, t]));
        const b = randomBlock(r, "x", data) as unknown as DataBlock;
        if (!["number", "bars", "graph"].includes(String(b.type))) continue;
        const o = { today: "2026-06-15", zone: "Europe/Madrid" };
        const all = (t: string) => rows.get(t) ?? [];
        const out = computeBlock(b, byId, all, o);
        if (!("data" in out)) continue;
        const listed = blockRows(b, byId, all, o);
        if (!("rows" in listed)) throw new Error(`seed ${seed}: ${JSON.stringify(listed)}`);
        // Counted again over only the rows listed, the block gives the same number.
        const again = computeBlock(b, byId, () => listed.rows, o);
        expect("data" in again ? (again.data.total ?? 0) : Number.NaN, `seed ${seed}`).toBeCloseTo(
          out.data.total ?? 0,
          2,
        );
        if (b.type === "number") continue;
        for (const pt of out.data.series[0]?.points ?? []) {
          if (pt.key === REST) continue;
          const one = blockRows(b, byId, all, { ...o, drill: pt.key });
          if (!("rows" in one)) throw new Error(`seed ${seed} ${pt.key}`);
          const sum = computeBlock(b, byId, () => one.rows, o);
          expect(
            "data" in sum ? (sum.data.total ?? 0) : Number.NaN,
            `seed ${seed} ${pt.key}`,
          ).toBeCloseTo(pt.value ?? 0, 2);
          checked++;
        }
      }
      expect(checked).toBeGreaterThan(50);
    },
    30_000,
  );

  it("knows the collections of the store's schema (system and archived types left out)", () => {
    const { types } = randomUser(3);
    const data = catalogueData([...types, { ...types[0]!, id: "t_sys", system: true }]);
    expect(data.collections.map((c) => c.id)).toEqual(types.map((t) => t.id));
  });
});
