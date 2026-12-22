import { describe, expect, it } from "vitest";
import { databaseViewOk, PAGE_LIMITS, pageErrors, pageLimits, sortFrom, sortsOf } from "./page.ts";

const ok = {
  version: 1,
  blocks: [
    { id: "h1", type: "heading", text: "Gastos" },
    { id: "h2", type: "heading", text: "Este mes", level: 2 },
    { id: "t1", type: "text", text: "Lo que llevo gastado este mes." },
    { id: "l1", type: "bullet", text: "Comida" },
    { id: "d1", type: "todo", text: "Revisar el banco", done: true },
    { id: "s1", type: "divider" },
    { id: "n1", type: "numbered", text: "Primero", indent: 1 },
    { id: "g1", type: "toggle", text: "Detalles", open: false },
    { id: "q1", type: "quote", text: "Una cita", indent: 1 },
    { id: "k1", type: "callout", text: "Ojo", icon: "💡" },
    { id: "c2", type: "code", text: "a = 1\nb = 2" },
    { id: "p1", type: "page", page: "e_01abc" },
    {
      id: "db1",
      type: "database",
      source: "t_libro",
      view: {
        layout: "board",
        group: "f_estado",
        sort: { field: "f_titulo" },
        hide: ["f_x"],
        span: "week",
        filter: [
          { field: "f_estado", op: "is", value: "o_leido" },
          { field: "f_fin", op: "not_empty" },
          // An advanced filter (task 75), beside the plain rules.
          {
            join: "or",
            rules: [
              { field: "f_titulo", op: "contains", value: "ray" },
              { field: "f_estado", op: "is", value: "o_leido" },
            ],
          },
        ],
      },
    },
    { id: "c1", type: "chart", chart: "gasto-del-mes" },
    { id: "a1", type: "action", screen: "gasto", label: "Apuntar gasto" },
    { id: "a2", type: "action", screen: "gasto", label: "Café", shortcut: "cafe" },
  ],
};

describe("a page (docs/extensiones.md 6)", () => {
  it("is blocks of the catalogue", () => {
    expect(pageErrors(ok)).toEqual([]);
    expect(pageErrors({ version: 1, blocks: [] })).toEqual([]);
  });

  it("is closed: unknown blocks or keys, HTML-ish or code-ish extras, repeated ids, no ids", () => {
    const with_ = (b: Record<string, unknown>) => pageErrors({ version: 1, blocks: [b] });
    expect(with_({ id: "x", type: "html", html: "<script>" })[0]).toMatch(/unknown block/);
    expect(with_({ id: "x", type: "text", text: "hola", onclick: "x" })[0]).toMatch(/text block/);
    expect(with_({ id: "x", type: "chart", chart: "https://evil.example" })[0]).toMatch(/chart/);
    expect(with_({ id: "x", type: "action", screen: "gasto", label: " " })[0]).toMatch(/action/);
    expect(with_({ type: "heading", text: "x" })[0]).toMatch(/needs an id/);
    // A page's chat (D-61): only the flow it names; its texts and what it may do are its flow's.
    expect(with_({ id: "c", type: "chat", flow: "chat-gastos-0a1b2c" })).toEqual([]);
    expect(with_({ id: "c", type: "chat", flow: "chat-gastos", welcome: "hola" })[0]).toMatch(
      /chat/,
    );
    expect(with_({ id: "c", type: "chat", flow: "../x" })[0]).toMatch(/chat/);
    expect(with_({ id: "c", type: "chat" })[0]).toMatch(/chat/);
    expect(pageErrors({ ...ok, blocks: [...ok.blocks, ok.blocks[0]] })).toContain(
      "blocks[16]: id used twice",
    );
    expect(pageErrors({ version: 2, blocks: [] })).toHaveLength(1);
    expect(pageErrors({ version: 1, blocks: [], script: "x" })).toHaveLength(1);
    expect(pageErrors({ version: 1, full: "yes", blocks: [] })).toHaveLength(1);
    expect(with_({ id: "x", type: "heading", text: "x", level: 4 })[0]).toMatch(/level/);
    // System columns: only those Boni keeps.
    const db = (system: unknown) =>
      with_({ id: "d", type: "database", source: "t_libro", view: { layout: "table", system } });
    expect(db(["created", "createdBy", "viewers"])).toEqual([]);
    expect(db(["password"])[0]).toMatch(/closed view/);
    expect(db("created")[0]).toMatch(/closed view/);
    // A table's calculations, pinned columns and wrapped text (task 76): by field, from the closed lists.
    const table = (more: Record<string, unknown>) =>
      with_({ id: "d", type: "database", source: "t", view: { layout: "table", ...more } });
    expect(
      table({ calc: { f_paginas: "sum", f_fin: "latest" }, pin: "f_estado", wrap: ["f_nota"] }),
    ).toEqual([]);
    expect(table({ calc: { f_paginas: "eval" } })[0]).toMatch(/closed view/);
    expect(table({ calc: { "a b": "sum" } })[0]).toMatch(/closed view/);
    expect(table({ calc: ["sum"] })[0]).toMatch(/closed view/);
    expect(table({ pin: ["f_estado"] })[0]).toMatch(/closed view/);
    expect(table({ wrap: "f_nota" })[0]).toMatch(/closed view/);
    expect(with_({ id: "x", type: "todo", text: "x", done: "sí" })[0]).toMatch(/to-do/);
    expect(with_({ id: "x", type: "divider", text: "x" })[0]).toMatch(/divider/);
    expect(with_({ id: "x", type: "text", text: "x", indent: 7 })[0]).toMatch(/text block/);
    expect(with_({ id: "x", type: "page", page: "https://x" })[0]).toMatch(/page link/);
    expect(
      with_({ id: "x", type: "database", source: "t", view: { layout: "kanban" } })[0],
    ).toMatch(/database/);
    expect(
      with_({ id: "x", type: "database", source: "t", view: { layout: "table", sql: "x" } })[0],
    ).toMatch(/database/);
    expect(
      with_({
        id: "x",
        type: "database",
        source: "t",
        view: { layout: "table", filter: [{ field: "f", op: "regex", value: ".*" }] },
      })[0],
    ).toMatch(/database/);
    // A group inside a group: one level only (task 75).
    expect(
      with_({
        id: "x",
        type: "database",
        source: "t",
        view: {
          layout: "table",
          filter: [{ join: "or", rules: [{ join: "and", rules: [{ field: "f", op: "empty" }] }] }],
        },
      })[0],
    ).toMatch(/database/);
    expect(with_({ id: "x", type: "callout", text: "x", icon: "<img>" })[0]).toMatch(/callout/);
    expect(
      pageErrors({
        version: 1,
        blocks: Array.from({ length: 1001 }, (_, i) => ({ id: `t${i}`, type: "text", text: "x" })),
      }),
    ).toHaveLength(1);
  });
});

describe("a view's order (task 219)", () => {
  it("problem 173 · sorts by up to five fields, in order; its columns are a list of fields", () => {
    const sort = { field: "f_a", more: [{ field: "f_b", desc: true }] };
    expect(databaseViewOk({ layout: "table", sort, order: ["f_b", "f_a"] })).toBe(true);
    expect(sortFrom(sortsOf({ sort }))).toEqual(sort);
    expect(sortsOf({})).toEqual([]);
    expect(sortFrom([])).toBeUndefined();
    const many = Array.from({ length: 5 }, () => ({ field: "f_b" }));
    for (const wrong of [
      { sort: { field: "f_a", more: many } },
      { sort: { field: "f_a", more: [{ field: 3 }] } },
      { sort: { field: "f_a", more: [{ field: "f_b", more: [] }] } },
      { order: "f_a" },
    ])
      expect(databaseViewOk({ layout: "table", ...wrong })).toBe(false);
  });
});

describe("a page's limits, as the app checks them before sending (task 209)", () => {
  const page = (blocks: unknown[]) => ({ version: 1, blocks });
  const x = (n: number) => "x".repeat(n);
  const cases: [string, keyof typeof PAGE_LIMITS, (n: number) => Record<string, unknown>][] = [
    ["a heading", "heading", (n) => ({ id: "b1", type: "heading", text: x(n) })],
    ["a text", "text", (n) => ({ id: "b1", type: "text", text: x(n) })],
    ["a to-do", "text", (n) => ({ id: "b1", type: "todo", text: x(n) })],
    ["a callout", "text", (n) => ({ id: "b1", type: "callout", text: x(n) })],
    ["a code block", "code", (n) => ({ id: "b1", type: "code", text: x(n) })],
    [
      "a shortcut's label",
      "label",
      (n) => ({ id: "b1", type: "action", screen: "gasto", label: x(n), shortcut: "cafe" }),
    ],
  ];
  it.each(cases)(
    "%s at its limit passes; one more is named, with its block, as the server refuses it",
    (_, limit, block) => {
      const max = PAGE_LIMITS[limit];
      expect(pageLimits(page([block(max)]))).toEqual([]);
      expect(pageErrors(page([block(max)]))).toEqual([]);
      expect(pageLimits(page([block(max + 1)]))).toEqual([
        { limit, block: "b1", max, length: max + 1 },
      ]);
      expect(pageErrors(page([block(max + 1)]))).not.toEqual([]);
    },
  );

  it("the number of blocks and the title, at their limits and one over", () => {
    const many = (n: number) =>
      Array.from({ length: n }, (_, i) => ({ id: `b${i}`, type: "divider" }));
    expect(pageLimits(page(many(PAGE_LIMITS.blocks)), x(PAGE_LIMITS.title))).toEqual([]);
    expect(pageErrors(page(many(PAGE_LIMITS.blocks)))).toEqual([]);
    expect(pageLimits(page(many(PAGE_LIMITS.blocks + 1)), x(PAGE_LIMITS.title + 1))).toEqual([
      { limit: "title", max: PAGE_LIMITS.title, length: PAGE_LIMITS.title + 1 },
      { limit: "blocks", max: PAGE_LIMITS.blocks, length: PAGE_LIMITS.blocks + 1 },
    ]);
    expect(pageErrors(page(many(PAGE_LIMITS.blocks + 1)))).not.toEqual([]);
  });
});
