// What is sent of a page's chat being changed in its block (AU-137, task 361).
import { BONI_LIMITS } from "@boni/automations";
import { expect, it } from "vitest";
import type { PageChat } from "./agent.ts";
import { changesOf, fits, levelsOf, missing, PAGE_CHAT_MAX } from "./pageChatEdit.ts";

const chat: PageChat = {
  flow: "f_ejemplo",
  version: 3,
  name: "Pedidos",
  page: "p_ejemplo",
  welcome: "",
  buttons: [{ label: "Hoy", text: "¿qué hay hoy?" }],
  enabled: true,
  instructions: "Ayuda con los pedidos.",
  fixed: false,
  sees: [{ collection: "pedido", name: "Pedido", level: "read", shown: true }],
  does: ["figures", "value"],
};

it("AU-137 · only what changed is sent, trimmed; what was touched and left as it was is no change", () => {
  expect(changesOf(chat, undefined)).toBeNull();
  expect(
    changesOf(chat, {
      name: " Pedidos ",
      welcome: "  ",
      buttons: [
        { label: "Hoy ", text: "¿qué hay hoy?" },
        { label: "", text: " " },
      ],
      sees: { pedido: "read" },
      does: ["value", "figures"],
    }),
  ).toBeNull();
  expect(
    changesOf(chat, { name: "Taller", sees: { pedido: "ask" }, does: ["value"], buttons: [] }),
  ).toEqual({ name: "Taller", sees: { pedido: "ask" }, does: ["value"], buttons: [] });
});

it("AU-137 · a name, instructions or half a button with nothing in it, or a text over the server's limit, is not sent; a welcome may be empty", () => {
  for (const bad of [
    { name: "" },
    { instructions: "" },
    { instructions: "x".repeat(4001) },
    { buttons: [{ label: "Hoy", text: "" }] },
    { buttons: [{ label: "x".repeat(41), text: "a" }] },
  ])
    expect(fits(bad), JSON.stringify(bad).slice(0, 60)).toBe(false);
  expect([{ name: "" }, { buttons: [{ label: "Hoy", text: "" }] }].every(missing)).toBe(true);
  expect(missing({ welcome: "", name: "x".repeat(81) })).toBe(false);
  expect(fits({ welcome: "", instructions: "x".repeat(4000), buttons: [] })).toBe(true);
  const { welcome, buttons, label, text, instructions } = BONI_LIMITS;
  expect(PAGE_CHAT_MAX).toEqual({ name: 80, welcome, buttons, label, text, instructions });
});

it("AU-137 P26 · a collection its page no longer shows is offered no more than it has", () => {
  const all = ["no", "read", "ask"];
  expect(levelsOf({ level: "no", shown: true })).toEqual(all);
  expect(levelsOf({ level: "own", shown: true })).toEqual([...all, "own"]);
  expect(levelsOf({ level: "ask", shown: false })).toEqual(all);
  expect(levelsOf({ level: "read", shown: false })).toEqual(["no", "read"]);
  expect(levelsOf({ level: "own", shown: false })).toEqual(["no", "own"]);
});
