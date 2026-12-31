// A page's chat changed in its own block (AU-137, task 361; docs/automatizaciones.md): what the block is told, what
// «Guardar» publishes and puts in the draft, what it leaves for the editor, and what it refuses. On a real store with
// two collections shaped like his; no model here (what the model is told of the page: page.test.ts).

import { CHAT_INSTRUCTIONS_BEFORE, ensureSystemTypes, readStore } from "@boni/agent";
import type { Automation, Step } from "@boni/automations";
import type { UserStore } from "@boni/store";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AccountModels } from "../models.ts";
import { blockFrom, withBlock } from "../pageActions.ts";
import { createPage, updatePage } from "../pages.ts";
import { wireBoni } from "./boni.ts";
import { chatSettings, saveChat } from "./chatSettings.ts";
import { chatView } from "./chatTurn.ts";
import { wireAutomationModels } from "./modelsOf.ts";
import { newChat } from "./newChat.ts";
import { publish, versionsOf } from "./publish.ts";
import { publishedOf } from "./published.ts";
import { folder, NOW, OWNER, ok, SHARED } from "./run.test-util.ts";
import { automationView, keepDraft } from "./service.ts";

const files = folder("chat-ajustes");
// The server's wiring that lets an «Agente» and «Mensaje de chat» be published; nothing here runs, so no model is asked.
beforeAll(() => {
  const none = () => {
    throw new Error("nothing runs here");
  };
  wireBoni({ reaches: () => true, agentOf: none });
  wireAutomationModels({ models: {} as AccountModels, accountOf: () => 1 });
});
afterAll(() => {
  wireBoni(null);
  wireAutomationModels(null);
  files.done();
});

/** A page with a count of the orders and its chat, as «/Chat» makes it. */
function chatOf(s: UserStore = files.store()) {
  ensureSystemTypes(s);
  const p = createPage(s, { title: "Pedidos del taller" });
  const total = blockFrom(readStore(s), {
    type: "number",
    collection: "pedido",
    measure: "count",
    period: "all",
    title: "Pedidos",
  });
  updatePage(s, p.id, { spec: withBlock(p, total) });
  const chat = newChat(s, p.id, NOW);
  if (!chat) throw new Error("no chat");
  return { s, id: chat.flow, page: p.id };
}
const view = (s: UserStore, id: string) => {
  const v = chatView(s, id);
  if (!v) throw new Error("no chat");
  return v;
};
const running = (s: UserStore, id: string) => publishedOf(s, id)?.automation as Automation;
const drafted = (s: UserStore, id: string) => ok(automationView(s, id));
const agent = (a: Automation) => a.steps.find((x) => x.type === "agent") as Step;
/** The chat's automation with its «Agente» changed in the editor and published. */
function edited(s: UserStore, id: string, change: (a: Step) => Partial<Step>, publishes = true) {
  const a = drafted(s, id).automation;
  const steps = a.steps.map((x) => (x.type === "agent" ? { ...x, ...change(x) } : x));
  ok(keepDraft(s, id, { ...a, steps }, OWNER));
  if (publishes) ok(publish(s, id, { rev: drafted(s, id).rev }, OWNER));
}

describe("a page's chat in its block (AU-137, task 361)", () => {
  it("AU-137 · a new chat says that nobody has told it what it is for, and so does one born before with Boni's words; both see what their page shows", () => {
    const { s, id } = chatOf();
    const all = {
      instructions: "",
      fixed: false,
      sees: [{ collection: "pedido", name: "Pedido", level: "read", shown: true }],
      does: ["figures", "value", "block"],
    };
    expect(view(s, id)).toMatchObject(all);
    edited(s, id, (a) => ({
      params: { ...a.params, instructions: CHAT_INSTRUCTIONS_BEFORE },
    }));
    expect(view(s, id)).toMatchObject(all);
  });

  it("AU-137 D-113 · «Guardar» publishes a new version with its name, what it is for, its welcome and its buttons; the draft says the same, and what the block does not show stays", () => {
    const { s, id } = chatOf();
    edited(s, id, (a) => ({ params: { ...a.params, memory: 4 } }));
    const saved = saveChat(
      s,
      id,
      {
        version: 2,
        name: "  Ayuda con los pedidos ",
        instructions: "Ayuda a repasar los pedidos. Usa {{nota}} tal cual.",
        welcome: "¿Qué pedido miramos?",
        buttons: [{ label: "Los de hoy", text: "¿qué pedidos hay hoy?" }],
      },
      OWNER,
    );
    expect(saved).toEqual({ version: 3 });
    expect(view(s, id)).toMatchObject({
      version: 3,
      name: "Ayuda con los pedidos",
      // Two braces are words of his, not data to work out.
      instructions: "Ayuda a repasar los pedidos. Usa {{nota}} tal cual.",
      fixed: false,
      welcome: "¿Qué pedido miramos?",
      buttons: [{ label: "Los de hoy", text: "¿qué pedidos hay hoy?" }],
      does: ["figures", "value", "block"],
      sees: [{ collection: "pedido", name: "Pedido", level: "read", shown: true }],
    });
    expect(agent(running(s, id)).params.memory).toBe(4);
    expect(drafted(s, id).automation.name).toBe("Ayuda con los pedidos");
    expect(chatSettings(s, drafted(s, id).automation)).toEqual(chatSettings(s, running(s, id)));
    // The same again publishes nothing.
    expect(saveChat(s, id, { version: 3, name: "Ayuda con los pedidos" }, OWNER)).toEqual({
      version: 3,
    });
    expect(ok(versionsOf(s, id)).versions).toHaveLength(3);
  });

  it("AU-137 · what the draft has unpublished stays unpublished when the chat is changed in its block", () => {
    const { s, id } = chatOf();
    edited(s, id, (a) => ({ params: { ...a.params, memory: 2 } }), false);
    ok(saveChat(s, id, { version: 1, welcome: "Hola" }, OWNER));
    expect(agent(running(s, id)).params.memory).toBeUndefined();
    expect(agent(drafted(s, id).automation).params.memory).toBe(2);
    expect(chatSettings(s, drafted(s, id).automation)).toEqual(chatSettings(s, running(s, id)));
    expect(view(s, id).welcome).toBe("Hola");
  });

  it("AU-137 A-46 · what it sees and does: reading, proposing rows (always «Preguntar», never «Sí») or nothing; its page's abilities; and no collection its page does not show", () => {
    const { s, id } = chatOf();
    ok(saveChat(s, id, { version: 1, sees: { pedido: "ask" }, does: ["block", "figures"] }, OWNER));
    expect(agent(running(s, id)).connections).toEqual([
      {
        collection: "pedido",
        read: {},
        create: { mode: "ask" },
        update: { mode: "ask" },
        remove: false,
      },
    ]);
    expect(view(s, id)).toMatchObject({
      sees: [{ collection: "pedido", level: "ask" }],
      does: ["figures", "block"],
    });
    ok(saveChat(s, id, { version: 2, sees: { pedido: "no" }, does: [] }, OWNER));
    expect(agent(running(s, id)).connections).toEqual([]);
    expect(agent(running(s, id)).params.page).toBeUndefined();
    // Still there to be given back.
    expect(view(s, id).sees).toEqual([
      { collection: "pedido", name: "Pedido", level: "no", shown: true },
    ]);
    expect(saveChat(s, id, { version: 3, sees: { cliente: "read" } }, OWNER)).toEqual({
      error: "bad-request",
    });
    expect(view(s, id).version).toBe(3);
  });

  it("AU-137 · limits its editor set in a collection are said as its own and kept while nobody changes them there", () => {
    const { s, id } = chatOf();
    const limited = {
      collection: "pedido",
      read: { limit: 5 },
      create: { mode: "ask" as const, fields: ["nota"] },
      update: false as const,
      remove: false as const,
    };
    edited(s, id, () => ({ connections: [limited] }));
    expect(view(s, id).sees[0]?.level).toBe("own");
    ok(saveChat(s, id, { version: 2, name: "Otro" }, OWNER));
    expect(agent(running(s, id)).connections).toEqual([limited]);
    // Changed there, what still fits of its limits goes on.
    ok(saveChat(s, id, { version: 3, sees: { pedido: "ask" } }, OWNER));
    expect(agent(running(s, id)).connections?.[0]).toMatchObject({
      read: { limit: 5 },
      create: { mode: "ask", fields: ["nota"] },
      update: { mode: "ask" },
    });
  });

  it("AU-137 · instructions with data in them, or two «Agente», are the editor's: the block says so and changes the rest", () => {
    const { s, id } = chatOf();
    edited(s, id, (a) => ({
      params: { ...a.params, instructions: "Contesta sobre {{ $json.page }}" },
    }));
    expect(view(s, id)).toMatchObject({ fixed: true, instructions: "" });
    expect(saveChat(s, id, { version: 2, instructions: "Otra cosa" }, OWNER)).toEqual({
      refused: "in-the-editor",
    });
    ok(saveChat(s, id, { version: 2, name: "Pedidos" }, OWNER));
    expect(agent(running(s, id)).params.instructions).toBe("Contesta sobre {{ $json.page }}");
    const a = drafted(s, id).automation;
    const second = { ...agent(a), id: "s_segundo", name: "Segundo" };
    const from = { step: agent(a).id, output: "main" };
    const arrows = [...a.arrows, { from, to: { step: second.id, input: "main" } }];
    ok(keepDraft(s, id, { ...a, steps: [...a.steps, second], arrows }, OWNER));
    ok(publish(s, id, { rev: drafted(s, id).rev }, OWNER));
    expect(view(s, id)).toMatchObject({ fixed: true, instructions: "", sees: [], does: [] });
    for (const body of [{ instructions: "Otra cosa" }, { sees: {} }, { does: [] }])
      expect(saveChat(s, id, { version: 4, ...body }, OWNER)).toEqual({ refused: "in-the-editor" });
    ok(saveChat(s, id, { version: 4, welcome: "Hola" }, OWNER));
    expect(view(s, id).welcome).toBe("Hola");
  });

  it("AU-137 AU-166 · a collection closed to the models is said so and is not connected: neither at birth nor when it is closed later does it stop «Guardar», and it cannot be given", () => {
    const { s, id, page } = chatOf();
    const order = Object.values(s.schema().types).find((x) => x.key === "pedido")?.id as string;
    s.setAiAccess(order, "restricted", OWNER.device);
    const closed = [{ collection: "pedido", name: "Pedido", level: "closed", shown: true }];
    expect(view(s, id).sees).toEqual(closed);
    expect(saveChat(s, id, { version: 1, sees: { pedido: "read" } }, OWNER)).toEqual({
      error: "bad-request",
    });
    expect(saveChat(s, id, { version: 1, name: "Taller" }, OWNER)).toEqual({ version: 2 });
    expect(agent(running(s, id)).connections).toEqual([]);
    expect(agent(drafted(s, id).automation).connections).toEqual([]);
    // One put on the page now is born without it, and is changed as any other.
    const born = newChat(s, page, NOW)?.flow as string;
    expect(view(s, born).sees).toEqual(closed);
    expect(saveChat(s, born, { version: 1, name: "Otro" }, OWNER)).toEqual({ version: 2 });
  });

  it("AU-137 · what the draft has unpublished of the same is not gone over: it says so and nothing changes, version or draft", () => {
    const { s, id } = chatOf();
    edited(s, id, (a) => ({ params: { ...a.params, instructions: "A medias." } }), false);
    const before = JSON.stringify([running(s, id), drafted(s, id).automation]);
    expect(saveChat(s, id, { version: 1, instructions: "Otra cosa" }, OWNER)).toEqual({
      refused: "in-draft",
    });
    // With no single «Agente» in the draft there is no place for it.
    const a = drafted(s, id).automation;
    const steps = [...a.steps, { ...agent(a), id: "s_segundo", name: "Segundo" }];
    ok(keepDraft(s, id, { ...a, steps }, OWNER));
    expect(saveChat(s, id, { version: 1, sees: { pedido: "ask" } }, OWNER)).toEqual({
      refused: "in-draft",
    });
    ok(keepDraft(s, id, a, OWNER));
    expect(JSON.stringify([running(s, id), drafted(s, id).automation])).toBe(before);
    ok(saveChat(s, id, { version: 1, name: "Pedidos" }, OWNER));
    expect(agent(drafted(s, id).automation).params.instructions).toBe("A medias.");
  });

  it("AU-137 P26 · a collection its editor connected and its page does not show may be taken away in its block, never given more", () => {
    const { s, id } = chatOf();
    const reads = { read: {}, create: false, update: false, remove: false } as const;
    edited(s, id, (a) => ({
      connections: [...(a.connections ?? []), { collection: "cliente", ...reads }],
    }));
    expect(view(s, id).sees[1]).toMatchObject({
      collection: "cliente",
      level: "read",
      shown: false,
    });
    expect(saveChat(s, id, { version: 2, sees: { cliente: "ask" } }, OWNER)).toEqual({
      error: "bad-request",
    });
    ok(saveChat(s, id, { version: 2, sees: { cliente: "no" } }, OWNER));
    expect(view(s, id).sees.map((x) => x.collection)).toEqual(["pedido"]);
  });

  it("AU-137 A-45 · refused, nothing changes: from a shared device, over another version, a part that is not what it should be, or a chat that is gone", () => {
    const { s, id } = chatOf();
    const before = JSON.stringify([running(s, id), drafted(s, id).automation]);
    expect(saveChat(s, id, { version: 1, name: "X" }, SHARED)).toEqual({ refused: "not-personal" });
    expect(saveChat(s, id, { version: 7, name: "X" }, OWNER)).toEqual({ refused: "stale" });
    const button = { label: "Uno", text: "uno" };
    for (const body of [
      null,
      { name: "X" },
      { version: 1, name: " " },
      { version: 1, name: "x".repeat(81) },
      { version: 1, name: "X", instructions: "" },
      { version: 1, instructions: "x".repeat(4001) },
      { version: 1, welcome: "x".repeat(401) },
      { version: 1, buttons: Array(7).fill(button) },
      { version: 1, buttons: [{ label: "", text: "uno" }] },
      { version: 1, sees: { pedido: "yes" } },
      { version: 1, does: ["todo"] },
    ])
      expect(saveChat(s, id, body, OWNER), JSON.stringify(body)?.slice(0, 80)).toEqual({
        error: "bad-request",
      });
    expect(saveChat(s, "a_nada", { version: 1, name: "X" }, OWNER)).toEqual({ error: "not-found" });
    expect(JSON.stringify([running(s, id), drafted(s, id).automation])).toBe(before);
  });
});
