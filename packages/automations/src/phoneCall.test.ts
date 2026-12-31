// «Llamada» in the «Por dónde» of a «Preguntar» (docs/llamadas.md, D-127): what a document must be for Boni to ring the
// owner's phone, and what the run keeps of it. The engine runs with its effects injected and the fake clock of
// run.test-util; the ringing itself is the server's (apps/server/src/calls.test.ts).
import { label } from "@boni/entities";
import { describe, expect, it } from "vitest";
import { sketch } from "./automation.test-util.ts";
import { paramsOf } from "./catalogue.ts";
import { type Execution, resume, run } from "./engine.ts";
import type { Automation } from "./format.ts";
import { ANSWER_FIELD, ASK_TYPE, askNotice, NOTIFY_TYPE } from "./people.ts";
import { asksByCall, CALL_ANSWERS, notRinging, RING_LIMITS } from "./phoneCall.ts";
import { deps, OWN } from "./run.test-util.ts";
import { validate } from "./validate.ts";
import { stopsRun } from "./versions.ts";

const HAND = label("user", "personal", [{ kind: "user-edit", id: "d_ejemplo" }]);
/** What a locked phone's answer carries: anyone may have picked it up. */
const ROOM = label("ambient", "personal", [{ kind: "user-edit", id: "d_ejemplo" }]);
const DAILY = { rules: [{ key: "r_1", every: "day", at: "18:00" }] };

/** «Cada tarde» (this trigger) → «Preguntar» by a call, with these params over a good one. */
function calling(params: Record<string, unknown> = {}, extra: [string, string, object][] = []) {
  const s = sketch(373)
    .step("Cada tarde", "schedule", DAILY as never)
    .step("Preguntar", ASK_TYPE, {
      question: "¿Qué ha quedado pendiente?",
      answer: "text",
      via: ["inbox", "call"],
      ...params,
    } as never);
  for (const [name, type, p] of extra) s.step(name, type, p as never);
  s.arrow("Cada tarde", "Preguntar");
  return { automation: s.build(), id: s.id("Preguntar"), start: s.id("Cada tarde") };
}
const problems = (a: Automation) =>
  validate(a, { collection: () => undefined, people: true, webs: [] } as never)
    .filter((p) => p.code.startsWith("call."))
    .map(
      (p) => `${p.code}${p.param ? `:${p.param}` : ""}${p.detail?.name ? `:${p.detail.name}` : ""}`,
    );

describe("a question asked by a call (D-127)", () => {
  it("D-127 · only «Preguntar» can call, with the name he gives the call; «Avisar» keeps its two ways", () => {
    const keys = (type: string, params: object) =>
      paramsOf({ id: "s_p", name: "Paso", type, params } as never);
    const via = (type: string) => keys(type, {}).find((p) => p.key === "via");
    expect(via(ASK_TYPE)).toMatchObject({ options: ["notification", "inbox", "call"] });
    expect(via(NOTIFY_TYPE)).toMatchObject({ options: ["notification", "inbox"] });
    const has = (v: string[]) => keys(ASK_TYPE, { via: v }).some((p) => p.key === "callName");
    expect(has(["inbox", "call"])).toBe(true);
    expect(has(["inbox"])).toBe(false);
  });

  it("D-127 · it publishes only when nothing but an hour of his or his own hand may start the automation", () => {
    expect(problems(calling().automation)).toEqual([]);
    expect(problems(calling({}, [["A mano", "manual", {}]]).automation)).toEqual([]);
    // A situation of his, told by his own phone.
    const car = ["En el coche", "situation", { situation: "s_coche" }] as [string, string, object];
    expect(problems(calling({}, [car]).automation)).toEqual([]);
    for (const [name, type, params] of [
      ["Al llegar un correo", "boni.mail", {}],
      ["Al cambiar", "change", {}],
      ["Al llamarla otra", "manual", { startFrom: ["automation"] }],
      ["Desde el asistente", "manual", { startFrom: ["assistant"] }],
      ["Desde una página", "manual", { startFrom: ["page"] }],
    ] as [string, string, object][]) {
      const a = calling({}, [[name, type, params]]).automation;
      // Any other trigger, reached or not: an arrow is drawn in a moment.
      const known = notRinging(a);
      expect(known?.name, type).toBe(name);
      expect(problems(a), type).toEqual([`call.start:via:${name}`]);
    }
    // Without «Llamada», what starts it is free.
    const free = calling({ via: ["inbox"] }, [
      ["Desde una página", "manual", { startFrom: ["page"] }],
    ]);
    expect(problems(free.automation)).toEqual([]);
  });

  it("D-127 · what is said aloud is fixed in the step, and what is asked can be answered by voice", () => {
    const expr = { expr: "{{ $('Cada tarde').first().at }}" };
    for (const [params, found] of [
      [{ question: expr }, "call.fixed:question"],
      [{ callName: expr }, "call.fixed:callName"],
      [{ answer: "one", options: expr }, "call.fixed:options"],
      [{ answer: "one", options: ["sí", expr] }, "call.fixed:options"],
      [{ question: "¿?".padEnd(RING_LIMITS.question + 1, "a") }, "call.long:question"],
      [{ callName: "a".repeat(RING_LIMITS.name + 1) }, "call.long:callName"],
      [{ answer: "several", options: ["a", "b"] }, "call.answer:answer"],
      [{ answer: "date" }, "call.answer:answer"],
      [{ answer: "one", options: ["a", "b", "c", "d", "e", "f"] }, "call.options:options"],
      [{ mode: "perRow" }, "call.once:mode"],
      [{ personal: true }, "call.personal:personal"],
    ] as const)
      expect(problems(calling(params).automation), found).toContain(found);
    for (const answer of CALL_ANSWERS)
      expect(problems(calling({ answer, options: ["a", "b", "c", "d", "e"] }).automation)).toEqual(
        [],
      );
  });

  const go = (a: ReturnType<typeof calling>): Promise<Execution> =>
    run(
      { automation: a.automation, trigger: a.start, fields: { json: {}, label: OWN }, test: false },
      deps({ people: { notify: async () => {}, waiting: () => 0 } }),
    );
  const answered = async (a: ReturnType<typeof calling>, value: unknown, over: object) => {
    const kept = JSON.parse(JSON.stringify(await go(a))) as Execution;
    const e = await resume(
      { automation: a.automation, trigger: a.start, fields: { json: {}, label: OWN }, test: false },
      deps({ people: { notify: async () => {}, waiting: () => 0 } }),
      kept,
      { [a.id]: [{ value, ...over } as never] },
    );
    const { ask, out } = e.steps[a.id] ?? {};
    return { marked: ask?.overheard, label: out?.main?.[0]?.fields?.[ANSWER_FIELD]?.label };
  };

  it("D-127 · an answer said to a locked phone carries the room's label whatever was chosen, and the run keeps that it was; unlocked, it is his as if written", async () => {
    for (const [answer, value] of [
      ["yesNo", true],
      ["one", "a"],
      ["text", "comprar tiza"],
    ] as const) {
      const a = calling({ answer, ...(answer === "one" ? { options: ["a", "b"] } : {}) });
      const locked = await answered(a, value, { by: ROOM, overheard: true });
      expect([locked.label?.integrity, locked.marked], answer).toEqual(["ambient", true]);
      const open = await answered(a, value, { by: HAND });
      expect(open.label?.integrity, answer).not.toBe("ambient");
      expect(open.marked, answer).toBeUndefined();
    }
  });

  it("D-171 · «Llamar también durante…» names situations of his, each once and there; the run keeps them, and only with «Llamada»", async () => {
    const found = (callDuring: unknown) =>
      validate(calling({ callDuring }).automation, {
        collection: () => undefined,
        people: true,
        webs: [],
        situation: (id: string) => id !== "s_borrada",
      } as never)
        .filter((p) => p.param === "callDuring")
        .map((p) => p.code);
    expect(found(["s_coche", "s_clase"])).toEqual([]);
    expect(found([])).toEqual([]);
    expect(found(["s_coche", "s_borrada"])).toEqual(["situation.unknown"]);
    for (const bad of ["s_coche", ["s_coche", "s_coche"], [1]])
      expect(found(bad), JSON.stringify(bad)).toEqual(["param.value"]);
    // One he deleted later does not stop the automation: its call no longer rings in it, and that is all.
    expect(stopsRun({ code: "situation.unknown", detail: { gone: 1 } })).toBe(false);
    expect(stopsRun({ code: "situation.unknown" })).toBe(true);
    const kept = async (params: Record<string, unknown>) => {
      const a = calling(params);
      return (await go(a)).steps[a.id]?.ask?.callDuring;
    };
    expect(await kept({ callDuring: ["s_coche"] })).toEqual(["s_coche"]);
    expect(await kept({})).toBeUndefined();
  });

  it("D-127 · the run keeps the call's name, and its notification leaves the phone alone: only the computer shows it", async () => {
    const a = calling({ via: ["notification", "call"], callName: "Clases" });
    expect(asksByCall(a.automation.steps.find((s) => s.id === a.id) as never)).toBe(true);
    const ask = (await go(a)).steps[a.id]?.ask as never as Parameters<typeof askNotice>[2];
    expect(ask).toMatchObject({ via: ["notification", "call"], callName: "Clases" });
    expect(askNotice("a_1", a.id, ask, OWN)).toMatchObject({ where: "desktop" });
    expect(askNotice("a_1", a.id, { ...ask, where: "phone" }, OWN)).toBeNull();
  });
});
