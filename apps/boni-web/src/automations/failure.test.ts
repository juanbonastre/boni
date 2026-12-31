// Which failure a failed step is said by (failure.ts, task 189): a key the provider refused, and whose, in words.
import type { StepError } from "@boni/automations";
import { describe, expect, it } from "vitest";
import { translator } from "../i18n.ts";
import { agentErrorText } from "../store.ts";
import type { RunSummary } from "./client.ts";
import { stepFailure } from "./failure.ts";
import { saidNames } from "./lost.ts";
import { failureWords } from "./runWords.ts";
import { said } from "./words.ts";

const es = translator("es");
const en = translator("en");

/** A step of one of Boni's pieces («Lectora») that failed with `code`, as the server keeps it (`BoniFault`). */
const piece = (code: string): StepError => ({
  message: `boni: ${code}`,
  failure: { code: "other" },
});
/** An AI step whose call the port did not answer, for `why`. */
const aiStep = (why: string): StepError => ({
  message: `the model was not called: ${why}`,
  failure: { code: "other" },
  ai: { code: "ai.refused", detail: { why } },
});
const words = (t: typeof es, e: StepError) => {
  const f = stepFailure(e);
  return f ? said(t, "failure", f as never, "es-ES") : null;
};

describe("a step stopped by its model's provider says why, and whose key (task 189)", () => {
  it("task 189: a Boni piece's refused key says it in words, and whose: his own, in «Modelos», or the server's", () => {
    expect(words(es, piece("model-bad-key-account"))).toBe(
      "La clave del proveedor no vale (caducada, retirada o mal copiada): la tuya, en Ajustes › Modelos",
    );
    expect(words(es, piece("model-bad-key-server"))).toBe(
      "La clave del proveedor no vale (caducada, retirada o mal copiada): la del servidor",
    );
    expect(words(en, piece("model-bad-key-account"))).toBe(
      "The provider's key is not valid (expired, revoked or mistyped): yours, in Settings › Models",
    );
    expect(words(es, piece("model-no-credit-account"))).toBe(
      "La cuenta del proveedor no tiene saldo: la de tu clave, en Ajustes › Modelos",
    );
    expect(words(es, piece("model-spend-limit-server"))).toBe(
      "Se llegó al límite de gasto del proveedor: el de la clave del servidor",
    );
    expect(words(es, piece("model-rate-limit"))).toBe(
      "Demasiadas peticiones seguidas al proveedor: prueba otra vez en un momento",
    );
    expect(words(es, piece("budget"))).toBe("Presupuesto del mes agotado");
    expect(words(es, piece("model-bad-answer"))).toBe("La respuesta del modelo no valía");
    expect(words(es, piece("model-max-tokens"))).toBe("La respuesta del modelo se cortó");
    expect(words(en, piece("model-refusal"))).toBe("The model declined to answer");
    expect(words(es, piece("daily-cap"))).toBe("Se llegó al tope de llamadas de hoy");
  });

  it("task 189: an AI step's refusal says the same words", () => {
    expect(words(es, aiStep("model-bad-key-server"))).toBe(
      "La clave del proveedor no vale (caducada, retirada o mal copiada): la del servidor",
    );
    expect(words(es, aiStep("model-no-credit"))).toBe("La cuenta del proveedor no tiene saldo");
    expect(words(es, aiStep("no-key"))).toBe("Falta la clave de la conexión");
  });

  it("task 189: any other code is said generically, with the code; a text that is not a code is never painted", () => {
    expect(words(es, piece("model-http-418"))).toBe("Modelo sin respuesta (model-http-418)");
    expect(words(es, aiStep("model-http-400-invalid-request"))).toBe(
      "Modelo sin respuesta (model-http-400-invalid-request)",
    );
    expect(words(es, piece("no-mailbox"))).toBe("Este paso falló (boni.no-mailbox)");
    expect(words(en, piece("no-mailbox"))).toBe("This step failed (boni.no-mailbox)");
    // A message that is not Boni's code, or a reason that is not one, is not read.
    expect(words(es, { message: "boni: Dear <b>you</b>", failure: { code: "other" } })).toBe(
      "Este paso falló",
    );
    expect(
      words(es, {
        message: "provider said: key sk-or-ejemplo revoked",
        failure: { code: "other" },
      }),
    ).toBe("Este paso falló");
    expect(words(es, aiStep("Your key was revoked."))).toBe("Modelo sin respuesta");
    // A failure of the step's own keeps its own words.
    expect(words(es, { message: "boni: budget", failure: { code: "row.many" } })).not.toMatch(
      /Presupuesto/,
    );
  });

  it("task 249: a value the field of a collection does not take says which field, of which collection", () => {
    const failure = {
      code: "value.type" as const,
      detail: { collection: "tarea", field: "horas-plan" },
    };
    // By their names, once the app has read the collections: a run's line says the same.
    const names = saidNames([
      { key: "tarea", name: "Tareas", fields: [{ key: "horas-plan", name: "Horas" }] },
    ] as never);
    const run = { state: "failed", error: { message: "horas-plan: expected a number", failure } };
    expect(failureWords(es, "es", run as never, names)).toBe(
      "El campo «Horas» de «Tareas» no admite ese valor",
    );
    expect(failureWords(en, "en", run as never, names)).toBe(
      "The field «Horas» of «Tareas» does not take that value",
    );
  });

  it("task 189: «Ejecuciones» says it for a run that failed at the «Lectora»", () => {
    const run = {
      id: "r1",
      state: "failed",
      error: { ...piece("model-bad-key-account"), step: "p-reader" },
    } as unknown as RunSummary;
    expect(failureWords(es, "es", run)).toBe(
      "La clave del proveedor no vale (caducada, retirada o mal copiada): la tuya, en Ajustes › Modelos",
    );
  });

  it("task 209: a turn that would empty values by a column's change of kind says how many", () => {
    expect(agentErrorText(es, "tool-would-empty-1")).toBe(
      "No se ha cambiado el tipo de la columna: vaciaría 1 valor que no encaja en el nuevo.",
    );
    // A proposal Boni was told to accept and could not (task 256): why, in words, never its code.
    for (const why of ["stale", "gone", "by-hand", "failed", "some-1", "some-3"])
      for (const t of [es, en])
        expect(agentErrorText(t, `tool-proposal-${why}`)).not.toMatch(/tool-|proposal[.-]|\{n\}/);
    expect(agentErrorText(en, "tool-would-empty-12")).toBe(
      "The column's type was not changed: it would empty 12 values that don't fit the new one.",
    );
  });

  it("A-62 · a card that no longer holds says so in words, in both languages, never its code", () => {
    for (const t of [es, en]) {
      const words = [
        "card-stale",
        "engine-row.changed",
        "engine-code.unavailable",
        "run-expired",
        "nothing-pending",
        "chat-off",
      ].map((code) => agentErrorText(t, code));
      for (const w of words)
        expect(w).not.toMatch(/card-|engine-|expired|pending|chat-off|\.error\./);
      expect(agentErrorText(t, "no-chat")).toBe(agentErrorText(t, "chat-off"));
      expect(agentErrorText(t, "run-expired")).toBe(t("agent.error.cardGone"));
    }
  });

  it("task 189: a page chat whose run stopped on a refused key says why, and «Ejecuciones» stays the place for the rest", () => {
    expect(agentErrorText(es, "run-failed:model-bad-key-account")).toBe(
      "La automatización de este chat no ha terminado. La clave del proveedor no vale (caducada, retirada o mal copiada): la tuya, en Ajustes › Modelos.",
    );
    expect(agentErrorText(en, "run-failed:model-rate-limit")).toBe(
      "This chat's automation did not finish. Too many requests to the provider in a row: try again in a moment.",
    );
    expect(agentErrorText(es, "run-failed")).toBe(
      "La automatización de este chat no ha terminado. En sus ejecuciones se ve por qué.",
    );
  });
});
