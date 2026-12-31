/** T-31: each action over the screen comes to the app as a part of the answer, by a name the app keeps. */
import { CODE_COMPONENTS } from "@boni/entities/shared";
import { expect, it } from "vitest";
import { testRegistry } from "./fixture.ts";

it("T-31 · an action over the screen is a part the app knows", () => {
  const names = testRegistry()
    .all()
    .filter((t) => t.effect === "screen")
    .map((t) => t.name);
  expect(names.length).toBeGreaterThan(3);
  for (const name of names) {
    expect(name).toMatch(/^screen\./);
    expect(CODE_COMPONENTS).toContain(name.slice(7));
  }
});
