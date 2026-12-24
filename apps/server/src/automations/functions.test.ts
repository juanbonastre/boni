// «Funciones» over the real store and the real box (docs/automatizaciones.md AU-147, phase F19): kept, tried with their
// own tests, called by a step, copied into the version that is published and refused where they must be. The box is
// apps/sandbox's own door on a socket of the test; the collections are shaped like the user's (seed.test-util.ts).
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { ToolRegistry } from "@boni/agent";
import {
  AGENT_PARAMS,
  type Automation,
  CODE_LIMITS,
  CODE_TYPE,
  FUNCTION_LIMITS,
  type FunctionDoc,
  newConnection,
  savedTool,
} from "@boni/automations";
import { startBox } from "@boni/sandbox-runner/src/server.ts";
import type { UserStore } from "@boni/store";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { runAction } from "../actions.ts";
import { proposalDoc } from "./assistant.ts";
import { sandboxBox } from "./box.ts";
import { functionsView, keepFunction, setFunctionDeleted, testFunction } from "./functions.ts";
import { docHash, publish, publishView, runPublished, versionOf } from "./publish.ts";
import { docOf, folder, HAND, OWNER, ok, SHARED, type StepSpec } from "./run.test-util.ts";
import { automationView, createAutomation, keepDraft, testAutomation } from "./service.ts";

const files = folder("funciones");
const socket = join(files.dir, "caja.sock");
let close: () => Promise<unknown>;
let store: UserStore;
beforeAll(async () => {
  const b = await startBox(socket, { workers: 1 });
  close = () => b.close();
});
afterAll(async () => {
  await close();
  files.done();
});
beforeEach(() => {
  store = files.store();
});
const box = () => sandboxBox({ socket });

const vat = (code = "return $json.importe * 0.5;"): FunctionDoc => ({
  name: "iva",
  inputs: [{ name: "importe", type: "number" }],
  code,
  about: "La mitad",
  tests: [{ name: "cien", inputs: { importe: 100 }, gives: 50 }],
});
const counts: FunctionDoc = {
  name: "cuantos",
  inputs: [],
  code: "return $col('Pedido').find().length;",
  about: "",
  tests: [{ name: "hoy", inputs: {}, gives: 2 }],
};
const CALL: StepSpec[] = [
  ["Inicio", "manual"],
  ["Código", CODE_TYPE, { source: "return [{ total: $fn('iva', { importe: 100 }) }];" }],
];
function made(steps: StepSpec[]) {
  const ids = new Map<string, string>();
  const view = ok(createAutomation(store, docOf(steps, ids), HAND));
  return { id: view.id, step: (name: string) => ids.get(name) as string, doc: view.automation };
}
const publishNow = (id: string) =>
  ok(publish(store, id, { rev: ok(automationView(store, id)).rev }, OWNER));
/** What the version that runs gives in its «Código», for real. */
async function runs(a: ReturnType<typeof made>) {
  const r = `r_${randomBytes(8).toString("hex")}`;
  const e = ok(
    await runPublished(
      store,
      a.id,
      { trigger: a.step("Inicio"), fields: {} },
      OWNER,
      r,
      box(),
      {},
      "user",
    ),
  );
  return e.steps[a.step("Código")]?.out.main?.[0]?.json;
}

describe("AU-147: «Funciones»", () => {
  it("AU-147 · D-87 · changing a function does not change what already runs: the published version calculates what it did until it is published again", async () => {
    const kept = ok(keepFunction(store, { fn: vat() }, OWNER));
    const a = made(CALL);
    publishNow(a.id);
    expect(await runs(a)).toEqual({ total: 50 });
    const first = ok(versionOf(store, a.id, 1)).automation;
    expect(first.functions).toEqual([{ name: "iva", inputs: vat().inputs, code: vat().code }]);

    ok(keepFunction(store, { id: kept.id, rev: 1, fn: vat("return $json.importe * 2;") }, OWNER));
    expect(await runs(a)).toEqual({ total: 50 });
    // The draft, tried, has the one of now; the screen says what changed and the function's who is behind.
    const tested = ok(
      await testAutomation(store, a.id, { trigger: a.step("Inicio"), fields: {} }, OWNER, box()),
    );
    expect(tested.state).toBe("done");
    expect(ok(publishView(store, a.id))).toMatchObject({
      same: false,
      diff: { functions: ["iva"], changed: [] },
    });
    expect(functionsView(store).functions[0]?.usedBy).toEqual([
      { id: a.id, name: "Revisar pedidos", behind: true },
    ]);
    // Deleted, the version still runs; the draft is marked and cannot be published.
    ok(setFunctionDeleted(store, kept.id, true, OWNER));
    expect(await runs(a)).toEqual({ total: 50 });
    expect(publish(store, a.id, { rev: ok(automationView(store, a.id)).rev }, OWNER)).toMatchObject(
      { refused: "blocked", problems: [{ code: "code.unknownFunction" }] },
    );
    ok(setFunctionDeleted(store, kept.id, false, OWNER));

    publishNow(a.id);
    expect(await runs(a)).toEqual({ total: 200 });
    expect(functionsView(store).functions[0]?.usedBy[0]?.behind).toBe(false);
    // Going back to the first version brings its functions too.
    ok(publish(store, a.id, { version: 1 }, OWNER));
    expect(await runs(a)).toEqual({ total: 50 });
  });

  it("AU-147 · AU-95 · one that changed, or was deleted, since «Publicar» was opened stops it and says which; looked at again, it is published", () => {
    const kept = ok(keepFunction(store, { fn: vat() }, OWNER));
    const a = made(CALL);
    const shown = ok(publishView(store, a.id));
    expect(Object.keys(shown.functions)).toEqual(["iva"]);
    // What does not run of it (what it is for, its tests) is no change.
    ok(keepFunction(store, { id: kept.id, rev: 1, fn: { ...vat(), about: "Otra" } }, OWNER));
    expect(publishView(store, a.id)).toMatchObject({ functions: shown.functions });
    ok(keepFunction(store, { id: kept.id, rev: 2, fn: vat("return 0;") }, OWNER));
    const asked = { rev: shown.rev, functions: shown.functions };
    const no = { refused: "function-changed", names: ["iva"] };
    expect(publish(store, a.id, asked, OWNER)).toEqual(no);
    ok(setFunctionDeleted(store, kept.id, true, OWNER));
    expect(publish(store, a.id, asked, OWNER)).toEqual(no);
    ok(setFunctionDeleted(store, kept.id, false, OWNER));
    expect(versionOf(store, a.id, 1)).toEqual({ error: "not-found" });

    const now = ok(publishView(store, a.id));
    ok(publish(store, a.id, { rev: now.rev, functions: now.functions }, OWNER));
    // An old version keeps its own, whatever «Funciones» has now.
    expect(ok(publishView(store, a.id, 1)).functions).toEqual(now.functions);
  });

  it("AU-147: the draft never holds a copy, whoever sends one, and changing a function makes its callers' tests old", async () => {
    const kept = ok(keepFunction(store, { fn: vat() }, OWNER));
    const a = made(CALL);
    const mine: Automation = {
      ...a.doc,
      functions: [{ name: "iva", inputs: vat().inputs, code: "return 999;" }],
    };
    ok(keepDraft(store, a.id, mine, HAND));
    expect(ok(automationView(store, a.id)).automation).not.toHaveProperty("functions");
    ok(await testAutomation(store, a.id, { trigger: a.step("Inicio"), fields: {} }, OWNER, box()));
    const stale = () => ok(automationView(store, a.id)).tests[a.step("Código")]?.stale;
    expect(stale()).toBe(false);
    ok(keepFunction(store, { id: kept.id, rev: 1, fn: vat("return 1;") }, OWNER));
    expect(stale()).toBe(true);
    // One that calls none is what it was: its document and so its print carry nothing new.
    const none = made([["Inicio", "manual"]]);
    publishNow(none.id);
    expect(ok(versionOf(store, none.id, 1)).hash).toBe(docHash(none.doc));
  });

  it("AU-147: runs its own tests in the box, and says what each gave or the line it failed at", async () => {
    const fn = vat("if ($json.importe === null) throw new Error('sin importe');\nreturn 50;");
    fn.tests = [
      { name: "bien", inputs: { importe: 100 }, gives: 50 },
      { name: "mal", inputs: { importe: 1 }, gives: 1 },
      { name: "vacío", inputs: {}, gives: 0 },
    ];
    const r = ok(await testFunction(store, fn, OWNER, box()));
    expect(r.results.slice(0, 2)).toEqual([
      { ok: true, got: 50 },
      { ok: false, got: 50 },
    ]);
    // The line it says is the function's, never the call's.
    expect(r.results[2]).toMatchObject({ ok: false });
    expect(r.results[2]?.error?.why).toMatchObject({ code: "code.threw" });
    expect(r.results[2]?.error?.why?.detail).toEqual({ message: "iva, línea 1: sin importe" });
    // One that reads collections reads them in its test too, as the owner's hand, and nothing is written.
    expect(ok(await testFunction(store, counts, OWNER, box())).results).toEqual([
      { ok: true, got: 2 },
    ]);
  });

  it("AU-147: reads by the connections of the step that calls it, never by others", async () => {
    ok(keepFunction(store, { fn: counts }, OWNER));
    const source = "return [{ total: $fn('cuantos') }];";
    const a = made([
      ["Inicio", "manual"],
      ["Código", CODE_TYPE, { source }],
    ]);
    const rev = () => ok(automationView(store, a.id)).rev;
    expect(publish(store, a.id, { rev: rev() }, OWNER)).toMatchObject({
      refused: "blocked",
      problems: [{ code: "code.notConnected" }],
    });
    const doc = structuredClone(a.doc);
    for (const s of doc.steps) if (s.type === CODE_TYPE) s.connections = [newConnection("pedido")];
    ok(keepDraft(store, a.id, doc, HAND));
    publishNow(a.id);
    expect(await runs(a)).toEqual({ total: 2 });
  });

  it("AU-147: is kept only from a personal device, without problems, with a name of its own and over what was read", () => {
    expect(keepFunction(store, { fn: vat() }, SHARED)).toEqual({ refused: "not-personal" });
    expect(keepFunction(store, { fn: vat("return (;") }, OWNER)).toMatchObject({
      refused: "blocked",
      problems: [{ code: "code.syntax" }],
    });
    expect(keepFunction(store, { fn: { ...vat(), name: "con espacio" } }, OWNER)).toEqual({
      error: "bad-request",
    });
    const kept = ok(keepFunction(store, { fn: vat() }, OWNER));
    expect(keepFunction(store, { fn: vat() }, OWNER)).toEqual({ refused: "taken" });
    ok(keepFunction(store, { id: kept.id, rev: 1, fn: vat("return 1;") }, OWNER));
    expect(keepFunction(store, { id: kept.id, rev: 1, fn: vat("return 2;") }, OWNER)).toEqual({
      refused: "stale",
    });
    ok(setFunctionDeleted(store, kept.id, true, OWNER));
    ok(keepFunction(store, { fn: vat() }, OWNER));
    expect(setFunctionDeleted(store, kept.id, false, OWNER)).toEqual({ refused: "taken" });
  });

  it("AU-147: over a limit it says which and keeps nothing: the 201st, also by «Deshacer», its code and a test's values", async () => {
    const max = FUNCTION_LIMITS.functions;
    const kept = Array.from({ length: max }, (_, i) =>
      ok(keepFunction(store, { fn: { ...vat(), name: `f${i}` } }, OWNER)),
    );
    expect(keepFunction(store, { fn: vat() }, OWNER)).toEqual({ refused: "full", max });
    const first = kept[0]?.id as string;
    ok(setFunctionDeleted(store, first, true, OWNER));
    const iva = ok(keepFunction(store, { fn: vat() }, OWNER));
    expect(setFunctionDeleted(store, first, false, OWNER)).toEqual({ refused: "full", max });
    expect(functionsView(store).functions).toHaveLength(max);
    const over = (fn: FunctionDoc) => keepFunction(store, { id: iva.id, rev: 1, fn }, OWNER);
    expect(over(vat(`return 1;${" ".repeat(CODE_LIMITS.sourceChars)}`))).toMatchObject({
      refused: "blocked",
      problems: [{ code: "code.long" }],
    });
    const long = "a".repeat(FUNCTION_LIMITS.testChars);
    expect(over({ ...vat(), tests: [{ name: "", inputs: {}, gives: long }] })).toEqual({
      error: "bad-request",
    });
    // Trying one brings its code with it: only from a personal device.
    expect(await testFunction(store, vat(), SHARED, box())).toEqual({ refused: "not-personal" });
  });

  it("AU-147: an «Agente»'s tool that is one follows it in the draft, and the version keeps the one it was published with", () => {
    const kept = ok(keepFunction(store, { fn: vat() }, OWNER));
    const a = made([
      ["Inicio", "manual"],
      ["Agente", "agent", { instructions: "Suma", [AGENT_PARAMS.tools]: [savedTool(vat())] }],
    ]);
    const code = (doc: Automation) =>
      (doc.steps[1]?.params[AGENT_PARAMS.tools] as { code: string }[] | undefined)?.[0]?.code;
    ok(keepFunction(store, { id: kept.id, rev: 1, fn: vat("return 3;") }, OWNER));
    expect(code(ok(automationView(store, a.id)).automation)).toBe("return 3;");
    expect(functionsView(store).functions[0]?.usedBy).toEqual([
      { id: a.id, name: "Revisar pedidos", behind: false },
    ]);
  });

  it("AU-147: a model's proposal calls the owner's functions by name, never code it brings as one", () => {
    ok(keepFunction(store, { fn: vat() }, OWNER));
    const doc = docOf(CALL, new Map());
    const p = proposalDoc(store, new ToolRegistry(), {
      automation: { ...doc, functions: [{ name: "iva", inputs: [], code: "return 1;" }] },
    });
    expect(p.ok && p.automation.functions?.[0]?.code).toBe(vat().code);
  });

  it("AU-147: the route's action keeps, lists, tries and deletes one, and answers the refusals", async () => {
    const act = (name: string, args: Record<string, unknown>, trust: "personal" | "shared") =>
      runAction(name, args, { store, trust, device: "d_portatil", zone: "Europe/Madrid" });
    const saved = await act("automations.function", { do: "save", fn: vat() }, "personal");
    expect(saved).toMatchObject({ out: { rev: 1 } });
    const { id } = (saved as { out: { id: string } }).out;
    expect(await act("automations.read", { id: "x", part: "functions" }, "shared")).toMatchObject({
      out: { functions: [{ id, rev: 1, fn: { name: "iva" }, usedBy: [] }] },
    });
    expect(await act("automations.function", { do: "delete", id }, "shared")).toMatchObject({
      out: { refused: "not-personal" },
    });
    expect(await act("automations.function", { do: "delete", id }, "personal")).toMatchObject({
      out: { ok: true },
    });
    expect(await act("automations.function", { do: "nada", id }, "personal")).toMatchObject({
      error: "bad-argument",
    });
  });
});
