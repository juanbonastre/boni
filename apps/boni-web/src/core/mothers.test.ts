// What a row of «Mis datos» can go inside (problem 186).
import { SYS } from "@boni/views";
import { expect, it } from "vitest";
import type { DataRow, DataType } from "./agent.ts";
import { mothersFor } from "./mothers.ts";

const D = SYS.data;
const id = (x: string) => D.row + x;
const row = (x: string, kind: string, mother?: string): DataRow => ({
  id: id(x),
  updated: 0,
  values: { [D.title]: x, [D.kind]: kind, ...(mother ? { [D.mother]: id(mother) } : {}) },
});

it("problem 186 · only its own kind, never itself nor what is inside it, nor where a field of its own is another kind", () => {
  const rows = [
    row("a", D.collection),
    row("daughter", D.collection, "a"),
    row("grand", D.collection, "daughter"),
    row("b", D.collection),
    row("clash", D.collection),
    row("page", D.page),
    row("page2", D.page, "page"),
    row("boni", D.boni),
  ];
  const type = (x: string, kind: string) =>
    ({ id: x, name: x, fields: [{ id: "f_1", name: "f", type: kind }] }) as unknown as DataType;
  const types = [type("a", "text"), type("b", "text"), type("clash", "number")];
  const of = (x: string) => [...mothersFor(id(x), rows, types)].map((r) => r.slice(D.row.length));
  expect(of("a")).toEqual(["b"]);
  expect(of("grand")).toEqual(["a", "daughter", "b", "clash"]);
  expect(of("page")).toEqual([]);
  expect(of("page2")).toEqual(["page"]);
});
