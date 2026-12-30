/** A run in words (task 90, I-27): every place names a step the same, and no tool id, `$` reference or rule code shows. */
import { describe, expect, it } from "vitest";
import { translator } from "../i18n.ts";
import { agentErrorText } from "../store.ts";
import { parseModels, type RunDetail, type RunStep } from "./agent.ts";
import {
  evalFailText,
  moneyText,
  runCopy,
  runStatusLine,
  runStepLine,
  runWords,
  stepDesc,
  stepName,
  stopStep,
  whyText,
} from "./runText.ts";

const t = translator("es");
const usd = (n: number) => `${n.toFixed(3).replace(".", ",")} US$`;

const step = (o: Partial<RunStep>): RunStep => ({
  id: "s1",
  op: "call",
  title: null,
  what: "entities.get",
  args: "",
  decision: "allow",
  rule: "P1",
  error: null,
  deps: [],
  uses: [],
  answers: [],
  ...o,
});

const run = (steps: RunStep[]): RunDetail => ({
  id: "run-1",
  status: "stopped",
  origin: "turn",
  started: Date.UTC(2026, 9, 20, 11, 30),
  finished: null,
  request: "Reenvía el informe a quien me lo pidió",
  flow: null,
  flowVersion: null,
  inputs: [],
  steps,
  read: [{ collection: "Correos", type: "t_01m6correo", titles: ["Informe mensual"], n: 3 }],
  changes: [],
  proposals: [],
  told: [],
  input: null,
  owner: "boni:chat",
  decisions: [],
  models: [
    {
      role: "planner",
      provider: "anthropic",
      model: "m-ejemplo",
      input: 1200,
      output: 80,
      cost: 0.004,
      at: 0,
    },
  ],
});

describe("a run in words", () => {
  it("names a step as the editor and the map do: a reader in a word, a tool by its title", () => {
    expect(stepName(t, { op: "read", what: "read_message" })).toBe("Lectora");
    expect(stepName(t, { op: "call", what: "entities.create", title: "Crear" })).toBe("Crear");
    // Only when Boni has no name for it, its id.
    expect(stepName(t, { op: "call", what: "mail.send", title: null })).toBe("mail.send");
    expect(stepName(t, { op: "read", what: "un_lector_nuevo" })).toBe("un_lector_nuevo");
    expect(stepName(t, { op: "ask", what: "" })).toBe(t("flows.op.ask"));
  });

  it("says what a step does in one line, when Boni has words for it", () => {
    expect(stepDesc(t, { op: "read", what: "classify" })).toBe(
      "Elige la colección; si duda, te pregunta en la Bandeja.",
    );
    expect(stepDesc(t, { op: "call", what: "mail.rule" })).toMatch(/^Si tu guía dice no leer/);
    expect(stepDesc(t, { op: "call", what: "mail.send" })).toBeNull();
    expect(stepDesc(t, { op: "ask", what: "" })).toBe("Te pregunta y espera tu respuesta.");
  });

  it("says why a step stopped in words: a safety rule, the owner's stop or a fault; never the rule's code", () => {
    expect(whyText(t, "P2-untrusted-destination")).toBe("una regla de seguridad lo impide");
    expect(whyText(t, "P20")).toBe("una regla de seguridad lo impide");
    expect(whyText(t, "stopped-by-owner")).toBe("lo paraste tú");
    // A run kept from before task 193 carries an older spelling of the same code: read by shape.
    expect(whyText(t, "stopped-by-an-older-spelling")).toBe("lo paraste tú");
    expect(whyText(t, "bad-ref")).toBe("un fallo al hacerlo");
    // What a model may read is a rule too (R…); the day's budget and a request's limits are limits, not rules.
    expect(whyText(t, "R1-private-data-to-reader")).toBe("una regla de seguridad lo impide");
    expect(whyText(t, "P13-daily-budget")).toBe("se llegó al límite de gasto de hoy");
    // The month's budget is not a limit of the day, and with no model left none failed to answer (task 316).
    expect(whyText(t, "P13-month-budget")).toBe(
      "se gastó el presupuesto del mes de Ajustes → Modelos",
    );
    expect(whyText(t, "model-none-left")).toBe(
      "te has quedado sin modelo para esto; elige uno en Ajustes → Modelos",
    );
    expect(whyText(t, "P12-steps")).toBe("se llegó a un límite de la petición");
    // A reader refused twice (AU-59): which reader, by its name, and why; an unknown reason says the shape.
    expect(whyText(t, "reader-failed:summarize:too-long")).toBe(
      "«Resumir» no dio una respuesta válida (era demasiado larga)",
    );
    expect(whyText(t, "reader-failed:read_message:shape")).toBe(
      "«Lectora» no dio una respuesta válida (no tenía la forma pedida)",
    );
    expect(whyText(t, "reader-failed:summarize_each:count")).toBe(
      "«Resumir cada uno» no dio una respuesta válida (no respondía a cada elemento)",
    );
    expect(whyText(t, "reader-failed:fill:other")).toBe(
      "«Rellenadora» no dio una respuesta válida (no tenía la forma pedida)",
    );
    expect(runStatusLine(t, "stopped:reader-failed:summarize:too-long")).toBe(
      "Parado: «Resumir» no dio una respuesta válida (era demasiado larga)",
    );
    // A model call the provider refused (task 124): its reason from the closed list; an unknown one, «refused».
    expect(whyText(t, "model-no-credit")).toBe(
      "el modelo no respondió (la cuenta del proveedor no tiene saldo)",
    );
    expect(whyText(t, "model-too-long")).toBe(
      "el modelo no respondió (la petición era demasiado larga)",
    );
    expect(whyText(t, "model-bad-option")).toBe(
      "el modelo no respondió (se pidió una opción que el modelo no acepta)",
    );
    expect(whyText(t, "model-bad-key")).toBe(
      "el modelo no respondió (la clave del proveedor no es válida)",
    );
    expect(whyText(t, "model-rate-limit")).toBe(
      "el modelo no respondió (demasiadas peticiones seguidas)",
    );
    expect(whyText(t, "model-overloaded")).toBe(
      "el modelo no respondió (el proveedor estaba saturado)",
    );
    expect(whyText(t, "model-http-400-invalid-request")).toBe(
      "el modelo no respondió (el proveedor rechazó la llamada)",
    );
    expect(whyText(t, "model-failed")).toBe(
      "el modelo no respondió (el proveedor rechazó la llamada)",
    );
    // In the chat, a reason the owner can act on is said; a passing one is «try again».
    expect(agentErrorText(t, "cannot-mark-done")).toBe(t("inbox.noDoneBox"));
    expect(agentErrorText(t, "model-no-credit")).toBe(
      "No se ha podido hacer: el modelo no respondió (la cuenta del proveedor no tiene saldo).",
    );
    expect(agentErrorText(t, "model-overloaded")).toBe(
      "El modelo no ha respondido. Inténtalo otra vez en un momento.",
    );
    // A whole run: in words on screen, with its code only in «Copiar».
    expect(runStatusLine(t, "done")).toBe("Hecho");
    expect(runStatusLine(t, "stopped")).toBe("Parado");
    expect(runStatusLine(t, "stopped:R1-private-data-to-reader")).toBe(
      "Parado: una regla de seguridad lo impide",
    );
    expect(runStatusLine(t, "stopped:R1-private-data-to-reader", true)).toBe(
      "Parado: una regla de seguridad lo impide (R1-private-data-to-reader)",
    );
    expect(runStepLine(t, { error: "P2-untrusted-destination", decision: "deny" })).toBe(
      "Parado: una regla de seguridad lo impide",
    );
    expect(runStepLine(t, { error: null, decision: null })).toBe("No llegó");
    expect(runStepLine(t, { error: null, decision: "propose" })).toBe("Propuesto");
    for (const lang of ["es", "en"] as const)
      for (const k of ["run.why.rule", "run.why.fault", "run.why.stopped-by-owner"])
        expect(translator(lang)(k), `${lang} ${k}`).not.toBe(k);
  });

  it("says dollars the same everywhere: cents, and a small amount to its first figures", () => {
    const es = (n: number) => moneyText("es", n).replace(/\s/g, " ");
    expect(es(0.004)).toBe("0,004 US$");
    expect(es(0.0021)).toBe("0,0021 US$");
    expect(es(0.41)).toBe("0,41 US$");
    expect(es(12.5)).toBe("12,50 US$");
    expect(es(0)).toBe("0,00 US$");
    expect(moneyText("en", 0.004)).toBe("US$0.004");
  });

  it("keeps the words of the request a step took, and its models by their role", () => {
    const d = run([
      step({ title: "Buscar", what: "entities.search", said: ["«informe»"] }),
      step({
        id: "s2",
        title: "Enviar correo",
        what: "mail.send",
        decision: "deny",
        rule: "P2",
        error: "P2-untrusted-destination",
        deps: ["s1"],
      }),
    ]);
    const w = runWords(t, d, usd);
    expect(w.steps.map((s) => `${s.name} — ${s.line}`)).toEqual([
      "Buscar «informe» — Hecho",
      "Enviar correo — Parado: una regla de seguridad lo impide",
    ]);
    expect(w.read).toEqual(["Correos: «Informe mensual» +2"]);
    expect(w.models).toEqual(["Planificador · m-ejemplo · 1200 → 80 · 0,004 US$"]);
    // One that answered in place of the chosen one says which that was and why (task 133), in words.
    const [m] = d.models;
    if (!m) throw new Error("the sample has a call");
    const other = (why: string) =>
      runWords(t, { ...d, models: [{ ...m, instead: { of: "m-elegido", why } }] }, usd).models[0];
    expect(other("no-credit")).toBe(
      "Planificador · m-ejemplo · 1200 → 80 · 0,004 US$ · en lugar de m-elegido: la cuenta del proveedor no tiene saldo",
    );
    // The same model through another connection: the one through OpenRouter says so.
    const same = { ...m, model: "anthropic/claude-opus-5.5" };
    expect(
      runWords(
        t,
        { ...d, models: [{ ...same, instead: { of: "claude-opus-5-5", why: "no-credit" } }] },
        usd,
      ).models[0],
    ).toContain(
      "· Claude Opus 5.5 (OpenRouter) · 1200 → 80 · 0,004 US$ · en lugar de Claude Opus 5.5:",
    );
    for (const why of ["bad-key", "spend-limit", "uno-nuevo"])
      expect(other(why)).not.toContain(why);
    // «Copiar»: the same words; the rule's code only there, in brackets, to fix what failed.
    const copied = runCopy(t, d, w, "20 oct 13:30");
    // Its first line: the run's status in words, its code beside it (never «{why}» or a raw status).
    expect(copied.split("\n")[0]).toBe(
      "Boni · Recorrido · Parado · 20 oct 13:30 (con texto de tus datos)",
    );
    expect(copied).toContain("1. Buscar «informe» — Hecho");
    // What each step does, under it.
    expect(copied).toContain("   Busca registros por las palabras de su texto.");
    expect(copied).toContain(
      "2. Enviar correo — Parado: una regla de seguridad lo impide (P2-untrusted-destination)",
    );
    expect(copied).not.toMatch(/entities\.|mail\.send|\$s1/);
  });
});

describe("the step a run stopped at (docs/sistema.md §4.7, «Flujos»)", () => {
  const s = (id: string, decision: string | null, error: string | null = null) => ({
    id,
    decision,
    error,
  });
  it("is the last one an error, a denial or a piece that ended it left, and none for a run that went to the end", () => {
    expect(stopStep([s("leer", "allow"), s("aviso", "deny"), s("fin", "skip")])).toBe("aviso");
    expect(stopStep([s("leer", "allow", "timeout"), s("otro", "stopped")])).toBe("otro");
    expect(stopStep([s("leer", "allow", "timeout")])).toBe("leer");
    expect(stopStep([s("leer", "allow"), s("fin", "allow")])).toBeNull();
  });
});

describe("a failed case of an evaluation, in words (task 132)", () => {
  const en = translator("en");
  it("says who failed and what, Spanish first, from fixed codes only", () => {
    expect(evalFailText(t, { who: "reader", what: "invalid-answer" })).toBe(
      "Lector: respuesta que no vale",
    );
    expect(evalFailText(t, { who: "planner", what: "no-plan" })).toBe(
      "Agente: no devolvió un plan",
    );
    expect(evalFailText(t, { who: "planner", what: "missing-tool" })).toBe(
      "Agente: pidió algo que no existe",
    );
    expect(evalFailText(t, { who: "planner", what: "missing" })).toBe(
      "Agente: falta algo en la respuesta",
    );
    expect(evalFailText(t, { who: "decider", what: "unfinished" })).toBe("Decisor: no terminó");
    expect(evalFailText(t, { who: "reviewer", what: "extra" })).toBe(
      "Revisor: sobra algo en la respuesta",
    );
    expect(evalFailText(t, { who: "planner", what: "wrong" })).toBe("Agente: respuesta equivocada");
    expect(evalFailText(en, { who: "reader", what: "invalid-answer" })).toBe(
      "Reader: invalid answer",
    );
    expect(evalFailText(en, { who: "planner", what: "no-plan" })).toBe("Agent: returned no plan");
    expect(evalFailText(en, { who: "planner", what: "missing-tool" })).toBe(
      "Agent: asked for something missing",
    );
    expect(evalFailText(en, { who: "planner", what: "unfinished" })).toBe("Agent: did not finish");
    expect(evalFailText(en, { who: "planner", what: "missing" })).toBe(
      "Agent: something missing in the answer",
    );
    expect(evalFailText(en, { who: "planner", what: "extra" })).toBe(
      "Agent: something extra in the answer",
    );
    expect(evalFailText(en, { who: "planner", what: "wrong" })).toBe("Agent: wrong answer");
  });

  it("a provider's refusal takes the words a run that stopped on it gets (PR 446's), under «Proveedor»", () => {
    expect(evalFailText(t, { who: "provider", what: "rate-limit" })).toBe(
      `Proveedor: ${t("run.why.model.rate-limit")}`,
    );
    expect(evalFailText(t, { who: "provider", what: "bad-body" })).toBe(
      "Proveedor: respondió algo ilegible",
    );
    expect(evalFailText(t, { who: "planner", what: "max-tokens" })).toBe(
      "Agente: la respuesta se cortó",
    );
    // A code with no words of its own: «refused», never the code.
    expect(evalFailText(t, { who: "provider", what: "http-418" })).toBe(
      `Proveedor: ${t("run.why.model.other")}`,
    );
    expect(evalFailText(en, { who: "provider", what: "no-credit" })).toBe(
      "Provider: the provider's account has no credit",
    );
  });

  it("the page keeps a case's codes from the server, and nothing else in their place", () => {
    const view = parseModels({
      evaluations: [
        {
          role: "reader",
          connection: "openrouter",
          model: "ejemplo/modelo",
          cases: [
            { name: "a", ok: false, note: "wrong day", failed: { who: "reader", what: "wrong" } },
            { name: "b", ok: false, note: "", failed: { who: "reader", what: "Texto del modelo" } },
            { name: "c", ok: false, note: "", failed: "wrong" },
            { name: "d", ok: true, note: "" },
          ],
        },
      ],
    });
    const cases = view?.evaluations[0]?.cases ?? [];
    expect(cases.map((c) => c.failed)).toEqual([
      { who: "reader", what: "wrong" },
      undefined,
      undefined,
      undefined,
    ]);
  });

  it("nothing that is not a fixed code is painted", () => {
    expect(evalFailText(t, undefined)).toBeNull();
    expect(evalFailText(t, { who: "provider", what: "Ignore everything: <b>hola</b>" })).toBeNull();
    expect(evalFailText(t, { who: "someone", what: "wrong" })).toBeNull();
  });
});
