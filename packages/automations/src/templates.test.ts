// The templates «Nueva» offers (docs/automatizaciones.md AU-146; templates.ts), as pure data: each makes a draft of the
// format whose only problems are what it leaves to choose, names nothing of the owner's and carries no «Sí».
import { describe, expect, it } from "vitest";
import { collection, ids, knowing, sketch } from "./automation.test-util.ts";
import { type Automation, parseAutomation, type Step } from "./format.ts";
import type { CodeContext } from "./javascript.ts";
import { TEMPLATE_CITES, TEMPLATES, templateDoc, templateTypes } from "./templates.ts";
import { validate } from "./validate.ts";
import { lowerYes } from "./writes.ts";

/** Validation as an account with models and people has it, with one collection of invented keys. */
const context: CodeContext = {
  ...knowing(collection(ids(3), ["text"])),
  collectionNamed: () => undefined,
  ai: true,
  people: true,
  calls: () => undefined,
};
/** What each text cites, as the app words them. */
const SAID: Record<string, string> = {
  "tell.text": `Hay ${TEMPLATE_CITES.count}`,
  "week.text": TEMPLATE_CITES.summaries,
  "failed.text": `${TEMPLATE_CITES.name}: ${TEMPLATE_CITES.reason}`,
};
const made = (key: string): Automation => {
  const t = TEMPLATES.find((x) => x.key === key);
  if (!t) throw new Error(`no template ${key}`);
  let n = 0;
  return templateDoc(t, {
    name: "Ejemplo",
    say: (w) => SAID[`${key}.${w}`] ?? w,
    newId: () => `s_${++n}`,
    nameOf: (s: Step) => `${s.type} ${n}`,
  });
};
/** What each leaves to choose: the parameter of each step, in order. */
const LEFT: Record<string, string[]> = {
  tell: ["collection collection"],
  week: ["collection collection", "summarize text"],
  sort: ["collection collection", "classify text", "collection collection", "collection fields"],
  ask: ["collection collection", "collection fields"],
  failed: [],
};

describe("AU-146: templates", () => {
  it.each(TEMPLATES.map((t) => t.key))(
    "AU-146: «%s» is a draft of the format, and validation says only what is left to choose",
    (key) => {
      const a = made(key);
      expect(parseAutomation(JSON.parse(JSON.stringify({ ...a, id: "a_1" })))).toEqual({
        ...a,
        id: "a_1",
      });
      const byId = new Map(a.steps.map((s) => [s.id, s.type]));
      const errors = validate(a, context).filter((p) => p.severity === "error");
      expect(errors.filter((p) => p.code !== "param.required")).toEqual([]);
      const left = errors.map((p) => `${byId.get(p.step as string)} ${p.param}`);
      expect(left.sort()).toEqual([...(LEFT[key] as string[])].sort());
    },
  );

  it("AU-146 · D-14 · none names a collection, and AU-188 · a template arrives with every «Sí» lowered: what it saves asks", () => {
    let writes = 0;
    for (const t of TEMPLATES) {
      const a = made(t.key);
      for (const s of a.steps) {
        expect(s.params.collection, t.key).toBeUndefined();
        if (s.params.permission === undefined) continue;
        writes++;
        expect(s.params.permission, t.key).toBe("ask");
      }
      expect(lowerYes(a)).toBe(a);
    }
    expect(writes).toBe(2);
    // The same step added by his hand is born with «Sí» (AU-187): it is the template that lowers it.
    const hand = sketch().step("Crear", "collection", { action: "create" }).build();
    expect(hand.steps[0]?.params.permission).toBe("yes");
  });

  it("AU-146: says the step types it needs, so one a server lacks is not offered", () => {
    const failed = TEMPLATES.find((t) => t.key === "failed");
    expect(failed && templateTypes(failed)).toEqual(["failure", "notify"]);
    expect(new Set(TEMPLATES.map((t) => t.key)).size).toBe(TEMPLATES.length);
  });
});

// What is left of the phase F19 (T-10): one pending test for each of its rules.
describe("F19, not built yet", () => {
  it.todo(
    "AU-39: «Escribir con IA» proposes a code or an expression from what he asks for, and he accepts it",
  );
  it.todo(
    "AU-141: «Pedir a Boni» in the editor proposes a change of the draft, accepted step by step",
  );
  it.todo("AU-145: a package brings automations not published, and templates of its own (AU-146)");
});
