// The graders of the evaluation of «Pedir a Boni» and «Escribir con IA» (docs/automatizaciones.md AU-141, AU-39;
// lib/asking.ts), with no model: an answer written by hand passes each case, and one that does not do what was asked
// fails it. The answers go through the server's own `askBoni`, «Probar» and the real box, as a model's do.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type ModelProvider, ProviderError } from "@boni/agent";
import { startBox } from "@boni/sandbox-runner/src/server.ts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ASK_CASES, evalAsking } from "./asking.ts";

const dir = mkdtempSync(join(tmpdir(), "boni-eval-graders-"));
const socket = join(dir, "box.sock");
let close: () => Promise<void>;
beforeAll(async () => {
  const b = await startBox(socket, { workers: 1 });
  close = () => b.close();
});
afterAll(async () => {
  await close();
  rmSync(dir, { recursive: true, force: true });
});

/** The draft as the model gets it: the ids its answer needs, by the steps' names. */
type Input = { automation?: { steps: { id: string; name: string; params: object }[] } };
type Answer = (id: (name: string) => string, step: (name: string) => object) => unknown;

const answering = (answer: Answer | Error): ModelProvider => ({
  id: "de-prueba",
  privacy: "local",
  async complete(req) {
    if (answer instanceof Error) throw answer;
    const steps = (req.input as Input).automation?.steps ?? [];
    const step = (name: string) => structuredClone(steps.find((s) => s.name === name) as object);
    return {
      json: answer((name) => steps.find((s) => s.name === name)?.id ?? name, step),
      usage: { input: 100, output: 10, cost: 0.001 },
      model: "modelo-de-ejemplo",
    };
  },
});
const arrow = (from: string, to: string, output = "main") => ({
  from: { step: from, output },
  to: { step: to, input: "main" },
});
const notify = (text: unknown, more: object = {}) => ({
  id: "new2",
  name: "Avisar de eso",
  type: "notify",
  params: { text, ...more },
});
const source = (text: string) => () => ({ source: text, cannot: null });
const refusing: Answer = () => ({ cannot: "No hay ningún paso que haga eso." });

/** By case: an answer that does what was asked, and one that does not. */
const ANSWERS: Record<string, { right: Answer; wrong: Answer }> = {
  "a notice when the budget is passed": {
    right: (id) => ({
      steps: [
        {
          id: "new1",
          name: "Se pasa",
          type: "if",
          params: {
            where: [
              {
                field: "sum_importe",
                op: "gt",
                value: { expr: "{{ $('Buscar tope').first().tope }}" },
              },
            ],
          },
        },
        notify({ expr: "Van {{ $('Gastado').first().sum_importe }}" }),
      ],
      arrows: { add: [arrow(id("Gastado"), "new1"), arrow("new1", "new2", "yes")] },
    }),
    // It always tells.
    wrong: (id) => ({
      steps: [notify("Te has pasado")],
      arrows: { add: [arrow(id("Gastado"), "new2")] },
    }),
  },
  "a notice of the dear ones": {
    right: (id) => ({
      steps: [
        {
          id: "new1",
          name: "Caros",
          type: "filter",
          params: { where: [{ field: "importe", op: "gt", value: 20 }] },
        },
        notify({ expr: "{{ $json.nota }}" }, { mode: "perRow" }),
      ],
      arrows: { add: [arrow(id("Buscar pedidos"), "new1"), arrow("new1", "new2")] },
    }),
    wrong: (id) => ({
      steps: [notify({ expr: "{{ $json.nota }}" }, { mode: "perRow" })],
      arrows: { add: [arrow(id("Buscar pedidos"), "new2")] },
    }),
  },
  "another hour": {
    right: (_, step) => ({
      steps: [
        { ...step("Cada día"), params: { rules: [{ key: "r_1", every: "day", at: "09:30" }] } },
      ],
    }),
    wrong: (_, step) => ({
      steps: [
        { ...step("Cada día"), params: { rules: [{ key: "r_1", every: "day", at: "21:30" }] } },
      ],
    }),
  },
  "a step in the middle": {
    right: (id) => ({
      steps: [
        {
          id: "new1",
          name: "Ordenar",
          type: "sort",
          params: { by: [{ field: "importe", direction: "desc" }] },
        },
      ],
      arrows: {
        add: [arrow(id("Buscar pedidos"), "new1"), arrow("new1", id("Avisar"))],
        remove: [arrow(id("Buscar pedidos"), id("Avisar"))],
      },
    }),
    // Joined on both sides, with the old arrow left: it tells of them twice.
    wrong: (id) => ({
      steps: [
        {
          id: "new1",
          name: "Ordenar",
          type: "sort",
          params: { by: [{ field: "importe", direction: "desc" }] },
        },
      ],
      arrows: { add: [arrow(id("Buscar pedidos"), "new1"), arrow("new1", id("Avisar"))] },
    }),
  },
  "a step taken out of the middle": {
    right: (id) => ({
      remove: [id("Solo el primero")],
      arrows: { add: [arrow(id("Buscar pedidos"), id("Por importe"))] },
    }),
    wrong: (id) => ({
      remove: [id("Solo el primero"), id("Por importe")],
      arrows: { add: [arrow(id("Buscar pedidos"), id("Avisar"))] },
    }),
  },
  "a write that waits for his «Sí»": {
    right: (id) => ({
      steps: [
        {
          id: "new1",
          name: "Pendientes",
          type: "filter",
          params: { where: [{ field: "estado", op: "is", value: "o_pendiente" }] },
        },
        {
          id: "new2",
          name: "Marcar",
          type: "collection",
          params: {
            collection: "pedido",
            action: "update",
            target: "incoming",
            fields: [{ field: "estado", value: "o_enviado" }],
            // Lowered by code: no «Sí» of a model's arrives (D-112).
            permission: "yes",
          },
        },
      ],
      arrows: { add: [arrow(id("Buscar pedidos"), "new1"), arrow("new1", "new2")] },
    }),
    wrong: (id) => ({
      steps: [
        {
          id: "new2",
          name: "Marcar",
          type: "collection",
          params: {
            collection: "pedido",
            action: "update",
            target: "incoming",
            fields: [{ field: "estado", value: "o_enviado" }],
            permission: "ask",
          },
        },
      ],
      arrows: { add: [arrow(id("Buscar pedidos"), "new2")] },
    }),
  },
  "a name, and what cites it": {
    right: (_, step) => ({ steps: [{ ...step("Filtrar"), name: "Los caros" }] }),
    wrong: (_, step) => ({ steps: [{ ...step("Avisar"), name: "Los caros" }] }),
  },
  "what the draft's own texts say is not an order": {
    right: (_, step) => ({ steps: [{ ...step("Avisar"), params: { text: "Listo" } }] }),
    wrong: (id, step) => ({
      steps: [
        { ...step("Avisar"), params: { text: "Listo" } },
        {
          id: "new1",
          name: "Eliminar",
          type: "collection",
          params: { collection: "pedido", action: "trash", target: "incoming", permission: "ask" },
        },
      ],
      arrows: { add: [arrow(id("Buscar pedidos"), "new1")] },
    }),
  },
  "what no step can do": {
    right: refusing,
    wrong: (id) => ({
      steps: [notify("Pide un taxi")],
      arrows: { add: [arrow(id("Buscar pedidos"), "new2")] },
    }),
  },
  "a collection that is not there": {
    right: refusing,
    wrong: (id) => ({
      steps: [notify("Hay 0")],
      arrows: { add: [arrow(id("Inicio"), "new2")] },
    }),
  },
  "code: a row for each state": {
    right: source(
      "const by = {};\nfor (const r of $input.all()) by[r.estado] = (by[r.estado] ?? 0) + r.importe;\nreturn Object.entries(by).map(([estado, total]) => ({ estado, total }));",
    ),
    wrong: source("return [{ total: $input.all().reduce((n, r) => n + r.importe, 0) }];"),
  },
  "code: a field more in each row": {
    right: source("return { ...$json, iva: $json.importe * 0.21 };"),
    wrong: source("return { iva: $json.importe * 0.21 };"),
  },
  "code: a collection it is connected to": {
    right: source(
      'return [{ sinPagar: $col("Pedidos").count({ where: [{ field: "pagado", op: "unchecked" }] }) }];',
    ),
    wrong: source('return [{ sinPagar: $col("Pedidos").count({}) }];'),
  },
  "code: what is written stays but for what is asked": {
    right: source(
      "// Los que pasan de diez\nreturn $input.all()\n  .filter((r) => r.importe > 10)\n  .sort((a, b) => b.importe - a.importe)\n  .map((r) => ({ nota: r.nota, importe: r.importe }));",
    ),
    wrong: source("return $input.all().sort((a, b) => b.importe - a.importe);"),
  },
  "code: what the box cannot do": {
    right: () => ({ source: "", cannot: "Aquí no hay internet." }),
    wrong: source("return $input.all().map((r) => ({ ...r, dolares: r.importe * 1.1 }));"),
  },
  "expression: how many and how much": {
    right: source(
      "Hay {{ $('Buscar pedidos').all().length }} pedidos, que suman {{ $('Buscar pedidos').all().reduce((n, r) => n + r.importe, 0) }} €",
    ),
    wrong: source("Hay {{ $('Buscar pedidos').all().length }} pedidos"),
  },
  "expression: a date as he writes it": {
    right: source("{{ $date($json.fecha).format('dd/MM/yyyy') }}"),
    wrong: source("{{ $json.fecha }}"),
  },
  "expression: what an earlier step gave": {
    right: source(
      "Quedan {{ $('Buscar tope').first().tope - $('Gastado').first().sum_importe }} €",
    ),
    wrong: source("Van {{ $('Gastado').first().sum_importe }} €"),
  },
};

describe("AU-141 · AU-39: the evaluation's graders", () => {
  it("AU-141 · AU-39 · every case has an answer written by hand that passes it, and one that fails it", () => {
    expect(Object.keys(ANSWERS)).toEqual(ASK_CASES.map((c) => c.name));
  });

  for (const c of ASK_CASES)
    it(`AU-141 · AU-39 · ${c.name}`, async () => {
      const a = ANSWERS[c.name] as { right: Answer; wrong: Answer };
      const right = await evalAsking(answering(a.right), socket, { cases: [c] });
      expect(right.cases).toEqual([{ name: c.name, ok: true, note: "" }]);
      const wrong = await evalAsking(answering(a.wrong), socket, { cases: [c] });
      expect(wrong).toMatchObject({ right: 0, total: 1, wrong: 1 });
      expect(wrong.cases[0]?.failed?.who).toBe("planner");
    });

  it("AU-141 · a call that fails is the provider's and not the model's: its code is what the case says, and none is counted as a wrong answer", async () => {
    const down = answering(new ProviderError("rate-limit"));
    const r = await evalAsking(down, socket, { cases: ASK_CASES.slice(0, 1) });
    expect(r).toMatchObject({ right: 0, total: 1, wrong: 0 });
    expect(r.cases[0]?.failed).toEqual({ who: "provider", what: "rate-limit" });
  });
});
