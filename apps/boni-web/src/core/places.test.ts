/** What Back returns to: an automation's page without what is done only once on opening it. */
import { expect, it } from "vitest";
import { leftPlace, shownOnce } from "./places.ts";

const cell = { step: "s_uno", collection: "tareas", action: "create" as const };

it("AU-209 · gone back to, an automation does not open the cell again nor run again, and keeps the run it showed", () => {
  const view = { kind: "flows", automation: "a_uno", cell } as const;
  expect(shownOnce(view)).toEqual({ kind: "flows", automation: "a_uno" });
  expect(shownOnce({ ...view, runs: { run: "r_uno", start: 3 } })).toEqual({
    kind: "flows",
    automation: "a_uno",
    runs: { run: "r_uno" },
  });
  const [kept] = leftPlace([], { tab: "pages", view, phone: false, top: 0 });
  expect(kept?.view).toEqual({ kind: "flows", automation: "a_uno" });
});
