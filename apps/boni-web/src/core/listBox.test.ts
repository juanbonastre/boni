import type { DatabaseView } from "@boni/views";
import { describe, expect, it } from "vitest";
import type { DataRow, DataType } from "./agent.ts";
import { asList, boxesOf, keptBox, phoneBox, rowBox, viewBox } from "./listBox.ts";
import { withoutField } from "./viewColumns.ts";

const def = (more: object = {}): DataType =>
  ({
    id: "t",
    name: "Compra",
    titleField: "t",
    fields: [
      { id: "t", name: "Título", type: "text" },
      { id: "oferta", name: "En oferta", type: "checkbox" },
      { id: "comprado", name: "Comprado", type: "checkbox" },
    ],
    ...more,
  }) as unknown as DataType;
const list: DatabaseView = { layout: "list" };
const row = (values: DataRow["values"]) => ({ id: "r", values, updated: 0 }) as DataRow;

describe("the box a collection's list ticks (D-168)", () => {
  it("D-168 · made a list, it goes by the box its roles say or by the first one; the one it has stays", () => {
    expect(asList(def(), list)).toEqual({ layout: "list", box: "oferta" });
    expect(asList(def({ done: "comprado" }), list)).toEqual({ layout: "list", box: true });
    expect(asList(def(), { ...list, box: false }).box).toBe(false);
    expect(asList(def({ done: "comprado" }), { ...list, box: "oferta" }).box).toBe("oferta");
    expect(asList(def(), { layout: "table" })).toEqual({ layout: "table" });
  });
  it("D-168 · with no box a person ticks (none, a connector's, Boni's own) a list is as it was", () => {
    const none = def({ fields: [{ id: "t", name: "Título", type: "text" }] });
    for (const d of [none, def({ readOnly: true }), def({ system: true, editable: ["oferta"] })]) {
      expect(boxesOf(d)).toEqual([]);
      expect(asList(d, list)).toEqual(list);
    }
  });
  it("D-168 · it follows the box its collection says that means done; chosen another, or none, it is that", () => {
    const at = (done: string, box?: string | boolean) =>
      viewBox(def({ done }), { ...list, box })?.id;
    expect([at("comprado", true), at("oferta", true)]).toEqual(["comprado", "oferta"]);
    expect([at("comprado", "oferta"), at("comprado", false)]).toEqual(["oferta", undefined]);
    const [, oferta, comprado] = def().fields;
    const kept = [comprado, oferta, undefined].map((f) => keptBox(def({ done: "comprado" }), f));
    expect(kept).toEqual([true, "oferta", false]);
  });
  it("D-168 · a view from before is as it was: on the computer it ticks nothing, on the phone its collection's box", () => {
    const tasks = def({ done: "comprado" });
    for (const view of [list, { layout: "table" } as DatabaseView]) {
      expect(viewBox(tasks, view)).toBeUndefined();
      expect(phoneBox(tasks, view)?.id).toBe("comprado");
    }
    expect(phoneBox(tasks, { ...list, box: false })).toBeUndefined();
    expect(phoneBox(tasks, { ...list, box: "oferta" })?.id).toBe("oferta");
  });
  it("a column deleted, or that is no box any more, leaves a list of values", () => {
    const view: DatabaseView = { layout: "list", box: "comprado" };
    expect(viewBox(def(), view)?.name).toBe("Comprado");
    expect(viewBox(def(), { layout: "list", box: "t" })).toBeUndefined();
    expect(viewBox(def(), { layout: "list", box: "otra" })).toBeUndefined();
    expect(withoutField(view, "comprado")).toEqual({ layout: "list" });
  });
  it("D-140 · an event among tasks has no box; by another box of the same collection, every row has one", () => {
    const agenda = def({ done: "comprado", events: true });
    const [, oferta, comprado] = agenda.fields;
    if (!oferta || !comprado) throw new Error("the collection has both boxes");
    expect(rowBox(agenda, row({}), comprado)).toBeUndefined();
    expect(rowBox(agenda, row({ comprado: false }), comprado)).toBe(comprado);
    expect(rowBox(agenda, row({}), oferta)).toBe(oferta);
  });
});
