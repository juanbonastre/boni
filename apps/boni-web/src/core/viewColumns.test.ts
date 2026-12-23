import type { FilterItem } from "@boni/views";
import { expect, it } from "vitest";
import { filterBack } from "./viewColumns.ts";

/** Filters taken off a view and brought back (problem 534). */
const read: FilterItem = { field: "f_estado", op: "is", value: "o_leido" };
const long: FilterItem = { field: "f_paginas", op: "gt", value: 300 };
const either = (...rules: (typeof read)[]) => ({ join: "or", rules }) as FilterItem;

it("problem 534 · a filter comes back where it was, and one put on or taken off meanwhile stays so", () => {
  const later: FilterItem = { field: "f_titulo", op: "contains", value: "ray" };
  expect(filterBack([read, long], [long], [long])).toEqual([read, long]);
  expect(filterBack([read], undefined, undefined)).toEqual([read]);
  expect(filterBack([read, long], [long], [long, later])).toEqual([read, long, later]);
  expect(filterBack([read, long], [long], undefined)).toEqual([read]);
});

it("problem 534 · a rule of an advanced filter comes back in it, never beside it", () => {
  const whole = either(read as never, long as never);
  const less = either(read as never);
  expect(filterBack([whole], [less], [less])).toEqual([whole]);
  // Its other rule changed since: it stays changed, and there is still one advanced filter.
  const other = { ...read, op: "not" as const };
  expect(filterBack([whole], [less], [either(other as never)])).toEqual([
    either(other as never, long as never),
  ]);
});
