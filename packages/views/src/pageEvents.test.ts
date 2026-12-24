// What a page starts by itself (docs/automatizaciones.md §5.9, AU-116, phase F17), as the page keeps it.
import { describe, expect, it } from "vitest";
import { catalogueErrors, catalogueForAI, fitAfter } from "./catalogue.ts";
import { type PageSpec, pageErrors } from "./page.ts";
import { pageEventAt, pageEventOk, pageEventsOf } from "./pageEvents.ts";
import { type ControlBlock, withPassed } from "./pageValues.ts";

const START = { flow: "a_ejemplo", inputs: { mes: "$b_mes" } };
const month = (over: Partial<ControlBlock> = {}): ControlBlock => ({
  id: "b_mes",
  type: "control",
  name: "Mes",
  kind: "month",
  value: "2026-11",
  ...over,
});
const page = (over: Partial<PageSpec> = {}, control = month({ onChange: START })): PageSpec => ({
  version: 1,
  blocks: [{ id: "b_otro", type: "text", text: "Hola" }, control],
  ...over,
});

describe("what a page starts by itself (F17)", () => {
  it("AU-116 · a page keeps an automation in a control and in its opening, and says each with its control", () => {
    const spec = page({ onOpen: { ...START, acts: true } });
    expect(pageErrors(spec)).toEqual([]);
    expect(pageEventsOf(spec)).toMatchObject([
      { event: "open", start: { acts: true } },
      { event: "change", control: { id: "b_mes" }, start: START },
    ]);
    expect(pageEventAt(spec, "change", "b_mes")?.start).toEqual(START);
    expect(pageEventAt(spec, "open")?.start.acts).toBe(true);
    expect(pageEventAt(spec, "change", "b_otro")).toBeUndefined();
    expect(pageEventAt(page({}, month()), "open")).toBeUndefined();
  });

  it("AU-116 · anything else in its place is refused, and nowhere but in a control and in the page", () => {
    for (const bad of [
      null,
      "a_ejemplo",
      {},
      { flow: "" },
      { flow: "a", inputs: { mes: ["x"] } },
      { flow: "a", acts: false },
      { flow: "a", code: "x" },
    ]) {
      expect(pageEventOk(bad)).toBe(false);
      expect(pageErrors(page({ onOpen: bad as never }))).not.toEqual([]);
      expect(pageErrors(page({}, month({ onChange: bad as never })))).not.toEqual([]);
    }
    const text = { id: "b", type: "text", text: "", onChange: START };
    expect(pageErrors({ version: 1, blocks: [text] })).not.toEqual([]);
  });

  it("AU-116 · a control it takes a value from can go: the page is kept, and the start says it", () => {
    const spec = page({}, month({ onChange: { flow: "a", inputs: { mes: "$b_ido" } } }));
    expect(pageErrors(spec)).toEqual([]);
  });

  it("AU-116 · changing the control in its panel or its value keeps what it starts; an AI is never told of it", () => {
    const b = month({ onChange: START }) as unknown as Record<string, unknown>;
    const data = { collections: [] };
    expect(fitAfter({ ...b, kind: "period" }, "kind", data).onChange).toEqual(START);
    const passed = withPassed([month({ onChange: START })], { b_mes: "2026-12" });
    expect(passed.blocks[0]).toMatchObject({ value: "2026-12", onChange: START });
    expect(catalogueErrors(b)).toEqual([]);
    expect(catalogueForAI(data)).not.toContain("onChange");
  });
});
