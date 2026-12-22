import { expect, it } from "vitest";
import { limitPassed } from "./cutPaste.ts";

it("problem 66 · a paste is cut when what stays of the field and what comes pass its limit", () => {
  const field = { value: "Acta", selectionStart: 4, selectionEnd: 4, maxLength: 10 };
  expect(limitPassed(field, " de hoy")).toBe(10);
  expect(limitPassed(field, " de ho")).toBeNull();
  // Over the whole name: only what comes counts.
  expect(limitPassed({ ...field, selectionStart: 0 }, "Diez justo")).toBeNull();
  expect(limitPassed({ ...field, maxLength: -1 }, "x".repeat(99))).toBeNull();
});
