/** The writes of a device that are over (D-119): what is known of a name, and for how long. */
import { expect, it } from "vitest";
import { openUserStore } from "./store.ts";

const KEPT = 5000;

it("D-119 · a write is over once, one another took the place of stays so, and its name is forgotten in time", () => {
  const store = openUserStore(":memory:");
  const { settledWrite, settleWrite } = store.journal;
  expect(settledWrite("a")).toBeNull();
  settleWrite("a", "in", 1000, KEPT);
  expect(settledWrite("a")).toBe("in");
  settleWrite("a", "over", 1001, KEPT);
  settleWrite("a", "in", 1002, KEPT);
  expect(settledWrite("a")).toBe("over");
  settleWrite("b", "in", 1002 + KEPT, KEPT);
  expect(settledWrite("a")).toBe("over");
  settleWrite("c", "in", 1003 + KEPT, KEPT);
  expect([settledWrite("a"), settledWrite("b")]).toEqual([null, "in"]);
  // Not a change of his: it is in no log.
  expect(store.version()).toBe(0);
  store.close();
});
