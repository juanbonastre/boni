/** The calls from a low part of the store to one above it (`above.ts`): each has its function once the store is loaded. */
import { expect, it } from "vitest";
import "../store.ts";
import { above, notYet } from "./above.ts";

it("T-30 · every call to a part above has that part's function once the store is loaded", () => {
  const { madeHere, ...calls } = above;
  const all = [...Object.values(calls), madeHere.wrote, madeHere.own];
  expect(all.length).toBeGreaterThan(5);
  for (const call of all) {
    expect(call).toBeTypeOf("function");
    expect(call).not.toBe(notYet);
  }
});
