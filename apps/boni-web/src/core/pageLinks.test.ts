// What the app reads of the pages and the automations that act on each other (docs/automatizaciones.md §5.11).
import { type CatalogueFlow, SHOWN_LIMITS } from "@boni/views";
import { describe, expect, it } from "vitest";
import { actsOn, buttonStarts, pageButtonOf, pageLinksOf, pageShownOf } from "./pageLinks.ts";

const calc = {
  id: "a_calc",
  name: "Gasto por tipo",
  enabled: true,
  inputs: [{ key: "mes", name: "Mes", type: "text" }],
  shows: [
    { page: "p_1", block: "b_1" },
    { page: "p_1", block: "b_1" },
    { page: "p_2", block: "b_9" },
  ],
  sets: [{ page: "p_2", block: "c_mes" }],
  does: ["writes", 7],
};

describe("the pages and the automations", () => {
  it("AU-131 · a button lists the automations open to pages first, then the flows of before, a converted one once and with its fields' names", () => {
    const links = pageLinksOf({ startable: [calc], buttons: {} });
    const flows: CatalogueFlow[] = [
      { value: "a_calc", label: "La de antes", inputs: ["mes"] },
      { value: "f_correo", label: "Leer correo", inputs: [] },
    ];
    expect(buttonStarts(flows, links)).toEqual([
      { value: "a_calc", label: "Gasto por tipo", inputs: ["mes"], names: { mes: "Mes" } },
      flows[1],
    ]);
    // A server from before pages says nothing of them: the flows, as they were.
    expect(buttonStarts(flows, null)).toEqual(flows);
  });
  it("AU-132 · what a button acts on is the blocks of its own page and the controls it changes, each once", () => {
    const links = pageLinksOf({ startable: [calc] });
    expect(actsOn(links, "a_calc", "p_1")).toEqual(["b_1"]);
    expect(actsOn(links, "a_calc", "p_2")).toEqual(["b_9", "c_mes"]);
    expect(actsOn(links, "a_calc", "p_3")).toEqual([]);
    expect(actsOn(links, "a_other", "p_1")).toEqual([]);
    expect(actsOn(null, "a_calc", "p_1")).toEqual([]);
  });
  it("AU-112 AU-116 · which automations may be called, with their fields and what each calls; none known from a server that does not say it", () => {
    const b = {
      id: "a_b",
      name: "Guardar",
      enabled: false,
      open: true,
      waits: true,
      fields: [{ key: "n", type: "number" }, 3],
      calls: ["a_c", 4],
    };
    expect(pageLinksOf({ callable: [b, { name: "sin id" }] }).callable).toEqual([
      {
        id: "a_b",
        name: "Guardar",
        enabled: false,
        open: true,
        fields: [{ key: "n", name: "n", type: "number" }],
        calls: ["a_c"],
      },
    ]);
    expect(pageLinksOf({ startable: [] }).callable).toBeNull();
  });
  it("AU-116 · what does not read as a button, an automation or its fields is left out", () => {
    expect(pageButtonOf({ page: "p_1" })).toBeNull();
    expect(pageButtonOf({ page: "p_1", block: "b_1" })).toEqual({
      page: "p_1",
      title: "",
      block: "b_1",
      button: "",
    });
    // A control he changes and a page that opens; an event of a newer server is read as a button.
    expect(pageButtonOf({ page: "p_1", block: "", event: "open" })?.event).toBe("open");
    expect(pageButtonOf({ page: "p_1", block: "b", event: "later" })?.event).toBeUndefined();
    expect(pageLinksOf(null)).toEqual({
      startable: [],
      buttons: {},
      events: false,
      callable: null,
    });
    expect(pageLinksOf({ startable: [calc], events: true })).toMatchObject({
      startable: [{ does: ["writes"] }],
      events: true,
    });
    const [a] = pageLinksOf({
      startable: [{ id: "a", inputs: [{ key: "x" }, 3], shows: [{}] }, 4],
    }).startable;
    expect(a).toEqual({
      id: "a",
      name: "",
      enabled: true,
      inputs: [{ key: "x", name: "x", type: "text" }],
      shows: [],
      sets: [],
      does: [],
    });
  });
  it("AU-134 · a result is read as one of the four, within the limits, and anything else is no result", () => {
    const one = (content: unknown) =>
      pageShownOf({ shown: [{ block: "b", at: 1, automation: "a", run: "r", content }] }).shown[0]
        ?.content;
    expect(one({ as: "text", text: "x".repeat(SHOWN_LIMITS.text + 5) })).toEqual({
      as: "text",
      text: "x".repeat(SHOWN_LIMITS.text),
    });
    expect(one({ as: "number", value: "3" })).toEqual({ as: "number", value: null });
    expect(one({ as: "table", columns: [{ key: "a" }, {}], rows: [[1, { x: 1 }], 7] })).toEqual({
      as: "table",
      columns: [{ key: "a" }],
      rows: [[1, null]],
    });
    const points = [{ label: true, value: 1 }, { label: "b", value: "2" }, { value: 3 }];
    expect(one({ as: "chart", points })).toEqual({
      as: "chart",
      points: [
        { label: "true", value: 1 },
        { label: null, value: 3 },
      ],
    });
    expect(one({ as: "html", text: "<b>" })).toBeUndefined();
    expect(one(null)).toBeUndefined();
    expect(pageShownOf("no")).toEqual({ shown: [], names: {} });
  });
});
