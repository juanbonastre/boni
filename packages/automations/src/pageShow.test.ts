// «Mostrar en un bloque» and «La pueden iniciar» in the engine and in validation (docs/automatizaciones.md §5.11, phase
// F17: AU-111, AU-134). A port that records what is shown stands for the server's; samples are invented.
import { SHOWN_LIMITS } from "@boni/views";
import { describe, expect, it } from "vitest";
import { cite, collection, ids, sketch } from "./automation.test-util.ts";
import { CATALOGUE, paramsOf, specOf } from "./catalogue.ts";
import { type Execution, type RunDeps, run } from "./engine.ts";
import { ACTION, type Automation, MAIN } from "./format.ts";
import {
  type BlockShow,
  PAGE_CATEGORY,
  PAGE_SHOW_TYPE,
  type PagesPort,
  type PageTarget,
  pageTrigger,
  START_FROM,
  shownOf,
} from "./pageShow.ts";
import type { Row } from "./rows.ts";
import { clock, deps, OUTSIDE, OWN, store } from "./run.test-util.ts";
import { validate } from "./validate.ts";

const PAGE = "e_pagina";
const BLOCKS: PageTarget[] = [
  { id: "b_grafica", as: "chart" },
  { id: "b_numero", as: "number" },
  { id: "b_tabla", as: "table" },
  { id: "b_texto", as: "text" },
];
/** The owner's pages: one, with a block of each kind; every result is kept in order. */
function pages(blocks: () => PageTarget[] | undefined = () => BLOCKS) {
  const shown: BlockShow[] = [];
  const port: PagesPort = {
    blocks: (p) => (p === PAGE ? blocks() : undefined),
    show: (s) => {
      shown.push(structuredClone(s));
      return true;
    },
  };
  return { port, shown };
}

const next = ids(210);
const moves = collection(next, ["select", "number", "text"]);
const [kind, amount, shop] = moves.fields.map((f) => f.key) as [string, string, string];
const ROWS = [
  { [kind]: "o_casa", [amount]: 12, [shop]: "Mercado" },
  { [kind]: "o_ocio", [amount]: 30, [shop]: "Cine" },
  { [kind]: "o_casa", [amount]: 5, [shop]: "Horno" },
];
const db = () => store([moves], { [moves.key]: ROWS }, ids(211));

/** «Inicio», open to pages, asks for a category → «Buscar» its rows → these steps, one after another. */
function calculating(...steps: [name: string, params: Record<string, unknown>][]) {
  const s = sketch(212)
    .step("Inicio", "manual", {
      [START_FROM]: ["page"],
      fields: [{ key: "cat", name: "Categoría", type: "text" }],
    } as never)
    .step("Buscar", "collection", {
      collection: moves.key,
      [ACTION]: "find",
      limit: 500,
      where: [{ field: kind, op: "is", value: cite("$('Inicio').first().cat") }],
    } as never)
    .arrow("Inicio", "Buscar");
  let before = "Buscar";
  for (const [name, params] of steps) {
    s.step(name, PAGE_SHOW_TYPE, { page: PAGE, ...params } as never).arrow(before, name);
    before = name;
  }
  return { automation: s.build(), id: (name: string) => s.id(name) };
}
const go = (
  automation: Automation,
  over: Partial<RunDeps>,
  cat = "o_casa",
  opts: { test?: boolean; fields?: Row["fields"] } = {},
): Promise<Execution> =>
  run(
    {
      automation,
      trigger: automation.steps[0]?.id as string,
      fields: {
        json: { cat },
        label: OWN,
        ...(opts.fields ? { fields: opts.fields } : {}),
      },
      test: opts.test ?? false,
    },
    deps({ collections: db(), clock: clock(), ...over }),
  );
const context = (over: object = {}) => ({
  collection: (k: string) => (k === moves.key ? moves : undefined),
  pages: (p: string) => (p === PAGE ? BLOCKS : undefined),
  ...over,
});
const codes = (a: Automation, over: object = {}) =>
  validate(a, context(over)).map((p) => `${p.code}${p.param ? `:${p.param}` : ""}`);

describe("a page starts an automation (F17)", () => {
  it("AU-111 · only a «Disparado por el usuario» open to pages is a page's to start; unset, nobody else's", () => {
    const { automation } = calculating();
    expect(pageTrigger(automation)?.name).toBe("Inicio");
    expect(codes(automation)).toEqual([]);
    const with_ = (v: unknown): Automation => ({
      ...automation,
      steps: automation.steps.map((s) =>
        s.type === "manual" ? { ...s, params: { ...s.params, [START_FROM]: v } as never } : s,
      ),
    });
    const { [START_FROM]: _, ...rest } = automation.steps[0]?.params ?? {};
    const closed = {
      ...automation,
      steps: [{ ...automation.steps[0], params: rest }, ...automation.steps.slice(1)],
    } as Automation;
    expect(pageTrigger(closed)).toBeUndefined();
    expect(codes(closed)).toEqual([]);
    // A closed list: nothing else opens it, and never an expression.
    expect(codes(with_(["web"]))).toContain(`param.value:${START_FROM}`);
    expect(codes(with_({ expr: "{{ 1 }}" }))).toContain(`param.shape:${START_FROM}`);
    const spec = CATALOGUE.find((s) => s.type === "manual");
    expect(spec?.actions[0]?.params.find((p) => p.key === START_FROM)?.place).toBe("shown");
  });
});

describe("«Mostrar en un bloque» (F17)", () => {
  it("AU-131 · a control that holds nothing is everything in a search, as in a page's table; never in a write", async () => {
    const { automation, id } = calculating();
    const nothing = { cat: { label: OWN, derived: false, any: true as const } };
    const found = async (a: Automation, step: string, fields?: Row["fields"]) =>
      (
        await run(
          {
            automation: a,
            trigger: a.steps[0]?.id as string,
            fields: { json: { cat: null }, label: OWN, ...(fields ? { fields } : {}) },
            test: true,
          },
          deps({ collections: db(), clock: clock(), pages: pages().port }),
        )
      ).steps[step]?.out[MAIN]?.length;
    expect(await found(automation, id("Buscar"), nothing)).toBe(3);
    // Left empty by hand it is as it was: the rows with nothing there.
    expect(await found(automation, id("Buscar"))).toBe(0);
    const trash: Automation = {
      ...automation,
      steps: automation.steps.map((s) =>
        s.type === "collection"
          ? {
              ...s,
              params: {
                collection: moves.key,
                [ACTION]: "trash",
                target: "matching",
                where: s.params.where as never,
              },
            }
          : s,
      ),
    };
    expect(await found(trash, id("Buscar"), nothing)).toBe(0);
  });

  it("AU-134 · it is of «Actuar en una página», and asks for the page, the block and what that block draws", () => {
    expect(specOf(PAGE_SHOW_TYPE)?.category).toBe(PAGE_CATEGORY);
    const shown = (as?: string) =>
      paramsOf({
        id: "s_m",
        name: "Mostrar",
        type: PAGE_SHOW_TYPE,
        params: as ? { as } : {},
      })
        .filter((p) => p.place === "shown")
        .map((p) => p.key);
    expect(shown()).toEqual(["page", "block"]);
    expect(shown("chart")).toEqual(["page", "block", "label", "value"]);
    expect(shown("number")).toEqual(["page", "block", "value"]);
    expect(shown("table")).toEqual(["page", "block"]);
    expect(shown("text")).toEqual(["page", "block", "text"]);
  });

  it("AU-134 · a page or a block that is gone, or that shows something else now, is a problem of the step", () => {
    const of = (params: Record<string, unknown>) => calculating(["Mostrar", params]).automation;
    const chart = of({ block: "b_grafica", as: "chart" });
    expect(codes(chart)).toEqual([]);
    expect(codes(chart, { pages: undefined })).toContain("step.unknownType");
    expect(codes(chart, { pages: () => undefined })).toContain("page.unknown:page");
    // Not known yet (the editor is asking): nothing is said.
    expect(codes(chart, { pages: () => null })).toEqual([]);
    expect(codes(of({ block: "b_otro", as: "chart" }))).toContain("block.unknown:block");
    expect(codes(of({ block: "b_tabla", as: "chart" }))).toContain("block.unknown:block");
    expect(codes(of({}))).toContain("param.required:block");
    expect(codes(of({ block: cite("$('Inicio').first().cat"), as: "chart" }))).toContain(
      "param.shape:block",
    );
    expect(codes(of({ block: "b_texto", as: "text" }))).toContain("param.required:text");
  });

  it("AU-134 · each block draws the rows that reach it its way, and they pass on", async () => {
    const { automation, id } = calculating(
      ["Gráfica", { block: "b_grafica", as: "chart", label: shop, value: amount }],
      ["Número", { block: "b_numero", as: "number" }],
      ["Tabla", { block: "b_tabla", as: "table" }],
      ["Texto", { block: "b_texto", as: "text", text: "Dos <b>gastos</b>" }],
    );
    const { port, shown } = pages();
    const e = await go(automation, { pages: port });
    expect(e.state).toBe("done");
    expect(shown.map((s) => [s.page, s.block, s.content])).toEqual([
      [
        PAGE,
        "b_grafica",
        {
          as: "chart",
          points: [
            { label: "Mercado", value: 12 },
            { label: "Horno", value: 5 },
          ],
          label: { key: shop },
          value: { key: amount },
        },
      ],
      [PAGE, "b_numero", { as: "number", value: 12, of: { key: amount } }],
      [
        PAGE,
        "b_tabla",
        {
          as: "table",
          columns: [{ key: kind }, { key: amount }, { key: shop }],
          rows: [
            ["o_casa", 12, "Mercado"],
            ["o_casa", 5, "Horno"],
          ],
        },
      ],
      [PAGE, "b_texto", { as: "text", text: "Dos <b>gastos</b>" }],
    ]);
    expect(e.steps[id("Texto")]?.out[MAIN]).toHaveLength(2);
    expect(e.steps[id("Número")]?.shown).toMatchObject({ block: "b_numero", shown: true });
  });

  it("AU-134 · more rows than fit are cut at the limit and the result says how many came; a long text is cut too", () => {
    const step = { id: "s", name: "Mostrar", type: PAGE_SHOW_TYPE, params: {} };
    const rows = (n: number): Row[] =>
      Array.from({ length: n }, (_, i) => ({
        json: { a: `Fila ${i}`, b: i },
        label: OWN,
        path: null,
        parent: null,
      }));
    const chart = (n: number) => shownOf(step, "chart", rows(n), null, OWN).content;
    expect(chart(SHOWN_LIMITS.rows)).not.toHaveProperty("came");
    const cut = chart(SHOWN_LIMITS.rows + 5);
    expect(cut).toMatchObject({ came: SHOWN_LIMITS.rows + 5 });
    expect(cut.as === "chart" && cut.points).toHaveLength(SHOWN_LIMITS.rows);
    const table = shownOf(step, "table", rows(SHOWN_LIMITS.rows + 1), null, OWN).content;
    expect(table).toMatchObject({ came: SHOWN_LIMITS.rows + 1 });
    // Twelve columns, and 500 characters a cell.
    const wide = Object.fromEntries(
      Array.from({ length: SHOWN_LIMITS.columns + 3 }, (_, i) => [`c${i}`, "x".repeat(600)]),
    );
    const one = shownOf(
      step,
      "table",
      rows(1).map((r) => ({ ...r, json: wide })),
      null,
      OWN,
    );
    expect(one.content.as === "table" && one.content.columns).toHaveLength(SHOWN_LIMITS.columns);
    expect(one.content.as === "table" && String(one.content.rows[0]?.[0]).length).toBe(
      SHOWN_LIMITS.cell,
    );
    const long = { value: "ñ".repeat(SHOWN_LIMITS.text + 9), label: OWN, derived: false };
    const text = shownOf(step, "text", [], long, OWN).content;
    expect(text.as === "text" && [...text.text].length).toBe(SHOWN_LIMITS.text);
  });

  it("AU-134 · with no field chosen it draws the first text and the first number; with none of them it fails", async () => {
    const free = calculating(["Mostrar", { block: "b_grafica", as: "chart" }]);
    const { port, shown } = pages();
    await go(free.automation, { pages: port });
    // The first text of his rows is the category, as the row has it: the server says its name.
    expect(shown[0]?.content).toMatchObject({ label: { key: kind }, value: { key: amount } });
    const wrong = calculating(["Mostrar", { block: "b_numero", as: "number", value: shop }]);
    const e = await go(wrong.automation, { pages: port });
    expect(e.error?.people).toEqual({
      code: "show.noNumber",
      param: "value",
      detail: { field: shop },
    });
    expect(shown).toHaveLength(1);
  });

  it("AU-134 · a run that brings it no row leaves the block empty, not with the result of the one before", async () => {
    const two = calculating(["Mostrar", { block: "b_grafica", as: "chart" }]);
    const { port, shown } = pages();
    const e = await go(two.automation, { pages: port }, "o_nada");
    expect(e.state).toBe("done");
    expect(e.steps[two.id("Mostrar")]?.state).toBe("skipped");
    expect(shown.map((s) => s.content)).toEqual([{ as: "chart", points: [] }]);
    // Two branches show in one block: the one not taken does not empty what the other showed.
    const branches = sketch(213)
      .step("Inicio", "manual", {
        fields: [{ key: "cat", name: "Categoría", type: "text" }],
      } as never)
      .step("Uno", PAGE_SHOW_TYPE, { page: PAGE, block: "b_texto", as: "text", text: "Uno" })
      .step("Nada", "filter", { where: [{ field: "cat", op: "is", value: "x" }] })
      .step("Otro", PAGE_SHOW_TYPE, { page: PAGE, block: "b_texto", as: "text", text: "Otro" })
      .arrow("Inicio", "Uno")
      .arrow("Inicio", "Nada")
      .arrow("Nada", "Otro")
      .build();
    const b = pages();
    await go(branches, { pages: b.port });
    expect(b.shown.map((x) => x.content)).toEqual([{ as: "text", text: "Uno" }]);
  });

  it("AU-134 · a test shows nothing: the step says what it would show", async () => {
    const { automation, id } = calculating([
      "Mostrar",
      { block: "b_grafica", as: "chart", label: shop },
    ]);
    const { port, shown } = pages();
    const e = await go(automation, { pages: port }, "o_ocio", { test: true });
    expect(shown).toEqual([]);
    expect(e.steps[id("Mostrar")]?.shown).toMatchObject({
      shown: false,
      block: "b_grafica",
      content: { points: [{ label: "Cine", value: 30 }] },
    });
  });

  it("AU-134 · what it shows carries where it came from, and a block that goes meanwhile fails the step", async () => {
    const { automation } = calculating([
      "Mostrar",
      { block: "b_texto", as: "text", text: cite("$('Inicio').first().cat") },
    ]);
    const { port, shown } = pages();
    await go(automation, { pages: port }, "o_casa", {
      fields: { cat: { label: OUTSIDE, derived: false } },
    });
    expect(shown[0]?.label.integrity).toBe(OUTSIDE.integrity);
    let asked = 0;
    const gone = pages(() => (asked++ ? undefined : BLOCKS));
    const e = await go(automation, { pages: gone.port });
    expect(e.error?.people?.code).toBe("show.noBlock");
  });
});

/** What is left of the phase F17 (docs/automatizaciones.md §5.11): each runs when its rule is built (T-10). */
describe("the rest of the pages and the whole app (F17)", () => {
  it.todo(
    "AU-116 · «Disparado por el usuario» says which automations start it, with the buttons that do (with AU-112, F18)",
  );
  it.todo(
    "AU-130 · a block's name is seen and changed in the head of its panel, unique in its page, and changing it breaks nothing linked to it",
  );
  it.todo(
    "AU-131 · a control starts an automation «Al cambiar» and a page «Al abrir», with the values the page holds then",
  );
  it.todo(
    "AU-132 · every value of the page reaches the run in `$page`, beside the fields it asks for",
  );
  it.todo(
    "AU-134 · «Leer valores» gives the values of a page, «Poner valor» sets a control and «Abrir página» opens a page with its values",
  );
  it.todo(
    "AU-135 · a block that takes its data from an automation runs it only to read when the page opens or a control changes, and one that writes or calls a model is not offered",
  );
  it.todo(
    "AU-138 · a row's menu offers the automations open to pages that ask for a row of its collection",
  );
  it.todo(
    "AU-139 · what starts an automation and what it acts on come from one registry, which the editor, the map, the assistant and the MCP read",
  );
});
