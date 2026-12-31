// A block that takes its data from an automation, a table's name, and what in a page uses one (docs/automatizaciones.md §5.11,
// AU-130, AU-135, AU-139, phase F17), as the page keeps them. Invented data.
import { describe, expect, it } from "vitest";
import { catalogueForAI, fitAfter } from "./catalogue.ts";
import { type PageBlock, type PageSpec, pageErrors } from "./page.ts";
import { feedsOf, pageFeedOk } from "./pageFeeds.ts";
import { blockNames, takesResult } from "./pageShown.ts";
import { PAGE_USES, pageUsesOf } from "./pageUses.ts";

const FEED = { flow: "a_ejemplo", inputs: { mes: "$b_mes" } };
const chart = (over: object = {}) =>
  ({
    id: "b_g",
    type: "number",
    collection: "t_gasto",
    measure: "count",

    period: "all",
    ...over,
  }) as PageBlock;
const table = (over: object = {}) =>
  ({
    id: "b_t",
    type: "database",
    source: "t_gasto",
    view: { layout: "table" },
    ...over,
  }) as PageBlock;
const month = { id: "b_mes", type: "control", name: "Mes", kind: "month" } as PageBlock;
const page = (...blocks: PageBlock[]): PageSpec => ({ version: 1, blocks });

describe("a block fed by an automation (F17)", () => {
  it("AU-135 · a number, a bar list, a chart and a table may keep one, beside what they show of their collection; no other block", () => {
    expect(pageErrors(page(month, chart({ feed: FEED }), table({ feed: FEED })))).toEqual([]);
    expect(feedsOf([month, chart({ feed: FEED }), table()])).toEqual([
      { block: chart({ feed: FEED }), feed: FEED },
    ]);
    const text = { id: "b", type: "text", text: "", feed: FEED } as unknown as PageBlock;
    expect(pageErrors(page(text))).not.toEqual([]);
    for (const bad of [
      null,
      "a",
      {},
      { flow: "" },
      { flow: "a", acts: true },
      { flow: "a", inputs: 1 },
    ]) {
      expect(pageFeedOk(bad)).toBe(false);
      expect(pageErrors(page(chart({ feed: bad })))).not.toEqual([]);
      expect(pageErrors(page(table({ feed: bad })))).not.toEqual([]);
    }
    // A control it takes a value from can go: the page is kept, and the block says it.
    expect(pageErrors(page(chart({ feed: FEED })))).toEqual([]);
  });

  it("AU-135 · it takes no result of a step, keeps its feed when its settings change, and an AI is never told of it", () => {
    expect([chart(), chart({ feed: FEED }), table({ feed: FEED })].map(takesResult)).toEqual([
      "number",
      null,
      null,
    ]);
    const b = chart({ feed: FEED }) as unknown as Record<string, unknown>;
    expect(fitAfter({ ...b, measure: "sum" }, "measure", { collections: [] }).feed).toEqual(FEED);
    expect(catalogueForAI({ collections: [] })).not.toContain("feed");
  });
});

describe("a table's name (F17)", () => {
  it("AU-130 · a table has one of its own where a block is chosen, and without it its kind's; empty or too long is refused", () => {
    const kind = () => "Tabla";
    const two = [table(), table({ id: "b_u", name: "Lo gordo" }), table({ id: "b_v" })];
    expect(blockNames(two, kind)).toEqual({ b_t: "Tabla", b_u: "Lo gordo", b_v: "Tabla 2" });
    expect(pageErrors(page(...two))).toEqual([]);
    for (const name of ["", " ", "x".repeat(81), 3])
      expect(pageErrors(page(table({ name })))).not.toEqual([]);
  });
});

describe("the one list of what in a page uses an automation (F17)", () => {
  it("AU-139 · its opening, a control, a button, its chat and a block it feeds are each in it, once, with their block", () => {
    const blocks = [
      { ...month, onChange: { flow: "a_control" } },
      { id: "b_b", type: "action", label: "Calcular", does: "flow", flow: "a_boton" },
      { id: "b_p", type: "action", label: "Ir", does: "page", to: "p_otra" },
      { id: "b_c", type: "chat", flow: "a_chat" },
      chart({ feed: { flow: "a_datos" } }),
      // One of its rows' buttons, in a view of his own (docs/vistas.md §5).
      table({
        view: {
          layout: "own",
          own: { view: "e_v", slots: { uno: "a_fila", dos: "a_fila", tres: "f_x" } },
        },
      }),
    ] as PageBlock[];
    const uses = pageUsesOf({ blocks, onOpen: { flow: "a_abrir" } });
    expect(uses.map((u) => [u.how, u.flow, u.block?.id])).toEqual([
      ["open", "a_abrir", undefined],
      ["change", "a_control", "b_mes"],
      ["button", "a_boton", "b_b"],
      ["chat", "a_chat", "b_c"],
      ["button", "a_fila", "b_t"],
      ["feed", "a_datos", "b_g"],
    ]);
    expect([...new Set(uses.map((u) => u.how))].sort()).toEqual([...PAGE_USES].sort());
  });
});
