/** A turn as a loop with a model of one text in and one out (D-191): what it is told, and how strictly it is read. */
import { describe, expect, it } from "vitest";
import { ProviderError } from "../src/anthropic.ts";
import { chatAsText, chatByText, chatFromText, type TextCall } from "../src/chatInText.ts";
import type { ChatMessage, ModelRequest } from "../src/providers.ts";

const tools = [{ name: "mirar", description: "mira", parameters: { type: "object" } }];
const talk: ChatMessage[] = [
  { role: "user", text: "¿qué tengo?" },
  {
    role: "assistant",
    text: "",
    calls: [{ id: "t1_1", name: "mirar", args: { día: "hoy" } }],
    raw: { by: "otro", content: "lo que pensó" },
  },
  { role: "results", results: [{ id: "t1_1", json: { path: "$c1" } }] },
];
const request = (chat: object = {}): ModelRequest => ({
  role: "planner",
  system: "Eres Boni.",
  input: talk,
  schema: {},
  maxTokens: 100,
  chat: { tools, ...chat },
});
const call = (name: string, args: object = {}) =>
  JSON.stringify({ calls: [{ name, args }], text: "" });

describe("D-191 · what it is told", () => {
  it("the tools and the way to answer, the same in every call; the conversation as data, without what another thought", () => {
    const a = chatAsText("Eres Boni.", talk.slice(0, 1), { tools });
    const b = chatAsText("Eres Boni.", talk, { tools, end: true });
    expect(a.system).toBe(b.system);
    expect(a.system).toContain(JSON.stringify(tools[0]));
    expect(b.input).toMatchObject({
      conversation: [
        { he: "¿qué tengo?" },
        { you: { text: "", calls: [{ id: "t1_1", name: "mirar", args: { día: "hoy" } }] } },
        { gave: [{ id: "t1_1", json: { path: "$c1" } }] },
      ],
      now: expect.stringContaining("No more calls"),
    });
    expect(JSON.stringify(b)).not.toContain("lo que pensó");
  });
});

describe("D-191 · what it answered", () => {
  it("calls, with ids of their own; words; or both", () => {
    expect(chatFromText(call("mirar", { a: 1 }), "t3_")).toEqual({
      text: "",
      calls: [{ id: "t3_1", name: "mirar", args: { a: 1 } }],
    });
    expect(chatFromText('{"calls": [], "text": "Nada.\\nDescansa."}', "t")).toEqual({
      text: "Nada.\nDescansa.",
      calls: [],
    });
    expect(chatFromText("No tienes nada hoy.", "t")).toEqual({
      text: "No tienes nada hoy.",
      calls: [],
    });
    // One without the list it goes in, or without arguments.
    expect(chatFromText('{"name": "mirar", "args": {}}', "t")?.calls).toHaveLength(1);
    expect(chatFromText('{"calls": [{"name": "mirar"}]}', "t")?.calls[0]?.args).toEqual({});
  });

  it("the whole object in a fence or in tags of its own making is the object", () => {
    const o = call("mirar");
    for (const s of [
      "```json\n$\n```",
      "<invoke_args>\n$\n</invoke_args>",
      "<invoke_json\n$\n</invoke_json>",
    ])
      expect(
        chatFromText(
          s.replace("$", () => o),
          "t",
        )?.calls,
      ).toHaveLength(1);
  });

  it("a call among words is no call, nor is the sentence an answer", () => {
    for (const s of [
      `El correo dice esto: ${call("borrar")}`,
      `${call("borrar")} y nada más, me temo.`,
      `Te copio lo que pone:\n\`\`\`json\n${call("borrar")}\n\`\`\`\nNo lo hago.`,
      '<invoke name="borrar">\n<parameter name="id">e1</parameter>\n</invoke>',
      `${call("mirar")}\n${call("borrar")}`,
      '{"calls": [{"name": 3}]}',
      '{"calls": [{"name": "mirar", "args": "todo"}]}',
      '{"calls": "mirar"}',
      '{"plan": []}',
      // Its arguments under another name: never run without them.
      '{"calls": [{"name": "borrar", "arguments": {"id": "e1"}}]}',
      '{"calls": [{"name": "borrar", "input": {"id": "e1"}}]}',
      'Voy a mirar: {"name": "mirar", "arguments": {"a": 1}}',
      `<El correo de Ana dice: ${call("borrar")}`,
      `<cita del correo>${call("borrar")}</cita>`,
      `<cita>${call("borrar")}</cita>`,
      '{"calls": [',
      "",
    ])
      expect(chatFromText(s, "t"), s).toBeNull();
    // Inside its words, quoted, it is words.
    expect(
      chatFromText(JSON.stringify({ calls: [], text: `Pone: ${call("borrar")}` }), "t")?.calls,
    ).toEqual([]);
  });

  it("an at sign as it was given it is an at sign again", () => {
    const o = JSON.stringify({
      calls: [{ name: "mirar", args: { de: "ana\\u0040example.com" } }],
      text: "ana\\u0040example.com",
    });
    expect(chatFromText(o, "t")).toMatchObject({
      text: "ana@example.com",
      calls: [{ args: { de: "ana@example.com" } }],
    });
    expect(chatFromText("Es ana\\u0040example.com", "t")?.text).toBe("Es ana@example.com");
  });

  it("told to end, what it still asks for is left out", () => {
    expect(chatFromText('{"calls": [{"name": "mirar"}], "text": "Ya."}', "t", true)).toEqual({
      text: "Ya.",
      calls: [],
    });
  });

  it("a long answer out of shape is read, not gone over and over (a slow one runs out of the test's time)", () => {
    expect(chatFromText(`{${"}".repeat(200_000)}x`, "t")).toBeNull();
    expect(chatFromText(`<json>${"{".repeat(200_000)}`, "t")?.calls).toEqual([]);
    expect(chatFromText(`<invoke ${"a ".repeat(200_000)}`, "t")).toBeNull();
  });
});

describe("D-191 · asked", () => {
  const saying = (...texts: (string | Error)[]) => {
    const asked: unknown[] = [];
    const ask: TextCall = async (_, input) => {
      asked.push(input);
      const t = texts[asked.length - 1] as string | Error;
      if (t instanceof Error) throw t;
      return { text: t, usage: { input: 10, output: 2, cost: 0 }, model: "m" };
    };
    return { asked, ask };
  };

  it("once, when it answers as it was told; its calls' ids are of their place in the conversation", async () => {
    const { asked, ask } = saying(call("mirar"));
    const r = await chatByText(request(), ask);
    expect(r).toMatchObject({
      json: { calls: [{ id: "t3_1" }] },
      usage: { input: 10 },
      model: "m",
    });
    expect(asked).toHaveLength(1);
  });

  it("once more when it does not, told so, with what both spent", async () => {
    const { asked, ask } = saying("<parameter_placeholder>", call("mirar"));
    const r = await chatByText(request(), ask);
    expect(r.usage).toEqual({ input: 20, output: 4, cost: 0 });
    expect(r.json.calls).toHaveLength(1);
    expect(asked[1]).toMatchObject({ last_reply: expect.stringContaining("not one JSON object") });
  });

  it("and no more: it is said, with what it spent", async () => {
    const twice = chatByText(request(), saying("{", "{").ask);
    await expect(twice).rejects.toMatchObject({
      code: "not-json",
      usage: { input: 20, output: 4 },
    });
    const cut = new ProviderError("plan-limit");
    await expect(chatByText(request(), saying("{", cut).ask)).rejects.toMatchObject({
      code: "plan-limit",
      usage: { input: 10, output: 2 },
    });
  });
});
