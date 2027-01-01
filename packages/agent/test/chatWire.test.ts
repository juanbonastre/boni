/**
 * A turn as a loop on the wire (D-176): what each provider is asked and how its streamed answer is read, against a stand-in
 * for its API (no network, no key).
 */
import { describe, expect, it } from "vitest";
import { AnthropicProvider } from "../src/anthropic.ts";
import { OpenAIProvider } from "../src/openai.ts";
import type { ChatAnswer, ChatMessage, ModelRequest } from "../src/providers.ts";

const KEY = "clave-de-prueba-inventada";
/** Its events cut anywhere, as a network does. */
const sse = (events: string) => {
  const bytes = new TextEncoder().encode(events);
  const at = Math.floor(bytes.length / 2) + 1;
  return new Response(
    new ReadableStream({
      start(c) {
        c.enqueue(bytes.slice(0, at));
        c.enqueue(bytes.slice(at));
        c.close();
      },
    }),
    { status: 200, headers: { "content-type": "text/event-stream" } },
  );
};
function stub(...answers: (() => Response)[]) {
  const bodies: Record<string, unknown>[] = [];
  const f = (async (_: string, init: RequestInit) => {
    bodies.push(JSON.parse(String(init.body)));
    return (answers[bodies.length - 1] ?? answers.at(-1) ?? (() => new Response()))();
  }) as unknown as typeof fetch;
  return { bodies, f };
}
const request = (input: ChatMessage[], more: object = {}): ModelRequest => ({
  role: "planner",
  system: "Eres Boni.",
  input,
  schema: {},
  structured: false,
  effort: "low",
  maxTokens: 1000,
  chat: {
    tools: [{ name: "mirar", description: "mira", parameters: { type: "object", properties: {} } }],
    ...more,
  },
});
const hello: ChatMessage[] = [{ role: "user", text: "¿qué tengo?" }];
const told = (a: ChatAnswer): ChatMessage[] => [
  ...hello,
  { role: "assistant", ...a },
  { role: "results", results: [{ id: "t1", json: { path: "$c1" } }] },
];

describe("a chat by OpenRouter", () => {
  const chunks = (...ds: object[]) =>
    `: OPENROUTER PROCESSING\n\n${ds.map((d) => `data: ${JSON.stringify(d)}\n\n`).join("")}data: [DONE]\n\n`;
  const delta = (d: object, finish: string | null = null) => ({
    model: "m",
    choices: [{ index: 0, delta: d, finish_reason: finish }],
  });
  const usage = { choices: [], usage: { prompt_tokens: 100, completion_tokens: 9, cost: 0.002 } };
  const asks = chunks(
    delta({ reasoning_details: [{ type: "reasoning.text", text: "miro", signature: "s" }] }),
    delta({ content: "Voy" }),
    delta({
      tool_calls: [{ index: 0, id: "t1", function: { name: "mirar", arguments: '{"a":' } }],
    }),
    delta({ tool_calls: [{ index: 0, function: { arguments: '"ñ"}' } }] }, "tool_calls"),
    usage,
  );
  const open = (f: typeof fetch, model = "m") =>
    new OpenAIProvider({ apiKey: KEY, model, baseURL: "https://openrouter.ai/api/v1", fetch: f });

  it("reads the words, the tools it asks for and its cost, and gives its answer back as it came", async () => {
    const s = stub(() => sse(asks));
    const p = open(s.f);
    const heard: string[] = [];
    const r = await p.complete(request(hello), { onText: (x) => heard.push(x) });
    const a = r.json as ChatAnswer;
    expect([a.text, a.calls]).toEqual(["Voy", [{ id: "t1", name: "mirar", args: { a: "ñ" } }]]);
    expect([r.usage, heard]).toEqual([{ input: 100, output: 9, cost: 0.002 }, ["Voy"]]);
    expect(s.bodies[0]).toMatchObject({ stream: true, reasoning: { effort: "low" } });
    await p.complete(request(told(a), { end: true }));
    const { messages, tools, tool_choice } = s.bodies[1] as {
      messages: Record<string, unknown>[];
      tools: unknown[];
      tool_choice: string;
    };
    expect(messages[2]).toMatchObject({
      content: "Voy",
      reasoning_details: [{ type: "reasoning.text", text: "miro", signature: "s" }],
      tool_calls: [{ id: "t1", type: "function", function: { name: "mirar" } }],
    });
    expect(messages[3]).toEqual({ role: "tool", tool_call_id: "t1", content: '{"path":"$c1"}' });
    // It is told to answer with the tools still there: what it thought is only good after the same start.
    expect([tools.length, tool_choice]).toEqual([1, "none"]);
    // Another model is not given what this one thought.
    await open(s.f, "otro").complete(request(told(a)));
    expect(JSON.stringify(s.bodies[2])).not.toContain("reasoning_details");
  });

  it("asks Claude's models to keep the tools and the rules apart from the conversation", async () => {
    const s = stub(() => sse(asks));
    await open(s.f, "anthropic/claude-inventado").complete(request(hello));
    const kept = { cache_control: { type: "ephemeral" } };
    expect(s.bodies[0]).toMatchObject({
      ...kept,
      messages: [{ role: "system", content: [{ type: "text", text: "Eres Boni.", ...kept }] }, {}],
    });
  });

  it("says why it gave none: no tools, cut off, refused or half an answer, and what it cost", async () => {
    const code = async (answer: () => Response) =>
      open(stub(answer).f)
        .complete(request(hello))
        .then(
          () => null,
          (e) => [e.code, e.usage?.cost ?? null],
        );
    const no = JSON.stringify({ error: { message: "No endpoints found that support tool use." } });
    expect(await code(() => new Response(no, { status: 404 }))).toEqual(["no-tools", null]);
    const ends = (finish: string) => () => sse(chunks(delta({ content: "a" }, finish), usage));
    expect(await code(ends("length"))).toEqual(["max-tokens", 0.002]);
    expect(await code(ends("content_filter"))).toEqual(["refusal", 0.002]);
    expect(await code(() => sse(chunks(delta({ content: "a" }))))).toEqual(["bad-body", null]);
    const broken = chunks({ error: { message: "provider down" }, choices: [] });
    expect(await code(() => sse(broken))).toEqual(["failed", null]);
  });

  it("D-192 · an answer garbled by who served the model is asked of another, and that one is left out from then on", async () => {
    const from = (provider: string, args: string) => () =>
      sse(
        chunks(
          {
            ...delta({
              tool_calls: [{ index: 0, id: "t1", function: { name: "mirar", arguments: args } }],
            }),
            provider,
          },
          delta({}, "tool_calls"),
          { choices: [], usage: { prompt_tokens: 10, completion_tokens: 5, cost: 0.01 } },
        ),
      );
    const tools = [
      {
        name: "mirar",
        description: "mira",
        parameters: { type: "object", properties: { where: { type: "object" }, type: {} } },
      },
    ];
    const good = '{"type":"tarea","where":{"hecha":false}}';
    const made = (...answers: (() => Response)[]) => {
      const s = stub(...answers);
      const p = new OpenAIProvider({
        apiKey: KEY,
        model: "moonshotai/inventado",
        baseURL: "https://openrouter.ai/api/v1",
        fetch: s.f,
      });
      return { ...s, ask: () => p.complete(request(hello, { tools })) };
    };
    const ignored = (b: Record<string, unknown>[]) =>
      b.map((x) => (x.provider as { ignore?: string[] } | undefined)?.ignore);
    for (const bad of [
      '{"type":"tarea","whereobject":{"hecha":false}}',
      '{"type":"tarea","where”":{"hecha":false}}',
      '{"type":"tarea","where”:{":""}',
      '{"type":"tarea","where":{"hec',
    ]) {
      const { ask, bodies } = made(from("Uno", bad), from("Otro", good));
      const r = await ask();
      expect((r.json as ChatAnswer).calls[0]?.args).toEqual(JSON.parse(good));
      // Both answers were paid for.
      expect(r.usage).toMatchObject({ input: 20, output: 10, cost: 0.02 });
      await ask();
      expect(ignored(bodies)).toEqual([undefined, ["Uno"], ["Uno"]]);
    }
    // A name that is only not there is the model's own, and it is told so.
    const own = made(from("Uno", '{"type":"tarea","filtro":{}}'));
    await own.ask();
    expect(ignored(own.bodies)).toEqual([undefined]);
    // Two of them: the second answer is given as it came, and both are left out.
    const two = made(from("Uno", '{"whereobject":{}}'), from("Dos", '{"whereobject":{}}'));
    expect(((await two.ask()).json as ChatAnswer).calls[0]?.args).toEqual({ whereobject: {} });
    await two.ask();
    expect(ignored(two.bodies).slice(0, 3)).toEqual([undefined, ["Uno"], ["Uno", "Dos"]]);
    // A field of his out of its place is the model's own slip as well.
    const slip = made(from("Uno", '{"type":"tarea","Título":"pan","fecha de fin":""}'));
    await slip.ask();
    await slip.ask();
    expect(ignored(slip.bodies)).toEqual([undefined, undefined]);
    // The other fails: the first answer is given, with what both cost.
    for (const status of [400, 429, 500]) {
      const lost = made(from("Uno", '{"whereobject":{}}'), () => new Response("{}", { status }));
      const r = await lost.ask();
      expect((r.json as ChatAnswer).calls[0]?.args).toEqual({ whereobject: {} });
      expect(r.usage).toMatchObject({ cost: 0.01 });
    }
    // One cut for its length says so, and nobody is blamed.
    const cut = made(() =>
      sse(
        chunks(
          {
            ...delta({
              tool_calls: [{ index: 0, id: "t1", function: { name: "mirar", arguments: '{"ty' } }],
            }),
            provider: "Uno",
          },
          delta({}, "length"),
        ),
      ),
    );
    await expect(cut.ask()).rejects.toMatchObject({ code: "max-tokens" });
    await expect(cut.ask()).rejects.toMatchObject({ code: "max-tokens" });
    expect(ignored(cut.bodies)).toEqual([undefined, undefined]);
    // Nobody else serves it: the same one is asked again.
    const alone = made(
      from("Uno", '{"whereobject":{}}'),
      () =>
        new Response('{"error":{"message":"All providers have been ignored.","code":404}}', {
          status: 404,
        }),
      from("Uno", '{"whereobject":{}}'),
    );
    expect(((await alone.ask()).json as ChatAnswer).calls[0]?.args).toEqual({ whereobject: {} });
    expect(ignored(alone.bodies)).toEqual([undefined, ["Uno"], undefined]);
  });

  it("arguments that are no JSON are told as none, never guessed", async () => {
    const bad = chunks(
      delta(
        { tool_calls: [{ index: 0, function: { name: "mirar", arguments: '{"a":' } }] },
        "tool_calls",
      ),
      usage,
    );
    const r = await open(stub(() => sse(bad)).f).complete(request(hello));
    expect((r.json as ChatAnswer).calls).toEqual([{ id: "call_0", name: "mirar", args: null }]);
  });
});

describe("a chat by Anthropic", () => {
  const events = (blocks: object[], stop: string) => {
    const e = (type: string, d: object) =>
      `event: ${type}\ndata: ${JSON.stringify({ type, ...d })}\n\n`;
    const usage = {
      input_tokens: 10,
      output_tokens: 1,
      cache_creation_input_tokens: 100,
      cache_read_input_tokens: 1000,
    };
    return [
      e("message_start", {
        message: {
          id: "m",
          type: "message",
          role: "assistant",
          model: "claude-opus-5-5",
          content: [],
          stop_reason: null,
          usage,
        },
      }),
      ...blocks.flatMap((b, index) => {
        const { deltas, ...start } = b as { deltas: object[] };
        return [
          e("content_block_start", { index, content_block: start }),
          ...deltas.map((d) => e("content_block_delta", { index, delta: d })),
          e("content_block_stop", { index }),
        ];
      }),
      e("message_delta", { delta: { stop_reason: stop }, usage: { output_tokens: 20 } }),
      e("message_stop", {}),
    ].join("");
  };
  const thought = {
    type: "thinking",
    thinking: "",
    signature: "",
    deltas: [{ type: "signature_delta", signature: "firma" }],
  };
  const words = {
    type: "text",
    text: "",
    deltas: [
      { type: "text_delta", text: "Vo" },
      { type: "text_delta", text: "y" },
    ],
  };
  const tool = {
    type: "tool_use",
    id: "t1",
    name: "mirar",
    input: {},
    deltas: [{ type: "input_json_delta", partial_json: '{"a":1}' }],
  };
  const open = (f: typeof fetch) =>
    new AnthropicProvider({ apiKey: KEY, model: "claude-opus-5-5", effort: "low", fetch: f });

  it("reads the words, the tools and what the kept input costs, and gives its thinking back as it came", async () => {
    const s = stub(() => sse(events([thought, words, tool], "tool_use")));
    const p = open(s.f);
    const heard: string[] = [];
    const r = await p.complete(request(hello), { onText: (x) => heard.push(x) });
    const a = r.json as ChatAnswer;
    expect([a.text, a.calls, heard.at(-1)]).toEqual([
      "Voy",
      [{ id: "t1", name: "mirar", args: { a: 1 } }],
      "Voy",
    ]);
    expect(r.usage).toMatchObject({ input: 1110, output: 20 });
    // Written at a quarter more, read at a tenth, of $4 a million; $20 what it says.
    expect(r.usage.cost).toBeCloseTo(((10 + 125 + 100) * 4 + 20 * 20) / 1e6, 9);
    await p.complete(request(told(a)));
    const body = s.bodies[1] as { messages: { content: unknown }[]; system: object[] };
    expect(body.messages[1]?.content).toMatchObject([
      { type: "thinking", signature: "firma" },
      { type: "text", text: "Voy" },
      { type: "tool_use", id: "t1", input: { a: 1 } },
    ]);
    expect(body.system[0]).toMatchObject({ cache_control: { type: "ephemeral" } });
  });

  it("a tool in an answer that was cut or refused is never asked for", async () => {
    const p = (stop: string) =>
      open(stub(() => sse(events([tool], stop))).f)
        .complete(request(hello))
        .then(
          (r) => (r.json as ChatAnswer).calls,
          (e) => e.code,
        );
    expect(await p("end_turn")).toEqual([]);
    expect(await p("max_tokens")).toBe("max-tokens");
    expect(await p("refusal")).toBe("refusal");
  });
});
