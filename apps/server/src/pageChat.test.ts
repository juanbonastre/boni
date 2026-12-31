/**
 * (test) A page's chat as «/Chat» makes it (docs/sistema.md §4.6 point 6, D-61; docs/automatizaciones.md AU-137): an
 * automation of the person's, on and published from the start, that reads the collections its page shows and nothing
 * else. What a message of it does is in automations/page.test.ts.
 */

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ensureSystemTypes } from "@boni/agent";
import { type Automation, chatPageOf, pageAbilitiesOf, validate } from "@boni/automations";
import { label } from "@boni/entities";
import { openUserStore, type UserStore } from "@boni/store";
import type { PageBlock } from "@boni/views";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { chatAutomationOf } from "./automations/chatTurn.ts";
import { newChat } from "./automations/newChat.ts";
import { contextOf } from "./automations/publish.ts";
import { publishedOf } from "./automations/published.ts";
import { createCollection } from "./data.ts";
import { pageTypes } from "./pageChat.ts";
import { createPage, updatePage } from "./pages.ts";

const NOW = Date.UTC(2026, 10, 12, 10);
let dir: string;
let store: UserStore;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "boni-chat-"));
  store = openUserStore(join(dir, "user.db"), { now: () => NOW });
  ensureSystemTypes(store);
});
afterEach(() => {
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

/** «Movimientos», whose category is a record of «Categorías», and the blocks of a page over them. */
function gastos() {
  const cat = createCollection(store, { name: "Categorías" }, "portatil").id;
  const mov = createCollection(store, { name: "Movimientos" }, "portatil").id;
  createCollection(store, { name: "Tareas" }, "portatil");
  const field = "f_mov_categoria";
  store.applySchema(
    {
      op: "add_field",
      type: mov,
      field: {
        id: field,
        key: "categoria",
        name: "Categoría",
        type: "relation",
        relation: { target: cat, many: false },
        label: label("user", "personal", [{ kind: "user-edit", id: "ejemplo" }]),
      },
    },
    { actor: "user" },
  );
  const blocks = [
    { id: "b_cat", type: "control", name: "Categoría", kind: "option", collection: mov, field },
    { id: "b_n", type: "number", collection: mov, measure: "count", period: "all" },
  ] as PageBlock[];
  return { cat, mov, blocks };
}
const docOf = (id: string) => publishedOf(store, id)?.automation as Automation;

/** The step types of a server with «Modelos» and Boni's steps wired. */
const WITH_BONI = { ai: true, boni: {} };

describe("a page's chat (D-61)", () => {
  it("reads what its page shows: the collections its blocks count and the one its control chooses from, nothing else (P26)", () => {
    const { cat, mov, blocks } = gastos();
    expect(pageTypes(store, blocks).sort()).toEqual([cat, mov].sort());
    const page = createPage(store, { title: "Gastos", spec: { version: 1, blocks } as never });
    const chat = newChat(store, page.id, NOW);
    if (!chat) throw new Error("no chat");
    expect(chat).toMatchObject({ page: page.id, version: 1, enabled: true, automation: true });
    const doc = docOf(chat.flow);
    expect(validate(doc, { ...contextOf(store, chat.flow, {}), ...WITH_BONI })).toEqual([]);
    expect(chatPageOf(doc)).toBe(page.id);
    const agent = doc.steps.find((s) => s.type === "agent");
    const key = (id: string) => store.schema().types[id]?.key;
    expect(agent?.connections?.map((c) => c.collection).sort()).toEqual(
      [key(cat), key(mov)].sort(),
    );
    expect(pageAbilitiesOf(agent?.params.page)).toEqual(["figures", "value", "block"]);
    // Whose it is, and that nothing of the engine of before is written for it (AU-152).
    expect(store.journal.automation(chat.flow)?.by).toBe("user");
    expect(store.journal.flow(chat.flow)).toBeNull();
    // It answers only while its block is on its page, and on.
    expect(chatAutomationOf(store, chat.flow)).toEqual({ error: "no-chat" });
    updatePage(store, page.id, {
      spec: { version: 1, blocks: [...blocks, { id: "b_chat", type: "chat", flow: chat.flow }] },
    });
    expect(chatAutomationOf(store, chat.flow)).toEqual({ id: chat.flow, page: page.id });
    store.journal.setAutomationEnabled(chat.flow, false);
    expect(chatAutomationOf(store, chat.flow)).toEqual({ error: "chat-off" });
  });

  it("is made on a page that shows no collection yet; a page that is not there, or a template, has none", () => {
    const page = createPage(store, { title: "Vacía" });
    const chat = newChat(store, page.id, NOW);
    if (!chat) throw new Error("no chat");
    const doc = docOf(chat.flow);
    expect(validate(doc, { ...contextOf(store, chat.flow, {}), ...WITH_BONI })).toEqual([]);
    expect(doc.steps.find((s) => s.type === "agent")?.connections ?? []).toEqual([]);
    expect(newChat(store, "e_no_existe", NOW)).toBeNull();
  });
});
