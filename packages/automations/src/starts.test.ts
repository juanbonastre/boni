/**
 * AU-139: the one list of what starts an automation is the catalogue's own, so a new trigger, or a new option of «La
 * pueden iniciar», that is not in it fails here; and AU-142: which ones the assistant may start.
 */
import { describe, expect, it } from "vitest";
import { callTrigger } from "./calls.ts";
import { paramsOf, TRIGGERS } from "./catalogue.ts";
import type { Automation, Step } from "./format.ts";
import { START_FROM, STARTS_FROM } from "./pageShow.ts";
import { assistantTrigger, STARTERS, startersOf } from "./starts.ts";

const step = (id: string, type: string, params: object = {}): Step =>
  ({ id, name: id, type, params }) as Step;
const doc = (...steps: Step[]) => ({ steps }) as Pick<Automation, "steps">;

describe("what starts an automation (AU-139)", () => {
  it("AU-139 · the list has every trigger of the catalogue and every option of «La pueden iniciar», and nothing else", () => {
    const listed = Object.values(STARTERS);
    expect([...new Set(listed.map((s) => s.trigger))].sort()).toEqual([...TRIGGERS].sort());
    expect(listed.flatMap((s) => (s.open ? [s.open] : [])).sort()).toEqual([...STARTS_FROM].sort());
    const manual = paramsOf(step("a", "manual")).find((p) => p.key === START_FROM);
    expect(manual).toMatchObject({ options: [...STARTS_FROM] });
  });

  it("AU-139 · a document says each of its triggers, and of the user's, who else may start it", () => {
    const a = doc(
      step("a", "manual", { [START_FROM]: ["assistant", "page"] }),
      step("b", "schedule"),
      step("c", "collection"),
    );
    expect(startersOf(a)).toEqual([
      { by: "hand", step: "a" },
      { by: "page", step: "a" },
      { by: "assistant", step: "a" },
      { by: "schedule", step: "b" },
    ]);
  });

  it("AU-142 · AU-111 · the assistant starts one only by a «Disparado por el usuario» that says so: not one open to pages or automations, nor another trigger", () => {
    const open = step("a", "manual", { [START_FROM]: ["assistant"] });
    expect(assistantTrigger(doc(open))?.id).toBe("a");
    expect(callTrigger(doc(open))).toBeUndefined();
    for (const s of [
      step("a", "manual"),
      step("a", "manual", { [START_FROM]: ["page", "automation"] }),
      step("a", "manual", { [START_FROM]: "assistant" }),
      step("a", "schedule", { [START_FROM]: ["assistant"] }),
    ])
      expect(assistantTrigger(doc(s))).toBeUndefined();
  });
});
