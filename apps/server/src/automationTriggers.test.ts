/** Which automations have no «Ejecutar» in their row: those only Boni's code starts (AU-220; problem 129). */
import { BONI_TRIGGER_OWNER } from "@boni/automations";
import { expect, it } from "vitest";
import { automationTriggerWords } from "./automationsCollection.ts";
import { startsByBoni, triggerId } from "./automationTriggers.ts";

it("problem 129 · a row started only by Boni's code says so; one by hand, by the clock or not published does not", () => {
  const option = (type: string | null) => triggerId(automationTriggerWords(type));
  for (const type of Object.keys(BONI_TRIGGER_OWNER))
    expect(startsByBoni(option(type)), type).toBe(true);
  for (const type of ["manual", "schedule", null]) expect(startsByBoni(option(type))).toBe(false);
  expect(startsByBoni(null)).toBe(false);
});
