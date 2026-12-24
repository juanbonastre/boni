// Answers that come out of order: only one read later than the one shown is shown.
import { expect, it } from "vitest";
import { newest } from "./newest.ts";

it("an answer asked for before the one shown is not shown, however late it comes; one asked for after is (task 253)", () => {
  const ask = newest();
  const first = ask();
  const second = ask();
  const third = ask();
  expect(second()).toBe(true);
  expect(first()).toBe(false);
  expect(third()).toBe(true);
  // One that never came (no connection) holds nothing.
  ask();
  expect(ask()()).toBe(true);
});
