/**
 * A page's chat (D-61, docs/sistema.md §4.6 point 6): its «Chat» trigger and «Agente» step as data, and the policy's P26
 * (only the step's actions, only its page, only the collections the page shows).
 */
import { label } from "@boni/entities";
import { afterEach, describe, expect, it } from "vitest";
import {
  CHAT_ACTIONS,
  CHAT_INSTRUCTIONS,
  CHAT_UNASKED,
  chatPlan,
  chatTrigger,
} from "../src/chat.ts";
import { confirmView } from "../src/confirm.ts";
import { type Call, decide } from "../src/policy.ts";
import { coreTools, readStore } from "../src/tools.ts";
import { runnableNames } from "../src/trigger.ts";
import { leaf } from "../src/values.ts";
import { type Env, makeEnv, PERSONAL } from "./fixture.ts";

let env: Env | null = null;
afterEach(() => {
  env?.close();
  env = null;
});

describe("the «Chat» trigger and the «Agente» step", () => {
  it("reads a well-formed chat and refuses anything else", () => {
    const ok = { chat: { page: "p_gastos", welcome: "Pregúntame", buttons: [] } };
    expect(chatTrigger(ok)).toEqual({ page: "p_gastos", welcome: "Pregúntame", buttons: [] });
    expect(chatTrigger({ chat: { page: "p_gastos" } })).toEqual({
      page: "p_gastos",
      welcome: "",
      buttons: [],
    });
    const button = { label: "Octubre", text: "¿cuánto gasté en octubre?" };
    expect(chatTrigger({ chat: { page: "p", buttons: [button] } })?.buttons).toEqual([button]);
    for (const bad of [
      null,
      { chat: true },
      { chat: { page: "p", extra: 1 } },
      { chat: { page: "p" }, manual: true },
      { chat: { page: "../x" } },
      { chat: { page: "p", welcome: "x".repeat(401) } },
      { chat: { page: "p", buttons: Array(7).fill(button) } },
      { chat: { page: "p", buttons: [{ label: "", text: "x" }] } },
      { chat: { page: "p", buttons: [{ label: "x", text: "y", url: "https://example.com" }] } },
    ])
      expect(chatTrigger(bad)).toBeNull();
  });

  it("is drawn as one «Agente» step, with instructions and actions of the fixed list", () => {
    expect(chatPlan().steps).toEqual([
      { id: "agente", op: "agent", instructions: CHAT_INSTRUCTIONS, actions: [...CHAT_ACTIONS] },
    ]);
    expect(chatPlan("Solo cifras", ["pages.figures"]).steps[0]?.actions).toEqual(["pages.figures"]);
    // One of before starts with a message only: neither by hand nor by the clock.
    expect(runnableNames({ chat: { page: "p_gastos", welcome: "", buttons: [] } })).toBeNull();
  });
});

describe("P26: a chat acts only within its step, its page and the page's collections", () => {
  const tools = coreTools();
  const OWN = label("user", "personal", []);
  const v = (x: string) => leaf(x, OWN);
  const scope = {
    actions: ["entities.aggregate", "pages.set_value"],
    page: "p_gastos",
    types: ["t_mov"],
  };
  const call = (name: string, args: Call["args"], typeIds?: Call["typeIds"]): Call => ({
    tool: tools.get(name) ?? null,
    args,
    control: null,
    scope,
    ...(typeIds ? { typeIds } : {}),
  });
  const counters = { writes: 0, sensitiveReads: 0 };

  it("allows the step's actions over the page's collections", () => {
    expect(
      decide(
        call("entities.aggregate", { type: v("movimiento"), op: v("sum") }, { type: "t_mov" }),
        PERSONAL,
        counters,
      ),
    ).toMatchObject({ kind: "allow" });
  });

  it("denies another collection, an unresolved one, and an action the step does not give", () => {
    expect(
      decide(
        call("entities.aggregate", { type: v("tarea"), op: v("count") }, { type: "t_tarea" }),
        PERSONAL,
        counters,
      ),
    ).toEqual({ kind: "deny", rule: "P26", reason: "not-the-pages-collection" });
    expect(
      decide(
        call("entities.aggregate", { type: v("x"), op: v("count") }, { type: null }),
        PERSONAL,
        counters,
      ),
    ).toEqual({ kind: "deny", rule: "P26", reason: "not-the-pages-collection" });
    expect(
      decide(
        call("entities.query", { type: v("movimiento") }, { type: "t_mov" }),
        PERSONAL,
        counters,
      ),
    ).toEqual({ kind: "deny", rule: "P26", reason: "not-the-chats-action" });
    expect(
      decide(
        call("entities.create", { type: v("movimiento") }, { type: "t_mov" }),
        PERSONAL,
        counters,
      ),
    ).toEqual({ kind: "deny", rule: "P26", reason: "not-the-chats-action" });
  });

  it("leaves a call with no chat as it was", () => {
    const c = call("entities.query", { type: v("tarea") }, { type: "t_tarea" });
    delete c.scope;
    expect(decide(c, PERSONAL, counters)).toMatchObject({ kind: "allow" });
  });
});

describe("P26 and P27: a block the chat adds to its page (docs/sistema.md §4.6 point 7, D-62)", () => {
  const OWN = label("user", "personal", []);
  const v = (x: unknown) => leaf(x as string, OWN);
  // As the server registers them (apps/server pageActions.ts): the page and the block's definition.
  const addBlock = {
    name: "pages.add_block",
    effect: "write",
    area: "pages",
    describe: "",
    title: "Añadir bloque",
    args: { page: { role: "page" }, block: { role: "definition" } },
  } as unknown as NonNullable<Call["tool"]>;
  const setValue = {
    ...addBlock,
    name: "pages.set_value",
    args: { page: { role: "page" }, control: { role: "option" }, value: { role: "content" } },
  } as unknown as NonNullable<Call["tool"]>;
  const scope = { actions: [...CHAT_ACTIONS], page: "p_gastos", types: ["t_mov"] };
  const counters = { writes: 0, sensitiveReads: 0 };
  const number = { type: "number", collection: "movimiento", measure: "sum", field: "importe" };
  const add = (block: unknown, typeIds: Call["typeIds"], page = "p_gastos"): Call => ({
    tool: addBlock,
    args: { page: v(page), block: v(block) },
    control: null,
    scope,
    typeIds,
  });

  it("is on the chat's list, and the chat writes only its page's values without asking", () => {
    expect(CHAT_ACTIONS).toContain("pages.add_block");
    expect(CHAT_UNASKED).toEqual(["pages.set_value"]);
    expect(chatPlan().steps[0]?.actions).toContain("pages.add_block");
  });

  it("is confirmed first (P27), over a collection the page shows, a text block too", () => {
    expect(decide(add(number, { "block.collection": "t_mov" }), PERSONAL, counters)).toEqual({
      kind: "confirm",
      rule: "P27",
    });
    expect(decide(add({ type: "text", text: "Notas" }, {}), PERSONAL, counters)).toEqual({
      kind: "confirm",
      rule: "P27",
    });
    // The page's values: not asked.
    expect(
      decide(
        {
          tool: setValue,
          args: { page: v("p_gastos"), control: v("Mes"), value: v("2026-10") },
          control: null,
          scope,
        },
        PERSONAL,
        counters,
      ),
    ).toMatchObject({ kind: "allow" });
  });

  it("its card says all that the block is, the collection and the field by their names", () => {
    env = makeEnv();
    const store = readStore(env.store);
    const def = Object.values(store.schema().types).find((t) => t.id === "t_mov");
    const [field] = def?.fields ?? [];
    if (!def || !field) throw new Error("no collection to show");
    env.store.applySchema(
      {
        op: "rename_field",
        type: def.id,
        field: field.id,
        key: field.key,
        name: "Cuánto",
        label: field.label,
      },
      { actor: "user" },
    );
    const block = { type: "number", collection: def.key, measure: "sum", field: field.key };
    const card = confirmView(addBlock, { block: v({ ...block, title: "" }) }, store);
    expect(card.rows.map((r) => [r.arg, r.value, r.detail])).toEqual([
      ["block.type", "number", undefined],
      ["block.collection", def.key, def.name],
      ["block.measure", "sum", undefined],
      ["block.field", field.key, "Cuánto"],
    ]);
  });

  it("is denied over another collection, an unknown one, or another page (P26)", () => {
    const denied = (reason: string) => ({ kind: "deny", rule: "P26", reason });
    expect(decide(add(number, { "block.collection": "t_tarea" }), PERSONAL, counters)).toEqual(
      denied("not-the-pages-collection"),
    );
    expect(decide(add(number, { "block.collection": null }), PERSONAL, counters)).toEqual(
      denied("not-the-pages-collection"),
    );
    expect(
      decide(add(number, { "block.collection": "t_mov" }, "p_otra"), PERSONAL, counters),
    ).toEqual(denied("not-the-chats-page"));
    // A chat whose step does not give it.
    const c = add(number, { "block.collection": "t_mov" });
    expect(
      decide({ ...c, scope: { ...scope, actions: ["pages.figures"] } }, PERSONAL, counters),
    ).toEqual(denied("not-the-chats-action"));
  });

  it("is not asked out of a chat (the MCP, Boni's own conversation), as before", () => {
    const c = add(number, {});
    delete c.scope;
    expect(decide(c, PERSONAL, counters)).toMatchObject({ kind: "allow" });
  });
});
