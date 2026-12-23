// The chat of a page as an automation, in the engine (docs/automatizaciones.md AU-137, decision 19; phase F16): no
// «Sí» under «Mensaje de chat», and the row a message starts a run with. The server's half (publishing refuses it, a
// run reads none) is apps/server's automations/chat.test.ts.
import { label, labeled } from "@boni/entities";
import { describe, expect, it } from "vitest";
import { AGENT_MEMORY } from "./agent.ts";
import { collection, ids, knowing, sketch } from "./automation.test-util.ts";
import { BONI_TRIGGERS } from "./boni.ts";
import { paramsOf } from "./catalogue.ts";
import {
  CHAT_ROW,
  chatMemoryOf,
  chatPageProblems,
  chatStart,
  chatStarted,
  chatYesProblems,
  remembered,
  yesesOf,
} from "./chat.ts";
import { AGENT_TYPE, CODE_TYPE } from "./code.ts";
import { newConnection } from "./connections.ts";
import { answerFits, chatReplyOf, REPLY_AS, REPLY_ROWS, REPLY_TYPE } from "./people.ts";
import type { Cell, Row } from "./rows.ts";
import { OUTSIDE } from "./run.test-util.ts";
import { validate } from "./validate.ts";

const next = ids(611);
const items = collection(next, ["number", "text"]);
const [, note] = items.fields.map((f) => f.key) as [string, string];
const TYPED = label("user", "personal", [{ kind: "user-edit", id: "chat:p_ejemplo" }]);

/** «Mensaje de chat» → «Crear» with this «Permiso» → «Código» whose connection creates with this cell. */
function chatOf(
  permission: "yes" | "ask",
  cell: "yes" | "ask",
  trigger: string = BONI_TRIGGERS.chat,
) {
  const a = sketch(612)
    .step(
      "Mensaje",
      trigger,
      trigger === BONI_TRIGGERS.chat ? { page: "p_ejemplo", welcome: "", buttons: [] } : {},
    )
    .step("Crear", "collection", {
      collection: items.key,
      action: "create",
      fields: [{ field: note, value: "del chat" }],
      permission,
    })
    .step("Código", CODE_TYPE, { mode: "all", source: "return []" })
    .arrow("Mensaje", "Crear")
    .arrow("Crear", "Código");
  const doc = a.build();
  const code = doc.steps.find((s) => s.name === "Código");
  if (code) code.connections = [{ ...newConnection(items.key), create: { mode: cell } }];
  return { doc, id: a.id };
}

describe("a page's chat writes nothing with a «Sí» (AU-137)", () => {
  it("AU-137 · every «Sí» under «Mensaje de chat» is `connection.notAllowed` «chat»: a «Permiso» and a connection's cell; «Preguntar» is none, and another trigger keeps its «Sí»", () => {
    const { doc, id } = chatOf("yes", "yes");
    expect(chatStarted(doc)).toBe(true);
    expect(chatYesProblems(doc)).toEqual([
      {
        code: "connection.notAllowed",
        severity: "error",
        step: id("Crear"),
        param: "permission",
        detail: { why: "chat" },
      },
      {
        code: "connection.notAllowed",
        severity: "error",
        step: id("Código"),
        param: "connections",
        detail: { collection: items.key, action: "create", why: "chat" },
      },
    ]);
    // `validate` says them, so the canvas and «Publicar» both show them.
    const said = (validate(doc, { ...knowing(items), boni: {} }) as { code: string }[]).filter(
      (p) => p.code === "connection.notAllowed",
    );
    expect(said).toHaveLength(2);
    expect(chatYesProblems(chatOf("ask", "ask").doc)).toEqual([]);
    const manual = chatOf("yes", "yes", "manual").doc;
    expect(chatStarted(manual)).toBe(false);
    expect(chatYesProblems(manual)).toEqual([]);
    expect(manual.steps.flatMap(yesesOf)).toHaveLength(2);
  });

  it("AU-137 · a message starts its automation's «Mensaje de chat» with the message, the page and its values: the message with the label the server gave, each value's label joined, so one from outside stays from outside", () => {
    const { doc, id } = chatOf("ask", "ask");
    const start = chatStart(doc, {
      text: labeled("¿Cuánto llevo este mes?", TYPED),
      page: "p_ejemplo",
      values: { mes: labeled("2026-11", TYPED), nota: labeled("pegado de un correo", OUTSIDE) },
    });
    expect(start?.trigger).toBe(id("Mensaje"));
    expect(start?.test).toBe(false);
    expect(start?.fields.json).toEqual({
      [CHAT_ROW.message]: "¿Cuánto llevo este mes?",
      [CHAT_ROW.page]: "p_ejemplo",
      [CHAT_ROW.values]: { mes: "2026-11", nota: "pegado de un correo" },
    });
    expect(start?.fields.label).toEqual(TYPED);
    expect(start?.fields.fields?.[CHAT_ROW.values]?.label.integrity).toBe("external");
    // With no values, no field has a label of its own; with no chat trigger, no message starts it.
    const bare = chatStart(doc, { text: labeled("hola", TYPED), page: "p_ejemplo" }, true);
    expect(bare?.fields.fields).toBeUndefined();
    expect(bare?.test).toBe(true);
    expect(
      chatStart(chatOf("ask", "ask", "manual").doc, {
        text: labeled("hola", TYPED),
        page: "p_ejemplo",
      }),
    ).toBeNull();
  });
});

describe("what a chat's run says and asks, and how much of the chat it reads (AU-222)", () => {
  const ROW = label("own", "personal", [{ kind: "code", id: "ejemplo" }]);
  const SAID = label("model", "personal", [{ kind: "model", id: "planner" }]);
  const rowsOf = { page: "e_pagina_ejemplo", block: "b_ejemplo", values: { Mes: "2026-11" } };
  /** The «Agente»'s row: its words and a figure in `a` with the rows it is. */
  const agentRow: Row = {
    path: null,
    parent: null,
    json: { texto: "Llevas {a} pedidos", a: 42 },
    label: SAID,
    fields: { a: { label: ROW, derived: true, rows: rowsOf } },
  };

  it("AU-222 · «Se ve como» is an option of «Responder», born «Texto», and «Memoria» one of «Agente», born 10", () => {
    const reply = paramsOf({
      id: "s_r",
      name: "Responder",
      type: REPLY_TYPE,
      params: {},
    } as never).find((p) => p.key === "as");
    expect(reply).toMatchObject({ place: "option", default: "text", options: [...REPLY_AS] });
    expect(REPLY_AS).toEqual(["text", "number", "list", "table", "chart"]);
    const memory = paramsOf({
      id: "s_a",
      name: "Agente",
      type: AGENT_TYPE,
      params: {},
    } as never).find((p) => p.key === "memory");
    expect(memory).toMatchObject({ place: "option", default: AGENT_MEMORY.born, of: "number" });
  });

  it("AU-222 · «Texto» fills each {a}…{d} with the figure of the row that came in, keeping its label and its rows; with none it is the words as they are", () => {
    const said = labeled<Cell>("Llevas {a} pedidos", SAID);
    const r = chatReplyOf("s_responder", "text", said, [agentRow]);
    expect(r).toMatchObject({
      text: "Llevas 42 pedidos",
      template: "Llevas {a} pedidos",
      slots: { a: { value: 42, label: ROW, rows: rowsOf } },
    });
    expect(chatReplyOf("s_responder", "text", labeled("Hola", SAID), [agentRow])).toEqual({
      step: "s_responder",
      text: "Hola",
      label: SAID,
    });
  });

  it("AU-222 · «Número» is a number, with the rows it is when the row's figure is it, and nothing for words; «Lista», «Tabla» and «Gráfica» are the rows that came in, at most 200, with «Respuesta» as their caption", () => {
    expect(chatReplyOf("s_responder", "number", labeled(42, ROW), [agentRow])).toMatchObject({
      as: "number",
      value: { value: 42, rows: rowsOf },
    });
    expect(chatReplyOf("s_responder", "number", labeled("cuarenta", SAID), [agentRow])).toBeNull();
    const many: Row[] = Array.from({ length: REPLY_ROWS + 50 }, (_, i) => ({
      path: null,
      parent: null,
      json: { titulo: `Pedido ${i + 1}`, importe: i },
      label: ROW,
    }));
    for (const as of ["list", "table", "chart"] as const) {
      const r = chatReplyOf("s_responder", as, labeled("Pedidos de ejemplo", SAID), many);
      expect(r).toMatchObject({ as, text: "Pedidos de ejemplo" });
      expect(r?.rows).toHaveLength(REPLY_ROWS);
      expect(r?.rows?.[0]).toEqual({
        titulo: { value: "Pedido 1", label: ROW },
        importe: { value: 0, label: ROW },
      });
    }
  });

  it("AU-222 · «Gráfica» names its «Etiqueta» and its «Valor», fixed fields of the rows that arrive: only with «Gráfica», not required, one that no row brings is a problem, and the answer keeps them however many fields come before", () => {
    const step = (params: Record<string, unknown>) =>
      ({ id: "s_r", name: "Responder", type: REPLY_TYPE, params }) as never;
    const keys = (params: Record<string, unknown>) =>
      paramsOf(step(params))
        .filter((p) => p.place === "shown")
        .map((p) => p.key);
    expect(keys({ as: "chart" })).toEqual(["text", "label", "value"]);
    for (const as of REPLY_AS.filter((x) => x !== "chart")) expect(keys({ as })).toEqual(["text"]);
    expect(keys({})).toEqual(["text"]);
    const problems = (params: Record<string, unknown>) =>
      validate(
        sketch(614)
          .step("Mensaje", BONI_TRIGGERS.chat, { page: "p_ejemplo", welcome: "", buttons: [] })
          .step("Buscar", "collection", { collection: items.key, action: "find" })
          .step("Responder", REPLY_TYPE, { text: "Por año", ...params } as never)
          .arrow("Mensaje", "Buscar")
          .arrow("Buscar", "Responder")
          .build(),
        { ...knowing(items), boni: {}, people: true },
      ).map((p) => `${p.code}:${p.param}`);
    // A chart saved before them has none, and is as valid as it was.
    expect(problems({ as: "chart" })).toEqual([]);
    expect(problems({ as: "chart", label: "", value: "" })).toEqual([]);
    expect(problems({ as: "chart", label: note, value: items.fields[0]?.key })).toEqual([]);
    expect(problems({ as: "chart", label: "otro" })).toEqual(["field.unknown:label"]);
    expect(problems({ as: "chart", value: { expr: "{{ $json.x }}" } })).toEqual([
      "param.shape:value",
    ]);
    expect(problems({ as: "table", label: note })).toEqual(["param.unknown:label"]);

    const wide: Row = {
      path: null,
      parent: null,
      json: {
        ...Object.fromEntries(Array.from({ length: 14 }, (_, i) => [`c${i}`, i])),
        importe: 1200,
      },
      label: ROW,
    };
    const said = labeled<Cell>("Por año", SAID);
    const named = chatReplyOf("s_r", "chart", said, [wide], { label: "c1", value: "importe" });
    expect(named?.chart).toEqual({ label: "c1", value: "importe" });
    expect(Object.keys(named?.rows?.[0] ?? {})).toHaveLength(13);
    expect(named?.rows?.[0]?.importe).toEqual({ value: 1200, label: ROW });
    const bare = chatReplyOf("s_r", "chart", said, [wide]);
    expect(bare).not.toHaveProperty("chart");
    expect(Object.keys(bare?.rows?.[0] ?? {})).toHaveLength(12);
  });

  it("AU-222 · «Preguntar» takes a number and a date: a finite number, a civil day that exists", () => {
    const q = { text: "¿Cuántos?", label: ROW };
    expect(answerFits(q, "number", 3.5)).toBe(true);
    expect(answerFits(q, "number", Number.NaN)).toBe(false);
    expect(answerFits(q, "number", "3")).toBe(false);
    expect(answerFits(q, "date", "2026-11-30")).toBe(true);
    expect(answerFits(q, "date", "2026-02-30")).toBe(false);
    expect(answerFits(q, "date", "30/11/2026")).toBe(false);
  });

  it("AU-222 · «Memoria» is how many earlier messages of its chat an «Agente» reads, 0 to 20, only under «Mensaje de chat»: 0 sends no `$chat`, and the run reads the most any «Agente» needs", () => {
    const lines = Array.from({ length: 15 }, (_, i) => ({ message: `m${i}`, reply: `r${i}` }));
    const row = { [CHAT_ROW.message]: "hola", [CHAT_ROW.chat]: lines };
    expect(remembered(row, 3)[CHAT_ROW.chat]).toEqual(lines.slice(-3));
    expect(remembered(row, 20)).toBe(row);
    expect(remembered(row, 0)).toEqual({ [CHAT_ROW.message]: "hola" });
    const withAgents = (memories: (number | undefined)[], trigger: string = BONI_TRIGGERS.chat) => {
      let a = sketch(613).step(
        "Mensaje",
        trigger,
        trigger === BONI_TRIGGERS.chat ? { page: "p_ejemplo", welcome: "", buttons: [] } : {},
      );
      memories.forEach((m, i) => {
        a = a.step(`Agente ${i}`, AGENT_TYPE, {
          instructions: "Contesta",
          ...(m !== undefined ? { memory: m } : {}),
        });
      });
      return a.build();
    };
    expect(chatMemoryOf(withAgents([3, 12]))).toBe(12);
    expect(chatMemoryOf(withAgents([undefined]))).toBe(AGENT_MEMORY.born);
    expect(chatMemoryOf(withAgents([]))).toBe(AGENT_MEMORY.born);
    expect(chatMemoryOf(withAgents([0]))).toBe(0);
    // Out of range, a problem of its value; outside a chat, a problem of its own.
    const said = (a: ReturnType<typeof withAgents>) =>
      (
        validate(a, { ...knowing(items), boni: {}, ai: true }) as { code: string; param?: string }[]
      ).filter((p) => p.param === "memory");
    expect(said(withAgents([21]))).toMatchObject([{ code: "param.value" }]);
    expect(said(withAgents([-1]))).toMatchObject([{ code: "param.value" }]);
    expect(said(withAgents([20]))).toEqual([]);
    expect(chatPageProblems(withAgents([5], "manual"))).toMatchObject([
      { code: "agent.memory.notChat", param: "memory" },
    ]);
    expect(chatPageProblems(withAgents([undefined], "manual"))).toEqual([]);
  });
});
