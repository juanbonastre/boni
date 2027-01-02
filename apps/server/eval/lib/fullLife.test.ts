// The chat that looks before it answers, over an account as full as a real one (D-192): the questions of every day, asked as
// a model asks for them (all it may have at once), end in an answer. With an account of seventy tasks they all did.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type ModelRequest, ScriptedProvider } from "@boni/agent";
import { afterAll, describe, expect, it } from "vitest";
import { AgentHost } from "../../src/agent.ts";
import { FULL, seedFullLife } from "./fullLife.ts";
import { LIFE_NOW } from "./life.ts";

interface ChatAnswer {
  text: string;
  calls: { id: string; name: string; args: unknown }[];
}
type Call = [string, Record<string, unknown>];
const calls = (...cs: Call[]): ChatAnswer => ({
  text: "",
  calls: cs.map(([name, args], i) => ({ id: `t${i}`, name, args })),
});
let script: ChatAnswer[] = [];
let asked: ModelRequest[] = [];
const planner = new ScriptedProvider("modelo-inventado", (req) => {
  asked.push(req);
  return script.shift() ?? { text: "Esto es lo que hay.", calls: [] };
});
const dir = mkdtempSync(join(tmpdir(), "boni-full-life-"));
const host = new AgentHost({
  dataDir: dir,
  providers: { planner, reader: planner },
  tz: "Europe/Madrid",
  now: () => LIFE_NOW,
});
afterAll(() => {
  host.close();
  rmSync(dir, { recursive: true, force: true });
});
const store = host.store(1);
seedFullLife(store);

const ask = async (text: string, ...steps: ChatAnswer[]) => {
  script = steps;
  asked = [];
  const r = await host
    .agent(1)
    .turn({ text, origin: { kind: "turn", trust: "personal" }, looks: true });
  const results = ((asked.at(-1)?.input ?? []) as { role: string; results?: { json: unknown }[] }[])
    .flatMap((m) => m.results ?? [])
    .map((x) => x.json as Record<string, unknown>);
  return { r, results };
};
const PENDING = { type: "tareas", where: { Hecha: false }, limit: 200 };

describe("the chat over an account as full as a real one", () => {
  it("is as full as one", () => {
    const tasks = store.list("t_tareas");
    const notes = tasks.reduce((n, t) => n + (t.entity.body?.length ?? 0), 0);
    expect(tasks.length).toBeGreaterThan(FULL.tasks);
    // Two hundred of them are more than a turn could read until D-192.
    expect((notes / tasks.length) * 200).toBeGreaterThan(200_000);
    expect(store.list("t_correo").length).toBeGreaterThan(FULL.mails);
  });

  it("D-192 · «¿Puedes mostrar un gráfico con mis tareas pendientes?», with all of them read first, ends in the chart", async () => {
    const { r, results } = await ask(
      "¿Puedes mostrar un gráfico con mis tareas pendientes?",
      calls(["entities_query", PENDING]),
      calls([
        "entities_aggregate",
        { type: "tareas", op: "count", where: { Hecha: false }, by: "Prioridad" },
      ]),
      calls(["show", { component: "chart", labels: "$c2.labels", values: "$c2.values" }]),
    );
    expect([r.status, r.error]).toEqual(["done", null]);
    const [list, count, shown] = results;
    // Each task is told short, so many more of them are told; and that there are more is said.
    expect((list as { result: unknown[] }).result.length).toBeGreaterThan(50);
    expect(list?.cut).toMatch(/of 200 or more/);
    expect(JSON.stringify(list).length).toBeLessThan(21_000);
    const { labels, values, total } = (count ?? { result: {} }).result as Record<string, unknown>;
    expect(labels).toEqual(["Alta", "Media", "Baja"]);
    expect((values as number[]).reduce((a, b) => a + b, 0)).toBe(total);
    expect(shown).toEqual({ shown: true });
    expect(r.replies.map((x) => x.component)).toEqual(["chart", "text"]);
  });

  it.each<[string, ChatAnswer[]]>([
    ["¿Qué tareas tengo?", [calls(["entities_query", { type: "tareas", limit: 200 }])]],
    [
      "Ordéname las tareas por lo urgente que es cada una",
      [
        calls(["entities_query", PENDING], ["entities_query", { ...PENDING, sort: "Fecha" }]),
        calls(["entities_query", { ...PENDING, where: { Prioridad: "Alta" } }]),
        calls(["show", { component: "list", items: "$c1" }]),
      ],
    ],
    [
      "¿En qué he gastado más este año?",
      [
        calls(["entities_query", { type: "gastos", limit: 200 }]),
        calls([
          "entities_aggregate",
          { type: "gastos", op: "sum", of: "Importe", by: "Categoría" },
        ]),
      ],
    ],
    [
      "¿Qué correos tengo sin contestar?",
      [
        calls(["entities_query", { type: "correo", limit: 200, sort: "recibido", order: "desc" }]),
        calls(["entities_search", { text: "aviso", limit: 100 }]),
      ],
    ],
    [
      "Busca en mis notas lo del presupuesto",
      [
        calls(
          ["entities_search", { text: "presupuesto", limit: 100 }],
          ["entities_query", { type: "notas", limit: 200 }],
        ),
      ],
    ],
    [
      "Hazme un resumen de todo lo que tengo pendiente",
      [
        calls(
          ["entities_query", PENDING],
          ["entities_query", { type: "notas", limit: 200 }],
          ["entities_query", { type: "gastos", limit: 200 }],
          ["entities_query", { type: "proyectos", limit: 200 }],
        ),
      ],
    ],
  ])("D-192 · «%s» ends in an answer, and each call gave something", async (say, steps) => {
    const { r, results } = await ask(say, ...steps);
    expect([r.status, r.error]).toEqual(["done", null]);
    expect(results.filter((x) => "error" in x)).toEqual([]);
    expect(r.replies.at(-1)?.component).toBe("text");
  });
});
